# Scaling plan: 1,000 broadcasts and 1 million viewers

BIN can reach 1,000 live broadcasts and 1 million viewers at the same time in three stages. Most of the load stays free, because viewers and volunteers carry the video. Only the largest streams need a paid or self-hosted piece, and the site operator turns that on per site.

## In plain words

Today one phone sends video to 2 or 3 viewers. Each of them passes it on to a few more. That chain works for about a hundred people per broadcast. Beyond that, three things break.

1. The chain gets too long. A video passed through 13 people is like a photocopy of a photocopy. It arrives late and blurry.
2. The phone gets too busy. Every viewer checks in with the phone every 10 seconds. With 1,000 viewers, the phone handles 100 messages a second on top of filming.
3. The message boards get too busy. Every map in the world hears about every broadcast in the world. With 1 million maps open, that is millions of deliveries a second.

The plan fixes each one.

- **Short chains, strong helpers.** Computers with fast upload, called helpers, pass the video to dozens of viewers each, instead of 3.
- **A calm phone.** The phone only talks to its 2 or 3 helpers. Helpers look after everyone below them.
- **Two lanes for video.** The fast lane is the live chain, with under 3 seconds of delay. Viewers beyond what the chain can hold join the big lane. There the video is cut into 2-second pieces that a CDN cache serves and viewers share with each other. The delay grows to about 4 to 8 seconds.
- **Maps that ask about the area in view.** A map in Lisbon asks only about Lisbon. A world view reads one small summary file instead of every broadcast.

## The target

| Quantity | Today | Target |
| --- | --- | --- |
| Live broadcasts at the same time | No hard limit, tested with a few | 1,000 |
| Viewers on one broadcast | Tens to about 100 in practice, 728 at most | 500,000 |
| Viewers in total | A few thousand | 1,000,000 |
| Messages the phone handles | 1 per viewer every 10 seconds | Constant, from 2 or 3 helpers |
| Delay for the first viewers | Under 3 seconds | Under 3 seconds |
| Delay in the big lane | Not available | 4 to 8 seconds |

Viewers rarely spread evenly. A few streams usually draw most of the audience, and most streams have tens of viewers. The plan covers both cases. The long tail stays on the free fast lane. The few viral streams use the big lane.

## Why the current design stops near 100 viewers

### The chain cannot grow forever

A tree with 3 children per node and 6 levels holds 3 + 9 + 27 + 81 + 243 + 729, minus the broadcaster's smaller first level. That gives the 728 maximum. In practice, many viewers are on mobile data and pass the video to nobody, so the real ceiling is near 100.

To hold 1 million viewers with 3 children per node, the tree needs about 13 levels. Each level adds 0.2 to 0.5 seconds and re-encodes the video. At 13 levels, delay reaches 3 to 6 seconds and the picture degrades at every step. Segments give the same delay with a clean picture, so the plan uses segments for large audiences.

### Enough people must pass the video on

For a chain to reach everyone, the free slots of all relaying viewers must add up to the audience. If each desktop viewer passes to 3 people, at least one viewer in three must be on a desktop. A protest audience is mostly phones on mobile data, so the chain runs out of slots. Helpers with 50 or more slots each fill that gap.

### The bandwidth is large, so someone must carry it

At normal quality, each viewer receives 0.9 Mbit/s. One million viewers receive 900 Gbit/s in total. That is about 405 TB of video per hour. A company media server that sends to every viewer would charge for all of it. As an example, at $0.05 per GB the bill is about $20,000 per hour. The plan keeps that traffic on viewers, helpers and CDN caches instead.

## The design at full scale

```mermaid
flowchart LR
    phone(["Broadcaster phone"]):::person
    subgraph fast["Fast lane: live chain"]
        direction TB
        helpers["Helpers: 2 or 3 strong peers"]:::internal
        tree["Viewer chain, at most 6 levels"]:::internal
    end
    subgraph big["Big lane: 2-second segments"]
        direction TB
        packager["Packager"]:::internal
        cdn["CDN cache and object storage"]:::external
        swarm["Viewers sharing segments"]:::internal
    end
    relays["Nostr relays"]:::external
    phone --> helpers
    helpers --> tree
    helpers --> packager
    packager --> cdn
    cdn --> swarm
    phone --> relays
    classDef person fill:#08427b,color:#fff;
    classDef internal fill:#1168bd,color:#fff;
    classDef external fill:#999999,color:#fff;
```

| Part | What it does, in plain words | Who runs it | Cost |
| --- | --- | --- | --- |
| Broadcaster phone | Films and sends video to 2 or 3 helpers | The person filming | Their mobile data, about 2.5 Mbit/s up |
| Helpers | Pass the video to many viewers, and look after their part of the chain | Volunteers on a computer, or the optional server | Their upload |
| Viewer chain | Viewers pass video to a few others, as today | Viewers | Their upload |
| Packager | Cuts the live video into 2-second files | The optional server or a strong volunteer | Small |
| CDN cache and object storage | Holds the newest files for a few minutes and serves copies | The site operator, opt-in | Low with a store that has no download fee |
| Viewers sharing segments | Viewers fetch pieces from each other before asking the CDN | Viewers | Their upload |
| Nostr relays | Carry announcements, joins and chat | Public relays and mirror operators | Free |

## Stage 1: many broadcasts (free)

Goal: 1,000 live broadcasts with about 100 viewers each, so 100,000 viewers in total.

| Change | In plain words |
| --- | --- |
| Maps subscribe by area, using the geohash prefixes already in each announcement | A map asks only about the area on screen |
| Viewers report to their parent over the WebRTC data channel, not over Nostr | Check-ins travel along the chain instead of crowding the message boards |
| Each parent adds up its subtree and reports one total upward | The phone receives 2 or 3 summaries, not one message per viewer |
| The viewer count in the announcement updates at most once a minute | Fewer repeated notices |
| Hearts become counters that travel up the chain | A thousand hearts arrive as one number |
| Chat gets slow mode above 500 viewers, with one message per person every 30 seconds | Chat stays readable and light |
| The default relay list grows, and each mirror can add its own relay | Load spreads across more boards |

Done when:

- A tree simulator with 100,000 nodes shows the phone handles a constant number of messages.
- A relay load test with 1,000 broadcasts and 100,000 map clients stays within public relay limits.
- A real test with 100 viewers on one stream shows no change in delay.

## Stage 2: big streams (free, with volunteers)

Goal: up to 10,000 viewers on one broadcast, with the fast lane only.

| Change | In plain words |
| --- | --- |
| A Help a stream page lets a volunteer offer upload, such as 50 slots on home fibre | People with fast internet lend it to a stream |
| The optional server gets a helper mode, with about 1,000 slots on a 1 Gbit/s server | A site operator can add a strong helper |
| The phone sends only to helpers when helpers exist | The phone's upload stays the same at any audience size |
| Each helper runs the tree for its own part of the chain | Helpers handle joins and repairs below them |
| Helpers publish entry points next to the announcement | New viewers ask a helper to join, never the phone |
| The phone sends two qualities, 540p and 270p | Phones on mobile data get the lighter picture |
| Protected mode uses the site's own TURN server when the free tier runs out | Hiding the broadcaster's IP keeps working |

```mermaid
sequenceDiagram
    participant V as New viewer
    participant R as Nostr relays
    participant H as Helper
    participant P as Parent in the helper's subtree
    V->>R: read announcement and entry points
    V->>R: join request to one helper
    R->>H: join request
    H->>R: assign parent
    R->>V: assign parent
    P-->>V: WebRTC video and audio
```

A helper with 50 slots, feeding desktop viewers that each pass to 3 more, reaches about 50 × (1 + 3 + 9) = 650 viewers in 3 levels. Fifteen such helpers reach about 10,000 viewers with at most 4 levels below the phone.

Done when:

- A cloud test with 10,000 headless viewers on one stream keeps delay under 3 seconds.
- The phone's upload stays under 2.5 Mbit/s.
- New viewers see video within 10 seconds.
- Removing a helper reconnects its viewers within 10 seconds.

## Stage 3: viral streams (low cost, opt-in per site)

Goal: 100,000 to 500,000 viewers on one broadcast, and 1 million in total.

| Change | In plain words |
| --- | --- |
| When the fast lane is full, new viewers join the big lane | Nobody sees "full". Late arrivals get a few seconds more delay |
| A packager joins the stream as a normal viewer and cuts it into 2-second segments | The video becomes small files that a cache can copy |
| Segments go to object storage behind a CDN cache, and expire within minutes | The cache serves the same file to everyone, and nothing stays for long |
| Big-lane viewers share segments with each other first | Most pieces come from other viewers, not the cache |
| A summary file of live broadcasts updates every minute on the same CDN | The world map reads one file instead of every announcement |
| Above 10,000 viewers, helpers pick a sample of chat and pass it down the chain | Everyone sees chat without every message reaching every viewer |
| The broadcaster chooses whether to allow big-audience mode | The person filming decides if a short-lived copy may exist |

```mermaid
flowchart LR
    phone(["Broadcaster phone"]):::person
    relays["Nostr relays"]:::external
    agg["Aggregator: Worker or optional server"]:::internal
    summary["Live summary file on a CDN"]:::external
    map(["Map user"]):::person
    phone --> relays
    agg --> relays
    agg --> summary
    map --> summary
    map --> relays
    classDef person fill:#08427b,color:#fff;
    classDef internal fill:#1168bd,color:#fff;
    classDef external fill:#999999,color:#fff;
```

The map loads the summary file first, then subscribes to its own area on the relays. If the summary file is blocked or missing, the map uses the relays alone, as today.

Done when:

- A staged event with 100,000 synthetic viewers on one stream plays without stalls.
- The CDN serves more than 99% of segment requests from cache.
- Viewers fetch more than half of the segments from each other.
- The cost per 1,000 viewer-hours is measured and published.

## What grows with what

| Cost | Grows with | At the target | Who pays |
| --- | --- | --- | --- |
| Announcements and joins | Broadcasts, and map users in each area | About 17 announcements a second for 1,000 broadcasts | Free public relays and mirror relays |
| Fast-lane video | Viewers in the fast lane | Carried by viewers and helpers | Free |
| Big-lane video | Viewers in the big lane | Mostly CDN cache hits and viewer sharing | Low, if the store has no download fee |
| Protected mode | Broadcasts only, not viewers | 1,000 protected broadcasts × 2 helpers × 0.9 Mbit/s ≈ 800 GB per hour | The free TURN tier, then the site's own TURN server |

Protected mode routes only the phone's first hop through TURN. Its cost depends on how many people are filming, not on how many watch. The Cloudflare free tier of 1,000 GB a month covers about an hour of 1,000 protected broadcasts. Beyond that, the site needs its own coturn server, such as the one `server/bin-server.sh` installs.

Object storage without a download fee keeps the big lane cheap. Cloudflare R2 is one example. Check the provider's current prices and terms for video before relying on it.

## Risks and safety

| Risk | In plain words | Response |
| --- | --- | --- |
| A helper drops or alters the video | A bad volunteer could break part of the stream | Viewers move to another parent after 6 silent seconds. Later, the phone signs frames so viewers can check them |
| The big lane creates a copy | For a few minutes, the segments exist in a store | Off unless the broadcaster allows it. Segments expire within minutes. The packager deletes old segments itself |
| The big lane has a single CDN | A government can block one CDN | The fast lane keeps working. Each mirror can run its own packager and store |
| Helpers see viewers' IP addresses | A helper knows who connects to it | Viewers can turn on Hide my IP, as today |
| The summary file becomes a point of control | One operator could hide broadcasts from the world map | The map always checks the relays for its own area as well |

## What this plan does not solve

- A full internet shutdown stops BIN, as it stops any online service.
- A stream with no helpers and no big lane stays near 100 viewers.
- One viewer on a weak connection still sees a lighter picture or stalls.

## Glossary

| Term | Meaning |
| --- | --- |
| Helper | A computer with fast upload that passes one stream to many viewers |
| Fast lane | The live chain of viewers, with under 3 seconds of delay |
| Big lane | Video cut into 2-second files, served by a cache and shared by viewers |
| Packager | The program that cuts the live video into 2-second files |
| Segment | One of those 2-second files |
| CDN | A content delivery network: many servers that keep copies of files near viewers |
| Simulcast | Sending the same video in two qualities at once |
| SFU | A selective forwarding unit: a media server that copies video to many viewers |
| TURN | A relay server that hides the broadcaster's IP address from viewers |
