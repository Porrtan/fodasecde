package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

var (
	token         string
	portaServidor int
	projetoAberto atomic.Pointer[string]
)

// Vários pedidos leem o projeto ao mesmo tempo que outro o muda.
func projetoAtual() string {
	if p := projetoAberto.Load(); p != nil {
		return *p
	}
	return ""
}
func porProjeto(c string) { projetoAberto.Store(&c) }

func responder(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if !emWindows {
		json.NewEncoder(w).Encode(v)
		return
	}
	b, _ := json.Marshal(v)
	w.Write(paraUI(b))
}

// responderCru não mexe nos textos: é para o conteúdo dos ficheiros.
func responderCru(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	json.NewEncoder(w).Encode(v)
}
func falhar(w http.ResponseWriter, cod int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(cod)
	json.NewEncoder(w).Encode(map[string]string{"erro": msg})
}
func terminar(w http.ResponseWriter, err error) {
	if err != nil {
		falhar(w, 500, err.Error())
		return
	}
	responder(w, map[string]bool{"ok": true})
}
func ler(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<20)).Decode(v); err != nil {
		falhar(w, 400, "pedido inválido: "+err.Error())
		return false
	}
	return true
}

func hostLocal(h string) bool {
	if n, _, err := net.SplitHostPort(h); err == nil {
		h = n
	}
	return h == "127.0.0.1" || h == "localhost"
}
func tokenCerto(t string) bool { return subtle.ConstantTimeCompare([]byte(t), []byte(token)) == 1 }

// A API abre terminais e escreve ficheiros: só aceita pedidos com o token desta sessão.
// Não usamos cookies porque estes são partilhados entre portas do mesmo host,
// e os sites pré-visualizados recebê-los-iam.
func protegido(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		t := r.Header.Get("X-Fodasecode")
		if t == "" {
			t = r.URL.Query().Get("t")
		}
		if !tokenCerto(t) {
			falhar(w, 403, "sem autorização")
			return
		}
		h(w, pedidoNativo(r))
	}
}

func abrirWS(w http.ResponseWriter, r *http.Request) *websocket.Conn {
	c, err := websocket.Accept(w, r, nil) // recusa origens diferentes por omissão
	if err != nil {
		return nil
	}
	c.SetReadLimit(64 << 20)
	return c
}

func iniciarServidor(porta int, projeto string) (string, error) {
	b := make([]byte, 24)
	rand.Read(b)
	token = hex.EncodeToString(b)
	porProjeto(projeto)

	m := http.NewServeMux()
	api := func(p string, h http.HandlerFunc) { m.HandleFunc(p, protegido(h)) }
	api("/api/estado", apiEstado)
	api("/api/definicoes", apiDefinicoes)
	api("/api/projeto", apiProjeto)
	api("/api/projetos/info", apiProjetosInfo)
	api("/api/projetos/backends", apiProjetosBackends)
	api("/api/janela/nova", apiJanelaNova)
	api("/api/janela/site", apiJanelaSite)
	api("/api/janela", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ Titulo, Fundo, Texto, Borda string }
		if !ler(w, r, &q) {
			return
		}
		if q.Titulo != "" {
			tituloJanela(strings.ReplaceAll(q.Titulo, "\x00", ""))
		}
		corJanela(q.Fundo, q.Texto, q.Borda)
		terminar(w, nil)
	})
	api("/api/sair", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ Reabrir bool }
		json.NewDecoder(r.Body).Decode(&q)
		if q.Reabrir {
			args := []string{programa()}
			if p := projetoAtual(); p != "" {
				args = append(args, p)
			}
			if err := lancar(filepath.Dir(dataDir), args...); err != nil {
				falhar(w, 500, err.Error())
				return
			}
		}
		terminar(w, nil)
		fecharJanela()
	})
	api("/api/abrir", func(w http.ResponseWriter, r *http.Request) {
		var q struct{ URL string }
		if !ler(w, r, &q) {
			return
		}
		u, err := url.Parse(q.URL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
			falhar(w, 400, "só são abertos endereços http(s)")
			return
		}
		err = abrirFora(u.String())
		terminar(w, err)
	})
	api("/api/fs/listar", apiListar)
	api("/api/fs/ler", apiLerFicheiro)
	api("/api/fs/gravar", apiGravar)
	api("/api/fs/criar", apiCriar)
	api("/api/fs/mover", apiMover)
	api("/api/fs/lixo", apiLixo)
	api("/api/fs/indice", apiIndice)
	api("/api/fs/existe", apiExiste)
	api("/api/fs/procurar", apiProcurar)
	api("/api/fs/datas", apiDatas)
	api("/api/rascunho", apiRascunho)
	api("/api/rascunhos", apiRascunhos)
	api("/api/correr", apiCorrer)
	api("/api/node", apiNode)
	api("/api/node/fixar", apiNodeFixar)
	api("/api/node/npmrc", apiNodeNpmrc)
	api("/api/frameworks", apiFrameworks)
	api("/api/ortografia", apiOrtografia)
	api("/api/ortografia/sugestoes", apiSugestoes)
	api("/api/ortografia/aprender", apiAprender)
	api("/api/docker/engine/", apiDockerEngine)
	api("/api/docker/uso", apiDockerUso)
	api("/api/portas", apiPortas)
	api("/api/proxy", apiProxy)
	api("/api/formatar", apiFormatar)
	api("/api/ext", apiExt)
	api("/api/ext/importar", apiExtImportar)
	api("/api/ext/procurar", apiExtProcurar)
	api("/api/ext/instalar", apiExtInstalar)
	api("/api/ext/remover", apiExtRemover)
	api("/api/claude/sessoes", apiClaudeSessoes)
	api("/api/claude/historico", apiClaudeHistorico)
	api("/api/memoria", apiMemoria)
	api("/api/ram", apiRAM)
	api("/api/versao", apiVersao)
	api("/api/atualizar", apiAtualizar)
	api("/api/php", apiPHP)
	api("/ws/term", wsTerm)
	api("/ws/claude", wsClaude)
	api("/ws/lsp", wsLSP)
	api("/ws/eventos", wsEventos)

	// Recursos pedidos por <img>/<iframe> não levam cabeçalhos: o token vai no caminho.
	m.HandleFunc("/r/{t}/ext/{caminho...}", func(w http.ResponseWriter, r *http.Request) {
		if !tokenCerto(r.PathValue("t")) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "max-age=3600")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// Uma página de uma extensão não pode correr scripts com acesso à API. O leitor de PDF é a exceção: só funciona assim.
		if strings.HasPrefix(path.Clean("/"+r.PathValue("caminho")), "/"+idPDF+"/") {
			w.Header().Set("Content-Security-Policy", cspPDF)
		} else {
			w.Header().Set("Content-Security-Policy", semScripts)
		}
		servirDentro(w, r, filepath.Join(dataDir, "extensoes"), r.PathValue("caminho"))
	})
	m.HandleFunc("/r/{t}/ficheiro", func(w http.ResponseWriter, r *http.Request) {
		if !tokenCerto(r.PathValue("t")) {
			http.NotFound(w, r)
			return
		}
		// Impede que um SVG ou HTML do projeto corra scripts com acesso à API.
		w.Header().Set("Content-Security-Policy", semScripts)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, nativo(r.URL.Query().Get("c")))
	})
	m.HandleFunc("/static/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		servirDentro(w, r, filepath.Join(appDir, "ui", "dist"), strings.TrimPrefix(r.URL.Path, "/static/"))
	})
	m.HandleFunc("/{$}", func(w http.ResponseWriter, r *http.Request) {
		if !tokenCerto(r.URL.Query().Get("t")) {
			http.Error(w, "Abra o FodaSeCode pela aplicação.", 403)
			return
		}
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", cspPagina())
		http.ServeFile(w, r, filepath.Join(appDir, "ui", "dist", "app.html"))
	})

	l, err := escutar(porta)
	if err != nil {
		return "", err
	}
	portaServidor = l[0].Addr().(*net.TCPAddr).Port
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !hostLocal(r.Host) { // evita DNS rebinding
			http.Error(w, "host recusado", 403)
			return
		}
		m.ServeHTTP(w, r)
	})
	for _, x := range l {
		go http.Serve(x, h)
	}
	// "localhost" e não 127.0.0.1: assim os sites da pré-visualização contam como sendo do mesmo sítio e guardam cookies.
	return fmt.Sprintf("http://localhost:%d/?t=%s", portaServidor, token), nil
}

func servirDentro(w http.ResponseWriter, r *http.Request, raiz, rel string) {
	f, err := http.Dir(raiz).Open("/" + rel)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	http.ServeContent(w, r, st.Name(), st.ModTime(), f)
}

// ---------- estado e definições ----------

var defMu sync.Mutex

const semScripts = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"

// Sem 'unsafe-eval', um PDF feito para isso não consegue correr código no pdf.js antigo desta extensão (CVE-2024-4367).
const cspPDF = "default-src 'none'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"

// cspPagina é a segunda barreira da página principal: só corre os scripts do programa e não fala com o exterior.
// As imagens do Open VSX são os ícones da procura de temas; os endereços em localhost são a pré-visualização.
func cspPagina() string {
	return fmt.Sprintf("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: https://open-vsx.org https://openvsx.eclipsecontent.org; media-src 'self' data: blob:; connect-src 'self' ws://localhost:%[1]d ws://127.0.0.1:%[1]d; worker-src 'self' blob:; frame-src 'self' http://localhost:* http://127.0.0.1:*; base-uri 'none'; form-action 'none'; object-src 'none'", portaServidor)
}

func ficheiroDef() string    { return filepath.Join(dataDir, "definicoes.json") }
func ficheiroDefAnt() string { return filepath.Join(dataDir, "definicoes.anterior.json") }

var errDefEstragadas = errors.New("o ficheiro das definições está estragado")

func lerDefDe(c string) (map[string]any, []byte, error) {
	b, err := os.ReadFile(c)
	if err != nil {
		return nil, nil, err
	}
	var d map[string]any
	if json.Unmarshal(b, &d) != nil || d == nil {
		return nil, b, errDefEstragadas
	}
	return d, b, nil
}

// lerDef devolve as definições; se o ficheiro estiver estragado, valem as da última cópia boa.
func lerDef() map[string]any {
	d, _, err := lerDefDe(ficheiroDef())
	if err == errDefEstragadas {
		d, _, _ = lerDefDe(ficheiroDefAnt())
	}
	if d == nil {
		d = map[string]any{}
	}
	return d
}

var defRecuperadas atomic.Pointer[string] // onde ficou o ficheiro estragado, para o dizer na interface

func gravarDef(muda func(map[string]any)) error {
	defMu.Lock()
	defer defMu.Unlock()
	// Pode haver várias janelas (processos) a gravar as mesmas definições.
	if t, err := os.OpenFile(filepath.Join(dataDir, ".trinco"), os.O_CREATE|os.O_RDWR, 0o644); err == nil {
		defer t.Close()
		trancar(t)
	}
	d, antes, err := lerDefDe(ficheiroDef())
	switch {
	case err == nil:
		// Uma cópia de vez em quando chega: serve só para o caso de o ficheiro se estragar.
		if st, e := os.Stat(ficheiroDefAnt()); e != nil || time.Since(st.ModTime()) > 10*time.Minute {
			gravarAtomico(ficheiroDefAnt(), antes, 0o644)
		}
	case err == errDefEstragadas:
		guardado := filepath.Join(dataDir, "definicoes.estragado-"+time.Now().Format("20060102-150405")+".json")
		if e := os.WriteFile(guardado, antes, 0o644); e != nil {
			return fmt.Errorf("%w e não consegui guardar uma cópia: %v", err, e)
		}
		guardado = limpo(guardado)
		defRecuperadas.Store(&guardado)
		d = lerDef()
	case errors.Is(err, os.ErrNotExist):
		d = map[string]any{}
	default: // sem o conseguir ler, gravar por cima apagava tudo
		return err
	}
	muda(d)
	b, err := json.MarshalIndent(d, "", "  ")
	if err != nil {
		return err
	}
	return gravarAtomico(ficheiroDef(), b, 0o644)
}
func apiEstado(w http.ResponseWriter, r *http.Request) {
	if _, _, err := lerDefDe(ficheiroDef()); err == errDefEstragadas {
		gravarDef(func(map[string]any) {}) // guarda o estragado à parte e repõe a última cópia boa
	}
	defMu.Lock()
	d := lerDef()
	defMu.Unlock()
	recuperadas := ""
	if p := defRecuperadas.Swap(nil); p != nil {
		recuperadas = *p
	}
	// Primeira vez num computador fraco: começa sem os extras visuais. Ligam-se nas Definições.
	if t := lerRAM().Total; len(d) == 0 && baseInst != "" && (runtime.NumCPU() <= 2 || (t > 0 && t < 6000)) {
		gravarDef(func(x map[string]any) { x["minimapa"], x["lentes"], x["animais"] = false, false, false })
		d = lerDef()
	}
	responder(w, map[string]any{"projeto": projetoAtual(), "recuperadas": recuperadas, "casa": casa(), "so": runtime.GOOS, "definicoes": d, "janela": comJanela, "appDir": ferrDir, "dados": dataDir, "versao": versao, "atualiza": baseInst != "" && enderecoAtual != "", "php": temPHP(), "teto": tetoNode()})
}
func apiDefinicoes(w http.ResponseWriter, r *http.Request) {
	var q map[string]any
	if !ler(w, r, &q) {
		return
	}
	terminar(w, gravarDef(func(d map[string]any) {
		for k, v := range q {
			d[k] = v
		}
	}))
}
func apiProjeto(w http.ResponseWriter, r *http.Request) {
	var q struct{ Caminho string }
	if !ler(w, r, &q) {
		return
	}
	st, err := os.Stat(q.Caminho)
	if err != nil || !st.IsDir() {
		falhar(w, 404, "pasta não encontrada")
		return
	}
	novo := limpo(q.Caminho)
	porProjeto(novo)
	registarJanela()
	terminar(w, gravarDef(func(d map[string]any) {
		rec := []any{novo}
		if l, ok := d["recentes"].([]any); ok {
			for _, x := range l {
				if x != novo && len(rec) < 12 {
					rec = append(rec, x)
				}
			}
		}
		d["recentes"] = rec
	}))
}

// O inspetor do navegador só aparece no menu do botão direito na pasta de desenvolvimento ou se for ligado nas Definições.
func comInspetor() bool {
	defMu.Lock()
	defer defMu.Unlock()
	v, tem := lerDef()["inspetor"].(bool)
	return v || (!tem && versao == "dev")
}
