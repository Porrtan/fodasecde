//go:build windows

// Instalador do FodaSeCode para Windows. Os ficheiros a instalar vão num zip agarrado ao fim deste programa.
// Uso: FodaSeCode-X-instalar.exe [-silencioso]      Desinstalar: desinstalar.exe -desinstalar
package main

import (
	"archive/zip"
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const chave = `Software\Microsoft\Windows\CurrentVersion\Uninstall\FodaSeCode`

var silencioso bool

func pergunta(t string) bool {
	if silencioso {
		return false
	}
	fmt.Print(t + " [s/N] ")
	l, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	l = strings.ToLower(strings.TrimSpace(l))
	return l == "s" || l == "sim" || l == "y"
}
func acabar(cod int) {
	if !silencioso {
		fmt.Print("\nCarregue em Enter para fechar.")
		bufio.NewReader(os.Stdin).ReadString('\n')
	}
	os.Exit(cod)
}
func mau(f string, a ...any) {
	fmt.Printf("\nNão foi possível: "+f+"\n", a...)
	acabar(1)
}
func pasta() string {
	if p := os.Getenv("FODASECODE_PASTA"); p != "" {
		return p
	}
	l := os.Getenv("LOCALAPPDATA")
	if l == "" {
		mau("o Windows não indicou a pasta de dados do utilizador")
	}
	return filepath.Join(l, "FodaSeCode")
}
func ha(p string) bool { _, err := os.Stat(p); return err == nil }
func renomear(de, para string) (err error) {
	for i := 0; i < 30; i++ { // o antivírus pode estar a ler os ficheiros acabados de escrever
		if err = os.Rename(de, para); err == nil {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
	return
}
func abertos(base string) bool {
	h, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	e := windows.ProcessEntry32{}
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(h, &e); err == nil; err = windows.Process32Next(h, &e) {
		if !strings.EqualFold(windows.UTF16ToString(e.ExeFile[:]), "fodasecode.exe") {
			continue
		}
		p, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, e.ProcessID)
		if err != nil {
			continue
		}
		b, n := make([]uint16, 1024), uint32(1024)
		err = windows.QueryFullProcessImageName(p, 0, &b[0], &n)
		windows.CloseHandle(p)
		if err == nil && strings.HasPrefix(strings.ToLower(windows.UTF16ToString(b[:n])), strings.ToLower(base)+`\`) {
			return true
		}
	}
	return false
}

// extrair põe a parte "prefixo/" do zip em destino, que só aparece depois de completo.
func extrair(z *zip.Reader, prefixo, destino string) error {
	tmp := destino + ".novo"
	os.RemoveAll(tmp)
	for _, f := range z.File {
		rel, ok := strings.CutPrefix(f.Name, prefixo+"/")
		if !ok || rel == "" || strings.HasSuffix(rel, "/") {
			continue
		}
		d := filepath.Join(tmp, filepath.FromSlash(rel))
		if !strings.HasPrefix(d, tmp+`\`) {
			return errors.New("pacote inválido")
		}
		if err := os.MkdirAll(filepath.Dir(d), 0o755); err != nil {
			return err
		}
		r, err := f.Open()
		if err != nil {
			return err
		}
		o, err := os.Create(d)
		if err == nil {
			_, err = io.Copy(o, r)
			if e := o.Close(); err == nil {
				err = e
			}
		}
		r.Close()
		if err != nil {
			return err
		}
	}
	if ha(destino) {
		os.RemoveAll(destino + ".velho")
		if err := renomear(destino, destino+".velho"); err != nil {
			return err
		}
		defer os.RemoveAll(destino + ".velho")
	}
	return renomear(tmp, destino)
}
func texto(z *zip.Reader, n string) string {
	f, err := z.Open(n)
	if err != nil {
		mau("o ficheiro está incompleto; descarregue-o outra vez")
	}
	defer f.Close()
	b, _ := io.ReadAll(f)
	return strings.TrimSpace(string(b))
}

// tamanhoKB é o espaço que a instalação ocupa, para a lista de aplicações do Windows.
func tamanhoKB(z *zip.Reader) uint32 {
	n := uint64(0)
	for _, f := range z.File {
		n += f.UncompressedSize64
	}
	return uint32(n >> 10)
}
func copiar(de, para string) error {
	b, err := os.ReadFile(de)
	if err != nil {
		return err
	}
	if err = os.WriteFile(para+".novo", b, 0o755); err != nil {
		return err
	}
	return renomear(para+".novo", para)
}
func atalhos() []string {
	l := []string{filepath.Join(os.Getenv("APPDATA"), `Microsoft\Windows\Start Menu\Programs`, "FodaSeCode.lnk")}
	if d, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0); err == nil {
		l = append(l, filepath.Join(d, "FodaSeCode.lnk"))
	}
	return l
}
func criarAtalho(lnk, exe string) error {
	a := func(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
	c := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "$s=(New-Object -ComObject WScript.Shell).CreateShortcut("+a(lnk)+");$s.TargetPath="+a(exe)+";$s.WorkingDirectory="+a(filepath.Dir(exe))+";$s.Description='Editor de código';$s.Save()")
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	os.MkdirAll(filepath.Dir(lnk), 0o755)
	if err := c.Run(); err != nil || !ha(lnk) {
		return errors.New("sem atalho")
	}
	return nil
}

func desinstalar() {
	base := pasta()
	if e, err := os.Executable(); err == nil && ha(filepath.Join(filepath.Dir(e), "atual.txt")) {
		base = filepath.Dir(e)
	}
	if !ha(filepath.Join(base, "atual.txt")) || !ha(filepath.Join(base, "versoes")) {
		mau("%s não parece ser uma instalação do FodaSeCode", base)
	}
	fmt.Println("Remover o FodaSeCode de " + base)
	if !silencioso && !pergunta("Continuar? Os seus projetos não são tocados.") {
		os.Exit(0)
	}
	if abertos(base) {
		mau("feche primeiro as janelas do FodaSeCode")
	}
	for _, n := range []string{"versoes", "ferramentas", "extra", "FodaSeCode.exe", "atual.txt"} {
		if err := os.RemoveAll(filepath.Join(base, n)); err != nil {
			mau("%v", err)
		}
	}
	for _, l := range atalhos() {
		os.Remove(l)
	}
	registry.DeleteKey(registry.CURRENT_USER, chave)
	if pergunta("Apagar também as definições, temas e lista de projetos?") {
		os.RemoveAll(filepath.Join(base, "dados"))
	} else {
		fmt.Println("As definições ficaram em " + filepath.Join(base, "dados"))
	}
	fmt.Println("O FodaSeCode foi removido.")
	// Um programa não se pode apagar a si próprio enquanto corre: a cmd fá-lo daqui a pouco, e só apaga a pasta se estiver vazia.
	if e, err := os.Executable(); err == nil && strings.EqualFold(filepath.Dir(e), base) {
		c := exec.Command("cmd.exe")
		c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW,
			CmdLine: `cmd.exe /d /c "for /l %i in (1,1,60) do @if exist "` + e + `" (ping -n 2 127.0.0.1 >nul & del "` + e + `" 2>nul) & rmdir "` + base + `" 2>nul"`}
		c.Dir = os.TempDir()
		c.Start()
	}
}

func main() {
	kernel := windows.NewLazySystemDLL("kernel32.dll")
	kernel.NewProc("SetConsoleOutputCP").Call(65001) // acentos na consola
	tirar := false
	for _, a := range os.Args[1:] {
		silencioso = silencioso || a == "-silencioso"
		tirar = tirar || a == "-desinstalar"
	}
	if tirar {
		desinstalar()
		acabar(0)
	}
	eu, _ := os.Executable()
	zr, err := zip.OpenReader(eu)
	if err != nil {
		mau("o ficheiro está incompleto; descarregue-o outra vez")
	}
	defer zr.Close()
	z := &zr.Reader
	v, ferr, base := texto(z, "versao"), texto(z, "ferramentas.id"), pasta()
	fmt.Println("FodaSeCode " + v + "\nVai ser instalado só para si, em " + base)
	if m := windows.RtlGetVersion(); m.MajorVersion < 10 || (m.MajorVersion == 10 && m.BuildNumber < 17763) {
		mau("é preciso o Windows 10 (versão 1809) ou mais recente")
	}
	var livre uint64
	os.MkdirAll(base, 0o755)
	if p, err := windows.UTF16PtrFromString(base); err == nil && windows.GetDiskFreeSpaceEx(p, &livre, nil, nil) == nil && livre < 700<<20 {
		mau("são precisos 700 MB livres no disco")
	}
	fmt.Println("A copiar os ficheiros. Pode demorar um minuto por causa do antivírus.")
	for _, d := range []string{"versoes", "ferramentas", "dados"} {
		os.MkdirAll(filepath.Join(base, d), 0o755)
	}
	if !ha(filepath.Join(base, "ferramentas", ferr, ".tools", "node", "bin", "node.exe")) {
		if err := extrair(z, "ferramentas", filepath.Join(base, "ferramentas", ferr)); err != nil {
			mau("%v", err)
		}
	}
	dv := filepath.Join(base, "versoes", v)
	if err := extrair(z, "app", dv); err != nil {
		mau("%v. Se o FodaSeCode estiver aberto, feche-o e tente outra vez", err)
	}
	if err := os.WriteFile(filepath.Join(base, "atual.txt"), []byte(v), 0o644); err != nil {
		mau("%v", err)
	}
	exe := filepath.Join(base, "FodaSeCode.exe")
	if err := copiar(filepath.Join(dv, "fodasecode.exe"), exe); err != nil && !ha(exe) {
		mau("%v", err)
	}
	des := filepath.Join(base, "desinstalar.exe")
	if f, err := z.Open("desinstalar.exe"); err == nil {
		b, _ := io.ReadAll(f)
		f.Close()
		os.WriteFile(des, b, 0o755)
	}
	if k, _, err := registry.CreateKey(registry.CURRENT_USER, chave, registry.SET_VALUE); err == nil {
		k.SetStringValue("DisplayName", "FodaSeCode")
		k.SetStringValue("DisplayVersion", v)
		k.SetStringValue("Publisher", "Porrtan")
		k.SetDWordValue("EstimatedSize", tamanhoKB(z))
		k.SetStringValue("DisplayIcon", exe)
		k.SetStringValue("InstallLocation", base)
		k.SetStringValue("UninstallString", `"`+des+`" -desinstalar`)
		k.SetDWordValue("NoModify", 1)
		k.SetDWordValue("NoRepair", 1)
		k.Close()
	}
	semAtalho := false
	for _, l := range atalhos() {
		semAtalho = criarAtalho(l, exe) != nil || semAtalho
	}
	fmt.Println("\nPronto. O FodaSeCode " + v + " está instalado.")
	if semAtalho {
		fmt.Println("  Não consegui criar todos os atalhos. Pode abrir por aqui: " + exe)
	}
	if w, err := webviewloader.GetInstalledVersion(); err != nil || w == "" {
		fmt.Println("  Falta o WebView2, o componente da Microsoft que desenha a janela.")
		if pergunta("  Abrir a página oficial para o instalar?") {
			exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", "https://go.microsoft.com/fwlink/p/?LinkId=2124703").Start()
		}
	}
	for _, p := range [][2]string{{"git", "o painel do Git"}, {"docker", "o painel do Docker"}, {"claude", "a aba do Claude Code"}} {
		if _, err := exec.LookPath(p[0]); err != nil {
			fmt.Println("  Opcional: não encontrei o " + p[0] + "; sem ele, " + p[1] + " não funciona.")
		}
	}
	if pergunta("Abrir o FodaSeCode agora?") {
		exec.Command(exe).Start()
		os.Exit(0)
	}
	acabar(0)
}
