# BIN roadmap

Phase 1 is built: a working web app, Android and iOS shells, and an optional server. The next phases harden safety and then raise the audience ceiling, in that order, because the person filming matters more than the size of the audience.

## Phase 1: working network (built)

- Map home page with a live list, search by place, tag or title, and a floating Go live button
- One-tap broadcast with device-only location, flip camera, protected mode, and end and erase
- WebRTC relay tree coordinated by the broadcaster, with repair when viewers leave
- Chat, reactions chosen by broadcast type, reports and per-site blocklist over Nostr
- Android and iOS apps: BIN Lite (bundled WebView) and BIN (native widgets), with native geolocation
- Optional Linux server: Nostr relay, coturn and Caddy, with an install, update and fix script
- Search engine and AI crawler support: structured data, `robots.txt`, `sitemap.xml` and `llms.txt`
- Unit tests for tree, protocol, geohash and location rules, and a browser test of a two-hop relay

## Phase 2: safety hardening

| Item | Reason |
| --- | --- |
| Short-lived TURN credentials by default, with the Worker in `server/turn-worker/` | Static credentials in `config.json` can be abused |
| TURN over TLS on port 443 | Some networks block everything except HTTPS |
| Tor and VPN guidance inside the app, with a check for WebRTC IP leaks | Users need to know what protection mode does not cover |
| Face blur option before going live, using on-device detection | Bystanders can be identified from footage |
| Panic gesture: a long press on End stops and erases at once | Seconds matter when a phone is about to be taken |

## Phase 3: scale to 1,000 broadcasts and 1 million viewers

The [scaling plan](05-scaling-plan.md) explains each stage in plain words, with the numbers behind it.

| Stage | Goal | Main changes | Cost |
| --- | --- | --- | --- |
| 3a: many broadcasts | 1,000 broadcasts with about 100 viewers each | Maps ask only about their area. Check-ins travel along the chain, not over Nostr. Reactions become counters. Chat slow mode | Free |
| 3b: big streams | 10,000 viewers on one broadcast | Volunteer and server helpers with dozens of slots. Helpers run their own part of the tree. Two video qualities | Free, with volunteers |
| 3c: viral streams | 500,000 on one broadcast, 1 million in total | A big lane of 2-second segments behind a CDN cache, shared by viewers. A live summary file for the world map | Low, opt-in per site |

## Phase 4: context

| Item | Reason |
| --- | --- |
| Event pages: several broadcasts grouped by place and time | Viewers see a protest from many angles |

## Native code, only if needed

The broadcast screen stays in the WebView while it works well. Move it to native code only if testing shows one of these:

- WebView encoding drains the battery much faster than a native encoder
- Hardware encoding of H.264 is not available to the WebView on common devices

## Store release

Android can ship through the Play Store and as a signed APK for sideloading. Apple's review of an app that broadcasts protests is uncertain, so the web app remains the main path on iOS, with TestFlight for testers.
