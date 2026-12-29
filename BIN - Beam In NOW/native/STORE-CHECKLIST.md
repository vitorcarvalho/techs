# Publishing the apps on the App Store and Google Play

This file lists every step from a working build to a public listing. The scripts build and sign the files. The store consoles are filled in by hand.

## Before either store

### Decide which apps to publish

Publish **one app per store** at first: BIN (`pt.bin.app`) or BIN Lite (`pt.bin.lite`), not both.

- Apple guideline 4.3 (spam) rejects several apps from one developer that do the same thing. BIN and BIN Lite do the same thing.
- Google Play's repetitive-content policy has the same effect.

BIN Lite is the safer first submission: it runs the same website that works in browsers, including reports and hiding a broadcaster.

### Store requirements for live user video

The stores ask for the items below. Reports in the native apps and the bin.pt pages are not planned for now (owner's decision, 2026-10-28), so expect review to ask for them. The privacy policy URL is a hard requirement: neither console accepts a submission without one.

| Requirement | Apple | Google | Website / Lite | Native BIN |
| --- | --- | --- | --- | --- |
| Report a broadcast or chat message | Guideline 1.2 | User Generated Content policy | Yes (NIP-56) | No, not planned |
| Block a user | Guideline 1.2 | UGC policy | Yes (hide on this device, site blocklist) | No, not planned |
| Terms of use that forbid abuse, accepted in the app | Guideline 1.2 | UGC policy | No | No |
| Published contact for abuse reports, and a way to act on them | Guideline 1.2 | UGC policy | No | No |
| Privacy policy page at a public URL | Required to submit | Required to submit | No page | No page |
| Support page at a public URL | Required | Contact email is enough | No | No |

If a review asks for them, host the pages on bin.pt, for example `https://bin.pt/privacy.html`, `https://bin.pt/terms.html` and `https://bin.pt/support.html`.

### Accounts and cost

| Store | Account | Cost | Notes |
| --- | --- | --- | --- |
| App Store | Apple Developer Program, enrolled with `vbcarvalho@icloud.com` | 99 USD per year | A free Apple ID can install on your own phone but cannot publish |
| Google Play | Google Play Console developer account | 25 USD once | New personal accounts must run a closed test with at least 12 testers for 14 days before production access |

Enrolling as an individual shows your legal name as the seller. Enrolling as an organisation needs a D-U-N-S number and shows the organisation name.

### Store assets you prepare once

| Asset | App Store | Google Play |
| --- | --- | --- |
| App name | Up to 30 characters, for example "BIN – Beam In Now" | Up to 30 characters |
| Subtitle / short description | Subtitle, 30 characters | Short description, 80 characters |
| Description | Up to 4,000 characters | Up to 4,000 characters |
| Keywords | 100 characters, comma separated | None (taken from the description) |
| Icon | From the build (1024 px in `Assets.xcassets`) | 512 × 512 PNG, uploaded separately (`app/public/icon-512.png`) |
| Feature graphic | None | 1024 × 500 PNG or JPG |
| Screenshots | iPhone 6.9" (1320 × 2868) required; 6.5" optional | At least 2 phone screenshots, 1080 px wide recommended |
| Screens to show | Map with live dots, watching a stream with chat and reactions, choosing the broadcast type, going live | Same |
| Privacy policy URL | Required | Required |
| Support URL | Required | Contact email required |
| Category | Social Networking or News | Social or News & Magazines |

Take screenshots on real phones while a test broadcast is live.

### Version numbers

Each upload needs a higher build number than the last.

| Platform | Visible version | Build number | Where |
| --- | --- | --- | --- |
| iOS | `MARKETING_VERSION` (0.1.0) | `CURRENT_PROJECT_VERSION` (1) | `ios-app/BIN.xcodeproj` or `ios-lite/BINLite.xcodeproj`, build settings |
| Android | `versionName` (0.1.0) | `versionCode` (1) | `android-app/app/build.gradle.kts` or `android-lite/app/build.gradle.kts` |

Raise the build number before every upload, even for the same visible version.

### Final check

```bash
cd "misc/BIN - Beam In NOW/native"
./validate-stores.sh --build
```

Then install the release candidate on at least one iPhone and one Android phone, and test watch, go live and chat against the website.

## App Store (iOS)

### 1. Developer account and bundle id

1. Enrol in the Apple Developer Program at developer.apple.com with `vbcarvalho@icloud.com`.
2. In Xcode > Settings > Accounts, check that the account shows the paid team, not "Personal Team".
3. Put the team ID in `native/local.env` as `BIN_IOS_TEAM`, and leave `BIN_IOS_BUNDLE_SUFFIX` empty for store builds.
4. In Certificates, Identifiers & Profiles > Identifiers, register `pt.bin.app` (or `pt.bin.lite`). Automatic signing also creates it on the first archive.

### 2. Create the app record

1. App Store Connect > Apps > `+` > New App.
2. Platform iOS, name, primary language, bundle id `pt.bin.app`, SKU such as `bin-app-ios`.
3. User Access: Full Access.

### 3. Build and upload

Create `native/ExportOptions.plist` once (keep it out of git if you add any secret):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>YOUR_TEAM_ID</string>
</dict>
</plist>
```

Archive and upload from the command line. No Xcode window is needed:

```bash
cd "misc/BIN - Beam In NOW/native"
xcodebuild -project ios-app/BIN.xcodeproj -scheme BIN -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath ~/.bin-toolchain/out/BIN.xcarchive \
  -derivedDataPath ~/.bin-toolchain/out/xcode/ios-app-archive \
  -clonedSourcePackagesDirPath ~/.bin-toolchain/out/spm \
  -allowProvisioningUpdates DEVELOPMENT_TEAM=YOUR_TEAM_ID archive

xcodebuild -exportArchive \
  -archivePath ~/.bin-toolchain/out/BIN.xcarchive \
  -exportOptionsPlist ExportOptions.plist \
  -exportPath ~/.bin-toolchain/out/BIN-export \
  -allowProvisioningUpdates
```

For BIN Lite, run `./build.sh ios-lite release` first (it copies the website), then use `ios-lite/BINLite.xcodeproj`, scheme `BINLite`.

The upload appears under App Store Connect > TestFlight after 10 to 30 minutes of processing. The Transporter app from the Mac App Store is an alternative upload path.

### 4. TestFlight

1. TestFlight > Internal Testing: add yourself and up to 100 team members. No review.
2. External Testing: up to 10,000 testers by email or public link. The first build of each version goes through a short beta review.
3. Answer the export compliance question. `Info.plist` sets `ITSAppUsesNonExemptEncryption` to false, because WebRTC (DTLS/SRTP) and NIP-44 use standard encryption only for communication. Confirm this is right for your situation before the first upload.

### 5. Fill in the listing

| Section | What to enter |
| --- | --- |
| App Information | Category, content rights (you own or licensed everything), age rating |
| Age rating | Answer the questionnaire honestly. Unrestricted user video and chat usually ends at 17+ |
| App Privacy | Data types: precise location (on device, published only as a fuzzed area), audio and video (live broadcast, never recorded or stored), user content (chat and reactions). Not linked to identity. Not used for tracking. Must match `PrivacyInfo.xcprivacy` |
| Pricing and Availability | Free; choose countries |
| Version page | Screenshots, description, keywords, support URL, privacy policy URL, the build from TestFlight |

### 6. Review notes

Reviewers need to see a live stream. Write in App Review Information:

- BIN is peer-to-peer live video. There is no BIN server and no account, so there is no login to provide and nothing to delete.
- How to test: open the app on two devices, press Go live on one, open the dot on the map on the other. Or open `https://bin.pt/broadcast.html` in a desktop browser to create a test stream.
- Location is published only as a geohash area of about 150 m, never as an exact point.
- BIN (native) declares the `audio` background mode: during a live broadcast the microphone keeps streaming while the phone is locked, like a call. The camera pauses and viewers see a "Camera paused" frame until the phone is unlocked.
- For BIN Lite: how to report a broadcast and hide a broadcaster, and how abuse reports are handled (contact address and response time).

Attach a short screen recording of watch and go live if review cannot connect.

### 7. Submit and release

Add for Review > Submit. Review usually takes one to three days. Choose manual release so you can publish when ready.

## Google Play (Android)

### 1. Developer account

1. Create a Play Console account at play.google.com/console and pay the 25 USD fee.
2. Verify identity and contact details. Personal accounts created after November 2023 must finish a closed test (12 testers for 14 days) before applying for production.

### 2. Upload key

Create the upload keystore once, outside the repository, and back it up:

```bash
~/.bin-toolchain/jdk/Contents/Home/bin/keytool -genkeypair -v -keystore ~/bin-upload.jks -alias bin -keyalg RSA -keysize 4096 -validity 10000   # macOS
~/.bin-toolchain/jdk/bin/keytool -genkeypair -v -keystore ~/bin-upload.jks -alias bin -keyalg RSA -keysize 4096 -validity 10000                  # Linux
```

Fill `BIN_ANDROID_KEYSTORE`, `BIN_ANDROID_KEYSTORE_PASSWORD`, `BIN_ANDROID_KEY_ALIAS` and `BIN_ANDROID_KEY_PASSWORD` in `native/local.env`.

### 3. Build the bundle

```bash
cd "misc/BIN - Beam In NOW/native"
./build.sh android-app release      # or android-lite
```

Upload `~/.bin-toolchain/out/android-app-release.aab`. On the first upload, accept Play App Signing; Google keeps the app signing key and your keystore becomes the upload key.

### 4. Create the app

Play Console > Create app: name, default language, App (not game), Free, accept the declarations.

### 5. App content (Policy > App content)

| Form | Answer |
| --- | --- |
| Privacy policy | The bin.pt URL |
| App access | All functions available without login |
| Ads | No ads |
| Content rating | IARC questionnaire. Declare user-generated content, live video, chat and location sharing |
| Target audience | 18+ (do not select children's age groups) |
| News app | Only if you present BIN as news; otherwise no |
| Data safety | Collected and shared: approximate location (fuzzed area in announcements), audio, photos and videos (live stream, never recorded), messages (chat and reactions). Shared with Nostr relays and viewers for the core feature. Encrypted in transit. No account, so no deletion request flow; explain that keys are temporary and stay on the phone |
| Permissions declaration | Camera and microphone for live broadcasting; foreground location to place the broadcast on the map |
| Advertising ID | Not used (the manifest removes `AD_ID`) |
| User-generated content | Describe report, hide, terms and moderation contact (Lite has report and hide; native BIN has neither) |

### 6. Store listing

Main store listing: short and full description, icon 512 px, feature graphic 1024 × 500, phone screenshots, category, contact email, privacy policy URL.

### 7. Testing tracks

1. Internal testing: upload the bundle, add up to 100 testers by email, install through the opt-in link. No review delay.
2. Closed testing: required for new personal accounts. At least 12 testers opted in for 14 continuous days.
3. Then apply for production access in the dashboard and answer the questions about the test.

### 8. Production

Production > Create new release > select the bundle > release notes > Review release > Start rollout. Start with a staged rollout (for example 20%) and watch Android vitals for crashes. First review usually takes a few days.

### Sideloading (outside the store)

A signed release APK can also be shared directly. `./build.sh android-app debug` makes a debug APK for testers today; for public sideloading, sign a release APK with the same upload key so updates install over it.

## Every update

1. Raise the build number (and the visible version if needed).
2. `./validate-stores.sh --build`.
3. Test on real phones against the website.
4. iOS: archive and upload, test in TestFlight, submit.
5. Android: `./build.sh <target> release`, upload to internal testing, promote to production.
6. Update store screenshots and the privacy answers if the features changed.

## What the validator cannot check

Signing teams, store accounts, screenshots, the privacy policy page, and the answers typed in the consoles. Re-run it anyway so the binary still matches those answers.
