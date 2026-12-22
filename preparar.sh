#!/usr/bin/env bash
# Prepara o computador para trabalhar no FodaSeCode. Descarrega tudo para dentro desta pasta. Pode ser repetido.
# Linux, WSL, ou Git Bash em Windows.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
GO=1.27.5; NODE=22.24.0
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) SO=linux ;;
  MINGW*-x86_64|MSYS*-x86_64) SO=win ;;
  *) echo "Só há suporte para Linux e Windows de 64 bits (x86)." >&2; exit 1 ;;
esac
[ $SO = linux ] || TARWIN=$(cygpath -u "${SYSTEMROOT:-C:\\Windows}")/System32/tar.exe # o tar do Windows abre .zip; o do Git não
falta=(); for c in git curl tar sha256sum; do command -v $c >/dev/null || falta+=($c); done
if [ $SO = linux ]; then for c in gcc xz; do command -v $c >/dev/null || falta+=($c); done; else command -v unzip >/dev/null || [ -x "$TARWIN" ] || falta+=(unzip); fi
[ ${#falta[@]} = 0 ] || { echo "Falta instalar: ${falta[*]}. Veja os comandos no README.md." >&2; exit 1; }
mkdir -p .tools; T=$(mktemp -d "$PWD/.tools/novo.XXXX"); trap 'rm -rf "$T"' EXIT
abrirzip(){ if command -v unzip >/dev/null; then unzip -q "$1" -d "$2"; else "$TARWIN" -xf "$(cygpath -w "$1")" -C "$(cygpath -w "$2")"; fi; }
baixar(){ curl -fL --progress-bar -o "$T/$2" "$1/$2"; echo "$3  $T/$2" | sha256sum -c --quiet; }

if [ "$(sed -n 1p .tools/go/VERSION 2>/dev/null)" != go$GO ]; then
  echo "Go $GO"; F=go$GO.linux-amd64.tar.gz; [ $SO = linux ] || F=go$GO.windows-amd64.zip
  H=$(curl -fsSL "https://dl.google.com/go/$F.sha256"); baixar https://dl.google.com/go "$F" "${H:0:64}"
  if [ $SO = linux ]; then tar -xzf "$T/$F" -C "$T"; else abrirzip "$T/$F" "$T"; fi
  rm -rf .tools/go; mv "$T/go" .tools/go
fi
if [ "$(cat .tools/node/versao 2>/dev/null || .tools/node/bin/node -v 2>/dev/null | tr -d v)" != $NODE ]; then
  echo "Node $NODE"; N=node-v$NODE-linux-x64; F=$N.tar.xz; [ $SO = linux ] || { N=node-v$NODE-win-x64; F=$N.zip; }
  U=https://nodejs.org/dist/v$NODE; H=$(curl -fsSL "$U/SHASUMS256.txt" | awk -v f="$F" '$2==f{print $1}'); baixar "$U" "$F" "$H"
  if [ $SO = linux ]; then tar -xJf "$T/$F" -C "$T"
  else abrirzip "$T/$F" "$T"; mkdir -p "$T/$N/bin" "$T/$N/lib"; mv "$T/$N/node.exe" "$T/$N/bin/"; mv "$T/$N/node_modules" "$T/$N/lib/"; fi
  echo $NODE > "$T/$N/versao"; rm -rf .tools/node; mv "$T/$N" .tools/node
fi
export PATH="$PWD/.tools/node/bin:$PATH"; NPM=.tools/node/lib/node_modules/npm/bin/npm-cli.js
for d in ui lsp; do echo "Bibliotecas de $d"; node "$NPM" ci --prefix $d --no-audit --no-fund --loglevel=error; done
if [ $SO = win ] && [ ! -f assets/en.dic ]; then # em Linux usa-se o dicionário do sistema
  node "$NPM" pack --silent --pack-destination "$T" dictionary-en@4.0.0 >/dev/null; tar -xzf "$T"/dictionary-en-*.tgz -C "$T"
  cp "$T/package/index.aff" assets/en.aff; cp "$T/package/index.dic" assets/en.dic
fi
./construir.sh
echo; echo "Pronto. Para abrir: ./fodasecode"
