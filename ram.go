package main

import (
	"net/http"
	"os/exec"
	"sync"
	"sync/atomic"
	"time"
)

// Proteção contra falta de memória: com pouca RAM e a swap cheia, o Linux bloqueia em vez de fechar programas.
// Os servidores de linguagem são o que mais gasta e nada perdem ao fechar, por isso são os primeiros a sair.

// Os limites acompanham o tamanho do computador: num de 4 GB, ter 1,5 GB livres é normal; num de 16 GB já é aperto.
type limites struct{ ligar, semSwap, fechar, voltar int }

func limitesPara(total int) limites {
	entre := func(v, a, b int) int { return max(a, min(b, v)) }
	return limites{
		ligar:   entre(total*10/100, 600, 1500),  // abaixo disto não se liga nada pesado
		semSwap: entre(total*13/100, 800, 2000),  // o mesmo, quando a swap já está cheia
		fechar:  entre(total*45/1000, 300, 700),  // abaixo disto fecham-se os servidores
		voltar:  entre(total*16/100, 1000, 2500), // acima disto volta-se a ligar
	}
}

// Memória máxima de cada servidor em Node: 768 MB nos computadores pequenos, até 3 GB nos grandes.
func tetoNode() int { return max(768, min(3072, lerRAM().Total/12)) }

type estadoRAM struct {
	Livre  int     `json:"livre"` // MB disponíveis
	Total  int     `json:"total"`
	SwapL  int     `json:"swapLivre"`
	SwapT  int     `json:"swapTotal"`
	Espera float64 `json:"espera"` // % do tempo em que tudo esteve parado à espera de memória
	Pouca  bool    `json:"pouca"`
	Volta  bool    `json:"volta"`
	Pausa  bool    `json:"pausa"`
}

var (
	lspMu    sync.Mutex
	lspVivos = map[*exec.Cmd]bool{}
	ramPausa atomic.Bool
)

func lerRAM() estadoRAM {
	e := memoriaSistema()
	e.Pausa = ramPausa.Load()
	if e.Livre < 0 { // sem leitura, não se bloqueia nada
		e.Volta = true
		return e
	}
	swapCheia := e.SwapT > 0 && e.SwapL*10 < e.SwapT
	l := limitesPara(e.Total)
	e.Pouca = e.Livre < l.ligar || (swapCheia && e.Livre < l.semSwap) || e.Espera > 10
	e.Volta = e.Livre > l.voltar && e.Espera < 2
	return e
}

// A memória "disponível" inclui código que o sistema pode ter de reler do disco,
// por isso conta também o tempo que os programas passam parados à espera dela.
func (e estadoRAM) critica() bool {
	l := limitesPara(e.Total)
	return e.Livre >= 0 && (e.Livre < l.fechar || (e.Espera > 15 && e.Livre < l.voltar))
}

func vigiarRAM() {
	seguidas := 0
	for range time.Tick(time.Second) {
		lspMu.Lock()
		n := len(lspVivos)
		lspMu.Unlock()
		if n == 0 {
			seguidas = 0
			continue
		}
		if !lerRAM().critica() {
			seguidas = 0
			continue
		}
		if seguidas++; seguidas < 2 || lerDef()["protegeRam"] == false {
			continue
		}
		seguidas = 0
		ramPausa.Store(true)
		lspMu.Lock()
		for c := range lspVivos {
			terminarGrupo(c.Process.Pid, true)
		}
		lspMu.Unlock()
	}
}
func marcarLSP(c *exec.Cmd, vivo bool) {
	lspMu.Lock()
	if vivo {
		lspVivos[c] = true
	} else {
		delete(lspVivos, c)
	}
	lspMu.Unlock()
}

func apiRAM(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("retomar") != "" {
		ramPausa.Store(false)
	}
	responder(w, lerRAM())
}
