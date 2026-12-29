#!/usr/bin/env bash
# Build one app, or all of them, from the command line. No IDE needed.
# Usage: native/build.sh <android-lite|android-app|ios-lite|ios-app|android|ios|all> [debug|release]
# Output: $BIN_OUT (default ~/.bin-toolchain/out). The script prints each file it made.
set -euo pipefail
source "$(dirname "$0")/scripts/lib.sh"

TARGET="${1:-}"
MODE="${2:-debug}"
[[ -n "$TARGET" ]] || die "Usage: native/build.sh <android-lite|android-app|ios-lite|ios-app|android|ios|all> [debug|release]"
[[ "$MODE" == debug || "$MODE" == release ]] || die "Mode must be debug or release"

build_android() {
  local target="$1" dir task out
  require_android
  dir="$(android_dir "$target")"
  [[ "$target" == android-lite ]] && prepare_web
  if [[ "$MODE" == debug ]]; then task=assembleDebug; else task=bundleRelease; fi
  say "Gradle $task in $target"
  gradle -p "$dir" --project-cache-dir "$BIN_OUT/gradle-cache/$target" -Pkotlin.project.persistent.dir="$BIN_OUT/kotlin/$target" --console=plain -q "$task"
  out="$BIN_OUT/gradle/$(basename "$dir")/app/outputs"
  mkdir -p "$BIN_OUT"
  if [[ "$MODE" == debug ]]; then
    cp "$out/apk/debug/app-debug.apk" "$BIN_OUT/$target-debug.apk"
    say "Built $BIN_OUT/$target-debug.apk"
  else
    cp "$out/bundle/release/app-release.aab" "$BIN_OUT/$target-release.aab"
    say "Built $BIN_OUT/$target-release.aab (upload this to Play Console)"
    [[ -n "${BIN_ANDROID_KEYSTORE:-}" ]] || echo "  Unsigned: set BIN_ANDROID_KEYSTORE, BIN_ANDROID_KEYSTORE_PASSWORD, BIN_ANDROID_KEY_ALIAS, BIN_ANDROID_KEY_PASSWORD in native/local.env to sign."
  fi
}

build_ios() {
  local target="$1" project scheme config team derived app ipa sign_args
  require_xcode
  project="$(ios_project "$target")"
  scheme="$(ios_scheme "$target")"
  [[ "$target" == ios-lite ]] && prepare_web
  if [[ "$MODE" == debug ]]; then config=Debug; else config=Release; fi
  derived="$BIN_OUT/xcode/$target"
  team="$(ios_team)"
  if [[ "${BIN_IOS_SIMULATOR:-0}" == 1 ]]; then
    say "xcodebuild $scheme for the iOS Simulator (no signing)"
    xcodebuild -project "$project" -scheme "$scheme" -configuration "$config" \
      -destination 'generic/platform=iOS Simulator' -derivedDataPath "$derived" \
      -clonedSourcePackagesDirPath "$BIN_OUT/spm" \
      CODE_SIGNING_ALLOWED=NO -quiet build
    say "Built $derived/Build/Products/$config-iphonesimulator/$scheme.app"
    return
  fi
  if [[ -n "$team" ]]; then
    sign_args=(DEVELOPMENT_TEAM="$team" CODE_SIGN_STYLE=Automatic PRODUCT_BUNDLE_IDENTIFIER="$(ios_bundle_id "$target")" -allowProvisioningUpdates)
  else
    die "No signing team. Add your Apple ID once in Xcode > Settings > Accounts, or set BIN_IOS_TEAM in native/local.env. To only check that it compiles: BIN_IOS_SIMULATOR=1 native/build.sh $target"
  fi
  say "xcodebuild $scheme ($config) for iPhone, team $team"
  xcodebuild -project "$project" -scheme "$scheme" -configuration "$config" \
    -destination 'generic/platform=iOS' -derivedDataPath "$derived" \
    -clonedSourcePackagesDirPath "$BIN_OUT/spm" \
    "${sign_args[@]}" -quiet build
  app="$derived/Build/Products/$config-iphoneos/$scheme.app"
  [[ -d "$app" ]] || die "Build finished but $app is missing"
  ipa="$BIN_OUT/$target-$MODE.ipa"
  rm -rf "$BIN_OUT/.payload" && mkdir -p "$BIN_OUT/.payload/Payload"
  cp -R "$app" "$BIN_OUT/.payload/Payload/"
  (cd "$BIN_OUT/.payload" && rm -f "$ipa" && zip -qry "$ipa" Payload)
  rm -rf "$BIN_OUT/.payload"
  say "Built $app"
  say "Built $ipa (installable on this team's registered iPhones, also from Linux)"
}

build_one() {
  case "$(target_kind "$1")" in
    android) build_android "$1" ;;
    ios) build_ios "$1" ;;
  esac
}

case "$TARGET" in
  android) build_one android-lite; build_one android-app ;;
  ios) build_one ios-lite; build_one ios-app ;;
  all) build_one android-lite; build_one android-app; build_one ios-lite; build_one ios-app ;;
  *) build_one "$TARGET" ;;
esac
