package main

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Instalação: <base>/versoes/<versão>, <base>/ferramentas/<id> (Node e servidores de linguagem), <base>/dados e <base>/atual -> versoes/<versão>.
// Na pasta de desenvolvimento está tudo junto e não há atualizações.

// Preenchidos por distribuir/empacotar.sh ao compilar.
var versao, enderecoAtual, chavePublica = "dev", "", ""

var (
	baseInst string // vazio na pasta de desenvolvimento
	ferrDir  string // onde estão .tools, lsp e o TypeScript 7
)

func acharPastas() {
	ferrDir, dataDir = appDir, filepath.Join(appDir, "dados")
	if filepath.Base(filepath.Dir(appDir)) != "versoes" {
		return
	}
	baseInst = filepath.Dir(filepath.Dir(appDir))
	dataDir = filepath.Join(baseInst, "dados")
	if b, err := os.ReadFile(filepath.Join(appDir, "ferramentas.txt")); err == nil {
		ferrDir = filepath.Join(baseInst, "ferramentas", strings.TrimSpace(string(b)))
	}
}

// O programa a abrir numa janela nova: a versão instalada mais recente.
func programa() string {
	if baseInst != "" {
		if p := lancador(); existeF(p) {
			return p
		}
	}
	return filepath.Join(appDir, filepath.Base(os.Args[0]))
}
func existeF(p string) bool { _, err := os.Stat(p); return err == nil }

// renomear insiste um pouco: em Windows, o antivírus pode estar a ler o que acabou de ser escrito.
func renomear(de, para string) (err error) {
	for i := 0; i < 20; i++ {
		if err = os.Rename(de, para); err == nil || !emWindows {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	return
}

type pacoteAtual struct {
	Id       string `json:"id,omitempty"`
	Ficheiro string `json:"ficheiro"`
	Sha256   string `json:"sha256"`
	Tamanho  int64  `json:"tamanho"`
}
type manifesto struct {
	Versao      string      `json:"versao"`
	Novidades   string      `json:"novidades"`
	App         pacoteAtual `json:"app"`
	Ferramentas pacoteAtual `json:"ferramentas"`
}

var nomeSeguro = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
var clienteAtual = &http.Client{Timeout: 20 * time.Minute}

func buscar(ctx context.Context, nome string) (*http.Response, error) {
	r, err := http.NewRequestWithContext(ctx, "GET", strings.TrimRight(enderecoAtual, "/")+"/"+nome, nil)
	if err != nil {
		return nil, err
	}
	resp, err := clienteAtual.Do(r)
	if err != nil {
		return nil, errors.New("sem ligação ao sítio das atualizações")
	}
	if resp.StatusCode != 200 {
		resp.Body.Close()
		return nil, fmt.Errorf("o sítio das atualizações respondeu %d", resp.StatusCode)
	}
	return resp, nil
}
func buscarPequeno(ctx context.Context, nome string) ([]byte, error) {
	r, err := buscar(ctx, nome)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	return io.ReadAll(io.LimitReader(r.Body, 1<<20))
}

// Só vale um manifesto assinado com a chave de quem publica: quem controlar o sítio não consegue enviar outro programa.
func lerManifesto(ctx context.Context) (m *manifesto, err error) {
	// O manifesto e a assinatura são dois ficheiros: a meio de uma publicação podem não ser do mesmo par.
	for i := 0; i < 3; i++ {
		if m, err = lerManifestoUmaVez(ctx); err != errAssinatura {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(esperaManifesto):
		}
	}
	return
}

var esperaManifesto = 2 * time.Second
var errAssinatura = errors.New("a assinatura da atualização não é válida e não foi instalada. Se acabou de sair uma versão, tente daqui a uns minutos")

func lerManifestoUmaVez(ctx context.Context) (*manifesto, error) {
	if baseInst == "" || enderecoAtual == "" {
		return nil, errors.New("esta cópia não tem atualizações automáticas")
	}
	b, err := buscarPequeno(ctx, manifestoNome)
	if err != nil {
		return nil, err
	}
	s, err := buscarPequeno(ctx, manifestoNome+".sig")
	if err != nil {
		return nil, err
	}
	ch, _ := base64.StdEncoding.DecodeString(chavePublica)
	as, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(string(s)))
	if len(ch) != ed25519.PublicKeySize || !ed25519.Verify(ch, b, as) {
		return nil, errAssinatura
	}
	var m manifesto
	if err := json.Unmarshal(b, &m); err != nil {
		return nil, err
	}
	for _, n := range []string{m.Versao, m.App.Ficheiro, m.Ferramentas.Ficheiro, m.Ferramentas.Id} {
		if !nomeSeguro.MatchString(n) {
			return nil, errors.New("manifesto inválido")
		}
	}
	return &m, nil
}
func maisNova(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < max(len(x), len(y)); i++ {
		p, q := 0, 0
		if i < len(x) {
			p, _ = strconv.Atoi(x[i])
		}
		if i < len(y) {
			q, _ = strconv.Atoi(y[i])
		}
		if p != q {
			return p > q
		}
	}
	return false
}

// Descarrega, confirma o sha256 e só depois põe a pasta no sítio.
func instalarPacote(ctx context.Context, p pacoteAtual, destino string) error {
	if existeF(destino) {
		return nil
	}
	os.MkdirAll(filepath.Dir(destino), 0o755)
	tmp, err := os.MkdirTemp(filepath.Dir(destino), ".novo-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f, err := os.Create(filepath.Join(tmp, "pacote.tgz"))
	if err != nil {
		return err
	}
	defer f.Close()
	r, err := buscar(ctx, p.Ficheiro)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(r.Body, p.Tamanho+1)); err != nil {
		return errors.New("a descarga foi interrompida")
	}
	if hex.EncodeToString(h.Sum(nil)) != p.Sha256 {
		return errors.New("o ficheiro descarregado não corresponde ao publicado; tente outra vez")
	}
	f.Seek(0, 0)
	fora := filepath.Join(tmp, "conteudo")
	if err := extrair(f, fora); err != nil {
		return err
	}
	f.Close()
	return renomear(fora, destino)
}
func extrair(f io.Reader, dir string) error {
	z, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	raiz := dir + string(filepath.Separator)
	os.MkdirAll(dir, 0o755)
	for t := tar.NewReader(z); ; {
		c, err := t.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		d := filepath.Join(dir, c.Name)
		if d == dir {
			continue
		}
		if !strings.HasPrefix(d, raiz) {
			return errors.New("pacote inválido")
		}
		switch c.Typeflag {
		case tar.TypeDir:
			err = os.MkdirAll(d, 0o755)
		case tar.TypeReg:
			os.MkdirAll(filepath.Dir(d), 0o755)
			var o *os.File
			if o, err = os.OpenFile(d, os.O_CREATE|os.O_EXCL|os.O_WRONLY, os.FileMode(c.Mode)&0o755); err == nil {
				_, err = io.Copy(o, t)
				if e := o.Close(); err == nil {
					err = e
				}
			}
		default: // os pacotes são feitos sem atalhos
			err = errors.New("pacote inválido")
		}
		if err != nil {
			return err
		}
	}
}

// Apaga versões antigas, menos a anterior e as que ainda têm janelas abertas.
func limparVersoes(nova string) {
	usadas := map[string]bool{nova: true, filepath.Base(appDir): true}
	for _, e := range exesAtivos() {
		if e = filepath.ToSlash(e); strings.HasPrefix(e, juntar(baseInst, "versoes")+"/") {
			usadas[filepath.Base(filepath.Dir(e))] = true
		}
	}
	ferr := map[string]bool{}
	vs, _ := os.ReadDir(filepath.Join(baseInst, "versoes"))
	for _, v := range vs {
		d := filepath.Join(baseInst, "versoes", v.Name())
		if !usadas[v.Name()] {
			os.RemoveAll(d)
		} else if b, err := os.ReadFile(filepath.Join(d, "ferramentas.txt")); err == nil {
			ferr[strings.TrimSpace(string(b))] = true
		}
	}
	fs, _ := os.ReadDir(filepath.Join(baseInst, "ferramentas"))
	for _, f := range fs {
		if !ferr[f.Name()] {
			os.RemoveAll(filepath.Join(baseInst, "ferramentas", f.Name()))
		}
	}
}

func apiVersao(w http.ResponseWriter, r *http.Request) {
	ctx, parar := context.WithTimeout(r.Context(), 15*time.Second)
	defer parar()
	m, err := lerManifesto(ctx)
	if err != nil {
		falhar(w, 502, err.Error())
		return
	}
	inst := versao
	if v := versaoAtiva(); v != "" {
		inst = v
	}
	mb := m.App.Tamanho
	if !existeF(filepath.Join(baseInst, "ferramentas", m.Ferramentas.Id)) {
		mb += m.Ferramentas.Tamanho
	}
	responder(w, map[string]any{"atual": versao, "instalada": inst, "nova": m.Versao, "ha": maisNova(m.Versao, inst), "reabrir": maisNova(inst, versao), "novidades": m.Novidades, "tamanho": mb})
}

var atualMu sync.Mutex

func apiAtualizar(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		falhar(w, 405, "use POST")
		return
	}
	if baseInst == "" {
		falhar(w, 400, "esta cópia não tem atualizações automáticas")
		return
	}
	atualMu.Lock()
	defer atualMu.Unlock()
	defer trancarInst()()
	m, err := lerManifesto(r.Context())
	if err == nil && versaoAtiva() == m.Versao { // a outra janela já a instalou
		terminar(w, nil)
		return
	}
	if err == nil && !maisNova(m.Versao, versao) {
		err = errors.New("já tem a versão mais recente")
	}
	if err == nil {
		err = instalarPacote(r.Context(), m.Ferramentas, filepath.Join(baseInst, "ferramentas", m.Ferramentas.Id))
	}
	if err == nil {
		err = instalarPacote(r.Context(), m.App, filepath.Join(baseInst, "versoes", m.Versao))
	}
	if err == nil { // a troca do atalho é o último passo e é instantânea
		err = ativarVersao(m.Versao)
	}
	if err == nil {
		limparVersoes(m.Versao)
	}
	terminar(w, err)
}

// ---------- PHP ----------

// A licença do Intelephense não deixa redistribuí-lo: cada pessoa descarrega-o do sítio oficial.
const versaoPHP = "1.18.5"

func pastaPHP() string {
	if p := filepath.Join(ferrDir, "lsp", "node_modules", "intelephense"); existeF(p) || baseInst == "" {
		return p
	}
	return filepath.Join(baseInst, "extra", "php", "node_modules", "intelephense")
}
func temPHP() bool        { return existeF(filepath.Join(pastaPHP(), "lib", "intelephense.js")) }
func nodeInterno() string { return filepath.Join(ferrDir, ".tools", "node", "bin", "node"+exeSuf) }

// trancarInst impede duas janelas (dois processos) de instalarem ao mesmo tempo. Devolve o que o solta.
func trancarInst() func() {
	t, err := os.OpenFile(filepath.Join(baseInst, ".trinco-atualizar"), os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return func() {}
	}
	trancar(t)
	return func() { t.Close() }
}
func apiPHP(w http.ResponseWriter, r *http.Request) {
	if r.Method == "POST" && !temPHP() && baseInst != "" {
		atualMu.Lock()
		defer atualMu.Unlock()
		defer trancarInst()()
		if temPHP() { // instalado pela outra janela enquanto se esperava
			responder(w, map[string]any{"instalado": true})
			return
		}
		dir := filepath.Join(baseInst, "extra", "php")
		os.MkdirAll(dir, 0o755)
		ctx, parar := context.WithTimeout(r.Context(), 10*time.Minute)
		defer parar()
		c := comandoCtx(ctx, nodeInterno(), filepath.Join(ferrDir, ".tools", "node", "lib", "node_modules", "npm", "bin", "npm-cli.js"), "install", "--prefix", dir, "--ignore-scripts", "--no-audit", "--no-fund", "intelephense@"+versaoPHP)
		c.Dir = dir
		c.Env = append(os.Environ(), "PATH="+filepath.Dir(nodeInterno())+string(os.PathListSeparator)+os.Getenv("PATH"))
		if b, err := c.CombinedOutput(); err != nil {
			falhar(w, 500, "Não consegui instalar o suporte de PHP: "+strings.TrimSpace(string(b[max(0, len(b)-300):])))
			return
		}
	}
	responder(w, map[string]any{"instalado": temPHP()})
}
