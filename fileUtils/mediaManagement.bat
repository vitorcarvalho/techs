@echo off
:: Set encoding to UTF-8
chcp 65001 >nul
setlocal EnableDelayedExpansion

:: --- CENTRALIZED CONFIGURATION ---
set "SUPPORTED_VIDEO_EXTS=*.mp4, *.mkv, *.avi, *.m4v, *.3gp, *.flv, *.mov, *.mpg, *.mpeg"
set "SUPPORTED_AUDIO_EXTS=*.flac"

set "TMPDEPS="
set "FFMPEG_PATH="
set "FFPROBE_PATH="

where ffmpeg >nul 2>&1
if not errorlevel 1 (
    for /f "delims=" %%F in ('where ffmpeg 2^>nul') do if not defined FFMPEG_PATH set "FFMPEG_PATH=%%F"
)
where ffprobe >nul 2>&1
if not errorlevel 1 (
    for /f "delims=" %%F in ('where ffprobe 2^>nul') do if not defined FFPROBE_PATH set "FFPROBE_PATH=%%F"
)

if defined FFMPEG_PATH if defined FFPROBE_PATH (
    echo Using system ffmpeg: "!FFMPEG_PATH!"
    goto AFTER_FFMPEG
)

rem Isolated temp dir for ffmpeg/ffprobe; removed on exit.
set "TMPDEPS=%TEMP%\media-manager-%RANDOM%-%RANDOM%"
mkdir "%TMPDEPS%" >nul 2>&1
if errorlevel 1 (
    echo Failed to create temp directory for ffmpeg.
    exit /b 1
)

set "FFMPEG_URL=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
set "FFMPEG_ZIP=%TMPDEPS%\ffmpeg.zip"

echo Downloading ffmpeg and ffprobe (temporary)...
curl -fL --progress-bar -o "%FFMPEG_ZIP%" "%FFMPEG_URL%"
if errorlevel 1 (
    echo Failed to download ffmpeg.
    call :CLEANUP_DEPS
    exit /b 1
)

tar -xf "%FFMPEG_ZIP%" -C "%TMPDEPS%"
if errorlevel 1 (
    echo Failed to extract ffmpeg.
    call :CLEANUP_DEPS
    exit /b 1
)

for /f "delims=" %%F in ('dir /s /b "%TMPDEPS%\ffmpeg.exe" 2^>nul') do (
    if not defined FFMPEG_PATH set "FFMPEG_PATH=%%F"
)
for /f "delims=" %%F in ('dir /s /b "%TMPDEPS%\ffprobe.exe" 2^>nul') do (
    if not defined FFPROBE_PATH set "FFPROBE_PATH=%%F"
)

if not defined FFMPEG_PATH (
    echo Failed to locate ffmpeg.exe after extraction.
    call :CLEANUP_DEPS
    exit /b 1
)
if not defined FFPROBE_PATH (
    echo Failed to locate ffprobe.exe after extraction.
    call :CLEANUP_DEPS
    exit /b 1
)

:AFTER_FFMPEG

:: Base Video Settings (resolution will be set dynamically)
set "FF_VIDEO_BASE=-c:v:0 libx264 -crf 28 -maxrate 1500k -bufsize 3000k -pix_fmt yuv420p -preset faster"

:: Global Audio Settings (AAC Stereo, 192k, Volume Normalization)
set "FF_AUDIO=-c:a aac -ac 2 -b:a 192k -filter:a "loudnorm""

:: Global Subtitle Settings
set "FF_SUBS=-c:s mov_text"

:: Flags and Mapping Settings
:: CRITICAL CORRECTION: Changed from "-map 0:v" to "-map 0:v:0"
:: This selects ONLY the first video stream, ignoring album covers (thumbnails) that cause the "Could not find tag" error
set "FF_FLAGS=-map 0:v:0 -map 0:a? -map 0:s? -ignore_unknown -max_muxing_queue_size 1024 -movflags +faststart -y"

:: Pure Audio Definition (FLAC -> MP3)
set "FF_AUDIO_ONLY=-codec:a libmp3lame -b:a 192k -filter:a "loudnorm" -map_metadata 0 -id3v2_version 3"

:: Resolution variables (configured dynamically)
set "TARGET_RES=360"
set "FF_SCALE=-vf "scale=-2:360""
:: ---------------------------------

if not "%~1"=="" goto AUTO_QB_PROCESS
goto MENU

:CLEANUP_DEPS
if defined TMPDEPS if exist "%TMPDEPS%" rmdir /s /q "%TMPDEPS%"
exit /b 0

:MENU
cls
echo ==================================================
echo           MEDIA MANAGER - PROFESSIONAL VERSION
echo ==================================================
echo 1. Convert Media (Video/Audio) to MP4/MP3
echo 2. MP4 Optimization
echo 3. List files
echo 4. Check integrity
echo 5. Exit
echo ==================================================
echo Supported Formats:
echo Video: %SUPPORTED_VIDEO_EXTS%
echo Audio: %SUPPORTED_AUDIO_EXTS%
echo ==================================================
set /p opt="Choose an option (1-5): "

if "%opt%"=="1" goto CONFIRM_CONVERSION
if "%opt%"=="2" goto CONFIRM_OPT
if "%opt%"=="3" goto CONFIRM_LIST
if "%opt%"=="4" goto CHECK_ERRORS
if "%opt%"=="5" goto EXIT
goto MENU

:AUTO_QB_PROCESS
cd /d "%~1"
:: Automatic mode uses 360p by default
set "TARGET_RES=360"
set "FF_SCALE=-vf "scale=-2:360""
call :CONVERT_LOGIC_VIDEO
call :CONVERT_LOGIC_FLAC
timeout /t 10
call :CLEANUP_DEPS
exit

:CHECK_DIR
echo.
echo Current directory: "%cd%"
set /p conf="Do you want to continue in this folder? (Y/N): "
if /i "%conf%"=="Y" (exit /b 0) else (echo Operation canceled. & pause & exit /b 1)

:ASK_RESOLUTION
echo.
echo ==================================================
echo              SELECT OUTPUT RESOLUTION
echo ==================================================
echo 1. 360p  (640x360)   - Very small files
echo 2. 480p  (854x480)   - Small files
echo 3. 720p  (1280x720)  - HD
echo 4. 1080p (1920x1080) - Full HD
echo 5. 2160p (3840x2160) - 4K
echo 6. Keep original   - No resizing
echo ==================================================
set /p res_opt="Choose the resolution (1-6): "

if "%res_opt%"=="1" (
    set "TARGET_RES=360"
    set "FF_SCALE=-vf "scale=-2:360""
    echo Selected resolution: 360p
) else if "%res_opt%"=="2" (
    set "TARGET_RES=480"
    set "FF_SCALE=-vf "scale=-2:480""
    echo Selected resolution: 480p
) else if "%res_opt%"=="3" (
    set "TARGET_RES=720"
    set "FF_SCALE=-vf "scale=-2:720""
    echo Selected resolution: 720p
) else if "%res_opt%"=="4" (
    set "TARGET_RES=1080"
    set "FF_SCALE=-vf "scale=-2:1080""
    echo Selected resolution: 1080p
) else if "%res_opt%"=="5" (
    set "TARGET_RES=2160"
    set "FF_SCALE=-vf "scale=-2:2160""
    echo Selected resolution: 2160p
) else if "%res_opt%"=="6" (
    set "TARGET_RES=original"
    set "FF_SCALE=-vf "scale=trunc(iw/2^)*2:trunc(ih/2^)*2^""
    echo Selected resolution: Keep original
) else (
    echo Invalid option. Using 360p by default.
    set "TARGET_RES=360"
    set "FF_SCALE=-vf "scale=-2:360""
)
echo.
exit /b 0

:CONFIRM_CONVERSION
call :CHECK_DIR || goto MENU
call :ASK_RESOLUTION
call :CONVERT_LOGIC_VIDEO
call :CONVERT_LOGIC_FLAC
goto END_PROCESS

:CONVERT_LOGIC_VIDEO
:: Build the complete video command with the selected scale
set "FF_VIDEO=!FF_VIDEO_BASE! !FF_SCALE!"
for /r %%i in (%SUPPORTED_VIDEO_EXTS%) do (
    set "target=%%~fi"
    set "ext=%%~xi"
    if exist "!target!" (
        if /i "!ext!"==".mp4" (
            call :PROCESS_OPTIMIZE "!target!"
        ) else (
            echo.
            echo --------------------------------------------------
            echo Converting !ext:~1!: "%%~nxi"
            "!FFMPEG_PATH!" -i "!target!" !FF_FLAGS! !FF_VIDEO! !FF_AUDIO! !FF_SUBS! "%%~dpni.mp4"
            if !errorlevel! equ 0 (
                echo [SUCCESS] Deleting original...
                del /f /q "!target!"
            )
        )
    )
)
exit /b

:CONVERT_LOGIC_FLAC
for /r %%i in (%SUPPORTED_AUDIO_EXTS%) do (
    set "target=%%~fi"
    if exist "!target!" (
        echo.
        echo Converting Audio: "%%~nxi"
        "!FFMPEG_PATH!" -i "!target!" !FF_AUDIO_ONLY! "%%~dpni.mp3" -y
        if !errorlevel! equ 0 (del /f /q "!target!")
    )
)
exit /b

:CONFIRM_OPT
call :CHECK_DIR || goto MENU
call :ASK_RESOLUTION
:: Build the complete video command with the selected scale
set "FF_VIDEO=!FF_VIDEO_BASE! !FF_SCALE!"
for /r %%i in (*.mp4) do (
    if /i not "%%~nxi"=="%~nx0" (
        call :PROCESS_OPTIMIZE "%%~fi"
    )
)
goto END_PROCESS

:PROCESS_OPTIMIZE
set "target=%~1"
set "v_codec=unknown"
set "v_pix=unknown"
set "v_height=unknown"
set "a_codec=unknown"
set "a_chan=unknown"

echo.
echo --------------------------------------------------
echo Analyzing: "%~nx1"

:: Run FFPROBE and save results. 
:: Using 'tokens=*' prevents parsing errors if there are spaces.
for /f "usebackq tokens=1,2,3 delims=," %%A in (`""!FFPROBE_PATH!" -v error -select_streams v:0 -show_entries stream^=codec_name^,pix_fmt^,height -of csv^=p^=0:s^=, "!target!""`) do (
    set "v_codec=%%A"
    set "v_pix=%%B"
    set "v_height=%%C"
)
for /f "usebackq tokens=1,2 delims=," %%A in (`""!FFPROBE_PATH!" -v error -select_streams a:0 -show_entries stream^=codec_name^,channels -of csv^=p^=0:s^=, "!target!""`) do (
    set "a_codec=%%A"
    set "a_chan=%%B"
)

:: Cleaning whitespace that may come from ffprobe (basic trimming)
for %%a in ("!v_codec!") do set "v_codec=%%~a"
for %%a in ("!v_pix!") do set "v_pix=%%~a"
for %%a in ("!v_height!") do set "v_height=%%~a"
for %%a in ("!a_codec!") do set "a_codec=%%~a"
for %%a in ("!a_chan!") do set "a_chan=%%~a"

echo Detected -^> Video: [!v_codec!] [!v_pix!] [!v_height!p] ^| Audio: [!a_codec!] [!a_chan!]

set "needs_conv=0"

:: Safe Comparison (Quotes vs Quotes) instead of underscores
if /i "!v_codec!" neq "h264" set "needs_conv=1"
if /i "!v_pix!" neq "yuv420p" set "needs_conv=1"
:: Check resolution only if not "original"
if /i "!TARGET_RES!" neq "original" (
    if /i "!v_height!" neq "!TARGET_RES!" set "needs_conv=1"
)
if /i "!a_codec!" neq "aac" set "needs_conv=1"
if /i "!a_chan!" neq "2" set "needs_conv=1"

if "!needs_conv!"=="0" (
    echo [OK] The file is already optimized.
) else (
    echo [!] Starting optimization...
    :: Use the corrected flags that ignore secondary video streams (covers)
    "!FFMPEG_PATH!" -i "!target!" !FF_FLAGS! !FF_VIDEO! !FF_AUDIO! !FF_SUBS! "%~dpn1_temp.mp4"
    if !errorlevel! equ 0 (
        del /f /q "!target!"
        ren "%~dpn1_temp.mp4" "%~nx1"
        echo [SUCCESS] Completed.
    ) else (
        if exist "%~dpn1_temp.mp4" del "%~dpn1_temp.mp4"
        echo [ERROR] Processing failed.
    )
)
exit /b

:CHECK_ERRORS
call :CHECK_DIR || goto MENU
set /a nERRORS=0
for /r %%i in (%SUPPORTED_VIDEO_EXTS%, %SUPPORTED_AUDIO_EXTS%, *.mp3) do (
    echo Checking: "%%~nxi"
    "!FFMPEG_PATH!" -v error -i "%%~fi" -f null -
    if !errorlevel! neq 0 (
        echo [ALERT] Problems detected in: "%%~nxi"
        set /a nERRORS+=1
    )
)
echo Errors found: !nERRORS!
pause
goto MENU

:CONFIRM_LIST
call :CHECK_DIR || goto MENU
set "nTOTAL=0"

echo.
echo --- Video Statistics ---
set /a nAVI=0, nMKV=0, nFLAC=0, nTOTAL=0, nMP4=0, nM4V=0, n3GP=0, nFLV=0, nMOV=0, nMPG=0, nMPEG=0
for /r %%i in (*) do (
    set "ext=%%~xi"
    if /i "!ext!"==".avi" (set /a nAVI+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".mkv" (set /a nMKV+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".flac" (set /a nFLAC+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".mp4" (set /a nMP4+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".m4v" (set /a nM4V+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".3gp" (set /a n3GP+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".flv" (set /a nFLV+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".mov" (set /a nMOV+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".mpg" (set /a nMPG+=1 & set /a nTOTAL+=1)
    if /i "!ext!"==".mpeg" (set /a nMPEG+=1 & set /a nTOTAL+=1)
)
echo MP4s: !nMP4! ^| AVIs: !nAVI! ^| MKVs: !nMKV! ^| FLACs: !nFLAC! ^| M4Vs: !nM4V! ^| 3GPs: !n3GP! ^| FLVs: !nFLV! ^| MOVs: !nMOV! ^| MPGs: !nMPG! ^| MPEGs: !nMPEG!
pause
goto MENU

:END_PROCESS
echo.
echo Completed at: %time%
pause
goto MENU

:EXIT
call :CLEANUP_DEPS
exit