import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightSpecialChars,
  gutter,
  GutterMarker,
} from '@codemirror/view';
import { EditorState, Compartment, StateEffect, StateField, RangeSet, type Extension } from '@codemirror/state';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  copyLineDown,
  copyLineUp,
  deleteLine,
  toggleComment,
  toggleBlockComment,
  selectLine,
} from '@codemirror/commands';
import { foldGutter, foldKeymap, indentRange, getIndentUnit, indentOnInput, indentUnit, LanguageDescription } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap } from '@codemirror/autocomplete';
import { highlightSelectionMatches, searchKeymap, gotoLine } from '@codemirror/search';
import { abrirTroca, procura } from './procura';
import { lintKeymap, setDiagnostics, setDiagnosticsEffect } from '@codemirror/lint';
import { languages } from '@codemirror/language-data';
import {
  api,
  app,
  aviso,
  base,
  correr,
  emitir,
  erro,
  h,
  icone,
  junto,
  ouvir,
  pasta,
  qs,
  urlExt,
  urlFicheiro,
  vazio,
  bytes,
  confirma,
  espera,
  pergunta,
} from './util';
import { compTema, extTema } from './tema';
import { grupos, type Aba } from './grupos';
import { ortografia } from './ortografia';
import { comServidor, ligarAbrir, lsp } from './lsp';
import { chavetas } from './chavetas';
import { navegacao } from './navegar';
import { sintaxe } from './problemas';
import { minimapa } from './minimapa';
import { extBlame, pedirBlame } from './blame';

export interface AbaEditor extends Aba {
  view: EditorView;
  caminho: string;
  mtime: number;
  crlf: boolean;
  /** Codificação no disco; vazio é UTF-8. */
  cod: string;
  ling: string;
  extras: () => void;
  novo?: boolean;
  apagado?: boolean;
  semRascunho: (deVez?: boolean) => Promise<void>;
  mudar: (c: string) => void;
  recarregar: () => Promise<void>;
  /** O separador já foi fechado: o que ainda estiver a caminho não lhe deve mexer. */
  morto?: boolean;
  /** A data da alteração no disco de que já se avisou. */
  avisado?: number;
  comRascunho?: () => void;
  igualAoApagado?: () => boolean;
  largar?: () => void;
  religar?: (servidor: string) => void;
}
export const editores = () => grupos.todas().filter((a): a is AbaEditor => 'view' in a);
export const editorAtivo = () => {
  const a = grupos.atual?.ativa;
  return a && 'view' in a ? (a as AbaEditor) : null;
};

const PT = EditorState.phrases.of({
  Find: 'Procurar',
  Replace: 'Substituir por',
  next: 'seguinte',
  previous: 'anterior',
  all: 'todas',
  'match case': 'maiúsculas',
  'by word': 'palavra',
  regexp: 'regex',
  replace: 'substituir',
  'replace all': 'substituir todas',
  close: 'fechar',
  'Go to line': 'Ir para a linha',
  go: 'ir',
  'Folded lines': 'Linhas recolhidas',
  Unfold: 'Expandir',
  'Fold line': 'Recolher',
  'Unfold line': 'Expandir',
  'current match': 'ocorrência atual',
  'replaced $ matches': '$ substituições',
  'No diagnostics': 'Sem problemas',
  Diagnostics: 'Problemas',
  'Definition not found': 'Definição não encontrada',
  'No references found': 'Sem referências',
});
const LING: Record<string, string> = { JavaScript: 'JavaScript', TSX: 'TypeScript JSX' };
export function linguagem(nome: string) {
  if (/\.blade\.php$/.test(nome)) return LanguageDescription.matchLanguageName(languages, 'html');
  if (/^\.env|\.conf$|\.ini$/.test(nome)) return LanguageDescription.matchLanguageName(languages, 'properties files');
  if (/^(Dockerfile|Containerfile)/.test(nome)) return LanguageDescription.matchLanguageName(languages, 'dockerfile');
  if (/\.ctp$/.test(nome)) return LanguageDescription.matchLanguageName(languages, 'php');
  return LanguageDescription.matchFilename(languages, nome);
}

// ---------- marcas de alterações do git ----------
class Marca extends GutterMarker {
  constructor(public c: string) {
    super();
  }
  toDOM() {
    return h('i.gm.' + this.c);
  }
}
const marcas = { mais: new Marca('mais'), muda: new Marca('muda'), menos: new Marca('menos') };
const porGit = StateEffect.define<RangeSet<GutterMarker>>();
const campoGit = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(v, tr) {
    v = v.map(tr.changes);
    for (const e of tr.effects) if (e.is(porGit)) v = e.value;
    return v;
  },
});
async function marcarGit(a: AbaEditor) {
  if (a.novo || a.apagado || !a.caminho.startsWith(app.projeto + '/')) return;
  const r = await correr('git', ['diff', '--no-ext-diff', '-U0', 'HEAD', '--', base(a.caminho)], pasta(a.caminho)).catch(() => null);
  if (!r || a.suja) return;
  const d = a.view.state.doc,
    l: any[] = [];
  for (const m of r.out.matchAll(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const antes = +(m[1] ?? 1),
      n = +m[2],
      q = +(m[3] ?? 1);
    if (!q) l.push(marcas.menos.range(d.line(Math.max(1, Math.min(n, d.lines))).from));
    else for (let i = n; i < n + q && i <= d.lines; i++) l.push((antes ? marcas.muda : marcas.mais).range(d.line(i).from));
  }
  a.view.dispatch({ effects: porGit.of(RangeSet.of(l, true)) });
}

const marcasDe = (s: EditorState) => {
  const l: { de: number; c: string }[] = [],
    f = s.field(campoGit, false);
  for (const i = f?.iter(); i?.value; i.next()) l.push({ de: i.from, c: (i.value as Marca).c });
  return l;
};
const recuo = (t: string) => {
  const m = t.slice(0, 20000).match(/^(\t| {2,8})(?=\S)/gm);
  if (!m) return '    ';
  if (m.filter(x => x[0] === '\t').length > m.length / 2) return '\t';
  return ' '.repeat(Math.min(...m.filter(x => x[0] === ' ').map(x => x.length)));
};
export const basico = (leve = false): Extension => [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  foldGutter({ markerDOM: a => h('span.dobra' + (a ? '' : '.f'), icone('chevron-down', 12)) }),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  leve ? [] : chavetas(),
  closeBrackets(),
  autocompletion({ icons: false }),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  leve ? [] : highlightSelectionMatches(),
  procura(),
  PT,
  keymap.of([
    { key: 'Mod-g', run: gotoLine },
    { key: 'Mod-h', run: abrirTroca },
    {
      key: 'Shift-Alt-f',
      run: () => {
        const a = editorAtivo();
        if (a) formatar(a);
        return true;
      },
    },
    { key: 'Shift-Alt-ArrowDown', run: copyLineDown },
    { key: 'Shift-Alt-ArrowUp', run: copyLineUp },
    { key: 'Mod-Shift-k', run: deleteLine },
    { key: 'Mod-/', run: toggleComment },
    { key: 'Shift-Alt-a', run: toggleBlockComment },
    { key: 'Mod-l', run: selectLine },
    ...closeBracketsKeymap,
    ...searchKeymap,
    ...defaultKeymap,
    ...historyKeymap,
    ...foldKeymap,
    ...completionKeymap,
    ...lintKeymap,
    indentWithTab,
  ]),
];

export interface Opcoes {
  linha?: number;
  coluna?: number;
  fim?: number;
  previa?: boolean;
  aoLado?: boolean;
  focar?: boolean;
  /** Reposta ao arrancar: não tira da frente o que a pessoa entretanto escolheu. */ repor?: boolean;
}
const aAbrir = new Map<string, Promise<any>>();
export function abrir(c: string, o: Opcoes = {}): Promise<Aba | null> {
  const tenta2 = () =>
      abrir2(c, o).catch(e => {
        erro(e);
        return null;
      }),
    ja = aAbrir.get(c);
  // No duplo clique, o segundo pedido chega com o primeiro ainda a ler: espera por ele e aplica o que traz de diferente.
  if (ja) return ja.then(a => (a && (!o.previa || o.linha) ? tenta2() : a));
  const p = tenta2().finally(() => aAbrir.delete(c));
  aAbrir.set(c, p);
  return p;
}
function irPara(v: EditorView, o: Opcoes) {
  if (!o.linha) return;
  const d = v.state.doc,
    l = d.line(Math.max(1, Math.min(o.linha, d.lines)));
  const a = Math.min(l.from + (o.coluna || 0), l.to),
    b = o.fim ? Math.min(l.from + o.fim, l.to) : a;
  v.dispatch({ selection: { anchor: a, head: b }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
}
const fonte = (c: string) =>
  /\.pdf$/i.test(c) ? urlExt('tomoki1207.pdf/lib/web/viewer.html') + qs({ file: urlFicheiro(c) }) : urlFicheiro(c);
async function abrir2(c: string, o: Opcoes): Promise<Aba | null> {
  const ja = grupos.achar('f:' + c);
  if (ja && o.repor) return ja.a;
  if (ja) {
    ja.g.ativar(ja.a, o.focar !== false);
    if (!o.previa) {
      ja.a.previa = false;
      ja.g.desenhar();
    }
    if ('view' in ja.a) irPara((ja.a as AbaEditor).view, o);
    return ja.a;
  }
  const n = base(c),
    ext = n.split('.').pop()!.toLowerCase();
  const simples = (el: HTMLElement, icone = 'file') => {
    const a: Aba = { id: 'f:' + c, titulo: n, dica: c, ficheiro: c, el, icone, previa: o.previa };
    colocar(a, o);
    return a;
  };
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp'].includes(ext)) {
    const info = h('span.mudo'),
      i = h('img', {
        src: fonte(c),
        alt: n,
        onload: () => {
          info.textContent = `${i.naturalWidth} × ${i.naturalHeight}`;
        },
      });
    return simples(h('div.ver-img', h('div.quadro', i), info), 'image');
  }
  if (ext === 'pdf') return simples(h('div.cheio', h('iframe', { src: fonte(c), title: n })));
  if (['mp4', 'webm', 'mp3', 'wav', 'ogg'].includes(ext))
    return simples(
      h('div.ver-img', h((ext[0] === 'm' && ext !== 'mp3') || ext === 'webm' ? 'video' : 'audio', { src: fonte(c), controls: true })),
    );
  const [r, f] = await Promise.all([
    api('/api/rascunho' + qs({ c })).catch(() => ({})),
    api('/api/fs/ler' + qs({ c })).catch(e => {
      if (e.cod === 404) return null;
      throw e;
    }),
  ]);
  if (!f && !r.ha) throw new Error(`“${n}” já não existe.`);
  if (!f) {
    const a = await criarEditor(c, { texto: '', mtime: 0, cod: r.cod, fimDe: r.texto }, o);
    a.novo = r.novo;
    a.apagado = !r.novo;
    if (a.novo) {
      a.id = 'novo:' + c;
      a.ficheiro = undefined;
    }
    colocar(a, o);
    comRascunho(a, r);
    return a;
  }
  if (f.grande || f.binario)
    return simples(
      h(
        'div.centro',
        vazio(
          'file',
          f.grande ? 'Ficheiro demasiado grande' : 'Ficheiro binário',
          `${bytes(f.tamanho)}. O FodaSeCode só abre texto até 20 MB.`,
        ),
      ),
    );
  const a = await criarEditor(c, f, o);
  colocar(a, o);
  irPara(a.view, o);
  if (o.focar !== false) a.view.focus();
  marcarGit(a);
  if (r.ha) comRascunho(a, r);
  return a;
}
/** Repõe o texto que ficou por guardar da última vez. Se o disco mudou entretanto, guardar pergunta primeiro. */
function comRascunho(a: AbaEditor, r: any) {
  const t = a.crlf ? r.texto.replace(/\r\n/g, '\n') : r.texto;
  a.comRascunho!();
  if (t === a.view.state.doc.toString()) return void a.semRascunho();
  trocarMeio(a.view, t);
  if (!a.novo && !a.apagado) a.mtime = r.mtime || 1; // 1: o ficheiro tinha sido apagado e entretanto voltou
  recuperados.push(a.titulo);
  avisaRecuperados();
}
let recuperados: string[] = [];
const avisaRecuperados = espera(300, () => {
  const l = recuperados;
  recuperados = [];
  if (l.length)
    aviso(
      l.length === 1 ? `Recuperei o texto por guardar de “${l[0]}”.` : `Recuperei o texto por guardar de ${l.length} ficheiros.`,
      'info',
      [['Está bem', () => {}]],
    );
});
export async function reporRascunhos() {
  if (!app.projeto) return;
  for (const c of await api('/api/rascunhos' + qs({ c: app.projeto })).catch(() => []))
    if (!editores().some(a => a.caminho === c)) await abrir(c, { focar: false, repor: true });
}
/** Troca só o meio diferente, para manter o cursor e o deslocamento. */
function trocarMeio(v: EditorView, novo: string) {
  const antes = v.state.doc.toString();
  let i = 0;
  const m = Math.min(antes.length, novo.length);
  while (i < m && antes[i] === novo[i]) i++;
  let j = 0;
  while (j < m - i && antes[antes.length - 1 - j] === novo[novo.length - 1 - j]) j++;
  v.dispatch({ changes: { from: i, to: antes.length - j, insert: novo.slice(i, novo.length - j) } });
}
/** Uma linha enorme (um .min.js, um JSON numa só linha) prende o editor a cada tecla se for toda analisada. */
function linhaEnorme(t: string) {
  for (let i = 0; i < t.length;) {
    const j = t.indexOf('\n', i),
      f = j < 0 ? t.length : j;
    if (f - i > 50000) return true;
    i = f + 1;
  }
  return false;
}
let ultReposta: Aba | null = null;
function colocar(a: Aba, o: Opcoes) {
  if (o.repor) {
    const g = grupos.atual;
    if (!g.ativa) g.mexido = false;
    const fica = !!g.ativa && (g.mexido || g.ativa !== ultReposta);
    g.juntar(a, false, fica);
    if (!fica) ultReposta = a;
    return;
  }
  const g = o.aoLado ? grupos.segundo() : grupos.atual;
  const p = o.previa && g.abas.find(x => x.previa && !x.suja);
  g.juntar(a, o.focar !== false);
  if (p) g.fechar(p, true);
}
function analisarFim(t: string) {
  const crlf = (t.match(/\r\n/g) || []).length,
    lf = (t.match(/\n/g) || []).length,
    cr = (t.match(/\r/g) || []).length;
  return crlf && crlf === lf && cr === crlf ? 'crlf' : cr ? 'misto' : 'lf';
}
async function criarEditor(c: string, f: any, o: Opcoes): Promise<AbaEditor> {
  const n = base(c),
    fim = analisarFim(f.fimDe ?? f.texto),
    cLing = new Compartment(),
    cLsp = new Compartment(),
    cExtra = new Compartment(),
    cNome = new Compartment(),
    grande = f.texto.length > 1500000 || linhaEnorme(f.texto);
  const el = h('div.ed');
  const a = {
    id: 'f:' + c,
    titulo: n,
    dica: c,
    ficheiro: c,
    caminho: c,
    el,
    mtime: f.mtime,
    crlf: fim === 'crlf',
    cod: f.cod || '',
    ling: 'Texto',
    previa: o.previa,
  } as AbaEditor;
  const porNome = (c: string) => (grande ? [] : [comServidor(c) ? [] : sintaxe(base(c)), ortografia(base(c))]);
  let salvo: any;
  const extras = () => [
    app.def.minimapa === false || grande ? [] : minimapa(marcasDe),
    app.def.blame === false || grande ? [] : extBlame(),
  ];
  a.extras = () => {
    a.view.dispatch({ effects: cExtra.reconfigure(extras()) });
    pedirBlame(a);
  };
  a.view = new EditorView({
    parent: el,
    state: EditorState.create({
      doc: f.texto,
      extensions: [
        fim === 'misto' ? EditorState.lineSeparator.of('\n') : [], // preserva finais de linha mistos tal como estão
        campoGit,
        gutter({ class: 'cm-git', markers: v => v.state.field(campoGit) }),
        basico(grande),
        indentUnit.of(recuo(f.texto)),
        EditorState.tabSize.of(4),
        cLing.of([]),
        cLsp.of([]),
        cExtra.of(extras()),
        navegacao(() => a.caminho),
        cNome.of(porNome(c)),
        compTema.of(extTema),
        app.def.quebra ? EditorView.lineWrapping : [],
        EditorView.updateListener.of(u => {
          if (u.docChanged) {
            const s = !salvo || !u.state.doc.eq(salvo);
            if (s !== !!a.suja) {
              a.suja = s;
              if (s) a.previa = false;
              redesenhar(a);
            }
            s ? guardaRascunho() : a.semRascunho();
          }
          if (u.docChanged || u.selectionSet || u.transactions.some(t => t.effects.some(e => e.is(setDiagnosticsEffect))))
            emitir('cursor', a);
        }),
      ],
    }),
  });
  salvo = a.view.state.doc;
  a.foco = () => a.view.focus();
  a.mostrar = () => {
    a.view.requestMeasure();
    requestAnimationFrame(() => pedirBlame(a, false));
    emitir('cursor', a);
  };
  // O texto por guardar vai para o disco à parte, um segundo depois de parar de escrever.
  let temRascunho = false,
    parado = false,
    emCurso: Promise<any> = Promise.resolve();
  const texto = () => {
    const t = a.view.state.doc.toString();
    return a.crlf ? t.replace(/\n/g, '\r\n') : t;
  };
  const guardaRascunho = espera(1000, () => {
    if (a.morto || parado || !a.suja) return;
    temRascunho = true;
    const x = { Caminho: a.caminho, Texto: texto(), Mtime: a.mtime, Cod: a.cod, Novo: !!a.novo };
    emCurso = emCurso.then(() => api('/api/rascunho', x)).catch(() => {});
  });
  a.comRascunho = () => {
    temRascunho = true;
  };
  a.semRascunho = (deVez = false) => {
    parado ||= deVez;
    if (!temRascunho) return Promise.resolve();
    temRascunho = false;
    const x = { Caminho: a.caminho, Apagar: true };
    return (emCurso = emCurso.then(() => api('/api/rascunho', x)).catch(() => {}));
  };
  a.fechar = () => {
    a.morto = true;
    avisoApagado?.remove();
    a.semRascunho();
    a.view.destroy();
    emitir('pastas');
  };
  // Uma gravação de cada vez: duas ao mesmo tempo pareciam uma alteração feita por outro programa.
  let avisoApagado: HTMLElement | null = null,
    docApagado: any = null;
  a.igualAoApagado = () => !!a.apagado && !!docApagado?.eq(a.view.state.doc);
  let fila: Promise<any> = Promise.resolve();
  a.guardar = () => {
    const p = fila.then(guardar1, guardar1);
    fila = p;
    return p;
  };
  const guardar1 = async () => {
    if (a.morto) return false;
    if (a.novo && !(await darNome(a))) return false;
    if (app.def.formatarGuardar) await formatar(a, true);
    const doc = a.view.state.doc,
      t = texto();
    const grava = (mt: number) => api('/api/fs/gravar', { Caminho: a.caminho, Texto: t, Mtime: mt, Cod: a.cod });
    try {
      let r;
      try {
        r = await grava(a.mtime);
      } catch (e: any) {
        if (e.cod !== 409) throw e;
        if (
          !(await confirma(
            'O ficheiro mudou no disco',
            `“${a.titulo}” foi alterado por outro programa. Guardar por cima apaga essas alterações.`,
            'Guardar por cima',
          ))
        )
          return false;
        r = await grava(0);
      }
      a.mtime = r.mtime;
      a.apagado = false;
      avisoApagado?.remove();
      salvo = doc;
      if (a.morto) return true;
      a.suja = !a.view.state.doc.eq(salvo);
      if (!a.suja) a.semRascunho();
      redesenhar(a);
      marcarGit(a);
      pedirBlame(a);
      emitir('gravado', a.caminho);
      return true;
    } catch (e) {
      erro(e);
      return false;
    }
  };
  a.recarregar = async () => {
    if (a.novo) return;
    await fila.catch(() => {});
    const c = a.caminho,
      f0 = fila;
    const x = await api('/api/fs/ler' + qs({ c })).catch(e => (e.cod === 404 ? 'apagado' : null));
    if (!x || a.morto || c !== a.caminho || fila !== f0) return;
    if (x === 'apagado') {
      if (a.apagado) return;
      await new Promise(r => setTimeout(r, 400)); // há programas que apagam e voltam a criar ao gravar
      if (a.morto || c !== a.caminho || (await api('/api/fs/datas', { L: [c] }).catch(() => [1]))[0]) return a.recarregar();
      docApagado = a.suja ? null : a.view.state.doc;
      a.apagado = true;
      a.mtime = 0;
      salvo = null;
      a.suja = true;
      a.previa = false;
      guardaRascunho();
      redesenhar(a);
      avisoApagado = aviso(`“${a.titulo}” foi apagado do disco. O texto continua aqui: guardar volta a criá-lo.`, 'info', [
        ['Está bem', () => {}],
      ]);
      return;
    }
    a.apagado = false;
    avisoApagado?.remove();
    if (x.mtime === a.mtime || x.texto == null) return;
    if (a.suja && norma(x.texto) === a.view.state.doc.toString()) {
      a.mtime = x.mtime;
      a.cod = x.cod || '';
      salvo = a.view.state.doc;
      a.suja = false;
      a.semRascunho();
      redesenhar(a);
      return;
    }
    if (a.suja) {
      if (a.avisado !== x.mtime) {
        a.avisado = x.mtime;
        aviso(`“${a.titulo}” mudou no disco e tem alterações por guardar.`, 'info', [
          ['Usar a versão do disco', () => repor(x)],
          ['Manter a minha', () => {}],
        ]);
      }
      return;
    }
    repor(x);
  };
  const norma = (t: string) => (analisarFim(t) === 'crlf' ? t.replace(/\r\n/g, '\n') : t);
  const repor = (x: any) => {
    trocarMeio(a.view, norma(x.texto));
    a.mtime = x.mtime;
    a.cod = x.cod || '';
    salvo = a.view.state.doc;
    a.suja = false;
    a.semRascunho();
    redesenhar(a);
    marcarGit(a);
    pedirBlame(a);
  };
  const ligaLing = () => {
    const c = a.caminho,
      d = grande ? null : linguagem(base(c));
    a.ling = d ? LING[d.name] || d.name : 'Texto';
    if (!d) return a.view.dispatch({ effects: cLing.reconfigure([]) });
    d.load()
      .then(s => {
        if (a.morto || a.caminho !== c) return;
        a.view.dispatch({ effects: cLing.reconfigure(s) });
        emitir('cursor', a);
      })
      .catch(() => {});
  };
  const ligaLsp = () => {
    const c = a.caminho;
    return lsp(c)
      .then(e => {
        if (!a.morto && a.caminho === c) a.view.dispatch({ effects: cLsp.reconfigure(e) });
      })
      .catch(() => {});
  };
  const larga = () => {
    a.view.dispatch({ effects: cLsp.reconfigure([]) });
    a.view.dispatch(setDiagnostics(a.view.state, []));
  };
  a.largar = () => {
    if (comServidor(a.caminho, true)) larga();
  };
  /** O ficheiro mudou de nome ou de pasta: o separador, o texto e o desfazer ficam; muda o que depende do nome. */
  a.mudar = (para: string) => {
    const ext = base(a.caminho) !== base(para);
    a.semRascunho();
    larga();
    a.caminho = a.ficheiro = a.dica = para;
    a.id = 'f:' + para;
    a.titulo = base(para);
    a.novo = false;
    if (ext) {
      a.view.dispatch({ effects: cNome.reconfigure(porNome(para)) });
      ligaLing();
    }
    if (!grande) ligaLsp();
    if (a.suja) guardaRascunho();
    redesenhar(a);
    emitir('cursor', a);
  };
  ligaLing();
  if (!grande) {
    ligaLsp();
    a.religar = (k: string) => {
      if (comServidor(a.caminho)?.[0] === k) ligaLsp();
    };
  }
  return a;
}
/** Formata com o Prettier (ou o formatador da linguagem). Ao guardar, as falhas não incomodam: o ficheiro guarda-se como está. */
export async function formatar(a: AbaEditor, calado = false) {
  const doc = a.view.state.doc,
    antes = doc.toString(),
    un = getIndentUnit(a.view.state);
  let novo = '';
  try {
    novo = (
      await api('/api/formatar', {
        Caminho: a.caminho,
        Texto: antes,
        Recuo: antes.match(/^\t/m) ? '\t' : ' '.repeat(recuoFiavel(antes) || un),
      })
    ).texto;
  } catch (e: any) {
    if (calado) return;
    if (e.cod !== 415) return void aviso('Não formatei: ' + e.message, 'erro');
    // Sem formatador próprio, acerta-se só o recuo, se a linguagem o permitir.
    const m = /\.(blade\.php|ctp|java|kt|cs|c|h|cpp|hpp|swift|xml|svg|sh|sql|lua|rb|dart)$/i.test(a.titulo)
      ? indentRange(a.view.state, 0, doc.length)
      : null;
    if (!m) return void aviso('Não há formatador para este tipo de ficheiro.');
    if (!m.empty) a.view.dispatch({ changes: m, userEvent: 'format' });
    return;
  }
  if (a.view.state.doc !== doc) return void (calado || aviso('O texto mudou entretanto. Tente outra vez.'));
  novo = novo.replace(/\r\n/g, '\n');
  if (novo === antes) return void (calado || aviso('Já estava formatado.'));
  const { diff } = await import('@codemirror/merge');
  a.view.dispatch({
    changes: diff(antes, novo, { scanLimit: 500, timeout: 300 }).map(x => ({
      from: x.fromA,
      to: x.toA,
      insert: novo.slice(x.fromB, x.toB),
    })),
    userEvent: 'format',
  });
}
/** Recuo do ficheiro, ou 0 quando está tão desalinhado que não dá para saber. */
const recuoFiavel = (t: string) => {
  const l = [...t.slice(0, 40000).matchAll(/^( +)\S/gm)].map(m => m[1].length).filter(n => n > 1);
  if (l.length < 3) return 0;
  for (const n of [4, 2, 3]) if (l.filter(x => x % n === 0).length > l.length * 0.85) return n;
  return 0;
};
const redesenhar = (a: Aba) => grupos.lista.find(g => g.abas.includes(a))?.desenhar();
ligarAbrir(async c => {
  const a = await abrir(c);
  return a && 'view' in a ? (a as AbaEditor).view : null;
});
ouvir('lspLargar', () => editores().forEach(a => a.largar?.()));
ouvir('lspCaiu', (k: string) => editores().forEach(a => a.religar?.(k)));
ouvir('tema', () => {
  for (const a of editores()) a.view.dispatch({ effects: compTema.reconfigure(extTema) });
});
ouvir('disco', (l: string[]) => {
  for (const a of editores()) if (l.includes(a.caminho)) a.recarregar();
});
/** Ao voltar à janela: relê só os ficheiros que mudaram entretanto. */
export async function verDatas() {
  const l = editores().filter(a => !a.novo),
    d = await api('/api/fs/datas', { L: l.map(a => a.caminho) }).catch(() => null);
  if (d)
    l.forEach((a, i) => {
      if (d[i] !== a.mtime) a.recarregar();
    });
}
ouvir('git', () =>
  editores().forEach(a => {
    marcarGit(a);
    pedirBlame(a);
  }),
);
ouvir('extras', () => editores().forEach(a => a.extras()));
/** Atualiza separadores quando um ficheiro ou pasta muda de sítio. */
export async function moveu(de: string, para: string | null) {
  for (const g of grupos.lista)
    for (const a of [...g.abas])
      if (a.ficheiro && (a.ficheiro === de || a.ficheiro.startsWith(de + '/'))) {
        if (para === null) {
          if (!a.suja || (a as AbaEditor).igualAoApagado?.()) await g.fechar(a, true);
          continue;
        }
        const n = para + a.ficheiro.slice(de.length);
        if ('view' in a) {
          (a as AbaEditor).mudar(n);
          continue;
        }
        a.ficheiro = a.dica = n;
        a.id = 'f:' + n;
        a.titulo = base(n);
        a.el.querySelector('[src]')?.setAttribute('src', fonte(n));
        g.desenhar();
      }
  grupos.mudou();
}
/** Um ficheiro novo só passa a existir no disco quando se guarda; até lá é um separador com texto. */
export async function novoSemNome() {
  const d = app.projeto || app.casa;
  let n = 1;
  for (
    const ha = new Set((await api('/api/fs/listar' + qs({ c: d })).catch(() => [])).map((e: any) => e.nome));
    ha.has(`sem-nome-${n}.txt`) || editores().some(a => a.caminho === junto(d, `sem-nome-${n}.txt`));
  )
    n++;
  const a = await criarEditor(junto(d, `sem-nome-${n}.txt`), { texto: '', mtime: 0 }, {});
  a.id = 'novo:' + a.caminho;
  a.novo = true;
  a.ficheiro = undefined;
  a.dica = 'Ainda não está no disco';
  colocar(a, {});
  a.view.focus();
}
async function darNome(a: AbaEditor): Promise<boolean> {
  const d = pasta(a.caminho),
    n = await pergunta('Guardar', `Nome, dentro de ${app.rel(d) === d ? base(d) : app.rel(d)}`, a.titulo, 'Guardar');
  if (!n) return false;
  if (!nomeServe(n)) return darNome(a);
  const c = junto(d, n);
  try {
    await api('/api/fs/criar', { Caminho: c });
  } catch (e: any) {
    aviso(e.cod === 409 ? `Já existe “${n}”. Escolha outro nome.` : e.message, 'erro');
    return e.cod === 409 ? darNome(a) : false;
  }
  a.mtime = 0;
  a.mudar(c);
  emitir('criado', c);
  return true;
}
/** Permite pastas pelo meio (notas/ideias.md), mas não sair da pasta escolhida. */
export function nomeServe(n: string) {
  const ok = !n.startsWith('/') && !n.split(/[\\/]/).some(x => x === '..' || x === '.');
  if (!ok) aviso('O nome não pode começar por “/” nem ter “..”.', 'erro');
  return ok;
}

// ---------- diferenças ----------
export async function abrirDif(titulo: string, id: string, antes: string, depois: string, nome: string, ficheiro?: string) {
  const { MergeView } = await import('@codemirror/merge');
  const s = await linguagem(nome)
      ?.load()
      .catch(() => null),
    el = h('div.dif'),
    comps: EditorView[] = [];
  const ext = (): Extension => [
    lineNumbers(),
    drawSelection(),
    highlightSpecialChars(),
    procura(),
    PT,
    keymap.of([...searchKeymap, ...defaultKeymap]),
    EditorState.readOnly.of(true),
    compTema.of(extTema),
    s || [],
  ];
  const x = grupos.achar(id);
  if (x) await x.g.fechar(x.a, true);
  const mv = new MergeView({
    a: { doc: antes, extensions: ext() },
    b: { doc: depois, extensions: ext() },
    parent: el,
    collapseUnchanged: { margin: 4, minSize: 6 },
    highlightChanges: true,
    gutter: true,
  });
  comps.push(mv.a, mv.b);
  vistasDif.add(comps);
  if (ficheiro)
    el.prepend(h('div.dif-topo', h('span.mudo', app.rel(ficheiro)), h('button.bt', { onclick: () => abrir(ficheiro) }, 'Abrir ficheiro')));
  grupos.abrir(id, () => ({
    id,
    titulo,
    icone: 'git-compare',
    el,
    fechar: () => {
      vistasDif.delete(comps);
      mv.destroy();
    },
  }));
}
const vistasDif = new Set<EditorView[]>();
ouvir('tema', () => vistasDif.forEach(l => l.forEach(v => v.dispatch({ effects: compTema.reconfigure(extTema) }))));

// pdf.js avisa a página que o contém antes de arrancar: aproveitamos para o pôr em português e sem barra lateral.
document.addEventListener('webviewerloaded', (e: any) => {
  const w = e.detail?.source;
  if (!w?.PDFViewerApplicationOptions) return;
  const o = w.PDFViewerApplicationOptions;
  o.set('disablePreferences', true);
  o.set('locale', 'pt-PT');
  o.set('sidebarViewOnLoad', 0);
  o.set('disableHistory', true);
  const st = w.document.createElement('style');
  st.textContent =
    '.dropdownToolbarButton>select{-webkit-appearance:none;appearance:none;background:var(--dropdown-btn-bg-color);color:var(--main-color);border:0;padding-left:8px}';
  w.document.head.append(st);
});
