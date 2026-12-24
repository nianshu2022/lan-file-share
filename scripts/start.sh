#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$APP_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[Error] Node.js not found. Please install Node.js >= 18 from https://nodejs.org/"
  exit 1
fi

if [[ "${1:-}" == "--daemon" || "${1:-}" == "-d" ]]; then
  mkdir -p uploads
  nohup node src/index.js > uploads/server.log 2>&1 &
  echo "[OK] LAN File Share started in background (PID: $!, log: uploads/server.log)"
else
  exec node src/index.js --open "$@"
fi
