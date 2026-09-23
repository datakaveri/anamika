# SPIDEr UI - IUDX DP Pipeline (Version 2)

<p align="center">
  <img src="src/assets/images/CDPG.png" alt="CDPG" height="64" />
  &nbsp;&nbsp;&nbsp;
  <img src="src/assets/images/logo.png" alt="SPIDEr" height="64" />
</p>

<p align="center">
  UI for SPIDEr de-identification workflows (K-anonymization + Differential Privacy), including secure TEE flow visualization and output analysis.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Bun-Frontend-black?logo=bun" alt="bun" />
  <img src="https://img.shields.io/badge/React-TypeScript-3178C6?logo=typescript&logoColor=white" alt="react-ts" />
  <img src="https://img.shields.io/badge/MUI-UI-007FFF?logo=mui&logoColor=white" alt="mui" />
  <img src="https://img.shields.io/badge/TEE-Enabled-0f766e" alt="tee" />
</p>

---

Before starting, [install Bun](https://bun.sh/docs/installation).

## Install dependencies

```zsh
bun install
```

## Run the UI (dev)

```zsh
bun run dev
```

Open `http://localhost:5173`.

## Build for deployment

```zsh
bun run build
```

## Run type checks

```zsh
bunx tsc --noEmit
```

## Authentication and Login Behavior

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
- `Launch SPIDEr` is disabled for unauthenticated users.
- On hover (while disabled), users see: `Please login first`.
- `SPIDEr Overview` is always accessible.
- Navbar shows `Login` before authentication.

## Key UI Features

- **SPIDEr Overview page** (`/overview`):
  - animated system-flow blocks (`UI`, `MW`, `TEE`, `MAA`, `Input Blob`, `Key Vault`, `Output Blob`)
  - moving file payload animation between blocks
- **Settings page**:
  - theme toggle (`light/dark`)
  - locked username display
  - workflow reset action
- **Run History page**:
  - stores successful runs with date/time and flow type
  - `View Output` opens the actual output UI for that historical run
- **Output pages**:
  - DP output with per-query tabs and summaries
  - K-anon output with selected-attribute summary, including `k` and suppression limit
