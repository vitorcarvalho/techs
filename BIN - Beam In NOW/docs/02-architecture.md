# BIN architecture

BIN is a static web app with no backend of its own. Public Nostr relays carry three things: the list of live broadcasts, the connection setup messages between peers, and the chat. Video travels over WebRTC from the broadcaster's phone to a few viewers, and each viewer can forward it to a few more. The broadcaster's own phone decides who connects to whom. Android and iOS each have two apps: BIN Lite loads the bundled website in a WebView; BIN uses native widgets. All of them share the same map and the same network. See [native/README.md](../native/README.md).

## System context

```mermaid
flowchart LR
    caster(["Broadcaster on a phone"]):::person
    viewer(["Viewer on web, Android or iOS"]):::person
    subgraph bin["BIN app: one web codebase"]
        direction TB
        app["Map, watch and broadcast pages"]:::internal
    end
    host["Static host: Cloudflare Pages, GitHub Pages or Netlify"]:::external
    relays["Public Nostr relays"]:::external
    ice["STUN and TURN servers"]:::external
    tiles["OpenStreetMap tiles"]:::external
    caster --> app
    viewer --> app
    app --> host
    app --> relays
    app --> ice
    app --> tiles
    classDef person fill:#08427b,color:#fff;
    classDef internal fill:#1168bd,color:#fff;
    classDef external fill:#999999,color:#fff;
```

| Element | Role | Cost |
| --- | --- | --- |
| Static host | Serves HTML, JavaScript and CSS. Any mirror works. | Free |
| Nostr relays | Store live announcements and chat, and forward signaling messages | Free public relays, or the optional server |
| STUN | Tells each peer its public address | Free (Cloudflare, Google) |
| TURN | Relays media when a direct path fails, and hides the broadcaster's IP in protected mode | Cloudflare free tier (1,000 GB a month), Metered (20 GB), or the optional server |
| OpenStreetMap tiles | Map background | Free under the tile usage policy |

## Inside the app

The code splits pure logic from browser glue, so the tree, protocol and location rules have unit tests without a browser.

```mermaid
flowchart TB
    subgraph pages["Pages"]
        direction LR
        map["map.ts: home map and list"]:::internal
        watch["watch.ts: player and chat"]:::internal
        cast["broadcast.ts: camera and go live"]:::internal
    end
    subgraph core["Core"]
        direction LR
        session["Broadcast and viewer sessions"]:::internal
        tree["Tree coordinator"]:::internal
        proto["Protocol, geo and location rules"]:::internal
        nostr["Nostr client"]:::internal
    end
    map --> nostr
    watch --> session
    cast --> session
    session --> tree
    session --> proto
    session --> nostr
    classDef internal fill:#1168bd,color:#fff;
```

| Module | Path | What it does |
| --- | --- | --- |
| Tree coordinator | `app/src/core/tree.ts` | Chooses a parent for each viewer and repairs the tree when viewers leave |
| Protocol | `app/src/core/protocol.ts` | Builds and validates announcements and signaling messages |
| Geo | `app/src/core/geo.ts` | Encodes geohashes and snaps positions to cell centres |
| Location | `app/src/core/location.ts` | Reads the device position and rejects imprecise fixes |
| Nostr client | `app/src/core/nostr.ts` | Publishes and subscribes on several relays, and encrypts signaling |
| Child server | `app/src/core/relay.ts` | Sends media to children, used by the broadcaster and by relaying viewers |
| Sessions | `app/src/core/broadcaster.ts`, `app/src/core/viewer.ts` | Run one broadcast or one viewing |

## How broadcasts are found

Every app reads the same Nostr relays, so a broadcast started on an iPhone appears on the web map and in the Android app within seconds. The broadcaster publishes a NIP-53 live event (Nostr kind 30311). It republishes every 60 seconds, and when the viewer count changes, at most every 15 seconds. A map hides a broadcast that has been silent for 3 minutes.

| Tag | Example | Purpose |
| --- | --- | --- |
| `d` | `0c9a65bd093a5ada` | Random broadcast ID |
| `title` | `March for housing #lisboa` | Title shown on the map |
| `status` | `live` or `ended` | Lets viewers leave when the broadcast ends |
| `t` | `beaminnow`, `lisboa` | App tag for discovery, plus up to five hashtags from the title |
| `g` | `eycs0p8`, `eycs0p`, ... | Geohash of the area, plus shorter prefixes for area queries |
| `starts` | `1793097854` | Start time in Unix seconds |
| `bin` | `1`, `protected` or `open`, `general`/`protest`/`event`/`outdoors` | Protocol version, protection flag and broadcast type. The type picks the reaction icon; a missing or unknown type means `general` |
| `current_participants` | `12` | Viewer count |
| `reactions` | `340` | Reactions (kind 25051) counted by the broadcaster so far, so late viewers see the total |
| `alt` | `BIN live broadcast: ...` | Text for Nostr clients that do not know kind 30311 (NIP-31) |

The event has no `streaming` URL on purpose. Other Nostr clients would try to play it as HLS and fail.

## Location

The broadcast's place on the map comes from the phone's location services only. An IP-based location follows the VPN exit and can put a protest in the wrong country, so the app never uses one.

1. Native apps use the platform location APIs. Lite WebView apps and browsers use the Geolocation API with `enableHighAccuracy`. The wrapper grants the WebView permission after the system prompt.
2. The app rejects a fix with an accuracy radius above 500 m, because that is usually a network guess. The user sees why and can go live without the map.
3. The app snaps the fix to the centre of a geohash cell. The broadcaster chooses the size: ±20 m, ±75 m (default), ±600 m or ±2.4 km.
4. While live, the app follows the position and republishes when the cell changes, at most every 20 seconds. A march moves on the map.

## How video reaches viewers

The broadcaster's browser runs the tree coordinator, because it is the one peer that is always present. Viewers report their state every 10 seconds, so the coordinator can repair the tree.

```mermaid
flowchart TB
    b(["Broadcaster phone: 2 children"]):::person
    v1["Viewer 1: desktop relays to 3"]:::internal
    v2["Viewer 2: desktop relays to 3"]:::internal
    v3["Viewer 3: mobile data, relays to none"]:::internal
    v4["Viewer 4"]:::internal
    v5["Viewer 5"]:::internal
    v6["Viewer 6"]:::internal
    b --> v1
    b --> v2
    v1 --> v3
    v1 --> v4
    v2 --> v5
    v2 --> v6
    classDef person fill:#08427b,color:#fff;
    classDef internal fill:#1168bd,color:#fff;
```

The coordinator chooses a parent for a new viewer with these rules, in order:

1. Skip nodes that are full, still connecting, or at the maximum depth (6).
2. Prefer the shallowest node, so delay stays low.
3. Among equals, prefer the node with the most free slots, then the oldest node.
4. When a viewer is re-parented, skip its own subtree, so no loop forms.

### Joining

All signaling messages are Nostr ephemeral events (kind 25050), encrypted with NIP-44. Relays see only the recipient key.

```mermaid
sequenceDiagram
    participant V as New viewer
    participant R as Nostr relays
    participant B as Broadcaster
    participant P as Chosen parent
    V->>R: join with upload capacity
    R->>B: join
    B->>R: assign with parent and depth
    R->>V: assign
    B->>R: adopt with the new viewer key
    R->>P: adopt
    P->>R: offer with all ICE candidates
    R->>V: offer
    V->>R: answer
    R->>P: answer
    P-->>V: WebRTC video and audio
```

Offers carry all ICE candidates at once, so a join needs four relay messages instead of dozens. If the parent is the broadcaster, the broadcaster sends the offer itself.

### Repairing the tree

```mermaid
sequenceDiagram
    participant C as Child viewer
    participant R as Nostr relays
    participant B as Broadcaster
    participant N as New parent
    Note over C: No new video bytes for about 6 seconds
    C->>R: orphan with the lost parent key
    R->>B: orphan
    B->>R: assign with the new parent
    R->>C: assign
    B->>R: adopt
    R->>N: adopt
    N->>R: offer
    R->>C: offer
    C->>R: answer
    R->>N: answer
    N-->>C: WebRTC video and audio
```

A re-parented viewer swaps its incoming tracks with `replaceTrack`, so its own children keep their connections and only see a short freeze.

## Safety and privacy

| Threat | Protection |
| --- | --- |
| Viewers learn the broadcaster's IP address | Protected mode forces the broadcaster's connections through TURN (`iceTransportPolicy: relay`). It is on by default whenever the site has TURN. If it is off, the app asks before going live. |
| Broadcasts linked to one person over time | Each broadcast uses a new key. Chat from viewers uses a second throwaway key, separate from their tree key. |
| Exact position exposed | The app publishes the centre of a geohash cell, never the raw fix. |
| Phone seized after the event | End and erase removes keys and settings from the phone. BIN never records video. |
| Relays read signaling | Signaling is NIP-44 encrypted. Relays see only who talks to whom. |
| Content a site does not want to show | Each site serves its own `blocklist.json`. Viewers can hide a broadcaster on their device. Reports use NIP-56 (kind 1984). |

## Scaling

| Quantity | Value |
| --- | --- |
| Broadcaster upload, normal quality | 2 children at 0.9 Mbit/s, about 2 Mbit/s |
| Broadcaster upload, low bandwidth | 2 children at 0.3 Mbit/s, about 0.7 Mbit/s |
| Delay per hop | About 0.2 to 0.5 seconds, because each relay decodes and re-encodes |
| Theoretical audience at depth 6 | 728 viewers, if every relay is a desktop with 3 free slots |
| Practical audience | Tens to about 100, because many viewers are on mobile data and relay to nobody |
| Nostr traffic per viewer | One report every 10 seconds, plus chat |

The [scaling plan](05-scaling-plan.md) describes how BIN grows to 1,000 broadcasts and 1 million viewers.

## Failure modes

| Failure | What the user sees | Recovery |
| --- | --- | --- |
| A relaying viewer leaves | Children freeze for a few seconds | Children send `orphan` and get a new parent |
| The broadcaster loses network briefly | All viewers freeze | Viewers keep waiting while the announcement stays fresh |
| The broadcaster disappears | Viewers wait, then see "ended" | The map hides the broadcast after 3 minutes without an update |
| The tree is full | "Lots of viewers right now" | The viewer retries every 15 seconds |
| All relays unreachable | "Offline" chip in the header | The app retries. Users can add relays with `?relays=` |
| No TURN configured | Protected mode is unavailable, and the app says so | The site operator adds `turnCredentialsUrl` or the optional server |

## Optional server

`server/bin-server.sh` installs a Nostr relay, coturn and Caddy on one small Linux VM with Docker. It is optional: the app treats this relay like any public relay, so the network keeps working if the server goes away. See `server/README.md`.
