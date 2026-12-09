#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
doc_ocr_pipeline.py
===================
Raw-model document pipeline (no PPStructure / PaddleOCRVL pipeline wrappers):

    PP-DocLayoutV3 (LayoutDetection module)      -> block boxes + labels
    PP-OCRv5 det   (TextDetection module)        -> line polygons
    PP-OCRv5 rec   (TextRecognition module)      -> line text (1 or 2 rec models)
    word_boxes.py                                -> word polygons inside each line
    geometry                                     -> block -> line -> word hierarchy
    PaddleOCR-VL   (transformers, per block)     -> final text (.txt)
    text_align.py                                -> VL word  <->  v5 word mapping

Outputs per page:  page_XXXX.json  page_XXXX.txt  page_XXXX.png  [page_XXXX_vis.jpg]
Outputs per doc :  <stem>.txt (all pages)  index.json

Every VL word in the JSON carries its char offsets in the .txt file, the v5 word
ids it maps to, and the resulting bbox -> the search tool can highlight any word
taken from the VL text file even though the two models read it differently.

Inputs: image file(s), folder(s), PDF(s), multi-page TIFF(s), glob patterns.
"""
from __future__ import annotations

__version__ = "2026-10-01.r15"

import argparse
import unicodedata
import glob
import json
import logging
import sys
import time
from dataclasses import dataclass, field
from itertools import zip_longest
from pathlib import Path
from typing import List, Optional

import cv2
import numpy as np
from PIL import Image, ImageSequence

from text_align import (align_sequences, fuse_readings, normalize_token, resolve_alignment,
                        tokenize_with_spans)
from word_boxes import (merge_words, poly_to_bbox, rectify_line, split_line_into_words,
                        split_multiline_box, split_word)

log = logging.getLogger("doc_ocr")

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp", ".jp2"}
PDF_EXTS = {".pdf"}

VL_PROMPTS = {
    "table": "Table Recognition:",
    "formula": "Formula Recognition:",
    "display_formula": "Formula Recognition:",
    "inline_formula": "Formula Recognition:",
    "chart": "Chart Recognition:",
    "seal": "Seal Recognition:",
}
DEFAULT_PROMPT = "OCR:"
NO_ALIGN_LABELS = {"formula", "display_formula", "inline_formula", "chart"}
VISUAL_LABELS = {"image", "figure", "header_image", "footer_image", "chart"}


# --------------------------------------------------------------------------- #
# Small helpers
# --------------------------------------------------------------------------- #
def r1(x):
    return round(float(x), 1)


def bbox_area(b):
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def inter_area(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    return w * h if w > 0 and h > 0 else 0.0


def union_bbox(boxes):
    boxes = [b for b in boxes if b]
    if not boxes:
        return None
    return [min(b[0] for b in boxes), min(b[1] for b in boxes),
            max(b[2] for b in boxes), max(b[3] for b in boxes)]


def _as_dict(res):
    """PaddleOCR 3.x results are dict-like; fall back to .json if needed."""
    if hasattr(res, "keys"):
        return res
    j = getattr(res, "json", None)
    if isinstance(j, dict):
        return j.get("res", j)
    return dict(res)


def _first(gen):
    for r in gen:
        return _as_dict(r)
    return {}


def _build_paddle_module(cls, model_name, model_dir, device, **kw):
    kwargs = {k: v for k, v in kw.items() if v is not None}
    if model_name:
        kwargs["model_name"] = model_name
    if model_dir:
        kwargs["model_dir"] = model_dir
    if device:
        kwargs["device"] = device
    return cls(**kwargs)


def imread_unicode(path):
    data = np.fromfile(str(path), dtype=np.uint8)
    img = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError(f"cannot decode image {path}")
    return img


def imwrite_unicode(path, img, params=None):
    ext = Path(path).suffix or ".png"
    ok, buf = cv2.imencode(ext, img, params or [])
    if not ok:
        raise IOError(f"cannot encode {path}")
    buf.tofile(str(path))


# --------------------------------------------------------------------------- #
# Data containers
# --------------------------------------------------------------------------- #
@dataclass
class Line:
    poly: np.ndarray
    det_score: float
    text: str = ""
    rec_score: float = -1.0
    rec_model: str = ""
    words: list = field(default_factory=list)
    crop_info: Optional[tuple] = field(default=None, repr=False)   # (crop, Minv, size, rotated)

    @property
    def bbox(self):
        return poly_to_bbox(self.poly)


@dataclass
class Block:
    bbox: list
    label: str
    score: float
    poly: Optional[list] = None
    model_order: Optional[float] = None
    synthetic: bool = False
    lines: List[Line] = field(default_factory=list)
    vl_prompt: str = ""
    vl_text: str = ""


# --------------------------------------------------------------------------- #
# PaddleOCR-VL (raw transformers model)
# --------------------------------------------------------------------------- #
def _patch_transformers_rope():
    """transformers 5.x removed the 'default' entry of ROPE_INIT_FUNCTIONS, which the
    PaddleOCR-VL remote code (modeling_paddleocr_vl.py, written for 4.x) still uses.
    Put a standard RoPE initialiser back under that name."""
    try:
        import torch
        from transformers import modeling_rope_utils as mru
    except Exception:
        return
    funcs = getattr(mru, "ROPE_INIT_FUNCTIONS", None)
    if funcs is None or "default" in funcs:
        return

    def _default_rope(config=None, device=None, seq_len=None, **kwargs):
        rp = getattr(config, "rope_parameters", None) or {}
        base = rp.get("rope_theta", getattr(config, "rope_theta", 10000.0))
        partial = rp.get("partial_rotary_factor", getattr(config, "partial_rotary_factor", 1.0))
        head_dim = getattr(config, "head_dim", None) or \
            config.hidden_size // config.num_attention_heads
        dim = int(head_dim * partial)
        inv_freq = 1.0 / (base ** (torch.arange(0, dim, 2, dtype=torch.int64)
                                   .to(device=device, dtype=torch.float) / dim))
        return inv_freq, 1.0

    funcs["default"] = _default_rope
    log.info("patched transformers ROPE_INIT_FUNCTIONS['default'] for PaddleOCR-VL remote code")


class PaddleOCRVL:
    def __init__(self, model_path, device="cuda", dtype="auto", max_new_tokens=2048):
        import torch
        import transformers
        from transformers import AutoProcessor

        self.torch = torch
        self.device = device
        if dtype == "auto":
            self.dtype = torch.bfloat16 if device.startswith("cuda") else torch.float32
        else:
            self.dtype = getattr(torch, dtype)
        self.max_new_tokens = max_new_tokens
        major = int(transformers.__version__.split(".")[0])
        dtype_kw = {"dtype": self.dtype} if major >= 5 else {"torch_dtype": self.dtype}

        # 1) built-in transformers implementation, 2) folder's remote code (+ patch)
        attempts = [("AutoModelForImageTextToText", False),
                    ("AutoModelForImageTextToText", True),
                    ("AutoModelForCausalLM", True)]
        model, errors = None, []
        for loader, remote in attempts:
            cls = getattr(transformers, loader, None)
            if cls is None:
                continue
            if remote:
                _patch_transformers_rope()
            try:
                model = cls.from_pretrained(model_path, trust_remote_code=remote, **dtype_kw)
                log.info("PaddleOCR-VL loaded with %s (trust_remote_code=%s)", loader, remote)
                self.remote = remote
                break
            except Exception as e:
                errors.append(f"{loader}(remote={remote}): {type(e).__name__}: {e}")
                log.debug("VL load attempt failed", exc_info=True)
        if model is None:
            raise RuntimeError("Could not load PaddleOCR-VL from %s\n  %s"
                               % (model_path, "\n  ".join(errors)))
        self.model = model.to(device).eval()
        try:
            self.processor = AutoProcessor.from_pretrained(model_path, trust_remote_code=self.remote)
        except Exception:
            self.processor = AutoProcessor.from_pretrained(model_path, trust_remote_code=True)

    def _inputs(self, image, prompt):
        messages = [{"role": "user", "content": [
            {"type": "image", "image": image},
            {"type": "text", "text": prompt}]}]
        try:
            inputs = self.processor.apply_chat_template(
                messages, tokenize=True, add_generation_prompt=True,
                return_dict=True, return_tensors="pt")
        except Exception:  # older remote-code processors
            text = self.processor.apply_chat_template(
                messages, tokenize=False, add_generation_prompt=True)
            inputs = self.processor(text=[text], images=[image], return_tensors="pt")
        out = {}
        for k, v in inputs.items():
            if hasattr(v, "to"):
                v = v.to(self.device, dtype=self.dtype) if v.is_floating_point() else v.to(self.device)
            out[k] = v
        return out

    def __call__(self, image: Image.Image, prompt: str, max_new_tokens=None,
                 repetition_penalty=1.05) -> str:
        with self.torch.inference_mode():
            inputs = self._inputs(image, prompt)
            out = self.model.generate(**inputs,
                                      max_new_tokens=int(max_new_tokens or self.max_new_tokens),
                                      do_sample=False, use_cache=True,
                                      repetition_penalty=repetition_penalty)
            gen = out[:, inputs["input_ids"].shape[-1]:]
            return self.processor.batch_decode(gen, skip_special_tokens=True)[0].strip()


# --------------------------------------------------------------------------- #
# Reading order
# --------------------------------------------------------------------------- #
def xycut_order(bboxes, tol=2.0):
    order = []

    def split(ids, a0, a1):
        ids = sorted(ids, key=lambda i: bboxes[i][a0])
        groups, cur, end = [], [ids[0]], bboxes[ids[0]][a1]
        for i in ids[1:]:
            if bboxes[i][a0] >= end - tol:
                groups.append(cur)
                cur, end = [i], bboxes[i][a1]
            else:
                cur.append(i)
                end = max(end, bboxes[i][a1])
        groups.append(cur)
        return groups

    def rec(ids):
        if len(ids) <= 1:
            order.extend(ids)
            return
        for a0, a1 in ((1, 3), (0, 2)):         # horizontal cut first, then vertical
            g = split(ids, a0, a1)
            if len(g) > 1:
                for sub in g:
                    rec(sub)
                return
        order.extend(sorted(ids, key=lambda i: (bboxes[i][1], bboxes[i][0])))

    if bboxes:
        rec(list(range(len(bboxes))))
    return order


# Unicode blocks of the Indic scripts that share Devanagari's (ISCII) layout:
# Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam.
_INDIC_ALIGNED = (0x0980, 0x0D80)


def script_profile(text):
    """Counts letters per script group: devanagari, latin, aligned indic, foreign."""
    import unicodedata as _ud
    prof = {"devanagari": 0, "latin": 0, "indic": 0, "foreign": 0}
    for ch in text:
        if _ud.category(ch)[0] not in "LM":
            continue
        cp = ord(ch)
        if 0x0900 <= cp <= 0x097F or 0xA8E0 <= cp <= 0xA8FF:
            prof["devanagari"] += 1
        elif cp < 0x0250:
            prof["latin"] += 1
        elif _INDIC_ALIGNED[0] <= cp < _INDIC_ALIGNED[1]:
            prof["indic"] += 1
        else:
            prof["foreign"] += 1
    return prof


def indic_to_devanagari(text):
    """PaddleOCR-VL sometimes writes Hindi handwriting in Bengali / Tamil / ... letters.
    These scripts share Devanagari's code layout, so map them back letter by letter
    (digits of those scripts become ASCII digits)."""
    out = []
    for ch in text:
        cp = ord(ch)
        if _INDIC_ALIGNED[0] <= cp < _INDIC_ALIGNED[1]:
            off = (cp - 0x0900) % 0x80
            if 0x66 <= off <= 0x6F:
                out.append(str(off - 0x66))
            else:
                out.append(chr(0x0900 + off))
        else:
            out.append(ch)
    return "".join(out)


def otsl_to_text(text):
    """PaddleOCR-VL table output (<fcel>/<ecel>/<lcel>/<nl> tokens) -> plain rows."""
    import re as _re
    if "<fcel>" not in text and "<nl>" not in text:
        return text
    rows = []
    for row in text.split("<nl>"):
        cells = [c.strip() for c in _re.split(r"<[a-z]{3,5}>", row)]
        cells = [c for c in cells if c]
        if cells:
            rows.append(" | ".join(cells))
    return "\n".join(rows)


def clean_repetitions(text, max_repeat=2):
    """Cut generation loops: a chunk (2-40 chars) repeated more than max_repeat
    times in a row, or a 1-4 word phrase repeated more than max_repeat times."""
    import re as _re
    text = _re.sub(r"(.{2,40}?)\1{%d,}" % max_repeat, r"\1", text, flags=_re.S)
    lines = []
    for line in text.split("\n"):
        toks = line.split()
        out = []
        for t in toks:
            out.append(t)
            for n in (1, 2, 3, 4):
                if len(out) >= n * (max_repeat + 1):
                    tail = out[-n:]
                    if all(out[-n * (k + 1):len(out) - n * k] == tail for k in range(max_repeat + 1)):
                        del out[-n:]
                        break
        lines.append(" ".join(out))
    # identical consecutive lines (line-level loop)
    dedup = []
    for ln in lines:
        if len(dedup) >= max_repeat and all(d == ln for d in dedup[-max_repeat:]) and ln.strip():
            continue
        dedup.append(ln)
    return "\n".join(dedup).strip()


def _agreement(a, b):
    from text_align import normalize_token, similarity
    return similarity(normalize_token(a.replace(" ", "")), normalize_token(b.replace(" ", "")))


def validate_vl_text(text, fallback, scripts=("devanagari", "latin"), min_ok=0.7,
                     min_translit_agree=0.45, max_len_ratio=2.5):
    """Return (clean_text, source). source: 'vl', 'vl_translit' or 'v5_fallback'.
    * loops are cut
    * far more words than the line holds (hallucination) -> fallback
    * output in another Indic script -> mapped to Devanagari, kept only if it
      roughly agrees with the PP-OCRv5 reading (drift usually means misreading)
    * any other script -> fallback (the PP-OCRv5 reading)"""
    t = clean_repetitions(text)
    if fallback and len(t.split()) > max_len_ratio * len(fallback.split()) + 3:
        return fallback, "v5_fallback"
    prof = script_profile(t)
    total = sum(prof.values())
    if total == 0:
        return (t, "vl") if t else (fallback, "v5_fallback")
    ok = sum(prof[k] for k in scripts if k in prof)
    if ok / total >= min_ok:
        return t, "vl"
    if "devanagari" in scripts and (ok + prof["indic"]) / total >= min_ok:
        tt = indic_to_devanagari(t)
        if not fallback or _agreement(tt, fallback) >= min_translit_agree:
            return tt, "vl_translit"
    return (fallback, "v5_fallback") if fallback else (t, "vl")


_JUNK = set("$\\{}^_~|<>@#")


def word_is_suspicious(word):
    """For a Hindi line: Latin letters, LaTeX/markup junk, or digits are suspicious."""
    w = word.strip(".,;:!?\"'।॥()-")
    if not w:
        return False
    if any(c in _JUNK for c in w):
        return True
    if any(c.isascii() and c.isalpha() for c in w):
        return True
    if any(c.isdigit() for c in w) and any(unicodedata.category(c)[0] == "L" for c in w):
        return True
    if w.isdigit() and len(w) <= 3:          # '22' for 'यह'; real years/IDs are longer
        return True
    return False


def vl_plausibility(vl_text, v5_text):
    """How believable a VL line reading is, judged against the PP-OCRv5 reading of
    the same line (which is often misspelled but rarely *unrelated*).
    Devanagari numerals inside words where PP-OCRv5 sees letters are penalised."""
    if not v5_text:
        return 1.0
    agree = _agreement(vl_text, v5_text)
    dev_digits = sum(1 for ch in vl_text if 0x0966 <= ord(ch) <= 0x096F)
    v5_digits = sum(1 for ch in v5_text if ch.isdigit())
    letters = max(1, _letters(vl_text))
    if dev_digits > v5_digits + 1:
        agree *= max(0.3, 1.0 - 2.0 * dev_digits / letters)
    return agree


def _letters(text):
    import unicodedata as _ud
    return sum(1 for ch in text if _ud.category(ch)[0] in "LN")


def choose_recognition(cands, order, margin=0.15, min_len_ratio=0.6):
    """Pick one reading per line from several recognition models.
    The first model in --rec-models is the page's main script (e.g. Devanagari).
    Another model only wins if it is clearly more confident (+margin) AND its
    reading is not much shorter - on messy handwriting the English model often
    returns a short, confident piece of garbage ('T .', '2 32') for a Hindi line,
    which would leave the word cutter with far too few words."""
    if not cands:
        return "", -1.0, ""
    prim = order[0] if order and order[0] in cands else next(iter(cands))
    p_text, p_score = cands[prim]
    best = (p_text, p_score, prim)
    for tag in order:
        if tag == prim or tag not in cands:
            continue
        t, sc = cands[tag]
        if not t:
            continue
        if not p_text:
            if sc > best[1]:
                best = (t, sc, tag)
            continue
        pp = script_profile(p_text)
        po = script_profile(t)
        p_dev = pp["devanagari"] / max(1, sum(pp.values()))
        o_lat = po["latin"] / max(1, sum(po.values()))
        need = margin + (0.25 if p_dev >= 0.6 else 0.0)    # Hindi line -> much bigger lead
        if o_lat < 0.8 and p_dev >= 0.6:
            continue                                       # "English" reading full of Devanagari = garbage
        if sc > p_score + need and _letters(t) >= min_len_ratio * _letters(p_text):
            if sc > best[1]:
                best = (t, sc, tag)
    return best


def merge_slivers(words, max_w_ratio=0.45, max_gap_ratio=0.08):
    """A tiny box (one letter / matra) touching its neighbour is part of that
    word (e.g. 'बाम' + 'र'), not a word of its own -> merge it in."""
    if len(words) < 2:
        return words
    hs = [w["bbox"][3] - w["bbox"][1] for w in words]
    mh = float(np.median(hs)) if hs else 1.0
    out = list(words)
    changed = True
    while changed and len(out) > 1:
        changed = False
        for i, w in enumerate(out):
            bw = w["bbox"][2] - w["bbox"][0]
            if bw >= max_w_ratio * mh:
                continue
            best, best_gap = None, None
            for j in (i - 1, i + 1):
                if 0 <= j < len(out):
                    a, b = (out[j], w) if j < i else (w, out[j])
                    gap = b["bbox"][0] - a["bbox"][2]
                    if gap <= max_gap_ratio * mh and (best_gap is None or gap < best_gap):
                        best, best_gap = j, gap
            if best is None:
                continue
            a, b = (out[best], w) if best < i else (w, out[best])
            pts = np.concatenate([np.asarray(a["poly"], float).reshape(-1, 2),
                                  np.asarray(b["poly"], float).reshape(-1, 2)]).astype(np.float32)
            poly = cv2.boxPoints(cv2.minAreaRect(pts))
            m = dict(out[best])
            m.update({"text": a["text"] + b["text"], "poly": poly, "bbox": poly_to_bbox(poly),
                      "split_by": "sliver"})
            m.pop("rect", None)
            lo = min(i, best)
            out[lo:lo + 2] = [m]
            changed = True
            break
    return out


def _line_geom(poly):
    """Left-mid point, right-mid point, height and slope of a line quad."""
    q = np.asarray(poly, float).reshape(-1, 2)
    if len(q) != 4:
        r = cv2.minAreaRect(q.astype(np.float32))
        q = cv2.boxPoints(r)
        q = q[np.argsort(q[:, 0])]
        left = q[:2][np.argsort(q[:2, 1])]
        right = q[2:][np.argsort(q[2:, 1])]
        q = np.array([left[0], right[0], right[1], left[1]])
    L = (q[0] + q[3]) / 2.0
    R = (q[1] + q[2]) / 2.0
    h = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2.0
    dx = R[0] - L[0]
    slope = (R[1] - L[1]) / dx if abs(dx) > 1e-6 else 0.0
    return L, R, max(h, 1.0), slope, max(dx, 1.0)


def merge_line_fragments(lines: List[Line], max_gap_ratio=3.0, min_vov=0.55,
                         max_h_ratio=2.2) -> List[Line]:
    """PP-OCRv5 det often breaks one handwritten line into pieces at big word gaps
    (worse on skewed photos). Pieces are chained left->right; a piece continues a
    line only if
      * it starts at most ~3 line heights after the line's end (overlap allowed),
      * its height is similar,
      * at that x, its vertical band overlaps the line's predicted band by >= 55%
        of the smaller height (prediction uses the page's dominant slant).
    """
    if len(lines) < 2:
        return lines
    geo = {id(l): _line_geom(l.poly) for l in lines}
    wide = [g[3] for g in geo.values() if g[4] > 3 * g[2]]
    page_slope = float(np.median(wide)) if wide else float(np.median([g[3] for g in geo.values()]))
    page_slope = float(np.clip(page_slope, -0.35, 0.35))
    chains = []
    for ln in sorted(lines, key=lambda l: geo[id(l)][0][0]):
        L, R, h, sl, w = geo[id(ln)]
        best, best_dy = None, None
        for ch in chains:
            hc = ch["h"]
            if max(h, hc) / min(h, hc) > max_h_ratio:
                continue
            dx = L[0] - ch["R"][0]
            if dx < -1.0 * min(w, ch["w_last"]) or dx > max_gap_ratio * max(h, hc):
                continue
            slope = 0.5 * (page_slope + ch["slope"])
            pred = ch["R"][1] + slope * dx
            top = max(pred - hc / 2, L[1] - h / 2)
            bot = min(pred + hc / 2, L[1] + h / 2)
            if bot - top < min_vov * min(h, hc):
                continue
            dy = abs(L[1] - pred)
            if best is None or dy < best_dy:
                best, best_dy = ch, dy
        if best is None:
            chains.append({"lines": [ln], "R": R, "slope": sl, "h": h, "wsum": w, "w_last": w})
        else:
            best["lines"].append(ln)
            tot = best["wsum"] + w
            best["slope"] = (best["slope"] * best["wsum"] + sl * w) / tot
            best["wsum"] = tot
            best["h"] = (best["h"] * (len(best["lines"]) - 1) + h) / len(best["lines"])
            if R[0] > best["R"][0]:
                best["R"] = R
            best["w_last"] = w
    # a small piece lying inside another line's box (the detector boxed one word of
    # that line twice) joins that line
    def _quad(ch):
        return np.concatenate([np.asarray(p.poly, float).reshape(-1, 2) for p in ch["lines"]])
    big = [c for c in chains if len(c["lines"]) > 1 or sum(len(p.words) for p in c["lines"]) > 2]
    big_ids = {id(c) for c in big}
    removed = set()
    for ch in list(chains):
        if id(ch) in big_ids or len(ch["lines"]) != 1:
            continue
        piece = np.asarray(ch["lines"][0].poly, float).reshape(-1, 2)
        for host in big:
            if host is ch:
                continue
            hull = cv2.convexHull(_quad(host).astype(np.float32))
            inter, a_piece, _ = _poly_area_inter(piece, hull.reshape(-1, 2))
            if a_piece > 0 and inter >= 0.6 * a_piece:
                host["lines"].append(ch["lines"][0])
                removed.add(id(ch))
                break
    chains = [c for c in chains if id(c) not in removed]
    out = []
    for ch in chains:
        parts = ch["lines"]
        if len(parts) == 1:
            parts[0].words = dedupe_words(parts[0].words)
            out.append(parts[0])
            continue
        pts = np.concatenate([np.asarray(p.poly, float).reshape(-1, 2) for p in parts])
        ang = np.arctan(0.5 * (page_slope + ch["slope"]))
        c, s_ = np.cos(-ang), np.sin(-ang)
        rot = pts @ np.array([[c, s_], [-s_, c]])
        x0, y0 = rot.min(0)
        x1, y1 = rot.max(0)
        box = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
        c2, s2 = np.cos(ang), np.sin(ang)
        quad = box @ np.array([[c2, s2], [-s2, c2]])
        merged = Line(poly=quad.astype(np.float32),
                      det_score=float(min(p.det_score for p in parts)))
        words = [w for p in parts for w in p.words]
        merged.words = dedupe_words(sorted(words, key=lambda w: (w["bbox"][0] + w["bbox"][2]) / 2))
        merged.text = " ".join(w["text"] for w in merged.words)
        merged.rec_score = float(np.mean([p.rec_score for p in parts]))
        merged.rec_model = parts[0].rec_model
        merged.crop_info = None
        out.append(merged)
    return out


def _poly_area_inter(a, b):
    a = np.asarray(a, np.float32).reshape(-1, 2)
    b = np.asarray(b, np.float32).reshape(-1, 2)
    try:
        inter, _ = cv2.intersectConvexConvex(cv2.convexHull(a), cv2.convexHull(b))
    except cv2.error:
        inter = 0.0
    return float(inter), float(cv2.contourArea(cv2.convexHull(a))), \
        float(cv2.contourArea(cv2.convexHull(b)))


def dedupe_words(words, min_overlap=0.5, same_text=0.5):
    """Overlapping detector pieces can give one word two boxes.
    * same word read twice (similar text)  -> merge into one box
    * different words (the bigger box swallowed a word another piece found, e.g.
      'लिए' covering 'के लिए')                -> trim the bigger box so they do not overlap"""
    from text_align import similarity
    if len(words) < 2:
        return words
    out = [words[0]]
    for w in words[1:]:
        prev = out[-1]
        inter, a1, a2 = _poly_area_inter(prev["poly"], w["poly"])
        if not (min(a1, a2) > 0 and inter >= min_overlap * min(a1, a2)):
            out.append(w)
            continue
        big, small = (prev, w) if a1 >= a2 else (w, prev)
        sim = similarity(normalize_token(big["text"]), normalize_token(small["text"]))
        if sim >= same_text or normalize_token(small["text"]) in normalize_token(big["text"]):
            pts = np.concatenate([np.asarray(prev["poly"], float).reshape(-1, 2),
                                  np.asarray(w["poly"], float).reshape(-1, 2)]).astype(np.float32)
            poly = cv2.boxPoints(cv2.minAreaRect(pts))
            m = dict(big)
            m.update({"poly": poly, "bbox": poly_to_bbox(poly), "split_by": "dedupe"})
            m.pop("rect", None)
            out[-1] = m
        else:
            bx0, by0, bx1, by1 = big["bbox"]
            sx0, _, sx1, _ = small["bbox"]
            if (sx0 + sx1) / 2 < (bx0 + bx1) / 2:
                bx0 = max(bx0, sx1 + 2)
            else:
                bx1 = min(bx1, sx0 - 2)
            if bx1 - bx0 > 4:
                poly = np.array([[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]], np.float32)
                big = dict(big, poly=poly, bbox=[bx0, by0, bx1, by1], split_by="trimmed")
                big.pop("rect", None)
            pair = sorted([big, small], key=lambda q: (q["bbox"][0] + q["bbox"][2]) / 2)
            out[-1:] = pair
    return out


def order_lines(lines: List[Line]) -> List[Line]:
    """Row-major order inside a block (handles table cells on the same row).
    Two lines share a row only if their *centres* are close; line boxes on
    handwriting overlap the lines above/below, so box overlap is not used."""
    def centre(l):
        p = np.asarray(l.poly, float)
        return p[:, 1].mean()

    def height(l):
        b = l.bbox
        return b[3] - b[1]

    items = sorted(lines, key=lambda l: (centre(l), l.bbox[0]))
    rows = []
    for ln in items:
        if rows:
            last = rows[-1]
            cy = np.mean([centre(x) for x in last])
            h = min(height(ln), np.median([height(x) for x in last]))
            x_overlap = any(min(ln.bbox[2], x.bbox[2]) - max(ln.bbox[0], x.bbox[0]) > 0
                            for x in last)
            if abs(centre(ln) - cy) < 0.35 * h and not x_overlap:
                last.append(ln)
                continue
        rows.append([ln])
    return [ln for row in rows for ln in sorted(row, key=lambda l: l.bbox[0])]


# --------------------------------------------------------------------------- #
# Pipeline
# --------------------------------------------------------------------------- #
class DocOCRPipeline:
    def __init__(self, cfg):
        from paddleocr import LayoutDetection, TextDetection, TextRecognition

        self.cfg = cfg
        log.info("Loading layout model: %s", cfg.layout_model or cfg.layout_model_dir)
        self.layout = _build_paddle_module(LayoutDetection, cfg.layout_model,
                                           cfg.layout_model_dir, cfg.paddle_device)
        log.info("Loading text detection model: %s", cfg.det_model or cfg.det_model_dir)
        self.det = _build_paddle_module(
            TextDetection, cfg.det_model, cfg.det_model_dir, cfg.paddle_device,
            limit_side_len=cfg.det_limit_side_len, limit_type=cfg.det_limit_type,
            thresh=cfg.det_thresh, box_thresh=cfg.det_box_thresh,
            unclip_ratio=cfg.det_unclip_ratio)

        names = [x.strip() for x in (cfg.rec_models or "").split(",") if x.strip()]
        dirs = [x.strip() for x in (cfg.rec_model_dirs or "").split(",")]
        self.recs = []
        for name, mdir in zip_longest(names, dirs, fillvalue=""):
            if not name and not mdir:
                continue
            tag = name or Path(mdir).name
            log.info("Loading text recognition model: %s", tag)
            self.recs.append((tag, _build_paddle_module(TextRecognition, name or None,
                                                         mdir or None, cfg.paddle_device)))
        if not self.recs:
            raise ValueError("at least one recognition model is required")

        self.vl = None
        if not cfg.skip_vl:
            log.info("Loading PaddleOCR-VL from %s", cfg.vl_model)
            self.vl = PaddleOCRVL(cfg.vl_model, device=cfg.vl_device, dtype=cfg.vl_dtype,
                                  max_new_tokens=cfg.vl_max_new_tokens)
        self.norm_kw = {"drop_nukta": not cfg.keep_nukta, "fold_nasal": not cfg.keep_chandrabindu}
        # Image-only splitting of words is unreliable on handwriting (writers leave
        # big gaps inside words). With VL available, VL decides splits and merges.
        self.image_split = (self.vl is None) and not cfg.no_split_merged

    # ---------------------------- stage 1: layout ---------------------------- #
    def detect_blocks(self, img) -> List[Block]:
        H, W = img.shape[:2]
        kw = {"layout_nms": True}
        if self.cfg.layout_threshold is not None:
            kw["threshold"] = self.cfg.layout_threshold
        res = _first(self.layout.predict(img, batch_size=1, **kw))
        blocks = []
        for b in res.get("boxes", []) or []:
            x0, y0, x1, y1 = [float(v) for v in b["coordinate"]][:4]
            x0, x1 = max(0.0, x0), min(W - 1.0, x1)
            y0, y1 = max(0.0, y0), min(H - 1.0, y1)
            if x1 <= x0 or y1 <= y0:
                continue
            poly = None
            for k in ("polygon_points", "polygon", "points"):
                if b.get(k) is not None:
                    poly = np.asarray(b[k], dtype=float).reshape(-1, 2).tolist()
                    break
            order = None
            for k in ("order", "reading_order", "read_order", "order_index"):
                if b.get(k) is not None:
                    order = float(b[k])
                    break
            blocks.append(Block(bbox=[x0, y0, x1, y1], label=str(b.get("label", "text")),
                                score=float(b.get("score", 0.0)), poly=poly, model_order=order))
        return blocks

    # ------------------------- stage 2: lines + text ------------------------- #
    def detect_lines(self, img) -> List[Line]:
        res = _first(self.det.predict(img, batch_size=1))
        polys = res.get("dt_polys", []) if res else []
        scores = res.get("dt_scores", []) if res else []
        raw = []
        for k, p in enumerate(polys):
            p = np.asarray(p, dtype=np.float32).reshape(-1, 2)
            if len(p) < 3:
                continue
            s = float(scores[k]) if k < len(scores) else 1.0
            raw.append((p, s))
        if not raw:
            return []
        # typical line height = median height of the horizontal boxes
        hs = []
        for p, _ in raw:
            q = p if len(p) == 4 else cv2.boxPoints(cv2.minAreaRect(p))
            w = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
            h = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
            if w > 1.2 * h:
                hs.append(h)
        line_h = float(np.median(hs)) if hs else 0.0
        lines, n_split = [], 0
        for p, s in raw:
            parts = split_multiline_box(img, p, line_h) if not self.cfg.vertical_text else [p]
            n_split += len(parts) - 1
            lines += [Line(poly=np.asarray(q, np.float32), det_score=s) for q in parts]
        if n_split:
            log.info("  split %d stacked line(s) out of tall detector boxes", n_split)
        return lines

    def recognize_lines(self, img, lines: List[Line]) -> List[Line]:
        if not lines:
            return []
        crops = [rectify_line(img, ln.poly, allow_rotate=self.cfg.vertical_text) for ln in lines]
        images = [c[0] for c in crops]
        cands = [dict() for _ in lines]          # tag -> (text, score)
        for tag, rec in self.recs:
            outs = list(rec.predict(images, batch_size=self.cfg.rec_batch_size))
            for c, r in zip(cands, outs):
                r = _as_dict(r)
                c[tag] = (str(r.get("rec_text", "") or "").strip(),
                          float(r.get("rec_score", 0.0) or 0.0))
        for ln, c in zip(lines, cands):
            ln.text, ln.rec_score, ln.rec_model = choose_recognition(
                c, [t for t, _ in self.recs], margin=self.cfg.rec_switch_margin)
            # other recognisers' readings that look like the page script = extra votes
            mp = script_profile(ln.text)
            main_dev = mp["devanagari"] >= mp["latin"]
            ln.alt_texts = []
            for tag, (t, sc) in c.items():
                if not t or t == ln.text:
                    continue
                op = script_profile(t)
                if (op["devanagari"] > 0) if main_dev else (op["latin"] >= op["devanagari"] and op["latin"] > 0):
                    ln.alt_texts.append(t)
        if self.cfg.text_mode == "fusion" and self.cfg.rec_tta:
            even = [self._even_lighting(im) for im in images]
            tag0, rec0 = self.recs[0]
            for ln, r in zip(lines, rec0.predict(even, batch_size=self.cfg.rec_batch_size)):
                t = str(_as_dict(r).get("rec_text", "") or "").strip()
                if t and t != ln.text:
                    ln.alt_texts.append(t)
        kept = []
        for ln, (crop, Minv, size, rotated) in zip(lines, crops):
            if not ln.text or ln.rec_score < self.cfg.min_rec_score:
                continue
            if not normalize_token(ln.text, **self.norm_kw):
                continue        # only punctuation / a stray stroke ('|', '।', '-'): no word to locate
            ln.crop_info = (crop, Minv, size, rotated)
            ln.words = split_line_into_words(crop, ln.text, Minv, size, rotated, img.shape,
                                             word_gap_ratio=self.cfg.word_gap_ratio,
                                             split_merged=self.image_split)
            for w in ln.words:
                w["_crop"] = ln.crop_info
            ln.words = self._attach_punctuation(ln.words, ln.crop_info, img.shape)
            kept.append(ln)
        return kept

    def _attach_punctuation(self, words, crop_info, shape):
        """A lone ',' '।' '-' or '"' gets no box of its own: it joins its neighbour."""
        if len(words) < 2:
            return words
        out = []
        for w in words:
            if not normalize_token(w["text"], **self.norm_kw) and out:
                m = merge_words(crop_info, [out[-1], w], shape, text=out[-1]["text"] + w["text"])
                m["_crop"] = crop_info
                m["split_by"] = out[-1].get("split_by")
                out[-1] = m
            elif out and not normalize_token(out[-1]["text"], **self.norm_kw):
                m = merge_words(crop_info, [out[-1], w], shape, text=out[-1]["text"] + w["text"])
                m["_crop"] = crop_info
                out[-1] = m
            else:
                out.append(w)
        return out

    # ------------------------ stage 3: hierarchy ----------------------------- #
    def _merge_pieces_pagewide(self, lines, blocks):
        """Join detector pieces of one written line before lines are given to blocks
        (pieces of one line can otherwise land in different blocks, e.g. when the
        layout model finds no text block). Pieces inside different layout blocks
        are never joined (keeps columns / tables apart)."""
        def home(ln):
            lb = ln.bbox
            la = max(bbox_area(lb), 1.0)
            best, bi = 0.0, -1
            for i, b in enumerate(blocks):
                r = inter_area(lb, b.bbox) / la
                if r > best:
                    best, bi = r, i
            return bi if best >= self.cfg.line_block_overlap else -1
        groups = {}
        for ln in lines:
            groups.setdefault(home(ln), []).append(ln)
        out = []
        for _, grp in groups.items():
            out += merge_line_fragments(grp)
        return out

    def assign_lines(self, blocks: List[Block], lines: List[Line]) -> List[Block]:
        thr = self.cfg.line_block_overlap
        orphans = []
        for ln in lines:
            lb = ln.bbox
            la = max(bbox_area(lb), 1.0)
            best, best_key = None, None
            for b in blocks:
                ratio = inter_area(lb, b.bbox) / la
                if ratio < thr:
                    continue
                key = (round(ratio, 2), -bbox_area(b.bbox))   # most overlap, then smallest
                if best_key is None or key > best_key:
                    best, best_key = b, key
            if best is None:
                orphans.append(ln)
            else:
                best.lines.append(ln)
        return blocks + self._synthetic_blocks(orphans)

    @staticmethod
    def _synthetic_blocks(orphans: List[Line]) -> List[Block]:
        """Lines the layout model did not cover are grouped into paragraph blocks:
        two lines belong together if they are vertically close (< 1.5 line heights)
        and horizontally overlap or nearly touch (< 3 line heights apart)."""
        n = len(orphans)
        if not n:
            return []
        par = list(range(n))

        def find(i):
            while par[i] != i:
                par[i] = par[par[i]]
                i = par[i]
            return i
        bbs = [l.bbox for l in orphans]
        hs = [max(1.0, b[3] - b[1]) for b in bbs]
        for i in range(n):
            for j in range(i + 1, n):
                a, b = bbs[i], bbs[j]
                h = min(hs[i], hs[j])
                vgap = max(a[1], b[1]) - min(a[3], b[3])
                hgap = max(a[0], b[0]) - min(a[2], b[2])
                if vgap < 1.5 * h and hgap < 3.0 * h:
                    par[find(i)] = find(j)
        groups = {}
        for i in range(n):
            groups.setdefault(find(i), []).append(orphans[i])
        out = []
        for g in groups.values():
            out.append(Block(bbox=union_bbox([l.bbox for l in g]), label="text", score=0.0,
                             synthetic=True, lines=g))
        return out

    def order_blocks(self, blocks: List[Block]) -> List[Block]:
        real = [b for b in blocks if not b.synthetic]
        use_model = (self.cfg.block_order in ("auto", "model") and real
                     and all(b.model_order is not None for b in real))
        if not use_model:
            if self.cfg.block_order == "model":
                log.warning("layout model returned no reading order, using xy-cut")
            idx = xycut_order([b.bbox for b in blocks])
            return [blocks[i] for i in idx]
        ordered = sorted(real, key=lambda b: b.model_order)
        for sb in sorted((b for b in blocks if b.synthetic), key=lambda b: b.bbox[1]):
            pos = next((k for k, b in enumerate(ordered) if b.bbox[1] > sb.bbox[1]), len(ordered))
            ordered.insert(pos, sb)
        return ordered

    # ---------------------------- stage 4: VL -------------------------------- #
    def _vl_crop(self, img, bbox):
        H, W = img.shape[:2]
        p = self.cfg.vl_crop_pad
        x0, y0 = max(0, int(bbox[0]) - p), max(0, int(bbox[1]) - p)
        x1, y1 = min(W, int(np.ceil(bbox[2])) + p), min(H, int(np.ceil(bbox[3])) + p)
        crop = img[y0:y1, x0:x1]
        short = min(crop.shape[:2])
        if 0 < short < self.cfg.vl_min_side:
            s = self.cfg.vl_min_side / short
            crop = cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)
        return Image.fromarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))

    @staticmethod
    def _even_lighting(crop):
        """Black ink on white paper: divide out the local paper brightness."""
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        k = max(15, int(0.6 * gray.shape[0])) | 1
        bg = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
        norm = cv2.divide(gray, np.maximum(bg, 1), scale=255)
        norm = cv2.normalize(norm, None, 0, 255, cv2.NORM_MINMAX)
        return cv2.cvtColor(norm, cv2.COLOR_GRAY2BGR)

    def _reread_suspicious(self, img, ln, scripts):
        """Words on a Devanagari line that contain Latin letters, LaTeX junk or stray
        digits are re-read on their own crop by the Devanagari recogniser - this gives
        the vote a real Devanagari candidate instead of 'high', 'ad2', '$y\\r$'."""
        if "devanagari" not in scripts or not ln.words or not self.recs:
            return {}
        prof = script_profile(ln.text)
        if prof["devanagari"] < 0.5 * max(1, sum(prof.values())):
            return {}
        idx = [i for i, w in enumerate(ln.words) if word_is_suspicious(w["text"])]
        if not idx:
            return {}
        crops = []
        for i in idx:
            q = np.asarray(ln.words[i]["poly"], np.float32).reshape(-1, 2)
            c = cv2.boxPoints(cv2.minAreaRect(q)).astype(np.float32)
            ctr = c.mean(0)
            c = ctr + (c - ctr) * 1.12                     # small margin around the word
            crop, _, _, _ = rectify_line(img, c)
            crops.append(crop)
        tag0, rec0 = self.recs[0]
        out = {}
        for i, crop, r in zip(idx, crops, rec0.predict(crops, batch_size=self.cfg.rec_batch_size)):
            t = str(_as_dict(r).get("rec_text", "") or "").strip()
            ok = lambda x: bool(x) and not word_is_suspicious(x) and script_profile(x)["devanagari"] > 0
            cands = [t] if ok(t) else []
            ev = self._even_lighting(crop)
            r2 = list(rec0.predict([ev], batch_size=1))
            t2 = str(_as_dict(r2[0]).get("rec_text", "") or "").strip() if r2 else ""
            if ok(t2) and t2 not in cands:
                cands.append(t2)
            if cands:
                out[i] = cands
        return out

    def _vl_line_crop(self, img, ln, pad_ratio=0.15, min_h=64, even_lighting=False):
        """Straightened crop of one line (slightly taller than the detector box)."""
        q = np.asarray(ln.poly, np.float32).reshape(-1, 2)
        if len(q) != 4:
            q = cv2.boxPoints(cv2.minAreaRect(q)).astype(np.float32)
        top = (q[0] + q[1]) / 2
        bot = (q[3] + q[2]) / 2
        d = (bot - top) * pad_ratio
        q = np.array([q[0] - d, q[1] - d, q[2] + d, q[3] + d], np.float32)
        crop, _, _, _ = rectify_line(img, q)
        if even_lighting:
            crop = self._even_lighting(crop)
        h = crop.shape[0]
        if 0 < h < min_h:
            s_ = min_h / h
            crop = cv2.resize(crop, None, fx=s_, fy=s_, interpolation=cv2.INTER_CUBIC)
        pad = max(4, crop.shape[0] // 10)
        crop = cv2.copyMakeBorder(crop, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
        return Image.fromarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)), crop.shape[1] / max(crop.shape[0], 1)

    def run_vl(self, img, blocks: List[Block]):
        """Text with PaddleOCR-VL.
        * text-like blocks: line by line (bigger input, short output -> far less
          script drift / looping on handwriting); block crop as a fallback
        * tables / formulas / charts: whole block with their own prompt
        Every VL answer is cleaned of loops and checked for the expected script."""
        if self.vl is None:   # --skip-vl: use v5 text so the outputs stay consistent
            for b in blocks:
                b.vl_prompt = "v5"
                b.vl_text = "\n".join(ln.text for ln in b.lines)
                for ln in b.lines:
                    ln.vl_text, ln.vl_source = ln.text, "v5"
            return
        scripts = tuple(x.strip() for x in self.cfg.vl_scripts.split(",") if x.strip())
        for b in blocks:
            lab = b.label.lower()
            if lab in VISUAL_LABELS and not b.lines:
                continue
            if lab == "chart" and not self.cfg.vl_charts:
                continue
            special = lab in VL_PROMPTS and lab not in ("seal",)
            if lab == "table" and not self.cfg.vl_tables and b.lines:
                special = False          # read table text line by line -> plain, locatable text
            try:
                if self.cfg.vl_mode == "line" and b.lines and not special:
                    b.vl_prompt = "OCR: (per line)"
                    texts = []
                    variants = [True, False][:max(1, self.cfg.vl_candidates)]
                    for ln in b.lines:
                        if self.cfg.text_mode == "fusion":
                            hyps = list(getattr(ln, "alt_texts", []))
                            for even in variants:
                                crop, aspect = self._vl_line_crop(img, ln, even_lighting=even)
                                cap = int(min(256, 32 + 4 * aspect + 2 * len(ln.text)))
                                raw = " ".join(self.vl(crop, DEFAULT_PROMPT, max_new_tokens=cap).split())
                                t, src = validate_vl_text(raw, ln.text, scripts) if scripts \
                                    else (clean_repetitions(raw), "vl")
                                if src != "v5_fallback" and vl_plausibility(t, ln.text) >= 0.2:
                                    hyps.append(t)
                            pivot = " ".join(w["text"] for w in ln.words) if ln.words else ln.text
                            extra = self._reread_suspicious(img, ln, scripts)
                            t = fuse_readings(pivot, hyps, extra=extra) if pivot else (hyps[0] if hyps else "")
                            if extra:
                                hyps = hyps + ["[word re-read] " + " | ".join(
                                    f"{ln.words[i]['text']}→{'/'.join(c)}" for i, c in extra.items())]
                            ln.vl_text, ln.vl_source = t, ("fusion" if hyps else "v5_only")
                            ln.vl_hyps = hyps
                            texts.append(t)
                            continue
                        if self.cfg.text_mode == "v5":
                            ln.vl_text, ln.vl_source = ln.text, "v5"
                            texts.append(ln.text)
                            continue
                        best = None
                        for even in variants:
                            crop, aspect = self._vl_line_crop(img, ln, even_lighting=even)
                            cap = int(min(256, 32 + 4 * aspect + 2 * len(ln.text)))
                            raw = " ".join(self.vl(crop, DEFAULT_PROMPT, max_new_tokens=cap).split())
                            if scripts and not self.cfg.no_vl_script_check:
                                t, src = validate_vl_text(raw, ln.text, scripts)
                            else:
                                t, src = clean_repetitions(raw), "vl"
                            score = vl_plausibility(t, ln.text) if src != "v5_fallback" else -1.0
                            if best is None or score > best[0]:
                                best = (score, t, src)
                            if score >= 0.8:            # clearly fine, no 2nd call needed
                                break
                        score, t, src = best
                        if src != "v5_fallback" and ln.text and score < self.cfg.vl_min_agree \
                                and not self.cfg.no_vl_script_check:
                            t, src = ln.text, "v5_low_agree"   # VL hallucinated this line
                        ln.vl_text, ln.vl_source = t, src
                        texts.append(t)
                    b.vl_text = "\n".join(texts)
                else:
                    prompt = DEFAULT_PROMPT if (lab in VISUAL_LABELS and lab != "chart") \
                        else VL_PROMPTS.get(lab, DEFAULT_PROMPT)
                    b.vl_prompt = prompt
                    raw = self.vl(self._vl_crop(img, b.bbox), prompt)
                    fallback = "\n".join(ln.text for ln in b.lines)
                    if lab == "table":
                        raw = otsl_to_text(raw)
                    if scripts and not special and not self.cfg.no_vl_script_check:
                        b.vl_text, src = validate_vl_text(raw, fallback, scripts)
                    else:
                        b.vl_text, src = clean_repetitions(raw), "vl"
                    for ln in b.lines:
                        ln.vl_text, ln.vl_source = None, src
            except Exception as e:
                log.warning("VL failed on block %s: %s", b.bbox, e)
                b.vl_text = "\n".join(ln.text for ln in b.lines)
                for ln in b.lines:
                    ln.vl_text, ln.vl_source = ln.text, "v5_fallback"

    @staticmethod
    def _small_gaps(group, max_gap_ratio=0.25):
        """True if the boxes are separated by small gaps only (an extra space put
        by the recogniser, e.g. 'ग या'), not by a real word gap."""
        for a, b in zip(group[:-1], group[1:]):
            if a.get("_crop") is not None and a.get("_crop") is b.get("_crop") \
                    and "rect" in a and "rect" in b:
                gap = b["rect"][0] - a["rect"][2]
                h = min(a["rect"][3] - a["rect"][1], b["rect"][3] - b["rect"][1])
            else:
                gap = b["bbox"][0] - a["bbox"][2]
                h = min(a["bbox"][3] - a["bbox"][1], b["bbox"][3] - b["bbox"][1])
            if gap > max_gap_ratio * max(h, 1.0):
                return False
        return True

    def refine_words_with_vl(self, img, blocks: List[Block]):
        """Make v5 word boxes follow the VL word boundaries:
          * VL has several words where v5 has one (dropped space) -> split the box
            at its internal gaps / thin spots
          * VL has one word where v5 has several in the same line (extra space,
            e.g. 'ग या') -> merge the boxes"""
        if self.vl is None:
            return 0, 0
        n_split = n_merge = 0
        for b in blocks:
            if not b.vl_text or b.label.lower() in NO_ALIGN_LABELS:
                continue
            toks = tokenize_with_spans(b.vl_text, **self.norm_kw)
            flat = [(ln, wi) for ln in b.lines for wi, w in enumerate(ln.words)
                    if normalize_token(w["text"], **self.norm_kw)]
            a = [t["norm"] for t in toks]
            bn = [normalize_token(ln.words[wi]["text"], **self.norm_kw) for ln, wi in flat]
            splits, merges = {}, {}
            for ia, ib, sim in align_sequences(a, bn, max_merge=self.cfg.max_merge):
                if sim < self.cfg.min_match_sim or not ia or not ib:
                    continue
                if len(ia) > 1 and len(ib) == 1:
                    ln, wi = flat[ib[0]]
                    splits.setdefault(id(ln), {})[wi] = [toks[i]["text"] for i in ia]
                elif len(ia) == 1 and len(ib) > 1:
                    lns = {id(flat[j][0]) for j in ib}
                    wis = [flat[j][1] for j in ib]
                    if len(lns) == 1 and wis == list(range(wis[0], wis[0] + len(wis))) \
                            and self._small_gaps(flat[ib[0]][0].words[wis[0]:wis[-1] + 1]):
                        merges.setdefault(id(flat[ib[0]][0]), {})[wis[0]] = wis[-1]
            for ln in b.lines:
                sp, mg = splits.get(id(ln), {}), merges.get(id(ln), {})
                if not sp and not mg:
                    continue
                new, wi = [], 0
                while wi < len(ln.words):
                    w = ln.words[wi]
                    if wi in mg:
                        last = mg[wi]
                        group = ln.words[wi:last + 1]
                        if all(g.get("_crop") is group[0].get("_crop") for g in group) \
                                and group[0].get("_crop") is not None:
                            m = merge_words(group[0]["_crop"], group, img.shape)
                            m["_crop"] = group[0]["_crop"]
                        else:      # words from different detector pieces
                            pts = np.concatenate([np.asarray(g["poly"], float) for g in group])
                            r = cv2.minAreaRect(pts.astype(np.float32))
                            poly = cv2.boxPoints(r)
                            m = {"text": "".join(g["text"] for g in group), "poly": poly,
                                 "bbox": poly_to_bbox(poly), "split_by": "vl_merge"}
                        new.append(m)
                        n_merge += 1
                        wi = last + 1
                        continue
                    if wi in sp and w.get("_crop") is not None:
                        parts = split_word(w["_crop"], w, sp[wi], img.shape)
                        for q in parts:
                            q["_crop"] = w["_crop"]
                        n_split += len(parts) > 1
                        new.extend(parts)
                    else:
                        new.append(w)
                    wi += 1
                ln.words = new
        return n_split, n_merge

    # ------------------------------ page ------------------------------------- #
    def process_page(self, img):
        t0 = time.time()
        H, W = img.shape[:2]
        blocks = self.detect_blocks(img)
        lines = self.recognize_lines(img, self.detect_lines(img))
        n_before = len(lines)
        if not self.cfg.no_line_merge:
            lines = self._merge_pieces_pagewide(lines, blocks)
        if n_before - len(lines):
            log.info("  joined %d detector line piece(s) into full lines", n_before - len(lines))
        for ln in lines:
            ln.words = merge_slivers(ln.words)
        blocks = self.order_blocks(self.assign_lines(blocks, lines))
        for b in blocks:
            b.lines = order_lines(b.lines)
        t_ocr = time.time()

        # ---- VL text, then fix v5 words that VL shows were merged ----
        self.run_vl(img, blocks)
        src_count = {}
        for b in blocks:
            for ln in b.lines:
                k = getattr(ln, "vl_source", None)
                if k:
                    src_count[k] = src_count.get(k, 0) + 1
        if src_count:
            log.info("  VL lines: %s", src_count)
        n_split, n_merge = self.refine_words_with_vl(img, blocks)
        if n_split or n_merge:
            log.info("  VL word boundaries: split %d v5 word(s), merged %d", n_split, n_merge)
        t_vl = time.time()

        # ---- block / line / word records ----
        blocks_out, lines_out, words_out, block_word_ids = [], [], [], []
        for bi, b in enumerate(blocks):
            line_ids, bw = [], []
            for li, ln in enumerate(b.lines):
                lid = len(lines_out)
                wids = []
                for wi, w in enumerate(ln.words):
                    if not np.all(np.isfinite(np.asarray(w["poly"], float))):
                        w = dict(w, poly=np.asarray(ln.poly, float),
                                 bbox=poly_to_bbox(ln.poly))
                    wid = len(words_out)
                    words_out.append({
                        "word_id": wid, "block_id": bi, "line_id": lid,
                        "line_index_in_block": li, "word_index_in_line": wi,
                        "text": w["text"], "norm": normalize_token(w["text"], **self.norm_kw),
                        "split_by": w.get("split_by"),
                        "bbox": [r1(v) for v in w["bbox"]],
                        "polygon": [[r1(x), r1(y)] for x, y in w["poly"]],
                        "vl_word_ids": [],
                    })
                    wids.append(wid)
                lines_out.append({
                    "line_id": lid, "block_id": bi, "line_index_in_block": li,
                    "text": ln.text, "score": round(ln.rec_score, 4),
                    "det_score": round(ln.det_score, 4), "rec_model": ln.rec_model,
                    "bbox": [r1(v) for v in ln.bbox],
                    "polygon": [[r1(x), r1(y)] for x, y in ln.poly],
                    "word_ids": wids,
                    "vl_text": getattr(ln, "vl_text", None),
                    "vl_source": getattr(ln, "vl_source", None),
                })
                line_ids.append(lid)
                bw.extend(wids)
            block_word_ids.append(bw)
            blocks_out.append({
                "block_id": bi, "reading_order": bi, "label": b.label,
                "score": round(b.score, 4), "synthetic": b.synthetic,
                "bbox": [r1(v) for v in b.bbox], "polygon": b.poly,
                "line_ids": line_ids, "vl_prompt": "", "vl_text": "",
                "text_start": None, "text_end": None, "vl_word_ids": [],
            })

        # per-line VL text into the line records
        lid = 0
        for b in blocks:
            for ln in b.lines:
                if lid < len(lines_out):
                    lines_out[lid]["vl_text"] = getattr(ln, "vl_text", None)
                    lines_out[lid]["vl_source"] = getattr(ln, "vl_source", None)
                    lines_out[lid]["readings"] = getattr(ln, "vl_hyps", None)
                lid += 1
        # ---- alignment ----
        parts, offset, vl_words = [], 0, []
        stats = {}
        for bi, b in enumerate(blocks):
            bo = blocks_out[bi]
            bo["vl_prompt"], bo["vl_text"] = b.vl_prompt, b.vl_text
            if not b.vl_text:
                continue
            if parts:
                parts.append("\n\n")
                offset += 2
            start = offset
            parts.append(b.vl_text)
            offset += len(b.vl_text)
            bo["text_start"], bo["text_end"] = start, offset

            toks = tokenize_with_spans(b.vl_text, base_offset=start, **self.norm_kw)
            v5_ids = [w for w in block_word_ids[bi] if words_out[w]["norm"]]
            a_norm = [t["norm"] for t in toks]
            b_norm = [words_out[w]["norm"] for w in v5_ids]
            if b.label.lower() in NO_ALIGN_LABELS:
                matches = [{"b": [], "sim": 0.0, "type": "not_aligned"} for _ in toks]
            else:
                ops = align_sequences(a_norm, b_norm, max_merge=self.cfg.max_merge)
                matches = resolve_alignment(ops, len(toks), a_norm, b_norm,
                                            min_sim=self.cfg.min_match_sim)
            for k, (t, mt) in enumerate(zip(toks, matches)):
                vid = len(vl_words)
                wids = [v5_ids[x] for x in mt["b"]]
                for w in wids:
                    words_out[w]["vl_word_ids"].append(vid)
                bbox = union_bbox([words_out[w]["bbox"] for w in wids])
                vl_words.append({
                    "vl_word_id": vid, "block_id": bi, "index_in_block": k,
                    "text": t["text"], "norm": t["norm"],
                    "char_start": t["start"], "char_end": t["end"],
                    "v5_word_ids": wids,
                    "line_ids": sorted({words_out[w]["line_id"] for w in wids}),
                    "bbox": bbox,
                    "polygons": [words_out[w]["polygon"] for w in wids],
                    "fallback_bbox": None if bbox else bo["bbox"],
                    "match_type": mt["type"], "match_score": round(mt["sim"], 3),
                })
                bo["vl_word_ids"].append(vid)
                stats[mt["type"]] = stats.get(mt["type"], 0) + 1

        page_text = "".join(parts)
        log.info("  blocks=%d lines=%d words=%d vl_words=%d | ocr %.1fs vl %.1fs | %s",
                 len(blocks_out), len(lines_out), len(words_out), len(vl_words),
                 t_ocr - t0, t_vl - t_ocr, stats)
        return {
            "width": W, "height": H,
            "blocks": blocks_out, "lines": lines_out,
            "words": words_out, "vl_words": vl_words,
            "alignment_stats": stats,
        }, page_text


# --------------------------------------------------------------------------- #
# Input handling
# --------------------------------------------------------------------------- #
def iter_documents(inputs, recursive=False):
    seen = set()
    for item in inputs:
        p = Path(item)
        if p.is_dir():
            it = p.rglob("*") if recursive else p.iterdir()
            files = sorted(f for f in it if f.is_file() and f.suffix.lower() in IMAGE_EXTS | PDF_EXTS)
        elif p.is_file():
            files = [p]
        else:
            files = sorted(Path(x) for x in glob.glob(item, recursive=recursive))
            if not files:
                log.warning("input not found: %s", item)
        for f in files:
            key = f.resolve()
            if key not in seen:
                seen.add(key)
                yield f


def iter_pages(path: Path, dpi: int):
    """Yield (page_index, bgr_image, dpi_or_None)."""
    ext = path.suffix.lower()
    if ext in PDF_EXTS:
        try:
            import fitz  # PyMuPDF
            with fitz.open(str(path)) as doc:
                for i, page in enumerate(doc):
                    pix = page.get_pixmap(dpi=dpi, alpha=False)
                    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.h, pix.w, pix.n)
                    yield i, cv2.cvtColor(arr[:, :, :3], cv2.COLOR_RGB2BGR), dpi
        except ImportError:
            import pypdfium2 as pdfium
            pdf = pdfium.PdfDocument(str(path))
            for i in range(len(pdf)):
                pil = pdf[i].render(scale=dpi / 72.0).to_pil().convert("RGB")
                yield i, cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR), dpi
    elif ext in (".tif", ".tiff"):
        with Image.open(str(path)) as im:
            for i, frame in enumerate(ImageSequence.Iterator(im)):
                yield i, cv2.cvtColor(np.array(frame.convert("RGB")), cv2.COLOR_RGB2BGR), None
    else:
        yield 0, imread_unicode(path), None


# --------------------------------------------------------------------------- #
# Visualisation + saving
# --------------------------------------------------------------------------- #
def draw_page(img, page):
    vis = img.copy()
    for w in page["words"]:
        cv2.polylines(vis, [np.int32(w["polygon"])], True, (0, 0, 255), 1)
    for ln in page["lines"]:
        cv2.polylines(vis, [np.int32(ln["polygon"])], True, (0, 170, 0), 1)
    for b in page["blocks"]:
        x0, y0, x1, y1 = map(int, b["bbox"])
        color = (255, 120, 0) if not b["synthetic"] else (200, 0, 200)
        cv2.rectangle(vis, (x0, y0), (x1, y1), color, 2)
        cv2.putText(vis, f'{b["block_id"]}:{b["label"]}', (x0, max(12, y0 - 4)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 1, cv2.LINE_AA)
    return vis


def write_text(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as f:   # keep offsets exact
        f.write(text)


def process_document(pipe: DocOCRPipeline, doc: Path, out_root: Path, cfg):
    doc_dir = out_root / doc.stem
    if cfg.skip_existing and (doc_dir / "index.json").exists():
        log.info("skip (already done): %s", doc.name)
        return None
    doc_dir.mkdir(parents=True, exist_ok=True)
    stats = {"pages": 0, "blocks": 0, "lines": 0, "words": 0, "vl_words": 0,
             "exact": 0, "fuzzy": 0, "weak": 0, "positional": 0, "unlocated": 0}
    t_doc = time.time()
    index = {"source": str(doc.resolve()), "doc_text": f"{doc.stem}.txt", "pages": []}
    doc_parts, doc_off = [], 0
    page_sep = "\n\f\n"

    for pidx, img, dpi in iter_pages(doc, cfg.pdf_dpi):
        name = f"page_{pidx + 1:04d}"
        long_side = max(img.shape[:2])
        if cfg.min_long_side and long_side < cfg.min_long_side:
            f = cfg.min_long_side / long_side
            img = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_CUBIC)
            log.info("%s  small image (%d px) upscaled x%.2f", doc.name, long_side, f)
        log.info("%s  page %d  (%dx%d)", doc.name, pidx + 1, img.shape[1], img.shape[0])
        page, page_text = pipe.process_page(img)
        stats["pages"] += 1
        for k in ("blocks", "lines", "words", "vl_words"):
            stats[k] += len(page[k])
        for k, v in page["alignment_stats"].items():
            base = k.replace("_merge", "")
            stats[base] = stats.get(base, 0) + v
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass

        img_name = f"{name}.png"
        imwrite_unicode(doc_dir / img_name, img)
        write_text(doc_dir / f"{name}.txt", page_text)

        if doc_parts:
            doc_parts.append(page_sep)
            doc_off += len(page_sep)
        page_doc_off = doc_off
        doc_parts.append(page_text)
        doc_off += len(page_text)

        record = {
            "schema_version": "1.0",
            "code_versions": getattr(cfg, "code_versions", None),
            "source": str(doc.resolve()), "page_index": pidx, "page_number": pidx + 1,
            "image_path": img_name, "text_file": f"{name}.txt",
            "doc_text_offset": page_doc_off, "dpi": dpi,
            "models": {"layout": cfg.layout_model or cfg.layout_model_dir,
                       "det": cfg.det_model or cfg.det_model_dir,
                       "rec": [t for t, _ in pipe.recs],
                       "vl": None if cfg.skip_vl else cfg.vl_model},
            **page,
        }
        with open(doc_dir / f"{name}.json", "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False, indent=1)
        if cfg.vis:
            imwrite_unicode(doc_dir / f"{name}_vis.jpg", draw_page(img, page),
                            [cv2.IMWRITE_JPEG_QUALITY, 90])
        index["pages"].append({"page_number": pidx + 1, "json": f"{name}.json",
                               "image": img_name, "text": f"{name}.txt",
                               "doc_text_offset": page_doc_off})

    write_text(doc_dir / f"{doc.stem}.txt", "".join(doc_parts))
    with open(doc_dir / "index.json", "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, indent=1)
    log.info("done: %s -> %s", doc.name, doc_dir)
    stats["seconds"] = round(time.time() - t_doc, 1)
    return stats


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #
def parse_args(argv=None):
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("inputs", nargs="+", help="images, folders, PDFs, TIFFs or glob patterns")
    ap.add_argument("-o", "--output", default="ocr_output")
    ap.add_argument("--recursive", action="store_true")
    ap.add_argument("--pdf-dpi", type=int, default=200)
    ap.add_argument("--vis", action="store_true", help="save block/line/word visualisation")
    ap.add_argument("--skip-existing", action="store_true",
                    help="skip inputs whose output folder already has index.json (resume)")

    g = ap.add_argument_group("devices")
    g.add_argument("--paddle-device", default="gpu:0", help="gpu:0 | cpu")
    g.add_argument("--vl-device", default="cuda", help="cuda | cuda:1 | cpu")

    g = ap.add_argument_group("layout (PP-DocLayoutV3)")
    g.add_argument("--layout-model", default="PP-DocLayoutV3")
    g.add_argument("--layout-model-dir", default=None)
    g.add_argument("--layout-threshold", type=float, default=None)
    g.add_argument("--block-order", choices=["auto", "model", "xycut"], default="auto")

    g = ap.add_argument_group("PP-OCRv5")
    g.add_argument("--det-model", default="PP-OCRv5_server_det")
    g.add_argument("--det-model-dir", default=None)
    g.add_argument("--det-limit-side-len", type=int, default=None,
                   help="detector input size; default = the model's own setting")
    g.add_argument("--det-limit-type", default=None, choices=[None, "min", "max"])
    g.add_argument("--det-thresh", type=float, default=None)
    g.add_argument("--det-box-thresh", type=float, default=None)
    g.add_argument("--det-unclip-ratio", type=float, default=None)
    g.add_argument("--rec-models", default="devanagari_PP-OCRv5_mobile_rec,en_PP-OCRv5_mobile_rec",
                   help="comma list; every line is read by each model and the higher-"
                        "confidence result is kept (good for mixed Hindi/English)")
    g.add_argument("--rec-model-dirs", default="", help="comma list aligned with --rec-models")
    g.add_argument("--rec-batch-size", type=int, default=16)
    g.add_argument("--rec-switch-margin", type=float, default=0.15,
                   help="a recognition model other than the first one is used for a line "
                        "only if its confidence is higher by at least this much")
    g.add_argument("--min-rec-score", type=float, default=0.0)
    g.add_argument("--word-gap-ratio", type=float, default=0.9,
                   help="a white gap >= this x line height inside one recognised word is "
                        "split even without VL (lower = split more). Smaller merged gaps "
                        "are split later from the VL word boundaries")
    g.add_argument("--no-split-merged", action="store_true",
                   help="trust the recogniser's spaces only (no image-driven word split)")
    g.add_argument("--vertical-text", action="store_true",
                   help="allow vertical text lines (default off: a tall detector box is "
                        "treated as stacked lines and split)")
    g.add_argument("--no-line-merge", action="store_true",
                   help="keep PP-OCRv5 detector line pieces as separate lines")
    g.add_argument("--line-block-overlap", type=float, default=0.5,
                   help="min fraction of a line's area inside a block to belong to it")

    g = ap.add_argument_group("PaddleOCR-VL")
    g.add_argument("--vl-model", default="PaddlePaddle/PaddleOCR-VL-1.6",
                   help="local path or HF id of the VL model")
    g.add_argument("--vl-dtype", default="auto", help="auto | bfloat16 | float16 | float32")
    g.add_argument("--vl-max-new-tokens", type=int, default=2048)
    g.add_argument("--vl-crop-pad", type=int, default=8)
    g.add_argument("--vl-min-side", type=int, default=56)
    g.add_argument("--vl-charts", action="store_true", help="also run VL on chart blocks")
    g.add_argument("--vl-mode", choices=["line", "block"], default="line",
                   help="line: read every text line separately (default, much more reliable "
                        "on handwriting); block: one call per layout block")
    g.add_argument("--vl-scripts", default="devanagari,latin",
                   help="scripts the VL text may use; other output is transliterated "
                        "(Bengali/Tamil/...→Devanagari) or replaced by the PP-OCRv5 reading")
    g.add_argument("--no-vl-script-check", action="store_true")
    g.add_argument("--vl-tables", action="store_true",
                   help="read tables with VL's table mode (structure) instead of line by line")
    g.add_argument("--min-long-side", type=int, default=1600,
                   help="images whose long side is smaller are upscaled to this size first "
                        "(WhatsApp/phone-compressed photos); 0 = never")
    g.add_argument("--text-mode", choices=["fusion", "vl", "v5"], default="fusion",
                   help="fusion (default): every word = the reading best supported by all "
                        "readings (PP-OCRv5 x2 + VL x2), impossible spellings penalised; "
                        "vl: VL text with checks (r12 behaviour); v5: PP-OCRv5 text only")
    g.add_argument("--no-rec-tta", dest="rec_tta", action="store_false",
                   help="do not run PP-OCRv5 a 2nd time on the evened-lighting crop")
    g.add_argument("--vl-candidates", type=int, default=2,
                   help="VL readings per line: 1 = evened-lighting crop only, 2 = also the "
                        "original crop; the one agreeing best with PP-OCRv5 is kept")
    g.add_argument("--vl-min-agree", type=float, default=0.4,
                   help="a VL line reading that agrees less than this with the PP-OCRv5 "
                        "reading is treated as a hallucination (PP-OCRv5 text is used)")
    g.add_argument("--skip-vl", action="store_true", help="debug: no VL, use v5 text")

    g = ap.add_argument_group("alignment")
    g.add_argument("--min-match-sim", type=float, default=0.5)
    g.add_argument("--max-merge", type=int, default=3)
    g.add_argument("--keep-nukta", action="store_true")
    g.add_argument("--keep-chandrabindu", action="store_true")
    ap.add_argument("-v", "--verbose", action="store_true")
    return ap.parse_args(argv)


def main(argv=None):
    cfg = parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if cfg.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s", datefmt="%H:%M:%S")
    out_root = Path(cfg.output)
    out_root.mkdir(parents=True, exist_ok=True)
    import text_align as _ta
    import word_boxes as _wb
    versions = {"doc_ocr_pipeline": __version__, "word_boxes": _wb.__version__,
                "text_align": _ta.__version__}
    log.info("code versions: %s   (files: %s, %s)", versions, _wb.__file__, _ta.__file__)
    if len(set(versions.values())) != 1:
        log.error("MIXED CODE VERSIONS - replace all .py files with the latest ones!")
    log.info("detector input: limit_side_len=%s limit_type=%s (None = model default)",
             cfg.det_limit_side_len, cfg.det_limit_type)
    cfg.code_versions = versions
    pipe = DocOCRPipeline(cfg)
    docs = list(iter_documents(cfg.inputs, cfg.recursive))
    if not docs:
        log.error("no input files found")
        return 1
    import csv
    rows, t_all = [], time.time()
    for n, doc in enumerate(docs, 1):
        log.info("===== [%d/%d] %s =====", n, len(docs), doc.name)
        try:
            st = process_document(pipe, doc, out_root, cfg)
            if st is None:
                continue
            located = st["exact"] + st["fuzzy"]
            st["located_pct"] = round(100.0 * located / max(1, st["vl_words"]), 1)
            rows.append({"file": doc.name, "status": "ok", **st})
        except Exception as e:
            log.exception("failed on %s", doc)
            rows.append({"file": doc.name, "status": f"error: {type(e).__name__}: {e}"})
    if rows:
        cols = ["file", "status", "pages", "blocks", "lines", "words", "vl_words", "exact",
                "fuzzy", "weak", "positional", "unlocated", "located_pct", "seconds"]
        summary = out_root / "summary.csv"
        with open(summary, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)
        ok = sum(r["status"] == "ok" for r in rows)
        log.info("finished %d/%d documents in %.1f min -> %s", ok, len(rows),
                 (time.time() - t_all) / 60, summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
