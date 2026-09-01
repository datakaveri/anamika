# Direct upload for every input format — middleware and TEE changes

Direct enclave upload accepted **CSV only**. It now accepts everything the blob flow
does: **CSV, JSON, Excel, DICOM and image**.

This document is what has to change on the middleware and in the enclave to match. The
short version: **the transport needs nothing**, and almost all of the work is
allow-lists, caps, and routing that already exists for the blob path.

---

## 0. What changed in the UI

One array, plus the plumbing around it:

```ts
// src/components/pages/LocalDataSelector/LocalDataSelector.tsx
- const DIRECT_FORMATS: LocalDatasetFormat[] = ["csv"];
+ const DIRECT_FORMATS: LocalDatasetFormat[] = ["csv", "json", "excel", "dicom", "image"];
```

The restriction really was only there. Everything downstream was already
format-agnostic:

- `handleDirectFileSelect` had branches for CSV/JSON (head-slice preview), Excel
  (whole-workbook parse) and DICOM (tag parse) — only the guard above stopped them
  running. An image branch is new.
- The upload worker chunks and encrypts **bytes**. It never looks at the content.
- `jobApplication` in `LocalFileSelector.tsx` already routes on
  `datasetFormat`: `dicom → skald_dicom`, `image → skald_image`, else `skald` / `dp`.
  Direct mode goes through the same selection as blob mode.
- `submitJob({ format: datasetFormat ?? "csv" })` already forwards the real format.

Also added: `direct_upload.maxBytesByFormat.image = 25 MB`, and the DICOM/image output
views now resolve their result from `outputs.direct` so a direct run of either lands in
the proper viewer instead of the generic download card.

---

## 1. Middleware

### 1.1 `POST /jobs` — widen the format allow-list  **(required)**

`format` is sent here, not at `/upload/init`
([`submitJob.ts`](../src/store/jobs/thunks/submitJob.ts): `if (isUpload) request.format = params.format`).

If the middleware validates it against `{"csv"}` — very likely, since that was the only
reachable value — every non-CSV direct job is rejected at creation. Widen to:

```
csv | json | excel | dicom | image
```

Keep it an allow-list. An unrecognised value must still be rejected at job creation
rather than failing later inside an enclave.

### 1.2 `POST /jobs` — allow every application with `ingest_mode: "upload"`  **(required)**

The `(application, ingest_mode)` pair is the second place a CSV-era assumption can hide.
All four applications must now be creatable with `ingest_mode: "upload"`:

| `application` | Direct upload |
|---|---|
| `skald` | already worked |
| `dp` | must be allowed |
| `skald_dicom` | must be allowed |
| `skald_image` | must be allowed |

If there is a table mapping application → permitted ingest modes, this is the one line
that matters.

### 1.3 Per-format size caps  **(required — these are the real limits)**

The middleware rejects oversized `total_bytes` at `/upload/init` before the bytes are on
the wire. Its table has to gain the two new formats **and take the raised cap**:

| Format | Cap | Was | Why this number |
|---|---|---|---|
| `csv` | **300 MB** | 100 MB | raised |
| `json` | **300 MB** | 100 MB | raised |
| `excel` | 25 MB | 25 MB | a zip container has no useful head slice, so the **browser** parses the whole file to preview it |
| `dicom` | **300 MB** | 100 MB | raised |
| `image` | 25 MB | new | decoded and rendered in full by the browser preview |

Excel and image are bounded by browser memory at preview time, not by the transport —
which never holds more than `2 × chunkSize`. Raising the enclave's headroom does nothing
for them, so they stay where they are. Treat them as product limits, not protocol ones.

The absolute ceiling is unchanged and independent: `chunkSize × maxChunks`
(64 MB × 16 = 1 GB by default, but the per-format cap always bites first). 300 MB is
5 chunks against a 16-chunk ceiling, so the transport needed no change.

### 1.3a What 300 MB actually costs  **(read before deploying)**

The browser side is free — peak memory is `2 × chunkSize` regardless of file size. The
cost is entirely inside the enclave, and it is not small:

- **Scratch is tmpfs, i.e. RAM**, out of ~8 GiB on `Standard_DC2as_v5`. A run now holds
  up to ~300 MB reassembled dataset plus ~300 MB output container. **The scratch mount
  must grow from 1 GiB to 2 GiB** (`docs/backend-changes-direct-upload.md` §2.7 and the
  reference module's header comment are both updated). At 1 GiB a 300 MB run fits with
  nothing spare, and the failure mode is an OOMKill that presents as the pipeline dying
  mid-run rather than as a storage error.
- **pandas holds a CSV at roughly 8–10× its on-disk size** once SKALD's generalisation
  hierarchies and intermediate copies are live. A 300 MB CSV therefore wants ~3 GB of
  headroom on an 8 GiB box. That is survivable for one run and not for two.
- **Wall clock, not RAM, is the real limit** — this was already the finding at 100 MB
  (`direct-dataset-upload-plan.md` §3.2: k-anonymity generalisation is largely
  single-threaded and superlinear in row count, and 100 MB is already ≈700k rows). At
  300 MB — ≈2M rows — a job on 2 vCPU will take substantially longer than 3× as long.
  **Time one 300 MB run on the real SKU before promising this to users.** If runtime is
  the problem, `Standard_DC4as_v5` (4 vCPU / 16 GiB) is a drop-in that changes nothing
  else in the design.

None of that blocks the UI change — the browser will simply offer a file the server must
be ready to accept. But the middleware and enclave caps have to move in the same deploy,
or a user picks a 300 MB file and gets a 413 several steps later.

### 1.4 CORS  **(check, probably no change)**

Unchanged: `PUT`, plus `Authorization`, `Content-Type`, `X-Chunk-SHA256`. Chunk bodies
are `application/octet-stream` whatever the source format, so nothing new is preflighted.

`Access-Control-Expose-Headers: Content-Disposition` matters more now than it did: the
download proxy is what carries the output filename, and getting `.dcm` / `.png` back
instead of `.csv` is the difference between a file that opens and one that does not.

### 1.5 Quotas  **(judgement call)**

The per-user bytes/hour quota was sized against CSV. Images and DICOM arrive in batches
in a way spreadsheets do not — one study is many files. Worth revisiting the number; no
code change implied.

### 1.6 What does **not** change

- `/upload/init`, the chunk `PUT`, `/status`, `/complete` — none carry a format, and
  none need to. `/upload/init` sends only `total_bytes`, `chunk_size`, `total_chunks`,
  `filename`, `urls_ciphertext`.
- Chunk framing, nonce derivation, AAD, digest verification.
- The output download proxy, other than the header note above.

---

## 2. TEE / enclave

### 2.1 Per-format caps at `/upload/init`  **(required)**

Same table as §1.3. Belt and braces with the middleware, as today — the enclave is the
side that cannot be bypassed.

### 2.2 Route the reassembled scratch file by application  **(required — the main change)**

This is the one piece of real logic. Today the input resolver hands the scratch file to
the SKALD tabular pipeline. It now has to hand it to whichever application the job named:

```python
scratch = manager.resolve_dataset_ref(user_sub, dataset_ref)   # unchanged
# resolve_dataset_ref MUST verify session user_sub == authenticated caller.
# This is still the single most important authorisation check in the feature.

match job.application:
    case "skald" | "dp":  run_tabular(scratch, config)   # csv / json / excel
    case "skald_dicom":   run_dicom(scratch, config)
    case "skald_image":   run_image(scratch, config)
```

The blob path already dispatches this way. The only thing that changes is where the
bytes came from — a local scratch file instead of an Azure download. If the blob and
upload paths share a resolver that returns a file handle, this may already work and only
need the allow-list widened.

`keyVaultUrl = enclave://none` and `outputContainerUrl = enclave://download` continue to
arrive as sentinels in direct mode, for every application. The DICOM and image pipelines
have to honour them too, not just the tabular one — they previously only ever saw real
Azure URLs.

### 2.3 Sniff the content, do not trust `format`  **(required — security)**

`format` comes from a browser, is derived from a **file extension**, and now selects
which parser runs. That is a new attack surface that did not exist when the answer was
always CSV.

Validate the reassembled file's magic bytes against the declared format before parsing,
and fail the job on a mismatch:

| Format | Expected |
|---|---|
| `dicom` | `DICM` at offset 128 |
| `excel` | `PK\x03\x04` (xlsx) or `\xD0\xCF\x11\xE0` (legacy xls) |
| `image` | PNG / JPEG / BMP / TIFF / WEBP magic |
| `json` | parses as JSON |
| `csv` | decodes as text |

A `.csv` that is really a zip reaching a spreadsheet parser is the classic version of
this bug. Cheap check, and it is one read of the first 512 bytes.

### 2.4 Preserve the output filename and content type  **(required)**

`write_output_container` takes `filename` and `content_type`, and both were CSV
constants:

```python
write_output_container(..., filename="patients_anonymised.csv", content_type="text/csv")
```

Derive them from the input instead, or the user downloads a de-identified DICOM named
`.csv` that no viewer will open:

| Format | filename suffix | content_type |
|---|---|---|
| `csv` | `.csv` | `text/csv` |
| `json` | `.json` | `application/json` |
| `excel` | `.xlsx` | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` |
| `dicom` | `.dcm` | `application/dicom` |
| `image` | preserve the input's extension | `image/png`, `image/jpeg`, … |

The browser reads the filename from the container header
([`outputDownloadWorker.ts`](../src/components/ReusableComponents/DatasetUploadWorker/outputDownloadWorker.ts)),
so getting this right is what makes the Save button produce a usable file. **Strip any
path component** — the header is written by the enclave but consumed by a browser
download.

The container format itself (`SPIDROU1`, header, framed chunks) is unchanged and stays
format-agnostic.

### 2.5 Scratch file is RAM  **(existing rule, now easier to hit)**

`manager.release(upload_id)` as soon as the pipeline has loaded the dataset. Scratch is
tmpfs out of ~8 GiB, and the image and DICOM pipelines hold decoded pixel buffers that
are several times the file size — so the cost of holding scratch too long is worse for
these formats than it was for CSV. At the raised 300 MB cap this stops being a tidiness
point and becomes load-bearing: a scratch file left behind is 300 MB of enclave RAM that
the next run needs.

### 2.6 Report the result under the right key  **(recommended)**

Direct runs report `outputs.direct.outputBlobUrl`. The UI now routes a direct DICOM or
image run to the specialised viewer, which resolves the URL from `outputs.dicom` /
`outputs.image`, then `outputs.direct`, then the job's `output_url` — so it works either
way.

But the **manifest** only lives under the format-specific key, and it is what shows tags
touched, redacted regions, and pixel verification status. Populating
`outputs.dicom.manifest` / `outputs.image` alongside `outputs.direct` for direct runs
would give those users the same output view blob users get. Nothing breaks without it;
they just see a plainer screen.

### 2.7 Multi-sheet Excel  **(no change)**

`join_keys` is already part of the tabular config and already travels in direct mode —
the field is set on the Data step, before the ingest mode matters. Nothing to do.

---

## 3. Summary

| Component | Change | Priority |
|---|---|---|
| Middleware | widen `format` allow-list to 5 values | **required** |
| Middleware | allow `ingest_mode: upload` for `dp`, `skald_dicom`, `skald_image` | **required** |
| Middleware | per-format caps: raise CSV/JSON/DICOM to **300 MB**, add `image: 25 MB` | **required** |
| Middleware | expose `Content-Disposition` (verify) | check |
| Middleware | revisit per-user quota | judgement |
| Enclave | per-format caps at `/upload/init` (same 300 MB) | **required** |
| Enclave | grow tmpfs scratch 1 GiB → **2 GiB** | **required** |
| Enclave | time a 300 MB run on the real SKU before promising it | **required** |
| Enclave | route scratch file by `application`; honour `enclave://` sentinels in all pipelines | **required** |
| Enclave | magic-byte validation against declared `format` | **required (security)** |
| Enclave | correct output filename + content type per format | **required** |
| Enclave | release scratch promptly | existing rule |
| Enclave | emit format-specific manifest for direct runs | recommended |
| Transport | — | **none** |
