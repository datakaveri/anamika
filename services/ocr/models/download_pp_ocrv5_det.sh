#!/usr/bin/env bash
# Download PP-OCRv5_server_det (text-line detection) at the exact pinned version (see versions.lock), then verify SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download PP-OCRv5_server_det
