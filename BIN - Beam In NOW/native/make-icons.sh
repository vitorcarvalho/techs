#!/usr/bin/env bash
# Build 1024x1024 App Store icons from the existing 512 px PNG. No extra tools.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/app/public/icon-512.png"
if [[ ! -f "$SRC" ]]; then
  echo "Missing $SRC" >&2
  exit 1
fi
for dest in \
  "$ROOT/native/ios-lite/BINLite/Assets.xcassets/AppIcon.appiconset/icon-1024.png" \
  "$ROOT/native/ios-app/BIN/Assets.xcassets/AppIcon.appiconset/icon-1024.png"
do
  mkdir -p "$(dirname "$dest")"
  sips -z 1024 1024 "$SRC" --out "$dest" >/dev/null
  echo "Wrote $dest"
done
for dir in \
  "$ROOT/native/android-lite/app/src/main/res/mipmap-hdpi" \
  "$ROOT/native/android-app/app/src/main/res/mipmap-hdpi"
do
  mkdir -p "$dir"
  sips -z 192 192 "$SRC" --out "$dir/ic_launcher.png" >/dev/null
  sips -z 192 192 "$SRC" --out "$dir/ic_launcher_round.png" >/dev/null
done
echo "Android fallback mipmaps written."
