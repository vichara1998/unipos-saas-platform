@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.12+ or 24 first, then run this file again.
  pause
  exit /b 1
)
call npm ci
if errorlevel 1 goto failed
call npm run setup
if errorlevel 1 goto failed
echo.
echo Open http://localhost:3001 after the server starts.
echo Your generated sign-in credentials are above or in your private .env file.
echo.
call npm run demo
if errorlevel 1 goto failed
exit /b 0
:failed
echo Startup failed. Read the message above and the README.md setup guide.
pause
exit /b 1
