package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// ---------- filhos ----------

var (
	filhosMu sync.Mutex
	filhos   = map[int]bool{}
)

func registar(pid int, vivo bool) {
	filhosMu.Lock()
	if vivo {
		filhos[pid] = true
	} else {
		delete(filhos, pid)
	}
	filhosMu.Unlock()
}

// Cada filho lidera o seu grupo de processos, por isso só terminamos o que lançámos.
func terminarFilhos() {
	filhosMu.Lock()
	l := []int{}
	for p := range filhos {
		l = append(l, p)
	}
	filhosMu.Unlock()
	for _, p := range l {
		terminarGrupo(p, false)
	}
	// Quem não sair a bem em segundo e meio sai a mal.
	for i := 0; i < 15 && slices.ContainsFunc(l, grupoVivo); i++ {
		time.Sleep(100 * time.Millisecond)
	}
	for _, p := range l {
		if grupoVivo(p) {
			terminarGrupo(p, true)
		}
	}
}

// terminarDeVez pede ao grupo que saia e, se ao fim de um momento ainda lá estiver, obriga-o.
func terminarDeVez(pid int) {
	terminarGrupo(pid, false)
	go func() {
		for i := 0; i < 15; i++ {
			time.Sleep(200 * time.Millisecond)
			if !grupoVivo(pid) {
				return
			}
		}
		terminarGrupo(pid, true)
	}()
}

// ---------- comandos curtos (git, docker, npm) ----------

var permitidos = map[string]bool{"git": true, "docker": true, "npm": true}

const maxSaida = 64 << 20

// saidaMax guarda a saída de um comando até ao limite; a partir daí, corta-o.
type saidaMax struct {
	b     bytes.Buffer // com nome: embebido, o io.Copy usava o ReadFrom dele e passava ao lado do limite
	cheia bool
	corta func()
}

func (s *saidaMax) Write(p []byte) (int, error) {
	if s.b.Len()+len(p) > maxSaida {
		s.cheia = true
		s.corta()
		return 0, errors.New("saída demasiado grande")
	}
	return s.b.Write(p)
}

func apiCorrer(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Cmd, Cwd, Stdin string
		Args            []string
	}
	if !ler(w, r, &q) {
		return
	}
	if !permitidos[q.Cmd] {
		falhar(w, 400, "comando não permitido")
		return
	}
	ctx, fim := context.WithTimeout(r.Context(), 5*time.Minute)
	defer fim()
	cmd := comandoCtx(ctx, q.Cmd, q.Args...)
	cmd.Dir = q.Cwd
	cmd.Env = append(ambiente(q.Cwd), "GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "LC_ALL=C.UTF-8", "GIT_EDITOR=true")
	if q.Stdin != "" {
		cmd.Stdin = strings.NewReader(q.Stdin)
	}
	so, se := saidaMax{corta: fim}, saidaMax{corta: fim}
	cmd.Stdout, cmd.Stderr = &so, &se
	// Ao cancelar, saem também os programas que o comando abriu (ssh, hooks).
	grupoProprio(cmd)
	cmd.Cancel = func() error { terminarDeVez(cmd.Process.Pid); return nil }
	cmd.WaitDelay = 4 * time.Second
	err := cmd.Run()
	if so.cheia || se.cheia {
		falhar(w, 413, fmt.Sprintf("o comando devolveu mais de %d MB e foi interrompido", maxSaida>>20))
		return
	}
	cod := 0
	if err != nil {
		cod = -1
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			cod = ee.ExitCode()
		} else {
			se.b.WriteString(err.Error())
		}
	}
	responderCru(w, map[string]any{"cod": cod, "out": saidaGit(strings.ToValidUTF8(so.b.String(), "\uFFFD"), q.Args), "err": strings.ToValidUTF8(se.b.String(), "\uFFFD")})
}

// ---------- terminal ----------

func wsTerm(w http.ResponseWriter, r *http.Request) {
	c := abrirWS(w, r)
	if c == nil {
		return
	}
	defer c.CloseNow()
	q := r.URL.Query()
	dir := q.Get("cwd")
	if st, err := os.Stat(dir); err != nil || !st.IsDir() {
		dir = casa()
	}
	f, err := abrirTerminal(q.Get("cmd"), dir, append(ambiente(dir), "TERM=xterm-256color", "COLORTERM=truecolor", "TERM_PROGRAM=fodasecode"))
	if err != nil {
		c.Close(websocket.StatusInternalError, "não foi possível abrir o terminal")
		return
	}
	registar(f.Pid(), true)
	ctx, parar := context.WithCancel(context.Background())
	defer parar()
	fim := make(chan int, 1)
	go func() {
		n := f.Esperar()
		registar(f.Pid(), false)
		fim <- n
	}()
	go func() { // servidor -> ecrã
		buf := make([]byte, 32<<10)
		for {
			n, err := f.Read(buf)
			if n > 0 && c.Write(ctx, websocket.MessageBinary, buf[:n]) != nil {
				break
			}
			if err != nil {
				break
			}
		}
		c.Write(ctx, websocket.MessageText, []byte(fmt.Sprintf(`{"fim":%d}`, <-fim)))
		c.Close(websocket.StatusNormalClosure, "")
	}()
	// Se o programa não ler o que se escreve, a escrita fica presa; à parte, não impede de fechar o terminal.
	escrita := make(chan []byte, 4096)
	defer close(escrita)
	go func() {
		for b := range escrita {
			f.Write(b)
		}
	}()
	for {
		t, b, err := c.Read(ctx)
		if err != nil {
			break
		}
		if t == websocket.MessageBinary {
			select {
			case escrita <- b:
			default:
			}
			continue
		}
		var m struct{ Cols, Rows uint16 }
		if json.Unmarshal(b, &m) == nil && m.Cols > 0 {
			f.Tamanho(m.Cols, m.Rows)
		}
	}
	f.Fechar()
}

// ---------- processos ligados por stdin/stdout ----------

func ligar(cmd *exec.Cmd) (io.WriteCloser, *bufio.Reader, *bytes.Buffer, error) {
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, nil, nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, nil, nil, err
	}
	se := &bytes.Buffer{}
	cmd.Stderr = &limitado{b: se}
	grupoProprio(cmd)
	if err := cmd.Start(); err != nil {
		return nil, nil, nil, err
	}
	registar(cmd.Process.Pid, true)
	return in, bufio.NewReaderSize(out, 64<<10), se, nil
}

type limitado struct{ b *bytes.Buffer }

func (l *limitado) Write(p []byte) (int, error) {
	if l.b.Len() < 8<<10 {
		l.b.Write(p)
	}
	return len(p), nil
}
func matar(cmd *exec.Cmd) {
	if cmd.Process == nil {
		return
	}
	filhosMu.Lock()
	vivo := filhos[cmd.Process.Pid]
	filhosMu.Unlock()
	// Depois de acabar, em Windows, o número pode já ser de outro programa. Em Linux ainda pode haver filhos no grupo.
	if vivo || !emWindows {
		terminarDeVez(cmd.Process.Pid)
	}
}

var idSeguro = regexp.MustCompile(`^[A-Za-z0-9._\[\]-]+$`)

func acharClaude() string {
	if p, err := exec.LookPath("claude"); err == nil {
		return p
	}
	return filepath.Join(casa(), ".local", "bin", "claude"+exeSuf)
}

// Passa as mensagens JSON do Claude Code tal como estão; os pedidos de permissão vão para a interface.
func wsClaude(w http.ResponseWriter, r *http.Request) {
	c := abrirWS(w, r)
	if c == nil {
		return
	}
	defer c.CloseNow()
	q := r.URL.Query()
	args := []string{"-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
		"--include-partial-messages", "--permission-prompt-tool", "stdio"}
	for _, o := range [][2]string{{"modo", "--permission-mode"}, {"modelo", "--model"}, {"sessao", "--resume"}} {
		if v := q.Get(o[0]); v != "" && idSeguro.MatchString(v) && v[0] != '-' {
			args = append(args, o[1], v)
		}
	}
	cmd := comando(acharClaude(), args...)
	cmd.Dir = q.Get("cwd")
	cmd.Env = ambiente(cmd.Dir)
	in, out, se, err := ligar(cmd)
	ctx, parar := context.WithCancel(context.Background())
	defer parar()
	if err != nil {
		b, _ := json.Marshal(map[string]string{"type": "fodasecode_fim", "erro": err.Error()})
		c.Write(ctx, websocket.MessageText, b)
		c.Close(websocket.StatusNormalClosure, "")
		return
	}
	go func() {
		for {
			l, err := out.ReadBytes('\n')
			if len(bytes.TrimSpace(l)) > 0 && c.Write(ctx, websocket.MessageText, bytes.TrimSpace(l)) != nil {
				break
			}
			if err != nil {
				break
			}
		}
		cmd.Wait()
		registar(cmd.Process.Pid, false)
		b, _ := json.Marshal(map[string]string{"type": "fodasecode_fim", "erro": se.String()})
		c.Write(ctx, websocket.MessageText, b)
		c.Close(websocket.StatusNormalClosure, "")
	}()
	for {
		_, b, err := c.Read(ctx)
		if err != nil {
			break
		}
		in.Write(append(b, '\n'))
	}
	in.Close()
	matar(cmd)
}

var naoAlfa = regexp.MustCompile(`[^A-Za-z0-9]`)

func pastaClaude(cwd string) string {
	return filepath.Join(casa(), ".claude", "projects", naoAlfa.ReplaceAllString(filepath.FromSlash(cwd), "-"))
}

type linhaClaude struct {
	Type        string          `json:"type"`
	IsSidechain bool            `json:"isSidechain"`
	IsMeta      bool            `json:"isMeta"`
	Summary     string          `json:"summary"`
	AiTitle     string          `json:"aiTitle"`
	CustomTitle string          `json:"customTitle"`
	Message     json.RawMessage `json:"message"`
}

func textoMensagem(m json.RawMessage) string {
	var x struct{ Content json.RawMessage }
	json.Unmarshal(m, &x)
	var s string
	if json.Unmarshal(x.Content, &s) == nil {
		return s
	}
	var l []struct{ Type, Text string }
	json.Unmarshal(x.Content, &l)
	for _, p := range l {
		if p.Type == "text" && !strings.HasPrefix(p.Text, "<") {
			return p.Text
		}
	}
	return ""
}
func apiClaudeSessoes(w http.ResponseWriter, r *http.Request) {
	dir := pastaClaude(r.URL.Query().Get("cwd"))
	es, _ := os.ReadDir(dir)
	type s struct {
		ID     string `json:"id"`
		Titulo string `json:"titulo"`
		Quando int64  `json:"quando"`
	}
	var fs []s
	for _, e := range es {
		if i, err := e.Info(); err == nil && strings.HasSuffix(e.Name(), ".jsonl") {
			fs = append(fs, s{strings.TrimSuffix(e.Name(), ".jsonl"), "", i.ModTime().UnixMilli()})
		}
	}
	sort.Slice(fs, func(i, j int) bool { return fs[i].Quando > fs[j].Quando })
	out := []s{}
	for _, x := range fs[:min(len(fs), 40)] {
		f, err := os.Open(filepath.Join(dir, x.ID+".jsonl"))
		if err != nil {
			continue
		}
		rd := bufio.NewReaderSize(io.LimitReader(f, 4<<20), 64<<10)
		primeira := ""
		for {
			l, err := rd.ReadBytes('\n')
			var j linhaClaude
			if json.Unmarshal(l, &j) == nil {
				if t := j.CustomTitle + j.AiTitle + j.Summary; t != "" {
					x.Titulo = t
				}
				if primeira == "" && j.Type == "user" && !j.IsMeta && !j.IsSidechain {
					if t := strings.TrimSpace(textoMensagem(j.Message)); !strings.HasPrefix(t, "<") {
						primeira = t
					}
				}
			}
			if err != nil {
				break
			}
		}
		f.Close()
		if x.Titulo == "" {
			x.Titulo = primeira
		}
		if x.Titulo == "" {
			continue
		}
		if rs := []rune(x.Titulo); len(rs) > 120 {
			x.Titulo = string(rs[:120])
		}
		out = append(out, x)
	}
	responder(w, out)
}
func apiClaudeHistorico(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	id := q.Get("id")
	if !idSeguro.MatchString(id) {
		falhar(w, 400, "sessão inválida")
		return
	}
	f, err := os.Open(filepath.Join(pastaClaude(q.Get("cwd")), id+".jsonl"))
	if err != nil {
		falhar(w, 404, "sessão não encontrada")
		return
	}
	defer f.Close()
	rd := bufio.NewReaderSize(f, 64<<10)
	out := []map[string]any{}
	for {
		l, err := rd.ReadBytes('\n')
		var j linhaClaude
		if json.Unmarshal(l, &j) == nil && !j.IsSidechain && !j.IsMeta && (j.Type == "user" || j.Type == "assistant") {
			out = append(out, map[string]any{"type": j.Type, "message": j.Message})
		}
		if err != nil {
			break
		}
	}
	responderCru(w, out[max(0, len(out)-300):])
}

// ---------- servidores de linguagem ----------

const maxLSP = 256 << 20

// lerMensagemLSP lê uma mensagem; um tamanho sem sentido quer dizer que o servidor se perdeu, e desliga-se.
func lerMensagemLSP(out *bufio.Reader) ([]byte, error) {
	n := 0
	for {
		l, err := out.ReadString('\n')
		if err != nil {
			return nil, err
		}
		l = strings.TrimSpace(l)
		if l == "" {
			if n == 0 {
				continue
			}
			break
		}
		if v, ok := strings.CutPrefix(strings.ToLower(l), "content-length:"); ok {
			if n, err = strconv.Atoi(strings.TrimSpace(v)); err != nil || n < 0 || n > maxLSP {
				return nil, fmt.Errorf("tamanho de mensagem inválido: %s", v)
			}
		}
	}
	b := make([]byte, n)
	_, err := io.ReadFull(out, b)
	return b, err
}

func wsLSP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	mods := filepath.Join(ferrDir, "lsp", "node_modules")
	var js, nativo string
	switch q.Get("lang") {
	case "python":
		js = filepath.Join(mods, "pyright", "langserver.index.js")
	case "ts":
		js = filepath.Join(mods, "typescript-language-server", "lib", "cli.mjs")
	case "ts7": // TypeScript 7: programa nativo, sem Node
		nativo = filepath.Join(ferrDir, "ui", "node_modules", "@typescript", pacoteTs, "lib", "tsc"+exeSuf)
		if _, err := os.Stat(nativo); err != nil {
			falhar(w, 404, "TypeScript 7 em falta")
			return
		}
	case "php":
		js = filepath.Join(pastaPHP(), "lib", "intelephense.js")
		if !temPHP() {
			falhar(w, 404, "o suporte de PHP não está instalado")
			return
		}
	default:
		falhar(w, 400, "linguagem sem servidor")
		return
	}
	c := abrirWS(w, r)
	if c == nil {
		return
	}
	defer c.CloseNow()
	cmd := comando(nodeInterno(), fmt.Sprintf("--max-old-space-size=%d", tetoNode()), js, "--stdio")
	if nativo != "" {
		cmd = comando(nativo, "--lsp", "--stdio")
	}
	cmd.Dir = q.Get("cwd")
	cmd.Env = ambiente(cmd.Dir)
	if nativo != "" { // devolve a memória mais depressa ao sistema
		cmd.Env = append(cmd.Env, "GOGC=50")
	}
	in, out, _, err := ligar(cmd)
	if err != nil {
		return
	}
	marcarLSP(cmd, true)
	ctx, parar := context.WithCancel(context.Background())
	defer parar()
	go func() {
		defer func() { marcarLSP(cmd, false); cmd.Wait(); registar(cmd.Process.Pid, false); c.CloseNow() }()
		for {
			b, err := lerMensagemLSP(out)
			if err != nil {
				matar(cmd)
				return
			}
			if c.Write(ctx, websocket.MessageText, uriUI(b)) != nil {
				return
			}
		}
	}()
	for {
		_, b, err := c.Read(ctx)
		if err != nil {
			break
		}
		b = protocoloNativo(b)
		fmt.Fprintf(in, "Content-Length: %d\r\n\r\n", len(b))
		in.Write(b)
	}
	in.Close()
	matar(cmd)
}

// ---------- memória do próprio editor ----------

// PSS do FodaSeCode e dos processos WebKit que lhe pertencem (memória real, sem contar partilhada duas vezes).
func apiMemoria(w http.ResponseWriter, r *http.Request) {
	editor, outros := memoriaPropria()
	responder(w, map[string]int{"editor": editor * 1024, "ferramentas": outros * 1024})
}
