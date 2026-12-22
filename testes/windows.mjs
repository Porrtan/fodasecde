// Instala o FodaSeCode num Windows, usa-o pela janela verdadeira (WebView2), atualiza-o e desinstala-o.
// Uso: node testes/windows.mjs <pasta com o instalador 9.0.0 e os pacotes da 9.0.1>
// ATENÇÃO: instala e desinstala na conta de quem o corre. É para máquinas de teste.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

if (process.platform !== 'win32' || (!process.env.CI && !process.argv.includes('-a-serio'))) {
  console.error('Só corre em Windows, numa máquina de teste.');
  process.exit(2);
}
const { chromium } = createRequire(import.meta.url)('playwright-core');
const pac = path.resolve(process.argv[2]),
  base = path.join(process.env.LOCALAPPDATA, 'FodaSeCode'),
  exe = path.join(base, 'FodaSeCode.exe'),
  imagens = path.resolve('imagens');
if (fs.existsSync(base)) {
  console.error('Já há uma instalação em ' + base + '. Não lhe mexo.');
  process.exit(2);
}
fs.mkdirSync(imagens, { recursive: true });
const dorme = ms => new Promise(r => setTimeout(r, ms));
const ate = async (f, max = 15000) => {
  let v;
  for (const t = Date.now(); Date.now() - t < max; await dorme(100))
    try {
      if ((v = await f())) return v;
    } catch (e) {
      v = undefined;
      if (Date.now() - t + 200 > max) throw e;
    }
  return v;
};
const ps = c =>
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + c], {
    encoding: 'utf8',
  }).trim();
const vivos = n =>
  execFileSync('tasklist', ['/fo', 'csv', '/nh', '/fi', `imagename eq ${n}`], { encoding: 'utf8' })
    .split('\n')
    .filter(l => l.startsWith('"')).length;
let maus = 0;
const vistos = [];
/** Escreve a imagem, reduzida, no registo: há sítios de onde só se consegue ler o registo. */
function mostra(n) {
  const f = path.join(imagens, n);
  ps(
    `Add-Type -AssemblyName System.Drawing;$a=[Drawing.Image]::FromFile('${f}.png');$b=New-Object Drawing.Bitmap $a,([int]960),([int](960*$a.Height/$a.Width));$b.Save('${f}.jpg',[Drawing.Imaging.ImageFormat]::Jpeg)`,
  );
  console.log(`IMAGEM ${n} ${fs.readFileSync(f + '.jpg').toString('base64')}`);
}
async function passo(n, f, max = 90000) {
  const t = Date.now();
  try {
    let r;
    const x = await Promise.race([
      f(),
      new Promise((_, n) => {
        r = setTimeout(() => n(Error('passou do tempo')), max);
      }),
    ]).finally(() => clearTimeout(r));
    console.log(`OK    ${n}${x ? ' :: ' + x : ''} (${Date.now() - t} ms)`);
    return true;
  } catch (e) {
    maus++;
    console.log(`FALHA ${n} :: ${String(e.message).slice(0, 700)}`);
    try {
      console.log(
        '        avisos: ' +
          JSON.stringify(vistos.splice(0)) +
          ' diálogos: ' +
          JSON.stringify(pg ? await pg.locator('dialog').allTextContents() : []),
      );
    } catch {}
    try {
      await foto('falha-' + maus);
      mostra('ecra-falha-' + maus);
      if (pg) for (let i = 0; i < 3 && (await pg.locator('dialog').count()); i++) await pg.keyboard.press('Escape');
    } catch {}
    return false;
  }
}
const ecra = n =>
  ps(
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[Windows.Forms.SystemInformation]::VirtualScreen;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size);$i.Save('${path.join(imagens, n)}.png')`,
  );
async function foto(n) {
  try {
    ecra('ecra-' + n);
  } catch {}
  if (pg) await pg.screenshot({ path: path.join(imagens, n + '.png'), timeout: 5000 });
}

// Pasta com espaços e acentos: é onde costumam aparecer os problemas.
const P = path.join(os.tmpdir(), 'Os meus projetos', 'Ação nº 1'),
  ui = p => '/' + p[0].toLowerCase() + p.slice(1).replace(/\\/g, '/');
fs.mkdirSync(path.join(P, 'src'), { recursive: true });
const por = (n, t) => fs.writeFileSync(path.join(P, n), t),
  le = n => fs.readFileSync(path.join(P, n), 'utf8');
por('a.txt', 'um\r\ndois alvo alvo\r\n');
por('b.txt', 'b\n');
por('Nota.txt', 'nota\n');
por('src/x.txt', 'x\n');
por('e.ts', 'const n: number = "texto";\nexport default n;\n');
por('e.php', '<?php\n$x = ;\n');
execFileSync('git', ['init', '-q'], { cwd: P });

let br, pg;
const erros = [];
async function ligar() {
  br = await ate(() => chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 3000 }), 60000);
  pg = await ate(
    () =>
      br
        .contexts()
        .flatMap(c => c.pages())
        .find(p => /[?&]t=/.test(p.url())),
    30000,
  );
  pg.on('pageerror', e => erros.push(e.message));
  pg.setDefaultTimeout(10000);
  await pg.exposeFunction('avisoVisto', t => {
    vistos.push(t);
  });
  await pg.evaluate(() => {
    new MutationObserver(l =>
      l.forEach(m => m.addedNodes.forEach(n => n.classList?.contains('aviso') && avisoVisto(n.textContent))),
    ).observe(document.body, { childList: true, subtree: true });
  });
  await pg.locator('.arvore .no').first().waitFor();
  await dorme(500);
}
async function abrir() {
  spawn(exe, [P], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' },
    detached: true,
    stdio: 'ignore',
  }).unref();
  try {
    await ligar();
  } catch (e) {
    for (const c of [
      'tasklist /v /fo csv | findstr /i "fodasecode webview"',
      'netstat -ano | findstr LISTENING',
      'dir /s /b "' + path.join(base, 'dados') + '" | findstr /v EBWebView',
    ])
      console.log(
        '        $ ' + c + '\n' + spawnSync(c, { shell: true, encoding: 'utf8' }).stdout.replace(/^/gm, '        ').slice(0, 3000),
      );
    console.log('        ' + ps('(Get-CimInstance Win32_Process -Filter "Name=\'msedgewebview2.exe\'").CommandLine').slice(0, 1500));
    throw e;
  }
}
const api = (c, corpo) =>
  pg.evaluate(
    async ([c, corpo]) => {
      const r = await fetch(c, {
          method: corpo ? 'POST' : 'GET',
          headers: { 'X-Fodasecode': new URLSearchParams(location.search).get('t') },
          body: corpo && JSON.stringify(corpo),
        }),
        t = await r.text();
      let j;
      try {
        j = JSON.parse(t);
      } catch {
        j = t;
      }
      return { s: r.status, j };
    },
    [c, corpo],
  );
const no = n => pg.locator('.arvore .no').filter({ has: pg.locator(`.nome:text-is("${n}")`) }),
  abas = () => pg.$$eval('.grupos .aba .nome', l => l.map(x => x.textContent)),
  avisos = async () => (await pg.locator('.aviso .txt').allTextContents()).join(' | ');
const abre = async n => {
    await no(n).dblclick();
    await pg.locator('.grupos .aba.on:not(.provisoria) .nome', { hasText: n }).waitFor();
  },
  ed = () => pg.locator('.cm-editor:visible .cm-content').last(),
  escreve = async t => {
    await ed().click();
    await pg.keyboard.type(t);
  };

const srv = http
  .createServer((q, r) => {
    const f = path.join(pac, path.basename(q.url));
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
      r.statusCode = 404;
      return r.end();
    }
    fs.createReadStream(f).pipe(r);
  })
  .listen(8765, '127.0.0.1');
console.log(ps('(Get-CimInstance Win32_OperatingSystem).Caption'), os.release());

// ---------- instalar ----------
const inst = path.join(
  pac,
  fs.readdirSync(pac).find(f => f.endsWith('-instalar.exe')),
);
await passo('instalar', () => {
  const r = spawnSync(inst, ['-silencioso'], { encoding: 'utf8', timeout: 300000 });
  console.log(r.stdout.trim().replace(/^/gm, '        '));
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
await passo('ficheiros, atalhos e registo no sítio', () => {
  for (const f of ['FodaSeCode.exe', 'desinstalar.exe', 'atual.txt', 'versoes/9.0.0/fodasecode.exe'])
    assert.ok(fs.existsSync(path.join(base, f)), 'falta ' + f);
  assert.equal(fs.readFileSync(path.join(base, 'atual.txt'), 'utf8'), '9.0.0');
  for (const d of [ps("[Environment]::GetFolderPath('Programs')"), ps("[Environment]::GetFolderPath('Desktop')")]) {
    const l = path.join(d, 'FodaSeCode.lnk');
    assert.ok(fs.existsSync(l), 'falta ' + l);
    assert.equal(ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${l}').TargetPath`).toLowerCase(), exe.toLowerCase());
  }
  assert.match(
    ps("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FodaSeCode').UninstallString"),
    /desinstalar\.exe" -desinstalar/,
  );
});
// ---------- usar ----------
if (
  await passo('abrir a janela com um projeto', async () => {
    await abrir();
    assert.ok(await no('a.txt').count());
    const e = (await api('/api/estado')).j;
    assert.equal(e.versao, '9.0.0');
    assert.equal(e.projeto, ui(P));
    await foto('1-aberto');
    mostra('ecra-1-aberto');
    return 'versão ' + e.versao;
  })
) {
  await api('/api/definicoes', { perguntaBackend: false, protegeRam: false, gato: false });
  await passo('a janela cabe no ecrã, com o X à vista', async () => {
    const [x, y, d, l, a] = ps(
      `Add-Type 'using System;using System.Runtime.InteropServices;public struct R{public int e,c,d,b;}public class J{[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();}';[void][J]::SetProcessDPIAware();$r=New-Object R;[void][J]::GetWindowRect((Get-Process fodasecode | ? MainWindowTitle).MainWindowHandle,[ref]$r);Add-Type -AssemblyName System.Windows.Forms;$s=[Windows.Forms.Screen]::PrimaryScreen.Bounds;"$($r.e) $($r.c) $($r.d) $($s.Width) $($s.Height)"`,
    )
      .split(' ')
      .map(Number);
    assert.ok(x >= -12 && y >= -12 && d <= l + 12, [x, y, d, l, a].join(' '));
    return `${l}x${a}`;
  });
  await passo('título da janela', async () =>
    assert.match(ps('(Get-Process fodasecode | ? MainWindowTitle).MainWindowTitle'), /Ação nº 1 · FodaSeCode/),
  );
  await passo('editar e guardar mantém CRLF', async () => {
    await abre('a.txt');
    await escreve('Olá ');
    await pg.keyboard.press('Control+s');
    assert.ok(await ate(() => le('a.txt').includes('Olá')));
    assert.equal(le('a.txt').replace('Olá ', ''), 'um\r\ndois alvo alvo\r\n');
  });
  await passo('procurar nos ficheiros', async () => {
    const r = (await api(`/api/fs/procurar?c=${encodeURIComponent(ui(P))}&q=alvo`)).j.res;
    assert.equal(r.length, 2);
  });
  await passo('alterações de outro programa aparecem', async () => {
    por('a.txt', 'de fora\r\n');
    assert.ok(await ate(async () => (await ed().innerText()).includes('de fora')));
    por('novo.txt', 'n');
    assert.ok(await ate(() => no('novo.txt').count()));
  });
  await passo('mudar só as maiúsculas de um nome', async () => {
    await no('Nota.txt').click();
    await pg.keyboard.press('F2');
    await pg.locator('dialog input').fill('nota.txt');
    await pg.keyboard.press('Enter');
    assert.ok(await ate(() => fs.readdirSync(P).includes('nota.txt')), await avisos());
  });
  await passo('mudar o nome de uma pasta com um ficheiro aberto', async () => {
    await no('src').click();
    await no('x.txt').waitFor();
    await abre('x.txt');
    await no('src').click();
    await pg.keyboard.press('F2');
    await pg.locator('dialog input').fill('fonte');
    await pg.keyboard.press('Enter');
    assert.ok(await ate(() => fs.existsSync(path.join(P, 'fonte/x.txt'))), await avisos());
    assert.ok((await abas()).includes('x.txt'));
  });
  await passo('mudar o nome e apagar uma pasta com subpastas abertas', async () => {
    fs.mkdirSync(path.join(P, 'fora', 'meio', 'dentro'), { recursive: true });
    por('fora/meio/dentro/z.txt', 'z');
    for (const n of ['fora', 'meio', 'dentro']) {
      await no(n).waitFor();
      await no(n).click();
    }
    await no('z.txt').waitFor();
    await dorme(800);
    let r = await api('/api/fs/mover', { De: ui(path.join(P, 'fora')), Para: ui(path.join(P, 'mudou')) });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    await no('mudou').waitFor();
    for (const n of ['mudou', 'meio', 'dentro']) {
      await no(n).click();
      await dorme(400);
    }
    r = await api('/api/fs/lixo', { Caminho: ui(path.join(P, 'mudou')) });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(await ate(() => !fs.existsSync(path.join(P, 'mudou'))));
  });
  await passo('apagar vai para a Reciclagem', async () => {
    await no('b.txt').click();
    await pg.keyboard.press('Delete');
    await pg.getByRole('button', { name: 'Mover para o lixo' }).click();
    assert.ok(await ate(() => !fs.existsSync(path.join(P, 'b.txt'))), await avisos());
    assert.match(ps('(New-Object -ComObject Shell.Application).Namespace(10).Items() | % Name'), /^b(\.txt)?$/m);
  });
  await passo('terminal com PowerShell e acentos', async () => {
    await pg.keyboard.press('Control+j');
    const t = pg.locator('.t-ecra:visible');
    await t.waitFor();
    await dorme(4000);
    await pg.keyboard.type('Write-Output "ação-$(6*7)"');
    await pg.keyboard.press('Enter');
    assert.ok(await ate(async () => (await t.innerText()).includes('ação-42')), (await t.innerText()).slice(0, 400));
    await foto('2-terminal');
  });
  await passo('fechar o terminal termina o que lá corria', async () => {
    const n = vivos('PING.EXE');
    await pg.keyboard.type('ping -t 127.0.0.1');
    await pg.keyboard.press('Enter');
    assert.ok(await ate(() => vivos('PING.EXE') > n));
    await pg.locator('.t-aba .fx').last().click();
    assert.ok(await ate(() => vivos('PING.EXE') === n), 'o ping continua vivo');
  });
  await passo('git: preparar pelo painel', async () => {
    await pg.keyboard.press('Control+Shift+G');
    await pg.locator('.lado').hover();
    await pg
      .getByLabel(/Preparar tudo/)
      .first()
      .click({ force: true });
    assert.ok(
      await ate(() => execFileSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: P, encoding: 'utf8' }).includes('fonte/x.txt')),
      await avisos(),
    );
    await foto('3-git');
    await pg.keyboard.press('Control+Shift+E');
  });
  await passo('erros de TypeScript', async () => {
    await abre('e.ts');
    assert.ok(await ate(() => pg.locator('.cm-editor:visible .cm-lintRange-error').count(), 45000), await avisos());
    await foto('4-typescript');
  });
  await passo(
    'instalar o suporte de PHP e ver erros',
    async () => {
      await abre('e.php');
      await pg.locator('.aviso').getByRole('button', { name: 'Instalar' }).click();
      await pg.getByText('O suporte de PHP está pronto.').waitFor({ timeout: 280000 });
      assert.ok(
        await ate(() => pg.locator('.cm-editor:visible .cm-lintRange-error, .cm-editor:visible .cm-lintPoint-error').count(), 45000),
        await avisos(),
      );
    },
    340000,
  );
  await passo('instalar uma extensão do Open VSX e abrir um PDF', async () => {
    const d = await (await fetch('https://open-vsx.org/api/tomoki1207/pdf')).json();
    const r = await api('/api/ext/instalar', { Namespace: 'tomoki1207', Name: 'pdf', Version: d.version });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    const o = [
      '<</Type/Catalog/Pages 2 0 R>>',
      '<</Type/Pages/Kids[3 0 R]/Count 1>>',
      '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>',
      '<</Length 38>>stream\nBT /F 24 Tf 20 100 Td (Ola PDF) Tj ET  \nendstream',
    ];
    let s = '%PDF-1.4\n';
    const x = o.map((y, i) => {
        const p = s.length;
        s += `${i + 1} 0 obj${y}endobj\n`;
        return p;
      }),
      f = s.length;
    s += `xref\n0 5\n0000000000 65535 f \n${x.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 5/Root 1 0 R>>\nstartxref\n${f}\n%%EOF`;
    por('d.pdf', s);
    await no('d.pdf').waitFor();
    await no('d.pdf').dblclick();
    await pg.frameLocator('.grupos iframe[title="d.pdf"]').getByText('Ola PDF').first().waitFor({ timeout: 20000, state: 'attached' });
    await foto('5-pdf');
    return 'versão ' + d.version;
  });
  await passo('corretor de português', async () => {
    const r = (await api('/api/ortografia', { Palavras: ['coração', 'coracao'] })).j;
    assert.ok(r['coracao'] === 2 && r['coração'] !== 2, JSON.stringify(r));
  });
  await passo('pré-visualizar um site local', async () => {
    const s = http.createServer((q, r) => {
      r.setHeader('Content-Type', 'text/html; charset=utf-8');
      r.end('<html><head></head><body>Olá site</body></html>');
    });
    await new Promise(r => s.listen(0, '127.0.0.1', r));
    try {
      await pg.keyboard.press('Control+Shift+L');
      const i = pg.getByLabel('Endereço').first();
      await i.fill(`http://localhost:${s.address().port}/`);
      await i.press('Enter');
      await pg.frameLocator('.grupos iframe[title="Pré-visualização"]').getByText('Olá site').waitFor();
    } finally {
      s.closeAllConnections();
      s.close();
    }
  });
  await passo('Docker', async () => {
    const r = await api('/api/docker/engine/version');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    await pg.keyboard.press('Control+Shift+D');
    await pg.locator('.docker').waitFor();
    await dorme(2500);
    await foto('6-docker');
    mostra('6-docker');
    return `${r.j.Version} (${r.j.Os})`;
  });
  await passo('uma segunda janela', async () => {
    const antes = vivos('fodasecode.exe');
    const r = await api('/api/janela/nova', { Caminho: ui(path.join(P, 'fonte')) });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(await ate(() => vivos('fodasecode.exe') > antes, 20000));
    await dorme(3000);
    const pid = ps("Get-Process fodasecode | ? MainWindowTitle -like 'fonte*' | % Id");
    assert.ok(pid, 'sem janela com o outro projeto');
    ps(`(Get-Process -Id ${pid.split('\n')[0]}).CloseMainWindow()`);
    assert.ok(await ate(() => vivos('fodasecode.exe') <= antes, 15000), 'a segunda janela não fechou');
  });
  await passo('texto por guardar volta depois de o programa ir abaixo', async () => {
    await no('a.txt').dblclick();
    await escreve('IMPORTANTE ');
    await dorme(2500);
    await br.close().catch(() => {});
    execFileSync('taskkill', ['/f', '/t', '/im', 'fodasecode.exe']);
    await dorme(2500);
    await abrir();
    assert.ok(await ate(async () => (await avisos()).includes('Recuperei')), await avisos());
    assert.doesNotMatch(le('a.txt'), /IMPORTANTE/);
    await pg.locator('.aba .nome', { hasText: 'a.txt' }).click();
    assert.ok(await ate(async () => /IMPORTANTE/.test(await ed().innerText())), await ed().innerText());
    await foto('7-recuperado');
  });
  await passo('fechar no X pergunta pelo que está por guardar', async () => {
    ps('Get-Process fodasecode | ? MainWindowTitle | % { $_.CloseMainWindow() }');
    await pg.getByText('Guardar antes de sair?').waitFor();
    await foto('8-fechar');
    await pg.keyboard.press('Escape');
    await dorme(3500);
    assert.ok(vivos('fodasecode.exe') > 0);
    await pg.locator('.aba .nome', { hasText: 'a.txt' }).click();
    await ed().click();
    await pg.keyboard.press('Control+s');
    assert.ok(await ate(() => le('a.txt').includes('IMPORTANTE')));
  });
  await passo('memória', async () => {
    const m = (await api('/api/memoria')).j,
      mb = n => Math.round(n / 1048576);
    assert.ok(m.editor > 0);
    return `janela e editor ${mb(m.editor)} MB, ferramentas ${mb(m.ferramentas)} MB`;
  });
  // ---------- atualizar ----------
  await passo('atualizar para a 9.0.1 e reabrir', async () => {
    const v = await api('/api/versao');
    assert.equal(v.j.nova, '9.0.1', JSON.stringify(v.j));
    assert.ok(v.j.ha);
    const r = await api('/api/atualizar', {});
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(fs.readFileSync(path.join(base, 'atual.txt'), 'utf8').trim(), '9.0.1');
    await pg.evaluate(() => {
      fodasecodeFechar(true);
    });
    await dorme(5000);
    await br.close().catch(() => {});
    await ligar();
    assert.equal((await api('/api/estado')).j.versao, '9.0.1');
    await foto('9-atualizado');
  });
  await passo('desinstalar recusa-se com o programa aberto', () => {
    const r = spawnSync(path.join(base, 'desinstalar.exe'), ['-desinstalar', '-silencioso'], { encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout);
    assert.ok(fs.existsSync(exe));
  });
  await passo('fechar a janela termina tudo', async () => {
    ps('Get-Process fodasecode | ? MainWindowTitle | % { $_.CloseMainWindow() }');
    assert.ok(await ate(() => vivos('fodasecode.exe') === 0, 15000), 'ainda há ' + vivos('fodasecode.exe'));
    const node = ps(`Get-Process node -ErrorAction SilentlyContinue | ? Path -like '${base}*' | % Id`);
    assert.equal(node, '', 'ficaram servidores vivos');
  });
  await passo('sem erros na página', () => assert.deepEqual([...new Set(erros)], []));
}
// ---------- desinstalar ----------
await passo('desinstalar', async () => {
  const r = spawnSync(path.join(base, 'desinstalar.exe'), ['-desinstalar', '-silencioso'], { encoding: 'utf8', cwd: os.tmpdir() });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(await ate(() => !fs.existsSync(path.join(base, 'desinstalar.exe')), 30000), 'o desinstalador não se apagou');
  assert.deepEqual(
    fs.readdirSync(base).filter(f => !f.startsWith('.trinco')),
    ['dados'],
    'só devem ficar as definições',
  );
  assert.ok(!fs.existsSync(path.join(ps("[Environment]::GetFolderPath('Programs')"), 'FodaSeCode.lnk')));
  assert.equal(ps("Test-Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\FodaSeCode'"), 'False');
  assert.ok(fs.existsSync(path.join(P, 'a.txt')), 'o projeto tem de ficar');
});
srv.close();
console.log(maus ? `\n${maus} falha(s).` : '\nTudo bem.');
process.exit(maus ? 1 : 0);
