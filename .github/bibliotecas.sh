#!/usr/bin/env bash
# Instala as bibliotecas do sistema nas máquinas do GitHub. Os pacotes ficam em ~/pacotes, guardados entre execuções.
set -euo pipefail
P=$HOME/pacotes; mkdir -p "$P/partial"; L=(libwebkit2gtk-4.1-0 libhunspell-1.7-0); A=(-y --no-install-recommends -o Dir::Cache::Archives="$P" -o APT::Keep-Downloaded-Packages=true -o Acquire::http::Timeout=20)
trazer() { sudo timeout "$1" apt-get update -q && sudo timeout "$1" apt-get install -q --download-only "${A[@]}" "${L[@]}"; }
# Às vezes o servidor da Azure está lentíssimo: passa-se ao servidor principal. O que já foi descarregado aproveita-se.
trazer 90 || { echo "Servidor lento; a trocar"; sudo sed -i '/azure/d' /etc/apt/apt-mirrors.txt; cat /etc/apt/apt-mirrors.txt; trazer 240; }
sudo apt-get install -q "${A[@]}" "${L[@]}"
sudo rm -rf "$P/partial" "$P/lock"; sudo chown -R "$(id -u)" "$P"
