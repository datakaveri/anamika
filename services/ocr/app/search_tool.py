#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
search_tool.py
--------------
Locate words taken from the PaddleOCR-VL text file on the page image.

  # search a word / phrase (taken from the VL .txt) and highlight it
  python search_tool.py ocr_output/my_doc --query "भारत सरकार" --out hits/

  # exact: highlight the characters [120, 131) of page_0002.txt
  python search_tool.py ocr_output/my_doc --page 2 --offset 120 131 --out hits/

  # exact: offsets in the combined <stem>.txt of the whole document
  python search_tool.py ocr_output/my_doc --doc-offset 5034 5040 --out hits/

Search order: VL words (mapped to v5 boxes)  ->  falls back to raw v5 words.
"""
__version__ = "2026-10-01.r15"

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from text_align import normalize_token, similarity


class DocIndex:
    def __init__(self, path):
        path = Path(path)
        self.pages = []
        if path.is_dir():
            idx = path / "index.json"
            files = ([path / p["json"] for p in json.loads(idx.read_text("utf-8"))["pages"]]
                     if idx.exists() else sorted(path.glob("page_*.json")))
        elif path.name == "index.json":
            files = [path.parent / p["json"] for p in json.loads(path.read_text("utf-8"))["pages"]]
        else:
            files = [path]
        for f in files:
            page = json.loads(Path(f).read_text("utf-8"))
            page["_dir"] = Path(f).parent
            self.pages.append(page)

    def page(self, number):
        for p in self.pages:
            if p["page_number"] == number:
                return p
        raise KeyError(f"page {number} not found")

    # ------------------------------------------------------------------ #
    @staticmethod
    def _boxes(seq, idxs, source):
        out = []
        for i in idxs:
            w = seq[i]
            if source == "vl":
                if w.get("polygons"):
                    out.extend(w["polygons"])
                elif w.get("fallback_bbox"):
                    x0, y0, x1, y1 = w["fallback_bbox"]
                    out.append([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
            else:
                out.append(w["polygon"])
        return out

    def search(self, query, threshold=0.85, source="auto", page_number=None, same_block=True):
        q = [normalize_token(t) for t in query.split()]
        q = [t for t in q if t]
        if not q:
            return []
        sources = ["vl", "v5"] if source == "auto" else [source]
        for src in sources:
            hits = []
            for pg in self.pages:
                if page_number and pg["page_number"] != page_number:
                    continue
                seq = pg["vl_words"] if src == "vl" else pg["words"]
                norms = [w["norm"] for w in seq]
                k, qj = len(q), "".join(q)
                taken = set()
                for i in range(len(seq)):
                    best, best_len = 0.0, 0
                    for L in {max(1, k - 1), k, k + 1}:
                        if i + L > len(seq):
                            continue
                        if same_block and seq[i]["block_id"] != seq[i + L - 1]["block_id"]:
                            continue
                        if L == k:   # word-by-word score
                            s = sum(similarity(q[t], norms[i + t]) for t in range(k)) / k
                        else:
                            s = 0.0
                        s = max(s, similarity(qj, "".join(norms[i:i + L])))  # split / merged
                        if s > best:
                            best, best_len = s, L
                    if best >= threshold and not (set(range(i, i + best_len)) & taken):
                        idxs = list(range(i, i + best_len))
                        taken.update(idxs)
                        hits.append({
                            "page_number": pg["page_number"], "source": src,
                            "score": round(best, 3),
                            "text": " ".join(seq[x]["text"] for x in idxs),
                            "ids": idxs,
                            "block_id": seq[i]["block_id"],
                            "match_types": [seq[x].get("match_type", "v5") for x in idxs],
                            "char_span": ([seq[idxs[0]]["char_start"], seq[idxs[-1]]["char_end"]]
                                          if src == "vl" else None),
                            "polygons": self._boxes(seq, idxs, src),
                        })
            if hits:
                return sorted(hits, key=lambda h: -h["score"])
        return []

    def by_offset(self, page_number, start, end):
        pg = self.page(page_number)
        idxs = [i for i, w in enumerate(pg["vl_words"])
                if w["char_start"] < end and w["char_end"] > start]
        if not idxs:
            return []
        seq = pg["vl_words"]
        return [{"page_number": page_number, "source": "vl", "score": 1.0,
                 "text": " ".join(seq[i]["text"] for i in idxs), "ids": idxs,
                 "block_id": seq[idxs[0]]["block_id"],
                 "match_types": [seq[i]["match_type"] for i in idxs],
                 "char_span": [start, end], "polygons": self._boxes(seq, idxs, "vl")}]

    def by_doc_offset(self, start, end):
        hits = []
        for pg in self.pages:
            off = pg.get("doc_text_offset", 0)
            plen = len((pg["_dir"] / pg["text_file"]).read_text("utf-8"))
            s, e = max(start, off) - off, min(end, off + plen) - off
            if s < e:
                hits += self.by_offset(pg["page_number"], s, e)
        return hits

    # ------------------------------------------------------------------ #
    def highlight(self, hits, out_dir, color=(0, 220, 255), alpha=0.35):
        out_dir = Path(out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        by_page = {}
        for h in hits:
            by_page.setdefault(h["page_number"], []).append(h)
        written = []
        for pn, hs in by_page.items():
            pg = self.page(pn)
            img = cv2.imdecode(np.fromfile(str(pg["_dir"] / pg["image_path"]), np.uint8),
                               cv2.IMREAD_COLOR)
            overlay = img.copy()
            for h in hs:
                for poly in h["polygons"]:
                    cv2.fillPoly(overlay, [np.int32(poly)], color)
            img = cv2.addWeighted(overlay, alpha, img, 1 - alpha, 0)
            for h in hs:
                for poly in h["polygons"]:
                    cv2.polylines(img, [np.int32(poly)], True, (0, 0, 255), 2)
            path = out_dir / f"page_{pn:04d}_hits.png"
            ok, buf = cv2.imencode(".png", img)
            buf.tofile(str(path))
            written.append(str(path))
        return written


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("target", help="document output folder, index.json or page_XXXX.json")
    ap.add_argument("--query")
    ap.add_argument("--page", type=int)
    ap.add_argument("--offset", type=int, nargs=2, metavar=("START", "END"))
    ap.add_argument("--doc-offset", type=int, nargs=2, metavar=("START", "END"))
    ap.add_argument("--source", choices=["auto", "vl", "v5"], default="auto")
    ap.add_argument("--threshold", type=float, default=0.85)
    ap.add_argument("--cross-block", action="store_true", help="allow phrases across blocks")
    ap.add_argument("--out", default="search_hits")
    a = ap.parse_args()

    idx = DocIndex(a.target)
    if a.offset:
        hits = idx.by_offset(a.page or 1, *a.offset)
    elif a.doc_offset:
        hits = idx.by_doc_offset(*a.doc_offset)
    elif a.query:
        hits = idx.search(a.query, a.threshold, a.source, a.page, not a.cross_block)
    else:
        ap.error("give --query, --offset or --doc-offset")

    for h in hits:
        print(json.dumps({k: v for k, v in h.items() if k != "polygons"}, ensure_ascii=False))
    print(f"{len(hits)} hit(s)")
    if hits:
        for p in idx.highlight(hits, a.out):
            print("saved", p)


if __name__ == "__main__":
    main()
