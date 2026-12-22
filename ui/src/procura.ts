// Barra de procura dentro do ficheiro (Ctrl+F e Ctrl+H).
import { EditorView, runScopeHandlers, type Panel, type ViewUpdate } from '@codemirror/view';
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from '@codemirror/search';
import { btIcone, espera, h, icone } from './util';

const MAX = 5000;
let comTroca = false;
export function abrirTroca(v: EditorView) {
  comTroca = true;
  openSearchPanel(v);
  (v.dom.querySelector('.pf') as any)?.troca?.(true);
  return true;
}

function painel(v: EditorView): Panel {
  let q = getSearchQuery(v.state);
  const entra = (dica: string, principal: boolean) =>
    h('input', { placeholder: dica, 'aria-label': dica, spellcheck: 'false', 'main-field': principal || null, oninput: () => muda() });
  const p = entra('Procurar', true),
    t = entra('Substituir por', false),
    conta = h('span.pf-n', { role: 'status' });
  const opc = (txt: string, dica: string, k: 'caseSensitive' | 'wholeWord' | 'regexp') => {
    const b = h(
      'button.pf-o',
      {
        title: dica,
        'aria-label': dica,
        onclick: () => {
          est[k] = !est[k];
          muda();
          p.focus();
        },
      },
      txt,
    );
    return [k, b] as const;
  };
  const est = { caseSensitive: q.caseSensitive, wholeWord: q.wholeWord, regexp: q.regexp };
  const ops = [
    opc('Aa', 'Distinguir maiúsculas', 'caseSensitive'),
    opc('ab', 'Palavra inteira', 'wholeWord'),
    opc('.*', 'Expressão regular', 'regexp'),
  ];
  const seta = btIcone('chevron-right', 'Mostrar a substituição (Ctrl+H)', () => troca(!comTroca), 14),
    soLe = v.state.readOnly;
  const l2 = h(
    'div.pf-l',
    h('label.pf-c', t),
    h('button.bt.mini', { onclick: () => replaceNext(v) }, 'Substituir'),
    h('button.bt.mini', { onclick: () => replaceAll(v) }, 'Todas'),
  );
  const dom = h(
    'div.pf',
    {
      onkeydown: (e: KeyboardEvent) => {
        if (runScopeHandlers(v, e, 'search-panel')) e.preventDefault();
        else if (e.key === 'Enter' && (e.target === p || e.target === t)) {
          e.preventDefault();
          if (e.target === t) replaceNext(v);
          else if (e.altKey) selectMatches(v);
          else (e.shiftKey ? findPrevious : findNext)(v);
        }
      },
    },
    soLe ? null : seta,
    h(
      'div.pf-ls',
      h(
        'div.pf-l',
        h(
          'label.pf-c',
          icone('search', 14),
          p,
          ops.map(o => o[1]),
        ),
        conta,
        btIcone('arrow-up', 'Anterior (Shift+Enter)', () => findPrevious(v), 15),
        btIcone('arrow-down', 'Seguinte (Enter)', () => findNext(v), 15),
        h(
          'button.bt.mini',
          {
            title: 'Pôr um cursor em cada resultado (Alt+Enter)',
            onclick: () => {
              selectMatches(v);
              v.focus();
            },
          },
          'Selecionar todos',
        ),
      ),
      l2,
    ),
    btIcone(
      'x',
      'Fechar (Esc)',
      () => {
        closeSearchPanel(v);
        v.focus();
      },
      16,
    ),
  );
  const troca = (dom.troca = (on: boolean) => {
    comTroca = on;
    l2.hidden = soLe || !on;
    seta.classList.toggle('ab', on);
    seta.setAttribute('aria-expanded', String(on));
    if (on) t.focus();
  });
  function muda() {
    v.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: p.value, replace: t.value, ...est, literal: !est.regexp })) });
  }
  function pinta() {
    if (p.value !== q.search) p.value = q.search;
    if (t.value !== q.replace) t.value = q.replace;
    for (const [k, b] of ops) {
      est[k] = q[k];
      b.classList.toggle('on', q[k]);
      b.setAttribute('aria-pressed', String(q[k]));
    }
  }
  function contar() {
    p.parentElement.classList.toggle('mal', !!q.search && !q.valid);
    if (!q.search) {
      conta.textContent = '';
      return;
    }
    if (!q.valid) {
      conta.textContent = 'Expressão inválida';
      return;
    }
    const s = v.state.selection.main;
    let n = 0,
      i = 0;
    const c = q.getCursor(v.state) as Iterator<{ from: number; to: number }>;
    for (let x = c.next(); !x.done && n < MAX; x = c.next()) {
      n++;
      if (x.value.from === s.from && x.value.to === s.to) i = n;
    }
    conta.textContent = !n ? 'Sem resultados' : `${i ? i + ' de ' : ''}${n === MAX ? MAX + '+' : n}`;
    p.parentElement.classList.toggle('mal', !n);
  }
  const depois = espera(120, contar);
  return {
    dom,
    top: true,
    mount: () => {
      pinta();
      contar();
      troca(comTroca);
      p.focus();
      p.select();
    },
    update(u: ViewUpdate) {
      const n = getSearchQuery(u.state);
      if (!n.eq(q)) {
        q = n;
        pinta();
        contar();
      } else if (u.docChanged) depois();
      else if (u.selectionSet) contar();
    },
  };
}
export const procura = () => search({ top: true, createPanel: painel });
