// Git: estado do repositório e todas as operações. A interface está em gitpainel.ts e gitgrafico.ts.
import {
  api,
  app,
  aviso,
  base,
  confirma,
  correr,
  dialogo,
  emitir,
  h,
  haQuanto,
  junto,
  ouvir,
  pergunta,
  qs,
  tenta,
  espera,
  type Item,
} from './util';
import { escolher, pasta as escolherPasta, type Op } from './paleta';

export interface F {
  c: string;
  x: string;
  y: string;
  de?: string;
}
export interface Ramo {
  n: string;
  rem: boolean;
  atual: boolean;
  segue: string;
  pista: string;
  t: number;
  h: string;
}
export interface Stash {
  id: string;
  h: string;
  t: number;
  s: string;
}
export type Operacao = '' | 'merge' | 'rebase' | 'cherry-pick' | 'revert';
interface E {
  raiz: string;
  ramo: string;
  solto: boolean;
  upstream: string;
  frente: number;
  atras: number;
  prep: F[];
  mud: F[];
  conf: F[];
  cabeca: string;
  op: Operacao;
  aRebasear: string;
  ficheiros: Map<string, string>;
  pastas: Set<string>;
  ignorado: (p: string) => boolean;
}
const nada = (): E => ({
  raiz: '',
  ramo: '',
  solto: false,
  upstream: '',
  frente: 0,
  atras: 0,
  prep: [],
  mud: [],
  conf: [],
  cabeca: '',
  op: '',
  aRebasear: '',
  ficheiros: new Map(),
  pastas: new Set(),
  ignorado: () => false,
});
export let estadoGit = nada();
export let repos: string[] = [];
export let repo = '';
let ign: string[] = [],
  dirGit = '',
  dirComum = '';
export const refs = {
  ramos: [] as Ramo[],
  tags: [] as { n: string; t: number }[],
  stashes: [] as Stash[],
  remotos: [] as { n: string; url: string }[],
};
let refsAnt = '';

/** Os últimos comandos, para "Mostrar registo do git". */
const registo: string[] = [];
const S = '\x1f',
  linhas = (t: string) => t.split('\n').filter(Boolean);
export async function git(args: string[], stdin = '') {
  const r = await correr('git', args, repo, stdin);
  if (r.cod)
    throw new Error(
      [r.err, (r.cod && /CONFLICT/.test(r.out)) || !r.err.trim() ? r.out : '']
        .join('\n')
        .trim()
        .replace(/^(error|fatal): /gm, '') || 'o git falhou',
    );
  return r.out;
}
const tentaGit = (args: string[]) =>
  correr('git', args, repo)
    .then(r => (r.cod ? '' : r.out))
    .catch(() => '');

export async function iniciar() {
  estadoGit = nada();
  repos = [];
  repo = '';
  dirGit = dirComum = '';
  if (!app.projeto) return void emitir('estadoGit');
  const topo = async (d: string) => {
    const r = await correr('git', ['rev-parse', '--show-toplevel'], d).catch(() => null);
    return r && !r.cod ? r.out.trim() : '';
  };
  const r = await topo(app.projeto);
  if (r && r !== app.casa) repos.push(r);
  else {
    const fs = (await api('/api/fs/listar' + qs({ c: app.projeto })))
      .filter((e: any) => e.pasta && !/^(node_modules|vendor)$/.test(e.nome))
      .slice(0, 40);
    repos = [
      ...new Set((await Promise.all(fs.map((e: any) => topo(junto(app.projeto, e.nome))))).filter(x => x.startsWith(app.projeto))),
    ] as string[];
  }
  const g = app.def['repo:' + app.projeto];
  repo = repos.includes(g) ? g : repos[0] || '';
  await atualizar(true);
}
export function mudarRepo(r: string) {
  repo = r;
  dirGit = dirComum = '';
  app.guarda('repo:' + app.projeto, r);
  return atualizar(true).then(() => emitir('git'));
}
export async function criarRepo() {
  const r = await correr('git', ['init'], app.projeto);
  r.cod ? aviso(r.err, 'erro') : await iniciar();
}

async function operacao(): Promise<Operacao> {
  if (!dirGit) {
    const r = repo,
      [d = '', m = ''] = linhas(await tentaGit(['rev-parse', '--absolute-git-dir', '--git-common-dir']));
    if (r !== repo) return '';
    dirGit = d.trim();
    dirComum = /^(\/|[A-Za-z]:)/.test(m) ? m.trim() : dirGit;
    if (dirGit) emitir('pastas');
  }
  if (!dirGit) return '';
  const n = new Set((await api('/api/fs/listar' + qs({ c: dirGit })).catch(() => [])).map((e: any) => e.nome));
  return n.has('rebase-merge') || n.has('rebase-apply')
    ? 'rebase'
    : n.has('MERGE_HEAD')
      ? 'merge'
      : n.has('CHERRY_PICK_HEAD')
        ? 'cherry-pick'
        : n.has('REVERT_HEAD')
          ? 'revert'
          : '';
}
async function lerRefs() {
  const [r, s, m] = await Promise.all([
    tentaGit([
      'for-each-ref',
      '--sort=-creatordate',
      `--format=%(refname)${S}%(HEAD)${S}%(upstream:short)${S}%(upstream:track,nobracket)${S}%(creatordate:unix)${S}%(objectname)${S}%(symref)`,
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ]),
    tentaGit(['stash', 'list', `--format=%gd${S}%H${S}%ct${S}%gs`]),
    tentaGit(['remote', '-v']),
  ]);
  const junta = repo + r + s + m;
  if (junta === refsAnt) return;
  refsAnt = junta;
  refs.ramos = [];
  refs.tags = [];
  for (const l of linhas(r)) {
    const [n, a, segue, pista, t, hs, sim] = l.split(S);
    if (sim) continue;
    if (n.startsWith('refs/tags/')) refs.tags.push({ n: n.slice(10), t: +t * 1000 });
    else
      refs.ramos.push({
        n: n.replace(/^refs\/(heads|remotes)\//, ''),
        rem: n.startsWith('refs/remotes/'),
        atual: a === '*',
        segue,
        pista,
        t: +t * 1000,
        h: hs,
      });
  }
  refs.stashes = linhas(s).map(l => {
    const [id, hs, t, x] = l.split(S);
    return { id, h: hs, t: +t * 1000, s: x };
  });
  refs.remotos = linhas(m)
    .filter(l => l.endsWith('(fetch)'))
    .map(l => {
      const [n, u] = l.split('\t');
      return { n, url: u.replace(/ \(fetch\)$/, '') };
    });
  emitir('refsGit');
}
export async function atualizar(tudo = false) {
  if (!repo) {
    estadoGit = nada();
    refsAnt = '';
    refs.ramos = [];
    refs.tags = [];
    refs.stashes = [];
    refs.remotos = [];
    emitir('refsGit');
    return void emitir('estadoGit');
  }
  const meu = repo;
  try {
    const [s, op] = await Promise.all([
      git(['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']),
      operacao(),
      lerRefs(),
      tudo
        ? correr('git', ['ls-files', '-oi', '--exclude-standard', '--directory', '-z'], repo).then(r => {
            ign = r.out
              .split('\0')
              .filter(Boolean)
              .slice(0, 4000)
              .map(x => junto(repo, x.replace(/\/$/, '')));
          })
        : 0,
    ]);
    if (meu !== repo) return;
    const e = nada();
    e.raiz = repo;
    e.op = op;
    const p = s.split('\0');
    for (let i = 0; i < p.length; i++) {
      const l = p[i];
      if (l.startsWith('# branch.oid')) e.cabeca = l.slice(13);
      else if (l.startsWith('# branch.head')) e.ramo = l.slice(14);
      else if (l.startsWith('# branch.upstream')) e.upstream = l.slice(18);
      else if (l.startsWith('# branch.ab')) {
        const m = l.match(/\+(\d+) -(\d+)/)!;
        e.frente = +m[1];
        e.atras = +m[2];
      } else if (l[0] === '1' || l[0] === '2') {
        const cs = l.split(' '),
          f: F = { x: cs[1][0], y: cs[1][1], c: cs.slice(l[0] === '1' ? 8 : 9).join(' ') };
        if (l[0] === '2') f.de = p[++i];
        if (f.x !== '.') e.prep.push(f);
        if (f.y !== '.') e.mud.push(f);
      } else if (l[0] === 'u') e.conf.push({ x: 'U', y: 'U', c: l.split(' ').slice(10).join(' ') });
      else if (l[0] === '?') e.mud.push({ x: '?', y: '?', c: l.slice(2) });
    }
    if (e.ramo === '(detached)') {
      e.solto = true;
      e.ramo = e.cabeca.slice(0, 8);
    }
    for (const f of [...e.prep, ...e.mud, ...e.conf]) {
      const a = junto(repo, f.c);
      e.ficheiros.set(a, letra(f));
      for (let d = a.slice(0, a.lastIndexOf('/')); d.length > repo.length; d = d.slice(0, d.lastIndexOf('/'))) e.pastas.add(d);
    }
    const si = new Set(ign);
    e.ignorado = x => {
      if (si.has(x)) return true;
      for (let d = x; d.length > repo.length; d = d.slice(0, d.lastIndexOf('/'))) if (si.has(d)) return true;
      return false;
    };
    if (op === 'rebase')
      for (const d of ['rebase-merge', 'rebase-apply']) {
        const x = await api('/api/fs/ler' + qs({ c: `${dirGit}/${d}/head-name` })).catch(() => null);
        if (x?.texto) {
          e.aRebasear = x.texto.trim().replace(/^refs\/heads\//, '');
          break;
        }
      }
    if (meu !== repo) return;
    estadoGit = e;
  } catch (x: any) {
    aviso(x.message, 'erro');
  }
  emitir('estadoGit');
}
export const letra = (f: F) => (f.x === '?' ? 'N' : f.x === 'U' ? 'C' : f.x === 'A' ? 'A' : f.y !== '.' ? f.y : f.x);

/** Corre uma ação do git, mostra o erro se houver e atualiza tudo. */
let ocup = false;
async function corre(passos: string[][], stdin = '') {
  if (ocup) throw new Error('Já há uma operação do git a decorrer.');
  ocup = true;
  emitir('ocupadoGit', true);
  try {
    for (const a of passos) {
      const t = performance.now(),
        hora = new Date().toLocaleTimeString('pt-PT');
      let fim = '';
      try {
        const o = await git(a, stdin);
        fim = o.trim().slice(0, 1500);
      } catch (e: any) {
        fim = 'ERRO: ' + e.message;
        throw e;
      } finally {
        registo.push(
          `${hora}  git ${a.map(x => (/[\s"']/.test(x) ? JSON.stringify(x) : x)).join(' ')}  (${Math.round(performance.now() - t)} ms)${fim ? '\n' + fim.replace(/^/gm, '    ') : ''}`,
        );
        if (registo.length > 200) registo.shift();
      }
    }
  } finally {
    ocup = false;
    emitir('ocupadoGit', false);
    await atualizar();
    emitir('git');
  }
}
export async function faz(args: string[] | string[][], ok = '', stdin = '') {
  try {
    await corre((Array.isArray(args[0]) ? args : [args]) as string[][], stdin);
    if (ok) aviso(ok);
    return true;
  } catch (e: any) {
    avisoGit(e.message);
    return false;
  }
}
function avisoGit(m: string) {
  if (/could not read (Username|Password)|terminal prompts disabled|Permission denied \(publickey|Host key verification/i.test(m))
    aviso('O servidor pediu credenciais. Execute a operação uma vez no terminal para as introduzir.', 'erro', [
      ['Abrir terminal', async () => (await import('./terminal')).novo({ cwd: repo })],
    ]);
  else if (/CONFLICT|fix conflicts|unmerged files|needs merge|resolve your current index/i.test(m)) {
    aviso(
      'Há conflitos por resolver. Abra os ficheiros em “Conflitos”, escolha o que fica e marque-os como resolvidos.' +
        (/stash entry is kept/i.test(m) ? ' O stash continua guardado.' : ''),
      'erro',
    );
    emitir('verLado', 'git');
  } else if (/reconcile divergent|Not possible to fast-forward/i.test(m))
    aviso('O ramo local e o do servidor seguiram caminhos diferentes. Como quer juntá-los?', 'erro', [
      ['Juntar (merge)', () => puxar('--no-rebase')],
      ['Rebase', () => puxar('--rebase')],
    ]);
  else if (/stale info/i.test(m))
    aviso('Alguém enviou commits entretanto. Receba-os antes de forçar o envio.', 'erro', [['Receber', receber]]);
  else if (/non-fast-forward|fetch first|\[rejected\]/i.test(m))
    aviso('O servidor tem commits que ainda não tem aqui. Receba-os antes de enviar.', 'erro', [['Receber', receber]]);
  else aviso(m.slice(0, 600), 'erro');
}
const nomeValido = (n: string) => {
  if (!n || n.startsWith('-')) {
    aviso('Nome inválido.', 'erro');
    return '';
  }
  return n.trim().replace(/\s+/g, '-');
};
const sujo = () => !!(estadoGit.mud.length || estadoGit.prep.length);
export const commitCurto = (x: string) => x.slice(0, 8);

// ---------- receber e enviar ----------
const remotoBase = () => refs.remotos.find(r => r.n === 'origin')?.n || refs.remotos[0]?.n || '';
const semRemoto = () =>
  aviso('Este repositório não tem um servidor remoto configurado.', 'erro', [['Adicionar remoto', () => adicionarRemoto()]]);
const soRamo = () => {
  if (estadoGit.solto) {
    aviso('Não está em nenhum ramo. Mude para um ramo ou crie um primeiro.', 'erro');
    return false;
  }
  return true;
};
function puxar(...op: string[]) {
  if (!soRamo()) return Promise.resolve(false);
  if (estadoGit.upstream) return faz(['pull', ...op], 'Alterações recebidas.');
  const r = remotoBase();
  if (!r) {
    semRemoto();
    return Promise.resolve(false);
  }
  return faz(['pull', ...op, r, estadoGit.ramo], 'Alterações recebidas.');
}
export const receber = () => puxar();
export async function enviar(): Promise<boolean> {
  if (!soRamo()) return false;
  if (!estadoGit.upstream) {
    const r = remotoBase();
    if (!r) {
      semRemoto();
      return false;
    }
    return faz(['push', '-u', r, estadoGit.ramo], 'Ramo publicado.');
  }
  return faz(['push'], 'Commits enviados.');
}
export async function sincronizar() {
  if (!estadoGit.upstream) return void enviar();
  if (!(await faz(['fetch', '--prune']))) return;
  if (estadoGit.atras && !(await receber())) return;
  if (estadoGit.frente) await enviar();
  else aviso('Está tudo sincronizado.');
}
async function forcar() {
  if (
    soRamo() &&
    (await confirma(
      'Enviar com força',
      `Os commits de “${estadoGit.ramo}” no servidor são substituídos pelos seus. O envio é recusado se alguém tiver enviado commits que ainda não viu.`,
      'Enviar com força',
    ))
  )
    faz(['push', '--force-with-lease', '--force-if-includes'], 'Commits enviados.');
}
const qualRemoto = (t: string, f: (r: string) => void) => {
  const l = refs.remotos;
  if (!l.length) return semRemoto();
  if (l.length === 1) return f(l[0].n);
  escolher(
    t,
    l.map(r => ({ t: r.n, s: r.url, i: 'cloud', f: () => f(r.n) })),
  );
};
export async function autoFetch() {
  if (repo && !ocup && document.hasFocus() && app.def.autofetch !== false) {
    await correr(
      'git',
      ['-c', 'core.sshCommand=ssh -oBatchMode=yes', '-c', 'credential.interactive=false', 'fetch', '--quiet'],
      repo,
    ).catch(() => {});
    if (!ocup) atualizar();
  }
}

// ---------- commits ----------
export async function commit(texto: string, modo: '' | 'preparado' | 'tudo' | 'emenda' | 'assinado' = ''): Promise<boolean> {
  const t = texto.trim(),
    e = estadoGit,
    emenda = modo === 'emenda';
  if (e.conf.length) {
    aviso('Resolva primeiro os conflitos.', 'erro');
    return false;
  }
  if (!t && !emenda) {
    aviso('Escreva a mensagem do commit.');
    return false;
  }
  if (emenda) {
    if (e.cabeca === '(initial)') {
      aviso('Ainda não há nenhum commit para corrigir.');
      return false;
    }
    if (
      e.upstream &&
      !e.frente &&
      !(await confirma(
        'Corrigir um commit já enviado',
        'O último commit já está no servidor. Se o corrigir, terá de enviar com força.',
        'Corrigir',
      ))
    )
      return false;
  }
  if (modo === 'preparado' && !e.prep.length) {
    aviso('Não há nada preparado.');
    return false;
  }
  const todos = modo === 'tudo' || (modo !== 'preparado' && !emenda && !e.prep.length);
  if (todos && !e.mud.length && !e.prep.length && !e.op) {
    aviso('Não há nada para guardar num commit.');
    return false;
  }
  const passos = todos && e.mud.length ? [['add', '-A']] : [];
  if (passos.length && !(await faz(passos))) return false;
  return faz(
    ['commit', ...(t ? ['-F', '-'] : ['--no-edit']), ...(emenda ? ['--amend'] : []), ...(modo === 'assinado' ? ['--signoff'] : [])],
    emenda ? 'Último commit corrigido.' : 'Commit criado.',
    t,
  );
}
export async function desfazerCommit() {
  if (estadoGit.cabeca === '(initial)' || !estadoGit.cabeca) return aviso('Ainda não há commits.');
  if (
    !(await confirma(
      'Desfazer o último commit',
      'O commit é retirado e as alterações ficam preparadas.' +
        (estadoGit.upstream && !estadoGit.frente ? ' Este commit já foi enviado: o servidor continua a tê-lo.' : ''),
      'Desfazer',
      false,
    ))
  )
    return;
  const m = (await tentaGit(['log', '-1', '--format=%B'])).trim(),
    pai = await tentaGit(['rev-parse', '-q', '--verify', 'HEAD~1']);
  if (await faz(pai ? ['reset', '--soft', 'HEAD~1'] : ['update-ref', '-d', 'HEAD'])) emitir('mensagemGit', m);
}
export async function continuar() {
  const o = estadoGit.op;
  if (o) await faz(o === 'merge' ? ['commit', '--no-edit'] : [o, '--continue'], estadoGit.op === 'rebase' ? '' : 'Operação concluída.');
}
export async function cancelar() {
  const o = estadoGit.op;
  if (
    o &&
    (await confirma(
      'Cancelar a operação',
      'O repositório volta ao estado em que estava antes de começar. As resoluções de conflitos perdem-se.',
      'Cancelar a operação',
    ))
  )
    await faz([o, '--abort'], 'Operação cancelada.');
}
export const saltar = () => faz([estadoGit.op, '--skip']);
export const mensagemPronta = async () =>
  dirGit
    ? (((await api('/api/fs/ler' + qs({ c: junto(dirGit, 'MERGE_MSG') })).catch(() => ({}))).texto || '')
        .replace(/^#.*\n?/gm, '')
        .trim() as string)
    : '';

// ---------- alterações ----------
// A lista segue pela entrada do comando: com milhares de ficheiros não cabe nos argumentos.
const PORLISTA = ['--pathspec-from-file=-', '--pathspec-file-nul'],
  lista = (l: string[]) => l.map(c => ':(literal)' + c).join('\0');
export const preparar = (l: F[]) => faz(['add', '-A', ...PORLISTA], '', lista(l.map(f => f.c)));
export const retirar = (l: F[]) =>
  estadoGit.cabeca === '(initial)'
    ? faz(['rm', '--cached', '-r', '-q', ...PORLISTA], '', lista(l.map(f => f.c)))
    : faz(['reset', '-q', ...PORLISTA, 'HEAD'], '', lista(l.flatMap(f => (f.de ? [f.c, f.de] : [f.c]))));
export async function descartar(l: F[]) {
  const n = l.length;
  if (!n) return aviso('Não há alterações para descartar.');
  if (
    !(await confirma(
      'Descartar alterações',
      n === 1
        ? `As alterações por preparar em “${l[0].c}” ${l[0].x === '?' ? 'vão para o lixo' : 'perdem-se. Não é possível recuperá-las'}.`
        : `Descartar as alterações de ${n} ficheiros? As modificações perdem-se; os ficheiros novos vão para o lixo.`,
      'Descartar',
    ))
  )
    return;
  for (const f of l.filter(f => f.x === '?')) await tenta(() => api('/api/fs/lixo', { Caminho: junto(repo, f.c) }));
  const m = l.filter(f => f.x !== '?').map(f => f.c);
  if (m.length) await faz(['restore', '--worktree', ...PORLISTA], '', lista(m));
  else await atualizar();
  emitir(
    'disco',
    l.map(f => junto(repo, f.c)),
  );
}
export async function ignorar(c: string) {
  const g = junto(repo, '.gitignore');
  const r = await api('/api/fs/ler' + qs({ c: g })).catch(() => ({ texto: '' }));
  await tenta(() =>
    api('/api/fs/gravar', { Caminho: g, Texto: r.texto + (r.texto && !r.texto.endsWith('\n') ? '\n' : '') + '/' + c + '\n' }),
  );
  atualizar(true);
}
export const ladoConflito = async (f: F, l: '--ours' | '--theirs') => {
  await faz([
    ['checkout', l, '--', f.c],
    ['add', '--', f.c],
  ]);
};

// ---------- ramos ----------
const deServidor = (n: string) => n.slice(n.indexOf('/') + 1);
export async function mudarRamo(n: string, args = ['switch', n]) {
  if (ocup) return aviso('Já há uma operação do git a decorrer.');
  try {
    await corre([args]);
    aviso(`Está agora em “${args.includes('--detach') ? commitCurto(n) : args.includes('--track') ? deServidor(n) : n}”.`);
  } catch (e: any) {
    if (!/would be overwritten|commit your changes or stash/i.test(e.message)) return avisoGit(e.message);
    aviso(`Tem alterações que “${n}” ia substituir. O que quer fazer com elas?`, 'erro', [
      [
        'Guardar em stash',
        () => faz([['stash', 'push', '-u', '-m', `Antes de mudar para ${n}`], args], `Está em “${n}”. As alterações ficaram em Stashes.`),
      ],
      [
        'Levar comigo',
        () => faz([['stash', 'push', '-u', '-m', `A levar para ${n}`], args, ['stash', 'pop']], `Está em “${n}” com as suas alterações.`),
      ],
    ]);
  }
}
const opsRamos = (l: Ramo[], f: (r: Ramo) => void): Op[] =>
  l.map(r => ({
    t: r.n,
    s: [
      r.rem ? 'no servidor' : r.pista && r.pista !== 'gone' ? r.pista.replace('ahead', 'à frente').replace('behind', 'atrás') : '',
      haQuanto(r.t),
    ]
      .filter(Boolean)
      .join(', '),
    i: r.atual ? 'check' : r.rem ? 'cloud' : 'git-branch',
    f: () => f(r),
  }));
const locais = () => refs.ramos.filter(r => !r.rem),
  soServidor = () => {
    const s = new Set(locais().map(r => r.n));
    return refs.ramos.filter(r => r.rem && !s.has(deServidor(r.n)));
  };
const ordenados = () => [...locais().sort((a, b) => +b.atual - +a.atual), ...refs.ramos.filter(r => r.rem)];
const irPara = (r: Ramo) => {
  if (r.atual) return;
  return r.rem
    ? mudarRamo(r.n, locais().some(x => x.n === deServidor(r.n)) ? ['switch', deServidor(r.n)] : ['switch', '--track', r.n])
    : mudarRamo(r.n);
};
/** Escolha rápida do ramo, como no VS Code. */
export function ramos() {
  if (!repo) return;
  escolher(estadoGit.solto ? 'Mudar para um ramo ou etiqueta' : `Está em ${estadoGit.ramo}. Mudar para…`, [
    { t: 'Criar ramo…', i: 'git-branch-plus', f: () => criarRamo() },
    { t: 'Criar ramo a partir de…', i: 'git-branch-plus', f: () => criarDe() },
    ...opsRamos([...locais().sort((a, b) => +b.atual - +a.atual), ...soServidor()], irPara),
    ...refs.tags.map(t => ({ t: t.n, s: 'etiqueta', i: 'tag', f: () => irCommit(t.n) })),
  ]);
}
export async function criarRamo(de = '', rotulo = '') {
  const n = await pergunta(
      'Criar ramo',
      de ? `Nome do ramo, a partir de ${rotulo || commitCurto(de)}` : `Nome do ramo, a partir de ${estadoGit.ramo}`,
      '',
      'Criar',
    ),
    v = n && nomeValido(n);
  if (v) mudarRamo(v, ['switch', '--no-track', '-c', v, ...(de ? [de] : [])]);
}
const criarDe = () =>
  escolher('Criar ramo a partir de…', [
    ...opsRamos(ordenados(), r => criarRamo(r.n, r.n)),
    ...refs.tags.map(t => ({
      t: t.n,
      s: 'etiqueta',
      i: 'tag',
      f: () => {
        criarRamo('refs/tags/' + t.n, t.n);
      },
    })),
  ]);
const outro = (t: string, f: (r: Ramo) => void, l = ordenados().filter(r => !r.atual)) =>
  l.length ? escolher(t, opsRamos(l, f)) : aviso('Não há outros ramos.');
export const juntar = (n: string) => faz(['merge', '--no-edit', n], `“${n}” foi junto a “${estadoGit.ramo}”.`);
export async function rebase(n: string) {
  if (sujo()) return aviso('Faça commit ou guarde as alterações em stash antes do rebase.', 'erro');
  if (
    await confirma(
      'Rebase',
      `Os commits de “${estadoGit.ramo}” são reescritos por cima de “${n}”. Se já os enviou, terá de enviar com força.`,
      'Fazer rebase',
      false,
    )
  )
    faz(['rebase', n], 'Rebase concluído.');
}
export async function renomearRamo(n = estadoGit.ramo) {
  const x = await pergunta('Mudar o nome do ramo', 'Novo nome', n, 'Mudar'),
    v = x && nomeValido(x);
  if (v && v !== n) faz(['branch', '-m', n, v], `O ramo chama-se agora “${v}”.`);
}
export async function apagarRamo(n: string) {
  try {
    await corre([['branch', '-d', '--', n]]);
    aviso(`Ramo “${n}” eliminado.`);
  } catch (e: any) {
    if (!/not fully merged/.test(e.message)) return avisoGit(e.message);
    if (
      await confirma(
        'O ramo tem commits só dele',
        `“${n}” tem commits que não estão noutro ramo. Se o eliminar, perde-os.`,
        'Eliminar mesmo assim',
      )
    )
      await faz(['branch', '-D', '--', n], `Ramo “${n}” eliminado.`);
  }
}
export async function apagarRemoto(n: string) {
  const r = refs.remotos
    .map(x => x.n)
    .filter(x => n.startsWith(x + '/'))
    .sort((a, b) => b.length - a.length)[0];
  if (
    r &&
    (await confirma(
      'Eliminar ramo no servidor',
      `“${n.slice(r.length + 1)}” é eliminado em “${r}” para toda a gente.`,
      'Eliminar no servidor',
    ))
  )
    faz(['push', r, '--delete', 'refs/heads/' + n.slice(r.length + 1)], 'Ramo eliminado no servidor.');
}
export async function irCommit(c: string) {
  if (await confirma('Ir para este ponto do histórico', 'Fica fora de qualquer ramo. Para voltar, escolha um ramo.', 'Ir', false))
    mudarRamo(c, ['switch', '--detach', c]);
}
export const menuRamo = (r: Ramo): Item[] =>
  r.rem
    ? [
        {
          t: 'Mudar para este ramo',
          i: 'check',
          f: () => {
            irPara(r);
          },
        },
        {
          t: 'Criar ramo a partir daqui…',
          i: 'git-branch-plus',
          f: () => {
            criarRamo(r.n, r.n);
          },
        },
        '-',
        {
          t: `Juntar a ${estadoGit.ramo}`,
          i: 'git-merge',
          f: () => {
            juntar(r.n);
          },
        },
        {
          t: `Rebase de ${estadoGit.ramo} para aqui`,
          f: () => {
            rebase(r.n);
          },
        },
        '-',
        {
          t: 'Eliminar no servidor…',
          i: 'trash-2',
          perigo: true,
          f: () => {
            apagarRemoto(r.n);
          },
        },
      ]
    : [
        {
          t: 'Mudar para este ramo',
          i: 'check',
          off: r.atual,
          f: () => {
            irPara(r);
          },
        },
        {
          t: 'Criar ramo a partir daqui…',
          i: 'git-branch-plus',
          f: () => {
            criarRamo(r.n, r.n);
          },
        },
        {
          t: 'Mudar o nome…',
          i: 'pencil',
          f: () => {
            renomearRamo(r.n);
          },
        },
        '-',
        {
          t: `Juntar a ${estadoGit.ramo}`,
          i: 'git-merge',
          off: r.atual,
          f: () => {
            juntar(r.n);
          },
        },
        {
          t: `Rebase de ${estadoGit.ramo} para aqui`,
          off: r.atual,
          f: () => {
            rebase(r.n);
          },
        },
        {
          t: r.segue ? 'Enviar' : 'Publicar',
          i: 'arrow-up',
          f: () => {
            if (r.atual) enviar();
            else
              qualRemoto('Publicar em…', x => {
                faz(['push', '-u', x, r.n], 'Ramo enviado.');
              });
          },
        },
        '-',
        {
          t: 'Eliminar…',
          i: 'trash-2',
          perigo: true,
          off: r.atual,
          f: () => {
            apagarRamo(r.n);
          },
        },
      ];

// ---------- stash ----------
export async function stash(modo: 'novos' | 'seguidos' | 'preparado' = 'novos') {
  const e = estadoGit;
  if (e.conf.length) return aviso('Resolva primeiro os conflitos.', 'erro');
  if (e.cabeca === '(initial)') return aviso('Faça o primeiro commit antes de usar stash.');
  if (modo === 'preparado' ? !e.prep.length : modo === 'seguidos' ? !e.prep.length && !e.mud.some(f => f.x !== '?') : !sujo())
    return aviso(modo === 'preparado' ? 'Não há nada preparado.' : 'Não há alterações para guardar.');
  const i = h('input.campo', { placeholder: 'Opcional', spellcheck: 'false' }),
    novos = h('input', { type: 'checkbox', checked: modo === 'novos' });
  const ok = await dialogo(
    'Guardar em stash',
    h(
      'div',
      h(
        'p',
        modo === 'preparado'
          ? 'Só as alterações preparadas saem da pasta e ficam guardadas.'
          : 'As alterações saem da pasta e ficam guardadas até as repor.',
      ),
      h('label.lab', { style: { 'margin-top': '12px' } }, 'Mensagem', i),
      modo === 'preparado' ? null : h('label.marca', novos, 'Incluir ficheiros novos'),
    ),
    [['Guardar', () => true, 'primario']],
  );
  if (ok)
    faz(
      [
        'stash',
        'push',
        ...(modo === 'preparado' ? ['--staged'] : novos.checked ? ['-u'] : []),
        ...(i.value.trim() ? ['-m', i.value.trim()] : []),
      ],
      'Alterações guardadas em stash.',
    );
}
/** Os números dos stashes mudam: confirma pelo hash que é mesmo aquele antes de lhe tocar. */
async function idStash(s: Stash) {
  const l = linhas(await tentaGit(['stash', 'list', `--format=%gd${S}%H`]))
    .map(x => x.split(S))
    .find(x => x[1] === s.h);
  if (!l) {
    aviso('Esse stash já não existe.', 'erro');
    atualizar();
  }
  return l?.[0] || '';
}
export async function aplicarStash(s: Stash, tirar: boolean) {
  const id = await idStash(s);
  if (id)
    await faz(['stash', tirar ? 'pop' : 'apply', id], tirar ? 'Alterações repostas.' : 'Alterações aplicadas. O stash continua guardado.');
}
export async function apagarStash(s: Stash) {
  if (!(await confirma('Eliminar stash', `“${nomeStash(s)}” é eliminado e não pode ser recuperado.`, 'Eliminar'))) return;
  const id = await idStash(s);
  if (id) await faz(['stash', 'drop', id], 'Stash eliminado.');
}
async function ramoDeStash(s: Stash) {
  const n = await pergunta('Criar ramo com o stash', 'Nome do ramo', '', 'Criar'),
    v = n && nomeValido(n);
  if (!v) return;
  const id = await idStash(s);
  if (id) faz(['stash', 'branch', v, id], `Ramo “${v}” criado com as alterações.`);
}
export const nomeStash = (s: Stash) => s.s.replace(/^(WIP )?[Oo]n [^:]+: /, (_, w) => (w ? 'Sem mensagem: ' : ''));
const qualStash = (t: string, f: (s: Stash) => void) =>
  refs.stashes.length
    ? escolher(
        t,
        refs.stashes.map(s => ({ t: nomeStash(s), s: haQuanto(s.t), i: 'archive', f: () => f(s) })),
      )
    : aviso('Não há stashes guardados.');
export const menuStash = (s: Stash): Item[] => [
  {
    t: 'Repor e eliminar (pop)',
    i: 'rotate-ccw',
    f: () => {
      aplicarStash(s, true);
    },
  },
  {
    t: 'Aplicar e manter (apply)',
    i: 'check',
    f: () => {
      aplicarStash(s, false);
    },
  },
  {
    t: 'Criar ramo com isto…',
    i: 'git-branch-plus',
    f: () => {
      ramoDeStash(s);
    },
  },
  '-',
  {
    t: 'Eliminar…',
    i: 'trash-2',
    perigo: true,
    f: () => {
      apagarStash(s);
    },
  },
];

// ---------- etiquetas, remotos e worktrees ----------
export async function criarTag(c = 'HEAD') {
  const n = h('input.campo', { spellcheck: 'false' }),
    m = h('input.campo', { placeholder: 'Opcional' });
  const ok = await dialogo('Criar etiqueta', h('div', h('label.lab', 'Nome', n), h('label.lab', 'Mensagem', m)), [
    ['Criar', () => n.value.trim() || undefined, 'primario'],
  ]);
  const v = ok && nomeValido(ok);
  if (v) faz(['tag', ...(m.value.trim() ? ['-a', '-m', m.value.trim()] : []), '--', v, c], `Etiqueta “${v}” criada.`);
}
export const menuTag = (n: string): Item[] => [
  {
    t: 'Ir para esta etiqueta',
    i: 'eye',
    f: () => {
      irCommit(n);
    },
  },
  {
    t: 'Criar ramo a partir daqui…',
    i: 'git-branch-plus',
    f: () => {
      criarRamo('refs/tags/' + n, n);
    },
  },
  {
    t: 'Enviar para o servidor',
    i: 'arrow-up',
    f: () =>
      qualRemoto('Enviar para…', r => {
        faz(['push', r, 'refs/tags/' + n], 'Etiqueta enviada.');
      }),
  },
  '-',
  {
    t: 'Eliminar…',
    i: 'trash-2',
    perigo: true,
    f: async () => {
      if (await confirma('Eliminar etiqueta', `“${n}” é eliminada neste computador.`, 'Eliminar'))
        faz(['tag', '-d', '--', n], 'Etiqueta eliminada.');
    },
  },
  {
    t: 'Eliminar no servidor…',
    perigo: true,
    f: () =>
      qualRemoto('Eliminar em…', async r => {
        if (await confirma('Eliminar etiqueta no servidor', `“${n}” é eliminada em “${r}” para toda a gente.`, 'Eliminar no servidor'))
          faz(['push', r, '--delete', 'refs/tags/' + n], 'Etiqueta eliminada no servidor.');
      }),
  },
];
const qualTag = (t: string, f: (n: string) => void) =>
  refs.tags.length
    ? escolher(
        t,
        refs.tags.map(x => ({ t: x.n, s: haQuanto(x.t), i: 'tag', f: () => f(x.n) })),
      )
    : aviso('Não há etiquetas.');
const apagarTag = (n: string) => (menuTag(n)[4] as any).f(),
  apagarTagServidor = (n: string) => (menuTag(n)[5] as any).f();
export async function adicionarRemoto() {
  const n = h('input.campo', { value: refs.remotos.length ? '' : 'origin', spellcheck: 'false' }),
    u = h('input.campo', { spellcheck: 'false', placeholder: 'https:// ou git@' });
  const ok = await dialogo('Adicionar remoto', h('div', h('label.lab', 'Nome', n), h('label.lab', 'Endereço', u)), [
    ['Adicionar', () => (n.value.trim() && u.value.trim() ? true : undefined), 'primario'],
  ]);
  const v = ok && nomeValido(n.value);
  if (v)
    faz(
      [
        ['remote', 'add', '--', v, u.value.trim()],
        ['fetch', '--', v],
      ],
      'Remoto adicionado.',
    );
}
export const removerRemoto = async (n: string) => {
  if (await confirma('Remover remoto', `A ligação a “${n}” é removida deste repositório. O servidor não é alterado.`, 'Remover'))
    faz(['remote', 'remove', n], 'Remoto removido.');
};
export const menuRemoto = (r: { n: string; url: string }): Item[] => [
  {
    t: 'Procurar novidades (fetch)',
    i: 'refresh-cw',
    f: () => {
      faz(['fetch', '--prune', r.n], 'Informação atualizada.');
    },
  },
  {
    t: 'Mudar o endereço…',
    i: 'pencil',
    f: async () => {
      const u = await pergunta('Mudar o endereço', 'Endereço', r.url, 'Mudar');
      if (u && u !== r.url) faz(['remote', 'set-url', '--', r.n, u], 'Endereço mudado.');
    },
  },
  '-',
  {
    t: 'Remover…',
    i: 'trash-2',
    perigo: true,
    f: () => {
      removerRemoto(r.n);
    },
  },
];
const arvores = async () =>
  (await tentaGit(['worktree', 'list', '--porcelain']))
    .split('\n\n')
    .filter(x => x.trim())
    .map(b => ({ c: b.match(/^worktree (.+)$/m)?.[1] || '', r: b.match(/^branch refs\/heads\/(.+)$/m)?.[1] || 'sem ramo' }))
    .filter(x => x.c && x.c !== repo);
const qualArvore = async (t: string, f: (c: string) => void) => {
  const l = await arvores();
  l.length
    ? escolher(
        t,
        l.map(x => ({ t: base(x.c), s: `${x.r}, ${x.c.replace(app.casa, '~')}`, i: 'folder', f: () => f(x.c) })),
      )
    : aviso('Não há outras worktrees.');
};
async function criarArvore() {
  const n = await pergunta('Criar worktree', 'Nome do ramo novo ou existente', '', 'Continuar'),
    v = n && nomeValido(n);
  if (!v) return;
  const ja = locais().some(r => r.n === v);
  escolherPasta(
    'Criar a worktree dentro de',
    async d => {
      const c = junto(d, `${base(repo)}-${v.replace(/\//g, '-')}`);
      if (await faz(['worktree', 'add', ...(ja ? [c, v] : ['-b', v, c])]))
        aviso(`Worktree criada em ${c.replace(app.casa, '~')}.`, 'info', [['Abrir', () => emitir('abrirProjeto', c)]]);
    },
    repo.slice(0, repo.lastIndexOf('/')),
  );
}

export async function clonar() {
  const u = await pergunta('Clonar repositório', 'Endereço do repositório', '', 'Clonar');
  if (!u) return;
  if (u.startsWith('-')) return aviso('Endereço inválido.', 'erro');
  const n = base(u.replace(/\/$/, ''))
      .replace(/\.git$/, '')
      .replace(/.*:/, ''),
    { novo } = await import('./terminal'),
    { aspas } = await import('./explorador');
  escolherPasta(
    'Clonar para dentro de',
    d =>
      novo({
        cmd: `git clone -- ${aspas(u)} ${aspas(n)}`,
        cwd: d,
        titulo: 'clonar ' + n,
        aoFim: c => {
          if (!c) aviso(`“${n}” foi clonado.`, 'info', [['Abrir', () => emitir('abrirProjeto', junto(d, n))]]);
        },
      }),
    app.casa,
  );
}
const verRegisto = () => {
  const p = h('pre.registo', registo.join('\n\n') || 'Ainda não foi executada nenhuma operação.');
  dialogo('Registo do git', p, [], 760);
  p.scrollTop = p.scrollHeight;
};

/** Menu completo, organizado como o do VS Code. */
export function menuGit(c: { commit: (m: any) => void; porPastas: boolean; alternaPastas: () => void }): Item[] {
  const e = estadoGit,
    limpo = !sujo(),
    s = !refs.stashes.length;
  return [
    {
      t: 'Receber (pull)',
      i: 'arrow-down',
      f: () => {
        receber();
      },
    },
    {
      t: e.upstream ? 'Enviar (push)' : 'Publicar ramo',
      i: 'arrow-up',
      f: () => {
        enviar();
      },
    },
    {
      t: 'Sincronizar',
      i: 'refresh-cw',
      f: () => {
        sincronizar();
      },
    },
    { t: 'Mudar de ramo…', i: 'git-branch', f: ramos },
    '-',
    {
      t: 'Commit',
      i: 'git-commit-horizontal',
      sub: [
        { t: 'Fazer commit', k: 'Ctrl+Enter', f: () => c.commit('') },
        { t: 'Commit só do preparado', off: !e.prep.length, f: () => c.commit('preparado') },
        { t: 'Commit de tudo', off: limpo, f: () => c.commit('tudo') },
        { t: 'Commit assinado (sign-off)', off: limpo, f: () => c.commit('assinado') },
        '-',
        { t: 'Corrigir o último commit (amend)', i: 'pencil', f: () => c.commit('emenda') },
        {
          t: 'Desfazer o último commit',
          i: 'undo-2',
          f: () => {
            desfazerCommit();
          },
        },
      ],
    },
    {
      t: 'Alterações',
      i: 'list-checks',
      sub: [
        {
          t: 'Preparar tudo',
          i: 'plus',
          off: !e.mud.length,
          f: () => {
            faz(['add', '-A']);
          },
        },
        {
          t: 'Retirar tudo',
          i: 'minus',
          off: !e.prep.length,
          f: () => {
            retirar(e.prep);
          },
        },
        '-',
        { t: 'Agrupar por pastas', ativo: c.porPastas, f: c.alternaPastas },
        '-',
        {
          t: 'Descartar tudo…',
          i: 'undo-2',
          perigo: true,
          off: !e.mud.length,
          f: () => {
            descartar(e.mud);
          },
        },
      ],
    },
    {
      t: 'Receber e enviar',
      i: 'cloud',
      sub: [
        {
          t: 'Procurar novidades (fetch)',
          f: () => {
            faz(['fetch'], 'Informação do servidor atualizada.');
          },
        },
        {
          t: 'Fetch de todos, com limpeza (prune)',
          f: () => {
            faz(['fetch', '--all', '--prune'], 'Informação do servidor atualizada.');
          },
        },
        '-',
        {
          t: 'Receber com rebase',
          f: () => {
            puxar('--rebase');
          },
        },
        {
          t: 'Receber de…',
          f: () =>
            outro(
              'Receber de…',
              r => {
                const x = r.n.indexOf('/');
                faz(['pull', '--no-rebase', r.n.slice(0, x), r.n.slice(x + 1)], 'Alterações recebidas.');
              },
              refs.ramos.filter(r => r.rem),
            ),
        },
        '-',
        {
          t: 'Enviar para…',
          f: () => {
            if (soRamo())
              qualRemoto('Enviar para…', r => {
                faz(['push', r, e.ramo], 'Commits enviados.');
              });
          },
        },
        {
          t: 'Enviar com etiquetas',
          f: () => {
            faz(['push', '--follow-tags'], 'Commits e etiquetas enviados.');
          },
        },
        {
          t: 'Enviar com força…',
          perigo: true,
          f: () => {
            forcar();
          },
        },
      ],
    },
    {
      t: 'Ramo',
      i: 'git-branch',
      sub: [
        {
          t: 'Criar ramo…',
          i: 'git-branch-plus',
          f: () => {
            criarRamo();
          },
        },
        { t: 'Criar ramo a partir de…', f: criarDe },
        {
          t: 'Mudar o nome deste…',
          i: 'pencil',
          off: e.solto,
          f: () => {
            renomearRamo();
          },
        },
        '-',
        {
          t: 'Juntar ramo a este (merge)…',
          i: 'git-merge',
          f: () =>
            outro(`Juntar a ${e.ramo}…`, r => {
              juntar(r.n);
            }),
        },
        {
          t: 'Rebase deste ramo…',
          f: () =>
            outro(`Rebase de ${e.ramo} para cima de…`, r => {
              rebase(r.n);
            }),
        },
        {
          t: 'Publicar ramo',
          i: 'upload',
          off: !!e.upstream,
          f: () => {
            enviar();
          },
        },
        '-',
        {
          t: 'Eliminar ramo…',
          i: 'trash-2',
          perigo: true,
          f: () =>
            outro(
              'Eliminar ramo local…',
              r => {
                apagarRamo(r.n);
              },
              locais().filter(r => !r.atual),
            ),
        },
        {
          t: 'Eliminar ramo no servidor…',
          perigo: true,
          f: () =>
            outro(
              'Eliminar no servidor…',
              r => {
                apagarRemoto(r.n);
              },
              refs.ramos.filter(r => r.rem),
            ),
        },
      ],
    },
    {
      t: 'Stash',
      i: 'archive',
      sub: [
        {
          t: 'Guardar em stash…',
          i: 'archive',
          off: limpo,
          f: () => {
            stash();
          },
        },
        {
          t: 'Guardar só o preparado…',
          off: !e.prep.length,
          f: () => {
            stash('preparado');
          },
        },
        '-',
        {
          t: 'Repor o mais recente (pop)',
          i: 'rotate-ccw',
          off: s,
          f: () => {
            aplicarStash(refs.stashes[0], true);
          },
        },
        {
          t: 'Repor…',
          off: s,
          f: () =>
            qualStash('Repor e eliminar o stash…', x => {
              aplicarStash(x, true);
            }),
        },
        {
          t: 'Aplicar o mais recente (apply)',
          off: s,
          f: () => {
            aplicarStash(refs.stashes[0], false);
          },
        },
        {
          t: 'Aplicar…',
          off: s,
          f: () =>
            qualStash('Aplicar e manter o stash…', x => {
              aplicarStash(x, false);
            }),
        },
        '-',
        {
          t: 'Eliminar…',
          i: 'trash-2',
          perigo: true,
          off: s,
          f: () =>
            qualStash('Eliminar stash…', x => {
              apagarStash(x);
            }),
        },
        {
          t: 'Eliminar todos…',
          perigo: true,
          off: s,
          f: async () => {
            if (
              await confirma(
                'Eliminar todos os stashes',
                `${refs.stashes.length} stashes são eliminados e não podem ser recuperados.`,
                'Eliminar todos',
              )
            )
              faz(['stash', 'clear'], 'Stashes eliminados.');
          },
        },
      ],
    },
    {
      t: 'Etiquetas',
      i: 'tag',
      sub: [
        {
          t: 'Criar etiqueta…',
          i: 'plus',
          f: () => {
            criarTag();
          },
        },
        {
          t: 'Enviar todas',
          i: 'arrow-up',
          off: !refs.tags.length,
          f: () =>
            qualRemoto('Enviar para…', r => {
              faz(['push', r, '--tags'], 'Etiquetas enviadas.');
            }),
        },
        '-',
        { t: 'Eliminar etiqueta…', perigo: true, off: !refs.tags.length, f: () => qualTag('Eliminar etiqueta…', apagarTag) },
        {
          t: 'Eliminar etiqueta no servidor…',
          perigo: true,
          off: !refs.tags.length,
          f: () => qualTag('Eliminar etiqueta no servidor…', apagarTagServidor),
        },
      ],
    },
    {
      t: 'Remotos',
      i: 'globe',
      sub: [
        {
          t: 'Adicionar remoto…',
          i: 'plus',
          f: () => {
            adicionarRemoto();
          },
        },
        {
          t: 'Remover remoto…',
          perigo: true,
          off: !refs.remotos.length,
          f: () =>
            escolher(
              'Remover remoto…',
              refs.remotos.map(r => ({
                t: r.n,
                s: r.url,
                i: 'cloud',
                f: () => {
                  removerRemoto(r.n);
                },
              })),
            ),
        },
      ],
    },
    {
      t: 'Worktrees',
      i: 'folder-open',
      sub: [
        {
          t: 'Criar worktree…',
          i: 'plus',
          f: () => {
            criarArvore();
          },
        },
        {
          t: 'Abrir worktree…',
          f: () => {
            qualArvore('Abrir worktree…', x => emitir('abrirProjeto', x));
          },
        },
        '-',
        {
          t: 'Eliminar worktree…',
          perigo: true,
          f: () => {
            qualArvore('Eliminar worktree…', async x => {
              if (
                await confirma(
                  'Eliminar worktree',
                  `A pasta ${x.replace(app.casa, '~')} é eliminada. O ramo mantém-se. Se tiver alterações por guardar, o git recusa.`,
                  'Eliminar',
                )
              )
                faz(['worktree', 'remove', x], 'Worktree eliminada.');
            });
          },
        },
      ],
    },
    '-',
    {
      t: 'Clonar repositório…',
      i: 'download',
      f: () => {
        clonar();
      },
    },
    { t: 'Mostrar registo do git', i: 'scroll-text', f: verRegisto },
  ];
}

const depois = espera(400, () => atualizar());
ouvir('gravado', depois);
ouvir('disco', depois);
/** Numa worktree, o HEAD e o índice estão à parte e os ramos ficam na pasta .git principal. */
export const pastaGit = () => (repo ? [dirGit || junto(repo, '.git'), junto(dirComum || junto(repo, '.git'), 'refs/heads')] : []);
export const temRepo = () => !!repo;
