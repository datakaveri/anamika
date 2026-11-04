#!/usr/bin/env bash
# Start Chandra 2 (datalab-to/chandra-ocr-2) in vLLM as an OpenAI-compatible server on :8002.
# This is what the /chandra flow calls (CHANDRA_URL, default http://localhost:8002/v1/chat/completions).
#
# Same image and vLLM flags as the original deployment, with two additions to guarantee the
# exact versions: the image is pinned by digest (vllm/vllm-openai v0.26.0) and the model is
# pinned to its commit and loaded offline from $CHANDRA_HF_HOME (run models/download_chandra2.sh first).
#
#   deploy/start_chandra2.sh            # refuses if a container named chandra-ocr-2 already exists
#   deploy/start_chandra2.sh --replace  # stop and remove the existing container first
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh

NAME=${CHANDRA_CONTAINER:-chandra-ocr-2}
PORT=${CHANDRA_PORT:-8002}
IMAGE=vllm/vllm-openai@sha256:ffb2d59b1c059a5bd8d781320c9f5189de8293693b7d95da54befddaa54abf52   # v0.26.0
REVISION=af93b47dba1b47b6640c86ccf487ed2260ab9a09

if docker inspect "$NAME" >/dev/null 2>&1; then
  if [ "${1:-}" != --replace ]; then
    echo "container '$NAME' already exists - not touching it. Use --replace to recreate it." >&2
    exit 1
  fi
  docker stop "$NAME" >/dev/null && docker rm "$NAME" >/dev/null
fi

python models/fetch_models.py verify chandra-ocr-2

docker run -d \
  --name "$NAME" \
  --restart always \
  --gpus all \
  -p "$PORT":8002 \
  --shm-size=64m \
  -e HF_HUB_OFFLINE=1 \
  -v "$CHANDRA_HF_HOME":/root/.cache/huggingface \
  "$IMAGE" \
  --model datalab-to/chandra-ocr-2 \
  --revision "$REVISION" \
  --served-model-name chandra-ocr-2 \
  --port 8002 \
  --dtype bfloat16 \
  --max-model-len 18000 \
  --max-num-seqs 64 \
  --gpu-memory-utilization 0.4 \
  --enable-prefix-caching \
  --mm-processor-kwargs '{"min_pixels": 3136, "max_pixels": 6291456}' \
  --max-num-batched-tokens 8192 \
  --no-enforce-eager

echo "started $NAME; first start takes a few minutes. Check: curl -s localhost:$PORT/v1/models"
