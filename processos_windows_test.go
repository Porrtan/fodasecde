package main

import (
	"os"
	"slices"
	"testing"
	"time"
)

// 10 abriu 11, que abriu 12. O 90 é antigo e o pai dele também tinha tido o número 10.
func TestDescendentesNumeroReutilizado(t *testing.T) {
	ps := []processo{{10, 1, "terminal"}, {11, 10, "npm"}, {12, 11, "node"}, {90, 10, "explorer.exe"}, {91, 90, "discord"}, {92, 10, "sem data"}}
	nasceu := map[int]int64{10: 500, 11: 600, 12: 700, 90: 100, 91: 800}
	if l := descendentes(ps, 10, func(p int) int64 { return nasceu[p] }); !slices.Equal(l, []int{11, 12}) {
		t.Errorf("ia terminar %v", l)
	}
	if l := descendentes(ps, 77, func(int) int64 { return 0 }); len(l) != 0 {
		t.Errorf("sem saber a idade, ia terminar %v", l)
	}
}

func TestTerminarGrupoLevaOsNetos(t *testing.T) {
	c := comando("cmd.exe", "/c", "ping -n 60 127.0.0.1 >nul")
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	var l []int
	for i := 0; i < 50 && len(l) == 0; i++ {
		time.Sleep(100 * time.Millisecond)
		l = descendentes(processos(), c.Process.Pid, nascimento)
	}
	if len(l) == 0 {
		t.Fatal("o ping não arrancou")
	}
	terminarGrupo(c.Process.Pid, true)
	c.Wait()
	time.Sleep(300 * time.Millisecond)
	for _, p := range processos() {
		if slices.Contains(l, p.pid) && p.pid != os.Getpid() {
			t.Errorf("%s ficou vivo", p.nome)
		}
	}
}
