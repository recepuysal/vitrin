# Vitrin — derleme betiği (Windows, ek SDK gerekmez)
# WebView2 SDK'sını NuGet'ten indirir, .NET Framework'ün kendi csc.exe'siyle Vitrin.exe'yi derler.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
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

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc /nologo /target:winexe /optimize /platform:x64 /win32icon:"$root\vitrin.ico" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll `
    /r:"$root\Microsoft.Web.WebView2.Core.dll" /r:"$root\Microsoft.Web.WebView2.WinForms.dll" `
    /out:"$root\Vitrin.exe" "$root\Vitrin.cs"
if ($LASTEXITCODE -ne 0) { throw "Derleme başarısız" }
Write-Host "Hazır: $root\Vitrin.exe"
