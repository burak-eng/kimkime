@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Kimkime - internete acik

if not exist node_modules (
  echo Ilk kurulum yapiliyor...
  call npm install
)

if not exist tools\cloudflared.exe (
  echo Cloudflare tunel programi indiriliyor (bir kereligine)...
  if not exist tools mkdir tools
  curl -L -o tools\cloudflared.exe https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
)

echo.
echo  Kimkime sunucusu ayri pencerede baslatiliyor...
start "Kimkime sunucu" cmd /k "set TRUST_PROXY=1&& set SECURE_COOKIES=1&& npm start"
timeout /t 3 >nul

echo.
echo  ============================================================
echo   Birazdan asagida  https://....trycloudflare.com  seklinde
echo   bir adres cikacak. O adresi arkadaslarina gonder.
echo   Bu pencere ve bilgisayar acik oldugu surece herkes girebilir.
echo   Kapatmak icin bu pencereyi ve "Kimkime sunucu" penceresini kapat.
echo  ============================================================
echo.
tools\cloudflared.exe tunnel --no-autoupdate --url http://localhost:3200
pause
