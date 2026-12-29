# Shared helpers for setup.sh, build.sh and deploy.sh. Source it, do not run it.
# shellcheck shell=bash

NATIVE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT_DIR="$(cd "$NATIVE_DIR/.." && pwd)"

# Personal settings (team id, device id). Not committed.
if [[ -f "$NATIVE_DIR/local.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$NATIVE_DIR/local.env"
  set +a
fi

# Tools and build output live on the local disk, never on a network share,
# because Gradle and Xcode rename files in ways SMB shares reject.
BIN_TOOLCHAIN="${BIN_TOOLCHAIN:-$HOME/.bin-toolchain}"
BIN_OUT="${BIN_OUT:-$BIN_TOOLCHAIN/out}"

JDK_MAJOR=17
GRADLE_VERSION=8.11.1
ANDROID_CMDLINE_BUILD=11076708
ANDROID_PLATFORM="platforms;android-35"
ANDROID_BUILD_TOOLS="build-tools;35.0.0"

OS="$(uname -s)"
ARCH="$(uname -m)"

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

is_macos() { [[ "$OS" == "Darwin" ]]; }
is_linux() { [[ "$OS" == "Linux" ]]; }

jdk_home() {
  if is_macos; then echo "$BIN_TOOLCHAIN/jdk/Contents/Home"; else echo "$BIN_TOOLCHAIN/jdk"; fi
}

android_env() {
  export JAVA_HOME
  JAVA_HOME="$(jdk_home)"
  export ANDROID_HOME="$BIN_TOOLCHAIN/android-sdk"
  export ANDROID_SDK_ROOT="$ANDROID_HOME"
  export GRADLE_USER_HOME="$BIN_TOOLCHAIN/gradle-home"
  export BIN_BUILD_ROOT="$BIN_OUT/gradle"
  export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$BIN_TOOLCHAIN/gradle/bin:$PATH"
}

android_ready() {
  [[ -x "$(jdk_home)/bin/java" && -x "$BIN_TOOLCHAIN/android-sdk/platform-tools/adb" && -x "$BIN_TOOLCHAIN/gradle/bin/gradle" && -d "$BIN_TOOLCHAIN/android-sdk/platforms/android-35" ]]
}

require_android() {
  android_ready || die "Android tools are missing. Run: native/setup.sh android"
  android_env
}

require_xcode() {
  is_macos || die "Building iOS apps needs macOS with Xcode. On Linux you can only install an .ipa built on a Mac: native/deploy.sh ios-lite --ipa path/to/BINLite.ipa"
  local dev
  dev="$(xcode-select -p 2>/dev/null || true)"
  [[ "$dev" == *Xcode*.app* ]] || die "xcodebuild needs the full Xcode app (the iOS SDK is not in the Command Line Tools). Install Xcode from the App Store, then run: sudo xcode-select -s /Applications/Xcode.app"
  command -v xcodebuild >/dev/null || die "xcodebuild not found"
}

# Target table: name -> kind, project path, scheme/module, app id, launcher.
target_kind() {
  case "$1" in
    android-lite|android-app) echo android ;;
    ios-lite|ios-app) echo ios ;;
    *) die "Unknown target '$1'. Use one of: android-lite android-app ios-lite ios-app" ;;
  esac
}

android_dir() { echo "$NATIVE_DIR/$1"; }
android_package() {
  case "$1" in
    android-lite) echo pt.bin.lite ;;
    android-app) echo pt.bin.app ;;
  esac
}

ios_project() {
  case "$1" in
    ios-lite) echo "$NATIVE_DIR/ios-lite/BINLite.xcodeproj" ;;
    ios-app) echo "$NATIVE_DIR/ios-app/BIN.xcodeproj" ;;
  esac
}
ios_scheme() {
  case "$1" in
    ios-lite) echo BINLite ;;
    ios-app) echo BIN ;;
  esac
}
ios_bundle_id() {
  local base
  case "$1" in
    ios-lite) base=pt.bin.lite ;;
    ios-app) base=pt.bin.app ;;
  esac
  echo "${base}${BIN_IOS_BUNDLE_SUFFIX:-}"
}

# Team ID for device signing: BIN_IOS_TEAM, else the OU of the first Apple Development certificate.
ios_team() {
  if [[ -n "${BIN_IOS_TEAM:-}" ]]; then echo "$BIN_IOS_TEAM"; return; fi
  local pem ou
  pem="$(security find-certificate -c "Apple Development" -p 2>/dev/null || true)"
  [[ -n "$pem" ]] || return 0
  ou="$(printf '%s\n' "$pem" | openssl x509 -noout -subject 2>/dev/null | sed -n 's/.*OU *= *\([A-Z0-9]\{10\}\).*/\1/p' | head -1)"
  echo "$ou"
}

# Lite apps ship the website. Copy app/dist in, building it first when asked or when missing.
prepare_web() {
  if [[ "${BIN_BUILD_WEB:-0}" == 1 || ! -f "$PROJECT_DIR/app/dist/index.html" ]]; then
    command -v npm >/dev/null || die "app/dist is missing and npm is not installed. Build the site once on any machine with Node.js 22."
    say "Building the website (app/dist)"
    (cd "$PROJECT_DIR/app" && { [[ -d node_modules ]] || npm ci; } && npm run build)
  fi
  "$NATIVE_DIR/sync-web.sh" >/dev/null
  say "Website copied into the Lite apps"
}
