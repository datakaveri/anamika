"""Telangana land-records flows (UI: tg_ui.py, port 8095). Items are outlined on the page, never filled.

  flow 1  IDs   Chandra 2 (vLLM :8002) + prompt "ids" -> JSON boxes for Aadhaar / PAN / mobile
  flow 2  QR    OpenCV QR detector only, no model
  flow 3  SRO   Chandra 2 + prompt "sro" -> JSON boxes for the registering officer's sign/name/seal
  flow 4  std   Chandra 2 layout prompt + "std" rules -> text blocks; PP-OCRv5 det + te/en rec (already
                loaded Paddle models, $PADDLE_PDX_CACHE_HOME) -> word boxes; rules mark only Aadhaar,
                PAN, phone and SRO details/sign/seal. No name NER. QR comes from flow 2.
Prompts: tg_prompts.yaml (default tg_prompts.default.yaml). Boxes are page fractions (0-1).
"""
import base64
import json
import re
import shutil
import time
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import yaml

import chandra_redact as cr
from doc_ocr_pipeline import _as_dict, choose_recognition
from ner import AADHAAR_RE, EXTRA_RULES, RULES, verhoeff_ok
from text_align import align_sequences, normalize_token, resolve_alignment, tokenize_with_spans
from word_boxes import _crop_rect_to_image, _gaps, _projection, _tight, poly_to_bbox, rectify_line

HERE = Path(__file__).parent
PROMPTS, DEFAULTS, HISTORY = HERE / "tg_prompts.yaml", HERE / "tg_prompts.default.yaml", HERE / "tg_prompts_history"
TE_REC = "te_PP-OCRv5_mobile_rec"            # Telugu reader, $PADDLE_PDX_CACHE_HOME/official_models
EN_REC = "en_PP-OCRv5_mobile_rec"            # English reader, shared with the 8090 UI
TE_DIGITS = str.maketrans("౦౧౨౩౪౫౬౭౮౯", "0123456789")


# ---- prompt document ------------------------------------------------------------------------------
def load_prompts():
    return yaml.safe_load((PROMPTS if PROMPTS.exists() else DEFAULTS).read_text("utf-8"))


def save_prompts(p):
    """Write tg_prompts.yaml; the version it replaces goes to tg_prompts_history/."""
    if PROMPTS.exists():
        HISTORY.mkdir(exist_ok=True)
        shutil.copy(PROMPTS, HISTORY / time.strftime("tg_prompts_%Y%m%d_%H%M%S.yaml"))
    PROMPTS.write_text(yaml.safe_dump({k: p[k] for k in ("base", "ids", "sro", "std")},
                                      allow_unicode=True, sort_keys=False, width=1000), "utf-8")


def reset_prompts():
    save_prompts(yaml.safe_load(DEFAULTS.read_text("utf-8")))


# ---- Chandra --------------------------------------------------------------------------------------
def chandra(img, prompt, max_tokens):
    """One page + one prompt -> raw answer (same request as chandra_redact.read_blocks)."""
    b64 = base64.b64encode(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 92])[1]).decode()
    body = {"model": cr.CHANDRA_MODEL, "temperature": 0, "repetition_penalty": 1.25, "max_tokens": max_tokens,
            "messages": [{"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + b64}},
                {"type": "text", "text": prompt}]}]}
    req = urllib.request.Request(cr.CHANDRA_URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=300))["choices"][0]["message"]["content"]


def _json_list(raw):
    """Model answer -> (list, error). Accepts ```json fences and text around the list."""
    s = re.sub(r"^```(?:json)?|```$", "", raw.strip(), flags=re.M).strip()
    for cand in (s, s[s.find("["):s.rfind("]") + 1] if "[" in s else ""):
        try:
            v = json.loads(cand)
            return (v if isinstance(v, list) else [v]), None
        except (ValueError, TypeError):
            pass
    return [], "answer is not JSON" + (" (looks like layout HTML)" if "data-bbox" in raw else "")


def _box1000(b):
    """bbox on 0-1000 (list, or a string such as "83 75 194 90" as Chandra often writes) -> fractions."""
    v = re.findall(r"-?\d+(?:\.\d+)?", b if isinstance(b, str) else json.dumps(b))
    if len(v) < 4:
        return None
    x0, y0, x1, y1 = [min(1.0, max(0.0, float(x) / 1000)) for x in v[:4]]
    return [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)] if x1 != x0 and y1 != y0 else None


def _model_items(raw, flow, label_key, labels, text_key):
    """Chandra JSON -> items. Chandra often ignores the task and lists its layout blocks instead
    (type "Text", "Image", ...): those are kept as BLOCK:<type>, unticked, so the boxes stay visible."""
    items, err = _json_list(raw)
    out, n_other = [], 0
    for it in items:
        if not isinstance(it, dict):
            continue
        lab = str(it.get(label_key) or it.get("type") or "").upper()
        ok = lab in labels
        n_other += not ok
        out.append({"flow": flow, "label": labels[lab] if ok else "BLOCK:" + (lab.title() or "?"),
                    "text": str(it.get(text_key) or it.get("text") or ""), "box": _box1000(it.get("bbox") or []),
                    "model_line": it.get("line"), "confidence": it.get("confidence"), "on": ok, "source": "Chandra"})
    if n_other and not err:
        err = f"did not follow the prompt: {n_other} of {len(out)} item(s) are Chandra layout blocks (shown unticked)"
    return out, err


def flow_ids(img, P):
    """Flow 1: prompt base + ids; value format checked by the same rules as flow 4 (shown, not filtered)."""
    raw = chandra(img, P["base"] + "\n\n" + P["ids"], 2000)
    labels = {"AADHAAR": "AADHAAR", "PAN": "PAN", "MOBILE": "PHONE", "PHONE": "PHONE"}
    items, err = _model_items(raw, 1, "type", labels, "value")
    for it in items:
        if not it["label"].startswith("BLOCK:"):
            it["check"] = "format ok" if any(s["label"] == it["label"] for s in id_spans(it["text"])) else "format fails"
    return items, raw, err


def flow_sro(img, P):
    """Flow 3: prompt base + sro."""
    raw = chandra(img, P["base"] + "\n\n" + P["sro"], 2000)
    parts = {k: "SRO_" + k for k in ("SIGNATURE", "NAME", "DESIGNATION", "LOCATION", "SEAL")}
    items, err = _model_items(raw, 3, "part", parts, "text")
    return items, raw, err


# ---- flow 2: QR (OpenCV) --------------------------------------------------------------------------
def flow_qr(img):
    """Both OpenCV QR detectors; detection only, nothing decoded. Overlapping finds are merged."""
    H, W = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    found = []
    for det in (cv2.QRCodeDetectorAruco(), cv2.QRCodeDetector()):
        try:
            ok, pts = det.detectMulti(gray)
        except cv2.error:
            continue
        for p in (pts if ok and pts is not None else []):
            p = np.asarray(p, np.float32).reshape(-1, 2)
            b = [float(v) for v in (p[:, 0].min() / W, p[:, 1].min() / H, p[:, 0].max() / W, p[:, 1].max() / H)]
            if not any(_iou(b, f["box"]) > 0.3 for f in found):
                found.append({"flow": 2, "label": "QR", "text": "QR code", "box": b, "source": "OpenCV",
                              "polys": [(p / [W, H]).astype(float).tolist()]})
    return found


def _iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - ix
    return ix / u if u > 0 else 0


# ---- flow 4: rules --------------------------------------------------------------------------------
MASKED_AADHAAR = re.compile(r"(?<![\w])[Xx*]{4}[ -]?[Xx*]{4}[ -]?\d{4}(?!\d)")
SRO_RE = re.compile(                                        # registering officer designations, en + te
    r"(?i)\b(?:(?:joint|jt\.?|additional|addl\.?|district|dist\.?)\s*)?sub[\s.-]*registrar\b|"
    r"\bdistrict\s+registrar\b|\bregistering\s+officer\b|\bS\.?\s?R\.?\s?O\b|"
    r"(?:(?:సబ్|ఉప|జాయింట్|అదనపు|జిల్లా)\s*)?రిజి[సష]్ట్రా(?:ర్|రు)|రిజిస్టరింగ్\s*(?:ఆఫీసర్|అధికారి)")
SRO_ALT = re.compile(r"(?i)registrar|registering|\bS\.?R\.?O\b|రిజి[సష]్ట్రా")
SIGN_LINES, SIGN_EXTRA_CHARS = 8, 25           # sign block: <= 8 lines, one = designation + <= 25 chars
SIGN_INK = 0.003                               # dark-pixel share that counts as a signature above the block
_RANK = {"AADHAAR": 0, "PAN": 1, "PHONE": 2}


def id_spans(text):
    """Aadhaar (checksum, or XXXX XXXX 1234), PAN, phone (6-9 start, or after a phone label). Telugu digits ok."""
    t = text.translate(TE_DIGITS)                            # same length: spans stay valid
    hits = []
    for m in AADHAAR_RE.finditer(t):
        d = [int(c) for c in m.group() if c.isdigit()]
        if d[0] > 1 and verhoeff_ok(d):
            hits.append((m.span(), "AADHAAR"))
    hits += [(m.span(), "AADHAAR") for m in MASKED_AADHAAR.finditer(t)]
    hits += [(m.span(), "PAN") for m in RULES["PAN"].finditer(t)]
    hits += [(m.span(), "PHONE") for m in RULES["PHONE"].finditer(t) if re.sub(r"\D", "", m.group())[-10] in "6789"]
    hits += [(m.span("v" if "v" in rx.groupindex else 0), "PHONE") for lab, rx in EXTRA_RULES if lab == "PHONE"
             for m in rx.finditer(t)]
    out = []
    for (a, b), lab in sorted(hits, key=lambda h: (h[0][0], _RANK[h[1]])):
        if out and a < out[-1]["end"]:
            out[-1]["end"] = max(out[-1]["end"], b)
        else:
            out.append({"start": a, "end": b, "label": lab})
    return [dict(s, text=text[s["start"]:s["end"]]) for s in out]


# ---- flow 4: Chandra blocks + Paddle word boxes ---------------------------------------------------
def std_prompt(P, intro):
    return cr.PROMPT_LAYOUT + "\n\n" + (P["base"] + "\n\n" if intro else "") + P["std"]


def read_blocks(raw, W, H):
    """Layout HTML -> [(bbox_px, text, image_alts)], as chandra_redact.read_blocks."""
    blocks = [([int(m[1]) * W / 1000, int(m[2]) * H / 1000, int(m[3]) * W / 1000, int(m[4]) * H / 1000],
               cr._plain(m[5]), [(cr.ALT_RE.search(t) or [None, ""])[1] for t in cr.IMG_RE.findall(m[5])])
              for m in cr.BLOCK_RE.finditer(raw)]
    return [b for b in blocks if b[1] or b[2]] or [([0, 0, W, H], cr._plain(raw), [])]


def word_pieces(pipe, recs, img):
    """PP-OCRv5 lines (shared pipe, VL off) cut into visual words, each read by te + en (cr.visual_words
    with our readers). -> (pieces, line boxes in px)."""
    vl, pipe.vl = pipe.vl, None
    try:
        lines = pipe.process_page(img)[0]["lines"]
    finally:
        pipe.vl = vl
    H, W = img.shape[:2]
    pieces, crops, line_boxes = [], [], []
    for ln in lines:
        poly = np.asarray(ln["polygon"], np.float32)
        line_boxes.append(poly_to_bbox(poly))
        crop, Minv, size, rot = rectify_line(img, poly)
        ink, cols, body = _projection(crop)
        xs = np.where(cols)[0]
        if not len(xs):
            continue
        lo, hi = int(xs[0]), int(xs[-1]) + 1
        b = [lo] + [(g0 + g1) / 2 for g0, g1 in _gaps(cols, lo, hi) if g1 - g0 >= cr.WORD_GAP * body] + [hi]
        for a, c in zip(b, b[1:]):
            r = _tight(ink, a, c, crop.shape[0])
            p = _crop_rect_to_image(r, Minv, size, rot, W, H)
            pieces.append({"polygon": p.tolist(), "bbox": poly_to_bbox(p)})
            crops.append(crop[int(r[1]):int(r[3]), int(r[0]):int(r[2])])
    cands = [dict() for _ in crops]
    for tag, rec in recs:
        for c, r in zip(cands, rec.predict(crops, batch_size=pipe.cfg.rec_batch_size)):
            r = _as_dict(r)
            c[tag] = (str(r.get("rec_text", "") or "").strip(), float(r.get("rec_score", 0.0) or 0.0))
    for p, c in zip(pieces, cands):
        p["text"] = choose_recognition(c, [t for t, _ in recs])[0]
        p["norm"] = normalize_token(p["text"].replace(" ", ""))
    return [p for p in pieces if p["norm"]], line_boxes


def _place(blocks, words, W, H):
    """Align Chandra text to word pieces (as chandra_redact.mask_page). -> (text, tokens, block meta)."""
    mx, my = 0.01 * W, 0.01 * H
    text, toks, meta = "", [], []
    for bi, (bbox, t, alts) in enumerate(blocks):
        x0, y0, x1, y1 = bbox
        m = {"bbox": bbox, "text": t, "alts": alts, "start": len(text) + (2 if text and t else 0), "words": []}
        meta.append(m)
        if not t:
            continue
        text += "\n\n" if text else ""
        tk = tokenize_with_spans(t, base_offset=len(text))
        text += t
        inside = [w for w in words if x0 - mx <= (w["bbox"][0] + w["bbox"][2]) / 2 <= x1 + mx
                  and y0 - my <= (w["bbox"][1] + w["bbox"][3]) / 2 <= y1 + my]
        m["words"] = inside
        a, b = [x["norm"] for x in tk], [w["norm"] for w in inside]
        for x, mt in zip(tk, resolve_alignment(align_sequences(a, b, max_merge=cr.MAX_MERGE), len(a), a, b)):
            x["polys"] = [inside[j]["polygon"] for j in mt["b"]]
            x["sure"] = mt["type"].startswith(("exact", "fuzzy"))
            x["bi"] = bi
        toks += tk
    return text, toks, meta


def _locate(span, toks, meta, words):
    """Span -> (polygons px, how). Fallbacks as chandra_redact.mask_page: nearby words, then line band."""
    hit = [x for x in toks if x["start"] < span["end"] and x["end"] > span["start"]]
    if not hit:
        return [], "not located"
    polys = [p for x in hit for p in x["polys"]]
    norm = "".join(x["norm"] for x in hit)
    if all(x["sure"] for x in hit) and polys:
        return polys, "words"
    found = cr._search(norm, words)
    if found:
        return polys + [w["polygon"] for w in found], "words"
    blk = meta[hit[0]["bi"]]
    near = cr._search(norm, blk["words"], max_run=cr.MAX_MERGE + 1, min_sim=cr.FALLBACK_SIM)
    if near:
        return polys + [w["polygon"] for w in near], "nearby words"
    s0, s1 = span["start"] - blk["start"], span["end"] - blk["start"]
    return polys + [cr._line_band(blk["bbox"], blk["text"], max(0, s0), min(len(blk["text"]), s1))], "line"


def _alt_kind(alt, near):
    """Image description -> SRO_SEAL / SRO_SIGNATURE / None. Next to a sign block any ink counts as
    the signature (Chandra may call it "wavy ink mark"); photos, thumbs and QR codes never count."""
    a = alt.lower()
    if re.search(r"thumb|finger|photo|face|portrait|person|qr|barcode", a):
        return None                                          # endorsement photos / thumbs stay unmarked
    if re.search(r"seal|stamp|emblem", a):
        return "SRO_SEAL"
    if re.search(r"signature|signed|sign\b|initial", a) or near:
        return "SRO_SIGNATURE"
    return None


def _xov(a, b):
    return min(a[2], b[2]) - max(a[0], b[0]) > 0


def _sign_block(t):
    """Officer's sign block: few short lines, one of them mostly the designation
    ("Sub-Registrar", "(name)\\nJoint Sub-Registrar\\nKukatpally"). A body sentence naming the SRO is not."""
    lines = [ln.strip() for ln in t.split("\n") if ln.strip()]
    if not lines or len(lines) > SIGN_LINES:                 # no length cap: Chandra may add a long remark line
        return False
    return any((m := SRO_RE.search(ln)) and len(ln) - len(m.group()) <= SIGN_EXTRA_CHARS for ln in lines)


def _near_above(img_box, blk_box, H):
    """Image just above (up to 2.5 block heights) or beside the sign block, overlapping it in x."""
    h = blk_box[3] - blk_box[1]
    return _xov(img_box, blk_box) and blk_box[1] - 2.5 * h - 0.03 * H <= img_box[3] and img_box[1] <= blk_box[3] + 0.03 * H


def _ink_above(gray, blk_box):
    """No signature image from Chandra: the area above the sign block, if it has ink. -> rect or None."""
    x0, y0, x1, y1 = blk_box
    H, W = gray.shape
    lh = (y1 - y0) / 3
    r = [max(0, x0 - 0.2 * (x1 - x0)), max(0, y0 - 3 * lh), min(W, x1 + 0.2 * (x1 - x0)), y0]
    crop = gray[int(r[1]):int(r[3]), int(r[0]):int(r[2])]
    return r if crop.size and (crop < 128).mean() > SIGN_INK else None


def flow_std(img, P, intro, pipe, recs, lock):
    """Flow 4. -> (items, page text, raw, line boxes px)."""
    H, W = img.shape[:2]
    raw = chandra(img, std_prompt(P, intro), 8000)
    blocks = read_blocks(raw, W, H)
    with lock:                                               # Paddle is shared with the 8090 UI
        words, line_boxes = word_pieces(pipe, recs, img)
    text, toks, meta = _place(blocks, words, W, H)
    items = []

    def add(label, txt, polys, how, on=True):
        items.append({"flow": 4, "label": label, "text": txt, "polys": polys, "how": how, "on": on,
                      "source": "Chandra + Paddle" if how in ("words", "nearby words") else "Chandra block"})

    for s in id_spans(text):
        polys, how = _locate(s, toks, meta, words)
        add(s["label"], s["text"], polys, how)
    def rect(b):
        return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]

    sign = []                                                # officer's sign blocks: designation + name + place
    for m in meta:
        t = m["text"]
        if any(re.search(r"(?i)seal|stamp", a) for a in m["alts"]):
            continue                                         # a seal's own text: the seal is marked below
        if t and _sign_block(t):
            sign.append(m)
            add("SRO_DETAILS", t, [rect(m["bbox"])], "block")
        elif t:                                              # SRO named inside body text: unticked by default
            for mm in SRO_RE.finditer(t):
                s = {"start": m["start"] + mm.start(), "end": m["start"] + mm.end()}
                polys, how = _locate(s, toks, meta, words)
                add("SRO_MENTION", mm.group(), polys, how, on=False)
    signed = set()                                           # sign blocks that got a signature image
    for m in meta:                                           # officer's signature / seal images
        b = m["bbox"]
        if not m["alts"] or (b[2] - b[0]) * (b[3] - b[1]) > cr.IMAGE_BLOCK_MAX_AREA * W * H:
            continue
        near = [k for k, s in enumerate(sign) if s is m or _near_above(b, s["bbox"], H)]
        for alt in m["alts"]:
            kind = _alt_kind(alt, bool(near))
            if kind and (near or SRO_ALT.search(alt)):
                add(kind, alt, [rect(b)], "block")
                signed.update(near if kind == "SRO_SIGNATURE" else [])
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    for k, s in enumerate(sign):                             # no signature image: inked area above the block
        r = None if k in signed else _ink_above(gray, s["bbox"])
        if r:
            add("SRO_SIGNATURE", "ink above the sign block", [rect(r)], "area above block")
    for it in items:                                         # px -> page fractions, kept on the page
        it["polys"] = [[[min(1.0, max(0.0, float(x) / W)), min(1.0, max(0.0, float(y) / H))] for x, y in p]
                       for p in it["polys"]]
        it["box"] = _bounds(it["polys"])
    whole = [it["box"] for it in items if it["label"] in ("SRO_DETAILS", "SRO_SEAL") and it["box"]]
    items = [it for it in items if not (it["label"] == "SRO_MENTION" and it["box"] and any(  # inside a marked block
        w[0] <= (it["box"][0] + it["box"][2]) / 2 <= w[2] and w[1] <= (it["box"][1] + it["box"][3]) / 2 <= w[3]
        for w in whole))]
    return items, text, raw, [[b[0] / W, b[1] / H, b[2] / W, b[3] / H] for b in line_boxes]


def _bounds(polys):
    pts = [pt for p in polys for pt in p]
    if not pts:
        return None
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return [min(xs), min(ys), max(xs), max(ys)]


def line_numbers(items, line_boxes):
    """Line number (top to bottom; lines at the same height share a number) from PP-OCR line boxes."""
    if not line_boxes:
        return
    hs = sorted(b[3] - b[1] for b in line_boxes)
    tol = 0.5 * hs[len(hs) // 2]
    rows = []                                                # y centre of each visual row
    for c in sorted((b[1] + b[3]) / 2 for b in line_boxes):
        if not rows or c - rows[-1] > tol:
            rows.append(c)
    for it in items:                                         # only items that sit on a text line get one
        b = it.get("box")
        if b and any(lb[1] < b[3] and b[1] < lb[3] for lb in line_boxes):
            c = (b[1] + b[3]) / 2
            it["line"] = 1 + min(range(len(rows)), key=lambda i: abs(rows[i] - c))
