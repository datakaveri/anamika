# What the enclave must provide

Changes required in `P3DX-SE-manager` for a TEE to join the fleet. Written from
what `jobs/teeclient.py` and `jobs/scheduler.py` actually call, so it is a
checklist, not a wish list.

> **Status: implemented** on branch `fleet/multi-tee` in `P3DX-SE-manager`, and
> covered by `tools/sealed_key_test.py` plus the self-test in
> `enclave/enclave_direct_upload.py`. Neither runs against a real TPM —
> `tools/tpm_seal_check.py` does that, on the VM. This document stays as the
> spec and the review checklist.

Everything below lands on the **new fleet** (`kanon-tee-1..5`). `KAnon-TEE` is
untouched until cutover.

> Any tracked source change alters PCR15 — `hash_enclave_manager_code()` in
> `P3DX_SDK.py:226-271` hashes `.py/.sh/.json/.service/.md/.txt/.yaml/.yml`.
> So the fleet's PCR15 reference value can only be published **after** all of
> this lands, and every later edit means re-publishing it and re-sealing every
> key. Batch these changes.

---

## 1. `GET /enclave/identity` — new

The registry poll. Called every `SCHED_IDENTITY_POLL_SECONDS` (default 30) per
TEE, so it must be cheap: read cached values, do no TPM work, run no
attestation.

```json
{
  "tee_id": "tee-3",
  "public_key_pem": "-----BEGIN PUBLIC KEY-----\n...",
  "maa_jwt": "eyJhbGciOi...",
  "jwt_exp": 1756132800,
  "app_last_deployed": "skald",
  "image_digest": "sha256:..."
}
```

`public_key_pem` may be PEM or the bare single-line base64 the attestation
client payload carries — `public_key_fingerprint()` normalises both. The
middleware **recomputes** the fingerprint from the key rather than trusting a
`key_fingerprint` field, so you need not send one.

`jwt_exp` must be the MAA token's real `exp`. The scheduler refuses to assign a
TEE whose token has expired, and re-attests when it is within
`SCHED_JWT_REFRESH_MARGIN` (default 15 min) of expiry.

## 2. Long-lived, vTPM-sealed keypair

Today `POST /enclave/deploy` destroys and regenerates the keypair on every call
(`deploy_enclave.py:45-48` rmtree, `:89` unconditional regen). A fleet cannot
work that way: the browser wraps a data key for a specific public key, and a
deploy between wrap and dispatch would silently invalidate it.

Required:

- **Do not delete `keys/` on deploy.** Drop the rmtree from
  `cleanup_and_prepare_folders`.
- **Generate only when absent or rotating.** Add an existence check in
  `generate_and_save_key_pair` (`P3DX_SDK.py:147-192`).
- **Seal the private key to the vTPM under a PCR15 policy.** No plaintext
  `private_key.pem` on disk; unseal into memory at manager start.
  `Bundle/decryption.py:74-75` re-reads the PEM per call and must switch to the
  in-memory handle.
- **Remove the world-readable chmod.** `enclave_manager_new.py:208-217` runs
  `chmod -R 755 keys/`. With a long-lived key that is a permanent exposure.
- **`lib/direct_upload.py:100-108`** invalidates upload sessions on key *mtime*;
  switch to fingerprint, since a sealed key has no meaningful mtime.

Sealing under PCR15 rather than PCR11 is deliberate: PCR15 is the
enclave-manager code hash, deterministic across reboots, so the key unseals
after every cold start. PCR11 carries the *application* image digest and changes
per deploy — sealing to it would make the key unrecoverable after any app change.

**`POST /enclave/key/rotate`** (loopback or middleware-authenticated):
regenerate, re-seal, re-attest, publish the new fingerprint via `/identity`.
Default cadence 24h. The scheduler already handles a mid-flight rotation — it
compares fingerprints before dispatch and requeues rather than pushing a key the
enclave can no longer open.

## 3. `POST /enclave/upload/init` must accept `session_id`

**The one change without which nothing works.**

`UploadManager.init` currently mints `upload_id = str(uuid.uuid4())`
(`enclave/enclave_direct_upload.py:250`). But the per-chunk AAD is
`"{session_id}:{index}:{total_chunks}"`, and under a queue the browser encrypts
**before any TEE has been chosen** — at submit time, when the only identifier in
existence is the middleware's `job_id`.

So the enclave must adopt the supplied id — **but validate it first**, because
`upload_id` becomes a filename two lines later
(`os.path.join(self._scratch_dir, f"{upload_id}.bin")`). An unchecked
caller-supplied value there is a path-traversal write:

```python
_SESSION_ID_RE = re.compile(r"\A[0-9a-fA-F-]{36}\Z")   # uuid4, nothing else

session_id = body.get("session_id")
if session_id is not None and not _SESSION_ID_RE.match(session_id):
    raise UploadError(400, "session_id must be a UUID")
upload_id = session_id or str(uuid.uuid4())
```

The middleware only ever sends `job_id`, which is a `uuid4()` from
`store.create_job`, so the constraint costs nothing.

If the enclave mints its own id instead, every chunk fails its AEAD check with
no useful error, because the AAD the browser sealed under will not match the one
the enclave reconstructs.

Everything else about the upload path is unchanged — same AES-256-GCM, same
`base_iv + index` nonce derivation, same digest root, same sparse reassembly.
The middleware recomputes `chunk_digest_root` itself with the identical
construction and sends it at `/complete`, so a client that miscomputes it is
caught before dispatch rather than inside the enclave.

One naming trap, now fixed: `/complete` used to take its value as
`plaintext_sha256`, but it was compared against `chunk_digest_root(...)` — it
was never a SHA-256 of the plaintext. The field is `chunk_digest_root` going
forward; the old name is still accepted so existing clients keep working.

## 4. `job_id` threaded through deploy, state, and status

`POST /enclave/deploy` gains `job_id` alongside `compose_url`. Stamp it on
`setState` and echo it from `/enclave/status`.

Without this, a status poll arriving just after a previous job finished is
indistinguishable from the current job's status — the hazard a singleton status
endpoint invites. The middleware uses it to discard stale results.

## 5. Completion callback

At step 11, POST to `TEE_CALLBACK_URL`:

```
POST {middleware}/internal/jobs/{job_id}/callback
X-Callback-Secret: {TEE_CALLBACK_SECRET}

{"output_url": "https://.../job-output/<job_id>.enc"}      on success
{"error": "..."}                                            on failure
```

The callback is ground truth. The scheduler's `SCHED_JOB_TIMEOUT_SECONDS` is
only a backstop for a TEE that died without reporting — a fire-and-forget model
silently marks crashed jobs complete, which is how you lose a user's run without
anyone noticing.

Reachable from the TEE subnet only, and the secret is mandatory: an
unauthenticated caller here could mark any job complete with an
attacker-chosen output URL.

## 6. `/enclave/state` step semantics

Already implemented and already correct — documented because the scheduler now
depends on it. Step `0` means idle, `11` means complete, `1..10` means work in
flight. The scheduler polls it and marks a TEE `busy`, refusing to assign, when
it reports mid-pipeline while our records say the TEE is free.

That situation arises after a timeout requeue: we gave up on a job, but the
enclave kept working. Deploying onto it then would make it restart itself and
destroy the in-flight run. An unreadable state is treated as busy — failing
closed costs a scheduling round, failing open costs a job.

## 7. Gate or remove `/run/*_pipeline`

`enclave_manager_new.py:894-934` spawns an unbounded daemon thread per request
with no `is_app_running` check, mutating shared `DPconfig.json` and `/tmp/tee_*`.
Safe-ish on a single manually-driven enclave; in a fleet it is a way to corrupt a
scheduled job from outside the scheduler. Gate behind the job FSM or drop it.

---

## Configuration the enclave needs

| Variable | Purpose |
|---|---|
| `TEE_ID` | Must match `tee_id` in the middleware's `fleet.json` |
| `TEE_CALLBACK_URL` | Middleware base URL |
| `TEE_CALLBACK_SECRET` | Shared secret for the callback |

**The callback settings must also live in `/etc/p3dx/callback.conf`** (root-owned,
0600), not only in systemd's `Environment=`. The deploy script runs as a
`sudo sh -c` subprocess and sudo scrubs the environment, so systemd's variables
never reach it — every queued job then finishes silently and the scheduler only
notices when its stall timer fires, turning a successful run into an apparent
dead TEE. A file rather than command-line arguments because one of these values
is a shared secret and argv is visible to every local user via `ps`.

```
TEE_CALLBACK_URL=http://10.30.0.4:4000
TEE_CALLBACK_SECRET=...
```

## Reboot before sealing, always

`measure_enclave_manager_code_vtpm` skips extending when PCR15 is already
non-zero, because a PCR can only be extended, never set. So after deploying new
enclave code and restarting only the *service*, PCR15 still holds the hash of the
code that was running at the last boot. A key sealed in that state works right up
until the next reboot re-measures the new code — at which point it is
unrecoverable, with nothing linking the failure to the deploy that caused it.

`P3DX_SDK.assert_pcr15_matches_code()` refuses to seal in that state and names
the fix. Do not remove it. The rule for operators is simply: **change enclave
code → reboot the node → then generate the keypair.**

Corollary: any edit to a measured file (`.py .sh .json .service .md .txt .yaml
.yml`) invalidates every sealed key on every node and changes the fleet's PCR15
reference value. Batch enclave changes rather than trickling them.
| `KEY_ROTATION_HOURS` | Default 24 |

## Verifying a TEE is fleet-ready

```bash
curl -s https://<tee>/enclave/identity | jq        # 2, and jwt_exp in the future
curl -s https://<tee>/enclave/state | jq .step     # 0 when idle

# The session_id contract — the single most important check.
curl -sX POST https://<tee>/enclave/upload/init \
     -H 'X-User-Sub: test' -H 'Content-Type: application/json' \
     -d '{"session_id":"probe-123","format":"csv","cipher":"AES-256-GCM",
          "key_wrap":"RSA-OAEP-SHA256","total_bytes":1024,"chunk_size":1024,
          "total_chunks":1,"base_iv":"AAAAAAAAAAAAAAAA",
          "output_base_iv":"AAAAAAAAAAAAAAAA","wrapped_key":"...",
          "output_wrapped_key":"..."}' | jq .upload_id
# must echo "probe-123", not a fresh uuid

# Key survives a deploy (the old behaviour destroyed it).
before=$(curl -s https://<tee>/enclave/identity | jq -r .public_key_pem | sha256sum)
curl -sX POST https://<tee>/enclave/deploy -d '{"compose_url":"...","job_id":"probe"}'
after=$(curl -s https://<tee>/enclave/identity | jq -r .public_key_pem | sha256sum)
[ "$before" = "$after" ] || echo "FAIL: deploy still rotates the keypair"
```

Then reboot the VM and confirm the fingerprint is unchanged (sealed key
unsealed), and that modifying any tracked source file makes the unseal **fail**
— that is the PCR15 policy actually holding, and it is the whole point.
