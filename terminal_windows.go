package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Terminal com a ConPTY, a consola virtual do Windows 10 e 11.
type terminal struct {
	con        windows.Handle
	proc       windows.Handle
	pid        int
	entra, sai *os.File
	mu         sync.Mutex
	fechada    bool
}

func abrirTerminal(linha, dir string, env []string) (t *terminal, err error) {
	shell := "powershell.exe"
	if p, err := exec.LookPath("pwsh.exe"); err == nil {
		shell = p
	}
	args := []string{shell, "-NoLogo"}
	if linha != "" {
		// O npm e outros são scripts .ps1, que o Windows bloqueia por omissão. Isto vale só para este comando.
		args = append(args, "-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-Command", linha+"; exit $LASTEXITCODE")
	}
	var inR, inW, outR, outW windows.Handle
	if err = windows.CreatePipe(&inR, &inW, nil, 0); err != nil {
		return nil, err
	}
	defer windows.CloseHandle(inR)
	if err = windows.CreatePipe(&outR, &outW, nil, 0); err != nil {
		windows.CloseHandle(inW)
		return nil, err
	}
	defer windows.CloseHandle(outW)
	t = &terminal{entra: os.NewFile(uintptr(inW), "entra"), sai: os.NewFile(uintptr(outR), "sai")}
	defer func() {
		if err != nil {
			t.fecharConsola()
			t.entra.Close()
			t.sai.Close()
		}
	}()
	if err = windows.CreatePseudoConsole(windows.Coord{X: 80, Y: 24}, inR, outW, 0, &t.con); err != nil {
		t.con = 0
		return nil, err
	}
	at, err := windows.NewProcThreadAttributeList(1)
	if err != nil {
		return nil, err
	}
	defer at.Delete()
	// O atributo recebe o próprio identificador da consola, e não um ponteiro para ele.
	if err = at.Update(windows.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, *(*unsafe.Pointer)(unsafe.Pointer(&t.con)), unsafe.Sizeof(t.con)); err != nil {
		return nil, err
	}
	si := windows.StartupInfoEx{ProcThreadAttributeList: at.List()}
	si.Cb = uint32(unsafe.Sizeof(si))
	si.Flags = windows.STARTF_USESTDHANDLES // vazios: assim não herda as saídas do FodaSeCode
	cl, err := windows.UTF16PtrFromString(windows.ComposeCommandLine(args))
	if err != nil {
		return nil, err
	}
	pasta, err := windows.UTF16PtrFromString(filepath.FromSlash(dir))
	if err != nil {
		return nil, err
	}
	bloco := []uint16{}
	for _, e := range env {
		if u, err := windows.UTF16FromString(e); err == nil {
			bloco = append(bloco, u...)
		}
	}
	bloco = append(bloco, 0)
	pi := windows.ProcessInformation{}
	if err = windows.CreateProcess(nil, cl, nil, nil, false, windows.CREATE_UNICODE_ENVIRONMENT|windows.EXTENDED_STARTUPINFO_PRESENT, &bloco[0], pasta, &si.StartupInfo, &pi); err != nil {
		return nil, err
	}
	windows.CloseHandle(pi.Thread)
	t.proc, t.pid = pi.Process, int(pi.ProcessId)
	return t, nil
}
func (t *terminal) Read(b []byte) (int, error)  { return t.sai.Read(b) }
func (t *terminal) Write(b []byte) (int, error) { return t.entra.Write(b) }
func (t *terminal) Pid() int                    { return t.pid }
func (t *terminal) fecharConsola() {
	t.mu.Lock()
	defer t.mu.Unlock()
	if !t.fechada && t.con != 0 {
		windows.ClosePseudoConsole(t.con)
	}
	t.fechada = true
}

// Ao fechar a consola, o Windows envia o que faltava da saída e só depois termina a leitura.
func (t *terminal) Esperar() int {
	windows.WaitForSingleObject(t.proc, windows.INFINITE)
	var n uint32
	windows.GetExitCodeProcess(t.proc, &n)
	windows.CloseHandle(t.proc)
	t.fecharConsola()
	t.entra.Close()
	return int(int32(n))
}
func (t *terminal) Tamanho(c, l uint16) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if !t.fechada {
		windows.ResizePseudoConsole(t.con, windows.Coord{X: int16(c), Y: int16(l)})
	}
}
func (t *terminal) Fechar() {
	filhosMu.Lock()
	vivo := filhos[t.pid]
	filhosMu.Unlock()
	if vivo {
		terminarGrupo(t.pid, true)
	}
	t.sai.Close()
}
