#!/usr/bin/env bash
# Verifica o código antes de enviar: tipos da interface, análise e testes do Go, compilação para Windows,
# e testes da interface num Chrome, Chromium ou Edge sem janela (outro navegador indica-se em NAVEGADOR).
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
export PATH="$PWD/.tools/go/bin:$PWD/.tools/node/bin:$PATH" GOPATH="$PWD/.tools/gopath" GOCACHE="$PWD/.tools/gocache" GOFLAGS=-modcacherw CGO_LDFLAGS_ALLOW='-l:.*'
case "$(uname -s)" in MINGW*|MSYS*) GOPATH=$(cygpath -w "$GOPATH"); GOCACHE=$(cygpath -w "$GOCACHE"); export CGO_ENABLED=0 ;; esac
node ui/node_modules/typescript/bin/tsc -p ui
node lsp/node_modules/prettier/bin/prettier.cjs --log-level warn --check "ui/src/**/*.{ts,css}" ui/build.mjs "testes/*.mjs" || { echo "Por formatar: corra ./formatar.sh" >&2; exit 1; }
m=$(gofmt -l *.go distribuir); [ -z "$m" ] || { echo "Por formatar (corra gofmt -w): $m" >&2; exit 1; }
go vet ./...; go test ./...
GOOS=windows CGO_ENABLED=0 go vet . ./distribuir/instalador-windows
./construir.sh; node --test --test-reporter=spec testes/*.test.mjs
echo "Está tudo bem."
