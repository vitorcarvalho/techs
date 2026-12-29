#!/usr/bin/env bash
# cineStream alfa — instalação e actualização numa VM Ubuntu Server 24.04.
#
#   sudo ./install.sh                     instala, ou actualiza se esta versão for mais recente
#   sudo ./install.sh --check             só verifica (não altera nada)
#   sudo ./install.sh --data-disk /dev/sdb   usa um segundo disco vazio para os dados (formata-o)
#   sudo ./install.sh --ssh-from 192.168.1.10   deixa entrar SSH só a partir deste IP
#   sudo ./install.sh --force             reinstala mesmo que a versão seja igual ou mais antiga
#
# Pode correr-se várias vezes. Nunca apaga vídeos nem a base de dados.
set -Eeuo pipefail

APP_DIR=/opt/cinestream
DEFAULT_DATA_DIR=/srv/cinestream
LOG=/var/log/cinestream-install.log
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CHECK_ONLY=false
FORCE=false
DATA_DISK=""
SSH_FROM=""
PORT=""

usage() { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY=true ;;
    --force) FORCE=true ;;
    --data-disk) DATA_DISK="${2:?falta o dispositivo, ex.: /dev/sdb}"; shift ;;
    --ssh-from) SSH_FROM="${2:?falta o IP}"; shift ;;
    --port) PORT="${2:?falta a porta}"; shift ;;
    -h|--help) usage 0 ;;
    *) echo "Opção desconhecida: $1" >&2; usage 1 ;;
  esac
  shift
done

if [ "$(id -u)" -ne 0 ]; then
  echo "É preciso correr como administrador; a pedir sudo…"
  exec sudo -E bash "$0" "$@"
fi

# ---------- apresentação ----------
if [ -t 1 ]; then B=$'\e[1m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; D=$'\e[2m'; N=$'\e[0m'; else B='' G='' Y='' R='' D='' N=''; fi
START=$(date +%s)
STEP=0
FAILS=0
WARNS=0

touch "$LOG"; chmod 600 "$LOG"
exec > >(tee -a "$LOG") 2>&1
echo "----- $(date -Is) install.sh $* -----" >> "$LOG"

step() { STEP=$((STEP + 1)); printf '\n%s[%d] %s%s\n' "$B" "$STEP" "$1" "$N"; }
ok()   { printf '  %s✔%s %s\n' "$G" "$N" "$1"; }
warn() { WARNS=$((WARNS + 1)); printf '  %s!%s %s\n' "$Y" "$N" "$1"; }
bad()  { FAILS=$((FAILS + 1)); printf '  %s✘%s %s\n' "$R" "$N" "$1"; }
die()  { printf '\n%s✘ %s%s\n  Registo completo: %s\n' "$R" "$1" "$N" "$LOG"; exit 1; }
trap 'die "Falhou na linha $LINENO: $BASH_COMMAND"' ERR

ver_gt() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -1)" = "$1" ]; }
env_get() { [ -f "$APP_DIR/.env" ] && grep -E "^$1=" "$APP_DIR/.env" | tail -1 | cut -d= -f2- || true; }
env_set() {
  if grep -qE "^$1=" "$APP_DIR/.env"; then sed -i "s|^$1=.*|$1=$2|" "$APP_DIR/.env"; else echo "$1=$2" >> "$APP_DIR/.env"; fi
}
dc() { docker compose --project-directory "$APP_DIR" -f "$APP_DIR/compose.yaml" --env-file "$APP_DIR/.env" "$@"; }

NEW_VERSION="$(tr -d '[:space:]' < "$SRC/VERSION")"
OLD_VERSION="$( [ -f "$APP_DIR/VERSION" ] && tr -d '[:space:]' < "$APP_DIR/VERSION" || true)"
DATA_DIR="$(env_get DATA_DIR)"; DATA_DIR="${DATA_DIR:-$DEFAULT_DATA_DIR}"
PORT="${PORT:-$(env_get HTTP_PORT)}"; PORT="${PORT:-80}"

printf '%scineStream alfa%s — pacote %s%s%s' "$B" "$N" "$B" "$NEW_VERSION" "$N"
[ -n "$OLD_VERSION" ] && printf ', instalada %s%s%s' "$B" "$OLD_VERSION" "$N"
printf '\n%sDados: %s · Porta: %s · Registo: %s%s\n' "$D" "$DATA_DIR" "$PORT" "$LOG" "$N"

# ---------- verificações (também usadas no fim da instalação) ----------
run_checks() {
  step "Verificações"
  systemctl is-active --quiet docker && ok "Docker a correr" || bad "Docker parado (systemctl status docker)"

  local expected="api caddy db tusd web worker" running missing=""
  running="$(dc ps --status running --services 2>/dev/null | sort | tr '\n' ' ')"
  for s in $expected; do [[ " $running " == *" $s "* ]] || missing="$missing $s"; done
  [ -z "$missing" ] && ok "6 serviços a correr ($expected)" || bad "Serviços parados:$missing (docker compose logs$missing)"

  ss -ltnH "sport = :$PORT" | grep -q . && ok "Porta $PORT à escuta" || bad "Nada à escuta na porta $PORT"

  local exposed=""
  for p in 3000 4000 5432 8080; do ss -ltnH "sport = :$p" | grep -q . && exposed="$exposed $p"; done
  [ -z "$exposed" ] && ok "Portas internas fechadas (3000, 4000, 5432, 8080)" || bad "Portas internas expostas na VM:$exposed"

  local health version
  health="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/v1/health" 2>/dev/null || true)"
  version="$(jq -r '.version // empty' <<<"$health" 2>/dev/null || true)"
  if [ "$(jq -r '.ok // false' <<<"$health" 2>/dev/null)" = "true" ]; then
    [ "$version" = "$NEW_VERSION" ] && ok "API e base de dados OK (versão $version)" || warn "API OK mas responde versão '$version' (esperada $NEW_VERSION)"
  else
    bad "API não responde em /api/v1/health"
  fi

  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT/" || true)"
  [ "$code" = 200 ] && ok "Página inicial responde (HTTP 200)" || bad "Página inicial responde HTTP $code"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/internal/media/authorize" || true)"
  [ "$code" = 404 ] && ok "Rotas internas bloqueadas no Caddy" || bad "/internal responde HTTP $code (devia ser 404)"
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X OPTIONS "http://127.0.0.1:$PORT/files/" || true)"
  [[ "$code" =~ ^(200|204)$ ]] && ok "Upload (tusd) disponível" || bad "Upload /files/ responde HTTP $code"

  dc exec -T worker ffmpeg -hide_banner -version >/dev/null 2>&1 && ok "FFmpeg disponível no worker" || bad "FFmpeg não encontrado no worker"

  local free_gb
  free_gb=$(( $(df -Pk "$DATA_DIR" | awk 'NR==2 {print $4}') / 1024 / 1024 ))
  [ "$free_gb" -ge 20 ] && ok "Espaço livre em $DATA_DIR: ${free_gb} GB" || warn "Pouco espaço livre em $DATA_DIR: ${free_gb} GB"

  if ufw status 2>/dev/null | grep -q "Status: active"; then
    ufw status | grep -qE "^$PORT/tcp +ALLOW" && ok "Firewall activa; só a porta $PORT aberta à LAN" || warn "Firewall activa mas sem regra para $PORT/tcp"
  else
    warn "Firewall (ufw) desligada"
  fi
}

print_access() {
  local ips
  ips="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.' | grep -vE '^(127\.|172\.(1[6-9]|2[0-9]|3[01])\.)' || true)"
  local suffix=""; [ "$PORT" != 80 ] && suffix=":$PORT"
  printf '\n%sAbrir num browser da mesma rede:%s\n' "$B" "$N"
  if [ -n "$ips" ]; then while read -r ip; do printf '  http://%s%s/\n' "$ip" "$suffix"; done <<<"$ips"; else printf '  http://<ip-da-vm>%s/\n' "$suffix"; fi
  printf '\n%sContas de teste (alfa):%s\n' "$B" "$N"
  printf '  root   root@alfa.local  / AlfaRoot!2026\n'
  printf '  aluno  aluno@alfa.local / AlunoTeste!2026\n'
  printf '%s  Mudar em /admin se a VM sair de uma rede de confiança.%s\n' "$D" "$N"
}

finish() {
  local secs=$(( $(date +%s) - START ))
  if [ "$FAILS" -gt 0 ]; then
    printf '\n%s✘ %d verificação(ões) falharam%s (%d avisos) em %dm%02ds. Ver: %s\n' "$R" "$FAILS" "$N" "$WARNS" $((secs / 60)) $((secs % 60)) "$LOG"
    printf '  Diagnóstico: sudo docker compose -f %s/compose.yaml logs --tail 100\n' "$APP_DIR"
    exit 1
  fi
  printf '\n%s✔ Tudo pronto%s em %dm%02ds' "$G" "$N" $((secs / 60)) $((secs % 60))
  [ "$WARNS" -gt 0 ] && printf ' (%d avisos)' "$WARNS"
  printf '\n'
  print_access
}

if $CHECK_ONLY; then
  [ -f "$APP_DIR/compose.yaml" ] || die "Não há instalação em $APP_DIR."
  NEW_VERSION="$OLD_VERSION"
  run_checks
  finish
  exit 0
fi

# ---------- decidir o que fazer ----------
MODE=install
if [ -n "$OLD_VERSION" ]; then
  if ver_gt "$NEW_VERSION" "$OLD_VERSION"; then MODE=update
  elif [ "$NEW_VERSION" = "$OLD_VERSION" ]; then MODE=same
  else MODE=older; fi
fi
case "$MODE" in
  install) echo "Instalação nova." ;;
  update)  echo "Actualização $OLD_VERSION → $NEW_VERSION (dados mantidos; backup antes de mudar)." ;;
  same)    $FORCE && echo "Mesma versão; a reinstalar (--force)." || echo "Já está na versão $NEW_VERSION; só confirmo que está a correr." ;;
  older)   $FORCE || die "O pacote ($NEW_VERSION) é mais antigo do que o instalado ($OLD_VERSION). Use --force para voltar atrás (a base de dados não é revertida)." ;;
esac

if [ "$MODE" = same ] && ! $FORCE; then
  step "Arrancar serviços"
  dc up -d >/dev/null && ok "docker compose up -d"
  run_checks
  finish
  exit 0
fi

# ---------- sistema ----------
. /etc/os-release
[ "${ID:-}" = ubuntu ] || warn "Testado em Ubuntu 24.04; este sistema é ${PRETTY_NAME:-desconhecido}"

step "Pacotes do sistema"
need=()
for p in ca-certificates curl gnupg ufw rsync jq openssl iproute2; do dpkg -s "$p" >/dev/null 2>&1 || need+=("$p"); done
if [ ${#need[@]} -gt 0 ]; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need[@]}" >/dev/null
  ok "Instalados: ${need[*]}"
else
  ok "Já instalados"
fi

step "Docker"
if docker compose version >/dev/null 2>&1; then
  ok "$(docker --version | cut -d, -f1) com $(docker compose version --short | sed 's/^/Compose /')"
else
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  ok "Instalado $(docker --version | cut -d, -f1)"
fi
systemctl enable --now docker >/dev/null 2>&1
ok "Serviço docker activo e arranca com a VM"

# ---------- dados ----------
step "Disco e pastas de dados"
if [ -n "$DATA_DISK" ]; then
  [ -b "$DATA_DISK" ] || die "$DATA_DISK não é um disco (ver lsblk)."
  fstype="$(blkid -o value -s TYPE "$DATA_DISK" 2>/dev/null || true)"
  label="$(blkid -o value -s LABEL "$DATA_DISK" 2>/dev/null || true)"
  if [ -z "$fstype" ]; then
    if lsblk -no MOUNTPOINT "$DATA_DISK" | grep -q .; then die "$DATA_DISK está montado; não formato."; fi
    mkfs.ext4 -q -L cinestream-data "$DATA_DISK"
    ok "$DATA_DISK formatado (ext4, etiqueta cinestream-data)"
  elif [ "$label" = cinestream-data ]; then
    ok "$DATA_DISK já tem os dados da alfa; reutilizado"
  else
    die "$DATA_DISK já tem um sistema de ficheiros ($fstype, etiqueta '$label'). Não formato discos com dados."
  fi
  mkdir -p "$DATA_DIR"
  grep -q 'LABEL=cinestream-data' /etc/fstab || echo "LABEL=cinestream-data $DATA_DIR ext4 defaults,noatime,nofail 0 2" >> /etc/fstab
  mountpoint -q "$DATA_DIR" || { systemctl daemon-reload; mount "$DATA_DIR"; }
  ok "Montado em $DATA_DIR"
fi
mkdir -p "$DATA_DIR"/media/{uploads,originals,hls} "$DATA_DIR"/{pgdata,backups}
chown 1000:1000 "$DATA_DIR/media" "$DATA_DIR"/media/{uploads,originals,hls}
[ "$MODE" = install ] && chown -R 1000:1000 "$DATA_DIR/media"
chmod 700 "$DATA_DIR/backups"
ok "$DATA_DIR/{media,pgdata,backups}"

# ---------- backup antes de actualizar ----------
if [ "$MODE" != install ]; then
  step "Backup antes de actualizar"
  stamp="$(date +%Y%m%d-%H%M%S)"
  if dc ps --status running --services 2>/dev/null | grep -qx db; then
    dump="$DATA_DIR/backups/pre-update-${OLD_VERSION}-${stamp}.dump"
    dc exec -T db pg_dump -U cinestream -Fc cinestream > "$dump"
    ok "Base de dados → $dump ($(du -h "$dump" | cut -f1))"
  else
    warn "Base de dados parada; sem dump (os ficheiros em $DATA_DIR/pgdata ficam intactos)"
  fi
  prev="/opt/cinestream-prev-${OLD_VERSION}"
  rm -rf "$prev"; cp -a "$APP_DIR" "$prev"
  ok "Versão anterior guardada em $prev"
fi

# ---------- código e configuração ----------
step "Código em $APP_DIR"
mkdir -p "$APP_DIR"
if [ "$SRC" != "$APP_DIR" ]; then
  rsync -a --delete --exclude .env --exclude node_modules --exclude .next --exclude dist --exclude coverage "$SRC"/ "$APP_DIR"/
fi
ok "Versão $NEW_VERSION copiada"

if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  env_set POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  ok ".env criado com palavra-passe aleatória para a base de dados"
else
  ok ".env existente mantido"
fi
chmod 600 "$APP_DIR/.env"
env_set DATA_DIR "$DATA_DIR"
env_set HTTP_PORT "$PORT"
env_set APP_VERSION "$NEW_VERSION"

# ---------- firewall ----------
step "Firewall"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow "$PORT/tcp" comment 'cineStream web' >/dev/null
if [ -n "$SSH_FROM" ]; then
  ufw allow from "$SSH_FROM" to any port 22 proto tcp comment 'SSH admin' >/dev/null
  ok "SSH só a partir de $SSH_FROM"
elif systemctl is-active --quiet ssh 2>/dev/null && ! ufw status | grep -qE '^22(/tcp)? '; then
  ufw allow 22/tcp comment 'SSH (restringir com --ssh-from)' >/dev/null
  warn "SSH aberto a toda a LAN para não perder o acesso; restringir com --ssh-from <ip>"
fi
ufw --force enable >/dev/null
ok "ufw activo: entrada bloqueada excepto $PORT/tcp"

# ---------- serviços ----------
step "Imagens e serviços (a primeira vez demora alguns minutos)"
dc pull --quiet caddy tusd db
ok "Imagens base actualizadas"
dc build --pull --quiet
ok "Imagens api, web e worker construídas"
dc up -d --remove-orphans >/dev/null
ok "Serviços arrancados"

printf '  A aguardar a API (migrações automáticas)'
for _ in $(seq 1 90); do
  v="$(curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/v1/health" 2>/dev/null | jq -r '.version // empty' 2>/dev/null || true)"
  [ "$v" = "$NEW_VERSION" ] && break
  printf '.'; sleep 2
done
printf '\n'

# ---------- backup diário ----------
cat > /etc/cron.d/cinestream-backup <<EOF
# Gerado por install.sh — dump diário da base de dados, 7 dias.
15 3 * * * root docker compose --project-directory $APP_DIR -f $APP_DIR/compose.yaml --env-file $APP_DIR/.env exec -T db pg_dump -U cinestream -Fc cinestream > $DATA_DIR/backups/db-\$(date +\%F).dump && find $DATA_DIR/backups -name 'db-*.dump' -mtime +7 -delete
EOF
chmod 644 /etc/cron.d/cinestream-backup
ok "Backup diário às 03:15 em $DATA_DIR/backups"

docker image prune -f >/dev/null 2>&1 || true

run_checks
if [ "$FAILS" -gt 0 ] && [ "$MODE" = update ]; then
  printf '\n%sPara voltar à versão anterior:%s\n' "$Y" "$N"
  printf '  sudo /opt/cinestream-prev-%s/install.sh --force\n' "$OLD_VERSION"
  printf '  e, se a base de dados tiver ficado inconsistente:\n'
  printf '  sudo docker compose -f %s/compose.yaml exec -T db pg_restore -U cinestream -d cinestream --clean < %s\n' "$APP_DIR" "${dump:-<dump>}"
fi
finish
