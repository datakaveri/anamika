# How this monorepo was built (2026-12-09)

One repo for the live anonymisation platform (anamika.iudx.org.in / spider.p3dx.iudx.org.in).
Built by `scripts/import/import.py` from read-only clones; **no source repository was changed**.
The source repos still exist and are what running systems use today (see "Not done yet").

## Sources

| Folder | Source repo (datakaveri/…) | Branch | Commit | History-only blobs ≥ 2 MB dropped |
|---|---|---|---|---|
| `ui/` | SPIDEr-ui | master | e74abd1 | 6 |
| `services/middleware/` | p3dx-buffer-middleware | main | 35dde4f | 0 |
| `services/auth/` | p3dx-aaa | p3dx-aaa-spider-endpoints | 3778aea | 0 |
| `services/llm/` | P3DX-LLM-Service | main | ee3a149 | 0 |
| `services/ocr/` | ocr-pipeline | land-records-telangana + f3ea03a | f3ea03a | 0 |
| `enclave/se-manager/` | P3DX-SE-manager | fleet/multi-tee | b974095 | 1 |
| `enclave/compose/` | Docker-Compose | main | 66d256c | 0 |
| `apps/skald/` | k-anonymisation | main | bdd1533 | 10 |
| `apps/dicom/` | DICOM-deidentifier | main | cd09b39 | 0 |
| `apps/image/` | Image-deidentification | main | dcf220e | 3 |
| `apps/ner/` | Grievance-data-anonymization | main | 1837e32 | 0 |
| `apps/dp/` | differential-privacy | sample-exploration | d339689 | 22 |

History was rewritten so every path sits under its folder; `git log -- <folder>` shows the full
history of each component. Commit signatures from the old history do not survive the rewrite.
Dropped blobs were never present in the imported code (committed virtualenvs, old datasets,
screenshots, sample DICOMs); the original repos still have them.

## Live code that was in no git branch (snapshot commits on `main`)

| Folder | Where it came from |
|---|---|
| `services/middleware/` | BufferMiddleware-CVM `~/p3dx-buffer-middleware` — code edited in place since 35dde4f (10 files differ, 4 exist only on the VM). Left out: `keys/`, `DPconfig.json`, `fleet.json`, `.venv`, backups, the compiled AttestationClient. |
| `services/auth/` | AuthVM `~/p3dx-aaa-local` — 5 edited and 5 new files on top of 3778aea. Left out: `.env` and its backups. |
| `services/ocr/` | OCRPipeline VM `/data/ocr-redact` — commit f3ea03a that never reached GitHub (in history) plus 2 edited files. |
| `apps/dp/` | The live DP image `ghcr.io/kailash-reddy/differential-privacy:latest` (built 2026-09-08). Its source was in no branch; extracted from the image's `COPY . .` layer, including the configs and synthetic demo data it runs with. |

Not checked against a VM: `services/llm/` (AnonAgent and P3DX-LLM-Service VMs were off).

## Branches and tags

- `main` — the live platform.
- `anamika-compute` — the new architecture (on hold): `ui/` from SPIDEr-ui `release/anamika-golive`;
  `apps/skald|dicom|image|ner/` from each repo's `feat/anamika-compute`.
- `ner/release/skald-fta-v1.4` — `apps/ner/` as released in skald-fta v1.4.0.
- Tags carry a component prefix: `skald-v4.1.0`, `skald-dicom-v2.0.0`, `skald-image-v2.2.0`, `skald-fta-v1.4.0`, …

## How to check it

For each row above, `git rev-parse main:<folder>` equals the source branch's tree
(`git rev-parse <commit>^{tree}` in the source repo), except the four snapshot folders, whose
files match the live copies byte for byte. `enclave/se-manager/` equals b974095, the code the TEEs
run, so its PCR15 file set is unchanged.

## Found while importing (pre-existing, in the public source repos)

- P3DX-SE-manager history (branches FL-Client, FL-Server, P3DX-174-…; commits from Aug–Sep 2024)
  contains a GitHub personal access token in `config.json`. Confirm it is revoked.
- p3dx-aaa contains a Keycloak client secret and test passwords in test scripts. Checked by hash:
  it is **not** the secret the live auth service uses.
- `ui/src/environments/environments.ts` holds a Basic-auth credential for authenclave; it ships to
  every browser in the UI bundle.

## Not done yet (each needs a separate decision)

- Public mirrors: running systems still fetch from the old public repos (TEEs: Docker-Compose
  `main` compose files, P3DX-SE-manager `fleet/multi-tee`; anonymous GHCR pulls). Until mirrors are
  set up, changes to `enclave/` and `apps/` here do not reach production.
- CI per folder, image builds with prefixed tags, UI deploy workflows.
- Archiving the source repos.
