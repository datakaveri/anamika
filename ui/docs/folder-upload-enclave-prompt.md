# Prompt for the enclave repo's Claude Code — folder upload

Paste everything below the line, whole, into Claude Code **in the enclave repo** (the
one that owns the direct-upload manager, `resolve_dataset_ref`, and the dispatch to
`skald` / `skald_dicom` / `skald_image` / `dp`). It is self-contained and asks nothing
back. The UI side of the same contract is in this repo's `docs/folder-upload.md`.

The matching middleware change has its own prompt, `docs/folder-upload-middleware-prompt.md`.
Deploy both together.

---

The SPIDEr UI can now upload a **folder** as well as a single file. All files in a
folder share one type and one configuration, which the user built from one file of
the folder (the "sample"). Implement the enclave side as described below.

There are two modes, chosen by the member format:

- **Tabular (`csv`, `json`, `excel`) → joint.** All files together are **one
  dataset**. A common case is one patient per file, e.g. a folder of JSON files,
  each holding one patient record. k-anonymity has to hold across the whole folder,
  so the files are combined into one table, SKALD runs **once**, and one combined
  output comes back.
- **`dicom`, `image` → per file.** Each file is de-identified on its own with the
  same configuration, and the outputs come back as an archive.

## What arrives

The transport is **unchanged**. The folder arrives as a single file through the
existing path: job creation → `/upload/init` → chunk PUTs → `/upload/complete`.
Decryption, nonces, AAD, per-chunk digests and the digest root all apply to the bundle
bytes exactly as they do to any other file. Do not touch any of that.

That single file is an **uncompressed POSIX tar**:

| Field | Single file (today) | Folder (new) |
|---|---|---|
| `filename` (job and `/upload/init`) | `scan.dcm` | `<folder>.tar` |
| `format` (job) | `csv` \| `json` \| `excel` \| `dicom` \| `image` | same set: the **member** format, never `tar` |
| `application` | by format | by format (a DICOM folder is still `skald_dicom`) |
| config `dataset_name` | `scan.dcm` | `<folder>.tar` |
| config `data_type` | `scan` | `<folder>`, with dots flattened to `_` |

Archive layout, as the UI builds it:

- Only regular-file members (`typeflag '0'`). Where a `path` is longer than 100
  bytes or not ASCII, the member is preceded by a pax extended header
  (`typeflag 'x'`) carrying it. There are no directory entries, symlinks or devices.
- Member paths are relative to the folder, `/`-separated, may have subdirectories,
  and are sorted by path. mode is 0644, uid/gid 0, and mtime is from the user's file.
- Every member is of `format`. The UI has already dropped OS clutter, empty files
  and files of other types. DICOM members may have **no extension** (`IM0001`); the
  UI recognised them by the `DICM` preamble.
- Limits the UI enforces: at most 10,000 members, each member within its format's
  per-file cap, and the whole tar within the **folder cap for its format**:
  300 MB for `csv` / `json` / `excel`, 500 MB for `dicom` / `image`.
- For CSV and JSON folders the UI read the head of **every** file and configured
  the **union** of their columns. A column that only some files have is configured
  like any other. For Excel folders the columns come from the sample workbook only.

`tarfile.open(path, "r:")` reads it with no extra dependency. The UI's output has
been cross-checked against Python's `tarfile` and GNU tar.

## 1. Detect a folder bundle

A job is a folder job when **both** hold:

- `filename.lower().endswith(".tar")`
- the reassembled file has `ustar` at byte offset 257

Anything else is a single-file job, handled exactly as today. **Fail the job**
before any parser runs if the name ends `.tar` but the magic is missing, or if the
magic is there but `format` is not one of the five member formats.

## 2. Caps at `/upload/init`: the folder cap for `.tar`

For a `.tar` filename, check `total_bytes` against a **per-format folder cap**,
not against the per-file cap:

| `format` | Folder cap | Why |
|---|---|---|
| `csv`, `json`, `excel` | 300 MB | combined into one table (step 4), so it costs what a 300 MB single file costs, the existing maximum |
| `dicom`, `image` | 500 MB | per file (step 5); peak scratch ≈ tar + output tar + staged output container + one member in and out ≈ 3 × 500 MB + 2 × 300 MB, inside 2 GiB |

An image folder is legitimately far over the 25 MB per-image cap. Keep the
per-file cap as a **per-member** check (step 3).

Define these and the 10,000-member limit once, as named constants. The UI
(`direct_upload.maxFolderBytesByFormat`, `maxFolderFiles`) and the middleware
(`MAX_FOLDER_BYTES` in `routes/jobs.py`, already deployed) carry the same numbers,
and all three move together. **To raise DICOM/image to ~1 GB later:** stream the
output container instead of staging a full copy on scratch, and grow scratch to
4 GiB. Past 1 GiB, the chunk limit (16 × 64 MB) has to rise too.

## 3. Validate the archive before running anything

Walk the members once with `tarfile` before any pipeline starts. **Fail the whole
job** on any of the following; none of them can come from the UI:

- a member that is not a regular file: symlink, hardlink, directory, device, FIFO,
  sparse file, or a GNU long-name type
- a path that is absolute, contains `..` or a NUL, or resolves outside the root
- a duplicate path
- more than 10,000 members, a member over its per-file cap, member sizes that sum
  past the format's folder cap, or an empty archive

Run the existing **content sniff against `format` on every member**, not just the
first: `DICM` at offset 128, image magic, `PK\x03\x04` or `\xD0\xCF\x11\xE0` for
Excel, JSON that parses, CSV that decodes as text.

Never call a bare `extractall`. If anything is extracted to disk, use
`filter="data"`. Better still, read each member with `extractfile` (steps 4 and 5).

## 4. Tabular folders: combine, then run SKALD once

For `csv`, `json` and `excel`:

1. **Load every member with the existing single-file loader** for that format, so
   CSV parsing, JSON flattening of nested fields and the Excel sheet join on
   `join_keys` behave exactly as they do for one file.
   - **JSON, one extra rule:** in a folder, a member whose top level is an
     **object** is **one record**, even when some of its fields are arrays (a
     patient with a `visits` list is one patient, not a wrapper around visits). A
     member whose top level is an array is a list of records, as today. The UI
     previews with this same rule; the two must agree.
2. **Concatenate** into one table over the union of columns. A record without a
   column gets an empty value.
   - Check SKALD's handling of empty values in a **quasi-identifier** column. If
     there is none, do not invent one: fail the job with a clear message and flag
     it to Kailash.
   - Coerce each column to its configured type. If a value can't be coerced, fail
     the job and name the member.
3. **Every column in the data must be in the config.** If the combined table has a
   column the config never mentions, fail the job and list those columns. The UI
   configured the union, so this means the folder changed after selection, or an
   Excel workbook differs from the sample. A column with no technique must never
   pass through by accident.
4. **Any member that cannot be loaded fails the whole job.** Dropping one file
   quietly changes the dataset that k is computed over, and with one patient per
   file it means a patient silently disappears from the release.
5. **Run SKALD once** on the combined table, with the config unchanged. The
   settings live under the `data_type` key (`<folder>`); do not re-derive
   `data_type` from member names.
6. **Shuffle the output rows** with a cryptographically random permutation
   (`secrets.SystemRandom().shuffle`) before writing. Input order follows the
   sorted file paths, so unshuffled rows would map straight back to file names.
   Do not add a source-file column, not even temporarily as a SKALD input.

Running once is also what makes salts and keys **consistent across files**: one run
means one `hashing_with_salt` salt and one encryption key for the whole folder, so
equal values hash and encrypt identically wherever they came from. Nothing extra is
needed for tabular folders.

Memory: a 300 MB folder combined is the same load as a 300 MB single CSV, which is
already the supported maximum. Release the reassembled tar once every member has been
loaded.

**Output:** one file in the member format, `<folder>_anonymised.csv`,
`<folder>_anonymised.json` (an array of records) or `<folder>_anonymised.xlsx` (one
sheet), with the usual content types, through the existing output container. There
are **no per-file outputs and no file names anywhere in the output.** With one
patient per file, per-file outputs would re-link each anonymised record to its
patient's file name.

**Not now, but plan for it:** some tabular folders are several separate datasets,
each file holding many patients. Those will need k-anonymity, salts and keys **per
file** instead. Do not build a switch for it now; there is no config field for it
yet. Structure the code so a tabular folder could later be sent through the
per-file path in step 5 (with a per-file salt and key) without rewriting step 4.

## 5. DICOM and image folders: per file, streaming

For `dicom` and `image`, process members one at a time. Scratch is tmpfs (2 GiB of
RAM), so do not unpack everything and then write a whole output tree next to it:

```python
with tarfile.open(scratch, "r:") as src, tarfile.open(out_path, "w:") as dst:
    for member in src:                                   # validated in step 3
        with src.extractfile(member) as fh:
            tmp_in = write_temp(fh, member.name)         # one member on scratch at a time
        try:
            tmp_out = run_one(tmp_in, config, member.name)    # existing single-file path
            dst.add(tmp_out, arcname=output_name(member.name))
            results.append(ok(member.name, stats))
        except Exception as e:
            results.append(failed(member.name, e))        # never emit the raw input
        finally:
            remove(tmp_in); remove(tmp_out)
manager.release(upload_id)                                # after the loop, not before
```

Pass the config unchanged (same `data_type` rule as above).
`fail_on_unparsable: true` now means "fail that member", not "fail the job". A failed
member is **left out of the output, never copied through raw**, and listed in the
manifest. The job succeeds if at least one member succeeded.

**Keeping salts, UID policy and date shifts consistent across files is out of
scope here.** It needs changes in the DICOM and image applications themselves, and
Kailash will take that on separately. Do not try it here. Do add a test that
records the current behaviour, i.e. whether two members with the same `PatientID`
come out with the same hashed value, so that the gap is known rather than assumed.

**Output:** `<folder>_anonymised.tar` (`application/x-tar`). Members sit at the same
relative paths, with their usual single-file output names, plus a root
`_manifest.json`. Note that the paths are the user's own and are **not
de-identified**. Say so in the manifest.

```jsonc
{
  "mode": "per_file",
  "application": "skald_dicom",
  "format": "dicom",
  "paths_deidentified": false,
  "files_total": 3, "files_succeeded": 2, "files_failed": 1,
  "files": [
    { "path": "s1/IM0001", "status": "ok", "output": "s1/IM0001.dcm" },
    { "path": "s1/IM0002", "status": "ok", "output": "s1/IM0002.dcm" },
    { "path": "s1/IM0003", "status": "failed", "error": "unparsable DICOM" }
  ]
}
```

Keep `error` strings free of member contents. They leave the enclave.

## 6. Reject DP folders

For `application: "dp"` with a folder bundle, **fail the job at dispatch** with
"folder upload is not supported for differential privacy yet". The UI hides the
folder option in the DP flow; this is the enforcing check. (Once step 4 exists, a
DP query over the combined table would spend ε once, so this may be lifted later.
That is Kailash's decision.)

## 7. `status.json`

Keep `outputs.direct` exactly as for single files (`outputBlobUrl`, `filename`,
`bytes`, `expires_at`, and `rows_out` / `rows_suppressed` / `k` for SKALD, now
counted over the whole folder). Add:

```jsonc
"outputs": {
  "direct": { "...": "unchanged" },
  "folder": {
    "mode": "joint",                    // or "per_file"
    "files_total": 250,
    "records_in": 250,                  // joint only
    "files_succeeded": 250, "files_failed": 0   // per_file only
  }
}
```

The UI previews a joint output like any single CSV or JSON output, and does not read
`outputs.folder` yet.

## 8. Tests to add

- **Joint, one patient per JSON file:** 20 single-object files, some with an extra
  optional field and some with an array field, and k = 5. The output is one JSON
  array of 20 records or fewer; k = 5 holds over the whole output; there are no
  file names and no source column; and the row order differs from the input order.
- **Joint CSV** over three files that together reach k where no single file does.
  It succeeds and suppresses less than per-file processing would.
- **The same value in two files hashes the same** under `hashing_with_salt` in a
  joint run.
- **Joint failures:** a column missing from the config fails and lists it; an
  unreadable member fails the whole job and names it.
- **Excel folder:** two workbooks with `join_keys`. Each is joined, then the results
  are concatenated.
- **Per-file DICOM:** the output tar mirrors the input paths and includes
  `_manifest.json`. One unparsable member among valid ones is absent from the
  output, marked `failed`, and its raw bytes appear nowhere.
- **Validation** (step 3): symlink, `../x`, absolute path, duplicate path, device
  member, a member over its cap, a sum over the folder cap, 10,001 members, and a `.csv`
  member that is really a zip each fail the job. A `.tar` without magic fails, and
  `format: "tar"` fails.
- `application: "dp"` with a bundle fails with the DP message.
- **Scratch:** peak use, measured for a 300 MB tabular bundle and a 500 MB DICOM
  bundle, stays under 2 GiB. The 500 MB figure is an estimate; if the measurement
  disagrees, lower the cap in all three places rather than hoping.
- Single-file jobs are byte-for-byte unaffected.
