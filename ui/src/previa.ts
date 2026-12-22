import { api, app, aviso, btIcone, h, icone, menuDe, ouvir, tenta, vazio } from './util';
import { grupos } from './grupos';

interface Porta {
  porta: number;
  url: string;
  titulo: string;
  processo: string;
  docker: boolean;
}
const APARELHOS: [string, number, number, string][] = [
  ['iPhone 16', 393, 852, 'ios'],
  ['iPhone 16 Pro Max', 440, 956, 'ios'],
  ['iPhone SE', 375, 667, 'ios'],
  ['Pixel 9', 412, 915, 'android'],
  ['Galaxy S24', 360, 780, 'android'],
  ['Galaxy A15', 384, 832, 'android'],
  ['iPad Air', 820, 1180, 'ios'],
  ['iPad Mini', 744, 1133, 'ios'],
];
const interno = (p: Porta) =>
  (!p.docker && !p.titulo && /^(code|claude|Discord|WebKit|fodasecode|steam|spotify|jetbrains)/i.test(p.processo)) ||
  /^(code|claude)$/.test(p.processo);
const SB = 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads';

export function abrirWeb(url = '') {
  previa('web', url);
}
export function abrirMovel(url = '') {
  previa('movel', url);
}
const vivas = new Map<string, (u: string) => void>();
function previa(tipo: 'web' | 'movel', url: string) {
  if (grupos.achar(tipo)) {
    grupos.abrir(tipo, null as any);
    if (url) vivas.get(tipo)!(url);
    return;
  }
  const movel = tipo === 'movel';
  grupos.abrir(
    tipo,
    () => {
      let atual = '',
        erros = 0,
        quadros: { q: HTMLIFrameElement }[] = [],
        deitado = false,
        sel: string[] = app.def.aparelhos || ['iPhone 16'];
      const linhas: { n: string; t: string }[] = [];
      const end = h('input.campo.endereco', {
        placeholder: 'localhost:3000',
        spellcheck: 'false',
        'aria-label': 'Endereço',
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter') ir(end.value);
        },
      });
      const faixa = h('div.pv-aviso', { hidden: true, role: 'status' }),
        palco = h('div.palco' + (movel ? '.movel' : '')),
        cons = h('div.consola', { hidden: true }),
        btCons = h(
          'button.bi.cons',
          {
            title: 'Consola da página',
            'aria-label': 'Consola da página',
            onclick: () => {
              cons.hidden = !cons.hidden;
              verCons();
            },
          },
          icone('terminal', 15),
          h('span'),
        );
      const auto = h(
        'button.bi' + (app.def.autoRecarga === false ? '' : '.on'),
        {
          title: 'Recarregar ao guardar ficheiros',
          'aria-label': 'Recarregar ao guardar',
          'aria-pressed': String(app.def.autoRecarga !== false),
          onclick: () => {
            const v = app.def.autoRecarga === false;
            app.guarda('autoRecarga', v);
            auto.classList.toggle('on', v);
            auto.setAttribute('aria-pressed', String(v));
          },
        },
        icone('save', 15),
      );
      const cmd = (c: string) => quadros.forEach(({ q }) => q.contentWindow?.postMessage({ fodasecodeCmd: c }, '*'));
      const recarrega = () => {
        linhas.length = 0;
        erros = 0;
        verCons();
        if (fora) monta();
        else cmd('recarregar');
      };
      const el = h(
        'div.previa',
        h(
          'div.barra',
          btIcone('arrow-left', 'Voltar', () => cmd('atras')),
          btIcone('arrow-right', 'Avançar', () => cmd('frente')),
          btIcone('rotate-cw', 'Recarregar', recarrega),
          end,
          btIcone('chevron-down', 'Sites ligados nesta máquina', e => escolher(e)),
          auto,
          btCons,
          movel
            ? [
                h('button.bt', { onclick: (e: MouseEvent) => aparelhos(e) }, icone('smartphone', 14), 'Aparelhos'),
                btIcone('rotate-ccw', 'Rodar', () => {
                  deitado = !deitado;
                  monta();
                }),
              ]
            : btIcone('smartphone', 'Ver em telemóvel', () => abrirMovel(atual)),
          btIcone('app-window', 'Abrir numa janela própria', () => {
            if (atual) janela();
          }),
          btIcone('external-link', 'Abrir no navegador do sistema', () => {
            if (atual) api('/api/abrir', { URL: atual });
          }),
        ),
        faixa,
        palco,
        cons,
      );
      const janela = () => tenta(() => api('/api/janela/site', { URL: atual }));
      let fora = false,
        espSaida: any;
      const semSaida = () => {
        clearTimeout(espSaida);
        fora = false;
        faixa.hidden = true;
      };
      /** O site foi para outro servidor. Se nenhuma página nossa responder entretanto, explica-se e oferece-se outra forma de o abrir. */
      const saiu = (u?: string) => {
        if (fora) return;
        clearTimeout(espSaida);
        espSaida = setTimeout(
          () => {
            fora = true;
            let s = '';
            try {
              s = u ? new URL(u).host : '';
            } catch {}
            faixa.replaceChildren(
              icone('lock', 15),
              h(
                'p',
                h('b', s ? `O site foi para ${s}. ` : 'O site foi para outro endereço. '),
                'Se for uma página de login, não abre aqui dentro. Numa janela própria funciona.',
              ),
              h('button.bt.mini.primario', { onclick: janela }, 'Abrir em janela própria'),
              btIcone(
                'x',
                'Fechar aviso',
                () => {
                  faixa.hidden = true;
                },
                14,
              ),
            );
            faixa.hidden = false;
          },
          u ? 1200 : 4000,
        );
      };
      async function sites(limpar = false): Promise<Porta[]> {
        return (await api('/api/portas' + (limpar ? '?limpar=1' : ''))).filter((p: Porta) => !interno(p));
      }
      async function escolher(e: MouseEvent) {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect(),
          l = await sites();
        (await import('./util')).menu(
          { clientX: r.left, clientY: r.bottom + 4 },
          l.length
            ? l.map(p => ({
                t: `${p.porta}  ${p.titulo || p.processo || 'site'}`,
                i: p.docker ? 'container' : 'globe',
                f: () => ir(p.url),
              }))
            : [{ t: 'Nenhum site ligado', off: true }],
        );
      }
      async function inicio(limpar = false) {
        semSaida();
        quadros = [];
        atual = '';
        end.value = '';
        const l = await sites(limpar).catch(() => [] as Porta[]);
        if (atual) return;
        palco.replaceChildren(
          h(
            'div.sites',
            h(
              'header',
              h('h2', movel ? 'Que projeto quer ver no telemóvel?' : 'Sites a correr nesta máquina'),
              btIcone('refresh-cw', 'Procurar de novo', () => inicio(true)),
            ),
            l.length
              ? l.map(p =>
                  h(
                    'button.site',
                    { onclick: () => ir(p.url) },
                    icone(p.docker ? 'container' : 'globe', 17),
                    h('div', h('b', p.titulo || p.processo || 'Sem título'), h('span.mudo', p.titulo ? p.processo : '')),
                    h('code', p.url.replace(/\/$/, '')),
                  ),
                )
              : vazio('globe', 'Nada a correr por agora', 'Inicie o servidor do projeto e volte a procurar.'),
          ),
        );
      }
      async function ir(u: string) {
        u = u.trim();
        if (!u) return inicio();
        if (/^\d+$/.test(u)) u = 'localhost:' + u;
        if (!/^https?:/.test(u)) u = 'http://' + u;
        try {
          new URL(u);
        } catch {
          return aviso('Endereço inválido.', 'erro');
        }
        atual = u;
        end.value = u;
        linhas.length = 0;
        erros = 0;
        verCons();
        await monta();
      }
      async function monta() {
        if (!atual) return;
        const alvo = atual;
        semSaida();
        try {
          if (!movel) {
            const r = await api('/api/proxy', { URL: alvo });
            const q = h('iframe', { src: r.url, sandbox: SB, title: 'Pré-visualização' });
            quadros = [{ q }];
            palco.replaceChildren(q);
            return;
          }
          const l = sel
            .map(
              n =>
                APARELHOS.find(a => a[0] === n) ||
                (/^\d+x\d+$/.test(n) ? ([n, +n.split('x')[0], +n.split('x')[1], 'android'] as any) : null),
            )
            .filter(Boolean) as typeof APARELHOS;
          const us = await Promise.all(l.map(a => api('/api/proxy', { URL: alvo, Movel: a[3] })));
          quadros = [];
          palco.replaceChildren(
            ...l.map(([n, w, a, so], i) => {
              const [W, A] = deitado ? [a, w] : [w, a],
                q = h('iframe', { src: us[i].url, sandbox: SB, title: n, width: W, height: A });
              quadros.push({ q });
              return h(
                'figure',
                { 'data-w': W, 'data-a': A },
                h('div.casca.' + so + (w > 700 ? '.tab' : ''), q),
                h('figcaption', n, h('span.mudo', ` ${W} × ${A}`)),
              );
            }),
          );
          escala();
        } catch (e: any) {
          quadros = [];
          palco.replaceChildren(
            h(
              'div.centro',
              vazio('globe', 'Não foi possível abrir', e.message, h('button.bt', { onclick: () => inicio() }, 'Ver sites ligados')),
            ),
          );
        }
      }
      function escala() {
        if (!movel) return;
        const fs = [...palco.querySelectorAll('figure')] as HTMLElement[];
        if (!fs.length) return;
        const H = palco.clientHeight - 84,
          W = palco.clientWidth - 40;
        if (H < 50) return;
        for (const f of fs) {
          const w = +f.dataset.w! + 24,
            a = +f.dataset.a! + 24,
            k = Math.min(1, Math.max(0.35, Math.min(H / a, W / w))),
            c = f.firstElementChild as HTMLElement;
          c.style.transform = `scale(${k})`;
          f.style.width = w * k + 'px';
          c.style.marginBottom = a * (k - 1) + 'px';
        }
      }
      const mede = new ResizeObserver(escala);
      mede.observe(palco);
      function aparelhos(e: MouseEvent) {
        const muda = (n: string) => {
          sel = sel.includes(n) ? sel.filter(x => x !== n) : [...sel, n];
          if (!sel.length) sel = [n];
          app.guarda('aparelhos', sel);
          monta();
        };
        menuDe(e, [
          ...APARELHOS.map(([n]) => ({ t: n, ativo: sel.includes(n), f: () => muda(n) })),
          ...sel.filter(n => /^\d+x/.test(n)).map(n => ({ t: n, ativo: true, f: () => muda(n) })),
          '-',
          {
            t: 'Outro tamanho…',
            i: 'plus',
            f: async () => {
              const v = await (await import('./util')).pergunta('Outro tamanho', 'Largura x altura, em píxeis', '390x844', 'Juntar');
              if (v && /^\d{3,4}x\d{3,4}$/.test(v)) muda(v);
              else if (v) aviso('Use o formato 390x844.', 'erro');
            },
          },
        ]);
      }
      const verCons = () => {
        (btCons.lastElementChild as HTMLElement).textContent = erros ? String(erros) : '';
        btCons.classList.toggle('tem', !!erros);
        if (!cons.hidden) {
          cons.replaceChildren(
            h(
              'header',
              h('b', 'Consola'),
              btIcone(
                'trash-2',
                'Limpar',
                () => {
                  linhas.length = 0;
                  erros = 0;
                  verCons();
                },
                14,
              ),
              btIcone(
                'x',
                'Fechar',
                () => {
                  cons.hidden = true;
                },
                14,
              ),
            ),
            h('div.lin', linhas.length ? linhas.map(l => h('pre.n-' + l.n, l.t)) : h('p.mudo.pad', 'Sem mensagens.')),
          );
          cons.lastElementChild!.scrollTop = 1e9;
        }
      };
      const msg = (e: MessageEvent) => {
        const i = quadros.findIndex(x => x.q.contentWindow === e.source);
        if (i < 0 || !e.data?.fodasecode) return;
        if (e.data.fodasecode === 'ola') semSaida();
        if (e.data.fodasecode === 'saiu') saiu(typeof e.data.url === 'string' ? e.data.url : undefined);
        if (e.data.fodasecode === 'pagina' && i === 0 && typeof e.data.url === 'string') {
          if (document.activeElement !== end) end.value = e.data.url;
          atual = e.data.url;
        }
        if (e.data.fodasecode === 'abrir' && typeof e.data.url === 'string') {
          try {
            const u = new URL(e.data.url);
            if (/^(localhost|127\.0\.0\.1|.*\.localhost)$/.test(u.hostname)) ir(u.href);
            else if (/^https?:$/.test(u.protocol)) api('/api/abrir', { URL: u.href }).catch(() => {});
          } catch {}
        }
        if (e.data.fodasecode === 'consola') {
          linhas.push({ n: ['warn', 'error', 'info'].includes(e.data.nivel) ? e.data.nivel : 'log', t: String(e.data.texto) });
          if (linhas.length > 300) linhas.shift();
          if (e.data.nivel === 'error') erros++;
          verCons();
        }
      };
      addEventListener('message', msg);
      let vivo = true,
        tr: any;
      const surdo = ouvir('gravado', () => {
        if (vivo && atual && app.def.autoRecarga !== false) {
          clearTimeout(tr);
          tr = setTimeout(recarrega, 250);
        }
      });
      vivas.set(tipo, ir);
      url ? ir(url) : inicio();
      return {
        id: tipo,
        titulo: movel ? 'Telemóvel' : 'Pré-visualização',
        icone: movel ? 'smartphone' : 'globe',
        el,
        mostrar: escala,
        fechar: () => {
          vivo = false;
          surdo();
          mede.disconnect();
          clearTimeout(tr);
          clearTimeout(espSaida);
          removeEventListener('message', msg);
          vivas.delete(tipo);
          palco.replaceChildren();
        },
      };
    },
    !!grupos.atual?.ativa?.ficheiro,
  );
}
ouvir('site', (u: string) => abrirWeb(u));
