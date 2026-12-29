# BIN optional server

BIN runs without a server of your own. The app uses public Nostr relays and an external TURN service. Use this folder only if you want a relay and TURN server that you control.

## What it runs

| Service | Image | Purpose | Memory cap |
| --- | --- | --- | --- |
| `relay` | `scsibug/nostr-rs-relay` | Nostr relay for signaling and discovery | 256 MB |
| `caddy` | `caddy:2-alpine` | TLS (`wss://`) with automatic certificates | 128 MB |
| `turn` | `coturn/coturn` | TURN relay for protected mode | 128 MB |

A 1 vCPU, 1 GB Linux VM is enough. TURN cost is bandwidth: one protected broadcast to two viewers at 900 kbit/s uses about 0.8 GB per hour.

## Install

Requirements: a Linux server with a public IP. The script installs Docker if it is missing.

```bash
scp server/bin-server.sh you@server:
ssh you@server
sudo bash bin-server.sh --yes
```

`--yes` accepts every default. Without it, the script asks for each value and shows the default in brackets.

| Value | Default |
| --- | --- |
| Domain | `<public-ip-with-dashes>.sslip.io`, which works without a DNS record |
| Certificate email | empty |
| TURN user | `bin` |
| TURN password | random, saved in `/opt/bin-server/.env` |
| TURN ports | `3478` UDP and TCP, `49160-49200` UDP |
| TURN limits | 40 sessions, 1.5 Mbit/s each |

At the end, the script prints the `relays` and `iceServers` lines for the app's `config.json`. Print them again at any time with `sudo bash bin-server.sh app-config`.

## Maintain

```bash
sudo bash bin-server.sh update     # new images, restart
sudo bash bin-server.sh fix        # rebuild config, reopen ports, restart, health check
sudo bash bin-server.sh status
sudo bash bin-server.sh logs
sudo bash bin-server.sh uninstall
```

Use `--no-relay` or `--no-turn` to run one service only.

## Limits to know

- The TURN credentials are static and appear in the public `config.json`, so anyone could use them. The session and bandwidth caps limit the damage. A later version replaces them with short-lived credentials.
- TURN listens on port 3478 only, without TLS. Networks that allow only port 443 block it. The external TURN providers in `docs/03-roadmap.md` cover that case.
- If your provider has its own firewall, open the ports the script lists.
