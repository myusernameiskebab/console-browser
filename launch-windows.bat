@echo off
rem Console Browser launcher for Windows. Needs Node.js 20+ and Firefox.
cd /d "%~dp0"
if not exist node_modules\web-ext (
  echo Installing launcher dependencies...
  call npm install || goto :error
)
node scripts\launch.mjs %*
goto :eof
:error
echo Install failed. Is Node.js installed? https://nodejs.org/
pause
