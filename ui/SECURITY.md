# Security Policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting on this repository
(**Security → Report a vulnerability**), which opens a private advisory visible
only to the maintainers. If that is unavailable to you, contact a maintainer
directly rather than filing an issue.

Please include what you were able to do, the steps to reproduce it, and the
branch or deployed URL you saw it on.

## Supported branches

| Branch | Status |
| --- | --- |
| `master` | Deployed. Security fixes land here first. |
| `release/anamika-golive` | Active development, staging only. |

Fixes that apply to both must be landed on both — the branches are not merged
into one another automatically.

## What this application handles

This is a browser front end for de-identification workflows. It routinely
handles datasets that are sensitive before they are anonymised, so take
particular care with anything that could cause input data, configuration, or
tokenisation keys to leave the page by an unintended route.

Points worth extra scrutiny in review:

- Anything that sends data to an origin other than the configured middleware,
  OCR service, or orchestrator.
- Anything that logs, stores, or serialises dataset contents or keys —
  including to `localStorage`, `IndexedDB`, or the console.
- Anything that weakens the attestation checks performed before keys are
  released on the Anamika path.
- Dependencies pulled into the browser bundle.

## Known accepted risks

The `/server` directory holds a legacy Flask helper service. It is still in the
repository and still reports dependency alerts. Treat it as unmaintained and do
not add to it.
