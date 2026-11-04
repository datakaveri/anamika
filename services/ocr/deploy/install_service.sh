#!/usr/bin/env bash
# Install the UI as a systemd service (needs sudo).
#   deploy/install_service.sh [service-name] [port]      defaults: ocr-redact-ui 8090
set -euo pipefail
REPO=$(cd "$(dirname "$0")/.." && pwd)
NAME=${1:-ocr-redact-ui}
PORT=${2:-8090}
UNIT=/etc/systemd/system/$NAME.service

if [ -e "$UNIT" ]; then
  echo "$UNIT already exists - not overwriting. Pick another name: $0 <name> <port>" >&2
  exit 1
fi
sed -e "s|@REPO@|$REPO|g" -e "s|@USER@|$(id -un)|g" -e "s|@PORT@|$PORT|g" \
  "$REPO/deploy/ocr-redact-ui.service.template" | sudo tee "$UNIT" >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now "$NAME"
echo "installed $UNIT; logs: journalctl -u $NAME -f"
