# SPIDEr UI — live (standard flow)

<p align="center">
  <img src="src/assets/images/CDPG.png" alt="CDPG" height="64" />
  &nbsp;&nbsp;&nbsp;
  <img src="src/assets/images/logo.png" alt="SPIDEr" height="64" />
</p>

<p align="center">
  UI for SPIDEr de-identification workflows (K-anonymisation + Differential Privacy),
  including secure TEE flow visualisation and output analysis.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-DEPLOYED-16a34a" alt="deployed" />
  <img src="https://img.shields.io/badge/Bun-Frontend-black?logo=bun" alt="bun" />
  <img src="https://img.shields.io/badge/React-TypeScript-3178C6?logo=typescript&logoColor=white" alt="react-ts" />
  <img src="https://img.shields.io/badge/MUI-UI-007FFF?logo=mui&logoColor=white" alt="mui" />
  <img src="https://img.shields.io/badge/TEE-Enabled-0f766e" alt="tee" />
</p>

---

> **This is the branch that is deployed.** It serves both
> `spider.p3dx.iudx.org.in` and `anamika.iudx.org.in` out of the `ui4spyderr`
> storage account, behind Front Door.
>
> If you are looking for the confidential-compute rewrite, it is not here —
> see the `release/anamika-golive` branch.

## Which branch do I want?

| Branch | What it is | Where it runs |
| --- | --- | --- |
| **`release/live`** (this one) | Every job goes to the TEE through the middleware. The flow that has been in production all along. | `spider.p3dx.iudx.org.in`, `anamika.iudx.org.in` |
| `release/anamika-golive` | The Anamika rewrite: jobs are encrypted in the browser and run on the confidential-compute cluster via the Anonymisation Orchestrator. | staging site only |

The two branches share their whole UI shell — wizard, auth, output pages, Dev
OCR. They differ in **where a job is executed**, not in how it is configured.

## How a job runs on this branch

```
Browser ──► Middleware (VITE_TEE_URL) ──► TEE enclave ──► Output Blob
                   ▲                           │
                   └────── MAA attestation ────┘
```

The UI hands the configured job and the data to the middleware, which drives
the enclave and returns the result. Attestation evidence is verified and shown
in the UI. The `/overview` page animates exactly these blocks: `UI`, `MW`,
`TEE`, `MAA`, `Input Blob`, `Key Vault`, `Output Blob`.

There is no `src/anamika/` directory on this branch and no `VITE_ANAMIKA_*`
setting does anything here.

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

## Configuration

Settings come from `.env.local` at build time (Vite inlines them, so a rebuild
is required for any change). The ones that matter most:

| Variable | Purpose |
| --- | --- |
| `VITE_TEE_URL` | Middleware endpoint that fronts the enclave |
| `VITE_OCR_URL` | Document OCR service, used by `/dev/ocr` |
| `VITE_SSO_LOGIN_URL` | Overrides the SSO entry point (see below) |
| `VITE_DEV_MODE_PASSWORD_SHA256` | SHA-256 of the password gating Developer mode. **An empty value silently disables `/dev/ocr`** with "Not configured for this build". |
| `VITE_PRIVACY_ASSISTANT_ENABLED` | Turns the Privacy Assistant on |
| `VITE_DICOM_SHARED_NER` | Routes DICOM free-text through the shared NER model |
| `VITE_AUTH_MOCK` | Local-only auth bypass. Must be `false` for any real build. |

The exact values used for the production bundle are kept with the deployment
notes, not in this repository.

## Deployment

The build is a static site. `dist/` is uploaded to the `$web` container of the
`ui4spyderr` storage account; assets first, then `index.html` and `404.html`
last with an explicit `text/html` content type.

`404.html` is a copy of `index.html`, written by the `spaFallback404` plugin in
`vite.config.ts`. Azure Static Websites serve it for any path that is not a
real file, which is what makes `/overview`, `/publications` and `/docs/*` work
on a refresh or a shared link. Those routes load but answer with HTTP 404; a
Front Door rewrite would be needed to make them 200, and that has not been done.

The pdf.js worker must be uploaded as `text/javascript`. A module worker served
as anything else will not run, and Document OCR's manual mode depends on it.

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
- A page load with no valid token leaves the app logged out. It does **not**
  redirect to SSO; signing in is something the user asks for.
  - It used to redirect, which meant opening the site sent the browser to the
    identity provider before the homepage was painted — the overview and the
    flow diagram were unreachable to anyone without an account, and a login
    screen was the first thing a visitor saw. It also made the logged-out state
    hard to stay in, since the Keycloak session outlives our token and the round
    trip returned a new one immediately.
- `Logout` clears the local session and reloads the logged-out home page. It
  does not end the platform session: Keycloak rejects a `post_logout_redirect_uri`
  back to this app for client `p3dx-aaa`, so a real IdP logout could not return
  the user here. Signing in again therefore may not re-prompt for a password.
  - The logged-out state is remembered in `localStorage` under `auth_signed_out`
    so a reload does not silently sign the user back in. Clicking `Login`
    clears it.
- `Launch SPIDEr` is disabled for unauthenticated users, showing
  `Please login first` on hover.
- `SPIDEr Overview` is always accessible.

## Key UI features

- **SPIDEr Overview** (`/overview`): animated system-flow blocks (`UI`, `MW`,
  `TEE`, `MAA`, `Input Blob`, `Key Vault`, `Output Blob`) with a moving file
  payload between them.
- **Settings**: theme toggle, locked username display, workflow reset, and the
  Developer mode unlock.
- **Run History**: successful runs with date/time and flow type; `View Output`
  reopens the real output UI for a historical run.
- **Output pages**: DP output with per-query tabs and summaries; K-anon output
  with the selected-attribute summary including `k` and the suppression limit.
- **Document OCR** (`/dev/ocr`, Developer mode): redacts PDFs, images and DOCX.
  The `manual` reader renders pages locally and never sends the file anywhere.

## Repository layout

```
src/components/   reusable components and pages
src/pages/        route-level pages, including DevOcr
src/utils/        parsing, redaction and config helpers
src/store/        Redux slices and thunks
server/           legacy Flask helper service (still present, still scanned)
```

Tests live next to what they cover as `*.test.ts(x)` and run under `bun test`.
