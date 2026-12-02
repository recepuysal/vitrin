@echo off
chcp 65001 >nul
title Vitrin kaldiriliyor
echo Vitrin bu bilgisayardan kaldirilacak (program dosyalari ve kisayollar).
choice /c EH /m "Devam edilsin mi (E/H)"
if errorlevel 2 exit /b 0
taskkill /im Vitrin.exe /f >nul 2>&1
taskkill /im rivulet-engine.exe /f >nul 2>&1
timeout /t 2 >nul
del "%USERPROFILE%\Desktop\Vitrin.lnk" >nul 2>&1
powershell -NoProfile -Command "Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Vitrin.lnk'), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Vitrin.lnk')"
choice /c EH /m "Eklentiler, izleme gecmisi, ayarlar ve torrent onbellegi de silinsin mi (E/H)"
if errorlevel 2 goto prog
rmdir /s /q "%LOCALAPPDATA%\VitrinPC" >nul 2>&1
:prog
cd /d "%TEMP%"
start "" /b cmd /c "timeout /t 2 >nul & rmdir /s /q "%LOCALAPPDATA%\Programs\Vitrin""
echo Vitrin kaldirildi.
timeout /t 3 >nul
