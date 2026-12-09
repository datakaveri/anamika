#!/usr/bin/env bash
# Download PaddleOCR-VL-1.6 (text reader for the / flow) at the exact pinned version (see versions.lock), then verify SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download paddleocr-vl-1.6
