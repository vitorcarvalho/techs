# BIN · Beam In Now

BIN lets anyone broadcast live video from a phone and anyone in the world watch it, found on a map. Video travels peer to peer between viewers. Discovery runs on public Nostr relays, so no company sits in the middle.

![BIN logo](app/public/logo.svg)

## You do not need a BIN server

Open the project and serve the files in `app/` with Node.js. Public Nostr relays on the internet already carry discovery, signaling, and chat. You do not install or run the Linux server in `server/` for this test. That server is only for later, if you want your own relay or TURN.

You need Node.js 22 or later on the computer. Run these once:

```bash
cd "misc/BIN - Beam In NOW/app"
npm install
```

Keep the terminal in `app/` for the commands below.

## One site for the computer and the phones

`npm run dev` is the only command you need. It serves the same HTTPS site on this computer and on your Wi-Fi. Phones need HTTPS for the camera and GPS, so the local site uses a self-signed certificate.

```bash
npm run dev
```

Vite prints two HTTPS addresses. They are the same app.

| Open this | On |
| --- | --- |
| `https://localhost:5173` | The computer, as User A watching |
| The `Network` address, such as `https://192.168.1.20:5173` | Phones on the same Wi-Fi, to go live or watch |

The first visit shows a certificate warning. On the computer, choose Advanced and continue. On iPhone Safari, tap Show Details, then Visit This Website.

Computers only watch. The page hides Go live on a desktop browser. Phones and the Android and iOS apps show Go live. Leave the terminal running while you test.

## There is no database of live broadcasts

BIN does not store streams on a server. The live phone publishes a short notice to public Nostr relays. Those relays are shared message boards on the internet. Every map reads the boards and draws a dot for each notice that still says live. The phone repeats the notice every 60 seconds. If a map hears nothing for 3 minutes, it hides that broadcast. When the phone taps End, it publishes `ended`, and viewers leave. The video never goes to the relays. It travels peer to peer over WebRTC, from the phone to viewers, then from viewer to viewer.

## Try it from moment zero

You need one computer and two phones on the same Wi-Fi. User A uses the computer browser. Users B and C each use a phone browser. Native apps are not required.

1. User A, on the computer: run `npm run dev`. Open `https://localhost:5173`. The map lists live broadcasts. There is no Go live button. No camera, location, or account is needed.
2. User B, on their phone: open the Network HTTPS address. Accept the certificate. Tap Go live. Allow camera, microphone, and location. Type a title if you want. Tap the red Go live button.
3. User A: wait for B's broadcast in the list or as a red dot. Tap it. Video can buffer. Wait up to 30 seconds. Tap Refresh on the connecting screen at any time. After 30 seconds the app stops and asks you to refresh.
4. User A: tap the back arrow to return to the map. User B stays live.
5. User C, on the second phone: open the same Network address and go live, as in step 2.
6. User A: the map should show B and C. Tap C's broadcast. Wait and refresh as in step 3.
7. User C: tap End, then End broadcast.
8. User A: the watch page says the broadcast has ended.

If the map stays empty for more than about a minute, look at the header chip. If it says Offline, the relays are unreachable. Confirm `npm run dev` is still running. Confirm the phones use the same Wi-Fi as the computer.

## Put BIN on bin.pt

Yes. You only copy static files. The site does not run Node, a database, or a BIN process. Live broadcasts still come from public Nostr relays, as above.

Use HTTPS. Phones refuse the camera and GPS on `http://`. Open the `https://` address even if HTTP also answers.

The same files work at the site root `https://bin.pt/` or in any subfolder such as `https://bin.pt/bin/`. Every path inside the site is relative, and share links follow the address the page was opened from. You do not rebuild to move between folders.

### Build the files

```bash
cd "misc/BIN - Beam In NOW/app"
npm install
npm run build
```

This writes `app/dist/`. Upload every file and folder inside `dist/`. Do not upload a nested folder named `dist`.

### Main site: `https://bin.pt/`

Copy the contents of `app/dist/` into the site root. Open `https://bin.pt/`. Share links use `https://bin.pt/watch.html`.

Only the root gets everything:

- Search engines read `robots.txt` only at the root.
- The link previews and the sitemap name `https://bin.pt/`.
- `_headers` paths start at the root.

### Test copy: `https://bin.pt/bin/`

Copy the same files into the folder that serves `https://bin.pt/bin/`. The app works there unchanged, and share links use `https://bin.pt/bin/watch.html`. In this folder, search engines ignore `robots.txt`, and link previews still name `https://bin.pt/`. Both are harmless for testing.

To move from the test copy to the root, copy the files to the root. You can then delete `/bin/` or keep it as a mirror.

### What you upload

Copy the whole of `dist/`. Do not pick files by hand. After a build it contains:

| In `dist/` | Role |
| --- | --- |
| `index.html` | Map |
| `watch.html` | Player |
| `broadcast.html` | Go live |
| `assets/` | JavaScript and CSS |
| `config.json` | Relays and network settings |
| `blocklist.json` | Hidden broadcasters |
| `sw.js` | Offline shell |
| `manifest.webmanifest`, icons, `logo.svg` | Install and branding |
| `robots.txt`, `sitemap.xml`, `llms.txt` | Crawlers |

`_headers` is only read by Cloudflare Pages and Netlify. A plain Apache or nginx host can ignore it. The app still runs.

You do not upload `app/src/`, `docs/`, `server/`, or `node_modules`.

## Start here

| Read | For |
| --- | --- |
| [Presentation](presentation/BIN-presentation.html) | The project in 15 slides, with screenshots. Use the arrow keys. A [PDF copy](presentation/BIN-presentation.pdf) is next to it |
| [Demo video](presentation/BIN-demo.mp4) | Web, iPhone and Android finding and watching broadcasts together |
| [Analysis](docs/01-analysis.md) | Goals, lessons from Periscope, and the challenge to the initial ideas |
| [Architecture](docs/02-architecture.md) | Diagrams, protocol, relay tree, safety and scaling |
| [Roadmap](docs/03-roadmap.md) | What comes next |
| [Scaling plan](docs/05-scaling-plan.md) | How BIN grows to 1,000 broadcasts and 1 million viewers, in plain words |
| [Decisions](docs/decisions.md) | Architecture decision records |
| [Build and test](docs/04-build-and-test.md) | Production build, deploy |
| [Native apps](native/README.md) | BIN Lite and BIN for iOS and Android, plus the store validator |
| [Design system](design/README.md) | Logo, colours, type and components |
| [Optional server](server/README.md) | One-command Linux server for a relay and TURN |

## Folder layout

| Path | Contents |
| --- | --- |
| `app/` | The web app and tests |
| `native/` | iOS and Android apps (Lite WebView and fully native) |
| `server/` | Optional Linux server script and a TURN credentials Worker |
| `docs/` | Analysis, architecture, roadmap, decisions, build guide |
| `design/` | Design system |
| `presentation/` | Slides and demo video |
| `InitialSuggestions/` | The first ideas, kept as written |
