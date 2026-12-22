package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Masterminds/semver/v3"
)

func comDados(t *testing.T) string {
	antes := dataDir
	dataDir = t.TempDir()
	t.Cleanup(func() { dataDir = antes })
	return dataDir
}
func escrever(t *testing.T, c, texto string) {
	t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(c), 0o755), os.WriteFile(c, []byte(texto), 0o644)); err != nil {
		t.Fatal(err)
	}
}
func lido(c string) string { b, _ := os.ReadFile(c); return string(b) }

// pede chama uma função da API sem servidor.
func pede(f http.HandlerFunc, end string, corpo any) (int, string) {
	var r *http.Request
	if corpo == nil {
		r = httptest.NewRequest("GET", "/?"+end, nil)
	} else {
		b, _ := json.Marshal(corpo)
		r = httptest.NewRequest("POST", "/?"+end, strings.NewReader(string(b)))
	}
	w := httptest.NewRecorder()
	f(w, r)
	return w.Code, w.Body.String()
}

func TestDefinicoesEstragadas(t *testing.T) {
	d := comDados(t)
	por := func(k string, v any) {
		if err := gravarDef(func(m map[string]any) { m[k] = v }); err != nil {
			t.Fatal(err)
		}
	}
	por("projetos", "os meus")
	por("letra", 14) // a cópia fica com o que havia antes desta
	escrever(t, ficheiroDef(), `{"projetos": "os m`)
	if lerDef()["projetos"] != "os meus" {
		t.Error("não leu a última cópia boa")
	}
	por("tema", "x")
	if m := lerDef(); m["projetos"] != "os meus" || m["tema"] != "x" {
		t.Errorf("perdeu definições: %v", m)
	}
	if l, _ := filepath.Glob(filepath.Join(d, "definicoes.estragado-*.json")); len(l) != 1 || lido(l[0]) != `{"projetos": "os m` {
		t.Errorf("não guardou o ficheiro estragado: %v", l)
	}
	var g sync.WaitGroup
	for i := range 40 {
		g.Go(func() { por(fmt.Sprint("k", i), i) })
	}
	g.Wait()
	if n := len(lerDef()); n != 42 {
		t.Errorf("de 40 gravações em simultâneo ficaram %d chaves", n)
	}
}

func TestGravarPorCima(t *testing.T) {
	c := filepath.Join(t.TempDir(), "f.txt")
	for _, x := range []string{"curto", strings.Repeat("comprido ", 5000), "", "fim"} {
		if err := porCimaDe(c, []byte(x), 0o644); err != nil || lido(c) != x {
			t.Fatalf("%d bytes: %v, ficaram %d", len(x), err, len(lido(c)))
		}
	}
}

func TestNomesComRecuo(t *testing.T) {
	d := t.TempDir()
	escrever(t, filepath.Join(d, "p", "a.txt"), "a")
	fora := d + "/p/../fora.txt"
	if cod, _ := pede(apiCriar, "", map[string]any{"Caminho": fora}); cod != 400 {
		t.Errorf("criar deu %d", cod)
	}
	if cod, _ := pede(apiMover, "", map[string]any{"De": d + "/p/a.txt", "Para": fora}); cod != 400 {
		t.Errorf("mover deu %d", cod)
	}
	if cod, s := pede(apiCriar, "", map[string]any{"Caminho": d + "/p/novas/..b/c..txt"}); cod != 200 {
		t.Errorf("um nome com pontos é válido: %d %s", cod, s)
	}
	escrever(t, filepath.Join(d, "p", "b.txt"), "b")
	if cod, _ := pede(apiMover, "", map[string]any{"De": d + "/p/a.txt", "Para": d + "/p/b.txt"}); cod != 409 || lido(d+"/p/b.txt") != "b" {
		t.Errorf("mover para cima de outro deu %d", cod)
	}
}

func TestProcurar(t *testing.T) {
	d := t.TempDir()
	escrever(t, filepath.Join(d, "a.sh"), "#!/bin/sh\necho 1\nalvo() {\n  x\r\n}\nação alvo alvo ALVO\n")
	procura := func(q string) (l []ocorrencia) {
		_, s := pede(apiProcurar, "c="+url.QueryEscape(d)+"&"+q, nil)
		var r struct{ Res []ocorrencia }
		json.Unmarshal([]byte(s), &r)
		return r.Res
	}
	if l := procura("regex=1&maiusculas=1&q=" + url.QueryEscape(`^alvo\(\) \{$`)); len(l) != 1 || l[0].Linha != 3 {
		t.Errorf("^ e $ a meio do ficheiro: %+v", l)
	}
	if l := procura("regex=1&q=" + url.QueryEscape(`x$`)); len(l) != 1 {
		t.Errorf("$ numa linha com CRLF: %+v", l)
	}
	l := procura("q=alvo")
	if len(l) != 4 {
		t.Fatalf("esperava 4 ocorrências: %+v", l)
	}
	if u := l[1]; u.Linha != 6 || u.Pos != 5 || u.Tam != 4 || l[2].Pos != 10 {
		t.Errorf("posições erradas: %+v", l)
	}
	if l := procura("maiusculas=1&q=alvo"); len(l) != 3 {
		t.Errorf("a distinguir maiúsculas: %+v", l)
	}
}

func TestIndiceSemApagados(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("sem git")
	}
	d := t.TempDir()
	for _, f := range []string{"fica.txt", "sai.txt"} {
		escrever(t, filepath.Join(d, f), f)
	}
	for _, a := range [][]string{{"init", "-q"}, {"add", "."}} {
		c := exec.Command("git", a...)
		c.Dir = d
		if err := c.Run(); err != nil {
			t.Fatal(err)
		}
	}
	os.Remove(filepath.Join(d, "sai.txt"))
	if l := listarFicheiros(context.Background(), d, 100); fmt.Sprint(l) != "[fica.txt]" {
		t.Error(l)
	}
}

func TestTrincoDoGit(t *testing.T) {
	for c, quer := range map[string]bool{"/p/.git/index.lock": true, "/p/yarn.lock": false, "/p/Cargo.lock": false, "/p/.git/HEAD": false} {
		if deTrinco(c) != quer {
			t.Error(c)
		}
	}
}

func TestMensagemLSP(t *testing.T) {
	l := func(s string) (string, error) {
		b, err := lerMensagemLSP(bufio.NewReader(strings.NewReader(s)))
		return string(b), err
	}
	if s, err := l("Content-Length: 2\r\nContent-Type: x\r\n\r\n{}"); s != "{}" || err != nil {
		t.Error(s, err)
	}
	for _, n := range []string{"-5", "99999999999", "99999999999999999999999", "abc"} {
		if _, err := l("Content-Length: " + n + "\r\n\r\n{}"); err == nil {
			t.Error("aceitou o tamanho", n)
		}
	}
}

func TestLimiteDaSaida(t *testing.T) {
	cortou := false
	s := saidaMax{corta: func() { cortou = true }}
	if _, ok := any(&s).(io.ReaderFrom); ok {
		t.Error("com ReadFrom, o io.Copy passa ao lado do limite")
	}
	b := make([]byte, 1<<20)
	for range 70 {
		s.Write(b)
	}
	if !cortou || !s.cheia || s.b.Len() > maxSaida {
		t.Error("não respeitou o limite", s.b.Len())
	}
}

func TestTrocarEndereco(t *testing.T) {
	for in, quer := range map[string]string{
		"http://localhost:3000/a":          "NOVO/a",
		"http://localhost:30001/a":         "http://localhost:30001/a",
		`"http://localhost:3000"`:          `"NOVO"`,
		"em http://localhost:3000. E mais": "em NOVO. E mais",
		"http://localhost:3000":            "NOVO",
		"nada":                             "nada",
	} {
		if s := string(trocarEndereco([]byte(in), "http://localhost:3000", "NOVO")); s != quer {
			t.Errorf("%q deu %q", in, s)
		}
	}
	if s := string(trocarEndereco([]byte("http://localhost.exemplo.pt http://localhost:81/"), "http://localhost", "NOVO")); s != "http://localhost.exemplo.pt http://localhost:81/" {
		t.Error(s)
	}
}

func TestCSP(t *testing.T) {
	const o = "http://localhost:9"
	for in, quer := range map[string]string{
		"frame-ancestors 'none'; upgrade-insecure-requests":  "",
		"script-src 'nonce-abc' 'strict-dynamic'":            "script-src 'nonce-abc' 'strict-dynamic' 'nonce-N'",
		"script-src 'self' 'unsafe-inline'":                  "script-src 'self' 'unsafe-inline' " + o + "/__fodasecode.js",
		"default-src 'none'; img-src *":                      "default-src 'none'; img-src *; script-src 'nonce-N'; connect-src " + o + " http://localhost:* ws://localhost:*",
		"script-src-elem 'sha256-x' 'unsafe-inline'; a-b c;": "script-src-elem 'sha256-x' 'unsafe-inline' 'nonce-N'; a-b c",
	} {
		if s := ajustarCSP(in, "N", o); s != quer {
			t.Errorf("%q\n deu %q\nquer %q", in, s, quer)
		}
	}
}

func TestProxyFechaOsParados(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		io.WriteString(w, "<html><head></head>"+r.URL.Path)
	}))
	defer s.Close()
	u, _ := url.Parse(s.URL)
	p, err := obterProxy(u, "")
	if err != nil {
		t.Fatal(err)
	}
	r, err := http.Get(p.origem + "/ola")
	if err != nil {
		t.Fatal(err)
	}
	b, _ := io.ReadAll(r.Body)
	r.Body.Close()
	if !strings.Contains(string(b), "/__fodasecode.js") || !strings.Contains(string(b), "/ola") {
		t.Error(string(b))
	}
	time.Sleep(50 * time.Millisecond) // o relógio do Windows anda aos saltos de 15 ms
	for i := range maxProxies + 5 {
		if _, err := obterProxy(&url.URL{Scheme: "http", Host: fmt.Sprint("localhost:", 50000+i)}, ""); err != nil {
			t.Fatal(err)
		}
	}
	proxMu.Lock()
	n, ha := len(proxies), proxies[u.Scheme+"://"+u.Host+"|"] != nil
	proxMu.Unlock()
	if n > maxProxies || ha {
		t.Errorf("ficaram %d; o mais antigo ainda lá está: %v", n, ha)
	}
	if _, err := obterProxy(u, ""); err != nil {
		t.Error("não voltou a abrir:", err)
	}
}

func TestVersoesDoNode(t *testing.T) {
	al := map[string]string{"lts/*": "lts/krypton", "lts/krypton": "v24.2.0", "trabalho": "lts/jod", "a": "b", "b": "a"}
	alias := func(n string) string { return al[n] }
	for in, quer := range map[string]string{"lts/hydrogen": "18", "lts/jod\n": "22", "lts/*": "24", "v20.1.0": "20.1.0", "18": "18", "node": "*", "trabalho": "22", " lts/Iron ": "20"} {
		if v := especNode(in, alias); v != quer {
			t.Errorf("%q deu %q, queria %q", in, v, quer)
		}
	}
	especNode("a", alias) // em círculo: só não pode ficar preso
	for in, quer := range map[string]string{"^12.20 || ^24": "24", ">=18": "24", "^20": "20", ">=18 <21": "20", "19.3.0": "19.3.0", "^16 || ^19": "16"} {
		c, err := semver.NewConstraint(in)
		if err != nil {
			t.Fatal(err)
		}
		if v := nodeAInstalar(c, in); v != quer {
			t.Errorf("%q propõe %q, queria %q", in, v, quer)
		}
	}
}

func TestOrtografiaComHifenes(t *testing.T) {
	d := abrirDicio("assets/pt_PT.aff", "assets/pt_PT.dic")
	if d == nil {
		t.Skip("sem dicionário")
	}
	t0 := time.Now()
	d.certa(strings.Repeat("ab-", 55) + "zzz")
	d.certa(strings.Repeat("casa-", 30) + "xqz")
	if x := time.Since(t0); x > 2*time.Second {
		t.Errorf("demorou %v", x)
	}
	for p, quer := range map[string]bool{"guarda-chuva": true, "casa-mesa": true, "casa-xqzw": false} {
		if d.certa(p) != quer {
			t.Error(p, !quer)
		}
	}
}

func TestExtensaoAMeio(t *testing.T) {
	comDados(t)
	nova := func(versao string) string {
		d, err := os.MkdirTemp(dataDir, "x")
		if err != nil {
			t.Fatal(err)
		}
		escrever(t, filepath.Join(d, "package.json"), `{"name":"tema","publisher":"eu","version":"`+versao+`","contributes":{"themes":[{"label":"A","uiTheme":"vs-dark","path":"./a.json"}]}}`)
		return d
	}
	os.MkdirAll(pastaExt(), 0o755)
	for _, v := range []string{"1.0.0", "2.0.0"} {
		if _, err := colocar(nova(v)); err != nil {
			t.Fatal(err)
		}
	}
	es, _ := os.ReadDir(pastaExt())
	if len(es) != 1 || !strings.Contains(lido(filepath.Join(pastaExt(), es[0].Name(), "package.json")), "2.0.0") {
		t.Errorf("ficou %v", es)
	}
	if strings.Contains(es[0].Name(), ".velho") {
		t.Error("sobrou a pasta antiga")
	}
}

func TestSomaDaExtensao(t *testing.T) {
	comDados(t)
	os.MkdirAll(pastaExt(), 0o755)
	soma := strings.Repeat("0", 64)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".sha256") {
			io.WriteString(w, soma)
		} else {
			io.WriteString(w, "não é um zip")
		}
	}))
	defer s.Close()
	antes := lojaExt
	lojaExt = s.URL
	defer func() { lojaExt = antes }()
	q := map[string]any{"Namespace": "eu", "Name": "x", "Version": "1.0.0"}
	if cod, r := pede(apiExtInstalar, "", q); cod != 502 || !strings.Contains(r, "estragada") {
		t.Errorf("aceitou uma soma errada: %d %s", cod, r)
	}
	soma = fmt.Sprintf("%x", sha256.Sum256([]byte("não é um zip")))
	if _, r := pede(apiExtInstalar, "", q); strings.Contains(r, "estragada") {
		t.Error("recusou a soma certa:", r)
	}
}

func TestRascunhos(t *testing.T) {
	comDados(t)
	c := "/p/a.txt"
	pede(apiRascunho, "", map[string]any{"Caminho": c, "Texto": "por guardar", "Mtime": 5})
	pede(apiRascunho, "", map[string]any{"Caminho": "/p2/b.txt", "Texto": "outro"})
	if _, s := pede(apiRascunho, "c="+c, nil); !strings.Contains(s, `"ha":true`) || !strings.Contains(s, "por guardar") {
		t.Error(s)
	}
	if _, s := pede(apiRascunhos, "c=/p", nil); strings.TrimSpace(s) != `["/p/a.txt"]` {
		t.Error(s)
	}
	for range 2 { // apagar duas vezes não é erro
		if cod, s := pede(apiRascunho, "", map[string]any{"Caminho": c, "Apagar": true}); cod != 200 {
			t.Error(cod, s)
		}
	}
	if _, s := pede(apiRascunho, "c="+c, nil); !strings.Contains(s, `"ha":false`) {
		t.Error(s)
	}
}
