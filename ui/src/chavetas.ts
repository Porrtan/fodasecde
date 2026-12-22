// Pares de parêntesis, retos e chavetas: cor por nível, par ativo em destaque e linha que liga quem abre a quem fecha.
import {
  EditorView,
  ViewPlugin,
  Decoration,
  WidgetType,
  RectangleMarker,
  layer,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { StateEffect, StateField, countColumn, type EditorState, type Extension, type Range } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { h } from './util';

/** p: posição; n: nível; q: índice do par, -1 sem par. */
interface B {
  p: number;
  a: boolean;
  n: number;
  q: number;
}
interface E {
  l: B[];
  fiavel: boolean;
  ativo: [number, number] | null;
}
const PAR: Record<string, string> = { ')': '(', ']': '[', '}': '{' },
  NAO = /comment|string|regexp|^text$|attributevalue|quoted/i;

function ler(s: EditorState): { l: B[]; fiavel: boolean } {
  const t = syntaxTree(s),
    d = s.doc,
    l: B[] = [],
    pilha: number[] = [],
    ch: string[] = [];
  let fora: [number, number][] = [];
  const poe = (p: number, c: string) => {
    const f = PAR[c];
    ch.push(c);
    if (!f) {
      pilha.push(l.length);
      l.push({ p, a: true, n: pilha.length - 1, q: -1 });
      return;
    }
    // Salta aberturas por fechar pelo meio, para um erro não estragar o resto do ficheiro.
    let k = pilha.length - 1;
    while (k >= 0 && ch[pilha[k]] !== f) k--;
    if (k < 0) {
      l.push({ p, a: false, n: 0, q: -1 });
      return;
    }
    const o = pilha[k];
    pilha.length = k;
    l[o].q = l.length;
    l.push({ p, a: false, n: l[o].n, q: o });
  };
  let nos = 0;
  t.iterate({
    enter: n => {
      if (n.to - n.from === 1 && '()[]{}'.includes(n.name)) {
        nos++;
        poe(n.from, n.name);
      } else if (NAO.test(n.name)) fora.push([n.from, n.to]);
    },
  });
  if (nos) return { l, fiavel: t.length >= d.length };
  // Linguagens sem estes nós na árvore: lê o texto e ignora comentários e textos entre aspas.
  if (d.length > 400000) return { l, fiavel: false };
  let k = 0,
    p0 = 0;
  fora = fora.sort((a, b) => a[0] - b[0]);
  for (const it = d.iter(); !it.next().done;) {
    for (const m of it.value.matchAll(/[()[\]{}]/g)) {
      const p = p0 + m.index!;
      while (k < fora.length && fora[k][1] <= p) k++;
      if (!(k < fora.length && fora[k][0] <= p)) poe(p, m[0]);
    }
    p0 += it.value.length;
  }
  return { l, fiavel: false };
}
const indice = (l: B[], p: number) => {
  let a = 0,
    b = l.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (l[m].p < p) a = m + 1;
    else b = m;
  }
  return a;
};
function parAtivo(l: B[], p: number): [number, number] | null {
  const i = indice(l, p),
    par = (k: number): [number, number] => (l[k].a ? [k, l[k].q] : [l[k].q, k]);
  if (l[i - 1]?.p === p - 1 && l[i - 1].q >= 0) return par(i - 1);
  if (l[i]?.p === p && l[i].q >= 0) return par(i);
  for (let k = i - 1; k >= 0; k--) {
    if (!l[k].a) {
      if (l[k].q >= 0) k = l[k].q;
      continue;
    }
    if (l[k].q >= i) return [k, l[k].q];
  }
  return null;
}
const refaz = StateEffect.define<null>();
const campo = StateField.define<E>({
  create: s => {
    const r = ler(s);
    return { ...r, ativo: parAtivo(r.l, s.selection.main.head) };
  },
  update(v, tr) {
    const mudou = tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state),
      grande = tr.state.doc.length > 200000,
      ja = tr.effects.some(e => e.is(refaz));
    if (ja || (mudou && !grande)) v = { ...ler(tr.state), ativo: null };
    else if (tr.docChanged) v = { ...v, l: v.l.map(b => ({ ...b, p: tr.changes.mapPos(b.p, 1) })) };
    else if (!tr.selection) return v;
    return { ...v, ativo: parAtivo(v.l, tr.state.selection.main.head) };
  },
});
/** Os que não têm par, para mostrar como erro nas linguagens sem servidor. */
export const semPar = (s: EditorState) => {
  const v = s.field(campo, false);
  return v ? v.l.filter(b => b.q < 0).map(b => b.p) : [];
};

class Origem extends WidgetType {
  constructor(
    public n: number,
    public t: string,
    public p: number,
  ) {
    super();
  }
  eq(o: Origem) {
    return o.t === this.t && o.n === this.n && o.p === this.p;
  }
  toDOM(v: EditorView) {
    return h(
      'span.ch-de',
      {
        title: 'Ir para a abertura',
        onmousedown: (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
          v.dispatch({ selection: { anchor: this.p }, effects: EditorView.scrollIntoView(this.p, { y: 'center' }) });
        },
      },
      `linha ${this.n}: ${this.t}`,
    );
  }
  ignoreEvent() {
    return true;
  }
}
const nivel = [0, 1, 2].map(i => Decoration.mark({ class: 'ch' + i })),
  on = [0, 1, 2].map(i => Decoration.mark({ class: `ch${i} ch-on` })),
  mau = Decoration.mark({ class: 'ch-x' });
const cores = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    t: any;
    constructor(v: EditorView) {
      this.decorations = this.faz(v);
    }
    update(u: ViewUpdate) {
      if (u.docChanged && u.state.doc.length > 200000) {
        clearTimeout(this.t);
        this.t = setTimeout(() => u.view.dispatch({ effects: refaz.of(null) }), 350);
      }
      if (u.viewportChanged || u.startState.field(campo) !== u.state.field(campo)) this.decorations = this.faz(u.view);
    }
    destroy() {
      clearTimeout(this.t);
    }
    faz(v: EditorView) {
      const { l, ativo, fiavel } = v.state.field(campo),
        r: Range<Decoration>[] = [];
      for (const { from, to } of v.visibleRanges)
        for (let i = indice(l, from); i < l.length && l[i].p < to; i++) {
          const b = l[i],
            a = ativo && (ativo[0] === i || ativo[1] === i);
          r.push((b.q < 0 ? (fiavel ? mau : nivel[b.n % 3]) : (a ? on : nivel)[b.n % 3]).range(b.p, b.p + 1));
        }
      // Em blocos compridos, diz ao lado de quem fecha qual é a linha que abriu.
      if (ativo) {
        const d = v.state.doc,
          x = d.lineAt(l[ativo[0]].p),
          y = d.lineAt(l[ativo[1]].p);
        if (y.number - x.number > 25)
          r.push(Decoration.widget({ widget: new Origem(x.number, x.text.trim().slice(0, 70) || '', l[ativo[0]].p), side: 2 }).range(y.to));
      }
      return Decoration.set(r, true);
    }
  },
  { decorations: v => v.decorations },
);

const guia = layer({
  above: false,
  class: 'ch-guia',
  update: u => u.docChanged || u.viewportChanged || u.geometryChanged || u.startState.field(campo) !== u.state.field(campo),
  markers(v) {
    const { l, ativo } = v.state.field(campo);
    if (!ativo) return [];
    const d = v.state.doc,
      x = d.lineAt(l[ativo[0]].p),
      y = d.lineAt(l[ativo[1]].p);
    if (y.number - x.number < 2) return [];
    const col = (t: string) => countColumn(t, v.state.tabSize, t.search(/\S|$/)),
      c = Math.min(col(x.text), col(y.text));
    const r = v.scrollDOM.getBoundingClientRect(),
      topo = v.documentTop - r.top + v.scrollDOM.scrollTop,
      esq = v.contentDOM.getBoundingClientRect().left - r.left + v.scrollDOM.scrollLeft + 6;
    const a = v.lineBlockAt(x.from).bottom,
      b = v.lineBlockAt(y.from).top;
    if (b <= a) return [];
    return [new RectangleMarker('ch-fio ch' + (l[ativo[0]].n % 3), esq + c * v.defaultCharacterWidth, topo + a, 1, b - a)];
  },
});
export const chavetas = (): Extension => [campo, cores, guia];
