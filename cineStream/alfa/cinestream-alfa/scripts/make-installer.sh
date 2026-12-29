#!/usr/bin/env bash
# Gera build/cinestream-alfa-<versão>.run: um único ficheiro que se copia para a VM e se corre com
#   sudo bash cinestream-alfa-<versão>.run [opções do install.sh]
# Corre em qualquer máquina com bash + tar (não precisa de Node nem Docker).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
OUT_DIR="$ROOT/build"
OUT="$OUT_DIR/cinestream-alfa-$VERSION.run"

[ -f "$ROOT/package-lock.json" ] || { echo "Falta package-lock.json (correr npm install uma vez)." >&2; exit 1; }
[ "$(basename "$ROOT")" = cinestream-alfa ] || { echo "A pasta do projecto tem de se chamar cinestream-alfa." >&2; exit 1; }
mkdir -p "$OUT_DIR"

cat > "$OUT" <<'STUB'
#!/usr/bin/env bash
# Instalador cineStream alfa (auto-extraível). Opções: as mesmas do install.sh (--help).
set -euo pipefail
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
LINE=$(awk '/^__ARCHIVE_BELOW__$/ { print NR + 1; exit }' "$0")
tail -n +"$LINE" "$0" | tar -xz -C "$TMP"
bash "$TMP/cinestream-alfa/install.sh" "$@"
exit $?
__ARCHIVE_BELOW__
STUB

# COPYFILE_DISABLE evita os ficheiros ._* que o tar do macOS acrescenta.
COPYFILE_DISABLE=1 tar -C "$ROOT/.." -cz \
  --exclude='._*' --exclude='node_modules' --exclude='.next' --exclude='dist' --exclude='coverage' \
  --exclude='build' --exclude='.env' --exclude='*.log' --exclude='.git' --exclude='.DS_Store' \
  cinestream-alfa >> "$OUT"
chmod +x "$OUT"

echo "Criado: $OUT ($(du -h "$OUT" | cut -f1))"
echo "Na VM:  sudo bash $(basename "$OUT")"
