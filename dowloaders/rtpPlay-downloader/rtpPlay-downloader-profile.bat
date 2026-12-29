rem usage: cd E:\TVShows\ && C:\Users\Administrator\Documents\git\misc\rtpPlay-downloader\rtpPlay-downloader-profile.bat "https://www.rtp.pt/play/p4515/herman-enciclopedia"
@echo off
chcp 65001 >nul
setlocal enableextensions enabledelayedexpansion

if "%~1"=="" (
    echo Usage: %~nx0 ^<rtp-play-profile-url^>
    exit /b 1
)

rem Use %* instead of %~1 to preserve '=' signs in URLs.
set "URL=%*"
set "URL=%URL:"=%"

rem Timestamped run log in the downloader (script) folder.
for /f "usebackq delims=" %%T in (`powershell -NoProfile -Command "(Get-Date).ToString('yyyyMMdd-HHmmss')"`) do set "STAMP=%%T"
set "LOGFILE=%~dp0%~n0-%STAMP%.log"
>"%LOGFILE%" echo ==== %~nx0 run started %DATE% %TIME% ====
>>"%LOGFILE%" echo URL: %URL%
set "FAILMSG=Unknown error."

rem Create an isolated temp dir for the dependencies.
set "TMPDEPS=%TEMP%\rtpdl-%RANDOM%-%RANDOM%"
mkdir "%TMPDEPS%" >nul 2>&1
if errorlevel 1 (
    echo Failed to create temp directory.
    set "FAILMSG=Failed to create temp directory."
    goto :fail
)

set "YTDLP_URL=https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
set "FFMPEG_URL=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"

set "YTDLP_BIN=%TMPDEPS%\yt-dlp.exe"
set "FFMPEG_ZIP=%TMPDEPS%\ffmpeg.zip"

set "FAILMSG=Failed to download yt-dlp."
echo Downloading yt-dlp (temporary)...
>>"%LOGFILE%" echo Downloading yt-dlp (temporary)...
curl -fL --progress-bar -o "%YTDLP_BIN%" "%YTDLP_URL%"
if errorlevel 1 goto :fail

set "FAILMSG=Failed to download ffmpeg."
echo Downloading ffmpeg (temporary)...
>>"%LOGFILE%" echo Downloading ffmpeg (temporary)...
curl -fL --progress-bar -o "%FFMPEG_ZIP%" "%FFMPEG_URL%"
if errorlevel 1 goto :fail

set "FAILMSG=Failed to extract ffmpeg."
echo Extracting ffmpeg...
>>"%LOGFILE%" echo Extracting ffmpeg...
tar -xf "%FFMPEG_ZIP%" -C "%TMPDEPS%"
if errorlevel 1 goto :fail

rem Locate ffmpeg.exe inside the versioned extracted folder.
set "FFMPEG_BIN="
for /f "delims=" %%F in ('dir /s /b "%TMPDEPS%\ffmpeg.exe" 2^>nul') do (
    if not defined FFMPEG_BIN set "FFMPEG_BIN=%%F"
)

if not defined FFMPEG_BIN (
    echo Failed to locate ffmpeg.exe after extraction.
    set "FAILMSG=Failed to locate ffmpeg.exe after extraction."
    goto :fail
)

rem Build the PowerShell script that handles scraping and downloading.
set "PS_SCRIPT=%TMPDEPS%\rtpdl.ps1"
> "%PS_SCRIPT%"  echo $ErrorActionPreference = 'Stop'
>>"%PS_SCRIPT%" echo $logFile = $env:LOGFILE
>>"%PS_SCRIPT%" echo if ($logFile) { try { Start-Transcript -Path $logFile -Append -Force ^| Out-Null } catch {} }
>>"%PS_SCRIPT%" echo trap {
>>"%PS_SCRIPT%" echo     Write-Host ''
>>"%PS_SCRIPT%" echo     Write-Host '==== UNHANDLED ERROR ===='
>>"%PS_SCRIPT%" echo     Write-Host ($_ ^| Out-String)
>>"%PS_SCRIPT%" echo     Write-Host '---- Script Stack Trace ----'
>>"%PS_SCRIPT%" echo     Write-Host $_.ScriptStackTrace
>>"%PS_SCRIPT%" echo     Write-Host '---- Exception Detail ----'
>>"%PS_SCRIPT%" echo     Write-Host ($_.Exception ^| Format-List -Force ^| Out-String)
>>"%PS_SCRIPT%" echo     try { Stop-Transcript ^| Out-Null } catch {}
>>"%PS_SCRIPT%" echo     exit 1
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo $ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
>>"%PS_SCRIPT%" echo $url      = $env:URL
>>"%PS_SCRIPT%" echo $ytdlp    = $env:YTDLP_BIN
>>"%PS_SCRIPT%" echo $ffmpeg   = $env:FFMPEG_BIN
>>"%PS_SCRIPT%" echo $tmpDir   = $env:TMPDEPS
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo # Fetch profile page
>>"%PS_SCRIPT%" echo Write-Host 'Fetching program page...'
>>"%PS_SCRIPT%" echo try {
>>"%PS_SCRIPT%" echo     $html = (Invoke-WebRequest -Uri $url -UseBasicParsing -UserAgent $ua).Content
>>"%PS_SCRIPT%" echo } catch {
>>"%PS_SCRIPT%" echo     Write-Error "Failed to fetch program page: $_"
>>"%PS_SCRIPT%" echo     exit 1
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo # Extract program name and season from title
>>"%PS_SCRIPT%" echo # Format: "Herman Enciclopedia, temporada 1 -  RTP Play"
>>"%PS_SCRIPT%" echo $programName = 'Program'; $seasonNum = $null
>>"%PS_SCRIPT%" echo if ($html -match '^<title^>(.+?)\s*-\s*RTP Play^</title^>') {
>>"%PS_SCRIPT%" echo     $raw = $matches[1].Trim()
>>"%PS_SCRIPT%" echo     if ($raw -match '^(.+?),\s*temporada\s+(\d+)$') {
>>"%PS_SCRIPT%" echo         $programName = $matches[1].Trim()
>>"%PS_SCRIPT%" echo         $seasonNum = [int]$matches[2]
>>"%PS_SCRIPT%" echo     } else {
>>"%PS_SCRIPT%" echo         $programName = $raw
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo # Show description from the program page meta description
>>"%PS_SCRIPT%" echo $showDesc = $null
>>"%PS_SCRIPT%" echo if ($html -match '^<meta name="description" content="([^"]*)"') {
>>"%PS_SCRIPT%" echo     $showDesc = [System.Net.WebUtility]::HtmlDecode($matches[1]).Trim()
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo $safeProgram = $programName -replace '[\\/:*?"^<^>^|]', '_'
>>"%PS_SCRIPT%" echo if (-not (Test-Path $safeProgram)) { New-Item -ItemType Directory -Force -Path $safeProgram ^| Out-Null }
>>"%PS_SCRIPT%" echo # Save the show poster (og:image) into the show folder so Plex can use it as the series image
>>"%PS_SCRIPT%" echo if ($html -match 'property="og:image" content="([^"]+)"') {
>>"%PS_SCRIPT%" echo     $posterUrl = [System.Net.WebUtility]::HtmlDecode($matches[1])
>>"%PS_SCRIPT%" echo     try { Invoke-WebRequest -Uri $posterUrl -UseBasicParsing -UserAgent $ua -OutFile (Join-Path $safeProgram 'poster.jpg') -ErrorAction Stop } catch {}
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo # Extract episodes: episode-item anchors carry the href; Ep. N lives in a nested div and the date in the following sr-only meta.
>>"%PS_SCRIPT%" echo $epMatches = [regex]::Matches($html, '(?s)href="(/play/p\d+/e\d+/[^"]+)".*?class="episode-item.*?Ep\.\s*(\d+).*?content="([^"]*)"')
>>"%PS_SCRIPT%" echo $episodes = @(); $seen = @{}
>>"%PS_SCRIPT%" echo foreach ($m in $epMatches) {
>>"%PS_SCRIPT%" echo     $epPath = $m.Groups[1].Value
>>"%PS_SCRIPT%" echo     if (-not $seen.ContainsKey($epPath)) {
>>"%PS_SCRIPT%" echo         $seen[$epPath] = $true
>>"%PS_SCRIPT%" echo         $epTitle = ''
>>"%PS_SCRIPT%" echo         $dm = [regex]::Match($m.Groups[3].Value, 'Ep\.\s*\d+\s+(.+)$')
>>"%PS_SCRIPT%" echo         if ($dm.Success) { $epTitle = $dm.Groups[1].Value.Trim() }
>>"%PS_SCRIPT%" echo         $episodes += @{ Path = $epPath; Num = [int]$m.Groups[2].Value; Title = $epTitle }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo if ($episodes.Count -eq 0) {
>>"%PS_SCRIPT%" echo     Write-Error 'No episodes found on the program page.'
>>"%PS_SCRIPT%" echo     exit 1
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo Write-Host "Program: $programName"
>>"%PS_SCRIPT%" echo if ($seasonNum) { Write-Host "Season: $seasonNum" }
>>"%PS_SCRIPT%" echo Write-Host "Found $($episodes.Count) episode(s)."
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo $failed = 0; $i = 0
>>"%PS_SCRIPT%" echo foreach ($ep in $episodes) {
>>"%PS_SCRIPT%" echo     $i++
>>"%PS_SCRIPT%" echo     $epNum = $ep.Num; $epTitle = $ep.Title
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     if ($seasonNum) {
>>"%PS_SCRIPT%" echo         $filename = 'S{0:D2}E{1:D2} - {2}' -f $seasonNum, $epNum, $epTitle
>>"%PS_SCRIPT%" echo     } else {
>>"%PS_SCRIPT%" echo         $filename = 'Ep. {0:D2} - {1}' -f $epNum, $epTitle
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo     $filename = $filename -replace '[\\/:*?"^<^>^|]', '_'
>>"%PS_SCRIPT%" echo     $outFile = Join-Path $safeProgram "$filename.mp4"
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     Write-Host ''; Write-Host "[$i/$($episodes.Count)] Downloading: $filename"
>>"%PS_SCRIPT%" echo     $epUrl = "https://www.rtp.pt$($ep.Path)"
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     # Fetch episode page to check for parts
>>"%PS_SCRIPT%" echo     try {
>>"%PS_SCRIPT%" echo         $epHtml = (Invoke-WebRequest -Uri $epUrl -UseBasicParsing -UserAgent $ua).Content
>>"%PS_SCRIPT%" echo     } catch {
>>"%PS_SCRIPT%" echo         Write-Warning "Failed to fetch episode page: $epUrl"
>>"%PS_SCRIPT%" echo         $failed++; continue
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     # Episode synopsis from the episode page meta description
>>"%PS_SCRIPT%" echo     $epSynopsis = $null
>>"%PS_SCRIPT%" echo     if ($epHtml -match '^<meta name="description" content="([^"]*)"') {
>>"%PS_SCRIPT%" echo         $epSynopsis = [System.Net.WebUtility]::HtmlDecode($matches[1]).Trim()
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     # Episode thumbnail: per-episode screenshot, fall back to the page og:image
>>"%PS_SCRIPT%" echo     $thumbFile = $null; $thumbUrl = $null
>>"%PS_SCRIPT%" echo     $tm = [regex]::Match($epHtml, 'https://cdn-images\.rtp\.pt/multimedia/screenshots/[A-Za-z0-9/._-]+?\.jpg')
>>"%PS_SCRIPT%" echo     if ($tm.Success) { $thumbUrl = $tm.Value } elseif ($epHtml -match 'property="og:image" content="([^"]+)"') { $thumbUrl = [System.Net.WebUtility]::HtmlDecode($matches[1]) }
>>"%PS_SCRIPT%" echo     if ($thumbUrl) {
>>"%PS_SCRIPT%" echo         $thumbFile = Join-Path $tmpDir 'thumb.jpg'
>>"%PS_SCRIPT%" echo         try { Invoke-WebRequest -Uri $thumbUrl -UseBasicParsing -UserAgent $ua -OutFile $thumbFile -ErrorAction Stop } catch { $thumbFile = $null }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     # Detect parts
>>"%PS_SCRIPT%" echo     $partUrls = @($epUrl)
>>"%PS_SCRIPT%" echo     $partMatches2 = [regex]::Matches($epHtml, 'href="(/play/p\d+/e\d+/[^"]+/\d+)"')
>>"%PS_SCRIPT%" echo     $seenParts = @{}
>>"%PS_SCRIPT%" echo     foreach ($pm in $partMatches2) {
>>"%PS_SCRIPT%" echo         $pp = $pm.Groups[1].Value
>>"%PS_SCRIPT%" echo         if (-not $seenParts.ContainsKey($pp)) {
>>"%PS_SCRIPT%" echo             $seenParts[$pp] = $true
>>"%PS_SCRIPT%" echo             $partUrls += "https://www.rtp.pt$pp"
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     if ($partUrls.Count -gt 1) { Write-Host "  $($partUrls.Count) parts detected." }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     if (Test-Path $outFile) {
>>"%PS_SCRIPT%" echo         Write-Host '  Already downloaded; forcing metadata only.'
>>"%PS_SCRIPT%" echo     } elseif ($partUrls.Count -eq 1) {
>>"%PS_SCRIPT%" echo         ^& $ytdlp --ffmpeg-location $ffmpeg --downloader "dash,m3u8:ffmpeg" -f 'bv*+ba/b' --merge-output-format mp4 --force-overwrites -o $outFile $epUrl
>>"%PS_SCRIPT%" echo         if ($LASTEXITCODE -ne 0) {
>>"%PS_SCRIPT%" echo             Write-Warning "Failed to download: $epUrl"
>>"%PS_SCRIPT%" echo             $failed++; continue
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo     } else {
>>"%PS_SCRIPT%" echo         $partFiles = @(); $partFailed = $false
>>"%PS_SCRIPT%" echo         for ($p = 0; $p -lt $partUrls.Count; $p++) {
>>"%PS_SCRIPT%" echo             $partFile = Join-Path $tmpDir "part_$($p + 1).mp4"
>>"%PS_SCRIPT%" echo             Write-Host "  Part $($p + 1)/$($partUrls.Count)..."
>>"%PS_SCRIPT%" echo             ^& $ytdlp --ffmpeg-location $ffmpeg --downloader "dash,m3u8:ffmpeg" -f 'bv*+ba/b' --merge-output-format mp4 -o $partFile $partUrls[$p]
>>"%PS_SCRIPT%" echo             if ($LASTEXITCODE -ne 0) {
>>"%PS_SCRIPT%" echo                 Write-Warning "Failed to download part $($p + 1): $($partUrls[$p])"
>>"%PS_SCRIPT%" echo                 $partFailed = $true; break
>>"%PS_SCRIPT%" echo             }
>>"%PS_SCRIPT%" echo             $partFiles += $partFile
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo         if ($partFailed) {
>>"%PS_SCRIPT%" echo             $failed++
>>"%PS_SCRIPT%" echo             foreach ($pf in $partFiles) { if (Test-Path $pf) { Remove-Item $pf } }
>>"%PS_SCRIPT%" echo             continue
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo         # Concatenate parts
>>"%PS_SCRIPT%" echo         Write-Host "  Concatenating $($partFiles.Count) parts..."
>>"%PS_SCRIPT%" echo         $concatFile = Join-Path $tmpDir 'concat.txt'
>>"%PS_SCRIPT%" echo         $partFiles ^| ForEach-Object { "file '$($_ -replace "\\", "/")'" } ^| Set-Content -Path $concatFile -Encoding UTF8
>>"%PS_SCRIPT%" echo         ^& $ffmpeg -f concat -safe 0 -i $concatFile -c copy $outFile -y
>>"%PS_SCRIPT%" echo         if ($LASTEXITCODE -ne 0) {
>>"%PS_SCRIPT%" echo             Write-Warning "Concatenation failed for: $filename"
>>"%PS_SCRIPT%" echo             if (Test-Path $outFile) { Remove-Item $outFile }
>>"%PS_SCRIPT%" echo             $failed++
>>"%PS_SCRIPT%" echo         }
>>"%PS_SCRIPT%" echo         foreach ($pf in $partFiles) { if (Test-Path $pf) { Remove-Item $pf } }
>>"%PS_SCRIPT%" echo         if (Test-Path $concatFile) { Remove-Item $concatFile }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo     # Embed metadata so media servers (Plex) can identify the file
>>"%PS_SCRIPT%" echo     if (Test-Path $outFile) {
>>"%PS_SCRIPT%" echo         $mTitle = if ($epTitle) { $epTitle } else { $filename }
>>"%PS_SCRIPT%" echo         $metaTmp = Join-Path $tmpDir 'meta_out.mp4'
>>"%PS_SCRIPT%" echo         if (Test-Path $metaTmp) { Remove-Item $metaTmp }
>>"%PS_SCRIPT%" echo         Move-Item $outFile $metaTmp -Force
>>"%PS_SCRIPT%" echo         # Strip embedded double quotes so native ffmpeg arg passing does not split the values
>>"%PS_SCRIPT%" echo         $mTitle = $mTitle.Replace([char]34, [char]39); $programName = $programName.Replace([char]34, [char]39)
>>"%PS_SCRIPT%" echo         if ($epSynopsis) { $epSynopsis = $epSynopsis.Replace([char]34, [char]39) }
>>"%PS_SCRIPT%" echo         if ($showDesc) { $showDesc = $showDesc.Replace([char]34, [char]39) }
>>"%PS_SCRIPT%" echo         $mArgs = @('-i', $metaTmp)
>>"%PS_SCRIPT%" echo         if ($thumbFile) { $mArgs += @('-i', $thumbFile) }
>>"%PS_SCRIPT%" echo         $mArgs += @('-map', '0:v:0', '-map', '0:a?')
>>"%PS_SCRIPT%" echo         if ($thumbFile) { $mArgs += @('-map', '1', '-disposition:v:1', 'attached_pic') }
>>"%PS_SCRIPT%" echo         $mArgs += @('-c', 'copy', '-movflags', '+faststart', '-metadata', 'media_type=10', '-metadata', "title=$mTitle", '-metadata', "show=$programName")
>>"%PS_SCRIPT%" echo         if ($seasonNum) { $mArgs += @('-metadata', "season_number=$seasonNum") }
>>"%PS_SCRIPT%" echo         if ($epNum) { $mArgs += @('-metadata', "episode_sort=$epNum", '-metadata', "episode_id=$epNum") }
>>"%PS_SCRIPT%" echo         if ($epSynopsis) { $mArgs += @('-metadata', "synopsis=$epSynopsis", '-metadata', "description=$epSynopsis") }
>>"%PS_SCRIPT%" echo         if ($showDesc) { $mArgs += @('-metadata', "comment=$showDesc") }
>>"%PS_SCRIPT%" echo         $mArgs += @($outFile, '-y')
>>"%PS_SCRIPT%" echo         ^& $ffmpeg @mArgs
>>"%PS_SCRIPT%" echo         if ($LASTEXITCODE -ne 0 -or -not (Test-Path $outFile)) {
>>"%PS_SCRIPT%" echo             Write-Warning 'Metadata embedding failed; keeping original.'
>>"%PS_SCRIPT%" echo             if (Test-Path $outFile) { Remove-Item $outFile }
>>"%PS_SCRIPT%" echo             Move-Item $metaTmp $outFile -Force
>>"%PS_SCRIPT%" echo         } else { Remove-Item $metaTmp }
>>"%PS_SCRIPT%" echo     }
>>"%PS_SCRIPT%" echo }
>>"%PS_SCRIPT%" echo.
>>"%PS_SCRIPT%" echo Write-Host ''
>>"%PS_SCRIPT%" echo Write-Host "Done. $($episodes.Count - $failed)/$($episodes.Count) episode(s) downloaded into '$safeProgram'."
>>"%PS_SCRIPT%" echo try { Stop-Transcript ^| Out-Null } catch {}
>>"%PS_SCRIPT%" echo if ($failed -gt 0) { exit 1 }

set "FAILMSG=PowerShell processing reported an error (see stack trace above in this log)."
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%"
if errorlevel 1 goto :fail

set "EXIT_CODE=0"
goto :cleanup

:fail
set "EXIT_CODE=1"
>>"%LOGFILE%" echo [ERROR] !FAILMSG!

:cleanup
echo Cleaning up temporary dependencies...
if exist "%TMPDEPS%" rmdir /s /q "%TMPDEPS%"
if "%EXIT_CODE%"=="0" (
    >>"%LOGFILE%" echo ==== RESULT: SUCCESS ====
) else (
    >>"%LOGFILE%" echo ==== RESULT: FAILURE ====
)
echo Log written to: %LOGFILE%
exit /b %EXIT_CODE%
