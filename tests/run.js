// Testes de ponta a ponta no navegador (Chromium via Playwright).
// Uso: node tests/run.js   (precisa do pacote "playwright" instalado)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES_MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0].split('#')[0]).replace(/^\/+/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES_MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FALHA'} ${name}${ok ? '' : '  ' + detail}`);
  if (!ok) failures++;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const state = page => page.evaluate(() => window.__estrelas.state);
const sizesByType = st => {
  const o = {};
  for (const s of st.stars) (o[s.type] = o[s.type] || new Set()).add(s.size);
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].sort()]));
};
async function typeInto(page, sel, text) {
  await page.click(sel); await page.keyboard.press('Control+a'); await page.keyboard.type(text);
  await wait(150);
}

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  const main = await ctx.newPage();
  main.on('pageerror', e => errors.push('editor: ' + e.message));
  await main.goto(base);
  await main.evaluate(() => localStorage.clear());
  await main.reload();

  // calibração
  await main.click('#calib');
  await main.fill('#m-w', '150'); await main.fill('#m-h', '84');
  await main.click('#m-apply'); await wait(200);
  let st = await state(main);
  check('calibração aplicada', st.scale.calibrated && Math.abs(st.scale.x - 1092 / 150) < 0.01, JSON.stringify(st.scale));

  // distribuição com os três tipos
  await main.fill('#r-g', '5'); await main.fill('#r-md', '6'); await main.fill('#r-p', '7');
  await main.selectOption('#r-rot', 'none');
  await main.click('#r-go'); await wait(200);
  st = await state(main);
  const count = t => st.stars.filter(s => s.type === t).length;
  check('distribui as quantidades de cada tipo', count('grande') === 5 && count('media') === 6 && count('pequena') === 7, JSON.stringify(sizesByType(st)));
  check('sem rotação deixa todas retas', st.stars.every(s => s.rot === 0));

  // cada tamanho é independente
  for (const [type, value] of [['media', '2.7'], ['pequena', '0.6'], ['grande', '3.1']]) {
    const before = sizesByType(await state(main));
    await typeInto(main, '#z-' + type, value);
    const after = sizesByType(await state(main));
    const others = Object.keys(before).filter(t => t !== type);
    check(`mudar "${type}" muda só esse tipo`,
      after[type].length === 1 && after[type][0] === +value && others.every(t => JSON.stringify(before[t]) === JSON.stringify(after[t])),
      `antes ${JSON.stringify(before)} depois ${JSON.stringify(after)}`);
  }
  st = await state(main);
  check('padrões dos tipos separados', st.types.grande.size === 3.1 && st.types.media.size === 2.7 && st.types.pequena.size === 0.6, JSON.stringify(st.types));

  // desfazer volta o tamanho do tipo
  await main.keyboard.press('Escape'); // tira o foco do campo
  await main.keyboard.press('Control+z'); await wait(150);
  st = await state(main);
  check('desfazer volta o tamanho do tipo', st.types.grande.size === 2 && sizesByType(st).grande[0] === 2, JSON.stringify(st.types));
  await main.keyboard.press('Control+y'); await wait(150);

  // janela do projetor
  const proj = await ctx.newPage();
  proj.on('pageerror', e => errors.push('projetor: ' + e.message));
  await proj.setViewportSize({ width: 1280, height: 720 });
  await proj.goto(base + '#projecao');
  await wait(700);
  check('editor vê o projetor conectado', (await main.textContent('#projStatus')).includes('1280 × 720'));
  await proj.click('#ph-x');

  // mudar tamanho no editor com o projetor aberto
  await typeInto(main, '#z-media', '1.9');
  await wait(200);
  const pst = await state(proj);
  check('projetor recebe só a mudança da média', sizesByType(pst).media[0] === 1.9 && sizesByType(pst).pequena[0] === 0.6 && sizesByType(pst).grande[0] === 3.1, JSON.stringify(sizesByType(pst)));

  // editar pelo projetor
  const nBefore = (await state(main)).stars.length;
  await proj.keyboard.press('2');
  // ponto vazio (longe de qualquer estrela), em pixels da janela do projetor
  const spot = await proj.evaluate(() => {
    const st = window.__estrelas.state;
    for (let y = 5; y < 90; y += 2) for (let x = 5; x < 160; x += 2)
      if (st.stars.every(s => Math.hypot(s.x - x, s.y - y) > 4)) return [x * st.scale.x, y * st.scale.y];
  });
  await proj.mouse.click(spot[0], spot[1]); await wait(250);
  st = await state(main);
  const added = st.stars[st.stars.length - 1];
  check('estrela colocada no projetor aparece no editor', st.stars.length === nBefore + 1 && added.type === 'media' && added.size === 1.9, JSON.stringify(added));
  await proj.keyboard.press('Delete'); await wait(250);
  check('remover no projetor remove no editor', (await state(main)).stars.length === nBefore);

  // faixa: edição na hora e bordas
  await main.click('#nb-add'); await main.keyboard.press('Escape');
  await typeInto(main, '#nb-h', '12'); await wait(150);
  let bar = (await state(main)).bars[0];
  check('altura da faixa muda enquanto digita', bar.h === 12, JSON.stringify(bar));
  const k = (await state(main)).scale.y; // px por cm na janela do projetor (tamanho real)
  await proj.keyboard.press('4');
  await proj.mouse.move(640, bar.y * k); await proj.mouse.down();
  await proj.mouse.move(640, (bar.y - 5) * k, { steps: 4 }); await proj.mouse.up(); await wait(250);
  bar = (await state(main)).bars[0];
  check('puxar a borda de cima no projetor', Math.abs(bar.h - 17) < 0.3 && Math.abs(bar.y - 75) < 0.3, JSON.stringify(bar));

  // versão diferente: aviso e nada é aplicado
  const sizeBefore = (await state(main)).types.pequena.size;
  await proj.evaluate(() => new BroadcastChannel('projetor-estrelas').postMessage({ type: 'state', from: 'proj', v: 1, S: { types: { pequena: { size: 9 } } } }));
  await wait(200);
  check('mensagem de versão diferente é ignorada', (await state(main)).types.pequena.size === sizeBefore);
  check('aviso de versão diferente aparece', await main.isVisible('#verWarn'));

  // layout antigo (sem "media" e sem tamanho por estrela) continua abrindo
  await main.evaluate(() => localStorage.setItem('projetor-estrelas-v1', JSON.stringify({
    types: { grande: { size: 2.2, color: '#8fa3b5' }, pequena: { size: 1.1, color: '#e3cfa8' } },
    board: { w: 200, h: 120 }, view: { x: -2, y: -2 },
    stars: [{ id: 'a', type: 'grande', x: 10, y: 10, rot: 0 }, { id: 'a', type: 'xyz', x: 5, y: 5 }],
  })));
  await proj.close();
  await main.reload(); await wait(200);
  st = await state(main);
  check('layout antigo: tamanhos e ids corrigidos',
    st.types.grande.size === 2.2 && st.types.media.size === 1.5 && st.types.pequena.size === 1.1 &&
    st.stars[0].size === 2.2 && st.stars[1].type === 'grande' && st.stars[0].id !== st.stars[1].id, JSON.stringify(st));

  check('sem erros de script', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  console.log(failures ? `\n${failures} falha(s)` : '\nTodos os testes passaram');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
