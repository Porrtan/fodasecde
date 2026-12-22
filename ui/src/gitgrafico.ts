// Gráfico de commits: a mesma lista serve o painel lateral (compacta) e o separador grande.
import {
  app,
  aviso,
  base,
  btIcone,
  confirma,
  correr,
  emitir,
  erro,
  espera,
  h,
  haQuanto,
  icone,
  junto,
  menu,
  ouvir,
  vazio,
  type Item,
} from './util';
import { abrirDif } from './editor';
import { copiar, grupos } from './grupos';
import { iconeFicheiro } from './tema';
import { commitCurto, criarRamo, criarTag, estadoGit, faz, git, irCommit, juntar, mudarRamo, rebase, refs, repo } from './git';

interface C {
  h: string;
  p: string[];
  n: string;
  t: number;
  r: Ref[];
  s: string;
}
interface Ref {
  n: string;
  tipo: 'cab' | 'local' | 'rem' | 'tag';
}
type Seg = [number, number, 0 | 1 | 2, string];
const COR = ['ac', 'azul', 'verde', 'roxo', 'amar', 'ciano', 'verm'],
  S = '\x1f',
  R = '\x1e',
  cor = (i: number) => COR[i % COR.length];
const FORMA = `--format=%H${S}%P${S}%an${S}%at${S}%D${S}%s${R}`;
const leC = (t: string) =>
  t
    .split(R)
    .map(s => s.trim())
    .filter(Boolean)
    .map((l): C => {
      const [hs, p, n, q, r, s] = l.split(S);
      return {
        h: hs,
        p: p ? p.split(' ') : [],
        n,
        t: +q * 1000,
        s: s || '',
        r: (r ? r.split(', ') : []).filter(x => !/^refs\/remotes\/[^/]+\/HEAD$/.test(x)).map(leRef),
      };
    });
const leRef = (x: string): Ref => {
  const cab = x.startsWith('HEAD'),
    y = x.replace('HEAD -> ', '').replace('tag: ', '');
  return {
    n: y.replace(/^refs\/(heads|remotes|tags)\//, ''),
    tipo: cab ? 'cab' : y.startsWith('refs/tags/') ? 'tag' : y.startsWith('refs/remotes/') ? 'rem' : 'local',
  };
};

/** Lista de ficheiros de um commit ou stash; clicar abre o antes e o depois. */
export interface Alt {
  s: string;
  c: string;
  de: string;
  antes: string;
  depois: string;
}
export const leNomes = (t: string, antes: string, depois: string): Alt[] => {
  const p = t.split('\0').filter(Boolean),
    l: Alt[] = [];
  for (let i = 0; i < p.length;) {
    const s = p[i++][0];
    const de = p[i++],
      c = s === 'R' || s === 'C' ? p[i++] : de;
    l.push({ s, de, c, antes, depois });
  }
  return l;
};
export const listaAlt = (l: Alt[], rot: string) =>
  l.slice(0, 400).map(x =>
    h(
      'div.g-f',
      {
        title: x.c,
        tabindex: 0,
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter') verAlt(x, rot);
        },
        onclick: (e: Event) => {
          e.stopPropagation();
          verAlt(x, rot);
        },
      },
      iconeFicheiro(base(x.c), false) || icone('file', 15),
      h('span.nome', base(x.c)),
      h('span.dir', x.c.slice(0, -base(x.c).length - 1)),
      h('span.let.l-' + x.s, x.s),
    ),
  );
async function verAlt(x: Alt, rot: string) {
  const m = (r: string) => correr('git', ['show', r], repo).then(r => (r.cod ? '' : r.out.replace(/\r\n/g, '\n')));
  const [a, b] = await Promise.all([x.s === 'A' || !x.antes ? '' : m(`${x.antes}:${x.de}`), x.s === 'D' ? '' : m(`${x.depois}:${x.c}`)]);
  abrirDif(`${base(x.c)} (${rot})`, `difc:${x.depois}:${x.c}`, a, b, base(x.c), junto(repo, x.c));
}

export function criarGrafico(op: {
  compacto?: boolean;
  fich?: string;
  todos: () => boolean;
  filtro?: () => string;
  aoDetalhe?: (n: Node[] | null) => void;
}) {
  const { compacto = false, fich = '' } = op,
    PAG = compacto ? 80 : 250,
    A = compacto ? 26 : 28,
    LG = compacto ? 11 : 13,
    X = (i: number) => (compacto ? 14 : 11) + i * LG;
  const corpo: HTMLElement = h('div.gr-lista' + (compacto ? '.compacta' : ''), { tabindex: 0, role: 'listbox', 'aria-label': 'Commits' });
  let cs: C[] = [],
    pistas: (string | null)[] = [],
    fim = false,
    aLer = false,
    outra = false,
    sel = '',
    visto = '',
    velho = true,
    vivo = true,
    subir = new Set<string>(),
    descer = new Set<string>();
  const marcaDe = () =>
    [repo, estadoGit.cabeca, estadoGit.ramo, ...refs.ramos.map(r => r.n + r.h), refs.tags.length, op.todos(), op.filtro?.() || ''].join();

  async function carregar(novo = false) {
    if (!repo) {
      corpo.replaceChildren();
      return;
    }
    if (aLer) {
      outra ||= novo;
      return;
    }
    if (fim && !novo) return;
    aLer = true;
    const meu = repo;
    try {
      if (novo) {
        fim = false;
        visto = marcaDe();
        velho = false;
      }
      const q = op.filtro?.().trim() || '',
        plano = !!(q || fich),
        salta = novo ? 0 : cs.length,
        e = estadoGit;
      const onde = fich
        ? ['HEAD']
        : op.todos()
          ? ['--branches', '--remotes', '--tags', 'HEAD']
          : ['HEAD', ...(e.upstream && refs.ramos.some(r => r.n === e.upstream) ? [e.upstream] : [])];
      const ler = async (x: string[], y: string[] = []) =>
        leC(await git(['log', '--topo-order', '--decorate=full', '-n', String(PAG), '--skip', String(salta), FORMA, ...x, ...onde, ...y]));
      let l: C[];
      if (q) {
        const [a, b, c] = await Promise.all([
          ler(['-i', '-F', '--grep=' + q]),
          ler(['-i', '-F', '--author=' + q]),
          /^[0-9a-f]{4,40}$/i.test(q) && !salta
            ? correr('git', ['log', '-1', '--decorate=full', FORMA, q], repo).then(r => (r.cod ? [] : leC(r.out)))
            : [],
        ]);
        l = [...new Map([...c, ...a, ...b].map(x => [x.h, x])).values()].sort((a, b) => b.t - a.t);
        fim = true;
      } else {
        const lista = (g: string, n: number) =>
          n
            ? correr('git', ['rev-list', '-n', '500', g], repo).then(r => new Set(r.cod ? [] : r.out.split('\n').filter(Boolean)))
            : Promise.resolve(new Set<string>());
        const [x, s, d] = await Promise.all([
          ler(fich ? ['--follow'] : [], fich ? ['--', fich] : []),
          novo ? lista('@{upstream}..HEAD', e.frente) : subir,
          novo ? lista('HEAD..@{upstream}', e.atras) : descer,
        ]);
        l = x;
        subir = s;
        descer = d;
        if (l.length < PAG) fim = true;
      }
      if (meu !== repo || !vivo) return void (outra = vivo);
      const y = corpo.scrollTop;
      if (novo) {
        cs = [];
        pistas = [];
        corpo.replaceChildren();
      }
      corpo.append(...l.map(c => linha(c, plano)));
      cs.push(...l);
      if (novo) corpo.scrollTop = y;
      if (!cs.length)
        corpo.replaceChildren(
          vazio('git-commit-horizontal', 'Sem commits', q ? 'Nenhum corresponde ao filtro.' : 'Faça o primeiro commit para ver o gráfico.'),
        );
    } catch (x: any) {
      fim = true;
      cs = [];
      corpo.replaceChildren(
        vazio(
          'git-commit-horizontal',
          'Sem commits',
          /unknown revision|ambiguous argument|does not have any commits|bad revision/.test(x.message)
            ? 'Faça o primeiro commit para ver o gráfico.'
            : x.message,
        ),
      );
    } finally {
      aLer = false;
      if (outra) {
        outra = false;
        carregar(true);
      }
    }
  }
  function svg(seg: Seg[], col: number, larg: number, cabeca: boolean) {
    const w = Math.max(compacto ? 24 : 28, X(larg) + (compacto ? 8 : 4)),
      n = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    n.setAttribute('width', String(compacto ? Math.min(w, 112) : w));
    n.setAttribute('height', String(A));
    // tipo 0: passa; 1: entra no commit; 2: sai do commit
    n.innerHTML =
      seg
        .map(([a, b, t, c]) => {
          const [y1, y2] = t === 0 ? [0, A] : t === 1 ? [0, A / 2] : [A / 2, A],
            x1 = X(a),
            x2 = X(b),
            m = (y1 + y2) / 2;
          return `<path d="M${x1} ${y1}${x1 === x2 ? `V${y2}` : `C${x1} ${m + 3} ${x2} ${m - 3} ${x2} ${y2}`}" stroke="var(--${c})" fill="none" stroke-width="1.75"/>`;
        })
        .join('') +
      (cabeca
        ? `<circle cx="${X(col)}" cy="${A / 2}" r="5" fill="var(--lado)" stroke="var(--${cor(col)})" stroke-width="2"/><circle cx="${X(col)}" cy="${A / 2}" r="2" fill="var(--${cor(col)})"/>`
        : `<circle cx="${X(col)}" cy="${A / 2}" r="3.75" fill="var(--${cor(col)})"/>`);
    return n;
  }
  const chip = (r: Ref, curto: boolean) =>
    h(
      'span.ref.' + r.tipo,
      { title: { cab: 'Está neste ramo: ', local: 'Ramo: ', rem: 'No servidor: ', tag: 'Etiqueta: ' }[r.tipo] + r.n },
      icone(r.tipo === 'tag' ? 'tag' : r.tipo === 'rem' ? 'cloud' : r.tipo === 'cab' ? 'check' : 'git-branch', 11),
      curto ? null : h('span', r.n),
    );
  function linha(c: C, plano: boolean) {
    const cab = c.h === estadoGit.cabeca;
    let g: Node,
      resto: number[] = [];
    if (plano) g = svg([], 0, 0, cab);
    else {
      const antes = [...pistas];
      let col = pistas.indexOf(c.h);
      if (col < 0) {
        col = pistas.indexOf(null);
        if (col < 0) col = pistas.length;
      }
      const seg: Seg[] = [];
      antes.forEach((x, i) => {
        if (x === null) return;
        if (x === c.h) {
          seg.push([i, col, 1, cor(i)]);
          pistas[i] = null;
        } else seg.push([i, i, 0, cor(i)]);
      });
      c.p.forEach((p, k) => {
        let j = k === 0 ? -1 : pistas.indexOf(p);
        if (j < 0) {
          if (k === 0) j = col;
          else {
            j = pistas.findIndex((x, i) => x === null && i !== col);
            if (j < 0) j = Math.max(pistas.length, col + 1);
          }
          while (pistas.length < j) pistas.push(null);
          pistas[j] = p;
        }
        seg.push([col, j, 2, cor(k ? j : col)]);
      });
      while (pistas.length && pistas[pistas.length - 1] === null) pistas.pop();
      resto = pistas.map((x, i) => (x === null ? -1 : i)).filter(i => i >= 0);
      g = svg(seg, col, Math.max(col, antes.length - 1, pistas.length - 1), cab);
    }
    const env = subir.has(c.h)
        ? h('span.pend', { title: 'Por enviar' }, icone('arrow-up', 12))
        : descer.has(c.h)
          ? h('span.pend', { title: 'Por receber' }, icone('arrow-down', 12))
          : null,
      chips = c.r.map(r => chip(r, compacto && r.tipo !== 'cab'));
    const e: any = h(
      'div.gr-l' + (cab ? '.cabeca' : ''),
      {
        'data-h': c.h,
        role: 'option',
        title: compacto ? `${c.s}\n${c.n}, ${new Date(c.t).toLocaleString('pt-PT')}` : null,
        onclick: () => detalhe(c, e),
        oncontextmenu: (ev: MouseEvent) => menu(ev, acoes(c)),
      },
      g,
      compacto
        ? [h('span.msg', c.s), env, chips.length ? h('span.chips', chips) : null]
        : [h('span.msg', chips, c.s), env, h('span.quem', c.n), h('time', { title: new Date(c.t).toLocaleString('pt-PT') }, haQuanto(c.t))],
    );
    e.pistas = resto;
    return e;
  }
  async function detalhe(c: C, e: any) {
    const fechar = () => {
      sel = '';
      corpo.querySelector('.gr-l.on')?.classList.remove('on');
      corpo.querySelector('.gr-ab')?.remove();
      op.aoDetalhe?.(null);
    };
    if (sel === c.h && compacto) return fechar();
    fechar();
    sel = c.h;
    e.classList.add('on');
    const [t, f] = await Promise.all([
      git(['show', '-s', '--format=%B', c.h]),
      git(['diff-tree', '-r', '-m', '--first-parent', '--root', '--no-commit-id', '--name-status', '-M', '-z', c.h]),
    ]).catch(x => {
      erro(x);
      return ['', ''];
    });
    if (sel !== c.h) return;
    const l = leNomes(f, c.p[0] || '', c.h),
      quando = new Date(c.t).toLocaleString('pt-PT', { dateStyle: 'medium', timeStyle: 'short' });
    const bt = h(
        'button.hash',
        {
          title: 'Copiar o hash',
          onclick: (ev: Event) => {
            ev.stopPropagation();
            copiar(c.h);
            aviso('Hash copiado.');
          },
        },
        commitCurto(c.h),
        icone('copy', 12),
      ),
      nomes = h('p.mudo', `${c.n}, ${quando}`),
      tit = h('h3', `${l.length} ficheiro${l.length === 1 ? '' : 's'}`);
    if (!compacto)
      return op.aoDetalhe?.(
        [
          h('header', bt, btIcone('x', 'Fechar', fechar)),
          h('p.corpo-msg', t.trim()),
          nomes,
          c.r.length
            ? h(
                'p.chips-det',
                c.r.map(r => chip(r, false)),
              )
            : null,
          tit,
          ...listaAlt(l, c.h.slice(0, 7)),
        ].filter(Boolean) as Node[],
      );
    const larg = Math.min(112, Math.max(24, X(Math.max(0, ...e.pistas)) + 8));
    e.after(
      h(
        'div.gr-ab',
        { style: { 'padding-left': larg + 'px' } },
        e.pistas.map((i: number) => (X(i) < 112 ? h('i.fio', { style: { left: X(i) - 1 + 'px', background: `var(--${cor(i)})` } }) : null)),
        h(
          'div.gr-info',
          h('p.corpo-msg', t.trim()),
          nomes,
          c.r.length
            ? h(
                'p.chips-det',
                c.r.map(r => chip(r, false)),
              )
            : null,
          h(
            'div.linha',
            bt,
            h('span.mudo', tit.textContent),
            btIcone(
              'ellipsis',
              'Mais ações neste commit',
              ev => {
                const q = (ev.currentTarget as HTMLElement).getBoundingClientRect();
                menu({ clientX: q.left, clientY: q.bottom + 4, stopPropagation: () => ev.stopPropagation() }, acoes(c));
              },
              14,
            ),
          ),
        ),
        listaAlt(l, c.h.slice(0, 7)),
      ),
    );
  }
  const acoes = (c: C): Item[] => {
    const e = estadoGit,
      rs = c.r.filter(
        r => r.tipo === 'local' || (r.tipo === 'rem' && !refs.ramos.some(x => !x.rem && x.n === r.n.slice(r.n.indexOf('/') + 1))),
      );
    return [
      ...rs.map(r => ({
        t: `Mudar para ${r.n}`,
        i: r.tipo === 'rem' ? 'cloud' : 'check',
        f: () => {
          mudarRamo(r.n, r.tipo === 'rem' ? ['switch', '--track', r.n] : undefined);
        },
      })),
      ...(rs.length ? ['-' as const] : []),
      {
        t: 'Criar ramo aqui…',
        i: 'git-branch-plus',
        f: () => {
          criarRamo(c.h);
        },
      },
      {
        t: 'Criar etiqueta…',
        i: 'tag',
        f: () => {
          criarTag(c.h);
        },
      },
      {
        t: 'Ir para este commit',
        i: 'eye',
        f: () => {
          irCommit(c.h);
        },
      },
      '-',
      {
        t: `Aplicar em ${e.ramo} (cherry-pick)`,
        i: 'copy',
        f: () => {
          faz(['cherry-pick', ...(c.p.length > 1 ? ['-m', '1'] : []), c.h], 'Commit aplicado.');
        },
      },
      {
        t: 'Reverter commit',
        i: 'undo-2',
        f: () => {
          faz(['revert', '--no-edit', ...(c.p.length > 1 ? ['-m', '1'] : []), c.h], 'Commit revertido.');
        },
      },
      {
        t: `Juntar a ${e.ramo}`,
        i: 'git-merge',
        f: () => {
          juntar(c.h);
        },
      },
      {
        t: `Rebase de ${e.ramo} para aqui`,
        f: () => {
          rebase(c.h);
        },
      },
      '-',
      {
        t: 'Recuar o ramo',
        i: 'history',
        sub: [
          {
            t: 'Manter alterações preparadas (soft)',
            f: async () => {
              if (
                await confirma(
                  'Recuar o ramo',
                  `“${e.ramo}” passa a apontar para ${commitCurto(c.h)}. As alterações posteriores ficam preparadas.`,
                  'Recuar',
                )
              )
                faz(['reset', '--soft', c.h]);
            },
          },
          {
            t: 'Manter alterações por preparar (mixed)',
            f: async () => {
              if (
                await confirma(
                  'Recuar o ramo',
                  `“${e.ramo}” passa a apontar para ${commitCurto(c.h)}. As alterações posteriores ficam por preparar.`,
                  'Recuar',
                )
              )
                faz(['reset', '--mixed', c.h]);
            },
          },
          {
            t: 'Apagar tudo (hard)',
            perigo: true,
            f: async () => {
              if (
                await confirma(
                  'Recuar e apagar alterações',
                  `“${e.ramo}” volta a ${commitCurto(c.h)}. Todas as alterações por guardar perdem-se sem recuperação.`,
                  'Apagar e recuar',
                )
              ) {
                await faz(['reset', '--hard', c.h]);
                emitir('disco', []);
              }
            },
          },
        ],
      },
      '-',
      {
        t: 'Copiar hash',
        f: () => {
          copiar(c.h);
        },
      },
      {
        t: 'Copiar mensagem',
        f: () => {
          copiar(c.s);
        },
      },
    ];
  };
  corpo.addEventListener('scroll', () => {
    if (corpo.scrollTop + corpo.clientHeight > corpo.scrollHeight - 600) carregar();
  });
  corpo.addEventListener('keydown', (ev: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp'].includes(ev.key) || (ev.target as Element).closest('.g-f')) return;
    const i = cs.findIndex(c => c.h === sel) + (ev.key === 'ArrowDown' ? 1 : -1);
    if (cs[i]) {
      const e = corpo.querySelector(`[data-h="${cs[i].h}"]`)!;
      detalhe(cs[i], e);
      e.scrollIntoView({ block: 'nearest' });
    }
    ev.preventDefault();
  });
  // Só lê o histórico quando está à vista; escondido, fica marcado como desatualizado.
  const ver = new IntersectionObserver(x => {
    if (x.some(y => y.isIntersecting) && velho) carregar(true);
  });
  ver.observe(corpo);
  const talvez = () => {
    if (vivo && marcaDe() !== visto) {
      velho = true;
      if (corpo.offsetParent) carregar(true);
    }
  };
  const surdos = [ouvir('refsGit', talvez), ouvir('estadoGit', talvez)];
  return {
    corpo,
    carregar: () => carregar(true),
    irCabeca: () => {
      const e = corpo.querySelector('.gr-l.cabeca');
      e ? e.scrollIntoView({ block: 'center' }) : aviso('O commit atual está mais abaixo no histórico.');
    },
    fechar: () => {
      vivo = false;
      surdos.forEach(f => f());
      ver.disconnect();
    },
  };
}

export function abrirGrafico(fich = '') {
  const id = 'grafico:' + fich;
  if (!repo) return aviso('Este projeto não tem um repositório git.');
  grupos.abrir(id, () => {
    const det = h('aside.gr-det', { hidden: true }),
      filtro = h('input.campo', { placeholder: 'Filtrar por mensagem, autor ou hash', 'aria-label': 'Filtrar commits' }),
      todos = h('input', { type: 'checkbox', checked: true });
    const g = criarGrafico({
      fich,
      todos: () => todos.checked,
      filtro: () => filtro.value,
      aoDetalhe: n => {
        det.hidden = !n;
        if (n) det.replaceChildren(...n);
      },
    });
    filtro.addEventListener('input', espera(350, g.carregar));
    todos.addEventListener('change', g.carregar);
    const el = h(
      'div.grafico',
      h(
        'div.barra',
        fich ? h('b', 'Histórico de ' + base(fich)) : h('label.marca', todos, 'Todos os ramos'),
        filtro,
        btIcone('crosshair', 'Ir para o commit atual', g.irCabeca),
        btIcone('refresh-cw', 'Atualizar', g.carregar),
      ),
      h('div.gr-corpo', g.corpo, det),
    );
    return {
      id,
      titulo: fich ? 'Histórico: ' + base(fich) : 'Gráfico de commits',
      icone: 'git-graph',
      el,
      fechar: g.fechar,
      foco: () => g.corpo.focus(),
    };
  });
}
