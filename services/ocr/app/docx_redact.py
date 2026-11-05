#!/usr/bin/env python3
"""Redact PII in a .docx without disturbing its formatting.

    python docx_redact.py in.docx -o out.docx [--images all|body|none] [--json report.json]

How formatting is kept:
  Every XML part is scanned once to record the byte position of each text node. Only those byte
  ranges are rewritten; all other bytes of the file (styles, run properties, numbering, tables,
  layout, namespaces) are copied unchanged. A name spanning several runs ("Ram" bold + "esh" plain)
  becomes "[PERSON]" in the first run, keeping that run's formatting; the rest of the name is
  removed from the following runs. Text around the name keeps its own formatting.

What is redacted:
  * text in body, tables, headers/footers, text boxes, footnotes/endnotes, comments and tracked
    changes (inserted and deleted text) -> "[LABEL]" (PERSON, AADHAAR, PHONE, PAN, ...)
  * every occurrence of a detected value anywhere in the document, even where the models did not
    flag it again (same name in another paragraph, table, header, ...)
  * embedded images (assumed to be signatures) -> grey "[SIGNATURE]" placeholder, same pixel size
  * picture alt text, reviewer / comment author names, document author metadata, thumbnail
Chunking for the NER models is per line (paragraph or soft line break); see line_ner.py.
"""
import argparse
import io
import json
import posixpath
import re
import sys
import zipfile
import xml.parsers.expat
from pathlib import Path
from xml.sax.saxutils import escape

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
TEXT_PART = re.compile(r"^word/(document|header\d*|footer\d*|footnotes|endnotes|comments|glossary/document)\.xml$")
HEADER_PART = re.compile(r"^word/(header|footer)\d*\.xml$")
# metadata: (part, element local name) -> "detect" (redact PII in it) or "clear" (empty it)
META = {("docProps/core.xml", n): "detect" for n in ("title", "subject", "description", "keywords", "category")}
META.update({("docProps/core.xml", "creator"): "clear", ("docProps/core.xml", "lastModifiedBy"): "clear",
             ("docProps/app.xml", "Company"): "clear", ("docProps/app.xml", "Manager"): "clear",
             ("docProps/custom.xml", "lpwstr"): "detect", ("docProps/custom.xml", "lpstr"): "detect"})
# attributes that hold people's names or picture descriptions: element local name -> attr local names
ATTR_CLEAR = {"*": ("author", "initials", "userId"), "docPr": ("descr", "title"), "cNvPr": ("descr", "title"),
              "shape": ("alt",), "imagedata": ("title",)}
ATTR_VALUE = {"author": "Author", "initials": "A", "userId": "Author"}
RASTER = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".gif": "GIF", ".bmp": "BMP", ".tif": "TIFF", ".tiff": "TIFF"}
PLACEHOLDER = "[SIGNATURE]"


# --------------------------------------------------------------------------- #
# Scanning one XML part
# --------------------------------------------------------------------------- #
def _tag_end(raw, i):
    """Byte index just past the '>' of the tag starting at raw[i] (quotes respected)."""
    q = None
    for j in range(i + 1, len(raw)):
        c = raw[j]
        if q:
            if c == q:
                q = None
        elif c in (34, 39):
            q = c
        elif c == 62:
            return j + 1
    raise ValueError("unterminated tag")


class Part:
    """Text slots (byte ranges of text nodes), paragraphs and attribute edits of one XML part."""

    def __init__(self, name, raw):
        self.name, self.raw = name, raw
        self.slots, self.paras, self.attr_edits = [], [], []
        self._stack, self._pstack = [], []
        p = xml.parsers.expat.ParserCreate(namespace_separator=" ")
        p.StartElementHandler, p.EndElementHandler = self._start, self._end
        p.CharacterDataHandler = self._chars
        self._p = p
        p.Parse(raw, True)

    def _start(self, name, attrs):
        uri, _, local = name.rpartition(" ")
        i = self._p.CurrentByteIndex
        end = _tag_end(self.raw, i)
        empty = self.raw[end - 2:end] == b"/>"
        parent = self._stack[-1][1] if self._stack else None
        slot = None
        self._attr_clear(local, i, end, attrs)
        if uri == W and local == "p":
            self.paras.append([])
            self._pstack.append(len(self.paras) - 1)
        elif uri == W and local in ("t", "delText") and parent == "r" and self._pstack and not empty:
            slot = self._new_slot(i, end, "text")
            self.paras[self._pstack[-1]].append(("s", slot))
        elif uri == W and parent == "r" and self._pstack and local in ("tab", "ptab", "br", "cr", "noBreakHyphen"):
            self.paras[self._pstack[-1]].append(("c", "\n" if local in ("br", "cr") else
                                                 "-" if local == "noBreakHyphen" else "\t"))
        elif (self.name, local) in META and not empty:
            slot = self._new_slot(i, end, META[(self.name, local)])
            if slot["kind"] == "detect":
                self.paras.append([("s", slot)])
        self._stack.append((uri, local, slot))

    def _new_slot(self, i, end, kind):
        s = {"id": len(self.slots), "tag_start": i, "tag_end": end, "text": "", "kind": kind,
             "preserve": b"xml:space" in self.raw[i:end]}
        self.slots.append(s)
        return s

    def _end(self, name):
        uri, local, slot = self._stack.pop()
        if slot is not None:
            slot["content_end"] = self._p.CurrentByteIndex
        if uri == W and local == "p":
            self._pstack.pop()

    def _chars(self, data):
        if self._stack and self._stack[-1][2] is not None:
            self._stack[-1][2]["text"] += data

    def _attr_clear(self, local, i, end, attrs):
        names = set(ATTR_CLEAR["*"]) | set(ATTR_CLEAR.get(local, ()))
        hit = [a.rpartition(" ")[2] for a in attrs if a.rpartition(" ")[2] in names and attrs[a]]
        if not hit:
            return
        tag = self.raw[i:end].decode("utf-8")
        for a in hit:
            tag = re.sub(r'(\s(?:[\w.-]+:)?%s\s*=\s*)("[^"]*"|\'[^\']*\')' % a,
                         lambda m: m.group(1) + '"%s"' % ATTR_VALUE.get(a, ""), tag)
        self.attr_edits.append((i, end, tag.encode("utf-8"), hit))

    def paragraph_texts(self):
        """[(text, charmap)] per paragraph; charmap[k] = (slot id, index in slot) or None."""
        out = []
        for segs in self.paras:
            text, cmap = [], []
            for kind, v in segs:
                if kind == "s":
                    text.append(v["text"])
                    cmap += [(v["id"], k) for k in range(len(v["text"]))]
                else:
                    text.append(v)
                    cmap.append(None)
            out.append(("".join(text), cmap))
        return out

    def rebuild(self, slot_text):
        """Bytes with changed slots (id -> new text) and attribute edits applied."""
        edits = list((a, b, new) for a, b, new, _ in self.attr_edits)
        for sid, new in slot_text.items():
            s = self.slots[sid]
            body = escape(new).encode("utf-8")
            if s["kind"] == "text" and not s["preserve"] and new != new.strip():
                tag = self.raw[s["tag_start"]:s["tag_end"]]
                tag = tag[:-1] + b' xml:space="preserve">'
                edits.append((s["tag_start"], s["content_end"], tag + body))
            else:
                edits.append((s["tag_end"], s["content_end"], body))
        out, pos = [], 0
        for a, b, new in sorted(edits, key=lambda e: e[0]):
            if a < pos:
                raise ValueError(f"overlapping edits in {self.name}")
            out += [self.raw[pos:a], new]
            pos = b
        out.append(self.raw[pos:])
        return b"".join(out)


# --------------------------------------------------------------------------- #
# Finding PII across the whole document
# --------------------------------------------------------------------------- #
def _wch(c):
    import unicodedata
    return c.isalnum() or unicodedata.category(c)[0] == "M"


def _key(s):
    return " ".join(s.split()).casefold()


def _propagate(text, ents):
    """Add every other occurrence of each detected value (whole-word, case-insensitive)."""
    seen = {}
    for e in ents:
        k = _key(e["text"])
        if len(k.replace(" ", "")) >= 3 and any(_wch(c) for c in k):
            seen.setdefault(k, e["label"])
    taken = [(e["start"], e["end"]) for e in ents]
    extra = []
    for k, label in sorted(seen.items(), key=lambda kv: -len(kv[0])):        # longest first
        rx = re.compile(r"\s+".join(map(re.escape, k.split())), re.I)
        for m in rx.finditer(text):
            a, b = m.span()
            if (a > 0 and _wch(text[a - 1])) or (b < len(text) and _wch(text[b])):
                continue
            if any(a < y and b > x for x, y in taken):
                continue
            taken.append((a, b))
            extra.append({"start": a, "end": b, "label": label, "score": 1.0,
                          "text": text[a:b], "propagated": True})
    return extra


def find_entities(paragraphs, detect):
    """paragraphs: list of str -> per paragraph [(start, end, label, text, propagated)]."""
    starts, pos = [], 0
    for t in paragraphs:
        starts.append(pos)
        pos += len(t) + 1
    full = "\n".join(paragraphs)
    ents = [dict(e, propagated=False) for e in detect(full)]
    ents += _propagate(full, ents)
    per = [[] for _ in paragraphs]
    for e in ents:
        for i, s in enumerate(starts):                      # clip to every paragraph it touches
            a, b = max(e["start"], s), min(e["end"], s + len(paragraphs[i]))
            if a < b:
                per[i].append((a - s, b - s, e["label"], e["text"], e["propagated"]))
    return per


# --------------------------------------------------------------------------- #
# Images
# --------------------------------------------------------------------------- #
def _placeholder(size, fmt):
    from PIL import Image, ImageDraw, ImageFont
    w, h = size
    img = Image.new("RGB", (w, h), (200, 200, 200))
    d = ImageDraw.Draw(img)
    fs = max(8, int(min(h * 0.45, w / (len(PLACEHOLDER) * 0.62))))
    try:
        font = ImageFont.load_default(size=fs)
    except TypeError:
        font = ImageFont.load_default()
    x0, y0, x1, y1 = d.textbbox((0, 0), PLACEHOLDER, font=font)
    d.text(((w - (x1 - x0)) / 2 - x0, (h - (y1 - y0)) / 2 - y0), PLACEHOLDER, fill=(60, 60, 60), font=font)
    buf = io.BytesIO()
    img.save(buf, fmt, **({"quality": 90} if fmt == "JPEG" else {}))
    return buf.getvalue()


def _image_size(data):
    from PIL import Image
    try:
        with Image.open(io.BytesIO(data)) as im:
            return im.size
    except Exception:
        return 600, 200


def _rels_source(rels_name):
    """word/_rels/document.xml.rels -> word/document.xml ; _rels/.rels -> '' (package root)."""
    d, f = posixpath.split(rels_name)
    return posixpath.join(posixpath.dirname(d), f[:-len(".rels")]) if f != ".rels" else ""


def _resolve(source, target):
    if target.startswith("/"):
        return target.lstrip("/")
    return posixpath.normpath(posixpath.join(posixpath.dirname(source), target))


REL_RX = re.compile(rb"<(?:\w+:)?Relationship\b[^>]*>")


def _attr(tag, name):
    m = re.search(rb'\s%s\s*=\s*("([^"]*)"|\'([^\']*)\')' % name, tag)
    return None if not m else (m.group(2) if m.group(2) is not None else m.group(3)).decode()


def mask_images(files, mode, report):
    """files: dict name -> bytes (modified in place)."""
    if mode == "none":
        return
    refs = {}                                                 # media path -> [(rels file, source part)]
    for name in [n for n in files if n.endswith(".rels")]:
        src = _rels_source(name)
        for m in REL_RX.finditer(files[name]):
            tag = m.group()
            if not (_attr(tag, b"Type") or "").endswith("/image"):
                continue
            if (_attr(tag, b"TargetMode") or "") == "External":
                report["images"].append({"part": src, "target": _attr(tag, b"Target"),
                                         "action": "linked (not embedded) - not masked"})
                continue
            refs.setdefault(_resolve(src, _attr(tag, b"Target")), []).append((name, src))
    ct = files["[Content_Types].xml"]
    n_new = 0
    for path, users in sorted(refs.items()):
        users = [u for u in users if mode == "all" or not HEADER_PART.match(u[1])]
        if not users or path not in files:
            continue
        ext = posixpath.splitext(path)[1].lower()
        if ext in RASTER:
            files[path] = _placeholder(_image_size(files[path]), RASTER[ext])
            report["images"].append({"part": path, "action": "masked"})
            continue
        n_new += 1                                             # EMF / WMF / SVG ...: new PNG, retarget
        new = posixpath.join(posixpath.dirname(path), f"masked_{n_new}.png")
        files[new] = _placeholder((600, 200), "PNG")
        for rels, src in users:
            def fix(m, src=src):
                tag = m.group()
                t = _attr(tag, b"Target")
                if t is None or (_attr(tag, b"TargetMode") or "") == "External" or _resolve(src, t) != path:
                    return tag
                rel = posixpath.relpath(new, posixpath.dirname(src) or ".")
                return tag.replace(('"%s"' % t).encode(), ('"%s"' % rel).encode()).replace(
                    ("'%s'" % t).encode(), ("'%s'" % rel).encode())
            files[rels] = REL_RX.sub(fix, files[rels])
        if len(users) == len(refs[path]):
            del files[path]
            ct = re.sub(rb"<(?:\w+:)?Override\b[^>]*PartName=\"/%s\"[^>]*/>" % re.escape(path.encode()), b"", ct)
        report["images"].append({"part": path, "action": f"replaced by {new}"})
    if n_new and not re.search(rb'Extension="png"', ct, re.I):
        ct = ct.replace(b"</Types>", b'<Default Extension="png" ContentType="image/png"/></Types>')
    files["[Content_Types].xml"] = ct


def drop_thumbnail(files, report):
    thumbs = [n for n in files if n.startswith("docProps/thumbnail")]
    for t in thumbs:
        del files[t]
        files["_rels/.rels"] = REL_RX.sub(
            lambda m: b"" if (_attr(m.group(), b"Target") or "").lstrip("/") == t else m.group(), files["_rels/.rels"])
        files["[Content_Types].xml"] = re.sub(
            rb"<(?:\w+:)?Override\b[^>]*PartName=\"/%s\"[^>]*/>" % re.escape(t.encode()), b"",
            files["[Content_Types].xml"])
        report["removed"].append(t)


# --------------------------------------------------------------------------- #
# Whole document
# --------------------------------------------------------------------------- #
def redact_docx(data, images="all", detect=None):
    """-> (redacted .docx bytes, report dict)."""
    if detect is None:
        from line_ner import detect
    zin = zipfile.ZipFile(io.BytesIO(data))
    infos = zin.infolist()
    files = {i.filename: zin.read(i) for i in infos}
    if "word/document.xml" not in files:
        raise ValueError("not a .docx file (no word/document.xml)")
    report = {"entities": [], "images": [], "removed": [], "attributes_cleared": 0, "warnings": []}

    parts = [Part(n, files[n]) for n in files if TEXT_PART.match(n) or n in {k[0] for k in META}]
    paras = [(p, k, t, cm) for p in parts for k, (t, cm) in enumerate(p.paragraph_texts())]
    per = find_entities([t for _, _, t, _ in paras], detect)

    slot_text = {p.name: {} for p in parts}
    for (p, _, text, cmap), ents in zip(paras, per):
        edits = {}                                             # slot id -> [(a, b, repl)]
        for a, b, label, etext, prop in ents:
            hit = [c for c in cmap[a:b] if c is not None]
            if not hit:
                continue
            for n, sid in enumerate(dict.fromkeys(s for s, _ in hit)):
                idx = [k for s, k in hit if s == sid]
                edits.setdefault(sid, []).append((min(idx), max(idx) + 1, f"[{label}]" if n == 0 else ""))
            report["entities"].append({"part": p.name, "label": label, "text": etext, "propagated": prop})
        for sid, ed in edits.items():
            t = p.slots[sid]["text"]
            for a, b, r in sorted(ed, reverse=True):
                t = t[:a] + r + t[b:]
            slot_text[p.name][sid] = t
    for p in parts:
        for s in p.slots:
            if s["kind"] == "clear" and s["text"]:
                slot_text[p.name][s["id"]] = ""
        report["attributes_cleared"] += sum(len(e[3]) for e in p.attr_edits)
        if slot_text[p.name] or p.attr_edits:
            files[p.name] = p.rebuild(slot_text[p.name])
        if b"dataBinding" in p.raw:
            report["warnings"].append(f"{p.name}: content controls bound to customXml data - "
                                      "Word may refill them from customXml (not redacted)")

    mask_images(files, images, report)
    drop_thumbnail(files, report)
    for prefix, what in (("word/charts/", "charts"), ("word/embeddings/", "embedded objects"),
                         ("word/diagrams/", "SmartArt diagrams"), ("customXml/item", "custom XML data")):
        n = sum(1 for f in files if f.startswith(prefix) and not f.endswith(".rels"))
        if n:
            report["warnings"].append(f"{n} {what} part(s) not checked for PII")

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as zout:
        names = set()
        for i in infos:
            if i.filename in files:
                zout.writestr(i, files[i.filename])
                names.add(i.filename)
        for n in files:
            if n not in names:
                zout.writestr(zipfile.ZipInfo(n, date_time=infos[0].date_time), files[n],
                              compress_type=zipfile.ZIP_DEFLATED)
    for n, data_ in files.items():                             # every XML part must still parse
        if n.endswith((".xml", ".rels")):
            xml.parsers.expat.ParserCreate().Parse(data_, True)
    return out.getvalue(), report


def docx_paragraphs(data):
    """Plain text of every paragraph in every text part (for checks)."""
    z = zipfile.ZipFile(io.BytesIO(data))
    return {n: [t for t, _ in Part(n, z.read(n)).paragraph_texts()] for n in z.namelist() if TEXT_PART.match(n)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("input")
    ap.add_argument("-o", "--output", required=True)
    ap.add_argument("--images", choices=["all", "body", "none"], default="all",
                    help="all: mask every embedded image; body: keep header/footer images (logos)")
    ap.add_argument("--json", help="write the report here")
    a = ap.parse_args()
    out, rep = redact_docx(Path(a.input).read_bytes(), a.images)
    Path(a.output).write_bytes(out)
    if a.json:
        Path(a.json).write_text(json.dumps(rep, ensure_ascii=False, indent=1), "utf-8")
    print(f"{len(rep['entities'])} entities, {sum(i['action'] != 'masked' for i in rep['images'])} other / "
          f"{sum(i['action'] == 'masked' for i in rep['images'])} masked images -> {a.output}")
    for w in rep["warnings"]:
        print("warning:", w, file=sys.stderr)


if __name__ == "__main__":
    main()
