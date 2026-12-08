# Folder upload — what the enclave receives

The Data step's local-machine card accepts a folder as well as a file. Every file
in the folder is run with **one** configuration, built in the UI from one file
of the folder (the "sample"). Files are assumed to be the same type and shape.

## Transport: unchanged

The folder is sent as a single **uncompressed tar**, through exactly the same
job → `/upload/init` → chunk PUTs → `/upload/complete` path as a single file.
Chunking, AES-GCM, AAD, digests and the chunk-digest root all apply to the tar
bytes as if it were any other file. Nothing new in the middleware.

Why tar rather than zip: the browser builds the tar lazily from the picked file
handles plus 512-byte headers, so it reads nothing up front and keeps the
2 × chunkSize memory bound. A zip needs a CRC-32 of every file in its headers,
which means reading the whole folder once before the upload starts.

## How to tell it is a folder

| Field | Single file | Folder |
|---|---|---|
| `filename` (job + `/upload/init`) | `scan.dcm` | `<folder>.tar` |
| `format` (job) | member format | member format — `csv`, `json`, `excel`, `dicom` or `image`, never `tar` |
| `application` | by format | by format (a DICOM folder still goes to `skald-dicom`) |
| config `dataset_name` | `scan.dcm` | `<folder>.tar` |
| config `data_type` | `scan` | `<folder>` with dots flattened to `_` |

So the check is `filename.endswith(".tar")` (confirm with the `ustar` magic at
offset 257 if you want to be strict), and `format` says what is inside.

## Archive contents

- POSIX pax tar, readable with `tarfile.open(path, "r:")`. Extract with
  `filter="data"`.
- Regular files only (`type 0`), no directory entries. Paths are relative to the
  folder, `/`-separated, and may contain subdirectories (`sub/IM0002`).
- Paths that are longer than 100 bytes or not ASCII come in a pax `path` record;
  `tarfile` handles this without any extra code.
- Sorted by path. mode 0644, uid/gid 0, mtime taken from the user's file.
- Every member is of `format`. The UI has already dropped OS clutter
  (`.DS_Store`, `__MACOSX/`, dotfiles, `Thumbs.db`), empty files and files of
  other types. DICOM is recognised by its `DICM` preamble, so members may have
  **no extension** (`IM0001`, `1.2.840…`).
- Limits enforced in the UI: each member stays within the per-file cap, the
  whole tar within the folder cap for its format (`maxFolderBytesByFormat`:
  500 MB for CSV/JSON/Excel, 1 GiB for DICOM/image, raised 2026-10-01), and
  there are at most 10,000 members. The middleware enforces the same folder caps
  at `/upload/init`; the enclave must too.
- **Cloud folders** (blob mode, input URL ending in `/`) use the same caps and the
  same two pipelines: see [blob-folder-enclave-prompt.md](blob-folder-enclave-prompt.md).

## Not for DP

The UI does not offer folders in the Differential Privacy flow, and the enclave
should reject `application: dp` with a `.tar`: a query per file spends ε per
file, so over files that share individuals the release is n·ε.

## Two modes

- **CSV, JSON, Excel: joint.** The files are one dataset. The enclave combines them
  and runs SKALD once, so k-anonymity holds across the folder (one patient per file
  works) and salts and keys are consistent across files. The UI configures the
  union of columns over every file (CSV/JSON; Excel uses the sample). In a folder,
  a JSON file whose top level is an object is one record. The output is one
  shuffled file with no file names in it. *Later:* folders where each file is a
  separate multi-patient dataset will need per-file k and per-file salts and keys.
  That mode is deferred, and there is no config field for it yet.
- **DICOM, image: per file.** Each file is de-identified separately and the results
  come back as `<folder>_anonymised.tar` with a `_manifest.json`. Salt, UID and
  date-shift consistency across files is deferred, because it needs application
  changes.

## Output

Full enclave spec: [folder-upload-enclave-prompt.md](folder-upload-enclave-prompt.md).
Middleware: [folder-upload-middleware-prompt.md](folder-upload-middleware-prompt.md).
The UI routes folder runs to the generic download view. It previews a joint
CSV/JSON output as usual and skips the preview for a `.tar`. It does not read
`outputs.folder` yet.
