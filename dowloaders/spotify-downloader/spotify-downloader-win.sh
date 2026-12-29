#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
    echo "Usage: $0 <spotify-url>" >&2
    exit 1
fi

URL="$1"
UA="Mozilla/5.0 (compatible; spdl-script/1.0)"

case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) ;;
    *)
        echo "This script is for Windows (Git Bash / MSYS2 / Cygwin)." >&2
        echo "Use spotify-downloader.sh for macOS/Linux instead." >&2
        exit 1
        ;;
esac

# Determine URL type (track | album | playlist).
case "$URL" in
    *open.spotify.com/*track/*)    URL_TYPE="track" ;;
    *open.spotify.com/*album/*)    URL_TYPE="album" ;;
    *open.spotify.com/*playlist/*) URL_TYPE="playlist" ;;
    *) echo "Unsupported URL: must be a Spotify track, album, or playlist URL" >&2; exit 1 ;;
esac

TMPDIR_DEPS=""
cleanup() {
    if [ -n "${TMPDIR_DEPS:-}" ]; then
        rm -rf "$TMPDIR_DEPS"
    fi
}
trap cleanup EXIT INT TERM

YTDLP_BIN="$(command -v yt-dlp || true)"
FFMPEG_BIN="$(command -v ffmpeg || true)"

if [ -z "$YTDLP_BIN" ] || [ -z "$FFMPEG_BIN" ]; then
    TMPDIR_DEPS="$(mktemp -d -t spdl.XXXXXX)"
    YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    FFMPEG_URL="https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"

    if [ -z "$YTDLP_BIN" ]; then
        YTDLP_BIN="$TMPDIR_DEPS/yt-dlp.exe"
        echo "Downloading yt-dlp (temporary)..."
        curl -fL --progress-bar -o "$YTDLP_BIN" "$YTDLP_URL"
    fi

    if [ -z "$FFMPEG_BIN" ]; then
        FFMPEG_ZIP="$TMPDIR_DEPS/ffmpeg.zip"
        echo "Downloading ffmpeg (temporary)..."
        curl -fL --progress-bar -o "$FFMPEG_ZIP" "$FFMPEG_URL"
        if command -v unzip >/dev/null 2>&1; then
            unzip -q -o "$FFMPEG_ZIP" -d "$TMPDIR_DEPS"
        else
            powershell.exe -NoProfile -Command \
                "Expand-Archive -LiteralPath '$(cygpath -w "$FFMPEG_ZIP")' -DestinationPath '$(cygpath -w "$TMPDIR_DEPS")' -Force"
        fi
        FFMPEG_BIN="$(find "$TMPDIR_DEPS" -type f -name ffmpeg.exe | head -n 1 || true)"
    fi
else
    echo "Using system yt-dlp and ffmpeg."
fi

if [ -z "$FFMPEG_BIN" ] || [ ! -f "$FFMPEG_BIN" ]; then
    echo "Failed to locate ffmpeg.exe after extraction" >&2
    exit 1
fi

# Step 2: helper to derive a folder name from an album/playlist page.
extract_collection_folder() {
    local html="$1" type="$2"
    local title name=""
    title="$(printf '%s' "$html" \
        | tr '\n' ' ' \
        | grep -oE '<title>[^<]*</title>' \
        | head -1 \
        | sed -E 's|^<title>||; s|</title>$||' || true)"

    if [ "$type" = "album" ]; then
        if echo "$title" | grep -qE ' - Album by .* \| Spotify$'; then
            local album artist
            album="$(printf '%s' "$title" | sed -E 's/ - Album by .* \| Spotify$//')"
            artist="$(printf '%s' "$title" | sed -E 's/^.* - Album by (.*) \| Spotify$/\1/')"
            name="$artist - $album"
        fi
    else
        if echo "$title" | grep -qE ' - playlist by .* \| Spotify$'; then
            name="$(printf '%s' "$title" | sed -E 's/ - playlist by .* \| Spotify$//')"
        elif echo "$title" | grep -qE ' \| Spotify Playlist$'; then
            name="$(printf '%s' "$title" | sed -E 's/ \| Spotify Playlist$//')"
        fi
    fi

    if [ -z "$name" ]; then
        name="$(printf '%s' "$html" \
            | grep -oE '<meta property="og:title" content="[^"]*"' \
            | head -1 \
            | sed -E 's/.*content="([^"]*)".*/\1/' \
            | sed -E 's/ \| Spotify$//' || true)"
    fi

    [ -z "$name" ] && name="$type"
    printf '%s' "$name" | tr '/:*?"<>|\\' '_'
}

# Step 3: helper to download a single Spotify track URL as a 128 kbps MP3.
download_track() {
    local track_url="$1"
    local out_dir="${2:-.}"
    local page_html title_tag track_name="" artist="" og_desc query safe_name

    page_html="$(curl -fsSL -A "$UA" "$track_url")"
    title_tag="$(printf '%s' "$page_html" \
        | tr '\n' ' ' \
        | grep -oE '<title>[^<]*</title>' \
        | head -n 1 \
        | sed -E 's|^<title>||; s|</title>$||' || true)"

    if echo "$title_tag" | grep -qE ' - song .* by .* \| Spotify$'; then
        track_name="$(printf '%s' "$title_tag" | sed -E 's/ - song( and lyrics)? by .* \| Spotify$//')"
        artist="$(printf '%s' "$title_tag" | sed -E 's/^.* - song( and lyrics)? by (.*) \| Spotify$/\2/')"
    fi

    if [ -z "$track_name" ]; then
        track_name="$(printf '%s' "$page_html" \
            | grep -oE '<meta property="og:title" content="[^"]*"' \
            | head -1 \
            | sed -E 's/.*content="([^"]*)".*/\1/' || true)"
    fi
    if [ -z "$artist" ]; then
        og_desc="$(printf '%s' "$page_html" \
            | grep -oE '<meta property="og:description" content="[^"]*"' \
            | head -1 \
            | sed -E 's/.*content="([^"]*)".*/\1/' || true)"
        artist="$(printf '%s' "$og_desc" | awk -F' · ' '{print $1}')"
    fi

    if [ -z "$track_name" ] || [ -z "$artist" ]; then
        echo "Failed to extract Spotify track metadata from $track_url" >&2
        return 1
    fi

    query="$artist - $track_name"
    safe_name="$(echo "$query" | tr '/:*?"<>|\\' '_')"
    echo "Match: $query"

    "$YTDLP_BIN" \
        --ffmpeg-location "$FFMPEG_BIN" \
        --default-search "ytsearch1" \
        -x --audio-format mp3 --audio-quality 128K \
        --embed-metadata \
        -o "${out_dir}/${safe_name}.%(ext)s" \
        "$query"
}

# Step 4: dispatch on URL type.
if [ "$URL_TYPE" = "track" ]; then
    echo "Fetching Spotify track metadata..."
    download_track "$URL"
else
    echo "Fetching Spotify $URL_TYPE page..."
    PAGE_HTML="$(curl -fsSL -A "$UA" "$URL")"
    TRACK_URLS="$(printf '%s' "$PAGE_HTML" \
        | grep -oE '<meta name="music:song" content="[^"]+"' \
        | sed -E 's/.*content="([^"]+)".*/\1/' \
        | awk '!seen[$0]++' || true)"

    if [ -z "$TRACK_URLS" ]; then
        echo "Could not find any tracks on the $URL_TYPE page" >&2
        exit 1
    fi

    OUT_DIR="$(extract_collection_folder "$PAGE_HTML" "$URL_TYPE")"
    mkdir -p "$OUT_DIR"

    TOTAL="$(printf '%s\n' "$TRACK_URLS" | wc -l | tr -d ' ')"
    echo "Found $TOTAL track(s) in $URL_TYPE. Saving to: $OUT_DIR"

    i=0
    FAILED=0
    while IFS= read -r tu; do
        [ -z "$tu" ] && continue
        i=$((i+1))
        echo ""
        echo "[$i/$TOTAL] $tu"
        if ! download_track "$tu" "$OUT_DIR"; then
            FAILED=$((FAILED+1))
            echo "Skipping failed track: $tu" >&2
        fi
    done <<< "$TRACK_URLS"

    echo ""
    echo "Done. $((TOTAL - FAILED))/$TOTAL track(s) downloaded into '$OUT_DIR'."
fi

echo "Temporary dependencies will be removed by the cleanup trap."