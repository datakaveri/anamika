#!/usr/bin/env bash
# Check downloaded models against versions.lock (SHA-256 + size).  Add --with-chandra to include Chandra 2.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py verify "$([ "${1:-}" = --with-chandra ] && echo all+chandra || echo all)"
