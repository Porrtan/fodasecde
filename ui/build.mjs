import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const raiz = path.dirname(fileURLToPath(import.meta.url)),
  dist = path.join(raiz, 'dist');
// Os pedaços antigos ficam uma semana: uma janela já aberta ainda pode precisar deles.
const ped = path.join(dist, 'p'),
  velho = Date.now() - 7 * 864e5;
if (fs.existsSync(ped))
  for (const f of fs.readdirSync(ped)) if (fs.statSync(path.join(ped, f)).mtimeMs < velho) fs.rmSync(path.join(ped, f));
fs.mkdirSync(path.join(dist, 'fw'), { recursive: true });
await build({
  absWorkingDir: raiz,
  entryPoints: ['src/main.ts'],
  outdir: 'dist',
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: 'safari17',
  loader: { '.svg': 'text', '.woff2': 'file' },
  assetNames: '[name]',
  chunkNames: 'p/[hash]',
  logLevel: 'warning',
  legalComments: 'none',
});
fs.copyFileSync(path.join(raiz, 'app.html'), path.join(dist, 'app.html'));
// Ícones de frameworks: a versão a cores mais simples do devicon.
const ic = path.join(raiz, 'node_modules/devicon/icons');
for (const n of 'angular astro bootstrap cakephp codeigniter django docker electron express fastapi fastify flask flutter go gradle ionic java jquery laravel livewire nestjs nextjs nodejs nuxt php python rails react reactnative ruby rust solidjs spring streamlit svelte symfony tailwindcss typescript vitejs vuejs yii'.split(
  ' ',
)) {
  for (const v of ['original', 'plain', 'original-wordmark', 'plain-wordmark']) {
    const f = path.join(ic, n, `${n}-${v}.svg`);
    if (fs.existsSync(f)) {
      fs.copyFileSync(f, path.join(dist, 'fw', n + '.svg'));
      break;
    }
  }
}
