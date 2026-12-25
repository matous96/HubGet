# Grafika instalátoru HubGetu (NSIS): boční panel úvodní a závěrečné obrazovky
# a obrázek v záhlaví ostatních stránek. Logo se bere z hotové ikony aplikace
# (src-tauri/icons/icon.png), proto nejdřív spusťte  node scripts/build-icons.mjs
# Kreslí se ve vysokém rozlišení – instalátor si obrázky kvalitně zmenší podle DPI
# obrazovky (src-tauri/nsis/unibox-ui.nsh).
#
#   powershell -ExecutionPolicy Bypass -File scripts\installer-art.ps1
#
# Výstup: src-tauri/nsis/sidebar.bmp a src-tauri/nsis/header.bmp (24 bit – NSIS jiné neumí).

Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot '..\src-tauri\nsis'

function Color([string]$hex, [int]$alpha = 255) {
  $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
  [System.Drawing.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
}

# Logo HubGetu v levém horním rohu ($x, $y) o velikosti $size
$logo = [System.Drawing.Image]::FromFile((Resolve-Path (Join-Path $PSScriptRoot '..\src-tauri\icons\icon.png')))
function Logo($g, [float]$x, [float]$y, [float]$size) {
  $g.DrawImage($logo, (New-Object System.Drawing.RectangleF $x, $y, $size, $size))
}

function NewCanvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  @($bmp, $g)
}

# ── Boční panel (úvodní a závěrečná obrazovka, poměr 164 : 314) ─────────────
$W = 600; $H = 1149
$bmp, $g = NewCanvas $W $H
$g.Clear((Color '#14171d'))

# Logo
$L = $W * 0.46
$lx = ($W - $L) / 2
$ly = $H * 0.40 - $L / 2
Logo $g $lx $ly $L

# Název
$font = New-Object System.Drawing.Font('Segoe UI Semibold', 72, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fmt = New-Object System.Drawing.StringFormat
$fmt.Alignment = 'Center'
$g.DrawString('HubGet', $font, (New-Object System.Drawing.SolidBrush (Color '#ffffff')), (New-Object System.Drawing.RectangleF 0, ($ly + $L + 46), $W, 110), $fmt)

$g.Dispose()
$bmp.Save((Join-Path $out 'sidebar.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
$bmp.Dispose()

# ── Záhlaví (ostatní stránky, poměr 150 : 57, logo vpravo na bílém pozadí) ──
$W = 600; $H = 228
$bmp, $g = NewCanvas $W $H
$g.Clear((Color '#ffffff'))
$L = $H * 0.62
Logo $g ($W - $L - $H * 0.16) (($H - $L) / 2) $L
$g.Dispose()
$bmp.Save((Join-Path $out 'header.bmp'), [System.Drawing.Imaging.ImageFormat]::Bmp)
$bmp.Dispose()
$logo.Dispose()

Write-Host "Hotovo: $out\sidebar.bmp, $out\header.bmp"
