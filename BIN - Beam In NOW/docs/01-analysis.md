# BIN analysis

BIN (Beam In Now) is a live video app in the spirit of Periscope, built so that no company sits between the person filming and the people watching. The best route is a static web app that uses public Nostr relays to find streams and set up connections, and WebRTC to send video peer to peer through a tree of viewers. The same web code runs in the browser and inside thin Android and iOS apps. No server of our own is required.

## The goal

BIN gives people on the ground a way to show what is happening, live, to anyone in the world. A protest is the main case, because independent footage matters most when official channels are silent or biased. The same tool fits any live moment people want to share:

- Protests, riots and civic events
- Concerts, festivals, sports and street events
- Places: a beach, a city square, the weather, a traffic jam
- Personal adventures: hikes, travel, a boat trip

Viewers open a world map, see live broadcasts as pulsing dots, and tap one to watch.

## What Periscope taught us

Periscope launched in March 2015, after Twitter bought it in January 2015. It reached 10 million accounts within five months, and Twitter shut it down on 2021-03-31, folding live video into Twitter itself. Its features shaped what users expect from a live app:

| Periscope feature | BIN decision |
| --- | --- |
| One-tap go live from the phone | Kept. The broadcast screen opens with the camera on and a single Go live button. |
| World map of live broadcasts | Kept, and made the home screen. |
| Hearts and live chat | Kept, and hearts became reactions that follow the broadcast type (heart, flexed arm, music note, landscape). Both travel over Nostr relays, so they survive changes in the video tree. |
| Replays for 24 hours | Dropped. Replays need storage, which costs money and creates a target. BIN does not record at all, not even on the phone. |
| Accounts and followers | Dropped. Each broadcast uses a new anonymous key by default. |
| Central servers and moderation team | Replaced by public relays, peer-to-peer video, and per-site blocklists. |

The shutdown is itself a lesson. A service that one company owns can disappear or change rules overnight. BIN has no single owner to switch it off.

## Requirements

The user set these constraints:

1. Third-party services must be free.
2. A server of our own is a last resort. If one exists, it is light and runs on Linux, with a one-command install, update and repair script.
3. The system is as decoupled as possible, close to peer to peer.
4. Watching works in a browser. The apps can use a WebView for watching, and for broadcasting unless native code is required.
5. Going live is easy and direct. The interface is modern, light and follows current practice.
6. Location comes from the phone's location services only. A VPN must not move a broadcast to another country.
7. The website loads fast and is easy for search engines and AI crawlers to read.
8. Nothing is installed system-wide for the build. Native build tools go in one removable folder, `~/.bin-toolchain`.

From the motivation, two more requirements follow:

9. The broadcaster's safety comes first. Viewers must not learn the broadcaster's IP address when protection is on, and the published location is an area, not a point.
10. Nobody can take the network down by removing one server.

## Challenges to the initial suggestions

The initial notes in `InitialSuggestions/` proposed a Node.js signaling server, HLS chunks made on the phone, and `p2p-media-loader` to share chunks between viewers. Each idea was tested against the requirements.

| Initial suggestion | Problem | BIN decision |
| --- | --- | --- |
| Central Node.js signaling and registry server | It is a server we must run and pay for, and a single point to block or seize. | Public Nostr relays carry discovery and signaling. Any relay works, and the app uses several at once. |
| Phone cuts the camera feed into HLS segments | Browsers cannot produce HLS. `MediaRecorder` output is WebM or fragmented MP4 without a playlist, and segments add 6 to 10 seconds of delay. | Send live WebRTC media. Delay stays under a second per hop. |
| `p2p-media-loader` or WebTorrent shares chunks | Both expect an HTTP origin that serves the stream. Here, the phone is the only origin. | Viewers forward the live WebRTC tracks to their own children, forming a relay tree. |
| Cap of 3 children per node, cascade the rest | The idea is right. A phone uplink cannot serve many viewers. | Kept. The broadcaster serves 2 or 3 viewers. Each desktop viewer can serve 3 more, and mobile-data viewers serve none. |
| Fall back to a new parent after 1.5 seconds without data | Too aggressive for mobile networks. Short stalls are normal. | A viewer declares its parent lost after about 6 seconds without new video bytes, or when the connection fails. It then asks for a new parent. |
| Google STUN and Metered free TURN | STUN is fine. Metered's free tier is 20 GB a month. | Cloudflare and Google STUN by default. TURN from Cloudflare (1,000 GB a month free), Metered, or the optional coturn server. |
| Express server for static files, libraries from public CDNs | A server is not needed for static files, and CDN scripts are a supply-chain and privacy risk. | Vite builds static files with all code bundled. Any free static host serves them. |
| Broadcaster sends exact GPS coordinates | Exact coordinates can identify and endanger the person filming. | The app snaps the position to the centre of a geohash cell, about ±75 m by default. |

## Options considered for the video path

| Option | Cost | Latency | Audience per stream | Verdict |
| --- | --- | --- | --- | --- |
| Phone uploads to a media server (SFU or RTMP) | Server bandwidth grows with viewers | Low | Thousands | Rejected for now. It breaks the zero-cost and decoupled requirements. Kept as a later option for very large audiences. |
| HLS with a peer-to-peer loader | Needs an HTTP origin | 6 to 30 seconds | Hundreds | Rejected. There is no origin without a server. |
| Full mesh (every viewer connects to the broadcaster) | Free | Low | 3 to 5 | Rejected. A phone uplink saturates. |
| WebRTC relay tree, coordinated by the broadcaster | Free | Under 1 second per hop | Tens to about 100 | Chosen. |

## Options considered for signaling and discovery

| Option | Verdict |
| --- | --- |
| Own WebSocket server | Rejected as the default. It is a server to run and a point of failure. The optional server runs a Nostr relay instead, so it adds capacity without becoming special. |
| Trystero or a similar library over public trackers | Rejected. It builds a full mesh between peers, and it offers no public directory of streams. |
| Nostr relays with NIP-53 live events | Chosen. Thousands of free relays exist, NIP-53 is a published standard for live events, and other Nostr clients can list BIN streams. |

## Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Public relays rate-limit or drop ephemeral events | Joins and offers fail | The app publishes to four relays and needs only one to answer. Operators can add the optional relay. |
| Symmetric NAT on mobile networks | Peers cannot connect directly | TURN fallback. Protected mode always uses TURN. |
| Viewer churn in the tree | Viewers below a leaving node freeze | The broadcaster re-parents orphans. A node changes its parent without renegotiating its own children. |
| Abuse: illegal or violent content | Legal exposure for site operators | Each site keeps a blocklist and reads NIP-56 reports. The protocol has no global delete button by design. |
| GPS spoofing | A broadcast claims a false place | Not detectable in a browser. The watch page shows the area as reported by the broadcaster. |
| Internet shutdown | BIN stops working | Out of scope. Mesh radio tools cover this case. |

## Honest limits

BIN reduces risk but does not make the broadcaster anonymous. The TURN operator, the Nostr relays and the mobile carrier can still see that a device is online. A trusted VPN or Tor adds protection. The tree also has a ceiling: around a hundred viewers per broadcast, depending on how many viewers have spare upload. Larger audiences need volunteer relays or a media server, which the roadmap covers.
