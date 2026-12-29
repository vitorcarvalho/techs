@echo off
if not exist "d:\TVShows\Bataguas\" mkdir "d:\TVShows\Bataguas\"
pwsh -NoProfile -Command "Set-Location 'd:\TVShows\Bataguas\'; & 'D:\share\git\misc\dowloaders\yt-downloader\yt-downloader-latest.bat' 'https://www.youtube.com/@BataguasD'"
rem pause
