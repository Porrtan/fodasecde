// Erros de sintaxe nas linguagens sem servidor próprio. As outras recebem-nos em lsp.ts.
import { linter, forEachDiagnostic, type Diagnostic } from '@codemirror/lint';
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { jsonc } from './tema';
import { semPar } from './chavetas';

function json(s: EditorState, nome: string): Diagnostic[] {
  const t = s.doc.toString();
  if (!t.trim()) return [];
  const solto =
    /^(tsconfig|jsconfig).*\.json$|\.(jsonc|code-workspace)$|^\.(eslintrc|babelrc|swcrc)|^(settings|launch|tasks|extensions|devcontainer|angular)\.json$/.test(
      nome,
    ) || /^\s*\/[/*]/.test(t);
  try {
    solto ? jsonc(t) : JSON.parse(t);
    return [];
  } catch {
    /* a árvore diz onde */
  }
  const l: Diagnostic[] = [];
  let ult = -9;
  ensureSyntaxTree(s, s.doc.length, 500)?.iterate({
    enter: n => {
      if (n.type.isError && n.from - ult > 1 && l.length < 20) {
        ult = n.from;
        l.push(marca(s, n.from, n.to, 'JSON inválido aqui.'));
      } else if (/Comment/.test(n.name) && !solto) l.push(marca(s, n.from, n.to, 'O JSON não aceita comentários.'));
    },
  });
  const v = /,(\s*)[}\]]/.exec(t);
  if (!l.length && v) l.push(marca(s, v.index, v.index + 1, 'Vírgula a mais antes de fechar.'));
  return l.length ? l : [marca(s, t.length - 1, t.length, 'JSON inválido.')];
}
const marca = (s: EditorState, a: number, b: number, message: string): Diagnostic => {
  if (b <= a) {
    a = Math.max(0, a - 1);
    b = Math.min(s.doc.length, a + 1);
    if (s.doc.sliceString(a, b) === '\n' && a) {
      a--;
      b--;
    }
  }
  return { from: a, to: b, severity: 'error', message };
};
function arvore(s: EditorState, m: string): Diagnostic[] {
  const l: Diagnostic[] = [];
  if (!s.doc.toString().trim()) return l;
  ensureSyntaxTree(s, s.doc.length, 500)?.iterate({
    enter: n => {
      if (l.length > 20) return false;
      if (n.type.isError || n.name === 'MismatchedCloseTag')
        l.push(marca(s, n.from, n.to, n.name === 'MismatchedCloseTag' ? 'Esta etiqueta fecha algo que não está aberto.' : m));
    },
  });
  return l;
}
export function sintaxe(nome: string): Extension {
  const e = nome.split('.').pop()!.toLowerCase();
  let f: ((s: EditorState) => Diagnostic[]) | null = null;
  if (/^(json|jsonc|webmanifest|code-workspace)$/.test(e) || /^\.(eslintrc|babelrc|swcrc|prettierrc)$/.test(nome)) f = s => json(s, nome);
  else if (/^(yml|yaml)$/.test(e)) f = s => arvore(s, 'YAML inválido: veja o alinhamento, os dois pontos e as aspas.');
  else if (/^(html?|xml|svg)$/.test(e)) f = s => arvore(s, 'Erro de sintaxe: falta fechar uma etiqueta ou há uma a mais.');
  // Aqui só se confirmam os pares: os pré-processadores aceitam escrita que a gramática base não conhece.
  else if (/^(css|scss|less)$/.test(e))
    f = s =>
      semPar(s)
        .slice(0, 20)
        .map(p => marca(s, p, p + 1, `“${s.doc.sliceString(p, p + 1)}” não tem par.`));
  return f
    ? linter(
        v => {
          try {
            return f!(v.state);
          } catch {
            return [];
          }
        },
        { delay: 500 },
      )
    : [];
}
export function contar(s: EditorState) {
  let erros = 0,
    avisos = 0;
  forEachDiagnostic(s, d => {
    if (d.severity === 'error') erros++;
    else if (d.severity === 'warning') avisos++;
  });
  return { erros, avisos };
}
