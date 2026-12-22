package main

/*
#cgo LDFLAGS: -l:libhunspell-1.7.so.0
#include <stdlib.h>
typedef struct H H;
extern H* Hunspell_create(const char*, const char*);
extern int Hunspell_spell(H*, const char*);
extern int Hunspell_suggest(H*, char***, const char*);
extern int Hunspell_add(H*, const char*);
extern void Hunspell_free_list(H*, char***, int);
static char* em(char** l, int i) { return l[i]; }
*/
import "C"

import (
	"os"
	"unsafe"
)

type hunspell struct{ h *C.H }

func abrirDic(aff, dic string) verificador {
	if _, err := os.Stat(aff); err != nil {
		return nil
	}
	a, d := C.CString(aff), C.CString(dic)
	defer C.free(unsafe.Pointer(a))
	defer C.free(unsafe.Pointer(d))
	return hunspell{C.Hunspell_create(a, d)}
}
func (h hunspell) certa(p string) bool {
	c := C.CString(p)
	defer C.free(unsafe.Pointer(c))
	return C.Hunspell_spell(h.h, c) != 0
}
func (h hunspell) juntar(p string) {
	c := C.CString(p)
	defer C.free(unsafe.Pointer(c))
	C.Hunspell_add(h.h, c)
}
func (h hunspell) sugerir(p string) (out []string) {
	c := C.CString(p)
	defer C.free(unsafe.Pointer(c))
	var l **C.char
	n := C.Hunspell_suggest(h.h, &l, c)
	for i := C.int(0); i < n; i++ {
		out = append(out, C.GoString(C.em(l, i)))
	}
	if n > 0 {
		C.Hunspell_free_list(h.h, &l, n)
	}
	return
}
