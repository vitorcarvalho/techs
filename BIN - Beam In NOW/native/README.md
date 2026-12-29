# Native apps

BIN has four apps in four directories. They share the website's protocol, not a WebView between the two native apps.

| Directory | Store name | Bundle / application id | What it is |
| --- | --- | --- | --- |
| `ios-lite/` | BIN Lite | `pt.bin.lite` | iOS shell. Bundled website in WKWebView, native map / Go live / share bar |
| `android-lite/` | BIN Lite | `pt.bin.lite` | Android shell. Bundled website in WebView, same native bar |
| `ios-app/` | BIN | `pt.bin.app` | SwiftUI. MapKit, AVFoundation, WebRTC, Nostr. No WebView |
| `android-app/` | BIN | `pt.bin.app` | Kotlin. osmdroid, camera, WebRTC, Nostr. No WebView |

The Lite apps and the native apps can sit side by side on one phone. They use the same public Nostr relays, so a broadcast from any app shows on the website and in the other apps.

The native BIN apps (`ios-app`, `android-app`) are not shells. They run the same relay tree as the website: NIP-44 signaling, camera capture, WebRTC offers with ICE gathered in the SDP, `assign` / `adopt` / `offer` / `answer` / `report` / `orphan`, chat, and reactions. A phone on BIN can watch a browser broadcast and the other way around.

What the native apps do while live:

- Go live asks for the broadcast type (General, Protest, Event, Outdoors). Viewers react with the matching icon (heart, flexed arm, music note, landscape), and both sides see the reaction total and viewer count update.
- The flip button switches between back and front camera, before and during the broadcast, without reconnecting viewers.
- iOS: when the phone locks, sound stays live (background audio mode) and viewers see a "Camera paused" frame until it is unlocked. iOS never lets an app use the camera in the background.
- Android: the screen stays on while the broadcast screen is open. Pressing the power button stops the camera.
- Nothing is recorded. Each broadcast uses a new key.

## Quick start: put an app on your phone

You never open Xcode or Android Studio. Three scripts do everything:

| Script | What it does |
| --- | --- |
| `native/setup.sh [android\|ios\|all]` | Downloads the build tools once |
| `native/build.sh <target> [debug\|release]` | Builds an app |
| `native/deploy.sh <target>` | Builds a debug copy, installs it on the phone plugged in by USB, and opens it |

`<target>` is `android-lite`, `android-app`, `ios-lite` or `ios-app`. `build.sh` also takes `android`, `ios` or `all`.

```bash
cd "misc/BIN - Beam In NOW/native"
./setup.sh android            # once
./deploy.sh android-lite      # phone on USB
```

```bash
./setup.sh ios                # once, macOS
./deploy.sh ios-lite          # iPhone on USB
```

The Lite apps bundle the website. If `app/dist/` is missing, the scripts build it with npm (Node.js 22). Set `BIN_BUILD_WEB=1` to rebuild it every time.

## What each platform can do

| | macOS | Linux |
| --- | --- | --- |
| Build Android apps | Yes | Yes |
| Install on an Android phone | Yes | Yes |
| Build iOS apps | Yes, needs Xcode.app installed | No (Apple only ships the iOS SDK for macOS) |
| Install on an iPhone | Yes | Yes, an `.ipa` built on a Mac |

## Where the tools go

`setup.sh` puts everything in one folder outside the repository, `~/.bin-toolchain`. Change it with `BIN_TOOLCHAIN`. It does not touch your system Java, `PATH` or shell profile.

| Folder | Contents | Size |
| --- | --- | --- |
| `jdk/` | Eclipse Temurin JDK 17 | ~300 MB |
| `gradle/` | Gradle 8.11.1 | ~150 MB |
| `android-sdk/` | Android command-line tools, platform-tools (adb), Android 35 platform, build-tools 35 | ~1 GB |
| `gradle-home/` | Downloaded Gradle and Android libraries (cache) | ~1–2 GB |
| `out/` | Build output: `.apk`, `.aab`, `.ipa`, Xcode DerivedData, Swift packages | ~1–2 GB |

To remove everything: `rm -rf ~/.bin-toolchain`.

Builds always run in `~/.bin-toolchain/out`, never inside the repository. Gradle and Xcode fail on network shares (SMB), and this repository may live on one.

## Android (macOS and Linux)

### Set up once

```bash
./setup.sh android
```

This needs `curl`, `unzip` and `tar`, which macOS and most Linux systems already have.

On the phone:

1. Settings > About phone > tap Build number seven times. This turns on Developer options.
2. Settings > System > Developer options > turn on USB debugging.
3. Plug in the cable and accept "Allow USB debugging" on the phone.

On Linux, if `adb devices` shows `no permissions`, install your distribution's udev rules for Android and plug the phone in again:

```bash
sudo apt install android-sdk-platform-tools-common   # Debian / Ubuntu
sudo dnf install android-tools                       # Fedora
sudo pacman -S android-udev                          # Arch
```

### Build and install

```bash
./deploy.sh android-lite     # BIN Lite, installs as pt.bin.lite.debug
./deploy.sh android-app      # BIN native, installs as pt.bin.app.debug
```

Debug builds carry a `.debug` suffix, so they install next to the Play Store version.

Build without installing:

```bash
./build.sh android            # both apps, debug APKs
./build.sh android-lite release
```

| Output | File |
| --- | --- |
| Debug APK | `~/.bin-toolchain/out/<target>-debug.apk` |
| Release bundle for Play Console | `~/.bin-toolchain/out/<target>-release.aab` |

You can also copy a debug APK to a phone and open it there, or install it from another machine with `adb install -r file.apk`.

### Sign releases for Play Console

Create a keystore once, outside the repository, and back it up. Losing it means you cannot update the app.

```bash
~/.bin-toolchain/jdk/Contents/Home/bin/keytool -genkeypair -v -keystore ~/bin-release.jks -alias bin -keyalg RSA -keysize 4096 -validity 10000   # macOS
~/.bin-toolchain/jdk/bin/keytool -genkeypair -v -keystore ~/bin-release.jks -alias bin -keyalg RSA -keysize 4096 -validity 10000                  # Linux
```

Then fill `BIN_ANDROID_KEYSTORE`, `BIN_ANDROID_KEYSTORE_PASSWORD`, `BIN_ANDROID_KEY_ALIAS` and `BIN_ANDROID_KEY_PASSWORD` in `native/local.env`, and run `./build.sh android release`. Turn on Play App Signing in Play Console; your key then acts as the upload key.

## iOS on macOS

### What you need

- **Xcode.app**, installed from the App Store. You never open it to build. Apple ships the iOS SDK, `xcodebuild` and the USB installer (`devicectl`) only inside Xcode.app, so the Command Line Tools alone are not enough. This is an Apple limit.
- An Apple ID. A free one works for your own devices; apps then expire after 7 days and you run `deploy.sh` again. The paid Apple Developer Program (99 USD/year) gives 1-year installs, and you need it for the App Store.

### Set up once

```bash
./setup.sh ios
```

This checks Xcode. The first time, it installs Xcode's system components and accepts the licence, and both steps ask for your Mac password. Without the system components, USB installs fail.

Then link your Apple ID. This is the only step that uses the Xcode window, and you do it once. The address for this project is `vbcarvalho@icloud.com`. Do not put that address, a password, or an app-specific password in any file in the repository.

1. Open Xcode > Settings > Accounts > `+` > Apple ID, and sign in as `vbcarvalho@icloud.com`.
2. Select that account > Manage Certificates > `+` > Apple Development.
3. Close Xcode. You never need to open the BIN projects there.

After that certificate exists:

- `./setup.sh ios` prints the signing team taken from it.
- `./deploy.sh ios-lite` and `./deploy.sh ios-app` sign with that team. You can also set `BIN_IOS_TEAM` in `native/local.env` if you prefer to name the 10-character team ID yourself (Apple Developer website > Membership).
- If this Apple ID is not the App Store publisher, Apple will refuse `pt.bin.lite` and `pt.bin.app`. Put `BIN_IOS_BUNDLE_SUFFIX=.vasco` (any unique suffix) in `native/local.env` so the USB install is `pt.bin.lite.vasco` / `pt.bin.app.vasco`. Keep the original ids only on the paid publisher account that owns them.

On the iPhone:

1. Plug in the cable, unlock the phone, tap **Trust**.
2. Settings > Privacy & Security > **Developer Mode** > on. The phone restarts. This option appears after the first try to install from a Mac. If you do not see it, run `deploy.sh` once and look again.

### Build and install

```bash
./deploy.sh ios-lite
./deploy.sh ios-app
```

The first native build downloads the Swift packages (WebRTC, secp256k1), which takes a few minutes. If iOS says "Untrusted Developer", open Settings > General > VPN & Device Management, trust your Apple ID, and open the app again.

Build without installing:

```bash
./build.sh ios                       # both apps, debug, signed for your iPhones
./build.sh ios-lite release
BIN_IOS_SIMULATOR=1 ./build.sh ios   # compile check only, no Apple ID needed
```

| Output | File |
| --- | --- |
| App bundle | `~/.bin-toolchain/out/xcode/<target>/Build/Products/<Debug or Release>-iphoneos/<name>.app` |
| Installable package | `~/.bin-toolchain/out/<target>-<debug or release>.ipa` |

The `.ipa` installs only on iPhones registered to your team. With a free Apple ID, that means the phone you plugged in.

For the App Store, use `xcodebuild archive` and upload with Transporter, or open the project in Xcode just for that step. See `STORE-CHECKLIST.md`.

## iOS on Linux

Linux cannot build iOS apps. It can install an `.ipa` that a Mac built with `./build.sh ios-lite`:

```bash
./setup.sh ios                                   # installs usbmuxd, libimobiledevice, ideviceinstaller (asks for sudo)
./deploy.sh ios-lite --ipa ~/BINLite-debug.ipa   # iPhone on USB, unlocked, Trust tapped
```

Without `--ipa`, it looks for `~/.bin-toolchain/out/ios-lite-debug.ipa`. The `.ipa` must be signed for that iPhone, so the Mac build must use a team that includes that phone. Open the app yourself after the install; Linux tools cannot launch it.

## Personal settings: `native/local.env`

Copy `local.env.example` to `local.env`. Git ignores it.

| Variable | Use |
| --- | --- |
| `BIN_IOS_TEAM` | Apple team ID. Empty means the one from your certificate |
| `BIN_IOS_BUNDLE_SUFFIX` | `.yourname` for free Apple IDs |
| `BIN_ANDROID_SERIAL`, `BIN_IOS_DEVICE` | Pick a phone when several are plugged in (`adb devices`, `xcrun devicectl list devices`) |
| `BIN_BUILD_WEB` | `1` rebuilds `app/dist` before each Lite build |
| `BIN_TOOLCHAIN` | Tools and output folder, on a local disk |
| `BIN_ANDROID_KEY*` | Release signing, see above |

## Opening the projects in an IDE (optional)

The scripts are enough. To use an IDE anyway:

- iOS Lite: `ios-lite/BINLite.xcodeproj`. iOS native: `ios-app/BIN.xcodeproj`. Pick your Team under Signing & Capabilities.
- Android: open `android-lite/` or `android-app/` in Android Studio.

If the repository is on a network share, the IDEs may fail to build there too. Clone it to a local disk for IDE work.

## After you edit the website

```bash
cd app && npm run build && cd ../native && ./sync-web.sh && ./validate-stores.sh
```

`build.sh` and `deploy.sh` run `sync-web.sh` for the Lite apps, so after `npm run build`, `./deploy.sh android-lite` is enough.

## Checks before a store upload

```bash
./validate-stores.sh           # static checks of all four apps
./validate-stores.sh --build   # also runs BinCore tests and builds every app this machine can build
```

## Store review

Read `STORE-CHECKLIST.md` before you upload. The script covers the files. You still fill App Store Connect and Play Console by hand: privacy answers, screenshots, content rating, Data safety.

Apple guideline 4.2: a WebView that only opens a site is often rejected. The Lite apps bundle the site, add a native toolbar, native share, keep-awake and permission strings, and the shell works offline. Do not point the WebView at `https://bin.pt` as the only content.

Play: targetSdk 35, camera and location not required features, no advertising ID, backup off so keys stay on the phone, 16 KB page size via uncompressed native libs.

## Protocol core

`native/BinCore` is a Swift package with the announcement format, signal parser, geohash, relay tree, NIP-44 and the event id. The iOS native app links it. It checks the same cases as `app/test/protocol.test.ts`, plus the official NIP-44 test vectors in `test-vectors/nip44.vectors.json`:

```bash
swift test --package-path BinCore --build-path ~/.bin-toolchain/out/BinCore
```

The Android app runs the same NIP-44 vectors and an event-id check as JVM unit tests:

```bash
source scripts/lib.sh && require_android
gradle -p android-app --project-cache-dir "$BIN_OUT/gradle-cache/android-app" \
  -Pkotlin.project.persistent.dir="$BIN_OUT/kotlin/android-app" testDebugUnitTest
```

`validate-stores.sh --build` runs both.

## Script files

| File | Role |
| --- | --- |
| `setup.sh`, `build.sh`, `deploy.sh` | The three commands above |
| `scripts/lib.sh` | Shared paths, versions and checks |
| `sync-web.sh` | Copies `app/dist` into both Lite apps |
| `make-icons.sh` | Makes iOS and Android icons from `app/public/icon-512.png` (macOS, uses `sips`) |
| `validate-stores.sh` | Store-readiness checks |
| `local.env.example` | Template for `local.env` |

Tool versions (JDK 17, Gradle 8.11.1, Android 35, command-line tools build 11076708) are at the top of `scripts/lib.sh`.
