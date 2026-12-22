// Abre uma cópia própria do FodaSeCode, com dados e projetos só dela, e um navegador sem janela.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const raiz = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const { chromium } = createRequire(raiz + '/ui/')('playwright-core');
export const dorme = ms => new Promise(r => setTimeout(r, ms));
/** Espera até a condição valer; ao fim do tempo devolve o último valor, para o teste mostrar o que falhou. */
export async function ate(f, max = 8000) { let v; for (const t = Date.now(); Date.now() - t < max; await dorme(50)) if (v = await f()) return v; return v; }

export const navegador = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'].reduce((a, n) => a || (process.env.PATH.split(':').map(p => p + '/' + n).find(f => fs.existsSync(f)) || ''), process.env.NAVEGADOR || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : ''));
export const porque = !fs.existsSync(raiz + '/fodasecode') ? 'falta compilar (./construir.sh)' : !navegador ? 'não há Chrome nem Chromium (indique-o em NAVEGADOR)' : false;

export async function abre(t, { env = {}, def = {}, prep = () => {} } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fodasecode-teste-')), P = d + '/proj', Q = d + '/outro';
  for (const f of ['ui', 'lsp', 'assets', '.tools']) if (fs.existsSync(`${raiz}/${f}`)) fs.symlinkSync(`${raiz}/${f}`, `${d}/${f}`);
  fs.copyFileSync(raiz + '/fodasecode', d + '/fodasecode'); fs.mkdirSync(d + '/casa');
  for (const p of [P, Q]) { fs.mkdirSync(p + '/src', { recursive: true }); for (const n of 'abc') fs.writeFileSync(`${p}/${n}.txt`, n + ' texto\nlinha dois\n'); for (const n of 'xy') fs.writeFileSync(`${p}/src/${n}.txt`, n + '\n'); execFileSync('git', ['init', '-q'], { cwd: p }); }
  const s = spawn(d + '/fodasecode', ['-servir'], { cwd: d, env: { ...process.env, HOME: d + '/casa', ...env }, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; s.stderr.on('data', b => { log += b; });
  let b; t.after(async () => { await b?.close(); s.kill(); await new Promise(r => s.exitCode === null && s.signalCode === null ? s.once('exit', r) : r()); fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const url = await new Promise((ok, mau) => { s.stdout.once('data', x => ok(String(x).trim())); s.once('exit', c => mau(new Error(`saiu com ${c}: ${log}`))); }), u = new URL(url);
  const api = async (c, corpo) => { const r = await fetch(u.origin + c, { method: corpo ? 'POST' : 'GET', headers: { 'X-Fodasecode': u.searchParams.get('t') }, body: corpo && JSON.stringify(corpo) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  await prep({ P, Q, d }); await api('/api/definicoes', { perguntaBackend: false, inteligencia: false, animais: false, gato: false, recentes: [P, Q], ...def }); await api('/api/projeto', { Caminho: P });
  b = await chromium.launch({ executablePath: navegador, args: ['--no-sandbox'] }); const pg = await b.newPage({ viewport: { width: 1300, height: 850 } }), erros = []; pg.on('pageerror', e => erros.push(e.message)); pg.setDefaultTimeout(10000);
  const no = n => pg.locator('.arvore .no').filter({ has: pg.locator(`.nome:text-is("${n}")`) }), abas = () => pg.$$eval('.grupos .aba .nome', l => l.map(x => x.textContent));
  const x = {
    P, Q, d, pg, api, erros, no, abas, log: () => log,
    vai: async () => { await pg.goto(url); await no('a.txt').waitFor(); await dorme(400); },
    abre: async n => { await no(n).dblclick(); await pg.locator('.grupos .aba.on:not(.provisoria) .nome', { hasText: n }).waitFor(); },
    escreve: async t => { await pg.locator('.cm-editor:visible .cm-content').last().click(); await pg.keyboard.type(t); },
    texto: () => pg.locator('.cm-editor:visible .cm-content').last().innerText(),
    avisos: async () => (await pg.locator('.aviso .txt').allTextContents()).join(' | '),
    def: () => JSON.parse(fs.readFileSync(d + '/dados/definicoes.json')),
    rascunhos: () => { try { return fs.readdirSync(d + '/dados/rascunhos').filter(f => f.endsWith('.json')).length; } catch { return 0; } },
  };
  await x.vai(); return x;
}
