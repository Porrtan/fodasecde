// Painéis laterais: procurar, projeto (Node, frameworks, scripts), extensões e temas.
import {
  api,
  app,
  aviso,
  base,
  btIcone,
  correr,
  emitir,
  erro,
  espera,
  h,
  icone,
  junto,
  menuDe,
  ouvir,
  qs,
  tenta,
  urlExt,
  vazio,
  bytes,
  confirma,
  pergunta,
  token,
  emWindows,
  deSistema,
} from './util';
import { abrir } from './editor';
import { novo } from './terminal';
import { EMBUTIDOS, amostra, carregarCatalogo, doVSCode, extensoes, iconeFicheiro, temas, usarTema, type RefTema } from './tema';

// ---------- procurar ----------
const P = { maiusculas: false, palavra: false, regex: false };
let corta: AbortController | null = null;
const res = h('div.p-res'),
  inf = h('p.mudo.pad'),
  q = h('input.campo', { placeholder: 'Procurar nos ficheiros', 'aria-label': 'Procurar nos ficheiros', spellcheck: 'false' });
const tg = (k: keyof typeof P, i: string, d: string) => {
  const b = btIcone(
    i,
    d,
    () => {
      P[k] = !P[k];
      b.classList.toggle('on', P[k]);
      b.setAttribute('aria-pressed', String(P[k]));
      procura();
    },
    15,
  );
  return b;
};
async function procura() {
  corta?.abort();
  if (q.value.length < 2 || !app.projeto) {
    res.replaceChildren();
    inf.textContent = '';
    return;
  }
  corta = new AbortController();
  inf.textContent = 'A procurar…';
  try {
    const r = await api(
        '/api/fs/procurar' +
          qs({
            c: app.projeto,
            q: q.value,
            ...Object.fromEntries(
              Object.entries(P)
                .filter(([, v]) => v)
                .map(([k]) => [k, 1]),
            ),
          }),
        undefined,
        corta.signal,
      ),
      g = new Map<string, any[]>();
    for (const o of r.res) g.set(o.f, [...(g.get(o.f) || []), o]);
    inf.textContent = r.res.length
      ? `${r.limite ? 'Mais de ' : ''}${r.res.length} resultado${r.res.length > 1 ? 's' : ''} em ${g.size} ficheiro${g.size > 1 ? 's' : ''}`
      : 'Sem resultados.';
    res.replaceChildren(
      ...[...g].slice(0, 300).map(([f, l]) =>
        h(
          'details',
          { open: g.size < 40 },
          h(
            'summary',
            icone('chevron-right', 13),
            iconeFicheiro(base(f), false) || icone('file', 15),
            h('span.nome', base(f)),
            h('span.dir', f.slice(0, -base(f).length - 1)),
            h('span.conta', l.length),
          ),
          l.slice(0, 100).map(o => {
            const c = [...o.t],
              esp = o.t.length - o.t.trimStart().length;
            return h(
              'button',
              {
                title: `${f}:${o.l}`,
                onclick: () => abrir(junto(app.projeto, f), { linha: o.l, coluna: o.p, fim: o.p + o.n, previa: true }),
              },
              c.slice(Math.min(esp, o.c), o.c).join(''),
              h('mark', c.slice(o.c, o.e).join('')),
              c.slice(o.e).join(''),
            );
          }),
        ),
      ),
    );
  } catch (e: any) {
    if (e.name !== 'AbortError') {
      inf.textContent = e.message;
      res.replaceChildren();
    }
  }
}
q.addEventListener('input', espera(300, procura));
q.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key === 'Enter') procura();
});
export const elProcurar = h(
  'div.lado-c',
  h('header', h('h2', 'Procurar')),
  h(
    'div.p-cx',
    q,
    h(
      'div.p-op',
      tg('maiusculas', 'case-sensitive', 'Distinguir maiúsculas'),
      tg('palavra', 'whole-word', 'Palavra inteira'),
      tg('regex', 'regex', 'Expressão regular'),
    ),
  ),
  inf,
  res,
);
export const focaProcura = (t = '') => {
  if (t) {
    q.value = t;
    procura();
  }
  q.focus();
  q.select();
};

// ---------- projeto ----------
export let node: any = null,
  fws: any[] = [];
export const iconeFw = (f: any, t = 16) =>
  h('img.fw', {
    src: `/static/fw/${f.icone}.svg`,
    width: t,
    height: t,
    alt: f.nome,
    title: f.nome + (f.versao ? ' ' + f.versao : '') + (f.pasta ? ` (${f.pasta}/)` : ''),
  });
const corpoP = h('div.pr');
let pastaNode = '';
export const elProjeto = h(
  'div.lado-c',
  h(
    'header',
    h('h2', 'Node e scripts'),
    h(
      'div.acoes',
      btIcone('refresh-cw', 'Detetar de novo', () => detetar()),
    ),
  ),
  corpoP,
);
export async function detetar() {
  if (!app.projeto) {
    node = null;
    fws = [];
    desenharP();
    emitir('detetado');
    return;
  }
  fws = await api('/api/frameworks' + qs({ c: app.projeto })).catch(() => []);
  // Em projetos com subpastas, usa a primeira que tenha package.json.
  pastaNode = app.projeto;
  node = await api('/api/node' + qs({ c: app.projeto })).catch(() => null);
  if (node && !node.temPacote)
    for (const f of fws)
      if (f.pasta) {
        const n = await api('/api/node' + qs({ c: junto(app.projeto, f.pasta) })).catch(() => null);
        if (n?.temPacote) {
          node = n;
          pastaNode = n.pasta;
          break;
        }
      }
  if (node) pastaNode = node.pasta;
  desenharP();
  emitir('detetado');
  const g = node?.problemas?.find((p: any) => p.acao === 'instalar' || p.acao === 'npmrc');
  if (g && node.temPacote) aviso(g.texto, 'info', [[g.acao === 'instalar' ? 'Instalar versão' : 'Corrigir', () => resolve(g.acao)]]);
}
const G = () => node?.gestor || 'npm';
async function resolve(a: string) {
  if (a === 'instalar')
    novo({
      cmd: emWindows()
        ? `nvm install ${node.instalar.replace(/^--lts$/, 'lts').replace(/[^\w.]/g, '')}`
        : `bash -c 'export NVM_DIR="\${NVM_DIR:-$HOME/.nvm}"; . "$NVM_DIR/nvm.sh" --no-use && nvm install ${node.instalar.replace(/[^\w.\/-]/g, '')}'`,
      titulo: 'nvm install',
      aoFim: c => {
        if (!c) detetar();
      },
    });
  else if (a === 'dependencias') novo({ cmd: `${G()} install`, cwd: pastaNode, titulo: G() + ' install', aoFim: () => detetar() });
  else if (
    a === 'npmrc' &&
    (await confirma(
      'Corrigir o ~/.npmrc',
      'As linhas “prefix” e “globalconfig” passam a comentário. É guardada uma cópia do ficheiro atual.',
      'Corrigir',
      false,
    ))
  ) {
    await tenta(() => api('/api/node/npmrc', {}));
    detetar();
  }
}
function desenharP() {
  if (!app.projeto) return corpoP.replaceChildren(vazio('package', 'Abra uma pasta'));
  corpoP.replaceChildren(
    ...([
      fws.length
        ? h(
            'section',
            h('h3', 'Tecnologias'),
            h(
              'div.fws',
              fws.map(f =>
                h(
                  'div',
                  iconeFw(f, 22),
                  h('span', f.nome),
                  h('small.mudo', [f.versao, f.pasta && f.pasta + '/'].filter(Boolean).join('  ')),
                ),
              ),
            ),
          )
        : null,
      node?.temPacote
        ? h(
            'section',
            h('h3', 'Node e npm'),
            h(
              'dl',
              [
                ['Node em uso', node.usada || 'nenhum'],
                ['npm', node.npm || '—'],
                ['Pedido pelo projeto', node.exigida || 'não indica'],
                ['Razão', node.origem],
                ['Gestor de pacotes', node.gestor],
                ['Omissão do nvm', node.omissao],
              ]
                .filter(x => x[1])
                .map(([a, b]) => h('div', h('dt', a), h('dd', b))),
            ),
            node.problemas.map((p: any) =>
              h(
                'div.prob',
                icone('triangle-alert', 15),
                h('span', p.texto),
                p.acao
                  ? h(
                      'button.bt.mini',
                      { onclick: () => resolve(p.acao) },
                      p.acao === 'dependencias' ? 'Instalar' : p.acao === 'npmrc' ? 'Corrigir' : 'Instalar versão',
                    )
                  : null,
              ),
            ),
            !node.problemas.length ? h('p.ok', icone('check', 14), 'Os terminais e scripts já usam esta versão.') : null,
            node.usada && !node.fixada && node.satisfeita
              ? h(
                  'button.bt',
                  {
                    onclick: async () => {
                      await tenta(() => api('/api/node/fixar', { Pasta: pastaNode, Versao: node.usada }));
                      aviso(`Criado .nvmrc com a versão ${node.usada}.`);
                      detetar();
                    },
                  },
                  'Fixar no projeto (.nvmrc)',
                )
              : null,
          )
        : null,
      node && Object.keys(node.scripts).length
        ? h(
            'section',
            h('h3', 'Scripts'),
            Object.entries(node.scripts).map(([n, c]) =>
              h(
                'button.script',
                {
                  title: String(c),
                  onclick: () => {
                    novo({ cmd: `${G()} run '${n.replace(/'/g, '')}'`, cwd: pastaNode, titulo: n });
                  },
                },
                icone('play', 13),
                h('b', n),
                h('span.mudo', String(c)),
              ),
            ),
          )
        : null,
    ].filter(Boolean) as Node[]),
  );
  if (!corpoP.children.length)
    corpoP.replaceChildren(vazio('package', 'Nada detetado', 'Não encontrei um framework conhecido nesta pasta.'));
}

// ---------- extensões e temas ----------
const corpoT = h('div.tm'),
  fT = h('input.campo', { placeholder: 'Procurar tema', 'aria-label': 'Procurar tema' });
let vistaT = 'meus';
const navT = h('div.seg');
export const elTemas = h(
  'div.lado-c',
  h('header', h('h2', 'Temas e extensões'), h('div.acoes', btIcone('upload', 'Instalar de um ficheiro .vsix', deFicheiro))),
  navT,
  h('div.p-cx', fT),
  corpoT,
);
const navegaT = () =>
  navT.replaceChildren(
    ...[
      ['meus', 'Instalados'],
      ['loja', 'Mais temas'],
      ['ext', 'VS Code'],
    ].map(([k, t]) =>
      h(
        'button' + (k === vistaT ? '.on' : ''),
        {
          onclick: () => {
            vistaT = k;
            navegaT();
            verTemas();
          },
        },
        t,
      ),
    ),
  );
const obs = new IntersectionObserver(es => {
  for (const e of es)
    if (e.isIntersecting) {
      obs.unobserve(e.target);
      const a = e.target as HTMLElement;
      amostra(a.dataset.t!)
        .then(m => {
          const p = a.querySelector('.am') as HTMLElement;
          p.style.background = m.bg;
          p.replaceChildren(
            h('i', { style: { background: m.lado } }),
            h(
              'span',
              [5, 8, 4, 6, 7].map((w, i) => h('b', { style: { background: m.cores[i], width: w * 3 + 'px' } })),
            ),
          );
        })
        .catch(() => {});
    }
});
const semPrefixo = (l: RefTema[]) => {
  const p = l[0].nome.split(' ')[0] + ' ';
  return l.length > 3 && l.every(t => t.nome.startsWith(p) && t.nome.length > p.length) ? p.length : 0;
};
const cartao = (id: string, n: string, tit = n) => {
  const e = h(
    'button.tema' + (app.def.tema === id ? '.on' : ''),
    {
      title: tit,
      'data-t': id,
      onclick: async () => {
        await tenta(() => usarTema(id));
        corpoT.querySelectorAll('.tema').forEach((x: any) => x.classList.toggle('on', x.dataset.t === id));
      },
    },
    h('div.am'),
    h('span', n),
  );
  obs.observe(e);
  return e;
};
export async function verTemas() {
  navegaT();
  const f = fT.value.toLowerCase(),
    v = vistaT;
  fT.parentElement!.hidden = v === 'ext';
  fT.placeholder = v === 'loja' ? 'Procurar no Open VSX' : 'Procurar tema';
  if (v === 'meus') {
    const g = new Map<string, RefTema[]>();
    for (const t of temas) if (t.nome.toLowerCase().includes(f)) g.set(t.ext, [...(g.get(t.ext) || []), t]);
    const ic = extensoes.filter(e => e.icones?.length);
    corpoT.replaceChildren(
      h(
        'section',
        h('h3', 'FodaSeCode'),
        h(
          'div.grelha',
          Object.keys(EMBUTIDOS)
            .filter(n => n.toLowerCase().includes(f))
            .map(n => cartao(n, n)),
        ),
      ),
      ...[...g].map(([id, l]) =>
        h(
          'section',
          h(
            'h3',
            l[0].extNome,
            h('span.conta', l.length),
            h(
              'span.acoes',
              btIcone('trash-2', 'Remover', () => remover(id, l[0].extNome), 14),
            ),
          ),
          h(
            'div.grelha',
            l.map(t => cartao(t.id, t.nome.slice(semPrefixo(l)), t.nome)),
          ),
        ),
      ),
      ic.length
        ? h(
            'section',
            h('h3', 'Ícones de ficheiros'),
            h(
              'select.campo',
              {
                onchange: async (e: any) => {
                  await app.guarda('icones', e.target.value);
                  await carregarCatalogo();
                  emitir('icones');
                },
              },
              ic.flatMap(e => e.icones.map((i: any) => h('option', { value: i.id, selected: i.id === app.def.icones }, i.label))),
            ),
          )
        : '',
    );
  } else if (v === 'loja') {
    corpoT.replaceChildren(h('p.mudo.pad', 'A carregar…'));
    let r: any;
    try {
      r = await api('/api/ext/procurar' + qs({ q: fT.value }));
    } catch (e: any) {
      return corpoT.replaceChildren(vazio('cloud', 'Sem ligação', e.message));
    }
    if (vistaT !== 'loja') return;
    const tem = new Set(extensoes.map(e => e.id));
    corpoT.replaceChildren(
      ...(r.extensions?.length
        ? r.extensions.map((x: any) => {
            const id = `${x.namespace}.${x.name}`.toLowerCase(),
              b = h(
                'button.bt.mini',
                {
                  disabled: tem.has(id),
                  onclick: async () => {
                    b.disabled = true;
                    b.textContent = 'A instalar…';
                    try {
                      const e = await api('/api/ext/instalar', { Namespace: x.namespace, Name: x.name, Version: x.version });
                      await carregarCatalogo();
                      emitir('icones');
                      b.textContent = 'Instalado';
                      const t = temas.find(t => t.ext === e.id);
                      aviso(
                        `“${e.nome}” instalado.`,
                        'info',
                        t
                          ? [
                              [
                                'Usar agora',
                                () => {
                                  usarTema(t.id);
                                },
                              ],
                            ]
                          : [
                              [
                                'Ver instalados',
                                () => {
                                  vistaT = 'meus';
                                  verTemas();
                                },
                              ],
                            ],
                      );
                    } catch (e) {
                      erro(e);
                      b.disabled = false;
                      b.textContent = 'Instalar';
                    }
                  },
                },
                tem.has(id) ? 'Instalado' : 'Instalar',
              );
            return h(
              'div.ext',
              x.files?.icon?.startsWith('https://')
                ? h('img', { src: x.files.icon, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
                : icone('palette', 20),
              h(
                'div',
                h('b', x.displayName || x.name),
                h('p.mudo', x.description),
                h(
                  'small.mudo',
                  `${x.namespace}, ${new Intl.NumberFormat('pt-PT', { notation: 'compact', maximumFractionDigits: 1 }).format(x.downloadCount || 0)} transf.`,
                ),
              ),
              b,
            );
          })
        : [vazio('palette', 'Sem resultados')]),
    );
  } else {
    corpoT.replaceChildren(
      h(
        'div.p-cx',
        h(
          'button.bt',
          {
            onclick: async (e: any) => {
              e.target.disabled = true;
              const r = await tenta(() => api('/api/ext/importar', {}));
              if (r) {
                await carregarCatalogo();
                emitir('icones');
                aviso(`${r.importadas} extensões copiadas do VS Code.`);
              }
              verTemas();
            },
          },
          icone('refresh-cw', 14),
          'Copiar de novo do VS Code',
        ),
      ),
      ...doVSCode.map(x => {
        const [est, t] =
          PONTE[x.id] ||
          (x.instalada ? ['sim', 'Conteúdo importado.'] : ['nao', 'Não funciona no FodaSeCode: precisa do motor de extensões do VS Code.']);
        return h(
          'div.ext',
          icone(est === 'sim' ? 'check' : est === 'parte' ? 'info' : 'x', 16),
          h('div', h('b', x.nome), h('small.mudo', ' ' + x.versao), h('p.mudo', t)),
        );
      }),
    );
  }
}
const PONTE: Record<string, [string, string]> = {
  'anthropic.claude-code': ['sim', 'Painel próprio, ligado ao mesmo Claude Code e às mesmas conversas.'],
  'dp-faces.dplanets-theme': ['sim', 'Todos os temas importados.'],
  'sallar.vscode-duotone-dark': ['sim', 'Todos os temas importados.'],
  'pkief.material-icon-theme': ['sim', 'Ícones importados.'],
  'jakobhoeg.vscode-pokemon': ['sim', 'Os seus Pokémon passeiam por baixo dos ficheiros.'],
  'nicosmartworking.cat-clapping': ['sim', 'O gato aplaude quando um script, build ou comando do FodaSeCode acaba bem.'],
  'tomoki1207.pdf': ['sim', 'Os PDF abrem com este visualizador.'],
  'ms-azuretools.vscode-docker': ['sim', 'Substituída pela aba Docker.'],
  'ms-azuretools.vscode-containers': ['sim', 'Substituída pela aba Docker, com a RAM de cada contentor.'],
  'vue.volar': ['parte', 'Tipos, sugestões e erros no código dos .vue. Os erros dentro do template são limitados.'],
  'ms-python.python': ['parte', 'Executar ficheiros e usar o venv do projeto. Sem testes nem notebooks.'],
  'ms-python.vscode-python-envs': ['parte', 'O .venv do projeto é ativado sozinho nos terminais.'],
  'ms-python.vscode-pylance': [
    'parte',
    'Trocada pelo Pyright, o motor aberto da mesma equipa. A licença do Pylance só permite o uso no VS Code.',
  ],
  'ms-python.debugpy': ['nao', 'O depurador passo a passo ainda não existe no FodaSeCode.'],
  'ms-vscode-remote.remote-containers': [
    'parte',
    'Terminal e ficheiros de qualquer contentor na aba Docker. Não abre a pasta dentro do contentor.',
  ],
};
fT.addEventListener('input', espera(350, verTemas));
async function remover(id: string, n: string) {
  if (!(await confirma('Remover extensão', `“${n}” é removida do FodaSeCode. No VS Code fica igual.`, 'Remover'))) return;
  await tenta(() => api('/api/ext/remover', { ID: id }));
  if (String(app.def.tema).startsWith(id + '/')) await usarTema('FodaSeCode Escuro');
  await carregarCatalogo();
  emitir('icones');
  verTemas();
}
async function deFicheiro() {
  const c = await pergunta('Instalar de um ficheiro', 'Caminho do ficheiro .vsix', app.casa + '/Downloads/', 'Instalar');
  if (!c) return;
  const e = await tenta(() => api('/api/ext/instalar', { Ficheiro: deSistema(c).replace(/^~/, app.casa) }));
  if (e) {
    await carregarCatalogo();
    emitir('icones');
    aviso(`“${e.nome}” instalado.`);
    vistaT = 'meus';
    verTemas();
  }
}
