@echo off
REM Single-command launcher for elevyn.log (double-click or run from a terminal).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-elevyn.ps1" %*
