@echo off
REM First-time setup for elevyn.log (installs local dependencies).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-elevyn.ps1" %*
