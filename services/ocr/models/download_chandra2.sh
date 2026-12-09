#!/usr/bin/env bash
# Download Chandra 2 (datalab-to/chandra-ocr-2, served by vLLM for the /chandra flow) into $CHANDRA_HF_HOME at the exact pinned version (see versions.lock), then verify SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
exec python models/fetch_models.py download chandra-ocr-2
