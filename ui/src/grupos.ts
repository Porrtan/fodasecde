import { h, aviso, btIcone, icone, menu, app, espera } from './util';
import { iconeFicheiro } from './tema';

export interface Aba {
  id: string;
  titulo: string;
  dica?: string;
  icone?: string;
  ficheiro?: string;
  el: HTMLElement;
  suja?: boolean;
  foco?: () => void;
  fechar?: () => void;
  mostrar?: () => void;
  esconder?: () => void;
  guardar?: () => Promise<boolean>;
  previa?: boolean;
}
export class Grupo {
  abas: Aba[] = [];
  ativa: Aba | null = null;
  hist: Aba[] = [];
  barra = h('div.abas', { role: 'tablist' });
  corpo = h('div.corpo-aba');
  acoes = h('div.abas-acoes');
  el = h('section.grupo', h('div.topo-abas', this.barra, this.acoes), this.corpo);
  /** Já houve um clique ou uma tecla aqui desde que se começou a repor os separadores (ver colocar, no editor). */
  mexido = false;
  constructor() {
    this.el.addEventListener('focusin', () => {
      grupos.atual = this;
    });
    this.el.addEventListener('pointerdown', () => {
      grupos.atual = this;
      this.mexido = true;
    });
    this.el.addEventListener(
      'keydown',
      () => {
        this.mexido = true;
      },
      true,
    );
    this.barra.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        if (!e.deltaX) this.barra.scrollLeft += e.deltaY;
      },
      { passive: true },
    );
  }
  juntar(a: Aba, focar = true, atras = false) {
    const i = this.ativa ? this.abas.indexOf(this.ativa) + 1 : this.abas.length;
    this.abas.splice(i, 0, a);
    a.el.classList.add('vista');
    a.el.hidden = true;
    this.corpo.append(a.el);
    if (atras) {
      this.abas.push(...this.abas.splice(i, 1));
      this.hist.push(a);
      this.desenhar();
      grupos.mudou();
    } else this.ativar(a, focar);
  }
  ativar(a: Aba, focar = true) {
    if (this.ativa !== a) {
      if (this.ativa) {
        this.ativa.el.hidden = true;
        this.ativa.esconder?.();
      }
      this.ativa = a;
      a.el.hidden = false;
      a.mostrar?.();
    }
    this.hist = [a, ...this.hist.filter(x => x !== a)];
    grupos.atual = this;
    this.desenhar();
    if (focar) a.foco?.();
    grupos.mudou();
  }
  desenhar() {
    this.barra.replaceChildren(
      ...this.abas.map(a => {
        const e = h(
          'div.aba' + (a === this.ativa ? '.on' : '') + (a.suja ? '.suja' : '') + (a.previa ? '.provisoria' : ''),
          {
            role: 'tab',
            tabindex: 0,
            'aria-selected': String(a === this.ativa),
            title: a.dica || a.titulo,
            draggable: 'true',
            onpointerdown: (ev: PointerEvent) => {
              if (ev.button === 0) this.ativar(a);
            },
            onauxclick: (ev: MouseEvent) => {
              if (ev.button === 1) this.fechar(a);
            },
            ondblclick: () => {
              a.previa = false;
              this.desenhar();
            },
            onkeydown: (ev: KeyboardEvent) => {
              if (ev.key === 'Enter') this.ativar(a);
            },
            ondragstart: (ev: DragEvent) => {
              arrasta = { a, g: this };
              ev.dataTransfer!.effectAllowed = 'move';
              ev.dataTransfer!.setData('text/plain', a.titulo);
            },
            ondragover: (ev: DragEvent) => {
              if (arrasta) ev.preventDefault();
            },
            ondrop: (ev: DragEvent) => {
              ev.preventDefault();
              if (arrasta) mover(arrasta.a, arrasta.g, this, this.abas.indexOf(a));
              arrasta = null;
            },
            oncontextmenu: (ev: MouseEvent) =>
              menu(ev, [
                { t: 'Fechar', k: 'Ctrl+W', f: () => this.fechar(a) },
                { t: 'Fechar as outras', off: this.abas.length < 2, f: () => this.fecharVarias(this.abas.filter(x => x !== a)) },
                { t: 'Fechar todas', f: () => this.fecharVarias([...this.abas]) },
                '-',
                { t: 'Mover para o lado', i: 'columns-2', f: () => grupos.paraOLado(a, this) },
                ...(a.ficheiro
                  ? [
                      { t: 'Copiar caminho', i: 'copy', f: () => copiar(a.ficheiro!) },
                      { t: 'Copiar caminho relativo', f: () => copiar(app.rel(a.ficheiro!)) },
                    ]
                  : []),
              ]),
          },
          (a.ficheiro && iconeFicheiro(a.titulo, false)) || icone(a.icone || 'file', 14),
          h('span.nome', a.titulo),
          h(
            'button.fx',
            {
              title: 'Fechar',
              'aria-label': 'Fechar ' + a.titulo,
              tabindex: -1,
              onpointerdown: (ev: Event) => ev.stopPropagation(),
              onclick: () => this.fechar(a),
            },
            h('i.bola'),
            icone('x', 14),
          ),
        );
        if (a === this.ativa) queueMicrotask(() => e.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
        return e;
      }),
    );
  }
  /** Pergunta o que fazer ao que está por guardar, sem fechar nada. */
  async podeFechar(a: Aba): Promise<boolean> {
    if (!a.suja) return true;
    this.ativar(a);
    const r = await perguntaGuardar(a.titulo);
    return r !== null && (r !== 'guardar' || !!(await a.guardar?.()));
  }
  async fechar(a: Aba, forcar = false): Promise<boolean> {
    if (!forcar && !(await this.podeFechar(a))) return false;
    if (!this.abas.includes(a)) return true; // outro pedido já o fechou enquanto se perguntava
    this.tirar(a);
    a.fechar?.();
    return true;
  }
  /** Ao mudar de grupo não se arruma a meio: o grupo de destino ainda está vazio e desaparecia com o separador. */
  tirar(a: Aba, arruma = true) {
    const i = this.abas.indexOf(a);
    if (i < 0) return;
    this.abas.splice(i, 1);
    this.hist = this.hist.filter(x => x !== a);
    a.el.remove();
    if (this.ativa === a) {
      a.esconder?.();
      this.ativa = null;
      const s = this.hist[0] || this.abas[Math.min(i, this.abas.length - 1)];
      if (s) this.ativar(s, false);
    }
    this.desenhar();
    if (arruma) grupos.arrumar();
  }
  async fecharVarias(l: Aba[]) {
    for (const a of l) if (!(await this.fechar(a))) return false;
    return true;
  }
}
let arrasta: { a: Aba; g: Grupo } | null = null;
export const copiar = (t: string) =>
  navigator.clipboard.writeText(t).catch(() => {
    const x = h('textarea', { value: t });
    document.body.append(x);
    x.select();
    document.execCommand('copy');
    x.remove();
  });
import { dialogo } from './util';
const perguntaGuardar = (n: string) =>
  dialogo<string>(`Guardar as alterações em “${n}”?`, h('p', 'Se não guardar, as alterações perdem-se.'), [
    ['Não guardar', () => 'deitar'],
    ['Guardar', () => 'guardar', 'primario'],
  ]);
function mover(a: Aba, de: Grupo, para: Grupo, i = para.abas.length) {
  if (de === para) {
    de.abas.splice(de.abas.indexOf(a), 1);
    de.abas.splice(i, 0, a);
    de.desenhar();
    return grupos.mudou();
  }
  de.tirar(a, false);
  para.juntar(a);
  para.abas.splice(para.abas.indexOf(a), 1);
  para.abas.splice(i, 0, a);
  para.desenhar();
  grupos.arrumar();
}
/** Divisória arrastável; devolve a posição em píxeis. */
export function divisoria(dir: 'h' | 'v', mexe: (d: number, ini: number) => void, ini: () => number, fim?: () => void) {
  const d = h('div.div.' + dir, {
    onpointerdown: (e: PointerEvent) => {
      e.preventDefault();
      d.setPointerCapture(e.pointerId);
      const p0 = dir === 'v' ? e.clientX : e.clientY,
        i0 = ini();
      document.body.classList.add('arrastar'); // os iframes não podem engolir o ponteiro
      const m = (x: PointerEvent) => mexe((dir === 'v' ? x.clientX : x.clientY) - p0, i0);
      const f = () => {
        d.removeEventListener('pointermove', m);
        document.body.classList.remove('arrastar');
        fim?.();
      };
      d.addEventListener('pointermove', m);
      d.addEventListener('pointerup', f, { once: true });
      d.addEventListener('pointercancel', f, { once: true });
    },
  });
  return d;
}
export const grupos = {
  el: h('div.grupos'),
  lista: [] as Grupo[],
  atual: null as any as Grupo,
  inicio: null as HTMLElement | null,
  aoMudar: [] as (() => void)[],
  iniciar() {
    const g = new Grupo();
    this.lista = [g];
    this.atual = g;
    this.el.replaceChildren(g.el);
    this.enfeitar();
    this.el.addEventListener('dragover', (e: DragEvent) => {
      if (arrasta) e.preventDefault();
    });
    this.el.addEventListener('drop', (e: DragEvent) => {
      if (!arrasta) return;
      e.preventDefault();
      const g = this.lista.find(x => x.el.contains(e.target as Node));
      if (g && g !== arrasta.g) mover(arrasta.a, arrasta.g, g);
      arrasta = null;
    });
  },
  mudou() {
    const v = !this.todas().length;
    this.el.classList.toggle('sem-abas', v);
    if (v && this.inicio) {
      if (!this.inicio.isConnected) this.lista[0].corpo.replaceChildren(this.inicio);
    } else this.inicio?.remove();
    this.enfeitar();
    this.aoMudar.forEach(f => f());
  },
  todas(): Aba[] {
    return this.lista.flatMap(g => g.abas);
  },
  achar(id: string) {
    for (const g of this.lista) {
      const a = g.abas.find(x => x.id === id);
      if (a) return { g, a };
    }
    return null;
  },
  abrir(id: string, criar: () => Aba, aoLado = false) {
    const x = this.achar(id);
    if (x) {
      x.g.ativar(x.a);
      return x.a;
    }
    const a = criar();
    (aoLado ? this.segundo() : this.atual).juntar(a);
    return a;
  },
  segundo() {
    if (this.lista.length < 2) {
      const g = new Grupo(),
        [p] = this.lista;
      this.lista.push(g);
      this.el.append(
        divisoria(
          'v',
          (d, i) => {
            const w = this.el.clientWidth;
            p.el.style.flex = `0 0 ${Math.max(200, Math.min(w - 200, i + d))}px`;
          },
          () => p.el.offsetWidth,
        ),
        g.el,
      );
      this.enfeitar();
    }
    return this.lista[1];
  },
  paraOLado(a: Aba, g: Grupo) {
    if (this.lista.length < 2 && g.abas.length < 2) return void aviso('Abra outro ficheiro para os ver lado a lado.');
    const o = g === this.lista[1] ? this.lista[0] : this.segundo();
    mover(a, g, o);
  },
  arrumar() {
    if (this.lista.length === 2 && this.lista.some(g => !g.abas.length)) {
      const fica = this.lista.find(g => g.abas.length) || this.lista[0];
      this.lista = [fica];
      fica.el.style.flex = '';
      this.el.replaceChildren(fica.el);
      this.atual = fica;
      this.enfeitar();
    }
    this.mudou();
  },
  /** Botões que dependem do separador ativo (por exemplo, ler um Markdown). */
  extra: null as null | ((a: Aba | null) => HTMLElement[]),
  enfeitar() {
    for (const g of this.lista)
      g.acoes.replaceChildren(
        ...(this.extra?.(g.ativa) || []),
        btIcone('columns-2', 'Mover para o lado', () => g.ativa && this.paraOLado(g.ativa, g)),
      );
  },
};
export const gravaLarg = espera(400, (k: string, v: number) => {
  app.guarda(k, v);
});
