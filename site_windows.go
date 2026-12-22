package main

import "golang.org/x/sys/windows"

// abrirSite usa o modo de aplicação do Edge: uma janela só do site, com os avisos de certificado do próprio navegador.
func abrirSite(url string) error {
	op, _ := windows.UTF16PtrFromString("open")
	prog, _ := windows.UTF16PtrFromString("msedge.exe")
	args, err := windows.UTF16PtrFromString(`--app="` + url + `"`)
	if err != nil {
		return err
	}
	if windows.ShellExecute(0, op, prog, args, nil, windows.SW_SHOWNORMAL) != nil {
		return abrirFora(url)
	}
	return nil
}

func correrSite(url string) { abrirSite(url) }
