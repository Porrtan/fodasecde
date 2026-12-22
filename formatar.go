package main

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	rePrettier = regexp.MustCompile(`(?i)\.(m?[jt]s|cjs|cts|[jt]sx|vue|json|jsonc|json5|css|scss|less|html?|md|mdx|ya?ml|graphql|gql)$`)
	rePHP      = regexp.MustCompile(`(?i)\.php$`)
)

// Procura para cima, sem sair do projeto. Devolve "" se não houver.
func paraCima(dir, raiz string, nomes ...string) string {
	for {
		for _, n := range nomes {
			if p := filepath.Join(dir, n); existeF(p) {
				return p
			}
		}
		pai := filepath.Dir(dir)
		if dir == raiz || pai == dir {
			return ""
		}
		dir = pai
	}
}

// Formata o texto sem tocar no ficheiro. O Prettier só corre durante o pedido, por isso não gasta RAM no resto do tempo.
func formatar(caminho, texto, recuo string) (string, error) {
	nome, dir := filepath.Base(caminho), filepath.Dir(caminho)
	raiz := dir
	if projetoAtual != "" && strings.HasPrefix(caminho, filepath.Clean(projetoAtual)+string(filepath.Separator)) {
		raiz = filepath.Clean(projetoAtual)
	}
	var prog string
	var args []string
	php := rePHP.MatchString(nome) && !strings.HasSuffix(strings.ToLower(nome), ".blade.php")
	switch {
	case php || rePrettier.MatchString(nome):
		nosso := filepath.Join(ferrDir, "lsp", "node_modules")
		cli := filepath.Join(nosso, "prettier", "bin", "prettier.cjs")
		if !php { // a versão do projeto, se a tiver, para dar o mesmo resultado a toda a equipa
			if p := paraCima(dir, raiz, filepath.Join("node_modules", "prettier", "bin", "prettier.cjs"), filepath.Join("node_modules", "prettier", "bin-prettier.js")); p != "" {
				cli = p
			}
		}
		if !existeF(cli) {
			return "", errors.New("falta o Prettier nesta instalação")
		}
		prog, args = nodeInterno(), []string{cli, "--stdin-filepath", caminho}
		if php {
			args = append(args, "--plugin", filepath.Join(nosso, "@prettier", "plugin-php", "src", "index.mjs"))
		}
		// Sem regras no projeto, mantém-se o recuo que o ficheiro já usa.
		if paraCima(dir, raiz, ".prettierrc", ".prettierrc.json", ".prettierrc.yml", ".prettierrc.yaml", ".prettierrc.json5", ".prettierrc.js", ".prettierrc.cjs", ".prettierrc.mjs", ".prettierrc.ts", ".prettierrc.toml", "prettier.config.js", "prettier.config.cjs", "prettier.config.mjs", "prettier.config.ts", ".editorconfig") == "" {
			if recuo == "\t" {
				args = append(args, "--use-tabs", "--tab-width", "4")
			} else if n := len(recuo); n >= 1 && n <= 8 {
				args = append(args, "--tab-width", strconv.Itoa(n))
			}
			if !strings.HasSuffix(strings.ToLower(nome), "json") && strings.Count(texto, "'") > strings.Count(texto, `"`) {
				args = append(args, "--single-quote")
			}
		}
	case strings.HasSuffix(nome, ".go"):
		prog = "gofmt"
	case strings.HasSuffix(nome, ".rs"):
		prog, args = "rustfmt", []string{"--emit", "stdout"}
	case strings.HasSuffix(nome, ".py"):
		if _, err := exec.LookPath("ruff"); err == nil {
			prog, args = "ruff", []string{"format", "--stdin-filename", caminho, "-"}
		} else if _, err := exec.LookPath("black"); err == nil {
			prog, args = "black", []string{"-q", "--stdin-filename", caminho, "-"}
		} else {
			return "", errors.New("para formatar Python, instale o Ruff ou o Black")
		}
	default:
		return "", errSemFormatador
	}
	if _, err := exec.LookPath(prog); err != nil {
		return "", errors.New("falta o programa " + prog)
	}
	ctx, parar := context.WithTimeout(context.Background(), 20*time.Second)
	defer parar()
	c := comandoCtx(ctx, prog, args...)
	c.Dir, c.Stdin, c.Env = raiz, strings.NewReader(texto), append(os.Environ(), "NO_COLOR=1", "FORCE_COLOR=0")
	var s, e bytes.Buffer
	c.Stdout, c.Stderr = &s, &e
	if err := c.Run(); err != nil {
		if ctx.Err() != nil {
			return "", errors.New("demorou demasiado")
		}
		m, _, _ := strings.Cut(strings.TrimSpace(e.String()), "\n")
		if _, x, ok := strings.Cut(m, "SyntaxError: "); ok {
			m = "há um erro de sintaxe. " + x
		}
		if m == "" {
			m = err.Error()
		}
		return "", errors.New(m)
	}
	if s.Len() == 0 && strings.TrimSpace(texto) != "" {
		return "", errors.New("o formatador não devolveu nada")
	}
	return s.String(), nil
}

var errSemFormatador = errors.New("sem formatador para este tipo de ficheiro")

func apiFormatar(w http.ResponseWriter, r *http.Request) {
	var q struct{ Caminho, Texto, Recuo string }
	if !ler(w, r, &q) {
		return
	}
	t, err := formatar(q.Caminho, q.Texto, q.Recuo)
	if err == errSemFormatador {
		falhar(w, 415, err.Error())
		return
	}
	if err != nil {
		falhar(w, 422, err.Error())
		return
	}
	responderCru(w, map[string]string{"texto": t})
}
