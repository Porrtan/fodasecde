package main

/*
#cgo LDFLAGS: -l:libgtk-3.so.0 -l:libwebkit2gtk-4.1.so.0 -l:libgobject-2.0.so.0 -l:libglib-2.0.so.0 -l:libgdk-3.so.0
#include <stdlib.h>
#include <string.h>
// Protótipos declarados à mão: assim só precisamos das bibliotecas já instaladas, sem pacotes -dev.
typedef struct W W; typedef int gboolean; typedef void* gp;
extern void g_set_prgname(const char*);
extern void g_set_application_name(const char*);
extern unsigned g_idle_add(gboolean (*)(gp), gp);
extern unsigned long g_signal_connect_data(gp, const char*, void (*)(void), gp, void*, int);
extern long long g_get_monotonic_time(void);
extern void gtk_init(int*, char***);
extern void gtk_main(void);
extern void gtk_main_quit(void);
extern W* gtk_window_new(int);
extern void gtk_window_set_title(W*, const char*);
extern void gtk_window_set_default_size(W*, int, int);
extern void gtk_window_get_size(W*, int*, int*);
extern gboolean gtk_window_is_maximized(W*);
extern void gtk_window_maximize(W*);
extern gboolean gtk_window_set_default_icon_from_file(const char*, gp);
extern void gtk_window_set_titlebar(W*, W*);
extern W* gtk_header_bar_new(void);
extern void gtk_header_bar_set_show_close_button(W*, gboolean);
extern void gtk_header_bar_set_title(W*, const char*);
extern void gtk_container_add(W*, W*);
extern void gtk_widget_show_all(W*);
extern void gtk_widget_grab_focus(W*);
extern gp gtk_css_provider_new(void);
extern gboolean gtk_css_provider_load_from_data(gp, const char*, long, gp);
extern void gtk_style_context_add_provider_for_screen(gp, gp, unsigned);
extern gp gdk_screen_get_default(void);
extern W* webkit_web_view_new(void);
extern gp webkit_web_view_get_settings(W*);
extern gp webkit_web_view_get_context(W*);
extern void webkit_web_context_set_cache_model(gp, int);
extern void webkit_settings_set_enable_developer_extras(gp, gboolean);
extern void webkit_settings_set_javascript_can_access_clipboard(gp, gboolean);
extern void webkit_settings_set_media_playback_requires_user_gesture(gp, gboolean);
extern void webkit_settings_set_enable_page_cache(gp, gboolean);
extern void webkit_web_view_load_uri(W*, const char*);
extern void webkit_web_view_reload(W*);
extern void webkit_web_view_evaluate_javascript(W*, const char*, long, const char*, const char*, gp, gp, gp);

static W *win, *bar, *view; static gp css; static long long ultimoFecho;
extern void goGuardarJanela(int, int, int);

static gboolean aoFechar(W* w, gp e, gp d) {
	int x, y; gtk_window_get_size(win, &x, &y);
	goGuardarJanela(x, y, gtk_window_is_maximized(win));
	long long agora = g_get_monotonic_time();
	// Segundo clique em 3 s fecha sempre, mesmo que a página não responda.
	if (agora - ultimoFecho < 3000000) return 0;
	ultimoFecho = agora;
	webkit_web_view_evaluate_javascript(view, "window.fodasecodeFechar()", -1, 0, 0, 0, 0, 0);
	return 1;
}
static void aoCrashar(W* v, int r, gp d) { webkit_web_view_reload(v); }
static void aoDestruir(void) { gtk_main_quit(); }
static gboolean iTitulo(gp s) { if (win) { gtk_header_bar_set_title(bar, s); gtk_window_set_title(win, s); } free(s); return 0; }
static gboolean iCss(gp s) { if (css) gtk_css_provider_load_from_data(css, s, -1, 0); free(s); return 0; }
static gboolean iSair(gp s) { gtk_main_quit(); return 0; }
static void porTitulo(char* s) { g_idle_add(iTitulo, s); }
static void porCss(char* s) { g_idle_add(iCss, s); }
static void sair(void) { g_idle_add(iSair, 0); }

static void janela(const char* url, const char* icone, int w, int h, int max, int inspetor) {
	g_set_prgname("fodasecode"); g_set_application_name("FodaSeCode");
	gtk_init(0, 0);
	gtk_window_set_default_icon_from_file(icone, 0);
	win = gtk_window_new(0);
	gtk_window_set_default_size(win, w, h);
	bar = gtk_header_bar_new();
	gtk_header_bar_set_show_close_button(bar, 1);
	gtk_header_bar_set_title(bar, "FodaSeCode");
	gtk_window_set_titlebar(win, bar);
	css = gtk_css_provider_new();
	gtk_style_context_add_provider_for_screen(gdk_screen_get_default(), css, 800);
	view = webkit_web_view_new();
	webkit_web_context_set_cache_model(webkit_web_view_get_context(view), 0);
	gp s = webkit_web_view_get_settings(view);
	webkit_settings_set_enable_developer_extras(s, inspetor);
	webkit_settings_set_javascript_can_access_clipboard(s, 1);
	webkit_settings_set_media_playback_requires_user_gesture(s, 0);
	webkit_settings_set_enable_page_cache(s, 0);
	gtk_container_add(win, view);
	g_signal_connect_data(win, "delete-event", (void(*)(void))aoFechar, 0, 0, 0);
	g_signal_connect_data(win, "destroy", (void(*)(void))aoDestruir, 0, 0, 0);
	g_signal_connect_data(view, "web-process-terminated", (void(*)(void))aoCrashar, 0, 0, 0);
	if (max) gtk_window_maximize(win);
	webkit_web_view_load_uri(view, url);
	gtk_widget_show_all(win);
	gtk_widget_grab_focus(view);
	gtk_main();
}
*/
import "C"

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
)

type geometria struct{ W, H, Max int }

func ficheiroJanela() string { return filepath.Join(dataDir, "janela.json") }

func lerJanela() (g geometria) {
	if b, err := os.ReadFile(ficheiroJanela()); err == nil {
		json.Unmarshal(b, &g)
	}
	return
}

//export goGuardarJanela
func goGuardarJanela(w, h, max C.int) {
	g := geometria{int(w), int(h), int(max)}
	if max != 0 { // maximizada, o tamanho é o do ecrã: guarda-se o que tinha antes
		if a := lerJanela(); a.W > 0 {
			g.W, g.H = a.W, a.H
		} else {
			g.W, g.H = 1360, 860
		}
	}
	b, _ := json.Marshal(g)
	gravarAtomico(ficheiroJanela(), b, 0o644)
}

var comJanela bool

// Com o controlador da NVIDIA, o WebKit pode mostrar uma janela em branco neste modo de desenho.
func ajustarNvidia() {
	if existeF("/proc/driver/nvidia/version") && os.Getenv("WEBKIT_DISABLE_DMABUF_RENDERER") == "" {
		os.Setenv("WEBKIT_DISABLE_DMABUF_RENDERER", "1")
	}
}

func correrJanela(url string) {
	g := lerJanela()
	if g.W < 600 || g.H < 400 {
		g.W, g.H = 1360, 860
	}
	ajustarNvidia()
	insp := 0
	if comInspetor() {
		insp = 1
	}
	comJanela = true
	C.janela(C.CString(url), C.CString(filepath.Join(appDir, "assets", "fodasecode.svg")), C.int(g.W), C.int(g.H), C.int(g.Max), C.int(insp))
}

var corValida = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// A barra da janela acompanha as cores do tema ativo.
func corJanela(fundo, texto, borda string) {
	if !comJanela || !corValida.MatchString(fundo) || !corValida.MatchString(texto) || !corValida.MatchString(borda) {
		return
	}
	C.porCss(C.CString(fmt.Sprintf(`headerbar{background:%s;color:%s;border:none;border-bottom:1px solid %s;box-shadow:none;min-height:34px;padding:0 6px}
headerbar .title{font-weight:500;font-size:12px}
headerbar button.titlebutton{background:none;color:%s;border:none;box-shadow:none;min-height:24px;min-width:24px;padding:0}
window,decoration{background:%s}`, fundo, texto, borda, texto, fundo)))
}
func tituloJanela(t string) {
	if comJanela {
		C.porTitulo(C.CString(t))
	}
}
func fecharJanela() {
	if comJanela {
		C.sair()
	}
}
