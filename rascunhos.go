package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Um rascunho é o texto que ainda não foi guardado. Fica em dados/rascunhos até o ficheiro ser guardado ou fechado,
// para não se perder se a janela for abaixo ou faltar a luz.
type rascunho struct {
	Caminho, Texto string
	Mtime          int64  // a versão do disco em que o texto começou a ser mudado
	Cod            string // a codificação do ficheiro (ver codificacao.go)
	Latin1         bool   // como as versões até à 1.0.0 diziam Cod "latin1"
	Novo           bool   // ainda não existe no disco
	Quando         int64
}

func pastaRascunhos() string { return filepath.Join(dataDir, "rascunhos") }
func ficheiroRascunho(c string) string {
	s := sha256.Sum256([]byte(limpo(c)))
	return filepath.Join(pastaRascunhos(), hex.EncodeToString(s[:16])+".json")
}
func lerRascunho(f string) (r rascunho, ok bool) {
	b, err := os.ReadFile(f)
	ok = err == nil && json.Unmarshal(b, &r) == nil && r.Caminho != ""
	if r.Latin1 && r.Cod == "" {
		r.Cod = "latin1"
	}
	return
}

func apiRascunho(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		x, ok := lerRascunho(ficheiroRascunho(r.URL.Query().Get("c")))
		responderCru(w, map[string]any{"ha": ok, "texto": x.Texto, "mtime": x.Mtime, "cod": x.Cod, "novo": x.Novo})
		return
	}
	var q struct {
		rascunho
		Apagar bool
	}
	if !ler(w, r, &q) {
		return
	}
	f := ficheiroRascunho(q.Caminho)
	if q.Apagar {
		if err := os.Remove(f); err != nil && !errors.Is(err, os.ErrNotExist) {
			terminar(w, err)
			return
		}
		terminar(w, nil)
		return
	}
	q.Quando = time.Now().UnixMilli()
	b, err := json.Marshal(q.rascunho)
	if err == nil {
		err = os.MkdirAll(pastaRascunhos(), 0o700)
	}
	if err == nil {
		err = gravarAtomico(f, b, 0o600) // pode ser um .env: só o dono o lê
	}
	terminar(w, err)
}

// apiRascunhos diz que ficheiros de um projeto têm texto por guardar.
func apiRascunhos(w http.ResponseWriter, r *http.Request) {
	raiz, l := strings.TrimSuffix(limpo(r.URL.Query().Get("c")), "/")+"/", []rascunho{}
	fs, _ := filepath.Glob(filepath.Join(pastaRascunhos(), "*.json"))
	for _, f := range fs {
		if x, ok := lerRascunho(f); ok && strings.HasPrefix(limpo(x.Caminho), raiz) {
			l = append(l, x)
		}
	}
	sort.Slice(l, func(i, j int) bool { return l[i].Quando < l[j].Quando })
	out := []string{}
	for _, x := range l {
		out = append(out, limpo(x.Caminho))
	}
	responder(w, out)
}

// apiDatas devolve a data de cada ficheiro pela mesma ordem, ou 0 se já não existir. Poupa ler tudo só para saber se mudou.
func apiDatas(w http.ResponseWriter, r *http.Request) {
	var q struct{ L []string }
	if !ler(w, r, &q) {
		return
	}
	l := make([]int64, len(q.L))
	for i, c := range q.L {
		if st, err := os.Stat(c); err == nil {
			l[i] = st.ModTime().UnixNano() / 1e6
		}
	}
	responder(w, l)
}
