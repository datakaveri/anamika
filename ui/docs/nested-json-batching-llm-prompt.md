# Prompt for the LLM service's Claude Code — nested JSON suggestions over 40 fields

Paste everything below the line, whole, into Claude Code **in P3DX-LLM-Service on AnonAgent**.
It builds on the uncommitted `/suggest-config/nested` work in `app.py`,
`services/nested_config.py` and `services/nested_paths.py`.

The UI and middleware sides are being built against the contract in section 3. Until this
ships, they fall back to today's synchronous behaviour.

> **Hold this until the GPU is back (found 2026-10-07).** AnonAgent is a
> `Standard_NC24ads_A100_v4`, but Ollama has been running qwen3:8b on **CPU** since
> 2026-09-23. That day an automatic update installed kernel `7.0.0-1014-azure`, and the
> NVIDIA module is only installed for 6.17 (`linux-modules-nvidia-595-open-7.0.0-1014-azure`
> is available but missing). The "~14 tok/s, 26 paths in 170 s" figure behind
> `MAX_NESTED_PATHS = 40` was measured in that state. Restore the GPU and time a 90-path
> run. If it fits comfortably inside the timeouts, raising `MAX_NESTED_PATHS` may be all
> that is needed. Batching would then matter only if one long answer proves unreliable,
> such as skipped review rows or malformed JSON.

---

`/suggest-config/nested` refuses an inventory over `MAX_NESTED_PATHS` (40). The first real
dataset sent to it has 90 paths: the HARSAC MHARI SADAK complaints export, 947 records.
Every record carries every path, so a smaller sample does not help. 12 of the paths are
always empty, which still leaves 78. The cap is right for **one model call** on this CPU
box, so keep it as the per-call limit. Add batching on top of it.

## 1. Batching

When the inventory has more than `MAX_NESTED_PATHS` paths and no more than a new
`MAX_NESTED_TOTAL_PATHS` (default 200):

1. **Split by subtree.** Group paths by their first segment after `[]`, for example
   `district_details`, `citizen_documents_details[]`, or the top-level scalars as one
   group. First-fit pack the groups into batches of at most `MAX_NESTED_PATHS`. Split a
   group bigger than that by its next segment. Keeping each subtree in one batch keeps
   `citizen_details.name` and `current_road_details.name` decided with their siblings
   in view.
2. **Make one model call per batch**, using the existing prompt and only that batch's
   inventory rows. Add one line to the user message: these are N of M fields, and the
   rest are configured separately.
3. **Flatten each batch to exact paths before merging.** Run `sanitise_section` on the
   batch's config. Then, for each path in **that batch**, take
   `resolve(path, rules_from_section(batch_section))`. Write the path into the merged
   section under the winning action, with its params, using the same entry shape
   `sanitise_section` emits for that action, keyed by the exact path. Leave a path that
   resolves to the default out, so the merged `default_action: "suppress"` still covers it.
   - This step is the important one. Merging the batches' glob lists as they are would let
     `**.name: suppress` from one batch override another batch's decision, and nobody
     would have reviewed that. Exact paths keep each batch's decision as made, and keep
     default-deny for keys the data grows later.
4. **Re-run the existing `free_text` → `suppress` downgrade on the merged section.** Then
   run `review(merged, full_inventory, union_of_batch_model_reviews)`. Flags are the
   union of the batches' model flags plus whatever `review` adds.
   - The response shape does not change: `{config, review, flags, warnings, inventory}`.
   - Add `"batches": N` to the response.
   - Prefix each batch's warnings with its batch number.
5. **Fail as a whole.** If any batch's model call fails, the job fails with that batch's
   `RuntimeError` text. Never return a partial config. A missing batch would leave its
   fields on the default, and the result would look complete.

A single batch (40 paths or fewer) must give the same result as today.

## 2. Asynchronous jobs

Three batches take about 9–10 minutes. No single request can wait that long, because each
hop has a limit: gunicorn here (300 s), the middleware (310 s), Caddy (600 s) and the
browser.

- `POST /suggest-config/nested` with the form field `async=1` validates exactly as today:
  it reads the files, builds the inventory and checks the limits, and answers 400 the same
  way.
  - On success it answers **202** with
    `{"job_id": "<uuid4>", "batches": N, "status": "queued"}` and runs the work in the
    background.
  - Without `async=1`, behaviour is unchanged. That covers 40 paths or fewer synchronously.
    Over 40 without `async` should keep answering 400, with a description that says to
    use `async`.
- `GET /suggest-config/nested/jobs/<job_id>` answers
  `{"job_id", "status": "queued"|"running"|"succeeded"|"failed", "batches", "batches_done",
  "created_at", "updated_at"}`.
  - When the job has succeeded, it adds `"result": {…the normal 200 body…}`.
  - When it has failed, it adds `"error": {"title", "description"}`, with a description
    written for the end user as today.
  - An unknown id answers 404 `{title, description}`.
- **Job state must be shared across workers.** The service runs gunicorn with 8 sync
  workers, so a poll usually reaches a different worker from the one that accepted the
  job, and an in-memory dict would answer 404. Keep jobs in sqlite or JSON files under a
  directory (for example `NESTED_JOB_DIR`), written atomically.
- **Run one job at a time.** The model runs one request at a time on this CPU anyway. Use a
  file lock so concurrent jobs queue, and report `queued` while waiting.
- **A worker can die.** It gets recycled, or the service restarts. Have the job's thread
  touch `updated_at` at every batch boundary. A poll that finds a `running` job not
  updated for `OLLAMA_NESTED_TIMEOUT + 120` seconds reports it `failed`, with
  "The suggestion was interrupted. Start it again."
- **Retention.** Delete finished jobs after `NESTED_JOB_TTL` (default 1 hour). A result
  holds example values, which are the user's records. Do not keep them longer than the
  UI needs to fetch them.

## 3. Inventory response

Add the limits to the `inventory_only=1` response, so the UI can tell the user how long a
run will take without hardcoding 40:

```json
{ "inventory": [...], "max_paths_per_batch": 40, "max_total_paths": 200, "batches": 3 }
```

## 4. Tests

Using a stubbed model call, test that:

- 90 paths split into batches of at most 40, and no subtree is split while it fits.
- A glob from batch 1 does not change the result for any path in batch 2.
- One failed batch fails the whole job.
- A 40-path input gives the same output as before.
- The job endpoints work across two Flask test clients that share only the job directory.
- A stale running job reads as failed.

## Done when

`complaints.json` from the HARSAC export (90 paths) returns 202, polls through
`running` with `batches_done` rising, and ends `succeeded`. The result's `review` must have
90 rows, and every path in `config` must be exact.
