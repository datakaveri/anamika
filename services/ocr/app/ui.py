"""Demo UI: a handwritten page (upload or sample) -> OCR -> PII masked on its word boxes.

    uvicorn ui:app --host 0.0.0.0 --port 8090

/         text from PaddleOCR-VL (doc_ocr pipeline)
/chandra  text from Chandra; word boxes from the same loaded Paddle models
A .docx uploaded to either page skips OCR: its text goes line by line to NER and the PII is
replaced by [LABEL] in the Word file itself, keeping its formatting (docx_redact.py).
Models load once at start; one document is processed at a time; nothing is kept after a response.
"""
import base64
import logging
import os
import shutil
import tempfile
import threading
import zipfile
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, HTMLResponse

import chandra_redact as cr
import doc_ocr_pipeline as dop
import line_ner
from docx_redact import docx_paragraphs, redact_docx
from redact import redact_doc

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
SAMPLE = Path(__file__).with_name("sample") / "sample_note.jpg"
MAX_MB = 20

cfg = dop.parse_args(["-"])
cfg.code_versions = None
pipe = dop.DocOCRPipeline(cfg)
lock = threading.Lock()
app = FastAPI()


def _read(path):
    return cv2.imdecode(np.fromfile(str(path), np.uint8), cv2.IMREAD_COLOR)


def _jpg(img, max_side=1400):
    s = max_side / max(img.shape[:2])
    if s < 1:
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 85])[1]
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def _entities(ents):
    return [{k: e[k] for k in ("page", "label", "text", "located")} for e in ents]


def _process_vl(src, work):
    with lock:
        dop.process_document(pipe, src, work, cfg)
        doc = work / src.stem
        ents = redact_doc(doc, pad=3)
    pages = [{"original": _jpg(_read(p)), "masked": _jpg(_read(p.with_name(p.stem + "_redacted.png")))}
             for p in sorted(doc.glob("page_????.png"))]
    return {"text": (doc / f"{src.stem}.txt").read_text("utf-8"), "pages": pages, "entities": _entities(ents)}


def _process_chandra(src, work):
    pages, texts, ents = [], [], []
    for i, img, _ in dop.iter_pages(src, cfg.pdf_dpi):
        long_side = max(img.shape[:2])
        if long_side < cfg.min_long_side:                          # same upscaling as the VL pipeline
            f = cfg.min_long_side / long_side
            img = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC)
        blocks = cr.read_blocks(img)
        with lock:
            masked, text, found = cr.mask_page(img, blocks, cr.visual_words(pipe, img))
        pages.append({"original": _jpg(img), "masked": _jpg(masked)})
        texts.append(text)
        ents += [dict(e, page=i + 1) for e in found]
    return {"text": "\n\n".join(texts), "pages": pages, "entities": _entities(ents)}


def _process_docx(data, name):
    try:
        with lock:
            out, rep = redact_docx(data, images="all", detect=line_ner.detect)
    except (ValueError, KeyError, zipfile.BadZipFile) as e:
        raise HTTPException(400, f"could not read this .docx: {e}")
    text = "\n".join(docx_paragraphs(out).get("word/document.xml", []))
    return {"docx": base64.b64encode(out).decode(), "filename": Path(name).stem + "_redacted.docx",
            "text": text, "pages": [], **rep}


def _handle(file, process):
    work = Path(tempfile.mkdtemp(prefix="ui_"))
    try:
        if file is None:
            return process(SAMPLE, work)
        ext = Path(file.filename or "").suffix.lower()
        if ext not in dop.IMAGE_EXTS | dop.PDF_EXTS | {".docx"}:
            raise HTTPException(400, f"unsupported file type {ext or '(none)'}")
        data = file.file.read(MAX_MB * 2**20 + 1)
        if len(data) > MAX_MB * 2**20:
            raise HTTPException(400, f"file larger than {MAX_MB} MB")
        if ext == ".docx":
            return _process_docx(data, file.filename)
        src = work / f"upload{ext}"
        src.write_bytes(data)
        return process(src, work)
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.post("/run")
def run(file: UploadFile | None = File(None)):
    return _handle(file, _process_vl)


@app.post("/chandra/run")
def run_chandra(file: UploadFile | None = File(None)):
    return _handle(file, _process_chandra)


@app.get("/sample.jpg")
def sample():
    return FileResponse(SAMPLE)


def _page(sub, run_url, nav):
    return PAGE.replace("__SUB__", sub).replace("__RUN__", run_url).replace("__NAV__", nav)


@app.get("/", response_class=HTMLResponse)
def index():
    return _page("Text from PaddleOCR-VL, word boxes from PP-OCRv5.", "/run",
                 '<a href="/chandra">Use Chandra for text</a>')


@app.get("/chandra", response_class=HTMLResponse)
def index_chandra():
    return _page("Text from Chandra, word boxes from PP-OCRv5.", "/chandra/run",
                 '<a href="/">Use PaddleOCR-VL for text</a>')


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Handwriting PII Masking</title>
<style>
:root{--bg:#f7f7f5;--card:#fff;--fg:#1d1d1f;--mute:#6b6b70;--line:#e3e3e0;--acc:#2f5bd3;--accfg:#fff;--chip:#eef1fb}
@media (prefers-color-scheme:dark){:root{--bg:#141416;--card:#1d1d20;--fg:#ececee;--mute:#9a9aa2;--line:#2e2e33;--acc:#6f93ff;--accfg:#0d0d10;--chip:#262a38}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1100px;margin:0 auto;padding:28px 16px 60px}h1{font-size:22px;margin:0 0 4px}p.sub{color:var(--mute);margin:0 0 22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.top{display:grid;grid-template-columns:220px 1fr;gap:18px;align-items:center}
.top img{width:100%;border-radius:8px;border:1px solid var(--line)}
.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
button,label.btn{font:inherit;border:1px solid var(--line);background:var(--card);color:var(--fg);padding:8px 14px;border-radius:8px;cursor:pointer}
button.primary{background:var(--acc);border-color:var(--acc);color:var(--accfg)}button:disabled{opacity:.5;cursor:wait}
input[type=file]{display:none}#fname{color:var(--mute)}#status{margin-top:12px;color:var(--mute);min-height:1.5em}
.pages{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px}.pages figure{margin:0}
.pages img{width:100%;border-radius:8px;border:1px solid var(--line);background:#fff}figcaption{color:var(--mute);font-size:13px;margin-bottom:6px}
h2{font-size:16px;margin:22px 0 8px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
th{color:var(--mute);font-weight:500;font-size:13px}.lab{background:var(--chip);border-radius:6px;padding:2px 8px;font-size:13px}
pre{white-space:pre-wrap;margin:0;font:14px/1.6 ui-monospace,Consolas,monospace}
.nav a{color:var(--acc)}
@media (max-width:700px){.top,.pages{grid-template-columns:1fr}}
</style></head><body><main>
<h1>Handwriting PII Masking</h1>
<p class="sub">OCR a handwritten page, detect names and Indian ID / contact numbers, and black them out on the page.
__SUB__ <span class="nav">__NAV__</span></p>
<div class="card top">
  <img src="/sample.jpg" alt="Sample handwritten note">
  <div>
    <div class="actions">
      <button class="primary" id="runSample">Run on sample</button>
      <label class="btn" for="file">Choose image / PDF / DOCX</label><input type="file" id="file" accept="image/*,.pdf,.tif,.tiff,.docx">
      <button id="runFile" disabled>Run on file</button><span id="fname"></span>
    </div>
    <div id="status">A page takes 10–40 seconds. A .docx is redacted in the Word file itself (names → [PERSON] etc., images masked).</div>
  </div>
</div>
<div id="out"></div>
</main><script>
const $=id=>document.getElementById(id), btns=[$("runSample"),$("runFile")];
$("file").onchange=()=>{const f=$("file").files[0];$("fname").textContent=f?f.name:"";$("runFile").disabled=!f};
$("runSample").onclick=()=>run(null);$("runFile").onclick=()=>run($("file").files[0]);
function el(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
async function run(file){
  btns.forEach(b=>b.disabled=true);$("out").innerHTML="";$("status").textContent="Processing…";const t=Date.now();
  try{const fd=new FormData();if(file)fd.append("file",file);
    const r=await fetch("__RUN__",{method:"POST",body:fd});
    if(!r.ok){let m=await r.text();try{m=JSON.parse(m).detail||m}catch(e){}throw new Error(m)}
    render(await r.json());$("status").textContent=`Done in ${((Date.now()-t)/1000).toFixed(0)} s.`;
  }catch(e){$("status").textContent="Error: "+e.message}
  finally{btns[0].disabled=false;btns[1].disabled=!$("file").files[0]}
}
function renderDocx(j){
  const out=$("out"),bin=atob(j.docx),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const a=el("a");a.href=URL.createObjectURL(new Blob([u],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}));
  a.download=j.filename;const b=el("button","Download "+j.filename);b.className="primary";a.append(b);
  const top=el("div");top.style.marginTop="18px";top.append(a);out.append(top);
  out.append(el("h2",`Replaced (${j.entities.length})`));
  if(j.entities.length){const tb=el("table"),h=el("tr");["Type","Text","Where",""].forEach(x=>h.append(el("th",x)));tb.append(h);
    j.entities.forEach(e=>{const tr=el("tr"),l=el("td"),s=el("span",e.label);s.className="lab";l.append(s);
      tr.append(l,el("td",e.text),el("td",e.part.replace(/^word[/]/,"")),el("td",e.propagated?"repeat of a detected value":""));tb.append(tr)});
    const c=el("div");c.className="card";c.append(tb);out.append(c)}
  out.append(el("h2",`Images (${j.images.length})`));const ci=el("div");ci.className="card";
  if(j.images.length)j.images.forEach(i=>ci.append(el("div",`${i.part||i.target}: ${i.action}`)));else ci.append(el("div","No images."));out.append(ci);
  const notes=[...j.warnings];if(j.attributes_cleared)notes.push(`${j.attributes_cleared} author / alt-text attribute(s) cleared`);
  if(j.removed.length)notes.push("removed: "+j.removed.join(", "));
  if(notes.length){out.append(el("h2","Notes"));const cn=el("div");cn.className="card";notes.forEach(n=>cn.append(el("div",n)));out.append(cn)}
  out.append(el("h2","Redacted text (body)"));const c=el("div");c.className="card";c.append(el("pre",j.text||"(no text)"));out.append(c);
}
function render(j){
  if(j.docx)return renderDocx(j);
  const out=$("out");
  j.pages.forEach((p,i)=>{const g=el("div");g.className="pages";
    [["Original",p.original],["Masked",p.masked]].forEach(([c,src])=>{const f=el("figure");
      f.append(el("figcaption",`${c}${j.pages.length>1?" · page "+(i+1):""}`));const im=el("img");im.src=src;f.append(im);g.append(f)});
    out.append(g)});
  out.append(el("h2",`Detected (${j.entities.length})`));
  if(j.entities.length){const tb=el("table"),h=el("tr");["Type","Text","Page",""].forEach(x=>h.append(el("th",x)));tb.append(h);
    j.entities.forEach(e=>{const tr=el("tr"),l=el("td"),s=el("span",e.label);s.className="lab";l.append(s);
      tr.append(l,el("td",e.text),el("td",e.page),el("td",e.located?"":"not located on page"));tb.append(tr)});
    const c=el("div");c.className="card";c.append(tb);out.append(c)}
  out.append(el("h2","Extracted text"));const c=el("div");c.className="card";c.append(el("pre",j.text||"(no text)"));out.append(c);
}
</script></body></html>"""


# Telangana land-records UI (tg_ui.py) on a second port in this process, sharing the Paddle models above.
# Off unless TG_PORT is set (env.sh sets 8095). A failure there is logged and leaves this UI running.
if os.getenv("TG_PORT"):
    try:
        import tg_ui
        tg_ui.serve_in_thread(pipe, lock, int(os.environ["TG_PORT"]))
    except Exception:
        logging.exception("Telangana UI not started")
