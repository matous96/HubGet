# Banner instalátoru HubGetu (NSIS): horní část okna s logem a názvem jako v detailu
# aplikace v HubGetu, černobíle jako web hubget.eu. Tmavá a světlá podoba – instalátor
# vybere podle nastavení Windows (src-tauri/nsis/unibox-pages.nsh).
# Kreslí se ve vysokém rozlišení – instalátor si obrázek kvalitně zmenší podle DPI
# obrazovky. Tvar loga se bere z assets/unibox-logo.svg, symboly z balíčku lucide-react.
#
#   powershell -ExecutionPolicy Bypass -File scripts\installer-art.ps1
#
# Výstup v src-tauri/nsis: banner-dark.bmp, banner-light.bmp a pro stránku bez banneru
# samotné logo mark-dark.bmp, mark-light.bmp (24 bit – NSIS jiné neumí).

Add-Type -AssemblyName PresentationCore, WindowsBase
$ErrorActionPreference = 'Stop'
$inv = [Globalization.CultureInfo]::InvariantCulture
$root = Join-Path $PSScriptRoot '..'
$out = Join-Path $root 'src-tauri\nsis'

# Rozměr banneru v okně při 100 % (stejný jako HUBGET_W a HUBGET_BANNER v unibox-ui.nsh) a zvětšení kresby
$W = 552; $H = 168; $Scale = 2

function New-Brush([string]$hex, [double]$opacity = 1) {
  $brush = New-Object Windows.Media.SolidColorBrush ([Windows.Media.ColorConverter]::ConvertFromString($hex))
  $brush.Opacity = $opacity
  $brush
}

# Plynulý přechod v jednom odstínu (jako .tint-surface v aplikaci, úhel 160°)
function New-Surface([string]$from, [string]$to) {
  $c = [Windows.Media.ColorConverter]
  New-Object Windows.Media.LinearGradientBrush ($c::ConvertFromString($from)), ($c::ConvertFromString($to)), (New-Object Windows.Point 0.33, 0), (New-Object Windows.Point 0.67, 1)
}

# Symbol z lucide-react (24 × 24) jako geometrie
function Get-Icon([string]$name) {
  $source = [IO.File]::ReadAllText((Join-Path $root "node_modules\lucide-react\dist\esm\icons\$name.mjs"))
  $group = New-Object Windows.Media.GeometryGroup
  foreach ($m in [regex]::Matches($source, '\[\s*"(\w+)",\s*\{([^}]*)\}\s*\]')) {
    $a = @{}
    foreach ($p in [regex]::Matches($m.Groups[2].Value, '(\w+):\s*"([^"]*)"')) { $a[$p.Groups[1].Value] = $p.Groups[2].Value }
    $n = { param($key) if ($a[$key]) { [double]::Parse($a[$key], $inv) } else { 0.0 } }
    $shape = switch ($m.Groups[1].Value) {
      'path' { [Windows.Media.Geometry]::Parse($a.d) }
      'rect' { New-Object Windows.Media.RectangleGeometry (New-Object Windows.Rect (& $n x), (& $n y), (& $n width), (& $n height)), (& $n rx), (& $n rx) }
      'circle' { New-Object Windows.Media.EllipseGeometry (New-Object Windows.Point (& $n cx), (& $n cy)), (& $n r), (& $n r) }
      'line' { New-Object Windows.Media.LineGeometry (New-Object Windows.Point (& $n x1), (& $n y1)), (New-Object Windows.Point (& $n x2), (& $n y2)) }
      'polyline' { [Windows.Media.Geometry]::Parse('M' + $a.points) }
      default { throw "Symbol $name má neznámý prvek $_" }
    }
    $group.Children.Add($shape)
  }
  if (-not $group.Children.Count) { throw "Symbol $name se nepodařilo přečíst" }
  $group
}

$icons = 'package', 'download', 'app-window', 'box', 'layout-grid', 'hard-drive-download', 'search', 'refresh-cw', 'star', 'shield-check', 'monitor', 'folder' | ForEach-Object { Get-Icon $_ }

# Znak loga: čtverec 64 × 64 (zaoblení 15) a písmeno H se šipkou
$logo = [regex]::Match([IO.File]::ReadAllText((Join-Path $root 'assets\unibox-logo.svg')), '<path[^>]* d="([^"]+)"').Groups[1].Value
if (-not $logo) { throw 'V assets/unibox-logo.svg chybí tvar písmene' }
$letter = [Windows.Media.Geometry]::Parse($logo)

function Add-Logo($g, [double]$x, [double]$y, [double]$size, $look) {
  $g.PushTransform((New-Object Windows.Media.TranslateTransform $x, $y))
  $g.PushTransform((New-Object Windows.Media.ScaleTransform ($size / 64), ($size / 64)))
  $g.DrawRoundedRectangle((New-Brush $look.Tile), $null, (New-Object Windows.Rect 0, 0, 64, 64), 15, 15)
  $g.DrawGeometry((New-Brush $look.Letter), $null, $letter)
  $g.Pop(); $g.Pop()
}

function Save-Drawing($visual, [string]$file, [int]$width, [int]$height) {
  $bitmap = New-Object Windows.Media.Imaging.RenderTargetBitmap $width, $height, 96, 96, ([Windows.Media.PixelFormats]::Pbgra32)
  $bitmap.Render($visual)
  $plain = New-Object Windows.Media.Imaging.FormatConvertedBitmap $bitmap, ([Windows.Media.PixelFormats]::Bgr24), $null, 0
  $encoder = New-Object Windows.Media.Imaging.BmpBitmapEncoder
  $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($plain))
  $stream = [IO.File]::Create((Join-Path $out $file))
  try { $encoder.Save($stream) } finally { $stream.Dispose() }
  Write-Host "$file $width x $height"
}

function Save-Banner($look) {
  $dv = New-Object Windows.Media.DrawingVisual
  $g = $dv.RenderOpen()
  $g.PushTransform((New-Object Windows.Media.ScaleTransform $Scale, $Scale))
  $all = New-Object Windows.Rect 0, 0, $W, $H
  $surface = New-Surface $look.From $look.To
  $g.DrawRectangle($surface, $null, $all)

  # Vzorek symbolů: mřížka s posunem, velikostí a natočením (jako Doodles.tsx, pevné „náhodné“ číslo)
  $cols = 9; $rows = 3; $script:seed = [long]4711
  $next = { $script:seed = ($script:seed * 16807) % 2147483647; ($script:seed - 1) / 2147483646.0 }
  $pen = New-Object Windows.Media.Pen (New-Brush $look.Ink $look.Pattern), 1.6
  $pen.StartLineCap = 'Round'; $pen.EndLineCap = 'Round'; $pen.LineJoin = 'Round'
  for ($i = 0; $i -lt $cols * $rows; $i++) {
    $x = (($i % $cols) + 0.5 + ((& $next) - 0.5) * 0.6) / $cols * $W
    $y = ([Math]::Floor($i / $cols) + 0.5 + ((& $next) - 0.5) * 0.5) / $rows * $H
    $size = 34 + (& $next) * 26
    $angle = ((& $next) - 0.5) * 50
    $t = New-Object Windows.Media.TransformGroup
    $t.Children.Add((New-Object Windows.Media.TranslateTransform -12, -12))
    $t.Children.Add((New-Object Windows.Media.ScaleTransform ($size / 24), ($size / 24)))
    $t.Children.Add((New-Object Windows.Media.RotateTransform $angle))
    $t.Children.Add((New-Object Windows.Media.TranslateTransform $x, $y))
    $g.PushTransform($t)
    $g.DrawGeometry($null, $pen, $icons[($i * 5 + 3) % $icons.Count])
    $g.Pop()
  }

  # Kolem loga vzorek mizí
  $mask = New-Object Windows.Media.RadialGradientBrush
  $mask.RadiusX = 0.45; $mask.RadiusY = 0.6
  $mask.GradientStops.Add((New-Object Windows.Media.GradientStop ([Windows.Media.Colors]::Black), 0.3))
  $mask.GradientStops.Add((New-Object Windows.Media.GradientStop ([Windows.Media.Colors]::Transparent), 1))
  $g.PushOpacityMask($mask)
  $g.DrawRectangle($surface, $null, $all)
  $g.Pop()

  # Logo a název vedle sebe, na střed
  $size = 80; $gap = 20
  $face = New-Object Windows.Media.Typeface (New-Object Windows.Media.FontFamily 'Segoe UI'), ([Windows.FontStyles]::Normal), ([Windows.FontWeights]::SemiBold), ([Windows.FontStretches]::Normal)
  $name = New-Object Windows.Media.FormattedText 'HubGet', $inv, ([Windows.FlowDirection]::LeftToRight), $face, 48, (New-Brush $look.Ink), 1
  $left = ($W - $size - $gap - $name.Width) / 2
  Add-Logo $g $left (($H - $size) / 2) $size $look
  $g.DrawText($name, (New-Object Windows.Point ($left + $size + $gap), (($H - $name.Height) / 2 - 2)))
  $g.Close()
  Save-Drawing $dv "banner-$($look.Name).bmp" ($W * $Scale) ($H * $Scale)
}

# Logo na barvě okna, 40 px při 100 %
function Save-Mark($look) {
  $dv = New-Object Windows.Media.DrawingVisual
  $g = $dv.RenderOpen()
  $g.DrawRectangle((New-Brush $look.Window), $null, (New-Object Windows.Rect 0, 0, 120, 120))
  Add-Logo $g 0 0 120 $look
  $g.Close()
  Save-Drawing $dv "mark-$($look.Name).bmp" 120 120
}

# Barvy webu (website/styles.css); logo v tmavém okně převrácené jako tam
$dark = @{ Name = 'dark'; Window = '#000000'; From = '#1c1c1e'; To = '#28282b'; Ink = '#f5f5f7'; Pattern = 0.11; Tile = '#f5f5f7'; Letter = '#0a0a0a' }
$light = @{ Name = 'light'; Window = '#ffffff'; From = '#f5f5f7'; To = '#e8e8ed'; Ink = '#1d1d1f'; Pattern = 0.1; Tile = '#0a0a0a'; Letter = '#ffffff' }
foreach ($look in $dark, $light) { Save-Banner $look; Save-Mark $look }
