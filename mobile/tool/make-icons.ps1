# Draws the CanSat app icon and writes every Android and iOS size.
# Run: powershell -ExecutionPolicy Bypass -File mobile/tool/make-icons.ps1
Add-Type -AssemblyName System.Drawing
$mobile = Split-Path $PSScriptRoot -Parent

function New-Color($hex, $alpha = 255) {
    $c = [Drawing.ColorTranslator]::FromHtml($hex); [Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
}
function New-Brush($hex, $alpha = 255) { New-Object Drawing.SolidBrush (New-Color $hex $alpha) }
function New-Pen($hex, $width, $alpha = 255) {
    $p = New-Object Drawing.Pen (New-Color $hex $alpha), $width
    $p.StartCap = 'Round'; $p.EndCap = 'Round'; $p.LineJoin = 'Round'; $p
}
function New-RoundRect($x, $y, $w, $h, $r) {
    $p = New-Object Drawing.Drawing2D.GraphicsPath; $d = 2 * $r
    $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure(); $p
}

# Artwork on a 1024 x 1024 canvas: parachute, can satellite, radio waves.
function Write-Art($g) {
    $line = New-Pen '#cbd5e1' 11
    foreach ($pair in @(@(262, 442), @(420, 470), @(604, 554), @(762, 582))) {
        $g.DrawLine($line, $pair[0], 336, $pair[1], 500)
    }
    # Canopy with alternating orange and white panels.
    $canopy = New-Object Drawing.Drawing2D.GraphicsPath
    $canopy.AddArc(232, 138, 560, 400, 180, 180)
    foreach ($x in 652, 512, 372, 232) { $canopy.AddArc($x, 302, 140, 70, 0, 180) }
    $canopy.CloseFigure()
    $g.FillPath((New-Brush '#f97316'), $canopy)
    $g.SetClip($canopy)
    $g.FillPie((New-Brush '#fff7ed'), 232, 138, 560, 400, 234, 24)
    $g.FillPie((New-Brush '#fff7ed'), 232, 138, 560, 400, 282, 24)
    $g.ResetClip()

    # The can.
    $body = New-RoundRect 412 490 200 318 34
    $shade = New-Object Drawing.Drawing2D.LinearGradientBrush (New-Object Drawing.Rectangle 412, 490, 200, 318), (New-Color '#f8fafc'), (New-Color '#94a3b8'), 0
    $g.FillPath($shade, $body)
    $g.SetClip($body)
    $g.FillRectangle((New-Brush '#334155'), 412, 490, 200, 34)
    $g.FillRectangle((New-Brush '#334155'), 412, 776, 200, 32)
    $g.FillRectangle((New-Brush '#0ea5e9'), 412, 570, 200, 132)
    $g.ResetClip()
    # Telemetry trace on the label.
    $trace = [Drawing.Point[]]@(
        (New-Object Drawing.Point 430, 640), (New-Object Drawing.Point 470, 640), (New-Object Drawing.Point 492, 600),
        (New-Object Drawing.Point 524, 674), (New-Object Drawing.Point 548, 640), (New-Object Drawing.Point 594, 640))
    $g.DrawLines((New-Pen '#ffffff' 15), $trace)

    # Radio waves on both sides.
    foreach ($ring in @(@(160, 255), @(232, 150))) {
        $r = $ring[0]; $pen = New-Pen '#22d3ee' 26 $ring[1]
        $g.DrawArc($pen, 512 - $r, 650 - $r, 2 * $r, 2 * $r, -30, 60)
        $g.DrawArc($pen, 512 - $r, 650 - $r, 2 * $r, 2 * $r, 150, 60)
    }
}

# $mode: full (square with background), foreground (transparent, inside Android's safe zone)
function Save-Icon($path, $size, $mode) {
    $bmp = New-Object Drawing.Bitmap 1024, 1024
    $g = [Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'
    if ($mode -eq 'full') {
        $bg = New-Object Drawing.Drawing2D.LinearGradientBrush (New-Object Drawing.Rectangle 0, 0, 1024, 1024), (New-Color '#1e3a5f'), (New-Color '#070d1a'), 90
        $g.FillRectangle($bg, 0, 0, 1024, 1024)
        $scale = 1.04
    } else { $scale = 0.74 }
    $g.TranslateTransform(512, 512); $g.ScaleTransform($scale, $scale); $g.TranslateTransform(-512, -488)
    Write-Art $g
    $g.Dispose()
    $out = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format24bppRgb)
    if ($mode -ne 'full') { $out = New-Object Drawing.Bitmap $size, $size }
    $o = [Drawing.Graphics]::FromImage($out)
    $o.InterpolationMode = 'HighQualityBicubic'; $o.SmoothingMode = 'AntiAlias'; $o.PixelOffsetMode = 'HighQuality'
    $o.DrawImage($bmp, 0, 0, $size, $size); $o.Dispose()
    $out.Save($path, [Drawing.Imaging.ImageFormat]::Png); $out.Dispose(); $bmp.Dispose()
}

$res = Join-Path $mobile 'android\app\src\main\res'
$densities = @{ mdpi = 1; hdpi = 1.5; xhdpi = 2; xxhdpi = 3; xxxhdpi = 4 }
foreach ($d in $densities.Keys) {
    Save-Icon "$res\mipmap-$d\ic_launcher.png" ([int](48 * $densities[$d])) 'full'
    Save-Icon "$res\mipmap-$d\ic_launcher_foreground.png" ([int](108 * $densities[$d])) 'foreground'
}
# Android 8+ adaptive icon.
New-Item -ItemType Directory -Force "$res\mipmap-anydpi-v26", "$res\drawable" | Out-Null
Set-Content "$res\mipmap-anydpi-v26\ic_launcher.xml" -Encoding ascii @'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
'@
Set-Content "$res\drawable\ic_launcher_background.xml" -Encoding ascii @'
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android">
    <gradient android:angle="270" android:startColor="#1E3A5F" android:endColor="#070D1A" />
</shape>
'@

$ios = Join-Path $mobile 'ios\Runner\Assets.xcassets\AppIcon.appiconset'
foreach ($file in Get-ChildItem $ios -Filter 'Icon-App-*.png') {
    if ($file.Name -match 'Icon-App-([\d.]+)x[\d.]+@(\d)x') {
        Save-Icon $file.FullName ([int]([double]$Matches[1] * [int]$Matches[2])) 'full'
    }
}
Save-Icon (Join-Path $PSScriptRoot 'icon-preview.png') 512 'full'
"Icons written"
