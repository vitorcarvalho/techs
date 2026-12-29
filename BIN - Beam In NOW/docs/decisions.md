# BIN decisions

Each record states a decision, the reason, and what it costs. Dates use YYYY-MM-DD.

## ADR-001: Send video over a WebRTC relay tree

- Date: 2026-10-27
- Decision: The broadcaster sends live WebRTC tracks to a few viewers. Each viewer forwards the tracks to its own children.
- Reason: Browsers cannot make HLS segments, and HLS peer-to-peer loaders need an HTTP origin that does not exist here. WebRTC keeps delay under a second per hop.
- Cost: Each hop decodes and re-encodes, which adds delay and uses CPU on relaying viewers. The audience ceiling is about a hundred viewers.

## ADR-002: Use public Nostr relays for discovery, signaling and chat

- Date: 2026-10-27
- Decision: Announce broadcasts as NIP-53 live events. Send encrypted signaling as ephemeral events. Send chat as kind 1311.
- Reason: Thousands of free relays exist, so there is no server to run and no single server to block. Other Nostr clients can list BIN broadcasts.
- Cost: Public relays can rate-limit or drop events. The app publishes to several relays to compensate.

## ADR-003: The broadcaster's browser coordinates the tree

- Date: 2026-10-27
- Decision: The broadcaster runs the tree coordinator and assigns a parent to every viewer.
- Reason: The broadcaster is the one peer that is always present while the stream exists. A central coordinator would need a server.
- Cost: Coordination traffic reaches the broadcaster's phone. Reports every 10 seconds keep it small.

## ADR-004: Protected mode on by default

- Date: 2026-10-27
- Decision: If the site has TURN, the broadcaster's connections use TURN only, so viewers never see the broadcaster's IP address.
- Reason: The person filming a protest is the person at risk.
- Cost: TURN bandwidth. The Cloudflare free tier covers 1,000 GB a month.

## ADR-005: Location from device services only, snapped to a cell

- Date: 2026-10-27
- Decision: Use the native plugin or high-accuracy browser geolocation. Reject fixes less accurate than 500 m. Publish the centre of a geohash cell, ±75 m by default.
- Reason: IP-based location follows the VPN exit. Exact coordinates endanger the broadcaster.
- Cost: Indoors, a precise fix can take several seconds. A broadcast can still go live without the map. The app cannot detect GPS spoofing.

## ADR-006: One web codebase, wrapped by Capacitor for the apps

- Date: 2026-10-27
- Status: superseded by ADR-010
- Decision: The Android and iOS apps load the same built web app in a WebView. Broadcasting stays in the WebView.
- Reason: Camera capture and WebRTC work in Android WebView and in iOS WKWebView from iOS 14.3. One codebase keeps web, Android and iOS identical.
- Cost: Background broadcasting with the screen locked is not possible. Native code may be needed later.

## ADR-010: Four native apps, Capacitor removed

- Date: 2026-10-28
- Decision: Ship two apps per platform in separate directories. BIN Lite (`pt.bin.lite`) loads the bundled website in a WebView with a native toolbar, share sheet and permission prompts. BIN (`pt.bin.app`) uses platform widgets only: SwiftUI and MapKit on iOS, Kotlin and osmdroid on Android, plus WebRTC and Nostr. Capacitor is removed from `app/`.
- Reason: Apple guideline 4.2 rejects a bare website wrapper. A second, fully native app is the long-term product. Distinct ids let both sit on a phone and in the stores.
- Cost: Two UI codebases to keep in step with the website. Lite still cannot broadcast with the screen locked. The native apps must keep NIP-44 and the relay tree identical to `app/src/core`; `native/test-vectors` holds the official NIP-44 vectors that both native test suites run.

## ADR-011: No recording, one-time keys, English only

- Date: 2026-10-28
- Decision: Remove local recording for broadcasters and viewers, remove the option to keep the same broadcaster key, and ship English only.
- Reason: The product is live video. Recording files on phones are evidence against the people filmed and the person filming if a phone is taken. A single language keeps four apps and the website in step.
- Cost: Footage is gone when the broadcast ends unless someone uses another app to record the screen. Non-English speakers get no translation.

## ADR-012: Broadcast types choose the reaction

- Date: 2026-10-28
- Decision: Before going live the broadcaster picks a type: general (heart), protest (flexed arm), event (music note) or outdoors (landscape). The type travels as the fourth value of the `bin` tag; the broadcaster counts kind 25051 reactions and publishes the total in a `reactions` tag with each announcement.
- Reason: A heart reads wrong under a protest. Reaction events are ephemeral, so late viewers only see a total if the broadcaster republishes it.
- Cost: The total is the broadcaster's count and cannot be verified. Old clients ignore the type and show a heart.

## ADR-013: iOS native keeps sound live when the phone locks

- Date: 2026-10-28
- Decision: BIN (native) on iOS declares the `audio` background mode. While locked, microphone audio and the relay tree keep running, and the camera track sends a "Camera paused" frame twice a second. The camera resumes on unlock.
- Reason: iOS never lets apps use the camera in the background. A still frame keeps viewers from treating the parent as frozen and reconnecting in a loop.
- Cost: App Review checks that background audio is user-facing; the review notes explain it. Android and the website still stop when the screen turns off.

## ADR-007: Static hosting, no own server by default

- Date: 2026-10-27
- Decision: Build static files with Vite and serve them from any free static host. Bundle all libraries.
- Reason: Static hosting is free, and anyone can run a mirror. Bundled code avoids third-party CDN scripts.
- Cost: Configuration lives in a public `config.json`, so secrets cannot go there. TURN credentials come from a separate Worker.

## ADR-008: Per-site moderation, no global takedown

- Date: 2026-10-27
- Decision: Each site serves a blocklist and reads NIP-56 reports. Viewers can hide broadcasters locally.
- Reason: A global delete button is a censorship lever. Site operators still need to control what their own site shows.
- Cost: Harmful content can stay visible on sites that do not moderate.

## ADR-009: Phones broadcast, computers watch

- Date: 2026-10-27
- Decision: The web UI shows Go live on phones and native apps. Desktop browsers watch only.
- Reason: The person filming is on the ground with GPS. A computer is for finding and watching. One HTTPS site then serves both roles.
- Cost: A laptop webcam cannot go live, unless the URL has `broadcast=1` for tests.
