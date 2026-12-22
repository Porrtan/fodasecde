package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// Janela com o WebView2, o motor do Edge que já vem com o Windows.

type geometria struct{ W, H, Max int }

var (
	comJanela  bool
	janela     webview2.WebView
	hwnd       uintptr
	procAntes  uintptr
	ultFecho   time.Time
	aSair      atomic.Bool
	user32     = windows.NewLazySystemDLL("user32.dll")
	dwmapi     = windows.NewLazySystemDLL("dwmapi.dll")
	corValida  = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	pGetPlace  = user32.NewProc("GetWindowPlacement")
	pChamaProc = user32.NewProc("CallWindowProcW")
)

type colocacao struct {
	tam, flags, mostra uint32
	min, max           [2]int32
	normal             [4]int32
}

func ficheiroJanela() string { return filepath.Join(dataDir, "janela.json") }
func guardarJanela() {
	p := colocacao{}
	p.tam = uint32(unsafe.Sizeof(p))
	if r, _, _ := pGetPlace.Call(hwnd, uintptr(unsafe.Pointer(&p))); r == 0 {
		return
	}
	g := geometria{W: int(p.normal[2] - p.normal[0]), H: int(p.normal[3] - p.normal[1])}
	if p.mostra == windows.SW_SHOWMAXIMIZED {
		g.Max = 1
	}
	b, _ := json.Marshal(g)
	os.WriteFile(ficheiroJanela(), b, 0o644)
}

// Num ecrã mais pequeno do que a janela, a barra com o X ficava fora de vista: aí abre maximizada.
func caberNoEcra(g *geometria) {
	r := [4]int32{}
	if ok, _, _ := user32.NewProc("SystemParametersInfoW").Call(0x30 /* SPI_GETWORKAREA */, 0, uintptr(unsafe.Pointer(&r)), 0); ok != 0 {
		g.ajustar(int(r[2]-r[0]), int(r[3]-r[1]))
	}
}
func (g *geometria) ajustar(l, a int) {
	if l > 0 && a > 0 && (g.W > l || g.H > a) {
		g.W, g.H, g.Max = min(g.W, l*9/10), min(g.H, a*9/10), 1
	}
}

func semWebView() {
	dizer("Falta o WebView2, o componente do Windows que desenha a janela.\nVou abrir a página da Microsoft para o instalar. Depois abra o FodaSeCode outra vez.")
	abrirFora("https://go.microsoft.com/fwlink/p/?LinkId=2124703")
}

func correrJanela(url string) {
	id, _ := windows.UTF16PtrFromString("FodaSeCode")
	shell32.NewProc("SetCurrentProcessExplicitAppUserModelID").Call(uintptr(unsafe.Pointer(id)))
	g := geometria{1360, 860, 0}
	if d, _, _ := user32.NewProc("GetDpiForSystem").Call(); d > 96 { // as medidas são em píxeis do ecrã
		g.W, g.H = g.W*int(d)/96, g.H*int(d)/96
	}
	omissao := g
	if b, err := os.ReadFile(ficheiroJanela()); err == nil {
		json.Unmarshal(b, &g)
	}
	if g.W < 600 || g.H < 400 {
		g.W, g.H = omissao.W, omissao.H
	}
	caberNoEcra(&g)
	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		semWebView()
		return
	}
	janela = webview2.NewWithOptions(webview2.WebViewOptions{Debug: comInspetor(), AutoFocus: true, DataPath: filepath.Join(dataDir, "webview"),
		WindowOptions: webview2.WindowOptions{Title: "FodaSeCode", Width: uint(g.W), Height: uint(g.H), IconId: 2, Center: true}})
	if janela == nil {
		semWebView()
		return
	}
	hwnd = uintptr(janela.Window())
	// O X passa primeiro pela interface, que pergunta pelos ficheiros por guardar.
	indice := -4 // GWLP_WNDPROC
	procAntes, _, _ = user32.NewProc("SetWindowLongPtrW").Call(hwnd, uintptr(indice), syscall.NewCallback(func(h, msg, w, l uintptr) uintptr {
		if msg == 0x10 /* WM_CLOSE */ && !aSair.Load() {
			guardarJanela()
			// Segundo clique em 3 s fecha sempre, mesmo que a página não responda.
			if time.Since(ultFecho) > 3*time.Second {
				ultFecho = time.Now()
				janela.Eval("window.fodasecodeFechar()")
				return 0
			}
		}
		r, _, _ := pChamaProc.Call(procAntes, h, msg, w, l)
		return r
	}))
	if g.Max != 0 {
		user32.NewProc("ShowWindow").Call(hwnd, windows.SW_SHOWMAXIMIZED)
	}
	comJanela = true
	registarJanela()
	janela.Navigate(url)
	janela.Run()
}

// A barra da janela acompanha as cores do tema ativo (Windows 11; no 10 fica só clara ou escura).
func corJanela(fundo, texto, borda string) {
	if !comJanela || !corValida.MatchString(fundo) || !corValida.MatchString(texto) || !corValida.MatchString(borda) {
		return
	}
	bgr := func(c string) uint32 {
		n, _ := strconv.ParseUint(c[1:], 16, 32)
		return uint32(n>>16&0xff | n&0xff00 | n&0xff<<16)
	}
	escuro, f := uint32(0), bgr(fundo)
	if (f&0xff)+(f>>8&0xff)+(f>>16&0xff) < 384 {
		escuro = 1
	}
	for _, a := range [][2]uint32{{20, escuro}, {34, bgr(borda)}, {35, f}, {36, bgr(texto)}} {
		v := a[1]
		dwmapi.NewProc("DwmSetWindowAttribute").Call(hwnd, uintptr(a[0]), uintptr(unsafe.Pointer(&v)), 4)
	}
}
func tituloJanela(t string) {
	if comJanela {
		janela.Dispatch(func() { janela.SetTitle(t) })
	}
}
func fecharJanela() {
	if comJanela {
		aSair.Store(true)
		janela.Dispatch(func() {
			guardarJanela()
			user32.NewProc("DestroyWindow").Call(hwnd)
		})
	}
}
