#!/usr/bin/env bash
# Download PP-DocLayoutV3 (layout blocks) at the exact pinned version (see versions.lock), then verify SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download PP-DocLayoutV3
