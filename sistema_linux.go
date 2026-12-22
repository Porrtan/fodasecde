package main

import (
	"bytes"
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

	"github.com/creack/pty"
)

// O que é próprio do Linux. O equivalente para Windows está em sistema_windows.go.

const (
	exeSuf        = ""
	pacoteTs      = "typescript-linux-x64"
	manifestoNome = "versao.json"
	subBin        = "bin"
	npmRel        = "../lib"
	nvmProg       = "nvm.sh"
	venvBin       = "bin"
)

func comando(n string, a ...string) *exec.Cmd { return exec.Command(n, a...) }
func comandoCtx(c context.Context, n string, a ...string) *exec.Cmd {
	return exec.CommandContext(c, n, a...)
}
func antesDeArrancar() bool { return false }

// Num scope próprio, a janela nova continua aberta depois de esta fechar.
func lancar(dir string, args ...string) error {
	if s, err := exec.LookPath("systemd-run"); err == nil && os.Getenv("XDG_RUNTIME_DIR") != "" && existeF(filepath.Join(os.Getenv("XDG_RUNTIME_DIR"), "systemd")) {
		args = append([]string{s, "--user", "--scope", "--quiet", "--collect", "--"}, args...)
	}
	cmd := comando(args[0], args[1:]...)
	cmd.Dir = dir
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	err := cmd.Start()
	if err == nil {
		go cmd.Wait()
	}
	return err
}

func grupoProprio(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }
func terminarGrupo(pid int, ja bool) {
	if ja {
		syscall.Kill(-pid, syscall.SIGKILL)
		return
	}
	syscall.Kill(-pid, syscall.SIGHUP)
	syscall.Kill(-pid, syscall.SIGTERM)
}

type terminal struct {
	*os.File
	cmd *exec.Cmd
}

func abrirTerminal(linha, dir string, env []string) (*terminal, error) {
	shell := os.Getenv("SHELL")
	if shell == "" {
		shell = "/bin/bash"
	}
	args := []string{"-i"}
	if linha != "" {
		args = []string{"-c", linha}
	}
	cmd := exec.Command(shell, args...)
	cmd.Dir, cmd.Env = dir, env
	f, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: 80, Rows: 24})
	if err != nil {
		return nil, err
	}
	return &terminal{f, cmd}, nil
}
func (t *terminal) Pid() int            { return t.cmd.Process.Pid }
func (t *terminal) Esperar() int        { t.cmd.Wait(); return t.cmd.ProcessState.ExitCode() }
func (t *terminal) Tamanho(c, l uint16) { pty.Setsize(t.File, &pty.Winsize{Cols: c, Rows: l}) }
func (t *terminal) Fechar() {
	filhosMu.Lock()
	vivo := filhos[t.Pid()]
	filhosMu.Unlock()
	if vivo {
		syscall.Kill(-t.Pid(), syscall.SIGHUP)
	}
	t.File.Close()
}

func trancar(f *os.File) { syscall.Flock(int(f.Fd()), syscall.LOCK_EX) }

// donoDe diz também se é preciso escrever por cima, para preservar ligações físicas ou outro dono.
func donoDe(st fs.FileInfo) (uid, gid int, porCima bool) {
	s, ok := st.Sys().(*syscall.Stat_t)
	if !ok {
		return -1, -1, false
	}
	return int(s.Uid), int(s.Gid), s.Nlink > 1 || int(s.Uid) != os.Getuid()
}
func paraLixo(c string) error {
	if out, err := exec.Command("gio", "trash", "--", c).CombinedOutput(); err != nil {
		return errors.New("não foi possível mover para o lixo: " + strings.TrimSpace(string(out)))
	}
	return nil
}
func abrirFora(u string) error {
	cmd := exec.Command("xdg-open", u)
	err := cmd.Start()
	if err == nil {
		go cmd.Wait()
	}
	return err
}
func ligarPipe(context.Context, string) (net.Conn, error) { return nil, errors.New("só em Windows") }
func discos() []string                                    { return nil }

// ---------- processos ----------

func exeDe(pid int) string {
	e, _ := os.Readlink("/proc/" + strconv.Itoa(pid) + "/exe")
	return strings.TrimSuffix(e, " (deleted)")
}
func exesAtivos() (l []string) {
	ps, _ := filepath.Glob("/proc/[0-9]*/exe")
	for _, p := range ps {
		if e, err := os.Readlink(p); err == nil {
			l = append(l, e)
		}
	}
	return
}
func memoriaPropria() (int, int) {
	pais := map[int]int{}
	es, _ := os.ReadDir("/proc")
	for _, e := range es {
		pid, err := strconv.Atoi(e.Name())
		if err != nil {
			continue
		}
		if b, err := os.ReadFile("/proc/" + e.Name() + "/stat"); err == nil {
			if i := bytes.LastIndexByte(b, ')'); i > 0 {
				if f := strings.Fields(string(b[i+1:])); len(f) > 1 {
					pais[pid], _ = strconv.Atoi(f[1])
				}
			}
		}
	}
	eu := os.Getpid()
	kb := func(pid int) int {
		b, _ := os.ReadFile(fmt.Sprintf("/proc/%d/smaps_rollup", pid))
		for _, l := range strings.Split(string(b), "\n") {
			if v, ok := strings.CutPrefix(l, "Pss:"); ok {
				n, _ := strconv.Atoi(strings.Fields(v)[0])
				return n
			}
		}
		return 0
	}
	editor, outros := kb(eu), 0
	for pid := range pais {
		if pid == eu {
			continue
		}
		for p := pais[pid]; p > 1; p = pais[p] {
			if p == eu {
				nome, _ := os.ReadFile(fmt.Sprintf("/proc/%d/comm", pid))
				if strings.HasPrefix(string(nome), "WebKit") || strings.HasPrefix(string(nome), "bwrap") {
					editor += kb(pid)
				} else {
					outros += kb(pid)
				}
				break
			}
		}
	}
	return editor, outros
}

// Nos testes, um ficheiro próprio simula a memória do computador.
func ficheiroMem(env, omissao string) string {
	if f := os.Getenv(env); f != "" {
		return f
	}
	return omissao
}
func memoriaSistema() estadoRAM {
	e := estadoRAM{Livre: -1}
	b, _ := os.ReadFile(ficheiroMem("FODASECODE_MEMINFO", "/proc/meminfo"))
	for _, l := range strings.Split(string(b), "\n") {
		c := strings.Fields(l)
		if len(c) < 2 {
			continue
		}
		n, _ := strconv.Atoi(c[1])
		switch c[0] {
		case "MemTotal:":
			e.Total = n / 1024
		case "MemAvailable:":
			e.Livre = n / 1024
		case "SwapTotal:":
			e.SwapT = n / 1024
		case "SwapFree:":
			e.SwapL = n / 1024
		}
	}
	p, _ := os.ReadFile(ficheiroMem("FODASECODE_PRESSAO", "/proc/pressure/memory"))
	for _, l := range strings.Split(string(p), "\n") {
		if c := strings.Fields(l); len(c) > 1 && c[0] == "full" {
			e.Espera, _ = strconv.ParseFloat(strings.TrimPrefix(c[1], "avg10="), 64)
		}
	}
	return e
}

// ---------- instalação ----------

func lancador() string { return filepath.Join(baseInst, "atual", "fodasecode") }
func versaoAtiva() string {
	d, err := os.Readlink(filepath.Join(baseInst, "atual"))
	if err != nil {
		return ""
	}
	return filepath.Base(d)
}
func ativarVersao(v string) error {
	t := filepath.Join(baseInst, ".atual-novo")
	os.Remove(t)
	if err := os.Symlink(filepath.Join("versoes", v), t); err != nil {
		return err
	}
	return os.Rename(t, filepath.Join(baseInst, "atual"))
}

// ---------- nvm ----------

func nvmSistema() string {
	if d := os.Getenv("NVM_DIR"); d != "" {
		return d
	}
	return filepath.Join(casa(), ".nvm")
}
func versoesNvm() string                          { return filepath.Join(pastaNvm(), "versions", "node") }
func omissaoNvm(alias func(string) string) string { return alias("default") }

// ---------- portas à escuta ----------

func escutas() map[int]string {
	out := map[int]string{}
	for _, f := range []string{"/proc/net/tcp", "/proc/net/tcp6"} {
		b, _ := os.ReadFile(f)
		for _, l := range strings.Split(string(b), "\n")[1:] {
			c := strings.Fields(l)
			if len(c) < 10 || c[3] != "0A" {
				continue
			}
			ip, ps, _ := strings.Cut(c[1], ":")
			// 0.0.0.0, ::, 127.0.0.1 e ::1
			if strings.Trim(ip, "0") != "" && ip != "0100007F" && ip != "00000000000000000000000001000000" {
				continue
			}
			p, _ := strconv.ParseInt(ps, 16, 32)
			if out[int(p)] == "" {
				out[int(p)] = c[9]
			}
		}
	}
	return out
}
func donos(inodes map[string]bool) map[string]string {
	out := map[string]string{}
	es, _ := os.ReadDir("/proc")
	for _, e := range es {
		if e.Name()[0] < '0' || e.Name()[0] > '9' || len(out) == len(inodes) {
			continue
		}
		fds, err := os.ReadDir("/proc/" + e.Name() + "/fd")
		if err != nil {
			continue
		}
		for _, f := range fds {
			l, _ := os.Readlink("/proc/" + e.Name() + "/fd/" + f.Name())
			if i := strings.TrimSuffix(strings.TrimPrefix(l, "socket:["), "]"); i != l && inodes[i] {
				n, _ := os.ReadFile("/proc/" + e.Name() + "/comm")
				out[i] = strings.TrimSpace(string(n))
			}
		}
	}
	return out
}
