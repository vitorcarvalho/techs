@echo off
if not exist "E:\TVShows\CataplanaDePaixao\" mkdir "E:\TVShows\CataplanaDePaixao\"
pwsh -NoProfile -Command "Set-Location 'E:\TVShows\CataplanaDePaixao\'; & 'C:\Users\Administrator\Documents\git\misc\yt-downloader\yt-downloader-search.bat' 'https://www.youtube.com/@rfmsograndesmusicas' 'Cataplana.*ep'"
rem pause
