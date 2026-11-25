# Prompt for the enclave repo's Claude Code — return output in the input's format

Paste everything below the line, whole, into Claude Code **in the P3DX-SE-manager repo**.
It is self-contained.

The UI side is done. The output page previews CSV, JSON (as a table or as JSON) and Excel
(every sheet, compared with the same input sheet). It also warns when the returned file's
format differs from the uploaded one. What is left is making the enclave return the right
file.

---

**Requirement: a run returns its result in the format of the file that was uploaded.**
CSV in, CSV out. JSON in, JSON out. Excel in, Excel out. Nested JSON in, the same nested
JSON structure out. DICOM and images already do this. Folders return a `.tar` of
per-file results, and that stays as it is.

The middleware's job table shows where this does not hold. Three things break it.

## 1. Free-text anonymisation turns JSON and Excel into CSV

Two direct-upload runs of the same file (`gemini-code-1790581825393.json`) on 2026-09-28:

```
07:51  a25f9d7c…  json in  ->  gemini-code-1790581825393_anonymised.json
09:01  3dbbfddd…  json in  ->  gemini-code-1790581825393_anonymised.csv
```

The likely cause, from `P3DX_SDK.py`, is the free-text step. When
`free_text_anonymization.enabled` is set, `skald-fta` writes the input as
`output/sanitized_input.csv` (`staged_input_path`), and SKALD then runs on that CSV. SKALD
format-matches against the file it was given, so `format_matched_output_path` names a CSV,
and `select_direct_output` correctly returns what SKALD named.

Before changing anything, confirm it from tee-2's logs for job `3dbbfddd…`: a `skald-fta`
stage should appear. If that was not the cause, find what was. The requirement stays the
same either way.

Required: when free-text anonymisation runs on a JSON or Excel upload, return the result
in that original format. Options, in order of preference:

- **Have SKALD format-match against the original upload, not the staged CSV.** Pass it the
  original file's path or format. SKALD already has the JSON and XLSX writers, so this
  keeps one code path for format matching.
- **Have skald-fta stage its sanitised copy in the original format.** This only works if
  skald-fta can write JSON and XLSX.
- **As a last resort, convert SKALD's CSV back in the manager.** Be careful: it loses JSON
  types (numbers would come back as strings), and for a multi-sheet workbook it can only
  rebuild what SKALD's merged table holds.

Whichever you choose, the staged `sanitized_input.csv` must stay excluded from the upload,
as it is today. It has not been through k-anonymisation.

Add a test: a JSON upload with free-text enabled returns a `.json` result, and an `.xlsx`
upload returns an `.xlsx`.

## 2. Blob mode reports the log as the job's output

In blob mode the job's `output_url` is the first file the upload loop happens to reach, in
directory order. For CSV and JSON jobs that has been `pipeline.log.enc`:

```
healthcare_standard.csv   -> output_url …/output-data/pipeline.log.enc
healthcare_records.json   -> output_url …/output-data/pipeline.log.enc
```

The anonymised file is in the container next to it, but the job points at the log.

Required: in the blob-mode tabular upload (the loop that sets `primary_blob_url` in
`P3DX_SDK.py`), report the anonymised result as the primary URL. Pick it with the same
`_select_tabular_output` / `select_direct_output` logic direct upload uses, so both modes
agree on what "the result" is. The other files can still be uploaded beside it.

## 3. Nested JSON returns key material instead of the documents

This is covered in full in the separate nested JSON prompt (`nested-json-enclave-prompt.md`
in the UI repo, ask for it if you don't have it). In short: a `nested_json` run writes the
de-identified documents to `output/<output_path>/`, in the same nested structure as the
input. That is the correct output and it is never returned. The manager returns a
top-level file instead. Today's run (job `4ebee034…`, 37 bytes) returned
`nested_json_salt.json` labelled as `…_anonymised.json`. Return the documents, and add all
four `nested_json_*` key files to `_KNOWN_KEY_MATERIAL`.

## Done when

- **CSV upload:** returns `.csv`.
- **JSON upload:** returns `.json`, with free-text anonymisation on and off.
- **Excel upload:** returns `.xlsx`, with free-text anonymisation on and off.
- **Nested JSON upload:** returns the de-identified `.json` documents and none of the key
  files.
- **Blob mode:** the job's `output_url` names the anonymised file, not the log.
- **Existing behaviour:** DICOM, image and folder runs are unchanged, and the existing
  tests pass.
