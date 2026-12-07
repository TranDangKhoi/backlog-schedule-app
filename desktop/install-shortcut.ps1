# Creates a "Backlog Scheduler" shortcut on your desktop (run once).
#   powershell -ExecutionPolicy Bypass -File desktop\install-shortcut.ps1

$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'launch.ps1'
$iconDir = Join-Path $env:LOCALAPPDATA 'BacklogScheduler'
$icon = Join-Path $iconDir 'app.ico'
New-Item -ItemType Directory -Force $iconDir | Out-Null

# Draw the icon: a game controller on a rounded violet square.
Add-Type -AssemblyName System.Drawing
$size = 256
$bmp = New-Object System.Drawing.Bitmap $size, $size
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.TextRenderingHint = 'AntiAliasGridFit'
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 56; $d = $r * 2; $max = $size - 1
$path.AddArc(0, 0, $d, $d, 180, 90); $path.AddArc($max - $d, 0, $d, $d, 270, 90)
$path.AddArc($max - $d, $max - $d, $d, $d, 0, 90); $path.AddArc(0, $max - $d, $d, $d, 90, 90)
$path.CloseFigure()
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush (
  (New-Object System.Drawing.Point 0, 0), (New-Object System.Drawing.Point $size, $size),
  [System.Drawing.Color]::FromArgb(139, 92, 246), [System.Drawing.Color]::FromArgb(79, 70, 229))
$g.FillPath($brush, $path)
$font = New-Object System.Drawing.Font 'Segoe UI Emoji', 120, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$format = New-Object System.Drawing.StringFormat
$format.Alignment = 'Center'; $format.LineAlignment = 'Center'
$g.DrawString([char]::ConvertFromUtf32(0x1F3AE), $font, [System.Drawing.Brushes]::White,
  (New-Object System.Drawing.RectangleF 0, -6, $size, $size), $format)
$g.Dispose()

# Save as .ico (a PNG wrapped in an ICO header, supported since Windows Vista).
$png = New-Object System.IO.MemoryStream
$bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png)
$bytes = $png.ToArray()
$out = [System.IO.File]::Create($icon)
$w = New-Object System.IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]1)          # header: icon, 1 image
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0) # 256x256, no palette
$w.Write([UInt16]1); $w.Write([UInt16]32)                                # planes, bits per pixel
$w.Write([UInt32]$bytes.Length); $w.Write([UInt32]22)                    # size, offset
$w.Write($bytes)
$w.Dispose(); $bmp.Dispose()

# Create the shortcut. It runs the launcher with no console window.
$desktop = [Environment]::GetFolderPath('Desktop')
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut((Join-Path $desktop 'Backlog Scheduler.lnk'))
$lnk.TargetPath = (Get-Command powershell.exe).Source
$lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`""
$lnk.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$lnk.IconLocation = $icon
$lnk.WindowStyle = 7  # start minimized, so the console doesn't flash
$lnk.Description = 'Backlog Scheduler'
$lnk.Save()

Write-Host "Created 'Backlog Scheduler' on your desktop."
