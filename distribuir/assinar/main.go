// Uso: assinar chave <ficheiro>         cria a chave se não existir e escreve a pública
//
//	assinar <chave> <manifesto>      escreve <manifesto>.sig
package main

import (
	"crypto/ed25519"
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func ve(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func ler(f string) ed25519.PrivateKey {
	b, err := os.ReadFile(f)
	ve(err)
	s, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(b)))
	ve(err)
	return ed25519.NewKeyFromSeed(s)
}
func main() {
	if len(os.Args) != 3 {
		ve(fmt.Errorf("argumentos em falta"))
	}
	if f := os.Args[2]; os.Args[1] == "chave" {
		if _, err := os.Stat(f); os.IsNotExist(err) {
			_, k, err := ed25519.GenerateKey(nil)
			ve(err)
			ve(os.MkdirAll(filepath.Dir(f), 0o700))
			ve(os.WriteFile(f, []byte(base64.StdEncoding.EncodeToString(k.Seed())+"\n"), 0o600))
		}
		fmt.Println(base64.StdEncoding.EncodeToString(ler(f).Public().(ed25519.PublicKey)))
		return
	}
	b, err := os.ReadFile(os.Args[2])
	ve(err)
	ve(os.WriteFile(os.Args[2]+".sig", []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(ler(os.Args[1]), b))+"\n"), 0o644))
}
