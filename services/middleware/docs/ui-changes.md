# UI changes: one attestation, one wrapped key

Written against `SPIDEr-ui@21979d0` (`integrate/direct-enclave-upload`) and
`p3dx-buffer-middleware@09dc289`.

The middleware now runs inside its own SEV-SNP confidential VM. That single
change removes most of the client-side complexity built for the previous design,
because the browser no longer has to reason about the enclave fleet at all.

**Before** — the browser wrapped its data key for a processing enclave, which
meant it had to know which of five machines would run the job before any had been
chosen. So it fetched every enclave's key, verified five attestations, wrapped
five times, and either kept the tab open or handled a cold-start path where it
wrapped late for an enclave assigned minutes later.

**After** — the browser verifies **one** attestation (the middleware's), wraps
**one** key, and is done. The tab can close the moment the upload finishes. The
middleware attests whichever enclave it picks at dispatch, over an RA-TLS channel,
with no browser involvement.

```
  browser ──verifies──▶ middleware TEE ──verifies──▶ processing TEE
            (you)                         (already built, no UI work)
```

---

## ⚠️ The one thing that must not be skipped

`validateAttestationPolicy` in `AttestationPolicyValidator.ts` is currently not
enforced. Under the old design that was a gap. **Under this one it is a release
blocker.**

The middleware can now decrypt user data — it holds the private key your wrapped
key is encrypted to. Previously it provably could not. That property was traded
for one where the middleware is trusted *because it is attested*, and the
browser's check is the only thing standing behind that trade. If the UI ships
without verifying the token, this architecture is strictly worse than the one it
replaces.

Concretely: **take the public key from inside the verified token, never from the
`public_key` field beside it.** Wrapping to the response field would let a
compromised middleware substitute a key it holds and read every dataset. The
field is returned only so you can compare the two and fail on a mismatch — which
is exactly what `verifyFleetEntry` already does today, and that logic carries
over unchanged.

Note: reference values (launch measurement, PCR15) are **not yet published**, so
today the check proves genuine non-debuggable SEV-SNP but not *which* code is
running. Structure the validator so those slot in without a rewrite.

---

## API changes

### Gone

| Endpoint | Replacement |
|---|---|
| `GET /fleet/keys` | `GET /attestation` — returns 404 now |

`POST /fleet/warm` never existed on the middleware — only `GET /fleet` does. If
`useFleetWarmup` appears to work today, it is swallowing a 404. See "Fleet
warm-up" below.

### New: `GET /attestation`

Unauthenticated by design: a user must be able to verify what this machine is
*before* trusting it with anything, including their identity. The response holds
only public values.

```jsonc
{
  "maa_jwt": "eyJhbGciOiJSUzI1NiIs...",   // verify this
  "public_key": "MIIBIjANBgkq...",        // COMPARE only — never wrap to it
  "fingerprint": "6edac462...",           // sha256 of the DER SPKI
  "jwt_exp": 1788201459,
  "key_wrap": "RSA-OAEP-SHA256"
}
```

The token is cached and refreshed well before `exp`, so this is fast and safe to
call on page load. Two failure modes both return **503**, and in both the correct
client behaviour is to refuse to upload and retry later — never to proceed:

- `"Attestation unavailable"` — the machine cannot currently prove what it is.
- `"Identity unusable"` — it cannot use its own private key, so a key wrapped for
  it could never be opened. (This fires after a middleware deploy until it is
  re-keyed.)

### Changed: `POST /jobs`

`wrapped_keys` (a map keyed by `tee_id`) becomes two flat fields:

```diff
- "wrapped_keys": {
-   "tee-1": { "key_fingerprint": "...", "wrapped_key": "...", "output_wrapped_key": "..." },
-   "tee-2": { ... }
- }
+ "wrapped_key": "<base64, 256 bytes of RSA-OAEP-SHA256 output>",
+ "output_wrapped_key": "<base64, 256 bytes>"
```

Both wrapped to the middleware's attested key. Everything else about the request
is unchanged.

Response:

```diff
- { "job_id": "...", "state": "...", "ingest_mode": "...", "wrapped_for": ["tee-1", "tee-2"] }
+ { "job_id": "...", "state": "...", "ingest_mode": "...", "keyed": true }
```

There is no longer a **409 "No usable keys"**. It existed because a wrap could be
made for an enclave that had since rotated; nothing the browser wraps for can go
stale now. `FleetRotatedError` and its retry can go.

### Changed: `POST /jobs/<id>/key`

Only needed if you create a job without a key and supply it later. The payload
loses its enclave-specific fields:

```diff
- { "tee_id": "tee-1", "key_fingerprint": "...", "wrapped_key": "...", "output_wrapped_key": "..." }
+ { "wrapped_key": "...", "output_wrapped_key": "..." }
```

Accepted at any non-terminal state (409 only once the job is terminal). There is
no deadline: an unkeyed job is simply never claimed, so it waits in the queue
costing nothing rather than holding a machine hostage.

### Changed: `GET /jobs/<id>`

The `assignment` block is gone. It carried `tee_id`, `public_key_pem`,
`key_fingerprint`, `maa_jwt` and `key_deadline` so the browser could verify and
wrap for a specific enclave. Nothing needs it now.

### Job states

`ASSIGNED` and `EXPIRED` no longer exist.

```
CREATED → UPLOADING → QUEUED → KEYED → DISPATCHING → RUNNING → COMPLETED
                                   ↘ FAILED / CANCELLED
```

`ASSIGNED` meant "a TEE is held while we wait for the browser to wrap a key for
it" — a wait that can no longer happen. `EXPIRED` was its timeout. Any UI
branching on either is dead code; anything rendering a *waiting-for-you* state
should be removed rather than remapped, because there is nothing for the user to
do between upload and completion.

---

## File-by-file

| File | Change |
|---|---|
| `store/fleet/thunks/fetchFleetKeysThunk.ts` | Collapses to a single `GET /attestation` + verify. `verifyFleetEntry`'s body is the logic to keep — same checks, one entry. No `Promise.allSettled`, no verified/rejected split. |
| `store/fleet/fleetSlice.ts` | `VerifiedTee[]` → one verified middleware identity. The empty-fleet-is-not-a-failure special case goes: there is exactly one party and it is always up or the service is down. |
| `types/fleetTypes.ts` | `FleetKeysResponse`, `FleetTeeResponseEntry`, `VerifiedTee`, `RejectedTee`, `WrappedKeyEntry` all go. Replace with one attestation response type. |
| `store/jobs/thunks/submitJob.ts` | Substantially smaller. Drop `verifiedTees`, the `coldStart` flag, the `FleetRotatedError` retry, and the conditional `wrapped_keys` omission. `material.dispose()` becomes unconditional — there is no late wrap to keep keys alive for. |
| `store/jobs/thunks/coldStart.ts` | **Delete the file.** It existed solely to wrap late for an enclave assigned after submission. |
| `utils/jobCrypto.ts` → `buildJobKeys` | The `for (const tee of verifiedTees)` loop becomes one wrap. Signature takes the middleware's key instead of `VerifiedTee[]`. The retained-key machinery (`retainedDataKey`, deferred dispose) exists for the cold path and can be simplified. |
| `types/jobTypes.ts` | Remove `"ASSIGNED"` / `"EXPIRED"` from the state union, `JobAssignment`, the `assignment` field, `wrapped_keys` from `CreateJobRequest`, and `FleetRotatedError`. |
| `store/jobs/thunks/jobsApi.ts` | `submitJobKeyApi` payload as above. `warmFleetApi` — see below. |
| `hooks/useFleetWarmup.ts` | See below. |
| `MAAVerification/AttestationPolicyValidator.ts` | **Enable it.** Now verifying the middleware rather than an enclave, so its reference values will be the middleware's. |
| `hooks/useDevAttestation.ts` | Points at fleet attestation; retarget to `/attestation`. |

### Fleet warm-up

`useFleetWarmup` posts to `POST /fleet/warm`, which the middleware does not
implement. Its comment also refers to a "reservation TTL" that does not exist —
`SCHED_IDLE_DEALLOCATE_SECONDS` is an *idle deallocation* timer, not a
reservation the browser can hold.

Warming is also less useful now. The scheduler starts an enclave from queue depth
the moment a job is queued, and a job no longer waits on the browser, so the cold
start overlaps work the user is not waiting on. Simplest correct move: **delete
the hook and `warmFleetApi`.** If you want to keep pre-warming, say so and the
endpoint can be added properly — but it should not stay as a call into a 404.

---

## What has not changed

- Chunked upload: `upload/init`, `upload/chunk/N`, `upload/complete`, the two
  per-chunk digest headers (`X-Chunk-SHA256` over ciphertext,
  `X-Chunk-Plaintext-SHA256` over plaintext), and the digest-root computation.
- AES-256-GCM chunk encryption: `base_iv`, nonce derivation, AAD.
- Fernet config/URL encryption and `ENCLAVE_UPLOAD_SCHEME`.
- `RSA-OAEP-SHA256` as the wrap algorithm — only the recipient changed.
- Auth, ownership scoping, `GET /jobs`, `/events`, cancel, output retrieval.
- `GET /fleet` still exists for an operator view.

---

## Suggested order

1. Add `GET /attestation` + verification, keeping `/fleet/keys` calls alive
   locally so nothing breaks mid-edit.
2. Switch `buildJobKeys` and `POST /jobs` to the single key.
3. Delete `coldStart.ts`, the `ASSIGNED`/`EXPIRED` handling, and
   `FleetRotatedError`.
4. Remove the fleet slice/types and the warm-up hook.
5. **Enable `validateAttestationPolicy`.**

A useful checkpoint after step 2: submit a job, close the tab, and confirm it
still completes. That is the property this whole change exists to deliver, and it
is worth seeing directly.

## Current dev environment

- Middleware: `BufferMiddleware-CVM` — `4.240.9.35:4000` (private `10.30.0.5`)
- Fleet: `kanon-tee-1..5`, all running the new enclave code with per-run keys
- The old non-confidential `BufferMiddleware` (`20.207.206.172`) is **stopped**;
  its scheduler competed with the new one for the same fleet.
