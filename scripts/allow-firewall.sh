#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  配置防火墙放行局域网快传端口 (TCP 8080-8085 & UDP 5353)"
echo "============================================================"

if command -v ufw >/dev/null 2>&1; then
  sudo ufw allow 8080:8085/tcp
  sudo ufw allow 5353/udp
  echo "[OK] UFW 防火墙已放行 TCP 8080:8085 与 UDP 5353 (mDNS)"
elif command -v firewall-cmd >/dev/null 2>&1; then
  sudo firewall-cmd --permanent --add-port=8080-8085/tcp
  sudo firewall-cmd --permanent --add-port=5353/udp
  sudo firewall-cmd --reload
  echo "[OK] firewalld 已放行 TCP 8080-8085 与 UDP 5353 (mDNS)"
elif [[ "$(uname -s)" == "Darwin" ]]; then
  NODE_BIN="$(command -v node)"
  sudo /usr/libexec/ApplicationFirewall/socketfilterfw --add "$NODE_BIN"
  sudo /usr/libexec/ApplicationFirewall/socketfilterfw --unblockapp "$NODE_BIN"
  echo "[OK] macOS 应用防火墙已放行 Node.js 入站连接"
else
  echo "[提示] 未检测到 ufw / firewalld，请手动在系统防火墙放行 TCP 8080-8085。"
fi
