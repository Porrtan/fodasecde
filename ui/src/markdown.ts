// Leitura de ficheiros Markdown já formatados, ao lado do texto.
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api, app, aviso, base, btIcone, espera, h, icone, junto, ouvir, pasta, qs, tenta, urlFicheiro } from './util';
import { abrir, editores } from './editor';
import { copiar, grupos } from './grupos';

const LIMPO = {
  FORBID_TAGS: ['style', 'form', 'input', 'iframe', 'svg', 'math', 'video', 'audio', 'picture', 'source', 'track'],
  FORBID_ATTR: ['style', 'srcset', 'background', 'poster'],
};
const deFora = (s: string) => {
  try {
    const u = new URL(s, location.href);
    return /^https?:$/.test(u.protocol) && u.host !== location.host ? u.href : '';
  } catch {
    return '';
  }
};
/** Uma imagem de outro sítio diz a quem lá está que o texto foi aberto, e pode levar dados no endereço: só se vê no navegador, e a pedido. */
function imagemDeFora(i: HTMLImageElement, u: string) {
  const abre = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    api('/api/abrir', { URL: u }).catch(() => {});
  };
  return h(
    'button.img-fora',
    { type: 'button', title: 'Abrir no navegador: ' + u, onclick: abre },
    icone('image', 13),
    i.alt || new URL(u).host,
  );
}
export const paraHtml = (t: string): HTMLElement => {
  // O DOMParser não descarrega nada: as imagens de fora saem antes de o texto chegar à página.
  const d = new DOMParser().parseFromString(DOMPurify.sanitize(marked.parse(t, { async: false, gfm: true }) as string, LIMPO), 'text/html');
  d.querySelectorAll('img').forEach(i => {
    const u = deFora(i.getAttribute('src') || '');
    if (u) i.replaceWith(imagemDeFora(i, u));
  });
  const e = h('div.md');
  e.append(...d.body.childNodes);
  e.querySelectorAll('pre').forEach((p: HTMLElement) =>
    p.append(
      btIcone(
        'copy',
        'Copiar',
        () => {
          copiar(p.querySelector('code')?.textContent || '');
          aviso('Copiado.');
        },
        13,
      ),
    ),
  );
  return e;
};
export const eMarkdown = (c?: string) => !!c && /\.(md|markdown|mdown)$/i.test(c);
const fica = (de: string, r: string) => {
  const l: string[] = [];
  for (const x of junto(r.startsWith('/') ? app.projeto : pasta(de), r).split('/'))
    if (x === '..') l.pop();
    else if (x && x !== '.') l.push(x);
  return '/' + l.join('/');
};
const ancora = (t: string) =>
  t
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');

export async function verMarkdown(c: string, aoLado = true) {
  const id = 'md:' + c,
    ja = grupos.achar(id);
  if (ja) {
    ja.g.ativar(ja.a);
    return;
  }
  const folha = h('div.md-folha', { tabindex: 0 });
  let vivo = true;
  const surdos: (() => void)[] = [];
  const texto = async () => {
    const a = editores().find(x => x.caminho === c);
    return a ? a.view.state.doc.toString() : (await api('/api/fs/ler' + qs({ c }))).texto || '';
  };
  const pinta = async () => {
    const t = await texto().catch(() => null);
    if (t == null || !vivo) return;
    const y = folha.scrollTop,
      e = paraHtml(t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''));
    e.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(x => {
      (x as HTMLElement).dataset.a = ancora(x.textContent || '');
    });
    e.querySelectorAll('img').forEach(i => {
      const s = i.getAttribute('src') || '';
      if (s && !/^(https?:|data:)/i.test(s)) i.src = urlFicheiro(fica(c, decodeURI(s.replace(/[?#].*/, ''))));
    });
    folha.replaceChildren(e);
    folha.scrollTop = y;
  };
  folha.addEventListener('click', (ev: MouseEvent) => {
    const a = (ev.target as Element).closest('a');
    if (!a) return;
    ev.preventDefault();
    const u = a.getAttribute('href') || '';
    if (u.startsWith('#'))
      [...folha.querySelectorAll('[data-a]')]
        .find(x => (x as HTMLElement).dataset.a === ancora(decodeURIComponent(u.slice(1))))
        ?.scrollIntoView();
    else if (/^(https?|mailto):/i.test(u)) api('/api/abrir', { URL: u }).catch(() => {});
    else if (!/^[a-z]+:/i.test(u)) {
      const f = fica(c, decodeURI(u.replace(/[?#].*/, '')));
      eMarkdown(f) ? verMarkdown(f, false) : abrir(f);
    }
  });
  await tenta(pinta);
  grupos.abrir(
    id,
    () => ({
      id,
      titulo: base(c) + ' (leitura)',
      dica: c,
      icone: 'book-open',
      el: folha,
      foco: () => folha.focus(),
      fechar: () => {
        vivo = false;
        surdos.forEach(f => f());
      },
    }),
    aoLado,
  );
  const depois = espera(200, pinta);
  surdos.push(
    ouvir('cursor', a => {
      if (vivo && a?.caminho === c && a.view.state.doc !== ultimo) {
        ultimo = a.view.state.doc;
        depois();
      }
    }),
    ouvir('disco', (l: string[]) => {
      if (vivo && l.includes(c)) depois();
    }),
  );
  if (!vivo) surdos.forEach(f => f());
  let ultimo: any = null;
}
