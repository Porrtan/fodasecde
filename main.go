// FodaSeCode — editor de código leve. Um só binário: servidor local + janela WebKitGTK.
package main

import (
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
)

var (
	appDir  string // pasta do executável
	dataDir string // definições, extensões, dicionário pessoal
)

func init() { runtime.LockOSThread() } // o GTK tem de correr na thread principal

func main() {
	soServidor := flag.Bool("servir", false, "correr só o servidor, sem janela")
	porta := flag.Int("porta", 0, "porta fixa (0 = automática)")
	verVersao := flag.Bool("versao", false, "mostrar a versão")
	site := flag.String("site", "", "abrir só este site local, numa janela própria")
	flag.Parse()
	if *verVersao {
		fmt.Println(versao)
		return
	}

	exe, _ := os.Executable()
	exe, _ = filepath.EvalSymlinks(exe)
	appDir = filepath.Dir(exe)
	if antesDeArrancar() {
		return
	}
	acharPastas()
	if *site != "" {
		if u, err := siteLocal(*site); err == nil {
			correrSite(u)
		} else {
			fmt.Fprintln(os.Stderr, "FodaSeCode:", err)
			os.Exit(1)
		}
		return
	}
	os.MkdirAll(filepath.Join(dataDir, "extensoes"), 0o755)

	projeto := ""
	if flag.NArg() > 0 {
		if p, err := filepath.Abs(flag.Arg(0)); err == nil {
			if st, err := os.Stat(p); err == nil && st.IsDir() {
				projeto = limpo(p)
			}
		}
	}
	url, err := iniciarServidor(*porta, projeto)
	if err != nil {
		fmt.Fprintln(os.Stderr, "FodaSeCode:", err)
		os.Exit(1)
	}
	go vigiarRAM()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	if *soServidor {
		fmt.Println(url)
		<-sig
		terminarFilhos()
		return
	}
	go func() { <-sig; esquecerJanela(); terminarFilhos(); os.Exit(0) }()
	correrJanela(url)
	esquecerJanela()
	terminarFilhos()
}
