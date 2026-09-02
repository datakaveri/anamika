# p3dx-buffer-middleware

Job scheduler and ciphertext buffer between the SPIDEr UI and a fleet of
confidential-VM enclaves.


## What it does

```
GET  /attestation               -> THIS middleware's attestation + public key
POST /jobs                      -> job_id     (data key wrapped for the middleware)
PUT  /jobs/<id>/upload/chunk/N  -> ciphertext into the spool
POST /jobs/<id>/upload/complete -> QUEUED
GET  /jobs/<id>                 -> RUNNING -> COMPLETED + output_url + result
```

The browser fetches **this middleware's** attestation, verifies it, encrypts its
dataset once under a key it generates, and wraps that key once — for the
middleware, not for any enclave. It uploads the ciphertext here and the job
queues.

The middleware runs in its own confidential VM and seals its keypair to PCR15,
so the key it can unwrap is one only that measured code can reach. At dispatch
it attests the chosen enclave over RA-TLS, unwraps the job key, and immediately
re-wraps it under the public key taken from *inside* the verified attestation
token. The plaintext exists in this process for the width of that operation and
is zeroised after.

**After submit the browser is not needed.** One wrap, no knowledge of which
enclave will run the job, and the user can close the tab the moment the upload
finishes.

> This replaced a design where the browser fetched `GET /fleet/keys` and wrapped
> the key once per TEE. That endpoint is gone: it made the middleware a key
> distributor, and it could not work once enclaves minted ephemeral per-run
> keypairs — the key wrapped at submit time no longer existed by dispatch.

Buffering the ciphertext here is the point of the fork. The upload path it
inherited streamed chunks straight into an enclave's tmpfs — fine when there is
one enclave and no queue, but under a queue it would hold the exact resource
being scheduled for the whole wait.

A job may also be created without a key and supplied one later with
`POST /jobs/<id>/key`. It simply waits in the queue until then, claiming no
enclave, so there is no deadline — but it does require the tab to stay open,
so prefer the other path.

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

**Decrypt anything it stores, outside one bounded moment.** Chunks are
AES-256-GCM under a key that only ever existed in the browser. At rest the
wrapped copy is an RSA-OAEP blob under *this middleware's* key, whose private
half is sealed to PCR15 inside this confidential VM — so it is openable only by
this measured code, and any change to that code moves the measurement and makes
every previously wrapped key permanently unopenable. (That is not hypothetical:
it happens on every deploy, and the browser must re-fetch `/attestation` and
resubmit. `UnopenableKeyError` names it explicitly rather than letting the job
hang.)

The plaintext key exists in this process only between unwrapping and re-wrapping
it under the enclave's freshly attested key, and is zeroised after. It is never
written to disk and never logged.

If a change here ever needs a plaintext data key *anywhere else*, the design has
gone wrong — that is the property the whole system exists to provide.

The browser must take the public key **from inside the verified attestation
token**, not from `public_key` beside it. We return that copy only so the client
can check the two agree. Trusting our copy would make this a key distributor,
the one role it must not have. The middleware applies the same rule to enclaves:
at dispatch it re-wraps under the key that came out of the verified token, never
from the registry and never from config.

## Running it

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp fleet.example.json fleet.json     # then edit
cp DPconfig.example.json DPconfig.json
.venv/bin/python -m unittest discover -s tests
```

Production runs under gunicorn with **one worker** (see `buffermiddleware.service`
— that is this service's unit; `enclavemanager.service` belongs to the enclaves).
One worker is load-bearing: the scheduler thread must be a singleton, or two of
them will fight over the same idle TEE. Raising the worker count requires moving
the tick behind an advisory lock first — `jobs/scheduler.py` says so at the top.

### Configuration

Defaults below are the **code** defaults. The deployed unit overrides several of
them, so read `buffermiddleware.service` for what a given host is actually
running — the paths in particular differ.

| Variable | Default | Notes |
|---|---|---|
| `JOB_DB_PATH` | `/var/lib/p3dx-buffer/jobs.db` | SQLite, WAL. Deployed: `/var/lib/p3dx/spool/jobs.db` |
| `JOB_SPOOL_ROOT` | `/var/lib/p3dx-buffer/jobs` | Put this on the data disk, not the OS disk. Deployed: `/var/lib/p3dx/spool/jobs` |
| `FLEET_CONFIG_PATH` | `./fleet.json` | Fleet topology |
| `TEE_CALLBACK_SECRET` | — | **Required.** Never inline it in the unit — load it from a root-owned 0600 `/etc/p3dx/callback.conf` via `EnvironmentFile=`, the same file every enclave uses. It was committed once; treat any value that reaches git as burned and rotate all six machines together |
| `CALLBACK_ALLOWED_CIDRS` | `10.30.0.0/16,127.0.0.0/8,::1/128` | Networks the completion callback may arrive from. Empty string disables the check — a deliberate opt-out, not what a typo does |
| `SCHED_WARM_SPARE` | `1` | TEEs kept powered on beyond demand, so a queued job never waits out a 60-90s cold boot. `0` restores scale-to-zero and costs nothing when idle |
| `SCHED_BOOT_DEADLINE_SECONDS` | `300` | After this a boot that never completed stops counting as capacity |
| `SCHED_POWER_RECONCILE_SECONDS` | `300` | How often to ask ARM about a TEE we believe is powered off, so one started out-of-band is noticed rather than billing invisibly |
| `JWT_POLL_SECONDS` | `60` | Budget for `/enclave/jwt*`. It blocks a gunicorn thread, and there are eight |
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
