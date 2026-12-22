import { LSPClient, Workspace, languageServerExtensions, LSPPlugin, type Transport, type WorkspaceFile } from '@codemirror/lsp-client';
import type { Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { setDiagnostics } from '@codemirror/lint';
import DOMPurify from 'dompurify';
import { api, app, aviso, emitir, junto, ouvir, pasta, qs, ws } from './util';
import { configPara, usaVue } from './tsconfig';
import { temPhp } from './atualizar';

const IDS: Record<string, [string, string]> = {
  py: ['python', 'python'],
  pyi: ['python', 'python'],
  ts: ['ts', 'typescript'],
  mts: ['ts', 'typescript'],
  cts: ['ts', 'typescript'],
  tsx: ['ts', 'typescriptreact'],
  js: ['ts', 'javascript'],
  mjs: ['ts', 'javascript'],
  cjs: ['ts', 'javascript'],
  jsx: ['ts', 'javascriptreact'],
  vue: ['ts', 'vue'],
  php: ['php', 'php'],
  phtml: ['php', 'php'],
  ctp: ['php', 'php'],
};
export let abrirPara: (c: string) => Promise<EditorView | null> = async () => null;
export const ligarAbrir = (f: typeof abrirPara) => {
  abrirPara = f;
};
export const uri = (c: string) =>
  'file://' +
  c
    .split('/')
    .map(p => encodeURIComponent(p).replace(/[!'()*]/g, x => '%' + x.charCodeAt(0).toString(16).toUpperCase()))
    .join('/');

class Espaco extends Workspace {
  files: (WorkspaceFile & { view: EditorView })[] = [];
  private v: Record<string, number> = {};
  syncFiles() {
    const out: any[] = [];
    for (const f of this.files) {
      const p = LSPPlugin.get(f.view);
      if (!p) continue;
      const c = p.unsyncedChanges;
      if (!c.empty) {
        out.push({ changes: c, file: f, prevDoc: f.doc });
        f.doc = f.view.state.doc;
        f.version = this.prox(f.uri);
        p.clear();
      }
    }
    return out;
  }
  private prox(u: string) {
    return (this.v[u] = (this.v[u] ?? -1) + 1);
  }
  openFile(u: string, languageId: string, view: EditorView) {
    if (this.getFile(u)) return;
    const f = { uri: u, languageId, version: this.prox(u), doc: view.state.doc, view, getView: () => view };
    this.files.push(f);
    this.client.didOpen(f);
  }
  closeFile(u: string) {
    if (!this.getFile(u)) return;
    this.files = this.files.filter(f => f.uri !== u);
    this.client.didClose(u);
    if (!this.files.length) desligarDepois(this.client);
  }
  async displayFile(u: string) {
    return abrirPara(decodeURIComponent(u.replace('file://', '')));
  }
}
// ---------- proteção contra falta de RAM (os limites estão em ram.go) ----------
export let ramPausada = false;
let forcado = false,
  avisoRam: HTMLElement | null = null,
  relogio: any;
export const gb = (mb: number) => (mb / 1024).toFixed(1).replace('.', ',') + ' GB';
export const lerRam = (retomar = false): Promise<any> => api('/api/ram' + (retomar ? '?retomar=1' : '')).catch(() => null);
/** Para o que se liga sozinho: devolve o estado da RAM se houver pouca. */
export async function poucaRam() {
  if (app.def.protegeRam === false) return null;
  const r = await lerRam();
  return r?.pouca ? r : null;
}
function pausar(r: any, fechou: boolean) {
  forcado = false;
  if (ramPausada) return;
  ramPausada = true;
  emitir('lspLargar');
  emitir('ram');
  avisoRam = aviso(
    `O computador está com pouca RAM (${gb(r.livre)} disponíveis). ${fechou ? 'Desliguei' : 'Não liguei'} as sugestões e a verificação de erros, para não bloquear. Voltam sozinhas quando houver mais memória.`,
    'info',
    [
      [
        'Ligar mesmo assim',
        () => {
          forcado = true;
          retomar();
        },
      ],
      ['Está bem', () => {}],
    ],
  );
  relogio = setInterval(async () => {
    if ((await lerRam())?.volta) retomar();
  }, 10000);
}
export function retomar() {
  clearInterval(relogio);
  avisoRam?.remove();
  avisoRam = null;
  if (!ramPausada) return;
  ramPausada = false;
  emitir('ram');
  lerRam(true).then(religarTodos);
}
export function religarTodos() {
  for (const k of new Set(Object.values(IDS).map(x => x[0]))) {
    delete quedas[k];
    emitir('lspCaiu', k);
  }
}

const NOMES: Record<string, string> = { ts: 'TypeScript', ts7: 'TypeScript', php: 'PHP', py: 'Python' };
interface Cli {
  c: LSPClient;
  s: WebSocket;
  t?: any;
  k: string;
  cfg: Map<string, { v: number; texto: string }>;
  antigo: boolean;
  ver: Set<() => void>;
}
const clientes = new Map<string, Promise<Cli | null>>(),
  quedas: Record<string, number> = {};
/** Sem ficheiros abertos durante um minuto, o servidor é desligado e a memória volta ao sistema. */
async function desligarDepois(c: LSPClient) {
  for (const [k, p] of clientes) {
    const x = await p;
    if (x?.c === c) {
      clearTimeout(x.t);
      x.t = setTimeout(() => {
        if (!x.c.workspace.files.length && clientes.get(k) === p) {
          clientes.delete(k);
          x.s.close();
        }
      }, 60000);
    }
  }
}
export function desligarTodos() {
  for (const p of clientes.values())
    p.then(x => {
      if (x) {
        clearTimeout(x.t);
        x.s.close();
      }
    });
  clientes.clear();
}

/** Sem as dependências instaladas, todas as classes do Laravel ou do Cake pareceriam erros. */
async function temVendor(caminho: string) {
  for (let d = pasta(caminho); d.startsWith(app.projeto); d = pasta(d)) {
    const l = await api('/api/fs/listar' + qs({ c: d })).catch(() => []);
    if (l.some((e: any) => e.pasta && e.nome === 'vendor'))
      return !!(await api('/api/fs/existe', { L: [junto(d, 'vendor/autoload.php')] }).catch(() => [])).length;
    if (d === '/') break;
  }
  return false;
}
async function ligar(k: string, caminho: string, eu: () => boolean): Promise<Cli | null> {
  if (ramPausada && app.def.protegeRam !== false) return null;
  if (
    k === 'php' &&
    !temPhp(() => {
      delete quedas.php;
      emitir('lspCaiu', 'php');
    })
  )
    return null;
  if (!forcado) {
    const r = await poucaRam();
    if (r) {
      pausar(r, false);
      return null;
    }
  }
  const vendor = k === 'php' && (await temVendor(caminho)),
    dir = app.def.__dir,
    mods = dir + '/lsp/node_modules';
  const php = {
    telemetry: { enabled: false },
    files: { maxSize: 1000000 },
    diagnostics: {
      enable: true,
      undefinedTypes: vendor,
      undefinedFunctions: vendor,
      undefinedConstants: vendor,
      undefinedClassConstants: vendor,
      undefinedMethods: false,
      undefinedProperties: false,
      unusedSymbols: true,
    },
  };
  const s = ws('/ws/lsp', { lang: k, cwd: app.projeto });
  try {
    await new Promise<void>((ok, mau) => {
      s.onopen = () => ok();
      s.onerror = mau;
    });
  } catch {
    return null;
  }
  const hs = new Set<(v: string) => void>();
  // Se o servidor cair a meio, os ficheiros abertos voltam a ligar-se (até três vezes).
  s.onclose = async () => {
    if (!eu()) return;
    clientes.delete(k);
    const r = await lerRam();
    if (r?.pausa) return pausar(r, true);
    if (Date.now() - ligado > 90000) quedas[k] = 0;
    const outra = () => emitir('lspCaiu', k.slice(0, 2) === 'ts' ? 'ts' : k);
    if ((quedas[k] = (quedas[k] || 0) + 1) <= 3) setTimeout(outra, 1500);
    else
      aviso(`O servidor de sugestões (${NOMES[k] || k}) foi abaixo várias vezes seguidas e ficou desligado.`, 'erro', [
        [
          'Ligar de novo',
          () => {
            delete quedas[k];
            outra();
          },
        ],
        ['Deixar assim', () => {}],
      ]);
  };
  const ligado = Date.now();
  const responder = (i: any, result: any) => s.send(JSON.stringify({ jsonrpc: '2.0', id: i, result }));
  s.onmessage = e => {
    const m = JSON.parse(e.data);
    // Pedidos do servidor que o cliente base não trata.
    if (m.id != null && m.method) {
      if (m.method === 'workspace/configuration')
        return responder(
          m.id,
          m.params.items.map((i: any) =>
            i.section === 'intelephense'
              ? php
              : k === 'ts7' && /^(js\/ts|typescript|javascript)$/.test(i.section || '')
                ? SEM_DESCARGAS
                : i.section === 'python'
                  ? {}
                  : i.section?.startsWith('python.analysis')
                    ? { diagnosticMode: 'openFilesOnly', typeCheckingMode: 'basic' }
                    : null,
          ),
        );
      if (m.method === 'workspace/diagnostic/refresh') {
        responder(m.id, null);
        return cli.ver.forEach(f => f());
      }
      if (/registerCapability|workDoneProgress/.test(m.method)) return responder(m.id, null);
    }
    hs.forEach(f => f(e.data));
  };
  const cli = { s, k, cfg: new Map(), antigo: false, ver: new Set() } as unknown as Cli;
  const t: Transport = {
    send: m => {
      if (s.readyState === 1) s.send(m);
      else if (JSON.parse(m).id != null) throw new Error('desligado');
    },
    subscribe: f => {
      hs.add(f);
    },
    unsubscribe: f => {
      hs.delete(f);
    },
  };
  const c = new LSPClient({
    rootUri: uri(app.projeto),
    timeout: 15000,
    workspace: c => new Espaco(c),
    sanitizeHTML: h => DOMPurify.sanitize(h),
    extensions: [
      ...languageServerExtensions(),
      {
        clientCapabilities: {
          workspace: { configuration: true, ...(k === 'ts7' ? { diagnostics: { refreshSupport: true } } : {}) },
          ...(k === 'ts7' ? { textDocument: { diagnostic: {} } } : {}),
        },
      },
    ],
    unhandledNotification: () => {},
    initializationOptions:
      k === 'ts'
        ? {
            hostInfo: 'fodasecode',
            plugins: [{ name: '@vue/typescript-plugin', location: mods, languages: ['vue'] }],
            tsserver: { fallbackPath: mods + '/typescript/lib', useSyntaxServer: 'never' },
            maxTsServerMemory: app.inst.teto || 1024,
            disableAutomaticTypingAcquisition: true,
          }
        : k === 'php'
          ? { storagePath: app.inst.dados + '/php', globalStoragePath: app.inst.dados + '/php' }
          : {},
  }).connect(t);
  cli.c = c;
  return cli;
}
/** Sem isto o TypeScript 7 corre o npm sozinho, para ir buscar tipos em falta. */
const SEM_DESCARGAS = {
  disableAutomaticTypeAcquisition: true,
  automaticTypeAcquisition: { enabled: false },
  tsserver: { automaticTypeAcquisition: { enabled: false } },
};
const servidorTs = new Map<string, Promise<string>>();
function qualTs(caminho: string) {
  if (app.def.ts7 === false || /\.vue$/.test(caminho)) return Promise.resolve('ts');
  const d = pasta(caminho);
  if (!servidorTs.has(d))
    servidorTs.set(
      d,
      usaVue(caminho).then(
        v => (v ? 'ts' : 'ts7'),
        () => 'ts',
      ),
    );
  return servidorTs.get(d)!;
}
async function entregarConfig(x: Cli, caminho: string) {
  await x.c.initializing;
  for (const a of await configPara(caminho).catch(() => [])) {
    x.antigo ||= a.antigo;
    const ja = x.cfg.get(a.caminho);
    if (ja?.texto === a.texto) continue;
    const v = (ja?.v ?? -1) + 1;
    x.cfg.set(a.caminho, { v, texto: a.texto });
    if (ja)
      x.c.notification('textDocument/didChange', {
        textDocument: { uri: uri(a.caminho), version: v },
        contentChanges: [{ text: a.texto }],
      });
    else
      x.c.notification('textDocument/didOpen', { textDocument: { uri: uri(a.caminho), languageId: 'jsonc', version: v, text: a.texto } });
  }
}
/** O TypeScript 7 só diz os erros quando lhos pedem. */
const pedirErros = (x: Cli): Extension =>
  ViewPlugin.fromClass(
    class {
      t: any;
      n = 0;
      pede = () => this.marca(150);
      constructor(public v: EditorView) {
        x.ver.add(this.pede);
        this.marca(0);
      }
      update(u: ViewUpdate) {
        if (u.docChanged) {
          this.marca(300);
          clearTimeout(outros);
          outros = setTimeout(
            () =>
              x.ver.forEach(f => {
                if (f !== this.pede) f();
              }),
            900,
          );
        }
      }
      destroy() {
        this.n++;
        clearTimeout(this.t);
        x.ver.delete(this.pede);
      }
      marca(ms: number) {
        clearTimeout(this.t);
        this.t = setTimeout(() => this.le(), ms);
      }
      async le() {
        const p = LSPPlugin.get(this.v),
          n = ++this.n;
        if (!p || x.s.readyState !== 1) return;
        await x.c.initializing;
        x.c.sync();
        const doc = this.v.state.doc;
        const r: any = await x.c.request('textDocument/diagnostic', { textDocument: { uri: p.uri } }).catch(() => null);
        if (n !== this.n || !r?.items || this.v.state.doc !== doc) return;
        // Em projetos antigos, "import * as moment" seguido de moment() continua a ser válido.
        const l = r.items.filter(
          (d: any) =>
            !(x.antigo && (d.code === 2349 || d.code === 2351) && /Type 'typeof [^']+' has no (call|construct) signatures/.test(d.message)),
        );
        this.v.dispatch(
          setDiagnostics(
            this.v.state,
            l.map((d: any) => ({
              from: p.fromPosition(d.range.start, doc),
              to: p.fromPosition(d.range.end, doc),
              severity: (['error', 'warning', 'info', 'hint'] as const)[(d.severity || 1) - 1],
              message: d.message,
            })),
          ),
        );
      }
    },
  );
let outros: any;
const seTs7 = async (f: (x: Cli) => void) => {
  const x = await clientes.get('ts7');
  if (x && x.s.readyState === 1) {
    await x.c.initializing;
    f(x);
  }
};
ouvir('disco', (l: string[]) => {
  const c = l.filter(f => /\.([cm]?[jt]sx?|json)$/.test(f));
  if (!c.length) return;
  servidorTs.clear();
  seTs7(async x => {
    if (c.some(f => /(^|\/)([jt]sconfig[^/]*|package)\.json$/.test(f)))
      for (const f of x.c.workspace.files) await entregarConfig(x, decodeURIComponent(f.uri.slice(7)));
    x.c.notification('workspace/didChangeWatchedFiles', { changes: c.map(f => ({ uri: uri(f), type: 2 })) });
    x.ver.forEach(f => f());
  });
});

export const comServidor = (caminho: string, sempre = false) => {
  const id = IDS[caminho.split('.').pop()!.toLowerCase()];
  return id && !/\.blade\.php$/.test(caminho) && (sempre || app.def.inteligencia !== false) && caminho.startsWith(app.projeto + '/')
    ? id
    : null;
};
export async function lsp(caminho: string): Promise<Extension> {
  const id = comServidor(caminho);
  if (!id) return [];
  const k = id[0] === 'ts' ? await qualTs(caminho) : id[0];
  let p = clientes.get(k);
  // Guarda-se a promessa: dois ficheiros abertos ao mesmo tempo partilham o servidor.
  if (!p) {
    const novo: Promise<Cli | null> = ligar(k, caminho, () => clientes.get(k) === novo);
    clientes.set(k, (p = novo));
    novo.then(x => {
      if (!x && clientes.get(k) === novo) clientes.delete(k);
    });
  }
  const x = await p;
  if (!x || x.s.readyState !== 1) return [];
  clearTimeout(x.t);
  if (k !== 'ts7') return x.c.plugin(uri(caminho), id[1]);
  await entregarConfig(x, caminho);
  return [x.c.plugin(uri(caminho), id[1]), pedirErros(x)];
}
