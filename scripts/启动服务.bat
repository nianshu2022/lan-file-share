@echo off
chcp 65001 >nul
title LAN File Share
cd /d "%~dp0\.."
where node >nul 2>nul
if errorlevel 1 (
  echo [Error] Node.js not found: https://nodejs.org/
  pause
  exit /b 1
)
node src/index.js --open
pause
