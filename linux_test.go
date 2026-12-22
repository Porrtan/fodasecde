//go:build linux

package main

import (
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

func morreu(pid int, max time.Duration) bool {
	for t := time.Now(); time.Since(t) < max; time.Sleep(50 * time.Millisecond) {
		if !grupoVivo(pid) {
			return true
		}
	}
	return false
}

// O comando ignora os pedidos para sair e tem um filho: no fim não pode sobrar nenhum.
func TestTerminarDeVez(t *testing.T) {
	c := exec.Command("sh", "-c", "trap '' HUP TERM; sleep 60 & while :; do sleep 60; done")
	grupoProprio(c)
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	go c.Wait()
	time.Sleep(200 * time.Millisecond)
	terminarDeVez(c.Process.Pid)
	if !morreu(c.Process.Pid, 8*time.Second) {
		syscall.Kill(-c.Process.Pid, syscall.SIGKILL)
		t.Error("ainda há processos vivos")
	}
}

func TestLixoProprio(t *testing.T) {
	d := t.TempDir()
	t.Setenv("XDG_DATA_HOME", filepath.Join(d, "dados"))
	for range 2 {
		c := filepath.Join(d, "um ficheiro ç.txt")
		escrever(t, c, "x")
		if err := lixoProprio(c); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(c); err == nil {
			t.Error("não saiu de onde estava")
		}
	}
	l, _ := os.ReadDir(filepath.Join(d, "dados", "Trash", "files"))
	i := lido(filepath.Join(d, "dados", "Trash", "info", "um ficheiro ç.txt.trashinfo"))
	if len(l) != 2 || !strings.Contains(i, "Path="+(&url.URL{Path: filepath.Join(d, "um ficheiro ç.txt")}).EscapedPath()) {
		t.Errorf("%v\n%s", l, i)
	}
}
