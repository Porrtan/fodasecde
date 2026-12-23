package main

import "testing"

func TestJanelaCabeNoEcra(t *testing.T) {
	for _, c := range []struct {
		l, a int
		quer geometria
	}{{1920, 1040, geometria{1360, 860, 0}}, {1366, 728, geometria{1229, 655, 1}}, {1024, 728, geometria{921, 655, 1}}, {0, 0, geometria{1360, 860, 0}}} {
		g := geometria{1360, 860, 0}
		if g.ajustar(c.l, c.a); g != c.quer {
			t.Errorf("em %dx%d deu %v, queria %v", c.l, c.a, g, c.quer)
		}
	}
}
