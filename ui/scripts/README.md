# Anamika batch anonymisation

`anamika_batch.py` runs every CSV in a folder through Anamika, one file at a time, the way the web UI does it:

1. Privacy Assistant scan and suggest
2. The config the UI's "use generated config" option would submit
3. Middleware attestation
4. Encrypted chunked upload, then waiting for the job
5. Decrypting the output locally

Nothing is uploaded until you approve the config for that file.

## Run

```bash
pip install requests cryptography PyJWT      # already present on most setups
export ANAMIKA_TOKEN='<access token copied from an Anamika tab>'

python3 scripts/anamika_batch.py --dry-run   # generate, review and save configs only
python3 scripts/anamika_batch.py             # full run
```

By default the script reads `~/Downloads/Grievance_Unique_Files/*.csv` and writes to two folders:

| File | Contents |
|---|---|
| `~/Downloads/grievance_configs/<name>.json` | The approved config, in the same format as the UI's config download |
| `~/Downloads/grievance_configs/_review/<name>.review.json` | What the assistant returned for a non-interactive dry run, and any open decisions |
| `~/Downloads/Anonymised_Grievance_Files/<name>_anonymised.csv` | The decrypted output |

Input files are only read, never changed.

| Flag | Effect |
|---|---|
| `--dry-run` | Steps 1–6 only: no attestation, no job, no upload. |
| `--force` | Reprocess a file even if its `_anonymised.csv` already exists. Without it, those files are skipped. |
| `--use-saved-configs` | Reuse `<name>.json` from an earlier dry run without asking. Its config is still shown for approval. |
| `--require-code-identity` | Stop instead of warning when the launch measurement is unpublished (see below). |
| `--poll-timeout N` | Stop waiting for a job after N seconds. The default, 0, waits indefinitely, because a cold enclave start can take a while. |
| `--only a.csv b.csv` | Process only these files. |
| `--input` / `--output` / `--configs` / `--middleware` | Override the defaults. |
| `--non-interactive` | No prompts. A dry run takes every identifier candidate and records open decisions in `_review/`. A real run uploads only files listed in `--approvals`. |
| `--approvals FILE` | Lines of `<name.csv> <sha256 of the saved config>`. A file is uploaded only when its saved config still hashes to the approved value. |
| `--token-file FILE` | Read the access token from a file kept fresh by `anamika_token_keeper.py`, instead of `ANAMIKA_TOKEN`. |

## What happens per file

1. **Pre-check.** The script parses the first 1 MB and the first 10 rows, as the UI's upload preview does. A file with no header or no data rows is skipped with a message and never reaches the privacy service.
2. **Phase 1.** `POST /privacy/scan` with the same head sample the UI sends: `privacy_scan` caps of at most 10 rows and at most 2 MiB, with a 256 KiB probe. If the scan comes back completely empty, the script says so rather than treating it as "nothing sensitive".
3. **Confirm identifiers.** Press Enter to accept every individual candidate. You can also give numbers or column names, or `none`.
4. **Phase 2.** `POST /privacy/suggest`.
5. **Config.** The script runs the UI's own path: `handleApplyPhase2` → review-panel defaults → `Summary`. Wherever the UI's Run button would be blocked, the script asks you instead:
   - SKALD needs `k` and the suppression limit. The assistant never supplies them, because `dataset_context` never arrives.
   - A masked column needs character positions.

   You then **[a]pprove**, **[e]dit** (opens `$EDITOR`) or **[s]kip** the file.
6. **Save.** The approved config is written to `<name>.json`.
7. **Run.**
   - Verify attestation: the MAA signature against the pinned issuer, genuine, compliant and non-debuggable SEV-SNP hardware, and the key cross-check.
   - `POST /jobs` with freshly generated keys.
   - Encrypted chunk upload, then poll `/jobs/{id}`.
   - Download through `/enclave/output/download` and decrypt with the output key, which exists only in this process's memory.

At the end a table lists each file with its row count, config, job id, status and output path.

## Tokens

SSO tokens last about 5 minutes, and a running script can't see a new `export`. When the token is about to run out, the script **pauses and asks you to paste a fresh one**. Input is hidden, and the token stays in memory only; it is never written to disk or logs. The pause happens:
- before each file and each request, if fewer than 60 s are left
- before an upload, using the UI's margin: `min(45, 8 + size/250000)` seconds

A replacement token must belong to the same user, because jobs are owner-scoped.

**Don't give up at the prompt once a job has been created.** The output key exists only in this process. If you quit, that job's output can never be decrypted.

## Differences from the UI, and UI behaviour it copies

- **Code identity isn't verified yet.** `/enclave/referencevalues` answers 404 "Not published", so attestation proves genuine SEV-SNP hardware but not which code is running. The UI proceeds in this state, and so does the script, with a warning. Use `--require-code-identity` to refuse.
- **No resume across runs.** The UI resumes an interrupted upload from IndexedDB, where it keeps the keys as objects that can't be read back out. The script won't write keys to disk, so a crashed run loses that job; rerunning starts a new one. Per-chunk retries are the same as the UI's: 3 attempts, 1 s and 2 s backoff, and an immediate stop on HTTP 413.
- **Copied UI quirks.** These show up in the config you approve, so edit them there if you need to:
  - The LLM's categorical/numerical split is replaced by the UI's own type detection on the first 10 rows.
  - Tokenization always uses prefix `TK-` with 8 digits.
  - Numeric-looking strings, including column names, become numbers.
  - No categorical hierarchies are built, because in the UI that takes a click.
- **Status source.** Polling uses `/jobs/{id}`, not `/enclave/status`, which the source warns can describe someone else's run.

## Tests

```bash
python3 -m unittest discover -s scripts/tests -v
```

The tests run the UI's own TypeScript under `bun` (`tests/ts_vectors.ts`) and require identical results from the Python port for:
- nonces, AAD, GCM ciphertext, the digest root, Fernet (both directions), RSA-OAEP and key extraction
- number conversion and serialisation, and `deepMerge` key order
- scan sampling, preview parsing and column types, on synthetic edge-case CSVs plus the real grievance files when `~/Downloads/Grievance_Unique_Files` exists

They also check that the Summary port reproduces a config exported from the UI byte for byte (`tests/fixtures/golden_userhistory_config.json`).
