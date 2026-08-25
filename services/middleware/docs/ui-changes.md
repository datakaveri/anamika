# SPIDEr UI changes for the job queue

For whoever picks up the frontend work. Written against
`SPIDEr-ui @ P3DX-384-UI-changes-for-agent`.

The middleware is no longer a proxy to one enclave. There are now several TEEs,
jobs queue when all are busy, and every job has a server-issued `job_id`. The
output-download code is out of scope — that already exists.

---

## The shape of the change

**Today:** deploy an enclave → poll for its JWT → verify → encrypt → send bundle
→ poll a global status endpoint. One enclave, one job, browser present
throughout.

**Now:** fetch the fleet's keys → verify them all → encrypt once, wrap the key
once per TEE → submit → poll by `job_id`. **After submit the browser is not
needed.** The user can close the tab; the job runs when a TEE frees up and the
result is waiting in their run history.

That last property is the point of the whole exercise, and it is what wrapping
for every TEE up front buys. Do not "optimise" it into wrapping for one TEE.

---

## 1. Verify attestation properly — do this first

`src/components/ReusableComponents/MAAVerification/MAAVerification.tsx`

Two bugs, both small, both load-bearing. Nothing else in this document is worth
building until they are fixed, because until then attestation proves only that
*some* MAA issued *a* token — not what code is running or whose key you are
encrypting to.

**a) The policy check is commented out.** Line 82:

```ts
// await validateAttestationPolicy(payload);      <-- and its import on line 5
```

`AttestationPolicyValidator.ts` is complete and correct — launch measurement,
PCR values, PCR15 — and is currently dead code. Uncomment both and let it throw.

**b) The JWKS URL is taken from the token's own header.** Lines 31–36 read `jku`
from the JWT and fetch keys from it. A token can therefore nominate the key that
verifies it, which makes the signature check circular. Always derive the JWKS URL
from the pinned `issuer.url` in `src/environments/environments.ts`; delete the
`jku` path.

**c) Keep taking the public key from the verified token.**
`extractPublicKeyFromJwtClaims` (`src/utils/cryptoUtils.ts:177-212`) already
reads `x-ms-runtime.client-payload["public key"]`. Keep doing exactly that. The
API also returns `public_key_pem` — **use it only to check it matches the one in
the token, and abort if it does not.** If the UI encrypts to a key the middleware
handed it without that check, a compromised middleware can substitute its own key
and read every user's dataset. That check is the reason the tokens are in the
response at all.

---

## 2. Attach the auth token to every request

`src/store/**/thunks/*.ts`

The access token currently reaches exactly one endpoint
(`sendJwtsToAuthBackendThunk.ts:18`). Every `/jobs/*` and `/fleet/*` call needs
`Authorization: Bearer <token>`. Add one axios interceptor rather than editing
each thunk:

```ts
axios.interceptors.request.use((cfg) => {
  const t = getStoredToken();
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});
```

Without it every job call comes back 401.

---

## 3. The new flow

### Step 1 — fetch and verify the fleet

```
GET /fleet/keys
→ { "tees": [ { tee_id, public_key_pem, key_fingerprint, maa_jwt, jwt_exp } ],
    "count": 3 }
```

Verify **every** entry's `maa_jwt` with the fixed `verifyJwtWithMAA`, and drop any
that fails. If none survive, stop and tell the user the fleet is unavailable —
never fall back to encrypting for an unverified key.

The attestation panel should show the surviving count ("3 of 3 enclaves
attested") rather than a single enclave's details.

### Step 2 — encrypt, and wrap once per TEE

Generate one AES-256 data key and one output key, as now. Encrypt the payload
once. Then wrap both keys once per verified TEE — RSA-OAEP-SHA256, exactly the
existing `encryptWithRSA` (`src/utils/cryptoUtils.ts:144-170`), just in a loop.

Each wrap is a few microseconds on 32 bytes; wrapping for five TEEs is free.

```ts
const wrappedKeys: Record<string, WrappedKeyEntry> = {};
for (const tee of verifiedTees) {
  wrappedKeys[tee.tee_id] = {
    key_fingerprint: tee.key_fingerprint,
    wrapped_key: b64(await encryptWithRSA(dataKey, tee.publicKeyFromToken)),
    output_wrapped_key: b64(await encryptWithRSA(outputKey, tee.publicKeyFromToken)),
  };
}
```

Note `tee.publicKeyFromToken` — the key extracted from the verified JWT, not the
`public_key_pem` field. See §1c.

### Step 3 — create the job

```
POST /jobs
{
  "application": "skald",              // dp | skald | skald_dicom | skald_image
  "ingest_mode": "upload",             // or "blob"
  "config_ciphertext": "gAAAAA...",    // the Fernet token you already build
  "urls_ciphertext":   "...",          // BLOB MODE ONLY -- upload mode sends
                                       // this at /upload/init, see step 4
  "format": "csv",                     // upload mode only
  "filename": "data.csv",
  "base_iv": "<b64, 12 bytes>",
  "output_base_iv": "<b64, 12 bytes>",
  "wrapped_keys": { ...from step 2 }
}
→ 201 { job_id, state, ingest_mode, wrapped_for: ["tee-1","tee-2","tee-3"] }
```

Check `wrapped_for` is non-empty. A `409 No usable keys` means the fleet rotated
between step 1 and step 3 — re-fetch `/fleet/keys` and redo steps 1–3. Rare
(keys rotate daily) but handle it rather than showing a raw error.

`ingest_mode: "blob"` jobs are queued immediately; skip to step 5.

### Step 4 — upload chunks (upload mode only)

**This does not exist in the UI today.** I checked all 12 remote branches for
`enclave/upload`, `X-Chunk-SHA256`, and chunk-PUT patterns — no hits anywhere.
The middleware and the enclave receiver are both written and tested; only the
browser half is missing.

```
POST /jobs/<job_id>/upload/init
{ total_bytes, chunk_size, total_chunks, filename, urls_ciphertext }

PUT  /jobs/<job_id>/upload/chunk/<index>
     X-Chunk-SHA256:           <hex sha256 of this chunk's CIPHERTEXT>
     X-Chunk-Plaintext-SHA256: <hex sha256 of this chunk's PLAINTEXT>
     body: raw ciphertext (ciphertext || 16-byte GCM tag)

POST /jobs/<job_id>/upload/complete
{ chunk_digest_root }
→ 200 { state: "QUEUED", queue_position }
```

**Two digests per chunk, and they are not interchangeable.** The middleware holds
only ciphertext — it has no key — so the ciphertext digest is the only thing it
can verify on arrival. The enclave decrypts first and checks the *plaintext*
against its digest, and builds the whole-file commitment from plaintext digests.
Send the ciphertext digest where the plaintext one belongs and every chunk is
rejected with a 400 that says nothing about why.

    chunk_digest_root = sha256( concat( raw PLAINTEXT digests, in index order ) )

**`urls_ciphertext` goes here, not with the job.** For an upload-mode job the
encrypted `blobUrl` must read `enclave://upload/<job_id>` — and the job_id does
not exist until the job is created. `/upload/init` is the first call after
creation, so it is the earliest point you can encrypt it. Send all three URLs
together, each Fernet-encrypted under the data key:

```json
{
  "blobUrl":            "<fernet: enclave://upload/<job_id>>",
  "keyVaultUrl":        "<fernet: https://...vault.azure.net/secrets/...>",
  "outputContainerUrl": "<fernet: enclave://download>"
}
```

The rest of the crypto must match the enclave byte for byte:

| | |
|---|---|
| Cipher | AES-256-GCM |
| Chunk nonce | `(base_iv as big-endian 96-bit int + index) mod 2^96`, 12 bytes |
| AAD | `` `${jobId}:${index}:${totalChunks}` `` — **note: `job_id`, see below** |
| Limits | ≤16 chunks, ≤64 MiB per chunk, ≤100 MB total (25 MB for excel) |

**The AAD uses `job_id` as the session id.** This is the one thing that will
silently break everything if you get it wrong — a mismatched AAD fails the AEAD
check inside the enclave with no useful error message. `job_id` is the only
identifier that exists when you encrypt, since no TEE has been chosen yet. The
enclave was changed specifically to accept it.

Reference implementations to match, both already written:
`enclave/enclave_direct_upload.py:80-117` in the enclave repo
(`derive_chunk_nonce`, `chunk_aad`, `chunk_digest_root`), and
`tools/e2e_live.py` in the middleware repo, which does the whole client flow in
Python against the live fleet — the closest thing to a reference client.

**Run `crypto_interop_verify.py` before wiring the real enclave.** It catches an
AAD or nonce mistake in seconds, where the enclave costs you an hour.

Resume is supported: `GET /jobs/<job_id>/upload/status` returns the received
chunk indices, so a reload can re-PUT only what is missing.

### Step 5 — poll

```
GET /jobs/<job_id>
→ { state, queue_position?, output_url?, error? }
```

States: `QUEUED` → `KEYED` → `DISPATCHING` → `RUNNING` → `COMPLETED` | `FAILED`
| `CANCELLED`.

Poll every ~3s as now while non-terminal. Show `queue_position` while `QUEUED` —
with several users this is the difference between "working" and "frozen".

`GET /jobs/<job_id>/events` returns the full transition history with timestamps,
which is a much better progress display than the old 1-of-11 step counter and is
worth using.

Also: `DELETE /jobs/<job_id>` cancels.

---

## 4. Run history comes from the server

`src/components/pages/RunHistoryPage/RunHistoryPage.tsx`

Replace `localStorage["spider.runHistory"]` with:

```
GET /jobs?limit=50
→ { "jobs": [ { job_id, application, state, output_url, created_at, finished_at } ] }
```

Server-side history is what makes "close your tab and come back later" real. Keep
localStorage as a display cache if you like, but the server is the source of
truth.

While you're in there: the UI currently calls `GET/POST /enclave/run-history`,
which **does not exist on the middleware** and 404s silently
(`outputPage.tsx:147-149, 214-216`). Those calls can go.

---

## 5. What can be deleted

- The `/enclave/deploy` → `/enclave/jwt` poll → `/enclave/bundle/upload`
  sequence in `Summary.tsx:262-271` and `LocalFileSelector.tsx:188-214`.
- `deployEnclaveThunk.ts`, `fetchJWTThunk.ts`'s polling loop, `sendBundleToTeeThunk.ts`.
- The dead legacy thunks that target the old Flask endpoints: `runPipelineThunk.ts`,
  `runSkaldPassThunk.ts`, `runTeePipelineThunk.ts`, `getDatasetListThunk.ts`.
- `uploadConfigThunk.ts` fires an axios request **at module import** against a
  hardcoded local path (`/home/amarthya/IUDX/DP/testConfigs/demo.json`). It is
  not imported anywhere so it is currently inert, but delete it.

`/privacy/*` (the LLM assistant) and `/enclave/referencevalues` are unchanged.

---

## Testing without a real enclave

The middleware runs standalone with mock enclaves and no Azure:

```bash
cd p3dx-buffer-middleware
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
AZURE_COMPUTE_DRY_RUN=1 .venv/bin/python -m unittest discover -s tests
```

`tests/mock_enclave.py` implements the enclave contract in stdlib and can be told
to fail on demand, so the whole UI flow can be exercised against it.

One caveat while `JWT_VERIFY=0`: the middleware base64-decodes the auth token
without checking its signature. Any token with a `sub` claim works, which is
convenient for development and **is not authentication** — it is being switched
on before this ships.
