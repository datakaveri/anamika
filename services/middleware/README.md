# p3dx-buffer-middleware

Job scheduler and ciphertext buffer between the SPIDEr UI and a fleet of
confidential-VM enclaves.

Forked from [`p3dx-middleware`](https://github.com/datakaveri/p3dx-middleware),
which proxied to exactly one enclave and kept job state in module globals that a
restart wiped. That works for one user at a time. This adds the queue, the job
store, and the fleet registry that multiple users need.

## What it does

```
GET  /fleet/keys                -> every attested TEE's public key + MAA JWT
POST /jobs                      -> job_id       (with the data key wrapped per TEE)
PUT  /jobs/<id>/upload/chunk/N  -> ciphertext into the spool
POST /jobs/<id>/upload/complete -> QUEUED
GET  /jobs/<id>                 -> RUNNING -> COMPLETED + output_url
```

The browser fetches the fleet's public keys, verifies each one's attestation,
encrypts its dataset once under a key it generates, and wraps that key once per
TEE. It uploads the ciphertext here and the job queues.

**After submit the browser is not needed.** The scheduler dispatches to whichever
TEE frees up, using the wrapped key for that TEE, and the user can close their
tab the moment the upload finishes. Wrapping for every TEE up front is what buys
that — each wrap is microseconds on 32 bytes.

Buffering the ciphertext here is the point of the fork. The upload path it
inherited streamed chunks straight into an enclave's tmpfs — fine when there is
one enclave and no queue, but under a queue it would hold the exact resource
being scheduled for the whole wait.

A client that hasn't adopted wrap-at-submit still works: the job parks in
`ASSIGNED` and `POST /jobs/<id>/key` supplies the key for the chosen TEE. That
path requires the tab to stay open, so prefer the other one.

## Long-running jobs

Anonymisation legitimately runs for hours, so a running job is judged on
**liveness, not elapsed time**. The scheduler polls each running enclave every
5 minutes (`SCHED_JOB_POLL_SECONDS`); every answer showing the pipeline in
flight resets the stall clock. A job is failed only after an hour with no
completion callback *and* no sign of life (`SCHED_JOB_STALL_SECONDS`) — that is
a dead-TEE detector, not a runtime budget. A job computing for six hours that
still answers its status poll is healthy and is left alone.

There is an absolute ceiling (`SCHED_JOB_MAX_RUNTIME_SECONDS`) but it is **off by
default**, precisely so a slow job is never mistaken for a stuck one.

## What it cannot do

**Decrypt anything it stores.** Chunks are AES-256-GCM under a key that only
ever existed in the browser. The wrapped copies are RSA-OAEP blobs under enclave
public keys; the matching private keys are sealed inside the confidential VMs
and never leave them. This service forwards key material it cannot open.

If a change here ever needs a plaintext data key, the design has gone wrong —
that is the property the whole system exists to provide.

The browser must take the TEE public key **from the verified MAA JWT**, not from
`public_key_pem` in our response. We return it only so the client can check the
two agree. Trusting our copy would make this a key distributor, the one role it
must not have.

## Running it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp fleet.example.json fleet.json     # then edit
cp DPconfig.example.json DPconfig.json
.venv/bin/python -m unittest discover -s tests
```

Production runs under gunicorn with **one worker** (see `enclavemanager.service`).
That is load-bearing: the scheduler thread must be a singleton, or two of them
will fight over the same idle TEE. Raising the worker count requires moving the
tick behind an advisory lock first — `jobs/scheduler.py` says so at the top.

### Configuration

| Variable | Default | Notes |
|---|---|---|
| `JOB_DB_PATH` | `/var/lib/p3dx-buffer/jobs.db` | SQLite, WAL |
| `JOB_SPOOL_ROOT` | `/var/lib/p3dx-buffer/jobs` | Put this on the data disk, not the OS disk |
| `FLEET_CONFIG_PATH` | `./fleet.json` | Fleet topology |
| `TEE_CALLBACK_SECRET` | — | **Required**; enclaves cannot report completion without it |
| `JWT_VERIFY` | `0` | See the warning below |
| `KEYCLOAK_ISSUER` | — | Required when `JWT_VERIFY=1` |
| `AZURE_FLEET_IDENTITY_CLIENT_ID` | — | User-assigned MI for VM start/deallocate |
| `AZURE_COMPUTE_DRY_RUN` | `0` | `1` makes power operations no-ops, for local runs |
| `SCHED_KEY_TTL_SECONDS` | `600` | How long a TEE is held waiting for the browser's key (fallback path only) |
| `SCHED_JOB_POLL_SECONDS` | `300` | Liveness poll interval for a running enclave |
| `SCHED_JOB_STALL_SECONDS` | `3600` | Fail only after this long with no callback *and* no sign of life |
| `SCHED_JOB_MAX_RUNTIME_SECONDS` | `0` | Absolute runtime ceiling; `0` disables it |
| `SCHED_IDLE_DEALLOCATE_SECONDS` | `600` | Idle time before a TEE is deallocated |
| `SCHED_MAX_ATTEMPTS` | `3` | Requeue budget before a job is failed for good |

> **`JWT_VERIFY=0` is not authentication.** Tokens are base64-decoded and
> trusted, so anyone can mint one. Job ownership under it stops users tripping
> over each other; it does not stop an attacker reading another user's job. It
> must not reach multi-tenant production. Turning it on needs the Keycloak
> issuer URL and nothing else — every call site is already written against the
> verified contract. See `auth.py`.

## Downstream work

- [`docs/enclave-contract.md`](docs/enclave-contract.md) — what `P3DX-SE-manager`
  must implement to join the fleet. The blocking item is accepting a
  caller-supplied upload `session_id`: the browser bakes the `job_id` into every
  chunk's AAD before any TEE has been chosen, so an enclave-minted uuid fails
  every AEAD check.
- [`docs/ui-changes.md`](docs/ui-changes.md) — the frontend work, for whoever
  picks it up. Two small attestation fixes come first; the browser half of the
  chunked upload is the only substantial new code.

## Tests

```bash
.venv/bin/python -m unittest discover -s tests -v
```

36 tests, no Azure and no confidential VM. `tests/mock_enclave.py` is a stdlib
stand-in that implements the enclave contract and can be told to fail on demand.
Covered: one job per TEE, FIFO ordering, durability across a restart, capped
requeue, refusal to dispatch a key wrapped for a rotated keypair, refusal to
reassign an enclave still executing, a pre-wrapped job running with no further
client contact, and — the regression that matters most — a long-running job
*not* being reaped while its enclave still reports progress.

The mock does not do real crypto — wire-format compatibility with the enclave is
the job of `crypto_interop_verify.py` in the enclave repo.

## Layout

```
jobs/model.py         states and legal transitions
jobs/store.py         SQLite; the TEE claim is BEGIN IMMEDIATE
jobs/spool.py         streamed chunk writes, digest-verified before commit
jobs/teeclient.py     per-TEE client
jobs/scheduler.py     reclaim / expire / refresh / assign / dispatch / power
jobs/azure_compute.py on-demand VM start and deallocate
routes/jobs.py        job API, owner-scoped
auth.py               pluggable verifier
```

Inherited from upstream and still live: `routes/privacy.py` (LLM privacy
assistant), `routes/upload.py` (the old direct-to-enclave proxy, kept during
cutover), and the `/enclave/*` proxy routes in `enclave-manager.py`.
