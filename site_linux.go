package main

/*
#include <stdlib.h>
#include <string.h>
typedef struct W W; typedef int gboolean; typedef void* gp;
extern void g_set_prgname(const char*);
extern void g_set_application_name(const char*);
extern unsigned g_idle_add(gboolean (*)(gp), gp);
extern unsigned long g_signal_connect_data(gp, const char*, void (*)(void), gp, void*, int);
extern gp g_object_ref(gp);
extern void g_object_unref(gp);
extern void g_free(gp);
extern char* g_strdup(const char*);
extern char* g_strdup_printf(const char*, ...);
extern gp g_uri_parse(const char*, int, gp);
extern const char* g_uri_get_host(gp);
extern const char* g_uri_get_scheme(gp);
extern int g_uri_get_port(gp);
extern void g_uri_unref(gp);
extern void gtk_init(int*, char***);
extern void gtk_main(void);
extern void gtk_main_quit(void);
extern W* gtk_window_new(int);
extern void gtk_window_set_title(W*, const char*);
extern void gtk_window_set_default_size(W*, int, int);
extern gboolean gtk_window_set_default_icon_from_file(const char*, gp);
extern void gtk_window_set_titlebar(W*, W*);
extern W* gtk_header_bar_new(void);
extern void gtk_header_bar_set_show_close_button(W*, gboolean);
extern void gtk_header_bar_set_title(W*, const char*);
extern void gtk_header_bar_set_subtitle(W*, const char*);
extern void gtk_header_bar_pack_start(W*, W*);
extern W* gtk_button_new_from_icon_name(const char*, int);
extern void gtk_widget_set_tooltip_text(W*, const char*);
extern void gtk_widget_set_sensitive(W*, gboolean);
extern void gtk_container_add(W*, W*);
extern void gtk_widget_show_all(W*);
extern void gtk_widget_destroy(W*);
extern void gtk_widget_grab_focus(W*);
extern W* gtk_message_dialog_new(W*, int, int, int, const char*, ...);
extern void gtk_message_dialog_format_secondary_text(W*, const char*, ...);
extern W* gtk_dialog_add_button(W*, const char*, int);
extern void gtk_dialog_set_default_response(W*, int);
extern int gtk_dialog_run(W*);
extern W* webkit_web_view_new(void);
extern gp webkit_web_view_get_settings(W*);
extern gp webkit_web_view_get_context(W*);
extern const char* webkit_web_view_get_uri(W*);
extern const char* webkit_web_view_get_title(W*);
extern gboolean webkit_web_view_can_go_back(W*);
extern void webkit_web_view_go_back(W*);
extern void webkit_web_view_reload(W*);
extern void webkit_web_view_load_uri(W*, const char*);
extern void webkit_settings_set_enable_developer_extras(gp, gboolean);
extern void webkit_web_context_allow_tls_certificate_for_host(gp, gp, const char*);
extern gp webkit_navigation_action_get_request(gp);
extern const char* webkit_uri_request_get_uri(gp);

static W *sWin, *sBar, *sVista, *sAtras;
typedef struct { char* uri; gp cert; int mal; } Duvida;

// O endereço verdadeiro fica sempre à vista: é aqui que se escrevem palavras-passe.
static void sPinta(void) {
	const char *u = webkit_web_view_get_uri(sVista), *t = webkit_web_view_get_title(sVista); gp p = u ? g_uri_parse(u, 0, 0) : 0;
	if (p && g_uri_get_host(p)) {
		int n = g_uri_get_port(p);
		char* s = n > 0 ? g_strdup_printf("%s://%s:%d", g_uri_get_scheme(p), g_uri_get_host(p), n) : g_strdup_printf("%s://%s", g_uri_get_scheme(p), g_uri_get_host(p));
		gtk_header_bar_set_subtitle(sBar, s); g_free(s);
	}
	if (p) g_uri_unref(p);
	t = t && *t ? t : "Site"; gtk_header_bar_set_title(sBar, t); gtk_window_set_title(sWin, t);
	gtk_widget_set_sensitive(sAtras, webkit_web_view_can_go_back(sVista));
}
static gboolean sPergunta(gp x) {
	Duvida* d = x; gp p = g_uri_parse(d->uri, 0, 0); const char* host = p ? g_uri_get_host(p) : 0;
	if (host) {
		W* c = gtk_message_dialog_new(sWin, 3, 1, 0, "%s", "Este computador não confia no certificado do site");
		gtk_message_dialog_format_secondary_text(c, "%s%s%s%s\n\nContinue só se conhece este servidor, por exemplo um servidor de desenvolvimento da sua rede. Numa rede que não controla, alguém pode estar a fazer-se passar por ele e ler o que escrever, incluindo a palavra-passe.\n\nA autorização vale só para este certificado e até fechar esta janela.", host,
			d->mal & 1 ? "\n• Quem o emitiu não é conhecido" : "", d->mal & 2 ? "\n• Foi passado para outro endereço" : "", d->mal & 8 ? "\n• Está fora do prazo" : d->mal & ~3 ? "\n• Tem outros problemas de segurança" : "");
		gtk_dialog_add_button(c, "Voltar", 0); gtk_dialog_add_button(c, "Continuar mesmo assim", 1); gtk_dialog_set_default_response(c, 0);
		int r = gtk_dialog_run(c); gtk_widget_destroy(c);
		if (r == 1) { webkit_web_context_allow_tls_certificate_for_host(webkit_web_view_get_context(sVista), d->cert, host); webkit_web_view_load_uri(sVista, d->uri); }
	}
	if (p) g_uri_unref(p);
	g_object_unref(d->cert); g_free(d->uri); free(d); return 0;
}
static gboolean sCert(W* v, const char* uri, gp cert, int mal, gp x) {
	Duvida* d = malloc(sizeof *d); d->uri = g_strdup(uri); d->cert = g_object_ref(cert); d->mal = mal;
	g_idle_add(sPergunta, d); return 1;
}
// Ligações para um separador novo abrem nesta mesma janela.
static W* sNova(W* v, gp acao, gp x) { const char* u = webkit_uri_request_get_uri(webkit_navigation_action_get_request(acao)); if (u && !strncmp(u, "http", 4)) webkit_web_view_load_uri(sVista, u); return 0; }
static void sVoltar(void) { webkit_web_view_go_back(sVista); }
static void sRecarregar(void) { webkit_web_view_reload(sVista); }
static void sFim(void) { gtk_main_quit(); }

static void janelaSite(const char* url, const char* icone) {
	// Outro nome de programa: o que os sites guardam fica separado do editor.
	g_set_prgname("fodasecode-site"); g_set_application_name("FodaSeCode");
	gtk_init(0, 0); gtk_window_set_default_icon_from_file(icone, 0);
	sWin = gtk_window_new(0); gtk_window_set_default_size(sWin, 1200, 820);
	sBar = gtk_header_bar_new(); gtk_header_bar_set_show_close_button(sBar, 1); gtk_window_set_titlebar(sWin, sBar);
	sAtras = gtk_button_new_from_icon_name("go-previous-symbolic", 1); gtk_widget_set_tooltip_text(sAtras, "Voltar");
	W* r = gtk_button_new_from_icon_name("view-refresh-symbolic", 1); gtk_widget_set_tooltip_text(r, "Recarregar");
	gtk_header_bar_pack_start(sBar, sAtras); gtk_header_bar_pack_start(sBar, r);
	sVista = webkit_web_view_new(); webkit_settings_set_enable_developer_extras(webkit_web_view_get_settings(sVista), 1);
	gtk_container_add(sWin, sVista);
	g_signal_connect_data(sAtras, "clicked", sVoltar, 0, 0, 0);
	g_signal_connect_data(r, "clicked", sRecarregar, 0, 0, 0);
	g_signal_connect_data(sWin, "destroy", sFim, 0, 0, 0);
	g_signal_connect_data(sVista, "notify::uri", sPinta, 0, 0, 0);
	g_signal_connect_data(sVista, "notify::title", sPinta, 0, 0, 0);
	g_signal_connect_data(sVista, "load-failed-with-tls-errors", (void(*)(void))sCert, 0, 0, 0);
	g_signal_connect_data(sVista, "create", (void(*)(void))sNova, 0, 0, 0);
	webkit_web_view_load_uri(sVista, url); sPinta();
	gtk_widget_show_all(sWin); gtk_widget_grab_focus(sVista); gtk_main();
}
*/
import "C"

import (
	"os"
	"path/filepath"
)

// abrirSite abre o endereço verdadeiro numa janela à parte, noutro processo.
func abrirSite(url string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return lancar(filepath.Dir(dataDir), exe, "-site", url)
}

func correrSite(url string) {
	ajustarNvidia()
	C.janelaSite(C.CString(url), C.CString(filepath.Join(appDir, "assets", "fodasecode.svg")))
}
