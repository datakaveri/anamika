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

## Product Snapshot

### Platform Landing

![SPIDEr Landing](Screensnaps(SPIDEr)-20260330T070059Z-1-001/Screensnaps(SPIDEr)/Screenshots/Landing%20Page.png)

### De-identification Choice

![Choose De-identification](Screensnaps(SPIDEr)-20260330T070059Z-1-001/Screensnaps(SPIDEr)/Screenshots/Choose%20De-identification.png)

### Configuration and Output

![Anonymization Config](Screensnaps(SPIDEr)-20260330T070059Z-1-001/Screensnaps(SPIDEr)/Screenshots/Anon%20config.png)

![DP Mean Output](Screensnaps(SPIDEr)-20260330T070059Z-1-001/Screensnaps(SPIDEr)/DP/Mean%20output.png)

![Anonymization Output](Screensnaps(SPIDEr)-20260330T070059Z-1-001/Screensnaps(SPIDEr)/Screenshots/Anon%20output.png)

### Run History

![Run History](Screensnaps(SPIDEr)-20260330T070059Z-1-001/Screensnaps(SPIDEr)/Screenshots/History.png)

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

- The app is accessible before login (no forced redirect).
- `Launch SPIDEr` is disabled for unauthenticated users.
- On hover (while disabled), users see: `Please login first`.
- `SPIDEr Overview` is always accessible.
- Navbar shows `Login` before authentication.
- Login redirects to:
  - `https://login.p3dx.iudx.org.in/?redirect_uri=<current-origin>/`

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

## Demo Glimpse

<video src="Screen%20Recordings-20260330T070057Z-1-001/Screen%20Recordings/DP.webm" controls width="920"></video>

## Flask server (optional local backend)

```zsh
cd server
source venv/bin/activate
flask --app scripts/app.py run
```

## Docker Compose

Build:

```zsh
cd setup
docker-compose build
```

Run:

```zsh
docker-compose up -d
```

Stop and remove containers/volumes:

```zsh
docker-compose down -v
```
