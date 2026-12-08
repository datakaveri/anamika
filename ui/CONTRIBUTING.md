# Contributing

## Branches

This repository has two long-lived branches. Pick the right one before you start.

| Branch | What it is | Where it runs |
| --- | --- | --- |
| `master` | The deployed code: the standard flow, where every job goes to the TEE through the middleware. | `spider.p3dx.iudx.org.in`, `anamika.iudx.org.in` |
| `release/anamika-golive` | The Anamika architecture: jobs encrypted in the browser and run on the confidential-compute cluster. | staging site only |

Branch from the one you are changing and open a pull request back into it.
A fix that belongs in both needs to land in both — they are not merged into
one another automatically, and a change made on only one of them will silently
disappear the next time the other is built.

### Naming

```
feat/<short-description>      a new capability
fix/<short-description>       a bug fix
chore/<short-description>     tooling, dependencies, config
docs/<short-description>      documentation only
refactor/<short-description>  no behaviour change
test/<short-description>      tests only
```

Lowercase, words separated by hyphens.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`.

Write the summary as what the change *does*, in the present tense, and use the
body for why it was needed and anything a future reader would otherwise have to
rediscover.

**Commits must be signed.** Every commit in this repository carries a
signature, and GitHub shows them as Verified. Set signing up once:

```bash
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git config --global commit.gpgsign true
```

Then add that public key to GitHub as a **signing key** (Settings → SSH and GPG
keys → New SSH key → key type *Signing key*). An authentication key alone will
not make commits show as Verified.

Do not add co-author or tool-attribution trailers to commit messages.

## Local development

```bash
bun install
bun run dev        # http://localhost:5173
```

Port `5173` is not optional when working against the real services — the
middleware's CORS allow-list names that exact origin.

Before opening a pull request:

```bash
bunx tsc --noEmit  # must pass
bun run build      # must pass
bun run lint       # see "Known broken" below
bun test           # see "Known broken" below
```

## Known broken

Two checks report real, pre-existing problems. CI runs them but does not block
on them. Do not add to either; fixing them is welcome.

- **Lint** — `.eslintrc.cjs` used to define `extends`, `plugins` and `rules`
  twice. JavaScript keeps the last definition, so the TypeScript and React
  configs were silently discarded and lint checked almost nothing. The
  duplication is fixed; the roughly 388 problems it was hiding are not.
- **Tests** — 21 of 561 fail because `bun test` cannot resolve Vite's `?worker`
  import suffix. That is a test-runner gap, not broken product code.

## Configuration

All settings are `VITE_*` variables read at build time, so **a rebuild is
required for any change** — there is no runtime configuration. Copy
`.env.example` to `.env.local` and fill it in. Never commit `.env.local`.

Two that cause confusing failures if you get them wrong:

- `VITE_DEV_MODE_PASSWORD_SHA256` — empty silently disables `/dev/ocr`, which
  then reports "Not configured for this build".
- `VITE_AUTH_MOCK` — must be `false` for anything but local work.

## Testing changes that touch a job

Run at least one real job **through the browser UI** before calling a change
ready. Scripted clients bypass the upload Worker, and have previously missed
defects that only the browser path hits.
