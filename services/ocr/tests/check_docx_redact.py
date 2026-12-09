#!/usr/bin/env python3
"""End-to-end check of the DOCX flow on the synthetic sample (real NER models, CPU).

    . ./env.sh && CUDA_VISIBLE_DEVICES= python tests/check_docx_redact.py [out_dir]

Writes sample.docx and sample_redacted.docx to out_dir (default tests/out) so they can be opened in Word.
"""
import io
import re
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "app"))
sys.path.insert(0, str(HERE))

import line_ner                                    # noqa: E402
import ner                                         # noqa: E402
from docx_redact import docx_paragraphs, redact_docx   # noqa: E402
from make_sample_docx import build                 # noqa: E402

PII = ["Ramesh", "Verma", "सुरेश", "वर्मा", "Sunita", "Ramya", "Suresh",
       "98765", "43210", "2345 6789 0124", "ABCPV1234K", "9123456789", "9988776655"]
KEPT = ["Discharge Summary", ", 45 yrs", "Diagnosis: viral fever.", "Copy to: ", "Treating doctor",
        "Follow-up in 2 weeks with", "Signature:", "was advised to rest."]
FORMAT_BLOCK = re.compile(rb"<w:(rPr|pPr|tblPr|tcPr|sectPr|tblGrid|tblBorders)\b.*?</w:\1>|<w:(?:rPr|pPr)/>", re.S)
fails = []


def check(ok, what):
    print(("PASS " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
    src = build()
    red, rep = redact_docx(src, images="all", detect=line_ner.detect)
    (out_dir / "sample.docx").write_bytes(src)
    (out_dir / "sample_redacted.docx").write_bytes(red)
    zs, zr = zipfile.ZipFile(io.BytesIO(src)), zipfile.ZipFile(io.BytesIO(red))

    # 1. no PII left anywhere in any XML part (text, attributes, metadata)
    xml_all = " ".join(zr.read(n).decode("utf-8") for n in zr.namelist() if n.endswith((".xml", ".rels")))
    for s in PII:
        check(s.casefold() not in xml_all.casefold(), f"'{s}' removed everywhere")

    # 2. labels in place, ordinary text kept
    for lab in ("[PERSON]", "[PHONE]", "[AADHAAR]", "[PAN]"):
        check(lab in xml_all, f"label {lab} present")
    text = "\n".join(t for ps in docx_paragraphs(red).values() for t in ps)
    for s in KEPT:
        check(s in text, f"non-PII text kept: '{s}'")
    check(text.count("Vital signs were monitored") == 18, "long paragraph filler intact (18 sentences)")

    # 3. formatting: every run / paragraph / table / section property block byte-identical
    for n in ("word/document.xml", "word/header1.xml", "word/comments.xml"):
        a, b = zs.read(n), zr.read(n)
        check([m.group() for m in FORMAT_BLOCK.finditer(a)] == [m.group() for m in FORMAT_BLOCK.finditer(b)],
              f"{n}: all formatting blocks identical")
        for tag in (rb"<w:p\b", rb"<w:r\b", rb"<w:t\b", rb"<w:tbl\b", rb"<w:tc\b", rb"<w:drawing\b", rb"<w:br/>"):
            check(len(re.findall(tag, a)) == len(re.findall(tag, b)), f"{n}: same number of {tag.decode()[1:-2]}")
    doc = zr.read("word/document.xml").decode()
    check('<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">[PERSON]</w:t>' in doc,
          "split name -> [PERSON] in the first (bold) run, its formatting kept")
    check('<w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve"></w:t>' in doc,
          "rest of the split name removed from the following (red) run, run kept")
    for n in ("word/styles.xml", "word/_rels/document.xml.rels", "word/_rels/header1.xml.rels"):
        check(zs.read(n) == zr.read(n), f"{n} byte-identical")

    # 4. images masked at the same pixel size, alt text and thumbnail gone
    from PIL import Image
    for n in ("word/media/image1.png", "word/media/image2.png"):
        a, b = Image.open(io.BytesIO(zs.read(n))), Image.open(io.BytesIO(zr.read(n)))
        check(a.size == b.size and zs.read(n) != zr.read(n), f"{n} masked, same size {b.size}")
    check('descr="Signature' not in doc, "picture alt text cleared")
    check("docProps/thumbnail.jpeg" not in zr.namelist() and b"thumbnail" not in zr.read("_rels/.rels")
          and b"thumbnail" not in zr.read("[Content_Types].xml"), "thumbnail removed with its references")

    # 5. chunking: line breaks, and the >512-token paragraph split with every piece in limit
    long_para = max(docx_paragraphs(src)["word/document.xml"], key=len)
    pcs = list(line_ner.pieces(long_para))
    toks = [line_ner._n_tokens(p) for _, p in pcs]
    check(len(pcs) > 1 and max(toks) <= 512, f"long paragraph ({line_ner._n_tokens(long_para)} tokens) "
                                             f"split into {len(pcs)} pieces of {toks} tokens")
    soft = next(t for t in docx_paragraphs(src)["word/document.xml"] if t.startswith("Mob:"))
    check(len(list(line_ner.pieces(soft))) == 3, "soft line breaks -> 3 separate lines")

    # 6. every occurrence redacted
    prop = [e for e in rep["entities"] if e["propagated"]]
    print(f"     {len(rep['entities'])} replacements, {len(prop)} of them repeats found by propagation")
    print("     warnings:", rep["warnings"] or "none", "| attributes cleared:", rep["attributes_cleared"])
    print(f"\n{'ALL CHECKS PASSED' if not fails else str(len(fails)) + ' CHECK(S) FAILED'}; files in {out_dir}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
