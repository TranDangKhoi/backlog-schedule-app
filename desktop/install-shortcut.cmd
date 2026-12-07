@echo off
rem Double-click this file to (re)create the "Backlog Scheduler" desktop shortcut.
rem Same as: pnpm desktop:install
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-shortcut.ps1"
if errorlevel 1 (
  echo.
  echo Something went wrong. See the message above.
)
echo.
pause
