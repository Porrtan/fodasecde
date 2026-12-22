// Pokémon e gato, com as imagens das extensões do utilizador.
import { app, h, ouvir, urlExt } from './util';
import { extensoes } from './tema';
const PK = 'jakobhoeg.vscode-pokemon/media/',
  GATO = 'nicosmartworking.cat-clapping/media/';
export const faixa = h('div.animais', { 'aria-hidden': 'true', hidden: true });
const ONDE: Record<string, string> = { greninja: 'gen5/greninja', mew: 'gen1/mew', mewtwo: 'gen1/mewtwo' };
let bichos: { el: HTMLImageElement; x: number; d: number; n: string; anda: boolean; ate: number }[] = [],
  rel: any;
const imagem = (b: (typeof bichos)[0]) => {
  const u = urlExt(PK + `${ONDE[b.n]}/default_${b.anda ? 'walk' : 'idle'}_8fps.gif`);
  if (b.el.getAttribute('src') !== u) b.el.src = u;
  b.el.style.scale = `${b.d} 1`;
};
export function iniciar() {
  clearInterval(rel);
  bichos = [];
  faixa.replaceChildren();
  const tem = extensoes.some(e => e.id === 'jakobhoeg.vscode-pokemon');
  faixa.hidden = !tem || app.def.animais === false;
  if (faixa.hidden) return;
  bichos = Object.keys(ONDE).map((n, i) => {
    const el = h('img', {
      alt: '',
      draggable: 'false',
      onclick: () => {
        el.animate([{ translate: '0 0' }, { translate: '0 -14px' }, { translate: '0 0' }], { duration: 320, easing: 'ease-out' });
      },
      onerror: () => {
        el.remove();
      },
    });
    faixa.append(el);
    return { el, x: 20 + i * 70, d: 1, n, anda: false, ate: 0 };
  });
  bichos.forEach(imagem);
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Um passo por segundo; a transição CSS trata do resto, por isso quase não gasta processador.
  rel = setInterval(() => {
    if (calmo || !document.hasFocus() || !faixa.offsetParent) return;
    const L = faixa.clientWidth - 44,
      t = Date.now();
    for (const b of bichos) {
      if (t > b.ate) {
        b.anda = Math.random() < 0.5;
        b.ate = t + 3000 + Math.random() * 6000;
        if (b.anda && Math.random() < 0.5) b.d *= -1;
        imagem(b);
      }
      if (b.anda) {
        if (b.x > L - 16) b.d = -1;
        if (b.x < 16) b.d = 1;
        b.x = Math.max(0, Math.min(L, b.x + b.d * 14));
        imagem(b);
        b.el.style.transform = `translateX(${b.x}px)`;
      }
    }
  }, 1000);
  bichos.forEach(b => {
    b.el.style.transform = `translateX(${b.x}px)`;
  });
}
let festa = false;
ouvir('comando', (c: number) => {
  if (c !== 0 || festa || app.def.gato === false || !extensoes.some(e => e.id === 'nicosmartworking.cat-clapping')) return;
  festa = true;
  const g = h('img.gato', { src: urlExt(GATO + 'cat-clapping.gif'), alt: '' }),
    a = app.def.gatoSom === false ? null : new Audio(urlExt(GATO + 'cat-clapping.mp3'));
  if (a) {
    a.volume = 0.4;
    a.play().catch(() => {});
  }
  document.body.append(g);
  setTimeout(() => {
    g.remove();
    a?.pause();
    festa = false;
  }, 3500);
});
