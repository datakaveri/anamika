# Prompt for the enclave repo's Claude Code — running SKALD `nested_json` jobs

Paste everything below the line, whole, into Claude Code **in the P3DX-SE-manager repo**.
It is self-contained.

The UI side is built and the middleware route is staged (2026-10-06). The UI keeps
nested JSON **submission switched off** (`nested_suggest.submitEnabled` in
`src/environments/environments.ts`) until the work below is done. Part A is why.

---

The UI can now produce a SKALD config for **nested JSON** (objects inside objects, lists
of records). An LLM service suggests it, and the user reviews it. It arrives in the job
bundle like any other SKALD config, under application `skald`, with format `json`.
Example:

```json
{
  "data_type": "grievances",
  "grievances": {
    "nested_json": true,
    "dry_run": false,
    "input_path": "data",
    "output_path": "grievances",
    "output_directory": "output",
    "default_action": "suppress",
    "keep": ["[].current_road_details.name"],
    "suppress": ["**.phone", "**.latitude"],
    "hashing_with_salt": ["[].id", "**.complaint"],
    "qi_constraints": { "[].created": { "precision": "month" } }
  }
}
```

`nested_json: true` switches SKALD to `run_nested_json` (`src/pipeline/nested_json.rs` in
the SKALD repo, added 2026-09-07). This is a per-document redaction pass with no
k-anonymity. `input_path: "data"` is the `/app/data` mount where `fetch_data` stages the
decrypted input. The UI sets it because the LLM service's own default (`data/<dataset>`)
does not exist there.

Nothing in the manager handles this mode yet. Three things break, and the first one
leaks data.

## A. Key material would be uploaded to the consumer (must fix first)

SKALD writes the nested run's key material into `output_directory` (`/app/output`):

- `nested_json_salt.json`: the HMAC salt behind every `hashing_with_salt` value
- `nested_json_token_vault.json`: reverses every `tokenization` value
- `nested_json_symmetric_keys.json` and `nested_json_fpe_encrypt_keys.json`: decrypt
  every `encrypt` / `fpe` value

`_KNOWN_KEY_MATERIAL` in `P3DX_SDK.py` holds only `symmetric_keys.json` and
`fpe_encrypt_keys.json`. The output-upload loop uploads every other top-level file in the
output directory. So a nested run would ship the salt and the vault to the consumer's
output container, and every pseudonym in the release would become reversible.

Add all four names to `_KNOWN_KEY_MATERIAL`. Treat them exactly as the tabular key files
are treated today, wherever those go. Add a test that runs the upload selection over an
output directory containing them.

## B. The de-identified documents are not picked up

A nested run writes **one output document per input document** into a subdirectory,
`output/<output_path>/`, plus `nested_json_census.csv` beside them. Its `status.json`
names none of `_RESULT_PATH_KEYS`. It reports `outputs.mode =
"nested_json_deidentification"`, `outputs.output_directory` and `outputs.key_census`
instead.

Both upload paths only look at top-level files, so neither returns the documents:

- `_select_tabular_output` returns None, then falls back to "exactly one file".
- The blob-mode loop lists top-level files only.

When `outputs.mode` is `nested_json_deidentification`:

- Return the documents in `outputs.output_directory`. For one input file that is one
  `.json`, so return it as the result, the same as a format-matched tabular output. For
  several (a folder later), use the same archive + `_manifest.json` shape the per-file
  DICOM/image path already produces.
- Resolve `outputs.output_directory` the same defensive way `_select_tabular_output`
  resolves paths: inside the run's output dir, never trusted as given.
- `nested_json_census.csv` lists every path seen and the rule that decided it. It holds
  no values. Upload it beside the result so the requester can audit the run.
  It is not the result.

## C. Confirm the deployed SKALD image has `nested_json`

The mode landed in SKALD source on 2026-09-07. Check the running enclave build, not the
image tag: a deployment manifest can pin a digest, so a new tag changes nothing. A run of
the config above on a build without the mode is a tabular SKALD run against a config
with no `quasi_identifiers`.

## Out of scope for now

Folders of nested JSON. For a JSON folder, `lib/folder_bundle.py` combines the members
into one table before SKALD runs. That is right for flat records and wrong for nested
ones, because `nested_json` wants each document as it is. The UI does not offer the
nested flow for folders yet.

## Done when

- A nested job's output container holds the de-identified `.json` and the census, and
  none of the four key files.
- The tabular, DICOM and image runs are unchanged, and the existing tests pass.
