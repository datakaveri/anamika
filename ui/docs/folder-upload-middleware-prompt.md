# Middleware changes for folder upload — APPLIED

**Deployed 2026-09-30** to BufferMiddleware-CVM (`~/p3dx-buffer-middleware`), service
restarted. Backups: `routes/jobs.py.bak.20260930-110654`,
`tests/test_scheduler.py.bak.20260930-110654`. What went in:

- `routes/jobs.py`: `MAX_FOLDER_BYTES` per format (CSV/JSON/Excel 300 MB,
  DICOM/image 500 MB), overridable with `UPLOAD_MAX_FOLDER_BYTES_<FORMAT>`, and
  `_is_folder()` (filename ends `.tar`, case-insensitive).
- `job_create`: `application: dp` with a `.tar` filename → 400.
- `job_upload_init`: the folder cap applies when the job was **created** as
  `<folder>.tar`. The init filename may not change folder-ness either way (400),
  so a job created as `x.png` cannot reach the folder cap by initialising as
  `x.tar`. Init may still name a file job created without a filename, as before.
- `tests/test_scheduler.py`: `TestFolderUpload`, 10 tests. Full suite 216/216.
- Verified live against `127.0.0.1:4000` with throwaway jobs (then cancelled):
  80 MB image folder 200, 80 MB single image 413, 500 MB + 1 DICOM folder 413,
  png job initialised as `.tar` 400, DP folder 400.

No change needed: there is no filename-extension check at creation (so `.tar`
already passed), the download proxy passes `Content-Type` through and already
exposes `Content-Disposition`, chunk/complete/dispatch are format-agnostic, and
there is no nginx on this host.

**Second deploy, 2026-10-01** (backups `*.bak.20261001-091424`): folder caps raised
to **1 GiB DICOM/image, 500 MB CSV/JSON/Excel**; cloud (blob) folder jobs, named
`<folder>/` by the UI, are recognised (`_is_blob_folder`) so DP is refused for them
too; an upload job with a `/`-ending filename is refused. Suite 220/220. Verified
live: 1 GiB DICOM folder 200, +1 byte 413; 500 MB CSV folder 200, +1 byte 413; cloud
DICOM folder job 201; cloud DP folder 400; upload job named `x/` 400.

The original prompt follows, for the record. Its single 300 MB folder cap was
superseded by the per-format caps above.

---

You are working on the SPIDEr **middleware** (Flask + gunicorn): the service between
the browser and the enclaves that creates jobs, buffers encrypted upload chunks it
cannot read, and proxies the encrypted output download.

The UI can now upload a **folder**. It sends the folder as **one uncompressed tar**,
through exactly the same job → `/upload/init` → chunk `PUT` → `/upload/complete`
path as a single file. The enclave unpacks it. To the middleware it is one more file,
with **two** exceptions that need code, plus one check.

## How a folder job looks on the wire

| Field | Single file | Folder |
|---|---|---|
| `filename` (`POST /jobs` and `/upload/init`) | `scan.dcm` | `<folder>.tar` |
| `format` (`POST /jobs`) | `csv` \| `json` \| `excel` \| `dicom` \| `image` | **same five values**: the format of the files inside, never `tar` |
| `application` | by format | by format, except that `dp` is not allowed |
| `total_bytes` (`/upload/init`) | ≤ per-format cap | ≤ **300 MB**, whatever the format |

Nothing else differs: chunk framing, digests, AAD and `urls_ciphertext` are all the
same.

## 1. `/upload/init`: the folder cap for `.tar`  **(required)**

Today `total_bytes` is checked against the per-format cap (CSV/JSON/DICOM 300 MB,
Excel/image 25 MB) and rejected with 413 when over. For a job whose filename ends in
`.tar` (case-insensitive), check it against a **folder cap of 300 MB** instead,
whatever `format` is.

Without this, every image or Excel folder over 25 MB gets a 413 at init. For example,
a folder of forty 2 MB X-ray PNGs is 80 MB. The per-image limit exists because the
browser renders a whole image to preview it; for a folder it previews only one file.
The enclave still enforces the per-format cap on **each file** inside the archive.

- Define `MAX_FOLDER_BYTES = 300 * 1024 * 1024` next to the per-format caps. The UI
  (`maxFolderBytes`) and the enclave carry the same number, and all three move
  together.
- **Decide by the filename recorded at job creation**, and reject a `/upload/init`
  whose `filename` differs from it (400). Otherwise a job could be created as
  `x.png` and initialised as `x.tar` to reach the larger cap. The enclave would
  still catch a fake tar, but by then the bytes have been paid for.
- The `MAX_CHUNKS` / `total_chunks` checks are unchanged.

## 2. `POST /jobs`: accept `.tar`, reject DP folders  **(required)**

- If job creation validates that the `filename` extension matches `format` (`.csv`
  for `csv`, and so on), also accept `.tar` for **every one** of the five formats.
  If there is no such check, change nothing here.
- Reject `application == "dp"` with a `.tar` filename with a 400 and the message
  "folder upload is not supported for differential privacy". Running the query once
  per file would spend the privacy budget once per file. The UI does not offer
  folders in the DP flow and the enclave rejects them too; this just fails early.
- Keep `format` an allow-list of the same five values. `tar` is **not** a new
  format and must still be rejected.

## 3. Output download proxy  **(check)**

Output filenames are new:

- DICOM and image folders: `<folder>_anonymised.tar` with `application/x-tar`
- CSV, JSON and Excel folders: `<folder>_anonymised.csv`, `.json` or `.xlsx`, the
  same types as today

If the proxy allow-lists content types or extensions, add `application/x-tar` and
`.tar`. `Content-Disposition` must still be passed through and exposed
(`Access-Control-Expose-Headers`). If the proxy passes these through untouched,
there is nothing to do; say so rather than changing it.

## 4. Quotas  **(judgement call, no code implied)**

A folder is up to 300 MB in one job, the same as the largest single file today, so
per-job limits hold. If there is a per-user bytes/hour quota, check that one 300 MB
folder plus a retry fits inside it.

## 5. What does not change

The chunk `PUT`, `/upload/status`, `/upload/complete`, digest checks, spooling, the
scheduler and dispatch. The middleware never looks inside the tar, and must not: the
bytes are ciphertext it has no key for.

## 6. Tests

- `.tar` + `format: image` + 80 MB → init accepted. The same job as `x.png` at 80 MB
  → 413, as today.
- `.tar` at 300 MB + 1 byte → 413, for every format.
- Job created as `x.png`, init sent as `x.tar` → 400.
- `application: dp` + `.tar` → 400 with the DP message.
- `format: "tar"` → rejected at job creation.
- The existing single-file tests pass unchanged.
