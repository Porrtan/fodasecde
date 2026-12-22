package main

import (
	"bufio"
	"os"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Verificador em Go para dicionários do Hunspell: lê o que os de português e inglês usam
// (prefixos, sufixos, REP e TRY). Existe para Windows, onde não há Hunspell instalado.

type afixo struct {
	tira, junta string
	cond        [][]rune // por posição; a primeira runa '^' nega, vazio aceita tudo
	flag        rune
	cruza       bool
}
type dicio struct {
	pal      map[string]string  // palavra -> marcas
	mistas   map[string]bool    // as que têm maiúsculas pelo meio (“GHz”), tal como ficam TODAS EM MAIÚSCULAS
	suf, pre map[string][]afixo // pelo texto que acrescentam
	maxS     int
	maxP     int
	rep      [][2]string
	corta    []string // BREAK: onde se pode partir uma palavra; vazio é em qualquer hífen
	try      []rune
	proibida rune // FORBIDDENWORD: está na lista para ser dada como erro
	calada   rune // NOSUGGEST: é certa, mas não se sugere
}

// marca lê a marca de um afixo: uma letra, que com FLAG UTF-8 pode ocupar mais de um byte.
func marca(s string) rune { r, _ := utf8.DecodeRuneInString(s); return r }

func condicao(s string) (out [][]rune) {
	if s == "." {
		return nil
	}
	r := []rune(s)
	for i := 0; i < len(r); i++ {
		if r[i] == '[' {
			j := i + 1
			for j < len(r) && r[j] != ']' {
				j++
			}
			out = append(out, r[i+1:j])
			i = j
		} else if r[i] == '.' {
			out = append(out, nil)
		} else {
			out = append(out, []rune{r[i]})
		}
	}
	return
}
func serveCond(c [][]rune, r []rune) bool { // r tem o tamanho de c
	for i, k := range c {
		if len(k) == 0 {
			continue
		}
		nega := len(k) > 1 && k[0] == '^'
		if nega {
			k = k[1:]
		}
		tem := false
		for _, x := range k {
			tem = tem || x == r[i]
		}
		if tem == nega {
			return false
		}
	}
	return true
}
func abrirDicio(aff, dic string) *dicio {
	f, err := os.Open(aff)
	if err != nil {
		return nil
	}
	defer f.Close()
	d := &dicio{pal: map[string]string{}, mistas: map[string]bool{}, suf: map[string][]afixo{}, pre: map[string][]afixo{}}
	cruza := map[string]bool{}
	for s := bufio.NewScanner(f); s.Scan(); {
		c := strings.Fields(strings.TrimPrefix(s.Text(), "\uFEFF"))
		if len(c) < 2 {
			continue
		}
		switch c[0] {
		case "TRY":
			d.try = []rune(c[1])
		case "BREAK":
			if _, err := strconv.Atoi(c[1]); err != nil { // a primeira linha só diz quantas são
				d.corta = append(d.corta, c[1])
			}
		case "FORBIDDENWORD":
			d.proibida = marca(c[1])
		case "NOSUGGEST":
			d.calada = marca(c[1])
		case "REP":
			if len(c) >= 3 {
				d.rep = append(d.rep, [2]string{c[1], strings.ReplaceAll(c[2], "_", " ")})
			}
		case "SFX", "PFX":
			if len(c) == 4 && (c[2] == "Y" || c[2] == "N") {
				cruza[c[0]+c[1]] = c[2] == "Y"
				continue
			}
			if len(c) < 4 {
				continue
			}
			a := afixo{tira: c[2], junta: strings.SplitN(c[3], "/", 2)[0], flag: marca(c[1]), cruza: cruza[c[0]+c[1]]}
			if len(c) > 4 {
				a.cond = condicao(c[4])
			}
			if a.tira == "0" {
				a.tira = ""
			}
			if a.junta == "0" {
				a.junta = ""
			}
			if c[0] == "SFX" {
				d.suf[a.junta] = append(d.suf[a.junta], a)
				d.maxS = max(d.maxS, len(a.junta))
			} else {
				d.pre[a.junta] = append(d.pre[a.junta], a)
				d.maxP = max(d.maxP, len(a.junta))
			}
		}
	}
	g, err := os.Open(dic)
	if err != nil {
		return nil
	}
	defer g.Close()
	s := bufio.NewScanner(g)
	s.Scan() // número de palavras
	for s.Scan() {
		c := strings.FieldsFunc(s.Text(), func(r rune) bool { return r == ' ' || r == '\t' })
		if len(c) == 0 {
			continue
		}
		p, m := c[0], ""
		if i := strings.IndexByte(p[1:], '/'); i >= 0 {
			p, m = p[:i+1], p[i+2:]
		}
		d.pal[p] += m + "\x00" // a mesma palavra pode ter várias entradas
		if min, mai := strings.ToLower(p), strings.ToUpper(p); p != min && p != mai && p != titulo(min) && (d.proibida == 0 || !strings.ContainsRune(m, d.proibida)) {
			d.mistas[mai] = true
		}
	}
	return d
}

// tem diz se alguma entrada da palavra tem todas as marcas pedidas.
func (d *dicio) tem(p string, fs ...rune) bool {
	m, ok := d.pal[p]
	if !ok {
		return false
	}
	if len(fs) == 0 {
		return true
	}
	for _, e := range strings.Split(m, "\x00") {
		todas := e != ""
		for _, f := range fs {
			todas = todas && strings.ContainsRune(e, f)
		}
		if todas {
			return true
		}
	}
	return false
}
func (d *dicio) semSufixo(p string, f func(base string, a afixo) bool) bool {
	for n := 0; n <= min(d.maxS, len(p)-1); n++ {
		for _, a := range d.suf[p[len(p)-n:]] {
			b := p[:len(p)-n] + a.tira
			if k := len(a.cond); k > 0 {
				r := []rune(b)
				if len(r) < k || !serveCond(a.cond, r[len(r)-k:]) {
					continue
				}
			}
			if f(b, a) {
				return true
			}
		}
	}
	return false
}
func (d *dicio) forma(p string) bool {
	if d.proibida != 0 && d.tem(p, d.proibida) {
		return false
	}
	if d.tem(p) {
		return true
	}
	if d.semSufixo(p, func(b string, a afixo) bool { return d.tem(b, a.flag) }) {
		return true
	}
	for n := 1; n <= min(d.maxP, len(p)-1); n++ {
		for _, a := range d.pre[p[:n]] {
			b := a.tira + p[n:]
			if k := len(a.cond); k > 0 {
				r := []rune(b)
				if len(r) < k || !serveCond(a.cond, r[:k]) {
					continue
				}
			}
			if d.tem(b, a.flag) || (a.cruza && d.semSufixo(b, func(c string, s afixo) bool { return s.cruza && d.tem(c, s.flag, a.flag) })) {
				return true
			}
		}
	}
	return false
}
func titulo(p string) string {
	r, n := utf8.DecodeRuneInString(p)
	return string(unicode.ToUpper(r)) + p[n:]
}
func (d *dicio) certaSo(p string) bool {
	if d.forma(p) {
		return true
	}
	min, r := strings.ToLower(p), []rune(p)
	if min == p || len(r) == 0 {
		return false
	}
	if strings.ToUpper(p) == p { // TUDO EM MAIÚSCULAS
		return d.forma(min) || d.forma(titulo(min)) || d.mistas[p]
	}
	return unicode.IsUpper(r[0]) && string(r[1:]) == strings.ToLower(string(r[1:])) && d.forma(min)
}
func numero(p string) bool {
	sep := true
	for _, c := range p {
		if c >= '0' && c <= '9' {
			sep = false
		} else if (c == '.' || c == ',' || c == '-') && !sep {
			sep = true
		} else {
			return false
		}
	}
	return !sep
}
func (d *dicio) certaParte(p string) bool {
	s := strings.TrimRight(p, ".")
	// Uma abreviatura (“aprox.”) está no dicionário com o ponto.
	return s == "" || numero(s) || d.certaSo(s) || (s != p && d.certaSo(s+"."))
}
func (d *dicio) certa(p string) bool {
	if len(p) > 176 { // o mesmo limite do Hunspell
		return false
	}
	if d.certaParte(p) {
		return true
	}
	if len(d.corta) > 0 {
		return d.certaCortada(p)
	}
	// Como no Hunspell, uma palavra com hífen vale se cada parte valer. Uma parte pode ter hífenes (“guarda-chuva”).
	ps := strings.Split(p, "-")
	if len(ps) < 2 {
		return false
	}
	vale := make([]bool, len(ps)+1) // vale[i]: as primeiras i partes estão certas
	vale[0] = true
	for i := 1; i <= len(ps); i++ {
		for j := 0; j < i && !vale[i]; j++ {
			vale[i] = vale[j] && d.certaParte(strings.Trim(strings.Join(ps[j:i], "-"), "-"))
		}
	}
	return vale[len(ps)]
}

// certaCortada segue as regras BREAK do dicionário: “^ex-” aceita ex- no começo, “-chefe$” aceita -chefe no fim, e as outras partem no meio.
func (d *dicio) certaCortada(p string) bool {
	for _, c := range d.corta {
		if x, ok := strings.CutPrefix(c, "^"); ok {
			if r, ok := strings.CutPrefix(p, x); ok && r != "" && d.certa(r) {
				return true
			}
		} else if x, ok := strings.CutSuffix(c, "$"); ok {
			if r, ok := strings.CutSuffix(p, x); ok && r != "" && d.certa(r) {
				return true
			}
		} else if a, b, ok := strings.Cut(p, c); ok && a != "" && b != "" && d.certa(a) && d.certa(b) {
			return true
		}
	}
	return false
}
func (d *dicio) juntar(p string) { d.pal[p] += "\x00" }
func (d *dicio) sugerir(p string) (out []string) {
	visto := map[string]bool{p: true}
	maius := titulo(p) == p && strings.ToLower(p) != p
	tenta := func(s string) {
		if visto[s] || s == "" {
			return
		}
		visto[s] = true
		for _, x := range strings.Fields(s) {
			if d.calada != 0 && d.tem(x, d.calada) {
				return
			}
			if !d.certa(x) && !(maius && d.certa(titulo(x))) {
				return
			}
		}
		out = append(out, s)
	}
	r := []rune(strings.ToLower(p))
	for _, t := range d.rep {
		for i := 0; i+len(t[0]) <= len(string(r)); i++ {
			if s := string(r); strings.HasPrefix(s[i:], t[0]) {
				tenta(s[:i] + t[1] + s[i+len(t[0]):])
			}
		}
	}
	junta := func(ps ...[]rune) {
		var x []rune
		for _, q := range ps {
			x = append(x, q...)
		}
		tenta(string(x))
	}
	letras := []rune{}
	for _, c := range d.try {
		if unicode.IsLower(c) {
			letras = append(letras, c)
		}
	}
	for i := 0; i+1 < len(r); i++ {
		junta(r[:i], []rune{r[i+1], r[i]}, r[i+2:])
	}
	// Primeiro as trocas de acento, que são o erro mais comum.
	for pass := 0; pass < 2; pass++ {
		for i := range r {
			for _, c := range letras {
				if (semAcento(c) == semAcento(r[i])) == (pass == 0) {
					junta(r[:i], []rune{c}, r[i+1:])
				}
			}
		}
	}
	for i := range r {
		junta(r[:i], r[i+1:])
	}
	for i := 0; i <= len(r); i++ {
		for _, c := range letras {
			junta(r[:i], []rune{c}, r[i:])
		}
	}
	for i := 2; i < len(r)-1; i++ {
		junta(r[:i], []rune(" "), r[i:])
	}
	tenta(titulo(string(r)))
	if maius {
		for i := range out {
			out[i] = titulo(out[i])
		}
	}
	return
}
func semAcento(c rune) rune {
	for _, g := range []string{"aáàâã", "eéèê", "ií", "oóòôõ", "uúü", "cç"} {
		if strings.ContainsRune(g, c) {
			return rune(g[0])
		}
	}
	return c
}
