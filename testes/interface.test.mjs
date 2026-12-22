// Testes da interface num navegador a sério. Cada um tem a sua cópia do programa, por isso correm lado a lado.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { abre, ate, dorme, porque, raiz, ui, windows } from './base.mjs';

const op = { skip: porque, timeout: 60000 };
describe('separadores', { concurrency: 3 }, () => {
  it('mover para o lado nunca perde o separador nem o texto', op, async t => {
    const x = await abre(t),
      lado = x.pg.locator('[aria-label="Mover para o lado"]');
    await x.abre('a.txt');
    await x.escreve('POR GUARDAR ');
    await lado.click();
    assert.deepEqual(await x.abas(), ['a.txt']);
    assert.match(await x.texto(), /POR GUARDAR/);
    await x.abre('b.txt');
    await lado.first().click();
    await dorme(200);
    assert.deepEqual((await x.abas()).sort(), ['a.txt', 'b.txt']);
    assert.equal(await x.pg.locator('.grupo').count(), 2);
    // Largar um separador em cima dele próprio, e trazê-lo de volta.
    await x.pg.evaluate(() => {
      const e = document.querySelectorAll('.grupo')[1].querySelector('.aba'),
        d = new DataTransfer();
      for (const n of ['dragstart', 'drop']) e.dispatchEvent(new DragEvent(n, { bubbles: true, dataTransfer: d }));
    });
    assert.equal((await x.abas()).length, 2);
    await lado.last().click();
    await dorme(200);
    assert.equal((await x.abas()).length, 2);
    assert.equal(await x.pg.locator('.grupo').count(), 1);
    assert.deepEqual(x.erros, []);
  });
  it('mudar de projeto só fecha depois de tudo confirmado', op, async t => {
    const x = await abre(t);
    await x.abre('a.txt');
    await x.abre('b.txt');
    await x.escreve('meu ');
    await x.pg.keyboard.press('Control+j');
    await x.pg.locator('.t-aba').waitFor();
    const muda = async () => {
      await x.pg.locator('.trilha').click({ position: { x: 5, y: 400 } });
      // Enquanto o projeto acaba de arrancar, trocar não faz nada: numa máquina lenta é preciso pedir outra vez.
      assert.ok(
        await ate(async () => {
          await x.pg.keyboard.press('Control+Alt+p');
          await x.pg.locator('.paleta input').waitFor();
          await x.pg.keyboard.type('outro');
          await x.pg.locator('.paleta .ops .on', { hasText: 'outro' }).waitFor();
          await x.pg.keyboard.press('Enter');
          return x.pg
            .locator('dialog:not(.paleta)')
            .waitFor({ timeout: 2000 })
            .then(
              () => true,
              () => false,
            );
        }, 20000),
        'não perguntou antes de mudar de projeto',
      );
    };
    await muda();
    await x.pg.keyboard.press('Escape');
    await dorme(1200);
    assert.deepEqual(await x.abas(), ['a.txt', 'b.txt']);
    assert.equal(await x.pg.locator('.t-aba').count(), 1);
    await muda();
    await x.pg.getByRole('button', { name: 'Mudar', exact: true }).click();
    await x.pg.getByText('Guardar as alterações em').waitFor();
    await x.pg.keyboard.press('Escape');
    await dorme(300);
    assert.deepEqual(await x.abas(), ['a.txt', 'b.txt']);
    assert.match(await x.texto(), /meu/);
    await muda();
    await x.pg.getByRole('button', { name: 'Mudar', exact: true }).click();
    await x.pg.getByRole('button', { name: 'Não guardar' }).click();
    await ate(async () => !(await x.abas()).length);
    await dorme(1000);
    assert.deepEqual(await x.abas(), []);
    assert.equal(x.def()['abas:' + ui(x.P)].length, 2, 'os separadores do projeto antigo ficam guardados');
    assert.equal(x.rascunhos(), 0);
    assert.doesNotMatch(fs.readFileSync(x.P + '/b.txt', 'utf8'), /meu/);
    assert.deepEqual(x.erros, []);
  });
  it('mudar o nome de uma pasta mantém os ficheiros abertos', op, async t => {
    const x = await abre(t);
    await x.no('src').click();
    await x.no('x.txt').waitFor();
    await x.abre('x.txt');
    await x.escreve('novo ');
    await x.abre('y.txt');
    await x.abre('a.txt');
    await x.no('src').click();
    await x.pg.keyboard.press('F2');
    await x.pg.locator('dialog input').fill('fonte');
    await x.pg.keyboard.press('Enter');
    await ate(() => fs.existsSync(x.P + '/fonte/x.txt'));
    await dorme(400);
    assert.deepEqual(await x.abas(), ['x.txt', 'y.txt', 'a.txt']);
    await x.pg.locator('.aba .nome', { hasText: 'x.txt' }).click();
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => fs.readFileSync(x.P + '/fonte/x.txt', 'utf8').includes('novo')));
    assert.ok(!fs.existsSync(x.P + '/src'));
    assert.deepEqual(x.erros, []);
  });
  it('o botão direito não fecha o terminal', op, async t => {
    const x = await abre(t);
    await x.pg.keyboard.press('Control+j');
    const a = x.pg.locator('.t-aba');
    await a.waitFor();
    await a.click({ button: 'right' });
    await dorme(300);
    assert.equal(await a.count(), 1);
    await a.click({ button: 'middle' });
    await dorme(300);
    assert.equal(await a.count(), 0);
  });
});

describe('texto por guardar', { concurrency: 3 }, () => {
  it('volta depois de a janela ir abaixo, e desaparece ao guardar', op, async t => {
    const x = await abre(t);
    await x.abre('a.txt');
    await x.escreve('IMPORTANTE ');
    assert.ok(await ate(() => x.rascunhos() === 1));
    await x.vai();
    assert.ok(await ate(async () => (await x.texto()).includes('IMPORTANTE')));
    assert.ok(await ate(async () => /Recuperei/.test(await x.avisos())), 'não avisou que recuperou o texto');
    assert.equal(await x.pg.locator('.aba.suja').count(), 1);
    assert.doesNotMatch(fs.readFileSync(x.P + '/a.txt', 'utf8'), /IMPORTANTE/);
    await x.pg.locator('.cm-content').click();
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => x.rascunhos() === 0));
    assert.match(fs.readFileSync(x.P + '/a.txt', 'utf8'), /IMPORTANTE/);
    assert.equal(await x.pg.locator('dialog').count(), 0);
    assert.deepEqual(x.erros, []);
  });
  it('se o ficheiro mudou entretanto, pergunta antes de gravar por cima', op, async t => {
    const x = await abre(t);
    await x.abre('a.txt');
    await x.escreve('MEU ');
    await ate(() => x.rascunhos() === 1);
    await x.pg.goto('about:blank');
    await dorme(50);
    fs.writeFileSync(x.P + '/a.txt', 'de outro programa\n');
    await x.vai();
    assert.ok(await ate(async () => (await x.texto()).includes('MEU')));
    await x.pg.locator('.cm-content').click();
    await x.pg.keyboard.press('Control+s');
    await x.pg.getByText('O ficheiro mudou no disco').waitFor();
    assert.equal(fs.readFileSync(x.P + '/a.txt', 'utf8'), 'de outro programa\n');
  });
  it('repor os separadores ao arrancar não passa por cima do clique de quem usa', op, async t => {
    const x = await abre(t);
    for (const n of 'abc') await x.abre(n + '.txt');
    await ate(() => x.def()['abas:' + ui(x.P)]?.length === 3);
    let solta;
    const espera = new Promise(r => {
      solta = r;
    });
    await x.pg.route('**/api/fs/ler?*c.txt*', async r => {
      await espera;
      await r.continue();
    });
    await x.vai();
    assert.ok(await ate(async () => (await x.abas()).length === 2));
    await x.pg.locator('.aba .nome', { hasText: 'a.txt' }).click();
    solta();
    assert.ok(await ate(async () => (await x.abas()).length === 3));
    await dorme(300);
    assert.equal(await x.pg.locator('.aba.on .nome').textContent(), 'a.txt');
    assert.match(await x.texto(), /a texto/);
    assert.deepEqual(await x.abas(), ['a.txt', 'b.txt', 'c.txt']);
    await x.pg.locator('.aba .nome', { hasText: 'c.txt' }).click();
    assert.match(await x.texto(), /c texto/);
    assert.deepEqual(x.erros, []);
  });
  it('escrever no primeiro separador enquanto os outros carregam não o tira da frente', op, async t => {
    const x = await abre(t);
    for (const n of 'abc') await x.abre(n + '.txt');
    await ate(() => x.def()['abas:' + ui(x.P)]?.length === 3);
    let solta;
    const espera = new Promise(r => {
      solta = r;
    });
    await x.pg.route('**/api/fs/ler?*b.txt*', async r => {
      await espera;
      await r.continue();
    });
    await x.vai();
    assert.ok(await ate(async () => (await x.abas()).length === 1));
    await x.escreve('MEU ');
    solta();
    assert.ok(await ate(async () => (await x.abas()).length === 3));
    await dorme(300);
    assert.equal(await x.pg.locator('.aba.on .nome').textContent(), 'a.txt');
    assert.match(await x.texto(), /MEU/);
    assert.deepEqual(await x.abas(), ['a.txt', 'b.txt', 'c.txt']);
    assert.deepEqual(x.erros, []);
  });
  it('fechar sem guardar deita fora o rascunho', op, async t => {
    const x = await abre(t);
    await x.abre('a.txt');
    await x.escreve('fora ');
    await ate(() => x.rascunhos() === 1);
    await x.pg.keyboard.press('Control+w');
    await x.pg.getByRole('button', { name: 'Não guardar' }).click();
    assert.ok(await ate(() => x.rascunhos() === 0));
    await x.abre('a.txt');
    assert.doesNotMatch(await x.texto(), /fora/);
  });
  it('dois Ctrl+S seguidos não parecem um conflito', op, async t => {
    const x = await abre(t);
    await x.abre('a.txt');
    await x.pg.route('**/api/fs/gravar', async r => {
      await dorme(150);
      r.continue();
    });
    await x.escreve('Z');
    await x.pg.keyboard.press('Control+s');
    await x.pg.keyboard.type('Y');
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => fs.readFileSync(x.P + '/a.txt', 'utf8').includes('ZY')));
    await dorme(300);
    assert.equal(await x.pg.locator('dialog').count(), 0);
    assert.equal(await x.pg.locator('.aba.suja').count(), 0);
  });
  it('avisa quando o ficheiro é apagado, e guardar volta a criá-lo', op, async t => {
    const x = await abre(t);
    await x.abre('b.txt');
    await dorme(500);
    fs.rmSync(x.P + '/b.txt');
    assert.ok(await ate(async () => (await x.avisos()).includes('foi apagado')));
    await x.pg.locator('.cm-content').click();
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => fs.existsSync(x.P + '/b.txt')));
    assert.equal(fs.readFileSync(x.P + '/b.txt', 'utf8'), 'b texto\nlinha dois\n');
  });
  it('um texto com fins de linha do Windows volta igual, mesmo com a pasta apagada', op, async t => {
    const x = await abre(t, {
      prep: ({ P }) => {
        fs.mkdirSync(P + '/win');
        fs.writeFileSync(P + '/win/w.txt', 'um\r\ndois\r\n');
      },
    });
    await x.no('win').click();
    await x.no('w.txt').waitFor();
    await x.abre('w.txt');
    await x.escreve('Z');
    await ate(() => x.rascunhos() === 1);
    await x.pg.goto('about:blank');
    fs.rmSync(x.P + '/win', { recursive: true });
    await x.vai();
    assert.ok(await ate(async () => (await x.abas()).includes('w.txt')));
    await x.pg.locator('.cm-content').click();
    await x.pg.keyboard.press('Control+s');
    assert.ok(await ate(() => fs.existsSync(x.P + '/win/w.txt')), await x.avisos());
    const s = fs.readFileSync(x.P + '/win/w.txt', 'utf8');
    assert.equal(s.replace('Z', ''), 'um\r\ndois\r\n');
    assert.ok(await ate(() => x.rascunhos() === 0));
  });
  it('sair sem guardar não faz o texto reaparecer', op, async t => {
    const x = await abre(t);
    await x.pg.route('**/api/sair', r => r.fulfill({ body: '{}' }));
    await x.abre('a.txt');
    await x.escreve('fora ');
    await x.pg.evaluate(() => {
      fodasecodeFechar();
    });
    await x.pg.getByRole('button', { name: 'Sair sem guardar' }).click();
    await dorme(1800);
    assert.equal(x.rascunhos(), 0);
  });
  it('apagar no explorador fecha o separador sem avisos', op, async t => {
    const x = await abre(t);
    await x.pg.route('**/api/fs/lixo', async r => {
      fs.rmSync(x.P + '/b.txt');
      await dorme(1500);
      r.fulfill({ body: '{"ok":true}' });
    });
    await x.abre('b.txt');
    await dorme(400);
    await x.no('b.txt').click();
    await x.pg.keyboard.press('Delete');
    await x.pg.getByRole('button', { name: 'Mover para o lixo' }).click();
    assert.ok(await ate(async () => !(await x.abas()).length));
    assert.equal(await x.avisos(), '');
  });
  it('um ficheiro novo só existe no disco depois de ter nome', op, async t => {
    const x = await abre(t),
      novo = async () => {
        await x.pg.keyboard.press('Control+n');
        await x.pg.locator('.aba .nome', { hasText: 'sem-nome-1.txt' }).waitFor();
      };
    await novo();
    await x.pg.keyboard.press('Control+w');
    await dorme(300);
    assert.deepEqual(await x.abas(), []);
    await novo();
    await x.escreve('ideia');
    await ate(() => x.rascunhos() === 1);
    assert.ok(!fs.existsSync(x.P + '/sem-nome-1.txt'));
    await x.vai();
    assert.ok(await ate(async () => (await x.abas()).includes('sem-nome-1.txt')));
    assert.match(await x.texto(), /ideia/);
    await x.pg.locator('.cm-content').click();
    await x.pg.keyboard.press('Control+s');
    const i = x.pg.locator('dialog input');
    await i.fill('../fora.txt');
    await x.pg.keyboard.press('Enter');
    await dorme(300);
    assert.ok(!fs.existsSync(x.d + '/fora.txt'));
    await i.fill('notas/ideia.md');
    await x.pg.keyboard.press('Enter');
    assert.ok(await ate(() => fs.existsSync(x.P + '/notas/ideia.md') && fs.readFileSync(x.P + '/notas/ideia.md', 'utf8') === 'ideia'));
    assert.deepEqual(await x.abas(), ['ideia.md']);
    assert.ok(await ate(() => x.rascunhos() === 0));
    assert.deepEqual(x.erros, []);
  });
});

describe('o resto', { concurrency: 3 }, () => {
  it('o duplo clique abre a sério mesmo com o disco lento', op, async t => {
    const x = await abre(t);
    await x.pg.route('**/api/fs/ler**', async r => {
      await dorme(400);
      r.continue();
    });
    await x.no('b.txt').click();
    await dorme(100);
    await x.no('b.txt').dblclick();
    await x.pg.locator('.aba').waitFor();
    await dorme(600);
    assert.equal(await x.pg.locator('.aba.provisoria').count(), 0);
    assert.deepEqual(await x.abas(), ['b.txt']);
  });
  it('avisa quando não consegue guardar as definições', op, async t => {
    const x = await abre(t);
    await x.pg.route('**/api/definicoes', r => r.fulfill({ status: 500, body: '{"erro":"disco cheio"}' }));
    await x.pg.keyboard.press('Control+b');
    assert.ok(await ate(async () => (await x.avisos()).includes('disco cheio')));
  });
  it(
    'preparar e retirar dez mil ficheiros no git',
    { ...op, skip: porque || (windows && 'os nomes passam do limite do Windows') },
    async t => {
      const x = await abre(t, {
        prep: ({ P }) => {
          fs.mkdirSync(P + '/muitos');
          for (let i = 0; i < 10000; i++) fs.writeFileSync(`${P}/muitos/${'comprido-'.repeat(25)}${i}.txt`, '');
          fs.writeFileSync(P + '/[a] *.txt', '');
        },
      });
      const { execFileSync } = await import('node:child_process'),
        prep = () =>
          execFileSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: x.P, maxBuffer: 1e8 }).toString().split('\0').length - 1;
      await x.pg.keyboard.press('Control+Shift+G');
      await x.pg.locator('.lado').hover();
      await x.pg
        .getByLabel(/Preparar tudo/)
        .first()
        .click({ force: true });
      assert.ok(await ate(() => prep() > 10000, 20000), 'preparados: ' + prep());
      await dorme(500);
      await x.pg
        .getByLabel(/Retirar tud/)
        .first()
        .click({ force: true });
      assert.ok(await ate(() => prep() === 0, 20000), 'ficaram: ' + prep() + ' ' + (await x.avisos()));
      assert.doesNotMatch(await x.avisos(), /argument|long/);
    },
  );
  it('um site com CSP e nonce funciona dentro da pré-visualização', op, async t => {
    const s = http.createServer((q, r) => {
      r.setHeader('Content-Type', 'text/html');
      r.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'nonce-abc' 'strict-dynamic'; frame-ancestors 'none'");
      r.end(
        '<html><head></head><body><p id=p>antes</p><script nonce=abc>p.textContent="correu"; console.error("grito")</script></body></html>',
      );
    });
    await new Promise(r => s.listen(0, '127.0.0.1', r));
    t.after(() => s.close());
    const x = await abre(t);
    await x.pg.keyboard.press('Control+Shift+L');
    const i = x.pg.locator('.grupos input').first();
    await i.fill(`http://localhost:${s.address().port}/`);
    await i.press('Enter');
    const f = x.pg.frameLocator('.grupos iframe');
    await f.locator('#p', { hasText: 'correu' }).waitFor();
    assert.ok(
      await ate(() =>
        x.pg.evaluate(() =>
          [...document.querySelectorAll('.grupos button')].some(
            b => /consola/i.test(b.title + b.getAttribute('aria-label')) && b.textContent.includes('1'),
          ),
        ),
      ),
      'o script da pré-visualização não correu',
    );
  });
  it(
    'um contentor sempre a reiniciar não prende a página do Docker',
    { ...op, skip: porque || (windows && 'usa um socket de Linux') },
    async t => {
      let listas = 0;
      const c = (n, State) => ({
        Id: n.repeat(64),
        Names: ['/' + n],
        Image: 'i',
        ImageID: 'i',
        State,
        Status: '',
        Created: 1,
        Ports: [],
        Labels: {},
      });
      const s = http.createServer((q, r) => {
        r.setHeader('Content-Type', 'application/json');
        if (q.url.includes('/stats')) return r.end(JSON.stringify({ memory_stats: { usage: 1e6, limit: 1e9 } }));
        if (q.url.includes('all=1')) listas++;
        r.end(JSON.stringify(q.url.includes('containers/json') ? [c('a', 'running'), c('b', 'restarting')] : {}));
      });
      const sk = '/tmp/fodasecode-docker-' + process.pid + '.sock';
      await new Promise(r => s.listen(sk, r));
      t.after(() => {
        s.closeAllConnections();
        s.close();
      });
      const x = await abre(t, { env: { DOCKER_HOST: 'unix://' + sk } });
      await x.pg.keyboard.press('Control+Shift+D');
      await x.pg.locator('.docker [data-id]').first().waitFor();
      const n = listas;
      await dorme(9000);
      assert.ok(n > 0 && listas - n <= 1, `a lista foi pedida ${listas - n} vezes em 9 segundos`);
      assert.deepEqual(x.erros, []);
    },
  );
  it('as definições estragadas recuperam-se e o utilizador fica a saber', op, async t => {
    const x = await abre(t);
    fs.copyFileSync(x.d + '/dados/definicoes.json', x.d + '/dados/definicoes.anterior.json');
    fs.writeFileSync(x.d + '/dados/definicoes.json', '{"rec');
    await x.vai();
    assert.ok(await ate(async () => (await x.avisos()).includes('definições estava estragado')));
    assert.deepEqual(
      x.def().recentes.slice(0, 2),
      [x.P, x.Q].map(p => (windows ? ui(p).slice(1) : p)),
    );
  });
  it(
    'os servidores de linguagem mostram os erros de TypeScript e de PHP',
    { ...op, skip: porque || (!fs.existsSync(raiz + '/lsp/node_modules') && 'faltam as bibliotecas de lsp (./preparar.sh)') },
    async t => {
      const x = await abre(t, {
        def: { inteligencia: true, protegeRam: false },
        prep: ({ P }) => {
          fs.writeFileSync(P + '/e.ts', 'const n: number = "texto";\nexport default n;\n');
          fs.writeFileSync(P + '/e.php', '<?php\nfunction soma(int $a) { return $a; }\nsoma(1, 2, 3);\n$x = ;\n');
        },
      });
      for (const n of ['e.ts', 'e.php']) {
        await x.abre(n);
        assert.ok(
          await ate(() => x.pg.locator('.cm-editor:visible .cm-lintRange-error, .cm-editor:visible .cm-lintPoint-error').count(), 25000),
          'sem erros em ' + n + ' ' + (await x.avisos()),
        );
      }
      // Mudar o nome a um ficheiro aberto volta a ligá-lo ao servidor.
      await x.no('e.ts').click();
      await x.pg.keyboard.press('F2');
      await x.pg.locator('dialog input').fill('f.ts');
      await x.pg.keyboard.press('Enter');
      await x.pg.locator('.aba .nome', { hasText: 'f.ts' }).click();
      await dorme(500);
      assert.ok(await ate(() => x.pg.locator('.cm-editor:visible .cm-lintRange-error').count(), 25000), 'sem erros depois de mudar o nome');
      assert.deepEqual(x.erros, []);
    },
  );
});
