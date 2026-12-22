// O TypeScript 7 deixou de aceitar opções que os projetos mais antigos usam (baseUrl, moduleResolution "node") e é rigoroso por omissão.
// Aqui prepara-se uma versão equivalente do tsconfig, que é entregue ao servidor só em memória: os ficheiros do projeto não mudam.
import { api, app, junto, pasta, qs } from './util';
import { jsonc } from './tema';

export interface Adaptado {
  caminho: string;
  texto: string;
  antigo: boolean;
}
const existe = async (L: string[]): Promise<string> => (await api('/api/fs/existe', { L }).catch(() => []))[0] || '';
const ler = async (c: string) => {
  try {
    const f = await api('/api/fs/ler' + qs({ c }));
    return f.texto == null ? null : jsonc(f.texto);
  } catch {
    return null;
  }
};
const acima = (dir: string) => {
  const l: string[] = [];
  for (let d = dir; d.startsWith(app.projeto); d = pasta(d)) {
    l.push(d);
    if (d === app.projeto || d === '/') break;
  }
  return l;
};
const norm = (p: string) =>
  '/' +
  p
    .split('/')
    .reduce<string[]>((a, x) => {
      if (x === '..') a.pop();
      else if (x && x !== '.') a.push(x);
      return a;
    }, [])
    .join('/');
const em = (dir: string, p: string) => norm(p.startsWith('/') ? p : dir + '/' + p);

/** Os projetos com Vue precisam do servidor anterior, porque só ele aceita o suplemento do Vue. */
export async function usaVue(caminho: string) {
  if (/\.vue$/.test(caminho)) return true;
  for (const d of acima(pasta(caminho))) {
    const p = await ler(d + '/package.json');
    if (p) return !!(p.dependencies?.vue || p.devDependencies?.vue || p.dependencies?.nuxt || p.devDependencies?.nuxt);
  }
  return false;
}
async function versao(dir: string) {
  const f = await existe(acima(dir).map(d => d + '/node_modules/typescript/package.json'));
  return f ? parseInt((await ler(f))?.version) || 0 : 0;
}

/** Junta as opções herdadas por "extends", com os caminhos já absolutos. */
async function opcoes(c: string, j: any, nivel = 0): Promise<any> {
  const dir = pasta(c),
    co = { ...(j.compilerOptions || {}) };
  let r: any = {};
  for (const e of [j.extends].flat().filter((x: any) => typeof x === 'string')) {
    const b = e.startsWith('.') || e.startsWith('/') ? [em(dir, e)] : acima(dir).map(d => `${d}/node_modules/${e}`),
      f = nivel < 6 ? await existe(b.flatMap(x => [x, x + '.json', x + '/tsconfig.json'])) : '',
      p = f && (await ler(f));
    if (p) r = { ...r, ...(await opcoes(f, p, nivel + 1)) };
    else r.incompleto = true;
  }
  if (typeof co.baseUrl === 'string') co.baseUrl = em(dir, co.baseUrl);
  if (co.paths) co.dirPaths = dir;
  return { ...r, ...co };
}
async function adaptar(c: string, antigo: boolean): Promise<any | null> {
  const j = await ler(c);
  if (!j || typeof j !== 'object') return null;
  const o = await opcoes(c, j),
    co: any = (j.compilerOptions = { ...(j.compilerOptions || {}) });
  if (o.baseUrl || o.paths) {
    const b = o.baseUrl || o.dirPaths,
      p: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(o.paths || {})) p[k] = (v as string[]).map(x => em(b, x));
    if (o.baseUrl && !p['*']) p['*'] = [o.baseUrl.replace(/\/$/, '') + '/*'];
    co.paths = p;
    if (o.baseUrl) co.baseUrl = null;
  }
  if (/^(node|node10|classic)$/i.test(o.moduleResolution || '') || (!o.moduleResolution && antigo && !/^node/i.test(o.module || '')))
    co.moduleResolution = 'bundler';
  if (/^(amd|umd|system|none)$/i.test(o.module || '')) co.module = 'esnext';
  if (/^es[35]$/i.test(o.target || '')) co.target = 'es2015';
  for (const k of ['esModuleInterop', 'allowSyntheticDefaultImports', 'alwaysStrict']) if (o[k] === false) co[k] = null;
  if (o.downlevelIteration !== undefined) co.downlevelIteration = null;
  if (o.outFile) co.outFile = null;
  if (antigo) {
    if (o.strict === undefined && !o.incompleto) co.strict = false;
    if (o.types === undefined) co.types = ['*'];
    if (o.noUncheckedSideEffectImports === undefined) co.noUncheckedSideEffectImports = false;
  }
  return j;
}
/** Os tsconfig que valem para este ficheiro. "antigo": o projeto foi feito para uma versão anterior à 6. */
export async function configPara(caminho: string): Promise<Adaptado[]> {
  const c = await existe(acima(pasta(caminho)).flatMap(d => [d + '/tsconfig.json', d + '/jsconfig.json']));
  if (!c) return [];
  const antigo = (await versao(pasta(c))) < 6,
    l: Adaptado[] = [],
    j = await adaptar(c, antigo);
  if (!j) return [];
  l.push({ caminho: c, texto: JSON.stringify(j), antigo });
  for (const r of (j.references || []).slice(0, 12)) {
    if (typeof r?.path !== 'string') continue;
    const f = await existe([em(pasta(c), r.path), junto(em(pasta(c), r.path), 'tsconfig.json')]),
      k = f && (await adaptar(f, antigo));
    if (k) l.push({ caminho: f, texto: JSON.stringify(k), antigo });
  }
  return l;
}
