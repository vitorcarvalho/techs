# BIN design system

BIN looks calm and light, with one loud colour reserved for "live". Every colour, size and duration lives in `app/src/design/tokens.css`, and every component lives in `app/src/style.css`. Change a token, and the whole app follows.

## Principles

1. Live is red, and only live is red. Signal red marks the live state and the primary action, so the eye finds both at once.
2. The camera is the interface. The broadcast screen shows the camera edge to edge, with controls floating on dark glass.
3. One tap to go live. The broadcast screen opens with the camera on. A title is optional, and options sit in a sheet.
4. Readable in the street. Text is large, touch targets are at least 44 px, and contrast meets WCAG AA.
5. Fast on weak networks. The app uses system fonts and inline SVG icons, so there is no font or icon download.

## Logo

![BIN logo](../app/public/logo.svg)

The mark is a signal-red rounded square with a white dot and two pairs of arcs, the shape of a broadcast. The wordmark is a lowercase "bin" with a red dot over the "i", which echoes the mark.

| File | Use |
| --- | --- |
| `app/public/icon.svg` | Favicon and app icon source |
| `app/public/logo.svg` | Logo on light backgrounds |
| `app/public/logo-on-dark.svg` | Logo on dark backgrounds |
| `app/public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` | Install icons |
| `app/public/og-image.png` | Link preview for social networks and chat apps, 1200 by 630 |

Keep clear space around the logo equal to the height of the dot in the mark. Do not recolour the mark, except to place it in white on signal red.

## Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bin-signal` | `#f43f5e` | `#f43f5e` | Live state, primary buttons, map markers |
| `--bin-signal-strong` | `#e11d48` | `#fb7185` | Red text and links (4.7:1 on white) |
| `--bin-signal-soft` | `#ffe4e8` | `#4c0519` | Tinted backgrounds |
| `--bin-bg` | `#f8fafc` | `#0b1120` | Page background |
| `--bin-surface` | `#ffffff` | `#111827` | Cards, panels, sheets |
| `--bin-text` | `#0f172a` | `#f1f5f9` | Main text |
| `--bin-text-2` | `#475569` | `#cbd5e1` | Secondary text |
| `--bin-ok` | `#16a34a` | `#4ade80` | Connected relays |
| `--bin-warn` | `#b45309` | `#fbbf24` | Partial connection |
| `--bin-scrim` | slate at 55% | same | Glass behind controls on video |

The light theme is the default. The dark theme follows the operating system setting. Controls on video always use the scrim, because video can be any colour.

## Type

The app uses the system font stack: San Francisco on Apple devices, Roboto on Android, Segoe UI on Windows.

| Token | Size | Use |
| --- | --- | --- |
| `--bin-text-xs` | 12 px | Chat names |
| `--bin-text-sm` | 14 px | Meta lines, hints |
| `--bin-text-md` | 16 px | Body, inputs |
| `--bin-text-lg` | 20 px | Panel and sheet titles |
| `--bin-text-xl` | 24 px | Broadcast title on the watch page |
| `--bin-text-3xl` | 32 to 48 px | Home page headline |

## Space, shape and motion

- Spacing follows a 4 px grid, from `--bin-space-1` (4 px) to `--bin-space-7` (48 px).
- Radii are 8, 12 and 20 px, plus a full radius for pills.
- Motion lasts 120, 200 or 320 ms with one easing curve. If the user asks for reduced motion, durations drop to zero and floating reactions stop.

## Components

| Component | Class | Notes |
| --- | --- | --- |
| Button | `.btn`, `.btn-primary`, `.btn-ghost`, `.btn-danger`, `.btn-media`, `.btn-icon`, `.btn-lg`, `.btn-block` | `.btn-media` is glass for use on video |
| Go live button | `.go-live-btn` | 80 px red circle with a white ring |
| Chip | `.chip`, `.chip.ok`, `.chip.warn`, `.chip.bad`, `.chip.media` | Status and toggles in the camera header |
| Live pill | `.live-pill` | Red pill with a blinking dot |
| Input | `.input`, `.input.media` | 16 px text, so iOS does not zoom on focus |
| Switch | `.switch` | Checkbox styled as a toggle, with a title and a hint |
| Segmented control | `.segmented` | Radio group, used for location precision |
| Card | `.card` | Surface with border and light shadow |
| Sheet | `.sheet` | Bottom sheet on phones, centred dialog on wide screens |
| Toast | `.toast` | Short status message at the bottom |
| Map marker | `.live-marker` | Red dot with a white ring and a pulse |

## Screens

| Screen | Layout |
| --- | --- |
| Home | Header with logo and Go live on phones. Computers hide Go live and watch only. Map on the left and live list on the right. On phones, the list becomes a bottom panel and Go live floats over the map. Below the app, the About and Questions sections give search engines real text. |
| Broadcast | Camera edge to edge. Location and protection chips at the top. Optional title, flip camera, Go live and options at the bottom. Go live first asks for the broadcast type (General, Protest, Event, Outdoors), which sets the reaction icon. While live: timer, viewer count, reaction count, chat overlay, floating reactions, share, flip and End. |
| Watch | Video with the live pill and viewer count. Title, area link and tags below. Reaction button (icon from the broadcast type, with the running total), Share, and Report or hide. Chat in a card beside the video, or below it on phones. |

## Icons

Icons are 24 px stroke drawings with round caps, the same stroke style as the logo arcs. They live in `app/src/ui.ts` and render inline, so they need no request.
