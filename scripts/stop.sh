#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$APP_DIR"

node -e "
const fs = require('fs');
const p = 'uploads/.runtime.json';
try {
  const r = JSON.parse(fs.readFileSync(p, 'utf8'));
  process.kill(r.pid);
  try { fs.unlinkSync(p); } catch (_) {}
  console.log('[OK] 已停止局域网快传后台服务 (PID: ' + r.pid + ')');
} catch (_) {
  try { fs.unlinkSync(p); } catch (_) {}
  console.log('[--] 当前没有正在运行的后台服务。');
}
"
