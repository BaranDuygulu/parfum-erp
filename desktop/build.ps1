# Parfum ERP - Windows installer build
#
# Produces artifacts\ParfumERP-Kurulum.exe: a single self-contained file (no .NET needed on the target PC).
# Running it installs everything (SQL Server LocalDB, the app, database + demo data, shortcuts) and starts the app.
#
# Usage (from repo root):  powershell -ExecutionPolicy Bypass -File desktop\build.ps1
param(
    [switch]$SkipFrontend
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$frontend = Join-Path $root 'frontend'
$project = Join-Path $root 'desktop\ParfumErp.Desktop\ParfumErp.Desktop.csproj'
$publishDir = Join-Path $root 'artifacts\publish'
$output = Join-Path $root 'artifacts\ParfumERP-Kurulum.exe'

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Yellow }

if (-not $SkipFrontend) {
    Step 'Frontend build (npm)'
    Push-Location $frontend
    try {
        if (-not (Test-Path 'node_modules')) {
            npm ci --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
    }
    finally { Pop-Location }
}

if (-not (Test-Path (Join-Path $frontend 'dist\index.html'))) {
    throw 'frontend\dist\index.html not found. Run without -SkipFrontend.'
}

# Android uygulaması (APK): desktop\build-android.ps1 ile üretilir. Varsa kuruluma eklenir; sunucu /indir/altayli-parfume.apk adresinden verir.
$apk = Join-Path $root 'artifacts\android\AltayliParfume.apk'
$apkMeta = Join-Path $root 'artifacts\android\apk.json'
if ((Test-Path $apk) -and (Test-Path $apkMeta)) {
    Step 'Android APK -> frontend\dist\indir'
    $indir = Join-Path $frontend 'dist\indir'
    New-Item -ItemType Directory -Force $indir | Out-Null
    Copy-Item $apk (Join-Path $indir 'AltayliParfume.apk') -Force
    Copy-Item $apkMeta (Join-Path $indir 'apk.json') -Force
} else {
    Write-Host 'Android APK bulunamadı (artifacts\android). Kurulum APK olmadan üretilecek.' -ForegroundColor DarkYellow
}
Step 'Desktop app publish (single self-contained file)'
if (Test-Path $publishDir) { Remove-Item $publishDir -Recurse -Force }
dotnet publish $project -c Release -o $publishDir -nologo
if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed' }

Step 'Installer'
Copy-Item (Join-Path $publishDir 'ParfumERP.exe') $output -Force
$version = ([xml](Get-Content $project)).Project.PropertyGroup.Version | Where-Object { $_ } | Select-Object -First 1
$versioned = Join-Path $root "artifacts\AltayliParfume-Kurulum-v$version.exe"
Copy-Item $output $versioned -Force
$hash = (Get-FileHash $versioned -Algorithm SHA256).Hash
Set-Content -Path "$versioned.sha256" -Value "$hash  $(Split-Path $versioned -Leaf)" -Encoding ASCII
$size = [Math]::Round((Get-Item $output).Length / 1MB, 1)
Write-Host "Ready: $output ($size MB)" -ForegroundColor Green
Write-Host "Ready: $versioned (SHA-256 $hash)" -ForegroundColor Green
