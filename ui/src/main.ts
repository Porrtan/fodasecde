import { verVersao, vigiarVersao } from './atualizar';
import '@fontsource-variable/geist/index.css';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@xterm/xterm/css/xterm.css';
import './main.css';
import logo from './logo.svg';
import {
  api,
  app,
  aviso,
  base,
  btIcone,
  bytes,
  confirma,
  dialogo,
  emitir,
  espera,
  h,
  icone,
  legivel,
  ouvir,
  qs,
  ws,
  type Item,
  menu,
  menuDe,
  pasta,
} from './util';
import { grupos, divisoria, gravaLarg } from './grupos';
import { carregarCatalogo, temas, usarTema, atual, EMBUTIDOS } from './tema';
import * as Ed from './editor';
import * as Ex from './explorador';
import * as Git from './git';
import * as GitP from './gitpainel';
import { abrirGrafico } from './gitgrafico';
import * as Term from './terminal';
import * as Cl from './claude';
import * as Pn from './paineis';
import * as Pj from './projetos';
import * as Bichos from './animais';
import { abrirDocker } from './docker';
import { abrirMovel, abrirWeb } from './previa';
import { eMarkdown, verMarkdown } from './markdown';
import { escolher, ficheiros, pasta as escolherPasta, type Op } from './paleta';
import { contar } from './problemas';
import { blameDaLinha } from './blame';
import { voltar, avancar } from './navegar';
import { falhasDe, idioma, reverificar } from './ortografia';
import { desligarTodos, gb, ramPausada, religarTodos, retomar } from './lsp';

// ---------- estrutura ----------
const LADOS: Record<string, [string, string, HTMLElement, string]> = {
  projetos: ['Projetos', 'folder-kanban', Pj.el, ''],
  ficheiros: ['Ficheiros', 'files', Ex.el, 'Ctrl+Shift+E'],
  procurar: ['Procurar', 'search', Pn.elProcurar, 'Ctrl+Shift+F'],
  git: ['Git', 'git-branch', GitP.el, 'Ctrl+Shift+G'],
  projeto: ['Node e scripts', 'package', Pn.elProjeto, ''],
  temas: ['Temas e extensões', 'palette', Pn.elTemas, ''],
};
const lado = h('aside.lado'),
  trilha = h('nav.trilha', { 'aria-label': 'Secções' }),
  estado = h('footer.estado-barra');
let vista = 'ficheiros';
Ex.el.append(Bichos.faixa);
const divLado = divisoria(
  'v',
  (d, i) => {
    lado.style.width = Math.max(190, Math.min(560, i + d)) + 'px';
  },
  () => lado.offsetWidth,
  () => gravaLarg('largLado', lado.offsetWidth),
);
const divCl = divisoria(
  'v',
  (d, i) => {
    Cl.el.style.width = Math.max(280, Math.min(innerWidth * 0.6, i - d)) + 'px';
  },
  () => Cl.el.offsetWidth,
  () => gravaLarg('largClaude', Cl.el.offsetWidth),
);
function verLado(k: string, alterna = false) {
  if (alterna && vista === k && !lado.hidden) {
    lado.hidden = divLado.hidden = true;
  } else {
    vista = k;
    lado.hidden = divLado.hidden = false;
    lado.replaceChildren(LADOS[k][2]);
    if (k === 'temas') Pn.verTemas();
    if (k === 'ficheiros') Ex.revelar();
    if (k === 'projetos') Pj.ver();
    if (k === 'procurar') {
      const a = Ed.editorAtivo(),
        s = a && a.view.state.sliceDoc(a.view.state.selection.main.from, a.view.state.selection.main.to);
      Pn.focaProcura(s && !s.includes('\n') ? s : '');
    }
  }
  app.guarda('lado', lado.hidden ? '' : vista);
  pintaTrilha();
}
let aArrastar = '';
function pintaTrilha() {
  const ab = (id: string) => grupos.atual?.ativa?.id === id,
    bt = (i: string, t: string, on: '' | 'on' | 'vis', f: () => void, n = 0): HTMLElement =>
      h(
        'button' + (on ? '.' + on : ''),
        { title: t, 'aria-label': t, 'aria-pressed': String(!!on), onclick: f },
        icone(i, 20),
        n ? h('span.num', n > 99 ? '99+' : n) : null,
      );
  const g = Git.estadoGit,
    n = new Set([...g.prep, ...g.mud, ...g.conf].map(f => f.c)).size;
  if (aArrastar) return; // desenhar agora interrompia o arrasto
  const painel = (k: string) => {
      const [t, i, , a] = LADOS[k];
      return bt(i, a ? `${t} (${a})` : t, vista === k && !lado.hidden ? 'on' : '', () => verLado(k, true), k === 'git' ? n : 0);
    },
    sep = (i: string, t: string, id: string, f: () => void) => bt(i, t, ab(id) ? 'vis' : '', f);
  const BT: Record<string, () => HTMLElement> = {
    projetos: () => painel('projetos'),
    ficheiros: () => painel('ficheiros'),
    procurar: () => painel('procurar'),
    git: () => painel('git'),
    docker: () => sep('container', 'Docker (Ctrl+Shift+D)', 'docker', abrirDocker),
    web: () => sep('globe', 'Sites em localhost (Ctrl+Shift+L)', 'web', () => abrirWeb()),
    movel: () => sep('smartphone', 'Telemóvel (Ctrl+Shift+M)', 'movel', () => abrirMovel()),
    projeto: () => painel('projeto'),
    temas: () => painel('temas'),
  };
  const ks = Object.keys(BT),
    ord: string[] = (app.def.ordemMenus || []).filter((k: string) => BT[k]);
  ks.forEach((k, i) => {
    if (!ord.includes(k)) ord.splice(Math.min(i, ord.length), 0, k);
  });
  const grava = (l: string[] | null) => {
      app.guarda('ordemMenus', l);
      pintaTrilha();
    },
    muda = (k: string, i: number) => {
      const l = ord.filter(x => x !== k);
      l.splice(i, 0, k);
      grava(l);
    };
  trilha.replaceChildren(
    ...ord.map((k, i) => {
      const b = BT[k]();
      b.draggable = true;
      b.dataset.k = k;
      b.addEventListener('dragstart', (e: DragEvent) => {
        aArrastar = k;
        e.dataTransfer!.effectAllowed = 'move';
        e.dataTransfer!.setData('text/plain', b.title);
        b.classList.add('leva');
      });
      b.addEventListener('dragover', (e: DragEvent) => {
        if (!aArrastar) return;
        e.preventDefault();
        const r = b.getBoundingClientRect(),
          baixo = e.clientY > r.top + r.height / 2;
        trilha.querySelectorAll('.antes,.depois').forEach((x: Element) => x.classList.remove('antes', 'depois'));
        if (aArrastar !== k) b.classList.add(baixo ? 'depois' : 'antes');
      });
      b.addEventListener('drop', (e: DragEvent) => {
        if (!aArrastar) return;
        e.preventDefault();
        const d = aArrastar,
          r = b.getBoundingClientRect(),
          baixo = e.clientY > r.top + r.height / 2;
        aArrastar = '';
        if (d === k) return pintaTrilha();
        const l = ord.filter(x => x !== d);
        l.splice(l.indexOf(k) + (baixo ? 1 : 0), 0, d);
        grava(l);
      });
      b.addEventListener('dragend', () => {
        aArrastar = '';
        pintaTrilha();
      });
      b.addEventListener('contextmenu', (e: MouseEvent) =>
        menu(e, [
          { t: 'Mover para cima', i: 'arrow-up', off: !i, f: () => muda(k, i - 1) },
          { t: 'Mover para baixo', i: 'arrow-down', off: i === ord.length - 1, f: () => muda(k, i + 1) },
          '-',
          { t: 'Repor a ordem original', f: () => grava(null) },
        ]),
      );
      return b;
    }),
    h('span.esp'),
    bt('terminal', 'Terminal (Ctrl+J)', Term.painel.hidden ? '' : 'vis', () => Term.mostrar()),
    bt('sparkles', 'Claude Code (Ctrl+Shift+A)', Cl.el.hidden ? '' : 'vis', () => Cl.mostrar()),
    bt('settings', 'Definições (Ctrl+,)', '', definicoes),
  );
}
const inicio = h('div.inicio');
function pintaInicio() {
  const gu: string[] = (app.def.projetos || []).map((p: any) => p.caminho),
    rec: string[] = [...gu, ...(app.def.recentes || []).filter((x: string) => !gu.includes(x))].filter(x => x !== app.projeto);
  const marca = h('div.logotipo');
  marca.innerHTML = logo;
  inicio.replaceChildren(
    h(
      'div',
      marca,
      app.projeto ? h('h1', app.nome()) : null,
      app.projeto ? h('p.mudo', app.projeto.replace(app.casa, '~')) : h('p.mudo', 'Abra uma pasta para começar.'),
      h(
        'div.ini-ac',
        ...(app.projeto
          ? [
              [ficheiros, 'search', 'Abrir ficheiro', 'Ctrl+E'],
              [() => Term.novo(), 'terminal', 'Terminal', 'Ctrl+J'],
              [() => Cl.mostrar(true), 'sparkles', 'Claude Code', 'Ctrl+Shift+A'],
              [paleta, 'code', 'Todos os comandos', 'Ctrl+Shift+P'],
            ]
          : []
        ).map(([f, i, t, k]: any) => h('button', { onclick: () => f() }, icone(i, 16), h('span', t), h('kbd', k))),
        h('button', { onclick: pedirPasta }, icone('folder-open', 16), h('span', 'Abrir pasta'), h('kbd', 'Ctrl+O')),
        h('button', { onclick: () => Git.clonar() }, icone('download', 16), h('span', 'Clonar repositório')),
      ),
      rec.length
        ? [
            h('h2', gu.length ? 'Projetos' : 'Recentes'),
            h(
              'div.ini-rec',
              rec
                .slice(0, 8)
                .map(r =>
                  h(
                    'button',
                    { onclick: () => abrirProjeto(r) },
                    h('b', app.nome(r)),
                    h('span.mudo', Pj.ramoDe(r) || pasta(r).replace(app.casa, '~')),
                  ),
                ),
            ),
          ]
        : null,
    ),
  );
}
grupos.inicio = inicio;
grupos.extra = a =>
  eMarkdown(a?.ficheiro)
    ? [
        btIcone('book-open', 'Ler formatado (Ctrl+Shift+V)', () => {
          verMarkdown(a!.ficheiro!);
        }),
      ]
    : [];

// ---------- barra de estado ----------
let mem = '',
  memT = '',
  nErros = 0;
function pintaEstado() {
  const g = Git.estadoGit,
    a = Ed.editorAtivo(),
    n = Pn.node;
  const b = (t: any, dica: string, f?: (e: MouseEvent) => void) => h(f ? 'button' : 'span', { title: dica, onclick: f }, t);
  let pos: any = null;
  if (a) {
    const s = a.view.state.selection.main,
      l = a.view.state.doc.lineAt(s.head);
    pos = [
      b(`Ln ${l.number}, Col ${s.head - l.from + 1}${s.empty ? '' : ` (${s.to - s.from})`}`, 'Ir para a linha (Ctrl+G)', () =>
        import('@codemirror/search').then(m => m.gotoLine(a.view)),
      ),
    ];
    const f = falhasDe(a.view).length;
    if (f)
      pos.unshift(
        b([icone('spell-check', 13), f], `${f} palavras a rever. Clique para ir à próxima.`, () => {
          const l = falhasDe(a.view),
            x = l.find(y => y.de > a.view.state.selection.main.head) || l[0];
          a.view.dispatch({ selection: { anchor: x.de, head: x.ate }, scrollIntoView: true });
          a.view.focus();
        }),
      );
    const pr = contar(a.view.state);
    if (pr.erros || pr.avisos)
      pos.unshift(
        b(
          [pr.erros ? [icone('circle-alert', 13), pr.erros] : null, pr.avisos ? [icone('triangle-alert', 13), pr.avisos] : null],
          `${pr.erros} erro${pr.erros === 1 ? '' : 's'} e ${pr.avisos} aviso${pr.avisos === 1 ? '' : 's'}. Clique para ir ao próximo (F8).`,
          () =>
            import('@codemirror/lint').then(m => {
              a.view.focus();
              m.nextDiagnostic(a.view);
            }),
        ),
      );
    pos.push(
      b(
        (({ latin1: 'Windows-1252', utf16le: 'UTF-16 LE', utf16be: 'UTF-16 BE' } as Record<string, string>)[a.cod] || 'UTF-8') +
          (a.crlf ? ', CRLF' : ''),
        'Codificação e fim de linha',
      ),
      b(a.ling, 'Linguagem'),
    );
  }
  estado.replaceChildren(
    ...([
      app.projeto ? b([icone('folder-kanban', 13), app.nome()], 'Mudar de projeto (Ctrl+Alt+P)', Pj.trocar) : null,
      g.ramo ? b([icone('git-branch', 13), g.ramo], 'Mudar de ramo', () => Git.ramos()) : null,
      g.ramo && (g.frente || g.atras || !g.upstream)
        ? b([icone(g.upstream ? 'refresh-cw' : 'upload', 12), g.upstream ? `${g.atras}↓ ${g.frente}↑` : 'Publicar'], 'Sincronizar', () =>
            Git.sincronizar(),
          )
        : null,
      Pn.fws.length
        ? h(
            'button.fw-b',
            { title: Pn.fws.map((f: any) => f.nome + (f.versao ? ' ' + f.versao : '')).join(', '), onclick: () => verLado('projeto') },
            Pn.fws.slice(0, 5).map((f: any) => Pn.iconeFw(f, 14)),
          )
        : null,
      n?.temPacote
        ? h(
            'button' + (n.satisfeita ? '' : '.alerta'),
            {
              title: n.origem ? `Escolhido por: ${n.origem}` : n.nvm ? 'Versão por omissão do nvm' : 'Versão instalada no computador',
              onclick: () => verLado('projeto'),
            },
            n.satisfeita ? '' : icone('triangle-alert', 13),
            `Node ${n.usada.split('.')[0]}`,
            n.npm ? h('span.mudo', `npm ${n.npm.split('.')[0]}`) : null,
          )
        : null,
      h('span.esp'),
      ...(pos || []),
      mem ? b([icone(ramPausada ? 'triangle-alert' : 'memory-stick', 13), mem], memT) : null,
    ].filter(Boolean) as Node[]),
  );
}
async function medir() {
  if (document.hidden) return;
  const [m, r] = await Promise.all([api('/api/memoria').catch(() => null), api('/api/ram').catch(() => null)]);
  if (!m) return;
  mem = bytes(m.editor + m.ferramentas);
  memT =
    `Janela e editor: ${bytes(m.editor)}\nTerminais, Claude e servidores de linguagem: ${bytes(m.ferramentas)}` +
    (r?.total
      ? `\nDisponível no computador: ${gb(r.livre)} de ${gb(r.total)}` + (ramPausada ? '\nSugestões desligadas por falta de RAM' : '')
      : '');
  pintaEstado();
}

// ---------- projeto ----------
let ev: WebSocket | null = null;
function vigiar() {
  if (!app.projeto) return;
  const envia = () =>
    ev?.readyState === 1 &&
    ev.send(JSON.stringify([...new Set([...Ex.pastasVisiveis(), ...Ed.editores().map(a => pasta(a.caminho)), ...Git.pastaGit()])]));
  if (ev && ev.readyState <= 1) return envia();
  ev = ws('/ws/eventos');
  ev.onopen = envia;
  ev.onmessage = e => emitir('disco', JSON.parse(e.data));
  ev.onclose = () => {
    ev = null;
    setTimeout(vigiar, 2000);
  };
}
ouvir('pastas', espera(100, vigiar));
grupos.aoMudar.push(espera(300, vigiar));
// Enquanto se abre ou troca de projeto, a lista está incompleta e não se guarda.
let aTrocar = true;
const gravaAbas = () =>
  app.projeto
    ? app.guarda(
        'abas:' + app.projeto,
        Ed.editores()
          .filter(a => !a.previa && !a.novo)
          .map(a => a.caminho)
          .slice(0, 15),
      )
    : null;
const guardaAbas = espera(800, () => {
  if (!aTrocar) gravaAbas();
});
export async function abrirProjeto(c: string) {
  if (aTrocar) return;
  aTrocar = true;
  // Só depois de tudo confirmado é que se fecha alguma coisa: cancelar a meio deixa tudo como estava.
  try {
    try {
      await api('/api/fs/listar' + qs({ c }));
    } catch (e: any) {
      return aviso(`Não consegui abrir ${legivel(c)}: ${e.message}`, 'erro');
    }
    const corre = [
      Term.temTrabalho() ? 'Os terminais abertos e o que estiver a correr neles são fechados.' : '',
      Cl.aTrabalhar() ? 'O Claude está a meio de uma resposta, que é interrompida.' : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (corre && app.projeto && !(await confirma('Mudar de projeto', corre, 'Mudar'))) return;
    for (const g of [...grupos.lista]) for (const a of [...g.abas]) if (!(await g.podeFechar(a))) return;
    await gravaAbas();
    try {
      await api('/api/projeto', { Caminho: c });
    } catch (e: any) {
      return aviso(e.message, 'erro');
    }
    for (const g of [...grupos.lista]) for (const a of [...g.abas]) await g.fechar(a, true);
    Term.fecharTerminais();
    desligarTodos();
    app.projeto = c;
    app.def = { ...(await api('/api/estado')).definicoes, __dir: app.def.__dir };
    await arrancaProjeto();
  } finally {
    aTrocar = false;
  }
}
const titulo = () => {
  api('/api/janela', { Titulo: app.projeto ? `${app.nome()} · FodaSeCode` : 'FodaSeCode' });
  document.title = app.projeto ? app.nome() : 'FodaSeCode';
  pintaInicio();
};
async function arrancaProjeto() {
  titulo();
  Cl.iniciar();
  await Promise.all([Ex.iniciar(), Git.iniciar()]);
  Pn.detetar();
  vigiar();
  const abas = app.def['abas:' + app.projeto] || [];
  for (const f of abas) await Ed.abrir(f, { focar: false, repor: true });
  await Ed.reporRascunhos();
  grupos.arrumar();
  Pj.aoAbrir();
}
const pedirPasta = () => escolherPasta('Abrir pasta', abrirProjeto);
ouvir('abrirProjeto', abrirProjeto);
ouvir('projetos', () => {
  titulo();
  pintaEstado();
});
ouvir('projetosInfo', pintaInicio);
ouvir('verLado', k => verLado(k));

// ---------- comandos ----------
const guardar = () => {
  const a = grupos.atual?.ativa;
  if (a?.guardar) a.guardar();
};
const COM: [string, string, string, () => void][] = [
  ['Abrir ficheiro', 'Ctrl+E', 'search', () => ficheiros()],
  ['Abrir pasta', 'Ctrl+O', 'folder-open', pedirPasta],
  ['Mudar de projeto', 'Ctrl+Alt+P', 'folder-kanban', () => Pj.trocar()],
  ['Projetos guardados', '', 'folder-kanban', () => verLado('projetos')],
  [
    'Guardar projeto atual',
    '',
    'bookmark-plus',
    () => {
      app.projeto ? Pj.editar(app.projeto) : aviso('Abra primeiro uma pasta.');
    },
  ],
  [
    'Abrir o backend deste projeto',
    '',
    'server',
    () => {
      app.projeto && Pj.perguntaBackend(app.projeto, true);
    },
  ],
  [
    'Ligar o Docker deste projeto',
    '',
    'container',
    () => {
      app.projeto && Pj.levantar(app.projeto, true);
    },
  ],
  ['Novo ficheiro', 'Ctrl+N', 'file-plus', () => Ed.novoSemNome()],
  ['Guardar', 'Ctrl+S', 'save', guardar],
  [
    'Formatar o ficheiro',
    'Shift+Alt+F',
    'align-left',
    () => {
      const a = Ed.editorAtivo();
      a ? Ed.formatar(a) : aviso('Abra um ficheiro.');
    },
  ],
  [
    'Ler o Markdown formatado',
    'Ctrl+Shift+V',
    'book-open',
    () => {
      const c = grupos.atual?.ativa?.ficheiro;
      eMarkdown(c) ? verMarkdown(c!) : aviso('Abra um ficheiro .md.');
    },
  ],
  [
    'Guardar tudo',
    'Ctrl+Alt+S',
    'save',
    () => {
      Ed.editores()
        .filter(a => a.suja)
        .forEach(a => a.guardar!());
    },
  ],
  ['Ver ficheiros', 'Ctrl+Shift+E', 'files', () => verLado('ficheiros')],
  ['Procurar nos ficheiros', 'Ctrl+Shift+F', 'search', () => verLado('procurar')],
  ['Git: ver alterações', 'Ctrl+Shift+G', 'git-branch', () => verLado('git')],
  ['Git: gráfico de commits', 'Ctrl+Alt+G', 'git-graph', () => abrirGrafico()],
  [
    'Git: histórico deste ficheiro',
    '',
    'history',
    () => {
      const a = Ed.editorAtivo();
      a && Git.estadoGit.raiz ? abrirGrafico(a.caminho.slice(Git.estadoGit.raiz.length + 1)) : aviso('Abra um ficheiro do repositório.');
    },
  ],
  [
    'Git: quem escreveu esta linha',
    'Ctrl+Alt+B',
    'user',
    () => {
      const a = Ed.editorAtivo();
      a ? blameDaLinha(a.view) : aviso('Abra um ficheiro.');
    },
  ],
  ['Git: mudar de ramo', '', 'git-branch', () => Git.ramos()],
  ['Git: criar ramo', '', 'git-branch-plus', () => Git.criarRamo()],
  ['Git: guardar em stash', '', 'archive', () => Git.stash()],
  ['Git: sincronizar', '', 'refresh-cw', () => Git.sincronizar()],
  ['Git: receber', '', 'arrow-down', () => Git.receber()],
  ['Git: enviar', '', 'arrow-up', () => Git.enviar()],
  [
    'Mostrar ou esconder o minimapa',
    '',
    'map',
    () => {
      app.guarda('minimapa', app.def.minimapa === false);
      emitir('extras');
    },
  ],
  [
    'Mostrar ou esconder o git blame',
    '',
    'user',
    () => {
      app.guarda('blame', app.def.blame === false);
      emitir('extras');
    },
  ],
  ['Voltar ao sítio anterior', 'Alt+←', 'arrow-left', voltar],
  ['Avançar', 'Alt+→', 'arrow-right', avancar],
  ['Docker', 'Ctrl+Shift+D', 'container', abrirDocker],
  ['Ver sites em localhost', 'Ctrl+Shift+L', 'globe', () => abrirWeb()],
  ['Ver em telemóvel', 'Ctrl+Shift+M', 'smartphone', () => abrirMovel()],
  ['Node, frameworks e scripts', '', 'package', () => verLado('projeto')],
  ['Mudar de tema', 'Ctrl+Alt+T', 'palette', mudarTema],
  ['Temas e extensões', '', 'palette', () => verLado('temas')],
  ['Claude Code', 'Ctrl+Shift+A', 'sparkles', () => Cl.mostrar()],
  ['Claude: conversas anteriores', 'Ctrl+P', 'history', () => Cl.sessoes()],
  [
    'Claude: nova conversa',
    '',
    'plus',
    () => {
      Cl.pedirNova();
      Cl.mostrar(true);
    },
  ],
  ['Terminal', 'Ctrl+J', 'terminal', () => Term.mostrar()],
  ['Novo terminal', 'Ctrl+Alt+J', 'plus', () => Term.novo()],
  ['Mostrar ou esconder a barra lateral', 'Ctrl+B', 'panel-bottom', () => (lado.hidden ? verLado(vista) : verLado(vista, true))],
  ['Definições', 'Ctrl+,', 'settings', definicoes],
  ['Aumentar a letra', 'Ctrl++', 'plus', () => letra(1)],
  ['Diminuir a letra', 'Ctrl+-', 'minus', () => letra(-1)],
  [
    'Fechar separador',
    'Ctrl+W',
    'x',
    () => {
      const g = grupos.atual;
      if (g?.ativa) g.fechar(g.ativa);
    },
  ],
  ['Atalhos de teclado', '', 'info', atalhos],
  ['Procurar atualizações do FodaSeCode', '', 'refresh-cw', () => verVersao(true)],
];
function paleta() {
  escolher(
    'Escreva um comando',
    COM.map(([t, k, i, f]): Op => ({ t, k, i, f })),
  );
}
function mudarTema() {
  const antes = app.def.tema || 'FodaSeCode Escuro',
    ver = espera(90, (id: string) => usarTema(id, false).catch(() => {}));
  let ok = false;
  escolher(
    'Escolha um tema',
    [...Object.keys(EMBUTIDOS).map(n => ({ id: n, nome: n, extNome: 'FodaSeCode' })), ...temas].map(t => ({
      t: t.nome,
      s: t.extNome,
      id: t.id,
      f: () => {
        ok = true;
        setTimeout(() => usarTema(t.id), 100);
      },
    })),
    (o: any) => ver(o.id),
    () => {
      if (!ok) setTimeout(() => usarTema(antes, false), 100);
    },
  );
}
function letra(d: number) {
  const n = Math.max(10, Math.min(24, (app.def.letra || 13) + d));
  app.guarda('letra', n);
  aplicaLetra();
}
function aplicaLetra() {
  document.documentElement.style.setProperty('--letra', (app.def.letra || 13) + 'px');
  Ed.editores().forEach(a => a.view.requestMeasure());
}
function atalhos() {
  return dialogo(
    'Atalhos de teclado',
    h(
      'table.d-t',
      h(
        'tbody',
        [
          ...COM.filter(c => c[1]).map(c => [c[0], c[1]]),
          ['Todos os comandos', 'Ctrl+Shift+P'],
          ['Procurar no ficheiro', 'Ctrl+F'],
          ['Selecionar próxima ocorrência', 'Ctrl+D'],
          ['Comentar', 'Ctrl+/'],
          ['Mover linha', 'Alt+↑ ↓'],
          ['Ir para a definição', 'Ctrl+clique'],
          ['Vários cursores', 'Alt+clique'],
          ['Próximo erro', 'F8'],
          ['Mudar nome do símbolo', 'F2'],
          ['Sugestões', 'Ctrl+Espaço'],
        ].map(([a, b]) => h('tr', h('td', a), h('td.ac', h('kbd', b)))),
      ),
    ),
    [],
    460,
  );
}
function definicoes() {
  const sw = (k: string, t: string, s: string, om = true, f?: () => void) =>
    h(
      'label.sw',
      h('div', h('b', t), h('span.mudo', s)),
      h('input', {
        type: 'checkbox',
        checked: app.def[k] === undefined ? om : app.def[k],
        onchange: async (e: any) => {
          await app.guarda(k, e.target.checked);
          f?.();
        },
      }),
    );
  dialogo(
    'Definições',
    h(
      'div.defs',
      h(
        'label.sw',
        h('div', h('b', 'Tema'), h('span.mudo', (app.def.tema || 'FodaSeCode Escuro').split('/').pop())),
        h(
          'button.bt',
          {
            type: 'button',
            onclick: () => {
              document.querySelector('dialog')?.dispatchEvent(new Event('cancel'));
              mudarTema();
            },
          },
          'Mudar',
        ),
      ),
      h(
        'label.sw',
        h('div', h('b', 'Tamanho da letra')),
        h('input.campo', {
          type: 'number',
          min: 10,
          max: 24,
          value: app.def.letra || 13,
          onchange: async (e: any) => {
            const v = +e.target.value;
            if (v >= 10 && v <= 24) {
              await app.guarda('letra', v);
              aplicaLetra();
            }
          },
        }),
      ),
      sw('quebra', 'Quebrar linhas longas', 'Aplica-se aos ficheiros que abrir a seguir', false),
      sw('formatarGuardar', 'Formatar ao guardar', 'Usa o Prettier e as regras do projeto', false),
      sw('seguir', 'Seguir o ficheiro aberto', 'A lista de ficheiros mostra sempre o que está a editar', true, () => Ex.revelar()),
      sw('minimapa', 'Minimapa', 'Visão geral do código à direita', true, () => emitir('extras')),
      sw('blame', 'Git blame', 'Autor e commit ao fim da linha atual', true, () => emitir('extras')),
      sw('lentes', 'Autores por cima das classes', 'Resumo do git no topo do ficheiro e das classes', true, () => emitir('extras')),
      sw('ortografia', 'Corretor de português', 'Verifica as mensagens do código e dos commits', true, reverificar),
      h(
        'label.sw',
        h('div', h('b', 'Português do corretor'), h('span.mudo', 'Em pt-PT, as formas do Brasil também são assinaladas')),
        h(
          'select.campo.larga',
          {
            onchange: async (e: any) => {
              await app.guarda('ortIdioma', e.target.value);
              reverificar();
            },
          },
          [
            ['pt-PT', 'Portugal'],
            ['pt-BR', 'Brasil'],
          ].map(([v, t]) => h('option', { value: v, selected: v === idioma() }, t)),
        ),
      ),
      sw('ortComentarios', 'Corrigir também comentários', 'Inclui os comentários do código', false, reverificar),
      sw(
        'inteligencia',
        'Sugestões inteligentes',
        'Definições, sugestões e erros em TypeScript, Vue, PHP e Python. Gasta mais RAM enquanto houver ficheiros destes abertos',
        true,
        () => {
          if (app.def.inteligencia === false) {
            desligarTodos();
            emitir('lspLargar');
          } else religarTodos();
        },
      ),
      sw('ts7', 'TypeScript 7', 'Mais rápido e com menos RAM. Desligue se um projeto mostrar erros que não devia', true, () => {
        desligarTodos();
        emitir('lspLargar');
        religarTodos();
      }),
      sw(
        'protegeRam',
        'Proteger contra falta de RAM',
        'Com pouca memória livre no computador, desliga as sugestões e não liga o Docker sozinho',
        true,
        () => {
          if (app.def.protegeRam === false) retomar();
        },
      ),
      h(
        'label.sw',
        h('div', h('b', 'Docker ao abrir um projeto'), h('span.mudo', 'Pode escolher outra coisa em cada projeto')),
        h(
          'select.campo.larga',
          { onchange: (e: any) => app.guarda('dockerAuto', { sempre: true, nunca: false }[e.target.value as string] ?? null) },
          [
            ['perguntar', 'Perguntar'],
            ['sempre', 'Ligar sempre'],
            ['nunca', 'Não ligar'],
          ].map(([v, t]) =>
            h(
              'option',
              { value: v, selected: v === (app.def.dockerAuto === true ? 'sempre' : app.def.dockerAuto === false ? 'nunca' : 'perguntar') },
              t,
            ),
          ),
        ),
      ),
      sw('perguntaBackend', 'Perguntar pelo backend', 'Ao abrir um projeto de frontend'),
      sw('autofetch', 'Procurar novidades do git', 'A cada 3 minutos'),
      sw('autoRecarga', 'Recarregar a pré-visualização ao guardar', 'Útil em PHP; o Vite e o Angular já o fazem'),
      sw('animais', 'Pokémon', 'Passeiam por baixo dos ficheiros', true, Bichos.iniciar),
      sw('gato', 'Gato a aplaudir', 'Quando um comando do FodaSeCode acaba bem'),
      sw('gatoSom', 'Som do gato', ''),
      sw('inspetor', 'Inspetor do navegador', 'No botão direito do rato. Aplica-se quando reabrir', app.inst.versao === 'dev'),
      app.inst.atualiza
        ? sw('verAtual', 'Procurar atualizações sozinho', 'Ao abrir e de seis em seis horas. Só instala se carregar em Atualizar')
        : null,
      h(
        'label.sw',
        h('div', h('b', 'Versão'), h('span.mudo', app.inst.versao === 'dev' ? 'Pasta de desenvolvimento' : app.inst.versao)),
        h(
          'button.bt',
          {
            type: 'button',
            onclick: () => {
              document.querySelector('dialog')?.dispatchEvent(new Event('cancel'));
              verVersao(true);
            },
          },
          'Procurar atualizações',
        ),
      ),
    ),
    [],
    520,
  );
}
const TEC: Record<string, () => void> = {};
for (const [, k, , f] of COM) if (k) TEC[k.toLowerCase()] = f;
TEC['ctrl+='] = () => letra(1);
TEC['ctrl+0'] = () => {
  app.guarda('letra', 13).then(aplicaLetra);
};
TEC['ctrl+`'] = TEC['ctrl+ç'] = () => Term.mostrar();
TEC['ctrl+shift+p'] = paleta;
TEC['ctrl+tab'] = () => {
  const g = grupos.atual;
  if (g?.hist[1]) g.ativar(g.hist[1]);
};
addEventListener(
  'keydown',
  e => {
    if (document.querySelector('dialog[open]') || !(e.ctrlKey || e.metaKey)) return;
    const k = ['ctrl', e.shiftKey && 'shift', e.altKey && 'alt', e.key.toLowerCase()].filter(Boolean).join('+');
    const f = TEC[k];
    if (!f) return;
    if (k === 'ctrl+shift+v' && ((e.target as Element).closest?.('.t-ecra,input,textarea') || !eMarkdown(grupos.atual?.ativa?.ficheiro)))
      return;
    // No terminal, Ctrl+letra pertence à shell; só passam os atalhos com Shift/Alt e Ctrl+J.
    if ((e.target as Element).closest?.('.t-ecra') && !e.shiftKey && !e.altKey && !['j', '`', 'ç'].includes(e.key.toLowerCase())) return;
    e.preventDefault();
    e.stopPropagation();
    f();
  },
  true,
);
addEventListener('contextmenu', e => {
  if (!(e.target as Element).closest('input,textarea,.cm-content,.t-ecra')) e.preventDefault();
});
addEventListener('focus', () => {
  Git.temRepo() && Git.atualizar();
  Ed.verDatas();
});
(window as any).fodasecodeFechar = async (reabrir = false) => {
  const s = Ed.editores().filter(a => a.suja);
  if (s.length) {
    const r = await dialogo<string>(
      'Guardar antes de sair?',
      h('p', s.length === 1 ? `“${s[0].titulo}” tem alterações por guardar.` : `${s.length} ficheiros têm alterações por guardar.`),
      [
        ['Sair sem guardar', () => 'sair'],
        ['Guardar e sair', () => 'guardar', 'primario'],
      ],
    );
    if (!r) return;
    if (r === 'guardar') {
      for (const a of s) if (!(await a.guardar!())) return;
    } else await Promise.all(s.map(a => a.semRascunho(true)));
  }
  if (!aTrocar) await gravaAbas();
  await api('/api/sair', { Reabrir: reabrir === true });
};

// ---------- arranque ----------
ouvir('estadoGit', () => {
  pintaTrilha();
  pintaEstado();
});
let aPintar = 0;
ouvir('cursor', () => {
  aPintar ||= requestAnimationFrame(() => {
    aPintar = 0;
    pintaEstado();
  });
});
ouvir('ram', () => {
  pintaEstado();
  medir();
});
ouvir('ortografia', pintaEstado);
ouvir('layout', pintaTrilha);
ouvir('claudeFim', () => {
  Git.temRepo() && Git.atualizar();
  Ex.recarregar();
});
ouvir('detetado', () => {
  Ex.cab.replaceChildren(
    ...Pn.fws
      .slice(0, 8)
      .map((f: any) => h('button', { title: f.nome, onclick: () => verLado('projeto') }, Pn.iconeFw(f, 16), h('span', f.nome))),
  );
  pintaEstado();
});
ouvir('gravado', (c: string) => {
  if (/(package\.json|\.nvmrc|composer\.json|requirements\.txt)$/.test(c)) Pn.detetar();
});
ouvir('icones', () => {
  Bichos.iniciar();
  grupos.lista.forEach(g => g.desenhar());
});
grupos.aoMudar.push(() => {
  divCl.hidden = Cl.el.hidden;
  pintaTrilha();
  pintaEstado();
  guardaAbas();
});
ouvir('layout', () => {
  divCl.hidden = Cl.el.hidden;
});
(async () => {
  const e = await api('/api/estado');
  app.casa = e.casa;
  app.inst = e;
  app.def = { ...e.definicoes, __dir: e.appDir };
  app.projeto = e.projeto || '';
  if (!app.projeto && app.def.recentes?.[0]) app.projeto = app.def.recentes[0];
  if (app.projeto)
    await api('/api/projeto', { Caminho: app.projeto }).catch(() => {
      app.projeto = '';
    });
  await carregarCatalogo();
  if (/^Lume /.test(app.def.tema || '')) await app.guarda('tema', app.def.tema.replace('Lume', 'FodaSeCode'));
  /* nome antigo do editor */ await usarTema(app.def.tema || 'FodaSeCode Escuro', false).catch(() => usarTema('FodaSeCode Escuro', false));
  aplicaLetra();
  lado.style.width = (app.def.largLado || 262) + 'px';
  Cl.el.style.width = (app.def.largClaude || 380) + 'px';
  Term.painel.style.height = (app.def.altTerminal || 250) + 'px';
  Cl.el.hidden = divCl.hidden = !app.def.claudeAberto;
  grupos.iniciar();
  document.body.append(h('div.app', trilha, lado, divLado, h('main', grupos.el, Term.divTerm, Term.painel), divCl, Cl.el), estado);
  if (app.def.lado === '') lado.hidden = divLado.hidden = true;
  else verLado(LADOS[app.def.lado] ? app.def.lado : 'ficheiros');
  Bichos.iniciar();
  try {
    await arrancaProjeto();
  } finally {
    aTrocar = false;
  }
  if (e.recuperadas)
    aviso(
      `O ficheiro das definições estava estragado. Usei a última cópia boa e guardei o estragado em ${legivel(e.recuperadas)}.`,
      'erro',
      [['Está bem', () => {}]],
    );
  medir();
  setInterval(medir, 10000);
  setInterval(() => Git.autoFetch(), 180000);
  vigiarVersao();
})().catch(e => {
  document.body.append(h('pre', { style: { padding: '24px', color: '#ddd' } }, 'O FodaSeCode não conseguiu arrancar.\n' + (e?.stack || e)));
});
