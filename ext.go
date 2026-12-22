package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

func pastaExt() string { return filepath.Join(dataDir, "extensoes") }

type extensao struct {
	Pasta      string          `json:"pasta"`
	ID         string          `json:"id"`
	Nome       string          `json:"nome"`
	Versao     string          `json:"versao"`
	Temas      json.RawMessage `json:"temas,omitempty"`
	Icones     json.RawMessage `json:"icones,omitempty"`
	Instalada  bool            `json:"instalada"`
	Icone      string          `json:"icone"`
	Resumo     string          `json:"resumo"`
	importavel bool
}

// Extensões cujo conteúdo (temas, ícones, imagens) o FodaSeCode usa diretamente, sem correr o código delas.
var comMedia = map[string]bool{"jakobhoeg.vscode-pokemon": true, "nicosmartworking.cat-clapping": true, "tomoki1207.pdf": true}

func lerExt(dir string) *extensao {
	b, err := os.ReadFile(filepath.Join(dir, "package.json"))
	if err != nil {
		return nil
	}
	var p struct {
		Name, DisplayName, Publisher, Version, Icon, Description string
		Contributes                                              struct{ Themes, IconThemes json.RawMessage }
	}
	if json.Unmarshal(b, &p) != nil || p.Name == "" {
		return nil
	}
	nls := map[string]any{}
	if b, err := os.ReadFile(filepath.Join(dir, "package.nls.json")); err == nil {
		json.Unmarshal(b, &nls)
	}
	trad := func(s string) string {
		if strings.HasPrefix(s, "%") && strings.HasSuffix(s, "%") {
			if v, ok := nls[strings.Trim(s, "%")].(string); ok {
				return v
			}
		}
		return s
	}
	id := strings.ToLower(p.Publisher + "." + p.Name)
	e := &extensao{Pasta: filepath.Base(dir), ID: id, Nome: trad(p.DisplayName), Versao: p.Version, Temas: p.Contributes.Themes, Icones: p.Contributes.IconThemes, Icone: p.Icon, Resumo: trad(p.Description)}
	if e.Nome == "" {
		e.Nome = p.Name
	}
	e.importavel = len(e.Temas) > 2 || len(e.Icones) > 2 || comMedia[id]
	return e
}
func instaladas() []*extensao {
	es, _ := os.ReadDir(pastaExt())
	out := []*extensao{}
	for _, e := range es {
		if strings.HasPrefix(e.Name(), ".") { // a meio de instalar
			continue
		}
		if x := lerExt(filepath.Join(pastaExt(), e.Name())); x != nil {
			x.Instalada = true
			out = append(out, x)
		}
	}
	return out
}

type refVSCode struct {
	Identifier       struct{ ID string }
	Version          string
	RelativeLocation string
}

func doVSCode() []refVSCode {
	b, _ := os.ReadFile(filepath.Join(casa(), ".vscode", "extensions", "extensions.json"))
	var l []refVSCode
	json.Unmarshal(b, &l)
	return l
}
func apiExt(w http.ResponseWriter, r *http.Request) {
	inst := instaladas()
	vs := []*extensao{}
	for _, v := range doVSCode() {
		x := lerExt(filepath.Join(casa(), ".vscode", "extensions", v.RelativeLocation))
		if x == nil {
			continue
		}
		x.Temas, x.Icones = nil, nil
		for _, i := range inst {
			x.Instalada = x.Instalada || i.ID == x.ID
		}
		vs = append(vs, x)
	}
	sort.Slice(vs, func(i, j int) bool { return vs[i].ID < vs[j].ID })
	responder(w, map[string]any{"instaladas": inst, "vscode": vs})
}

func copiarArvore(de, para string) error {
	return filepath.WalkDir(de, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(de, p)
		alvo := filepath.Join(para, rel)
		if d.IsDir() {
			if d.Name() == "node_modules" {
				return filepath.SkipDir
			}
			return os.MkdirAll(alvo, 0o755)
		}
		if !d.Type().IsRegular() {
			return nil
		}
		f, err := os.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()
		g, err := os.Create(alvo)
		if err != nil {
			return err
		}
		if _, err = io.Copy(g, f); err != nil {
			g.Close()
			return err
		}
		return g.Close()
	})
}

// Troca a versão instalada só depois de a nova estar completa.
func colocar(tmp string) (*extensao, error) {
	e := lerExt(tmp)
	if e == nil {
		return nil, errors.New("extensão inválida")
	}
	if !idExt.MatchString(e.ID) {
		return nil, errors.New("identificador inválido")
	}
	fim := filepath.Join(pastaExt(), e.ID)
	velho := filepath.Join(pastaExt(), ".velho-"+e.ID)
	os.RemoveAll(velho)
	tinha := renomear(fim, velho) == nil
	if err := renomear(tmp, fim); err != nil {
		if tinha {
			renomear(velho, fim)
		}
		return nil, err
	}
	os.RemoveAll(velho)
	e.Pasta = e.ID
	return e, nil
}
func apiExtImportar(w http.ResponseWriter, r *http.Request) {
	n := 0
	for _, v := range doVSCode() {
		de := filepath.Join(casa(), ".vscode", "extensions", v.RelativeLocation)
		x := lerExt(de)
		if x == nil || !x.importavel {
			continue
		}
		tmp, err := os.MkdirTemp(pastaExt(), ".tmp-")
		if err == nil {
			err = copiarArvore(de, tmp)
		}
		if err == nil {
			_, err = colocar(tmp)
		}
		if err != nil {
			os.RemoveAll(tmp)
			falhar(w, 500, err.Error())
			return
		}
		n++
	}
	responder(w, map[string]int{"importadas": n})
}

var (
	idExt  = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*$`)
	parte  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]*$`)
	reSoma = regexp.MustCompile(`\b[0-9A-Fa-f]{64}\b`)
	webExt = &http.Client{Timeout: 90 * time.Second}
)

var lojaExt = "https://open-vsx.org" // os testes usam outra

func apiExtProcurar(w http.ResponseWriter, r *http.Request) {
	q := url.Values{"query": {r.URL.Query().Get("q")}, "category": {"Themes"}, "size": {"30"}, "sortBy": {"downloadCount"}, "sortOrder": {"desc"}}
	if q.Get("query") != "" {
		q.Set("sortBy", "relevance")
	}
	res, err := webExt.Get(lojaExt + "/api/-/search?" + q.Encode())
	if err != nil {
		falhar(w, 502, "sem ligação ao Open VSX")
		return
	}
	defer res.Body.Close()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(res.StatusCode)
	io.Copy(w, res.Body)
}
func apiExtInstalar(w http.ResponseWriter, r *http.Request) {
	var q struct{ Namespace, Name, Version, Ficheiro string }
	if !ler(w, r, &q) {
		return
	}
	vsix := q.Ficheiro
	if vsix == "" {
		if !parte.MatchString(q.Namespace) || !parte.MatchString(q.Name) || !parte.MatchString(q.Version) {
			falhar(w, 400, "extensão inválida")
			return
		}
		sitio := fmt.Sprintf("%s/api/%s/%s/%s/file/%s.%s-%s", lojaExt, q.Namespace, q.Name, q.Version, q.Namespace, q.Name, q.Version)
		res, err := webExt.Get(sitio + ".vsix")
		if err != nil {
			falhar(w, 502, "não foi possível transferir a extensão")
			return
		}
		defer res.Body.Close()
		if res.StatusCode != 200 {
			falhar(w, 502, "não foi possível transferir a extensão")
			return
		}
		f, err := os.CreateTemp("", "fodasecode-*.vsix")
		if err != nil {
			falhar(w, 500, err.Error())
			return
		}
		defer os.Remove(f.Name())
		h := sha256.New()
		n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(res.Body, 100<<20+1))
		f.Close()
		if err != nil || n > 100<<20 {
			falhar(w, 502, "transferência incompleta ou demasiado grande")
			return
		}
		// As extensões antigas não têm a soma publicada; quando há, tem de bater certo.
		if s := somaPublicada(sitio + ".sha256"); s != "" && s != hex.EncodeToString(h.Sum(nil)) {
			falhar(w, 502, "a extensão chegou estragada; tente outra vez")
			return
		}
		vsix = f.Name()
	}
	espera := ""
	if q.Ficheiro == "" {
		espera = strings.ToLower(q.Namespace + "." + q.Name)
	}
	e, err := extrairVsix(vsix, espera)
	if err != nil {
		falhar(w, 400, err.Error())
		return
	}
	responder(w, e)
}
func somaPublicada(u string) string {
	res, err := webExt.Get(u)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 1<<10))
	if res.StatusCode != 200 {
		return ""
	}
	return strings.ToLower(reSoma.FindString(string(b)))
}

// O leitor de PDF é a única extensão cujos scripts correm: só serve o que está publicado no Open VSX.
const idPDF = "tomoki1207.pdf"

func pdfOficial(c, versao string) bool {
	if !parte.MatchString(versao) {
		return false
	}
	f, err := os.Open(c)
	if err != nil {
		return false
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return false
	}
	s := somaPublicada(fmt.Sprintf("%s/api/tomoki1207/pdf/%s/file/%s-%s.sha256", lojaExt, versao, idPDF, versao))
	return s != "" && s == hex.EncodeToString(h.Sum(nil))
}

// extrairVsix instala o pacote. Com "espera", o pacote tem de ser essa extensão e não outra a fazer-se passar por ela.
func extrairVsix(c, espera string) (*extensao, error) {
	z, err := zip.OpenReader(c)
	if err != nil {
		return nil, errors.New("o ficheiro não é um .vsix válido")
	}
	defer z.Close()
	tmp, err := os.MkdirTemp(pastaExt(), ".tmp-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)
	var total int64
	for _, f := range z.File {
		rel, ok := strings.CutPrefix(f.Name, "extension/")
		if !ok || rel == "" || strings.HasSuffix(rel, "/") || strings.HasPrefix(rel, "node_modules/") || !f.Mode().IsRegular() {
			continue
		}
		if !filepath.IsLocal(rel) {
			return nil, errors.New("o pacote contém caminhos inseguros")
		}
		alvo := filepath.Join(tmp, rel)
		os.MkdirAll(filepath.Dir(alvo), 0o755)
		in, err := f.Open()
		if err != nil {
			return nil, err
		}
		out, err := os.Create(alvo)
		if err != nil {
			in.Close()
			return nil, err
		}
		n, err := io.Copy(out, io.LimitReader(in, 100<<20))
		in.Close()
		out.Close()
		total += n
		if err != nil {
			return nil, err
		}
		if total > 400<<20 {
			return nil, errors.New("pacote demasiado grande")
		}
	}
	e := lerExt(tmp)
	if e == nil || !e.importavel {
		return nil, errors.New("esta extensão não traz temas nem ícones que o FodaSeCode possa usar")
	}
	if espera != "" && e.ID != espera {
		return nil, errors.New("o pacote diz ser outra extensão: " + e.ID)
	}
	if e.ID == idPDF && !pdfOficial(c, e.Versao) {
		return nil, errors.New("não consegui confirmar que este é o leitor de PDF oficial. Verifique a ligação à Internet ou use o ficheiro do Open VSX")
	}
	return colocar(tmp)
}
func apiExtRemover(w http.ResponseWriter, r *http.Request) {
	var q struct{ ID string }
	if !ler(w, r, &q) {
		return
	}
	if !idExt.MatchString(q.ID) {
		falhar(w, 400, "identificador inválido")
		return
	}
	terminar(w, os.RemoveAll(filepath.Join(pastaExt(), q.ID)))
}
