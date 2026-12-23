// Abre uma cópia própria do FodaSeCode, com dados e projetos só dela, e um navegador sem janela.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const windows = process.platform === 'win32',
  barras = p => p.replace(/\\/g, '/');
export const raiz = barras(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
/** O caminho como a interface o vê: em Windows, C:/x é /c:/x. */
export const ui = p => (windows ? '/' + p[0].toLowerCase() + p.slice(1) : p);
const EXE = windows ? '/fodasecode.exe' : '/fodasecode',
  LIGADAS = ['ui', 'lsp', 'assets', '.tools'];
const { chromium } = createRequire(raiz + '/ui/')('playwright-core');
export const dorme = ms => new Promise(r => setTimeout(r, ms));
/** Espera até a condição valer; ao fim do tempo devolve o último valor, para o teste mostrar o que falhou. */
export async function ate(f, max = 8000) {
  let v;
  for (const t = Date.now(); Date.now() - t < max; await dorme(50)) if ((v = await f())) return v;
  return v;
}

/** O Windows ainda segura a pasta depois de o programa fechar: um instante num PC, quase um minuto nas máquinas do GitHub, mesmo sem nenhum
 * processo a usá-la. O maxRetries do Node não espera por isso. Se nunca a largar, o teste falha e diz o que ficou aberto. */
export async function apaga(d, max = 120000) {
  for (const t = Date.now(); ; await dorme(200))
    try {
      return fs.rmSync(d, { recursive: true, force: true });
    } catch (e) {
      if (!['EBUSY', 'EPERM', 'ENOTEMPTY', 'EACCES'].includes(e.code) || Date.now() - t > max) throw e;
    }
}

/** Os processos que o programa abriu e que lhe sobreviveram (o Windows guarda o número do pai mesmo depois de ele acabar). */
function sobras(pid) {
  if (!windows) return '';
  try {
    const l = [].concat(
      JSON.parse(
        execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | select ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress',
          ],
          { encoding: 'utf8', maxBuffer: 1 << 26 },
        ),
      ),
    );
    const de = new Set([pid]),
      out = [];
    for (let n = -1; n !== de.size;) {
      n = de.size;
      for (const p of l)
        if (de.has(p.ParentProcessId) && !de.has(p.ProcessId)) {
          de.add(p.ProcessId);
          out.push(`${p.Name} (${String(p.CommandLine).slice(0, 200)})`);
        }
    }
    return out.join('; ');
  } catch (e) {
    return 'não consegui ver: ' + e.message;
  }
}

const noWindows = ['ProgramFiles(x86)', 'ProgramFiles']
  .flatMap(v => ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].map(p => `${process.env[v]}/${p}`))
  .find(f => windows && fs.existsSync(f));
export const navegador =
  process.env.NAVEGADOR ||
  noWindows ||
  ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'].reduce(
    (a, n) =>
      a ||
      process.env.PATH.split(':')
        .map(p => p + '/' + n)
        .find(f => fs.existsSync(f)) ||
      '',
    process.env.NAVEGADOR || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : ''),
  );
export const porque = !fs.existsSync(raiz + EXE)
  ? 'falta compilar (./construir.sh)'
  : !navegador
    ? 'não há Chrome nem Chromium (indique-o em NAVEGADOR)'
    : false;

export async function abre(t, { env = {}, def = {}, prep = () => {} } = {}) {
  const d = barras(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'fodasecode-teste-')))),
    P = d + '/proj',
    Q = d + '/outro';
  for (const f of LIGADAS) if (fs.existsSync(`${raiz}/${f}`)) fs.symlinkSync(`${raiz}/${f}`, `${d}/${f}`, 'junction');
  fs.copyFileSync(raiz + EXE, d + EXE);
  fs.mkdirSync(d + '/casa');
  for (const p of [P, Q]) {
    fs.mkdirSync(p + '/src', { recursive: true });
    for (const n of 'abc') fs.writeFileSync(`${p}/${n}.txt`, n + ' texto\nlinha dois\n');
    for (const n of 'xy') fs.writeFileSync(`${p}/src/${n}.txt`, n + '\n');
    execFileSync('git', ['init', '-q'], { cwd: p });
  }
  const s = spawn(d + EXE, ['-servir'], {
    cwd: d,
    env: { ...process.env, HOME: d + '/casa', ...(windows ? { USERPROFILE: path.normalize(d + '/casa') } : {}), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  s.stderr.on('data', b => {
    log += b;
  });
  let b;
  t.after(async () => {
    await b?.close();
    s.kill();
    await new Promise(r => (s.exitCode === null && s.signalCode === null ? s.once('exit', r) : r()));
    for (const f of LIGADAS) fs.rmSync(`${d}/${f}`, { force: true });
    /* só a ligação, nunca o que está do outro lado */ if (LIGADAS.every(f => !fs.existsSync(`${d}/${f}`)))
      try {
        await apaga(d);
      } catch (e) {
        e.message += '\nAinda vivos, abertos pelo programa: ' + (sobras(s.pid) || 'nenhum');
        throw e;
      }
  });
  const url = await new Promise((ok, mau) => {
      s.stdout.once('data', x => ok(String(x).trim()));
      s.once('exit', c => mau(new Error(`saiu com ${c}: ${log}`)));
    }),
    u = new URL(url);
  const api = async (c, corpo) => {
    const r = await fetch(u.origin + c, {
      method: corpo ? 'POST' : 'GET',
      headers: { 'X-Fodasecode': u.searchParams.get('t') },
      body: corpo && JSON.stringify(corpo),
    });
    return { s: r.status, j: await r.json().catch(() => null) };
  };
  await prep({ P, Q, d });
  await api('/api/definicoes', {
    perguntaBackend: false,
    inteligencia: false,
    animais: false,
    gato: false,
    recentes: [ui(P), ui(Q)],
    ...def,
  });
  await api('/api/projeto', { Caminho: ui(P) });
  b = await chromium.launch({ executablePath: navegador, args: ['--no-sandbox'] });
  const pg = await b.newPage({ viewport: { width: 1300, height: 850 } }),
    erros = [];
  pg.on('pageerror', e => erros.push(e.message));
  pg.setDefaultTimeout(10000);
  const no = n => pg.locator('.arvore .no').filter({ has: pg.locator(`.nome:text-is("${n}")`) }),
    abas = () => pg.$$eval('.grupos .aba .nome', l => l.map(x => x.textContent));
  const x = {
    P,
    Q,
    d,
    url,
    pg,
    api,
    erros,
    no,
    abas,
    log: () => log,
    vai: async () => {
      await pg.goto(url);
      await no('a.txt').waitFor();
      await dorme(400);
    },
    abre: async n => {
      await no(n).dblclick();
      await pg.locator('.grupos .aba.on:not(.provisoria) .nome', { hasText: n }).waitFor();
    },
    escreve: async t => {
      await pg.locator('.cm-editor:visible .cm-content').last().click();
      await pg.keyboard.type(t);
    },
    texto: () => pg.locator('.cm-editor:visible .cm-content').last().innerText(),
    avisos: async () => (await pg.locator('.aviso .txt').allTextContents()).join(' | '),
    def: () => JSON.parse(fs.readFileSync(d + '/dados/definicoes.json')),
    rascunhos: () => {
      try {
        return fs.readdirSync(d + '/dados/rascunhos').filter(f => f.endsWith('.json')).length;
      } catch {
        return 0;
      }
    },
  };
  await x.vai();
  return x;
}
