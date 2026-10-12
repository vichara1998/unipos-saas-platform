@echo off
cd /d "%~dp0"
echo Close the running UniPOS server first. Press Ctrl+C in its terminal.
echo This resets only your local demo logins; products and orders are preserved.
pause
if not exist node_modules (
  echo Run start-demo.cmd first to install dependencies and create the demo.
  pause
  exit /b 1
)
node --env-file=.env scripts/reset-demo.mjs
if errorlevel 1 (
  echo Recovery failed. Read the error above. Keep the server closed while resetting.
)
pause
