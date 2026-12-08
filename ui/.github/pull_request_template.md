## What this changes

<!-- One or two sentences. What behaviour is different after this merges? -->

## Why

<!-- The problem being solved. Link an issue if there is one. -->

## How it was verified

<!-- Delete what does not apply. -->

- [ ] `bunx tsc --noEmit` passes
- [ ] `bun run build` passes
- [ ] `bun test` — no *new* failures (21 are known to fail; see .github/workflows/ci.yml)
- [ ] Driven through the browser UI, not only tests or a scripted client

## Deployment impact

<!-- Does this change what gets deployed, or need an env var, CORS entry or
     infrastructure change? Say so here, or write "none". -->

- Branch this targets: <!-- master (live) / release/anamika-golive (new architecture) -->
- New or changed `VITE_*` settings: <!-- none, or list them -->
