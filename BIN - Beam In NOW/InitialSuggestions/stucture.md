
📁 Project Directory Structure

Create this file and folder structure on your local server or machine:
text
bin-pt-streaming/
├── server.js            # Node.js Lightweight Signaling & Map Registry Server
├── package.json         # Project Manifest & 100% Free Dependencies
└── public/              # Client-Side Application Files (Served statically)
    ├── index.html       # The Interactive Discovery World Map Landing Page
    ├── broadcast.html   # The Mobile Camera Broadcaster Web App
    └── watch.html       # The Web Video Peer Mesh Player
Use code with caution.

📦 The Production package.json

Save the code block below inside a file named package.json in your root directory.
json
{
  "name": "bin-pt-streaming",
  "version": "1.0.0",
  "description": "BIN (Beam In Now) - A 100% Serverless-First P2P Live Streaming App Engine",
  "main": "server.js",
  "scripts": {
    "start": "node server.js"
  },
  "keywords": [
    "p2p",
    "webrtc",
    "live-streaming",
    "decentralized",
    "periscope-alternative"
  ],
  "author": "",
  "license": "MIT",
  "dependencies": {
    "express": "^4.19.2",
    "ws": "^8.16.0"
  },
  "devDependencies": {
    "peer": "^1.0.2"
  }
}
Use code with caution.

🛠️ Strategic Setup Notes for Your Builder LLM

When you hand this setup to the next LLM, highlight these architectural facts about this configuration:
• Express for Static Serving Only: The express dependency is included strictly to serve the HTML pages (index.html, broadcast.html, watch.html) statically over standard HTTP ports without needing complex web routing.
• Zero Core Video Transcoding Utilities: Notice that heavy backend media utilities like fluent-ffmpeg or video relay systems like Node-Media-Server are intentionally omitted. This enforces your exact constraint: the server remains completely isolated from video byte processing.
• Client-Side Inclusions: The next LLM should inject frontend libraries (like Leaflet.js for the map, Hls.js for playback, and the WebRTC P2P mesh logic) directly into the public/ files via public, free-to-use content delivery networks (CDNs). This keeps your server footprint incredibly small.
