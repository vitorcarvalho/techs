#!/usr/bin/env bash
# Download the tools needed to build and install the native apps from the command line.
# Usage: native/setup.sh [android|ios|all]   (default: all)
# Everything lands in $BIN_TOOLCHAIN (default ~/.bin-toolchain). Delete that folder to remove it all.
set -euo pipefail
source "$(dirname "$0")/scripts/lib.sh"

WHAT="${1:-all}"

fetch() {
  local url="$1" dest="$2"
  say "Downloading $(basename "$dest")"
  curl -fL --retry 3 --progress-bar -o "$dest" "$url"
}

setup_jdk() {
  if [[ -x "$(jdk_home)/bin/java" ]]; then say "JDK $JDK_MAJOR already in $BIN_TOOLCHAIN/jdk"; return; fi
  local os arch tmp
  if is_macos; then os=mac; else os=linux; fi
  case "$ARCH" in
    arm64|aarch64) arch=aarch64 ;;
    x86_64|amd64) arch=x64 ;;
    *) die "Unsupported CPU: $ARCH" ;;
  esac
  tmp="$(mktemp -d)"
  fetch "https://api.adoptium.net/v3/binary/latest/$JDK_MAJOR/ga/$os/$arch/jdk/hotspot/normal/eclipse" "$tmp/jdk.tar.gz"
  mkdir -p "$tmp/x"
  tar -xzf "$tmp/jdk.tar.gz" -C "$tmp/x"
  rm -rf "$BIN_TOOLCHAIN/jdk"
  mv "$tmp/x/"* "$BIN_TOOLCHAIN/jdk"
  rm -rf "$tmp"
  "$(jdk_home)/bin/java" -version 2>&1 | head -1
}

setup_gradle() {
  if [[ -x "$BIN_TOOLCHAIN/gradle/bin/gradle" ]]; then say "Gradle $GRADLE_VERSION already installed"; return; fi
  local tmp
  tmp="$(mktemp -d)"
  fetch "https://services.gradle.org/distributions/gradle-$GRADLE_VERSION-bin.zip" "$tmp/gradle.zip"
  unzip -q "$tmp/gradle.zip" -d "$tmp"
  rm -rf "$BIN_TOOLCHAIN/gradle"
  mv "$tmp/gradle-$GRADLE_VERSION" "$BIN_TOOLCHAIN/gradle"
  rm -rf "$tmp"
}

setup_android_sdk() {
  local sdk="$BIN_TOOLCHAIN/android-sdk" tmp os
  if [[ ! -x "$sdk/cmdline-tools/latest/bin/sdkmanager" ]]; then
    if is_macos; then os=mac; else os=linux; fi
    tmp="$(mktemp -d)"
    fetch "https://dl.google.com/android/repository/commandlinetools-$os-${ANDROID_CMDLINE_BUILD}_latest.zip" "$tmp/cmdline.zip"
    unzip -q "$tmp/cmdline.zip" -d "$tmp"
    mkdir -p "$sdk/cmdline-tools"
    rm -rf "$sdk/cmdline-tools/latest"
    mv "$tmp/cmdline-tools" "$sdk/cmdline-tools/latest"
    rm -rf "$tmp"
  fi
  android_env
  say "Accepting Android SDK licences"
  yes | sdkmanager --sdk_root="$sdk" --licenses >/dev/null || true
  say "Installing platform-tools (adb), Android 35 platform and build-tools"
  sdkmanager --sdk_root="$sdk" "platform-tools" "$ANDROID_PLATFORM" "$ANDROID_BUILD_TOOLS" >/dev/null
}

setup_android() {
  mkdir -p "$BIN_TOOLCHAIN"
  setup_jdk
  setup_gradle
  setup_android_sdk
  say "Android tools ready in $BIN_TOOLCHAIN"
  if is_linux && [[ ! -e /etc/udev/rules.d/51-android.rules ]] && ! ls /lib/udev/rules.d/*android* >/dev/null 2>&1; then
    echo "  Linux: if 'adb devices' shows 'no permissions', install your distribution's android-udev-rules"
    echo "  package (Debian/Ubuntu: sudo apt install android-sdk-platform-tools-common) and replug the phone."
  fi
}

setup_ios() {
  if is_macos; then
    require_xcode
    say "Xcode $(xcodebuild -version | head -1 | awk '{print $2}') found"
    if ! xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1; then
      say "Installing Xcode's system components (needed for USB installs; asks for your Mac password)"
      sudo xcodebuild -runFirstLaunch
    fi
    if ! xcodebuild -license check >/dev/null 2>&1; then
      say "Accepting the Xcode licence (asks for your Mac password)"
      sudo xcodebuild -license accept
    fi
    xcrun devicectl --version >/dev/null 2>&1 || die "xcrun devicectl is missing. Update Xcode to 15 or later."
    if [[ -z "$(ios_team)" ]]; then
      echo "  No Apple Development certificate yet. Do this once:"
      echo "    open Xcode > Settings > Accounts, add your Apple ID, select it, Manage Certificates, + Apple Development."
      echo "  You never need to open the BIN projects in Xcode."
    else
      say "Signing team: $(ios_team)"
    fi
  else
    say "Linux cannot build iOS apps. It can install an .ipa that a Mac built, over USB."
    if command -v ideviceinstaller >/dev/null; then
      say "ideviceinstaller already installed"
    elif command -v apt-get >/dev/null; then
      sudo apt-get update && sudo apt-get install -y usbmuxd libimobiledevice-utils ideviceinstaller
    elif command -v dnf >/dev/null; then
      sudo dnf install -y usbmuxd libimobiledevice-utils ideviceinstaller
    elif command -v pacman >/dev/null; then
      sudo pacman -S --needed usbmuxd libimobiledevice ideviceinstaller
    else
      die "Install usbmuxd, libimobiledevice and ideviceinstaller with your package manager."
    fi
  fi
}

case "$WHAT" in
  android) setup_android ;;
  ios) setup_ios ;;
  all) setup_android; setup_ios ;;
  *) die "Usage: native/setup.sh [android|ios|all]" ;;
esac
