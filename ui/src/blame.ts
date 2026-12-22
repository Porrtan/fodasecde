// Quem escreveu cada linha: texto ao fim da linha atual, cartão com o commit e resumo por cima das classes.
import { EditorView, Decoration, WidgetType, type DecorationSet } from '@codemirror/view';
import { StateEffect, StateField, type EditorState, type Extension, type Range, type Transaction } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { app, aviso, base, btIcone, correr, h, icone, junto, pasta } from './util';
import { abrirDif, type AbaEditor } from './editor';
import { abrirGrafico } from './gitgrafico';
import { copiar } from './grupos';
import { comClaude } from './claude';
import { repo } from './git';

interface Com {
  h: string;
  n: string;
  e: string;
  t: number;
  s: string;
  ant: string;
  antF: string;
  f: string;
}
interface Lin {
  c: Com;
  o: number;
}
interface Info {
  l: (Lin | null)[];
  eu: string;
  raiz: string;
  lente: boolean;
}
const NADA = /^0+$/,
  S = { ano: 365.25 * 864e5, mes: 30.44 * 864e5, dia: 864e5, h: 36e5, min: 6e4 };
export function haTempo(ms: number) {
  const d = Date.now() - ms,
    x = (n: number, a: string, b: string) => `há ${n} ${n === 1 ? a : b}`;
  if (d < S.min) return 'agora mesmo';
  if (d < S.h) return x(Math.floor(d / S.min), 'minuto', 'minutos');
  if (d < S.dia) return x(Math.floor(d / S.h), 'hora', 'horas');
  if (d < S.mes) return x(Math.floor(d / S.dia), 'dia', 'dias');
  return d < 2 * S.ano ? x(Math.max(1, Math.floor(d / S.mes)), 'mês', 'meses') : x(Math.floor(d / S.ano), 'ano', 'anos');
}
const eu = (i: Info, c: Com) => NADA.test(c.h) || (!!i.eu && c.e.toLowerCase() === i.eu),
  nome = (i: Info, c: Com) => (eu(i, c) ? 'Tu' : c.n);

function ler(t: string): (Lin | null)[] {
  const m = new Map<string, Com>(),
    l: (Lin | null)[] = [];
  let c: Com | null = null,
    o = 0,
    f = 0;
  for (const x of t.split('\n')) {
    if (x[0] === '\t') {
      if (c) l[f - 1] = { c, o };
      c = null;
      continue;
    }
    const g = !c && /^([0-9a-f]{40,64}) (\d+) (\d+)/.exec(x);
    if (g) {
      c = m.get(g[1]) || { h: g[1], n: '', e: '', t: 0, s: '', ant: '', antF: '', f: '' };
      m.set(g[1], c);
      o = +g[2];
      f = +g[3];
      continue;
    }
    if (!c) continue;
    const i = x.indexOf(' '),
      k = x.slice(0, i),
      v = x.slice(i + 1);
    if (k === 'author') c.n = v;
    else if (k === 'author-mail') c.e = v.slice(1, -1);
    else if (k === 'author-time') c.t = +v * 1000;
    else if (k === 'summary') c.s = v;
    else if (k === 'filename') c.f = v;
    else if (k === 'previous') {
      const j = v.indexOf(' ');
      c.ant = v.slice(0, j);
      c.antF = v.slice(j + 1);
    }
  }
  return l;
}

const poe = StateEffect.define<Info | null>();
/** Mantém cada linha com o seu commit enquanto o texto muda; as linhas tocadas ficam sem dono. */
function mapear(l: (Lin | null)[], tr: Transaction) {
  const r = l.slice(),
    a = tr.startState.doc,
    b = tr.state.doc,
    m: [number, number, number, number, boolean, boolean][] = [];
  tr.changes.iterChanges((fA, tA, fB, tB, ins) => {
    const x = a.lineAt(fA),
      y = a.lineAt(tA),
      t = ins.toString();
    m.push([
      x.number,
      y.number,
      b.lineAt(fB).number,
      b.lineAt(tB).number,
      fA === tA && fA === x.to && t[0] === '\n',
      fA === tA && fA === x.from && t.endsWith('\n'),
    ]);
  });
  for (const [a1, a2, b1, b2, fim, ini] of m.reverse()) {
    const n: (Lin | null)[] = Array(b2 - b1 + 1).fill(null);
    if (fim && l[a1 - 1]) n[0] = l[a1 - 1];
    if (ini) n[n.length - 1] = l[a1 - 1];
    r.splice(a1 - 1, a2 - a1 + 1, ...n);
  }
  return r;
}
const campo = StateField.define<Info | null>({
  create: () => null,
  update(v, tr) {
    if (v && tr.docChanged) v = { ...v, l: mapear(v.l, tr) };
    for (const e of tr.effects) if (e.is(poe)) v = e.value;
    return v;
  },
});

class Texto extends WidgetType {
  constructor(
    public t: string,
    public l: Lin | null,
  ) {
    super();
  }
  eq(o: Texto) {
    return o.t === this.t && o.l?.c.h === this.l?.c.h && o.l?.o === this.l?.o;
  }
  toDOM(v: EditorView) {
    const e: HTMLElement = h('span.bl-t', this.t);
    if (!this.l || NADA.test(this.l.c.h)) return e;
    e.classList.add('tem');
    let t: any;
    e.addEventListener('mouseenter', () => {
      t = setTimeout(() => cartao(v, this.l!, e), 280);
    });
    e.addEventListener('mouseleave', () => {
      clearTimeout(t);
      fechaJa();
    });
    e.addEventListener('mousedown', x => {
      x.preventDefault();
      x.stopPropagation();
      clearTimeout(t);
      cartao(v, this.l!, e);
    });
    return e;
  }
  ignoreEvent() {
    return true;
  }
}
const linhaAtual = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  provide: f => EditorView.decorations.from(f),
  update(d, tr) {
    if (!tr.docChanged && !tr.selection && !tr.effects.some(e => e.is(poe))) return d;
    const i = tr.state.field(campo);
    if (!i || app.def.blame === false) return Decoration.none;
    const l = tr.state.doc.lineAt(tr.state.selection.main.head),
      x = i.l[l.number - 1];
    if (!l.text.trim()) return Decoration.none;
    const t = !x
      ? 'Tu, ainda por guardar'
      : NADA.test(x.c.h)
        ? 'Tu, ainda sem commit'
        : `${nome(i, x.c)}, ${haTempo(x.c.t)} • ${x.c.s.length > 72 ? x.c.s.slice(0, 70) + '…' : x.c.s}`;
    return Decoration.set(Decoration.widget({ widget: new Texto(t, x || null), side: 3 }).range(l.to));
  },
});

// ---------- resumo por cima do ficheiro e das classes ----------
class Lente extends WidgetType {
  constructor(
    public t: string,
    public rec: string,
    public f: () => void,
  ) {
    super();
  }
  eq(o: Lente) {
    return o.t === this.t && o.rec === this.rec;
  }
  toDOM() {
    return h(
      'div.bl-l',
      { style: { 'padding-left': this.rec } },
      h(
        'button',
        {
          title: 'Ver o histórico deste ficheiro',
          tabindex: -1,
          onmousedown: (e: Event) => {
            e.preventDefault();
            e.stopPropagation();
            this.f();
          },
        },
        this.t,
      ),
    );
  }
  ignoreEvent() {
    return true;
  }
  get estimatedHeight() {
    return 20;
  }
}
function resumo(i: Info, a: number, b: number) {
  const q = new Map<string, number>();
  let rec: Com | null = null;
  for (let k = a - 1; k < b && k < i.l.length; k++) {
    const x = i.l[k];
    if (!x) continue;
    const n = nome(i, x.c);
    q.set(n, (q.get(n) || 0) + 1);
    if (!rec || NADA.test(x.c.h) || (x.c.t > rec.t && !NADA.test(rec.h))) rec = x.c;
  }
  if (!rec) return '';
  const l = [...q].sort((x, y) => y[1] - x[1]);
  return `${nome(i, rec)}, ${NADA.test(rec.h) ? 'por guardar em commit' : haTempo(rec.t)}  |  ${l.length === 1 ? '1 autor' : l.length + ' autores'} (${l[0][0]}${l.length === 2 ? ' e ' + (l[1][0] === 'Tu' ? 'tu' : l[1][0]) : l.length > 2 ? ' e outros' : ''})`;
}
const CLASSE = /^(ClassDeclaration|InterfaceDeclaration|TraitDeclaration|EnumDeclaration|ClassDefinition)$/;
function lentes(s: EditorState): DecorationSet {
  const i = s.field(campo);
  if (!i || !i.lente || app.def.lentes === false || app.def.blame === false) return Decoration.none;
  const r: Range<Decoration>[] = [],
    d = s.doc,
    vis = new Set<number>();
  const junta = (a: number, b: number) => {
    if (vis.has(a) || vis.size > 40) return;
    vis.add(a);
    const t = resumo(i, a, b),
      l = d.line(a);
    if (t)
      r.push(
        Decoration.widget({
          widget: new Lente(t, `calc(6px + ${l.text.match(/^\s*/)![0].replace(/\t/g, '    ').length}ch)`, () => historico(i)),
          block: true,
          side: -1,
        }).range(l.from),
      );
  };
  junta(1, d.lines);
  syntaxTree(s).iterate({
    enter: n => {
      if (CLASSE.test(n.name)) {
        const a = d.lineAt(n.node.parent?.name === 'ExportDeclaration' ? n.node.parent.from : n.from).number,
          b = d.lineAt(n.to).number;
        if (a > 1 && b > a) junta(a, b);
        return false;
      }
      if (/^(FunctionDeclaration|MethodDeclaration|VariableDeclaration|ExpressionStatement|ImportDeclaration|IfStatement)$/.test(n.name))
        return false;
    },
  });
  return Decoration.set(r, true);
}
const campoLentes = StateField.define<DecorationSet>({
  create: lentes,
  provide: f => EditorView.decorations.from(f),
  update(d, tr) {
    return tr.effects.some(e => e.is(poe)) || (!tr.docChanged && syntaxTree(tr.startState) !== syntaxTree(tr.state))
      ? lentes(tr.state)
      : d.map(tr.changes);
  },
});
const ficheiroDe = (i: Info) => i.l.find(x => x && x.c.f)?.c.f || '';
function historico(i: Info, f = ficheiroDe(i)) {
  if (i.raiz !== repo) return aviso('Este ficheiro pertence a outro repositório. Escolha-o primeiro no painel do Git.');
  abrirGrafico(f);
}

// ---------- cartão ----------
let cart: HTMLElement | null = null,
  tf: any,
  vez = 0;
const fechaJa = () => {
  clearTimeout(tf);
  tf = setTimeout(fecha, 220);
};
function fecha() {
  clearTimeout(tf);
  vez++;
  cart?.remove();
  cart = null;
}
addEventListener(
  'pointerdown',
  e => {
    if (cart && !cart.contains(e.target as Node)) fecha();
  },
  true,
);
addEventListener(
  'keydown',
  e => {
    if (cart && e.key === 'Escape') {
      e.stopPropagation();
      fecha();
    }
  },
  true,
);
addEventListener('blur', () => fecha());
/** Endereço do commit na web, sem credenciais que possam estar no remoto. */
export function urlCommit(remoto: string, hs: string) {
  let m = remoto.trim().match(/^(https?):\/\/(?:[^@/]*@)?([^/]+)\/(.+?)(?:\.git)?\/?$/),
    b = m ? `${m[1]}://${m[2]}/${m[3]}` : '';
  if (
    !m &&
    (m = remoto.trim().match(/^(ssh:\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+(?=\/))?[:/](.+?)(?:\.git)?\/?$/)) &&
    !/^[./~]/.test(remoto) &&
    remoto.includes('@')
  )
    b = `https://${m[2]}/${m[3]}`;
  if (!b) return null;
  const s = b.split('/')[2];
  return {
    url: b + (/github|gitea|codeberg/.test(s) ? '/commit/' : /bitbucket/.test(s) ? '/commits/' : '/-/commit/') + hs,
    onde: /github/.test(s) ? 'GitHub' : /bitbucket/.test(s) ? 'Bitbucket' : /gitlab/.test(s) ? 'GitLab' : s,
  };
}
const COR = ['azul', 'verde', 'roxo', 'amar', 'ciano', 'ac'];
export async function cartao(v: EditorView, x: Lin, perto: HTMLElement | null) {
  clearTimeout(tf);
  if (cart?.dataset.h === x.c.h + x.o) return;
  fecha();
  const i = v.state.field(campo, false),
    c = x.c;
  if (!i) return;
  const eu2 = ++vez;
  const G = (...a: string[]) =>
    correr('git', a, i.raiz)
      .then(r => (r.cod ? '' : r.out))
      .catch(() => '');
  const [msg, dif, rem] = await Promise.all([
    G('show', '-s', '--format=%B', c.h),
    G('show', '--format=', '--no-ext-diff', '-U0', '-M', '--first-parent', '-m', c.h, '--', ...new Set([c.f, c.antF].filter(Boolean))),
    G('config', '--get-regexp', '^remote\\..*\\.url$'),
  ]);
  if (eu2 !== vez) return;
  const r = rem.split('\n').find(l => l.startsWith('remote.origin.')) || rem.split('\n')[0] || '',
    web = urlCommit(r.slice(r.indexOf(' ') + 1), c.h),
    ini = c.n
      .split(/[\s._-]+/)
      .filter(Boolean)
      .map(p => p[0])
      .slice(0, 2)
      .join('')
      .toUpperCase(),
    cor = COR[[...c.n].reduce((a, q) => a + q.charCodeAt(0), 0) % COR.length];
  const acao = (ic: string, t: string, f: () => void, rot = '') =>
    h(
      'button' + (rot ? '.bt.mini' : '.bi'),
      {
        title: t,
        'aria-label': t,
        onclick: () => {
          fecha();
          f();
        },
      },
      icone(ic, 14),
      rot,
    );
  cart = h(
    'div.bl-c',
    {
      role: 'dialog',
      'aria-label': 'Commit desta linha',
      'data-h': c.h + x.o,
      onmouseenter: () => clearTimeout(tf),
      onmouseleave: fechaJa,
    },
    h(
      'header',
      h('span.bl-a', { style: { background: `var(--${cor})` } }, ini),
      h(
        'div',
        h('b', nome(i, c)),
        h(
          'span.mudo',
          `${haTempo(c.t)} (${new Date(c.t).toLocaleString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`,
        ),
      ),
    ),
    h('p.bl-m', msg.trim() || c.s),
    linhasDif(dif, x.o),
    h(
      'footer',
      h(
        'button.hash',
        {
          title: 'Copiar o hash',
          onclick: () => {
            copiar(c.h);
            aviso('Hash copiado.');
          },
        },
        c.h.slice(0, 7),
        icone('copy', 12),
      ),
      acao('git-compare', 'Ver o que este commit mudou no ficheiro', () => verDif(i, c)),
      acao('history', 'Histórico do ficheiro', () => historico(i)),
      web
        ? acao('globe', `Abrir no ${web.onde}`, () => {
            import('./terminal').then(m => m.abrirLigacao(web.url));
          })
        : null,
      h('span.esp'),
      acao(
        'sparkles',
        'Pôr a pergunta no Claude, sem a enviar',
        () =>
          comClaude(
            `Explica o commit ${c.h.slice(0, 8)} e porque mudou esta linha de ${c.f}:\n${v.state.doc.line(Math.min(v.state.doc.lines, i.l.indexOf(x) + 1 || 1)).text.trim()}`,
          ),
        'Explicar',
      ),
    ),
  );
  document.body.append(cart!);
  const q =
      (perto?.isConnected ? perto.getBoundingClientRect() : null) ||
      v.coordsAtPos(v.state.selection.main.head) ||
      v.dom.getBoundingClientRect(),
    k = cart!.getBoundingClientRect(),
    y = q.top - k.height - 6;
  cart!.style.left = Math.max(8, Math.min(q.left, innerWidth - k.width - 8)) + 'px';
  cart!.style.top = Math.max(8, y > 40 ? y : Math.min(q.bottom + 6, innerHeight - k.height - 8)) + 'px';
}
/** Do commit inteiro, só o bloco que tocou nesta linha. */
function linhasDif(t: string, o: number) {
  let n = 0,
    bom = false,
    menos: string[] = [],
    mais: [number, string][] = [];
  for (const l of t.split('\n')) {
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m) {
      if (bom) break;
      n = +m[1];
      bom = o >= n && o < n + +(m[2] ?? 1);
      continue;
    }
    if (!bom) continue;
    if (l[0] === '-') menos.push(l.slice(1));
    else if (l[0] === '+') mais.push([n++, l.slice(1)]);
    else if (l.startsWith('diff ')) break;
  }
  if (!mais.length) return null;
  const k = mais.findIndex(m => m[0] === o),
    a = Math.max(0, k - 2),
    perto = mais.slice(a, a + 5),
    rec = Math.min(...[...menos.slice(0, 3), ...perto.map(m => m[1])].filter(x => x.trim()).map(x => x.search(/\S/)), 99),
    L = (s: string, c: string, x: string) => h('div.' + c, `${s} ${x.slice(rec).slice(0, 160)}`);
  const antes = menos.length <= mais.length ? menos.slice(a, a + 5) : menos.slice(0, 5);
  return h(
    'div.bl-d',
    antes.map(x => L('−', 'sai', x)),
    perto.map(m => L('+', m[0] === o ? 'entra.esta' : 'entra', m[1])),
  );
}
async function verDif(i: Info, c: Com) {
  const G = (r: string) => correr('git', ['show', r], i.raiz).then(r => (r.cod ? '' : r.out.replace(/\r\n/g, '\n'))),
    [a, b] = await Promise.all([c.ant ? G(`${c.ant}:${c.antF}`) : '', G(`${c.h}:${c.f}`)]);
  abrirDif(`${base(c.f)} (${c.h.slice(0, 7)})`, `difc:${c.h}:${c.f}`, a, b, base(c.f), junto(i.raiz, c.f));
}
/** Para o teclado: abre o cartão da linha do cursor. */
export function blameDaLinha(v: EditorView) {
  const i = v.state.field(campo, false),
    x = i?.l[v.state.doc.lineAt(v.state.selection.main.head).number - 1];
  if (!i) return aviso('Este ficheiro não está no git, ou o blame está desligado.');
  if (!x || NADA.test(x.c.h)) return aviso('Esta linha ainda não está em nenhum commit.');
  cartao(v, x, v.dom.querySelector('.bl-t'));
}

// ---------- leitura ----------
const vistos = new WeakMap<AbaEditor, { velho: boolean; aLer: boolean }>();
export const extBlame = (): Extension => [campo, linhaAtual, campoLentes];
export async function pedirBlame(a: AbaEditor, novo = true) {
  let e = vistos.get(a);
  if (!e) vistos.set(a, (e = { velho: true, aLer: false }));
  if (novo) e.velho = true;
  if (!e.velho || e.aLer || !a.el.offsetParent || app.def.blame === false || a.view.state.doc.lines > 20000) return;
  e.aLer = true;
  e.velho = false;
  const doc = a.view.state.doc;
  try {
    const d = pasta(a.caminho),
      [t, m, r] = await Promise.all([
        correr('git', ['rev-parse', '--show-toplevel'], d),
        correr('git', ['config', 'user.email'], d),
        correr(
          'git',
          ['blame', '-w', '--porcelain', ...(a.suja && doc.length ? ['--contents', '-'] : []), '--', base(a.caminho)],
          d,
          a.suja ? doc.toString() : '',
        ),
      ]);
    if (!a.view.dom.isConnected) return;
    if (a.view.state.doc !== doc) {
      e.velho = true;
      return;
    }
    a.view.dispatch({
      effects: poe.of(t.cod || r.cod ? null : { l: ler(r.out), eu: m.out.trim().toLowerCase(), raiz: t.out.trim(), lente: true }),
    });
  } catch {
    /* sem git */
  } finally {
    e.aLer = false;
    if (e.velho) setTimeout(() => pedirBlame(a, false), 1500);
  }
}
