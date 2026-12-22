#!/usr/bin/env bash
# Publica uma versão já preparada. Uso: distribuir/publicar.sh 1.0.1
# O ramo "main" tem a página e o manual. O ramo "versoes" tem isso e os ficheiros da última versão, e é substituído
# de cada vez, para o repositório não crescer 270 MB por versão.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."; V=${1:?falta a versão, por exemplo 1.0.1}; O=$PWD; S=$O/distribuir/saida/$V
R=$(grep -v '^#' distribuir/endereco.txt | sed -nE 's#^https://raw\.githubusercontent\.com/([^/]+/[^/]+)/versoes/?$#\1#p' | head -1)
[ -n "$R" ] || { echo "Falta o endereço em distribuir/endereco.txt" >&2; exit 1; }
for f in versao.json versao.json.sig versao-windows.json versao-windows.json.sig "FodaSeCode-$V.run" "FodaSeCode-$V-instalar.exe"; do [ -f "$S/$f" ] || { echo "Falta $f. Corra primeiro distribuir/empacotar.sh $V" >&2; exit 1; }; done
[ -z "$(find "$S" -size +99M)" ] || { echo "O GitHub não aceita ficheiros com mais de 100 MB." >&2; exit 1; }
! grep -rqF -- "$(cat "$HOME/.config/fodasecode/chave-de-assinatura")" "$S" || { echo "A chave de assinatura está num ficheiro. Nada foi enviado." >&2; exit 1; }
case "$(git remote get-url origin 2>/dev/null || true)" in *"$R"|*"$R.git") echo "$R é o repositório do código. Os instaladores têm de ir para outro." >&2; exit 1 ;; esac
# Este comando substitui a página e o ramo "versoes": nunca pode correr contra o repositório privado do código.
curl -sf -o /dev/null "https://api.github.com/repos/$R" || { echo "github.com/$R não existe ou não é público. As atualizações precisam de um repositório público só para os instaladores." >&2; exit 1; }
export GIT_SSH_COMMAND="ssh -i $HOME/.ssh/id_ed25519_porrtan -o IdentitiesOnly=yes -o UserKnownHostsFile=$HOME/.ssh/known_hosts_porrtan -o BatchMode=yes"
export GIT_AUTHOR_NAME=Porrtan GIT_COMMITTER_NAME=Porrtan GIT_AUTHOR_EMAIL=126784086+Porrtan@users.noreply.github.com; export GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; M=(-m "FodaSeCode $V"); [ -z "${RODAPE:-}" ] || M+=(-m "$RODAPE")
git init -q -b versoes "$T/v"; cp "$S"/* "$T/v/"; cd "$T/v"
pagina(){ sed "s#@V@#$V#g;s#@R@#$R#g" "$O/distribuir/pagina.md" > README.md; cp "$O/MANUAL.md" .; }; pagina; git config core.compression 0; git add -A; git commit -q "${M[@]}"
git init -q -b main "$T/m"; cd "$T/m"; git remote add origin "git@github.com:$R.git"
enviar(){ git -C "$T/v" push -q --force "git@github.com:$R.git" versoes; }
# O primeiro ramo a chegar a um repositório vazio fica como página inicial: aí o "main" vai antes. Depois, vão antes os ficheiros.
TEM=$(git ls-remote --heads origin main); [ -z "$TEM" ] || enviar
if [ -n "$TEM" ]; then git fetch -q origin main; git reset -q --hard origin/main; fi
pagina; git add README.md MANUAL.md
git diff --cached --quiet || { git commit -q "${M[@]}"; git push -q origin main; }
[ -n "$TEM" ] || enviar
echo "Publicado em https://github.com/$R"
