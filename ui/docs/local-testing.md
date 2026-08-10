# Testing direct upload locally

## First: you must run from the worktree, not the main checkout

The direct-upload work lives on branch `build/p3dx-384-curated-v1`, which is checked out in a **separate directory**:

| Directory | Branch | Has direct upload? |
|---|---|---|
| `~/Downloads/iudx-dp-pipeline-ui-v2` | `P3DX-384-UI-changes-for-agent` | **No** |
| `~/Downloads/iudx-dp-pipeline-ui-v2-build` | `build/p3dx-384-curated-v1` | **Yes** |

A git worktree is a full second checkout with its own working files. Running `bun run dev` in the main directory serves the main branch — which is why you're still seeing the DICOM-era build. Nothing is wrong; you're just in the other checkout.

```bash
cd ~/Downloads/iudx-dp-pipeline-ui-v2-build
```

`git branch --show-current` should print `build/p3dx-384-curated-v1`.

---

## Why `bun run dev` alone isn't enough

Two things block direct upload against the deployed backend:

1. **The endpoints don't exist yet.** `tee_url` points at `flowgate.iudx.org.in`, which has none of `/enclave/upload/*` or `/enclave/output/download`.
2. **The upload button is gated on attestation.** The dataset is encrypted to the TEE public key extracted from a real MAA attestation token. No deployed enclave, no key, no upload — by design: never encrypt to a key you haven't attested.

So local testing needs the mock enclave plus a dev attestation stub.

---

## Which backend to test against

The middleware and TEE are now live, so there are two valid setups. Pick by what you're testing.

### A. Against the live backends (preferred once they're deployed)

`.env.local`:
```
VITE_DEV_ACCESS_TOKEN=<paste a token from the deployed app>
```

That's the only thing needed — `tee_url` already points at `flowgate.iudx.org.in`, and attestation works for real against the deployed enclave.

**Why the token is needed at all:** `AuthBootstrap` deliberately skips the SSO redirect on localhost, because the SSO callback `redirect_uri` points at the deployed app and could never return to `localhost`. So the app loads with no bearer token, and every authenticated call comes back `401 {"description":"Authentication required."}` — which reads like a bug in whatever you're testing rather than a missing local session.

To get one: open the deployed app, sign in, then DevTools → Application → Local Storage → copy `auth_access_token`. Paste it into `.env.local` and **restart the dev server** (Vite reads env files at startup).

Tokens expire. If yours has, the console says so explicitly at startup instead of failing later with a 401.

### B. Against the local mock (crypto and protocol work)

Use this when you want to exercise upload/download without a live enclave, or when iterating on the crypto. See "Setup" below. The mock accepts any bearer token, so no dev token is needed.

---

## Setup (one time)

```bash
cd ~/Downloads/iudx-dp-pipeline-ui-v2-build

python3 -m venv .venv-mock
./.venv-mock/bin/pip install --quiet cryptography

cat > .env.local <<'EOF'
VITE_TEE_URL=http://localhost:8787
VITE_DEV_ATTESTATION=1
EOF
```

`.env.local` is gitignored by Vite convention — it will not be committed, and neither flag has any effect in a production build (see "Safety" below).

---

## Running

Two terminals, both in the worktree.

**Terminal 1 — mock enclave:**
```bash
./.venv-mock/bin/python tools/mock_enclave.py --port 8787
```

**Terminal 2 — dev server:**
```bash
bun run dev
```

The browser console should show:

```
[dev] Attestation stubbed from the mock enclave at http://localhost:8787.
      This path does not exist in production builds.
```

If instead you see a warning that the mock is unreachable, terminal 1 isn't running.

---

## Walking the flow

1. **Data step** — pick **"Upload full dataset to the enclave"** (the third radio option) and choose a CSV.
   - Only the first 1 MB is read for the preview; row count shows as `~N` because it's estimated from that sample. That is the point — the whole file is never parsed.
   - Try a file over 100 MB to see the size gate reject it.
2. **Next** jumps straight to the config step — the Data URLs step is skipped, because direct mode needs no input blob, key vault, or output container.
3. Configure techniques as usual.
4. **Attestation step** shows verified immediately (stubbed).
5. **Encryption step** — hit **"Encrypt & Upload Dataset"**. Watch the progress bar; chunks upload strictly one at a time. Then **Encrypt Files** → **Send to TEE**.
6. **Output step** — the mock "pipeline" sleeps 3s and copies the input through. Hit **Download anonymised dataset**: the UI streams the encrypted container, decrypts it in a worker, verifies every chunk digest and the root hash, then saves.

The downloaded file should be byte-identical to what you uploaded.

### Things worth deliberately breaking

| Try this | Expected |
|---|---|
| Reload mid-upload, return to the Encryption step | "Interrupted upload found" banner; re-select the same file to resume from where it stopped |
| Resume with a *different* file | Refused — name/size/mtime/head-digest check fails |
| Restart the mock, then resume | Session discarded cleanly (the enclave keypair changed, so the wrapped key is dead) |
| DevTools → Network → throttle to Slow 3G | Per-chunk retry and the ETA readout |
| Clear IndexedDB, then download the output | "The decryption key for this run is not in this browser" |

### Checking the memory budget

DevTools → Memory → *Allocation sampling*, record while uploading a ~100 MB file. Worker heap should stay at or under ~128 MiB. If it doesn't, something violated the rules in `datasetUploadWorker.ts` — most likely a `Promise.all` over chunks or a stray base64 conversion.

---

## Automated checks (no browser needed)

```bash
# Browser crypto vs enclave crypto — nonce derivation, AAD, digests, round trip
bun run tools/crypto-interop-emit.ts > /tmp/vectors.json
./.venv-mock/bin/python tools/crypto_interop_verify.py /tmp/vectors.json

# Full protocol, plus tamper / wrong-checksum / misplaced-chunk / cross-user /
# wrong-key rejection
./.venv-mock/bin/python tools/mock_enclave.py --port 8787 &
./.venv-mock/bin/python tools/e2e_smoke.py --port 8787

# The dev attestation stub feeds the real production key-extraction path
bun run tools/check-dev-attestation.ts

# The enclave reference on its own
./.venv-mock/bin/python docs/reference/enclave_direct_upload.py
```

---

## Safety: this cannot leak into a deployed build

`DEV_ATTESTATION` is `import.meta.env.DEV && import.meta.env.VITE_DEV_ATTESTATION === "1"`. Vite replaces `import.meta.env.DEV` with the literal `false` in production, so the whole branch — and the fetch inside it — is dead-code-eliminated by the minifier. Verify it yourself after a build:

```bash
bun run build
grep -r "enclave/dev/attestation" dist/   # expect: no matches
```

`VITE_TEE_URL` falls back to `https://flowgate.iudx.org.in` when unset, and `.env.local` is never committed. A production build with no env file behaves exactly as before.

`VITE_DEV_ACCESS_TOKEN` is gated the same way, so a token can never be baked into a deployed bundle through it. Verify after a build:

```bash
grep -r "VITE_DEV_ACCESS_TOKEN" dist/    # expect: no matches
```

Still treat the token as a live credential while it's in `.env.local` — it is a real session for whoever issued it.

The stub also deliberately dispatches the same `setVerified` action with claims in the real MAA shape rather than setting the public key directly, so `extractPublicKeyFromJwtClaims` and `useTeePublicKey` run exactly as they do in production. If that claim shape ever changes, local dev breaks too — which is what you want.

---

## What the mock does and does not do

**Does:** real AES-256-GCM and RSA-OAEP, real chunk authentication, real digest verification, real ownership checks, real limits, and the real output container format.

**Does not:** validate JWTs (any Bearer token is accepted, subject read from the payload if present), run an actual anonymisation pipeline (it copies the input through), or write to Azure Blob (outputs stay in a temp dir). Do not mistake it for the middleware — the real one must validate properly.
