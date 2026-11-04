#!/usr/bin/env bash
# Download devanagari_PP-OCRv5_mobile_rec (Hindi line recogniser) at the exact pinned version (see versions.lock), then verify SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download devanagari_PP-OCRv5_mobile_rec
