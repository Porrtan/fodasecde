// Ctrl+clique: ir para a definição de um símbolo ou abrir o ficheiro de um caminho.
import { EditorView, ViewPlugin, Decoration, keymap, type DecorationSet } from '@codemirror/view';
import { Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { LSPPlugin, findReferences } from '@codemirror/lsp-client';
import { api, app, aviso, base, junto, pasta, qs, deSistema } from './util';
import { escolher } from './paleta';
import { abrir, editorAtivo } from './editor';
import { abrirLigacao } from './terminal';

export interface Sitio {
  c: string;
  l?: number;
  col?: number;
}
const EXT = [
  '.ts',
  '.tsx',
  '.d.ts',
  '.js',
  '.jsx',
  '.mjs',
  '.vue',
  '.json',
  '.php',
  '.blade.php',
  '.ctp',
  '.scss',
  '.css',
  '.sass',
  '.less',
  '.html',
  '.py',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.vue',
  '/__init__.py',
];
const CONHECIDA =
  /\.(tsx?|jsx?|[mc][jt]s|vue|json|php|ctp|s?css|sass|less|html?|py|md|ya?ml|xml|svg|png|jpe?g|gif|webp|ico|sql|sh|txt|env|lock|conf|ini|toml|go|rs|java|rb|log|csv|pdf|twig|neon|dist)$/i;

/** Pastas acima do ficheiro, até à do projeto. */
function acima(dir: string) {
  const l: string[] = [];
  for (let d = dir; d && d !== '/'; d = pasta(d)) {
    l.push(d);
    if (d === app.projeto || l.length > 14) break;
  }
  if (app.projeto && !l.includes(app.projeto)) l.push(app.projeto);
  return l;
}
/** Procura o ficheiro a que um texto se refere. Aceita “x.ts:12:3” e “x.php(12)”. */
export async function resolver(texto: string, dir: string, vista = false): Promise<Sitio[]> {
  const m = deSistema(texto.replace(/^file:\/\//, '')).match(/^(.*?)(?::(\d+)(?::(\d+))?|\((\d+)(?:,(\d+))?\))?[:.,]?$/);
  if (!m || !m[1] || m[1].length > 400) return [];
  const t = m[1].replace(/[?#].*$/, ''),
    l = +(m[2] || m[4]) || undefined,
    col = +(m[3] || m[5]) || undefined,
    cima = acima(dir),
    L: string[] = [];
  if (!t || /^[./\\]+$/.test(t)) return [];
  const junta = (b: string, x: string) => {
    const p = junto(b, x);
    L.push(p);
    if (!CONHECIDA.test(x) || /\.(component|service|module|store|config|spec|test)$/.test(x)) for (const e of EXT) L.push(p + e);
    const n = base(p);
    if (!n.startsWith('_')) L.push(junto(pasta(p), '_' + n + (/\.s[ac]ss$/.test(n) ? '' : '.scss')));
  };
  if (vista && /^[\w-]+(\.[\w-]+)*$/.test(t)) {
    for (const d of cima) for (const e of ['.blade.php', '.php']) L.push(junto(d, 'resources/views/' + t.replace(/\./g, '/') + e));
    if (!t.includes('/') && !CONHECIDA.test(t)) return pede(L, []);
  }
  if (t.startsWith('~/')) {
    L.push(app.casa + t.slice(1));
    for (const d of cima) junta(d, t.slice(2));
  } else if (t.startsWith('@/')) for (const d of cima) for (const s of ['src/', 'resources/js/', '']) junta(d, s + t.slice(2));
  else if (t.startsWith('/')) {
    junta('/', t.slice(1));
    for (const d of cima) for (const s of ['', 'public/', 'webroot/', 'src/', 'static/']) junta(d, s + t.slice(1));
  } else {
    const x = t.replace(/^~/, '');
    junta(dir, x);
    if (!x.startsWith('.'))
      for (const d of cima) for (const s of ['', 'src/', 'public/', 'resources/', 'webroot/', 'node_modules/']) junta(d, s + x);
  }
  const suf = t.replace(/^(\.{0,2}\/|~|@\/)+/, '');
  return pede(L, CONHECIDA.test(suf) ? [suf] : []);
  async function pede(L: string[], S: string[]) {
    const r: string[] = await api('/api/fs/existe', { L: [...new Set(L)], Raiz: app.projeto, Sufixos: S }).catch(() => []);
    return r.map(c => ({ c, l, col }));
  }
}

// ---------- andar para trás e para a frente ----------
type Ponto = { c: string; p: number };
let atras: Ponto[] = [],
  frente: Ponto[] = [];
const aqui = (): Ponto | null => {
  const a = editorAtivo();
  return a ? { c: a.caminho, p: a.view.state.selection.main.head } : null;
};
async function volta(de: Ponto[], para: Ponto[]) {
  const x = de.pop(),
    h = aqui();
  if (!x) return;
  if (h) para.push(h);
  const a: any = await abrir(x.c);
  if (!a?.view) return;
  const p = Math.min(x.p, a.view.state.doc.length);
  a.view.dispatch({ selection: { anchor: p }, effects: EditorView.scrollIntoView(p, { y: 'center' }) });
  a.view.focus();
}
export const voltar = () => volta(atras, frente),
  avancar = () => volta(frente, atras);
export async function saltar(s: Sitio, palavra = '') {
  const h = aqui();
  if (h) {
    atras.push(h);
    if (atras.length > 60) atras.shift();
    frente = [];
  }
  const a: any = await abrir(s.c, { linha: s.l, coluna: s.col ? s.col - 1 : undefined });
  if (!a?.view) return;
  if (palavra && s.l) {
    const v: EditorView = a.view,
      l = v.state.doc.line(Math.min(s.l, v.state.doc.lines)),
      i = l.text.search(new RegExp('(?<![\\w$-])' + escapa(palavra) + '(?![\\w$-])'));
    if (i >= 0) v.dispatch({ selection: { anchor: l.from + i } });
  }
  a.view.focus();
}
const escapa = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function irOuEscolher(l: Sitio[], palavra = '', textos: string[] = []) {
  // Classe e construtor, ou várias assinaturas da mesma função: vale a primeira.
  if (l.length === 1 || (!textos.length && l.every(x => x.c === l[0].c)))
    return void saltar(
      l.reduce((a, b) => ((b.l || 0) < (a.l || 0) ? b : a)),
      palavra,
    );
  escolher(
    'Há várias possibilidades',
    l.slice(0, 60).map((s, i) => ({
      t: textos[i] || base(s.c),
      s: app.rel(s.c) + (s.l ? ':' + s.l : ''),
      fich: base(s.c),
      f: () => {
        saltar(s, palavra);
      },
    })),
  );
}
/** Abre um caminho escrito num texto qualquer (terminal, conversa do Claude). */
export async function abrirCaminho(t: string, dir = app.projeto) {
  const r = await resolver(t, dir);
  if (r.length) irOuEscolher(r);
  return r.length > 0;
}

// ---------- definições ----------
const url2c = (u: string) => (u.startsWith('file://') ? decodeURIComponent(u.slice(7)) : '');
async function porServidor(v: EditorView, p: number): Promise<{ l: Sitio[]; propria: boolean } | null> {
  const s = LSPPlugin.get(v);
  if (!s || s.client.serverCapabilities?.definitionProvider === false) return null;
  await s.client.initializing;
  s.client.sync();
  const o = s.toPosition(p);
  const r: any = await s.client.request('textDocument/definition', { textDocument: { uri: s.uri }, position: o }).catch(() => null);
  let propria = false;
  const vis = new Set<string>(),
    l: Sitio[] = [];
  for (const x of Array.isArray(r) ? r : r ? [r] : []) {
    const u = x.uri || x.targetUri,
      g = x.targetSelectionRange || x.range,
      c = url2c(u);
    if (!c) continue;
    if (
      u === s.uri &&
      g.start.line === o.line &&
      g.start.character <= o.character &&
      (g.end.line > o.line || g.end.character >= o.character)
    ) {
      propria = true;
      continue;
    }
    const k = c + ':' + g.start.line;
    if (vis.has(k)) continue;
    vis.add(k);
    l.push({ c, l: g.start.line + 1, col: g.start.character + 1 });
  }
  return { l, propria };
}
const MOD = '(?:(?:public|private|protected|static|async|readonly|abstract|override|final|get|set|export|default)\\s+)*';
/** Sem servidor de linguagem (HTML, Blade, Go, shell…): procura a declaração pelo nome. */
async function porTexto(w: string, caminho: string): Promise<{ l: Sitio[]; t: string[] }> {
  const W = escapa(w),
    html = /\.(html|vue|blade\.php|ctp)$/.test(caminho);
  if (/\.html$/.test(caminho)) {
    // template de Angular: a classe está no .ts com o mesmo nome
    const c = caminho.replace(/\.html$/, '.ts'),
      f = await api('/api/fs/ler' + qs({ c })).catch(() => null);
    if (f?.texto) {
      const i = f.texto
        .split('\n')
        .findIndex(
          (x: string) =>
            new RegExp(`^\\s*(?:@\\w+\\([^)]*\\)\\s*)*${MOD}${W}\\s*[?!]?\\s*[:=(;<]`).test(x) ||
            new RegExp(`constructor\\(.*\\b(?:public|protected)\\s+(?:readonly\\s+)?${W}\\b`).test(x),
        );
      if (i >= 0) return { l: [{ c, l: i + 1 }], t: [] };
    }
  }
  const pas = w
    .split('-')
    .map(x => x[0]?.toUpperCase() + x.slice(1))
    .join('');
  const re = [
    `\\b(?:function\\*?|class|interface|trait|enum|type|const|let|var|def|func|fn|struct|mixin)\\s+&?${W}\\b`,
    `^\\s*${MOD}${W}\\s*\\([^;]*\\)\\s*(?::[^;{]+)?\\{\\s*$`,
    `^\\s*\\$?${W}\\s*(?:=|:)\\s*(?:async\\s*)?(?:function\\b|\\([^)]*\\)\\s*=>)`,
    `^\\s*(?:function\\s+)?${W}\\s*\\(\\)\\s*\\{`,
    `^func\\s+\\([^)]*\\)\\s*${W}\\b`,
    ...(html ? [`selector:\\s*['"][^'"]*\\b${W}\\b`, `^\\s*name:\\s*['"]${W}['"]`] : []),
    ...(/\.(s?css|less|html)$/.test(caminho) ? [`^\\s*(?:\\$|--|@mixin\\s+)${escapa(w.replace(/^(\$|--)/, ''))}\\b\\s*[:({]`] : []),
  ].join('|');
  const r = await api('/api/fs/procurar' + qs({ c: app.projeto, q: re, regex: 1, maiusculas: 1 })).catch(() => ({ res: [] }));
  const vistas = new Set<string>();
  let res = r.res
    .filter((o: any) => {
      const k = o.f + ':' + o.l;
      return !vistas.has(k) && vistas.add(k);
    })
    .map((o: any) => ({ c: junto(app.projeto, o.f), l: o.l, t: o.t.trim().slice(0, 90) }))
    .filter((o: any) => !/\.(md|txt|lock|min\.js|map)$/.test(o.c));
  if (html && !res.length)
    res = (await api('/api/fs/existe', { L: [], Raiz: app.projeto, Sufixos: [pas + '.vue', w + '.vue'] }).catch(() => [])).map(
      (c: string) => ({ c, t: '' }),
    );
  // Primeiro o mesmo ficheiro, depois os mais próximos.
  const perto = (c: string) => {
    if (c === caminho) return 999;
    const a = c.split('/'),
      b = caminho.split('/');
    let i = 0;
    while (a[i] === b[i]) i++;
    return i;
  };
  res.sort((a: any, b: any) => perto(b.c) - perto(a.c));
  const mesmo = res.filter((x: any) => x.c === caminho);
  if (mesmo.length === 1) res = mesmo;
  return { l: res.map(({ c, l }: any) => ({ c, l })), t: res.map((x: any) => x.t) };
}

// ---------- o que está por baixo do rato ----------
interface Alvo {
  de: number;
  ate: number;
  ir: () => void;
}
const SEP = /[\s'"`()<>[\]{},;|=*]/;
function pedaco(t: string, i: number, sep: RegExp) {
  let a = i,
    b = i;
  while (a > 0 && !sep.test(t[a - 1])) a--;
  while (b < t.length && !sep.test(t[b])) b++;
  return [a, b];
}
async function alvo(v: EditorView, p: number, caminho: string, clique: boolean): Promise<Alvo | null> {
  const l = v.state.doc.lineAt(p),
    i = p - l.from,
    no = syntaxTree(v.state).resolveInner(p, 1),
    no2 = syntaxTree(v.state).resolveInner(p, -1);
  for (const m of l.text.matchAll(/https?:\/\/[^\s'"`<>)\]]+/g))
    if (m.index! <= i && i <= m.index! + m[0].length)
      return { de: l.from + m.index!, ate: l.from + m.index! + m[0].length, ir: () => abrirLigacao(m[0]) };
  const txt = (n: any) => /string|comment|attributevalue|url|text$/i.test(n.name),
    emTexto = txt(no) || txt(no2) || /\.(md|txt|log|env|ya?ml|conf)$/.test(caminho),
    coment = /comment/i.test(no.name);
  let [a, b] = pedaco(l.text, i, SEP);
  const t = l.text.slice(a, b);
  if (
    t.length > 1 &&
    ((t.includes('/') && emTexto) ||
      CONHECIDA.test(t.replace(/:\d+(:\d+)?$/, '')) ||
      (emTexto && /\.(php|s?css|sass|less)$/.test(caminho) && /^[\w.-]+$/.test(t)))
  ) {
    const r = await resolver(t, pasta(caminho), /\.php$/.test(caminho));
    const s = r.filter(x => x.c !== caminho || x.l);
    if (s.length) return { de: l.from + a, ate: l.from + b, ir: () => irOuEscolher(s) };
  }
  const css = /\.(html|vue|s?css|less|blade\.php)$/.test(caminho);
  [a, b] = pedaco(l.text, i, css ? /[^\w$-]/ : /[^\w$\u00c0-\u024f]/);
  const w = l.text.slice(a, b).replace(/^-+(?!-)|-+$/g, '');
  if (!w || /^\d/.test(w) || coment) return null;
  const de = l.from + a,
    ate = l.from + b,
    r = await porServidor(v, p);
  if (r?.l.length) return { de, ate, ir: () => irOuEscolher(r.l, w) };
  if (r?.propria)
    return {
      de,
      ate,
      ir: () => {
        v.dispatch({ selection: { anchor: p } });
        findReferences(v);
      },
    };
  // As palavras da própria linguagem têm um nó com o mesmo nome (“return”, “import”).
  if (no.name === w || /keyword/i.test(no.name) || (r && emTexto)) return null;
  if (!clique) return r ? null : { de, ate, ir: () => {} };
  const nome = w.replace(/^\$/, ''),
    x = await porTexto(css ? w : nome, caminho);
  return x.l.length ? { de, ate, ir: () => irOuEscolher(x.l, nome, x.t) } : null;
}

const marca = StateEffect.define<[number, number] | null>(),
  risco = Decoration.mark({ class: 'cm-ir' });
const campo = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(d, tr) {
    d = d.map(tr.changes);
    for (const e of tr.effects) if (e.is(marca)) d = e.value ? Decoration.set(risco.range(...e.value)) : Decoration.none;
    return d;
  },
  provide: f => EditorView.decorations.from(f),
});
async function irDaqui(v: EditorView, p: number, caminho: string) {
  let x: Alvo | null = null;
  const t = setTimeout(() => aviso('A procurar a definição…'), 1500);
  try {
    x = await alvo(v, p, caminho, true);
  } finally {
    clearTimeout(t);
  }
  if (x) x.ir();
  else aviso('Definição não encontrada.');
}
export function navegacao(caminho: () => string): Extension {
  const rato = ViewPlugin.fromClass(
    class {
      x = 0;
      y = 0;
      dentro = false;
      t: any;
      n = 0;
      atual: [number, number] | null = null;
      constructor(public v: EditorView) {
        addEventListener('keydown', this.tecla);
        addEventListener('keyup', this.tecla);
        addEventListener('blur', this.limpa);
      }
      destroy() {
        clearTimeout(this.t);
        this.n++;
        removeEventListener('keydown', this.tecla);
        removeEventListener('keyup', this.tecla);
        removeEventListener('blur', this.limpa);
      }
      tecla = (e: KeyboardEvent) => {
        if (e.key !== 'Control') return;
        if (e.type === 'keyup') this.limpa();
        else if (this.dentro && !e.repeat) this.ver();
      };
      limpa = () => {
        clearTimeout(this.t);
        this.n++;
        if (this.atual) {
          this.atual = null;
          this.v.dispatch({ effects: marca.of(null) });
        }
      };
      ver() {
        const p = this.v.posAtCoords({ x: this.x, y: this.y });
        if (p == null) return this.limpa();
        if (this.atual && p >= this.atual[0] && p <= this.atual[1]) return;
        this.limpa();
        const n = this.n;
        this.t = setTimeout(async () => {
          const doc = this.v.state.doc,
            a = await alvo(this.v, p, caminho(), false).catch(() => null);
          if (n !== this.n || !a || doc !== this.v.state.doc) return;
          this.atual = [a.de, a.ate];
          this.v.dispatch({ effects: marca.of(this.atual) });
        }, 40);
      }
    },
    {
      eventObservers: {
        mousemove(e) {
          this.x = e.clientX;
          this.y = e.clientY;
          this.dentro = true;
          if (e.ctrlKey && !e.buttons) this.ver();
          else if (this.atual) this.limpa();
        },
        mouseleave() {
          this.dentro = false;
          this.limpa();
        },
      },
    },
  );
  return [
    campo,
    rato,
    EditorView.clickAddsSelectionRange.of(e => e.altKey),
    Prec.highest(
      EditorView.domEventHandlers({
        mousedown(e, v) {
          if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.button) return false;
          const p = v.posAtCoords({ x: e.clientX, y: e.clientY });
          if (p == null) return false;
          e.preventDefault();
          v.dispatch({ effects: marca.of(null) });
          irDaqui(v, p, caminho());
          return true;
        },
      }),
    ),
    Prec.high(
      keymap.of([
        {
          key: 'F12',
          run: v => {
            irDaqui(v, v.state.selection.main.head, caminho());
            return true;
          },
        },
        {
          key: 'Alt-ArrowLeft',
          run: () => {
            voltar();
            return true;
          },
        },
        {
          key: 'Alt-ArrowRight',
          run: () => {
            avancar();
            return true;
          },
        },
      ]),
    ),
  ];
}
