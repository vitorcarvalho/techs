rem usage: cd E:\Music\ && C:\Users\Administrator\Documents\git\misc\spotify-downloader\spotify-downloader.bat "https://open.spotify.com/album/2Y9IRtehByVkegoD7TcLfi?si=oQEYPfiFQ3yQiCEHUU-T3g"
@echo off
setlocal enableextensions enabledelayedexpansion

if "%~1"=="" (
    echo Usage: %~nx0 ^<spotify-url^>
    exit /b 1
)

rem Use %* instead of %~1 to preserve '=' signs in URLs
rem (cmd.exe treats '=' as an argument delimiter, breaking Spotify URLs
rem like ?si=TOKEN when called from PowerShell).
set "URL=%*"
set "URL=%URL:"=%"

rem Determine URL type (track | album | playlist).
set "URL_TYPE="
echo "%URL%" | findstr /i /c:"/track/" >nul && set "URL_TYPE=track"
echo "%URL%" | findstr /i /c:"/album/" >nul && set "URL_TYPE=album"
echo "%URL%" | findstr /i /c:"/playlist/" >nul && set "URL_TYPE=playlist"
echo "%URL%" | findstr /i /c:"/show/" >nul && set "URL_TYPE=show"
echo "%URL%" | findstr /i /c:"/episode/" >nul && set "URL_TYPE=episode"

if not defined URL_TYPE (
    echo Unsupported URL: must be a Spotify track, album, playlist, show, or episode URL.
    exit /b 1
)

set "TMPDEPS=%TEMP%\spdl-%RANDOM%-%RANDOM%"
mkdir "%TMPDEPS%" >nul 2>&1
if errorlevel 1 (
    echo Failed to create temp directory.
    exit /b 1
)

rem Step 1: fetch yt-dlp + ffmpeg (temporary).
set "YTDLP_URL_SRC=https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
set "FFMPEG_URL_SRC=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"

set "YTDLP_BIN=%TMPDEPS%\yt-dlp.exe"
set "FFMPEG_ZIP=%TMPDEPS%\ffmpeg.zip"

echo Downloading yt-dlp (temporary)...
curl -fL --progress-bar -o "%YTDLP_BIN%" "%YTDLP_URL_SRC%"
if errorlevel 1 goto :fail

echo Downloading ffmpeg (temporary)...
curl -fL --progress-bar -o "%FFMPEG_ZIP%" "%FFMPEG_URL_SRC%"
if errorlevel 1 goto :fail

echo Extracting ffmpeg...
tar -xf "%FFMPEG_ZIP%" -C "%TMPDEPS%"
if errorlevel 1 goto :fail

set "FFMPEG_BIN="
for /f "delims=" %%F in ('dir /s /b "%TMPDEPS%\ffmpeg.exe" 2^>nul') do (
    if not defined FFMPEG_BIN set "FFMPEG_BIN=%%F"
)

if not defined FFMPEG_BIN (
    echo Failed to locate ffmpeg.exe after extraction.
    goto :fail
)

rem Step 2: write a PowerShell script that scrapes Spotify and runs yt-dlp.
rem Doing the per-track download in PowerShell avoids cmd's parsing issues
rem with special characters (&, |, !, %, ^) in song titles.
set "PS_SCRIPT=%TMPDEPS%\spdl.ps1"
> "%PS_SCRIPT%"  echo $ErrorActionPreference = 'Stop'
>>"%PS_SCRIPT%" echo $ua = 'Mozilla/5.0 (compatible; spdl-script/1.0)'
>>"%PS_SCRIPT%" echo function Get-TrackQuery($u) {
>>"%PS_SCRIPT%" echo     try { $h = (Invoke-WebRequest -Uri $u -UseBasicParsing -UserAgent $ua).Content } catch { return $null }
>>"%PS_SCRIPT%" echo     $song = $null; $artist = $null
>>"%PS_SCRIPT%" echo     if ($h -match '^<title^>(.+?) - song(?: and lyrics)? by (.+?) \^| Spotify^</title^>') {
>>"%PS_SCRIPT%" echo         $song = $matches[1]; $artist = $matches[2]
>>"%PS_SCRIPT%" echo     } elseif ($h -match '^<title^>(.+?) - (.+?) \^| Podcast on Spotify^</title^>') {
>>"%PS_SCRIPT%" echo         $song = $matches[1]; $artist = $matches[2]
>>"%PS_SCRIPT%" echo     } elseif ($h -match '^<meta property="og:title" content="(.+?)"') {
>>"%PS_SCRIPT%" echo         $song = $matches[1]
>>"%PS_SCRIPT%" echo         if ($h -match '^<meta property="og:description" content="(.+?)"') {
>>"%PS_SCRIPT%" echo             $artist = ($matches[1] -split ' \u00b7 ')[0]
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     if ($song -and $artist) { return "$artist - $song" }
>>"%PS_SCRIPT%" echo     return $null
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo function Get-CollectionFolder($h, $type) {
>>"%PS_SCRIPT%" echo     $title = $null; $name = $null
>>"%PS_SCRIPT%" echo     if ($h -match '^<title^>(.+?)^</title^>') { $title = $matches[1] }
>>"%PS_SCRIPT%" echo     if ($type -eq 'album') {
>>"%PS_SCRIPT%" echo         if ($title -and $title -match '^^(.+) - Album by (.+) \^| Spotify$') {
>>"%PS_SCRIPT%" echo             $name = "$($matches[2]) - $($matches[1])"
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo     } elseif ($type -eq 'show') {
>>"%PS_SCRIPT%" echo         if ($title -and $title -match '^^(.+) \^| Podcast on Spotify$') {
>>"%PS_SCRIPT%" echo             $name = $matches[1]
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo     } else {
>>"%PS_SCRIPT%" echo         if ($title -and $title -match '^^(.+) - playlist by .+ \^| Spotify$') {
>>"%PS_SCRIPT%" echo             $name = $matches[1]
>>"%PS_SCRIPT%" echo         } elseif ($title -and $title -match '^^(.+) \^| Spotify Playlist$') {
>>"%PS_SCRIPT%" echo             $name = $matches[1]
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     if (-not $name -and $h -match '^<meta property="og:title" content="(.+?)"') {
>>"%PS_SCRIPT%" echo         $name = $matches[1] -replace ' \^| Spotify$', '' -replace ' \^| Podcast on Spotify$', ''
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     if (-not $name) { $name = $type }
>>"%PS_SCRIPT%" echo     return ($name -replace '[\\/:*?"^<^>^|]', '_')
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo function Invoke-Download($q, $dir) {
>>"%PS_SCRIPT%" echo     $safe = $q -replace '[\\/:*?"^<^>^|]', '_'
>>"%PS_SCRIPT%" echo     $out  = if ($dir) { Join-Path $dir "$safe.%%(ext)s" } else { "$safe.%%(ext)s" }
>>"%PS_SCRIPT%" echo     ^& $env:YTDLP_BIN --ffmpeg-location $env:FFMPEG_BIN --default-search ytsearch1 -x --audio-format mp3 --audio-quality 128K --embed-metadata -o $out $q
>>"%PS_SCRIPT%" echo     return ($LASTEXITCODE -eq 0)
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo $type = $env:URL_TYPE
>>"%PS_SCRIPT%" echo $url  = $env:URL
>>"%PS_SCRIPT%" echo if ($type -eq 'track' -or $type -eq 'episode') {
>>"%PS_SCRIPT%" echo     Write-Host "Fetching Spotify $type metadata..."
>>"%PS_SCRIPT%" echo     $q = Get-TrackQuery $url
>>"%PS_SCRIPT%" echo     if (-not $q) { Write-Error "Failed to extract Spotify $type metadata."; exit 1 }
>>"%PS_SCRIPT%" echo     Write-Host "Match: $q"
>>"%PS_SCRIPT%" echo     if (-not (Invoke-Download $q $null)) { exit 1 }
>>"%PS_SCRIPT%" echo } else {
>>"%PS_SCRIPT%" echo     Write-Host "Fetching Spotify $type page..."
>>"%PS_SCRIPT%" echo     try { $h = (Invoke-WebRequest -Uri $url -UseBasicParsing -UserAgent $ua).Content } catch { Write-Error $_; exit 1 }
>>"%PS_SCRIPT%" echo     if ($type -eq 'show') {
>>"%PS_SCRIPT%" echo         $ms = [regex]::Matches($h, '/episode/([a-zA-Z0-9]+)')
>>"%PS_SCRIPT%" echo     } else {
>>"%PS_SCRIPT%" echo         $ms = [regex]::Matches($h, '^<meta name="music:song" content="(.+?)"')
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     $tracks = @(); $seen = @{}
>>"%PS_SCRIPT%" echo     foreach ($m in $ms) {
>>"%PS_SCRIPT%" echo         $tu = if ($type -eq 'show') { "https://open.spotify.com/episode/" + $m.Groups[1].Value } else { $m.Groups[1].Value }
>>"%PS_SCRIPT%" echo         if (-not $seen.ContainsKey($tu)) { $seen[$tu] = $true; $tracks += $tu }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     if ($tracks.Count -eq 0) { Write-Error "Could not find any items on the $type page."; exit 1 }
>>"%PS_SCRIPT%" echo     $dir = Get-CollectionFolder $h $type
>>"%PS_SCRIPT%" echo     New-Item -ItemType Directory -Force -Path $dir ^| Out-Null
>>"%PS_SCRIPT%" echo     Write-Host "Found $($tracks.Count) item(s) in $type. Saving to: $dir"
>>"%PS_SCRIPT%" echo     $i = 0; $failed = 0
>>"%PS_SCRIPT%" echo     foreach ($tu in $tracks) {
>>"%PS_SCRIPT%" echo         $i++
>>"%PS_SCRIPT%" echo         Write-Host ""; Write-Host "[$i/$($tracks.Count)] $tu"
>>"%PS_SCRIPT%" echo         $q = Get-TrackQuery $tu
>>"%PS_SCRIPT%" echo         if (-not $q) { Write-Warning "Skipping (no metadata): $tu"; $failed++; continue }
>>"%PS_SCRIPT%" echo         Write-Host "Match: $q"
>>"%PS_SCRIPT%" echo         if (-not (Invoke-Download $q $dir)) { Write-Warning "Skipping (download failed): $tu"; $failed++ }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     Write-Host ""; Write-Host "Done. $($tracks.Count - $failed)/$($tracks.Count) item(s) downloaded into '$dir'."
>>"%PS_SCRIPT%" echo }

rem URL, URL_TYPE, YTDLP_BIN and FFMPEG_BIN are exported as env vars
rem to the PowerShell child process automatically.
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%"
if errorlevel 1 goto :fail

set "EXIT_CODE=0"
goto :cleanup

:fail
set "EXIT_CODE=1"

:cleanup
echo Cleaning up temporary dependencies...
if exist "%TMPDEPS%" rmdir /s /q "%TMPDEPS%"
exit /b %EXIT_CODE%