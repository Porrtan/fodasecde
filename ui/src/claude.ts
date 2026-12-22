import { paraHtml } from './markdown';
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
  haQuanto,
  icone,
  junto,
  menu,
  menuDe,
  ouvir,
  qs,
  vazio,
  ws,
  type Item,
  deSistema,
} from './util';
import { abrir, editorAtivo } from './editor';
import { copiar, grupos } from './grupos';
import { abrirLigacao, novo } from './terminal';
import { abrirCaminho } from './navegar';

const MODOS: Record<string, [string, string]> = {
  default: ['Perguntar sempre', 'shield-question-mark'],
  acceptEdits: ['Aceitar edições', 'pencil'],
  plan: ['Só planear', 'list-checks'],
  auto: ['Automático', 'sparkles'],
};
const MODELOS: Record<string, string> = { '': 'Modelo', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
interface Img {
  tipo: string;
  b64: string;
}
let aLigar: Promise<void> | null = null,
  porResponder: { t: string; fs: Img[]; el: HTMLElement } | null = null;
let s: WebSocket | null = null,
  sessao = '',
  titulo = '',
  ocupado = false,
  modo = 'default',
  modelo = '',
  nPed = 0,
  comandos: { name: string; description: string }[] = [],
  imgs: Img[] = [],
  contexto = true,
  dorme: any,
  indice: string[] | null = null;
const cont = new Map<string, HTMLElement>();
let bolha: { el: HTMLElement; t: string } | null = null,
  pinta = 0;

const cx = h('div.cl-conversa', { role: 'log', 'aria-live': 'polite' }),
  txt = h('textarea', {
    rows: 1,
    placeholder: 'Pergunte ou peça uma alteração',
    'aria-label': 'Mensagem para o Claude',
    spellcheck: 'false',
  }),
  anexos = h('div.cl-anexos'),
  sug = h('div.cl-sug', { hidden: true });
const btEnv = h('button.cl-env', { onclick: () => (ocupado ? parar() : enviar()) }),
  btModo = h('button.bt.mini', {
    onclick: (e: MouseEvent) =>
      menuDe(
        e,
        Object.entries(MODOS).map(([k, [t]]) => ({ t, ativo: k === modo, f: () => mudaModo(k) })),
      ),
  }),
  btModelo = h('button.bt.mini', {
    onclick: (e: MouseEvent) =>
      menuDe(
        e,
        Object.entries(MODELOS).map(([k, t]) => ({
          t,
          ativo: k === modelo,
          f: () => {
            modelo = k;
            app.guarda('claudeModelo', k);
            if (s) ctl({ subtype: 'set_model', model: k || 'default' });
            rodape();
          },
        })),
      ),
  }),
  chip = h('button.cl-ctx', {
    onclick: () => {
      contexto = !contexto;
      ctx();
    },
  });
const tit = h('h2', 'Claude Code'),
  entrada = h('div.cl-entrada', sug, anexos, txt, h('div.cl-pe', chip, h('span.esp'), btModo, btModelo, btEnv));
export const el = h(
  'aside.claude',
  { hidden: true },
  h(
    'header',
    icone('sparkles', 15),
    tit,
    h(
      'div.acoes',
      btIcone('history', 'Conversas anteriores', () => sessoes()),
      btIcone('plus', 'Nova conversa', () => {
        pedirNova();
      }),
      btIcone('terminal', 'Continuar no terminal', () => {
        novo({ cmd: 'claude' + (sessao ? ' --resume ' + sessao : ''), titulo: 'claude' });
      }),
      btIcone('x', 'Fechar', () => mostrar(false)),
    ),
  ),
  cx,
  entrada,
);
export function iniciar() {
  modelo = app.def.claudeModelo || '';
  modo = app.def.claudeModo || 'default';
  indice = null;
  if (!(modo in MODOS)) modo = 'default';
  nova();
  rodape();
  ctx();
}
export function mostrar(v = el.hidden) {
  el.hidden = !v;
  app.guarda('claudeAberto', v);
  emitir('layout');
  if (v) txt.focus();
}
function rodape() {
  btModo.replaceChildren(icone(MODOS[modo][1], 13), MODOS[modo][0]);
  btModelo.replaceChildren(MODELOS[modelo]);
  btEnv.replaceChildren(icone(ocupado ? 'square' : 'arrow-up', 15));
  btEnv.title = ocupado ? 'Parar (Esc)' : 'Enviar (Enter)';
  btEnv.setAttribute('aria-label', btEnv.title);
  el.classList.toggle('ocupado', ocupado);
}
function ctx() {
  const a = editorAtivo();
  chip.hidden = !a;
  if (!a) return;
  const r = a.view.state.selection.main,
    d = a.view.state.doc,
    l = r.empty ? '' : `:${d.lineAt(r.from).number}-${d.lineAt(r.to).number}`;
  chip.classList.toggle('off', !contexto);
  chip.title = contexto
    ? 'O Claude sabe que ficheiro tem aberto. Clique para não o indicar.'
    : 'O ficheiro aberto não é indicado. Clique para o indicar.';
  chip.replaceChildren(icone(contexto ? 'eye' : 'eye', 13), h('span', a.titulo + l));
}
function mudaModo(k: string) {
  modo = k;
  app.guarda('claudeModo', k);
  if (s) ctl({ subtype: 'set_permission_mode', mode: k });
  rodape();
}
export const aTrabalhar = () => ocupado;
export async function pedirNova() {
  if (!ocupado || (await confirma('Nova conversa', 'O Claude está a meio de uma resposta, que é interrompida.', 'Interromper e começar'))) {
    nova();
    return true;
  }
  return false;
}
export function nova() {
  porResponder = null;
  desliga();
  sessao = '';
  titulo = '';
  tit.textContent = 'Claude Code';
  cont.clear();
  bolha = null;
  cx.replaceChildren(
    vazio(
      'sparkles',
      app.projeto ? base(app.projeto) : 'Claude Code',
      'Escreva @ para indicar um ficheiro e / para ver os comandos. Pode colar imagens.',
    ),
  );
  ocupado = false;
  rodape();
}
function desliga() {
  clearTimeout(dorme);
  const x = s;
  s = null;
  aLigar = null;
  x?.close();
}
/** O processo do Claude só existe enquanto é preciso; depois de 10 minutos parado é fechado e a conversa retoma-se pela sessão. */
function descansa() {
  clearTimeout(dorme);
  dorme = setTimeout(() => {
    if (!ocupado) desliga();
  }, 600000);
}
const manda = (o: any) => s?.send(JSON.stringify(o));
const ctl = (r: any) => manda({ type: 'control_request', request_id: 'l' + ++nPed, request: r });
function liga(): Promise<void> {
  if (s?.readyState === 1) return Promise.resolve();
  // Quem chega a meio espera pela mesma ligação: cada ligação é um processo do Claude.
  if (aLigar) return aLigar;
  const p: Promise<void> = new Promise<void>((ok, mau) => {
    const w = (s = ws('/ws/claude', { cwd: app.projeto || app.casa, sessao, modelo, modo: modo === 'default' ? 'manual' : modo }));
    w.onopen = () => {
      if (w !== s) {
        w.close();
        return mau(new Error('a conversa mudou entretanto'));
      }
      ctl({ subtype: 'initialize' });
      ok();
    };
    w.onerror = () => {
      if (w === s) s = null;
      mau(new Error('não foi possível iniciar o Claude Code'));
    };
    w.onmessage = e => {
      if (w === s)
        try {
          trata(JSON.parse(e.data));
        } catch (x) {
          console.error(x);
        }
    };
    w.onclose = () => {
      if (w === s) {
        s = null;
        if (ocupado) {
          ocupado = false;
          rodape();
        }
        devolve();
      }
    };
  }).finally(() => {
    if (aLigar === p) aLigar = null;
  });
  return (aLigar = p);
}
/** Se o Claude nem chegou a começar a responder, a mensagem volta à caixa para não se perder. */
function devolve() {
  const m = porResponder;
  porResponder = null;
  if (!m || txt.value.trim() || imgs.length) return;
  m.el.remove();
  txt.value = m.t;
  m.fs.forEach(mostraAnexo);
  altura();
}
async function enviar() {
  let t = txt.value.trim();
  if (!t && !imgs.length) return;
  if (t === '/clear') {
    if (await pedirNova()) {
      txt.value = '';
      altura();
    }
    return;
  }
  if (ocupado) return;
  sug.hidden = true;
  const a = editorAtivo();
  let extra = '';
  if (contexto && a && !t.startsWith('/')) {
    const r = a.view.state.selection.main,
      d = a.view.state.doc;
    extra = `\n\n<contexto_do_editor>Ficheiro aberto: ${app.rel(a.caminho)}${r.empty ? '' : `, linhas ${d.lineAt(r.from).number} a ${d.lineAt(r.to).number} selecionadas:\n${a.view.state.sliceDoc(r.from, r.to).slice(0, 12000)}`}</contexto_do_editor>`;
  }
  const fs = imgs;
  imgs = [];
  anexos.replaceChildren();
  txt.value = '';
  altura();
  if (!cont.size && !sessao) cx.replaceChildren();
  const eu = h(
    'div.eu',
    fs.map(i => h('img', { src: `data:${i.tipo};base64,${i.b64}`, alt: 'Imagem anexada' })),
    t,
  );
  cx.querySelector('.vazio')?.remove();
  cx.append(eu);
  fundo(true);
  const minha = (porResponder = { t, fs, el: eu });
  ocupado = true;
  rodape();
  clearTimeout(dorme);
  try {
    await liga();
    manda({
      type: 'user',
      message: {
        role: 'user',
        content: fs.length
          ? [
              ...fs.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.tipo, data: i.b64 } })),
              { type: 'text', text: t + extra },
            ]
          : t + extra,
      },
    });
  } catch (e) {
    if (porResponder !== minha) return;
    ocupado = false;
    rodape();
    erro(e);
    devolve();
  }
}
function parar() {
  ctl({ subtype: 'interrupt' });
}
const fundo = (f = false) => {
  if (f || cx.scrollHeight - cx.scrollTop - cx.clientHeight < 120)
    requestAnimationFrame(() => {
      cx.scrollTop = cx.scrollHeight;
    });
};
const md = paraHtml;
cx.addEventListener('click', (e: MouseEvent) => {
  const a = (e.target as Element).closest('a'),
    k = (e.target as Element).closest('code');
  if (!a && k && e.ctrlKey && !k.closest('pre'))
    return void abrirCaminho(k.textContent!.trim()).then(ok => {
      if (!ok) aviso('Ficheiro não encontrado.');
    });
  if (!a) return;
  e.preventDefault();
  const u = a.getAttribute('href') || '';
  if (/^https?:/.test(u)) abrirLigacao(u);
  else {
    const [, f, l] = u.match(/^(.*?)(?::(\d+)|#L(\d+).*)?$/) || [];
    if (f) abrir(caminho(decodeURIComponent(f)), { linha: +l || undefined });
  }
});
const caminho = (p: string) => (p.startsWith('/') ? p : junto(app.projeto, p));

function trata(m: any) {
  if (m.parent_tool_use_id) return; // passos internos de subagentes
  if (['stream_event', 'assistant', 'result', 'control_request'].includes(m.type)) porResponder = null;
  switch (m.type) {
    case 'system':
      if (m.subtype === 'init') {
        sessao = m.session_id;
      }
      break;
    case 'control_response': {
      const c = m.response?.response?.commands;
      if (Array.isArray(c)) comandos = c;
      if (m.response?.subtype === 'error') aviso(m.response.error, 'erro');
      break;
    }
    case 'control_request':
      if (m.request?.subtype === 'can_use_tool') permissao(m);
      else manda({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'não suportado' } });
      break;
    case 'control_cancel_request':
      document.getElementById('pp-' + m.request_id)?.remove();
      break;
    case 'stream_event': {
      const e = m.event;
      if (e.type === 'content_block_start' && e.content_block?.type === 'text') {
        bolha = { el: h('div.ele'), t: '' };
        cx.append(bolha.el);
      } else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && bolha) {
        bolha.t += e.delta.text;
        if (!pinta)
          pinta = requestAnimationFrame(() => {
            pinta = 0;
            if (bolha) {
              bolha.el.replaceChildren(md(bolha.t));
              fundo();
            }
          });
      }
      break;
    }
    case 'assistant':
    case 'user':
      mensagem(m);
      break;
    case 'result':
      ocupado = false;
      bolha = null;
      rodape();
      descansa();
      if (m.is_error && m.subtype !== 'error_during_execution')
        cx.append(h('div.cl-erro', m.result || (m.errors || []).join('\n') || 'A resposta foi interrompida.', precisaLogin(m.result)));
      cx.append(h('div.cl-fim', `${(m.duration_ms / 1000).toFixed(0)} s`));
      fundo();
      emitir('claudeFim');
      if (!document.hasFocus()) emitir('comando', 0);
      break;
    case 'fodasecode_fim':
      if (ocupado) {
        ocupado = false;
        rodape();
        cx.append(h('div.cl-erro', m.erro?.trim() || 'O Claude Code terminou inesperadamente.', precisaLogin(m.erro)));
        fundo();
        devolve();
      }
      s = null;
      break;
  }
}
const precisaLogin = (t = '') =>
  /login|log in|authenticat|API key|401/i.test(t)
    ? h(
        'button.bt',
        {
          onclick: () => {
            novo({ cmd: 'claude auth login', titulo: 'claude login' });
          },
        },
        'Iniciar sessão',
      )
    : null;
function mensagem(m: any, hist = false) {
  const c = m.message?.content;
  if (typeof c === 'string') {
    if (m.type === 'user' && hist && !c.startsWith('<')) cx.append(h('div.eu', c.replace(/\n*<contexto_do_editor>[\s\S]*/, '')));
    return;
  }
  for (const b of c || []) {
    if (b.type === 'text' && m.type === 'assistant') {
      if (bolha) {
        bolha.el.replaceChildren(md(b.text));
        bolha = null;
      } else cx.append(h('div.ele', md(b.text)));
    } else if (b.type === 'text' && hist && !b.text.startsWith('<'))
      cx.append(h('div.eu', b.text.replace(/\n*<contexto_do_editor>[\s\S]*/, '')));
    else if (b.type === 'tool_use') {
      const e = ferramenta(b);
      cont.set(b.id, e);
      cx.append(e);
    } else if (b.type === 'tool_result') {
      const e = cont.get(b.tool_use_id);
      if (!e) continue;
      e.classList.add(b.is_error ? 'mal' : 'bem');
      const t =
        typeof b.content === 'string'
          ? b.content
          : (b.content || [])
              .filter((x: any) => x.type === 'text')
              .map((x: any) => x.text)
              .join('\n');
      if (t && !e.dataset.semSaida) e.querySelector('.det')!.append(h('pre.saida', t.slice(0, 6000)));
      if (!hist && e.dataset.f) emitir('disco', [e.dataset.f]);
    }
  }
  fundo();
}
const linhasDif = (a: string, b: string) => {
  const x = a ? a.split('\n') : [],
    y = b ? b.split('\n') : [];
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  return h(
    'pre.mini-dif',
    x.slice(Math.max(0, i - 2), i).map(l => h('div', '  ' + l)),
    x
      .slice(i, x.length - j)
      .slice(0, 200)
      .map(l => h('div.menos', '- ' + l)),
    y
      .slice(i, y.length - j)
      .slice(0, 200)
      .map(l => h('div.mais', '+ ' + l)),
    x.slice(x.length - j, x.length - j + 2).map(l => h('div', '  ' + l)),
  );
};
function resumo(n: string, i: any): [string, string, string] {
  const f = deSistema(i.file_path || i.notebook_path || '');
  if (f)
    return [
      ({ Read: 'Ler', Edit: 'Editar', MultiEdit: 'Editar', Write: 'Escrever', NotebookEdit: 'Editar' } as any)[n] || n,
      app.rel(f),
      n === 'Read' ? 'eye' : 'pencil',
    ];
  if (n === 'Bash') return ['Executar', i.description || i.command || '', 'terminal'];
  if (n === 'Grep' || n === 'Glob') return ['Procurar', i.pattern || '', 'search'];
  if (/^Web/.test(n)) return [n === 'WebSearch' ? 'Pesquisar na Web' : 'Abrir página', i.query || i.url || '', 'globe'];
  if (n === 'Task' || n === 'Agent') return ['Subagente', i.description || '', 'layers'];
  if (n === 'TodoWrite') return ['Lista de tarefas', '', 'list-checks'];
  return [n.replace(/^mcp__/, '').replace(/__/g, ': '), i.description || '', 'wrench'];
}
function detalhes(n: string, i: any): any {
  if (n === 'Edit') return linhasDif(i.old_string || '', i.new_string || '');
  if (n === 'MultiEdit') return (i.edits || []).map((e: any) => linhasDif(e.old_string, e.new_string));
  if (n === 'Write') return linhasDif('', i.content || '');
  if (n === 'Bash') return h('pre', i.command);
  if (n === 'TodoWrite')
    return h(
      'ul.tarefas',
      (i.todos || []).map((t: any) =>
        h(
          'li.' + t.status,
          icone(t.status === 'completed' ? 'check' : t.status === 'in_progress' ? 'chevron-right' : 'minus', 13),
          t.content,
        ),
      ),
    );
  if (n === 'ExitPlanMode') return md(i.plan || '');
  if (n === 'Read') return null;
  return h('pre', JSON.stringify(i, null, 2).slice(0, 4000));
}
function ferramenta(b: any) {
  const [t, d, ic] = resumo(b.name, b.input || {}),
    e = h(
      'details.ferr',
      h('summary', icone(ic, 14), h('b', t), h('span', d), icone('chevron-right', 13)),
      h('div.det', detalhes(b.name, b.input || {})),
    );
  if (['Edit', 'Write', 'MultiEdit', 'TodoWrite'].includes(b.name)) {
    e.open = true;
    e.dataset.semSaida = '1';
  }
  if (b.input?.file_path) {
    if (b.name !== 'Read') e.dataset.f = deSistema(b.input.file_path);
    else e.dataset.semSaida = '1';
    e.querySelector('summary span:nth-of-type(2)')?.addEventListener('click', (x: Event) => {
      x.preventDefault();
      abrir(deSistema(b.input.file_path));
    });
  }
  return e;
}
function permissao(m: any) {
  const r = m.request,
    i = r.input || {},
    id = m.request_id;
  const responde = (x: any) => {
    manda({ type: 'control_response', response: { subtype: 'success', request_id: id, response: x } });
    e.remove();
    txt.focus();
  };
  const nega = (msg = 'O utilizador recusou esta ação.') => responde({ behavior: 'deny', message: msg });
  let e: HTMLElement;
  if (r.tool_name === 'AskUserQuestion') {
    const res: Record<string, string> = {},
      qs = i.questions || [];
    e = h(
      'div.perm',
      qs.map((q: any) => {
        const livre = h('input.campo', {
            placeholder: 'Outra resposta',
            oninput: () => {
              res[q.question] = livre.value;
              g.querySelectorAll('.on').forEach((x: Element) => x.classList.remove('on'));
            },
          }),
          g = h(
            'div.ops',
            q.options.map((o: any) => {
              const b = h(
                'button.op',
                {
                  onclick: () => {
                    if (q.multiSelect) b.classList.toggle('on');
                    else g.querySelectorAll('.op').forEach((x: Element) => x.classList.toggle('on', x === b));
                    livre.value = '';
                    res[q.question] = [...g.querySelectorAll('.on b')].map((x: any) => x.textContent).join(', ');
                  },
                },
                h('b', o.label),
                h('span', o.description),
              );
              return b;
            }),
            livre,
          );
        return h('div', h('p.q', q.question), g);
      }),
      h(
        'div.fim',
        h('button.bt', { onclick: () => nega('O utilizador preferiu não responder.') }, 'Não responder'),
        h(
          'button.bt.primario',
          {
            onclick: () => {
              if (qs.some((q: any) => !res[q.question])) return aviso('Responda a todas as perguntas.');
              responde({ behavior: 'allow', updatedInput: { ...i, answers: res } });
            },
          },
          'Responder',
        ),
      ),
    );
  } else {
    const [t, d] = resumo(r.tool_name, i),
      plano = r.tool_name === 'ExitPlanMode',
      sg = (r.permission_suggestions || []).filter((x: any) => x.type === 'addRules' || x.type === 'setMode');
    e = h(
      'div.perm',
      h('p.q', plano ? 'Avançar com este plano?' : ['Permitir ', h('b', t.toLowerCase()), d && r.tool_name !== 'Bash' ? ` ${d}` : '', '?']),
      r.tool_name === 'Bash' && i.description ? h('p.mudo', i.description) : null,
      detalhes(r.tool_name, i),
      r.decision_reason ? h('p.mudo', r.decision_reason) : null,
      h(
        'div.fim',
        h(
          'button.bt',
          { onclick: () => nega(plano ? 'O utilizador quer continuar a planear.' : undefined) },
          plano ? 'Continuar a planear' : 'Recusar',
        ),
        sg.length && !plano
          ? h(
              'button.bt',
              {
                onclick: (ev: MouseEvent) =>
                  menuDe(
                    ev,
                    sg.map((x: any): Item => ({
                      t:
                        x.type === 'setMode'
                          ? `Mudar para “${MODOS[x.mode]?.[0] || x.mode}” nesta conversa`
                          : `Permitir sempre ${x.rules.map((r: any) => r.toolName + (r.ruleContent ? `(${r.ruleContent.slice(0, 50)})` : '')).join(', ')}`,
                      f: () => {
                        if (x.type === 'setMode' && MODOS[x.mode]) {
                          modo = x.mode;
                          rodape();
                        }
                        responde({ behavior: 'allow', updatedInput: i, updatedPermissions: [x] });
                      },
                    })),
                  ),
              },
              'Sempre…',
            )
          : null,
        h('button.bt.primario', { onclick: () => responde({ behavior: 'allow', updatedInput: i }) }, plano ? 'Avançar' : 'Permitir'),
      ),
    );
  }
  e.id = 'pp-' + id;
  cx.append(e);
  if (el.hidden) mostrar(true);
  fundo(true);
  (e.querySelector('.primario') as HTMLElement)?.focus({ preventScroll: true });
}
export async function sessoes() {
  mostrar(true);
  const l = await api('/api/claude/sessoes' + qs({ cwd: app.projeto || app.casa })).catch(() => []);
  if (!l.length) return aviso('Ainda não há conversas nesta pasta.');
  const { escolher } = await import('./paleta');
  escolher(
    'Conversas do Claude nesta pasta',
    l.map((x: any) => ({ t: x.titulo, s: haQuanto(x.quando), f: () => retoma(x.id, x.titulo) })),
  );
}
async function retoma(id: string, t: string) {
  if (!(await pedirNova())) return;
  const l = await api('/api/claude/historico' + qs({ cwd: app.projeto || app.casa, id })).catch(e => {
    erro(e);
    return [];
  });
  sessao = id;
  titulo = t;
  tit.textContent = t;
  cx.replaceChildren();
  for (const m of l) mensagem(m, true);
  fundo(true);
  txt.focus();
}

// ---------- caixa de texto ----------
const altura = () => {
  txt.style.height = 'auto';
  txt.style.height = Math.min(200, txt.scrollHeight) + 'px';
};
let iSug = 0;
async function sugere() {
  const a = txt.value.slice(0, txt.selectionStart),
    m = a.match(/(?:^|\s)@([^\s@]*)$/),
    c = a.match(/^\/([\w:-]*)$/);
  let l: [string, string][] = [];
  if (m) {
    indice ||= await api('/api/fs/indice' + qs({ c: app.projeto }));
    const q = m[1].toLowerCase();
    l = indice!
      .filter(f => f.toLowerCase().includes(q))
      .sort((x, y) => +!base(x).toLowerCase().startsWith(q) - +!base(y).toLowerCase().startsWith(q) || x.length - y.length)
      .slice(0, 8)
      .map(f => ['@' + f, '']);
  } else if (c) {
    if (!comandos.length) liga().catch(() => {});
    l = comandos
      .filter(x => x.name.includes(c[1]))
      .slice(0, 8)
      .map(x => ['/' + x.name, x.description?.slice(0, 80) || '']);
  }
  iSug = 0;
  sug.hidden = !l.length;
  sug.replaceChildren(
    ...l.map(([t, d], i) =>
      h(
        'button' + (i ? '' : '.on'),
        {
          onmousedown: (e: Event) => {
            e.preventDefault();
            aplica(t);
          },
        },
        h('b', t),
        h('span.mudo', d),
      ),
    ),
  );
}
function aplica(t: string) {
  const p = txt.selectionStart,
    a = txt.value.slice(0, p).replace(/[@/][^\s@]*$/, t + ' ');
  txt.value = a + txt.value.slice(p);
  txt.selectionStart = txt.selectionEnd = a.length;
  sug.hidden = true;
  txt.focus();
  altura();
}
txt.addEventListener('input', () => {
  altura();
  sugere();
});
txt.addEventListener('keydown', (e: KeyboardEvent) => {
  if (!sug.hidden && ['ArrowDown', 'ArrowUp', 'Tab', 'Enter'].includes(e.key)) {
    e.preventDefault();
    const bs = [...sug.children] as HTMLElement[];
    if (e.key === 'Tab' || e.key === 'Enter') return aplica(bs[iSug].querySelector('b')!.textContent!);
    bs[iSug].classList.remove('on');
    iSug = (iSug + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length;
    bs[iSug].classList.add('on');
    return;
  }
  if (e.key === 'Escape') {
    if (!sug.hidden) sug.hidden = true;
    else if (ocupado) parar();
    e.stopPropagation();
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    enviar();
  }
});
function anexa(f: File) {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) return;
  const r = new FileReader();
  r.onload = () => {
    mostraAnexo({ tipo: f.type, b64: String(r.result).split(',')[1] });
  };
  r.readAsDataURL(f);
}
function mostraAnexo(x: Img) {
  imgs.push(x);
  const b = h(
    'button',
    {
      title: 'Retirar imagem',
      onclick: () => {
        imgs = imgs.filter(y => y !== x);
        b.remove();
      },
    },
    h('img', { src: `data:${x.tipo};base64,${x.b64}`, alt: '' }),
  );
  anexos.append(b);
}
txt.addEventListener('paste', (e: ClipboardEvent) => {
  for (const f of e.clipboardData?.files || []) {
    e.preventDefault();
    anexa(f);
  }
});
entrada.addEventListener('dragover', (e: DragEvent) => e.preventDefault());
entrada.addEventListener('drop', (e: DragEvent) => {
  e.preventDefault();
  for (const f of e.dataTransfer?.files || []) anexa(f);
  const p = e.dataTransfer?.getData('text/plain');
  if (p?.startsWith(app.projeto + '/')) {
    txt.value += `@${app.rel(p)} `;
    txt.focus();
  }
});
ouvir('cursor', ctx);
grupos.aoMudar.push(ctx);
export const comClaude = (t: string) => {
  mostrar(true);
  txt.value = t;
  altura();
};
