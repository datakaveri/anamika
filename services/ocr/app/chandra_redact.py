"""Mask PII using Chandra's text and Paddle's word boxes.

Chandra (vLLM, OpenAI API) reads the page as layout blocks; NER runs on that text.
Word boxes come from the image, not from a recogniser's spacing:
  1. word count: every PP-OCRv5 line is cut at its clear ink gaps -> one piece per visual word
  2. each piece is read on its own by the PP-OCRv5 recognisers
  3. fuzzy: Chandra words are aligned to the pieces of their block (N:1 and 1:N allowed)
"""
import base64
import html
import json
import os
import re
import urllib.request

import cv2
import numpy as np

from doc_ocr_pipeline import _as_dict, choose_recognition
from ner import detect_entities
from text_align import align_sequences, normalize_token, resolve_alignment, similarity, tokenize_with_spans
from word_boxes import _crop_rect_to_image, _gaps, _projection, _tight, poly_to_bbox, rectify_line

CHANDRA_URL = os.getenv("CHANDRA_URL", "http://localhost:8002/v1/chat/completions")
CHANDRA_MODEL = os.getenv("CHANDRA_MODEL", "chandra-ocr-2")
PROMPT_LAYOUT = ("OCR this image to HTML, arranged as layout blocks. Each layout block should be a div with the "
                 "data-bbox attribute representing the bounding box of the block in [x0, y0, x1, y1] format. "
                 "Bboxes are normalized 0-1000. The data-label attribute is the label for the block.")
# Context + transcription rules: the text must match the ink exactly, because it is aligned to
# PP-OCRv5 word boxes for masking (a transliterated or corrected word cannot be located on the page).
PROMPT = PROMPT_LAYOUT + (
    "\n\nThe image is one page of a public grievance document from India: a complaint, petition, application "
    "or letter written to a government office. It may be handwritten or printed, in Hindi (Devanagari script), "
    "in English, or in both mixed on the same page or line. Transcribe exactly what is written:\n"
    "- Keep every word in the script it is written in. A word written in Devanagari must be output in "
    "Devanagari; never transliterate it into Latin letters and never translate it into English. A word written "
    "in Latin letters must stay in Latin letters; never convert it into Devanagari. English words written in "
    "Devanagari (for example कलेक्टर, आधार कार्ड) stay in Devanagari, and Hindi words written in Latin letters "
    "stay in Latin letters.\n"
    "- Copy names of people, fathers/husbands, villages, places and offices exactly as written, in their "
    "original script and spelling, even if they look misspelt.\n"
    "- Do not translate, summarise, paraphrase, correct spelling or grammar, expand abbreviations, or add any "
    "word that is not on the page.\n"
    "- Copy numbers (phone, Aadhaar, PAN, account, application and ID numbers, dates, pin codes) character by "
    "character, with digits in the script they are written in (Devanagari digits such as ९८७६ stay Devanagari) "
    "and with their spaces, hyphens and slashes as written.\n"
    "- Keep the line breaks of the page: put <br> between the lines inside a block.\n"
    "- If a word is hard to read, give your best reading of its characters in its own script; do not skip it "
    "and do not replace it with a guess of what the writer meant.")
BLOCK_RE = re.compile(r'<div data-bbox="(\d+) (\d+) (\d+) (\d+)"[^>]*>(.*?)</div>', re.S)
WORD_GAP = 0.35            # white gap (x text-body height) that separates two visual words
MAX_MERGE = 5              # Chandra words that may share one piece (tightly spaced print), and vice versa


def _plain(h):
    """Chandra block HTML -> text; a table row stays on one line."""
    h = re.sub(r"<img[^>]*>", "", h)
    h = re.sub(r"</t[dh]>", " ", h)
    h = re.sub(r"<br\s*/?>|</(?:p|li|tr|h\d)>", "\n", h, flags=re.I)
    lines = (" ".join(html.unescape(re.sub(r"<[^>]+>", "", ln)).split()) for ln in h.split("\n"))
    return "\n".join(ln for ln in lines if ln)


def read_blocks(img):
    """[(bbox_px, text)] in Chandra's reading order."""
    b64 = base64.b64encode(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 92])[1]).decode()
    body = {"model": CHANDRA_MODEL, "temperature": 0, "repetition_penalty": 1.25, "max_tokens": 8000,
            "messages": [{"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + b64}},
                {"type": "text", "text": PROMPT}]}]}
    req = urllib.request.Request(CHANDRA_URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    out = json.load(urllib.request.urlopen(req, timeout=300))["choices"][0]["message"]["content"]
    H, W = img.shape[:2]
    blocks = [([int(m[1]) * W / 1000, int(m[2]) * H / 1000, int(m[3]) * W / 1000, int(m[4]) * H / 1000],
               _plain(m[5])) for m in BLOCK_RE.finditer(out)]
    return [b for b in blocks if b[1]] or [([0, 0, W, H], _plain(out))]


def visual_words(pipe, img):
    """PP-OCRv5 lines (loaded doc_ocr pipeline, VL stage off) cut into visual words, each read alone."""
    vl, pipe.vl = pipe.vl, None
    try:
        lines = pipe.process_page(img)[0]["lines"]
    finally:
        pipe.vl = vl
    H, W = img.shape[:2]
    pieces, crops = [], []
    for ln in lines:
        crop, Minv, size, rot = rectify_line(img, np.asarray(ln["polygon"], np.float32))
        ink, cols, body = _projection(crop)
        xs = np.where(cols)[0]
        if not len(xs):
            continue
        lo, hi = int(xs[0]), int(xs[-1]) + 1
        b = [lo] + [(g0 + g1) / 2 for g0, g1 in _gaps(cols, lo, hi) if g1 - g0 >= WORD_GAP * body] + [hi]
        for a, c in zip(b, b[1:]):
            r = _tight(ink, a, c, crop.shape[0])
            poly = _crop_rect_to_image(r, Minv, size, rot, W, H)
            pieces.append({"polygon": poly.tolist(), "bbox": poly_to_bbox(poly)})
            crops.append(crop[int(r[1]):int(r[3]), int(r[0]):int(r[2])])
    cands = [dict() for _ in crops]
    for tag, rec in pipe.recs:
        for c, r in zip(cands, rec.predict(crops, batch_size=pipe.cfg.rec_batch_size)):
            r = _as_dict(r)
            c[tag] = (str(r.get("rec_text", "") or "").strip(), float(r.get("rec_score", 0.0) or 0.0))
    for p, c in zip(pieces, cands):
        p["text"] = choose_recognition(c, [t for t, _ in pipe.recs])[0]
        p["norm"] = normalize_token(p["text"].replace(" ", ""))
    return [p for p in pieces if p["norm"]]


def _search(norm, words, max_run=4, min_sim=0.6):
    """Page-wide best run of consecutive pieces for text the block alignment could not place."""
    best, run = min_sim, []
    for i in range(len(words)):
        for k in range(1, max_run + 1):
            s = similarity(norm, "".join(w["norm"] for w in words[i:i + k]))
            if s >= best:
                best, run = s, words[i:i + k]
    return run


def mask_page(img, blocks, words, pad=3):
    """-> (masked image, page text, entities with 'located')."""
    H, W = img.shape[:2]
    mx, my = 0.01 * W, 0.01 * H                                   # words may poke out of a block box
    text, toks = "", []
    for (x0, y0, x1, y1), t in blocks:
        text += "\n\n" if text else ""
        tk = tokenize_with_spans(t, base_offset=len(text))
        text += t
        inside = [w for w in words if x0 - mx <= (w["bbox"][0] + w["bbox"][2]) / 2 <= x1 + mx
                  and y0 - my <= (w["bbox"][1] + w["bbox"][3]) / 2 <= y1 + my]
        a, b = [x["norm"] for x in tk], [w["norm"] for w in inside]
        for x, mt in zip(tk, resolve_alignment(align_sequences(a, b, max_merge=MAX_MERGE), len(a), a, b)):
            x["polys"] = [inside[j]["polygon"] for j in mt["b"]]
            x["sure"] = mt["type"].startswith(("exact", "fuzzy"))  # text-backed match, not by position
            x["block"] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
        toks += tk
    out, ents = img.copy(), []
    for e in detect_entities(text):
        hit = [x for x in toks if x["start"] < e["end"] and x["end"] > e["start"]]
        polys = [p for x in hit for p in x["polys"]]
        unsure = [x for x in hit if not x["sure"]]
        found = _search("".join(x["norm"] for x in hit), words) if unsure else []
        polys += [w["polygon"] for w in found]                   # not found: reported as not located, no block mask
        located = bool(hit) and (not unsure or bool(found))
        for p in polys:                                           # one at a time: overlaps must not cancel
            cv2.fillPoly(out, [np.int32(p)], (0, 0, 0))
            cv2.polylines(out, [np.int32(p)], True, (0, 0, 0), 2 * pad)
        ents.append({**e, "located": located})
    return out, text, ents
