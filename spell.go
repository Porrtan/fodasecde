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
	ortPT  verificador
	ortEN  verificador
	ortUma sync.Once
)

func ficheiroDicPessoal() string { return filepath.Join(dataDir, "dicionario.txt") }

// Os dicionários só são carregados na primeira verificação.
func carregarDics() {
	ortUma.Do(func() {
		ortPT = abrirDic(filepath.Join(appDir, "assets", "pt_PT.aff"), filepath.Join(appDir, "assets", "pt_PT.dic"))
		if ortEN = abrirDic("/usr/share/hunspell/en_US.aff", "/usr/share/hunspell/en_US.dic"); ortEN == nil {
			ortEN = abrirDic(filepath.Join(appDir, "assets", "en.aff"), filepath.Join(appDir, "assets", "en.dic"))
		}
		if b, err := os.ReadFile(ficheiroDicPessoal()); err == nil && ortPT != nil {
			for _, p := range strings.Fields(string(b)) {
				ortPT.juntar(p)
			}
		}
	})
}

// Devolve, por palavra: 0 = certa em PT, 1 = só existe em inglês, 2 = desconhecida.
func apiOrtografia(w http.ResponseWriter, r *http.Request) {
	var q struct{ Palavras []string }
	if !ler(w, r, &q) {
		return
	}
	ortMu.Lock()
	defer ortMu.Unlock()
	carregarDics()
	if ortPT == nil {
		falhar(w, 500, "dicionário pt_PT em falta")
		return
	}
	res := make(map[string]int, len(q.Palavras))
	for _, p := range q.Palavras {
		switch {
		case ortPT.certa(p):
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
	carregarDics()
	out := []string{}
	// Numa palavra enorme há milhares de trocas a experimentar e nenhuma ajuda.
	if p := r.URL.Query().Get("p"); ortPT != nil && utf8.RuneCountInString(p) <= 40 {
		for _, s := range ortPT.sugerir(p) {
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
	carregarDics()
	if ortPT != nil {
		ortPT.juntar(p)
	}
	f, err := os.OpenFile(ficheiroDicPessoal(), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err == nil {
		f.WriteString(p + "\n")
		err = f.Close()
	}
	terminar(w, err)
}
