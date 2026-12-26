@echo off
setlocal DisableDelayedExpansion
echo NAXX Patch Manager - synthetic local review only
echo Do not enter actual unpublished patch notes.
if /i "%~1"=="check" goto check
if not "%~1"=="" exit /b 2
powershell.exe -NoLogo -NoProfile -File "%~dp0Start-Patch-Manager-Review.ps1"
set "NAXX_EXIT=%ERRORLEVEL%"
if not "%NAXX_EXIT%"=="0" echo Review launcher stopped. Read the message above; do not run as administrator or bypass Windows policy.
pause
exit /b %NAXX_EXIT%
:check
powershell.exe -NoLogo -NoProfile -File "%~dp0Start-Patch-Manager-Review.ps1" -CheckOnly
exit /b %ERRORLEVEL%
