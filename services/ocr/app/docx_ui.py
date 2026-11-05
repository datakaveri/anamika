"""DOCX PII redaction UI (CPU only): upload a .docx -> same .docx with PII replaced by [LABEL].

    uvicorn docx_ui:app --host 0.0.0.0 --port 8091

Separate app from ui.py (the image / PDF flows); it loads only the two NER models and never
touches the GPU unless DOCX_DEVICE=cuda. Nothing is kept after a response.
"""
import os

if os.getenv("DOCX_DEVICE", "cpu") == "cpu":
    os.environ["CUDA_VISIBLE_DEVICES"] = ""                    # before torch is imported

import base64
import logging
import threading
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, Response

import line_ner
import ner
from docx_redact import redact_docx

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
MAX_MB = 20
IMAGE_MODES = ("all", "body", "none")
ner._load()                                                     # load both NER models once, at start
lock = threading.Lock()
app = FastAPI()


def _run(file, images):
    if images not in IMAGE_MODES:
        raise HTTPException(400, f"images must be one of {', '.join(IMAGE_MODES)}")
    name = Path(file.filename or "document.docx").name
    if not name.lower().endswith(".docx"):
        raise HTTPException(400, "only .docx files are supported (save .doc files as .docx first)")
    data = file.file.read(MAX_MB * 2**20 + 1)
    if len(data) > MAX_MB * 2**20:
        raise HTTPException(400, f"file larger than {MAX_MB} MB")
    try:
        with lock:
            out, rep = redact_docx(data, images=images, detect=line_ner.detect)
    except (ValueError, KeyError) as e:
        raise HTTPException(400, f"could not read this .docx: {e}")
    return name[:-5] + "_redacted.docx", out, rep


@app.post("/docx/run")
def run(file: UploadFile = File(...), images: str = Form("all")):
    """JSON: report + the redacted file (base64)."""
    fname, out, rep = _run(file, images)
    return {"filename": fname, "docx": base64.b64encode(out).decode(), **rep}


@app.post("/docx/redact")
def redact(file: UploadFile = File(...), images: str = Form("all")):
    """The redacted .docx itself (for curl / scripts)."""
    fname, out, rep = _run(file, images)
    return Response(out, media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"',
                             "X-Entities": str(len(rep["entities"])),
                             "X-Images-Masked": str(sum(i["action"] != "linked (not embedded) - not masked"
                                                        for i in rep["images"]))})


@app.get("/", response_class=HTMLResponse)
@app.get("/docx", response_class=HTMLResponse)
def index():
    return PAGE


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>DOCX PII Redaction</title>
<style>
:root{--bg:#f7f7f5;--card:#fff;--fg:#1d1d1f;--mute:#6b6b70;--line:#e3e3e0;--acc:#2f5bd3;--accfg:#fff;--chip:#eef1fb;--warn:#8a5a00}
@media (prefers-color-scheme:dark){:root{--bg:#141416;--card:#1d1d20;--fg:#ececee;--mute:#9a9aa2;--line:#2e2e33;--acc:#6f93ff;--accfg:#0d0d10;--chip:#262a38;--warn:#e0b050}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1000px;margin:0 auto;padding:28px 16px 60px}h1{font-size:22px;margin:0 0 4px}p.sub{color:var(--mute);margin:0 0 22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
button,label.btn,select{font:inherit;border:1px solid var(--line);background:var(--card);color:var(--fg);padding:8px 14px;border-radius:8px;cursor:pointer}
button.primary{background:var(--acc);border-color:var(--acc);color:var(--accfg)}button:disabled{opacity:.5;cursor:wait}
input[type=file]{display:none}#fname{color:var(--mute)}#status{margin-top:12px;color:var(--mute);min-height:1.5em}
h2{font-size:16px;margin:22px 0 8px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--mute);font-weight:500;font-size:13px}.lab{background:var(--chip);border-radius:6px;padding:2px 8px;font-size:13px}
.mute{color:var(--mute);font-size:13px}.warn{color:var(--warn)}.tbl{overflow-x:auto}
</style></head><body><main>
<h1>DOCX PII Redaction</h1>
<p class="sub">Names and Indian ID / contact numbers are replaced by labels such as [PERSON] or [PHONE] in the Word file itself,
keeping its formatting. Every occurrence of a detected value is replaced. Embedded images are treated as signatures and masked.</p>
<div class="card">
  <div class="actions">
    <label class="btn" for="file">Choose .docx</label><input type="file" id="file" accept=".docx">
    <span id="fname"></span>
    <label class="mute" for="images">Images:</label>
    <select id="images"><option value="all">mask all</option><option value="body">mask body only (keep header/footer logos)</option><option value="none">keep all</option></select>
    <button class="primary" id="run" disabled>Redact</button>
  </div>
  <div id="status">Runs on CPU; a typical document takes a few seconds.</div>
</div>
<div id="out"></div>
</main><script>
const $=id=>document.getElementById(id);
$("file").onchange=()=>{const f=$("file").files[0];$("fname").textContent=f?f.name:"";$("run").disabled=!f};
$("run").onclick=run;
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
async function run(){
  const f=$("file").files[0];if(!f)return;
  $("run").disabled=true;$("out").innerHTML="";$("status").textContent="Processing…";const t=Date.now();
  try{const fd=new FormData();fd.append("file",f);fd.append("images",$("images").value);
    const r=await fetch("/docx/run",{method:"POST",body:fd});
    if(!r.ok){let m=await r.text();try{m=JSON.parse(m).detail||m}catch(e){}throw new Error(m)}
    render(await r.json());$("status").textContent=`Done in ${((Date.now()-t)/1000).toFixed(1)} s.`;
  }catch(e){$("status").textContent="Error: "+e.message}
  finally{$("run").disabled=!$("file").files[0]}
}
function render(j){
  const out=$("out"),bin=atob(j.docx),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const a=el("a");a.href=URL.createObjectURL(new Blob([u],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}));
  a.download=j.filename;const b=el("button","Download "+j.filename,"primary");a.append(b);
  const top=el("div");top.style.marginTop="18px";top.append(a);out.append(top);
  out.append(el("h2",`Replaced text (${j.entities.length})`));
  if(j.entities.length){const tb=el("table"),h=el("tr");["Type","Text","Where",""].forEach(x=>h.append(el("th",x)));tb.append(h);
    j.entities.forEach(e=>{const tr=el("tr"),l=el("td");l.append(el("span",e.label,"lab"));
      tr.append(l,el("td",e.text),el("td",e.part.replace(/^word\\//,""),"mute"),el("td",e.propagated?"repeat of a detected value":"","mute"));tb.append(tr)});
    const c=el("div",undefined,"card tbl");c.append(tb);out.append(c)}
  out.append(el("h2",`Images (${j.images.length})`));
  const c2=el("div",undefined,"card");
  if(j.images.length)j.images.forEach(i=>c2.append(el("div",`${i.part||i.target}: ${i.action}`)));else c2.append(el("div","No images.","mute"));
  out.append(c2);
  const notes=[...j.warnings];if(j.attributes_cleared)notes.push(`${j.attributes_cleared} author / alt-text attribute(s) cleared`);
  if(j.removed.length)notes.push("removed: "+j.removed.join(", "));
  if(notes.length){out.append(el("h2","Notes"));const c3=el("div",undefined,"card");notes.forEach(n=>c3.append(el("div",n,"warn")));out.append(c3)}
}
</script></body></html>"""
