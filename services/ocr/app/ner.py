"""PII spans in OCR page text: person names (IndicNER + XLM-R) + Indian ID / contact numbers.

detect_entities(text) -> [{"start", "end", "label", "score", "text"}] char spans of text.
Name logic follows main_v5: script-aware thresholds, agreement boost, word snapping, not-names list;
spans found by both models are masked as their union.
"""
import os
import re
import unicodedata
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")                   # models come from the local HF cache
os.environ.setdefault("DISABLE_SAFETENSORS_CONVERSION", "1")

MODELS = {"indicner": "ai4bharat/IndicNER", "xlm": "Davlan/xlm-roberta-base-ner-hrl"}
# placeholder for now: one value for every model and script
THRESHOLDS = {(m, s): 0.70 for m in ("indicner", "xlm") for s in ("devanagari", "latin", "mixed")}
AGREEMENT_BOOST, AGREEMENT_MIN_OVERLAP = 1.15, 0.50
MAX_CHARS = 300                                                 # longest piece sent to a model at once
NOT_NAMES_FILE = os.getenv("NOT_NAMES_FILE", str(Path(__file__).with_name("not_names.txt")))

_L, _R = r"(?<![A-Za-z0-9])", r"(?![A-Za-z0-9])"
# label -> pattern; a group named v, if present, is the part that gets masked
RULES = {
    # +91 / +91- prefix optional; 10 digits, or 5+5 split by one space or hyphen
    "PHONE": re.compile(r"(?<![\d+])(?:\+91[ -]?)?(?:\d{10}|\d{5}[ -]\d{5})(?!\d)"),
    # 5 letters (4th = holder type), 4 digits, 1 letter
    "PAN": re.compile(_L + r"[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]" + _R, re.I),
    # EPIC: 3 letters + 7 digits; older state format XX/00/000/000000
    "VOTER_ID": re.compile(_L + r"(?:[A-Z]{3}\d{7}|[A-Z]{2}/\d{2}/\d{3}/\d{6})" + _R, re.I),
    # 1 letter (no Q, X, Z) + 7 digits, first digit non-zero
    "PASSPORT": re.compile(_L + r"[A-PR-WY][1-9]\d{6}" + _R, re.I),
    # 9-18 digits (spaces / hyphens allowed) right after an account keyword
    "BANK_ACCOUNT": re.compile(r"(?:\b(?:a/?c|acc(?:ount|t)?)|खाता)\.?\s*(?:no|number|num|संख्या|सं)?\.?\s*"
                               r"[:#\-]?\s*(?P<v>(?:\d[ -]?){8,17}\d)(?!\d)", re.I),
}
# 12 digits, either unbroken or as 4-4-4 groups split by single spaces
AADHAAR_RE = re.compile(r"(?<!\d)\d{4}( ?)\d{4}\1\d{4}(?!\d)")
_VD = [[int(c) for c in r] for r in ("0123456789", "1234067895", "2340178956", "3401289567", "4012395678",
                                     "5987604321", "6598710432", "7659821043", "8765932104", "9876543210")]
_VP = [[int(c) for c in r] for r in ("0123456789", "1576283094", "5803796142", "8916043527",
                                     "9453126780", "4286573901", "2793806415", "7046913258")]


def verhoeff_ok(digits):
    c = 0
    for i, n in enumerate(reversed(digits)):
        c = _VD[c][_VP[i % 8][n]]
    return c == 0


def regex_entities(text):
    hits = [(m.span("v" if "v" in rx.groupindex else 0), lab)
            for lab, rx in RULES.items() for m in rx.finditer(text)]
    for m in AADHAAR_RE.finditer(text):
        d = [int(c) for c in m.group() if c != " "]
        if d[0] > 1 and verhoeff_ok(d):                         # Aadhaar never starts with 0 or 1
            hits.append((m.span(), "AADHAAR"))
    out = []
    for (a, b), lab in sorted(hits, key=lambda h: (h[0][0], h[0][0] - h[0][1])):
        if out and a < out[-1]["end"]:                          # overlap: longest label, union span
            out[-1]["end"] = max(out[-1]["end"], b)
        else:
            out.append({"start": a, "end": b, "label": lab, "score": 1.0})
    return out


# --------------------------------------------------------------------------- #
# Names
# --------------------------------------------------------------------------- #
_pipes = None


def _load():
    global _pipes
    if _pipes is None:
        import torch
        from transformers import AutoModelForTokenClassification, AutoTokenizer, pipeline
        dev = 0 if torch.cuda.is_available() else -1
        tok_kw = {"xlm": {"fix_mistral_regex": True}}               # XLM-R ships a faulty pre-tokenizer regex
        _pipes = {k: pipeline("ner", model=AutoModelForTokenClassification.from_pretrained(m),
                              tokenizer=AutoTokenizer.from_pretrained(m, use_fast=True, **tok_kw.get(k, {})),
                              aggregation_strategy="simple", device=dev) for k, m in MODELS.items()}
    return _pipes


def _script(t):
    dev = len(re.findall(r"[\u0900-\u097F]", t))
    lat = len(re.findall(r"[A-Za-z]", t))
    r = dev / (dev + lat) if dev + lat else 0.0
    return "devanagari" if r >= 0.55 else "latin" if r <= 0.15 else "mixed"


def _overlap(a, b):
    small = min(a["end"] - a["start"], b["end"] - b["start"])
    return max(0, min(a["end"], b["end"]) - max(a["start"], b["start"])) / small if small > 0 else 0.0


def _hybrid(spans, text):
    """Per-model threshold by script; a span both models found becomes their union, score boosted."""
    sc = _script(text)
    ind, xlm = ([s for s in spans[k] if s["score"] >= THRESHOLDS[(k, sc)]] for k in MODELS)
    used, out = set(), []
    for s in ind:
        j = max(range(len(xlm)), key=lambda j: _overlap(s, xlm[j]), default=None)
        if j is not None and _overlap(s, xlm[j]) > AGREEMENT_MIN_OVERLAP:
            used.add(j)
            s = {"start": min(s["start"], xlm[j]["start"]), "end": max(s["end"], xlm[j]["end"]),
                 "score": min(1.0, s["score"] * AGREEMENT_BOOST)}
        out.append(s)
    return out + [s for j, s in enumerate(xlm) if j not in used]


_STOP = set(" /\\:;,()[]{}<>\"'\t\n\r")
_PRE = re.compile(r"^([\s:\-.,'\"/()]+|[A-Za-z]/[a-zA-Z]?\.?\s*|[a-zA-Z](?:\.\s*|\s+))")
_SUF = re.compile(r"(\s+[a-zA-Z]|[\s:\-.,'\"/()]+)$")


def _wch(c):
    return c.isalnum() or unicodedata.category(c)[0] == "M"      # Indic vowel signs are marks


def _snap(t, a, b):
    """Grow a span to whole words (initials stay attached); stop at delimiters."""
    while a > 0 and t[a - 1] not in _STOP and (
            _wch(t[a - 1]) or t[a - 1] == "." and a > 1 and t[a - 2].isalpha()
            and (a == 2 or not _wch(t[a - 3]))):
        a -= 1
    while b < len(t) and t[b] not in _STOP and (
            _wch(t[b]) or t[b] == "." and b + 1 < len(t) and _wch(t[b + 1])):
        b += 1
    return a, b


def _clean(t, a, b):
    """Strip edge punctuation, relation prefixes and dangling single letters."""
    while (m := _PRE.match(t[a:b])) and 0 < m.end() < b - a:
        a += m.end()
    while (m := _SUF.search(t[a:b])) and m.start() > 0:
        b = a + m.start()
    return a, b


def _not_names():
    p = Path(NOT_NAMES_FILE)
    lines = p.read_text("utf-8").splitlines() if p.exists() else []
    return {k for k in (tuple(w.strip(".,;:!?'\"()-।").casefold() for w in ln.split()) for ln in lines) if k}


def _trim(t, a, b, block):
    """Remove not-names phrases from the span edges; None if nothing is left."""
    toks = [(a + m.start(), a + m.end(), m.group().strip(".,;:!?'\"()-।").casefold())
            for m in re.finditer(r"\S+", t[a:b])]
    n = max(map(len, block), default=0)
    for left in (True, False):
        while toks:
            k = next((k for k in range(min(n, len(toks)), 0, -1)
                      if tuple(x[2] for x in (toks[:k] if left else toks[-k:])) in block), 0)
            if not k:
                break
            toks = toks[k:] if left else toks[:-k]
    return (toks[0][0], toks[-1][1]) if toks else None


def _finalize(spans, t, block):
    """Whole-word spans; touching spans join unless a delimiter separates them."""
    cand = []
    for s in spans:
        a, b = _clean(t, *_snap(t, s["start"], s["end"]))
        w = t[a:b]
        if len(w) >= 2 and not w.isdigit() and not re.match(r"^[A-Z]\.([A-Z]\.)+[A-Za-z]+$", w):
            cand.append([a, b, s["score"]])
    merged = []
    for a, b, sc in sorted(cand):
        m = merged[-1] if merged else None
        if m and a <= m[1] + 1 and not re.search(r"[/\\;:]", t[m[0]:max(m[1], b)]):
            m[0], m[1] = _clean(t, m[0], max(m[1], b))
            m[2] = max(m[2], sc)
        else:
            merged.append([a, b, sc])
    out = []
    for a, b, sc in merged:
        ab = _trim(t, a, b, block) if block else (a, b)
        if ab:
            out.append((*ab, round(sc, 4)))
    return out


def _pieces(text):
    """(offset, piece) per text line; long lines cut at spaces."""
    for m in re.finditer(r"[^\n]+", text):
        s, line = m.start(), m.group()
        while line.strip():
            cut = len(line) if len(line) <= MAX_CHARS else (line.rfind(" ", 0, MAX_CHARS) + 1 or MAX_CHARS)
            yield s, line[:cut]
            s, line = s + cut, line[cut:]


def name_entities(text, batch_size=32):
    units = {}                                                     # each distinct piece is inferred once
    for off, p in _pieces(text):
        units.setdefault(p, []).append(off)
    if not units:
        return []
    keys = list(units)
    raw = {}
    for k, pipe in _load().items():
        res = pipe(keys, batch_size=batch_size)
        if len(keys) == 1 and res and isinstance(res[0], dict):
            res = [res]
        # a hit on a single character is a sub-word guess, not evidence of a name
        raw[k] = [[{"start": e["start"], "end": e["end"], "score": float(e["score"])}
                   for e in items if e["entity_group"].upper() in ("PER", "PERSON")
                   and len(p[e["start"]:e["end"]].strip()) > 1] for p, items in zip(keys, res)]
    block, out = _not_names(), []
    for i, p in enumerate(keys):
        for a, b, sc in _finalize(_hybrid({k: raw[k][i] for k in MODELS}, p), p, block):
            out += [{"start": o + a, "end": o + b, "label": "PERSON", "score": sc} for o in units[p]]
    return out


def detect_entities(text):
    ents = sorted(regex_entities(text) + name_entities(text), key=lambda e: e["start"])
    return [dict(e, text=text[e["start"]:e["end"]]) for e in ents]
