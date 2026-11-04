# -*- coding: utf-8 -*-
"""
word_boxes.py
-------------
Raw PP-OCRv5 modules (TextDetection / TextRecognition) give line polygons and
line text, not word boxes.  This module:

1. Rectifies each (possibly skewed) line polygon into a straight crop with a
   perspective transform, exactly like PP-OCR does before recognition.
2. Splits the crop into word boxes using the recognised text: the number of
   words comes from the text, the cut positions come from the white gaps in the
   vertical ink-projection profile, guided by where each word is *expected* to
   be (proportional to its visual length).  This works for Devanagari (the
   shirorekha is broken between words) and for handwriting (irregular gaps).
3. Maps every word rectangle back to the original image with the inverse
   perspective transform, so word polygons follow the line skew.
"""
__version__ = "2026-10-01.r15"

import unicodedata

import cv2
import numpy as np

_VIRAMA = "\u094d"
_JOINERS = ("\u200c", "\u200d")


def poly_to_bbox(poly):
    p = np.asarray(poly, dtype=np.float32).reshape(-1, 2)
    return [float(p[:, 0].min()), float(p[:, 1].min()),
            float(p[:, 0].max()), float(p[:, 1].max())]


def _order_quad(pts):
    s = pts.sum(1)
    d = np.diff(pts, axis=1).ravel()
    return np.array([pts[np.argmin(s)], pts[np.argmin(d)],
                     pts[np.argmax(s)], pts[np.argmax(d)]], dtype=np.float32)


def quad_from_poly(poly):
    pts = np.asarray(poly, dtype=np.float32).reshape(-1, 2)
    if len(pts) == 4:
        return pts  # PP-OCR det already returns tl, tr, br, bl
    rect = cv2.minAreaRect(pts)
    return _order_quad(cv2.boxPoints(rect).astype(np.float32))


def rectify_line(image, poly, allow_rotate=False):
    """Return (crop, Minv, (w, h), rotated). Minv maps crop coords -> image coords
    (coords of the *unrotated* crop). Tall boxes are only rotated (vertical text)
    when allow_rotate is set - in Hindi/English handwriting a tall box is stacked
    words, not vertical text."""
    quad = quad_from_poly(poly)
    w = int(round(max(np.linalg.norm(quad[0] - quad[1]), np.linalg.norm(quad[3] - quad[2]))))
    h = int(round(max(np.linalg.norm(quad[0] - quad[3]), np.linalg.norm(quad[1] - quad[2]))))
    w, h = max(w, 2), max(h, 2)
    dst = np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32)
    M = cv2.getPerspectiveTransform(quad, dst)
    crop = cv2.warpPerspective(image, M, (w, h), flags=cv2.INTER_CUBIC,
                               borderMode=cv2.BORDER_REPLICATE)
    rotated = allow_rotate and h / float(w) >= 1.5   # vertical text -> rotate like PP-OCR
    if rotated:
        crop = np.ascontiguousarray(np.rot90(crop))
    return crop, np.linalg.inv(M), (w, h), rotated


_RA = "\u0930"


def visual_weight(token):
    """Approximate rendered width of a word in 'full letters' (Devanagari aware).

    * non-spacing marks (upper/lower matras, nukta, anusvara, virama) -> 0
    * reph (र + ्, drawn as a hook above) and rakar (् + र, a stroke below) -> 0
    * half consonants (consonant + ्, e.g. प् in प्त)                          -> 0.5
    * spacing vowel signs (ा ि ी ो ौ ः)                                     -> 0.5
    * danda and other punctuation                                          -> 0.4
    * every other letter / digit                                           -> 1
    """
    w = 0.0
    chars = list(token)
    for i, ch in enumerate(chars):
        cat = unicodedata.category(ch)
        if cat in ("Mn", "Me", "Cf"):
            continue
        nxt = chars[i + 1] if i + 1 < len(chars) else ""
        prv = chars[i - 1] if i > 0 else ""
        if ch == _RA and (nxt == _VIRAMA or prv == _VIRAMA):
            continue                                   # reph / rakar
        if nxt == _VIRAMA:
            w += 0.5                                   # half form
        elif cat == "Mc":
            w += 0.5
        elif cat[0] in "PS":
            w += 0.4
        else:
            w += 1.0
    return max(w, 0.4)


def _ink_mask(crop):
    """Pen strokes of a line crop, robust to uneven lighting (phone photos):
    the paper brightness is estimated locally (grey closing removes the strokes),
    divided out, and only then thresholded (Otsu, clamped)."""
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if crop.ndim == 3 else crop
    H = gray.shape[0]
    k = max(15, int(0.6 * H)) | 1
    bg = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    norm = cv2.divide(gray, np.maximum(bg, 1), scale=255)
    norm = cv2.GaussianBlur(norm, (3, 3), 0)
    t, _ = cv2.threshold(norm, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    t = float(np.clip(t, 150, 235))
    return _remove_rule_strokes(norm < t)


def _remove_rule_strokes(ink, max_h_ratio=0.14, min_aspect=6.0, min_w_ratio=0.6,
                         run_ratio=0.5, band_search=(0.12, 0.75)):
    """Remove underlines, ruled lines and long dashes so they don't hide word gaps.

    (a) separate thin & long components are dropped
    (b) long horizontal runs lying above / below the headline (shirorekha) band are
        dropped even if they touch a letter (e.g. the underline of a heading that
        cuts into the top of this line). The headline band itself is kept.
    """
    H, W = ink.shape
    out = ink.copy()
    n, lab, stats, _ = cv2.connectedComponentsWithStats(out.astype(np.uint8), 8)
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if h <= max_h_ratio * H and w >= min_aspect * h and w >= min_w_ratio * H:
            out[lab == i] = False

    band, hm = headline_band(out, run_ratio, band_search)
    if hm is None:
        return out
    keep_rows = np.zeros(H, bool)                # no headline (e.g. English): drop all rules
    if band is not None:
        m = max(2, int(0.04 * H))
        keep_rows[max(0, band[0] - m):band[1] + m + 1] = True
    out[hm & ~keep_rows[:, None]] = False
    return out


def headline_band(ink, run_ratio=0.5, band_search=(0.12, 0.75)):
    """Rows of the Devanagari shirorekha: the rows with the most long horizontal
    ink runs inside the middle of the line. Returns ((top, bottom) | None, run_mask)."""
    H, W = ink.shape
    k = max(15, int(run_ratio * H))
    if W <= k:
        return None, None
    hm = cv2.morphologyEx(ink.astype(np.uint8), cv2.MORPH_OPEN,
                          cv2.getStructuringElement(cv2.MORPH_RECT, (k, 1))) > 0
    r = hm.sum(1)
    lo = int(band_search[0] * H)
    hi = max(lo + 1, int(band_search[1] * H))
    if r[lo:hi].max() < 0.15 * W:                # too little headline -> not Devanagari-like
        return None, hm
    peak = lo + int(np.argmax(r[lo:hi]))
    thr = 0.35 * r[peak]
    top, bot = peak, peak
    while top > 0 and r[top - 1] >= thr:
        top -= 1
    while bot < H - 1 and r[bot + 1] >= thr:
        bot += 1
    return (top, bot), hm


def _gaps(ink_cols, x_lo, x_hi):
    gaps, start = [], None
    for x in range(x_lo, x_hi):
        if not ink_cols[x]:
            if start is None:
                start = x
        elif start is not None:
            gaps.append((start, x))
            start = None
    return gaps


def _tight(ink, a, b, H, pad=1):
    a, b = int(a), int(max(b, a + 1))
    r0 = getattr(ink, "r0", 0)
    cols = np.where(np.asarray(ink[r0:, a:b]).any(0))[0]
    if len(cols) == 0:
        return (a, 0, b, H)
    x0 = a + cols[0]
    x1 = a + cols[-1] + 1
    sub = np.asarray(ink[:, x0:x1])
    rows = np.where(sub.any(1))[0]
    if len(rows) == 0:
        return (a, 0, b, H)
    return (max(0, x0 - pad), max(0, rows[0] - pad),
            min(ink.shape[1], x1 + pad), min(H, rows[-1] + 1 + pad))


def grapheme_clusters(text):
    """Split a word into user-perceived characters. Devanagari conjuncts
    (consonant + virama + consonant) and all matras stay in one cluster."""
    clusters = []
    for ch in text:
        if clusters and (unicodedata.category(ch)[0] == "M" or ch in _JOINERS
                         or clusters[-1][-1] == _VIRAMA or clusters[-1][-1] in _JOINERS):
            clusters[-1] += ch
        else:
            clusters.append(ch)
    return clusters


def split_text_by_widths(token, widths):
    """Split a merged token (e.g. 'हीहैमध्य') into len(widths) parts whose visual
    lengths follow the segment widths. Returns None if it cannot be split."""
    cl = grapheme_clusters(token)
    n = len(widths)
    if n <= 1 or len(cl) < n:
        return None
    cw = [visual_weight(c) for c in cl]
    cum = np.cumsum(cw) / float(sum(cw))
    W = float(sum(widths))
    cuts, prev, acc = [], 0, 0.0
    for k in range(n - 1):
        acc += widths[k] / W
        lo, hi = prev + 1, len(cl) - (n - 1 - k)
        best = min(range(lo, hi + 1), key=lambda i: abs(cum[i - 1] - acc))
        cuts.append(best)
        prev = best
    b = [0] + cuts + [len(cl)]
    return ["".join(cl[b[i]:b[i + 1]]) for i in range(n)]


def assign_tokens_to_segments(tokens, seg_widths):
    """Partition V visual segments into len(tokens) contiguous groups so that each
    group's width share matches the token's visual-length share (DP)."""
    k, V = len(tokens), len(seg_widths)
    tw = np.array([visual_weight(t) for t in tokens], float)
    tw /= tw.sum()
    sw = np.array(seg_widths, float)
    cs = np.concatenate([[0.0], np.cumsum(sw) / max(sw.sum(), 1e-6)])
    ncl = [len(grapheme_clusters(t)) for t in tokens]
    INF = float("inf")
    dp = np.full((k + 1, V + 1), INF)
    bk = np.zeros((k + 1, V + 1), int)
    dp[0, 0] = 0.0
    for i in range(1, k + 1):
        for j in range(i, V - (k - i) + 1):
            for p in range(i - 1, j):
                if dp[i - 1, p] == INF:
                    continue
                c = (cs[j] - cs[p] - tw[i - 1]) ** 2
                if j - p > ncl[i - 1]:          # more segments than characters
                    c += 1.0
                v = dp[i - 1, p] + c
                if v < dp[i, j]:
                    dp[i, j], bk[i, j] = v, p
    groups, j = [], V
    for i in range(k, 0, -1):
        p = bk[i, j]
        groups.append((p, j))
        j = p
    return groups[::-1]


def _denoise_columns(ink, ink_cols, H, noise_mass_ratio=0.03, noise_width_ratio=0.12):
    """Drop tiny ink runs (paper specks, dots) so they do not break up real gaps.
    A danda '।' has enough ink mass to survive."""
    col = ink.sum(0)
    out = ink_cols.copy()
    W = len(ink_cols)
    x = 0
    while x < W:
        if out[x]:
            s = x
            while x < W and out[x]:
                x += 1
            if (x - s) <= noise_width_ratio * H and col[s:x].sum() < noise_mass_ratio * H * H:
                out[s:x] = False
        else:
            x += 1
    return out


def _core_rows(ink, band):
    """Rows that certainly belong to *this* line: the headline band for
    Devanagari, else the dense rows of the row-ink profile (x-height zone)."""
    H = ink.shape[0]
    if band is not None:
        return band[0], band[1]
    r = ink.sum(1).astype(float)
    if r.max() <= 0:
        return 0, H - 1
    rows = np.where(r >= 0.35 * r.max())[0]
    return int(rows[0]), int(rows[-1])


def _drop_neighbour_ink(ink, band):
    """Line boxes overlap the lines above/below, so matra loops, descenders and
    headline pieces of neighbouring lines poke into the crop and fill the gaps
    between words. Remove components that
      * are cut by the crop's top/bottom edge and never reach this line's core rows
      * or lie completely outside this line's zone (core +- text body height)."""
    H = ink.shape[0]
    c0, c1 = _core_rows(ink, band)
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), 8)
    if n <= 1:
        return ink, 0.5 * H
    # text body height = typical vertical extent of the components on the core rows
    ext = [(st[i][1], st[i][1] + st[i][3] - 1) for i in range(1, n)
           if st[i][1] <= c1 and st[i][1] + st[i][3] - 1 >= c0 and st[i][4] > 0.002 * H * H]
    if ext:
        body = float(np.median([max(c0 - a, 0) + max(b - c1, 0) + (c1 - c0) for a, b in ext]))
    else:
        body = 0.5 * H
    z0, z1 = c0 - 0.8 * body, c1 + 1.2 * body
    out = ink.copy()
    for i in range(1, n):
        x, y, w, h, area = st[i]
        y_end = y + h - 1
        reaches_core = y <= c1 and y_end >= c0
        if reaches_core:
            continue
        touches = y <= 1 or y_end >= H - 2
        outside = y_end < z0 or y > z1
        if touches or outside:
            out[lab == i] = False
    return out, max(body, 4.0)


_PROJ_CACHE = {}


def _projection(crop):
    """Cleaned ink mask, per-column 'has ink' flags and the text body height
    (all gap thresholds scale with the handwriting, not with the line box).
    * neighbour-line intrusions removed (see _drop_neighbour_ink)
    * gaps are measured from the headline down: above it there are only matra
      loops (attached to letters below anyway) and stray strokes such as the
      underline of a heading, which would otherwise bridge word gaps."""
    key = id(crop)
    hit = _PROJ_CACHE.get(key)
    if hit is not None and hit[0] is crop:
        return hit[1], hit[2], hit[3]
    H = crop.shape[0]
    ink = _ink_mask(crop)
    band, _ = headline_band(ink)
    ink, body = _drop_neighbour_ink(ink, band)
    r0 = max(0, band[0] - int(0.03 * H)) if band is not None else 0
    proj = ink[r0:]
    col = proj.sum(0)
    ink_cols = _denoise_columns(proj, col >= max(1, int(0.02 * body)), body)
    ink = _InkWithCols(ink, r0)
    ink.colsum = col.astype(float)
    if len(_PROJ_CACHE) > 64:
        _PROJ_CACHE.clear()
    _PROJ_CACHE[key] = (crop, ink, ink_cols, body)
    return ink, ink_cols, body


class _InkWithCols(np.ndarray):
    """Ink mask that also carries the projection's column flags, so box x-extents
    use the same rows as the gap search (stray ink above the headline, e.g. the end
    of an underline, can't stretch a word box sideways)."""
    def __new__(cls, ink, r0):
        obj = np.asarray(ink).view(cls)
        obj.r0 = r0
        return obj

    def __array_finalize__(self, obj):
        self.r0 = getattr(obj, "r0", 0)
        self.colsum = getattr(obj, "colsum", None)


def _weak_cuts(colsum, x_lo, x_hi, gap_centres, body, win_ratio=0.15):
    """Thin spots where two words touch (no white column): local minima of the
    smoothed column-ink profile that are not near a real white gap."""
    if colsum is None or x_hi - x_lo < 3:
        return []
    k = max(3, int(0.08 * body) | 1)
    prof = np.convolve(colsum, np.ones(k) / k, mode="same")
    win = max(2, int(win_ratio * body))
    out = []
    for x in range(int(x_lo) + win, int(x_hi) - win):
        v = prof[x]
        seg = prof[x - win:x + win + 1]
        if v > seg.min() or v >= 0.35 * body:
            continue
        if any(abs(x - c) < win for c in gap_centres):
            continue
        if out and x - out[-1][0] < win:
            continue
        out.append((float(x), v / body))
    return out


def _choose_cuts(gaps, x_lo, x_hi, weights, H, min_gap_ratio=0.08, space_weight=0.6,
                 alpha=20.0, beta=2.0, colsum=None, weak_penalty=0.3):
    """len(weights)-1 cut positions for one line, chosen *jointly* (DP):
    every cut sits in a white gap and the set of cuts is the one whose segment
    widths best match the words' visual lengths, with a bonus for wider gaps.
    Joint choice avoids grabbing a writer's big gap *inside* a word
    (e.g. 'अधि कतम') just because it is the widest gap near a boundary."""
    n = len(weights)
    if n <= 1:
        return []
    span = float(max(1, x_hi - x_lo))
    min_gap = max(2.0, min_gap_ratio * H)
    # candidates: (x, bonus) - white gaps get a bonus by width, thin spots a penalty
    cand = [((g0 + g1) / 2.0, beta * (g1 - g0) / float(H)) for g0, g1 in gaps
            if (g1 - g0) >= min_gap]
    cand += [(x, -weak_penalty - 2.0 * v)
             for x, v in _weak_cuts(colsum, x_lo, x_hi, [c for c, _ in cand], H)]
    cand.sort()
    if len(cand) < n - 1:
        return _choose_cuts_greedy(gaps, x_lo, x_hi, weights, H, min_gap, space_weight)
    tot = float(sum(weights))
    share = [w / tot for w in weights]
    G = len(cand)
    INF = float("inf")
    # dp[i][j]: best cost with the i-th cut (1-based) placed in candidate j
    dp = [[INF] * G for _ in range(n)]
    bk = [[-1] * G for _ in range(n)]
    for j, (c, w) in enumerate(cand):
        dp[1][j] = alpha * ((c - x_lo) / span - share[0]) ** 2 - w
    for i in range(2, n):
        for j in range(i - 1, G):
            cj, wj = cand[j]
            best, arg = INF, -1
            for jp in range(i - 2, j):
                if dp[i - 1][jp] == INF:
                    continue
                v = dp[i - 1][jp] + alpha * ((cj - cand[jp][0]) / span - share[i - 1]) ** 2
                if v < best:
                    best, arg = v, jp
            if arg >= 0:
                dp[i][j], bk[i][j] = best - wj, arg
    best, arg = INF, -1
    for j in range(n - 2, G):
        if dp[n - 1][j] == INF:
            continue
        v = dp[n - 1][j] + alpha * ((x_hi - cand[j][0]) / span - share[n - 1]) ** 2
        if v < best:
            best, arg = v, j
    if arg < 0:
        return _choose_cuts_greedy(gaps, x_lo, x_hi, weights, H, min_gap, space_weight)
    cuts, j = [], arg
    for i in range(n - 1, 0, -1):
        cuts.append(cand[j][0])
        j = bk[i][j]
    return cuts[::-1]


def _choose_cuts_greedy(gaps, x_lo, x_hi, weights, H, min_gap, space_weight=0.6):
    """Fallback when there are fewer white gaps than word boundaries."""
    n = len(weights)
    total = sum(weights) + space_weight * (n - 1)
    unit = (x_hi - x_lo) / total
    avg_w = (x_hi - x_lo) / n
    expected, acc = [], 0.0
    for k in range(n - 1):
        acc += weights[k]
        expected.append(x_lo + (acc + space_weight / 2) * unit)
        acc += space_weight
    cuts, last, used = [], x_lo, set()
    for k, bnd in enumerate(expected):
        best_gi, best_sc = None, 0.0
        for gi, (gs, ge) in enumerate(gaps):
            c = (gs + ge) / 2.0
            width = ge - gs
            if gi in used or c <= last or width < min_gap:
                continue
            sc = width * np.exp(-abs(c - bnd) / (0.75 * avg_w))
            if sc > best_sc:
                best_gi, best_sc = gi, sc
        if best_gi is not None:
            used.add(best_gi)
            cut = (gaps[best_gi][0] + gaps[best_gi][1]) / 2.0
        else:
            cut = max(bnd, last + 1)
        cut = min(cut, x_hi - (len(expected) - k))
        cuts.append(cut)
        last = cut
    return cuts


def split_text_like(token, part_texts):
    """Split a merged v5 token into len(part_texts) pieces that best match the VL
    words (e.g. 'हैमध्य' + ['है', 'मध्य'] -> ['है', 'मध्य']). Keeps v5's own letters."""
    from text_align import normalize_token, similarity
    cl = grapheme_clusters(token)
    n, L = len(part_texts), len(cl)
    if n <= 1 or L < n:
        return None
    ref = [normalize_token(t) for t in part_texts]
    NEG = -1e9
    dp = [[NEG] * (L + 1) for _ in range(n + 1)]
    bk = [[0] * (L + 1) for _ in range(n + 1)]
    dp[0][0] = 0.0
    for k in range(1, n + 1):
        for j in range(k, L - (n - k) + 1):
            for i in range(k - 1, j):
                if dp[k - 1][i] == NEG:
                    continue
                v = dp[k - 1][i] + similarity(normalize_token("".join(cl[i:j])), ref[k - 1])
                if v > dp[k][j]:
                    dp[k][j], bk[k][j] = v, i
    cuts, j = [], L
    for k in range(n, 0, -1):
        i = bk[k][j]
        cuts.append((i, j))
        j = i
    return ["".join(cl[i:j]) for i, j in reversed(cuts)]


def split_word(crop_info, word, part_texts, image_shape):
    """Split one word box into len(part_texts) boxes (used when the VL text has
    several words where PP-OCRv5 read one, e.g. VL 'है मध्य' vs v5 'हैमध्य')."""
    crop, Minv, size, rotated = crop_info
    H = crop.shape[0]
    n = len(part_texts)
    x0, y0, x1, y1 = word["rect"]
    ink, ink_cols, body = _projection(crop)
    if n <= 1 or (x1 - x0) < n * 0.15 * body:
        return [word]
    gaps = [g for g in _gaps(ink_cols, int(x0), int(x1)) if (g[1] - g[0]) >= 0.15 * body]
    if len(gaps) < n - 1:          # no visible gap for every cut -> VL is probably wrong
        return [word]
    cuts = _choose_cuts(gaps, x0, x1, [visual_weight(t) for t in part_texts], body)
    b = [x0] + cuts + [x1]
    rects = [_tight(ink, b[i], b[i + 1], H) for i in range(n)]
    texts = split_text_like(word["text"], part_texts) \
        or split_text_by_widths(word["text"], [max(1, r[2] - r[0]) for r in rects]) or part_texts
    img_h, img_w = image_shape[:2]
    out = []
    for t, r in zip(texts, rects):
        poly = _crop_rect_to_image(r, Minv, size, rotated, img_w, img_h)
        out.append({"text": t, "poly": poly, "bbox": poly_to_bbox(poly), "rect": r,
                    "split_by": "vl"})
    return out


def merge_words(crop_info, words, image_shape, text=None):
    """Join adjacent word boxes of one line into one (used when VL reads one word
    where PP-OCRv5 put a space inside it, e.g. v5 'ग या' vs VL 'गया')."""
    crop, Minv, size, rotated = crop_info
    rs = [w["rect"] for w in words]
    r = (min(x[0] for x in rs), min(x[1] for x in rs), max(x[2] for x in rs), max(x[3] for x in rs))
    img_h, img_w = image_shape[:2]
    poly = _crop_rect_to_image(r, Minv, size, rotated, img_w, img_h)
    return {"text": text if text is not None else "".join(w["text"] for w in words),
            "poly": poly, "bbox": poly_to_bbox(poly), "rect": r, "split_by": "vl_merge"}


def word_spans_in_crop(crop, tokens, min_gap_ratio=0.15, space_weight=0.6,
                       word_gap_ratio=0.9, split_merged=True):
    """Return [(text, (x0, y0, x1, y1)), ...] in crop coordinates.

    1. the recogniser's text decides the word count, white gaps guide the cuts
    2. any word box that still contains a white gap >= word_gap_ratio * line
       height is split there and its text divided (recogniser dropped a space,
       very common in handwriting)
    """
    H, W = crop.shape[:2]
    if not tokens:
        return []
    ink, ink_cols, body = _projection(crop)
    xs = np.where(ink_cols)[0]
    x_lo, x_hi = (int(xs[0]), int(xs[-1]) + 1) if len(xs) else (0, W)
    gaps = _gaps(ink_cols, x_lo, x_hi)

    if len(tokens) == 1:
        spans = [(tokens[0], _tight(ink, x_lo, x_hi, H))]
        return _split_merged(spans, ink, gaps, body, word_gap_ratio) if split_merged else spans

    # ---------- text-driven: word count from the recogniser ----------
    cuts = _choose_cuts(gaps, x_lo, x_hi, [visual_weight(t) for t in tokens], body,
                        min_gap_ratio, space_weight, colsum=getattr(ink, "colsum", None))
    b = [x_lo] + cuts + [x_hi]
    spans = [(tokens[i], _tight(ink, b[i], b[i + 1], H)) for i in range(len(tokens))]
    return _split_merged(spans, ink, gaps, body, word_gap_ratio) if split_merged else spans


def _split_merged(spans, ink, gaps, body, word_gap_ratio, min_part_ratio=0.25):
    """If a word box contains a clear white gap (>= word_gap_ratio * H) the recogniser
    probably dropped a space (e.g. 'हीहैमध्य'): split box and text there."""
    out = []
    for tok, (x0, y0, x1, y1) in spans:
        inner = [((g0 + g1) / 2.0) for g0, g1 in gaps
                 if (g1 - g0) >= word_gap_ratio * body
                 and g0 > x0 + min_part_ratio * body and g1 < x1 - min_part_ratio * body]
        if not inner:
            out.append((tok, (x0, y0, x1, y1)))
            continue
        b = [x0] + inner + [x1]
        segs = [_tight(ink, b[i], b[i + 1], ink.shape[0]) for i in range(len(b) - 1)]
        widths = [max(1, s[2] - s[0]) for s in segs]
        parts = split_text_by_widths(tok, widths)
        if parts is None:                     # too few characters to split
            out.append((tok, (x0, y0, x1, y1)))
        else:
            out.extend(zip(parts, segs))
    return out


def _crop_rect_to_image(rect, Minv, size, rotated, img_w, img_h):
    x0, y0, x1, y1 = rect
    w, _ = size
    if rotated:   # rotated crop: x' = y, y' = w - x
        x0, y0, x1, y1 = w - y1, x0, w - y0, x1
    pts = np.array([[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]], dtype=np.float32)
    out = cv2.perspectiveTransform(pts, Minv)[0]
    out[:, 0] = np.clip(out[:, 0], 0, img_w - 1)
    out[:, 1] = np.clip(out[:, 1], 0, img_h - 1)
    return out


def _has_letters(tok):
    return any(unicodedata.category(ch)[0] in "LN" for ch in tok)


def attach_punctuation_tokens(tokens):
    """',' '।' '-' '"' recognised as separate tokens must not take a word slot:
    they are glued to the previous token (or the next one at line start)."""
    out = []
    pending = ""
    for t in tokens:
        if not _has_letters(t):
            if out:
                out[-1] += t
            else:
                pending += t
        else:
            out.append(pending + t)
            pending = ""
    if pending and not out:
        out = [pending]
    return out


def split_line_into_words(crop, text, Minv, size, rotated, image_shape, **kw):
    """Split a recognised line into words with image-space polygons."""
    spans = word_spans_in_crop(crop, attach_punctuation_tokens(text.split()), **kw)
    img_h, img_w = image_shape[:2]
    words = []
    for tok, rect in spans:
        poly = _crop_rect_to_image(rect, Minv, size, rotated, img_w, img_h)
        words.append({"text": tok, "poly": poly, "bbox": poly_to_bbox(poly), "rect": rect})
    return words


def split_multiline_box(image, poly, line_h, max_ratio=1.6):
    """The detector sometimes puts two (or more) stacked text lines into one box
    (e.g. 'से' above 'है', or two whole rows). If the box is much taller than a
    normal line, cut it at the white rows between the lines.
    Returns a list of polygons (just [poly] when nothing to split)."""
    quad = quad_from_poly(poly)
    w = int(round(max(np.linalg.norm(quad[0] - quad[1]), np.linalg.norm(quad[3] - quad[2]))))
    h = int(round(max(np.linalg.norm(quad[0] - quad[3]), np.linalg.norm(quad[1] - quad[2]))))
    if line_h <= 0 or h < max_ratio * line_h or w < 4 or h < 8:
        return [poly]
    k = int(round(h / float(line_h)))
    if k < 2:
        return [poly]
    w, h = max(w, 2), max(h, 2)
    dst = np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32)
    M = cv2.getPerspectiveTransform(quad.astype(np.float32), dst)
    crop = cv2.warpPerspective(image, M, (w, h), flags=cv2.INTER_LINEAR,
                               borderMode=cv2.BORDER_REPLICATE)
    ink = _ink_mask(crop)
    prof = ink.sum(1).astype(float)
    if prof.max() <= 0:
        return [poly]
    sm = np.convolve(prof, np.ones(max(3, int(0.08 * line_h) | 1)) / max(3, int(0.08 * line_h) | 1),
                     mode="same")
    cuts, win = [], max(2, int(0.35 * h / k))
    for i in range(1, k):
        c = int(i * h / k)
        lo, hi = max(1, c - win), min(h - 1, c + win)
        if hi <= lo:
            continue
        y = lo + int(np.argmin(sm[lo:hi]))
        if sm[y] <= 0.2 * sm.max():             # a (nearly) empty band between two lines
            cuts.append(y)
    if not cuts:
        return [poly]
    Minv = np.linalg.inv(M)
    bounds = [0] + sorted(set(cuts)) + [h]
    total = float(prof.sum())
    for a, b in zip(bounds[:-1], bounds[1:]):
        if prof[a:b].sum() < 0.25 * total:
            return [poly]          # one part is only matras / descenders, not a line
    out = []
    for a, b in zip(bounds[:-1], bounds[1:]):
        if b - a < 0.5 * line_h or not ink[a:b].any():
            return [poly]                       # a part too thin to be a text line
        cols = np.where(ink[a:b].any(0))[0]
        if (cols[-1] - cols[0] + 1) < 0.35 * w:
            return [poly]                       # ink of a part does not span the box
        x0, x1 = max(0, cols[0] - 4), min(w, cols[-1] + 5)
        pts = np.array([[[x0, a], [x1, a], [x1, b], [x0, b]]], dtype=np.float32)
        out.append(cv2.perspectiveTransform(pts, Minv)[0])
    return out if len(out) >= 2 else [poly]
