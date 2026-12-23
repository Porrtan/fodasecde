package main

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"
)

// Em Linux é o Hunspell do sistema; em Windows, o verificador de hunspell.go. Os dicionários são os mesmos.
type verificador interface {
	certa(string) bool
	sugerir(string) []string
	juntar(string)
}

var (
	ortMu  sync.Mutex
	ortPT  = map[string]verificador{} // por idioma, "pt_PT" ou "pt_BR"
	ortEN  verificador
	ortUma sync.Once
)

func ficheiroDicPessoal() string { return filepath.Join(dataDir, "dicionario.txt") }

// dicPT devolve o dicionário do idioma pedido, ou nil. Cada um só é carregado na primeira verificação. É chamada com ortMu fechado.
func dicPT(idioma string) verificador {
	ortUma.Do(func() {
		if ortEN = abrirDic("/usr/share/hunspell/en_US.aff", "/usr/share/hunspell/en_US.dic"); ortEN == nil {
			ortEN = abrirDic(filepath.Join(appDir, "assets", "en.aff"), filepath.Join(appDir, "assets", "en.dic"))
		}
	})
	n := "pt_PT"
	if idioma == "pt-BR" {
		n = "pt_BR"
	}
	if d := ortPT[n]; d != nil {
		return d
	}
	d := abrirDic(filepath.Join(appDir, "assets", n+".aff"), filepath.Join(appDir, "assets", n+".dic"))
	if d == nil {
		return nil
	}
	if b, err := os.ReadFile(ficheiroDicPessoal()); err == nil {
		for _, p := range strings.Fields(string(b)) {
			d.juntar(p)
		}
	}
	ortPT[n] = d
	return d
}

// Devolve, por palavra: 0 = certa em PT, 1 = só existe em inglês, 2 = desconhecida.
func apiOrtografia(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Palavras []string
		Idioma   string
	}
	if !ler(w, r, &q) {
		return
	}
	ortMu.Lock()
	defer ortMu.Unlock()
	pt := dicPT(q.Idioma)
	if pt == nil {
		falhar(w, 500, "falta o dicionário de português")
		return
	}
	res := make(map[string]int, len(q.Palavras))
	for _, p := range q.Palavras {
		switch {
		case pt.certa(p):
			res[p] = 0
		case ortEN != nil && ortEN.certa(p):
			res[p] = 1
		default:
			res[p] = 2
		}
	}
	responder(w, res)
}
func apiSugestoes(w http.ResponseWriter, r *http.Request) {
	ortMu.Lock()
	defer ortMu.Unlock()
	pt := dicPT(r.URL.Query().Get("i"))
	out := []string{}
	// Numa palavra enorme há milhares de trocas a experimentar e nenhuma ajuda.
	if p := r.URL.Query().Get("p"); pt != nil && utf8.RuneCountInString(p) <= 40 {
		for _, s := range pt.sugerir(p) {
			if len(out) < 6 {
				out = append(out, s)
			}
		}
	}
	responder(w, out)
}
func apiAprender(w http.ResponseWriter, r *http.Request) {
	var q struct{ Palavra string }
	if !ler(w, r, &q) {
		return
	}
	p := strings.TrimSpace(q.Palavra)
	if p == "" || strings.ContainsAny(p, " \n\t/") {
		falhar(w, 400, "palavra inválida")
		return
	}
	ortMu.Lock()
	defer ortMu.Unlock()
	for _, d := range ortPT { // os que ainda não foram abertos leem-na do ficheiro
		d.juntar(p)
	}
	f, err := os.OpenFile(ficheiroDicPessoal(), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err == nil {
		f.WriteString(p + "\n")
		err = f.Close()
	}
	terminar(w, err)
}
