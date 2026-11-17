#!/usr/bin/env bash
# Download te_PP-OCRv5_mobile_rec (Telugu line recogniser, Telangana land-records flow) at the pinned version, then verify SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download te_PP-OCRv5_mobile_rec
