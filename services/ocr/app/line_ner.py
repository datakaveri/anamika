"""Line-based PII detection for documents that already contain text (DOCX).

Same models, thresholds and rules as ner.py (reused, not changed). Only the chunking differs:
  * text is cut at line breaks: every line goes to the NER models on its own
  * a line is cut further only if it exceeds the models' 512-token limit; then it is split
    at sentence ends, with ~OVERLAP_CHARS shared between neighbouring pieces so a name at
    a cut is still seen whole by one of them
"""
import re

import ner

MAX_TOKENS = 500            # IndicNER (BERT) and XLM-R base accept 512 incl. special tokens
OVERLAP_CHARS = 60
_SENT_END = re.compile(r"(?<=[.!?।|])\s+")


def _n_tokens(text):
    return max(len(p.tokenizer(text, add_special_tokens=False)["input_ids"]) for p in ner._load().values())


def _split_long(line):
    """(offset, piece) for one line longer than MAX_TOKENS: sentence-sized pieces with overlap."""
    bounds = [0] + [m.end() for m in _SENT_END.finditer(line)] + [len(line)]
    units = [(a, b) for a, b in zip(bounds, bounds[1:]) if b > a]
    fine = []                                       # a single over-long sentence: cut at spaces
    unit_max = MAX_TOKENS - OVERLAP_CHARS - 10      # room for the overlap carried into a piece
    for a, b in units:
        while _n_tokens(line[a:b]) > unit_max:
            cut = line.rfind(" ", a, a + (b - a) // 2) + 1 or a + (b - a) // 2
            fine.append((a, cut))
            a = cut
        fine.append((a, b))
    start = 0
    while start < len(line):
        end = start
        for a, b in fine:
            if b <= end:
                continue
            if end > start and _n_tokens(line[start:b]) > unit_max:
                break
            end = b
        yield start, line[start:end]
        if end >= len(line):
            return
        nxt = line.rfind(" ", start + 1, max(start + 1, end - OVERLAP_CHARS))
        start = nxt + 1 if nxt > start else end


def pieces(text):
    """(offset, piece) per line; over-long lines split as described above."""
    for m in re.finditer(r"[^\n]+", text):
        line = m.group()
        if not line.strip():
            continue
        if len(line) < 400 or _n_tokens(line) <= MAX_TOKENS:     # 400 chars can't reach 500 tokens
            yield m.start(), line
        else:
            for off, p in _split_long(line):
                yield m.start() + off, p


def _merge(spans):
    """Union of overlapping spans (overlap windows report the same name twice)."""
    out = []
    for s in sorted(spans, key=lambda s: (s["start"], -s["end"])):
        if out and s["start"] < out[-1]["end"]:
            o = out[-1]
            if s["end"] - s["start"] > o["end"] - o["start"]:
                o["label"] = s["label"]
            o["end"], o["score"] = max(o["end"], s["end"]), max(o["score"], s["score"])
        else:
            out.append(dict(s))
    return out


def _strip(p, e):
    """Model span without edge whitespace. XLM-R spans start at the space before a word
    (" Ramesh"); left as is, ner._snap would grow them into the previous word ("of Ramesh")."""
    a, b = e["start"], e["end"]
    while a < b and p[a].isspace():
        a += 1
    while b > a and p[b - 1].isspace():
        b -= 1
    return {"start": a, "end": b, "score": float(e["score"])}


def name_entities(text, batch_size=32):
    units = {}
    for off, p in pieces(text):
        units.setdefault(p, []).append(off)
    if not units:
        return []
    keys = list(units)
    raw = {}
    for k, pipe in ner._load().items():
        res = pipe(keys, batch_size=batch_size)
        if len(keys) == 1 and res and isinstance(res[0], dict):
            res = [res]
        raw[k] = [[_strip(p, e) for e in items if e["entity_group"].upper() in ("PER", "PERSON")
                   and len(p[e["start"]:e["end"]].strip()) > 1] for p, items in zip(keys, res)]
    block, out = ner._not_names(), []
    for i, p in enumerate(keys):
        for a, b, sc in ner._finalize(ner._hybrid({k: raw[k][i] for k in ner.MODELS}, p), p, block):
            out += [{"start": o + a, "end": o + b, "label": "PERSON", "score": sc} for o in units[p]]
    return _merge(out)


def detect(text):
    """Entities in text: rules on the whole text, names line by line."""
    ents = _merge(ner.regex_entities(text) + name_entities(text))
    return [dict(e, text=text[e["start"]:e["end"]]) for e in ents]
