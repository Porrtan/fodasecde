//go:build linux

package main

import (
	"bufio"
	"math/rand"
	"os"
	"strings"
	"testing"
)

// Compara o verificador próprio com o Hunspell do sistema em formas certas e estragadas.
func TestHunspellIgual(t *testing.T) {
	for _, l := range [][2]string{{"assets/pt_PT.aff", "assets/pt_PT.dic"}, {"assets/pt_BR.aff", "assets/pt_BR.dic"}, {"/usr/share/hunspell/en_US.aff", "/usr/share/hunspell/en_US.dic"}} {
		if _, err := os.Stat(l[1]); err != nil {
			t.Logf("sem %s: não comparado", l[1])
			continue
		}
		h, d := abrirDic(l[0], l[1]), abrirDicio(l[0], l[1])
		rnd := rand.New(rand.NewSource(1))
		var ps []string
		f, _ := os.Open(l[1])
		for s := bufio.NewScanner(f); s.Scan(); {
			p := strings.FieldsFunc(s.Text()+" ", func(r rune) bool { return r == '/' || r == ' ' || r == '\t' })
			if len(p) == 0 || rnd.Intn(4) > 0 {
				continue
			}
			ps = append(ps, p[0])
		}
		f.Close()
		letras := []rune("aeioursmç-é")
		n := len(ps)
		var suf []string
		for k := range d.suf {
			suf = append(suf, k)
		}
		for _, p := range ps[:n] {
			r := []rune(p)
			ps = append(ps, strings.ToUpper(p), titulo(p), p+suf[rnd.Intn(len(suf))], string(r[:max(1, len(r)-1)])+suf[rnd.Intn(len(suf))])
			i := rnd.Intn(len(r))
			ps = append(ps, string(r[:i])+string(letras[rnd.Intn(len(letras))])+string(r[i+1:]))
			for pre := range d.pre {
				if rnd.Intn(12) == 0 {
					ps = append(ps, pre+p)
				}
			}
		}
		mau, certas := 0, 0
		for _, p := range ps {
			a, b := h.certa(p), d.certa(p)
			if a {
				certas++
			}
			if a != b {
				if mau++; mau <= 25 {
					t.Logf("%q hunspell=%v nosso=%v", p, a, b)
				}
			}
		}
		t.Logf("%s: %d palavras, %d certas, %d diferenças", l[0], len(ps), certas, mau)
		if mau*1000 > len(ps) {
			t.Errorf("diferenças a mais")
		}
		for _, p := range []string{"utilisador", "coracao", "ficheros", "Portugual"} {
			t.Log(p, h.sugerir(p), "|", d.sugerir(p))
		}
	}
}
