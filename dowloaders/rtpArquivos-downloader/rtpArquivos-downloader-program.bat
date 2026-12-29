rem usage: cd E:\TVShows\ && C:\Users\Administrator\Documents\git\misc\rtpArquivos-donwloader\rtpArquivos-donwloader-program.bat "https://arquivos.rtp.pt/programas/nos-os-ricos-temporada-ix/"
@echo off
chcp 65001 >nul
setlocal enableextensions enabledelayedexpansion

if "%~1"=="" (
    echo Usage: %~nx0 ^<rtp-arquivos-program-url^>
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
set "TMPDEPS=%TEMP%\rtparqdl-%RANDOM%-%RANDOM%"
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

rem The PowerShell logic is embedded after the :::PSEOF::: marker below.
rem Extract it to a temp .ps1 (LastIndexOf skips this command's own copy).
set "PS_SCRIPT=%TMPDEPS%\rtparqdl.ps1"
set "SELF=%~f0"
set "FAILMSG=Failed to extract embedded PowerShell script."
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-Content -Raw -LiteralPath $env:SELF; $i = $c.LastIndexOf('::::PSEOF::::'); $b = $c.Substring($i + 13) -replace '^[\r\n]+',''; Set-Content -LiteralPath $env:PS_SCRIPT -Value $b -Encoding UTF8"
if errorlevel 1 goto :fail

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

::::PSEOF::::
$ErrorActionPreference = 'Stop'
$logFile = $env:LOGFILE
if ($logFile) { try { Start-Transcript -Path $logFile -Append -Force | Out-Null } catch {} }
trap {
    Write-Host ''
    Write-Host '==== UNHANDLED ERROR ===='
    Write-Host ($_ | Out-String)
    Write-Host '---- Script Stack Trace ----'
    Write-Host $_.ScriptStackTrace
    Write-Host '---- Exception Detail ----'
    Write-Host ($_.Exception | Format-List -Force | Out-String)
    try { Stop-Transcript | Out-Null } catch {}
    exit 1
}
$ua     = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
$ytdlp  = $env:YTDLP_BIN
$ffmpeg = $env:FFMPEG_BIN
$tmpDir = $env:TMPDEPS
$site   = 'https://arquivos.rtp.pt'

$RomanList = @('i','ii','iii','iv','v','vi','vii','viii','ix','x','xi','xii','xiii','xiv','xv')
$RomanMap  = @{}
for ($n = 0; $n -lt $RomanList.Count; $n++) { $RomanMap[$RomanList[$n]] = $n + 1 }

function Get-Html([string]$u) {
    try {
        return (Invoke-WebRequest -Uri $u -UseBasicParsing -UserAgent $ua).Content
    } catch {
        $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
        if ($code) { throw "HTTP $code requesting $u" }
        throw "Request failed for ${u}: $($_.Exception.Message)"
    }
}

# Quietly probe a URL via HttpWebRequest. Returns the HTML on 200, or $null on any
# failure (e.g. an expected 404 on a non-existent page) without dumping the
# response body into the transcript like Invoke-WebRequest does under -ErrorAction Stop.
function Try-GetHtml([string]$u) {
    try {
        $req = [System.Net.HttpWebRequest]::Create($u)
        $req.UserAgent = $ua
        $req.Method = 'GET'
        $req.Timeout = 30000
        $resp = $req.GetResponse()
        $sr = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $body = $sr.ReadToEnd()
        $sr.Close(); $resp.Close()
        return $body
    } catch {
        return $null
    }
}

# Run an external tool, streaming its output to the log as plain text. Setting
# ErrorActionPreference to Continue stops yt-dlp's stderr (e.g. an expected 403)
# from raising a terminating NativeCommandError; stringifying each line keeps
# PowerShell error-record noise (At line:.. / CategoryInfo / FullyQualifiedErrorId)
# out of the log. Returns the tool's exit code.
function Invoke-Native([string]$exe, [string[]]$argList) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $exe @argList 2>&1 | ForEach-Object { Write-Host ([string]$_) }; return $LASTEXITCODE }
    finally { $ErrorActionPreference = $prev }
}

# Remux the finished mp4 with media-server (Plex) metadata and a cover image.
# -c copy keeps the streams intact; we route via a temp file since ffmpeg cannot
# edit in place. Mapping only 0:v:0 + 0:a? (not the whole input) drops any cover
# art from a previous run so repeated forced passes never accumulate streams; the
# scraped thumbnail is then attached fresh as the attached_pic cover. Embedded
# double quotes are swapped for single quotes so native ffmpeg arg passing does
# not split the value into separate tokens.
function Add-Metadata([string]$file, $meta) {
    if (-not (Test-Path -LiteralPath $file)) { return $false }
    $tmp = Join-Path $tmpDir 'meta_tmp.mp4'
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
    Move-Item -LiteralPath $file -Destination $tmp -Force
    $thumb = $null
    if ($meta.Thumb -and (Test-Path -LiteralPath $meta.Thumb)) { $thumb = $meta.Thumb }
    $mArgs = @('-i', $tmp)
    if ($thumb) { $mArgs += @('-i', $thumb) }
    $mArgs += @('-map', '0:v:0', '-map', '0:a?')
    if ($thumb) { $mArgs += @('-map', '1', '-disposition:v:1', 'attached_pic') }
    $mArgs += @('-c', 'copy', '-movflags', '+faststart', '-metadata', 'media_type=10')
    if ($meta.Title)         { $mArgs += @('-metadata', "title=$($meta.Title.Replace([char]34,[char]39))") }
    if ($meta.Program)       { $mArgs += @('-metadata', "show=$($meta.Program.Replace([char]34,[char]39))") }
    if ($meta.Season -gt 0)  { $mArgs += @('-metadata', "season_number=$($meta.Season)") }
    if ($meta.Episode -gt 0) { $mArgs += @('-metadata', "episode_sort=$($meta.Episode)", '-metadata', "episode_id=$($meta.Episode)") }
    if ($meta.Synopsis)      { $mArgs += @('-metadata', "synopsis=$($meta.Synopsis.Replace([char]34,[char]39))", '-metadata', "description=$($meta.Synopsis.Replace([char]34,[char]39))") }
    if ($meta.ShowDesc)      { $mArgs += @('-metadata', "comment=$($meta.ShowDesc.Replace([char]34,[char]39))") }
    $mArgs += @($file, '-y')
    $code = Invoke-Native $ffmpeg $mArgs
    if ($code -ne 0 -or -not (Test-Path -LiteralPath $file)) {
        Write-Warning "Metadata embedding failed for $file; keeping original."
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
        Move-Item -LiteralPath $tmp -Destination $file -Force
        return $false
    }
    Remove-Item -LiteralPath $tmp -Force
    return $true
}

function Decode([string]$t) { if ($null -eq $t) { return '' } return [System.Net.WebUtility]::HtmlDecode($t).Trim() }

function Get-OgImage([string]$html) {
    $m = [regex]::Match($html, '(?s)og:image"\s+content="([^"]+)"')
    if ($m.Success) { return (Decode $m.Groups[1].Value) }
    return $null
}

function Get-OgDesc([string]$html) {
    $m = [regex]::Match($html, '(?s)og:description"\s+content="([^"]*)"')
    if ($m.Success) { return (Decode $m.Groups[1].Value) }
    return ''
}

# Download an image (show poster or episode thumbnail) to $dest. Returns the path
# on success or $null so callers can treat a missing image as optional.
function Save-Image([string]$imgUrl, [string]$dest) {
    if ([string]::IsNullOrWhiteSpace($imgUrl)) { return $null }
    try {
        Invoke-WebRequest -Uri $imgUrl -UseBasicParsing -UserAgent $ua -OutFile $dest -ErrorAction Stop
        if (Test-Path -LiteralPath $dest) { return $dest }
    } catch {}
    return $null
}

function Sanitize([string]$name) {
    $n = $name -replace '[\\/:*?"<>|]', '_'
    $n = $n -replace '\s+', ' '
    return $n.Trim().TrimEnd('.')
}

function Roman-ToInt([string]$r) { $k = $r.ToLower(); if ($RomanMap.ContainsKey($k)) { return $RomanMap[$k] } return 1 }

function Get-MediaUrl([string]$html) {
    $m = [regex]::Match($html, 'file:\s*(\{[^}]*\})')
    if (-not $m.Success) { return $null }
    $json = $m.Groups[1].Value
    $mf = [regex]::Match($json, '"fps"\s*:\s*"([^"]+)"')
    if ($mf.Success) { return ($mf.Groups[1].Value -replace '/drm-fps/', '/hls/') }
    $md = [regex]::Match($json, '"dash"\s*:\s*"([^"]+)"')
    if ($md.Success) { return ($md.Groups[1].Value -replace '/drm-dash/', '/dash/') }
    return $null
}

function Get-Title([string]$html) {
    $m = [regex]::Match($html, '(?s)<title>(.*?)</title>')
    if (-not $m.Success) { return 'RTPArquivos' }
    $t = Decode $m.Groups[1].Value
    return ($t -replace '\s*[-\u2013]\s*RTP Arquivos\s*$', '').Trim()
}

function Get-Season([string]$html) {
    $m = [regex]::Match($html, '(?s)Nome da s.rie:.*?meta-value"\s*>\s*([^<]+?)\s*<')
    if (-not $m.Success) { return 0 }
    $val = Decode $m.Groups[1].Value
    $rm = [regex]::Match($val, '(?i)\b([ivxlcdm]+)\s*$')
    if ($rm.Success) { return (Roman-ToInt $rm.Groups[1].Value) }
    return 0
}

function Get-EpisodeMeta([string]$firstHtml, [string]$showDesc = '') {
    $title = Get-Title $firstHtml
    $program = $title; $epNum = 0
    $em = [regex]::Match($title, '(?s)^(.+?)\s*[-\u2013]\s*Epis.dio\s*(\d+)')
    if ($em.Success) { $program = $em.Groups[1].Value.Trim(); $epNum = [int]$em.Groups[2].Value }
    $season = Get-Season $firstHtml
    $cleanTitle = ($title -replace '(?s),?\s*Parte\s+[ivxlcdmIVXLCDM]+\s*$', '').Trim()
    $synopsis = ''
    $sm = [regex]::Match($firstHtml, '(?s)og:description"\s+content="([^"]*)"')
    if ($sm.Success) { $synopsis = Decode $sm.Groups[1].Value }
    # Episode cover from the page og:image (downloaded fresh each pass).
    $thumb = Save-Image (Get-OgImage $firstHtml) (Join-Path $tmpDir 'thumb.jpg')
    if ($season -gt 0 -and $epNum -gt 0) { $name = Sanitize ('S{0:D2}E{1:D2} - {2}' -f $season, $epNum, $program) }
    elseif ($epNum -gt 0) { $name = Sanitize ('Episodio {0:D2} - {1}' -f $epNum, $program) }
    else { $name = Sanitize $cleanTitle }
    return [pscustomobject]@{ Name = $name; Program = $program; Season = $season; Episode = $epNum; Title = $cleanTitle; Synopsis = $synopsis; Thumb = $thumb; ShowDesc = $showDesc }
}

function Build-Episode([string[]]$partUrls, [string]$outDir, [string]$showDesc = '') {
    if ([string]::IsNullOrWhiteSpace($outDir)) { $outDir = '.' }
    $firstHtml = Get-Html $partUrls[0]
    $meta = Get-EpisodeMeta $firstHtml $showDesc
    $name = $meta.Name
    $outFile = Join-Path $outDir "$name.mp4"

    # If the episode is already on disk, skip the download but still force the
    # metadata/cover refresh so existing libraries get updated tags.
    if (Test-Path -LiteralPath $outFile) {
        Write-Host "Episode: $name (already downloaded; forcing metadata)"
        Add-Metadata $outFile $meta | Out-Null
        return $true
    }

    $medias = @()
    for ($i = 0; $i -lt $partUrls.Count; $i++) {
        $h = if ($i -eq 0) { $firstHtml } else { Get-Html $partUrls[$i] }
        $mu = Get-MediaUrl $h
        if (-not $mu) { Write-Warning "No media found at $($partUrls[$i])"; return $false }
        $medias += $mu
    }

    Write-Host "Episode: $name ($($medias.Count) part(s))"
    if ($medias.Count -eq 1) {
        $code = Invoke-Native $ytdlp @('--ffmpeg-location', $ffmpeg, '--downloader', 'dash,m3u8:ffmpeg', '-f', 'bv*+ba/b', '--merge-output-format', 'mp4', '--force-overwrites', '-o', $outFile, $medias[0])
        if ($code -ne 0) { Write-Warning "Download failed: $($partUrls[0])"; return $false }
        Add-Metadata $outFile $meta | Out-Null
        return $true
    }

    $partFiles = @()
    for ($i = 0; $i -lt $medias.Count; $i++) {
        $pf = Join-Path $tmpDir ("part_{0}.mp4" -f ($i + 1))
        if (Test-Path -LiteralPath $pf) { Remove-Item -LiteralPath $pf -Force }
        Write-Host "  Downloading part $($i + 1)/$($medias.Count)..."
        $code = Invoke-Native $ytdlp @('--ffmpeg-location', $ffmpeg, '--downloader', 'dash,m3u8:ffmpeg', '-f', 'bv*+ba/b', '--merge-output-format', 'mp4', '-o', $pf, $medias[$i])
        if ($code -ne 0) {
            Write-Warning "Failed to download part $($i + 1)."
            foreach ($x in $partFiles) { if (Test-Path -LiteralPath $x) { Remove-Item -LiteralPath $x -Force } }
            return $false
        }
        $partFiles += $pf
    }

    Write-Host "  Concatenating $($partFiles.Count) parts..."
    $concat = Join-Path $tmpDir 'concat.txt'
    $partFiles | ForEach-Object { "file '$($_ -replace '\\', '/')'" } | Set-Content -LiteralPath $concat -Encoding UTF8
    $ok = ((Invoke-Native $ffmpeg @('-f', 'concat', '-safe', '0', '-i', $concat, '-c', 'copy', $outFile, '-y')) -eq 0)
    if (-not $ok) { Write-Warning "Concatenation failed: $name"; if (Test-Path -LiteralPath $outFile) { Remove-Item -LiteralPath $outFile -Force } }
    foreach ($x in $partFiles) { if (Test-Path -LiteralPath $x) { Remove-Item -LiteralPath $x -Force } }
    if (Test-Path -LiteralPath $concat) { Remove-Item -LiteralPath $concat -Force }
    if ($ok) { Add-Metadata $outFile $meta | Out-Null }
    return $ok
}

$url = $env:URL
if ($url -notmatch 'arquivos\.rtp\.pt/programas/') {
    Write-Host "[ERROR] Not an RTP Arquivos program URL: $url"
    Write-Host 'Expected a link like https://arquivos.rtp.pt/programas/<slug>/'
    Write-Host 'For rtp.pt/play links use the rtpPlay-downloader instead.'
    try { Stop-Transcript | Out-Null } catch {}
    exit 1
}
$slug = (($url -replace '/+$', '') -split '/programas/')[-1]
$progUrl = "$site/programas/$slug/"
Write-Host 'Fetching program page...'
$html = Get-Html $progUrl
$progTitle = Get-Title $html
$folder = Sanitize $progTitle
if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Force -Path $folder | Out-Null }
Write-Host "Program: $progTitle"
# Show-level metadata: description embedded per episode, poster.jpg saved in the
# show folder so media servers (Plex) can use it as the series image.
$showDesc = Get-OgDesc $html
Save-Image (Get-OgImage $html) (Join-Path $folder 'poster.jpg') | Out-Null

$pages = 1
foreach ($pm in [regex]::Matches($html, '/programas/' + [regex]::Escape($slug) + '/page/(\d+)/')) {
    $pnum = [int]$pm.Groups[1].Value
    if ($pnum -gt $pages) { $pages = $pnum }
}
Write-Host "Pages: $pages"

$contentUrls = New-Object System.Collections.Generic.List[string]
$seen = @{}
for ($p = 1; $p -le $pages; $p++) {
    $pageHtml = if ($p -eq 1) { $html } else { Try-GetHtml "$site/programas/$slug/page/$p/" }
    if (-not $pageHtml) { continue }
    foreach ($cm in [regex]::Matches($pageHtml, 'href="(https://arquivos\.rtp\.pt/conteudos/[a-z0-9][^"]*)"')) {
        $c = $cm.Groups[1].Value
        if (-not $c.EndsWith('/')) { $c = "$c/" }
        if (-not $seen.ContainsKey($c)) { $seen[$c] = $true; $contentUrls.Add($c) }
    }
}
Write-Host "Found $($contentUrls.Count) content item(s)."

$order = New-Object System.Collections.Generic.List[string]
$groups = @{}
foreach ($c in $contentUrls) {
    $cslug = (($c -replace '/+$', '') -split '/conteudos/')[-1]
    $pm = [regex]::Match($cslug, '^(.+)-parte-([ivxlcdm]+)-(\d+)$')
    if ($pm.Success) { $key = $pm.Groups[1].Value + '|' + $pm.Groups[3].Value; $idx = Roman-ToInt $pm.Groups[2].Value }
    else { $key = $cslug; $idx = 1 }
    if (-not $groups.ContainsKey($key)) { $groups[$key] = New-Object System.Collections.Generic.List[object]; $order.Add($key) }
    $groups[$key].Add([pscustomobject]@{ Idx = $idx; Url = $c })
}

$total = $order.Count; $done = 0; $failed = 0; $i = 0
foreach ($key in $order) {
    $i++
    $parts = @($groups[$key] | Sort-Object Idx | ForEach-Object { $_.Url })
    Write-Host ''
    Write-Host "[$i/$total] Episode with $($parts.Count) part(s)..."
    if (@(Build-Episode $parts $folder $showDesc)[-1]) { $done++ } else { $failed++ }
}

Write-Host ''
Write-Host "Done. $done/$total episode(s) downloaded into '$folder'."
if ($failed -gt 0) { try { Stop-Transcript | Out-Null } catch {}; exit 1 }
try { Stop-Transcript | Out-Null } catch {}
