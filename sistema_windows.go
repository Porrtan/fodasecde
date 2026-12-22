package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

const (
	exeSuf        = ".exe"
	pacoteTs      = "typescript-win32-x64"
	manifestoNome = "versao-windows.json"
	subBin        = "."
	npmRel        = "."
	nvmProg       = "nvm.exe"
	venvBin       = "Scripts"
)

var (
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")
	psapi    = windows.NewLazySystemDLL("psapi.dll")
	shell32  = windows.NewLazySystemDLL("shell32.dll")
	iphlpapi = windows.NewLazySystemDLL("iphlpapi.dll")
)

// Sem isto, cada git ou docker abria por um instante uma janela preta.
func esconder(c *exec.Cmd) *exec.Cmd {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	return c
}
func comando(n string, a ...string) *exec.Cmd { return esconder(exec.Command(n, a...)) }
func comandoCtx(c context.Context, n string, a ...string) *exec.Cmd {
	return esconder(exec.CommandContext(c, n, a...))
}

func lancar(dir string, args ...string) error {
	cmd := exec.Command(args[0], args[1:]...)
	cmd.Dir = dir
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NEW_PROCESS_GROUP}
	err := cmd.Start()
	if err == nil {
		go cmd.Wait()
	}
	return err
}
func grupoProprio(*exec.Cmd) {}
func grupoVivo(int) bool     { return false } // terminarGrupo já obriga a sair
func terminarGrupo(pid int, _ bool) {
	// Termina o processo e os que ele abriu.
	filho := map[int][]int{}
	for _, p := range processos() {
		filho[p.pai] = append(filho[p.pai], p.pid)
	}
	l := []int{pid}
	for i := 0; i < len(l) && i < 500; i++ {
		l = append(l, filho[l[i]]...)
	}
	for _, p := range l {
		if h, err := windows.OpenProcess(windows.PROCESS_TERMINATE, false, uint32(p)); err == nil {
			windows.TerminateProcess(h, 1)
			windows.CloseHandle(h)
		}
	}
}

// ---------- ficheiros ----------

func trancar(f *os.File) {
	windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, &windows.Overlapped{})
}
func donoDe(fs.FileInfo) (int, int, bool) { return -1, -1, false }

type shFileOp struct {
	hwnd   uintptr
	fn     uint32
	de     *uint16
	para   *uint16
	flags  uint16
	aborta int32
	mapa   uintptr
	titulo *uint16
}

func paraLixo(c string) error {
	c, err := filepath.Abs(filepath.FromSlash(c))
	if err != nil {
		return err
	}
	if _, err := os.Lstat(c); err != nil {
		return err
	}
	u, err := windows.UTF16FromString(c)
	if err != nil {
		return err
	}
	u = append(u, 0) // a lista acaba com dois zeros
	// Um git acabado de lançar pode ainda estar a usar a pasta: insiste-se um pouco.
	for i := 0; ; i++ {
		if r := apagarParaReciclagem(u); r == 0 {
			return nil
		} else if _, err := os.Lstat(c); err != nil {
			return nil
		} else if i == 9 {
			return errors.New("não foi possível mover para a Reciclagem (código " + strconv.Itoa(int(r)) + "). Veja se outro programa está a usar o ficheiro")
		}
		time.Sleep(200 * time.Millisecond)
	}
}
func apagarParaReciclagem(u []uint16) uintptr {
	// FO_DELETE; ALLOWUNDO manda para a Reciclagem; WANTNUKEWARNING avisa se for apagar de vez.
	op := shFileOp{fn: 3, de: &u[0], flags: 0x40 | 0x10 | 0x4 | 0x400 | 0x4000}
	r, _, _ := shell32.NewProc("SHFileOperationW").Call(uintptr(unsafe.Pointer(&op)))
	if r == 0 && op.aborta != 0 {
		return 1223 // cancelado
	}
	return r
}
func abrirFora(u string) error {
	v, _ := windows.UTF16PtrFromString("open")
	p, err := windows.UTF16PtrFromString(u)
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, v, p, nil, nil, windows.SW_SHOWNORMAL)
}
func ligarPipe(ctx context.Context, end string) (net.Conn, error) {
	return winio.DialPipeContext(ctx, strings.ReplaceAll(end, "/", `\`))
}
func discos() []string {
	m, _ := windows.GetLogicalDrives()
	l := []string{}
	for i := 0; i < 26; i++ {
		if m&(1<<i) != 0 {
			l = append(l, string(rune('a'+i))+":")
		}
	}
	return l
}

// ---------- processos ----------

type processo struct {
	pid, pai int
	nome     string
}

func processos() (l []processo) {
	h, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return
	}
	defer windows.CloseHandle(h)
	e := windows.ProcessEntry32{}
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(h, &e); err == nil; err = windows.Process32Next(h, &e) {
		l = append(l, processo{int(e.ProcessID), int(e.ParentProcessID), windows.UTF16ToString(e.ExeFile[:])})
	}
	return
}
func exeDe(pid int) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	b := make([]uint16, 1024)
	n := uint32(len(b))
	if windows.QueryFullProcessImageName(h, 0, &b[0], &n) != nil {
		return ""
	}
	return windows.UTF16ToString(b[:n])
}
func exesAtivos() (l []string) {
	for _, p := range processos() {
		if strings.EqualFold(p.nome, "fodasecode.exe") {
			l = append(l, exeDe(p.pid))
		}
	}
	return
}

type contadores struct {
	cb, falhas                                  uint32
	pico, conjunto, qpp, qp, qpnp, qnp, pf, ppf uintptr
}

func kbDe(pid int) int {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(h)
	c := contadores{}
	c.cb = uint32(unsafe.Sizeof(c))
	psapi.NewProc("GetProcessMemoryInfo").Call(uintptr(h), uintptr(unsafe.Pointer(&c)), uintptr(c.cb))
	return int(c.pf / 1024) // memória privada
}
func memoriaPropria() (editor, outros int) {
	ps, eu := processos(), os.Getpid()
	pais := map[int]int{}
	for _, p := range ps {
		pais[p.pid] = p.pai
	}
	editor = kbDe(eu)
	for _, p := range ps {
		for q, n := pais[p.pid], 0; p.pid != eu && q > 0 && n < 40; q, n = pais[q], n+1 {
			if q == eu {
				if strings.HasPrefix(strings.ToLower(p.nome), "msedgewebview2") {
					editor += kbDe(p.pid)
				} else {
					outros += kbDe(p.pid)
				}
				break
			}
		}
	}
	return
}

type memoriaEx struct {
	tam, carga                                                  uint32
	total, livre, totalPag, livrePag, totalVirt, livreVirt, ext uint64
}

func memoriaSistema() estadoRAM {
	if f := os.Getenv("FODASECODE_MEMINFO"); f != "" { // nos testes: "total livre", em MB
		e := estadoRAM{Livre: -1}
		b, _ := os.ReadFile(f)
		fmt.Sscan(string(b), &e.Total, &e.Livre)
		return e
	}
	m := memoriaEx{}
	m.tam = uint32(unsafe.Sizeof(m))
	if r, _, _ := kernel32.NewProc("GlobalMemoryStatusEx").Call(uintptr(unsafe.Pointer(&m))); r == 0 {
		return estadoRAM{Livre: -1}
	}
	// Em Windows os programas falham quando acaba a memória reservável, mesmo que ainda haja RAM livre.
	return estadoRAM{Total: int(m.total >> 20), Livre: int(min(m.livre, m.livrePag) >> 20)}
}

// ---------- instalação ----------

// Os atalhos apontam para <base>\FodaSeCode.exe, que lê atual.txt e abre a versão certa.
func lancador() string { return filepath.Join(baseInst, "FodaSeCode.exe") }
func versaoAtiva() string {
	b, _ := os.ReadFile(filepath.Join(baseInst, "atual.txt"))
	return strings.TrimSpace(string(b))
}
func ativarVersao(v string) error {
	t := filepath.Join(baseInst, "atual.novo")
	if err := os.WriteFile(t, []byte(v), 0o644); err != nil {
		return err
	}
	return renomear(t, filepath.Join(baseInst, "atual.txt"))
}
func antesDeArrancar() bool {
	b, err := os.ReadFile(filepath.Join(appDir, "atual.txt"))
	v := strings.TrimSpace(string(b))
	if err != nil || !nomeSeguro.MatchString(v) {
		return false
	}
	if err := lancar(appDir, append([]string{filepath.Join(appDir, "versoes", v, "fodasecode.exe")}, os.Args[1:]...)...); err != nil {
		dizer("Não consegui abrir o FodaSeCode: " + err.Error() + "\nVolte a correr o instalador.")
	}
	return true
}
func dizer(t string) {
	m, _ := windows.UTF16PtrFromString(t)
	c, _ := windows.UTF16PtrFromString("FodaSeCode")
	windows.MessageBox(0, m, c, windows.MB_ICONWARNING)
}

// ---------- nvm-windows ----------

func nvmSistema() string {
	if d := os.Getenv("NVM_HOME"); d != "" {
		return d
	}
	return filepath.Join(os.Getenv("APPDATA"), "nvm")
}
func versoesNvm() string { return pastaNvm() }
func omissaoNvm(func(string) string) string {
	d, _ := os.Readlink(os.Getenv("NVM_SYMLINK"))
	return filepath.Base(d)
}

// ---------- portas à escuta ----------

type linhaTcp4 struct{ estado, ip, porta, ipR, portaR, pid uint32 }
type linhaTcp6 struct {
	ip      [16]byte
	ambito  uint32
	porta   uint32
	ipR     [16]byte
	ambitoR uint32
	portaR  uint32
	estado  uint32
	pid     uint32
}

func tabelaTcp(familia uint32) []byte {
	n := uint32(64 << 10)
	for i := 0; i < 4; i++ {
		b := make([]byte, n)
		// TCP_TABLE_OWNER_PID_LISTENER
		r, _, _ := iphlpapi.NewProc("GetExtendedTcpTable").Call(uintptr(unsafe.Pointer(&b[0])), uintptr(unsafe.Pointer(&n)), 0, uintptr(familia), 3, 0)
		if r == 0 {
			return b
		}
	}
	return nil
}
func portaDe(p uint32) int { return int(p&0xff)<<8 | int(p>>8&0xff) }

// O valor identifica o serviço: em Windows é o número do processo.
func escutas() map[int]string {
	out := map[int]string{}
	if b := tabelaTcp(windows.AF_INET); b != nil {
		t := int(unsafe.Sizeof(linhaTcp4{}))
		for i, n := 0, int(*(*uint32)(unsafe.Pointer(&b[0]))); i < n && 4+(i+1)*t <= len(b); i++ {
			l := (*linhaTcp4)(unsafe.Pointer(&b[4+i*t]))
			if l.ip == 0 || l.ip == 0x0100007f {
				out[portaDe(l.porta)] = strconv.Itoa(int(l.pid))
			}
		}
	}
	if b := tabelaTcp(windows.AF_INET6); b != nil {
		t := int(unsafe.Sizeof(linhaTcp6{}))
		for i, n := 0, int(*(*uint32)(unsafe.Pointer(&b[0]))); i < n && 4+(i+1)*t <= len(b); i++ {
			l := (*linhaTcp6)(unsafe.Pointer(&b[4+i*t]))
			if ip := net.IP(l.ip[:]); (ip.IsUnspecified() || ip.IsLoopback()) && out[portaDe(l.porta)] == "" {
				out[portaDe(l.porta)] = strconv.Itoa(int(l.pid))
			}
		}
	}
	return out
}
func donos(pids map[string]bool) map[string]string {
	out := map[string]string{}
	for _, p := range processos() {
		if k := strconv.Itoa(p.pid); pids[k] {
			out[k] = strings.TrimSuffix(p.nome, ".exe")
		}
	}
	return out
}
