#!/usr/bin/env python3
"""Write a synthetic .docx that exercises the hard cases of docx_redact.py (all data is made up).

    python tests/make_sample_docx.py out.docx
"""
import io
import sys
import zipfile

from PIL import Image, ImageDraw

NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
      'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" '
      'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
      'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"')

FILLER = ("The patient was admitted with fever and cough and was treated with rest, fluids and paracetamol. "
          "Vital signs were monitored every four hours and remained within normal limits during the stay. ")


def run(text, bold=False, color=None, font=None):
    rpr = ""
    if bold or color or font:
        rpr = "<w:rPr>" + (f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}"/>' if font else "") + \
              ("<w:b/>" if bold else "") + (f'<w:color w:val="{color}"/>' if color else "") + "</w:rPr>"
    return f'<w:r>{rpr}<w:t xml:space="preserve">{text}</w:t></w:r>'


def para(*runs, style=None):
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return f"<w:p>{ppr}{''.join(runs)}</w:p>"


def inline_image(rid, pid, descr, cx=1828800, cy=609600):
    return (f'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
            f'<wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{pid}" name="Picture {pid}" descr="{descr}"/>'
            f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            f'<pic:pic><pic:nvPicPr><pic:cNvPr id="{pid}" name="sig.png" descr="{descr}"/><pic:cNvPicPr/></pic:nvPicPr>'
            f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
            f'</wp:inline></w:drawing></w:r>')


def png(w, h, scribble):
    im = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(im)
    if scribble:
        d.line([(10, h - 20), (60, 15), (90, h - 25), (140, 20), (180, h - 15), (w - 20, 30)], fill="navy", width=4)
    else:
        d.rectangle([5, 5, w - 5, h - 5], outline="darkgreen", width=4)
        d.text((15, h // 3), "CITY HOSPITAL", fill="darkgreen")
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def build():
    body = [
        para(run("Discharge Summary", bold=True), style="Heading1"),
        # name split across runs with different formatting
        para(run("Patient: "), run("Ram", bold=True), run("esh Kumar ", color="C00000"), run("Verma"), run(", 45 yrs")),
        para(run("पिता: श्री सुरेश प्रसाद वर्मा", font="Mangal")),
        # soft line breaks inside one paragraph
        para('<w:r><w:t xml:space="preserve">Mob: +91 98765 43210</w:t><w:br/>'
             '<w:t xml:space="preserve">Aadhaar: 2345 6789 0124</w:t><w:br/><w:t>PAN: ABCPV1234K</w:t></w:r>'),
        ('<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>'
         '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="5000"/></w:tblGrid>'
         '<w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>' + para(run("Name", bold=True)) + '</w:tc>'
         '<w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>' + para(run("Ramesh Kumar Verma")) + '</w:tc></w:tr>'
         '<w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>' + para(run("Treating doctor", bold=True)) + '</w:tc>'
         '<w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>' + para(run("Dr. Sunita Sharma")) + '</w:tc></w:tr></w:tbl>'),
        # tracked changes with reviewer names
        ('<w:p><w:ins w:id="1" w:author="Ramya Burra" w:date="2026-11-04T10:00:00Z">'
         + run("Follow-up in 2 weeks with Dr. Sunita Sharma. ") + '</w:ins>'
         '<w:del w:id="2" w:author="Ramya Burra" w:date="2026-11-04T10:00:00Z"><w:r>'
         '<w:delText xml:space="preserve">Old number of Ramesh Verma: 9123456789</w:delText></w:r></w:del></w:p>'),
        # text box (VML)
        ('<w:p><w:r><w:pict><v:shape id="tb1" type="#_x0000_t202" style="width:300pt;height:40pt">'
         '<v:textbox><w:txbxContent>' + para(run("Emergency contact: Suresh Prasad Verma, 9988776655"))
         + '</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>'),
        # comment anchor
        ('<w:p><w:commentRangeStart w:id="0"/>' + run("Diagnosis: viral fever.") +
         '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>'),
        # long paragraph (> 512 tokens) with a name in the middle -> forces the split with overlap
        para(run(FILLER * 9 + "Ramesh Kumar Verma was advised to rest. " + FILLER * 9)),
        # the same name again in a neutral context (propagation)
        para(run("Copy to: "), run("Ramesh Kumar Verma", bold=True)),
        para(run("Signature:")),
        para(inline_image("rIdSig", 1, "Signature of Ramesh Kumar Verma")),
        '<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/>'
        '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
        'w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
    ]
    files = {
        "[Content_Types].xml":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="png" ContentType="image/png"/>'
            '<Default Extension="jpeg" ContentType="image/jpeg"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
            '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>'
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
            '<Override PartName="/docProps/thumbnail.jpeg" ContentType="image/jpeg"/>'
            '</Types>',
        "_rels/.rels":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
            '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/>'
            '</Relationships>',
        "word/_rels/document.xml.rels":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            '<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>'
            '<Relationship Id="rIdCom" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>'
            '<Relationship Id="rIdSig" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>'
            '</Relationships>',
        "word/_rels/header1.xml.rels":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/>'
            '</Relationships>',
        "word/document.xml":
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS}><w:body>{"".join(body)}</w:body></w:document>',
        "word/header1.xml":
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr {NS}>'
            + para(inline_image("rIdLogo", 2, "Hospital logo", 914400, 304800),
                   run("  City Hospital | Patient: Ramesh Kumar Verma"), style="Header") + '</w:hdr>',
        "word/comments.xml":
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments {NS}>'
            '<w:comment w:id="0" w:author="Dr. Sunita Sharma" w:initials="SS" w:date="2026-11-04T10:00:00Z">'
            + para(run("Checked with Ramesh Kumar Verma on phone 98765 43210.")) + '</w:comment></w:comments>',
        "word/styles.xml":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
            '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>'
            '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>'
            '<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/></w:style>'
            '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>'
            '<w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
            '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
            '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
            '</w:tblBorders></w:tblPr></w:style></w:styles>',
        "docProps/core.xml":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
            'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            '<dc:title>Discharge summary - Ramesh Kumar Verma</dc:title><dc:creator>Ramya Burra</dc:creator>'
            '<cp:lastModifiedBy>Dr. Sunita Sharma</cp:lastModifiedBy>'
            '<dcterms:created xsi:type="dcterms:W3CDTF">2026-11-04T10:00:00Z</dcterms:created></cp:coreProperties>',
        "docProps/app.xml":
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
            '<Application>Microsoft Office Word</Application><Company>City Hospital</Company></Properties>',
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for n, s in files.items():
            z.writestr(n, s.encode("utf-8"))
        z.writestr("word/media/image1.png", png(240, 80, True))
        z.writestr("word/media/image2.png", png(160, 60, False))
        thumb = io.BytesIO()
        Image.new("RGB", (60, 80), "white").save(thumb, "JPEG")
        z.writestr("docProps/thumbnail.jpeg", thumb.getvalue())
    return out.getvalue()


if __name__ == "__main__":
    open(sys.argv[1], "wb").write(build())
