@echo off
chcp 65001 >nul
setlocal enableextensions enabledelayedexpansion

if "%~2"=="" (
    echo Usage: %~nx0 ^<youtube-channel-url^> ^<search-string^>
    exit /b 1
)

set "URL=%~1"
set "SEARCH_STRING=%~2"

rem Create an isolated temp dir for the dependencies.
set "TMPDEPS=%TEMP%\ytdl-%RANDOM%-%RANDOM%"
mkdir "%TMPDEPS%" >nul 2>&1
if errorlevel 1 (
    echo Failed to create temp directory.
    exit /b 1
)

set "YTDLP_URL=https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
set "FFMPEG_URL=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"

set "YTDLP_BIN=%TMPDEPS%\yt-dlp.exe"
set "FFMPEG_ZIP=%TMPDEPS%\ffmpeg.zip"

echo Downloading yt-dlp (temporary)...
curl -fL --progress-bar -o "%YTDLP_BIN%" "%YTDLP_URL%"
if errorlevel 1 goto :fail

echo Downloading ffmpeg (temporary)...
curl -fL --progress-bar -o "%FFMPEG_ZIP%" "%FFMPEG_URL%"
if errorlevel 1 goto :fail

echo Extracting ffmpeg...
tar -xf "%FFMPEG_ZIP%" -C "%TMPDEPS%"
if errorlevel 1 goto :fail

rem Locate ffmpeg.exe inside the versioned extracted folder.
set "FFMPEG_BIN="
for /f "delims=" %%F in ('dir /s /b "%TMPDEPS%\ffmpeg.exe" 2^>nul') do (
    if not defined FFMPEG_BIN set "FFMPEG_BIN=%%F"
)

if not defined FFMPEG_BIN (
    echo Failed to locate ffmpeg.exe after extraction.
    goto :fail
)

echo Checking for new videos matching "%SEARCH_STRING%"...
set "ANY_DOWNLOADED=0"
if exist "%TMPDEPS%\ytdl-out.txt" del "%TMPDEPS%\ytdl-out.txt"
"%YTDLP_BIN%" --match-title "%SEARCH_STRING%" -f "bv*+ba/b" --merge-output-format mp4 --skip-download --print-to-file "%%(id)s|%%(channel)s\%%(title)s.%%(ext)s" "%TMPDEPS%\ytdl-out.txt" "%URL%" 2>nul
if not exist "%TMPDEPS%\ytdl-out.txt" type nul > "%TMPDEPS%\ytdl-out.txt"
for /f "usebackq tokens=1* delims=|" %%A in ("%TMPDEPS%\ytdl-out.txt") do (
    set "VID_ID=%%A"
    set "FILE_PATH=%%B"
    if not exist "!FILE_PATH!" (
        echo Downloading missing video: "!FILE_PATH!"
        "%YTDLP_BIN%" --ffmpeg-location "%FFMPEG_BIN%" --no-overwrites --embed-metadata --embed-thumbnail --embed-chapters -f "bv*+ba/b" --merge-output-format mp4 -o "%%(channel)s\%%(title)s.%%(ext)s" "https://youtube.com/watch?v=!VID_ID!"
        if errorlevel 1 goto :fail
    ) else (
        echo [INFO] Video already downloaded: "!FILE_PATH!"
        set "ANY_DOWNLOADED=1"
    )
)



set "EXIT_CODE=0"
goto :cleanup

:fail
set "EXIT_CODE=1"

:cleanup
echo Cleaning up temporary dependencies...
if exist "%TMPDEPS%" rmdir /s /q "%TMPDEPS%"
exit /b %EXIT_CODE%
