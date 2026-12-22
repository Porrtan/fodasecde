// Ficheiros com conteúdo invulgar e proteções da página.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { abre, ate, dorme, porque, ui } from './base.mjs';

const op = { skip: porque, timeout: 60000 };
const fim = async x => {
  await x.pg.locator('.cm-editor:visible .cm-content').last().click();
  await x.pg.keyboard.press('Control+End');
};
describe('conteúdo invulgar', { concurrency: 3 }, () => {
  it('caracteres de controlo não prendem o editor', op, async t => {
    const F = {
      'cores.log': 'inicio\n\x1b[32mok\x1b[0m teste\n',
      'misto.txt': 'a\r\nb\nc\r\nd\n',
      'mac.txt': 'a\rb\nc\n',
      'pagina.txt': 'a\fb\vc\x07\n',
    };
    const x = await abre(t, {
      prep: ({ P }) => {
        for (const n in F) fs.writeFileSync(`${P}/${n}`, F[n]);
      },
    });
    for (const n in F) {
      await x.abre(n);
      await fim(x);
      await x.pg.keyboard.type('X');
      await x.pg.keyboard.press('Control+s');
      assert.ok(
        await ate(() => fs.readFileSync(`${x.P}/${n}`, 'utf8') === F[n] + 'X'),
        n + ': ' + JSON.stringify(fs.readFileSync(`${x.P}/${n}`, 'utf8')),
      );
    }
    assert.ok(await x.pg.locator('.mmapa canvas:visible').count(), 'o teste só vale com o minimapa à vista');
    assert.deepEqual(x.erros, []);
  });
  it('UTF-16 e Windows-1252 abrem, procuram-se e gravam-se na mesma codificação', op, async t => {
    const u16 = s => Buffer.from('\ufeff' + s, 'utf16le'),
      x = await abre(t, {
        prep: ({ P }) => {
          fs.writeFileSync(P + '/ps.txt', u16('ação procurada\r\n'));
          fs.writeFileSync(P + '/velho.txt', Buffer.from('pre\xe7o \x80 5\n', 'latin1'));
        },
      });
    await x.abre('ps.txt');
    assert.match(await x.texto(), /ação procurada/);
    assert.match(await x.pg.locator('.estado-barra').innerText(), /UTF-16 LE, CRLF/);
    await fim(x);
    await x.pg.keyboard.type('fim');
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => fs.readFileSync(x.P + '/ps.txt').equals(u16('ação procurada\r\nfim'))));
    await x.abre('velho.txt');
    assert.match(await x.texto(), /preço € 5/);
    await fim(x);
    await x.pg.keyboard.type('€');
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => fs.readFileSync(x.P + '/velho.txt').equals(Buffer.from('pre\xe7o \x80 5\n\x80', 'latin1'))));
    const r = await x.api(`/api/fs/procurar?c=${encodeURIComponent(ui(x.P))}&q=${encodeURIComponent('ação')}`);
    assert.deepEqual(
      r.j.res.map(o => o.f),
      ['ps.txt'],
    );
    assert.deepEqual(x.erros, []);
  });
});
describe('proteções', { concurrency: 3 }, () => {
  it('um Markdown não descarrega imagens de fora', op, async t => {
    const pedidos = [],
      s = http.createServer((q, r) => {
        pedidos.push(q.url);
        r.end();
      });
    await new Promise(r => s.listen(0, '127.0.0.1', r));
    t.after(() => {
      s.closeAllConnections();
      s.close();
    });
    const u = `http://127.0.0.1:${s.address().port}`;
    const x = await abre(t, {
      prep: ({ P }) => {
        fs.writeFileSync(P + '/perto.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
        fs.writeFileSync(
          P + '/L.md',
          `# T\n\n![longe](${u}/1)\n\n<img src="${u}/2" srcset="${u}/3 2x"><video poster="${u}/4" src="${u}/5"></video><picture><source srcset="${u}/6"><img src="//127.0.0.1:${s.address().port}/7"></picture><svg><image href="${u}/8"/></svg><table background="${u}/9"><tr><td>x</td></tr></table>\n\n![perto](perto.svg)\n`,
        );
      },
    });
    await x.no('L.md').click({ button: 'right' });
    await x.pg.getByText('Ler formatado').click();
    await x.pg.locator('.md .img-fora').first().waitFor();
    await dorme(800);
    assert.deepEqual(pedidos, []);
    assert.equal(await x.pg.locator('.md .img-fora').count(), 3);
    assert.ok(await ate(() => x.pg.locator('.md img').evaluate(i => i.complete && i.naturalWidth > 0)), 'a imagem do projeto não apareceu');
  });
  it('a página só corre os scripts do programa, e nada do que usa fica bloqueado', op, async t => {
    const x = await abre(t);
    assert.match((await fetch(x.url)).headers.get('content-security-policy'), /default-src 'none'; script-src 'self';/);
    await x.pg.evaluate(() => {
      window.presos = [];
      document.addEventListener('securitypolicyviolation', e => window.presos.push(e.violatedDirective + ' ' + e.blockedURI));
    });
    await x.abre('a.txt');
    for (const k of [
      'Control+Shift+G',
      'Control+Shift+F',
      'Control+j',
      'Control+Shift+A',
      'Control+Shift+D',
      'Control+Shift+L',
      'Control+Shift+M',
    ]) {
      await x.pg.keyboard.press(k);
      await dorme(500);
    }
    assert.deepEqual(await x.pg.evaluate(() => window.presos), []);
    await x.pg.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.entrou = 1';
      document.body.append(s);
    });
    assert.equal(await x.pg.evaluate(() => window.entrou), undefined);
    assert.deepEqual(x.erros, []);
  });
  it('o corretor segue o português escolhido', op, async t => {
    const F = 'O usuário precisa salvar o arquivo econômico agora.\nEstá carregando os dadus agora.\n',
      x = await abre(t, { def: { ortIdioma: 'pt-BR' }, prep: ({ P }) => fs.writeFileSync(P + '/br.txt', F) }),
      n = () =>
        x.pg.evaluate(() =>
          fetch('/x')
            .catch(() => 0)
            .then(() => [...document.querySelectorAll('.cm-editor .cm-line span')].map(e => e.textContent)),
        );
    await x.abre('br.txt');
    assert.ok(await ate(async () => (await n()).includes('dadus')));
    assert.deepEqual(await n(), ['dadus']);
    await x.api('/api/definicoes', { ortIdioma: 'pt-PT' });
    await x.vai();
    await x.abre('br.txt');
    assert.ok(await ate(async () => (await n()).includes('usuário')), JSON.stringify(await n()));
  });
});
