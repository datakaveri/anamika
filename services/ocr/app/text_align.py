# -*- coding: utf-8 -*-
"""
text_align.py
-------------
1. Script-aware normalisation (Hindi / Devanagari + English) so that the words
   produced by PP-OCRv5 and by PaddleOCR-VL can be compared fairly.
2. Tokenisation of the VL output that keeps the exact character offsets of every
   word inside the saved .txt file (so the search tool can go from a selection
   in the text file straight to a box).
3. A banded dynamic-programming alignment between the VL word sequence and the
   PP-OCRv5 word sequence of the same block.  It supports 1:1, 1:N and N:1
   matches (a word that one model split and the other merged) plus gaps.
"""
__version__ = "2026-10-01.r15"

import re
import unicodedata

try:  # rapidfuzz is ~50x faster than difflib, use it when available
    from rapidfuzz.distance import Levenshtein as _Lev

    def _ratio(a, b):
        return _Lev.normalized_similarity(a, b)
except Exception:  # pragma: no cover
    from difflib import SequenceMatcher

    def _ratio(a, b):
        return SequenceMatcher(None, a, b, autojunk=False).ratio()


# --------------------------------------------------------------------------- #
# Normalisation
# --------------------------------------------------------------------------- #
_ZERO_WIDTH = dict.fromkeys(map(ord, "\u200b\u200c\u200d\u2060\ufeff\u00ad"), None)
_DEVANAGARI_DIGITS = {0x0966 + i: str(i) for i in range(10)}
_NUKTA = "\u093c"
_CHANDRABINDU = "\u0901"
_ANUSVARA = "\u0902"


def normalize_token(s, drop_nukta=True, fold_nasal=True):
    """Canonical comparison form of a word.

    * NFD -> drop nukta -> NFC   (OCR engines are inconsistent with nukta and
      with precomposed letters such as U+0929 / U+0958..U+095F)
    * remove ZWJ / ZWNJ / ZWSP / soft hyphen
    * Devanagari digits -> ASCII digits
    * chandrabindu -> anusvara (very common OCR confusion)
    * casefold (English)
    * keep only letters, marks and digits (drops punctuation, danda, symbols)
    """
    if not s:
        return ""
    s = s.translate(_ZERO_WIDTH).translate(_DEVANAGARI_DIGITS)
    s = unicodedata.normalize("NFD", s)
    if drop_nukta:
        s = s.replace(_NUKTA, "")
    s = unicodedata.normalize("NFC", s)
    if fold_nasal:
        s = s.replace(_CHANDRABINDU, _ANUSVARA)
    s = s.casefold()
    return "".join(ch for ch in s if unicodedata.category(ch)[0] in "LMN")


def similarity(a, b):
    """Normalised Levenshtein similarity in [0, 1] on already-normalised strings."""
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return float(_ratio(a, b))


# --------------------------------------------------------------------------- #
# Tokenisation with character spans
# --------------------------------------------------------------------------- #
# HTML / OTSL tags (<td>, <fcel>, <nl> ...), HTML entities, LaTeX commands and
# markdown syntax characters are blanked out (same length) so offsets survive.
_MARKUP_RE = re.compile(
    r"<[^<>\n]{0,60}>|&[a-zA-Z]{2,8};|&#\d{1,6};|\\[a-zA-Z]+|[#*_`|~$^{}\[\]<>]"
)


def mask_markup(text):
    return _MARKUP_RE.sub(lambda m: " " * len(m.group()), text)


def _is_edge_punct(ch):
    return unicodedata.category(ch)[0] in "PSZ"


def tokenize_with_spans(text, base_offset=0, **norm_kw):
    """Split VL text into words. Every token keeps [start, end) offsets
    (base_offset + local offset) into the page text file."""
    masked = mask_markup(text)
    tokens = []
    for m in re.finditer(r"\S+", masked):
        s, e = m.start(), m.end()
        while s < e and _is_edge_punct(text[s]):
            s += 1
        while e > s and _is_edge_punct(text[e - 1]):
            e -= 1
        if s >= e:
            continue
        raw = text[s:e]
        norm = normalize_token(raw, **norm_kw)
        if not norm:
            continue
        tokens.append({"text": raw, "norm": norm,
                       "start": base_offset + s, "end": base_offset + e})
    return tokens


# --------------------------------------------------------------------------- #
# Alignment
# --------------------------------------------------------------------------- #
def align_sequences(a, b, max_merge=3, gap_penalty=0.35, merge_penalty=0.05,
                    band_frac=0.3, min_band=12, max_band=80):
    """Banded global alignment of two lists of normalised words.

    Returns a list of ops ``(a_indices, b_indices, similarity)``:
      * both non-empty -> match (1:1, 1:N or N:1)
      * one empty      -> gap
    """
    n, m = len(a), len(b)
    if n == 0 or m == 0:
        return [([i], [], 0.0) for i in range(n)] + [([], [j], 0.0) for j in range(m)]

    band = max(min_band, min(max_band, int(band_frac * max(n, m))))
    band = max(band, int(math_ceil(m / n)) + max_merge + 1)

    score = [dict() for _ in range(n + 1)]
    back = [dict() for _ in range(n + 1)]
    score[0][0] = 0.0

    for i in range(n + 1):
        centre = i * m / n
        lo, hi = max(0, int(centre - band)), min(m, int(centre + band) + 1)
        row, brow = score[i], back[i]
        for j in range(lo, hi + 1):
            if i == 0 and j == 0:
                continue
            best, bk = float("-inf"), None
            if i > 0:                                   # VL word without OCR word
                p = score[i - 1].get(j)
                if p is not None and p - gap_penalty > best:
                    best, bk = p - gap_penalty, (1, 0, 0.0)
            if j > 0:                                   # OCR word without VL word
                p = row.get(j - 1)
                if p is not None and p - gap_penalty > best:
                    best, bk = p - gap_penalty, (0, 1, 0.0)
            for da in range(1, max_merge + 1):
                if da > i:
                    break
                prow = score[i - da]
                for db in range(1, max_merge + 1):
                    if db > j or (da > 1 and db > 1):
                        break
                    p = prow.get(j - db)
                    if p is None:
                        continue
                    s = similarity("".join(a[i - da:i]), "".join(b[j - db:j]))
                    v = p + (2.0 * s - 1.0) - merge_penalty * (da + db - 2)
                    if v > best:
                        best, bk = v, (da, db, s)
            if bk is not None:
                row[j], brow[j] = best, bk

    if m not in back[n]:  # should not happen, but never crash
        return [([i], [], 0.0) for i in range(n)] + [([], [j], 0.0) for j in range(m)]

    ops, i, j = [], n, m
    while i > 0 or j > 0:
        da, db, s = back[i][j]
        ops.append((list(range(i - da, i)), list(range(j - db, j)), s))
        i, j = i - da, j - db
    ops.reverse()
    return ops


def math_ceil(x):
    return int(x) if x == int(x) else int(x) + 1


def resolve_alignment(ops, n_a, a_norm, b_norm, min_sim=0.5):
    """Turn alignment ops into one record per VL word.

    type values:
      exact / fuzzy / weak (+ "_merge" for 1:N / N:1)
      positional  : VL and OCR both had unmatched words between two anchors;
                    they are paired by position (typical for bad handwriting)
      unlocated   : VL word has no OCR counterpart at all
    """
    result = [{"b": [], "sim": 0.0, "type": "unlocated"} for _ in range(n_a)]
    pend_a, pend_b = [], []

    def flush():
        if pend_a and pend_b:
            la, lb = len(pend_a), len(pend_b)
            for k, ai in enumerate(pend_a):
                if lb >= la:
                    s0 = k * lb // la
                    s1 = max(s0 + 1, (k + 1) * lb // la)
                    bs = pend_b[s0:s1]
                else:
                    bs = [pend_b[min(lb - 1, k * lb // la)]]
                s = similarity(a_norm[ai], "".join(b_norm[x] for x in bs))
                result[ai] = {"b": bs, "sim": s, "type": "positional"}
        pend_a.clear()
        pend_b.clear()

    for ia, ib, s in ops:
        if ia and ib:
            flush()
            t = "exact" if s >= 0.999 else ("fuzzy" if s >= min_sim else "weak")
            if len(ia) > 1 or len(ib) > 1:
                t += "_merge"
            for ai in ia:
                result[ai] = {"b": list(ib), "sim": s, "type": t}
        elif ia:
            pend_a.extend(ia)
        else:
            pend_b.extend(ib)
    flush()
    return result


# --------------------------------------------------------------------------- #
# Word-level fusion of several readings of one line (ROVER-style)
# --------------------------------------------------------------------------- #
_CONS = set(range(0x0915, 0x093A)) | set(range(0x0958, 0x0960)) | {0x0972, 0x0979, 0x097A}
_VOWEL_SIGNS = set(range(0x093E, 0x094D)) | {0x0962, 0x0963, 0x0955, 0x0956, 0x0957}
_VIRAMA_CP = 0x094D
_NUKTA_CP = 0x093C
_MODS = {0x0901, 0x0902, 0x0903}


def devanagari_invalid(word):
    """Number of impossible Devanagari spellings in a word (typical OCR garbage:
    'हेै' two vowel signs, '्ोल' virama+vowel sign, 'दु5र' digit inside letters,
    a word starting with a matra, Latin mixed with Devanagari)."""
    bad = 0
    prev = None
    has_dev = any(0x0900 <= ord(c) <= 0x097F for c in word)
    has_lat = any(c.isascii() and c.isalpha() for c in word)
    has_digit = any(c.isdigit() for c in word)
    has_letter = any(unicodedata.category(c)[0] == "L" for c in word)
    if has_dev and has_lat:
        bad += 1
    if has_digit and has_letter:
        bad += 1
    for i, ch in enumerate(word):
        cp = ord(ch)
        if cp in _VOWEL_SIGNS or cp == _VIRAMA_CP or cp == _NUKTA_CP:
            if prev is None:
                bad += 1
            elif cp in _VOWEL_SIGNS and (prev in _VOWEL_SIGNS or prev == _VIRAMA_CP or prev in _MODS):
                bad += 1
            elif cp == _VIRAMA_CP and prev not in _CONS and prev != _NUKTA_CP:
                bad += 1
        elif cp in _MODS and prev is not None and prev == _VIRAMA_CP:
            bad += 1
        prev = cp if (0x0900 <= cp <= 0x097F) else None
    return bad


_JUNK_CH = set("$\\{}^_~|<>@#")


def _script_penalty(word, dev_line):
    """On a Devanagari line: Latin words, markup junk and short bare numbers lose
    against any Devanagari candidate."""
    if not dev_line:
        return 0.0
    w = word.strip(".,;:!?\"'।॥()-")
    pen = 0.0
    if any(c in _JUNK_CH for c in w):
        pen += 2.0
    if any(c.isascii() and c.isalpha() for c in w):
        pen += 1.5
    if w.isdigit() and len(w) <= 3:
        pen += 0.6
    return pen


def _number_for_word_penalty(cand, pivot_word):
    """A bare number must not replace a word that has letters."""
    c = cand.strip(".,;:!?\"'।॥()-")
    has_letters = any(unicodedata.category(ch)[0] == "L" for ch in pivot_word)
    return 0.8 if (c.isdigit() and has_letters) else 0.0


def _strip_junk(word):
    w = "".join(c for c in word if c not in _JUNK_CH)
    return w if w.strip() else word


def fuse_readings(pivot, others, invalid_penalty=0.6, max_merge=2, extra=None):
    """Combine several readings of the same line word by word.
    pivot  : the reading whose word segmentation is kept (PP-OCRv5 - its words
             are the ones the boxes were cut for)
    others : other readings (other recognisers, VL on several crops)
    For every pivot word the candidates are the pivot word plus the aligned word
    of each other reading; the winner is the candidate most similar to all the
    others (medoid), minus a penalty for impossible spellings."""
    P = pivot.split()
    if not P:
        return pivot
    dev = sum(1 for c in pivot if 0x0900 <= ord(c) <= 0x097F)
    lat = sum(1 for c in pivot if c.isascii() and c.isalpha())
    dev_line = dev >= 2 * max(1, lat)
    cands = [[w] for w in P]
    for i, cs in (extra or {}).items():          # word-level re-readings
        if 0 <= i < len(cands):
            cands[i].extend(cs)

    pn = [normalize_token(w) for w in P]
    for h in others:
        H = h.split()
        if not H:
            continue
        hn = [normalize_token(w) for w in H]
        ops = align_sequences(pn, hn, max_merge=max_merge)
        for k, (ia, ib, s) in enumerate(ops):
            if len(ia) == 1 and len(ib) == 1 and (s >= 0.3 or (dev_line and _script_penalty(P[ia[0]], True) > 0)):
                cands[ia[0]].append(H[ib[0]])
            elif dev_line and len(ia) == 1 and not ib and _script_penalty(P[ia[0]], True) > 0:
                # junk word left unmatched: pair it with an unmatched word right next to it
                for kk in (k - 1, k + 1):
                    if 0 <= kk < len(ops) and not ops[kk][0] and len(ops[kk][1]) == 1:
                        cands[ia[0]].append(H[ops[kk][1][0]])
                        break
        if dev_line and len(H) == len(P):                # same word count -> positional pairing
            for i in range(len(P)):
                if _script_penalty(P[i], True) > 0 and H[i] not in cands[i]:
                    cands[i].append(H[i])
    out = []
    for i, cs in enumerate(cands):
        if not pn[i] or len(cs) == 1:
            out.append(_strip_junk(P[i]) if dev_line else P[i])
            continue
        best, best_sc = P[i], None
        norms = [normalize_token(c) for c in cs]
        for k, c in enumerate(cs):
            if not norms[k]:
                continue
            sc = sum(similarity(norms[k], norms[j]) for j in range(len(cs)) if j != k)
            sc -= invalid_penalty * devanagari_invalid(c)
            sc -= _script_penalty(c, dev_line)
            if k > 0:
                sc -= _number_for_word_penalty(c, P[i])
            if k == 0:
                sc += 1e-3                     # tie -> keep the pivot word
            if best_sc is None or sc > best_sc:
                best, best_sc = c, sc
        # keep the pivot's punctuation (e.g. 'था,' / 'है।') around the chosen word
        lead = P[i][:len(P[i]) - len(P[i].lstrip(".,;:!?\"'।॥()-"))]
        tail = P[i][len(P[i].rstrip(".,;:!?\"'।॥()-")):]
        core = best.strip(".,;:!?\"'।॥()-")
        word = lead + core + tail if core else P[i]
        out.append(_strip_junk(word) if dev_line else word)
    return " ".join(out)
