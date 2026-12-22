// Atualizações do FodaSeCode e suporte de PHP (que cada pessoa descarrega do sítio oficial).
import { api, app, aviso, bytes, dialogo, h } from './util';

let avisado = '';
/** Com "pedido", diz sempre alguma coisa; sozinho, só fala quando há novidade. */
export async function verVersao(pedido = false) {
  if (!app.inst.atualiza) {
    if (pedido)
      aviso(
        app.inst.versao === 'dev'
          ? 'Esta é a pasta de desenvolvimento: não tem atualizações.'
          : 'Esta cópia não tem atualizações automáticas. Peça o instalador novo a quem lho enviou.',
      );
    return;
  }
  let v: any;
  try {
    v = await api('/api/versao');
  } catch (e: any) {
    if (pedido) aviso('Não consegui procurar atualizações: ' + e.message, 'erro');
    return;
  }
  if (v.ha) {
    if (pedido || avisado !== v.nova) {
      avisado = v.nova;
      propor(v);
    }
  } else if (v.reabrir) {
    if (pedido || avisado !== v.instalada) {
      avisado = v.instalada;
      pronta(v.instalada);
    }
  } else if (pedido) aviso(`Já tem a versão mais recente (${v.atual}).`);
}
function propor(v: any) {
  aviso(`Há uma versão nova do FodaSeCode: ${v.nova} (${bytes(v.tamanho)}).`, 'info', [
    ['Atualizar', () => instalar(v)],
    [
      'Novidades',
      () =>
        dialogo('Novidades da versão ' + v.nova, h('p', { style: { whiteSpace: 'pre-wrap' } }, v.novidades || 'Sem descrição.'), [
          ['Atualizar', () => true, 'primario'],
        ]).then(ok => {
          if (ok) instalar(v);
        }),
    ],
    ['Depois', () => {}],
  ]);
}
async function instalar(v: any) {
  const a = aviso(`A descarregar a versão ${v.nova}. Pode continuar a trabalhar.`, 'info', [['Esconder', () => {}]]);
  try {
    await api('/api/atualizar', {});
    a.remove();
    pronta(v.nova);
  } catch (e: any) {
    a.remove();
    aviso('A atualização falhou: ' + e.message + '. Continua com a versão atual.', 'erro');
  }
}
const pronta = (n: string) => {
  aviso(`A versão ${n} está instalada. Começa a ser usada quando reabrir o FodaSeCode.`, 'info', [
    ['Reabrir agora', () => (window as any).fodasecodeFechar(true)],
    ['Mais tarde', () => {}],
  ]);
};
export function vigiarVersao() {
  const f = () => {
    if (app.def.verAtual !== false) verVersao();
  };
  setTimeout(f, 8000);
  setInterval(f, 6 * 3600e3);
}

let perguntado = false;
/** Pergunta uma vez por janela se quer o suporte de PHP. Devolve true se já estiver instalado. */
export function temPhp(depois: () => void): boolean {
  if (app.inst.php) return true;
  if (perguntado || app.def.semPhp) return false;
  perguntado = true;
  aviso(
    'Para sugestões e erros em PHP falta o Intelephense. É gratuito para uso pessoal e vem do sítio oficial (npm). Ao instalar, aceita a licença dele.',
    'info',
    [
      [
        'Instalar',
        async () => {
          const a = aviso('A instalar o suporte de PHP.', 'info', [['Esconder', () => {}]]);
          try {
            await api('/api/php', {});
            app.inst.php = true;
            a.remove();
            aviso('O suporte de PHP está pronto.');
            depois();
          } catch (e: any) {
            a.remove();
            perguntado = false;
            aviso(e.message, 'erro');
          }
        },
      ],
      ['Agora não', () => {}],
      [
        'Não perguntar mais',
        () => {
          app.guarda('semPhp', true);
        },
      ],
    ],
  );
  return false;
}
