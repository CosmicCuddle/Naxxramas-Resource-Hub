@echo off
setlocal
cd /d "%~dp0..\.."
where git >nul 2>&1
if errorlevel 1 (
  echo Git for Windows is required. No software has been installed.
  goto finish
)
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22 or newer is required. No software has been installed.
  goto finish
)
git cat-file -e "c898f0f9a057f492608ad6d2d0b24cb2e8c6497b^{commit}" 2>nul
if errorlevel 1 (
  echo The pinned website history is missing. Use a full Git checkout, not a source ZIP.
  goto finish
)
node -e "if(Number(process.versions.node.split('.')[0])<22)process.exit(1)"
if errorlevel 1 (
  echo Node.js 22 or newer is required.
  goto finish
)
echo Preparing the local read-only Naxxramas preview...
node tools\website-revamp\local-review.cjs
:finish
echo.
pause
endlocal
