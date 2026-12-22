package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"html"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

// ---------- Docker Engine ----------

var (
	dockMu       sync.Mutex
	dockHost     string
	dockCliente  *http.Client
	dockVisto    time.Time
	dockARenovar bool
)

// docker devolve a ligação em uso. Perguntar ao programa qual é o contexto pode demorar, por isso
// só se espera por ele da primeira vez; depois renova-se à parte.
func docker() (*http.Client, error) {
	dockMu.Lock()
	defer dockMu.Unlock()
	if dockCliente != nil {
		if time.Since(dockVisto) > 15*time.Second && !dockARenovar {
			dockARenovar = true
			go func() {
				host, err := hostDocker()
				dockMu.Lock()
				defer dockMu.Unlock()
				dockARenovar = false
				if err == nil {
					err = usarDocker(host)
				}
				if err != nil {
					dockCliente = nil
				}
			}()
		}
		return dockCliente, nil
	}
	host, err := hostDocker()
	if err == nil {
		err = usarDocker(host)
	}
	return dockCliente, err
}
func hostDocker() (string, error) {
	if h := os.Getenv("DOCKER_HOST"); h != "" {
		return h, nil
	}
	ctx, parar := context.WithTimeout(context.Background(), 6*time.Second)
	defer parar()
	c := comandoCtx(ctx, "docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
	c.WaitDelay = time.Second
	b, err := c.Output()
	if ctx.Err() != nil {
		return "", errors.New("o Docker demorou demasiado a responder")
	}
	if err != nil {
		return "", errors.New("o Docker não está instalado ou o contexto é inválido")
	}
	return strings.TrimSpace(string(b)), nil
}

// usarDocker é chamada com o trinco fechado.
func usarDocker(host string) error {
	dockVisto = time.Now()
	if host == dockHost && dockCliente != nil {
		return nil
	}
	rede, end, _ := strings.Cut(host, "://")
	if rede != "unix" && rede != "tcp" && rede != "npipe" {
		return errors.New("contextos " + rede + " não são suportados; mude para um contexto local")
	}
	dockHost = host
	dockCliente = &http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		if rede == "npipe" {
			return ligarPipe(ctx, end)
		}
		return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, rede, end)
	}, MaxIdleConns: 8, IdleConnTimeout: 30 * time.Second}}
	return nil
}

func apiDockerEngine(w http.ResponseWriter, r *http.Request) {
	c, err := docker()
	if err != nil {
		falhar(w, 503, err.Error())
		return
	}
	q := r.URL.Query()
	q.Del("t")
	req, _ := http.NewRequestWithContext(r.Context(), r.Method, "http://docker/"+strings.TrimPrefix(r.URL.Path, "/api/docker/engine/")+"?"+q.Encode(), r.Body)
	req.Header.Set("Content-Type", "application/json")
	res, err := c.Do(req)
	if err != nil {
		falhar(w, 503, "sem ligação ao Docker: "+err.Error())
		return
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotModified { // “já estava assim”: para nós correu bem
		responder(w, map[string]bool{"ok": true})
		return
	}
	w.Header().Set("Content-Type", res.Header.Get("Content-Type"))
	w.WriteHeader(res.StatusCode)
	io.Copy(w, res.Body)
}

type amostraCPU struct{ total, sistema uint64 }

var (
	cpuMu    sync.Mutex
	cpuAntes = map[string]amostraCPU{}
)

func pedirDocker(ctx context.Context, caminho string, v any) error {
	c, err := docker()
	if err != nil {
		return err
	}
	req, _ := http.NewRequestWithContext(ctx, "GET", "http://docker"+caminho, nil)
	res, err := c.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		return fmt.Errorf("docker: %s", res.Status)
	}
	return json.NewDecoder(res.Body).Decode(v)
}

type usoContentor struct {
	ID     string  `json:"id"`
	Mem    uint64  `json:"mem"`
	Limite uint64  `json:"limite"`
	CPU    float64 `json:"cpu"`
	Rx     uint64  `json:"rx"`
	Tx     uint64  `json:"tx"`
	Procs  int     `json:"procs"`
}

// RAM, CPU e rede de cada contentor ligado, com a mesma fórmula do "docker stats".
func apiDockerUso(w http.ResponseWriter, r *http.Request) {
	ctx, fim := context.WithTimeout(r.Context(), 10*time.Second)
	defer fim()
	var cs []struct{ Id string }
	if err := pedirDocker(ctx, "/containers/json", &cs); err != nil {
		falhar(w, 503, err.Error())
		return
	}
	res := make([]usoContentor, len(cs))
	var wg sync.WaitGroup
	for i := range cs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			var s struct {
				Memory_stats struct {
					Usage, Limit uint64
					Stats        map[string]uint64
				}
				Cpu_stats struct {
					Cpu_usage        struct{ Total_usage uint64 }
					System_cpu_usage uint64
				}
				Pids_stats struct{ Current int }
				Networks   map[string]struct{ Rx_bytes, Tx_bytes uint64 }
			}
			id := cs[i].Id
			if pedirDocker(ctx, "/containers/"+id+"/stats?stream=false&one-shot=true", &s) != nil {
				return
			}
			u := usoContentor{ID: id, Mem: s.Memory_stats.Usage, Limite: s.Memory_stats.Limit, Procs: s.Pids_stats.Current}
			cache := s.Memory_stats.Stats["inactive_file"]
			if cache == 0 {
				cache = s.Memory_stats.Stats["total_inactive_file"]
			}
			if cache < u.Mem {
				u.Mem -= cache
			}
			for _, n := range s.Networks {
				u.Rx += n.Rx_bytes
				u.Tx += n.Tx_bytes
			}
			ag := amostraCPU{s.Cpu_stats.Cpu_usage.Total_usage, s.Cpu_stats.System_cpu_usage}
			cpuMu.Lock()
			an, tem := cpuAntes[id]
			cpuAntes[id] = ag
			cpuMu.Unlock()
			if tem && ag.sistema > an.sistema && ag.total >= an.total {
				u.CPU = float64(ag.total-an.total) / float64(ag.sistema-an.sistema) * 100 // de todos os processadores: nunca passa dos 100%
			}
			res[i] = u
		}()
	}
	wg.Wait()
	vivos := map[string]bool{}
	out := []usoContentor{}
	for _, u := range res {
		if u.ID != "" {
			vivos[u.ID] = true
			out = append(out, u)
		}
	}
	cpuMu.Lock()
	for id := range cpuAntes {
		if !vivos[id] {
			delete(cpuAntes, id)
		}
	}
	cpuMu.Unlock()
	responder(w, map[string]any{"contentores": out, "ramMaquina": uint64(lerRAM().Total) << 20})
}

// ---------- sites em localhost ----------

type porta struct {
	Porta    int    `json:"porta"`
	URL      string `json:"url"`
	Titulo   string `json:"titulo"`
	Processo string `json:"processo"`
	Docker   bool   `json:"docker"`
}

var (
	sondaMu sync.Mutex
	sondas  = map[string]porta{} // por porta+inode, para tocar em cada serviço uma só vez
	// Bases de dados e afins: um pedido HTTP só lhes encheria os registos de erros.
	naoSondar = map[int]bool{22: true, 25: true, 53: true, 110: true, 139: true, 143: true, 445: true, 465: true, 587: true, 631: true, 993: true, 995: true, 1433: true, 1521: true, 3306: true, 3307: true, 3389: true, 5432: true, 5433: true, 5672: true, 5900: true, 6379: true, 11211: true, 27017: true}
	reTitulo  = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	semVerif  = &tls.Config{InsecureSkipVerify: true} // só usado para endereços desta máquina
)

// sondar vê se há um site na porta. O segundo valor diz se ficou sem resposta a tempo.
func sondar(p int, espera time.Duration) (porta, bool) {
	r, lenta := porta{Porta: p}, false
	c := &http.Client{Timeout: espera, Transport: &http.Transport{TLSClientConfig: semVerif, DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for _, esq := range []string{"http", "https"} {
		u := fmt.Sprintf("%s://localhost:%d/", esq, p)
		res, err := c.Get(u)
		if err != nil {
			var ne net.Error
			if lenta = errors.As(err, &ne) && ne.Timeout(); lenta {
				break // está ligado, mas ocupado: não vale a pena tentar em https
			}
			continue
		}
		b, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
		res.Body.Close()
		if esq == "http" && res.StatusCode == 400 && bytes.Contains(bytes.ToLower(b), []byte("https")) {
			continue // porta TLS a responder a HTTP simples
		}
		r.URL = u
		if m := reTitulo.FindSubmatch(b); m != nil {
			r.Titulo = strings.TrimSpace(html.UnescapeString(string(m[1])))
		}
		break
	}
	return r, lenta && r.URL == ""
}
func apiPortas(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("limpar") != "" {
		sondaMu.Lock()
		sondas = map[string]porta{}
		sondaMu.Unlock()
	}
	esc := escutas()
	nomes := map[int]string{}
	var cs []struct {
		Names []string
		Ports []struct{ PrivatePort, PublicPort int }
	}
	if pedirDocker(r.Context(), "/containers/json", &cs) == nil {
		for _, c := range cs {
			for _, p := range c.Ports {
				if p.PublicPort > 0 && len(c.Names) > 0 {
					nomes[p.PublicPort] = strings.TrimPrefix(c.Names[0], "/")
					if naoSondar[p.PrivatePort] {
						delete(esc, p.PublicPort)
					}
				}
			}
		}
	}
	proxMu.Lock()
	for _, p := range proxies {
		delete(esc, p.porta)
	}
	proxMu.Unlock()
	delete(esc, portaServidor)
	var mu sync.Mutex
	var wg sync.WaitGroup
	achadas := []porta{}
	sem := make(chan bool, 12)
	inodes := map[string]bool{}
	for p, ino := range esc {
		if naoSondar[p] {
			continue
		}
		inodes[ino] = true
		wg.Add(1)
		go func() {
			defer wg.Done()
			ch := fmt.Sprint(p, "/", ino)
			sondaMu.Lock()
			s, ok := sondas[ch]
			sondaMu.Unlock()
			if !ok {
				sem <- true
				var lenta bool
				s, lenta = sondar(p, 2500*time.Millisecond)
				<-sem
				sondaMu.Lock()
				sondas[ch] = s
				sondaMu.Unlock()
				if lenta { // um projeto grande pode demorar a compilar a primeira página: espera-se por ele à parte
					go func() {
						if s, _ := sondar(p, time.Minute); s.URL != "" {
							sondaMu.Lock()
							sondas[ch] = s
							sondaMu.Unlock()
						}
					}()
				}
			}
			s.Processo = ino
			mu.Lock()
			achadas = append(achadas, s)
			mu.Unlock()
		}()
	}
	wg.Wait()
	ds := donos(inodes)
	out := []porta{}
	for _, s := range achadas {
		s.Processo = ds[s.Processo]
		if n := nomes[s.Porta]; n != "" {
			s.Processo, s.Docker = n, true
		}
		if s.URL != "" {
			out = append(out, s)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Porta < out[j].Porta })
	responder(w, out)
}

// ---------- proxy de pré-visualização ----------

// Cada site é servido por uma porta própria. O proxy retira os cabeçalhos que impedem
// a pré-visualização, aceita certificados locais autoassinados e simula o telemóvel.
type proxy struct {
	porta  int
	alvo   *url.URL
	movel  string
	origem string
	usado  time.Time // com proxMu fechado
	ativos atomic.Int32
	ls     []net.Listener
}

const maxProxies = 40

// arrumarProxies fecha o que está parado há mais tempo quando já há muitos. É chamada com proxMu fechado.
func arrumarProxies() {
	for len(proxies) >= maxProxies {
		velho := ""
		for k, p := range proxies {
			if p.ativos.Load() == 0 && (velho == "" || p.usado.Before(proxies[velho].usado)) {
				velho = k
			}
		}
		if velho == "" {
			return
		}
		for _, l := range proxies[velho].ls {
			l.Close()
		}
		delete(proxies, velho)
	}
}

var (
	proxMu  sync.Mutex
	proxies = map[string]*proxy{}
	uas     = map[string]string{
		"ios":     "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
		"android": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36",
	}
	reHead = regexp.MustCompile(`(?i)<head[^>]*>`)
)

func eLoopback(h string) bool {
	if h == "localhost" || strings.HasSuffix(h, ".localhost") {
		return true
	}
	if ip := net.ParseIP(h); ip != nil {
		return ip.IsLoopback()
	}
	ips, err := net.LookupIP(h) // nomes locais definidos em /etc/hosts
	if err != nil || len(ips) == 0 {
		return false
	}
	for _, ip := range ips {
		if !ip.IsLoopback() {
			return false
		}
	}
	return true
}

func obterProxy(alvo *url.URL, movel string) (*proxy, error) {
	if (alvo.Scheme != "http" && alvo.Scheme != "https") || !eLoopback(alvo.Hostname()) {
		return nil, errors.New("só é possível pré-visualizar endereços desta máquina")
	}
	base := &url.URL{Scheme: alvo.Scheme, Host: alvo.Host}
	ch := base.String() + "|" + movel
	proxMu.Lock()
	defer proxMu.Unlock()
	if p := proxies[ch]; p != nil {
		p.usado = time.Now()
		return p, nil
	}
	arrumarProxies()
	// A mesma porta de cada vez, para o site não perder a sessão nem o que guardou no navegador.
	x := fnv.New32a()
	x.Write([]byte(ch))
	l, err := escutar(20000 + int(x.Sum32()%12000))
	if err != nil {
		l, err = escutar(0)
	}
	if err != nil {
		return nil, err
	}
	p := &proxy{porta: l[0].Addr().(*net.TCPAddr).Port, alvo: base, movel: movel, usado: time.Now(), ls: l}
	p.origem = fmt.Sprintf("http://localhost:%d", p.porta)
	proxies[ch] = p
	rp := &httputil.ReverseProxy{
		Transport:     &http.Transport{TLSClientConfig: semVerif, MaxIdleConnsPerHost: 8, IdleConnTimeout: 20 * time.Second},
		FlushInterval: -1,
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(base)
			r.Out.Host = base.Host
			r.Out.Header.Del("Accept-Encoding")
			for _, h := range []string{"Origin", "Referer"} {
				if v := r.In.Header.Get(h); v != "" {
					if o := proxyDe(v); o != nil {
						r.Out.Header.Set(h, o.alvo.String()+strings.TrimPrefix(v, o.origem))
					}
				}
			}
			r.Out = r.Out.WithContext(context.WithValue(r.Out.Context(), chOrigem{}, r.In.Header.Get("Origin")))
			if ua := uas[movel]; ua != "" {
				r.Out.Header.Set("User-Agent", ua)
			}
		},
		ModifyResponse: p.ajustar,
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(502)
			fmt.Fprintf(w, `<meta charset=utf-8><body style="font:15px system-ui;color:#888;display:grid;place-items:center;height:90vh;margin:0"><div><b>%s não responde</b><p>Confirme que o servidor está ligado e recarregue.</p></div>`, html.EscapeString(base.String()))
		},
	}
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !hostLocal(r.Host) || (r.Header.Get("Sec-Fetch-Site") == "cross-site" && r.Header.Get("Sec-Fetch-Dest") == "iframe") {
			http.Error(w, "recusado", 403)
			return
		}
		if r.URL.Path == "/__fodasecode.js" {
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			io.WriteString(w, strings.ReplaceAll(strings.ReplaceAll(scriptPagina, "__UA__", strconv.Quote(uas[movel])), "__BASE__", strconv.Quote(base.String())))
			return
		}
		if r.URL.Path == "/__fodasecode/porta" { // a página quer falar com outro serviço desta máquina
			u, err := url.Parse(r.URL.Query().Get("o"))
			if s := r.Header.Get("Sec-Fetch-Site"); err != nil || (s != "" && s != "same-origin") {
				http.Error(w, "recusado", 403)
				return
			}
			o, err := obterProxy(u, movel)
			if err != nil {
				http.Error(w, err.Error(), 404)
				return
			}
			io.WriteString(w, o.origem)
			return
		}
		p.ativos.Add(1)
		defer func() {
			p.ativos.Add(-1)
			proxMu.Lock()
			p.usado = time.Now()
			proxMu.Unlock()
		}()
		rp.ServeHTTP(w, r)
	})
	for _, x := range l {
		go http.Serve(x, h)
	}
	return p, nil
}

type chOrigem struct{}

// proxyDe diz a que site corresponde um endereço servido por um dos nossos proxies.
func proxyDe(v string) *proxy {
	proxMu.Lock()
	defer proxMu.Unlock()
	for _, p := range proxies {
		if v == p.origem || strings.HasPrefix(v, p.origem+"/") {
			return p
		}
	}
	return nil
}

// escutar abre a porta em IPv4 e, se houver, também em IPv6: "localhost" pode ir dar a qualquer um dos dois.
func escutar(porta int) ([]net.Listener, error) {
	a, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", porta))
	if err != nil {
		return nil, err
	}
	l := []net.Listener{a}
	if b, err := net.Listen("tcp6", fmt.Sprintf("[::1]:%d", a.Addr().(*net.TCPAddr).Port)); err == nil {
		l = append(l, b)
	} else if errors.Is(err, syscall.EADDRINUSE) {
		a.Close()
		if porta != 0 {
			return nil, err
		}
		return escutar(0)
	}
	return l, nil
}

// ajustarCSP deixa a página abrir aqui dentro, com o nosso script e com os outros serviços desta máquina, e mantém o resto.
func ajustarCSP(v, nonce, origem string) string {
	var ds [][]string
	onde := map[string]int{}
	for _, d := range strings.Split(v, ";") {
		c := strings.Fields(d)
		if len(c) == 0 {
			continue
		}
		c[0] = strings.ToLower(c[0])
		if _, ja := onde[c[0]]; ja || c[0] == "frame-ancestors" || c[0] == "upgrade-insecure-requests" || c[0] == "block-all-mixed-content" {
			continue
		}
		onde[c[0]] = len(ds)
		ds = append(ds, c)
	}
	junta := func(nome string, valores ...string) {
		i, ok := onde[nome]
		if !ok {
			o, tem := onde["default-src"]
			if !tem {
				return // sem regra, está tudo permitido
			}
			i = len(ds)
			onde[nome] = i
			ds = append(ds, append([]string{nome}, ds[o][1:]...))
		}
		d := ds[i][:1:1]
		for _, x := range ds[i][1:] {
			if !strings.EqualFold(x, "'none'") {
				d = append(d, x)
			}
		}
		ds[i] = append(d, valores...)
	}
	script := func(nome string) {
		i, ok := onde[nome]
		if !ok {
			i, ok = onde["default-src"]
		}
		if !ok {
			return
		}
		// Um nonce anula o 'unsafe-inline': só se junta quando a página já não depende dele.
		inline, seguro := false, false
		for _, x := range ds[i][1:] {
			x = strings.ToLower(x)
			inline = inline || x == "'unsafe-inline'"
			seguro = seguro || strings.HasPrefix(x, "'nonce-") || strings.HasPrefix(x, "'sha")
		}
		if inline && !seguro {
			junta(nome, origem+"/__fodasecode.js")
		} else {
			junta(nome, "'nonce-"+nonce+"'")
		}
	}
	if _, ok := onde["script-src-elem"]; ok {
		script("script-src-elem")
	} else {
		script("script-src")
	}
	junta("connect-src", origem, "http://localhost:*", "ws://localhost:*")
	out := make([]string, len(ds))
	for i, d := range ds {
		out[i] = strings.Join(d, " ")
	}
	return strings.Join(out, "; ")
}

// trocarEndereco muda o endereço do site pelo do proxy, sem tocar noutro que só comece da mesma maneira (:3000 e :30001).
func trocarEndereco(b []byte, de, para string) []byte {
	d := []byte(de)
	if !bytes.Contains(b, d) {
		return b
	}
	out := make([]byte, 0, len(b)+256)
	for {
		i := bytes.Index(b, d)
		if i < 0 {
			return append(out, b...)
		}
		out = append(out, b[:i]...)
		b = b[i+len(d):]
		if len(b) > 0 && (b[0] >= '0' && b[0] <= '9' || b[0] >= 'a' && b[0] <= 'z' || b[0] >= 'A' && b[0] <= 'Z' || b[0] == '-' || b[0] == '_' || (b[0] == ':' || b[0] == '.') && len(b) > 1 && b[1] > ' ' && b[1] != '<' && b[1] != '"' && b[1] != '\'') {
			out = append(out, d...)
		} else {
			out = append(out, para...)
		}
	}
}

const maxHTML = 16 << 20

func (p *proxy) ajustar(r *http.Response) error {
	h := r.Header
	// O navegador continua a aplicar o CORS; só o nome da origem é que muda dos dois lados.
	if o, _ := r.Request.Context().Value(chOrigem{}).(string); o != "" {
		if d := proxyDe(o); d != nil && h.Get("Access-Control-Allow-Origin") == d.alvo.String() {
			h.Set("Access-Control-Allow-Origin", o)
		}
	}
	h.Del("X-Frame-Options")
	h.Del("Strict-Transport-Security")
	h.Del("Cross-Origin-Opener-Policy")
	nonce := ""
	if l := h["Content-Security-Policy"]; len(l) > 0 {
		b := make([]byte, 12)
		rand.Read(b)
		nonce = hex.EncodeToString(b)
		for i, v := range l {
			ps := strings.Split(v, ",") // cada vírgula separa uma política
			for j := range ps {
				ps[j] = ajustarCSP(ps[j], nonce, p.origem)
			}
			l[i] = strings.Join(ps, ",")
		}
	}
	if cs := h["Set-Cookie"]; cs != nil {
		h.Del("Set-Cookie")
		for _, c := range cs {
			var ps []string
			for _, x := range strings.Split(c, ";") {
				k := strings.ToLower(strings.TrimSpace(x))
				if k == "secure" || k == "samesite=none" || k == "partitioned" || strings.HasPrefix(k, "domain=") {
					continue
				}
				ps = append(ps, x)
			}
			h.Add("Set-Cookie", strings.Join(ps, ";"))
		}
	}
	if l := h.Get("Location"); l != "" {
		if u, err := url.Parse(l); err == nil && u.Host != "" {
			if u.Scheme == "" {
				u.Scheme = p.alvo.Scheme
			}
			// Redirecionamentos para outro serviço local (por exemplo http -> https) ganham o seu proxy.
			if o, err := obterProxy(u, p.movel); err == nil {
				d, _ := url.Parse(o.origem)
				u.Scheme, u.Host = d.Scheme, d.Host
				h.Set("Location", u.String())
			} else if r.Request.Header.Get("Sec-Fetch-Dest") == "iframe" && (u.Scheme == "http" || u.Scheme == "https") {
				// Um login noutro servidor não abre dentro da pré-visualização: em vez de ficar em branco, avisa-se.
				j, _ := json.Marshal(u.String())
				b := "<!doctype html><script>parent.postMessage({fodasecode:'saiu',url:" + string(j) + "},'*')</script>"
				r.Body.Close()
				r.Body, r.ContentLength, r.StatusCode, r.Status = io.NopCloser(strings.NewReader(b)), int64(len(b)), 200, "200 OK"
				for _, n := range []string{"Location", "Content-Encoding", "Content-Security-Policy"} {
					h.Del(n)
				}
				h.Set("Content-Type", "text/html; charset=utf-8")
				h.Set("Content-Length", strconv.Itoa(len(b)))
				h.Set("Cache-Control", "no-store")
				return nil
			}
		}
	}
	if !strings.HasPrefix(h.Get("Content-Type"), "text/html") || h.Get("Content-Encoding") != "" || r.Body == nil || r.Request.Method == "HEAD" {
		return nil
	}
	corpo := r.Body
	b, err := io.ReadAll(io.LimitReader(corpo, maxHTML+1))
	if err != nil {
		corpo.Close()
		return err
	}
	if len(b) > maxHTML { // uma página deste tamanho segue como está, sem passar toda pela memória
		r.Body = struct {
			io.Reader
			io.Closer
		}{io.MultiReader(bytes.NewReader(b), corpo), corpo}
		return nil
	}
	corpo.Close()
	b = trocarEndereco(b, p.alvo.String(), p.origem)
	tag := []byte(`<script src="/__fodasecode.js"></script>`)
	if nonce != "" {
		tag = []byte(`<script nonce="` + nonce + `" src="/__fodasecode.js"></script>`)
	}
	if m := reHead.FindIndex(b); m != nil {
		b = append(b[:m[1]:m[1]], append(tag, b[m[1]:]...)...)
	} else if bytes.Contains(bytes.ToLower(b[:min(len(b), 500)]), []byte("<html")) || bytes.Contains(bytes.ToLower(b[:min(len(b), 500)]), []byte("<!doctype")) {
		b = append(b, tag...)
	}
	r.Body = io.NopCloser(bytes.NewReader(b))
	r.ContentLength = int64(len(b))
	h.Set("Content-Length", strconv.Itoa(len(b)))
	return nil
}

const scriptPagina = `(()=>{const ua=__UA__,base=__BASE__;
if(ua){try{Object.defineProperty(navigator,'userAgent',{get:()=>ua});Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});
Object.defineProperty(navigator,'platform',{get:()=>/iPhone/.test(ua)?'iPhone':'Linux armv8l'})}catch(e){}
addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='::-webkit-scrollbar{width:0;height:0}';document.head&&document.head.append(s)})}
const m=(t,d)=>parent.postMessage({fodasecode:t,...d},'*');
// Pedidos a outros serviços desta máquina (uma API noutra porta, por exemplo) vão pelo proxy deles.
const vistas={},Abre=XMLHttpRequest.prototype.open,Envia=XMLHttpRequest.prototype.send;
const troca=u=>{try{const x=new URL(u,document.baseURI),w=/^wss?:$/.test(x.protocol);
if(!w&&!/^https?:$/.test(x.protocol)||x.host===location.host||!/^(localhost|127(\.\d+){3}|\[::1\]|[^.]+|.+\.(localhost|local|test))$/.test(x.hostname))return u;
const o=x.protocol.replace('ws','http')+'//'+x.host;if(!(o in vistas)){const r=new XMLHttpRequest;Abre.call(r,'GET','/__fodasecode/porta?o='+encodeURIComponent(o),false);Envia.call(r);vistas[o]=r.status===200?r.responseText:''}
return vistas[o]?(w?vistas[o].replace('http','ws'):vistas[o])+x.pathname+x.search+x.hash:u}catch(e){return u}};
XMLHttpRequest.prototype.open=function(a,u,...r){return Abre.call(this,a,troca(u),...r)};
const f0=window.fetch;window.fetch=function(r,o){if(r instanceof Request){const n=troca(r.url);return f0.call(this,n===r.url?r:new Request(n,r),o)}return f0.call(this,troca(r),o)};
for(const n of ['WebSocket','EventSource']){const C=window[n];if(C)window[n]=class extends C{constructor(u,...r){super(troca(u),...r)}}}
if(navigator.sendBeacon){const b=navigator.sendBeacon;navigator.sendBeacon=function(u,d){return b.call(navigator,troca(u),d)}}
m('ola');
// Quando a página vai para outro servidor (um login, por exemplo), o editor tem de saber: lá este script já não corre.
if(window.navigation)navigation.addEventListener('navigate',e=>{try{const d=new URL(e.destination.url);if(/^https?:$/.test(d.protocol)&&d.origin!==location.origin&&e.downloadRequest==null)m('saiu',{url:d.href})}catch(x){}});
addEventListener('beforeunload',()=>m('saiu',{}));
const loc=()=>m('pagina',{url:base+location.pathname+location.search+location.hash,titulo:document.title});
for(const n of ['pushState','replaceState']){const o=history[n];history[n]=function(){const r=o.apply(this,arguments);loc();return r}}
addEventListener('popstate',loc);addEventListener('hashchange',loc);addEventListener('load',loc);
const txt=a=>{try{return a instanceof Error?a.stack||a.message:typeof a==='object'?JSON.stringify(a):String(a)}catch(e){return String(a)}};
for(const n of ['log','info','warn','error']){const o=console[n];console[n]=function(){m('consola',{nivel:n,texto:[...arguments].map(txt).join(' ').slice(0,2000)});return o.apply(this,arguments)}}
addEventListener('error',e=>m('consola',{nivel:'error',texto:e.message?e.message+' ('+(e.filename||'')+':'+e.lineno+')':'Falha ao carregar '+((e.target&&(e.target.src||e.target.href))||'recurso')}),true);
addEventListener('unhandledrejection',e=>m('consola',{nivel:'error',texto:'Promessa rejeitada: '+txt(e.reason)}));
addEventListener('click',e=>{if(!e.isTrusted||e.defaultPrevented)return;const a=e.target.closest&&e.target.closest('a[href]');if(!a||!/^https?:$/.test(a.protocol))return;
if(a.origin!==location.origin||a.target==='_blank'){e.preventDefault();m('abrir',{url:a.origin===location.origin?base+a.pathname+a.search+a.hash:a.href})}});
addEventListener('message',e=>{if(e.source!==parent||!e.data)return;const c=e.data.fodasecodeCmd;if(c==='recarregar')location.reload();if(c==='atras')history.back();if(c==='frente')history.forward()});
})();`

// siteLocal confirma que o endereço é de um site desta máquina.
func siteLocal(s string) (string, error) {
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || !eLoopback(u.Hostname()) {
		return "", errors.New("só é possível abrir endereços desta máquina")
	}
	// Sem aspas nem espaços: em Windows o endereço vai na linha de comandos do Edge.
	return strings.NewReplacer(`"`, "%22", " ", "%20", "\\", "%5C").Replace(u.String()), nil
}

func apiJanelaSite(w http.ResponseWriter, r *http.Request) {
	var q struct{ URL string }
	if !ler(w, r, &q) {
		return
	}
	u, err := siteLocal(q.URL)
	if err != nil {
		falhar(w, 400, err.Error())
		return
	}
	terminar(w, abrirSite(u))
}

func apiProxy(w http.ResponseWriter, r *http.Request) {
	var q struct{ URL, Movel string }
	if !ler(w, r, &q) {
		return
	}
	u, err := url.Parse(q.URL)
	if err != nil {
		falhar(w, 400, "endereço inválido")
		return
	}
	p, err := obterProxy(u, q.Movel)
	if err != nil {
		falhar(w, 400, err.Error())
		return
	}
	u.Scheme, u.Host = "http", strings.TrimPrefix(p.origem, "http://")
	responder(w, map[string]string{"url": u.String()})
}
