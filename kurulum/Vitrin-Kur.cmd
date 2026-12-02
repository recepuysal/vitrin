@echo off
chcp 65001 >nul
setlocal
title Vitrin kurulumu
set "PAKET=%~dp0"
set "HEDEF=%LOCALAPPDATA%\Programs\Vitrin"
echo.
echo  === Vitrin kuruluyor ===
echo  Yer: %HEDEF%
echo.
if not exist "%PAKET%vitrin-kaynak.zip" (echo  vitrin-kaynak.zip bulunamadi. Zip'in tamamini bir klasore cikarip oradan calistir. & pause & exit /b 1)
taskkill /im Vitrin.exe /f >nul 2>&1
if not exist "%HEDEF%" mkdir "%HEDEF%"
echo  [1/3] Dosyalar kopyalaniyor...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Force -LiteralPath '%PAKET%vitrin-kaynak.zip' -DestinationPath '%HEDEF%\vitrin'"
if errorlevel 1 goto hata
copy /y "%PAKET%Vitrin-Guncelle.cmd" "%HEDEF%\" >nul
copy /y "%PAKET%Vitrin-Kaldir.cmd" "%HEDEF%\" >nul
echo  [2/3] Derleniyor (ilk kurulumda WebView2, oynatici ve torrent motoru indirilir, birkac dakika surebilir)...
cd /d "%HEDEF%\vitrin"
powershell -NoProfile -ExecutionPolicy Bypass -Command "& '.\build.ps1' -Version 1.3.0 *>&1 | Tee-Object -FilePath '%HEDEF%\vitrin-kurulum.log'"
if not exist "%HEDEF%\vitrin\Vitrin.exe" goto hata
echo  [3/3] Masaustu ve Baslat menusu kisayollari...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$w=New-Object -ComObject WScript.Shell; $exe=Join-Path $env:LOCALAPPDATA 'Programs\Vitrin\vitrin\Vitrin.exe'; foreach($d in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'))){ $l=$w.CreateShortcut((Join-Path $d 'Vitrin.lnk')); $l.TargetPath=$exe; $l.WorkingDirectory=(Split-Path $exe); $l.IconLocation=$exe+',0'; $l.Description='Vitrin - film, dizi ve canli TV'; $l.Save() }"
echo.
echo  === Kurulum tamam. Vitrin aciliyor ===
echo  Sonraki guncellemeler: %HEDEF%\Vitrin-Guncelle.cmd
start "" "%HEDEF%\vitrin\Vitrin.exe"
timeout /t 6 >nul
exit /b 0
:hata
echo.
echo  Kurulum basarisiz oldu. Ayrintilar: %HEDEF%\vitrin-kurulum.log
pause
exit /b 1
