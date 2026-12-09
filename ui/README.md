# SPIDEr UI — Anamika (confidential compute)

<p align="center">
  <img src="src/assets/images/CDPG.png" alt="CDPG" height="64" />
  &nbsp;&nbsp;&nbsp;
  <img src="src/assets/images/logo.png" alt="SPIDEr" height="64" />
</p>

<p align="center">
  The Anamika architecture: data is encrypted in the browser and anonymised
  inside confidential compute, with the keys released only against attestation.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-NOT%20LIVE-b45309" alt="not live" />
  <img src="https://img.shields.io/badge/Bun-Frontend-black?logo=bun" alt="bun" />
  <img src="https://img.shields.io/badge/React-TypeScript-3178C6?logo=typescript&logoColor=white" alt="react-ts" />
  <img src="https://img.shields.io/badge/MUI-UI-007FFF?logo=mui&logoColor=white" alt="mui" />
  <img src="https://img.shields.io/badge/Confidential-Compute-6d28d9" alt="cc" />
</p>

---

> **This branch is not what production serves.** It runs on the staging site
> only. `spider.p3dx.iudx.org.in` and `anamika.iudx.org.in` are served from the
> `release/live` branch.
>
> The go-live on 2026-12-07 was reverted the next day, and development of this
> architecture moved to a dedicated staging host.

## Which branch do I want?

| Branch | What it is | Where it runs |
| --- | --- | --- |
| `release/live` | Every job goes to the TEE through the middleware. The flow that has been in production all along. | `spider.p3dx.iudx.org.in`, `anamika.iudx.org.in` |
| **`release/anamika-golive`** (this one) | Jobs are packed and encrypted in the browser, uploaded straight to Blob storage, and run on the confidential-compute cluster via the Anonymisation Orchestrator. | staging site only |

Everything outside `src/anamika/` is shared with `release/live` — the same
wizard, auth, output pages and Dev OCR. What changes is **where a job executes**.

## How a job runs on this branch

```
Browser                          AO (CVM)                Confidential cluster
   │                                │                             │
   │ 1. attest AO, check MAA issuer │                             │
   │───────────────────────────────►│                             │
   │ 2. pack + encrypt bundle       │                             │
   │    (WebCrypto, HKDF, AAD)      │                             │
   │ 3. direct Blob upload via SAS  │                             │
   │═══════════════════════════════════════════════►  Blob        │
   │ 4. release keys, submit job    │                             │
   │───────────────────────────────►│────────────────────────────►│
   │ 5. decrypting download         │                      Spark / SKALD
   │◄═══════════════════════════════════════════════             │
```

No key is sent until the AO's attestation has been verified against a pinned
MAA issuer **and** a pinned VM identity. The browser never hands plaintext to
an intermediary: the bundle is sealed before it leaves the page.

### What lives where

| Path | Responsibility |
| --- | --- |
| `src/anamika/ao/` | AO client for every `ao.yaml` route; attestation and policy checks before any key is released |
| `src/anamika/bundle/` | Bundle format v1 — WebCrypto seal/open, HKDF, AAD, OAEP key wrap, manifest and summary schemas |
| `src/anamika/prep/` | Data preparation in a Web Worker: row-boundary CSV splitting, Excel sheets, folders, table headers |
| `src/anamika/transfer/` | Direct Blob upload with SAS, per-object progress, resume after reload (IndexedDB), decrypting download |
| `src/anamika/registry/` | Per-column key choice, saved keys and vaults, reversal, and the explore-`k` grid |
| `src/anamika/flowB/` | Flow B — data the owner already has in their own Blob container |
| `src/anamika/jobFlow.ts` | Decides, per application, whether a job takes the AO path or today's middleware path |

## Configuration

This branch is **off by default**. With none of the variables below set it
behaves exactly like `release/live`, routing every job through the middleware.

| Variable | Purpose |
| --- | --- |
| `VITE_ANAMIKA_APPS` | Comma-separated applications that take the AO path, e.g. `kanon,fhir_bundle,nested_json,skald_dicom,skald_image`. Anything not listed keeps the middleware path. |
| `VITE_ANAMIKA_AO_URL` | Anonymisation Orchestrator endpoint |
| `VITE_ANAMIKA_AO_MAA_ISSUER` | MAA issuer the AO's attestation must come from. Pinned separately from the TEE fleet issuer. |
| `VITE_ANAMIKA_AO_VM_ID` | The AO VM identity the attestation must name. Changes only if the VM is recreated. |
| `VITE_ANAMIKA_NER` | Allows NER jobs on the AO path |

Two deliberate exceptions:

- **`dp` never takes the AO path.** It is listed in `DEFERRED_APPS` and always
  uses the middleware, even if named in `VITE_ANAMIKA_APPS`.
- **Reversal (`detokenize`)** is offered only when listed explicitly. It is not
  an application the wizard routes, and stays off until it works on the AO path.

Setting `VITE_ANAMIKA_AO_URL` alone changes nothing for users — an application
must also appear in `VITE_ANAMIKA_APPS`. The functions take these as
parameters, defaulting to the build-time environment, so the default-off
behaviour is testable.

All `release/live` settings (`VITE_TEE_URL`, `VITE_OCR_URL`,
`VITE_SSO_LOGIN_URL`, `VITE_DEV_MODE_PASSWORD_SHA256`, …) apply here too.

## Operational notes

- A job on the AO path needs the shared confidential cluster to be up. Outside
  its team's windows those jobs fail — that is the cluster being off, not a
  bug in this branch.
- The staging site needs its origin on the AO's `AO_ALLOWED_ORIGINS`, on the
  auth backend's CORS and SSO return allow-lists, and on the middleware's CORS
  list. A new host fails at login until all three are updated.
- Before calling this branch ready, run one real job **through the browser UI**.
  Scripted clients bypass the upload Worker and have missed real defects that
  only the browser path hits.

## Getting started

Before starting, [install Bun](https://bun.sh/docs/installation).

```zsh
bun install     # install dependencies
bun run dev     # run the UI at http://localhost:5173
bun run build   # production build into dist/
bunx tsc --noEmit   # type check
bun test        # unit + integration tests
```

Port `5173` is not optional for local work against the real services — the
middleware's CORS allow-list names that exact origin.

## Authentication and login behaviour

- Login has one entry point, the Navbar `Login` button:
  `https://auth.p3dx.iudx.org.in/p3dx/sso/login`, which bounces to the IUDX
  platform login (`platform.iudx.io`, Keycloak realm `iudx`) and returns the
  token to this app in the URL fragment.
  - The route builds its own callback and PKCE state, so appending a
    `redirect_uri` does nothing — where the browser lands after login is
    configured on the auth backend. That is also why the round trip cannot
    return to `localhost`.
  - Override with `VITE_SSO_LOGIN_URL` in `.env.local`.
  - The UI does not send `return_to`. A staging host therefore needs the auth
    backend to allow its origin, or logins come back to production.
- A page load with no valid token leaves the app logged out. It does **not**
  redirect to SSO; signing in is something the user asks for.
- `Logout` clears the local session and reloads the logged-out home page. It
  does not end the platform session: Keycloak rejects a `post_logout_redirect_uri`
  back to this app for client `p3dx-aaa`. The logged-out state is remembered in
  `localStorage` under `auth_signed_out`, and clicking `Login` clears it.
- `Launch SPIDEr` is disabled for unauthenticated users; `SPIDEr Overview` is
  always accessible.

## Key UI features

Everything on `release/live`, plus:

- **Confidential job page**: per-application switch, attestation evidence, and
  the job's steps shown as it runs.
- **Saved keys and vaults**: per-column key choice, reusable token vaults, and
  reversal where the application supports it.
- **Explore-`k` grid**: compare `k` values before committing to one.
- **Resumable uploads**: block uploads with per-object progress, surviving a
  reload via IndexedDB and a fresh SAS on return.
- **Flow B**: run against data already in the owner's own Blob container.
