#!/usr/bin/env bash
# Arruma o código da interface, dos testes e do motor.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
export PATH="$PWD/.tools/go/bin:$PWD/.tools/node/bin:$PATH"
node lsp/node_modules/prettier/bin/prettier.cjs --log-level warn --write "ui/src/**/*.{ts,css}" ui/build.mjs "testes/*.mjs"
gofmt -w *.go distribuir
