import {
  aCarregar,
  api,
  app,
  aviso,
  base,
  bytes,
  btIcone,
  confirma,
  correr,
  dialogo,
  emitir,
  espera,
  h,
  haQuanto,
  icone,
  menu,
  ouvir,
  pergunta,
  qs,
  tenta,
  vazio,
  type Item,
} from './util';
import { abrir, linguagem, basico } from './editor';
import { grupos } from './grupos';
import { novo } from './terminal';
import { aspas } from './explorador';
import { compTema, extTema } from './tema';

export const eng = (c: string, m = 'GET', corpo?: any) => pedido(c, m, corpo);
async function pedido(c: string, m: string, corpo?: any) {
  const { token } = await import('./util');
  const r = await fetch('/api/docker/engine/' + c, { method: m, headers: { 'X-Fodasecode': token }, body: corpo && JSON.stringify(corpo) });
  const t = await r.text();
  let j: any;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  if (!r.ok) throw new Error(j?.message || j?.erro || `erro ${r.status}`);
  return j;
}
export async function abrirTexto(titulo: string, texto: string, nome: string) {
  const [{ EditorView }, { EditorState }] = await Promise.all([import('@codemirror/view'), import('@codemirror/state')]);
  const l = await linguagem(nome)
      ?.load()
      .catch(() => null),
    el = h('div.ed');
  let v: any;
  grupos.abrir('txt:' + titulo, () => {
    v = new EditorView({ parent: el, doc: texto, extensions: [basico(), EditorState.readOnly.of(true), compTema.of(extTema), l || []] });
    return { id: 'txt:' + titulo, titulo, icone: 'scroll-text', el, fechar: () => v.destroy() };
  });
}
interface Ct {
  Id: string;
  Names: string[];
  Image: string;
  ImageID: string;
  State: string;
  Status: string;
  Created: number;
  Ports: { PrivatePort: number; PublicPort?: number; Type: string; IP?: string }[];
  Labels: Record<string, string>;
}
const uso = new Map<
  string,
  { mem: number; pico: number; cpu: number; limite: number; rx: number; tx: number; procs: number; ant: number }
>();
let ramMaq = 1;
const SEC = [
  ['contentores', 'Contentores', 'container'],
  ['imagens', 'Imagens', 'layers'],
  ['volumes', 'Volumes', 'hard-drive'],
  ['redes', 'Redes', 'network'],
  ['sistema', 'Sistema', 'settings'],
] as const;
const curto = (id: string) => id.replace('sha256:', '').slice(0, 12),
  nomeC = (c: Ct) => (c.Names?.[0] || c.Id).replace(/^\//, '');

export function abrirDocker() {
  grupos.abrir('docker', () => {
    let sec = 'contentores',
      mostrada = '',
      vivo = true,
      visivel = false,
      ordem = app.def.dockerOrdem || 'grupo',
      filtro = '',
      rel: any,
      chave: string | null = null,
      visto = 0;
    const corpo = h('div.d-corpo'),
      nav = h('nav.d-nav'),
      acoes = h('div.acoes'),
      f = h('input.campo', {
        placeholder: 'Filtrar',
        'aria-label': 'Filtrar',
        oninput: (e: any) => {
          filtro = e.target.value.toLowerCase();
          ver();
        },
      });
    const el = h('div.docker', h('div.barra', nav, f, acoes), corpo);
    const navega = () =>
      nav.replaceChildren(
        ...SEC.map(([k, t, i]) =>
          h(
            'button' + (k === sec ? '.on' : ''),
            {
              onclick: () => {
                if (k !== sec) mostrada = '';
                sec = k;
                navega();
                ver();
              },
            },
            icone(i, 15),
            t,
          ),
        ),
      );
    const passa = (...x: string[]) => !filtro || x.some(y => y?.toLowerCase().includes(filtro));
    async function ver() {
      const s = sec;
      acoes.replaceChildren();
      // Só mostra a espera ao mudar de secção, e só se demorar: atualizar a mesma secção não pisca.
      const t =
        s === mostrada
          ? 0
          : setTimeout(() => {
              if (s === sec) corpo.replaceChildren(aCarregar(s === 'sistema' ? 'A calcular o espaço em disco…' : 'A carregar…'));
            }, 120);
      try {
        await ({ contentores, imagens, volumes, redes, sistema } as any)[s]();
      } catch (e: any) {
        if (s === sec)
          corpo.replaceChildren(
            h(
              'div.centro',
              vazio('container', 'Sem ligação ao Docker', e.message, h('button.bt.primario', { onclick: ver }, 'Tentar de novo')),
            ),
          );
      } finally {
        clearTimeout(t);
        if (s === sec) mostrada = s;
      }
    }
    const age = async (f: () => Promise<any>, ok = '') => {
      if (
        (await tenta(async () => {
          await f();
          return true;
        })) &&
        ok
      )
        aviso(ok);
      ver();
    };

    // ----- contentores e RAM -----
    let cts: Ct[] = [];
    async function contentores() {
      cts = await eng('containers/json?all=1');
      if (sec !== 'contentores') return;
      acoes.replaceChildren(
        h(
          'select.campo',
          {
            'aria-label': 'Ordenar',
            onchange: (e: any) => {
              ordem = e.target.value;
              app.guarda('dockerOrdem', ordem);
              ver();
            },
          },
          [
            ['grupo', 'Por projeto'],
            ['ram', 'Por RAM usada'],
            ['nome', 'Por nome'],
          ].map(([v, t]) => h('option', { value: v, selected: v === ordem }, t)),
        ),
        h('button.bt', { onclick: () => compor() }, icone('layers', 14), 'Compose…'),
        btIcone('refresh-cw', 'Atualizar', ver),
      );
      const l = cts.filter(c => passa(nomeC(c), c.Image)),
        y = corpo.scrollTop;
      const gs = new Map<string, Ct[]>();
      if (ordem === 'grupo')
        for (const c of l) {
          const g = c.Labels?.['com.docker.compose.project'] || '';
          gs.set(g, [...(gs.get(g) || []), c]);
        }
      else
        gs.set(
          '\0',
          [...l].sort(
            ordem === 'ram' ? (a, b) => (uso.get(b.Id)?.mem || 0) - (uso.get(a.Id)?.mem || 0) : (a, b) => nomeC(a).localeCompare(nomeC(b)),
          ),
        );
      const ordenados = [...gs].sort(
        ([a, x], [b, y]) => +!a - +!b || +y.some(c => c.State === 'running') - +x.some(c => c.State === 'running') || a.localeCompare(b),
      );
      corpo.replaceChildren(
        h(
          'div.d-ram',
          h('div', h('span', 'RAM usada pelos contentores'), h('b', { id: 'd-total' }, '…')),
          h('div.trilho.grande', h('i', { id: 'd-barra' })),
          h('span.mudo', { id: 'd-sub' }, ''),
        ),
        ...(l.length
          ? ordenados.map(([g, cs]) =>
              h(
                'section.d-grupo',
                g !== '\0'
                  ? h(
                      'header',
                      h('h3', g || 'Avulsos'),
                      h('span.mudo.g-ram', { 'data-g': g }),
                      g ? h('div.acoes', compose(g, cs[0], cs)) : null,
                    )
                  : null,
                h('div.d-tab', cs.map(linha)),
              ),
            )
          : [
              vazio(
                'container',
                filtro ? 'Nada corresponde ao filtro' : 'Sem contentores',
                filtro ? '' : 'Execute uma imagem ou um ficheiro compose para começar.',
              ),
            ]),
      );
      corpo.scrollTop = y;
      medir();
    }
    function linha(c: Ct) {
      const on = c.State === 'running',
        n = nomeC(c),
        ps = [...new Map((c.Ports || []).filter(p => p.PublicPort).map(p => [p.PublicPort, p])).values()].sort(
          (a, b) => a.PublicPort! - b.PublicPort!,
        );
      return h(
        'div.d-c' + (on ? '' : '.off'),
        { 'data-id': c.Id, oncontextmenu: (e: MouseEvent) => menu(e, itens(c)), ondblclick: () => registos(c) },
        h('i.estado.' + c.State, { title: ESTADO[c.State] || c.State }),
        h(
          'div.quem',
          h('b', c.Labels?.['com.docker.compose.service'] && ordem === 'grupo' ? c.Labels['com.docker.compose.service'] : n),
          h('span.mudo', { title: c.Image }, c.Image),
        ),
        h(
          'div.portas',
          ps.length
            ? ps.map(p =>
                h(
                  'button.porta',
                  {
                    title: `Abrir a porta ${p.PublicPort} (contentor: ${p.PrivatePort})`,
                    onclick: () => emitir('site', `${[443, 8443].includes(p.PrivatePort) ? 'https' : 'http'}://localhost:${p.PublicPort}`),
                  },
                  p.PublicPort,
                ),
              )
            : h('span.mudo', on ? '' : c.Status.replace(/^Exited \((\d+)\).*/, 'terminou ($1)').replace('Created', 'criado')),
        ),
        on ? h('div.mem', h('div.val', '…'), h('div.trilho', h('i'))) : h('div'),
        h('span.cpu.mudo'),
        h(
          'div.acoes',
          on
            ? [
                btIcone('scroll-text', 'Registos', () => registos(c)),
                btIcone('terminal', 'Linha de comandos', () => consola(c)),
                btIcone('rotate-cw', 'Reiniciar', () => age(() => eng(`containers/${c.Id}/restart`, 'POST'))),
                btIcone('square', 'Parar', () => age(() => eng(`containers/${c.Id}/stop`, 'POST'))),
              ]
            : [
                btIcone('scroll-text', 'Registos', () => registos(c)),
                btIcone('play', 'Iniciar', () =>
                  age(() => eng(`containers/${c.Id}/${c.State === 'paused' ? 'unpause' : 'start'}`, 'POST')),
                ),
              ],
          btIcone('ellipsis', 'Mais ações', e => menuDeC(e, c)),
        ),
      );
    }
    const menuDeC = (e: MouseEvent, c: Ct) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      menu({ clientX: r.left, clientY: r.bottom + 4, stopPropagation: () => e.stopPropagation() }, itens(c));
    };
    const registos = (c: Ct) => {
      novo({ cmd: `docker logs -f --tail 500 ${c.Id}`, titulo: 'registos ' + nomeC(c) });
    };
    const consola = (c: Ct) => {
      novo({ cmd: `docker exec -it ${c.Id} sh -c 'if command -v bash >/dev/null; then exec bash; else exec sh; fi'`, titulo: nomeC(c) });
    };
    const itens = (c: Ct): Item[] => {
      const on = c.State === 'running';
      return [
        ...(on
          ? [
              { t: 'Parar', i: 'square', f: () => age(() => eng(`containers/${c.Id}/stop`, 'POST')) },
              { t: 'Reiniciar', i: 'rotate-cw', f: () => age(() => eng(`containers/${c.Id}/restart`, 'POST')) },
              { t: 'Pausar', i: 'pause', f: () => age(() => eng(`containers/${c.Id}/pause`, 'POST')) },
            ]
          : [
              {
                t: c.State === 'paused' ? 'Retomar' : 'Iniciar',
                i: 'play',
                f: () => age(() => eng(`containers/${c.Id}/${c.State === 'paused' ? 'unpause' : 'start'}`, 'POST')),
              },
            ]),
        '-',
        { t: 'Registos', i: 'scroll-text', f: () => registos(c) },
        { t: 'Linha de comandos', i: 'terminal', off: !on, f: () => consola(c) },
        { t: 'Ver ficheiros', i: 'folder', off: !on, f: () => ficheiros(c) },
        {
          t: 'Inspecionar',
          i: 'code',
          f: () => {
            tenta(async () => abrirTexto(nomeC(c) + '.json', JSON.stringify(await eng(`containers/${c.Id}/json`), null, 2), 'x.json'));
          },
        },
        '-',
        {
          t: 'Limitar a RAM…',
          i: 'memory-stick',
          f: async () => {
            const v = await pergunta('Limitar a RAM', 'Máximo em MB (0 retira o limite)', '512', 'Aplicar');
            if (v === null) return;
            const n = parseInt(v);
            if (!(n === 0 || n >= 6)) return aviso('Indique 0 ou pelo menos 6 MB.', 'erro');
            age(
              () =>
                eng(
                  `containers/${c.Id}/update`,
                  'POST',
                  n ? { Memory: n * 1048576, MemorySwap: n * 2097152 } : { Memory: 0, MemorySwap: -1 },
                ),
              'Limite aplicado.',
            );
          },
        },
        {
          t: 'Mudar o nome…',
          i: 'pencil',
          f: async () => {
            const n = await pergunta('Mudar o nome', 'Nome', nomeC(c), 'Mudar');
            if (n) age(() => eng(`containers/${c.Id}/rename${qs({ name: n })}`, 'POST'));
          },
        },
        {
          t: 'Copiar ID',
          i: 'copy',
          f: () => {
            navigator.clipboard.writeText(c.Id);
          },
        },
        '-',
        {
          t: 'Remover…',
          i: 'trash-2',
          perigo: true,
          f: async () => {
            if (
              await confirma(
                'Remover contentor',
                `“${nomeC(c)}” é eliminado${on ? ', mesmo estando ligado' : ''}. Os dados que não estejam em volumes perdem-se.`,
                'Remover',
              )
            )
              age(() => eng(`containers/${c.Id}?force=1`, 'DELETE'));
          },
        },
      ] as Item[];
    };
    function compose(g: string, c: Ct, todos: Ct[]) {
      const L = c.Labels,
        dir = L['com.docker.compose.project.working_dir'],
        fs = (L['com.docker.compose.project.config_files'] || '').split(',').filter(Boolean),
        cmd = `docker compose -p ${aspas(g)} ${fs.map(f => '-f ' + aspas(f)).join(' ')}`;
      const vai = (x: string) => {
        novo({ cmd: `${cmd} ${x}`, cwd: dir, titulo: `${g}: ${x.split(' ')[0]}`, aoFim: ver });
      };
      const on = todos.some(x => x.State === 'running');
      return [
        on
          ? btIcone('square', 'Parar todos', () =>
              age(() => Promise.all(todos.filter(x => x.State === 'running').map(x => eng(`containers/${x.Id}/stop`, 'POST')))),
            )
          : btIcone('play', 'Iniciar todos', () =>
              age(() =>
                Promise.all(
                  todos
                    .filter(x => x.State !== 'running')
                    .map(x => eng(`containers/${x.Id}/${x.State === 'paused' ? 'unpause' : 'start'}`, 'POST')),
                ),
              ),
            ),
        btIcone('ellipsis', 'Ações do projeto', e => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          menu({ clientX: r.left, clientY: r.bottom + 4, stopPropagation: () => e.stopPropagation() }, [
            { t: 'Criar e iniciar (up)', i: 'play', f: () => vai('up -d') },
            { t: 'Reconstruir e iniciar', i: 'hammer', f: () => vai('up -d --build') },
            { t: 'Reiniciar', i: 'rotate-cw', f: () => vai('restart') },
            { t: 'Registos', i: 'scroll-text', f: () => vai('logs -f --tail 200') },
            { t: 'Atualizar imagens (pull)', i: 'download', f: () => vai('pull') },
            ...fs.map(f => ({
              t: 'Abrir ' + base(f),
              i: 'file',
              f: () => {
                abrir(f);
              },
            })),
            '-',
            {
              t: 'Desmontar (down)…',
              i: 'trash-2',
              perigo: true,
              f: async () => {
                if (
                  await confirma('Desmontar projeto', `Os contentores e redes de “${g}” são removidos. Os volumes mantêm-se.`, 'Desmontar')
                )
                  vai('down');
              },
            },
          ]);
        }),
      ];
    }
    async function compor() {
      const l: string[] = app.projeto
        ? (await api('/api/fs/indice' + qs({ c: app.projeto }))).filter((f: string) => /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/.test(f))
        : [];
      if (!l.length) return aviso('Não há ficheiros compose nesta pasta.');
      const s = h(
          'select.campo',
          l.map(f => h('option', f)),
        ),
        a = h(
          'select.campo',
          [
            ['up -d', 'Criar e iniciar (up)'],
            ['up -d --build', 'Reconstruir e iniciar'],
            ['build', 'Só construir'],
            ['pull', 'Descarregar imagens'],
          ].map(([v, t]) => h('option', { value: v }, t)),
        );
      if (
        await dialogo('Docker Compose', [h('label.lab', 'Ficheiro', s), h('label.lab', 'Ação', a)], [['Executar', () => true, 'primario']])
      )
        novo({ cmd: `docker compose -f ${aspas(s.value)} ${a.value}`, cwd: app.projeto, titulo: 'compose', aoFim: ver });
    }
    async function ficheiros(c: Ct) {
      let d = '/';
      const cx = h('div.d-fich'),
        cam = h('input.campo', {
          value: d,
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
              e.stopPropagation();
              d = cam.value;
              ler();
            }
          },
        });
      const ler = async () => {
        cam.value = d;
        const r = await correr('docker', ['exec', c.Id, 'ls', '-1Ap', '--', d], app.casa);
        if (r.cod) return cx.replaceChildren(h('p.mudo.pad', r.err));
        const l = r.out
          .split('\n')
          .filter(Boolean)
          .sort((a, b) => +b.endsWith('/') - +a.endsWith('/'));
        cx.replaceChildren(
          ...[d !== '/' ? '../' : '', ...l].filter(Boolean).map(n =>
            h(
              'button',
              {
                onclick: async () => {
                  if (n === '../') {
                    d = d.replace(/[^/]+\/?$/, '') || '/';
                    return ler();
                  }
                  if (n.endsWith('/')) {
                    d = d.replace(/\/?$/, '/') + n;
                    return ler();
                  }
                  const x = await correr('docker', ['exec', c.Id, 'head', '-c', '2000000', '--', d.replace(/\/?$/, '/') + n], app.casa);
                  x.cod
                    ? aviso(x.err, 'erro')
                    : (document.querySelector('dialog')?.dispatchEvent(new Event('cancel')), abrirTexto(`${n} (${nomeC(c)})`, x.out, n));
                },
              },
              icone(n.endsWith('/') ? 'folder' : 'file', 14),
              n,
            ),
          ),
        );
      };
      ler();
      await dialogo('Ficheiros de ' + nomeC(c), [cam, cx], [], 560);
    }
    async function medir() {
      if (!vivo || !visivel || sec !== 'contentores') return;
      const r = await api('/api/docker/uso').catch(() => null);
      if (!r || sec !== 'contentores') return;
      ramMaq = r.ramMaquina;
      const vis = new Set<string>();
      let tot = 0;
      const pg = new Map<string, number>(),
        mx = Math.max(...r.contentores.map((u: any) => u.mem), 1);
      for (const u of r.contentores) {
        vis.add(u.id);
        tot += u.mem;
        const a = uso.get(u.id);
        uso.set(u.id, { ...u, pico: Math.max(u.mem, a?.pico || 0), ant: a?.mem || u.mem });
        const c = cts.find(c => c.Id === u.id),
          g = c?.Labels?.['com.docker.compose.project'] || '';
        pg.set(g, (pg.get(g) || 0) + u.mem);
        const e = corpo.querySelector(`[data-id="${u.id}"]`) as HTMLElement;
        if (!e) continue;
        const lim = u.limite < ramMaq * 0.98,
          x = uso.get(u.id)!;
        const v = e.querySelector('.val');
        if (v) {
          v.replaceChildren(h('b', bytes(u.mem)), h('span.mudo', lim ? ` de ${bytes(u.limite)}` : ` pico ${bytes(x.pico)}`));
          (e.querySelector('.mem') as HTMLElement).title =
            `Agora: ${bytes(u.mem)}\nPico desde que abriu esta aba: ${bytes(x.pico)}\nLimite: ${lim ? bytes(u.limite) : 'sem limite'}\nProcessos: ${u.procs}\nRede: ↓ ${bytes(u.rx)}  ↑ ${bytes(u.tx)}`;
          const p = lim ? u.mem / u.limite : u.mem / mx,
            i = e.querySelector('.trilho i') as HTMLElement;
          i.style.width = Math.max(1, p * 100) + '%';
          i.className = lim && p > 0.85 ? 'alto' : '';
        }
        e.querySelector('.cpu')!.textContent = a ? `${Math.min(100, u.cpu).toFixed(1).replace('.', ',')}% CPU` : '';
        (e.querySelector('.cpu') as HTMLElement).title = 'Parte de todos os processadores da máquina';
      }
      for (const k of uso.keys()) if (!vis.has(k)) uso.delete(k);
      const T = corpo.querySelector('#d-total');
      if (T) {
        T.textContent = bytes(tot);
        (corpo.querySelector('#d-barra') as HTMLElement).style.width = Math.max(0.5, (tot / ramMaq) * 100) + '%';
        corpo.querySelector('#d-sub')!.textContent =
          `${((tot / ramMaq) * 100).toFixed(1).replace('.', ',')}% dos ${bytes(ramMaq)} da máquina, em ${r.contentores.length} contentores ligados`;
      }
      corpo.querySelectorAll('.g-ram').forEach(e => {
        const v = pg.get((e as HTMLElement).dataset.g!);
        e.textContent = v ? bytes(v) : 'parado';
      });
      // Só relê a lista quando os ligados mudam, e no máximo de 10 em 10 segundos: um contentor sempre a reiniciar não pode prender a página.
      const ch = r.contentores
          .map((u: any) => u.id)
          .filter(Boolean)
          .sort()
          .join(),
        dif =
          chave === null
            ? r.contentores.some((u: any) => u.id && !cts.some(c => c.Id === u.id && c.State !== 'exited' && c.State !== 'created'))
            : ch !== chave;
      if (chave === null || (dif && Date.now() - visto > 10000)) {
        chave = ch;
        if (dif) {
          visto = Date.now();
          ver();
        }
      }
    }

    // ----- imagens, volumes, redes, sistema -----
    const tabela = (cab: string[], ls: any[][], ac: (i: number) => any) =>
      h(
        'table.d-t',
        h(
          'thead',
          h(
            'tr',
            cab.map(c => h('th', c)),
            h('th'),
          ),
        ),
        h(
          'tbody',
          ls.map((l, i) =>
            h(
              'tr',
              l.map(c => h('td', c)),
              h('td.ac', ac(i)),
            ),
          ),
        ),
      );
    async function imagens() {
      const l = (await eng('images/json')).filter((i: any) => passa(...(i.RepoTags || []), i.Id)).sort((a: any, b: any) => b.Size - a.Size),
        us = new Set((await eng('containers/json?all=1')).map((c: any) => c.ImageID));
      if (sec !== 'imagens') return;
      acoes.replaceChildren(
        h('button.bt', { onclick: descarregar }, icone('download', 14), 'Descarregar…'),
        h('button.bt', { onclick: construir }, icone('hammer', 14), 'Construir…'),
        btIcone('refresh-cw', 'Atualizar', ver),
      );
      const nome = (i: any) => (i.RepoTags?.[0] && i.RepoTags[0] !== '<none>:<none>' ? i.RepoTags[0] : curto(i.Id));
      corpo.replaceChildren(
        l.length
          ? tabela(
              ['Imagem', 'Tamanho', 'Criada', 'Estado'],
              l.map((i: any) => [
                h('b', { title: i.Id }, nome(i)),
                bytes(i.Size),
                haQuanto(i.Created * 1000),
                us.has(i.Id) ? 'em uso' : h('span.mudo', 'sem uso'),
              ]),
              k => {
                const i = l[k];
                return [
                  btIcone('play', 'Executar', () => executar(nome(i))),
                  btIcone('ellipsis', 'Mais ações', e => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    menu({ clientX: r.left, clientY: r.bottom, stopPropagation: () => e.stopPropagation() }, [
                      {
                        t: 'Inspecionar',
                        i: 'code',
                        f: () => {
                          tenta(async () =>
                            abrirTexto(nome(i) + '.json', JSON.stringify(await eng(`images/${i.Id}/json`), null, 2), 'x.json'),
                          );
                        },
                      },
                      {
                        t: 'Atualizar (pull)',
                        i: 'download',
                        off: !i.RepoTags?.length,
                        f: () => {
                          novo({ cmd: `docker pull ${aspas(nome(i))}`, titulo: 'pull', aoFim: ver });
                        },
                      },
                      {
                        t: 'Etiquetar…',
                        i: 'tag',
                        f: async () => {
                          const n = await pergunta('Etiquetar imagem', 'repositório:etiqueta', nome(i), 'Etiquetar');
                          if (n) {
                            const [r, t] = n.split(/:(?=[^/:]+$)/);
                            age(() => eng(`images/${i.Id}/tag${qs({ repo: r, tag: t || 'latest' })}`, 'POST'));
                          }
                        },
                      },
                      {
                        t: 'Enviar para o registo (push)',
                        i: 'upload',
                        f: async () => {
                          if (await confirma('Enviar imagem', `Enviar “${nome(i)}” para o registo?`, 'Enviar', false))
                            novo({ cmd: `docker push ${aspas(nome(i))}`, titulo: 'push' });
                        },
                      },
                      '-',
                      {
                        t: 'Remover…',
                        i: 'trash-2',
                        perigo: true,
                        f: async () => {
                          if (await confirma('Remover imagem', `“${nome(i)}” é eliminada do disco.`, 'Remover'))
                            age(() => eng(`images/${i.RepoTags?.length === 1 ? encodeURIComponent(nome(i)) : i.Id}`, 'DELETE'));
                        },
                      },
                    ]);
                  }),
                ];
              },
            )
          : vazio('layers', 'Sem imagens'),
      );
    }
    async function descarregar() {
      const i = h('input.campo', { placeholder: 'ex.: postgres:17' }),
        l = h('div.d-fich');
      i.addEventListener(
        'input',
        espera(450, async () => {
          const q = i.value.split(':')[0];
          if (q.length < 2) return l.replaceChildren();
          const r = await eng('images/search' + qs({ term: q, limit: 12 })).catch(() => []);
          l.replaceChildren(
            ...r.map((x: any) =>
              h(
                'button',
                {
                  type: 'button',
                  onclick: () => {
                    i.value = x.name;
                  },
                },
                icone('layers', 14),
                x.name,
                x.is_official ? h('em', 'oficial') : null,
                h('span.mudo', x.description?.slice(0, 70)),
              ),
            ),
          );
        }),
      );
      const n = await dialogo(
        'Descarregar imagem',
        [h('label.lab', 'Imagem do Docker Hub ou de outro registo', i), l],
        [['Descarregar', () => i.value.trim() || undefined, 'primario']],
        560,
      );
      if (n) novo({ cmd: `docker pull ${aspas(n as string)}`, titulo: 'pull ' + n, aoFim: ver });
    }
    async function construir() {
      const l: string[] = app.projeto
        ? (await api('/api/fs/indice' + qs({ c: app.projeto }))).filter((f: string) => /(^|\/)(Dockerfile|Containerfile)[^/]*$/.test(f))
        : [];
      if (!l.length) return aviso('Não há nenhum Dockerfile nesta pasta.');
      const s = h(
          'select.campo',
          l.map(f => h('option', f)),
        ),
        t = h('input.campo', {
          value:
            base(app.projeto)
              .toLowerCase()
              .replace(/[^a-z0-9._-]/g, '-') + ':latest',
        }),
        x = h('input.campo', { value: '.' });
      if (
        await dialogo(
          'Construir imagem',
          [h('label.lab', 'Dockerfile', s), h('label.lab', 'Etiqueta', t), h('label.lab', 'Pasta de contexto', x)],
          [['Construir', () => true, 'primario']],
        )
      )
        novo({
          cmd: `docker build -f ${aspas(s.value)} -t ${aspas(t.value)} ${aspas(x.value)}`,
          cwd: app.projeto,
          titulo: 'build',
          aoFim: ver,
        });
    }
    async function executar(img: string) {
      const c = {
        n: h('input.campo', { placeholder: 'opcional' }),
        p: h('input.campo', { placeholder: '8080:80, 5432:5432' }),
        e: h('textarea.campo', { rows: 2, placeholder: 'CHAVE=valor, uma por linha' }),
        v: h('input.campo', { placeholder: './dados:/data' }),
        m: h('input.campo', { placeholder: 'sem limite' }),
        r: h('input', { type: 'checkbox' }),
      };
      const ok = await dialogo(
        'Executar ' + img,
        [
          h('label.lab', 'Nome', c.n),
          h('label.lab', 'Portas (máquina:contentor)', c.p),
          h('label.lab', 'Variáveis de ambiente', c.e),
          h('label.lab', 'Volumes', c.v),
          h('label.lab', 'Limite de RAM em MB', c.m),
          h('label.marca', c.r, 'Remover ao terminar'),
        ],
        [['Executar', () => true, 'primario']],
      );
      if (!ok) return;
      const l = (s: string, re: RegExp) =>
          s
            .split(re)
            .map(x => x.trim())
            .filter(Boolean),
        a = [
          'docker run -d',
          c.r.checked ? '--rm' : '',
          c.n.value ? '--name ' + aspas(c.n.value) : '',
          ...l(c.p.value, /,/).map(x => '-p ' + aspas(x)),
          ...l(c.e.value, /\n/).map(x => '-e ' + aspas(x)),
          ...l(c.v.value, /,/).map(x => '-v ' + aspas(x)),
          parseInt(c.m.value) ? `-m ${parseInt(c.m.value)}m` : '',
          aspas(img),
        ];
      novo({
        cmd: a.filter(Boolean).join(' '),
        titulo: 'run ' + img,
        cwd: app.projeto,
        aoFim: x => {
          if (!x) {
            sec = 'contentores';
            navega();
            ver();
          }
        },
      });
    }
    async function volumes() {
      const [l, cs] = await Promise.all([eng('volumes'), eng('containers/json?all=1')]);
      if (sec !== 'volumes') return;
      const vs = (l.Volumes || []).filter((v: any) => passa(v.Name)),
        us = new Map<string, string[]>();
      for (const c of cs) for (const m of c.Mounts || []) if (m.Name) us.set(m.Name, [...(us.get(m.Name) || []), nomeC(c)]);
      acoes.replaceChildren(
        h(
          'button.bt',
          {
            onclick: async () => {
              const n = await pergunta('Criar volume', 'Nome', '', 'Criar');
              if (n) age(() => eng('volumes/create', 'POST', { Name: n }));
            },
          },
          icone('plus', 14),
          'Criar volume',
        ),
        btIcone('refresh-cw', 'Atualizar', ver),
      );
      corpo.replaceChildren(
        vs.length
          ? tabela(
              ['Volume', 'Usado por'],
              vs.map((v: any) => [
                h('b', { title: v.Mountpoint }, v.Name.length > 60 ? v.Name.slice(0, 20) + '…' : v.Name),
                us.get(v.Name)?.join(', ') || h('span.mudo', 'ninguém'),
              ]),
              k => [
                btIcone('code', 'Inspecionar', () => abrirTexto(vs[k].Name + '.json', JSON.stringify(vs[k], null, 2), 'x.json')),
                btIcone('trash-2', 'Remover', async () => {
                  if (
                    await confirma(
                      'Remover volume',
                      `Todos os dados de “${vs[k].Name}” são eliminados e não podem ser recuperados.`,
                      'Remover',
                    )
                  )
                    age(() => eng('volumes/' + encodeURIComponent(vs[k].Name), 'DELETE'));
                }),
              ],
            )
          : vazio('hard-drive', 'Sem volumes'),
      );
    }
    async function redes() {
      const l = (await eng('networks')).filter((n: any) => passa(n.Name));
      if (sec !== 'redes') return;
      const fixa = (n: any) => ['bridge', 'host', 'none'].includes(n.Name);
      acoes.replaceChildren(
        h(
          'button.bt',
          {
            onclick: async () => {
              const n = await pergunta('Criar rede', 'Nome', '', 'Criar');
              if (n) age(() => eng('networks/create', 'POST', { Name: n }));
            },
          },
          icone('plus', 14),
          'Criar rede',
        ),
        btIcone('refresh-cw', 'Atualizar', ver),
      );
      corpo.replaceChildren(
        tabela(
          ['Rede', 'Tipo', 'Endereços'],
          l.map((n: any) => [h('b', n.Name), n.Driver, n.IPAM?.Config?.[0]?.Subnet || '']),
          k => [
            btIcone('code', 'Inspecionar', () =>
              tenta(async () => abrirTexto(l[k].Name + '.json', JSON.stringify(await eng('networks/' + l[k].Id), null, 2), 'x.json')),
            ),
            fixa(l[k])
              ? null
              : btIcone('trash-2', 'Remover', async () => {
                  if (await confirma('Remover rede', `Remover “${l[k].Name}”?`, 'Remover')) age(() => eng('networks/' + l[k].Id, 'DELETE'));
                }),
          ],
        ),
      );
    }
    async function sistema() {
      const [i, d, cx] = await Promise.all([
        eng('info'),
        eng('system/df'),
        correr('docker', ['context', 'ls', '--format', '{{json .}}'], app.casa),
      ]);
      if (sec !== 'sistema') return;
      const soma = (l: any[], f: (x: any) => number) => (l || []).reduce((a, x) => a + Math.max(0, f(x) || 0), 0),
        ctx = cx.out
          .trim()
          .split('\n')
          .filter(Boolean)
          .map(x => JSON.parse(x));
      const limpa = (t: string, m: string, c: string) =>
        h(
          'button.bt',
          {
            onclick: async () => {
              if (await confirma(t, m, 'Limpar')) novo({ cmd: c, titulo: 'limpeza', aoFim: ver });
            },
          },
          'Limpar…',
        );
      corpo.replaceChildren(
        h(
          'dl.d-info',
          [
            ['Versão', i.ServerVersion],
            ['Sistema', i.OperatingSystem],
            ['Processadores', i.NCPU],
            ['Memória', bytes(i.MemTotal)],
          ].map(([a, b]) => h('div', h('dt', a), h('dd', b))),
        ),
        h('h3', 'Espaço em disco'),
        h(
          'table.d-t',
          h(
            'tbody',
            [
              [
                'Imagens',
                bytes(d.LayersSize ?? d.ImageUsage?.TotalSize ?? 0),
                limpa(
                  'Limpar imagens',
                  'São eliminadas as imagens que nenhum contentor usa. Pode voltar a descarregá-las ou construí-las.',
                  'docker image prune -a -f',
                ),
              ],
              [
                'Contentores parados',
                bytes(soma(d.Containers, (x: any) => x.SizeRw)),
                limpa(
                  'Limpar contentores',
                  'São eliminados todos os contentores parados, incluindo os de outros projetos. Os dados fora de volumes perdem-se.',
                  'docker container prune -f',
                ),
              ],
              ['Volumes', bytes(soma(d.Volumes, (x: any) => x.UsageData?.Size)), h('span.mudo', 'remova um a um na aba Volumes')],
              [
                'Cache de construção',
                bytes(soma(d.BuildCache, (x: any) => x.Size)),
                limpa('Limpar cache', 'A próxima construção de imagens será mais lenta.', 'docker builder prune -f'),
              ],
            ].map(l =>
              h(
                'tr',
                l.map((c, k) => h('td' + (k === 2 ? '.ac' : ''), c)),
              ),
            ),
          ),
        ),
        h('h3', 'Contextos'),
        h(
          'table.d-t',
          h(
            'tbody',
            ctx.map(c =>
              h(
                'tr',
                h('td', h('b', c.Name)),
                h('td.mudo', c.DockerEndpoint),
                h(
                  'td.ac',
                  c.Current
                    ? 'em uso'
                    : h(
                        'button.bt',
                        {
                          onclick: async () => {
                            const r = await correr('docker', ['context', 'use', c.Name], app.casa);
                            r.cod ? aviso(r.err, 'erro') : aviso(`Contexto “${c.Name}” em uso. A mudança demora até 15 segundos.`);
                            ver();
                          },
                        },
                        'Usar',
                      ),
                ),
              ),
            ),
          ),
        ),
        h('h3', 'Registos de imagens'),
        h(
          'p',
          h(
            'button.bt',
            {
              onclick: async () => {
                const r = await pergunta(
                  'Iniciar sessão num registo',
                  'Endereço (vazio é o Docker Hub; ex.: ghcr.io)',
                  'docker.io',
                  'Continuar',
                );
                if (r) novo({ cmd: `docker login ${aspas(r)}`, titulo: 'docker login' });
              },
            },
            'Iniciar sessão…',
          ),
        ),
      );
    }
    const surdo = ouvir('docker', () => {
      if (visivel) ver();
    });
    navega();
    return {
      id: 'docker',
      titulo: 'Docker',
      icone: 'container',
      el,
      mostrar: () => {
        visivel = true;
        ver();
        clearInterval(rel);
        rel = setInterval(() => {
          if (!document.hidden) medir();
        }, 2500);
      },
      esconder: () => {
        visivel = false;
        clearInterval(rel);
      },
      fechar: () => {
        vivo = false;
        clearInterval(rel);
        surdo();
      },
    };
  });
}
const ESTADO: Record<string, string> = {
  running: 'Ligado',
  exited: 'Parado',
  paused: 'Em pausa',
  created: 'Criado',
  restarting: 'A reiniciar',
  dead: 'Com erro',
};
