#!/usr/bin/env bash
# Prepara uma versão para enviar. Uso: distribuir/empacotar.sh 1.0.0 "O que há de novo"
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."; V=${1:?falta a versão, por exemplo 1.0.0}; N=${2:-}
[[ $V =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "A versão tem de ser do género 1.0.0" >&2; exit 1; }
S=distribuir/saida/$V; CHAVE=${FODASECODE_CHAVE:-$HOME/.config/fodasecode/chave-de-assinatura}
END=${FODASECODE_ENDERECO:-$(grep -v '^#' distribuir/endereco.txt 2>/dev/null | head -1 || true)}
export PATH="$PWD/.tools/go/bin:$PWD/.tools/node/bin:$PATH" GOPATH="$PWD/.tools/gopath" GOCACHE="$PWD/.tools/gocache" GOFLAGS=-modcacherw CGO_LDFLAGS_ALLOW='-l:.*'
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; rm -rf "$S"; mkdir -p "$S" "$T/app/assets" "$T/app/ui" "$T/f/.tools/node/bin" "$T/f/.tools/node/lib/node_modules" "$T/f/lsp" "$T/f/ui/node_modules/@typescript"
PUB=$(go run ./distribuir/assinar chave "$CHAVE")
ui/node_modules/.bin/tsc -p ui; node ui/build.mjs
go build -trimpath -ldflags "-s -w -X main.versao=$V -X main.enderecoAtual=$END -X main.chavePublica=$PUB" -o "$T/app/fodasecode" .

# Ferramentas: só mudam quando mudam as versões; o identificador vem do conteúdo.
cp .tools/node/bin/node "$T/f/.tools/node/bin/"; cp .tools/node/LICENSE "$T/f/.tools/node/"; cp -r .tools/node/lib/node_modules/npm "$T/f/.tools/node/lib/node_modules/"
cp -r ui/node_modules/@typescript/typescript-linux-x64 "$T/f/ui/node_modules/@typescript/"
# O Intelephense não vai no pacote: a licença não o permite.
cp lsp/package.json lsp/package-lock.json "$T/f/lsp/"; (cd "$T/f/lsp"; node -e 'const f=require("fs"),p=JSON.parse(f.readFileSync("package.json"));delete p.dependencies.intelephense;f.writeFileSync("package.json",JSON.stringify(p))')
cp -r lsp/node_modules "$T/f/lsp/node_modules"
(cd "$T/f/lsp" && node "$OLDPWD/.tools/node/lib/node_modules/npm/bin/npm-cli.js" prune --offline --ignore-scripts --no-audit --no-fund >/dev/null)
rm -rf "$T/f/lsp/node_modules/.bin"; [ ! -e "$T/f/lsp/node_modules/intelephense" ]; find "$T/f" -name '*.map' -delete; find "$T/f" -type l -delete
F=$(cd "$T/f" && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12)

cp assets/* "$T/app/assets/"; cp -r ui/dist "$T/app/ui/dist"; cp MANUAL.md "$T/app/"; echo "$F" > "$T/app/ferramentas.txt"
# Nos pedaços da interface ficam só os desta compilação.
node -e '
const f=require("fs"),p=require("path"),d=process.argv[1],u=new Set(),v=[p.join(d,"main.js")];while(v.length){const x=v.pop();if(u.has(x)||!f.existsSync(x))continue;u.add(x);for(const m of f.readFileSync(x,"utf8").matchAll(/["\x27](\.{1,2}\/[\w\/.-]+\.js)["\x27]/g))v.push(p.join(p.dirname(x),m[1]))}
let n=0;for(const x of f.readdirSync(p.join(d,"p")))if(!u.has(p.join(d,"p",x))){f.rmSync(p.join(d,"p",x));n++}console.log("Interface: "+u.size+" ficheiros, "+n+" antigos de fora")' "$T/app/ui/dist"
# As licenças das bibliotecas que vão dentro do programa.
{ echo "O FodaSeCode inclui estas bibliotecas, cada uma com a sua licença."; for d in ui/node_modules/* ui/node_modules/@*/* .tools/gopath/pkg/mod/github.com/*/*; do [ "$d" != ui/node_modules/playwright-core ] || continue; l=$(ls "$d"/LICEN[CS]E* 2>/dev/null | head -1) || true; [ -z "$l" ] || { echo; echo "=== ${d#*/node_modules/}"; cat "$l"; }; done; } > "$T/app/LICENCAS.txt"
if grep -rlF "$HOME" "$T/app" | grep .; then echo "Há caminhos deste computador dentro do pacote." >&2; exit 1; fi

pac() { tar -C "$1" --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -cf - . | gzip -n -"$3" > "$2"; }
pac "$T/app" "$S/fodasecode-$V.tgz" 9 & pac "$T/f" "$S/ferramentas-$F.tgz" 6 & wait
V=$V N=$N F=$F S=$S node -e '
const f=require("fs"),c=require("crypto"),{V,N,F,S}=process.env,i=n=>{const b=f.readFileSync(S+"/"+n);return{ficheiro:n,sha256:c.createHash("sha256").update(b).digest("hex"),tamanho:b.length}};
f.writeFileSync(S+"/versao.json",JSON.stringify({versao:V,novidades:N,app:i(`fodasecode-${V}.tgz`),ferramentas:{id:F,...i(`ferramentas-${F}.tgz`)}},null,1))'
go run ./distribuir/assinar "$CHAVE" "$S/versao.json"

# Instalador num só ficheiro: um script com o arquivo agarrado ao fim.
mkdir "$T/i"; cp distribuir/instalar.sh distribuir/desinstalar.sh "$T/i/"; echo "$V" > "$T/i/versao"; echo "$F" > "$T/i/ferramentas.id"; cp "$S/fodasecode-$V.tgz" "$T/i/app.tgz"; cp "$S/ferramentas-$F.tgz" "$T/i/ferramentas.tgz"
R="$S/FodaSeCode-$V.run"
cat > "$R" <<'E'
#!/usr/bin/env bash
# Instalador do FodaSeCode. Correr com: bash FodaSeCode-*.run
set -e
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
L=$(awk '/^__ARQUIVO__$/{print NR+1; exit}' "$0"); tail -n +"$L" "$0" | tar -xf - -C "$T" || { echo "O ficheiro está incompleto. Descarregue-o outra vez." >&2; exit 1; }
bash "$T/instalar.sh"; exit
__ARQUIVO__
E
tar -C "$T/i" --owner=0 --group=0 --numeric-owner -cf - . >> "$R"; chmod +x "$R"
# ---------- Windows ----------
W=.tools/win; mkdir -p "$W"; NV=$(node -v); TV=$(node -p 'require("./ui/node_modules/@typescript/typescript-linux-x64/package.json").version')
[ -f "$W/node-$NV-win-x64.zip" ] || { curl -sfL -o "$W/n.zip" "https://nodejs.org/dist/$NV/node-$NV-win-x64.zip"; echo "$(curl -sfL "https://nodejs.org/dist/$NV/SHASUMS256.txt" | awk -v f="node-$NV-win-x64.zip" '$2==f{print $1}')  $W/n.zip" | sha256sum -c --quiet; mv "$W/n.zip" "$W/node-$NV-win-x64.zip"; }
NPM="$PWD/.tools/node/lib/node_modules/npm/bin/npm-cli.js"
[ -f "$W/typescript-typescript-win32-x64-$TV.tgz" ] || (cd "$W" && node "$NPM" pack --silent "@typescript/typescript-win32-x64@$TV" >/dev/null)
ls "$W"/dictionary-en-*.tgz >/dev/null 2>&1 || (cd "$W" && node "$NPM" pack --silent dictionary-en >/dev/null)
mkdir -p "$T/w"; cp -r "$T/app" "$T/w/app"; rm "$T/w/app/fodasecode"; cp -r "$T/f" "$T/w/ferramentas"
rm -rf "$T/w/ferramentas/.tools/node" "$T/w/ferramentas/ui/node_modules/@typescript/"*; mkdir -p "$T/w/ferramentas/.tools/node/bin" "$T/w/ferramentas/.tools/node/lib/node_modules" "$T/w/ts" "$T/w/dic"
python3 -m zipfile -e "$W/node-$NV-win-x64.zip" "$T/w/n"; N1="$T/w/n/node-$NV-win-x64"; mv "$N1/node.exe" "$T/w/ferramentas/.tools/node/bin/"; mv "$N1/LICENSE" "$T/w/ferramentas/.tools/node/"; mv "$N1/node_modules/npm" "$T/w/ferramentas/.tools/node/lib/node_modules/"
tar -xzf "$W/typescript-typescript-win32-x64-$TV.tgz" -C "$T/w/ts"; mv "$T/w/ts/package" "$T/w/ferramentas/ui/node_modules/@typescript/typescript-win32-x64"
tar -xzf "$(ls "$W"/dictionary-en-*.tgz | tail -1)" -C "$T/w/dic"; cp "$T/w/dic/package/index.aff" "$T/w/app/assets/en.aff"; cp "$T/w/dic/package/index.dic" "$T/w/app/assets/en.dic"; cp "$T/w/dic/package/license" "$T/w/app/assets/en.LICENCA"
find "$T/w/ferramentas" -name '*.map' -delete; find "$T/w/ferramentas" -type l -delete
FW=$(cd "$T/w/ferramentas" && find . -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12); echo "$FW" > "$T/w/app/ferramentas.txt"
(export GOOS=windows GOARCH=amd64 CGO_ENABLED=0
 go build -trimpath -ldflags "-s -w -H=windowsgui -X main.versao=$V -X main.enderecoAtual=$END -X main.chavePublica=$PUB" -o "$T/w/app/fodasecode.exe" .
 cp recursos_windows_amd64.syso distribuir/instalador-windows/; go build -trimpath -ldflags "-s -w" -o "$T/w/desinstalar.exe" ./distribuir/instalador-windows; rm distribuir/instalador-windows/recursos_windows_amd64.syso)
if grep -rlF "$HOME" "$T/w/app" "$T/w/desinstalar.exe" | grep .; then echo "Há caminhos deste computador dentro do pacote." >&2; exit 1; fi
pac "$T/w/app" "$S/fodasecode-windows-$V.tgz" 9 & pac "$T/w/ferramentas" "$S/ferramentas-windows-$FW.tgz" 6 &
echo "$V" > "$T/w/versao"; echo "$FW" > "$T/w/ferramentas.id"
(cd "$T/w" && python3 -c '
import zipfile,os
z=zipfile.ZipFile("i.zip","w",zipfile.ZIP_DEFLATED,compresslevel=6)
for r in ("versao","ferramentas.id","desinstalar.exe"): z.write(r)
for r in ("app","ferramentas"):
    for d,_,fs in os.walk(r):
        for f in fs: z.write(os.path.join(d,f))
z.close()') & wait
cat "$T/w/desinstalar.exe" "$T/w/i.zip" > "$S/FodaSeCode-$V-instalar.exe"
V=$V N=$N F=$FW S=$S node -e '
const f=require("fs"),c=require("crypto"),{V,N,F,S}=process.env,i=n=>{const b=f.readFileSync(S+"/"+n);return{ficheiro:n,sha256:c.createHash("sha256").update(b).digest("hex"),tamanho:b.length}};
f.writeFileSync(S+"/versao-windows.json",JSON.stringify({versao:V,novidades:N,app:i(`fodasecode-windows-${V}.tgz`),ferramentas:{id:F,...i(`ferramentas-windows-${F}.tgz`)}},null,1))'
go run ./distribuir/assinar "$CHAVE" "$S/versao-windows.json"
echo; echo "Versão $V pronta em $S:"; ls -lh "$S" | awk 'NR>1{print "  "$5"  "$9}'
[ -n "$END" ] && echo "Atualizações em: $END" || echo "ATENÇÃO: sem endereço em distribuir/endereco.txt, esta versão não vai receber atualizações sozinha."
