# Build, run and test BIN

This guide takes you from the source code to BIN running in a browser, on an Android phone and on an iPhone. All commands run in `misc/BIN - Beam In NOW/app`. Phones only allow the camera and location on HTTPS or inside an app, so every phone test below uses one of those.

## What you need

| Target | Tools |
| --- | --- |
| Web | Node.js 22 or later |
| Android | macOS or Linux, a phone with USB debugging on. `native/setup.sh android` downloads the JDK and Android SDK |
| iOS | A Mac with Xcode installed (never opened to build), an iPhone, a free Apple ID. Linux can only install an `.ipa` built on a Mac |

Mobile apps live in `native/`, not inside `app/`. See [native/README.md](../native/README.md).

```bash
cd "misc/BIN - Beam In NOW/app"
npm install
```

## Run the web version

You do not run a BIN server. `npm run dev` loads one HTTPS site on this computer and on your Wi-Fi.

1. Start Vite:

   ```bash
   npm run dev
   ```

2. On the computer, open `https://localhost:5173`. Accept the certificate warning. The map lists live BIN broadcasts. Go live is hidden on a desktop browser.
3. Tap a broadcast to watch it. Watching needs no camera, no location and no account.

See [the README walkthrough](../README.md#try-it-from-moment-zero) for a computer plus two phones, from an empty map to two live streams.

To test the production build, run `npm run build`, then `npm run preview`, and open the HTTPS address it prints. The `dist/` folder is the whole website.

## Test on phones over your Wi-Fi

1. Leave `npm run dev` running. Note the `Network` address, such as `https://192.168.1.20:5173`.
2. On each phone, open that address. Accept the certificate warning. On iPhone Safari, tap Show Details, then Visit This Website.
3. On one phone, tap Go live and allow camera, microphone and location.
4. On the other phone and on the computer, open the map and tap the new dot.

The phones use the default public relays, so they find each other through the internet even on the same Wi-Fi. Video can take up to 30 seconds to start. Tap Refresh on the connecting screen to try again. After 30 seconds the watch page stops and asks you to refresh.

## Test on one computer with a local relay

Use this when you want to test without public relays.

Browsers block a plain `ws://` relay from an HTTPS page, so this path uses HTTP Vite, not `npm run dev`.

```bash
npm run dev:relay                         # terminal 1: Nostr relay on ws://localhost:7777
npx vite --port 5173 --strictPort         # terminal 2: HTTP, localhost only
```

Open `http://localhost:5173/?relays=ws://localhost:7777` in several browser windows. The `relays` parameter lasts for the tab. Add `&bcap=1` to the broadcast page to force the second viewer through the first. Add `&broadcast=1` if you go live from a desktop browser. Add `?camera=back` or `?camera=front` to choose the starting camera. Without it, phones start with the back camera.

## Automated tests

```bash
npm test               # unit tests: tree, protocol, geohash, location
npm run test:e2e       # browser test: one broadcaster, two viewers, two-hop relay
```

The browser test uses the Chrome already installed on the computer, with a fake camera and a fixed GPS position. It starts the local relay and the development server by itself.

## Deploy the website

Any static host works, because `dist/` contains only files. For `https://bin.pt/` or a subfolder such as `https://bin.pt/bin/`, copy the contents of `dist/` as described in the [project README](../README.md#put-bin-on-binpt).

| Host | Steps | Notes |
| --- | --- | --- |
| Cloudflare Pages | Create a Pages project from the repository. Set the root directory to `misc/BIN - Beam In NOW/app`, the build command to `npm run build`, and the output to `dist`. | Reads `public/_headers` for security and cache headers. Recommended. |
| Netlify | Same settings as Cloudflare Pages, or drag `dist/` onto the Netlify dashboard. | Reads `public/_headers`. |
| GitHub Pages | Publish `dist/` with a Pages workflow. | Ignores `_headers`, so the security headers are missing. |

The app needs no setting to run at a root or in a subfolder. Share links come from the page's own address. To pin share links to one address, for example on a mirror, set `"publicUrl"` in `public/config.json`.

If your domain is not `bin.pt`, replace it in `index.html`, `watch.html`, `public/robots.txt`, `public/sitemap.xml` and `public/llms.txt`. These hold the search and link-preview addresses, which must be absolute.

### Turn on protected mode

Protected mode needs TURN. Choose one option and put it in `public/config.json`:

- Cloudflare TURN, free up to 1,000 GB a month: deploy `server/turn-worker/worker.js` and set `turnCredentialsUrl` to the Worker URL.
- Your own server: run `server/bin-server.sh` and paste the `iceServers` lines it prints.
- Metered, free up to 20 GB a month: create an app on Metered and set `turnCredentialsUrl` to its credentials URL with your API key.

## Build the Android and iOS apps

There are four apps. Capacitor is not used. Full steps are in [native/README.md](../native/README.md).

No IDE is needed. From `native/`:

```bash
./setup.sh android        # once: JDK, Android SDK and Gradle into ~/.bin-toolchain
./deploy.sh android-lite  # build, install on the USB phone, open
./setup.sh ios            # once, macOS: checks Xcode, installs its system components
./deploy.sh ios-lite      # build, install on the USB iPhone, open
```

Targets are `android-lite`, `android-app`, `ios-lite` and `ios-app`. `./build.sh <target> release` makes the store files. On an Android phone, tap Build number seven times and turn on USB debugging. On iPhone, link your Apple ID once in Xcode > Settings > Accounts, turn on Developer Mode, and trust the developer under VPN & Device Management.

After web changes: `npm run build`, then `native/deploy.sh` copies the new site into the Lite apps. Before a store upload, run `native/validate-stores.sh`. With `--build` it also compiles all four apps and runs the native tests: BinCore (Swift) and the Android unit tests both check NIP-44 against the official vectors in `native/test-vectors/` and the event id against `JSON.stringify`, so the apps and the website can read each other's messages.

Apps signed with a free Apple ID stop opening after 7 days. Run `native/deploy.sh` again to renew them. A paid Apple Developer account removes this limit and adds TestFlight.

## See the platforms work together

1. Start a broadcast on the iPhone app with the title `Test #hike`.
2. On the Android app, the dot appears on the map and the broadcast appears in the list within a few seconds.
3. Open the same broadcast in a desktop browser at the deployed site or at `https://localhost:5173`.
4. Send a chat message from the browser. It appears on the iPhone and on the Android phone.
5. End the broadcast on the iPhone. Both viewers see that it ended.

All three use the same Nostr relays, so it does not matter which platform starts the broadcast.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Camera unavailable" on a phone browser | The page is not on HTTPS | Use `npm run dev` and the HTTPS Network address, or a deployed site |
| No Go live button on the computer | Broadcasting is for phones | Open the Network address on a phone |
| "Location too rough" | The phone gave a network-based fix | Turn on precise location or GPS, and move near a window |
| Viewers stay on "Connecting to a peer" | A strict NAT blocks direct connections | Configure TURN |
| Header chip shows "Offline" | No Nostr relay is reachable | Check the network, or add relays with `?relays=` |
| iOS Lite shows a blank screen | The web build was not copied into the app | Run `npm run build` then `native/sync-web.sh` |
| The map is empty on the deployed site | The host sends no referrer, so OpenStreetMap blocks tiles | Keep `Referrer-Policy: strict-origin-when-cross-origin` from `_headers` |
