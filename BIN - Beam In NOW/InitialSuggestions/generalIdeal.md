
Technical & Product Specification: BIN (Beam In Now)

Domain: bin.pt
Core Objective: Build a decentralized, zero-video-server live-streaming network inspired by Periscope. Users can broadcast from mobile devices and view streams instantly via web browsers without downloading an app.
Strict Cost & Architecture Constraint: $0 infrastructure costs. Zero video processing, transcoding, or storage on the server. The network must operate almost entirely client-side (peer-to-peer) using standard WebRTC and decentralized protocols. The backend server must function exclusively as a minimalist signaling matchmaker and discovery registry.

1. Product & Architecture Overview

                      [ CENTRAL SIGNALING ENGINE (Node.js/WS) ]
                                   (Public Registry)
                                          │
                  ┌───────────────────────┴───────────────────────┐
                  ▼ (Signaling Data)                              ▼ (Signaling Data)
         [ Broadcaster (H5/App) ]                                [ Viewer 1 (Browser) ]
                  │                                                       ▲
                  │ (P2P Mesh - Chunk 1)                                  │ (P2P Mesh - Chunk 1)
                  └───────────────────► [ Viewer 2 (Browser) ] ◄──────────┘
• The Workflow:
	1. A broadcaster begins a stream. The client slice-encodes the camera feed into small Web-compatible chunks (using HLS/Fragmented MP4).
	2. The broadcaster coordinates with the central signaling node to announce the stream.
	3. Viewers join the room via the web (bin.pt/live?id=xxx). Instead of pulling video from a server, they construct a WebRTC mesh data tree.
	4. Viewers download video chunks from the broadcaster and instantly relay those chunks to newer peers downstream.

2. Technology Stack Selection (100% Free & Open-Source)

To ensure zero software licensing costs and maximize browser compatibility without compiling heavy native mobile code initially, the system is designed using a unified web ecosystem (Progressive Web App + Node.js):
• P2P Video Mesh Engine: p2p-media-loader (or WebTorrent). It chunks the live stream on the client side and orchestrates a WebRTC DataChannel swarm.
• Signaling & Matchmaking Server: PeerJS-Server or a lightweight Node.js + ws (WebSockets) wrapper. It only exchanges connection metadata (SDP/ICE candidates) and acts as the live coordinate directory.
• Video Playback: Hls.js or Video.js running natively on the web application side.
• NAT/Firewall Traversal: Coturn (Self-hosted on your minimal Linux VM) or the Metered Open Relay API free tier (20 GB/month of TURN fallback data for strict cellular network firewalls).

3. Step-by-Step Functional Implementation Prompts for the AI

Copy the sub-prompts below into your builder LLM to write the code blocks sequentially.

Prompt Step 1: The Signaling Backend (server.js)

"Write a minimalist Node.js signaling server using the ws library. The server must handle three tasks:
1. Maintain an in-memory array of active live streams containing a stream ID, coordinate location (latitude/longitude), and a title.
2. Allow a broadcaster to register a stream and periodically send heartbeats.
3. Provide an endpoint or WebSocket event for viewers to request active streams nearby and trade WebRTC signaling tokens (SDP and ICE candidates) to form a peer connection tree.
The server must not ingest or process any video bytes."

Prompt Step 2: The Broadcaster Interface (broadcast.html)

"Create a web-based or PWA-compatible broadcasting view. It must capture the device's camera stream using navigator.mediaDevices.getUserMedia. Use standard web video tools (or integration with an open-source media segmenter like p2p-media-loader / MediaRecorder) to chunk the live recording into 2-second segments. Secure the client's current geolocation via the browser Geolocation API and send a registration packet to the signaling server. Open an active WebRTC DataChannel listening loop to allow the first wave of viewers to connect directly to the device to pull video chunks."

Prompt Step 3: The Discovery Map and Viewer Mesh (index.html & watch.html)

"Build the main landing page for bin.pt.
1. Include an interactive map (using Leaflet.js, which is open-source and free) that polls the signaling server for active stream coordinates and plots them as pulsing dots.
2. When a dot is clicked, redirect the user to a viewer player using Hls.js integrated with p2p-media-loader. The player configuration must connect to the signaling server, identify other peers watching the same stream ID, and download/upload the stream chunks peer-to-peer over WebRTC instead of using an infrastructure CDN."

4. Engineering Edge Cases & Solutions for the Builder AI

When coding this application, ensure the generation architecture addresses these three core P2P liabilities:
• Asymmetrical WebRTC Mesh Tree: Mobile upload channels drop rapidly. Instruct the builder AI to configure the p2p-media-loader tracking algorithm to cap maximum outbound connections per peer node to 3 viewers. If a fourth viewer attempts to connect, the signaling server must gracefully cascade them down as a child node under an existing viewer.
• Churn Mitigation (The "Breathing" Tree): If a middle-tier viewer closes their web browser, all viewers downstream will freeze. The viewer client script must execute an immediate fallback event loop: if a chunk fails to arrive within 1.5 seconds from a peer node, the player must immediately bypass the broken peer, contact the signaling server to obtain a fresh connection, and re-anchor the stream tree.
• Strict Symmetric NAT Traversal: Include fallback configuration arrays for STUN/TURN servers in the WebRTC RTCConfiguration initialization inside the client-side files. Utilize the free stun:://google.com for public IP mapping and a free tier fallback service to guarantee connections across protective cellular carrier loops.