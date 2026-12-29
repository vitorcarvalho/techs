#!/usr/bin/env bash
# BIN optional server: a Nostr relay (signaling and discovery) and a TURN relay
# (protected mode). The app works without this server, using public relays.
#
#   sudo ./bin-server.sh               install, or re-apply with saved values
#   sudo ./bin-server.sh --yes         install with defaults, no questions
#   sudo ./bin-server.sh update        pull new images and restart
#   sudo ./bin-server.sh fix           re-render config, open ports, restart, check
#   sudo ./bin-server.sh status        show containers and health checks
#   sudo ./bin-server.sh logs          follow logs
#   sudo ./bin-server.sh app-config    print the snippet for the app's config.json
#   sudo ./bin-server.sh uninstall     stop and remove (keeps /opt/bin-server/.env)
#
# Options: --yes  --no-relay  --no-turn  --domain NAME  --dir PATH
set -euo pipefail

DIR=/opt/bin-server
ASSUME_YES=0
WANT_RELAY=1
WANT_TURN=1
CMD=install
DOMAIN_ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    install|update|fix|status|logs|app-config|uninstall) CMD=$1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    --no-relay) WANT_RELAY=0 ;;
    --no-turn) WANT_TURN=0 ;;
    --domain) DOMAIN_ARG=${2:?--domain needs a value}; shift ;;
    --dir) DIR=${2:?--dir needs a value}; shift ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

ENV_FILE="$DIR/.env"
say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }

need_root() { [[ $EUID -eq 0 ]] || die "Run as root: sudo $0 $CMD"; }

# Ask with a default. With --yes, or without a terminal, take the default.
ask() {
  local prompt=$1 default=$2 answer
  if [[ $ASSUME_YES -eq 1 || ! -t 0 ]]; then echo "$default"; return; fi
  read -r -p "$prompt [$default]: " answer </dev/tty || true
  echo "${answer:-$default}"
}

public_ip() {
  local ip
  for url in https://api.ipify.org https://ifconfig.me https://icanhazip.com; do
    ip=$(curl -4 -fsS --max-time 5 "$url" 2>/dev/null | tr -d '[:space:]') && [[ $ip =~ ^[0-9.]+$ ]] && { echo "$ip"; return; }
  done
  hostname -I 2>/dev/null | awk '{print $1}'
}

random_secret() { head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }

load_env() { [[ -f $ENV_FILE ]] && set -a && . "$ENV_FILE" && set +a || true; }

ensure_docker() {
  if docker compose version >/dev/null 2>&1; then return; fi
  say "Installing Docker (official convenience script)"
  command -v curl >/dev/null || { apt-get update -qq && apt-get install -y -qq curl; }
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
  docker compose version >/dev/null 2>&1 || die "Docker Compose is not available after install."
}

configure() {
  load_env
  local ip; ip=$(public_ip)
  [[ -n $ip ]] || die "Could not detect the public IP address."
  # sslip.io resolves 1-2-3-4.sslip.io to 1.2.3.4, so TLS works without a DNS record.
  local default_domain="${DOMAIN:-${ip//./-}.sslip.io}"
  PUBLIC_IP=$ip
  DOMAIN=${DOMAIN_ARG:-$(ask "Domain for this server" "$default_domain")}
  ACME_EMAIL=$(ask "Email for TLS certificate notices (optional)" "${ACME_EMAIL:-}")
  ENABLE_RELAY=${ENABLE_RELAY:-$WANT_RELAY}
  ENABLE_TURN=${ENABLE_TURN:-$WANT_TURN}
  [[ $WANT_RELAY -eq 0 ]] && ENABLE_RELAY=0
  [[ $WANT_TURN -eq 0 ]] && ENABLE_TURN=0
  TURN_USER=${TURN_USER:-bin}
  TURN_PASSWORD=${TURN_PASSWORD:-$(random_secret)}
  TURN_MIN_PORT=${TURN_MIN_PORT:-49160}
  TURN_MAX_PORT=${TURN_MAX_PORT:-49200}
  # Caps keep a small VPS safe if the public TURN credentials are abused.
  TURN_MAX_SESSIONS=${TURN_MAX_SESSIONS:-40}
  TURN_MAX_BPS=${TURN_MAX_BPS:-1500000}
  RELAY_EVENTS_PER_SEC=${RELAY_EVENTS_PER_SEC:-20}

  mkdir -p "$DIR"
  umask 077
  cat >"$ENV_FILE" <<EOF
DOMAIN=$DOMAIN
PUBLIC_IP=$PUBLIC_IP
ACME_EMAIL=$ACME_EMAIL
ENABLE_RELAY=$ENABLE_RELAY
ENABLE_TURN=$ENABLE_TURN
TURN_USER=$TURN_USER
TURN_PASSWORD=$TURN_PASSWORD
TURN_MIN_PORT=$TURN_MIN_PORT
TURN_MAX_PORT=$TURN_MAX_PORT
TURN_MAX_SESSIONS=$TURN_MAX_SESSIONS
TURN_MAX_BPS=$TURN_MAX_BPS
RELAY_EVENTS_PER_SEC=$RELAY_EVENTS_PER_SEC
EOF
  umask 022
  render
}

render() {
  load_env
  mkdir -p "$DIR/relay-data" "$DIR/caddy-data"
  local email_line=""; [[ -n ${ACME_EMAIL:-} ]] && email_line="email $ACME_EMAIL"

  cat >"$DIR/Caddyfile" <<EOF
{
  $email_line
}
$DOMAIN {
  encode gzip
  @ws header Upgrade websocket
  reverse_proxy @ws relay:8080
  respond / "BIN server is running. Nostr relay: wss://$DOMAIN" 200
}
EOF

  cat >"$DIR/relay.toml" <<EOF
[info]
relay_url = "wss://$DOMAIN/"
name = "BIN relay"
description = "Signaling and discovery for BIN live broadcasts."

[database]
data_directory = "/usr/src/app/db"

[network]
address = "0.0.0.0"
port = 8080
remote_ip_header = "x-forwarded-for"

[limits]
messages_per_sec = $RELAY_EVENTS_PER_SEC
max_event_bytes = 65536
max_ws_message_bytes = 131072
broadcast_buffer = 16384
event_persist_buffer = 4096

[options]
reject_future_seconds = 1800
EOF

  cat >"$DIR/turnserver.conf" <<EOF
listening-port=3478
external-ip=$PUBLIC_IP
realm=$DOMAIN
fingerprint
lt-cred-mech
user=$TURN_USER:$TURN_PASSWORD
min-port=$TURN_MIN_PORT
max-port=$TURN_MAX_PORT
total-quota=$TURN_MAX_SESSIONS
max-bps=$TURN_MAX_BPS
no-cli
no-tls
no-dtls
no-multicast-peers
stale-nonce=600
log-file=stdout
simple-log
# Never relay into private networks, including the server's own.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
EOF

  {
    echo "services:"
    if [[ $ENABLE_RELAY == 1 ]]; then cat <<'EOF'
  relay:
    image: scsibug/nostr-rs-relay:latest
    restart: unless-stopped
    volumes:
      - ./relay.toml:/usr/src/app/config.toml:ro
      - ./relay-data:/usr/src/app/db
    mem_limit: 256m
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./caddy-data:/data
    depends_on: [relay]
    mem_limit: 128m
EOF
    fi
    if [[ $ENABLE_TURN == 1 ]]; then cat <<'EOF'
  turn:
    image: coturn/coturn:latest
    restart: unless-stopped
    network_mode: host
    volumes:
      - ./turnserver.conf:/etc/coturn/turnserver.conf:ro
    mem_limit: 128m
EOF
    fi
  } >"$DIR/compose.yaml"
  # The relay image runs as uid 100. Give it its database folder.
  chown -R 100:100 "$DIR/relay-data" 2>/dev/null || true
}

open_ports() {
  load_env
  if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
    say "Opening firewall ports (ufw)"
    [[ $ENABLE_RELAY == 1 ]] && ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
    if [[ $ENABLE_TURN == 1 ]]; then
      ufw allow 3478/udp >/dev/null && ufw allow 3478/tcp >/dev/null
      ufw allow "$TURN_MIN_PORT:$TURN_MAX_PORT/udp" >/dev/null
    fi
  else
    warn "No active ufw. If your provider has a firewall, open: 80,443/tcp (relay) 3478/udp+tcp and ${TURN_MIN_PORT:-49160}-${TURN_MAX_PORT:-49200}/udp (TURN)."
  fi
}

up() { (cd "$DIR" && docker compose up -d --remove-orphans); }

check() {
  load_env
  local ok=1
  if [[ $ENABLE_RELAY == 1 ]]; then
    if curl -fsS --max-time 15 "https://$DOMAIN/" >/dev/null 2>&1; then say "Relay reachable: wss://$DOMAIN"
    else warn "Relay not reachable over HTTPS yet. The first certificate can take a minute. Retry: $0 status"; ok=0; fi
  fi
  if [[ $ENABLE_TURN == 1 ]]; then
    if (cd "$DIR" && docker compose ps turn --status running -q | grep -q .); then say "TURN running on $DOMAIN:3478"
    else warn "TURN container is not running. See: $0 logs"; ok=0; fi
  fi
  return $((1 - ok))
}

app_config() {
  load_env
  local relays='"wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"'
  [[ ${ENABLE_RELAY:-0} == 1 ]] && relays="\"wss://$DOMAIN\", $relays"
  local ice='{ "urls": ["stun:stun.cloudflare.com:3478"] }'
  [[ ${ENABLE_TURN:-0} == 1 ]] && ice="$ice,
    { \"urls\": [\"stun:$DOMAIN:3478\", \"turn:$DOMAIN:3478?transport=udp\", \"turn:$DOMAIN:3478?transport=tcp\"], \"username\": \"$TURN_USER\", \"credential\": \"$TURN_PASSWORD\" }"
  cat <<EOF

Put these two keys in app/public/config.json (or the deployed config.json):

  "relays": [$relays],
  "iceServers": [
    $ice
  ],

EOF
}

case "$CMD" in
  install)
    need_root; ensure_docker; configure; open_ports
    say "Starting services in $DIR"; up; sleep 5; check || true; app_config ;;
  update)
    need_root; render; (cd "$DIR" && docker compose pull) ; up; docker image prune -f >/dev/null; check || true ;;
  fix)
    need_root; ensure_docker; render; open_ports
    (cd "$DIR" && docker compose down --remove-orphans || true); up; sleep 5; check || true ;;
  status)
    need_root; (cd "$DIR" && docker compose ps); check || true ;;
  logs)
    need_root; (cd "$DIR" && docker compose logs -f --tail=100) ;;
  app-config)
    need_root; app_config ;;
  uninstall)
    need_root; (cd "$DIR" && docker compose down --remove-orphans) || true
    rm -rf "$DIR/relay-data" "$DIR/caddy-data" "$DIR/compose.yaml" "$DIR/Caddyfile" "$DIR/relay.toml" "$DIR/turnserver.conf"
    say "Removed. Settings kept in $ENV_FILE so a reinstall reuses them." ;;
esac
