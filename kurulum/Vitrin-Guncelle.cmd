@echo off
chcp 65001 >nul
title Vitrin guncelleniyor
cd /d "%~dp0vitrin"
echo Vitrin kapatiliyor...
taskkill /im Vitrin.exe /f >nul 2>&1
timeout /t 2 >nul
echo Derleniyor...
powershell -NoProfile -ExecutionPolicy Bypass -Command "& '.\build.ps1' -Version 1.3.0 *>&1 | Tee-Object -FilePath '..\vitrin-kurulum.log'"
if not exist Vitrin.exe goto hata
echo Vitrin aciliyor...
start "" "%~dp0vitrin\Vitrin.exe"
timeout /t 4 >nul
exit /b 0
:hata
echo Derleme basarisiz. Ayrintilar: %~dp0vitrin-kurulum.log
pause
