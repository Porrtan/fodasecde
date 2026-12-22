#!/usr/bin/env bash
# Instalador do FodaSeCode. Instala só para o utilizador atual, sem precisar de administrador.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd); V=$(cat "$AQUI/versao"); F=$(cat "$AQUI/ferramentas.id")
BASE=${FODASECODE_PASTA:-${XDG_DATA_HOME:-$HOME/.local/share}/fodasecode}; MENU=${XDG_DATA_HOME:-$HOME/.local/share}/applications; BIN=$HOME/.local/bin
mau() { echo; echo "Não foi possível instalar: $*" >&2; exit 1; }
pergunta() { [ -r /dev/tty ] && [ -t 1 ] || return 1; local r; read -rp "$1 [s/N] " r < /dev/tty; [[ $r =~ ^[sSyY] ]]; }
echo "FodaSeCode $V"
[ "$(id -u)" != 0 ] || mau "não use sudo. O FodaSeCode instala-se só para si."
[ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || mau "este pacote é para Linux de 64 bits (x86_64), e este computador é $(uname -s) $(uname -m)."
G=$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{print $2}' || true)
[ -n "$G" ] && [ "$(printf '2.34\n%s\n' "$G" | sort -V | head -1)" = 2.34 ] || mau "este sistema é demasiado antigo (precisa de Ubuntu 22.04, Debian 12, Fedora 36 ou mais recente)."
L=$({ ldconfig -p || /sbin/ldconfig -p; } 2>/dev/null || true)
if ! grep -q 'libwebkit2gtk-4\.1\.so\.0' <<< "$L" || ! grep -q 'libgtk-3\.so\.0' <<< "$L" || ! grep -q 'libhunspell-1\.7\.so\.0' <<< "$L"; then
  if command -v apt-get >/dev/null; then C="sudo apt-get install -y libwebkit2gtk-4.1-0 libgtk-3-0 libhunspell-1.7-0"
  elif command -v dnf >/dev/null; then C="sudo dnf install -y webkit2gtk4.1 gtk3 hunspell"
  elif command -v pacman >/dev/null; then C="sudo pacman -S --needed --noconfirm webkit2gtk-4.1 gtk3 hunspell"
  elif command -v zypper >/dev/null; then C="sudo zypper install -y libwebkit2gtk-4_1-0 libgtk-3-0 libhunspell-1_7-0"
  else mau "faltam as bibliotecas WebKitGTK 4.1, GTK 3 e Hunspell 1.7. Instale-as e volte a correr este ficheiro."; fi
  echo; echo "Faltam bibliotecas do sistema (a janela usa o WebKitGTK 4.1 e o corretor o Hunspell 1.7). Instalam-se com:"; echo "  $C"
  pergunta "Correr este comando agora? O sistema pede-lhe a sua palavra-passe." || mau "corra o comando acima e volte a correr este ficheiro."
  $C || mau "o comando acima falhou."
fi
mkdir -p "$BASE/versoes" "$BASE/ferramentas" "$BASE/dados" "$MENU" "$BIN"
[ "$(df -Pm "$BASE" | awk 'NR==2{print $4}')" -gt 600 ] || mau "são precisos 600 MB livres no disco."
abrir() { # pacote destino: só fica no sítio depois de completo
  local t; t=$(mktemp -d "$(dirname "$2")/.novo-XXXXXX"); tar -xzf "$1" -C "$t" --no-same-owner; chmod 755 "$t"; rm -rf "$2.velho"; [ ! -e "$2" ] || mv "$2" "$2.velho"; mv "$t" "$2"; rm -rf "$2.velho"
}
echo "A copiar os ficheiros..."
[ -x "$BASE/ferramentas/$F/.tools/node/bin/node" ] || abrir "$AQUI/ferramentas.tgz" "$BASE/ferramentas/$F"
abrir "$AQUI/app.tgz" "$BASE/versoes/$V"
ln -sfn "versoes/$V" "$BASE/.atual-novo"; mv -Tf "$BASE/.atual-novo" "$BASE/atual"
cp "$AQUI/desinstalar.sh" "$BASE/desinstalar.sh"; chmod +x "$BASE/desinstalar.sh"
D=$MENU/fodasecode.desktop; POR=1
if [ -f "$D" ] && ! grep -qF "$BASE/atual/fodasecode" "$D"; then
  echo; echo "Já existe um atalho do FodaSeCode para outra pasta:"; grep -m1 '^Exec=' "$D"
  pergunta "Trocar esse atalho por esta instalação?" || { POR=0; echo "O atalho ficou como estava. Para abrir esta cópia: $BASE/atual/fodasecode"; }
fi
if [ $POR = 1 ]; then
  cat > "$D" <<E
[Desktop Entry]
Type=Application
Name=FodaSeCode
GenericName=Editor de código
Comment=Editor leve com Docker, Git, Claude Code e pré-visualização
Exec="$BASE/atual/fodasecode" %f
Icon=$BASE/atual/assets/fodasecode.svg
StartupWMClass=fodasecode
StartupNotify=true
Terminal=false
Categories=Development;IDE;TextEditor;
MimeType=inode/directory;
Keywords=código;editor;docker;git;
E
  if [ ! -e "$BIN/fodasecode" ] || [ -L "$BIN/fodasecode" ]; then ln -sfn "$BASE/atual/fodasecode" "$BIN/fodasecode"; fi
  update-desktop-database "$MENU" 2>/dev/null || true
fi
"$BASE/atual/fodasecode" -versao >/dev/null || mau "o programa não arranca neste sistema."
echo; echo "Pronto. O FodaSeCode $V está instalado e aparece no menu das aplicações."
for p in git:"o painel do Git" docker:"o painel do Docker" claude:"a aba do Claude Code"; do command -v "${p%%:*}" >/dev/null || [ -x "$HOME/.local/bin/${p%%:*}" ] || echo "  Opcional: não encontrei o ${p%%:*}; sem ele, ${p#*:} não funciona."; done
echo "  Manual: $BASE/atual/MANUAL.md"; echo "  Desinstalar: $BASE/desinstalar.sh"
