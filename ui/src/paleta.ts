import { api, app, base, h, icone, qs, junto, legivel, deSistema } from './util';
import { iconeFicheiro } from './tema';
import { abrir } from './editor';

export interface Op {
  t: string;
  s?: string;
  k?: string;
  i?: string;
  f: () => void;
  fich?: string;
}
/** Pontuação difusa: letras por ordem, com bónus em inícios de palavra e no nome do ficheiro. */
export function pontua(q: string, t: string) {
  if (!q) return 1;
  const a = q.toLowerCase(),
    b = t.toLowerCase(),
    ini = b.lastIndexOf('/') + 1,
    dir = b.indexOf(a, ini);
  if (dir >= 0) return 1000 - (dir - ini) * 2 - (b.length - ini);
  const qq = b.indexOf(a);
  if (qq >= 0) return 600 - b.length;
  let i = 0,
    p = 0,
    ult = -2;
  for (let j = 0; j < b.length && i < a.length; j++)
    if (b[j] === a[i]) {
      p += j === ult + 1 ? 6 : /[\/._\s-]/.test(b[j - 1] || '/') ? 8 : 1;
      ult = j;
      i++;
    }
  return i === a.length ? p - b.length * 0.05 : -1;
}
export function escolher(dica: string, ops: Op[] | ((q: string) => Promise<Op[]> | Op[]), aoVer?: (o: Op) => void, aoSair?: () => void) {
  document.querySelector('.paleta')?.remove();
  const foco = document.activeElement as HTMLElement;
  let l: Op[] = [],
    i = 0,
    feito = false,
    rato: number[] | null = null;
  const inp = h('input', { placeholder: dica, 'aria-label': dica, spellcheck: 'false' }),
    lst = h('div.ops', { role: 'listbox' }),
    d: HTMLDialogElement = h('dialog.paleta', h('label', icone('search', 15), inp), lst);
  const sai = (o?: Op) => {
    if (feito) return;
    feito = true;
    d.remove();
    if (o) o.f();
    else {
      aoSair?.();
      foco?.focus?.();
    }
  };
  const pinta = () => {
    lst.replaceChildren(
      ...(l.length
        ? l.map((o, k) =>
            h(
              'button' + (k === i ? '.on' : ''),
              {
                role: 'option',
                onclick: () => sai(o),
                onpointermove: (e: PointerEvent) => {
                  const m = rato;
                  rato = [e.screenX, e.screenY];
                  if (m && (m[0] !== rato[0] || m[1] !== rato[1]) && k !== i) {
                    i = k;
                    marca(false);
                  }
                },
              },
              o.fich ? iconeFicheiro(o.fich, false) || icone('file', 15) : o.i ? icone(o.i, 15) : null,
              h('span.t', o.t),
              h('span.s', o.s || ''),
              o.k ? h('kbd', o.k) : null,
            ),
          )
        : [h('p.mudo.pad', 'Sem resultados')]),
    );
  };
  const marca = (rola = true) => {
    lst.querySelector('.on')?.classList.remove('on');
    const e = lst.children[i];
    e?.classList.add('on');
    if (rola) e?.scrollIntoView({ block: 'nearest' });
    if (l[i]) aoVer?.(l[i]);
  };
  let n = 0;
  const filtra = async () => {
    const q = inp.value.trim(),
      m = ++n;
    const r =
      typeof ops === 'function'
        ? await ops(q)
        : ops
            .map(o => [pontua(q, o.t), o] as const)
            .filter(x => x[0] >= 0)
            .sort((a, b) => (q ? b[0] - a[0] : 0))
            .map(x => x[1])
            .slice(0, 200);
    if (m !== n) return;
    l = r;
    i = 0;
    pinta();
    if (q) marca();
  };
  inp.addEventListener('input', filtra);
  d.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') i = Math.min(i + 1, l.length - 1);
    else if (e.key === 'ArrowUp') i = Math.max(i - 1, 0);
    else if (e.key === 'Enter') {
      e.preventDefault();
      return sai(l[i]);
    } else return;
    e.preventDefault();
    marca();
  });
  d.addEventListener('cancel', () => sai());
  d.addEventListener('pointerdown', e => {
    if (e.target === d) sai();
  });
  document.body.append(d);
  d.showModal();
  inp.focus();
  filtra();
}
export async function ficheiros() {
  if (!app.projeto) return;
  const ind: Promise<string[]> = api('/api/fs/indice' + qs({ c: app.projeto }));
  escolher('Abrir ficheiro (acrescente :linha para saltar)', async q => {
    const l = await ind,
      [n, ln] = q.split(':');
    return l
      .map(f => [pontua(n, f), f] as const)
      .filter(x => x[0] >= 0)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 60)
      .map(([, f]) => ({
        t: base(f),
        s: f.slice(0, -base(f).length - 1),
        fich: base(f),
        f: () => {
          abrir(junto(app.projeto, f), { linha: +ln || undefined });
        },
      }));
  });
}
/** Escolher uma pasta do disco. */
export function pasta(
  titulo: string,
  f: (c: string) => void,
  ini = app.projeto ? app.projeto.slice(0, app.projeto.lastIndexOf('/')) : app.casa,
) {
  let d = ini || '/';
  const nav = () =>
    escolher(`${titulo}: ${legivel(d)}`, async q => {
      q = deSistema(q);
      if (q.startsWith('/') || q.startsWith('~')) {
        const p = q.replace(/^~/, app.casa);
        const pai = p.slice(0, p.lastIndexOf('/')) || '/';
        const r = await api('/api/fs/listar' + qs({ c: pai })).catch(() => []);
        return r
          .filter((e: any) => e.pasta && e.nome.startsWith(p.slice(p.lastIndexOf('/') + 1)))
          .slice(0, 80)
          .map((e: any) => ({
            t: legivel(junto(pai, e.nome)),
            i: 'folder',
            f: () => {
              d = junto(pai, e.nome);
              nav();
            },
          }));
      }
      const r = (await api('/api/fs/listar' + qs({ c: d })).catch(() => [])).filter(
        (e: any) => e.pasta && (q.startsWith('.') || !e.nome.startsWith('.')) && e.nome.toLowerCase().includes(q.toLowerCase()),
      );
      return [
        ...(q
          ? []
          : [
              { t: `Abrir “${base(d) || '/'}”`, i: 'check', s: 'esta pasta', f: () => f(d) },
              {
                t: '..',
                i: 'arrow-up',
                s: 'pasta acima',
                f: () => {
                  d = d.slice(0, d.lastIndexOf('/')) || '/';
                  nav();
                },
              },
            ]),
        ...r.map((e: any) => ({
          t: e.nome,
          i: 'folder',
          f: () => {
            d = junto(d, e.nome);
            nav();
          },
        })),
      ];
    });
  nav();
}
