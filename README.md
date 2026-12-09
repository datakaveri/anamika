<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/anamika-logo-dark.png">
    <img src="docs/assets/anamika-logo.png" alt="Anamika" width="220">
  </picture>
</p>

# Anamika

Monorepo of the live anonymisation platform (anamika.iudx.org.in, spider.p3dx.iudx.org.in).

| Folder | What it is |
|---|---|
| `ui/` | Browser UI (SPIDEr) |
| `services/middleware/` | BufferMiddleware: job API, attestation, TEE fleet scheduler |
| `services/auth/` | p3dx-aaa auth backend (auth.p3dx.iudx.org.in) |
| `services/llm/` | Privacy Assistant LLM service |
| `services/ocr/` | Document OCR + PII masking |
| `enclave/se-manager/` | Enclave manager running on the TEE fleet |
| `enclave/compose/` | Per-job compose files the TEEs fetch |
| `apps/skald/` | SKALD k-anonymity engine |
| `apps/dicom/` | DICOM de-identification (skald-dicom) |
| `apps/image/` | Image de-identification (skald-image) |
| `apps/ner/` | NER and skald-fta |
| `apps/dp/` | Differential privacy app |

How it was assembled, what each folder came from, and what is not wired up yet: [docs/IMPORT.md](docs/IMPORT.md).
Running systems still deploy from the original repos until the mirrors described there exist.
