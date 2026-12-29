#!/bin/bash
# Builds the three images and packs them with the install files, for a server without internet.
#   ./make-bundle.sh <P3DX-LLM-Service checkout> <UI checkout> [output folder]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../.." && pwd)
llm=$(cd "$1" && pwd); ui=$(cd "$2" && pwd); out=${3:-$PWD}
docker build -f "$repo/services/standalone/Dockerfile" -t anamika-server:nha "$repo" &
docker build -t anamika-assistant:nha "$llm" &
docker build -f "$ui/Dockerfile.standalone" -t anamika-ui:nha "$ui" &
for _ in 1 2 3; do wait -n; done
d=$(mktemp -d); b=$d/anamika-nha; mkdir -p "$b/certs"
cp "$here/docker-compose.yml" "$here/.env.example" "$here/README.md" "$b/"; cp -r "$here/settings" "$here/k8s" "$b/"
docker save anamika-server:nha anamika-assistant:nha anamika-ui:nha | gzip > "$b/images.tar.gz"
(cd "$b" && sha256sum images.tar.gz docker-compose.yml .env.example README.md settings/* k8s/* > SHA256SUMS)
tar czf "$out/anamika-nha.tar.gz" -C "$d" anamika-nha; rm -rf "$d"
ls -lh "$out/anamika-nha.tar.gz"
