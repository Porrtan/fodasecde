import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, hoverTooltip, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { ensureSyntaxTree } from '@codemirror/language';
import { api, app, emitir, h, qs } from './util';
import { ARQUIVO, BR, GERUNDIO, GERUNDIO_SO, infinitivo } from './brasil';

export interface Falha {
  de: number;
  ate: number;
  palavra: string;
  troca?: string;
  nota: string;
}
const cache = new Map<string, number>();
let idiomaCache = '';
/** O português do corretor. Quem tem o sistema em português do Brasil começa com esse. */
export const idioma = (): 'pt-PT' | 'pt-BR' => app.def.ortIdioma || (/^pt-BR/i.test(navigator.language) ? 'pt-BR' : 'pt-PT');
const PAL = /\p{L}+(?:[-’']\p{L}+)*/gu;

/** Verifica textos já isolados e devolve as falhas com posições absolutas. */
export async function verificar(trechos: { de: number; t: string; certo?: boolean }[]): Promise<Falha[]> {
  const pal = trechos.map(x =>
    [...x.t.matchAll(PAL)].filter(m => {
      const w = m[0],
        a = x.t[m.index! - 1] || ' ',
        d = x.t[m.index! + w.length] || ' ';
      return (
        w.length > 1 &&
        !/[\d_@#$/\\.:]/.test(a) &&
        !/[\d_@/\\(]/.test(d) &&
        !(d === '.' && /[\p{L}\d]/u.test(x.t[m.index! + w.length + 1] || '')) &&
        !/\p{Ll}\p{Lu}/u.test(w) &&
        !(w.length > 1 && w === w.toUpperCase())
      );
    }),
  );
  const lingua = idioma(),
    brasil = lingua === 'pt-BR';
  if (idiomaCache !== lingua) {
    cache.clear();
    idiomaCache = lingua;
  }
  const novas = new Set<string>();
  for (const l of pal)
    for (const m of l) {
      if (!cache.has(m[0])) novas.add(m[0]);
      if (m[0].includes('-'))
        m[0].split('-').forEach(p => {
          if (p && !cache.has(p)) novas.add(p);
        });
    }
  if (novas.size) {
    const r = await api('/api/ortografia', { Palavras: [...novas], Idioma: lingua });
    if (idiomaCache !== lingua) return [];
    if (cache.size > 30000) cache.clear();
    for (const k in r) cache.set(k, r[k]);
  }
  const out: Falha[] = [];
  trechos.forEach((x, i) => {
    const l = pal[i];
    if (!l.length) return;
    const cls = l.map(m => {
      const c = cache.get(m[0]) ?? 0;
      return c === 2 && m[0].includes('-') && m[0].split('-').every(p => (cache.get(p) ?? 0) < 2) ? 0 : c;
    });
    const ing = cls.filter(c => c === 1).length;
    if (!x.certo && ing && ing * 2.5 >= l.length) return; // frase em inglês
    if (!x.certo && cls.filter(c => c === 2).length > l.length / 2 && l.length > 1) return; // não é linguagem natural
    l.forEach((m, j) => {
      const w = m[0],
        de = x.de + m.index!,
        br = brasil ? '' : BR.get(w.toLowerCase());
      if (br)
        out.push({
          de,
          ate: de + w.length,
          palavra: w,
          troca: /^\p{Lu}/u.test(w) ? br[0].toUpperCase() + br.slice(1) : br,
          nota: 'Forma do Brasil',
        });
      else if (cls[j] === 2) out.push({ de, ate: de + w.length, palavra: w, nota: `Não está no dicionário ${lingua}` });
    });
    if (brasil) return; // o resto são formas do Brasil
    for (const g of x.t.matchAll(GERUNDIO)) {
      const de = x.de + g.index!;
      if (!out.some(f => f.de >= de && f.ate <= de + g[0].length))
        out.push({
          de,
          ate: de + g[0].length,
          palavra: g[0],
          troca: `${g[1]} a ${infinitivo(g[2], g[3])}`,
          nota: 'Em Portugal usa-se “a” + infinitivo',
        });
    }
    const so = x.t.match(GERUNDIO_SO);
    if (so) {
      const w = so[1] + so[2],
        de = x.de + so[0].length - w.length;
      out.push({
        de,
        ate: de + w.length,
        palavra: w,
        troca: (/^\p{Lu}/u.test(w) ? 'A ' : 'a ') + infinitivo(so[1], so[2]).toLowerCase(),
        nota: 'Em Portugal usa-se “a” + infinitivo',
      });
    }
    for (const a of x.t.matchAll(ARQUIVO)) {
      const w = a[1] || a[2],
        de = x.de + a.index! + a[0].toLowerCase().indexOf(w.toLowerCase());
      out.push({
        de,
        ate: de + w.length,
        palavra: w,
        troca: (w[0] === 'A' ? 'Ficheiro' : 'ficheiro') + (/s$/.test(w) ? 's' : ''),
        nota: 'Forma do Brasil',
      });
    }
  });
  return out.sort((a, b) => a.de - b.de).filter((f, i, l) => !i || f.de >= l[i - 1].ate);
}

const CODIGO =
  /[{}<>;=\\$|^~`]|::|->|\(\)|https?:|^\s*(select|insert|update|delete|create|alter|drop|from|where|with)\s|^[\w-]+(\s+[a-z]+[-:/[\]\d.][\w-:/[\]%.]*)+$/i;
function mensagem(t: string) {
  t = t.trim();
  if (t.length < 4 || t.length > 2000 || CODIGO.test(t.replace(/\{\{?\s*[\w.$]*\s*\}?\}|%[sd]|:\w+/g, ''))) return false;
  const p = t.match(/\p{L}{2,}/gu) || [];
  return (
    (/\s/.test(t) && p.length >= 2) ||
    (p.length === 1 && /^\p{L}+(\.\.\.|…)$/u.test(t)) ||
    (p.length === 1 && /^\p{Lu}?\p{Ll}*[à-ü]\p{Ll}*[.!?…]?$/u.test(t))
  );
}
const ATR = new Set(['placeholder', 'title', 'alt', 'label', 'aria-label', 'content', 'description', 'message', 'text', 'hint', 'tooltip']);
function trechos(v: EditorView, nome: string) {
  const d = v.state.doc,
    out: { de: number; t: string; certo?: boolean }[] = [];
  const ext = nome.split('.').pop()!.toLowerCase();
  if (ext === 'po') {
    for (const m of d.toString().matchAll(/^(?:msgstr(?:\[\d\])?\s+)?"((?:\\.|[^"\\])*)"/gm)) {
      const de = m.index! + m[0].indexOf('"') + 1;
      if (mensagem(m[1])) out.push({ de, t: m[1] });
    }
    return out;
  }
  if (ext === 'txt') {
    for (let i = 1; i <= Math.min(d.lines, 5000); i++) {
      const l = d.line(i);
      if (mensagem(l.text)) out.push({ de: l.from, t: l.text });
    }
    return out;
  }
  if (
    ['css', 'scss', 'less', 'sql', 'lock', 'map', 'sh', 'conf', 'ini', 'env', 'csv', 'svg'].includes(ext) ||
    /package.*\.json$|tsconfig|composer\.json/.test(nome)
  )
    return out;
  const arv = ensureSyntaxTree(v.state, d.length, 200);
  if (!arv) return out;
  const coment = app.def.ortComentarios;
  arv.iterate({
    enter(n) {
      const k = n.name;
      if (/^(Text|JSXText|Paragraph|ATXHeading\d|SetextHeading\d)$/.test(k)) {
        const t = d
          .sliceString(n.from, n.to)
          .replace(/\{\{[\s\S]*?\}\}|`[^`]*`|\]\([^)]*\)|https?:\S+|&\w+;|@\w+(\([^)]*\))?/g, m => ' '.repeat(m.length));
        if (/\p{L}{3}/u.test(t) && !/[{}=;]|->/.test(t)) out.push({ de: n.from, t, certo: false });
        return !/Text/.test(k) ? false : undefined;
      }
      if (/^(String|TemplateString|FormatString|InterpolatedString|AttributeValue|JSXAttributeValue|StringLiteral|Heredoc)$/.test(k)) {
        if (/^(AttributeValue|JSXAttributeValue)$/.test(k) || (k === 'String' && n.node.parent?.name === 'JSXAttribute')) {
          const p = n.node.parent,
            a = p?.firstChild;
          if (!a || !ATR.has(d.sliceString(a.from, a.to).toLowerCase())) return false;
        }
        if (n.node.parent?.name === 'ImportDeclaration') return false;
        const t = d.sliceString(n.from, n.to),
          i = t.match(/^[a-zA-Z]*(?:"""|'''|["'`])/)?.[0].length || 0,
          f = /("""|''')$/.test(t) ? 3 : 1;
        const m = t
          .slice(i, t.length - (i ? f : 0))
          .replace(/\$?\{[^}]*\}|\$[\w>[\]'-]+|\\[nrt'"]|<\/?\w[^>]*>/g, x => ' '.repeat(x.length));
        if (mensagem(m)) out.push({ de: n.from + i, t: m });
        return false;
      }
      if (coment && /Comment$/.test(k)) {
        const t = d.sliceString(n.from, n.to);
        if (mensagem(t.replace(/^[/*#<!\s-]+|[*/>\s-]+$/g, '')))
          out.push({ de: n.from, t: t.replace(/`[^`]*`|@\w+/g, x => ' '.repeat(x.length)) });
        return false;
      }
    },
  });
  return out;
}

const por = StateEffect.define<Falha[]>();
const marca = Decoration.mark({ class: 'ort' }),
  marcaBr = Decoration.mark({ class: 'ort br' });
const campo = StateField.define<{ f: Falha[]; d: DecorationSet }>({
  create: () => ({ f: [], d: Decoration.none }),
  update(v, tr) {
    for (const e of tr.effects)
      if (e.is(por)) return { f: e.value, d: Decoration.set(e.value.map(x => (x.troca ? marcaBr : marca).range(x.de, x.ate))) };
    if (!tr.docChanged) return v;
    return {
      f: v.f
        .map(x => ({ ...x, de: tr.changes.mapPos(x.de, 1), ate: tr.changes.mapPos(x.ate, -1) }))
        .filter(x => x.ate > x.de && tr.state.sliceDoc(x.de, x.ate) === x.palavra),
      d: v.d.map(tr.changes),
    };
  },
  provide: f => EditorView.decorations.from(f, v => v.d),
});
export const falhasDe = (v: EditorView) => v.state.field(campo, false)?.f || [];
const vigias = new Set<{ agenda: (ms?: number) => void }>();
/** Depois de aprender uma palavra: esquece os resultados guardados. */
export const esquecer = () => {
  cache.clear();
  reverificar();
};
export const reverificar = () => vigias.forEach(v => v.agenda(50));

/** Conteúdo do balão: sugestões clicáveis e "adicionar ao dicionário". */
export function balao(f: Falha, trocar: (t: string) => void, fechar: () => void) {
  const l = h('div.sug', f.troca ? null : h('span.mudo', 'A procurar sugestões…'));
  const bt = (t: string) =>
    h(
      'button',
      {
        onclick: () => {
          trocar(t);
          fechar();
        },
      },
      t,
    );
  if (f.troca) l.append(bt(f.troca));
  else
    api('/api/ortografia/sugestoes' + qs({ p: f.palavra, i: idioma() }))
      .then((s: string[]) => l.replaceChildren(...(s.length ? s.map(bt) : [h('span.mudo', 'Sem sugestões')])))
      .catch(() => {});
  return h(
    'div.balao',
    h('div.nota', f.nota),
    l,
    f.troca
      ? null
      : h(
          'button.dic',
          {
            onclick: async () => {
              await api('/api/ortografia/aprender', { Palavra: f.palavra });
              cache.clear();
              fechar();
              reverificar();
            },
          },
          `Adicionar “${f.palavra}” ao dicionário`,
        ),
  );
}
export function ortografia(nome: string): Extension {
  const plug = ViewPlugin.define(view => {
    let t: any,
      vivo = true;
    const p = {
      agenda(ms = 900) {
        clearTimeout(t);
        t = setTimeout(async () => {
          if (!vivo || !view.dom.offsetParent) return;
          if (app.def.ortografia === false || view.state.doc.length > 400000) {
            if (falhasDe(view).length) view.dispatch({ effects: por.of([]) });
            emitir('ortografia', view);
            return;
          }
          const doc = view.state.doc;
          try {
            const f = await verificar(trechos(view, nome));
            if (vivo && view.state.doc === doc) {
              view.dispatch({ effects: por.of(f) });
              emitir('ortografia', view);
            }
          } catch {}
        }, ms);
      },
      update(u: ViewUpdate) {
        if (u.docChanged) p.agenda();
      },
      destroy() {
        vivo = false;
        clearTimeout(t);
        vigias.delete(p);
      },
    };
    vigias.add(p);
    p.agenda(500);
    return p;
  });
  return [
    campo,
    plug,
    hoverTooltip(
      (view, pos) => {
        const f = falhasDe(view).find(x => x.de <= pos && x.ate >= pos);
        if (!f) return null;
        return {
          pos: f.de,
          end: f.ate,
          above: true,
          create: () => ({
            dom: balao(
              f,
              t => view.dispatch({ changes: { from: f.de, to: f.ate, insert: t }, userEvent: 'input.ortografia' }),
              () => view.focus(),
            ),
          }),
        };
      },
      { hideOnChange: true },
    ),
  ];
}
