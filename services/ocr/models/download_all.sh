#!/usr/bin/env bash
# Download every model the UI process needs (~3.9 GB).  Add --with-chandra to also fetch Chandra 2 (~10.6 GB).
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download "$([ "${1:-}" = --with-chandra ] && echo all+chandra || echo all)"
