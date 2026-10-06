# Prompt for the enclave repo's Claude Code — cloud folders and larger folder caps

Paste everything below the line, whole, into Claude Code **in the P3DX-SE-manager repo**
(branch `fleet/multi-tee`, the one with `lib/folder_bundle.py`). It builds on the folder
upload work that is already done, and is self-contained otherwise.

The middleware side is **already deployed** (2026-10-01). Nothing here needs a middleware
change.

---

Folder upload (a `<folder>.tar` arriving through direct upload) is implemented. This adds
two things on top of it:

- **A. Cloud folders.** In blob mode, the input URL can now name a **folder** in Azure
  Blob Storage instead of one blob. Every encrypted file under it is run with the job's
  one configuration, the same way the members of an uploaded tar are.
- **B. Larger folder caps.** DICOM and image folders go up to **1 GiB**, and CSV, JSON
  and Excel folders to **500 MB**, in both ingest modes. Step B.2 is the memory work the
  1 GiB cap depends on.

Reuse what exists. The two folder pipelines already built are the **joint tabular path**
(load every member, combine, run SKALD once, write one shuffled output with no file
names) and the **per-file DICOM/image path** (one member at a time, archive of outputs
plus `_manifest.json`). They don't change. Part A only gives them a second source of
members.

## A. Cloud (blob) folders

### A.1 What arrives

A blob-mode job is unchanged on the wire: the bundle carries the Fernet-encrypted config
and the encrypted URLs `{blobUrl, keyVaultUrl, outputContainerUrl}`. `filename` and
`format` are **not** in a blob-mode bundle, so do not look for them.

**The signal is the input URL itself.** If the path part of the decrypted `blobUrl` (the
part before any `?`) ends in `/`, the input is a folder: a blob prefix.

```
https://<account>.blob.core.windows.net/<container>/<prefix>/                     folder
https://<account>.blob.core.windows.net/<container>/<prefix>/?sv=…&sr=c&sp=rl&sig=…  folder, with a SAS
https://<account>.blob.core.windows.net/<container>/patients.csv.enc               single blob, as today
```

The UI only lets a user enter a folder URL with a trailing `/` and at least one folder
segment below the container, and checks any SAS for list permission. Check it again
here anyway.

The other two URLs mean exactly what they do today. `keyVaultUrl` is the key every file
in the folder is encrypted with; `outputContainerUrl` is where the result goes.

(FYI: the middleware sees the job's filename, which for a cloud folder is `<folder>/`,
and it already refuses `application: dp` with one. You don't receive that filename.)

### A.2 List once, before reading anything

1. **List** every blob under the prefix with a flat (recursive) listing, so
   subfolders are included. Use the same credential path as today's single-blob
   download: the enclave's identity, or the SAS when the URL carries one. A SAS needs
   list permission (`sp` with `l`, and `sr=c`/`sr=d` or an account SAS with `c` in
   `srt`). If listing is refused, fail the job with that reason; don't report it as an
   empty folder.
2. **Freeze the list** at job start: name, size and **ETag** of each blob. Blobs added
   later are not part of the job. Download each blob conditionally on its ETag
   (`If-Match`). A blob that changed or vanished mid-run fails the job in joint mode,
   and fails that member in per-file mode.
3. **Member names** are the path relative to the prefix, with one trailing `.enc`
   removed (`2025/IM0001.dcm.enc` → `2025/IM0001.dcm`). Detect format from that name.
4. **Leave out**, as the UI does for an uploaded folder: zero-size blobs, directory
   marker blobs (names ending `/`, or `hdi_isfolder` metadata on ADLS accounts), and OS
   clutter (`.DS_Store`, `__MACOSX/`, dotfiles, `Thumbs.db`, `desktop.ini`).
5. **Check the limits from the listing, before downloading a byte:**
   - at most 10,000 members
   - each member within its format's existing per-file cap
   - the summed sizes within the folder cap for that format (part B)
   - not empty

   Blob sizes are ciphertext sizes. That is close enough to plaintext for a cap check;
   re-check the real sizes after decryption.

### A.3 Format, without a `format` field

Blob mode never sends `format`, so derive it:

- The **application** limits what's allowed: `skald` takes `csv`/`json`/`excel`,
  `skald_dicom` takes `dicom`, `skald_image` takes `image`.
- Detect each member's format from its name (after the `.enc` is stripped). For names
  with no recognised extension (`IM0001`, `1.2.840…`), decrypt and check for `DICM` at
  offset 128. Scanners often export DICOM without extensions.
- **Every member must have the same format.** On a mix, fail the job with the counts
  ("12 csv, 3 json"), the same way the UI refuses a mixed local folder.
- After decrypting each member, run the existing content sniff for that format.
  Extensions come from users.

### A.4 Decrypt per blob, then the existing pipelines

Each blob is encrypted **exactly like today's single blob input**, with the key from
`keyVaultUrl`. Decrypt each one on its own.

- **Tabular (`skald`): the joint path, unchanged.** Download → decrypt → load one member
  at a time into the combined table, and drop the raw bytes as soon as it's loaded. JSON
  rule as for uploads: a member whose top level is an object is **one record**. The UI
  reads the sample the same way. Every column in the data must be in the config. For
  cloud folders the UI could only read the one sample file, so this check matters more
  here, not less: fail the job and list the missing columns.
- **DICOM/image: the per-file path.** Download → decrypt → de-identify → write to the
  output → delete, **one member at a time**. Nothing from the folder is held on scratch
  except the member in flight. That is what lets a cloud folder be as large as the cap
  allows, without a reassembled tar.
- **DP (`dp`) with a folder URL:** fail the job at dispatch ("folder input is not
  supported for differential privacy"). The middleware already refuses these at
  creation; this is the backstop.

### A.5 Output

Same products as an uploaded folder, written where a blob-mode run writes today:

- **Tabular:** one combined, shuffled file in the member format, written and reported
  **exactly as a single-file blob run's output is** (same location and naming in the
  output container, same encryption under the per-run output key, same `status.json`
  keys). The UI shows it in its normal tabular output view, so it must look like any
  other tabular blob result.
- **DICOM/image:** `<folder>_anonymised.tar` with `_manifest.json` (mode `per_file`,
  per-member status, `paths_deidentified: false`), in the existing encrypted output
  container format under the per-run output key. Report it under **`outputs.direct`**
  (`outputBlobUrl`, `filename`, `bytes`, `expires_at`), as a direct-upload folder run
  does, and add `outputs.folder` (`mode`, `files_total`, `files_succeeded`,
  `files_failed`). The UI routes any folder run with `outputs.folder` to its download
  view and fetches from `outputs.direct.outputBlobUrl`, so for DICOM/image folders both
  keys are required, not optional.

## B. Larger folder caps

### B.1 The caps (both ingest modes)

| Member format | Folder cap | Per-file cap (unchanged) |
|---|---|---|
| `dicom`, `image` | **1 GiB** (1024 MiB) | 300 MB / 25 MB |
| `csv`, `json`, `excel` | **500 MB** | 300 MB / 300 MB / 25 MB |

Change the named constants the folder-upload work introduced. Enforce them in two
places: at `/upload/init` for a `.tar` (as now), and from the listing (A.2) for a
cloud folder. The UI (`direct_upload.maxFolderBytesByFormat`) and the middleware
(`MAX_FOLDER_BYTES` in `routes/jobs.py`) already carry these numbers.

1 GiB is also the transport ceiling for uploads: 16 chunks × 64 MiB. Don't raise the
chunk count; the middleware caps it at 16 too.

### B.2 What 1 GiB DICOM/image needs from the enclave  **(required before 1 GiB works)**

Scratch is tmpfs: RAM, 2 GiB today, out of 8 GiB on DC2as_v5. If the per-file path
stages its output, i.e. builds the output tar on scratch and then encrypts a full copy
for upload, it needs about 3 × the folder plus one member in and out. That's ~3.6 GiB
at 1 GiB, which does not fit.

1. **Stream the output container.** Write each member's de-identified output into a
   tar stream → the existing chunked encryptor → staged block upload to the output blob
   (put block per encrypted chunk, then put block list). Neither the output tar nor its
   ciphertext should ever be whole on scratch. Keep the container format exactly as it
   is (`SPIDROU1`, header, framed chunks), so the UI's decrypt path doesn't change.
   This applies to both ingest modes.
2. **Grow scratch to 3 GiB.** A 1 GiB uploaded tar is still reassembled on scratch,
   plus one member in and out (up to 2 × 300 MB for DICOM), plus headroom. Cloud folders
   don't hold the tar, so they peak much lower.
3. **Release as you go.** Delete each member's temp input and output the moment it's
   in the output stream, and release the reassembled tar after the last member.

### B.3 What 500 MB tabular needs

A joint table is held by pandas at ~8–10× its on-disk size, so 500 MB is ~4–5 GB of
the 8 GiB machine. That's workable for one job per TEE, but tight:

- Drop each member's raw bytes right after it's parsed. For an upload, release the
  reassembled tar once every member is loaded, not at the end of the run.
- **Measure peak RSS on a real 500 MB run.** If it goes past ~6.5 GB, tell Kailash. The
  answer is a lower cap in all three places, or a larger VM (DC4as_v5, 16 GiB), not
  running out of memory in production.

## C. Tests to add

- **Cloud folder (DICOM):** a prefix with three `.dcm.enc` blobs, one in a subfolder,
  one extension-less → one `_anonymised.tar` with mirrored paths and a manifest, reported
  under `outputs.direct` and `outputs.folder`.
- **Cloud folder (CSV):** two `.csv.enc` blobs → one combined output, reported like a
  single-file blob run. The same patient JSON split one-per-file → one record per blob.
- **Listing rules:** directory marker and zero-size blobs ignored; a mixed-format prefix
  fails with counts; a format the application can't take (a `.png.enc` under
  `skald_dicom`) fails.
- **Limits from the listing:** 10,001 blobs, a member over its per-file cap, and sizes
  summing past the folder cap each fail **before any download**. Assert no GET was made.
- **ETag:** a blob changed between listing and download fails the job (joint) or that
  member (per-file).
- **SAS without list permission:** a clear failure, not "empty folder".
- **DP with a folder URL:** fails with the DP message.
- **Caps:** a 1 GiB DICOM tar is accepted at `/upload/init` and 1 GiB + 1 is refused; a
  500 MB CSV tar is accepted and 500 MB + 1 is refused.
- **Streaming:** for a 1 GiB DICOM folder in each ingest mode, measured peak scratch
  stays under 3 GiB, and the output decrypts with the existing UI download path.
  Measure it, don't estimate.
- **Single-blob and single-file jobs are byte-for-byte unaffected.**
