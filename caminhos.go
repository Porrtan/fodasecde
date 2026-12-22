package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
)

// A interface vê sempre caminhos com "/" e a começar por "/". Em Windows, C:\Users\ana é mostrado como /c:/Users/ana
// e traduzido aqui, à entrada e à saída. Em Linux estas funções não mudam nada.
const emWindows = runtime.GOOS == "windows"

func juntar(p ...string) string { return filepath.ToSlash(filepath.Join(p...)) }
func limpo(p string) string     { return filepath.ToSlash(filepath.Clean(p)) }
func casa() string              { c, _ := os.UserHomeDir(); return filepath.ToSlash(c) }

// acima devolve a pasta que contém d, ou "" quando já não há nenhuma.
func acima(d string) string {
	p := filepath.ToSlash(filepath.Dir(d))
	if p == filepath.ToSlash(d) || p == "." {
		return ""
	}
	return p
}

var (
	caminhoUI    = regexp.MustCompile(`^/([A-Za-z]:)(/.*)?$`)
	noComando    = regexp.MustCompile(`(^|['"\s=])/([A-Za-z]:/)`)
	naResposta   = regexp.MustCompile(`"([A-Za-z]):((?:\\\\|/)[^"]*)"`)
	noGit        = regexp.MustCompile(`(?m)(^|\s)([A-Za-z]):/`)
	uriServidor  = regexp.MustCompile(`file:///([A-Za-z])(?::|%3[Aa])`)
	noProtocolo  = regexp.MustCompile(`"/([A-Za-z]:/)`)
	semTraduzir  = map[string]bool{"Texto": true, "Palavras": true, "Stdin": true}
	comandosComC = map[string]bool{"rev-parse": true, "worktree": true}
)

func nativo(s string) string {
	if !emWindows {
		return s
	}
	if m := caminhoUI.FindStringSubmatch(s); m != nil {
		if m[2] == "" {
			return m[1] + "/"
		}
		return m[1] + m[2]
	}
	return s
}
func comandoNativo(s string) string {
	if !emWindows {
		return s
	}
	return noComando.ReplaceAllString(s, "$1$2")
}
func minus(b []byte) []byte { return bytes.ToLower(b) }

// paraUI traduz os textos JSON que são, inteiros, um caminho do Windows.
func paraUI(b []byte) []byte {
	if !emWindows {
		return b
	}
	return naResposta.ReplaceAllFunc(b, func(m []byte) []byte {
		out := append([]byte(`"/`), minus(m[1:2])...)
		return append(out, bytes.ReplaceAll(m[2:], []byte(`\\`), []byte("/"))...)
	})
}
func saidaGit(s string, args []string) string {
	if !emWindows || len(args) == 0 || !comandosComC[args[0]] {
		return s
	}
	return string(noGit.ReplaceAllFunc([]byte(s), func(m []byte) []byte {
		n := len(m)
		return append(append(append([]byte{}, m[:n-3]...), '/'), append(minus(m[n-3:n-2]), ':', '/')...)
	}))
}

// Os servidores escrevem o mesmo endereço de várias formas; a interface usa sempre file:///c%3A/.
func uriUI(b []byte) []byte {
	if !emWindows {
		return b
	}
	return uriServidor.ReplaceAllFunc(b, func(m []byte) []byte {
		return append(append([]byte("file:///"), minus(m[8:9])...), "%3A"...)
	})
}
func protocoloNativo(b []byte) []byte {
	if !emWindows {
		return b
	}
	return noProtocolo.ReplaceAll(b, []byte(`"$1`))
}

func traduzir(v any, k string) any {
	switch x := v.(type) {
	case string:
		if semTraduzir[k] {
			return x
		}
		return nativo(x)
	case []any:
		for i := range x {
			x[i] = traduzir(x[i], k)
		}
	case map[string]any:
		for c, y := range x {
			x[c] = traduzir(y, c)
		}
	}
	return v
}

// pedidoNativo traduz os caminhos de um pedido da interface.
func pedidoNativo(r *http.Request) *http.Request {
	if !emWindows {
		return r
	}
	q := r.URL.Query()
	for k, l := range q {
		for i := range l {
			if k == "cmd" {
				l[i] = comandoNativo(l[i])
			} else if k != "q" && k != "p" {
				l[i] = nativo(l[i])
			}
		}
	}
	r.URL.RawQuery = q.Encode()
	if r.Method != "POST" || r.Body == nil || !bytes.HasPrefix([]byte(r.URL.Path), []byte("/api/")) || bytes.HasPrefix([]byte(r.URL.Path), []byte("/api/docker/")) {
		return r
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 64<<20))
	if err != nil {
		return r
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	var v any
	if d.Decode(&v) == nil {
		if n, err := json.Marshal(traduzir(v, "")); err == nil {
			b = n
		}
	}
	r.Body = io.NopCloser(bytes.NewReader(b))
	r.ContentLength = int64(len(b))
	return r
}
