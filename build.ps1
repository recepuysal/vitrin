# Vitrin — derleme betiği (Windows, ek SDK gerekmez)
# WebView2 SDK'sını NuGet'ten indirir, .NET Framework'ün kendi csc.exe'siyle Vitrin.exe'yi derler.
param([string]$Version = '', [switch]$Package)   # -Version 1.3.0 -Package: sürüm paketi (zip) de üretir
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Windows PowerShell 5.1'de indirmeyi çok yavaşlatıyor
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$root = $PSScriptRoot
# sürüm numarası verilmezse kökteki VERSION dosyasından okunur
if (-not $Version -and (Test-Path (Join-Path $root 'VERSION'))) { $Version = (Get-Content (Join-Path $root 'VERSION') -TotalCount 1).Trim() }
$ver = '1.0.4370.26'
$lib = Join-Path $root 'lib'

if (-not (Test-Path (Join-Path $lib 'Microsoft.Web.WebView2.Core.dll'))) {
    Write-Host "WebView2 SDK $ver indiriliyor..."
    New-Item -ItemType Directory -Force $lib | Out-Null
    $tmp = Join-Path $env:TEMP "wv2-$ver"
    $zip = "$tmp.zip"
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$ver/microsoft.web.webview2.$ver.nupkg" -OutFile $zip
    Expand-Archive $zip $tmp -Force
    Copy-Item "$tmp\lib\net462\Microsoft.Web.WebView2.Core.dll", "$tmp\lib\net462\Microsoft.Web.WebView2.WinForms.dll", "$tmp\runtimes\win-x64\native\WebView2Loader.dll" $lib
}
Copy-Item "$lib\*.dll" $root -Force

# ---- Vitrin oynatıcısı: libmpv (isteğe bağlı; yoksa uygulama içi HTML oynatıcı kullanılır) ----
function Get-LatestAsset($repo, $pattern) {
    $rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'vitrin-build' }
    $rel.assets | Where-Object { $_.name -match $pattern } | Select-Object -First 1
}
if (-not (Test-Path (Join-Path $root 'libmpv-2.dll'))) {
    try {
        $asset = $null
        foreach ($repo in 'zhongfly/mpv-winbuild', 'shinchiro/mpv-winbuild-cmake') {
            try { $asset = Get-LatestAsset $repo '^mpv-dev-x86_64-\d{8}-git-[0-9a-f]+\.7z$' } catch { }
            if ($asset) { break }
        }
        if (-not $asset) { throw 'libmpv paketi bulunamadı' }
        Write-Host "libmpv indiriliyor: $($asset.name)"
        $tmp = Join-Path $env:TEMP 'vitrin-mpv'
        New-Item -ItemType Directory -Force $tmp | Out-Null
        $seven = Join-Path $tmp '7zr.exe'
        if (-not (Test-Path $seven)) { Invoke-WebRequest 'https://www.7-zip.org/a/7zr.exe' -OutFile $seven }
        $pkg = Join-Path $tmp $asset.name
        Invoke-WebRequest $asset.browser_download_url -OutFile $pkg
        & $seven x $pkg "-o$tmp\x" -y | Out-Null
        $dll = Get-ChildItem "$tmp\x" -Recurse -Filter '*mpv-2.dll' | Select-Object -First 1
        if (-not $dll) { throw 'paketin içinde libmpv-2.dll yok' }
        Copy-Item $dll.FullName (Join-Path $root 'libmpv-2.dll') -Force
        Remove-Item "$tmp\x" -Recurse -Force
    } catch { Write-Warning "libmpv indirilemedi ($_). Vitrin uygulama içi HTML oynatıcıyla çalışır." }
}

# ---- torrent motoru: Rivulet Engine (MIT, Stremio uyumlu; isteğe bağlı) ----
$engine = Join-Path $root 'engine'
if (-not (Test-Path (Join-Path $engine 'rivulet-engine.exe'))) {
    try {
        Write-Host 'Rivulet Engine indiriliyor...'
        $zip = Join-Path $env:TEMP 'rivulet-engine.zip'
        Invoke-WebRequest 'https://github.com/rivulet-kodi/rivulet-engine/releases/latest/download/rivulet-engine_Windows_x86_64.zip' -OutFile $zip
        New-Item -ItemType Directory -Force $engine | Out-Null
        Expand-Archive $zip $engine -Force
        $exe = Get-ChildItem $engine -Recurse -Filter 'rivulet-engine.exe' | Select-Object -First 1
        if ($exe -and $exe.DirectoryName -ne $engine) { Get-ChildItem $exe.DirectoryName | Move-Item -Destination $engine -Force }
    } catch { Write-Warning "Torrent motoru indirilemedi ($_). Torrent kaynakları, Stremio açıksa onun sunucusuyla oynar." }
}

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /optimize /platform:x64 /win32icon:"$root\vitrin.ico" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:System.Core.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    /r:"$root\Microsoft.Web.WebView2.Core.dll" /r:"$root\Microsoft.Web.WebView2.WinForms.dll" `
    /out:"$root\Vitrin.exe" "$root\Vitrin.cs"
if ($LASTEXITCODE -ne 0) { throw "Derleme başarısız" }
if ($Version) { Set-Content (Join-Path $root 'app\version.txt') $Version -Encoding ASCII }
Write-Host "Hazır: $root\Vitrin.exe"

# ---- sürüm paketi: Vitrin-<sürüm>-win64.zip (GitHub Releases'e yüklenir, uygulama içi güncelleme bunu indirir) ----
if ($Package) {
    $name = "Vitrin-$(if ($Version) { $Version } else { 'dev' })-win64"
    $out = Join-Path $root 'dist'; $stage = Join-Path $out $name
    if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
    New-Item -ItemType Directory -Force $stage | Out-Null
    Copy-Item (Join-Path $root 'Vitrin.exe'), (Join-Path $root 'README.md'), (Join-Path $root 'LICENSE') $stage
    Get-ChildItem $root -Filter '*.dll' | Copy-Item -Destination $stage
    foreach ($d in 'app', 'mpv', 'engine') { if (Test-Path (Join-Path $root $d)) { Copy-Item (Join-Path $root $d) $stage -Recurse } }
    # kişisel eklenti listesi pakete girmez; dağıtılan pakette yalnız app\addons-preset.json hazır gelir
    Remove-Item (Join-Path $stage 'app\addons-default.json') -ErrorAction SilentlyContinue
    $zip = Join-Path $out "$name.zip"
    if (Test-Path $zip) { Remove-Item $zip }
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip
    Write-Host "Paket: $zip"
    # tek dosyalık kurulum programı: paket exe'nin içine gömülür
    $setup = Join-Path $out "Vitrin-Kurulum-$(if ($Version) { $Version } else { 'dev' }).exe"
    & $csc /nologo /target:winexe /optimize /platform:x64 /win32icon:"$root\vitrin.ico" `
        /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
        "/resource:$zip,payload.zip" /out:"$setup" "$root\setup\Setup.cs"
    if ($LASTEXITCODE -ne 0) { throw "Kurulum programı derlenemedi" }
    Write-Host "Kurulum: $setup"
}
