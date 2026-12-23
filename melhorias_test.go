package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCodificacoes(t *testing.T) {
	for _, c := range []struct {
		b          []byte
		texto, cod string
	}{
		{[]byte("ação\r\n"), "ação\r\n", ""},
		{[]byte("\xEF\xBB\xBFx"), "\uFEFFx", ""},
		{[]byte("pre\xe7o \x80 5 \x93sim\x94 \x81\n"), "preço € 5 “sim” \u0081\n", "latin1"},
		{[]byte{0xFF, 0xFE, 'o', 0, 0xE1, 0, '\n', 0}, "oá\n", "utf16le"},
		{[]byte{0xFE, 0xFF, 0, 'o', 0xD8, 0x3D, 0xDE, 0x00}, "o😀", "utf16be"},
	} {
		x, cod, ok := lerTexto(c.b)
		if !ok || x != c.texto || cod != c.cod {
			t.Errorf("%q: deu %q %q %v", c.b, x, cod, ok)
		}
		if b, err := escreverTexto(x, cod); err != nil || !bytes.Equal(b, c.b) {
			t.Errorf("%q não voltou igual: %q %v", c.b, b, err)
		}
	}
	for _, b := range [][]byte{{'a', 0, 'b'}, {0xFF, 0xFE, 'a'}, {0xFF, 0xFE, 0x00, 0xD8}} { // binário, cortado a meio, meio par
		if _, _, ok := lerTexto(b); ok {
			t.Errorf("%q passou por texto", b)
		}
	}
	if _, err := escreverTexto("漢", "latin1"); err == nil {
		t.Error("perdeu um carácter sem avisar")
	}
}

func TestRascunhoAntigo(t *testing.T) {
	comDados(t)
	escrever(t, ficheiroRascunho("/p/a.txt"), `{"Caminho":"/p/a.txt","Texto":"x","Latin1":true}`)
	if _, s := pede(apiRascunho, "c=/p/a.txt", nil); !strings.Contains(s, `"cod":"latin1"`) {
		t.Error(s)
	}
}

func TestExtensaoFalsa(t *testing.T) {
	d := comDados(t)
	os.MkdirAll(pastaExt(), 0o755)
	var z bytes.Buffer
	w := zip.NewWriter(&z)
	f, _ := w.Create("extension/package.json")
	f.Write([]byte(`{"name":"pdf","publisher":"tomoki1207","version":"1.2.2"}`))
	w.Close()
	c, soma := filepath.Join(d, "a.vsix"), ""
	escrever(t, c, z.String())
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".sha256") {
			fmt.Fprint(w, soma)
			return
		}
		w.Write(z.Bytes())
	}))
	defer s.Close()
	antes := lojaExt
	lojaExt = s.URL
	defer func() { lojaExt = antes }()
	for _, soma = range []string{"", strings.Repeat("0", 64)} {
		if cod, r := pede(apiExtInstalar, "", map[string]any{"Ficheiro": c}); cod != 400 || existeF(filepath.Join(pastaExt(), idPDF)) {
			t.Errorf("aceitou um leitor de PDF falso (soma %q): %d %s", soma, cod, r)
		}
	}
	soma = fmt.Sprintf("%x", sha256.Sum256(z.Bytes()))
	if cod, r := pede(apiExtInstalar, "", map[string]any{"Namespace": "eu", "Name": "tema", "Version": "1.0.0"}); cod != 400 || !strings.Contains(r, "outra extensão") {
		t.Errorf("uma extensão passou por outra: %d %s", cod, r)
	}
	if cod, r := pede(apiExtInstalar, "", map[string]any{"Ficheiro": c}); cod != 200 {
		t.Errorf("recusou o leitor oficial: %d %s", cod, r)
	}
}

func TestDicionarioBrasil(t *testing.T) {
	pt, br := abrirDicio("assets/pt_PT.aff", "assets/pt_PT.dic"), abrirDicio("assets/pt_BR.aff", "assets/pt_BR.dic")
	if pt == nil || br == nil {
		t.Fatal("faltam dicionários")
	}
	for _, p := range []string{"usuário", "salvar", "econômico", "carregando", "ônibus", "ação", "arquivos", "contato", "Você", "gerenciamento", "abacaxis", "guarda-chuva", "ex-presidente", "redator-chefe", "vice-diretor"} {
		if !br.certa(p) {
			t.Errorf("pt-BR não conhece %q", p)
		}
	}
	for _, p := range []string{"usuario", "açao", "carregandu", "econômicco", "ex-presidemte", "casa-xpto"} {
		if br.certa(p) {
			t.Errorf("pt-BR aceitou %q", p)
		}
	}
	if s := br.sugerir("usuario"); len(s) == 0 || s[0] != "usuário" {
		t.Errorf("sugestões de usuario: %v", s)
	}
	if pt.certa("econômico") {
		t.Error("pt-PT passou a aceitar formas do Brasil")
	}
}

func TestCorretorPorIdioma(t *testing.T) {
	comDados(t)
	appDir, _ = os.Getwd()
	escrever(t, ficheiroDicPessoal(), "xpto\n")
	for i, quer := range map[string]int{"pt-PT": 2, "pt-BR": 0, "": 2} {
		_, s := pede(apiOrtografia, "", map[string]any{"Palavras": []string{"econômico", "xpto"}, "Idioma": i})
		var m map[string]int
		if json.Unmarshal([]byte(s), &m); m["econômico"] != quer || m["xpto"] != 0 {
			t.Errorf("%q: %s", i, s)
		}
	}
}

// O texto do dicionário traz as abreviaturas com ponto, e as siglas com minúsculas pelo meio também se escrevem em maiúsculas.
func TestAbreviaturasESiglas(t *testing.T) {
	d := abrirDicio("assets/pt_BR.aff", "assets/pt_BR.dic")
	for p, certa := range map[string]bool{"aprox.": true, "Aprox.": true, "APROX.": true, "aprox": false, "casa.": true, "casa...": true, "xqzt.": false, "GHz": true, "GHZ": true, "Ghz": false} {
		if d.certa(p) != certa {
			t.Errorf("%q: %v", p, !certa)
		}
	}
	n := 0
	for p := range d.pal {
		if strings.HasSuffix(p, ".") && !d.certa(p) && !(d.proibida != 0 && d.tem(p, d.proibida)) {
			if n++; n < 10 {
				t.Errorf("%q está no dicionário e foi recusada", p)
			}
		}
	}
}
