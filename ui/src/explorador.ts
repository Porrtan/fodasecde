import {
  api,
  app,
  aviso,
  base,
  btIcone,
  confirma,
  emitir,
  erro,
  h,
  icone,
  junto,
  menu,
  ouvir,
  pasta,
  pergunta,
  qs,
  type Item,
  emWindows,
} from './util';
import { iconeFicheiro } from './tema';
import { abrir, editorAtivo, moveu, nomeServe } from './editor';
import { copiar, grupos } from './grupos';
import { pontua } from './paleta';
import { eMarkdown, verMarkdown } from './markdown';
import { novo } from './terminal';
import { estadoGit } from './git';

interface No {
  nome: string;
  pasta: boolean;
}
const filhos = new Map<string, No[]>();
let abertas = new Set<string>(),
  sel = '';
const arv = h('div.arvore', { tabindex: 0, role: 'tree', 'aria-label': 'Ficheiros' });
export const cab = h('div.fw-linha');
const achados = h('div.arvore.achados', { role: 'listbox', 'aria-label': 'Ficheiros encontrados', hidden: true }),
  limpar = btIcone('x', 'Limpar', () => semFiltro(), 13),
  filtro: HTMLInputElement = h('input', {
    placeholder: 'Procurar ficheiro',
    'aria-label': 'Procurar ficheiro pelo nome',
    spellcheck: 'false',
    oninput: () => filtrar(),
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        semFiltro();
        arv.focus();
      } else if (e.key === 'Enter' && ops[qual]) {
        abrir(junto(app.projeto, ops[qual]));
        semFiltro();
      } else if (e.key === 'ArrowDown' && ops.length) {
        qual = Math.min(qual + 1, ops.length - 1);
        pintaAchados();
      } else if (e.key === 'ArrowUp' && ops.length) {
        qual = Math.max(0, qual - 1);
        pintaAchados();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    },
  });
limpar.hidden = true;
export const el = h(
  'div.lado-c',
  h(
    'header',
    h('h2.proj'),
    h(
      'div.acoes',
      btIcone('file-plus', 'Novo ficheiro', () => criar(pastaSel(), false)),
      btIcone('folder-plus', 'Nova pasta', () => criar(pastaSel(), true)),
      btIcone('refresh-cw', 'Atualizar', () => recarregar()),
      btIcone('minus', 'Recolher tudo', () => {
        abertas.clear();
        desenhar();
      }),
    ),
  ),
  cab,
  h('div.p-cx.ex-f', h('label.filtra', icone('search', 14), filtro, limpar)),
  achados,
  arv,
);
// ---------- procurar pelo nome ----------
let indice: Promise<string[]> | null = null,
  vez = 0,
  ops: string[] = [],
  qual = 0;
const pintaAchados = () => {
  achados.replaceChildren(
    ...(ops.length
      ? ops.map((f, i) =>
          h(
            'div.no' + (i === qual ? '.sel' : ''),
            {
              role: 'option',
              'aria-selected': String(i === qual),
              title: f,
              style: { '--p': '0' },
              onclick: () => {
                qual = i;
                pintaAchados();
                abrir(junto(app.projeto, f), { previa: true, focar: false });
              },
              ondblclick: () => abrir(junto(app.projeto, f)),
            },
            iconeFicheiro(base(f), false) || icone('file', 15),
            h('span.nm', base(f)),
            h('span.dir', f.slice(0, -base(f).length - 1)),
          ),
        )
      : [h('p.mudo.pad', 'Nenhum ficheiro com esse nome')]),
  );
  achados.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
};
async function filtrar() {
  const q = filtro.value.trim(),
    n = ++vez;
  limpar.hidden = !q;
  achados.hidden = !q;
  arv.hidden = !!q;
  if (!q || !app.projeto) {
    indice = null;
    if (!q) revelar();
    return;
  }
  indice ||= api('/api/fs/indice' + qs({ c: app.projeto })).catch(() => []);
  const l = await indice;
  if (n !== vez) return;
  ops = l
    .map(f => [pontua(q, f), f] as const)
    .filter(x => x[0] >= 0)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 100)
    .map(x => x[1]);
  qual = 0;
  pintaAchados();
}
const semFiltro = () => {
  filtro.value = '';
  filtrar();
};
/** Abre as pastas até ao ficheiro ativo e mostra-o na lista. */
export async function revelar() {
  const c = editorAtivo()?.caminho || grupos.atual?.ativa?.ficheiro;
  if (!c || app.def.seguir === false || filtro.value || !c.startsWith(app.projeto + '/')) return;
  const falta: string[] = [];
  for (let d = pasta(c); d.length > app.projeto.length; d = pasta(d)) if (!abertas.has(d)) falta.unshift(d);
  if (falta.length) {
    falta.forEach(d => abertas.add(d));
    await Promise.all(falta.map(carregar));
    desenhar();
    app.guarda('abertas:' + app.projeto, [...abertas].slice(0, 200));
    emitir('pastas');
  }
  if ((editorAtivo()?.caminho || grupos.atual?.ativa?.ficheiro) !== c) return;
  marcar(c, true);
}

async function carregar(d: string) {
  try {
    filhos.set(d, await api('/api/fs/listar' + qs({ c: d })));
  } catch {
    filhos.delete(d);
    abertas.delete(d);
  }
}
export async function recarregar() {
  await Promise.all([app.projeto, ...abertas].map(carregar));
  desenhar();
}
export async function iniciar() {
  filtro.value = '';
  limpar.hidden = achados.hidden = true;
  arv.hidden = false;
  indice = null;
  ultimo = '';
  filhos.clear();
  abertas = new Set(app.def['abertas:' + app.projeto] || []);
  sel = '';
  el.querySelector('.proj')!.textContent = app.projeto ? base(app.projeto) : 'Sem pasta';
  if (app.projeto) await recarregar();
  else arv.replaceChildren();
  emitir('pastas');
}
export const pastasVisiveis = () => [app.projeto, ...abertas];
const pastaSel = () => (sel ? (ehPasta(sel) ? sel : pasta(sel)) : app.projeto);
const ehPasta = (p: string) => !!filhos.get(pasta(p))?.find(n => n.nome === base(p))?.pasta;
let linhas: { p: string; n: No }[] = [];
function desenhar() {
  if (!app.projeto) return;
  linhas = [];
  const topo = arv.scrollTop,
    frag = document.createDocumentFragment(),
    g = estadoGit;
  const ver = (d: string, prof: number) => {
    for (const n of filhos.get(d) || []) {
      const p = junto(d, n.nome),
        ab = n.pasta && abertas.has(p),
        st = g.ficheiros.get(p) || (n.pasta && g.pastas.has(p) ? 'pasta' : g.ignorado(p) ? 'ign' : '');
      linhas.push({ p, n });
      frag.append(
        h(
          'div.no' + (p === sel ? '.sel' : '') + (st ? '.g-' + st : ''),
          {
            role: 'treeitem',
            'aria-expanded': n.pasta ? String(ab) : null,
            style: { '--p': String(prof) },
            'data-p': p,
            draggable: 'true',
          },
          h('span.seta' + (ab ? '.ab' : ''), n.pasta ? icone('chevron-right', 13) : null),
          iconeFicheiro(n.nome, n.pasta, ab) || icone(n.pasta ? 'folder' : 'file', 15),
          h('span.nome', n.nome),
          st && st !== 'pasta' && st !== 'ign' ? h('span.let', st) : null,
        ),
      );
      if (ab) ver(p, prof + 1);
    }
  };
  ver(app.projeto, 0);
  arv.replaceChildren(frag);
  arv.scrollTop = topo;
}
async function alternar(p: string) {
  if (abertas.has(p)) abertas.delete(p);
  else {
    abertas.add(p);
    await carregar(p);
  }
  desenhar();
  app.guarda('abertas:' + app.projeto, [...abertas].slice(0, 200));
  emitir('pastas');
}
const noDe = (e: Event) => (e.target as Element).closest('.no') as HTMLElement | null;
function marcar(p: string, centrar = false) {
  sel = p;
  arv.querySelector('.no.sel')?.classList.remove('sel');
  const e = arv.querySelector(`[data-p="${CSS.escape(p)}"]`);
  e?.classList.add('sel');
  if (!e) return;
  const r = e.getBoundingClientRect(),
    a = arv.getBoundingClientRect();
  if (r.top < a.top || r.bottom > a.bottom) e.scrollIntoView({ block: centrar ? 'center' : 'nearest' });
}
arv.addEventListener('click', (e: MouseEvent) => {
  const n = noDe(e);
  if (!n) return;
  const p = n.dataset.p!;
  marcar(p);
  if (ehPasta(p)) alternar(p);
  else abrir(p, { previa: true, focar: false, aoLado: e.ctrlKey });
});
arv.addEventListener('dblclick', (e: MouseEvent) => {
  const n = noDe(e);
  if (n && !ehPasta(n.dataset.p!)) abrir(n.dataset.p!);
});
arv.addEventListener('keydown', (e: KeyboardEvent) => {
  const i = linhas.findIndex(l => l.p === sel),
    l = linhas[i];
  if (e.key === 'ArrowDown') marcar((linhas[i + 1] || l || linhas[0])?.p);
  else if (e.key === 'ArrowUp') marcar((linhas[i - 1] || l || linhas[0])?.p);
  else if (!l) return;
  else if (e.key === 'Enter') l.n.pasta ? alternar(l.p) : abrir(l.p);
  else if (e.key === 'ArrowRight') {
    if (l.n.pasta && !abertas.has(l.p)) alternar(l.p);
  } else if (e.key === 'ArrowLeft') {
    if (abertas.has(l.p)) alternar(l.p);
    else if (pasta(l.p) !== app.projeto) marcar(pasta(l.p));
  } else if (e.key === 'F2') renomear(l.p);
  else if (e.key === 'Delete') apagar(l.p);
  else return;
  e.preventDefault();
  e.stopPropagation();
});
arv.addEventListener('contextmenu', (e: MouseEvent) => {
  const p = noDe(e)?.dataset.p;
  if (p) marcar(p);
  const d = !p ? app.projeto : ehPasta(p) ? p : pasta(p);
  menu(e, [
    ...(p && !ehPasta(p)
      ? [
          { t: 'Abrir ao lado', i: 'columns-2', f: () => abrir(p, { aoLado: true }) },
          ...(eMarkdown(p)
            ? [
                {
                  t: 'Ler formatado',
                  i: 'book-open',
                  f: () => {
                    verMarkdown(p, false);
                  },
                },
              ]
            : []),
          ...(/\.py$/.test(p)
            ? [
                {
                  t: 'Executar com Python',
                  i: 'play',
                  f: () => {
                    novo({ cmd: `${emWindows() ? 'python' : 'python3'} ${aspas(p)}`, titulo: base(p) });
                  },
                },
              ]
            : []),
          '-' as Item,
        ]
      : []),
    { t: 'Novo ficheiro', i: 'file-plus', f: () => criar(d, false) },
    { t: 'Nova pasta', i: 'folder-plus', f: () => criar(d, true) },
    {
      t: 'Abrir terminal aqui',
      i: 'terminal',
      f: () => {
        novo({ cwd: d });
      },
    },
    '-',
    ...(p
      ? ([
          {
            t: 'Copiar caminho',
            i: 'copy',
            f: () => {
              copiar(p);
            },
          },
          {
            t: 'Copiar caminho relativo',
            f: () => {
              copiar(app.rel(p));
            },
          },
          '-',
          { t: 'Mudar o nome', i: 'pencil', k: 'F2', f: () => renomear(p) },
          { t: 'Mover para o lixo', i: 'trash-2', k: 'Del', perigo: true, f: () => apagar(p) },
        ] as Item[])
      : ([
          {
            t: 'Atualizar',
            i: 'refresh-cw',
            f: () => {
              recarregar();
            },
          },
        ] as Item[])),
  ]);
});
let leva = '';
arv.addEventListener('dragstart', (e: DragEvent) => {
  leva = noDe(e)?.dataset.p || '';
  e.dataTransfer!.setData('text/plain', leva);
});
arv.addEventListener('dragover', (e: DragEvent) => {
  if (leva) e.preventDefault();
});
arv.addEventListener('drop', async (e: DragEvent) => {
  e.preventDefault();
  const p = noDe(e)?.dataset.p,
    d = !p ? app.projeto : ehPasta(p) ? p : pasta(p),
    de = leva;
  leva = '';
  if (!de || pasta(de) === d || d === de || d.startsWith(de + '/')) return;
  if (await confirma('Mover', `Mover “${base(de)}” para “${app.rel(d)}”?`, 'Mover', false)) mover(de, junto(d, base(de)));
});
export const aspas = (s: string) => `'${s.replace(/'/g, emWindows() ? `''` : `'\\''`)}'`;
async function mover(de: string, para: string) {
  try {
    await api('/api/fs/mover', { De: de, Para: para });
    await moveu(de, para);
    await recarregar();
    marcar(para);
  } catch (e) {
    erro(e);
  }
}
async function criar(d: string, past: boolean) {
  if (!d) return aviso('Abra primeiro uma pasta.');
  const n = await pergunta(
    past ? 'Nova pasta' : 'Novo ficheiro',
    `Nome, dentro de ${app.rel(d) === d ? base(d) : app.rel(d)}`,
    '',
    'Criar',
  );
  if (!n || !nomeServe(n)) return;
  const p = junto(d, n);
  try {
    await api('/api/fs/criar', { Caminho: p, Pasta: past });
    if (d !== app.projeto) abertas.add(d);
    await recarregar();
    marcar(p);
    if (!past) abrir(p);
  } catch (e) {
    erro(e);
  }
}
async function renomear(p: string) {
  const n = await pergunta('Mudar o nome', 'Novo nome', base(p), 'Mudar');
  if (n && n !== base(p) && nomeServe(n)) mover(p, junto(pasta(p), n));
}
async function apagar(p: string) {
  if (
    !(await confirma('Mover para o lixo', `“${base(p)}” vai para o lixo do sistema. Pode recuperá-lo a partir daí.`, 'Mover para o lixo'))
  )
    return;
  try {
    await api('/api/fs/lixo', { Caminho: p });
    await moveu(p, null);
    await recarregar();
  } catch (e) {
    erro(e);
  }
}
ouvir('disco', (l: string[]) => {
  const ds = new Set(l.map(pasta).filter(d => d === app.projeto || abertas.has(d)));
  if (ds.size) Promise.all([...ds].map(carregar)).then(desenhar);
});
ouvir('criado', recarregar);
ouvir('estadoGit', desenhar);
ouvir('icones', desenhar);
let ultimo = '';
grupos.aoMudar.push(() => {
  const c = grupos.atual?.ativa?.ficheiro || '';
  if (c && c !== ultimo) {
    ultimo = c;
    revelar();
  } else if (!c) ultimo = '';
});
