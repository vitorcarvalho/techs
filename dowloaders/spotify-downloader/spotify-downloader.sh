#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
    echo "Usage: $0 <spotify-url>" >&2
    exit 1
fi

URL="$1"
UA="Mozilla/5.0 (compatible; spdl-script/1.0)"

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

    OS="$(uname -s)"
    ARCH="$(uname -m)"

    case "$OS" in
        Darwin) YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos" ;;
        Linux)
            case "$ARCH" in
                x86_64|amd64)  YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux" ;;
                aarch64|arm64) YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64" ;;
                *) echo "Unsupported Linux arch: $ARCH" >&2; exit 1 ;;
            esac
            ;;
        *) echo "Unsupported OS: $OS" >&2; exit 1 ;;
    esac

    if [ -z "$YTDLP_BIN" ]; then
        YTDLP_BIN="$TMPDIR_DEPS/yt-dlp"
        echo "Downloading yt-dlp (temporary)..."
        curl -fL --progress-bar -o "$YTDLP_BIN" "$YTDLP_URL"
        chmod +x "$YTDLP_BIN"
    fi

    if [ -z "$FFMPEG_BIN" ]; then
        echo "Downloading ffmpeg (temporary)..."
        if [ "$OS" = "Darwin" ]; then
            FFMPEG_ZIP="$TMPDIR_DEPS/ffmpeg.zip"
            curl -fL --progress-bar -o "$FFMPEG_ZIP" "https://evermeet.cx/ffmpeg/getrelease/zip"
            unzip -q -o "$FFMPEG_ZIP" -d "$TMPDIR_DEPS"
            FFMPEG_BIN="$TMPDIR_DEPS/ffmpeg"
            chmod +x "$FFMPEG_BIN"
        else
            case "$ARCH" in
                x86_64|amd64)  FFMPEG_URL="https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz" ;;
                aarch64|arm64) FFMPEG_URL="https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz" ;;
                *) echo "Unsupported Linux arch for ffmpeg: $ARCH" >&2; exit 1 ;;
            esac
            FFMPEG_TAR="$TMPDIR_DEPS/ffmpeg.tar.xz"
            curl -fL --progress-bar -o "$FFMPEG_TAR" "$FFMPEG_URL"
            tar -xJf "$FFMPEG_TAR" -C "$TMPDIR_DEPS"
            FFMPEG_BIN="$(find "$TMPDIR_DEPS" -type f -name ffmpeg -perm -u+x | head -n 1)"
        fi
    fi
else
    echo "Using system yt-dlp and ffmpeg."
fi

if [ -z "$FFMPEG_BIN" ] || [ ! -x "$FFMPEG_BIN" ]; then
    echo "Failed to set up ffmpeg" >&2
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

echo "Cleaning up temporary dependencies..."