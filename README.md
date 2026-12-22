# FodaSeCode

Editor de código leve para Linux e Windows: motor em Go, interface em TypeScript, uma janela nativa e sem Electron. O que o programa faz está no [manual](MANUAL.md).

## Começar

**1. Instale o que falta no sistema.** Em Ubuntu ou Debian:

```bash
sudo apt install git curl gcc libc6-dev xz-utils libwebkit2gtk-4.1-0 libhunspell-1.7-0
```

Em Fedora:

```bash
sudo dnf install git curl gcc xz webkit2gtk4.1 hunspell
```

Em Windows, instale o [Git para Windows](https://git-scm.com/download/win) e corra os comandos seguintes no **Git Bash**.

**2. Prepare a pasta.** Descarrega o Go, o Node e as bibliotecas só para dentro dela (cerca de 1 GB):

```bash
./preparar.sh
```

**3. Abra:**

```bash
./fodasecode
```

Esta cópia guarda as definições em `dados/`, à parte da versão instalada, e não recebe atualizações.

## Trabalhar

| Comando | Para quê |
|---|---|
| `./construir.sh` | Compila tudo. Com `ui` ou `go`, só essa parte |
| `./verificar.sh` | Tipos, testes e compilação para Windows. Corra antes de enviar. Os testes da interface precisam do Chrome, do Chromium ou do Edge; sem ele, são saltados. O GitHub corre o mesmo em cada envio, em Linux e em Windows |
| `./formatar.sh` | Arruma o código (Prettier e gofmt). O `verificar.sh` recusa código por arrumar |
| `testes/windows.mjs` | Instala, usa, atualiza e desinstala num Windows verdadeiro. Corre sozinho no GitHub (Windows 2022 e 2025). Não o corra no seu computador: instala e desinstala na conta de quem o corre. |
| `./fodasecode -servir -porta 8100` | Abre no navegador em vez da janela, útil para ver a consola |

Cada mudança vai no seu ramo:

```bash
git switch -c o-que-vou-mudar
```

Depois de a enviar, abra um *pull request* para `main`.

## Onde está cada coisa

| Ficheiros | O que fazem |
|---|---|
| `main.go`, `server.go` | Arranque e pedidos da interface |
| `fs.go`, `codificacao.go`, `projetos.go`, `node.go`, `net.go`, `ext.go` | Ficheiros e a sua codificação, projetos, Node, sites e Docker, extensões |
| `proc.go`, `ram.go` | Terminais, servidores de linguagem e proteção da RAM |
| `atualizar.go` | Atualizações |
| `rascunhos.go` | O texto por guardar, para não se perder |
| `*_linux.go`, `*_windows.go`, `caminhos.go` | O que muda entre sistemas |
| `ui/src/` | A interface |
| `*_test.go`, `testes/` | Testes do motor e da interface |
| `distribuir/` | Instaladores e publicação |

**Caminhos em Windows:** a interface vê sempre `/c:/Users/…`. A conversão faz-se em `caminhos.go`; não a repita noutros sítios.

## Lançar versões

Só quem tem a chave de assinatura pode lançar versões. Os passos estão em [distribuir/LEIA-ME.md](distribuir/LEIA-ME.md).
