#!/usr/bin/env bash
# Build a debug copy and install it on a phone connected by USB, then open it.
# Usage: native/deploy.sh <android-lite|android-app|ios-lite|ios-app> [--no-build] [--ipa file.ipa]
# Pick a device when several are plugged in: BIN_ANDROID_SERIAL=... or BIN_IOS_DEVICE=...
set -euo pipefail
source "$(dirname "$0")/scripts/lib.sh"

TARGET="${1:-}"
[[ -n "$TARGET" ]] || die "Usage: native/deploy.sh <android-lite|android-app|ios-lite|ios-app> [--no-build] [--ipa file.ipa]"
shift
BUILD=1
IPA=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-build) BUILD=0 ;;
    --ipa) IPA="${2:-}"; BUILD=0; shift ;;
    *) die "Unknown option $1" ;;
  esac
  shift
done

deploy_android() {
  local target="$1" apk pkg serial
  require_android
  [[ "$BUILD" == 1 ]] && "$NATIVE_DIR/build.sh" "$target" debug
  apk="$BIN_OUT/$target-debug.apk"
  [[ -f "$apk" ]] || die "Missing $apk. Run without --no-build."
  adb start-server >/dev/null
  serial="${BIN_ANDROID_SERIAL:-$(adb devices | awk 'NR>1 && $2=="device"{print $1; exit}')}"
  if [[ -z "$serial" ]]; then
    adb devices -l
    die "No Android phone ready. Turn on Developer options and USB debugging, plug in the cable, and accept the 'Allow USB debugging' prompt on the phone."
  fi
  pkg="$(android_package "$target").debug"
  say "Installing $(basename "$apk") on $serial"
  adb -s "$serial" install -r -t "$apk"
  say "Opening $pkg"
  adb -s "$serial" shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
}

deploy_ios_mac() {
  local target="$1" app device bundle
  require_xcode
  xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1 || die "Xcode's system components are not installed, so USB installs cannot work. Run: native/setup.sh ios"
  [[ "$BUILD" == 1 ]] && "$NATIVE_DIR/build.sh" "$target" debug
  app="$BIN_OUT/xcode/$target/Build/Products/Debug-iphoneos/$(ios_scheme "$target").app"
  [[ -d "$app" ]] || die "Missing $app. Run without --no-build."
  device="${BIN_IOS_DEVICE:-}"
  if [[ -z "$device" ]]; then
    local json
    json="$(mktemp)"
    xcrun devicectl list devices --json-output "$json" >/dev/null 2>&1 || true
    device="$(python3 - "$json" <<'PY'
import json, sys
try:
    data = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
for d in data.get("result", {}).get("devices", []):
    props = d.get("hardwareProperties", {})
    conn = d.get("connectionProperties", {})
    if props.get("platform") == "iOS" and conn.get("pairingState") == "paired" and conn.get("tunnelState") != "unavailable":
        print(d.get("identifier", ""))
        break
PY
)"
    rm -f "$json"
  fi
  if [[ -z "$device" ]]; then
    xcrun devicectl list devices || true
    die "No paired iPhone. Plug it in, unlock it, tap Trust, and turn on Settings > Privacy & Security > Developer Mode."
  fi
  bundle="$(ios_bundle_id "$target")"
  say "Installing $(basename "$app") on $device"
  xcrun devicectl device install app --device "$device" "$app"
  say "Opening $bundle"
  if ! xcrun devicectl device process launch --device "$device" "$bundle" >/dev/null; then
    echo "  If iOS says the developer is not trusted: Settings > General > VPN & Device Management > trust your Apple ID, then open the app."
  fi
}

deploy_ios_linux() {
  local target="$1"
  command -v ideviceinstaller >/dev/null || die "Run native/setup.sh ios first."
  [[ -n "$IPA" ]] || IPA="$BIN_OUT/$target-debug.ipa"
  [[ -f "$IPA" ]] || die "Linux cannot build iOS apps. Build on a Mac with native/build.sh $target, copy the .ipa here, then: native/deploy.sh $target --ipa file.ipa"
  idevice_id -l | grep -q . || die "No iPhone found. Plug it in, unlock it and tap Trust."
  say "Installing $(basename "$IPA")"
  ideviceinstaller -i "$IPA"
  echo "  Open the app on the phone. If iOS blocks it, trust the developer in Settings > General > VPN & Device Management."
}

case "$(target_kind "$TARGET")" in
  android) deploy_android "$TARGET" ;;
  ios)
    if [[ -n "$IPA" ]] && is_macos; then
      device="${BIN_IOS_DEVICE:-}"
      [[ -n "$device" ]] || die "Set BIN_IOS_DEVICE to install an .ipa on macOS, or drop --ipa to build and install."
      xcrun devicectl device install app --device "$device" "$IPA"
    elif is_macos; then
      deploy_ios_mac "$TARGET"
    else
      deploy_ios_linux "$TARGET"
    fi
    ;;
esac
