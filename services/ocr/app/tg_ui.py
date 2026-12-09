"""Telangana land-records test UI, port 8095 (flows in tg_flows.py). Items are outlined, never filled.

Runs inside the 8090 process (ui.py starts it when TG_PORT is set) so the Paddle models are shared;
only the Telugu reader is added. Standalone, for tests only (loads its own Paddle det + en/te readers):
    python tg_ui.py --port 8096
A PDF is processed page by page in the background; the browser polls for finished pages. The
download is the uploaded file itself with outlines drawn on it (same pages, sizes and content).
Uploads live in memory only and are dropped after JOB_TTL.
"""
import io
import json
import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import pymupdf as fitz
import numpy as np
import uvicorn
from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, Response
from PIL import Image, ImageSequence

import doc_ocr_pipeline as dop
import tg_flows as tf

log = logging.getLogger("tg_ui")
MAX_MB, MAX_PAGES, JOB_TTL = 100, 60, 3 * 3600
PAGE_POOL = ThreadPoolExecutor(3, thread_name_prefix="tg-page")       # pages in parallel
CALL_POOL = ThreadPoolExecutor(8, thread_name_prefix="tg-chandra")    # Chandra requests in parallel
COLORS = {"AADHAAR": "#e5484d", "PAN": "#f76b15", "PHONE": "#d6409f", "QR": "#0090ff",
          "SRO_MENTION": "#12a594", "SRO": "#30a46c"}                 # SRO = every other SRO_* label
S = {"pipe": None, "lock": None, "recs": None}                         # set by init()
jobs, jobs_lock = {}, threading.Lock()
app = FastAPI()


def init(pipe, lock):
    """Share the loaded Paddle pipe/lock; add the Telugu reader next to the existing English one."""
    from paddleocr import TextRecognition
    te = dop._build_paddle_module(TextRecognition, tf.TE_REC, None, pipe.cfg.paddle_device)
    en = dict(pipe.recs).get(tf.EN_REC) or dop._build_paddle_module(TextRecognition, tf.EN_REC, None,
                                                                     pipe.cfg.paddle_device)
    S.update(pipe=pipe, lock=lock, recs=[(tf.TE_REC, te), (tf.EN_REC, en)])


def serve_in_thread(pipe, lock, port):
    """Called by ui.py: second server on `port` in this process."""
    init(pipe, lock)
    srv = uvicorn.Server(uvicorn.Config(app, host="0.0.0.0", port=port, log_level="info"))
    threading.Thread(target=srv.run, daemon=True, name="tg-ui").start()
    log.info("Telangana UI on port %d", port)


def color(label):
    return COLORS.get(label) or (COLORS["SRO"] if label.startswith("SRO_") else "#8e4ec6")


# ---- uploaded file -> pages -----------------------------------------------------------------------
def page_count(data, ext):
    if ext == ".pdf":
        with fitz.open(stream=data, filetype="pdf") as d:
            return d.page_count
    if ext in (".tif", ".tiff"):
        with Image.open(io.BytesIO(data)) as im:
            return getattr(im, "n_frames", 1)
    return 1


def page_image(data, ext, i, dpi):
    """Page i as BGR, rendered as in the 8090 UI (PDF at dpi)."""
    if ext == ".pdf":
        with fitz.open(stream=data, filetype="pdf") as d:
            pix = d[i].get_pixmap(dpi=dpi, alpha=False)
            arr = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)
            return cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2BGR)
    if ext in (".tif", ".tiff"):
        with Image.open(io.BytesIO(data)) as im:
            im.seek(i)
            return cv2.cvtColor(np.array(im.convert("RGB")), cv2.COLOR_RGB2BGR)
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("could not read the image")
    return img


# ---- jobs -----------------------------------------------------------------------------------------
def _page(job, i):
    """All chosen flows on page i; flows 1/3/4 call Chandra in parallel, Paddle runs under the shared lock."""
    t0, rec = time.time(), {"index": i, "items": [], "raw": {}, "errors": {}, "text": ""}
    try:
        img = page_image(job["data"], job["ext"], i, job["dpi"])
        cfg = S["pipe"].cfg
        if max(img.shape[:2]) < cfg.min_long_side:                 # same upscaling as the 8090 UI
            f = cfg.min_long_side / max(img.shape[:2])
            img = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC)
        P, fl = job["prompts"], job["flows"]
        fut = {}
        if 1 in fl:
            fut[1] = CALL_POOL.submit(tf.flow_ids, img, P)
        if 3 in fl:
            fut[3] = CALL_POOL.submit(tf.flow_sro, img, P)
        if 4 in fl:
            fut[4] = CALL_POOL.submit(tf.flow_std, img, P, job["intro"], S["pipe"], S["recs"], S["lock"])
        if fl & {2, 4}:
            rec["items"] += tf.flow_qr(img)
        lines = []
        for f, fu in fut.items():
            try:
                res = fu.result()
            except Exception as e:                                  # Chandra down, timeout, ...
                log.exception("page %d flow %d", i + 1, f)
                rec["errors"][f] = f"{type(e).__name__}: {e}"
                continue
            if f == 4:
                items, rec["text"], rec["raw"][4], lines = res
            else:
                items, rec["raw"][f], err = res
                if err:
                    rec["errors"][f] = err
            rec["items"] += items
        tf.line_numbers(rec["items"], lines)
        for k, it in enumerate(rec["items"]):
            it.update(id=f"{i}-{k}", page=i + 1, color=color(it["label"]), on=it.get("on", True) and bool(it.get("box")))
        h, w = img.shape[:2]
        s = min(1.0, 1600 / max(h, w))
        small = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA) if s < 1 else img
        job["previews"][i] = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 85])[1].tobytes()
        rec.update(w=w, h=h)
    except Exception as e:
        log.exception("page %d", i + 1)
        rec["errors"]["page"] = f"{type(e).__name__}: {e}"
    rec["secs"] = round(time.time() - t0, 1)
    with jobs_lock:
        job["seq"] += 1
        rec["seq"] = job["seq"]
        job["pages"][i] = rec
        job["done"] += 1


def _expire():
    with jobs_lock:
        for k in [k for k, j in jobs.items() if time.time() - j["created"] > JOB_TTL]:
            del jobs[k]


@app.post("/api/jobs")
def start_job(file: UploadFile = File(...), flows: str = Form("1,2,3,4"), prompts: str = Form(...),
              intro: bool = Form(True), dpi: int = Form(200)):
    if S["pipe"] is None:
        raise HTTPException(503, "models not loaded")
    _expire()
    ext = Path(file.filename or "").suffix.lower()
    if ext not in dop.IMAGE_EXTS | dop.PDF_EXTS:
        raise HTTPException(400, f"unsupported file type {ext or '(none)'}")
    data = file.file.read(MAX_MB * 2**20 + 1)
    if len(data) > MAX_MB * 2**20:
        raise HTTPException(400, f"file larger than {MAX_MB} MB")
    try:
        n = page_count(data, ext)
    except Exception as e:
        raise HTTPException(400, f"could not read the file: {e}")
    if not 0 < n <= MAX_PAGES:
        raise HTTPException(400, f"{n} pages; at most {MAX_PAGES}")
    P = json.loads(prompts)
    if not all(isinstance(P.get(k), str) for k in ("base", "ids", "sro", "std")):
        raise HTTPException(400, "prompts must have base, ids, sro and std")
    fl = {int(x) for x in flows.split(",") if x.strip() in ("1", "2", "3", "4")}
    if not fl:
        raise HTTPException(400, "choose at least one flow")
    jid = uuid.uuid4().hex[:12]
    job = {"id": jid, "name": file.filename, "ext": ext, "data": data, "n": n, "done": 0, "seq": 0,
           "pages": [None] * n, "previews": [None] * n, "flows": fl, "prompts": P, "intro": intro,
           "dpi": max(100, min(400, dpi)), "created": time.time()}
    with jobs_lock:
        jobs[jid] = job
    for i in range(n):
        PAGE_POOL.submit(_page, job, i)
    return {"id": jid, "n": n}


def _job(jid):
    j = jobs.get(jid)
    if not j:
        raise HTTPException(404, "job not found (expired or server restarted)")
    return j


@app.get("/api/jobs/{jid}")
def job_status(jid: str, since: int = 0):
    j = _job(jid)
    with jobs_lock:
        new = [p for p in j["pages"] if p and p["seq"] > since]
    return {"n": j["n"], "done": j["done"], "name": j["name"], "pages": new}


@app.get("/api/jobs/{jid}/page/{i}.jpg")
def job_preview(jid: str, i: int):
    j = _job(jid)
    if not 0 <= i < j["n"] or j["previews"][i] is None:
        raise HTTPException(404, "page not ready")
    return Response(j["previews"][i], media_type="image/jpeg")


@app.post("/api/jobs/{jid}/output")
def job_output(jid: str, ids: list[str] = Body(..., embed=True)):
    """The uploaded file with outlines of the ticked items drawn on it."""
    j, want = _job(jid), set(ids)
    by_page = {}
    for p in j["pages"]:
        for it in (p or {}).get("items", []):
            if it["id"] in want and it.get("box"):
                by_page.setdefault(p["index"], []).append(it)
    data, media, ext = draw_outlines(j["data"], j["ext"], by_page)
    name = Path(j["name"]).stem + "_marked" + ext
    return Response(data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _polys(it):
    if it.get("polys"):
        return it["polys"]
    x0, y0, x1, y1 = it["box"]
    return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]


def _rgb(hexc):
    return tuple(int(hexc[k:k + 2], 16) for k in (1, 3, 5))


def draw_outlines(data, ext, by_page):
    """PDF: vector outlines added onto the original pages. Image/TIFF: outlines on the original pixels."""
    if ext == ".pdf":
        doc = fitz.open(stream=data, filetype="pdf")
        for i, items in by_page.items():
            page, sh = doc[i], None
            r = page.rect                                           # visible (rotated) page
            sh = page.new_shape()
            for it in items:
                for poly in _polys(it):
                    pts = [fitz.Point(r.x0 + x * r.width, r.y0 + y * r.height) * page.derotation_matrix
                           for x, y in poly]
                    sh.draw_polyline(pts + pts[:1])
                sh.finish(color=[c / 255 for c in _rgb(it["color"])], width=max(0.8, r.width / 500),
                          closePath=True, fill=None)
            sh.commit()
        out = doc.tobytes(deflate=True)
        doc.close()
        return out, "application/pdf", ".pdf"
    if ext in (".tif", ".tiff"):
        with Image.open(io.BytesIO(data)) as im:
            frames = [f.convert("RGB") for f in ImageSequence.Iterator(im)]
    else:
        frames = [Image.fromarray(cv2.cvtColor(page_image(data, ext, 0, 0), cv2.COLOR_BGR2RGB))]
    for i, items in by_page.items():
        a = np.array(frames[i])
        H, W = a.shape[:2]
        th = max(2, round(max(H, W) / 700))
        for it in items:
            for poly in _polys(it):
                cv2.polylines(a, [np.int32([[x * W, y * H] for x, y in poly])], True, _rgb(it["color"]), th)
        frames[i] = Image.fromarray(a)
    buf = io.BytesIO()
    if ext in (".tif", ".tiff"):
        frames[0].save(buf, "TIFF", save_all=True, append_images=frames[1:], compression="tiff_deflate")
        return buf.getvalue(), "image/tiff", ext
    if ext in (".jpg", ".jpeg"):
        frames[0].save(buf, "JPEG", quality=95)
        return buf.getvalue(), "image/jpeg", ext
    frames[0].save(buf, "PNG")
    return buf.getvalue(), "image/png", ".png"


# ---- prompts --------------------------------------------------------------------------------------
@app.get("/api/prompts")
def get_prompts():
    return tf.load_prompts()


@app.post("/api/prompts")
def put_prompts(p: dict = Body(...)):
    if not all(isinstance(p.get(k), str) for k in ("base", "ids", "sro", "std")):
        raise HTTPException(400, "prompts must have base, ids, sro and std")
    tf.save_prompts(p)
    return tf.load_prompts()


@app.post("/api/prompts/reset")
def reset_prompts():
    tf.reset_prompts()
    return tf.load_prompts()


@app.get("/", response_class=HTMLResponse)
def index():
    return PAGE.replace("__COLORS__", json.dumps(COLORS)).replace("__MAXMB__", str(MAX_MB))


PAGE = (Path(__file__).with_name("tg_ui.html")).read_text("utf-8")


if __name__ == "__main__":                                          # standalone test server
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8096)
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = dop.parse_args(["-", "--skip-vl", "--rec-models", tf.EN_REC])
    cfg.code_versions = None
    pipe = dop.DocOCRPipeline(cfg)
    pipe.image_split = False                                        # as in the 8090 process (VL loaded)
    init(pipe, threading.Lock())
    uvicorn.run(app, host="0.0.0.0", port=a.port)
