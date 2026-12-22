import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { api, app, base, btIcone, emitir, h, icone, ouvir, ws, emWindows } from './util';
import { atual } from './tema';
import { resolver, irOuEscolher, type Sitio } from './navegar';
import { copiar, divisoria, gravaLarg } from './grupos';

interface T {
  titulo: string;
  t: Terminal;
  fit: FitAddon;
  el: HTMLElement;
  s: WebSocket;
  fim?: number;
}
let lista: T[] = [],
  ativo: T | null = null;
const abas = h('div.t-abas'),
  corpo = h('div.t-corpo');
export const painel = h(
  'section.terminal',
  { hidden: true },
  h(
    'header',
    abas,
    h(
      'div.acoes',
      btIcone('plus', 'Novo terminal (Ctrl+Shift+ç)', () => novo()),
      btIcone('chevron-down', 'Esconder (Ctrl+J)', () => mostrar(false)),
    ),
  ),
  corpo,
);
export const divTerm = divisoria(
  'h',
  (d, i) => {
    painel.style.height = Math.max(90, Math.min(innerHeight - 180, i - d)) + 'px';
  },
  () => painel.offsetHeight,
  () => gravaLarg('altTerminal', painel.offsetHeight),
);
divTerm.hidden = true;
export function mostrar(v = painel.hidden) {
  painel.hidden = divTerm.hidden = !v;
  if (v) {
    if (!lista.length) novo();
    else ativar(ativo || lista[0]);
  }
  emitir('layout');
}
new ResizeObserver(() => {
  if (ativo && !painel.hidden && corpo.clientHeight > 20) ativo.fit.fit();
}).observe(corpo);
function desenhar() {
  abas.replaceChildren(
    ...lista.map(x =>
      h(
        'div.t-aba' + (x === ativo ? '.on' : ''),
        {
          onclick: () => ativar(x),
          onauxclick: (e: MouseEvent) => {
            if (e.button === 1) fechar(x);
          },
        },
        x.fim === undefined ? icone('terminal', 13) : icone(x.fim ? 'circle-alert' : 'check', 13),
        h('span', x.titulo),
        h(
          'button.fx',
          {
            'aria-label': 'Fechar terminal',
            onclick: (e: Event) => {
              e.stopPropagation();
              fechar(x);
            },
          },
          icone('x', 12),
        ),
      ),
    ),
  );
}
function ativar(x: T) {
  ativo = x;
  for (const y of lista) y.el.hidden = y !== x;
  desenhar();
  requestAnimationFrame(() => {
    x.fit.fit();
    x.t.focus();
  });
}
function fechar(x: T) {
  if (!lista.includes(x)) return;
  x.s.close();
  x.t.dispose();
  x.el.remove();
  lista = lista.filter(y => y !== x);
  if (ativo === x) {
    ativo = null;
    if (lista.length) ativar(lista[lista.length - 1]);
    else mostrar(false);
  }
  desenhar();
}
export function novo(o: { cmd?: string; titulo?: string; cwd?: string; aoFim?: (c: number) => void; fechaOk?: boolean } = {}) {
  painel.hidden = divTerm.hidden = false;
  const cwd = o.cwd || app.projeto || app.casa;
  const t = new Terminal({
    fontFamily: '"JetBrainsMono Nerd Font", "JetBrains Mono Variable", monospace',
    fontSize: app.def.letra ? app.def.letra - 0.5 : 12.5,
    lineHeight: 1.25,
    theme: atual?.termo,
    cursorBlink: false,
    cursorStyle: 'bar',
    scrollback: 4000,
    allowProposedApi: false,
  });
  const fit = new FitAddon();
  t.loadAddon(fit);
  t.loadAddon(new WebLinksAddon((e, u) => abrirLigacao(u, e)));
  const el = h('div.t-ecra');
  corpo.append(el);
  t.open(el);
  const s = ws('/ws/term', { cwd, cmd: o.cmd });
  s.binaryType = 'arraybuffer';
  ligarCaminhos(t, cwd, el);
  const x: T = { titulo: o.titulo || base(cwd), t, fit, el, s },
    enc = new TextEncoder();
  const tam = () => {
    if (s.readyState === 1) s.send(JSON.stringify({ Cols: t.cols, Rows: t.rows }));
  };
  s.onopen = tam;
  t.onResize(tam);
  s.onmessage = e => {
    if (typeof e.data !== 'string') {
      t.write(new Uint8Array(e.data));
      return;
    }
    x.fim = JSON.parse(e.data).fim;
    t.write(`\r\n\x1b[2m${x.fim ? `Terminou com o código ${x.fim}.` : 'Concluído.'}\x1b[0m\r\n`);
    desenhar();
    o.aoFim?.(x.fim!);
    emitir('comando', x.fim);
    if (!o.cmd || (o.fechaOk && !x.fim)) fechar(x);
  };
  t.onData(d => {
    if (s.readyState === 1) s.send(enc.encode(d));
  });
  t.attachCustomKeyEventHandler(e => {
    const mod = e.ctrlKey && e.shiftKey,
      k = e.key.toLowerCase();
    if (mod && k === 'c') {
      if (e.type === 'keydown') copiar(t.getSelection());
      e.preventDefault();
      return false;
    }
    if (mod && k === 'v') {
      if (e.type === 'keydown')
        navigator.clipboard
          .readText()
          .then(x => t.paste(x))
          .catch(() => document.execCommand('paste'));
      e.preventDefault();
      return false;
    }
    if (e.key === 'Enter' && e.shiftKey) {
      if (e.type === 'keydown') s.send(enc.encode('\x1b\r'));
      e.preventDefault();
      return false;
    } // igual ao teu atalho no VS Code
    return !(e.ctrlKey && ['j', '`', 'ç'].includes(k)) && !(mod && ['f', 'e', 'g', 'd', 'x', 'm', 'p', 'l', 'a'].includes(k));
  });
  lista.push(x);
  ativar(x);
  return x;
}
/** Liga endereços locais à pré-visualização e os restantes ao navegador do sistema. */
export function abrirLigacao(u: string, e?: MouseEvent) {
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|[\w-]+\.localhost)[:/]/.test(u + '/') && !e?.ctrlKey)
    emitir('site', u.replace('0.0.0.0', 'localhost'));
  else api('/api/abrir', { URL: u }).catch(() => {});
}
ouvir('tema', () =>
  lista.forEach(x => {
    x.t.options.theme = atual.termo;
  }),
);
export const fecharTerminais = () => {
  [...lista].forEach(fechar);
};
export const temTrabalho = () => lista.filter(x => x.fim === undefined).length;

/** Ctrl+clique num caminho escrito no terminal abre o ficheiro, na linha indicada se houver. */
const CAM =
  /(?:file:\/\/)?(?:~|\.{1,2}|[\w@.+-]+)?(?:\/[\w@.+~$[\]-]+)+(?:\(\d+(?:,\d+)?\)|:\d+(?::\d+)?)?|[\w@+-][\w@.+-]*\.[a-z]\w{0,7}(?:\(\d+(?:,\d+)?\)|:\d+(?::\d+)?)?/gi;
const CAMW =
  /[A-Za-z]:[\\/][^\s'"<>|:*?()]+(?:\(\d+(?:,\d+)?\)|:\d+(?::\d+)?)?|(?:[\w@.+-]+\\)+[\w@.+-]+(?:\(\d+(?:,\d+)?\)|:\d+(?::\d+)?)?/g;
function ligarCaminhos(t: Terminal, cwd: string, el: HTMLElement) {
  const cache = new Map<string, Promise<Sitio[]>>();
  t.registerLinkProvider({
    provideLinks(y, cb) {
      const b = t.buffer.active;
      let a = y - 1;
      while (a > 0 && b.getLine(a)?.isWrapped) a--;
      let s = '',
        n = a;
      do s += b.getLine(n)?.translateToString(false) || '';
      while (b.getLine(++n)?.isWrapped);
      const cw = emWindows() ? [...s.matchAll(CAMW)] : [],
        cs = [
          ...cw,
          ...[...s.matchAll(CAM)].filter(m => !cw.some(x => m.index! < x.index! + x[0].length && m.index! + m[0].length > x.index!)),
        ]
          .filter(
            m => !/:\/\/$|:\/$/.test(s.slice(0, m.index! + 1)) && !/https?:\/\/\S*$/.test(s.slice(0, m.index!)) && !/^\d[\d.]*$/.test(m[0]),
          )
          .slice(0, 12);
      if (!cs.length) return cb(undefined);
      Promise.all(
        cs.map(m => {
          const k = m[0];
          if (!cache.has(k)) {
            if (cache.size > 300) cache.clear();
            const p = resolver(k, cwd);
            cache.set(k, p);
            setTimeout(() => cache.delete(k), 15000);
          }
          return cache.get(k)!;
        }),
      )
        .then(rs => {
          const pos = (i: number) => ({ x: (i % t.cols) + 1, y: a + Math.floor(i / t.cols) + 1 });
          const l = cs.flatMap((m, i) =>
            rs[i].length
              ? [
                  {
                    text: m[0],
                    range: { start: pos(m.index!), end: pos(m.index! + m[0].length - 1) },
                    activate: (e: MouseEvent) => {
                      if (e.ctrlKey || e.metaKey) irOuEscolher(rs[i]);
                    },
                    hover: () => {
                      el.title = 'Ctrl+clique para abrir ' + m[0];
                    },
                    leave: () => {
                      el.title = '';
                    },
                  },
                ]
              : [],
          );
          cb(l.length ? l : undefined);
        })
        .catch(() => cb(undefined));
    },
  });
}
