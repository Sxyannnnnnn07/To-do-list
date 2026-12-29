# Persistent Windows 11 SMTC Media Bridge for To Do List Desktop Widgets
# Reads newline-delimited commands from STDIN: poll | playpause | next | prev | quit
# Outputs single-line UTF-8 JSON to STDOUT per command.

[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = "SilentlyContinue"

Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-WinRT($WinRtTask, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(3000) | Out-Null
  if ($netTask.IsCompleted -and -not $netTask.IsFaulted) {
    return $netTask.Result
  }
  return $null
}

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]

$script:manager = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$script:lastThumbKey = ""
$script:lastThumbDataUrl = ""

function Get-BestSession {
  if (-not $script:manager) {
    $script:manager = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  }
  if (-not $script:manager) { return $null }

  $sessions = $script:manager.GetSessions()
  if ($sessions -and $sessions.Count -gt 0) {
    # Prefer Spotify session if present (especially when playing)
    $spotifyPlaying = $null
    $spotifyAny = $null
    $anyPlaying = $null
    foreach ($s in $sessions) {
      $appId = ""
      try { $appId = $s.SourceAppUserModelId } catch {}
      $pb = $null
      try { $pb = $s.GetPlaybackInfo() } catch {}
      $isPlaying = ($pb -and [int]$pb.PlaybackStatus -eq 4)
      if ($appId -match 'Spotify') {
        if ($isPlaying) { $spotifyPlaying = $s }
        if (-not $spotifyAny) { $spotifyAny = $s }
      }
      if ($isPlaying -and -not $anyPlaying) { $anyPlaying = $s }
    }
    if ($spotifyPlaying) { return $spotifyPlaying }
    if ($anyPlaying) { return $anyPlaying }
    if ($spotifyAny) { return $spotifyAny }
  }

  return $script:manager.GetCurrentSession()
}

$asStreamForRead = ([System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1
})[0]

function Get-ThumbnailDataUrl($thumbRef) {
  if (-not $thumbRef -or -not $asStreamForRead) { return "" }
  try {
    $stream = Await-WinRT ($thumbRef.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if (-not $stream) { return "" }
    $ct = ""
    try { $ct = [string]$stream.ContentType } catch {}
    if (-not $ct) { $ct = "image/jpeg" }
    $netStream = $asStreamForRead.Invoke($null, @($stream))
    $ms = New-Object System.IO.MemoryStream
    $netStream.CopyTo($ms)
    $bytes = $ms.ToArray()
    $ms.Dispose()
    $netStream.Dispose()
    try { $stream.Dispose() } catch {}
    if ($bytes.Length -eq 0 -or $bytes.Length -gt 2000000) { return "" }
    return "data:$ct;base64," + [Convert]::ToBase64String($bytes)
  } catch {
    return ""
  }
}

function Emit-MediaState {
  $session = Get-BestSession
  if (-not $session) {
    $obj = @{ active = $false; status = "stopped"; title = ""; artist = ""; album = ""; source = ""; thumbnail = ""; position = 0; duration = 0 }
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
    return
  }

  $props = Await-WinRT ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $pb = $session.GetPlaybackInfo()
  $tl = $session.GetTimelineProperties()

  $title = if ($props -and $props.Title) { [string]$props.Title } else { "" }
  $artist = if ($props -and $props.Artist) { [string]$props.Artist } else { "" }
  $album = if ($props -and $props.AlbumTitle) { [string]$props.AlbumTitle } else { "" }
  $appId = ""
  try { $appId = [string]$session.SourceAppUserModelId } catch {}

  $sourceName = "Media"
  if ($appId -match 'Spotify') { $sourceName = "Spotify" }
  elseif ($appId -match 'Chrome') { $sourceName = "Chrome" }
  elseif ($appId -match 'Edge') { $sourceName = "Edge" }
  elseif ($appId -match 'Music') { $sourceName = "Music" }

  $statusCode = if ($pb) { [int]$pb.PlaybackStatus } else { 0 }
  $statusStr = if ($statusCode -eq 4) { "playing" } elseif ($statusCode -eq 5) { "paused" } else { "stopped" }

  $thumbKey = "$title|$artist|$album"
  if ($thumbKey -ne $script:lastThumbKey) {
    $script:lastThumbKey = $thumbKey
    $script:lastThumbDataUrl = if ($props -and $props.Thumbnail) { Get-ThumbnailDataUrl $props.Thumbnail } else { "" }
  }

  $posSec = 0
  $durSec = 0
  if ($tl) {
    try {
      $durSec = [Math]::Max(0, [Math]::Floor($tl.EndTime.TotalSeconds))
      $basePos = $tl.Position.TotalSeconds
      if ($statusCode -eq 4 -and $tl.LastUpdatedTime) {
        $elapsed = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
        if ($elapsed -gt 0 -and $elapsed -lt 3600) {
          $basePos = $basePos + $elapsed
        }
      }
      $posSec = [Math]::Max(0, [Math]::Min($durSec, [Math]::Floor($basePos)))
    } catch {}
  }

  $obj = @{
    active = ($title.Length -gt 0)
    status = $statusStr
    title = $title
    artist = $artist
    album = $album
    source = $sourceName
    thumbnail = $script:lastThumbDataUrl
    position = $posSec
    duration = $durSec
  }
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $cmd = $line.Trim().ToLower()
  if ($cmd -eq "quit") { break }

  if ($cmd -eq "playpause" -or $cmd -eq "next" -or $cmd -eq "prev") {
    $s = Get-BestSession
    if ($s) {
      if ($cmd -eq "playpause") { $null = Await-WinRT ($s.TryTogglePlayPauseAsync()) ([bool]) }
      elseif ($cmd -eq "next") { $null = Await-WinRT ($s.TrySkipNextAsync()) ([bool]) }
      elseif ($cmd -eq "prev") { $null = Await-WinRT ($s.TrySkipPreviousAsync()) ([bool]) }
      Start-Sleep -Milliseconds 180
    }
    Emit-MediaState
  } elseif ($cmd -match '^seek\s+(\d+(?:\.\d+)?)$') {
    $targetSec = [double]$matches[1]
    $s = Get-BestSession
    if ($s) {
      $ticks = [long][Math]::Round($targetSec * 10000000)
      $null = Await-WinRT ($s.TryChangePlaybackPositionAsync($ticks)) ([bool])
      Start-Sleep -Milliseconds 120
    }
    Emit-MediaState
  } elseif ($cmd -eq "poll") {
    Emit-MediaState
  }
}
