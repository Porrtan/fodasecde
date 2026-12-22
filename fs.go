package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/coder/websocket"
	"github.com/fsnotify/fsnotify"
)

var ignorar = map[string]bool{".git": true, "node_modules": true, "vendor": true, "dist": true, ".angular": true, ".next": true, ".nuxt": true, "__pycache__": true, ".venv": true, "venv": true, "target": true, ".cache": true, "coverage": true}

type entrada struct {
	Nome  string `json:"nome"`
	Pasta bool   `json:"pasta"`
}

func apiListar(w http.ResponseWriter, r *http.Request) {
	if d := discos(); d != nil && r.URL.Query().Get("c") == "/" { // a raiz, em Windows, são os discos
		out := []entrada{}
		for _, x := range d {
			out = append(out, entrada{x, true})
		}
		responderCru(w, out)
		return
	}
	dir := r.URL.Query().Get("c")
	es, err := os.ReadDir(dir)
	if err != nil {
		falhar(w, 404, err.Error())
		return
	}
	out := make([]entrada, 0, len(es))
	for _, e := range es {
		if e.Name() == ".git" {
			continue
		}
		p := e.IsDir()
		if e.Type()&fs.ModeSymlink != 0 {
			if st, err := os.Stat(filepath.Join(dir, e.Name())); err == nil {
				p = st.IsDir()
			}
		}
		out = append(out, entrada{e.Name(), p})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Pasta != out[j].Pasta {
			return out[i].Pasta
		}
		return strings.ToLower(out[i].Nome) < strings.ToLower(out[j].Nome)
	})
	responder(w, out)
}

func apiLerFicheiro(w http.ResponseWriter, r *http.Request) {
	c := r.URL.Query().Get("c")
	st, err := os.Stat(c)
	if err != nil {
		falhar(w, 404, "ficheiro não encontrado")
		return
	}
	if !st.Mode().IsRegular() {
		falhar(w, 400, "não é um ficheiro normal")
		return
	}
	res := map[string]any{"mtime": st.ModTime().UnixNano() / 1e6, "tamanho": st.Size()}
	if st.Size() > 20<<20 {
		res["grande"] = true
		responderCru(w, res)
		return
	}
	b, err := os.ReadFile(c)
	if err != nil {
		falhar(w, 500, err.Error())
		return
	}
	// Ficheiros que não são UTF-8 abrem só para leitura, para nunca estragar a codificação.
	if bytes.IndexByte(b[:min(len(b), 8000)], 0) >= 0 {
		res["binario"] = true
	} else if utf8.Valid(b) {
		res["texto"] = string(b)
	} else {
		rs := make([]rune, len(b))
		for i, x := range b {
			rs[i] = rune(x)
		}
		res["texto"], res["latin1"] = string(rs), true
	}
	responderCru(w, res)
}

// porCimaDe escreve no próprio ficheiro, para quando não se pode trocá-lo por outro.
// Primeiro reserva o espaço que falta: com o disco cheio, falha antes de tocar no que lá estava.
func porCimaDe(c string, b []byte, modo fs.FileMode) error {
	f, err := os.OpenFile(c, os.O_RDWR|os.O_CREATE, modo)
	if err != nil {
		return err
	}
	antes, err := io.ReadAll(f)
	if err != nil {
		f.Close()
		return err
	}
	n := len(antes)
	if len(b) > n {
		if _, err = f.WriteAt(b[n:], int64(n)); err == nil {
			err = f.Sync()
		}
		if err != nil {
			f.Truncate(int64(n))
			f.Close()
			return err
		}
	}
	if _, err = f.WriteAt(b[:min(n, len(b))], 0); err == nil {
		err = f.Truncate(int64(len(b)))
	}
	if err == nil {
		err = f.Sync()
	}
	if err != nil {
		f.WriteAt(antes, 0)
		f.Truncate(int64(n))
	}
	if e := f.Close(); err == nil {
		err = e
	}
	return err
}

func gravarAtomico(c string, b []byte, modo fs.FileMode) error {
	if real, err := filepath.EvalSymlinks(c); err == nil {
		c = real
	}
	uid, gid := -1, -1
	if st, err := os.Stat(c); err == nil {
		modo = st.Mode().Perm()
		var porCima bool
		if uid, gid, porCima = donoDe(st); porCima {
			return porCimaDe(c, b, modo)
		}
	}
	f, err := os.CreateTemp(filepath.Dir(c), ".fodasecode-*")
	if err != nil { // pasta sem escrita, mas o ficheiro pode ter
		return porCimaDe(c, b, modo)
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	os.Chmod(f.Name(), modo)
	if gid >= 0 && os.Chown(f.Name(), uid, gid) != nil {
		return porCimaDe(c, b, modo)
	}
	if err := renomear(f.Name(), c); err != nil {
		return porCimaDe(c, b, modo) // em Windows, outro programa pode ter o ficheiro aberto
	}
	return nil
}

func apiGravar(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Caminho, Texto string
		Mtime          int64
		Latin1         bool
	}
	if !ler(w, r, &q) {
		return
	}
	if st, err := os.Stat(q.Caminho); err == nil && q.Mtime > 0 && st.ModTime().UnixNano()/1e6 != q.Mtime {
		falhar(w, 409, "o ficheiro mudou no disco")
		return
	}
	b := []byte(q.Texto)
	if q.Latin1 {
		b = b[:0]
		for _, x := range q.Texto {
			if x > 255 {
				falhar(w, 400, "este ficheiro está em Latin-1 e não suporta o carácter "+string(x))
				return
			}
			b = append(b, byte(x))
		}
	}
	if q.Mtime == 0 { // novo ou apagado entretanto: a pasta também pode já não existir
		os.MkdirAll(filepath.Dir(q.Caminho), 0o755)
	}
	if err := gravarAtomico(q.Caminho, b, 0o644); err != nil {
		falhar(w, 500, err.Error())
		return
	}
	st, err := os.Stat(q.Caminho)
	if err != nil {
		falhar(w, 500, err.Error())
		return
	}
	responder(w, map[string]any{"mtime": st.ModTime().UnixNano() / 1e6})
}

// comRecuo diz se o caminho tem “..”: um nome escrito à mão não pode sair da pasta escolhida.
func comRecuo(c string) bool {
	return slices.Contains(strings.Split(filepath.ToSlash(c), "/"), "..")
}
func apiCriar(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Caminho string
		Pasta   bool
	}
	if !ler(w, r, &q) {
		return
	}
	if comRecuo(q.Caminho) {
		falhar(w, 400, "o nome não pode ter “..”")
		return
	}
	if _, err := os.Lstat(q.Caminho); err == nil {
		falhar(w, 409, "já existe")
		return
	}
	if q.Pasta {
		terminar(w, os.MkdirAll(q.Caminho, 0o755))
		return
	}
	if err := os.MkdirAll(filepath.Dir(q.Caminho), 0o755); err != nil {
		terminar(w, err)
		return
	}
	f, err := os.OpenFile(q.Caminho, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err == nil {
		f.Close()
	}
	terminar(w, err)
}
func apiMover(w http.ResponseWriter, r *http.Request) {
	var q struct{ De, Para string }
	if !ler(w, r, &q) {
		return
	}
	if comRecuo(q.Para) {
		falhar(w, 400, "o nome não pode ter “..”")
		return
	}
	// Em Windows, “Nota.txt” e “nota.txt” são o mesmo ficheiro: mudar só as maiúsculas não é um conflito.
	de, _ := os.Lstat(q.De)
	if para, err := os.Lstat(q.Para); err == nil && !(de != nil && os.SameFile(de, para) && strings.EqualFold(q.De, q.Para)) {
		falhar(w, 409, "já existe um ficheiro com esse nome")
		return
	}
	terminar(w, comPastaSolta(q.De, func() error { return renomear(q.De, q.Para) }))
}
func apiLixo(w http.ResponseWriter, r *http.Request) {
	var q struct{ Caminho string }
	if !ler(w, r, &q) {
		return
	}
	terminar(w, comPastaSolta(q.Caminho, func() error { return paraLixo(q.Caminho) }))
}

// ---------- índice e procura ----------

func listarFicheiros(ctx context.Context, raiz string, max int) []string {
	cmd := comandoCtx(ctx, "git", "ls-files", "-co", "--exclude-standard", "-z")
	cmd.Dir = raiz
	if b, err := cmd.Output(); err == nil && len(b) > 0 {
		// O git ainda conta os que foram apagados do disco, e repete os que estão em conflito.
		fora := map[string]bool{}
		ap := comandoCtx(ctx, "git", "ls-files", "-d", "-z")
		ap.Dir = raiz
		d, _ := ap.Output()
		for _, f := range strings.Split(string(d), "\x00") {
			fora[f] = true
		}
		l := []string{}
		for _, f := range strings.Split(string(b), "\x00") {
			if !fora[f] && len(l) < max && (len(l) == 0 || l[len(l)-1] != f) {
				l = append(l, f)
			}
		}
		return l
	}
	var l []string
	filepath.WalkDir(raiz, func(p string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil || len(l) >= max {
			return filepath.SkipAll
		}
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if p != raiz && ignorar[d.Name()] {
				return filepath.SkipDir
			}
			return nil
		}
		if rel, err := filepath.Rel(raiz, p); err == nil {
			l = append(l, filepath.ToSlash(rel))
		}
		return nil
	})
	return l
}
func apiIndice(w http.ResponseWriter, r *http.Request) {
	l := listarFicheiros(r.Context(), r.URL.Query().Get("c"), 60000)
	if l == nil {
		l = []string{}
	}
	responder(w, l)
}

// Recebe caminhos possíveis e devolve o primeiro que existe; se nenhum existir,
// devolve os ficheiros do projeto que terminam com um dos sufixos.
func apiExiste(w http.ResponseWriter, r *http.Request) {
	var q struct {
		L, Sufixos []string
		Raiz       string
	}
	if !ler(w, r, &q) {
		return
	}
	for _, c := range q.L {
		if !filepath.IsAbs(c) {
			continue
		}
		if st, err := os.Stat(c); err == nil && st.Mode().IsRegular() {
			responder(w, []string{limpo(c)})
			return
		}
	}
	l := []string{}
	if q.Raiz != "" && len(q.Sufixos) > 0 {
		for _, f := range listarFicheiros(r.Context(), q.Raiz, 60000) {
			for _, s := range q.Sufixos {
				if s != "" && (f == s || strings.HasSuffix(f, "/"+s)) && len(l) < 20 {
					l = append(l, juntar(q.Raiz, f))
					break
				}
			}
		}
	}
	responder(w, l)
}

type ocorrencia struct {
	Ficheiro string `json:"f"`
	Linha    int    `json:"l"`
	Coluna   int    `json:"c"`
	Fim      int    `json:"e"`
	Texto    string `json:"t"`
	Pos      int    `json:"p"` // na linha inteira, como o editor conta
	Tam      int    `json:"n"`
}

func tamUTF16(s string) (n int) {
	for _, r := range s {
		n += max(1, utf16.RuneLen(r))
	}
	return
}

func apiProcurar(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	pad := q.Get("q")
	if q.Get("regex") == "" {
		pad = regexp.QuoteMeta(pad)
	}
	comRegex := q.Get("regex") != ""
	if q.Get("palavra") != "" {
		pad = `\b(?:` + pad + `)\b`
	}
	if q.Get("maiusculas") == "" {
		pad = "(?i:" + pad + ")"
	}
	re, err := regexp.Compile("(?m)" + pad) // ^ e $ valem em cada linha
	if err != nil {
		falhar(w, 400, "expressão inválida")
		return
	}
	raiz := q.Get("c")
	const limite = 2000
	var total atomic.Int32
	var mu sync.Mutex
	res := []ocorrencia{}
	ch := make(chan string, 64)
	var wg sync.WaitGroup
	for i := 0; i < min(4, runtime.NumCPU()); i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for f := range ch {
				p := filepath.Join(raiz, f)
				st, err := os.Lstat(p)
				if err != nil || !st.Mode().IsRegular() || st.Size() > 2<<20 || total.Load() >= limite {
					continue
				}
				b, err := os.ReadFile(p)
				if err != nil || bytes.IndexByte(b[:min(len(b), 4000)], 0) >= 0 {
					continue
				}
				if comRegex {
					b = bytes.ReplaceAll(b, []byte("\r\n"), []byte("\n"))
				}
				if !re.Match(b) {
					continue
				}
				sc := bufio.NewScanner(bytes.NewReader(b))
				sc.Buffer(nil, 4<<20)
				for n := 1; sc.Scan(); n++ {
					t := sc.Text()
					for _, m := range re.FindAllStringIndex(t, 50) {
						if m[0] == m[1] {
							continue
						}
						ini := 0
						if m[0] > 60 {
							ini = m[0] - 40
							for ini > 0 && !utf8.RuneStart(t[ini]) {
								ini--
							}
						}
						fim := min(len(t), max(m[1], ini+240))
						for fim < len(t) && !utf8.RuneStart(t[fim]) {
							fim++
						}
						col := utf8.RuneCountInString(t[ini:m[0]])
						o := ocorrencia{f, n, col, col + utf8.RuneCountInString(t[m[0]:m[1]]), t[ini:fim], tamUTF16(t[:m[0]]), tamUTF16(t[m[0]:m[1]])}
						mu.Lock()
						res = append(res, o)
						mu.Unlock()
						total.Add(1)
					}
					if total.Load() >= limite {
						break
					}
				}
			}
		}()
	}
	for _, f := range listarFicheiros(r.Context(), raiz, 100000) {
		if r.Context().Err() != nil || total.Load() >= limite {
			break
		}
		ch <- f
	}
	close(ch)
	wg.Wait()
	sort.Slice(res, func(i, j int) bool {
		if res[i].Ficheiro != res[j].Ficheiro {
			return res[i].Ficheiro < res[j].Ficheiro
		}
		if res[i].Linha != res[j].Linha {
			return res[i].Linha < res[j].Linha
		}
		return res[i].Pos < res[j].Pos
	})
	responder(w, map[string]any{"res": res, "limite": len(res) >= limite})
}

// ---------- vigia de ficheiros ----------

// Em Windows, uma pasta não muda de nome nem vai para o lixo enquanto alguém vigia as que tem dentro.
var (
	vigiasMu sync.Mutex
	vigias   = map[*vigia]bool{}
)

type vigia struct{ solta, volta func(dir string) }

func comPastaSolta(c string, f func() error) error {
	if !emWindows {
		return f()
	}
	vigiasMu.Lock()
	defer vigiasMu.Unlock()
	for v := range vigias {
		v.solta(c)
		defer v.volta(c)
	}
	return f()
}

// O git cria e apaga index.lock e semelhantes a toda a hora. Os outros .lock (yarn.lock, Cargo.lock) são ficheiros normais.
func deTrinco(c string) bool {
	return strings.HasSuffix(c, ".lock") && strings.Contains(filepath.ToSlash(c), "/.git/")
}

// O cliente envia a lista de pastas visíveis; só essas são vigiadas.
func wsEventos(w http.ResponseWriter, r *http.Request) {
	c := abrirWS(w, r)
	if c == nil {
		return
	}
	defer c.CloseNow()
	ctx, parar := context.WithCancel(r.Context())
	defer parar()
	v, err := fsnotify.NewWatcher()
	if err != nil {
		return
	}
	defer v.Close()
	// Pastas pedidas; o valor diz se estão mesmo a ser vigiadas.
	atuais := map[string]bool{}
	var mu sync.Mutex
	// Uma pasta apagada deixa de ser vigiada: quando volta a existir, vigia-se de novo.
	revigiar := func(criadas map[string]bool) (l []string) {
		mu.Lock()
		defer mu.Unlock()
		for d, ok := range atuais {
			for c := range criadas {
				if ok = ok && d != c && !strings.HasPrefix(d, c+string(filepath.Separator)); !ok {
					break
				}
			}
			if !ok && existeF(d) && v.Add(d) == nil {
				atuais[d] = true
				l = append(l, d)
			}
		}
		return
	}
	esta := &vigia{solta: func(c string) {
		mu.Lock()
		defer mu.Unlock()
		c = filepath.Clean(c)
		for d, ok := range atuais {
			if n := filepath.Clean(d); ok && (n == c || strings.HasPrefix(n, c+string(filepath.Separator))) {
				v.Remove(d)
				atuais[d] = false
			}
		}
	}, volta: func(string) { revigiar(nil) }}
	vigiasMu.Lock()
	vigias[esta] = true
	vigiasMu.Unlock()
	defer func() { vigiasMu.Lock(); delete(vigias, esta); vigiasMu.Unlock() }()
	go func() {
		defer parar()
		for {
			_, b, err := c.Read(ctx)
			if err != nil {
				return
			}
			var l []string
			if json.Unmarshal(b, &l) != nil {
				continue
			}
			novas := map[string]bool{}
			mu.Lock()
			for _, d := range l {
				d = nativo(d)
				novas[d] = atuais[d] || v.Add(d) == nil
			}
			for d := range atuais {
				if _, fica := novas[d]; !fica {
					v.Remove(d)
				}
			}
			atuais = novas
			mu.Unlock()
		}
	}()
	pend, criadas := map[string]bool{}, map[string]bool{}
	t := time.NewTimer(time.Hour)
	for {
		select {
		case <-ctx.Done():
			return
		case e, ok := <-v.Events:
			if !ok {
				return
			}
			if e.Op == fsnotify.Chmod || deTrinco(e.Name) || strings.Contains(filepath.Base(e.Name), ".fodasecode-") {
				continue
			}
			if len(pend) == 0 {
				t.Reset(180 * time.Millisecond)
			}
			pend[e.Name] = true
			mu.Lock()
			if _, minha := atuais[e.Name]; minha && e.Op&(fsnotify.Remove|fsnotify.Rename) != 0 {
				atuais[e.Name] = false
			}
			mu.Unlock()
			if e.Op&fsnotify.Create != 0 {
				if st, err := os.Lstat(e.Name); err == nil && st.IsDir() {
					criadas[e.Name] = true
				}
			}
		case <-v.Errors:
		case <-t.C:
			for _, d := range revigiar(criadas) {
				pend[d] = true
			}
			criadas = map[string]bool{}
			l := make([]string, 0, len(pend))
			for p := range pend {
				l = append(l, p)
			}
			pend = map[string]bool{}
			b, _ := json.Marshal(l)
			if c.Write(ctx, websocket.MessageText, paraUI(b)) != nil {
				return
			}
		}
	}
}
