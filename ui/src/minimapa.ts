// Minimapa: desenha só as linhas que cabem no ecrã, por isso o custo não depende do tamanho do ficheiro.
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { EditorState, Extension } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { forEachDiagnostic } from '@codemirror/lint';
import { highlightTree } from '@lezer/highlight';
import { h } from './util';
import { atual, realceCor } from './tema';

const LARG = 84,
  LH = 3,
  CW = 1.15;
export function minimapa(git: (s: EditorState) => { de: number; c: string }[]): Extension {
  return ViewPlugin.fromClass(
    class {
      cv = h('canvas') as HTMLCanvasElement;
      vis = h('i') as HTMLElement;
      dom = h('div.mmapa', { 'aria-hidden': 'true' }, this.cv, this.vis) as HTMLElement;
      q = 0;
      off = 0;
      passo = 1;
      ro: ResizeObserver;
      pede = () => {
        if (!this.q)
          this.q = requestAnimationFrame(() => {
            this.q = 0;
            this.desenha();
          });
      };
      constructor(public v: EditorView) {
        v.dom.append(this.dom);
        v.scrollDOM.addEventListener('scroll', this.pede, { passive: true });
        this.ro = new ResizeObserver(this.pede);
        this.ro.observe(v.dom);
        this.dom.addEventListener('pointerdown', this.baixo);
        this.dom.addEventListener(
          'wheel',
          e => {
            v.scrollDOM.scrollTop += e.deltaY;
            e.preventDefault();
          },
          { passive: false },
        );
        this.pede();
      }
      update(u: ViewUpdate) {
        if (
          u.docChanged ||
          u.geometryChanged ||
          u.viewportChanged ||
          u.transactions.length ||
          syntaxTree(u.startState) !== syntaxTree(u.state)
        )
          this.pede();
      }
      destroy() {
        cancelAnimationFrame(this.q);
        this.ro.disconnect();
        this.v.scrollDOM.removeEventListener('scroll', this.pede);
        this.v.dom.classList.remove('com-mmapa');
        this.dom.remove();
      }
      baixo = (e: PointerEvent) => {
        if (e.button) return;
        e.preventDefault();
        const s = this.v.scrollDOM;
        if (e.target !== this.vis) {
          const l = Math.floor((e.clientY - this.dom.getBoundingClientRect().top + this.off) / LH) + 1,
            d = this.v.state.doc;
          const b = this.v.lineBlockAt(d.line(Math.max(1, Math.min(l, d.lines))).from);
          s.scrollTop = b.top - s.clientHeight / 2;
        }
        const y0 = e.clientY,
          t0 = s.scrollTop,
          m = (x: PointerEvent) => {
            s.scrollTop = t0 + (x.clientY - y0) * this.passo;
          },
          f = () => {
            removeEventListener('pointermove', m);
            removeEventListener('pointerup', f);
            this.dom.classList.remove('on');
          };
        this.dom.classList.add('on');
        addEventListener('pointermove', m);
        addEventListener('pointerup', f);
      };
      desenha() {
        const { v, cv } = this,
          s = v.scrollDOM,
          st = v.state,
          d = st.doc,
          cabe = v.dom.clientWidth > 520;
        v.dom.classList.toggle('com-mmapa', cabe);
        this.dom.hidden = !cabe;
        const H = s.clientHeight;
        if (!cabe || !H) return;
        this.dom.style.top = s.offsetTop + 'px';
        this.dom.style.height = H + 'px';
        const base = v.documentTop - s.getBoundingClientRect().top + s.scrollTop,
          linha = (y: number) => {
            const b = v.lineBlockAtHeight(Math.max(0, y - base));
            return d.lineAt(b.from).number - 1 + Math.min(1, Math.max(0, (y - base - b.top) / (b.height || 1)));
          };
        const a = linha(s.scrollTop),
          z = linha(s.scrollTop + H),
          max = Math.max(1, s.scrollHeight - H),
          total = d.lines * LH + 20,
          off = (this.off = total <= H ? 0 : Math.min(1, s.scrollTop / max) * (total - H));
        const alt = Math.max(18, (z - a) * LH),
          y = a * LH - off,
          dpr = devicePixelRatio || 1;
        this.vis.style.transform = `translateY(${Math.min(y, H - alt)}px)`;
        this.vis.style.height = alt + 'px';
        this.passo = max / Math.max(1, Math.min(total, H) - alt);
        if (cv.width !== LARG * dpr || cv.height !== Math.round(H * dpr)) {
          cv.width = LARG * dpr;
          cv.height = Math.round(H * dpr);
          cv.style.width = LARG + 'px';
          cv.style.height = H + 'px';
        }
        const c = cv.getContext('2d')!;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, LARG, H);
        const l0 = Math.floor(off / LH) + 1,
          l1 = Math.min(d.lines, l0 + Math.ceil(H / LH)),
          de = d.line(l0).from,
          ate = d.line(l1).to,
          fg = atual.v.fg,
          tab = st.tabSize;
        c.globalAlpha = 0.62;
        let n = l0,
          ln = d.line(n),
          col = 0,
          p = de,
          maxc = LARG / CW - 6;
        const pinta = (to: number, cor: string) => {
          // avança p até "to", desenhando os troços sem espaços
          c.fillStyle = cor;
          while (p < to) {
            if (p >= ln.to) {
              if (n >= l1) {
                p = to;
                return;
              }
              ln = d.line(++n);
              p = ln.from;
              col = 0;
              if (p >= to) return;
              continue;
            }
            if (col > maxc) {
              p = Math.min(to, ln.to);
              if (p >= to) return;
              continue;
            }
            const f = Math.min(to, ln.to),
              t = ln.text;
            let i = p - ln.from;
            const fi = f - ln.from;
            while (i < fi && col <= maxc) {
              const x = t.charCodeAt(i);
              if (x === 9) {
                col += tab - (col % tab);
                i++;
              } else if (x <= 32) {
                col++;
                i++;
              } /* também os caracteres de controlo: sem avançar aqui, o ciclo não acabava */ else {
                const c0 = col;
                while (i < fi && t.charCodeAt(i) > 32) {
                  i++;
                  col++;
                }
                c.fillRect(6 + c0 * CW, (n - 1) * LH - off, Math.min(col - c0, maxc - c0) * CW, 2);
              }
            }
            p = i >= fi ? f : p;
            if (i < fi) col = maxc + 1;
          }
        };
        if (ate - de < 120000)
          highlightTree(
            syntaxTree(st),
            realceCor,
            (f, t, k) => {
              if (f > p) pinta(f, fg);
              if (t > p) pinta(t, k.slice(k.lastIndexOf(' ') + 1));
            },
            de,
            ate,
          );
        pinta(ate, fg);
        c.globalAlpha = 1;
        const barra = (pos: number, cor: string, x: number, w: number) => {
          const k = d.lineAt(Math.min(pos, d.length)).number;
          if (k >= l0 && k <= l1) {
            c.fillStyle = cor;
            c.fillRect(x, (k - 1) * LH - off, w, LH);
          }
        };
        for (const g of git(st)) barra(g.de, atual.v[g.c === 'mais' ? 'verde' : g.c === 'menos' ? 'verm' : 'azul'], 0, 2.5);
        forEachDiagnostic(st, (x, f) => {
          if (x.severity === 'error' || x.severity === 'warning') barra(f, atual.v[x.severity === 'error' ? 'verm' : 'amar'], LARG - 5, 5);
        });
        const cur = d.lineAt(st.selection.main.head).number;
        if (cur >= l0 && cur <= l1) {
          c.fillStyle = fg;
          c.globalAlpha = 0.5;
          c.fillRect(LARG - 12, (cur - 1) * LH - off, 12, 1);
          c.globalAlpha = 1;
        }
      }
    },
  );
}
