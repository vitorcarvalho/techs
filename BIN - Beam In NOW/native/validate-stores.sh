#!/usr/bin/env bash
# Static App Store and Play Store checks. Safe to rerun after manual edits.
# Does not submit anything. Builds only when Xcode / Android SDK are present.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FAIL=0
WARN=0

ok() { printf '  OK   %s\n' "$*"; }
warn() { printf '  WARN %s\n' "$*"; WARN=$((WARN + 1)); }
fail() { printf '  FAIL %s\n' "$*"; FAIL=$((FAIL + 1)); }

need() {
  local file="$1" label="$2"
  if [[ -f "$file" ]]; then ok "$label"; else fail "missing $label ($file)"; fi
}

has() {
  local file="$1" pattern="$2" label="$3"
  if [[ -f "$file" ]] && grep -Eq "$pattern" "$file"; then ok "$label"
  else fail "$label"; fi
}

echo "== iOS Lite (pt.bin.lite) =="
LITE_PLIST="$ROOT/native/ios-lite/BINLite/Info.plist"
LITE_PRIV="$ROOT/native/ios-lite/BINLite/PrivacyInfo.xcprivacy"
LITE_PBX="$ROOT/native/ios-lite/BINLite.xcodeproj/project.pbxproj"
need "$LITE_PLIST" "Info.plist"
need "$LITE_PRIV" "PrivacyInfo.xcprivacy"
has "$LITE_PLIST" "NSCameraUsageDescription" "camera usage string"
has "$LITE_PLIST" "NSMicrophoneUsageDescription" "microphone usage string"
has "$LITE_PLIST" "NSLocationWhenInUseUsageDescription" "location-when-in-use string"
if grep -q "NSLocationAlways" "$LITE_PLIST" 2>/dev/null; then fail "Lite must not request always-on location"; else ok "no always-on location"; fi
has "$LITE_PLIST" "ITSAppUsesNonExemptEncryption" "export compliance key"
has "$LITE_PLIST" "NSAllowsLocalNetworking" "local networking for bundled site"
has "$LITE_PBX" "PRODUCT_BUNDLE_IDENTIFIER = pt.bin.lite" "bundle id pt.bin.lite"
has "$LITE_PBX" "IPHONEOS_DEPLOYMENT_TARGET = 17.0" "iOS 17 deployment target"
has "$LITE_PRIV" "NSPrivacyTracking</key>" "privacy tracking declaration"
if grep -q "<true/>" "$LITE_PRIV" && grep -q "NSPrivacyTracking" "$LITE_PRIV"; then
  # tracking false is required
  if grep -A1 "NSPrivacyTracking" "$LITE_PRIV" | grep -q "<false/>"; then ok "NSPrivacyTracking is false"
  else fail "NSPrivacyTracking must be false"; fi
fi
if [[ -f "$ROOT/native/ios-lite/BINLite/www/index.html" ]]; then ok "bundled www/index.html"
else warn "www/ is empty — run native/sync-web.sh after npm run build"; fi
if [[ -f "$ROOT/native/ios-lite/BINLite/Assets.xcassets/AppIcon.appiconset/icon-1024.png" ]]; then
  W=$(sips -g pixelWidth "$ROOT/native/ios-lite/BINLite/Assets.xcassets/AppIcon.appiconset/icon-1024.png" 2>/dev/null | awk '/pixelWidth/{print $2}')
  if [[ "$W" == "1024" ]]; then ok "App Store icon 1024x1024"
  else fail "App Store icon is ${W}px, need 1024"; fi
else warn "missing icon-1024.png (run native/make-icons.sh)"; fi

echo "== iOS native (pt.bin.app) =="
APP_PLIST="$ROOT/native/ios-app/BIN/Info.plist"
APP_PRIV="$ROOT/native/ios-app/BIN/PrivacyInfo.xcprivacy"
APP_PBX="$ROOT/native/ios-app/BIN.xcodeproj/project.pbxproj"
need "$APP_PLIST" "Info.plist"
need "$APP_PRIV" "PrivacyInfo.xcprivacy"
has "$APP_PLIST" "NSCameraUsageDescription" "camera usage string"
has "$APP_PLIST" "NSMicrophoneUsageDescription" "microphone usage string"
has "$APP_PLIST" "NSLocationWhenInUseUsageDescription" "location-when-in-use string"
if grep -q "NSLocationAlways" "$APP_PLIST" 2>/dev/null; then fail "native iOS must not request always-on location"; else ok "no always-on location"; fi
has "$APP_PBX" "PRODUCT_BUNDLE_IDENTIFIER = pt.bin.app" "bundle id pt.bin.app"
if grep -q "WKWebView" "$ROOT/native/ios-app/BIN"/*.swift 2>/dev/null; then fail "native iOS app contains WKWebView"
else ok "no WKWebView in native iOS app"; fi

echo "== Android Lite (pt.bin.lite) =="
AL_MAN="$ROOT/native/android-lite/app/src/main/AndroidManifest.xml"
AL_GRADLE="$ROOT/native/android-lite/app/build.gradle.kts"
need "$AL_MAN" "AndroidManifest"
has "$AL_GRADLE" 'applicationId = "pt.bin.lite"' "applicationId pt.bin.lite"
has "$AL_GRADLE" "targetSdk = 35" "targetSdk 35"
has "$AL_GRADLE" "minSdk = 26" "minSdk 26"
has "$AL_MAN" "android.permission.CAMERA" "CAMERA permission"
has "$AL_MAN" "android.permission.RECORD_AUDIO" "RECORD_AUDIO permission"
has "$AL_MAN" "ACCESS_FINE_LOCATION" "fine location permission"
has "$AL_MAN" 'android:required="false"' "camera/gps features not required (so Play keeps the app on devices without a camera)"
has "$AL_MAN" 'android:allowBackup="false"' "backup disabled (keys stay on device)"
has "$AL_MAN" 'android:exported="true"' "launcher exported"
has "$AL_MAN" "AD_ID" "advertising id removed"
has "$AL_MAN" 'android:usesCleartextTraffic="false"' "cleartext off"
if grep -q "QUERY_ALL_PACKAGES" "$AL_MAN"; then fail "QUERY_ALL_PACKAGES is not allowed here"; else ok "no QUERY_ALL_PACKAGES"; fi
if [[ -f "$ROOT/native/android-lite/app/src/main/assets/index.html" ]]; then ok "bundled assets/index.html"
else warn "Android Lite assets empty — run native/sync-web.sh"; fi

echo "== Android native (pt.bin.app) =="
AN_MAN="$ROOT/native/android-app/app/src/main/AndroidManifest.xml"
AN_GRADLE="$ROOT/native/android-app/app/build.gradle.kts"
has "$AN_GRADLE" 'applicationId = "pt.bin.app"' "applicationId pt.bin.app"
has "$AN_GRADLE" "targetSdk = 35" "targetSdk 35"
has "$AN_MAN" 'android:allowBackup="false"' "backup disabled"
has "$AN_MAN" "AD_ID" "advertising id removed"
if grep -R --include='*.kt' -l "android.webkit.WebView" "$ROOT/native/android-app/app/src/main/java" >/dev/null 2>&1; then
  fail "native Android app contains WebView"
else ok "no WebView in native Android app"; fi
if grep -q "useLegacyPackaging = false" "$AN_GRADLE"; then ok "16 KB page size: uncompressed native libs"; else warn "set jniLibs.useLegacyPackaging = false for 16 KB devices"; fi

echo "== Distinct store identities =="
if grep -q "pt.bin.lite" "$LITE_PBX" && grep -q "pt.bin.app" "$APP_PBX"; then ok "iOS bundle ids differ"; else fail "iOS bundle ids must differ"; fi
if grep -q 'pt.bin.lite' "$AL_GRADLE" && grep -q 'pt.bin.app' "$AN_GRADLE"; then ok "Android applicationIds differ"; else fail "Android applicationIds must differ"; fi

echo "== Guideline 4.2 (Lite is more than a website) =="
if grep -q "Go live" "$ROOT/native/ios-lite/BINLite/RootView.swift" && grep -q "ShareLink" "$ROOT/native/ios-lite/BINLite/RootView.swift"; then
  ok "iOS Lite has native map/live/share chrome"
else fail "iOS Lite needs native chrome beyond the WebView"; fi
if grep -q "action_live" "$ROOT/native/android-lite/app/src/main/res/menu/toolbar.xml"; then
  ok "Android Lite has native toolbar actions"
else fail "Android Lite needs native chrome beyond the WebView"; fi

echo "== Optional local builds =="
TOOLCHAIN="${BIN_TOOLCHAIN:-$HOME/.bin-toolchain}"
if [[ "$(xcode-select -p 2>/dev/null)" == *Xcode*.app* ]]; then
  ok "Xcode present (iOS compiled only with --build)"
else warn "Xcode not found — iOS compile not checked"; fi
if [[ -x "$TOOLCHAIN/android-sdk/platform-tools/adb" ]]; then
  ok "Android toolchain in $TOOLCHAIN (Android compiled only with --build)"
else warn "Android toolchain missing — run native/setup.sh android to check Android compile"; fi

if [[ "${1:-}" == "--build" ]]; then
  if command -v swift >/dev/null; then
    echo "-- BinCore tests --"
    swift test --package-path "$ROOT/native/BinCore" --build-path "$TOOLCHAIN/out/BinCore" || fail "BinCore tests"
  fi
  if [[ "$(xcode-select -p 2>/dev/null)" == *Xcode*.app* ]]; then
    echo "-- iOS apps (simulator, unsigned) --"
    BIN_IOS_SIMULATOR=1 "$ROOT/native/build.sh" ios-lite || fail "iOS Lite build"
    BIN_IOS_SIMULATOR=1 "$ROOT/native/build.sh" ios-app || fail "iOS native build"
  fi
  if [[ -x "$TOOLCHAIN/android-sdk/platform-tools/adb" ]]; then
    echo "-- Android apps (debug) --"
    "$ROOT/native/build.sh" android-lite || fail "Android Lite build"
    "$ROOT/native/build.sh" android-app || fail "Android native build"
    echo "-- Android native unit tests (NIP-44 vectors, event id) --"
    (
      source "$ROOT/native/scripts/lib.sh" && require_android &&
        gradle -p "$ROOT/native/android-app" --project-cache-dir "$BIN_OUT/gradle-cache/android-app" \
          -Pkotlin.project.persistent.dir="$BIN_OUT/kotlin/android-app" --console=plain -q testDebugUnitTest
    ) || fail "Android native unit tests"
  fi
fi

echo
if [[ "$FAIL" -gt 0 ]]; then
  echo "Result: FAIL ($FAIL failed, $WARN warnings)"
  exit 1
fi
echo "Result: PASS ($WARN warnings)"
exit 0
