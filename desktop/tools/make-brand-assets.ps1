# Altayli Parfume marka varliklari: docs\brand\altayli-parfume-logo.webp kaynagindan
#   - frontend\public\brand\altayli-logo.png       (tam logo, 640 px, koyu zemin)
#   - frontend\public\brand\altayli-amblem.png     (AP sise amblemi, 256 px, yuvarlak koseli koyu kare)
#   - frontend\public\favicon.png                  (amblem, 64 px)
#   - backend\src\ParfumErp.Infrastructure\Reporting\altayli-logo.png  (PDF basligi, 480 px)
#   - desktop\ParfumErp.Desktop\app.ico           (uygulama ikonu, 16-256 px)
# Seffaf PNG / vektor logo geldiginde kaynak dosyayi degistirip bu betigi yeniden calistirin.
# Kullanim (depo kokunden): powershell -ExecutionPolicy Bypass -File desktop\tools\make-brand-assets.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase, System.Drawing

$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$source = Join-Path $root 'docs\brand\altayli-parfume-logo.webp'

# WebP -> System.Drawing.Bitmap (Windows WebP kod cozucusu ile)
$stream = [IO.File]::OpenRead($source)
$decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($stream, 'PreservePixelFormat', 'OnLoad')
$encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
$encoder.Frames.Add($decoder.Frames[0])
$png = New-Object IO.MemoryStream
$encoder.Save($png)
$stream.Close()
$png.Position = 0
$logo = [System.Drawing.Bitmap]::FromStream($png)

function Resize([System.Drawing.Image]$image, [System.Drawing.Rectangle]$crop, [int]$size, [int]$radiusPercent = 0) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'
    $g.SmoothingMode = 'AntiAlias'
    $g.PixelOffsetMode = 'HighQuality'
    $g.Clear([System.Drawing.Color]::Transparent)
    if ($radiusPercent -gt 0) {
        $d = [Math]::Max(2, [int]($size * $radiusPercent / 50))
        $w = $size - 1
        $path = New-Object System.Drawing.Drawing2D.GraphicsPath
        $path.AddArc(0, 0, $d, $d, 180, 90); $path.AddArc($w - $d, 0, $d, $d, 270, 90)
        $path.AddArc($w - $d, $w - $d, $d, $d, 0, 90); $path.AddArc(0, $w - $d, $d, $d, 90, 90); $path.CloseFigure()
        $g.SetClip($path)
    }
    $g.DrawImage($image, (New-Object System.Drawing.Rectangle 0, 0, $size, $size), $crop, 'Pixel')
    $g.Dispose()
    return $bmp
}

function Save([System.Drawing.Bitmap]$bmp, [string]$relative) {
    $path = Join-Path $root $relative
    New-Item -ItemType Directory -Force (Split-Path $path) | Out-Null
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    Write-Host "Yazildi: $relative ($((Get-Item $path).Length) bayt)"
}

$full = New-Object System.Drawing.Rectangle 0, 0, $logo.Width, $logo.Height
# Amblem: sise + kivrimlar + AP (yazidan once biter)
$emblem = New-Object System.Drawing.Rectangle 222, 30, 810, 790

Save (Resize $logo $full 640) 'frontend\public\brand\altayli-logo.png'
Save (Resize $logo $full 480) 'backend\src\ParfumErp.Infrastructure\Reporting\altayli-logo.png'
Save (Resize $logo $emblem 256 22) 'frontend\public\brand\altayli-amblem.png'
Save (Resize $logo $emblem 64 22) 'frontend\public\favicon.png'
# Telefon "ana ekrana ekle" (PWA) simgeleri
Save (Resize $logo $emblem 192 0) 'frontend\public\brand\icon-192.png'
Save (Resize $logo $emblem 512 0) 'frontend\public\brand\icon-512.png'

# Zemin rengi (UI tokenlari icin bilgi)
$c = $logo.GetPixel(8, 8)
Write-Host ("Logo zemin rengi: #{0:X2}{1:X2}{2:X2}" -f $c.R, $c.G, $c.B)

# ICO: PNG yuklu girdiler
$images = @()
foreach ($size in 16, 24, 32, 48, 64, 128, 256) {
    $bmp = Resize $logo $emblem $size 22
    $ms = New-Object IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $images += , @($size, $ms.ToArray())
    $bmp.Dispose()
}
$out = New-Object IO.MemoryStream
$w = New-Object IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$images.Count)
$offset = 6 + 16 * $images.Count
foreach ($img in $images) {
    $dim = if ($img[0] -ge 256) { 0 } else { $img[0] }
    $w.Write([Byte]$dim); $w.Write([Byte]$dim); $w.Write([Byte]0); $w.Write([Byte]0)
    $w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$img[1].Length); $w.Write([UInt32]$offset)
    $offset += $img[1].Length
}
foreach ($img in $images) { $w.Write([byte[]]$img[1]) }
$w.Flush()
[IO.File]::WriteAllBytes((Join-Path $root 'desktop\ParfumErp.Desktop\app.ico'), $out.ToArray())
Write-Host "Yazildi: desktop\ParfumErp.Desktop\app.ico ($($out.Length) bayt)"
$logo.Dispose()
