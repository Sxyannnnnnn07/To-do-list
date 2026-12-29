# Creates a Desktop shortcut ("To Do List Widget.lnk") and converts logo_sm.jpg to widget.ico
$ErrorActionPreference = "Stop"
$widgetDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$vbsPath = Join-Path $widgetDir "start-widget.vbs"
$logoSrc = Join-Path (Split-Path -Parent $widgetDir) "public\icons\logo_sm.jpg"
$icoPath = Join-Path $widgetDir "widget.ico"

# Generate a valid PNG-embedded 128x128 ICO file from logo_sm.jpg
if (Test-Path $logoSrc) {
  Add-Type -AssemblyName System.Drawing
  $srcBytes = [System.IO.File]::ReadAllBytes($logoSrc)
  $msSrc = New-Object System.IO.MemoryStream(,$srcBytes)
  $img = [System.Drawing.Image]::FromStream($msSrc)
  $bmp = New-Object System.Drawing.Bitmap(128, 128)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($img, 0, 0, 128, 128)
  $g.Dispose()
  $img.Dispose()
  $msSrc.Dispose()

  $pngStream = New-Object System.IO.MemoryStream
  $bmp.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $pngBytes = $pngStream.ToArray()
  $pngStream.Dispose()

  $icoStream = [System.IO.File]::Create($icoPath)
  $bw = New-Object System.IO.BinaryWriter($icoStream)
  $bw.Write([UInt16]0)   # Reserved
  $bw.Write([UInt16]1)   # Type: Icon
  $bw.Write([UInt16]1)   # Image count: 1
  $bw.Write([Byte]128)   # Width
  $bw.Write([Byte]128)   # Height
  $bw.Write([Byte]0)     # Color palette
  $bw.Write([Byte]0)     # Reserved
  $bw.Write([UInt16]1)   # Color planes
  $bw.Write([UInt16]32)  # Bits per pixel
  $bw.Write([UInt32]$pngBytes.Length) # Image data size
  $bw.Write([UInt32]22)  # Offset (6 header + 16 entry)
  $bw.Write($pngBytes)
  $bw.Close()
  $icoStream.Close()
}

$desktopDir = [Environment]::GetFolderPath("Desktop")
$shortcutPath = Join-Path $desktopDir "To Do List Widget.lnk"
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = "wscript.exe"
$sc.Arguments = "`"$vbsPath`""
$sc.WorkingDirectory = $widgetDir
$sc.Description = "To Do List — Windows Desktop Widget"
if (Test-Path $icoPath) {
  $sc.IconLocation = "$icoPath,0"
}
$sc.Save()

Write-Output "Created Desktop shortcut: $shortcutPath"
