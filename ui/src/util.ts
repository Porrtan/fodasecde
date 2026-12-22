export const token = new URLSearchParams(location.search).get('t') || '';
history.replaceState(null, '', location.pathname + '?t=' + token);

type Filho = Node | string | number | false | null | undefined | Filho[];
/** h('div.classe', {onclick}, filhos...) */
export function h(tag: string, ...r: any[]): any {
  const [t, ...cs] = tag.split('.');
  const e: any = document.createElement(t || 'div');
  if (cs.length) e.className = cs.join(' ');
  for (const x of r) {
    if (x && typeof x === 'object' && !(x instanceof Node) && !Array.isArray(x)) {
      for (const k in x) {
        const v = x[k];
        if (v == null || v === false) continue;
        if (k === 'style' && typeof v === 'object') for (const s in v) e.style.setProperty(s, v[s]);
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'srcdoc') e[k] = v;
        else e.setAttribute(k, v === true ? '' : v);
      }
    } else junta(e, x);
  }
  return e;
}
function junta(e: Node, x: Filho) {
  if (Array.isArray(x)) x.forEach(y => junta(e, y));
  else if (x != null && x !== false) e.appendChild(x instanceof Node ? x : document.createTextNode(String(x)));
}
export const limpa = (e: Element, ...x: Filho[]) => {
  e.replaceChildren();
  junta(e, x);
  return e;
};

export class Erro extends Error {
  constructor(
    m: string,
    public cod: number,
  ) {
    super(m);
  }
}
export async function api(c: string, corpo?: any, sinal?: AbortSignal): Promise<any> {
  const r = await fetch(c, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { 'X-Fodasecode': token },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: sinal,
  });
  const t = await r.text();
  let j: any;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  if (!r.ok) throw new Erro(j?.erro || j?.message || `erro ${r.status}`, r.status);
  return j;
}
export const qs = (o: Record<string, any>) =>
  '?' +
  new URLSearchParams(
    Object.entries(o)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
export const ws = (c: string, o: Record<string, any> = {}) => new WebSocket(`ws://${location.host}${c}${qs({ ...o, t: token })}`);
export const urlExt = (p: string) => `/r/${token}/ext/${p.split('/').map(encodeURIComponent).join('/')}`;
export const urlFicheiro = (c: string) => `/r/${token}/ficheiro${qs({ c })}`;

export interface Saida {
  cod: number;
  out: string;
  err: string;
}
export const correr = (cmd: string, args: string[], cwd: string, stdin = ''): Promise<Saida> =>
  api('/api/correr', { cmd, args, cwd, stdin });

export const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const pasta = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/';
export const junto = (a: string, b: string) => (a.endsWith('/') ? a : a + '/') + b;
export function bytes(n: number) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do {
    n /= 1024;
    i++;
  } while (n >= 1000 && i < 3);
  return (n < 10 ? n.toFixed(1) : n.toFixed(0)).replace('.', ',') + ' ' + u[i];
}
export function haQuanto(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 30) return `há ${Math.floor(s / 86400)} d`;
  return new Date(ms).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function espera<T extends any[]>(ms: number, f: (...a: T) => void) {
  let t: any;
  return (...a: T) => {
    clearTimeout(t);
    t = setTimeout(() => f(...a), ms);
  };
}

// ---------- estado partilhado ----------
let avisado = 0;
export const app = {
  projeto: '',
  casa: '',
  def: {} as Record<string, any>,
  /** O que o servidor diz desta instalação: versao, atualiza, php, teto, dados. */
  inst: {} as Record<string, any>,
  /** Nome guardado do projeto ou, à falta dele, o da pasta. */
  nome: (c = app.projeto): string => (app.def.projetos || []).find((p: any) => p.caminho === c)?.nome || base(c),
  async guarda(k: string, v: any) {
    app.def[k] = v;
    await api('/api/definicoes', { [k]: v }).catch(e => {
      if (Date.now() - avisado > 30000) {
        avisado = Date.now();
        aviso('Não consegui guardar as definições: ' + e.message, 'erro');
      }
    });
  },
  rel: (p: string) => {
    p = deSistema(p);
    return p.startsWith(app.projeto + '/') ? p.slice(app.projeto.length + 1) : legivel(p);
  },
};
export const emWindows = () => app.inst.so === 'windows';
/** Em Windows, C:\\Users é tratado cá dentro como /c:/Users (ver caminhos.go). */
export const deSistema = (p: string) => {
  if (!emWindows()) return p;
  p = p.replace(/\\/g, '/');
  return /^[A-Za-z]:(\/|$)/.test(p) ? '/' + p[0].toLowerCase() + p.slice(1) : p;
};
export const legivel = (p: string) =>
  p.startsWith(app.casa + '/') || p === app.casa
    ? '~' + p.slice(app.casa.length)
    : p.replace(/^\/([a-z]):/, (_, d) => d.toUpperCase() + ':');
type Ouvinte = (d?: any) => void;
const ouvintes: Record<string, Ouvinte[]> = {};
/** Devolve a função que deixa de ouvir: quem ouve de dentro de um separador tem de a chamar ao fechar. */
export const ouvir = (n: string, f: Ouvinte) => {
  (ouvintes[n] ||= []).push(f);
  return () => {
    ouvintes[n] = ouvintes[n].filter(x => x !== f);
  };
};
export const emitir = (n: string, d?: any) => ouvintes[n]?.forEach(f => f(d));

// ---------- avisos, menus, diálogos ----------
let zona: HTMLElement;
export function aviso(texto: string, tipo: 'info' | 'erro' = 'info', acoes: [string, () => void][] = []) {
  if (!zona) document.body.append((zona = h('div.avisos', { role: 'status', 'aria-live': 'polite' })));
  const e = h(
    'div.aviso.' + tipo,
    h('div.txt', texto),
    acoes.length
      ? h(
          'div.acoes',
          acoes.map(([t, f]) =>
            h(
              'button.bt',
              {
                onclick: () => {
                  e.remove();
                  f();
                },
              },
              t,
            ),
          ),
        )
      : null,
    h('button.x', { onclick: () => e.remove(), 'aria-label': 'Fechar aviso' }, icone('x')),
  );
  zona.append(e);
  if (!acoes.length) setTimeout(() => e.remove(), tipo === 'erro' ? 9000 : 4000);
  return e as HTMLElement;
}
export const erro = (e: any) => {
  if (e?.name !== 'AbortError') aviso(e?.message || String(e), 'erro');
};
/** Executa e mostra o erro ao utilizador se falhar. */
export const tenta = async <T>(f: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await f();
  } catch (e) {
    erro(e);
  }
};

export type Item =
  { t: string; i?: string; k?: string; f?: () => void; perigo?: boolean; ativo?: boolean; off?: boolean; sub?: Item[] } | '-';
const menus: HTMLElement[] = [];
/** Fecha os menus a partir do nível dado (0 = todos). */
export const fechaMenu = (nivel = 0) => {
  while (menus.length > nivel) menus.pop()!.remove();
};
export function menu(ev: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, itens: Item[]) {
  ev.preventDefault?.();
  ev.stopPropagation?.();
  fechaMenu();
  monta(itens, 0, r => [ev.clientX, ev.clientY], document.activeElement as HTMLElement | null).focus();
}
function monta(itens: Item[], nivel: number, onde: (r: DOMRect) => [number, number], foco: HTMLElement | null): HTMLElement {
  let t: any;
  const m: HTMLElement = h('div.menu', { role: 'menu', tabindex: -1 }),
    sai = () => {
      fechaMenu();
      foco?.focus?.();
    };
  const abre = (b: HTMLElement, sub: Item[], focar: boolean) => {
    if (b.getAttribute('aria-expanded') !== 'true') {
      fechaMenu(nivel + 1);
      m.querySelectorAll('[aria-expanded]').forEach(x => x.setAttribute('aria-expanded', 'false'));
      b.setAttribute('aria-expanded', 'true');
      const r = b.getBoundingClientRect();
      monta(sub, nivel + 1, q => [r.right + q.width + 4 > innerWidth ? Math.max(4, r.left - q.width - 2) : r.right + 2, r.top - 5], foco);
    }
    if (focar) (menus[nivel + 1]?.querySelector('button:not(:disabled)') as HTMLElement)?.focus();
  };
  m.append(
    ...itens.map(x => {
      if (x === '-') return h('hr');
      const b = h(
        'button' + (x.perigo ? '.perigo' : ''),
        {
          role: 'menuitem',
          disabled: x.off,
          'aria-haspopup': x.sub ? 'menu' : null,
          'aria-expanded': x.sub ? 'false' : null,
          onclick: () => {
            if (x.sub) return abre(b, x.sub, true);
            sai();
            x.f?.();
          },
          onpointerenter: () => {
            clearTimeout(t);
            t = setTimeout(() => {
              if (!m.isConnected) return;
              if (x.sub) abre(b, x.sub, false);
              else if (menus.length > nivel + 1) {
                fechaMenu(nivel + 1);
                m.querySelectorAll('[aria-expanded]').forEach(y => y.setAttribute('aria-expanded', 'false'));
              }
            }, 130);
          },
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === 'ArrowRight' && x.sub) {
              e.preventDefault();
              e.stopPropagation();
              abre(b, x.sub, true);
            }
          },
        },
        h('span.mi', x.ativo ? icone('check') : x.i ? icone(x.i) : ''),
        h('span', x.t),
        x.sub ? icone('chevron-right', 13) : x.k ? h('kbd', x.k) : null,
      );
      return b;
    }),
  );
  document.body.append(m);
  menus.push(m);
  const r = m.getBoundingClientRect(),
    [x, y] = onde(r);
  m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
  m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
  // Ao passar para o submenu, o que estava agendado no menu de cima deixa de contar.
  m.addEventListener('pointerleave', () => clearTimeout(t));
  m.addEventListener('keydown', (e: KeyboardEvent) => {
    const bs = [...m.querySelectorAll('button:not(:disabled)')] as HTMLElement[];
    const i = bs.indexOf(document.activeElement as any);
    if (e.key === 'ArrowDown') bs[(i + 1) % bs.length]?.focus();
    else if (e.key === 'ArrowUp') bs[(i - 1 + bs.length) % bs.length]?.focus();
    else if (e.key === 'ArrowLeft' && nivel) {
      fechaMenu(nivel);
      const p = menus[nivel - 1]?.querySelector('[aria-expanded=true]') as HTMLElement;
      p?.setAttribute('aria-expanded', 'false');
      p?.focus();
    } else if (e.key === 'Escape') sai();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  return m;
}
addEventListener(
  'pointerdown',
  e => {
    if (menus.length && !menus.some(m => m.contains(e.target as Node))) fechaMenu();
  },
  true,
);
addEventListener('blur', () => fechaMenu());
export const menuDe = (e: MouseEvent, itens: Item[]) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  menu({ clientX: r.left, clientY: r.bottom + 4, stopPropagation: () => e.stopPropagation() }, itens);
};

export function dialogo<T>(
  titulo: string,
  corpo: Filho,
  botoes: [string, () => T | undefined, ('primario' | 'perigo')?][],
  larg = 420,
  cancela = botoes.length ? 'Cancelar' : 'Fechar',
): Promise<T | null> {
  return new Promise(res => {
    const d: HTMLDialogElement = h(
      'dialog.dlg',
      { style: { width: larg + 'px' } },
      h('h2', titulo),
      h('div.corpo', corpo),
      h(
        'div.fim',
        h('button.bt', { type: 'button', onclick: () => fim(null) }, cancela),
        botoes.map(([t, f, c]) =>
          h(
            'button.bt' + (c ? '.' + c : ''),
            {
              type: 'button',
              onclick: () => {
                const v = f();
                if (v !== undefined) fim(v);
              },
            },
            t,
          ),
        ),
      ),
    );
    const fim = (v: T | null) => {
      d.remove();
      res(v);
    };
    d.addEventListener('cancel', () => fim(null));
    // Clicar fora fecha, exceto se já houver texto escrito que se perdia.
    const fora = (e: MouseEvent) => {
      const r = d.getBoundingClientRect();
      return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    const escrito = () => [...d.querySelectorAll('input.campo:not([type=number]),textarea')].some((x: any) => x.value !== x.dataset.ini);
    let baixo = false;
    d.addEventListener('pointerdown', e => {
      baixo = fora(e);
    });
    d.addEventListener('click', e => {
      if (baixo && fora(e) && !escrito()) fim(null);
    });
    d.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return fim(null);
      }
      if (e.key === 'Enter' && (e.target as Element).tagName === 'INPUT') {
        e.preventDefault();
        (d.querySelector('.fim .primario, .fim .perigo') as any)?.click();
      }
    });
    document.body.append(d);
    d.showModal();
    d.querySelectorAll('input.campo,textarea').forEach((x: any) => {
      x.dataset.ini = x.value;
    });
    (d.querySelector('input,textarea,select,.fim .primario,.fim .perigo') as HTMLElement)?.focus();
  });
}
export const confirma = (t: string, m: string, bt: string, perigo = true) =>
  dialogo(t, h('p', m), [[bt, () => true, perigo ? 'perigo' : 'primario']]).then(Boolean);
export function pergunta(t: string, rot: string, val = '', bt = 'OK'): Promise<string | null> {
  const i = h('input.campo', { value: val, spellcheck: 'false' });
  setTimeout(() => {
    const p = val.lastIndexOf('.');
    i.setSelectionRange(0, p > 0 ? p : val.length);
  });
  return dialogo(t, h('label.lab', rot, i), [[bt, () => i.value.trim() || undefined, 'primario']]);
}

// ---------- ícones ----------
import * as I from './icones';
export function icone(n: string, t = 16): HTMLElement {
  const s = h('span.ic', { 'aria-hidden': 'true' });
  s.innerHTML = (I as any)[n.replace(/-(\w)/g, (_, c) => c.toUpperCase())] || '';
  const g = s.firstElementChild;
  if (g) {
    g.setAttribute('width', t);
    g.setAttribute('height', t);
    g.setAttribute('stroke-width', '1.75');
  }
  return s;
}
export const btIcone = (i: string, dica: string, f: (e: MouseEvent) => void, t = 16) =>
  h('button.bi', { title: dica, 'aria-label': dica, onclick: f }, icone(i, t));
export const aCarregar = (t: string) => h('div.carrega', { role: 'status' }, h('i'), h('span', t));
export const vazio = (i: string, t: string, sub?: string, ...acoes: any[]) =>
  h('div.vazio', icone(i, 26), h('b', t), sub ? h('p', sub) : null, acoes);
