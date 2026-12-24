@echo off
chcp 65001 >nul
title Allow Firewall Port 8080-8085 & mDNS 5353
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall delete rule name="LAN File Share (TCP 8080-8085)" >nul 2>&1
netsh advfirewall firewall add rule name="LAN File Share (TCP 8080-8085)" dir=in action=allow protocol=TCP localport=8080-8085 profile=any
netsh advfirewall firewall delete rule name="LAN File Share mDNS (UDP 5353)" >nul 2>&1
netsh advfirewall firewall add rule name="LAN File Share mDNS (UDP 5353)" dir=in action=allow protocol=UDP localport=5353 profile=any
node -e "console.log('\n============================================================\n  \u5df2\u6210\u529f\u5728 Windows \u9632\u706b\u5899\u653e\u884c TCP 8080-8085 \u4e0e UDP 5353 (mDNS)\uff01\n  \u540c\u4e8b\u8fde\u63a5\u540c\u4e00 Wi-Fi \u6216\u7535\u8111\u70ed\u70b9\u5373\u53ef\u6b63\u5e38\u8bbf\u95ee\u3002\n============================================================\n')"
pause
