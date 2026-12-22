import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { Compartment, type Extension } from '@codemirror/state';
import { tags as T, tagHighlighter, type Highlighter, type Tag } from '@lezer/highlight';
import { api, app, emitir, urlExt } from './util';

export interface Regra {
  scope?: string | string[];
  settings: { foreground?: string; background?: string; fontStyle?: string };
}
export interface Tema {
  tipo: 'dark' | 'light';
  colors: Record<string, string>;
  regras: Regra[];
}
export interface RefTema {
  id: string;
  nome: string;
  ext: string;
  extNome: string;
  ui: string;
  caminho: string;
}

/** JSON com comentários e vírgulas finais, como o VS Code aceita. */
export function jsonc(s: string) {
  try {
    return JSON.parse(s);
  } catch {}
  return JSON.parse(
    s
      .replace(/^\uFEFF/, '')
      .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, q) => q || '')
      .replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (_, q, f) => q || f),
  );
}
function plist(n: Element): any {
  switch (n.tagName) {
    case 'dict': {
      const o: any = {};
      const c = [...n.children];
      for (let i = 0; i + 1 < c.length; i += 2) o[c[i].textContent!] = plist(c[i + 1]);
      return o;
    }
    case 'array':
      return [...n.children].map(plist);
    default:
      return n.textContent;
  }
}
const normal = (p: string) =>
  p
    .split('/')
    .reduce<string[]>((a, x) => {
      if (x === '..') a.pop();
      else if (x && x !== '.') a.push(x);
      return a;
    }, [])
    .join('/');
async function ficheiro(p: string) {
  const r = await fetch(urlExt(p));
  if (!r.ok) throw new Error('ficheiro do tema em falta');
  return r.text();
}
async function carregar(p: string): Promise<{ colors: any; tokenColors: Regra[] }> {
  const t = await ficheiro(p);
  if (/\.tmTheme$/i.test(p)) {
    const d = plist(new DOMParser().parseFromString(t, 'text/xml').querySelector('plist > dict')!);
    const regras: Regra[] = d.settings || [],
      g: any = regras.find(r => !r.scope)?.settings || {};
    return {
      colors: {
        'editor.background': g.background,
        'editor.foreground': g.foreground,
        'editor.selectionBackground': g.selection,
        'editor.lineHighlightBackground': g.lineHighlight,
        'editorCursor.foreground': g.caret,
      },
      tokenColors: regras.filter(r => r.scope),
    };
  }
  const j = jsonc(t),
    dir = p.slice(0, p.lastIndexOf('/'));
  let pai = { colors: {}, tokenColors: [] as Regra[] };
  if (j.include) pai = await carregar(normal(dir + '/' + j.include));
  let tc = j.tokenColors;
  if (typeof tc === 'string') tc = (await carregar(normal(dir + '/' + tc))).tokenColors;
  return { colors: { ...pai.colors, ...j.colors }, tokenColors: [...pai.tokenColors, ...(tc || [])] };
}

// ---------- cores ----------
type RGB = [number, number, number, number];
const ler = (c?: string): RGB | null => {
  if (!c || c[0] !== '#') return null;
  let s = c.slice(1);
  if (s.length < 5) s = [...s].map(x => x + x).join('');
  const n = [0, 2, 4, 6].map(i => parseInt(s.slice(i, i + 2) || 'ff', 16));
  return n.some(isNaN) ? null : [n[0], n[1], n[2], n[3] / 255];
};
const hex = (c: number[]) =>
  '#' +
  c
    .slice(0, 3)
    .map(x =>
      Math.round(Math.max(0, Math.min(255, x)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
/** Compõe uma cor (com transparência) sobre um fundo opaco. */
const sobre = (c: string | undefined, f: string) => {
  const a = ler(c),
    b = ler(f)!;
  return a ? hex([0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]))) : '';
};
const mistura = (a: string, b: string, p: number) => {
  const x = ler(a)!,
    y = ler(b)!;
  return hex([0, 1, 2].map(i => x[i] * (1 - p) + y[i] * p));
};
const lum = (c: string) => {
  const [r, g, b] = ler(c)!.map(x => {
    x /= 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contraste = (a: string, b: string) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const satura = (c: string) => {
  const [r, g, b] = ler(c)!;
  const m = Math.max(r, g, b),
    n = Math.min(r, g, b);
  return m ? (m - n) / m : 0;
};
const garante = (c: string, f: string, min: number) => {
  const alvo = lum(f) < 0.4 ? '#ffffff' : '#000000';
  for (let p = 0; p <= 1; p += 0.1) {
    const x = mistura(c, alvo, p);
    if (contraste(x, f) >= min) return x;
  }
  return alvo;
};

function corDe(regras: Regra[], ambitos: string[]): Regra['settings'] | null {
  // Procura do âmbito mais específico para o mais geral; a última regra igual ganha, como no VS Code.
  for (const a of ambitos) {
    let p = a;
    while (p) {
      let achada: Regra['settings'] | null = null;
      for (const r of regras) {
        const s = Array.isArray(r.scope) ? r.scope : (r.scope || '').split(',');
        if (s.some(x => x.trim() === p) && (r.settings?.foreground || r.settings?.fontStyle)) achada = { ...(achada || {}), ...r.settings };
      }
      if (achada?.foreground) return achada;
      p = p.includes('.') ? p.slice(0, p.lastIndexOf('.')) : '';
    }
  }
  return null;
}
const MAPA: [Tag | Tag[], string[]][] = [
  [T.comment, ['comment.line', 'comment']],
  [
    [T.string, T.special(T.string), T.docString],
    ['string.quoted', 'string'],
  ],
  [T.regexp, ['string.regexp', 'string']],
  [T.escape, ['constant.character.escape', 'constant.character', 'string']],
  [T.number, ['constant.numeric']],
  [
    [T.bool, T.null, T.atom],
    ['constant.language', 'constant'],
  ],
  [
    [T.keyword, T.moduleKeyword, T.operatorKeyword],
    ['keyword', 'storage'],
  ],
  [T.controlKeyword, ['keyword.control', 'keyword']],
  [
    [T.definitionKeyword, T.modifier],
    ['storage.type', 'storage', 'keyword'],
  ],
  [[T.operator, T.compareOperator, T.logicOperator, T.arithmeticOperator], ['keyword.operator']],
  [
    [T.function(T.variableName), T.function(T.propertyName)],
    ['entity.name.function', 'support.function'],
  ],
  [T.definition(T.function(T.variableName)), ['entity.name.function']],
  [
    [T.className, T.typeName, T.namespace],
    ['entity.name.type', 'entity.name.class', 'support.class', 'support.type'],
  ],
  [T.tagName, ['entity.name.tag']],
  [T.attributeName, ['entity.other.attribute-name']],
  [T.attributeValue, ['string.quoted', 'string']],
  [T.propertyName, ['variable.other.property', 'support.type.property-name', 'meta.object-literal.key', 'variable']],
  [T.definition(T.propertyName), ['meta.object-literal.key', 'support.type.property-name', 'variable.other.property', 'variable']],
  [T.variableName, ['variable.other.readwrite', 'variable.other', 'variable']],
  [T.constant(T.variableName), ['variable.other.constant', 'constant']],
  [T.self, ['variable.language', 'keyword']],
  [
    [T.meta, T.annotation, T.processingInstruction],
    ['meta.preprocessor', 'entity.name.function.decorator', 'keyword.control'],
  ],
  [T.heading, ['markup.heading', 'entity.name.section']],
  [
    [T.link, T.url],
    ['markup.underline.link', 'string.other.link'],
  ],
  [[T.punctuation, T.bracket, T.separator], ['punctuation']],
  [T.angleBracket, ['punctuation.definition.tag', 'punctuation']],
  [T.inserted, ['markup.inserted']],
  [T.deleted, ['markup.deleted']],
  [T.changed, ['markup.changed']],
  [T.unit, ['keyword.other.unit', 'constant.numeric']],
  [T.color, ['constant.other.color', 'constant']],
  [T.labelName, ['entity.name.label', 'variable']],
];

export const compTema = new Compartment();
export let extTema: Extension = [];
/** Em vez de classes devolve a cor de cada troço, para o minimapa. */
export let realceCor: Highlighter = tagHighlighter([]);
export let atual: { tema: Tema; v: Record<string, string>; termo: any };

export function aplicar(t: Tema) {
  const escuro = t.tipo === 'dark',
    c = t.colors;
  const bg = sobre(c['editor.background'], escuro ? '#000000' : '#ffffff') || (escuro ? '#1e1e1e' : '#ffffff');
  const fg = garante(sobre(c['editor.foreground'] || c['foreground'], bg) || (escuro ? '#d4d4d4' : '#333333'), bg, 7);
  let lado = sobre(c['sideBar.background'], bg) || bg;
  // Muitos temas usam a mesma cor em tudo; uma diferença mínima separa as zonas sem mudar o carácter do tema.
  if (contraste(lado, bg) < 1.03) lado = mistura(bg, fg, escuro ? 0.035 : 0.03);
  const kw = corDe(t.regras, ['keyword', 'storage.type', 'entity.name.tag'])?.foreground;
  const cand = [
    c['activityBar.activeBorder'],
    c['progressBar.background'],
    c['focusBorder'],
    c['button.background'],
    kw,
    c['textLink.foreground'],
    '#5b9dd9',
  ]
    .map(x => sobre(x, bg))
    .filter(x => x && satura(x) > 0.25 && contraste(x, bg) > 2.4);
  const ac = garante(cand[0] || fg, bg, 3.6);
  const v: Record<string, string> = {
    bg,
    fg,
    lado,
    ac,
    'ac-fg': contraste(ac, '#101010') > contraste(ac, '#ffffff') ? '#101010' : '#ffffff',
    'ac-suave': mistura(lado, ac, 0.16),
    sup: mistura(lado, fg, 0.06),
    sup2: mistura(lado, fg, 0.11),
    linha: mistura(lado, fg, 0.1),
    linha2: mistura(lado, fg, 0.2),
    mudo: garante(mistura(fg, lado, 0.38), lado, 4.6),
    leve: garante(mistura(fg, lado, 0.5), lado, 3.4),
    verm: garante(
      sobre(c['gitDecoration.deletedResourceForeground'] || c['errorForeground'] || c['terminal.ansiRed'], bg) || '#e5646e',
      lado,
      4,
    ),
    verde: garante(sobre(c['gitDecoration.untrackedResourceForeground'] || c['terminal.ansiGreen'], bg) || '#7fb77e', lado, 4),
    amar: garante(sobre(c['gitDecoration.modifiedResourceForeground'] || c['terminal.ansiYellow'], bg) || '#d9a94c', lado, 4),
    azul: garante(sobre(c['terminal.ansiBlue'], bg) || '#6aa3d8', lado, 4),
    roxo: garante(sobre(c['terminal.ansiMagenta'], bg) || '#b38bd0', lado, 4),
    ciano: garante(sobre(c['terminal.ansiCyan'], bg) || '#5fb8b8', lado, 4),
  };
  const st = document.documentElement.style;
  for (const k in v) st.setProperty('--' + k, v[k]);
  st.setProperty('color-scheme', t.tipo);
  document.documentElement.style.background = bg;

  const sel = sobre(c['editor.selectionBackground'], bg) || mistura(bg, ac, 0.3);
  const achado = c['editor.findMatchHighlightBackground'] || mistura(bg, v.amar, 0.35);
  const estilos = MAPA.flatMap(([tag, amb]) => {
    const s = corDe(t.regras, amb);
    if (!s?.foreground) return [];
    const f = s.fontStyle || '';
    return [
      { tag, color: s.foreground, fontStyle: /italic/.test(f) ? 'italic' : undefined, fontWeight: /bold/.test(f) ? '600' : undefined },
    ];
  });
  estilos.push(
    { tag: T.emphasis, fontStyle: 'italic' } as any,
    { tag: T.strong, fontWeight: '700' } as any,
    { tag: T.strikethrough, textDecoration: 'line-through' } as any,
    { tag: T.invalid, color: v.verm } as any,
  );
  realceCor = tagHighlighter(
    estilos
      .filter((e: any) => e.color)
      .flatMap((e: any) => (Array.isArray(e.tag) ? e.tag : [e.tag]).map((tag: Tag) => ({ tag, class: e.color.replace(/\s/g, '') }))),
  );
  const par = [1, 2, 3].map(i =>
    garante(sobre(c['editorBracketHighlight.foreground' + i], bg) || [v.amar, v.roxo, v.azul][i - 1], bg, 3.2),
  );
  par.forEach((x, i) => st.setProperty('--par' + i, x));
  extTema = [
    EditorView.theme(
      {
        '&': { color: fg, backgroundColor: bg },
        '.cm-cursor': { borderLeftColor: c['editorCursor.foreground'] || ac, borderLeftWidth: '2px' },
        '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
          backgroundColor: contraste(sel, bg) < 1.12 ? mistura(bg, ac, 0.3) : sel,
        },
        '.cm-activeLine': { backgroundColor: c['editor.lineHighlightBackground'] || mistura(bg, fg, 0.04) },
        '.cm-gutters': { backgroundColor: bg, color: garante(mistura(fg, bg, 0.65), bg, 2.3), border: 'none' },
        '.cm-activeLineGutter': { backgroundColor: 'transparent', color: fg },
        '.cm-searchMatch': { backgroundColor: achado },
        '.cm-searchMatch-selected': { backgroundColor: mistura(bg, ac, 0.5) },
        '.cm-matchingBracket': { backgroundColor: mistura(bg, fg, 0.16), outline: 'none' },
      },
      { dark: escuro },
    ),
    syntaxHighlighting(HighlightStyle.define(estilos as any)),
  ];
  const a = (n: string, d: string) => sobre(c['terminal.ansi' + n], bg) || d;
  const termo = {
    background: lado,
    foreground: fg,
    cursor: ac,
    cursorAccent: lado,
    selectionBackground: mistura(lado, ac, 0.35),
    black: a('Black', escuro ? '#3a3a3a' : '#333333'),
    red: v.verm,
    green: v.verde,
    yellow: v.amar,
    blue: v.azul,
    magenta: v.roxo,
    cyan: v.ciano,
    white: a('White', escuro ? '#d0d0d0' : '#555555'),
    brightBlack: v.leve,
    brightRed: a('BrightRed', v.verm),
    brightGreen: a('BrightGreen', v.verde),
    brightYellow: a('BrightYellow', v.amar),
    brightBlue: a('BrightBlue', v.azul),
    brightMagenta: a('BrightMagenta', v.roxo),
    brightCyan: a('BrightCyan', v.ciano),
    brightWhite: a('BrightWhite', fg),
  };
  atual = { tema: t, v, termo };
  api('/api/janela', { Fundo: lado, Texto: fg, Borda: v.linha }).catch(() => {});
  emitir('tema');
}

// ---------- catálogo ----------
export const EMBUTIDOS: Record<string, Tema> = {
  'FodaSeCode Escuro': {
    tipo: 'dark',
    colors: {
      'editor.background': '#16181a',
      'editor.foreground': '#d6d4cd',
      'sideBar.background': '#1b1e20',
      focusBorder: '#e08a4f',
      'editor.lineHighlightBackground': '#1d2022',
      'terminal.ansiRed': '#e0705f',
      'terminal.ansiGreen': '#8fb573',
      'terminal.ansiYellow': '#dcb35c',
      'terminal.ansiBlue': '#7ba7c9',
      'terminal.ansiMagenta': '#b794c0',
      'terminal.ansiCyan': '#74b3a8',
    },
    regras: [
      ['comment', '#747a78'],
      ['string', '#a3b977'],
      ['constant', '#d99a6c'],
      ['keyword', '#e08a4f'],
      ['keyword.operator', '#a9aaa4'],
      ['storage', '#e08a4f'],
      ['entity.name.function', '#dcc07a'],
      ['entity.name.type', '#7fb5ab'],
      ['entity.name.tag', '#e08a4f'],
      ['entity.other.attribute-name', '#dcc07a'],
      ['variable', '#d6d4cd'],
      ['variable.other.property', '#a8bfcc'],
      ['support.type.property-name', '#a8bfcc'],
      ['punctuation', '#96988f'],
      ['markup.heading', '#e08a4f'],
    ].map(([scope, foreground]) => ({ scope, settings: { foreground } })),
  },
  'FodaSeCode Claro': {
    tipo: 'light',
    colors: {
      'editor.background': '#fbfaf7',
      'editor.foreground': '#2c2e2d',
      'sideBar.background': '#f2f0ea',
      focusBorder: '#b3541e',
      'editor.lineHighlightBackground': '#f4f2ec',
      'terminal.ansiRed': '#b5392f',
      'terminal.ansiGreen': '#4d7a2c',
      'terminal.ansiYellow': '#8f6a10',
      'terminal.ansiBlue': '#2d6692',
      'terminal.ansiMagenta': '#80508f',
      'terminal.ansiCyan': '#23736a',
    },
    regras: [
      ['comment', '#80837c'],
      ['string', '#4d7a2c'],
      ['constant', '#9a4a12'],
      ['keyword', '#b3541e'],
      ['keyword.operator', '#5f625c'],
      ['storage', '#b3541e'],
      ['entity.name.function', '#7a5a08'],
      ['entity.name.type', '#23736a'],
      ['entity.name.tag', '#b3541e'],
      ['entity.other.attribute-name', '#7a5a08'],
      ['variable', '#2c2e2d'],
      ['variable.other.property', '#2d5f7d'],
      ['support.type.property-name', '#2d5f7d'],
      ['punctuation', '#6b6e67'],
    ].map(([scope, foreground]) => ({ scope, settings: { foreground } })),
  },
};
export let extensoes: any[] = [],
  temas: RefTema[] = [];
export let doVSCode: any[] = [];
export async function carregarCatalogo() {
  const r = await api('/api/ext');
  extensoes = r.instaladas;
  doVSCode = r.vscode;
  temas = extensoes.flatMap(e =>
    (e.temas || []).map((t: any) => ({
      id: `${e.id}/${t.label || t.path}`,
      nome: t.label || t.path,
      ext: e.id,
      extNome: e.nome,
      ui: t.uiTheme,
      caminho: normal(e.pasta + '/' + t.path),
    })),
  );
  await carregarIcones();
}
const guardados = new Map<string, Tema>();
export async function obterTema(id: string): Promise<Tema> {
  if (EMBUTIDOS[id]) return EMBUTIDOS[id];
  if (guardados.has(id)) return guardados.get(id)!;
  const r = temas.find(t => t.id === id);
  if (!r) throw new Error('tema não encontrado');
  const j = await carregar(r.caminho);
  const t: Tema = { tipo: r.ui === 'vs' || r.ui === 'hc-light' ? 'light' : 'dark', colors: j.colors, regras: j.tokenColors };
  if (guardados.size > 8) guardados.delete(guardados.keys().next().value!);
  guardados.set(id, t);
  return t;
}
export async function usarTema(id: string, guardar = true) {
  aplicar(await obterTema(id));
  if (guardar) await app.guarda('tema', id);
}
/** Cores para a miniatura de um tema. */
export async function amostra(id: string) {
  const t = await obterTema(id),
    bg = sobre(t.colors['editor.background'], t.tipo === 'dark' ? '#000000' : '#ffffff') || (t.tipo === 'dark' ? '#1e1e1e' : '#ffffff');
  const c = (a: string[]) => corDe(t.regras, a)?.foreground || t.colors['editor.foreground'] || '#888';
  return {
    bg,
    lado: sobre(t.colors['sideBar.background'], bg) || bg,
    cores: [c(['keyword', 'storage']), c(['entity.name.function']), c(['string']), c(['constant.numeric', 'constant']), c(['comment'])],
  };
}

// ---------- ícones de ficheiros ----------
let ti: any = null,
  tiBase = '';
export async function carregarIcones() {
  ti = null;
  const lista = extensoes.flatMap(e => (e.icones || []).map((i: any) => ({ id: i.id, p: normal(e.pasta + '/' + i.path) })));
  const esc = lista.find(x => x.id === app.def.icones) || lista[0];
  if (!esc) return;
  try {
    ti = jsonc(await ficheiro(esc.p));
    tiBase = esc.p.slice(0, esc.p.lastIndexOf('/'));
  } catch {
    ti = null;
  }
}
export function iconeFicheiro(nome: string, ehPasta: boolean, aberta = false): HTMLElement | null {
  if (!ti) return null;
  const n = nome.toLowerCase();
  let k: string | undefined;
  if (ehPasta) k = (aberta ? ti.folderNamesExpanded?.[n] : undefined) || ti.folderNames?.[n] || (aberta ? ti.folderExpanded : ti.folder);
  else {
    k = ti.fileNames?.[n];
    for (let i = n.indexOf('.'); !k && i >= 0; i = n.indexOf('.', i + 1)) k = ti.fileExtensions?.[n.slice(i + 1)];
    k ||=
      ti.languageIds?.[
        (
          {
            ts: 'typescript',
            js: 'javascript',
            mjs: 'javascript',
            php: 'php',
            py: 'python',
            html: 'html',
            css: 'css',
            json: 'json',
            md: 'markdown',
            sh: 'shellscript',
            yml: 'yaml',
            yaml: 'yaml',
            go: 'go',
            rs: 'rust',
            sql: 'sql',
            xml: 'xml',
            vue: 'vue',
          } as any
        )[n.split('.').pop()!]
      ] || ti.file;
  }
  const p = ti.iconDefinitions?.[k!]?.iconPath;
  if (!p) return null;
  const i = document.createElement('img');
  i.className = 'if';
  i.src = urlExt(normal(tiBase + '/' + p));
  i.alt = '';
  i.loading = 'lazy';
  i.draggable = false;
  return i;
}
