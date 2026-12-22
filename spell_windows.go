package main

func abrirDic(aff, dic string) verificador {
	if d := abrirDicio(aff, dic); d != nil {
		return d
	}
	return nil
}
