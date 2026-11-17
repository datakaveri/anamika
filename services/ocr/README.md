# p3dx_anon_us — Handwriting PII masking

Upload a handwritten page (image or PDF). The service reads it, finds personal information
(names and Indian ID / contact numbers) and returns the page with that information blacked out,
along with the extracted text and a list of what was found.

Two flows are served by one web app, plus a third for Word files (`.docx`, see [DOCX redaction](#docx-redaction-cpu-only)):

| URL | Text is read by | Word boxes from | PII detection |
|---|---|---|---|
| `/` | PaddleOCR-VL-1.6 combined with PP-OCRv5 (all Paddle, runs inside the app) | PP-OCRv5 | IndicNER + XLM-R NER + rules |
| `/chandra` | **Chandra 2** (`datalab-to/chandra-ocr-2`, served separately by vLLM) | PP-OCRv5 (same models as `/`) | same as `/` |
| `.docx` upload (on `/` or `/chandra`) | the Word file's own text, no OCR | — (text is replaced in the file) | same NER models + rules, line by line |

```
                        ┌──────────────────── UI process (uvicorn ui:app, :8090) ───────────────────┐
 image / PDF ──► /run ──► PP-DocLayoutV3 → PP-OCRv5 det → PP-OCRv5 rec (hi + en) + PaddleOCR-VL-1.6 │
                        │        → text + word boxes → NER → masked page                             │
             ► /chandra/run ─► Chandra 2 (HTTP) → text blocks ┐                                     │
                        │      PP-OCRv5 det + rec → word boxes ┴─► align → NER → masked page          │
                        └────────────────────────────────────────────────────────────────────────────┘
                                         │ HTTP (OpenAI API)
                         Chandra 2 in Docker: vllm/vllm-openai v0.26.0, :8002
```

Detected types: `PERSON` (two NER models), `AADHAAR` (12 digits, checksum-validated), `PHONE`,
`PAN`, `VOTER_ID`, `PASSPORT`, `BANK_ACCOUNT` (rules). Hindi (Devanagari) and English are supported.

Model weights are **not** in this repo. Scripts in `models/` download every model at the exact
version used in production and check each file's SHA-256.

---

## 1. Requirements

Tested on:

| | |
|---|---|
| OS | Ubuntu 24.04 LTS |
| GPU | NVIDIA A100 80 GB, driver 580 (CUDA 12.6 wheels are used, so any driver supporting CUDA 12.6+ should work) |
| Python | 3.12 |
| Docker | Docker 29 with the NVIDIA Container Toolkit (only needed for the `/chandra` flow) |

Disk: about 11 GB for the Python environment, 4 GB for the app's models, 10.6 GB for Chandra 2.

GPU memory: the UI process uses about 2.5 GB once loaded. The Chandra container is started with
`--gpu-memory-utilization 0.4` (vLLM may reserve up to 40 % of the GPU's memory).

System packages (OpenCV needs them):

```bash
sudo apt-get install -y python3.12 python3.12-venv libgl1 libglib2.0-0t64
```

A Hugging Face account is needed: **`ai4bharat/IndicNER` is a gated model.** Open
<https://huggingface.co/ai4bharat/IndicNER>, accept its terms while logged in, then create a
*read* token at <https://huggingface.co/settings/tokens>. All other models are public.

---

## 2. Install

```bash
git clone https://github.com/datakaveri/p3dx_anon_us.git
cd p3dx_anon_us

python3.12 -m venv venv
. ./env.sh                        # sets model/cache paths and puts venv/bin on PATH
pip install -r requirements.txt   # exact versions; pulls CUDA 12.6 builds of torch and paddlepaddle-gpu
```

Run `. ./env.sh` in every new shell before using the scripts or the app.

## 3. Download the models

```bash
. ./env.sh
export HF_TOKEN=hf_xxx            # needed for IndicNER (see Requirements)
models/download_all.sh            # the 7 models the UI process needs (~3.9 GB)
models/verify.sh                  # every file checked against models/versions.lock
```

Each model also has its own script if you only need one:

| Script | Model | Version (commit) | Licence |
|---|---|---|---|
| `download_paddleocr_vl.sh` | PaddlePaddle/PaddleOCR-VL-1.6 | `c5630abae1d940eafe0697512a0325494b02ab42` | Apache-2.0 |
| `download_pp_doclayoutv3.sh` | PaddlePaddle/PP-DocLayoutV3 | `241f8bdfc77a7c7bee915a5057aaee58c235a8d3` | Apache-2.0 |
| `download_pp_ocrv5_det.sh` | PaddlePaddle/PP-OCRv5_server_det | `ca867c897ecbca8873081573a802ad70d499cb94` | Apache-2.0 |
| `download_pp_ocrv5_rec_devanagari.sh` | PaddlePaddle/devanagari_PP-OCRv5_mobile_rec | `99dcce6d196bd4aaf268c7a5c72c3cc9f3ea4932` | Apache-2.0 |
| `download_pp_ocrv5_rec_en.sh` | PaddlePaddle/en_PP-OCRv5_mobile_rec | `267c36e24c331595590fe7bd72bde2436fd286f2` | Apache-2.0 |
| `download_indicner.sh` | ai4bharat/IndicNER (gated) | `b56cb5e9bdf37cb0d653e658b3d4dbe563bebf34` | MIT |
| `download_xlmr_ner.sh` | Davlan/xlm-roberta-base-ner-hrl | `253f557bd8249b8515114cfd7f71974fe5fa4d2f` | AFL-3.0 |
| `download_chandra2.sh` | datalab-to/chandra-ocr-2 | `af93b47dba1b47b6640c86ccf487ed2260ab9a09` | OpenRAIL |

Where they go (set by `env.sh`):

| Variable | Default | Holds |
|---|---|---|
| `HF_HOME` | `models/hf` | PaddleOCR-VL-1.6, IndicNER, XLM-R NER (Hugging Face cache layout) |
| `PADDLE_PDX_CACHE_HOME` | `models/paddlex` | PP-DocLayoutV3 and the three PP-OCRv5 models |
| `CHANDRA_HF_HOME` | `models/chandra-hf` | Chandra 2 — can be overridden, e.g. to a larger disk |

`models/versions.lock` is the single source of truth: repo, commit, and SHA-256 + size of every
file. `python models/fetch_models.py list` prints a summary.

The app loads models **offline** (`HF_HUB_OFFLINE=1` is set in `app/ner.py`), so all models must be
downloaded before it starts.

## 4. Start Chandra 2 (needed for `/chandra` only)

```bash
. ./env.sh
export CHANDRA_HF_HOME=/path/with/11GB/free   # optional, default models/chandra-hf
models/download_chandra2.sh
deploy/start_chandra2.sh
curl -s localhost:8002/v1/models              # ready when this lists "chandra-ocr-2" (first start takes minutes)
```

`start_chandra2.sh` runs `vllm/vllm-openai` v0.26.0 (pinned by image digest) with the production
flags, loading the pinned model commit offline from `CHANDRA_HF_HOME`. It refuses to touch an
existing container named `chandra-ocr-2`; pass `--replace` to recreate it.

If Chandra runs on another host or port, point the app at it:
`export CHANDRA_URL=http://<host>:<port>/v1/chat/completions`.

## 5. Start the web app

```bash
. ./env.sh
cd app
uvicorn ui:app --host 0.0.0.0 --port 8090
```

Models load once at startup (allow a minute). To run it as a service that starts on boot:

```bash
deploy/install_service.sh                  # systemd unit "ocr-redact-ui" on port 8090
deploy/install_service.sh my-ui 8091       # or another name / port
journalctl -u ocr-redact-ui -f             # logs
```

The installer refuses to overwrite an existing unit of the same name.

---

## 6. Use it

### Browser

- `http://<host>:8090/` — PaddleOCR-VL flow
- `http://<host>:8090/chandra` — Chandra 2 flow

Click **Run on sample** to try the bundled note, or **Choose image / PDF** then **Run on file**.
The page shows the original and masked page side by side, the detected items, and the extracted text.

### API

```bash
curl -F file=@page.jpg http://<host>:8090/run            # PaddleOCR-VL flow
curl -F file=@page.pdf http://<host>:8090/chandra/run    # Chandra 2 flow
curl -X POST http://<host>:8090/run                      # no file -> runs on the bundled sample
```

Response (JSON):

```json
{
  "text": "extracted text of all pages",
  "pages": [{"original": "data:image/jpeg;base64,...", "masked": "data:image/jpeg;base64,..."}],
  "entities": [{"page": 1, "label": "PHONE", "text": "98xxxxxxxx", "located": true}]
}
```

`located: false` means the item was found in the text but its position on the page could not be
matched to word boxes, so it is **not masked** on the page image. Check these items by hand.

Limits and behaviour:

- File types: `.png .jpg .jpeg .bmp .tif .tiff .webp .jp2 .pdf` (multi-page PDF / TIFF supported), and `.docx`
- Maximum upload: 20 MB
- One document is processed at a time; a page takes roughly 10–40 seconds
- Nothing is stored: each upload is processed in a temporary folder that is deleted after the response

### Command line (batch)

The `/` flow can also run on folders of files without the web app:

```bash
. ./env.sh && cd app
python doc_ocr_pipeline.py <images|folders|PDFs> -o out    # OCR -> out/<doc>/ (text, JSON, page images)
python redact.py out --pad 3                               # masks PII -> page_XXXX_redacted.png, entities.json
python doc_ocr_pipeline.py --help                          # all options
```

### Chandra 2 prompt

`app/chandra_redact.py` sends Chandra 2 its standard layout instruction (HTML blocks with
`data-bbox`, which the code parses) followed by context and transcription rules:

- the page is an Indian public grievance document (complaint, petition, application to a government
  office), handwritten or printed, in Hindi, English or both;
- every word stays in the script it is written in: Devanagari is never transliterated or translated
  to English, Latin text is never converted to Devanagari;
- names, places and offices are copied exactly as written, even if misspelt; nothing is corrected,
  translated, summarised or added;
- numbers and IDs are copied character by character (Devanagari digits stay Devanagari);
- line breaks inside a block are kept (`<br>`); unclear words get a best reading, not a skip.

The text must match the ink, because it is aligned to PP-OCRv5 word boxes for masking: a
transliterated or corrected word cannot be located on the page. The prompt is the `PROMPT`
constant (`PROMPT_LAYOUT` + rules) in that file.

---

## DOCX redaction (CPU only)

> **Status: experimental — does not work well yet.** In tests on real documents the redacted file
> did not keep the original look well (for example headers with their own formatting were lost),
> and detection on typed documents is weaker than on handwritten pages (names alone on a line or in
> a table cell, unusual spellings). Review every output by hand before sharing it.

A `.docx` already contains its text, so no OCR or vision model is used: the text goes to the two NER
models and the rules, and the matches are replaced **in the Word file itself**, keeping its formatting.
Only the NER models (~1.8 GB, CPU is enough) are needed; Paddle, PaddleOCR-VL, Chandra and the GPU
are not.

**What it does**

- Names and IDs become labels: `[PERSON]`, `[AADHAAR]`, `[PHONE]`, `[PAN]`, `[VOTER_ID]`,
  `[PASSPORT]`, `[BANK_ACCOUNT]`.
- Only the characters of each match are rewritten. Styles, run formatting (font, size, bold,
  colour), numbering, tables and layout are copied byte for byte. A name spanning several
  differently formatted runs becomes one label in the first run, which keeps that run's formatting.
- Covers body, tables, headers/footers, text boxes, footnotes/endnotes, comments and tracked changes.
- A value detected once is replaced **everywhere** it appears in the document (whole word, any case).
- Embedded images are treated as signatures and replaced by a grey `[SIGNATURE]` placeholder of the
  same pixel size (placement unchanged); picture alt text, comment/revision authors, document
  author metadata and the preview thumbnail are cleared.
- Text is sent to NER per line (paragraph, soft line break, table cell). A line longer than the
  models' 512-token limit is split at sentence ends with an overlap, so no name is cut off.

**Run it**

- In the main app: upload a `.docx` on `/` or `/chandra` (or `curl -F file=@doc.docx http://<host>:8090/run`).
  The JSON response has `docx` (the redacted file, base64), `filename`, `entities` (with `part` and
  `propagated`), `images` and `warnings`; the browser page offers the file for download.
- Stand-alone, CPU only (no Paddle / GPU code is imported):

  ```bash
  . ./env.sh && cd app
  DOCX_DEVICE=cpu uvicorn docx_ui:app --host 0.0.0.0 --port 8091
  curl -F file=@doc.docx -o doc_redacted.docx http://<host>:8091/docx/redact   # the file itself
  curl -F file=@doc.docx -F images=body http://<host>:8091/docx/run           # JSON report + file
  ```

  `images`: `all` (default), `body` (keep header/footer images such as logos) or `none`.
  For a CPU-only machine only the NER models are needed: `models/download_indicner.sh` and
  `models/download_xlmr_ner.sh`.
- Command line: `python docx_redact.py in.docx -o out.docx [--images all|body|none] [--json report.json]`
- Check (from the repo root, after `. ./env.sh`): `CUDA_VISIBLE_DEVICES= python tests/check_docx_redact.py` builds a synthetic document with the
  hard cases and verifies that no PII remains and all formatting is unchanged.

**Limits**

- `.docx` only (save `.doc` as `.docx` first); Strict Open XML files are not supported.
- Labels differ in length from the original text, so lines may re-wrap.
- All images are masked, including logos and letterheads unless `images=body` is used (the main app
  always masks all).
- Not checked: text inside charts, SmartArt and embedded objects (reported in `warnings`), and
  content controls bound to custom XML data (Word may refill them).

---

## Telangana land-records test UI (port 8095)

A test page for land-record PDFs (up to 60 pages, 100 MB). Items are **outlined, not filled**, so
they can be checked. Only these are marked: Aadhaar (all 12 digits), PAN, phone, QR codes, and the
registering officer's (Sub-Registrar, Joint/Additional Sub-Registrar, District Registrar) signature,
name, designation, place and seal. No other names; endorsement photos and thumb impressions are left.

| Flow | What | How |
|---|---|---|
| 1 | Aadhaar / PAN / mobile | Chandra 2 + prompt `ids`, its JSON boxes drawn as is |
| 2 | QR codes | OpenCV QR detectors only |
| 3 | SRO details | Chandra 2 + prompt `sro`, its JSON boxes drawn as is |
| 4 | all of the above | Chandra 2 layout prompt + `std` rules → text; PP-OCRv5 det + Telugu/English readers → word boxes; rules (no NER) |

- Runs inside the 8090 process (`ui.py` starts it when `TG_PORT` is set; `env.sh` sets 8095), so the
  Paddle models are shared. Only `te_PP-OCRv5_mobile_rec` is added (`models/download_pp_ocrv5_rec_te.sh`).
  `TG_PORT=` turns it off. Standalone for tests: `cd app && python tg_ui.py --port 8096`.
- Prompts: **Prompts** tab, saved to `app/tg_prompts.yaml` (defaults `app/tg_prompts.default.yaml`,
  older versions in `app/tg_prompts_history/`). A run uses the boxes' current text, saved or not.
- Review: every item has a tick box; the download is the uploaded file itself with the ticked items
  outlined (PDF pages, sizes and content unchanged).
- Chandra 2 mostly ignores custom JSON prompts and lists its layout blocks instead; such answers
  appear as unticked `BLOCK:<type>` items with a note. Flow 4 does not depend on prompt following.
- Code: `app/tg_flows.py` (flows), `app/tg_ui.py` (server, jobs, output), `app/tg_ui.html` (page).

---

## 7. Configuration

| Variable | Default | Effect |
|---|---|---|
| `CHANDRA_URL` | `http://localhost:8002/v1/chat/completions` | Chandra 2 endpoint used by `/chandra` |
| `CHANDRA_MODEL` | `chandra-ocr-2` | served model name sent to that endpoint |
| `NOT_NAMES_FILE` | `app/not_names.txt` | optional; words or phrases (one per line) never treated as names. No file = no exclusions |
| `CHANDRA_HF_HOME` | `models/chandra-hf` | where Chandra 2 weights live (mounted into the container) |
| `CHANDRA_CONTAINER`, `CHANDRA_PORT` | `chandra-ocr-2`, `8002` | container name / host port used by `start_chandra2.sh` |
| `DOCX_DEVICE` | `cpu` | stand-alone `docx_ui` app only: `cpu` hides the GPU, `cuda` allows it |

## 8. Repository layout

```
app/                      the service (code identical to production)
  ui.py                   web app: /, /chandra, /run, /chandra/run (a .docx upload goes to the DOCX flow)
  doc_ocr_pipeline.py     Paddle pipeline: layout, line detection, recognition, PaddleOCR-VL, fusion
  chandra_redact.py       Chandra 2 client + word-box alignment for the /chandra flow
  ner.py                  name detection (2 NER models) and ID/number rules
  redact.py               masking for the / flow
  docx_redact.py          DOCX redaction keeping formatting (text, images, metadata)
  line_ner.py             line-by-line NER for DOCX (same models / rules as ner.py)
  docx_ui.py              stand-alone CPU-only DOCX app (/docx, /docx/run, /docx/redact)
  text_align.py, word_boxes.py, search_tool.py   shared helpers
  sample/sample_note.jpg  bundled sample page
tests/                    synthetic DOCX + end-to-end check of the DOCX flow
models/                   download + verify scripts and versions.lock (weights are git-ignored)
deploy/                   Chandra 2 start script, systemd unit template + installer
env.sh                    environment for all scripts and the app
requirements.txt          exact Python package versions
```

## 9. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `401` / "gated repo" while downloading IndicNER | Accept the terms on its Hugging Face page and `export HF_TOKEN=...` |
| App fails at startup with "local entry not found" / cannot find a model | A model is missing — run `models/download_all.sh` then `models/verify.sh` |
| `verify.sh` reports `SHA256` or `SIZE` | Corrupted / partial file — delete that model's folder and download it again |
| `/chandra/run` returns an error, `/run` works | Chandra 2 is not reachable — check `curl localhost:8002/v1/models` and `docker logs chandra-ocr-2` |
| `start_chandra2.sh`: container already exists | Intended safety check; use `--replace` only if you want to recreate it |
| `ImportError: libGL.so.1` | `sudo apt-get install -y libgl1 libglib2.0-0t64` |
| Out of GPU memory | Chandra reserves 40 % of the GPU; lower `--gpu-memory-utilization` in `start_chandra2.sh` or use a larger GPU |
