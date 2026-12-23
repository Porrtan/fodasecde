package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"slices"
	"unicode/utf16"
	"unicode/utf8"
)

// Os bytes 0x80 a 0x9F do Windows-1252. No resto é igual ao Latin-1. Os cinco sem símbolo ficam com o próprio número.
var cp1252 = [32]rune{0x20AC, 0x81, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8D, 0x017D, 0x8F,
	0x90, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x9D, 0x017E, 0x0178}

// lerTexto traduz o conteúdo de um ficheiro. O segundo valor é a codificação: "" (UTF-8), "latin1" (Windows-1252), "utf16le" ou "utf16be".
// O terceiro é falso se não for texto, ou se não fosse possível voltar a gravá-lo tal como estava.
func lerTexto(b []byte) (string, string, bool) {
	for _, c := range []string{"utf16le", "utf16be"} {
		o := ordem(c)
		if len(b) < 2 || o.Uint16(b) != 0xFEFF {
			continue
		}
		u := make([]uint16, (len(b)-2)/2)
		for i := range u {
			u[i] = o.Uint16(b[2+2*i:])
		}
		t := string(utf16.Decode(u))
		volta, err := escreverTexto(t, c)
		return t, c, err == nil && bytes.Equal(volta, b)
	}
	if bytes.IndexByte(b[:min(len(b), 8000)], 0) >= 0 {
		return "", "", false
	}
	if utf8.Valid(b) {
		return string(b), "", true
	}
	r := make([]rune, len(b))
	for i, x := range b {
		if r[i] = rune(x); x >= 0x80 && x < 0xA0 {
			r[i] = cp1252[x-0x80]
		}
	}
	return string(r), "latin1", true
}
func ordem(c string) binary.ByteOrder {
	if c == "utf16be" {
		return binary.BigEndian
	}
	return binary.LittleEndian
}

func escreverTexto(t, cod string) ([]byte, error) {
	switch cod {
	case "":
		return []byte(t), nil
	case "utf16le", "utf16be":
		u := utf16.Encode([]rune("\uFEFF" + t))
		b := make([]byte, 2*len(u))
		for i, x := range u {
			ordem(cod).PutUint16(b[2*i:], x)
		}
		return b, nil
	case "latin1":
		b := make([]byte, 0, len(t))
		for _, x := range t {
			if i := slices.Index(cp1252[:], x); i >= 0 {
				b = append(b, byte(0x80+i))
			} else if x < 0x80 || (x >= 0xA0 && x <= 0xFF) {
				b = append(b, byte(x))
			} else {
				return nil, errors.New("este ficheiro está em Windows-1252 e não suporta o carácter " + string(x))
			}
		}
		return b, nil
	}
	return nil, errors.New("codificação desconhecida")
}
