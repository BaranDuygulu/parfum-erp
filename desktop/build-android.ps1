# Altaylı Parfüme - Android uygulaması (APK) derlemesi
#
# Gerekenler: JDK 21, Android SDK (platform 37, build-tools), Node.js.
# İmza: %USERPROFILE%\.altayli\android-signing.properties (storeFile, storePassword, keyAlias, keyPassword).
#        Dosya ve anahtar deposu depoya GİRMEZ. İlk kez: -CreateKeystore ile oluşturulur (şifre rastgele üretilir, yalnız bu dosyada durur).
# Çıktı: artifacts\android\AltayliParfume.apk + apk.json (+ .sha256). desktop\build.ps1 bunları kuruluma ekler.
#
# Kullanım (depo kökünden):  powershell -ExecutionPolicy Bypass -File desktop\build-android.ps1 [-CreateKeystore]
param(
    [switch]$CreateKeystore,
    [switch]$SkipWebBuild
)

$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$frontend = Join-Path $root 'frontend'
$android = Join-Path $frontend 'android'
$outDir = Join-Path $root 'artifacts\android'
$signingDir = Join-Path $env:USERPROFILE '.altayli'
$signingFile = Join-Path $signingDir 'android-signing.properties'

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Yellow }

if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
    $jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium', (Join-Path $env:LOCALAPPDATA 'Programs\Temurin') -Directory -Filter 'jdk-21*' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $jdk) { throw 'JDK 21 bulunamadı (JAVA_HOME).' }
    $env:JAVA_HOME = $jdk.FullName
}
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
if (-not (Test-Path $env:ANDROID_HOME)) { throw "Android SDK bulunamadı: $env:ANDROID_HOME" }
Set-Content -Path (Join-Path $android 'local.properties') -Value ("sdk.dir=" + ($env:ANDROID_HOME -replace '\\', '\\')) -Encoding ASCII

if ($CreateKeystore -and -not (Test-Path $signingFile)) {
    Step 'Yayın imza anahtarı oluşturuluyor (depo dışında)'
    New-Item -ItemType Directory -Force $signingDir | Out-Null
    $bytes = New-Object byte[] 24
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $password = [Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'
    $keystore = Join-Path $signingDir 'altayli-release.jks'
    & (Join-Path $env:JAVA_HOME 'bin\keytool.exe') -genkeypair -v -keystore $keystore -storetype PKCS12 -alias altayli `
        -keyalg RSA -keysize 3072 -validity 10000 -storepass $password -keypass $password `
        -dname 'CN=Altayli Parfume, O=Altayli Parfume, C=TR' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'keytool başarısız' }
    @(
        "storeFile=$($keystore -replace '\\', '/')",
        "storePassword=$password",
        'keyAlias=altayli',
        "keyPassword=$password"
    ) | Set-Content -Path $signingFile -Encoding ASCII
    Write-Host "İmza anahtarı: $keystore (şifre: $signingFile). Bu iki dosyayı güvenli bir yere yedekleyin; kaybolursa güncellemeler imzalanamaz." -ForegroundColor Green
}
if (-not (Test-Path $signingFile)) { throw "İmza ayarı yok: $signingFile (ilk kez -CreateKeystore ile çalıştırın)." }

Push-Location $frontend
try {
    if (-not $SkipWebBuild) {
        Step 'Web arayüzü (vite build)'
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'npm run build failed' }
    }
    # APK içine yalnız arayüz girer; kurulumda sunulan APK'nın kendisi (dist\indir) uygulamaya kopyalanmaz.
    $indir = Join-Path $frontend 'dist\indir'
    $stash = $null
    if (Test-Path $indir) { $stash = Join-Path $env:TEMP "altayli-indir-$(Get-Random)"; Move-Item $indir $stash }
    try {
        Step 'Capacitor sync'
        npx cap sync android
        if ($LASTEXITCODE -ne 0) { throw 'cap sync failed' }
    }
    finally { if ($stash) { Move-Item $stash $indir } }
}
finally { Pop-Location }

Step 'Gradle assembleRelease'
Push-Location $android
try {
    & .\gradlew.bat --no-daemon assembleRelease
    if ($LASTEXITCODE -ne 0) { throw 'gradle assembleRelease failed' }
}
finally { Pop-Location }

$built = Join-Path $android 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path $built)) { throw "APK bulunamadı: $built" }

Step 'İmza doğrulaması (apksigner)'
$buildTools = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory | Sort-Object { [version]($_.Name -replace '[^0-9.]', '') } | Select-Object -Last 1
& (Join-Path $buildTools.FullName 'apksigner.bat') verify --print-certs $built
if ($LASTEXITCODE -ne 0) { throw 'apksigner verify başarısız' }

New-Item -ItemType Directory -Force $outDir | Out-Null
$apk = Join-Path $outDir 'AltayliParfume.apk'
Copy-Item $built $apk -Force
$gradle = Get-Content (Join-Path $android 'app\build.gradle') -Raw
$versionCode = [int]([regex]::Match($gradle, 'versionCode\s+(\d+)').Groups[1].Value)
$versionName = [regex]::Match($gradle, 'versionName\s+"([^"]+)"').Groups[1].Value
$hash = (Get-FileHash $apk -Algorithm SHA256).Hash
$size = (Get-Item $apk).Length
$versioned = Join-Path $outDir "AltayliParfume-v$versionName.apk"
Copy-Item $apk $versioned -Force
Set-Content -Path "$versioned.sha256" -Value "$hash  $(Split-Path $versioned -Leaf)" -Encoding ASCII
[ordered]@{ versionCode = $versionCode; versionName = $versionName; url = '/indir/altayli-parfume.apk'; sha256 = $hash; size = $size } |
    ConvertTo-Json | ForEach-Object { [IO.File]::WriteAllText((Join-Path $outDir 'apk.json'), $_, (New-Object Text.UTF8Encoding $false)) }
Write-Host "Ready: $versioned ($([Math]::Round($size / 1MB, 1)) MB, SHA-256 $hash)" -ForegroundColor Green
