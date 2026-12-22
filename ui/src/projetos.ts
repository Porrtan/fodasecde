// Gestor de projetos: lista guardada, Docker ao abrir e ligação do frontend ao backend.
import { gb, poucaRam } from './lsp';
import {
  api,
  app,
  aviso,
  base,
  btIcone,
  confirma,
  correr,
  dialogo,
  emitir,
  h,
  icone,
  menu,
  menuDe,
  ouvir,
  pasta,
  tenta,
  vazio,
  type Item,
  legivel,
  deSistema,
} from './util';
import { eng } from './docker';
import { novo } from './terminal';
import { aspas } from './explorador';
import { escolher, pasta as escolherPasta } from './paleta';

export interface Projeto {
  nome: string;
  caminho: string;
}
/** Opções por pasta; valem também para pastas que não estão na lista. */
interface Opcoes {
  docker?: 'nunca' | 'sempre';
  compose?: string;
  backends?: string[];
  semBackend?: boolean;
}
interface Info {
  existe: boolean;
  ramo: string;
  tipo: string;
  icone: string;
  aberto: boolean;
  auto: string;
  compose: string[];
}
const lista = (): Projeto[] => app.def.projetos || [],
  opc = (c: string): Opcoes => app.def.projOpc?.[c] || {},
  curto = legivel;
const infos = async (l: string[]): Promise<Record<string, Info>> => (l.length ? api('/api/projetos/info', { Caminhos: l }) : {});
let inf: Record<string, Info> = {};

/** Aplica a mudança sobre o que está em disco: outra janela pode ter mexido na lista. */
async function muda(f: (l: Projeto[], o: Record<string, Opcoes>) => Projeto[] | void) {
  const d = (await api('/api/estado')).definicoes,
    o = d.projOpc || {},
    l = f(d.projetos || [], o) || d.projetos || [];
  l.sort((a: Projeto, b: Projeto) => a.nome.localeCompare(b.nome, 'pt'));
  await api('/api/definicoes', { projetos: l, projOpc: o });
  app.def.projetos = l;
  app.def.projOpc = o;
  emitir('projetos');
  await atualizar();
}
const porOpc = (c: string, x: Opcoes) =>
  muda((_, o) => {
    o[c] = { ...o[c], ...x };
  });

// ---------- painel ----------
const filtro = h('input.campo', { placeholder: 'Procurar projeto', 'aria-label': 'Procurar projeto', oninput: () => pinta() }),
  cxFiltro = h('div.p-cx', filtro),
  corpo = h('div.p-corpo'),
  topo = h('div.pj-topo');
export const el = h(
  'div.lado-c.projs',
  h(
    'header',
    h('h2', 'Projetos'),
    h(
      'div.acoes',
      btIcone('plus', 'Adicionar outra pasta', () => escolherPasta('Adicionar projeto', c => editar(c))),
    ),
  ),
  topo,
  cxFiltro,
  corpo,
);
export const novaJanela = (c: string) => tenta(() => api('/api/janela/nova', { Caminho: c }));
const recentes = () =>
  (app.def.recentes || []).filter((c: string) => c !== app.projeto && !lista().some(p => p.caminho === c)).slice(0, 6) as string[];

function acoes(p: Projeto, guardado: boolean): Item[] {
  const i = inf[p.caminho],
    c = p.caminho,
    aqui = c === app.projeto;
  return [
    { t: 'Abrir nesta janela', i: 'folder-open', off: aqui || !i?.existe, f: () => emitir('abrirProjeto', c) },
    { t: 'Abrir numa nova janela', i: 'app-window', off: !i?.existe, f: () => novaJanela(c) },
    '-',
    { t: 'Ligar o Docker', i: 'container', off: !i?.compose.length, f: () => levantar(c, true) },
    { t: 'Abrir backend…', i: 'server', off: !i?.existe, f: () => perguntaBackend(c, true) },
    '-',
    guardado ? { t: 'Editar…', i: 'pencil', f: () => editar(c) } : { t: 'Guardar na lista…', i: 'bookmark-plus', f: () => editar(c) },
    {
      t: 'Copiar caminho',
      i: 'copy',
      f: () => {
        navigator.clipboard.writeText(c);
      },
    },
    ...(guardado
      ? ([
          '-',
          {
            t: 'Retirar da lista',
            i: 'x',
            f: () => {
              tenta(() => muda(l => l.filter(x => x.caminho !== c)));
              aviso(`“${p.nome}” saiu da lista. A pasta fica como está.`);
            },
          },
        ] as Item[])
      : []),
  ];
}
function linha(p: Projeto, guardado = true) {
  const i = inf[p.caminho],
    falta = i && !i.existe,
    aqui = p.caminho === app.projeto,
    abre = (e: MouseEvent) => {
      if (falta) return editar(p.caminho);
      if (e.ctrlKey || e.metaKey || e.button === 1) return novaJanela(p.caminho);
      if (!aqui) emitir('abrirProjeto', p.caminho);
    };
  return h(
    'div.pj' + (aqui ? '.on' : '') + (falta ? '.falta' : ''),
    { oncontextmenu: (e: MouseEvent) => menu(e, acoes(p, guardado)) },
    h(
      'button.pj-b',
      {
        title: `${curto(p.caminho)}${i?.ramo ? `\nRamo: ${i.ramo}` : ''}${i?.aberto ? '\nAberto noutra janela' : ''}${aqui || falta ? '' : '\nCtrl+clique abre numa nova janela'}`,
        'aria-current': aqui ? 'true' : null,
        onclick: abre,
        onauxclick: (e: MouseEvent) => {
          if (e.button === 1) abre(e);
        },
      },
      i?.icone ? h('img.fw', { src: `/static/fw/${i.icone}.svg`, width: 18, height: 18, alt: '' }) : icone('folder', 18),
      h(
        'span.pj-t',
        h('b', p.nome),
        h('small', falta ? 'Pasta não encontrada' : i?.ramo ? [icone('git-branch', 12), h('span', i.ramo)] : i ? 'Sem git' : '…'),
      ),
      aqui ? icone('check', 14) : null,
    ),
    h(
      'span.pj-ac',
      falta ? null : btIcone('app-window', 'Abrir numa nova janela', () => novaJanela(p.caminho), 14),
      guardado
        ? btIcone('pencil', 'Editar', () => editar(p.caminho), 14)
        : btIcone('bookmark-plus', 'Guardar na lista', () => editar(p.caminho), 14),
      btIcone('ellipsis', 'Mais ações', e => menuDe(e, acoes(p, guardado)), 14),
    ),
  );
}
function pinta() {
  const l = lista(),
    f = filtro.value.trim().toLowerCase(),
    serve = (p: Projeto) => !f || (p.nome + p.caminho + (inf[p.caminho]?.ramo || '')).toLowerCase().includes(f),
    y = corpo.scrollTop,
    r = recentes()
      .map(c => ({ nome: base(c), caminho: c }))
      .filter(serve),
    v = l.filter(serve);
  cxFiltro.hidden = l.length < 8 && !f;
  const guardar = app.projeto && !l.some(p => p.caminho === app.projeto);
  topo.replaceChildren(
    ...(guardar
      ? [
          h(
            'button.bt.primario',
            { onclick: () => editar(app.projeto) },
            icone('bookmark-plus', 14),
            h('span', `Guardar “${base(app.projeto)}”`),
          ),
        ]
      : []),
  );
  corpo.replaceChildren(
    ...(l.length
      ? v.length || r.length
        ? v.map(p => linha(p))
        : [h('p.mudo.pad', 'Nada corresponde à procura.')]
      : [h('p.mudo.pad', 'Guarde os projetos em que trabalha para trocar entre eles com um clique.')]),
    ...(r.length ? [h('h3.pj-h', 'Abertos há pouco'), ...r.map(p => linha(p, false))] : []),
  );
  corpo.scrollTop = y;
}
let vez = 0;
export async function atualizar() {
  const n = ++vez,
    r = await infos([...new Set([app.projeto, ...lista().map(p => p.caminho), ...recentes()].filter(Boolean))]).catch(() => null);
  if (!r || n !== vez) return;
  inf = r;
  pinta();
  emitir('projetosInfo');
}
export const ramoDe = (c: string) => inf[c]?.ramo || '';
/** Relê a lista do disco, para acompanhar o que se guardou noutra janela. */
async function reler() {
  if (!el.isConnected) return;
  const d = (await api('/api/estado').catch(() => null))?.definicoes;
  if (!d) return;
  for (const k of ['projetos', 'projOpc', 'recentes']) app.def[k] = d[k];
  atualizar();
}
export function ver() {
  pinta();
  reler();
}
addEventListener('focus', reler);
ouvir('estadoGit', () => {
  if (el.isConnected) atualizar();
});

export function trocar() {
  const op = (p: Projeto) => ({
    t: p.nome,
    s: [ramoDe(p.caminho), curto(pasta(p.caminho))].filter(Boolean).join('   '),
    i: p.caminho === app.projeto ? 'check' : 'folder',
    f: () => {
      if (p.caminho !== app.projeto) emitir('abrirProjeto', p.caminho);
    },
  });
  escolher('Mudar de projeto', [
    ...lista().map(op),
    ...recentes().map(c => op({ nome: base(c), caminho: c })),
    { t: 'Abrir outra pasta', i: 'folder-open', f: () => escolherPasta('Abrir pasta', c => emitir('abrirProjeto', c)) },
  ]);
}

// ---------- guardar e editar ----------
export async function editar(c: string) {
  const ja = lista().find(p => p.caminho === c),
    raiz =
      /^(portal|frontend|backend|front|back|api|app|web|src)$/i.test(base(c)) && c.startsWith(app.casa + '/') && pasta(c) !== app.casa
        ? c
            .slice(app.casa.length + 1)
            .split('/')
            .filter(x => !/^(www|projetos|projects|src|html)$/i.test(x))
            .slice(0, 2)
            .join(' ')
        : '';
  const nome = h('input.campo', { value: ja?.nome || raiz || base(c), spellcheck: 'false' }),
    cam = h('input.campo', { value: curto(c), spellcheck: 'false' }),
    extra = h('div'),
    o = opc(c);
  let docker: any,
    comp: any,
    back: any,
    atual = c;
  const real = () =>
    deSistema(cam.value.trim())
      .replace(/^~(?=\/|$)/, app.casa)
      .replace(/(.)\/+$/, '$1');
  async function detalhes() {
    const d = real(),
      i = (await infos([d]).catch(() => ({}) as any))[d] as Info | undefined;
    if (real() !== d) return;
    atual = d;
    docker = comp = back = null;
    if (!i?.existe) return extra.replaceChildren(h('p.mudo', 'Esta pasta não existe.'));
    const rel = (f: string) => (f.startsWith(d + '/') ? f.slice(d.length + 1) : curto(f));
    extra.replaceChildren(
      ...([
        i.compose.length
          ? h(
              'label.lab',
              'Docker',
              (docker = h(
                'select.campo',
                [
                  ['', 'Como nas Definições'],
                  ['sempre', 'Ligar sempre ao abrir'],
                  ['nunca', 'Nunca ligar nem perguntar'],
                ].map(([v, t]) => h('option', { value: v, selected: v === (o.docker || '') }, t)),
              )),
            )
          : null,
        i.compose.length > 1 || (i.compose.length && !i.auto)
          ? h(
              'label.lab',
              'Ficheiro do Docker',
              (comp = h(
                'select.campo',
                h('option', { value: '' }, i.auto ? `Automático (${rel(i.auto)})` : 'Nenhum'),
                i.compose.map(f => h('option', { value: f, selected: f === o.compose }, rel(f))),
              )),
            )
          : null,
        i.tipo === 'front'
          ? h(
              'label.lab',
              'Backend',
              (back = h(
                'select.campo',
                [
                  ['', 'Perguntar ao abrir'],
                  ['nao', 'Não perguntar'],
                ].map(([v, t]) => h('option', { value: v, selected: v === (o.semBackend ? 'nao' : '') }, t)),
              )),
            )
          : null,
      ].filter(Boolean) as Node[]),
    );
  }
  cam.addEventListener('change', detalhes);
  await detalhes();
  const r = await dialogo(
    ja ? 'Editar projeto' : 'Guardar projeto',
    [
      h('label.lab', 'Nome', nome),
      h(
        'div.lab',
        'Pasta',
        h(
          'div.pj-pasta',
          cam,
          h(
            'button.bt',
            {
              type: 'button',
              onclick: () =>
                escolherPasta(
                  'Pasta do projeto',
                  x => {
                    cam.value = curto(x);
                    detalhes();
                  },
                  pasta(real()),
                ),
            },
            'Escolher',
          ),
        ),
      ),
      extra,
    ],
    [
      [
        'Guardar',
        () => {
          if (!nome.value.trim()) {
            nome.focus();
            return;
          }
          return true;
        },
        'primario',
      ],
    ],
    440,
  );
  if (!r) return;
  const d = real(),
    n = nome.value.trim();
  await tenta(async () => {
    if (!(await infos([d]))[d].existe) throw new Error(`A pasta “${curto(d)}” não existe.`);
    if (d !== c && lista().some(p => p.caminho === d)) throw new Error('Essa pasta já está na lista.');
    const mesmo = atual === d;
    await muda((l, op) => {
      const x: Opcoes = { ...op[c] };
      if (mesmo) {
        if (docker) {
          delete x.docker;
          if (docker.value) x.docker = docker.value;
        }
        if (comp) {
          delete x.compose;
          if (comp.value) x.compose = comp.value;
        }
        if (back) x.semBackend = back.value === 'nao';
      }
      if (d !== c) delete op[c];
      op[d] = x;
      return [...l.filter(p => p.caminho !== c && p.caminho !== d), { nome: n, caminho: d }];
    });
    aviso(`“${n}” ${ja ? 'atualizado' : 'guardado nos projetos'}.`);
  });
}

// ---------- Docker ----------
interface Ct {
  Id: string;
  Names: string[];
  State: string;
  Ports: { PublicPort?: number }[];
  Labels: Record<string, string>;
}
const nomeCt = (c: Ct) => c.Names[0].slice(1),
  L = 'com.docker.compose.',
  dentroDe = (a: string, b: string) => (a + '/').startsWith(b + '/');
const aSubir = new Set<string>();
/** Liga os contentores do projeto. Nunca substitui os de outro projeto nem lhe tira portas sem perguntar. */
export async function levantar(c: string, pedido = false) {
  if (aSubir.has(c)) return;
  aSubir.add(c);
  try {
    await sobe(c, pedido);
  } catch (e: any) {
    aviso(`Docker de “${app.nome(c)}”: ${e.message}`, 'erro', [['Tentar de novo', () => levantar(c, true)]]);
  } finally {
    aSubir.delete(c);
  }
}
/** O que fazer ao abrir: a escolha do projeto manda sobre a das Definições. */
const modoDocker = (o: Opcoes) => o.docker || ({ true: 'sempre', false: 'nunca' } as any)[String(app.def.dockerAuto)] || 'perguntar';
let perguntaDk: HTMLElement | null = null;
async function sobe(c: string, pedido: boolean) {
  perguntaDk?.remove();
  perguntaDk = null;
  const o = opc(c),
    nome = app.nome(c);
  if (!pedido && modoDocker(o) === 'nunca') return;
  const i = (await infos([c]))[c];
  if (!i?.compose.length) return;
  const f = o.compose && i.compose.includes(o.compose) ? o.compose : i.auto;
  if (!f) {
    if (pedido || i.compose.some(x => !/(^|[/.-])(ci|prod|production|staging|integration)([/.-]|$)/i.test(x.slice(pasta(c).length))))
      aviso(`“${nome}” tem ficheiros Docker, mas nenhum com o nome habitual.`, 'info', [
        ['Escolher', () => editar(c)],
        ['Não usar', () => porOpc(c, { docker: 'nunca' })],
      ]);
    return;
  }
  let todos: Ct[];
  try {
    todos = await eng('containers/json?all=1');
  } catch {
    throw new Error('o Docker não está a responder.');
  }
  // Sem -f quando o nome é o habitual, para o compose juntar também o ficheiro override.
  const dir = pasta(f),
    args = /^(docker-)?compose\.ya?ml$/.test(base(f)) ? [] : ['-f', f],
    r = await correr('docker', ['compose', ...args, 'config', '--format', 'json'], dir);
  if (r.cod)
    throw new Error(
      r.err
        .trim()
        .split('\n')
        .filter(l => !/level=warning/.test(l))
        .pop() || 'o ficheiro compose tem erros.',
    );
  const cfg = JSON.parse(r.out),
    sv: Record<string, any> = cfg.services || {},
    nomes = Object.keys(sv);
  if (!nomes.length) return;
  const meu = (x: Ct) => {
    const w = x.Labels?.[L + 'project.working_dir'];
    return !!w && (dentroDe(w, dir) || dentroDe(dir, w));
  };
  const grupos = new Map<string, Ct[]>();
  for (const x of todos)
    if (meu(x) && nomes.includes(x.Labels[L + 'service'])) {
      const g = x.Labels[L + 'project'];
      grupos.set(g, [...(grupos.get(g) || []), x]);
    }
  const lig = (l: Ct[]) => l.filter(x => x.State === 'running').length,
    conta = (l: Ct[]) => new Set(l.map(x => x.Labels[L + 'service'])).size;
  // Se mudou o nome do projeto compose, há dois grupos: serve o que tem mais contentores ligados.
  const [g, meus] = [...grupos].sort(
    ([a, x], [b, y]) => lig(y) - lig(x) || conta(y) - conta(x) || +(b === cfg.name) - +(a === cfg.name),
  )[0] || [cfg.name, [] as Ct[]];
  const parados = meus.filter(x => x.State !== 'running'),
    faltam = nomes.filter(n => !meus.some(x => x.Labels[L + 'service'] === n));
  if (!parados.length && !faltam.length) {
    if (pedido) aviso(`O Docker de “${nome}” já está ligado.`);
    return;
  }
  // Uma tarefa que já terminou bem (migração, instalação) não se repete a cada abertura.
  const ligar = parados.filter(
    x =>
      pedido || !(sv[x.Labels[L + 'service']].restart || 'no').startsWith('no') || !/^Exited \(0\)/.test((x as any).Status) || !lig(meus),
  );
  if (!ligar.length && !faltam.length) return;
  const nServ = [...ligar.map(x => x.Labels[L + 'service']), ...faltam],
    portas = new Set(nServ.flatMap(n => (sv[n].ports || []).map((p: any) => +p.published)).filter(Boolean));
  const ocupa = todos.filter(
    x => x.State === 'running' && !meus.includes(x) && x.Ports.some(p => p.PublicPort && portas.has(p.PublicPort)),
  );
  if (!pedido && modoDocker(o) === 'perguntar') {
    if (app.projeto !== c) return;
    perguntaDk = aviso(`“${nome}” usa Docker (${nServ.slice(0, 4).join(', ')}${nServ.length > 4 ? '…' : ''}). Ligar agora?`, 'info', [
      ['Ligar', () => levantar(c, true)],
      [
        'Ligar sempre',
        () => {
          porOpc(c, { docker: 'sempre' });
          levantar(c, true);
        },
      ],
      ['Nunca perguntar', () => porOpc(c, { docker: 'nunca' })],
    ]);
    return;
  }
  const r0 = pedido ? null : await poucaRam();
  if (r0) {
    aviso(`Pouca RAM no computador (${gb(r0.livre)} disponíveis). Não liguei o Docker de “${nome}”.`, 'info', [
      ['Ligar mesmo assim', () => levantar(c, true)],
      ['Está bem', () => {}],
    ]);
    return;
  }
  const choque = faltam.length
    ? todos.filter(x => x.Labels?.[L + 'project'] === g && !meu(x) && faltam.includes(x.Labels[L + 'service']))
    : [];
  if (choque.length) {
    const outro = choque[0].Labels[L + 'project.working_dir'],
      proprio = (base(dir) === 'docker' ? base(pasta(dir)) : base(dir)).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (
      !(await confirma(
        'Nome do Docker repetido',
        `“${nome}” e ${curto(outro)} usam o mesmo nome no Docker (“${g}”). Se ligasse assim, ${choque.map(nomeCt).join(', ')} seria substituído. Posso criar os contentores de “${nome}” com o nome “${proprio}”; volumes já criados com o nome antigo não são usados.`,
        `Criar como “${proprio}”`,
        false,
      ))
    )
      return;
    if (await libertar()) criar(proprio);
    return;
  }
  if (await libertar()) {
    if (faltam.length) criar(g);
    else await arranca();
  }

  async function libertar() {
    if (!ocupa.length) return true;
    const ps = [...portas].filter(p => ocupa.some(x => x.Ports.some(y => y.PublicPort === p)));
    if (
      !(await confirma(
        'Porta ocupada',
        `Para ligar o Docker de “${nome}” ${ps.length > 1 ? `são precisas as portas ${ps.join(', ')}, usadas` : `é precisa a porta ${ps[0]}, usada`} por ${ocupa.map(nomeCt).join(', ')}. Quer parar ${ocupa.length > 1 ? 'esses contentores' : 'esse contentor'} primeiro?`,
        'Parar e continuar',
        false,
      ))
    )
      return false;
    await Promise.all(ocupa.map(x => eng(`containers/${x.Id}/stop`, 'POST')));
    return true;
  }
  async function arranca() {
    // Primeiro as dependências (base de dados), depois quem precisa delas.
    const ordem: string[] = [],
      vai = (n: string) => {
        if (!sv[n] || ordem.includes(n)) return;
        ordem.push(n);
        const d = Object.keys(sv[n].depends_on || {});
        ordem.splice(ordem.indexOf(n), 1);
        d.forEach(x => {
          if (x !== n) vai(x);
        });
        if (!ordem.includes(n)) ordem.push(n);
      };
    nServ.forEach(vai);
    const l = [...ligar].sort((a, b) => ordem.indexOf(a.Labels[L + 'service']) - ordem.indexOf(b.Labels[L + 'service']));
    try {
      for (const x of l) await eng(`containers/${x.Id}/${x.State === 'paused' ? 'unpause' : 'start'}`, 'POST');
    } catch (e: any) {
      return aviso(`Docker de “${nome}”: ${e.message}`, 'erro', [['Voltar a criar', () => criar(g)]]);
    }
    aviso(`Docker de “${nome}” ligado: ${l.map(x => x.Labels[L + 'service']).join(', ')}.`);
    emitir('docker');
  }
  function criar(p: string) {
    novo({
      cmd: `docker compose -p ${aspas(p)} ${args.map(aspas).join(' ')} up -d`,
      cwd: dir,
      titulo: `Docker: ${nome}`,
      fechaOk: true,
      aoFim: n => {
        emitir('docker');
        aviso(n ? `O Docker de “${nome}” não arrancou. Veja o erro no terminal.` : `Docker de “${nome}” ligado.`, n ? 'erro' : 'info');
      },
    });
  }
}

// ---------- backend de um frontend ----------
interface Back {
  caminho: string;
  ramo: string;
  icone: string;
  aberto: boolean;
  mesmo: boolean;
}
export async function perguntaBackend(c: string, pedido = false) {
  const o = opc(c);
  if (!pedido && (o.semBackend || app.def.perguntaBackend === false)) return;
  if (!pedido && (await infos([c]))[c]?.tipo !== 'front') return;
  const conhecidos = [...lista().map(p => p.caminho), ...(app.def.recentes || [])],
    l: Back[] = await api('/api/projetos/backends', { Caminho: c, Conhecidos: conhecidos }),
    sel = new Set(o.backends || []);
  if (!pedido && app.projeto !== c) return;
  for (const b of sel)
    if (!l.some(x => x.caminho === b)) {
      const i = (await infos([b]))[b];
      if (i.existe) l.push({ caminho: b, ramo: i.ramo, icone: i.icone, aberto: i.aberto, mesmo: false });
      else sel.delete(b);
    }
  // Sugere o que está no mesmo repositório; os outros só depois de os ter escolhido uma vez.
  if (!sel.size) {
    const m = l.filter(b => b.mesmo);
    if (m.length === 1) sel.add(m[0].caminho);
  }
  if (!pedido && sel.size && [...sel].every(b => l.find(x => x.caminho === b)?.aberto)) return;
  l.sort((a, b) => +sel.has(b.caminho) - +sel.has(a.caminho));
  const nao = h('input', { type: 'checkbox' }),
    cx = h('div.pj-back');
  const pintaL = () =>
    cx.replaceChildren(
      ...(l.length
        ? l.map(b =>
            h(
              'label',
              { title: curto(b.caminho) },
              h('input', {
                type: 'checkbox',
                checked: sel.has(b.caminho),
                onchange: (e: any) => {
                  e.target.checked ? sel.add(b.caminho) : sel.delete(b.caminho);
                  estado();
                },
              }),
              h(
                'span.pj-t',
                h('b', app.nome(b.caminho)),
                h(
                  'small',
                  b.aberto ? 'Já aberto noutra janela' : b.ramo ? [icone('git-branch', 12), h('span', b.ramo)] : curto(pasta(b.caminho)),
                ),
              ),
              h('small.mudo', b.mesmo ? 'mesmo repositório' : curto(pasta(b.caminho))),
            ),
          )
        : [vazio('server', 'Não encontrei nenhum backend', 'Escolha a pasta onde ele está.')]),
    );
  const estado = () =>
    setTimeout(() =>
      cx
        .closest('dialog')
        ?.querySelectorAll('.fim .bt:not(:first-child)')
        .forEach((b: any) => {
          b.disabled = !sel.size;
        }),
    );
  pintaL();
  estado();
  const r = await dialogo<string>(
    'Abrir também o backend?',
    [
      h('p', `“${app.nome(c)}” é um projeto de frontend.`),
      cx,
      h(
        'button.bt',
        {
          type: 'button',
          onclick: () =>
            escolherPasta('Pasta do backend', x => {
              if (!l.some(b => b.caminho === x)) l.unshift({ caminho: x, ramo: '', icone: '', aberto: false, mesmo: false });
              sel.add(x);
              pintaL();
              estado();
            }),
        },
        icone('folder-open', 14),
        'Outra pasta',
      ),
      pedido ? null : h('label.pj-nao', nao, 'Não voltar a perguntar neste projeto'),
    ],
    [
      ['Só ligar o Docker', () => 'docker'],
      ['Abrir noutra janela', () => 'abrir', 'primario'],
    ],
    480,
    pedido ? 'Cancelar' : 'Agora não',
  );
  const muda1: Opcoes = {};
  if (nao.checked) muda1.semBackend = true;
  if (r) muda1.backends = [...sel];
  if (Object.keys(muda1).length) await tenta(() => porOpc(c, muda1));
  if (!r) return;
  for (const b of sel)
    if (r === 'docker') await levantar(b, true);
    else if (!l.find(x => x.caminho === b)?.aberto) await novaJanela(b); // a janela nova liga o Docker dela
}
/** Depois de o projeto abrir. */
export async function aoAbrir() {
  const c = app.projeto;
  atualizar();
  if (!c) return;
  levantar(c);
  await perguntaBackend(c).catch(() => {});
}
