#!/usr/bin/env bash
# Remove o FodaSeCode. Os projetos nunca são tocados; as definições só saem se responder que sim.
set -eu
BASE=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
[ -L "$BASE/atual" ] && [ -d "$BASE/versoes" ] || { echo "Esta pasta não parece ser uma instalação do FodaSeCode: $BASE" >&2; exit 1; }
if pgrep -f "^$BASE/versoes/" >/dev/null; then echo "Feche primeiro as janelas do FodaSeCode." >&2; exit 1; fi
rm -rf "$BASE/versoes" "$BASE/ferramentas" "$BASE/extra" "$BASE/atual"
# Ficheiros que o motor da janela (WebKit) cria com o nome do programa.
rm -rf "$BASE/storage" "$BASE/mediakeys" "$BASE"/hsts-storage.sqlite* "${XDG_CACHE_HOME:-$HOME/.cache}/fodasecode"
D=${XDG_DATA_HOME:-$HOME/.local/share}/applications/fodasecode.desktop; if [ -f "$D" ] && grep -qF "$BASE/atual" "$D"; then rm -f "$D"; fi
if [ "$(readlink "$HOME/.local/bin/fodasecode" 2>/dev/null)" = "$BASE/atual/fodasecode" ]; then rm -f "$HOME/.local/bin/fodasecode"; fi
r=n; if [ -t 0 ]; then read -rp "Apagar também as definições, temas e lista de projetos? [s/N] " r; fi
case $r in s|S|y|Y) rm -rf "$BASE/dados" ;; *) echo "As definições ficaram em $BASE/dados" ;; esac
rm -f "$BASE/desinstalar.sh"; rmdir "$BASE" 2>/dev/null || true; echo "O FodaSeCode foi removido."
