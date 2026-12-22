package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"

	"github.com/coder/websocket"
)

var (
	token         string
	portaServidor int
	projetoAtual  string
)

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
	projetoAtual = projeto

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
			if projetoAtual != "" {
				args = append(args, projetoAtual)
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
		servirDentro(w, r, filepath.Join(dataDir, "extensoes"), r.PathValue("caminho"))
	})
	m.HandleFunc("/r/{t}/ficheiro", func(w http.ResponseWriter, r *http.Request) {
		if !tokenCerto(r.PathValue("t")) {
			http.NotFound(w, r)
			return
		}
		// Impede que um SVG ou HTML do projeto corra scripts com acesso à API.
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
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

func ficheiroDef() string { return filepath.Join(dataDir, "definicoes.json") }
func lerDef() map[string]any {
	d := map[string]any{}
	if b, err := os.ReadFile(ficheiroDef()); err == nil {
		json.Unmarshal(b, &d)
	}
	return d
}
func gravarDef(muda func(map[string]any)) error {
	defMu.Lock()
	defer defMu.Unlock()
	// Pode haver várias janelas (processos) a gravar as mesmas definições.
	if t, err := os.OpenFile(filepath.Join(dataDir, ".trinco"), os.O_CREATE|os.O_RDWR, 0o644); err == nil {
		defer t.Close()
		trancar(t)
	}
	d := lerDef()
	muda(d)
	b, _ := json.MarshalIndent(d, "", "  ")
	return gravarAtomico(ficheiroDef(), b, 0o644)
}
func apiEstado(w http.ResponseWriter, r *http.Request) {
	defMu.Lock()
	d := lerDef()
	defMu.Unlock()
	// Primeira vez num computador fraco: começa sem os extras visuais. Ligam-se nas Definições.
	if t := lerRAM().Total; len(d) == 0 && baseInst != "" && (runtime.NumCPU() <= 2 || (t > 0 && t < 6000)) {
		gravarDef(func(x map[string]any) { x["minimapa"], x["lentes"], x["animais"] = false, false, false })
		d = lerDef()
	}
	responder(w, map[string]any{"projeto": projetoAtual, "casa": casa(), "so": runtime.GOOS, "definicoes": d, "janela": comJanela, "appDir": ferrDir, "dados": dataDir, "versao": versao, "atualiza": baseInst != "" && enderecoAtual != "", "php": temPHP(), "teto": tetoNode()})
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
	projetoAtual = limpo(q.Caminho)
	registarJanela()
	terminar(w, gravarDef(func(d map[string]any) {
		rec := []any{projetoAtual}
		if l, ok := d["recentes"].([]any); ok {
			for _, x := range l {
				if x != projetoAtual && len(rec) < 12 {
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
