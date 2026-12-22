// Barra lateral do Git: ramo atual, mensagem, alterações, gráfico, ramos, stashes, etiquetas e remotos.
import {
  api,
  app,
  aviso,
  base,
  btIcone,
  correr,
  dialogo,
  espera,
  h,
  haQuanto,
  icone,
  junto,
  menu,
  menuDe,
  ouvir,
  qs,
  vazio,
  type Item,
} from './util';
import { abrir, abrirDif } from './editor';
import { divisoria } from './grupos';
import { verificar, idioma } from './ortografia';
import { iconeFicheiro } from './tema';
import * as G from './git';
import { abrirGrafico, criarGrafico, leNomes, listaAlt } from './gitgrafico';
type F = G.F;
const NOMES: Record<string, string> = {
  N: 'Novo',
  C: 'Em conflito',
  A: 'Adicionado',
  M: 'Modificado',
  D: 'Eliminado',
  R: 'Com outro nome',
  T: 'Tipo alterado',
};
const abaixo = (e: MouseEvent, l: Item[]) => menuDe(e, l),
  para = (f: () => void) => (e: Event) => {
    e.stopPropagation();
    f();
  };

// ---------- mensagem e commit ----------
const msg = h('textarea.campo', { rows: 1, placeholder: 'Mensagem do commit', spellcheck: 'false', 'aria-label': 'Mensagem do commit' }),
  rev = h('div.rev');
const cresce = () => {
  msg.style.height = 'auto';
  msg.style.height = Math.max(58, Math.min(msg.scrollHeight + 2, 190)) + 'px';
};
const escreve = (t: string) => {
  msg.value = t;
  cresce();
  rever();
  pintaBotao();
};
const rever = espera(500, async () => {
  if (app.def.ortografia === false || !msg.value.trim()) return rev.replaceChildren();
  const t = msg.value,
    f = await verificar([{ de: 0, t }]).catch(() => []);
  if (t !== msg.value) return;
  const vistas = new Set<string>(),
    l = f.filter(x => {
      const k = x.palavra.toLowerCase();
      return !vistas.has(k) && vistas.add(k);
    });
  rev.replaceChildren(
    ...(l.length
      ? ([
          h('span.mudo', 'Rever:'),
          ...l.slice(0, 6).map(x =>
            h(
              'button',
              {
                title: x.nota,
                onclick: async (e: MouseEvent) => {
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect(),
                    op: string[] = x.troca
                      ? [x.troca]
                      : await api('/api/ortografia/sugestoes' + qs({ p: x.palavra, i: idioma() })).catch(() => []);
                  menu({ clientX: r.left, clientY: r.bottom + 3 }, [
                    ...(op.length
                      ? op.slice(0, 6).map(s => ({
                          t: s,
                          f: () => {
                            if (msg.value.slice(x.de, x.ate) === x.palavra) escreve(msg.value.slice(0, x.de) + s + msg.value.slice(x.ate));
                          },
                        }))
                      : [{ t: 'Sem sugestões', off: true }]),
                    ...(x.troca
                      ? []
                      : [
                          '-' as const,
                          {
                            t: `Juntar “${x.palavra}” ao dicionário`,
                            i: 'plus',
                            f: async () => {
                              await api('/api/ortografia/aprender', { Palavra: x.palavra });
                              (await import('./ortografia')).esquecer();
                              rever();
                            },
                          },
                        ]),
                  ]);
                },
              },
              x.palavra,
            ),
          ),
          l.length > 6 ? h('span.mudo', `e mais ${l.length - 6}`) : null,
        ].filter(Boolean) as Node[])
      : []),
  );
});
msg.addEventListener('input', () => {
  cresce();
  rever();
  pintaBotao();
});
msg.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    commit();
  }
});
ouvir('mensagemGit', (t: string) => {
  if (!msg.value.trim()) escreve(t);
});
async function commit(modo: any = '', depois?: () => void) {
  if (!msg.value.trim() && modo !== 'emenda') msg.focus();
  if (await G.commit(msg.value, modo)) {
    escreve('');
    depois?.();
  }
}
const botao = h('div.divide');
let opAnt = '';
function pintaBotao() {
  const e = G.estadoGit,
    n = e.prep.length,
    ha = n + e.mud.length + e.conf.length,
    texto = !!msg.value.trim();
  let t: any = 'Nada para guardar',
    f: () => void = () => {},
    off = true,
    i = 'check';
  if (e.op && e.op !== 'merge') {
    t = e.conf.length ? 'Resolva os conflitos' : 'Continuar';
    off = !!e.conf.length;
    f = () => {
      G.continuar();
    };
  } else if (ha || e.op) {
    t = n ? `Commit de ${n} ficheiro${n > 1 ? 's' : ''}` : e.op ? 'Concluir a junção' : 'Commit de tudo';
    off = !!e.conf.length;
    f = () => commit();
  } else if (!e.solto && e.cabeca && e.cabeca !== '(initial)' && !e.upstream && G.refs.remotos.length) {
    t = 'Publicar ramo';
    i = 'cloud-upload';
    off = false;
    f = () => {
      G.enviar();
    };
  } else if (e.frente || e.atras) {
    t = ['Sincronizar', e.atras ? `${e.atras}↓` : '', e.frente ? `${e.frente}↑` : ''].filter(Boolean).join(' ');
    i = 'refresh-cw';
    off = false;
    f = () => {
      G.sincronizar();
    };
  }
  botao.replaceChildren(
    h(
      'button.bt.primario',
      { disabled: off, onclick: f, title: ha ? 'Ctrl+Enter' + (n ? '' : '. Sem nada preparado, leva tudo') : null },
      icone(i, 14),
      h('span', t),
    ),
    h(
      'button.bt.primario',
      {
        'aria-label': 'Outras formas de commit',
        title: 'Outras formas de commit',
        onclick: (ev: MouseEvent) =>
          abaixo(ev, [
            {
              t: 'Commit e enviar',
              i: 'arrow-up',
              off: !ha,
              f: () => {
                commit('', () => {
                  G.enviar();
                });
              },
            },
            {
              t: 'Commit e sincronizar',
              i: 'refresh-cw',
              off: !ha,
              f: () => {
                commit('', () => {
                  G.sincronizar();
                });
              },
            },
            '-',
            {
              t: 'Commit só do preparado',
              off: !n,
              f: () => {
                commit('preparado');
              },
            },
            {
              t: 'Commit de tudo',
              off: !ha,
              f: () => {
                commit('tudo');
              },
            },
            {
              t: 'Commit assinado (sign-off)',
              off: !ha,
              f: () => {
                commit('assinado');
              },
            },
            '-',
            {
              t: texto ? 'Corrigir o último commit com esta mensagem' : 'Corrigir o último commit (amend)',
              i: 'pencil',
              f: () => {
                commit('emenda');
              },
            },
            {
              t: 'Desfazer o último commit',
              i: 'undo-2',
              f: () => {
                G.desfazerCommit();
              },
            },
          ]),
      },
      icone('chevron-down', 14),
    ),
  );
}

// ---------- alterações ----------
async function dif(f: F, prep: boolean) {
  if (f.x === 'U') return abrir(junto(G.repo, f.c));
  const mostra = (r: string) => correr('git', ['show', r], G.repo).then(r => (r.cod ? '' : r.out)),
    disco = () =>
      api('/api/fs/ler' + qs({ c: junto(G.repo, f.c) }))
        .then(r => r.texto ?? '(ficheiro binário)')
        .catch(() => '');
  const [a, b] = prep
    ? await Promise.all([mostra('HEAD:' + (f.de || f.c)), mostra(':' + f.c)])
    : await Promise.all([f.x === '?' ? '' : mostra(':' + f.c), disco()]);
  abrirDif(
    base(f.c) + (prep ? ' (preparado)' : ' (alterações)'),
    `dif:${prep}:${f.c}`,
    a.replace(/\r\n/g, '\n'),
    b.replace(/\r\n/g, '\n'),
    base(f.c),
    junto(G.repo, f.c),
  );
}
async function blocos(f: F) {
  const t = await G.git(['diff', '--no-color', '--no-ext-diff', '--', f.c]);
  const i = t.indexOf('\n@@') + 1;
  if (!i) return aviso('Não há blocos de texto para preparar.');
  const cabeca = t.slice(0, i),
    hs = t.slice(i).split(/^(?=@@ )/m),
    cs = hs.map(() => h('input', { type: 'checkbox' }));
  const ok = await dialogo(
    'Preparar por blocos',
    h(
      'div.blocos',
      hs.map((b, k) =>
        h(
          'label',
          cs[k],
          h(
            'pre',
            b
              .split('\n')
              .slice(1)
              .map(l => h('div' + (l[0] === '+' ? '.mais' : l[0] === '-' ? '.menos' : ''), l || ' ')),
          ),
        ),
      ),
    ),
    [['Preparar escolhidos', () => true, 'primario']],
    760,
  );
  const esc = hs.filter((_, k) => cs[k].checked);
  if (ok && esc.length) G.faz(['apply', '--cached', '--recount', '--unidiff-zero', '-'], 'Blocos preparados.', cabeca + esc.join(''));
}
const linha = (f: F, prep: boolean) => {
  const n = base(f.c),
    l = prep ? f.x : G.letra(f),
    d = f.c.slice(0, -n.length).replace(/\/$/, ''),
    novo = f.x === '?';
  return h(
    'div.g-f',
    {
      tabindex: 0,
      title: `${f.c}\n${NOMES[l] || l}`,
      onclick: () => dif(f, prep),
      onkeydown: (e: KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') dif(f, prep);
        if (e.key === ' ') {
          e.preventDefault();
          prep ? G.retirar([f]) : G.preparar([f]);
        }
      },
      oncontextmenu: (e: MouseEvent) =>
        menu(e, [
          { t: 'Ver alterações', i: 'git-compare', f: () => dif(f, prep) },
          { t: 'Abrir ficheiro', i: 'file', off: l === 'D', f: () => abrir(junto(G.repo, f.c)) },
          '-',
          ...((prep
            ? [{ t: 'Retirar', i: 'minus', f: () => G.retirar([f]) }]
            : [
                { t: 'Preparar', i: 'plus', f: () => G.preparar([f]) },
                { t: 'Preparar por blocos…', i: 'list-checks', off: novo || l === 'D', f: () => blocos(f) },
              ]) as Item[]),
          { t: 'Histórico do ficheiro', i: 'history', off: novo, f: () => abrirGrafico(f.c) },
          { t: 'Ignorar (.gitignore)', off: !novo, f: () => G.ignorar(f.c) },
          ...((prep
            ? []
            : [
                '-',
                { t: novo ? 'Mover para o lixo' : 'Descartar alterações', i: 'undo-2', perigo: true, f: () => G.descartar([f]) },
              ]) as Item[]),
        ]),
    },
    iconeFicheiro(n, false) || icone('file', 15),
    h('span.nome', n),
    h('span.dir', arvore() ? '' : d),
    h(
      'span.ac',
      prep
        ? btIcone(
            'minus',
            'Retirar',
            para(() => G.retirar([f])),
            14,
          )
        : [
            btIcone(
              'undo-2',
              novo ? 'Mover para o lixo' : 'Descartar',
              para(() => G.descartar([f])),
              14,
            ),
            btIcone(
              'plus',
              'Preparar',
              para(() => G.preparar([f])),
              14,
            ),
          ],
    ),
    h('span.let.l-' + l, l),
  );
};
const arvore = () => !!app.def.gitPastas,
  pastaF = (f: F) => f.c.slice(0, -base(f.c).length - 1);
function porPastas(l: F[], prep: boolean) {
  if (!arvore()) return l.slice(0, 500).map(f => linha(f, prep));
  const m = new Map<string, F[]>();
  for (const f of l.slice(0, 500)) {
    const d = pastaF(f);
    m.set(d, [...(m.get(d) || []), f]);
  }
  return [...m]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([d, fs]) => [
      h(
        'div.g-dir',
        { title: d || 'Raiz do repositório' },
        icone('folder', 14),
        h('span', d || base(G.repo)),
        h(
          'span.ac',
          btIcone(
            prep ? 'minus' : 'plus',
            prep ? 'Retirar a pasta' : 'Preparar a pasta',
            () => (prep ? G.retirar(fs) : G.preparar(fs)),
            14,
          ),
        ),
      ),
      ...fs.map(f => linha(f, prep)),
    ]);
}
const seccao = (t: string, l: F[], prep: boolean, acoes: any[]) =>
  l.length
    ? h(
        'section',
        h('h3', t, h('span.conta', l.length), h('span.acoes', acoes)),
        porPastas(l, prep),
        l.length > 500 ? h('p.mudo.pad', `e mais ${l.length - 500}`) : null,
      )
    : null;
const listas = h('div.g-listas');
function pintaListas() {
  const e = G.estadoGit,
    y = listas.scrollTop;
  const s = [
    e.conf.length
      ? h(
          'section',
          h('h3', 'Conflitos', h('span.conta', e.conf.length)),
          e.conf.map(f =>
            h(
              'div.g-f',
              { onclick: () => abrir(junto(G.repo, f.c)), title: f.c },
              iconeFicheiro(base(f.c), false) || icone('file', 15),
              h('span.nome', base(f.c)),
              h(
                'span.ac.fixo',
                h(
                  'button.bt.mini',
                  { title: 'Ficar com a versão do ramo atual', onclick: para(() => G.ladoConflito(f, '--ours')) },
                  'Nossa',
                ),
                h(
                  'button.bt.mini',
                  { title: 'Ficar com a versão que está a chegar', onclick: para(() => G.ladoConflito(f, '--theirs')) },
                  'Deles',
                ),
                btIcone(
                  'check',
                  'Marcar como resolvido',
                  para(() => G.preparar([f])),
                  14,
                ),
              ),
            ),
          ),
        )
      : null,
    seccao('Preparado', e.prep, true, [btIcone('minus', 'Retirar tudo', () => G.retirar(e.prep), 14)]),
    seccao('Alterações', e.mud, false, [
      btIcone('undo-2', 'Descartar tudo', () => G.descartar(e.mud), 14),
      btIcone('plus', 'Preparar tudo', () => G.faz(['add', '-A']), 14),
    ]),
  ].filter(Boolean) as Node[];
  listas.replaceChildren(...(s.length ? s : [h('p.limpo', icone('check', 14), 'Sem alterações por guardar')]));
  listas.scrollTop = y;
}

// ---------- cabeçalho: onde estou ----------
const topo = h('div.g-topo');
const NOMEOP: Record<string, string> = {
  merge: 'Junção (merge) em curso',
  rebase: 'Rebase em curso',
  'cherry-pick': 'Cherry-pick em curso',
  revert: 'Reversão em curso',
};
function pintaTopo() {
  const e = G.estadoGit,
    nome = e.aRebasear || e.ramo,
    r = G.refs.ramos.find(x => x.atual),
    sujo = e.mud.length + e.prep.length;
  const sub = e.aRebasear
    ? 'Rebase: os commits estão a ser refeitos'
    : e.solto
      ? 'Num commit, fora de qualquer ramo'
      : !e.upstream
        ? G.refs.remotos.length
          ? 'Ainda não publicado'
          : 'Só neste computador'
        : r?.pista === 'gone'
          ? 'O ramo já não existe no servidor'
          : e.frente || e.atras
            ? [e.frente ? `${e.frente} por enviar` : '', e.atras ? `${e.atras} por receber` : ''].filter(Boolean).join(', ')
            : 'Igual ao servidor';
  topo.replaceChildren(
    ...([
      G.repos.length > 1
        ? h(
            'select.campo',
            { 'aria-label': 'Repositório', onchange: (x: any) => G.mudarRepo(x.target.value) },
            G.repos.map(r => h('option', { value: r, selected: r === G.repo }, base(r))),
          )
        : null,
      h(
        'div.g-cartao',
        h(
          'button.g-aqui' + (e.solto && !e.aRebasear ? '.solto' : ''),
          {
            onclick: G.ramos,
            title: `${e.solto ? 'Commit' : 'Ramo atual'}: ${nome}${e.upstream ? `\nLigado a ${e.upstream}` : ''}\nClique para mudar de ramo`,
          },
          icone(e.solto ? 'git-commit-horizontal' : 'git-branch', 16),
          h('span.g-nome', h('b', nome ? nome.split(/(?<=[_\/-])/).flatMap((x, i) => (i ? [h('wbr'), x] : [x])) : '…'), h('small', sub)),
          icone('chevron-down', 14),
        ),
        h(
          'div.g-acoes',
          h(
            'button',
            { onclick: () => G.receber(), title: 'Receber do servidor (pull)' },
            icone('arrow-down', 14),
            h('span.txt-ac', 'Receber'),
            e.atras ? h('b', e.atras) : null,
          ),
          h(
            'button',
            { onclick: () => G.enviar(), title: e.upstream ? 'Enviar para o servidor (push)' : 'Publicar o ramo no servidor' },
            icone('arrow-up', 14),
            h('span.txt-ac', e.upstream || e.solto ? 'Enviar' : 'Publicar'),
            e.frente ? h('b', e.frente) : null,
          ),
          h('button.so', { title: 'Criar ramo', 'aria-label': 'Criar ramo', onclick: () => G.criarRamo() }, icone('git-branch-plus', 15)),
          h(
            'button.so',
            {
              title: sujo ? 'Guardar alterações em stash' : 'Sem alterações para guardar em stash',
              'aria-label': 'Guardar alterações em stash',
              disabled: !sujo,
              onclick: () => G.stash(),
            },
            icone('archive', 15),
          ),
        ),
      ),
      e.op
        ? h(
            'div.faixa',
            h('b', NOMEOP[e.op]),
            h(
              'span',
              e.op === 'rebase' || e.op === 'cherry-pick'
                ? h('button.bt.mini', { onclick: () => G.saltar(), title: 'Saltar este commit' }, 'Saltar')
                : null,
              h('button.bt.mini', { onclick: () => G.cancelar() }, 'Cancelar'),
            ),
          )
        : null,
    ].filter(Boolean) as Node[]),
  );
}

// ---------- separadores: só um à vista; fechados, a barra desce para o fundo ----------
const todos = () => !!app.def.gitTodos,
  graf = criarGrafico({ compacto: true, todos });
const item = (
  ic: string,
  nome: string,
  sub: string,
  l: () => Item[],
  extra: { on?: boolean; ac?: Node[]; tit?: string; clique?: (e: HTMLElement) => void } = {},
) => {
  const e: HTMLElement = h(
    'div.g-f.g-i' + (extra.on ? '.on' : ''),
    {
      tabindex: 0,
      title: extra.tit || nome,
      onclick: (ev: MouseEvent) => (extra.clique ? extra.clique(e) : menu(ev, l())),
      oncontextmenu: (ev: MouseEvent) => menu(ev, l()),
      onkeydown: (ev: KeyboardEvent) => {
        if (ev.key === 'Enter' && ev.target === e) {
          const r = e.getBoundingClientRect();
          extra.clique ? extra.clique(e) : menu({ clientX: r.left + 20, clientY: r.bottom }, l());
        }
      },
    },
    icone(ic, 14),
    h('span.nome', nome),
    h('span.dir', sub),
    extra.ac ? h('span.ac', extra.ac) : null,
  );
  return e;
};
const pista = (p: string) =>
  p === 'gone'
    ? 'já não está no servidor'
    : p
        .replace(/ahead (\d+)/, '$1↑')
        .replace(/behind (\d+)/, '$1↓')
        .replace(',', '');
async function verStash(e: HTMLElement, s: G.Stash) {
  const x = e.nextElementSibling;
  if (x?.classList.contains('p-sub')) return x.remove();
  const ler = (r: string[]) => correr('git', r, G.repo).then(r => (r.cod ? '' : r.out)),
    [a, n] = await Promise.all([
      ler(['diff', '--name-status', '-z', '-M', s.h + '^1', s.h]),
      ler(['ls-tree', '-r', '--name-only', '-z', s.h + '^3']),
    ]);
  if (!e.isConnected || e.nextElementSibling?.classList.contains('p-sub')) return;
  e.after(
    h(
      'div.p-sub',
      listaAlt(
        [
          ...leNomes(a, s.h + '^1', s.h),
          ...n
            .split('\0')
            .filter(Boolean)
            .map(c => ({ s: 'A', c, de: c, antes: '', depois: s.h + '^3' })),
        ],
        'stash',
      ),
    ),
  );
}
const abertos = new Set<string>(),
  procura = h('input.campo', {
    placeholder: 'Procurar ramo ou etiqueta',
    'aria-label': 'Procurar ramo ou etiqueta',
    oninput: () => pintaRamos(),
  }),
  cRamos = h('div.p-corpo'),
  cStash = h('div.p-corpo'),
  ambito = h('button.g-ambito', {
    title: 'Alternar entre o ramo atual e todos os ramos',
    onclick: async () => {
      await app.guarda('gitTodos', !todos());
      pintaTabs();
      graf.carregar();
    },
  });
/** Grupo dobrável dentro dos ramos; fica aberto enquanto se procura. */
function grupo(k: string, nome: string, l: () => HTMLElement[], n: number, ac: Node[]) {
  const a = !!procura.value || abertos.has(k);
  if (procura.value && !n) return [];
  return [
    h(
      'div.g-sub',
      h(
        'button',
        {
          'aria-expanded': String(a),
          onclick: () => {
            abertos.has(k) ? abertos.delete(k) : abertos.add(k);
            pintaRamos();
          },
        },
        icone('chevron-right', 12),
        h('span', nome),
        h('span.conta', n),
      ),
      h('span.ac', ac),
    ),
    ...(a ? l() : []),
  ];
}
function pintaRamos() {
  const q = procura.value.trim().toLowerCase(),
    serve = (n: string) => !q || n.toLowerCase().includes(q),
    y = cRamos.scrollTop,
    loc = G.refs.ramos.filter(r => !r.rem && serve(r.n)).sort((a, b) => +b.atual - +a.atual),
    tags = G.refs.tags.filter(t => serve(t.n));
  const l = [
    ...loc.slice(0, 300).map(r =>
      item(r.atual ? 'check' : 'git-branch', r.n, [pista(r.pista), haQuanto(r.t)].filter(Boolean).join(', '), () => G.menuRamo(r), {
        on: r.atual,
        ac: r.atual ? undefined : [h('button.bt.mini', { onclick: para(() => G.mudarRamo(r.n)) }, 'Mudar')],
      }),
    ),
    ...G.refs.remotos.flatMap(r => {
      const rs = G.refs.ramos.filter(x => x.rem && x.n.startsWith(r.n + '/') && serve(x.n));
      return grupo(
        'r:' + r.n,
        `No servidor (${r.n})`,
        () => rs.slice(0, 300).map(x => item('cloud', x.n.slice(r.n.length + 1), haQuanto(x.t), () => G.menuRamo(x))),
        rs.length,
        [btIcone('ellipsis', `Ações de ${r.n}: ${r.url.replace(/\/\/[^/@]*@/, '//')}`, e => abaixo(e, G.menuRemoto(r)), 14)],
      );
    }),
    ...(G.refs.tags.length
      ? grupo('tags', 'Etiquetas', () => tags.slice(0, 300).map(t => item('tag', t.n, haQuanto(t.t), () => G.menuTag(t.n))), tags.length, [
          btIcone('plus', 'Criar etiqueta', () => G.criarTag(), 14),
        ])
      : []),
  ];
  cRamos.replaceChildren(...(l.length ? l : [h('p.mudo.pad', q ? 'Nada corresponde à procura.' : 'Ainda não há ramos.')]));
  cRamos.scrollTop = y;
}
const pintaStash = () =>
  cStash.replaceChildren(
    ...(G.refs.stashes.length
      ? G.refs.stashes.map(s =>
          item('archive', G.nomeStash(s), haQuanto(s.t), () => G.menuStash(s), {
            tit: s.s + '\nClique para ver os ficheiros',
            clique: e => verStash(e, s),
            ac: [
              btIcone(
                'rotate-ccw',
                'Repor e eliminar (pop)',
                para(() => G.aplicarStash(s, true)),
                14,
              ),
              btIcone(
                'check',
                'Aplicar e manter',
                para(() => G.aplicarStash(s, false)),
                14,
              ),
              btIcone(
                'trash-2',
                'Eliminar',
                para(() => G.apagarStash(s)),
                14,
              ),
            ],
          }),
        )
      : [h('p.mudo.pad', 'Nada guardado em stash.')]),
  );
const TABS: [string, string, () => number, HTMLElement, () => void][] = [
  [
    'grafico',
    'Gráfico',
    () => 0,
    h(
      'div.g-vista',
      h(
        'div.g-ferr',
        ambito,
        h('span.esp'),
        btIcone('crosshair', 'Ir para o commit atual', graf.irCabeca, 14),
        btIcone('maximize-2', 'Abrir o gráfico grande (Ctrl+Alt+G)', () => abrirGrafico(), 13),
      ),
      graf.corpo,
    ),
    () => {
      ambito.replaceChildren(todos() ? 'Todos os ramos' : 'Ramo atual', icone('chevron-down', 12));
    },
  ],
  [
    'ramos',
    'Ramos',
    () => G.refs.ramos.filter(r => !r.rem).length,
    h(
      'div.g-vista',
      h(
        'div.g-ferr',
        procura,
        btIcone('git-branch-plus', 'Criar ramo', () => G.criarRamo(), 15),
      ),
      cRamos,
    ),
    pintaRamos,
  ],
  ['stashes', 'Stashes', () => G.refs.stashes.length, h('div.g-vista', cStash), pintaStash],
];
const tabs = h('div.g-tabs', { role: 'tablist' }),
  area = h('section.g-area', tabs, ...TABS.map(t => t[3]));
const fechada = () => !!app.def.gitFechado,
  tab = () => (TABS.some(t => t[0] === app.def.gitTab) ? app.def.gitTab : 'grafico');
async function escolheTab(k: string) {
  const f = k === tab() && !fechada();
  await Promise.all([app.guarda('gitTab', k), app.guarda('gitFechado', f)]);
  pintaTabs();
}
function pintaTabs() {
  const f = fechada(),
    k = tab(),
    foca = tabs.contains(document.activeElement);
  area.classList.toggle('fechada', f);
  corpo.classList.toggle('so-lista', f);
  puxador.hidden = f;
  tabs.replaceChildren(
    ...TABS.map(([id, nome, n]) =>
      h(
        'button' + (id === k && !f ? '.on' : ''),
        { role: 'tab', 'aria-selected': String(id === k && !f), onclick: () => escolheTab(id) },
        nome,
        n() ? h('span.conta', n()) : null,
      ),
    ),
    h('span.esp'),
    btIcone(f ? 'chevron-up' : 'chevron-down', f ? 'Mostrar' : 'Esconder', () => escolheTab(k), 15),
  );
  TABS.forEach(([id, , , el, pinta]) => {
    el.hidden = f || id !== k;
    if (!el.hidden) pinta();
  });
  if (foca) (tabs.querySelector('.on') || (tabs.lastElementChild as any))?.focus();
}
const barra = h('div.g-anda', { hidden: true }),
  sem = h('div.g-sem', { hidden: true }),
  forma = h('div.g-forma', msg, rev, botao),
  puxador = divisoria(
    'h',
    (d, i) => {
      listas.style.maxHeight = Math.max(34, Math.min(corpo.clientHeight - topo.offsetHeight - forma.offsetHeight - 120, i + d)) + 'px';
    },
    () => listas.offsetHeight,
    () => {},
  ),
  corpo: HTMLElement = h('div.g-corpo', topo, forma, listas, puxador, area);
export const el = h(
  'div.lado-c.git',
  h(
    'header',
    h('h2', 'Controlo de versões'),
    h(
      'div.acoes',
      btIcone('refresh-cw', 'Atualizar', () => G.atualizar(true)),
      btIcone('ellipsis', 'Todas as ações do git', e =>
        G.temRepo()
          ? abaixo(
              e,
              G.menuGit({
                commit,
                porPastas: arvore(),
                alternaPastas: async () => {
                  await app.guarda('gitPastas', !arvore());
                  pintaListas();
                },
              }),
            )
          : abaixo(e, [
              {
                t: 'Clonar repositório…',
                i: 'download',
                f: () => {
                  G.clonar();
                },
              },
            ]),
      ),
    ),
  ),
  barra,
  corpo,
  sem,
);
function desenhar() {
  const tem = G.temRepo();
  corpo.hidden = !tem;
  sem.hidden = tem;
  if (!tem)
    return sem.replaceChildren(
      app.projeto
        ? vazio(
            'git-branch',
            'Sem repositório',
            'Esta pasta ainda não usa git.',
            h('button.bt.primario', { onclick: () => G.criarRepo() }, 'Criar repositório'),
            h('button.bt', { onclick: () => G.clonar() }, 'Clonar…'),
          )
        : vazio('git-branch', 'Abra uma pasta'),
    );
  const op = G.estadoGit.op;
  if (op !== opAnt) {
    opAnt = op;
    if (op)
      G.mensagemPronta().then(t => {
        if (t && !msg.value.trim()) escreve(t);
      });
  }
  pintaTopo();
  pintaBotao();
  pintaListas();
}
ouvir('estadoGit', desenhar);
ouvir('refsGit', pintaTabs);
ouvir('ocupadoGit', (o: boolean) => {
  barra.hidden = !o;
  el.classList.toggle('ocupado', o);
});
new ResizeObserver(() => {
  if (msg.offsetWidth) cresce();
}).observe(forma);
pintaTabs();
