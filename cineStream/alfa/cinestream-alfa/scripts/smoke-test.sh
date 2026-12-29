#!/usr/bin/env bash
# Smoke test de ponta a ponta contra uma instalação a correr (na VM ou a partir de outra máquina da LAN):
# login → criar vídeo → upload tus → processamento → manifesto HLS → público → apagar.
#   scripts/smoke-test.sh http://192.168.1.50
# Precisa de curl, jq e ffmpeg (para gerar um vídeo de 3 s). Usa o token Bearer, como a app móvel.
set -euo pipefail

BASE="${1:-http://127.0.0.1}"
EMAIL="${SMOKE_EMAIL:-aluno@alfa.local}"
PASSWORD="${SMOKE_PASSWORD:-AlunoTeste!2026}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
pass() { printf '  \e[32m✔\e[0m %s\n' "$1"; }
fail() { printf '  \e[31m✘\e[0m %s\n' "$1"; exit 1; }
for t in curl jq ffmpeg; do command -v "$t" >/dev/null || fail "falta $t"; done

api() { curl -fsS -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' "$@"; }

echo "Smoke test em $BASE"
curl -fsS "$BASE/api/v1/health" | jq -e '.ok' >/dev/null && pass "health"

TOKEN="$(curl -fsS -H 'content-type: application/json' \
  -d "$(jq -n --arg e "$EMAIL" --arg p "$PASSWORD" '{email:$e,password:$p,client:"mobile"}')" \
  "$BASE/api/v1/auth/login" | jq -r .token)"
[ -n "$TOKEN" ] && [ "$TOKEN" != null ] && pass "login ($EMAIL)"

ffmpeg -loglevel error -f lavfi -i testsrc2=size=640x360:rate=25 -f lavfi -i sine=frequency=440 -t 3 \
  -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$TMP/smoke.mp4"
SIZE=$(wc -c < "$TMP/smoke.mp4" | tr -d ' ')

CREATED="$(api -d "{\"filename\":\"smoke.mp4\",\"size\":$SIZE,\"owner\":{\"type\":\"user\"}}" "$BASE/api/v1/studio/assets")"
ID="$(jq -r .asset.publicId <<<"$CREATED")"
META="$(jq -r '.upload.metadata | to_entries | map("\(.key) \(.value | @base64)") | join(",")' <<<"$CREATED")"
pass "vídeo criado ($ID)"

LOCATION="$(curl -fsS -D - -o /dev/null -X POST "$BASE/files/" \
  -H "authorization: Bearer $TOKEN" -H 'tus-resumable: 1.0.0' \
  -H "upload-length: $SIZE" -H "upload-metadata: $META" | awk 'tolower($1)=="location:" {print $2}' | tr -d '\r')"
[ -n "$LOCATION" ] || fail "tusd não devolveu Location"
case "$LOCATION" in http*) ;; *) LOCATION="$BASE$LOCATION" ;; esac
curl -fsS -o /dev/null -X PATCH "$LOCATION" -H "authorization: Bearer $TOKEN" -H 'tus-resumable: 1.0.0' \
  -H 'upload-offset: 0' -H 'content-type: application/offset+octet-stream' --data-binary @"$TMP/smoke.mp4"
pass "upload tus ($SIZE bytes)"

for _ in $(seq 1 60); do
  STATUS="$(api "$BASE/api/v1/studio/assets/$ID" | jq -r .status)"
  [ "$STATUS" = ready ] && break
  [ "$STATUS" = failed ] && fail "processamento falhou: $(api "$BASE/api/v1/studio/assets/$ID" | jq -r .errorMessage)"
  sleep 2
done
[ "$STATUS" = ready ] || fail "não ficou pronto em 2 minutos (estado: $STATUS)"
pass "processado (HLS)"

MANIFEST="$(api "$BASE/api/v1/studio/assets/$ID" | jq -r .media.manifestUrl)"
curl -fsS -H "authorization: Bearer $TOKEN" "$BASE$MANIFEST" | grep -q '#EXTM3U' && pass "manifesto HLS servido com autorização"
CODE="$(curl -s -o /dev/null -w '%{http_code}' "$BASE$MANIFEST")"
[ "$CODE" = 404 ] && pass "privado: anónimo recebe 404" || fail "anónimo recebeu HTTP $CODE no manifesto privado"

api -X PATCH -d '{"visibility":"unlisted"}' "$BASE/api/v1/studio/assets/$ID" >/dev/null
CODE="$(curl -s -o /dev/null -w '%{http_code}' "$BASE$MANIFEST")"
[ "$CODE" = 200 ] && pass "não listado: toca sem sessão" || fail "não listado devolveu HTTP $CODE"

api -X DELETE "$BASE/api/v1/studio/assets/$ID" >/dev/null && pass "apagado"
echo "OK"
