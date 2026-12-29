#!/usr/bin/env bash
# Copy the built website into the WebView apps. Run from anywhere.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/app/dist"
IOS_WWW="$ROOT/native/ios-lite/BINLite/www"
AND_ASSETS="$ROOT/native/android-lite/app/src/main/assets"

if [[ ! -f "$DIST/index.html" ]]; then
  echo "Missing $DIST/index.html. Build the site first: cd app && npm run build" >&2
  exit 1
fi

rm -rf "$IOS_WWW"
mkdir -p "$IOS_WWW"
cp -R "$DIST"/. "$IOS_WWW"/

mkdir -p "$AND_ASSETS"
# Keep only site files at the assets root (WebViewAssetLoader maps / to assets/).
find "$AND_ASSETS" -mindepth 1 -maxdepth 1 ! -name '.gitkeep' -exec rm -rf {} +
cp -R "$DIST"/. "$AND_ASSETS"/

# WebView apps do not need crawler files.
rm -f "$IOS_WWW/robots.txt" "$IOS_WWW/sitemap.xml" "$AND_ASSETS/robots.txt" "$AND_ASSETS/sitemap.xml"

echo "Copied dist/ into:"
echo "  $IOS_WWW"
echo "  $AND_ASSETS"
