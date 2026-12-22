package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Masterminds/semver/v3"
)

func pastaNvm() string {
	return nvmSistema()
}
func versoesNode() []*semver.Version {
	es, _ := os.ReadDir(versoesNvm())
	var l []*semver.Version
	for _, e := range es {
		if v, err := semver.NewVersion(e.Name()); err == nil {
			l = append(l, v)
		}
	}
	sort.Slice(l, func(i, j int) bool { return l[i].GreaterThan(l[j]) })
	return l
}
func binNode(v *semver.Version) string {
	return filepath.Join(versoesNvm(), "v"+v.String(), subBin)
}

var nodeUma sync.Once
var nodeV *semver.Version
var nodeNpm string

func nodeSistema() (*semver.Version, string) {
	nodeUma.Do(func() {
		p, err := exec.LookPath("node")
		if err != nil {
			return
		}
		ctx, parar := context.WithTimeout(context.Background(), 5*time.Second)
		defer parar()
		if b, err := comandoCtx(ctx, p, "-v").Output(); err == nil {
			nodeV, _ = semver.NewVersion(strings.TrimSpace(string(b)))
		}
		if r, err := filepath.EvalSymlinks(p); err == nil {
			p = r
		}
		nodeNpm = npmDe(filepath.Dir(p))
	})
	return nodeV, nodeNpm
}

type pacote struct {
	Engines         map[string]string `json:"engines"`
	Volta           map[string]string `json:"volta"`
	PackageManager  string            `json:"packageManager"`
	Scripts         map[string]string `json:"scripts"`
	Dependencies    map[string]string `json:"dependencies"`
	DevDependencies map[string]string `json:"devDependencies"`
}

func lerPacote(dir string) *pacote {
	b, err := os.ReadFile(filepath.Join(dir, "package.json"))
	if err != nil {
		return nil
	}
	p := &pacote{}
	json.Unmarshal(b, p) // campos com formatos invulgares ficam vazios
	return p
}
func (p *pacote) dep(n string) string {
	if v, ok := p.Dependencies[n]; ok {
		return v
	}
	return p.DevDependencies[n]
}

// Versões de Node suportadas por cada framework, para projetos que não as declaram.
var tabelaNode = []struct{ pkg, versao, node string }{
	{"@angular/core", "^21", "^20.19.0 || ^22.12.0 || >=24.0.0"},
	{"@angular/core", "^20", "^20.19.0 || ^22.12.0 || >=24.0.0"},
	{"@angular/core", "^19", "^18.19.1 || ^20.11.1 || ^22.0.0"},
	{"@angular/core", "^18", "^18.19.1 || ^20.11.1 || ^22.0.0"},
	{"@angular/core", "^17", "^18.13.0 || ^20.9.0"},
	{"@angular/core", "^16", "^16.14.0 || ^18.10.0"},
	{"@angular/core", "^15", "^14.20.0 || ^16.13.0 || ^18.10.0"},
	{"@angular/core", "^14", "^14.15.0 || ^16.10.0"},
	{"@angular/core", "^13", "^12.20.0 || ^14.15.0 || ^16.10.0"},
	{"@angular/core", "^12", "^12.14.1 || ^14.15.0"},
	{"vite", "^8", "^20.19.0 || >=22.12.0"},
	{"vite", "^7", "^20.19.0 || >=22.12.0"},
	{"vite", "^6", "^18.0.0 || ^20.0.0 || >=22.0.0"},
	{"vite", "^5", "^18.0.0 || >=20.0.0"},
	{"vite", "^4", "^14.18.0 || >=16.0.0"},
	{"next", "^16", ">=20.9.0"},
	{"next", "^15", ">=18.18.0"},
	{"next", "^14", ">=18.17.0"},
	{"next", "^13", ">=16.8.0"},
	{"@vue/cli-service", "^4", ">=8.9.0 <17.0.0"},
	{"react-scripts", "^4", ">=10.0.0 <17.0.0"},
}
var primeiroNumero = regexp.MustCompile(`\d+(\.\d+)*`)

type infoNode struct {
	Pasta      string            `json:"pasta"`
	TemPacote  bool              `json:"temPacote"`
	Nvm        bool              `json:"nvm"`
	Instaladas []string          `json:"instaladas"`
	Omissao    string            `json:"omissao"`
	Exigida    string            `json:"exigida"`
	Origem     string            `json:"origem"`
	Usada      string            `json:"usada"`
	Npm        string            `json:"npm"`
	Gestor     string            `json:"gestor"`
	Fixada     bool              `json:"fixada"`
	Satisfeita bool              `json:"satisfeita"`
	Instalar   string            `json:"instalar"`
	Problemas  []problema        `json:"problemas"`
	Scripts    map[string]string `json:"scripts"`
	bin        string
}
type problema struct {
	Texto string `json:"texto"`
	Acao  string `json:"acao"`
}

func npmDe(bin string) string {
	b, err := os.ReadFile(filepath.Join(bin, npmRel, "node_modules", "npm", "package.json"))
	if err != nil && bin == "/usr/bin" { // onde o Ubuntu e o Debian guardam o npm
		b, _ = os.ReadFile("/usr/share/nodejs/npm/package.json")
	}
	var p struct{ Version string }
	json.Unmarshal(b, &p)
	return p.Version
}

// Procura .nvmrc / package.json na pasta e nas de cima, sem sair da pasta pessoal.
func raizNode(dir string) string {
	casa := casa()
	for d := dir; len(d) > 1 && d != casa; d = acima(d) {
		for _, f := range []string{"package.json", ".nvmrc", ".node-version"} {
			if _, err := os.Stat(filepath.Join(d, f)); err == nil {
				return d
			}
		}
	}
	return ""
}

// Nomes das versões LTS do Node. O “*” é a mais recente.
var ltsNode = map[string]string{"argon": "4", "boron": "6", "carbon": "8", "dubnium": "10", "erbium": "12", "fermium": "14", "gallium": "16", "hydrogen": "18", "iron": "20", "jod": "22", "krypton": "24", "*": "24"}

// especNode traduz o que se escreve num .nvmrc ou no alias por omissão do nvm (“lts/*”, “lts/jod”, “node”, “v20”)
// para um intervalo de versões. Os alias podem apontar uns para os outros.
func especNode(n string, alias func(string) string) string {
	for range 8 {
		n = strings.TrimSpace(n)
		if n == "node" || n == "stable" || n == "latest" {
			return "*"
		}
		nome, lts := strings.CutPrefix(strings.ToLower(n), "lts/")
		if v := ltsNode[nome]; lts && v != "" && nome != "*" {
			return v
		}
		if n == "" || strings.Contains(n, "..") || primeiroNumero.FindStringIndex(n) != nil && !lts {
			break
		}
		v := alias(n)
		if v == "" || v == n {
			if lts && ltsNode[nome] != "" {
				return ltsNode[nome]
			}
			break
		}
		n = v
	}
	return strings.TrimPrefix(n, "v")
}

// nodeAInstalar escolhe a LTS mais recente que serve; se nenhuma servir, a versão escrita no pedido.
func nodeAInstalar(c *semver.Constraints, pedido string) string {
	for m := 24; m >= 4; m -= 2 {
		if c.Check(semver.New(uint64(m), 999, 999, "", "")) {
			return strconv.Itoa(m)
		}
	}
	l := strings.Split(pedido, "||")
	return primeiroNumero.FindString(l[len(l)-1])
}

func detetarNode(dir string) infoNode {
	i := infoNode{Pasta: filepath.ToSlash(dir), Problemas: []problema{}, Instaladas: []string{}, Scripts: map[string]string{}, Satisfeita: true}
	vs := versoesNode()
	for _, v := range vs {
		i.Instaladas = append(i.Instaladas, v.String())
	}
	_, err := os.Stat(filepath.Join(pastaNvm(), nvmProg))
	i.Nvm = err == nil
	escolher := func(spec string) *semver.Version {
		c, err := semver.NewConstraint(spec)
		if err != nil {
			return nil
		}
		for _, v := range vs {
			if c.Check(v) {
				return v
			}
		}
		return nil
	}
	alias := func(n string) string {
		b, _ := os.ReadFile(filepath.Join(pastaNvm(), "alias", n))
		return strings.TrimSpace(string(b))
	}
	omissao := escolher(especNode(omissaoNvm(alias), alias))
	if omissao == nil && len(vs) > 0 {
		omissao = vs[0]
	}
	if omissao != nil {
		i.Omissao = omissao.String()
	}
	usada := omissao
	raiz := raizNode(dir)
	var p *pacote
	if raiz != "" {
		i.Pasta = raiz
		p = lerPacote(raiz)
		for _, f := range []string{".nvmrc", ".node-version"} {
			if b, err := os.ReadFile(filepath.Join(raiz, f)); err == nil {
				linha := strings.TrimSpace(strings.SplitN(string(b), "\n", 2)[0])
				linha, _, _ = strings.Cut(linha, "#")
				spec := especNode(linha, alias)
				if spec == "" {
					continue
				}
				i.Exigida, i.Origem, i.Fixada = spec, f, true
				break
			}
		}
	}
	if p != nil {
		i.TemPacote = true
		if p.Scripts != nil {
			i.Scripts = p.Scripts
		}
		if i.Exigida == "" && p.Volta["node"] != "" {
			i.Exigida, i.Origem = p.Volta["node"], "volta"
		}
		if i.Exigida == "" && p.Engines["node"] != "" {
			i.Exigida, i.Origem = p.Engines["node"], "engines no package.json"
		}
		if i.Exigida == "" {
			for _, t := range tabelaNode {
				d := primeiroNumero.FindString(p.dep(t.pkg))
				v, err := semver.NewVersion(d)
				if err != nil {
					continue
				}
				if c, _ := semver.NewConstraint(t.versao); c.Check(v) {
					i.Exigida, i.Origem = t.node, fmt.Sprintf("compatível com %s %d", t.pkg, v.Major())
					break
				}
			}
		}
		i.Gestor = "npm"
		for f, g := range map[string]string{"pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "bun.lockb": "bun"} {
			if _, err := os.Stat(filepath.Join(raiz, f)); err == nil {
				i.Gestor = g
			}
		}
		if p.PackageManager != "" {
			i.Gestor = strings.SplitN(p.PackageManager, "@", 2)[0]
		}
	}
	if i.Exigida != "" {
		// Se a versão por omissão já serve, mantém-se; senão usa-se a mais recente compatível.
		c, err := semver.NewConstraint(i.Exigida)
		if err != nil {
			i.Problemas = append(i.Problemas, problema{"Não percebi a versão de Node pedida (“" + i.Exigida + "”). Está a ser usada a versão por omissão.", ""})
		} else if omissao == nil || !c.Check(omissao) {
			if v := escolher(i.Exigida); v != nil {
				usada = v
			} else {
				i.Satisfeita = false
				i.Instalar = nodeAInstalar(c, i.Exigida)
				i.Problemas = append(i.Problemas, problema{"Este projeto precisa do Node " + i.Exigida + ", que não está instalado.", "instalar"})
			}
		}
	}
	if usada == nil && len(vs) == 0 { // sem nvm: o Node que estiver instalado no computador
		if v, npm := nodeSistema(); v != nil {
			i.Usada, i.Npm = v.String(), npm
			if c, err := semver.NewConstraint(i.Exigida); i.Exigida != "" && err == nil {
				i.Satisfeita = c.Check(v)
				i.Problemas = []problema{}
				if !i.Satisfeita {
					i.Problemas = append(i.Problemas, problema{"Este projeto precisa do Node " + i.Exigida + ", mas o instalado é o " + v.String() + ".", ""})
				}
			}
		}
	}
	if usada != nil {
		i.Usada, i.bin = usada.String(), binNode(usada)
		i.Npm = npmDe(i.bin)
	}
	if p != nil {
		// Um package-lock v2/v3 lido por um npm 6 é reescrito e dá conflitos.
		if b, err := os.ReadFile(filepath.Join(raiz, "package-lock.json")); err == nil && i.Gestor == "npm" {
			m := regexp.MustCompile(`"lockfileVersion":\s*(\d+)`).FindSubmatch(b[:min(len(b), 2000)])
			if m != nil && m[1][0] == '3' && strings.HasPrefix(i.Npm, "6.") {
				trocada := false
				for _, v := range vs {
					n := npmDe(binNode(v))
					c, err := semver.NewConstraint(i.Exigida)
					serve := i.Exigida == "" || (err == nil && c.Check(v))
					if serve && n != "" && !strings.HasPrefix(n, "6.") && !i.Fixada {
						usada, trocada = v, true
						i.Usada, i.bin, i.Npm = v.String(), binNode(v), n
						i.Origem = strings.TrimPrefix(i.Origem+" e package-lock v3 (precisa de npm 7+)", " e ")
						break
					}
				}
				if !trocada {
					i.Problemas = append(i.Problemas, problema{"O package-lock.json é da versão 3, mas o npm " + i.Npm + " só entende a versão 1. Use um Node com npm 7 ou mais recente.", ""})
				}
			}
		}
		if len(p.Dependencies)+len(p.DevDependencies) > 0 {
			if _, err := os.Stat(filepath.Join(raiz, "node_modules")); err != nil {
				i.Problemas = append(i.Problemas, problema{"As dependências ainda não estão instaladas.", "dependencias"})
			}
		}
	}
	if b, err := os.ReadFile(filepath.Join(casa(), ".npmrc")); !emWindows && err == nil && conflitoNpmrc.Match(b) {
		i.Problemas = append(i.Problemas, problema{"O ~/.npmrc define “prefix” ou “globalconfig”, o que é incompatível com o nvm.", "npmrc"})
	}
	return i
}

var conflitoNpmrc = regexp.MustCompile(`(?m)^\s*(prefix|globalconfig)\s*=`)

// Ambiente dos processos lançados: PATH com o Node certo e o venv do projeto, se existir.
func ambiente(dir string) []string {
	i := detetarNode(dir)
	nvmBin := versoesNvm() + string(filepath.Separator)
	var ps []string
	extra := []string{}
	for d, casa := dir, casa(); len(d) > 1 && d != casa; d = acima(d) {
		achou := false
		for _, v := range []string{".venv", "venv"} {
			if _, err := os.Stat(filepath.Join(d, v, venvBin, "python"+exeSuf)); err == nil {
				ps = append(ps, filepath.Join(d, v, venvBin))
				extra = append(extra, "VIRTUAL_ENV="+filepath.Join(d, v))
				achou = true
				break
			}
		}
		if achou {
			break
		}
	}
	if i.bin != "" {
		ps = append(ps, i.bin)
		extra = append(extra, "NVM_BIN="+i.bin)
	}
	for _, p := range filepath.SplitList(os.Getenv("PATH")) {
		if nvmBin == string(filepath.Separator) || !strings.HasPrefix(p, nvmBin) {
			ps = append(ps, p)
		}
	}
	env := []string{"PATH=" + strings.Join(ps, string(os.PathListSeparator))}
	for _, e := range os.Environ() {
		k := strings.SplitN(e, "=", 2)[0]
		if emWindows {
			k = strings.ToUpper(k)
		}
		// Variáveis de uma sessão do Claude Code ou do VS Code não devem passar para os filhos.
		if k == "PATH" || k == "NVM_BIN" || k == "VIRTUAL_ENV" || k == "CLAUDECODE" || strings.HasPrefix(k, "CLAUDE_CODE_") || strings.HasPrefix(k, "VSCODE_") || k == "ELECTRON_RUN_AS_NODE" {
			continue
		}
		env = append(env, e)
	}
	return append(env, extra...)
}

func apiNode(w http.ResponseWriter, r *http.Request) {
	responder(w, detetarNode(r.URL.Query().Get("c")))
}
func apiNodeFixar(w http.ResponseWriter, r *http.Request) {
	var q struct{ Pasta, Versao string }
	if !ler(w, r, &q) {
		return
	}
	if _, err := semver.NewVersion(q.Versao); err != nil {
		falhar(w, 400, "versão inválida")
		return
	}
	terminar(w, gravarAtomico(filepath.Join(q.Pasta, ".nvmrc"), []byte("v"+strings.TrimPrefix(q.Versao, "v")+"\n"), 0o644))
}

// Comenta as linhas em conflito, depois de guardar uma cópia.
func apiNodeNpmrc(w http.ResponseWriter, r *http.Request) {
	c := filepath.Join(casa(), ".npmrc")
	b, err := os.ReadFile(c)
	if err == nil {
		err = os.WriteFile(c+".fodasecode-"+time.Now().Format("20060102-150405"), b, 0o600)
	}
	if err == nil {
		err = gravarAtomico(c, conflitoNpmrc.ReplaceAllFunc(b, func(m []byte) []byte {
			return append([]byte("; "), bytes.TrimLeft(m, " \t\r\n")...)
		}), 0o600)
	}
	terminar(w, err)
}

// ---------- frameworks ----------

type framework struct {
	Nome   string `json:"nome"`
	Icone  string `json:"icone"`
	Versao string `json:"versao"`
	Pasta  string `json:"pasta"`
}

var fwNode = [][3]string{ // pacote, nome, ícone; os mais específicos primeiro
	{"next", "Next.js", "nextjs"}, {"nuxt", "Nuxt", "nuxt"}, {"@angular/core", "Angular", "angular"}, {"@sveltejs/kit", "SvelteKit", "svelte"},
	{"@nestjs/core", "NestJS", "nestjs"}, {"astro", "Astro", "astro"}, {"@ionic/core", "Ionic", "ionic"}, {"@ionic/vue", "Ionic", "ionic"}, {"@ionic/angular", "Ionic", "ionic"},
	{"react-native", "React Native", "reactnative"}, {"electron", "Electron", "electron"}, {"vue", "Vue", "vuejs"}, {"react", "React", "react"}, {"svelte", "Svelte", "svelte"},
	{"solid-js", "Solid", "solidjs"}, {"express", "Express", "express"}, {"fastify", "Fastify", "fastify"}, {"vite", "Vite", "vitejs"}, {"tailwindcss", "Tailwind CSS", "tailwindcss"},
	{"bootstrap", "Bootstrap", "bootstrap"}, {"jquery", "jQuery", "jquery"}, {"typescript", "TypeScript", "typescript"},
}
var implica = map[string][]string{"Next.js": {"React"}, "Nuxt": {"Vue", "Vite"}, "SvelteKit": {"Svelte", "Vite"}, "React Native": {"React"}, "NestJS": {"Express"}}
var fwPhp = [][3]string{{"laravel/framework", "Laravel", "laravel"}, {"symfony/framework-bundle", "Symfony", "symfony"}, {"cakephp/cakephp", "CakePHP", "cakephp"},
	{"codeigniter4/framework", "CodeIgniter", "codeigniter"}, {"yiisoft/yii2", "Yii", "yii"}, {"slim/slim", "Slim", "php"}, {"livewire/livewire", "Livewire", "livewire"}}
var fwPy = [][3]string{{"django", "Django", "django"}, {"fastapi", "FastAPI", "fastapi"}, {"flask", "Flask", "flask"}, {"streamlit", "Streamlit", "streamlit"}}

func fwPasta(dir, rel string) []framework {
	out := []framework{}
	por := func(n, i, v string) {
		for _, f := range out {
			if f.Nome == n {
				return
			}
		}
		out = append(out, framework{n, i, primeiroNumero.FindString(v), rel})
	}
	lerF := func(n string) string { b, _ := os.ReadFile(filepath.Join(dir, n)); return string(b) }
	existe := func(n string) bool { _, err := os.Stat(filepath.Join(dir, n)); return err == nil }
	if p := lerPacote(dir); p != nil {
		saltar := map[string]bool{}
		for _, f := range fwNode {
			if v := p.dep(f[0]); v != "" && !saltar[f[1]] {
				por(f[1], f[2], v)
				for _, s := range implica[f[1]] {
					saltar[s] = true
				}
			}
		}
		if len(out) == 0 {
			por("Node.js", "nodejs", "")
		}
	}
	if s := lerF("composer.json"); s != "" {
		var c struct{ Require map[string]string }
		json.Unmarshal([]byte(s), &c)
		n := len(out)
		for _, f := range fwPhp {
			if v := c.Require[f[0]]; v != "" {
				por(f[1], f[2], v)
			}
		}
		if len(out) == n {
			por("PHP", "php", c.Require["php"])
		}
	} else if existe("index.php") {
		por("PHP", "php", "")
	}
	py := strings.ToLower(lerF("requirements.txt") + "\n" + lerF("pyproject.toml") + "\n" + lerF("Pipfile"))
	if strings.TrimSpace(py) != "" || existe("manage.py") {
		n := len(out)
		for _, f := range fwPy {
			if m := regexp.MustCompile(`(?m)(?:^|["'\s])` + f[0] + `(?:\[[^\]]*\])?\s*(?:[=~><!^"' ]+(\d[\d.]*))?(?:$|["'\s,;=<>~!])`).FindStringSubmatch(py); m != nil {
				por(f[1], f[2], m[1])
			}
		}
		if len(out) == n {
			por("Python", "python", "")
		}
	}
	for _, f := range [][3]string{{"go.mod", "Go", "go"}, {"Cargo.toml", "Rust", "rust"}, {"pubspec.yaml", "Flutter", "flutter"}, {"Gemfile", "Ruby", "ruby"}, {"build.gradle", "Gradle", "gradle"}, {"build.gradle.kts", "Gradle", "gradle"}} {
		if s := lerF(f[0]); s != "" {
			if f[0] == "Gemfile" && strings.Contains(s, "rails") {
				por("Rails", "rails", "")
			} else {
				por(f[1], f[2], "")
			}
		}
	}
	if s := lerF("pom.xml"); s != "" {
		if strings.Contains(s, "spring-boot") {
			por("Spring Boot", "spring", "")
		} else {
			por("Java", "java", "")
		}
	}
	for _, f := range []string{"docker-compose.yml", "docker-compose.yaml", "compose.yaml", "compose.yml", "Dockerfile"} {
		if existe(f) {
			por("Docker", "docker", "")
			break
		}
	}
	return out
}

// Vê a raiz e até dois níveis abaixo (projetos com pastas como backend/ e frontend/).
func apiFrameworks(w http.ResponseWriter, r *http.Request) {
	responder(w, frameworksDe(r.URL.Query().Get("c")))
}
func frameworksDe(raiz string) []framework {
	out := fwPasta(raiz, "")
	var ver func(rel string, n int)
	ver = func(rel string, n int) {
		es, _ := os.ReadDir(filepath.Join(raiz, rel))
		for _, e := range es {
			if e.IsDir() && !strings.HasPrefix(e.Name(), ".") && !ignorar[e.Name()] && e.Name() != "plugins" && e.Name() != "public" && e.Name() != "webroot" && len(out) < 14 {
				s := juntar(rel, e.Name())
				for _, f := range fwPasta(filepath.Join(raiz, s), s) {
					repetido := false
					for _, o := range out {
						repetido = repetido || o.Nome == f.Nome
					}
					if !repetido {
						out = append(out, f)
					}
				}
				if n > 1 {
					ver(s, n-1)
				}
			}
		}
	}
	if len(out) < 4 {
		ver("", 2)
	}
	return out
}
