package main

import "testing"

func TestSiteLocal(t *testing.T) {
	for in, quer := range map[string]string{
		"http://localhost:4200/a?b=1":           "http://localhost:4200/a?b=1",
		`http://localhost/?x=" --outra-opcao "`: "http://localhost/?x=%22%20--outra-opcao%20%22",
		"https://192.0.2.1/":                    "",
		"file:///etc/passwd":                    "",
		"--ajuda":                               "",
	} {
		if v, err := siteLocal(in); v != quer || (err == nil) != (quer != "") {
			t.Errorf("%q deu %q, %v", in, v, err)
		}
	}
}
