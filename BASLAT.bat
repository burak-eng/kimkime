@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo Ilk kurulum yapiliyor...
  call npm install
)
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3200"
call npm start
pause
