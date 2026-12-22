// Projetos guardados: ramo, tipo, ficheiros compose, backends próximos e janelas abertas.
package main

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type infoProjeto struct {
	Existe  bool     `json:"existe"`
	Ramo    string   `json:"ramo"`
	Tipo    string   `json:"tipo"` // front, back, ambos ou vazio
	Icone   string   `json:"icone"`
	Aberto  bool     `json:"aberto"` // noutra janela
	Auto    string   `json:"auto"`   // ficheiro compose escolhido sem perguntar
	Compose []string `json:"compose"`
}

var fwFront = map[string]bool{"Next.js": true, "Nuxt": true, "Angular": true, "SvelteKit": true, "Astro": true, "Ionic": true, "React Native": true, "Electron": true, "Vue": true, "React": true, "Svelte": true, "Solid": true, "Flutter": true}
var fwNeutro = map[string]bool{"Node.js": true, "Vite": true, "Tailwind CSS": true, "Bootstrap": true, "jQuery": true, "TypeScript": true, "Docker": true, "Gradle": true, "Livewire": true}

func tipoProjeto(fs []framework) (tipo, icone string) {
	front, back := "", ""
	for _, f := range fs {
		if fwFront[f.Nome] {
			if front == "" {
				front = f.Icone
			}
		} else if !fwNeutro[f.Nome] && back == "" {
			back = f.Icone
		}
	}
	switch {
	case front != "" && back != "":
		// Laravel com Vue na mesma pasta conta como backend no ícone.
		return "ambos", back
	case front != "":
		return "front", front
	case back != "":
		return "back", back
	case len(fs) > 0:
		return "", fs[0].Icone
	}
	return "", ""
}

// raizGit devolve a pasta do repositório que contém c, ou "".
func raizGit(c string) string {
	for d, casa := c, casa(); len(d) > 1 && d != casa; d = acima(d) {
		if _, err := os.Stat(juntar(d, ".git")); err == nil {
			return d
		}
	}
	return ""
}

// ramoDe lê o HEAD diretamente: é imediato, mesmo com muitos projetos na lista.
func ramoDe(raiz string) string {
	if raiz == "" {
		return ""
	}
	g := juntar(raiz, ".git")
	if st, err := os.Stat(g); err == nil && !st.IsDir() { // submódulo ou worktree
		b, _ := os.ReadFile(g)
		p := strings.TrimSpace(strings.TrimPrefix(string(b), "gitdir:"))
		if !filepath.IsAbs(p) {
			p = juntar(raiz, p)
		}
		g = p
	}
	b, err := os.ReadFile(juntar(g, "HEAD"))
	if err != nil {
		return ""
	}
	s := strings.TrimSpace(string(b))
	if r, ok := strings.CutPrefix(s, "ref: refs/heads/"); ok {
		return r
	}
	if len(s) > 7 {
		return "commit " + s[:7]
	}
	return s
}

var nomesCompose = []string{"compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"}
var eCompose = regexp.MustCompile(`(?i)compose[\w.-]*\.ya?ml$`)

// composeDe procura na pasta, em docker/ e nas pastas acima até à raiz do repositório.
func composeDe(c, raiz string) (auto string, todos []string) {
	todos = []string{}
	junta := func(d string) {
		es, _ := os.ReadDir(d)
		for _, e := range es {
			p := juntar(d, e.Name())
			if !e.IsDir() && eCompose.MatchString(e.Name()) && !strings.Contains(e.Name(), "override") {
				novo := true
				for _, t := range todos {
					novo = novo && t != p
				}
				if novo {
					todos = append(todos, p)
				}
			}
		}
	}
	if raiz == "" {
		raiz = c
	}
	for d := c; ; d = acima(d) {
		for _, s := range []string{"", "docker", ".docker"} {
			p := juntar(d, s)
			for _, n := range nomesCompose {
				if _, err := os.Stat(juntar(p, n)); err == nil && auto == "" {
					auto = juntar(p, n)
				}
			}
			junta(p)
		}
		if d == raiz || acima(d) == "" {
			break
		}
	}
	es, _ := os.ReadDir(raiz)
	for _, e := range es {
		if e.IsDir() && !ignorar[e.Name()] {
			junta(juntar(raiz, e.Name()))
		}
	}
	return
}

func infoDe(c string, abertos map[string]bool) infoProjeto {
	i := infoProjeto{Compose: []string{}, Aberto: abertos[c]}
	if st, err := os.Stat(c); err != nil || !st.IsDir() {
		return i
	}
	i.Existe = true
	r := raizGit(c)
	i.Ramo = ramoDe(r)
	i.Tipo, i.Icone = tipoProjeto(frameworksDe(c))
	i.Auto, i.Compose = composeDe(c, r)
	return i
}

func apiProjetosInfo(w http.ResponseWriter, r *http.Request) {
	var q struct{ Caminhos []string }
	if !ler(w, r, &q) {
		return
	}
	ab, out := projetosAbertos(), map[string]infoProjeto{}
	for _, c := range q.Caminhos {
		out[c] = infoDe(c, ab)
	}
	responder(w, out)
}

type backend struct {
	Caminho string `json:"caminho"`
	Ramo    string `json:"ramo"`
	Icone   string `json:"icone"`
	Aberto  bool   `json:"aberto"`
	Mesmo   bool   `json:"mesmo"` // está no mesmo repositório
}

// apiProjetosBackends sugere backends: primeiro no mesmo repositório, depois nas pastas vizinhas
// dos projetos conhecidos. Só vê um nível, por isso não percorre o disco.
func apiProjetosBackends(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Caminho    string
		Conhecidos []string
	}
	if !ler(w, r, &q) {
		return
	}
	ab, visto, out := projetosAbertos(), map[string]bool{q.Caminho: true}, []backend{}
	raiz := raizGit(q.Caminho)
	tenta := func(c string, fs []framework) bool {
		if visto[c] {
			return false
		}
		visto[c] = true
		t, ic := tipoProjeto(fs)
		if t != "back" && t != "ambos" {
			return false
		}
		g := raizGit(c)
		out = append(out, backend{c, ramoDe(g), ic, ab[c], raiz != "" && g == raiz})
		return true
	}
	dentro := func(p string) bool { return strings.HasPrefix(q.Caminho+"/", p+"/") }
	pastas := func(d string) []string {
		es, _ := os.ReadDir(d)
		l := []string{}
		for _, e := range es {
			if e.IsDir() && !strings.HasPrefix(e.Name(), ".") && !ignorar[e.Name()] && len(l) < 150 {
				l = append(l, juntar(d, e.Name()))
			}
		}
		return l
	}
	if raiz != "" && raiz != q.Caminho {
		for _, a := range pastas(raiz) {
			if !dentro(a) && !tenta(a, fwPasta(a, "")) {
				for _, b := range pastas(a) {
					tenta(b, fwPasta(b, ""))
				}
			}
		}
	}
	base := q.Caminho
	if raiz != "" {
		base = raiz
	}
	vizinhas := map[string]bool{limpo(filepath.Dir(base)): true}
	for _, c := range q.Conhecidos {
		if !dentro(c) {
			tenta(c, frameworksDe(c))
			if g := raizGit(c); g != "" {
				c = g
			}
			vizinhas[limpo(filepath.Dir(c))] = true
		}
	}
	for d := range vizinhas {
		for _, a := range pastas(d) {
			if _, err := os.Stat(juntar(a, ".git")); err == nil && !dentro(a) {
				ja := false // um projeto guardado dentro deste repositório já o representa
				for _, o := range out {
					ja = ja || strings.HasPrefix(o.Caminho, a+"/")
				}
				if !ja {
					tenta(a, frameworksDe(a))
				}
			}
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Mesmo != out[j].Mesmo {
			return out[i].Mesmo
		}
		return strings.ToLower(filepath.Base(out[i].Caminho)) < strings.ToLower(filepath.Base(out[j].Caminho))
	})
	responder(w, out)
}

// ---------- janelas ----------

func pastaJanelas() string { return juntar(dataDir, "janelas") }
func registarJanela() {
	if comJanela {
		os.MkdirAll(pastaJanelas(), 0o755)
		os.WriteFile(juntar(pastaJanelas(), strconv.Itoa(os.Getpid())), []byte(projetoAtual()), 0o644)
	}
}
func esquecerJanela() { os.Remove(juntar(pastaJanelas(), strconv.Itoa(os.Getpid()))) }

// projetosAbertos lê o registo das outras janelas e limpa o das que já não existem.
func projetosAbertos() map[string]bool {
	out := map[string]bool{}
	eu := exeDe(os.Getpid())
	es, _ := os.ReadDir(pastaJanelas())
	for _, e := range es {
		if e.Name() == strconv.Itoa(os.Getpid()) {
			continue
		}
		p := juntar(pastaJanelas(), e.Name())
		pid, _ := strconv.Atoi(e.Name())
		if exe := exeDe(pid); exe == "" || filepath.Base(exe) != filepath.Base(eu) {
			os.Remove(p)
			continue
		}
		if b, err := os.ReadFile(p); err == nil {
			out[string(b)] = true
		}
	}
	return out
}

func apiJanelaNova(w http.ResponseWriter, r *http.Request) {
	var q struct{ Caminho string }
	if !ler(w, r, &q) {
		return
	}
	if st, err := os.Stat(q.Caminho); err != nil || !st.IsDir() || !filepath.IsAbs(q.Caminho) {
		falhar(w, 404, "pasta não encontrada")
		return
	}
	terminar(w, lancar(q.Caminho, programa(), limpo(q.Caminho)))
}
