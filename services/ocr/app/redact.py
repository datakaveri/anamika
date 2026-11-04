#!/usr/bin/env python3
"""Mask named entities on OCR'd pages.

    python redact.py <ocr_output_dir> [--pad 3]

For each document folder written by doc_ocr_pipeline.py: page text -> NER spans ->
VL word polygons (via char offsets) -> filled black on the page image.
Writes page_XXXX_redacted.png and entities.json next to the OCR output.
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from ner import detect_entities
from search_tool import DocIndex


def redact_doc(doc_dir, pad):
    idx = DocIndex(doc_dir)
    found = []
    for pg in idx.pages:
        text = (pg["_dir"] / pg["text_file"]).read_text("utf-8")
        img = cv2.imdecode(np.fromfile(str(pg["_dir"] / pg["image_path"]), np.uint8),
                           cv2.IMREAD_COLOR)
        for e in detect_entities(text):
            polys = [np.int32(p) for h in idx.by_offset(pg["page_number"], e["start"], e["end"])
                     for p in h["polygons"]]
            for p in polys:                                   # one at a time: overlaps must not cancel
                cv2.fillPoly(img, [p], (0, 0, 0))
                cv2.polylines(img, [p], True, (0, 0, 0), 2 * pad)   # cover ink outside tight boxes
            found.append({**e, "page": pg["page_number"], "text": text[e["start"]:e["end"]],
                          "located": bool(polys), "polygons": [p.tolist() for p in polys]})
        out = pg["_dir"] / f"page_{pg['page_number']:04d}_redacted.png"
        cv2.imencode(".png", img)[1].tofile(str(out))
    (Path(doc_dir) / "entities.json").write_text(json.dumps(found, ensure_ascii=False, indent=1),
                                                 "utf-8")
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("output", help="doc_ocr_pipeline output folder")
    ap.add_argument("--pad", type=int, default=3, help="px added around each masked word")
    a = ap.parse_args()
    for idx in sorted(Path(a.output).glob("*/index.json")):
        ents = redact_doc(idx.parent, a.pad)
        miss = sum(not e["located"] for e in ents)
        print(f"{idx.parent.name}: {len(ents)} entities masked, {miss} unlocated")


if __name__ == "__main__":
    main()
