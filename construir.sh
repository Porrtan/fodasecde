#!/usr/bin/env bash
# Compila a interface e o binário. Uso: ./construir.sh [ui|go]
set -e
cd "$(dirname "$(readlink -f "$0")")"
[ -d .tools/go ] && [ -d .tools/node ] || { echo "Corra primeiro ./preparar.sh" >&2; exit 1; }
export PATH="$PWD/.tools/go/bin:$PWD/.tools/node/bin:$PATH"
export GOPATH="$PWD/.tools/gopath" GOCACHE="$PWD/.tools/gocache" GOFLAGS=-modcacherw CGO_LDFLAGS_ALLOW='-l:.*'
SAIDA=fodasecode; LD='-s -w'
case "$(uname -s)" in MINGW*|MSYS*) GOPATH=$(cygpath -w "$GOPATH"); GOCACHE=$(cygpath -w "$GOCACHE"); export CGO_ENABLED=0; SAIDA=fodasecode.exe; LD="$LD -H=windowsgui" ;; esac
[ "$1" = go ] || node ui/build.mjs
[ "$1" = ui ] || go build -trimpath -ldflags "$LD" -o $SAIDA .
