// Testes de ponta a ponta no navegador (Chromium via Playwright), mais os da distribuição.
// Uso: node tests/run.js           (precisa do pacote "playwright" instalado)
//      node tests/run.js colagem   (só os grupos com esse nome)
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES_MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' };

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

/* ================= ajudantes ================= */

const wait = ms => new Promise(r => setTimeout(r, ms));
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const J = JSON.stringify;
const state = page => page.evaluate(() => window.__estrelas.state);
const count = (st, t) => st.stars.filter(s => s.type === t).length;
const layout = st => J({ stars: st.stars, bars: st.bars, types: st.types });
const sizesByType = st => {
  const o = {};
  for (const s of st.stars) (o[s.type] = o[s.type] || new Set()).add(s.size);
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].sort()]));
};
async function typeInto(page, sel, text) {
  await page.click(sel); await page.keyboard.press('Control+a'); await page.keyboard.type(text);
  await wait(150);
}
const open = (page, id) => page.evaluate(i => { document.getElementById(i).open = true; }, id);
// imagem inteira do canvas, para comparar antes e depois
const picture = page => page.evaluate(() => document.getElementById('cv').toDataURL());
// caixa dos pixels acesos dentro de uma região, em pixels CSS
const lit = (page, x, y, w, h) => page.evaluate(([x, y, w, h]) => {
  const cv = document.getElementById('cv'), k = cv.width / innerWidth, W = Math.round(w * k), H = Math.round(h * k);
  const d = cv.getContext('2d').getImageData(Math.round(x * k), Math.round(y * k), W, H).data;
  let x0 = W, x1 = -1, y0 = H, y1 = -1, n = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const o = (j * W + i) * 4;
    if (d[o] + d[o + 1] + d[o + 2] < 60) continue;
    n++; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
  }
  return { n, x: x + x0 / k, y: y + y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k };
}, [x, y, w, h]);
// começo e fim de um traço ao longo de uma linha, em frações de pixel (usa a suavização das bordas)
const edges = (page, x, y, length, vertical = false) => page.evaluate(([x, y, length, vertical]) => {
  const x0 = Math.round(x), y0 = Math.round(y), n = Math.round(length);
  const d = document.getElementById('cv').getContext('2d').getImageData(x0, y0, vertical ? 1 : n, vertical ? n : 1).data;
  const on = []; for (let i = 0; i < n; i++) if (d[i * 4]) on.push([i, d[i * 4] / 255]);
  if (!on.length) return null;
  const [a, va] = on[0], [b, vb] = on[on.length - 1], from = vertical ? y0 : x0;
  return { from: from + a + 1 - va, to: from + b + vb };
}, [x, y, length, vertical]);
const pixel = (page, x, y) => page.evaluate(([x, y]) => {
  const cv = document.getElementById('cv'), k = cv.width / innerWidth;
  return [...cv.getContext('2d').getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].slice(0, 3).join();
}, [x, y]);
// posição de um ponto da parede (cm) na tela do editor
const onEditor = (page, x, y) => page.evaluate(async ([x, y]) => {
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); // espera a prévia se reenquadrar
  const { state: { scale }, view: { cam: c } } = window.__estrelas;
  return [(x - c.x) * scale.x * c.z, (y - c.y) * scale.y * c.z];
}, [x, y]);

const PROJ = { width: 1280, height: 720 };
// calibração usada nos testes: 1024 x 576 px do retângulo = 160 x 90 cm, ou seja, 6,4 px/cm (área de 200 x 112,5 cm)
async function calibrate(main, a = '160', b = '90') {
  await open(main, 'sec-calib');
  await main.click(await main.isVisible('#calib') ? '#calib' : '#calRedo');
  await main.click('#m-start');
  await main.fill('#m-w', a); await main.fill('#m-h', b);
  await main.click('#m-apply'); await main.click('#q-ok');
  await wait(150);
}

/* ================= grupos ================= */

const groups = {
  async 'tamanhos e desfazer'({ start, check }) {
    const main = await start();
    await main.fill('#r-g', '5'); await main.fill('#r-md', '6'); await main.fill('#r-p', '7');
    await calibrate(main);
    await main.uncheck('#r-rot');
    await main.click('#r-go'); await wait(200);
    let st = await state(main);
    check('distribui as quantidades de cada tipo', count(st, 'grande') === 5 && count(st, 'media') === 6 && count(st, 'pequena') === 7, J(sizesByType(st)));
    check('sem rotação deixa todas retas', st.stars.every(s => s.rot === 0));

    for (const [type, value] of [['media', '2.7'], ['pequena', '0,6'], ['grande', '3.1']]) {
      const before = sizesByType(await state(main));
      await typeInto(main, '#z-' + type, value);
      const after = sizesByType(await state(main)), others = Object.keys(before).filter(t => t !== type);
      check(`mudar "${type}" para ${value} muda só esse tipo`,
        after[type].length === 1 && after[type][0] === +value.replace(',', '.') && others.every(t => J(before[t]) === J(after[t])), `antes ${J(before)} depois ${J(after)}`);
    }
    st = await state(main);
    check('padrões dos tipos separados', st.types.grande.size === 3.1 && st.types.media.size === 2.7 && st.types.pequena.size === 0.6, J(st.types));
    await main.keyboard.press('Escape'); await wait(100);
    check('campo mostra a medida com vírgula', await main.inputValue('#z-grande') === '3,1' && await main.inputValue('#z-pequena') === '0,6');

    await main.keyboard.press('Control+z'); await wait(150);
    st = await state(main);
    check('desfazer volta o tamanho do tipo', st.types.grande.size === 2 && sizesByType(st).grande[0] === 2, J(st.types));
    await main.keyboard.press('Control+y'); await wait(150);
    check('refazer aplica de novo', (await state(main)).types.grande.size === 3.1);
  },

  async 'calibração guiada'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    check('começa sem calibração, com aviso vermelho', await main.textContent('#calState') === 'Não calibrado' && await main.evaluate(() => document.getElementById('calState').classList.contains('none')));
    await main.click('#calib'); await wait(80);
    check('etapa 1: instruções e tela do projetor como referência', await main.locator('.checks li').count() === 5 && (await main.textContent('#prepTarget')).includes('1280 × 720'));
    check('etapa 1: o projetor continua no desenho', await proj.evaluate(() => window.__estrelas.view.wall.mode) === 'normal');

    await main.click('#m-start'); await wait(250);
    const a = await edges(proj, 100, 200, 1053), b = await edges(proj, 400, 71, 600, true);
    check('etapa 2: retângulo de 80% no projetor, exato por fora das linhas', J(a) === J({ from: 128, to: 1152 }) && J(b) === J({ from: 72, to: 648 }), J({ a, b }));
    check('etapa 2: campos acessíveis no notebook', await main.isVisible('#m-w') && await main.isVisible('#m-h') && !(await proj.isVisible('#wizard')));

    const error = async () => (await main.isVisible('#m-note')) ? main.textContent('#m-note') : '';
    await main.click('#m-apply'); await wait(80);
    check('campo vazio é recusado', (await error()).includes('Informe a largura A') && !(await state(main)).scale.calibrated);
    await main.fill('#m-w', 'abc'); await main.fill('#m-h', '90'); await main.click('#m-apply'); await wait(80);
    check('texto é recusado', (await error()).includes('Informe a largura A'));
    await main.fill('#m-w', '1,6'); await main.click('#m-apply'); await wait(80);
    check('medida em metros é recusada', (await error()).includes('150 cm'));
    await main.fill('#m-w', '90'); await main.fill('#m-h', '160'); await main.click('#m-apply'); await wait(80);
    check('A e B trocadas são recusadas', (await error()).includes('trocadas') && !(await state(main)).scale.calibrated, await error());
    await main.fill('#m-w', '160'); await main.fill('#m-h', '85'); await wait(80);
    check('escalas diferentes geram aviso, sem impedir', /diferem \d/.test(await error()), await error());

    await main.click('#m-back'); await wait(80);
    check('voltar leva à etapa 1', await main.isVisible('#m-start') && await proj.evaluate(() => window.__estrelas.view.wall.mode) === 'normal');
    await main.click('#m-start');
    await main.fill('#m-w', '160,5'); await main.fill('#m-h', '90.3'); await main.click('#m-apply'); await wait(250);
    let st = await state(main);
    check('aceita vírgula e ponto, com escala por eixo', near(st.scale.x, 1024 / 160.5, 1e-9) && near(st.scale.y, 576 / 90.3, 1e-9), J(st.scale));

    // etapa 3: os cinco quadrados, medidos em pixels no projetor
    const squares = await main.evaluate(() => window.__estrelas.checkSquares());
    let exact = squares.length === 5;
    for (const q of squares) {
      const { x: kx, y: ky } = st.scale, a = await edges(proj, q.x * kx - 8, (q.y + 2) * ky, 10 * kx + 16), b = await edges(proj, (q.x + 1) * kx, q.y * ky - 8, 10 * ky + 16, true);
      // 0,2 mm de tolerância
      if (!near((a.to - a.from) / kx, 10, 0.02) || !near((b.to - b.from) / ky, 10, 0.02)) { exact = false; console.log(q, a, b); }
    }
    check('etapa 3: cinco quadrados de 10 × 10 cm no projetor', exact, J(squares));
    const area = await main.evaluate(() => window.__estrelas.board());
    const inside = q => q.x >= 0 && q.y >= 0 && q.x + 10 <= area.w && q.y + 10 <= area.h;
    check('etapa 3: quatro cantos e centro', squares.every(inside) && near(squares[2].x + 5, area.w / 2, 0.1) && squares[0].x < area.w * .1 && squares[4].y > area.h * .7, J(squares));
    check('etapa 3: três botões', await main.isVisible('#q-redo') && await main.isVisible('#q-stars') && await main.isVisible('#q-ok'));
    await main.click('#q-redo'); await wait(80);
    check('refazer volta à medição com os valores anteriores', await main.inputValue('#m-w') === '160,5');
    await main.fill('#m-w', '160'); await main.fill('#m-h', '90'); await main.click('#m-apply'); await main.click('#q-ok'); await wait(200);

    check('ao confirmar, o projetor volta ao desenho', await proj.evaluate(() => window.__estrelas.view.wall.mode) === 'normal' && !(await main.isVisible('#wizard')));
    check('estado verde e resumo da área', await main.textContent('#calState') === 'Calibrado' && await main.textContent('#cal-w') === '200,0 cm' && await main.textContent('#cal-h') === '112,5 cm' && await main.textContent('#cal-res') === '1280 × 720 px');
    check('a prévia do notebook passa a usar a área calibrada', J(await main.evaluate(() => window.__estrelas.board())) === J({ w: 200, h: 112.5 }));
    await wait(900);
    check('seção recolhe sozinha e mantém o indicador visível', !(await main.evaluate(() => document.getElementById('sec-calib').open)) && await main.isVisible('#calState'));

    // sem o projetor e com outra janela, a área calibrada continua a mesma
    await proj.close(); await wait(200);
    await main.setViewportSize({ width: 1500, height: 900 }); await main.reload(); await wait(250);
    check('calibração salva no navegador', (await state(main)).scale.calibrated && J(await main.evaluate(() => window.__estrelas.board())) === J({ w: 200, h: 112.5 }));
    await open(main, 'sec-help'); await main.click('#calibReset'); await wait(150);
    check('apagar a calibração volta ao vermelho', await main.textContent('#calState') === 'Não calibrado');
  },

  async 'avisos da calibração'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    await calibrate(main); await wait(900);
    const status = () => main.evaluate(() => window.__estrelas.calibStatus());
    check('sem mudanças: calibrado', (await status()).state === 'ok');
    await proj.setViewportSize({ width: 1000, height: 600 }); await wait(1000);
    check('janela do projetor menor: verificar', (await status()).issues.join().includes('mudou de tamanho: de 1280 × 720 para 1000 × 600'), J(await status()));
    check('aviso amarelo, com a seção aberta e o motivo', await main.textContent('#calState') === 'Verificar calibração' && await main.isVisible('#calIssues') && (await main.textContent('#toast')).startsWith('Verifique a calibração'));
    await proj.setViewportSize(PROJ); await wait(300);
    check('voltando ao tamanho de antes, o aviso some', (await status()).state === 'ok');

    // no navegador de verdade, mudar a escala do sistema muda também a largura externa da janela
    await proj.evaluate(() => Object.defineProperty(window, 'outerWidth', { get: () => innerWidth, configurable: true }));
    const cdp = await proj.context().newCDPSession(proj);
    const screen = (width, height, deviceScaleFactor) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    await screen(1024, 576, 1.25); await wait(400);
    check('escala de exibição diferente: verificar', (await status()).issues.join().includes('escala de exibição da tela mudou de 100% para 125%'), J(await status()));
    await screen(1280, 720, 1); await wait(300);
    await proj.evaluate(() => { Object.defineProperty(window, 'outerWidth', { value: innerWidth * 1.1, configurable: true }); Object.defineProperty(window, 'devicePixelRatio', { value: 1.1, configurable: true }); dispatchEvent(new Event('resize')); });
    await wait(300);
    check('zoom do navegador diferente: verificar', (await status()).issues.join().includes('zoom do navegador mudou de 100% para 110%'), J(await status()));
    await proj.reload(); await wait(400);
    check('recarregar o projetor sem zoom: calibrado de novo', (await status()).state === 'ok', J(await status()));

    // entrar em tela cheia sem mudar o tamanho não atrapalha; conferir aceita as condições novas
    await proj.setViewportSize({ width: 1200, height: 700 }); await wait(900);
    const before = (await state(main)).scale;
    await main.click('#calCheck'); await wait(200);
    check('conferir mostra só os quadrados, sem medir de novo', await main.isVisible('#q-ok') && await proj.evaluate(() => window.__estrelas.view.wall.mode) === 'squares');
    await main.click('#q-ok'); await wait(200);
    const after = (await state(main)).scale;
    check('confirmar mantém a escala e aceita a tela atual', (await status()).state === 'ok' && after.x === before.x && after.y === before.y && after.ref.W === 1200);
    await main.click('#calRedo'); await main.click('#m-start'); await proj.close(); await wait(250);
    check('fechar o projetor durante a medição volta à etapa 1', await main.isVisible('#m-start') && !(await main.evaluate(() => document.body.classList.contains('real'))));
  },

  async 'teste com estrelas reais'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    await main.click('#testSizes'); await wait(100);
    check('sem calibração, leva à calibração primeiro', await main.isVisible('#m-start'));
    await main.click('#wizClose');
    await calibrate(main);
    await main.click('#r-go'); await wait(500);
    const s0 = (await state(main)).stars[0]; // uma estrela com tamanho próprio
    await main.mouse.click(...await onEditor(main, s0.x, s0.y)); await typeInto(main, '#s-z', '2,4'); await main.keyboard.press('Escape');
    const before = layout(await state(main));
    await main.click('#testSizes'); await wait(200);

    const width = async i => { // largura desenhada da estrela i (0 grande, 1 média, 2 pequena), em cm
      const k = 6.4, x = (100 + (i - 1) * 20) * k, b = await lit(proj, x - 30, 112.5 * .42 * k - 12, 60, 24);
      return b.w / k;
    };
    const sizes = [await width(0), await width(1), await width(2)];
    const cfg = (await state(main)).types, want = [cfg.grande.size, cfg.media.size, cfg.pequena.size];
    check('projeta uma estrela de cada tamanho configurado', sizes.every((v, i) => near(v, want[i], 0.33)), `${sizes} x ${want}`);
    check('começa pelo contorno', await main.evaluate(() => document.getElementById('v-outline').classList.contains('on')));
    const outline = await lit(proj, 480, 290, 60, 26);
    await main.click('#v-fill'); await wait(200);
    const filled = await lit(proj, 480, 290, 60, 26);
    check('alterna para preenchida, com a mesma medida', filled.n > outline.n && near(filled.w, outline.w, 1), J({ outline, filled }));
    await main.fill('#v-grande', '6,5'); await wait(200);
    const big = await lit(proj, (100 - 26) * 6.4 - 40, 112.5 * .42 * 6.4 - 30, 80, 60);
    check('mudar o tamanho atualiza a projeção na hora', near(big.w / 6.4, 6.5, 0.33), String(big.w / 6.4));
    check('o desenho da parede não muda durante o teste', layout(await state(main)) === before);
    await main.click('#v-cancel'); await wait(150);
    check('voltar à edição descarta os tamanhos do teste', layout(await state(main)) === before && await proj.evaluate(() => window.__estrelas.view.wall.mode) === 'normal');

    await main.click('#testSizes'); await main.fill('#v-media', '1.8'); await main.click('#v-ok'); await wait(200);
    let st = await state(main);
    check('confirmar muda só o tamanho alterado', st.types.media.size === 1.8 && J(sizesByType(st).media) === '[1.8]' && J(sizesByType(st).grande) === J(sizesByType(JSON.parse(before)).grande));
    check('posições preservadas', J(st.stars.map(s => [s.x, s.y])) === J(JSON.parse(before).stars.map(s => [s.x, s.y])));
    await main.keyboard.press('Control+z'); await wait(150);
    check('desfazer volta os tamanhos de antes do teste', layout(await state(main)) === before);
  },

  async 'independência entre notebook e projetor'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    await calibrate(main); await wait(900);
    await open(main, 'sec-bars'); await main.click('#nb-add'); await main.keyboard.press('Escape');
    await main.click('#r-go'); await wait(500);
    const wall = await picture(proj), z = () => main.evaluate(() => window.__estrelas.view.cam.z), z0 = await z();
    const same = async name => { await wait(200); check(`${name} não muda a parede`, await picture(proj) === wall); };

    await main.click('#z-in'); await main.click('#z-in'); await same('zoom da prévia');
    check('o zoom da prévia mudou no notebook', await z() > z0);
    await main.mouse.move(500, 400); await main.keyboard.press('4'); await main.mouse.wheel(0, -200); await same('roda do mouse na prévia');
    await main.mouse.move(500, 60); await main.mouse.down({ button: 'right' }); await main.mouse.move(420, 140, { steps: 3 }); await main.mouse.up({ button: 'right' }); await same('mover a vista');
    const center = () => main.evaluate(() => { const { cam } = window.__estrelas.view, p = document.getElementById('panel').offsetWidth; return cam.x + (innerWidth - p) / 2 / (window.__estrelas.state.scale.x * cam.z); });
    const c0 = await center(), zoom = await z();
    await main.click('#toggle'); await same('fechar o painel');
    check('fechar o painel mantém o centro e o zoom da prévia', near(await center(), c0, 0.01) && await z() === zoom, `${c0} -> ${await center()}`);
    await main.click('#toggle'); await same('abrir o painel');
    await main.click('#z-fit'); await main.click('#toggle'); await wait(150);
    const fit = await onEditor(main, 200, 0);
    check('enquadrada, a prévia continua enquadrada sem o painel', await z() > z0 && fit[0] <= 1366 && (await onEditor(main, 0, 112.5))[1] <= 734, J(fit));
    await main.click('#toggle');
    await main.setViewportSize({ width: 1000, height: 700 }); await same('redimensionar o editor');
    await main.setViewportSize({ width: 1366, height: 768 });
    for (const id of ['stars', 'bars', 'dist', 'show']) await main.click(`#sec-${id} summary`);
    await same('abrir e fechar seções');
    await main.click('#z-real'); await wait(100);
    check('"Tamanho real" põe a prévia em 100%', await main.textContent('#z-txt') === '100%'); await same('zoom de 100%');
    await main.keyboard.press('p'); await same('prévia da parede');
  },

  async 'distribuição'({ start, check }) {
    const main = await start();
    await main.click('#r-go'); await wait(500);
    let note = await main.textContent('#distNote'), st = await state(main);
    check('sem espaço: informa quantas entraram, quantas ficaram de fora e sugere ajustes',
      note.includes(`${st.stars.length} de 80 estrelas posicionadas`) && note.includes(`Ficaram de fora ${80 - st.stars.length}`) && note.includes('Calibre o projetor') && note.includes('distância mínima de até'), note);
    await main.keyboard.press('Control+z');
    await calibrate(main);
    await open(main, 'sec-bars'); await main.click('#nb-add'); await main.keyboard.press('Escape');

    await main.fill('#r-g', '12'); await main.fill('#r-md', '13'); await main.fill('#r-p', '25');
    check('total calculado enquanto digita', await main.textContent('#r-total') === '50');
    await main.fill('#r-d', '5,5'); await main.fill('#r-m', '4'); await main.click('#r-go'); await wait(500);
    st = await state(main);
    const R = s => s.size / (2 * Math.sin(72 * Math.PI / 180)), bar = st.bars[0], area = await main.evaluate(() => window.__estrelas.board());
    const obeys = stars => stars.every((a, i) => stars.slice(0, i).every(b => Math.hypot(a.x - b.x, a.y - b.y) - R(a) - R(b) >= 5.5 - 1e-6) &&
      a.x - R(a) >= 4 - 1e-6 && a.y - R(a) >= 4 - 1e-6 && a.x + R(a) <= area.w - 4 + 1e-6 && a.y + R(a) <= area.h - 4 + 1e-6 &&
      (a.y + R(a) <= bar.y || a.y - R(a) >= bar.y + bar.h));
    check('quantidades, distância com vírgula, margem e faixa respeitadas', st.stars.length === 50 && obeys(st.stars) && await main.isHidden('#distNote'), J(st.stars.length));
    check('rotação aleatória ligada', new Set(st.stars.map(s => s.rot)).size > 10);
    check('barra inferior com as quantidades', (await main.textContent('#counts')).replace(/\s+/g, ' ') === '50 estrelasG: 12M: 13P: 25', await main.textContent('#counts'));

    const first = J(st.stars.map(s => [s.x, s.y]));
    await main.click('#r-new'); await wait(500);
    st = await state(main);
    const second = J(st.stars.map(s => [s.x, s.y]));
    check('gerar nova versão: um clique, outra distribuição, mesmas regras', second !== first && st.stars.length === 50 && obeys(st.stars) && await main.inputValue('#r-g') === '12');
    await main.keyboard.press('Control+z'); await wait(150);
    check('desfazer volta à distribuição anterior', J((await state(main)).stars.map(s => [s.x, s.y])) === first);
    await main.keyboard.press('Control+y'); await wait(150);
    check('refazer traz a nova de volta', J((await state(main)).stars.map(s => [s.x, s.y])) === second);

    // sem substituir: as novas se somam; "nova versão" troca só a última leva
    await main.uncheck('#r-rep');
    await main.fill('#r-g', '2'); await main.fill('#r-md', '3'); await main.fill('#r-p', '4'); await main.fill('#r-d', '3');
    await main.click('#r-go'); await wait(400);
    st = await state(main);
    const kept = J(st.stars.slice(0, 50).map(s => s.id)), extra = J(st.stars.slice(50).map(s => s.id));
    check('sem substituir, soma às atuais', st.stars.length === 59);
    await main.click('#r-new'); await wait(400);
    st = await state(main);
    check('sem substituir, nova versão troca só a última distribuição', st.stars.length === 59 && J(st.stars.slice(0, 50).map(s => s.id)) === kept && J(st.stars.slice(50).map(s => s.id)) !== extra);

    await main.fill('#r-g', '5000'); await main.press('#r-g', 'Tab');
    check('quantidade fora do limite é corrigida à vista', await main.inputValue('#r-g') === '999');
    await main.fill('#r-g', '7'); await main.uncheck('#r-even'); await wait(50);
    await main.reload(); await wait(250);
    check('últimas configurações lembradas', await main.inputValue('#r-g') === '7' && await main.inputValue('#r-d') === '3' && !(await main.isChecked('#r-even')) && !(await main.isChecked('#r-rep')) && await main.textContent('#r-total') === '14');
    await main.evaluate(() => localStorage.setItem('projetor-estrelas-dist', JSON.stringify({ 'r-g': '9', 'r-d': '6', 'r-rot': 'none' })));
    await main.reload(); await wait(200);
    check('configurações da versão anterior continuam valendo', await main.inputValue('#r-g') === '9' && !(await main.isChecked('#r-rot')));
  },

  async 'seções e propriedades'({ start, check }) {
    const main = await start();
    await calibrate(main); await wait(900);
    const isOpen = id => main.evaluate(i => document.getElementById(i).open, id);
    for (const id of ['sec-stars', 'sec-bars', 'sec-dist', 'sec-show']) {
      const before = await isOpen(id); await main.click(`#${id} summary`);
      check(`seção ${id} abre e fecha`, await isOpen(id) !== before);
    }
    const saved = [await isOpen('sec-stars'), await isOpen('sec-bars'), await isOpen('sec-dist'), await isOpen('sec-show')];
    await wait(100); await main.reload(); await wait(200);
    check('seções lembradas ao recarregar', J([await isOpen('sec-stars'), await isOpen('sec-bars'), await isOpen('sec-dist'), await isOpen('sec-show')]) === J(saved));
    check('ferramentas sempre visíveis', await main.locator('#tools button').count() === 4 && await main.isVisible('#t-grande'));
    await main.keyboard.press('h'); check('H recolhe o painel inteiro', await main.isHidden('#panel') && await main.isVisible('#topbar') && await main.isVisible('#statusbar'));
    await main.keyboard.press('h'); check('H mostra de novo', await main.isVisible('#panel'));

    // estrela
    await main.keyboard.press('2');
    await main.mouse.click(...await onEditor(main, 50, 40)); await wait(150);
    let st = await state(main), s = st.stars[0];
    check('atalho 2 e clique colocam uma média', st.stars.length === 1 && s.type === 'media' && near(s.x, 50, .3) && near(s.y, 40, .3), J(st.stars));
    check('painel da estrela aparece com as propriedades', await main.isVisible('#ctxStar') && await main.inputValue('#s-type') === 'media' && await main.inputValue('#s-z') === '1,5');
    await typeInto(main, '#s-x', '60,5'); await typeInto(main, '#s-r', '15'); await main.selectOption('#s-type', 'grande'); await wait(150);
    s = (await state(main)).stars[0];
    check('tipo, rotação e posição mudam na hora', s.x === 60.5 && s.rot === 15 && s.type === 'grande' && s.size === 2, J(s));
    await main.click('#s-dup'); await wait(120); check('duplicar', (await state(main)).stars.length === 2);
    await main.click('#s-del'); await wait(120); check('excluir', (await state(main)).stars.length === 1 && await main.isHidden('#ctxStar'));
    await main.keyboard.press('4');
    await main.mouse.click(...await onEditor(main, 60.5, 40)); await wait(120);
    check('selecionar mostra o painel de novo', await main.isVisible('#ctxStar'));
    await main.mouse.click(...await onEditor(main, 120, 90)); await wait(120);
    check('clicar em área vazia oculta o painel', await main.isHidden('#ctxStar'));
    // estrela embaixo do cartão: ele muda de lado
    await main.keyboard.press('1'); await main.mouse.click(...await onEditor(main, 185, 15)); await wait(150);
    const card = await main.locator('#ctxStar').boundingBox(), at = await onEditor(main, 185, 15);
    check('o painel não cobre a estrela selecionada', card.x > at[0] || card.x + card.width < at[0], J({ card, at }));
    await main.keyboard.press('Delete');

    // faixa
    await main.keyboard.press('b'); await wait(150);
    check('painel da faixa', await main.isVisible('#ctxBar') && parseFloat((await main.inputValue('#f-w')).replace(',', '.')) === await main.evaluate(() => window.__estrelas.board().w) && await main.inputValue('#f-h') === '7,0');
    await typeInto(main, '#f-w', '50'); await typeInto(main, '#f-h', '9,5'); await typeInto(main, '#f-x', '20'); await typeInto(main, '#f-y', '30');
    await main.fill('#f-c', '#ff8800'); await wait(150);
    let bar = (await state(main)).bars[0];
    check('largura, altura, posição e cor da faixa', J([bar.w, bar.h, bar.x, bar.y, bar.color]) === J([50, 9.5, 20, 30, '#ff8800']), J(bar));
    await main.click('#f-dup'); await wait(120); check('duplicar faixa', (await state(main)).bars.length === 2);
    await main.click('#f-del'); await wait(120); check('excluir faixa', (await state(main)).bars.length === 1);

    // travar
    await main.evaluate(() => { document.getElementById('sec-show').open = true; }); await main.check('#o-lock');
    const before = layout(await state(main)), p = await onEditor(main, 40, 35);
    await main.mouse.move(...p); await main.mouse.down(); await main.mouse.move(p[0] + 80, p[1] + 50, { steps: 3 }); await main.mouse.up();
    await main.keyboard.press('Delete'); await main.keyboard.press('ArrowLeft'); await wait(150);
    check('travado: não move nem apaga, e as propriedades ficam só para leitura', layout(await state(main)) === before && await main.isVisible('#ctxBar') && await main.isDisabled('#f-del') && await main.isDisabled('#f-x'));
  },

  async 'prévia da parede'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    await calibrate(main);
    await open(main, 'sec-bars'); await main.click('#nb-add'); await main.keyboard.press('Escape');
    await main.click('#r-go'); await wait(500);
    await open(main, 'sec-show'); await main.check('#o-grid'); await main.check('#o-num'); await main.check('#o-outline'); await wait(200);
    check('cor da parede escondida fora da prévia', await main.isHidden('#o-wall'));
    await main.click('#z-in'); await main.click('#z-in'); await wait(100);
    const wall = await picture(proj), cam = J(await main.evaluate(() => window.__estrelas.view.cam)), before = layout(await state(main));
    await main.check('#o-preview'); await main.fill('#o-wall', '#336699'); await wait(200);
    const [x, y] = await onEditor(main, 0.4, 0.4), [x1, y1] = await onEditor(main, 200, 112.5);
    check('fundo na cor escolhida, sem borda nem grade', await pixel(main, x, y) === '51,102,153' && await pixel(main, ...await onEditor(main, 0.1, 60)) === '51,102,153');
    check('parede inteira enquadrada', x > 0 && y > 48 && x1 < 1062 && y1 < 734, J([x, y, x1, y1]));
    const s = (await state(main)).stars[0], c = (await state(main)).types[s.type].color;
    const rgb = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).join();
    check('estrelas preenchidas com a cor do adesivo', await pixel(main, ...await onEditor(main, s.x, s.y)) === rgb);
    check('projetor continua igual, com fundo preto', await picture(proj) === wall);
    await main.keyboard.press('1'); await main.mouse.click(...await onEditor(main, 100, 40)); await main.keyboard.press('Delete'); await wait(120);
    check('na prévia não se edita sem querer', layout(await state(main)) === before);
    await main.click('#r-new'); await wait(500);
    check('dá para gerar nova versão vendo a prévia', layout(await state(main)) !== before && await main.isChecked('#o-preview'));
    await main.click('#previewExit'); await wait(120);
    check('voltar à edição restaura o enquadramento', J(await main.evaluate(() => window.__estrelas.view.cam)) === cam && await main.isHidden('#o-wall'));
    await main.keyboard.press('p'); await wait(100); check('P alterna', await main.isVisible('#previewExit'));
    await main.keyboard.press('Escape'); await wait(100); check('Esc volta à edição', await main.isHidden('#previewExit'));
  },

  async 'modo de colagem'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    await calibrate(main);
    await open(main, 'sec-bars'); await main.click('#nb-add'); await main.keyboard.press('Escape');
    await main.click('#r-go'); await wait(500);
    await open(main, 'sec-show'); await main.check('#o-grid'); await main.check('#o-num');
    const st = await state(main), k = st.scale.x, one = t => st.stars.find(s => s.type === t);
    await main.keyboard.press('4'); await main.mouse.click(...await onEditor(main, one('grande').x, one('grande').y)); await wait(200);
    const normal = await picture(proj), before = layout(await state(main)), show = J((await state(main)).show);
    const shines = async s => (await lit(proj, s.x * k - 3, s.y * k - 3, 6, 6)).n > 0;
    const visible = async () => [await shines(one('grande')), await shines(one('media')), await shines(one('pequena')), (await lit(proj, 100, st.bars[0].y * k + 5, 20, 20)).n > 0].map(Number).join('');

    await main.click('#paste'); await wait(250);
    check('mostra todas as estrelas e as faixas', await visible() === '1111');
    check('sem borda, grade, numeração nem seleção no projetor', (await lit(proj, 0, 0, 1280, 3)).n === 0 && (await lit(proj, 10 * k - 2, 0, 4, 12)).n === 0 &&
      (await lit(proj, one('grande').x * k - 14, one('grande').y * k - 14, 28, 28)).w <= 2.2 * k + 1);
    for (const [type, want] of [['grande', '1001'], ['media', '0101'], ['pequena', '0011'], ['todas', '1111']]) {
      await main.click(`[data-filter=${type}]`); await wait(200);
      check(`filtro "${type}"`, await visible() === want, await visible());
    }
    await main.click('[data-filter=media]'); await main.uncheck('#pasteBars'); await wait(200);
    check('faixas podem ser ocultadas à parte', await visible() === '0100');
    check('no notebook as escondidas continuam apagadas ao fundo', (await lit(main, ...(await onEditor(main, 100, st.bars[0].y + 2)), 3, 3)).n > 0);
    const m = await lit(proj, one('media').x * k - 10, one('media').y * k - 10, 20, 20);
    check('escala preservada', near(m.w / k, 1.5, 0.25), String(m.w / k));

    // nada muda, nem pelo notebook nem pelo projetor
    for (const page of [main, proj]) {
      const at = page === main ? await onEditor(main, one('media').x, one('media').y) : [one('media').x * k, one('media').y * k];
      await page.mouse.move(...at); await page.mouse.down(); await page.mouse.move(at[0] + 60, at[1] + 40, { steps: 3 }); await page.mouse.up();
      for (const key of ['1', 'Delete', 'b', 'r', 'g', 'ArrowUp', 'Control+z', 'p']) await page.keyboard.press(key);
      await page.mouse.click(300, 300);
    }
    await wait(250);
    check('nada se move nem se apaga', layout(await state(main)) === before && layout(await state(proj)) === before && J((await state(main)).show) === show);
    check('controles de edição bloqueados', await main.evaluate(() => ['sec-stars', 'sec-bars', 'sec-dist', 'sec-show', 'tools'].every(i => document.getElementById(i).inert)) && await main.isDisabled('#undo') && await main.isDisabled('#f-load'));

    await wait(300); await main.reload(); await wait(500);
    check('recarregar o notebook não tira o projetor da colagem', await visible() === '0100');
    await main.click('#pasteExit'); await wait(250);
    check('sair restaura exibição e bloqueio de antes', J((await state(main)).show) === show && !(await main.evaluate(() => document.getElementById('sec-dist').inert)));
    await main.keyboard.press('4'); await main.mouse.click(...await onEditor(main, one('grande').x, one('grande').y)); await wait(250);
    check('o projetor volta a ficar exatamente como estava', await picture(proj) === normal);
  },

  async 'sincronização e faixas'({ start, startProjector, check }) {
    const main = await start(), proj = await startProjector();
    check('editor vê o projetor conectado', (await main.textContent('#projStatus')).includes('1280 × 720'));
    await calibrate(main);
    await main.fill('#r-g', '5'); await main.fill('#r-md', '6'); await main.fill('#r-p', '7'); await main.click('#r-go'); await wait(400);
    await typeInto(main, '#z-media', '1.9');
    check('projetor recebe só a mudança da média', sizesByType(await state(proj)).media[0] === 1.9 && sizesByType(await state(proj)).grande[0] === 2, J(sizesByType(await state(proj))));

    const before = (await state(main)).stars.length;
    await proj.keyboard.press('2');
    const spot = await proj.evaluate(() => {
      const st = window.__estrelas.state;
      for (let y = 5; y < 90; y += 2) for (let x = 5; x < 160; x += 2)
        if (st.stars.every(s => Math.hypot(s.x - x, s.y - y) > 4)) return [x * st.scale.x, y * st.scale.y];
    });
    await proj.mouse.click(spot[0], spot[1]); await wait(250);
    let st = await state(main);
    const added = st.stars[st.stars.length - 1];
    check('estrela colocada no projetor aparece no editor', st.stars.length === before + 1 && added.type === 'media' && added.size === 1.9, J(added));
    await proj.keyboard.press('Delete'); await wait(250);
    check('remover no projetor remove no editor', (await state(main)).stars.length === before);

    await open(main, 'sec-bars'); await main.click('#nb-add'); await main.keyboard.press('Escape');
    await typeInto(main, '#nb-h', '12');
    let bar = (await state(main)).bars[0];
    check('altura da faixa muda enquanto digita', bar.h === 12, J(bar));
    const k = (await state(main)).scale.y;
    await proj.keyboard.press('4');
    await proj.mouse.move(640, bar.y * k); await proj.mouse.down();
    await proj.mouse.move(640, (bar.y - 5) * k, { steps: 4 }); await proj.mouse.up(); await wait(250);
    bar = (await state(main)).bars[0];
    check('puxar a borda de cima no projetor', near(bar.h, 17, 0.3) && near(bar.y, 75, 0.3), J(bar));

    const zoomed = await proj.evaluate(() => { const e = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, cancelable: true, bubbles: true }); document.getElementById('cv').dispatchEvent(e); return e.defaultPrevented; });
    check('Ctrl + roda não dá zoom no navegador do projetor', zoomed);

    const size = (await state(main)).types.pequena.size;
    await proj.evaluate(() => new BroadcastChannel('projetor-estrelas').postMessage({ type: 'state', from: 'proj', v: 1, S: { types: { pequena: { size: 9 } } } }));
    await wait(200);
    check('mensagem de versão diferente é ignorada, com aviso', (await state(main)).types.pequena.size === size && await main.isVisible('#verWarn'));

    // projetor fechado e aberto de novo recebe o desenho atual
    await proj.close(); await wait(150);
    check('editor percebe o projetor fechado', (await main.textContent('#projStatus')) === 'Projetor não conectado');
    const again = await startProjector();
    check('projetor reaberto recebe o desenho', layout(await state(again)) === layout(await state(main)));
  },

  async 'arquivos e projetos antigos'({ start, check }) {
    const main = await start();
    // layout da primeira versão: sem "media", sem tamanho por estrela, com calibração sem referência
    const old = { types: { grande: { size: 2.2, color: '#8fa3b5' }, pequena: { size: 1.1, color: '#e3cfa8' } }, scale: { x: 5, y: 5, dpr: 1, calibrated: true },
      board: { w: 200, h: 120 }, view: { x: -2, y: -2 }, show: { border: false, test: true },
      stars: [{ id: 'a', type: 'grande', x: 10, y: 10, rot: 0 }, { id: 'a', type: 'xyz', x: 5, y: 5 }] };
    await main.evaluate(o => localStorage.setItem('projetor-estrelas-v1', JSON.stringify(o)), old);
    await main.reload(); await wait(250);
    let st = await state(main);
    check('layout antigo: tamanhos e ids corrigidos',
      st.types.grande.size === 2.2 && st.types.media.size === 1.5 && st.types.pequena.size === 1.1 && st.stars[0].size === 2.2 && st.stars[1].type === 'grande' && st.stars[0].id !== st.stars[1].id && !st.show.border, J(st));
    check('calibração antiga continua valendo, com pedido de conferência', st.scale.x === 5 && await main.textContent('#calState') === 'Verificar calibração');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estrelas-')), file = (name, text) => { const p = path.join(dir, name); fs.writeFileSync(p, text); return p; };
    await main.evaluate(() => localStorage.clear()); await main.reload(); await wait(200);
    await main.setInputFiles('#file', file('antigo.json', J({ app: 'projetor-estrelas', version: 8, ...old }))); await wait(250);
    st = await state(main);
    check('abre JSON antigo (sem calibração aqui, usa a do arquivo)', st.stars.length === 2 && st.scale.x === 5 && st.stars[0].x === 10);
    await calibrate(main);
    const scale = J((await state(main)).scale);
    await main.setInputFiles('#file', file('outro.json', J({ stars: [{ type: 'media', x: 1, y: 2 }], scale: { x: 9, y: 9, calibrated: true } }))); await wait(250);
    st = await state(main);
    check('abrir um arquivo não troca a calibração atual', st.stars.length === 1 && J(st.scale) === scale, J(st.scale));
    await main.keyboard.press('Control+z'); await wait(150);
    check('desfazer volta o desenho de antes de abrir', (await state(main)).stars.length === 2);
    for (const [name, text] of [['quebrado.json', '{nada'], ['outra-coisa.json', '{"a":1}']]) {
      await main.setInputFiles('#file', file(name, text)); await wait(200);
      check(`${name}: recusado sem mexer no desenho`, (await state(main)).stars.length === 2 && (await main.textContent('#toast')).includes('não é um desenho'));
    }

    await main.fill('#r-g', '4'); await main.fill('#r-md', '4'); await main.fill('#r-p', '4'); await main.click('#r-go'); await wait(300);
    const [download] = await Promise.all([main.waitForEvent('download'), main.click('#f-save')]);
    const saved = JSON.parse(fs.readFileSync(await download.path(), 'utf8')), now = await state(main);
    check('salvar JSON guarda o desenho, sem o modo de colagem', J(saved.stars) === J(now.stars) && saved.scale.calibrated && !('paste' in saved) && /^estrelas-\d{4}-\d\d-\d\d\.json$/.test(download.suggestedFilename()));
    await open(main, 'sec-help'); await main.click('#f-clear'); await wait(120);
    check('apagar tudo', (await state(main)).stars.length === 0);
    await main.setInputFiles('#file', file('salvo.json', J(saved))); await wait(200);
    check('abrir de novo traz tudo de volta', J((await state(main)).stars) === J(now.stars));
    await main.reload(); await wait(200);
    check('salvamento automático', J((await state(main)).stars) === J(now.stars));
    fs.rmSync(dir, { recursive: true, force: true });
  },

  async 'uma tela só'({ start, check }) {
    const main = await start(), real = () => main.evaluate(() => document.body.classList.contains('real'));
    await main.click('#calib'); await wait(80);
    check('avisa que a medição será nesta tela', (await main.textContent('#prepTarget')).includes('nesta tela'));
    await main.click('#m-start'); await wait(300);
    check('mede nesta tela, em tela cheia e com os campos à mão', await real() && await main.evaluate(() => !!document.fullscreenElement) && await main.isVisible('#m-w') && await main.isHidden('#panel'));
    await main.fill('#m-w', '150'); await main.fill('#m-h', '84'); await main.press('#m-h', 'Enter'); await wait(250);
    const box = await main.locator('#wizard').boundingBox(), st = await state(main);
    const squares = await main.evaluate(() => window.__estrelas.checkSquares());
    const W = await main.evaluate(() => innerWidth), rectW = W - 2 * Math.round(W * .1);
    check('Enter aplica a calibração', st.scale.calibrated && near(st.scale.x, rectW / 150, 0.01), J(st.scale));
    check('o assistente não cobre os quadrados', squares.every(q => { const x = q.x * st.scale.x, y = q.y * st.scale.y, s = 10 * st.scale.x; return x + s < box.x || x > box.x + box.width || y + s < box.y || y > box.y + box.height; }), J({ box, squares }));
    await main.click('#q-ok'); await wait(300);
    check('ao terminar, volta ao editor', !(await real()) && await main.isVisible('#panel') && await main.textContent('#calState') === 'Calibrado', await main.textContent('#calState'));

    await main.click('#r-go'); await wait(400);
    await main.click('#project'); await wait(300);
    const s = (await state(main)).stars.find(x => x.type === 'grande'), k = st.scale.x;
    const drawn = await lit(main, s.x * k - 12, s.y * k - 12, 24, 24);
    check('projetar nesta tela: só a parede, em tamanho real', await real() && await main.isHidden('#topbar') && near(drawn.w / k, 1.95, 0.25), String(drawn.w / k));
    await main.keyboard.press('h'); await wait(250);
    check('H volta para o editor', !(await real()) && await main.isVisible('#panel') && await main.evaluate(() => !document.fullscreenElement));
    await main.click('#project'); await wait(200); await main.evaluate(() => document.exitFullscreen()); await wait(250);
    check('sair da tela cheia volta para o editor', !(await real()));
  },

  async 'janela do projetor aberta pelo botão'({ start, check, watchPage }) {
    const main = await start();
    const [proj] = await Promise.all([main.waitForEvent('popup'), main.click('#openProj')]);
    watchPage(proj, 'projetor'); await wait(600);
    check('abre e conecta', (await main.textContent('#projStatus')).startsWith('Projetor conectado'));
    await main.click('#project'); await wait(700);
    check('"Projetar em tela cheia" põe a janela do projetor em tela cheia', await proj.evaluate(() => !!document.fullscreenElement) && !(await main.evaluate(() => document.body.classList.contains('real'))));
    check('o editor mostra a tela cheia', (await main.textContent('#projStatus')).includes('tela cheia'));
  },

  async 'offline, direto do arquivo'({ context, check, watchPage }) {
    const page = await context.newPage(), outside = [];
    watchPage(page, 'arquivo');
    page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) outside.push(r.url()); });
    await context.setOffline(true);
    await page.goto('file://' + path.join(ROOT, 'index.html')); await wait(400);
    check('nenhum pedido à internet', outside.length === 0, outside.join());
    check('fonte local carregada', await page.evaluate(() => document.fonts.check('14px Outfit') && [...document.fonts].some(f => f.status === 'loaded')));
    const [proj] = await Promise.all([page.waitForEvent('popup'), page.click('#openProj')]);
    watchPage(proj, 'projetor'); await wait(500);
    await page.keyboard.press('b'); await wait(200);
    check('as duas janelas sincronizam', (await state(proj)).bars.length === 1);
  },

  async 'resoluções'({ start, check }) {
    const main = await start();
    await calibrate(main); await main.click('#r-go'); await wait(400);
    for (const [width, height] of [[1366, 650], [1366, 768], [1536, 864], [1920, 1080], [2560, 1440]]) {
      await main.setViewportSize({ width, height }); await wait(200);
      const r = await main.evaluate(() => {
        const bad = [];
        for (const el of document.querySelectorAll('#topbar button, #topbar h1, #statusbar button, #statusbar > span, #tools button')) {
          const b = el.getBoundingClientRect();
          if (b.left < 0 || b.right > innerWidth + .5 || b.bottom > innerHeight + .5 || el.scrollWidth > el.clientWidth + 1) bad.push(el.id || el.className);
        }
        const top = [...document.getElementById('topbar').children].map(e => e.getBoundingClientRect());
        for (let i = 1; i < top.length; i++) if (top[i].left < top[i - 1].right) bad.push('sobreposição na barra');
        const p = document.getElementById('sections'); if (p.scrollWidth > p.clientWidth) bad.push('painel com rolagem lateral');
        return bad;
      });
      const a = await onEditor(main, 0, 0), b = await onEditor(main, 200, 112.5), share = (b[0] - a[0]) / width;
      check(`${width} × ${height}: tudo cabe e a parede fica enquadrada`, !r.length && a[0] >= 0 && a[1] >= 48 && b[0] <= width - 304 && b[1] <= height - 34, J({ r, a, b, share }));
    }
  },
};

/* ================= execução ================= */

(async () => {
  const filter = process.argv[2], names = Object.keys(groups).filter(n => !filter || n.includes(filter));
  const distribution = filter ? null : new Promise(done => {
    let out = '';
    const p = spawn(process.execPath, [path.join(__dirname, 'distribution.js')]);
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    p.on('close', code => { console.log('\ndistribuição (algoritmo)\n  ' + out.trim().replace(/\n/g, '\n  ')); if (code) process.exitCode = 1; done(); });
  });
  const server = await serve(), browser = await chromium.launch();
  const base = `http://127.0.0.1:${server.address().port}/index.html`;
  let failures = 0;

  async function runGroup(name) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    context.setDefaultTimeout(8000);
    const lines = [], errors = [];
    const check = (label, ok, detail = '') => { lines.push(`${ok ? 'ok  ' : 'FALHA'} ${label}${ok ? '' : '  ' + detail}`); if (!ok) failures++; };
    const watchPage = (page, who) => {
      page.on('pageerror', e => errors.push(`${who}: ${e.message}`));
      page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('willReadFrequently') /* do getImageData dos testes */) errors.push(`${who}: ${m.text()}`); });
    };
    const start = async () => { const p = await context.newPage(); watchPage(p, 'editor'); await p.goto(base); await wait(200); return p; };
    const startProjector = async () => {
      const p = await context.newPage(); watchPage(p, 'projetor');
      await p.setViewportSize(PROJ); await p.goto(base + '#projecao'); await wait(500); await p.click('#ph-x');
      return p;
    };
    try { await groups[name]({ context, start, startProjector, watchPage, check }); }
    catch (e) { check('grupo interrompido', false, e.stack); }
    check('sem erros nem avisos no console', errors.length === 0, errors.join(' | '));
    await context.close();
    console.log(`\n${name}\n  ${lines.join('\n  ')}`);
  }

  // três por vez, cada um com o próprio armazenamento e canal de sincronização
  const queue = [...names];
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await runGroup(queue.shift()); }));
  await distribution;
  await browser.close(); server.close();
  if (failures) process.exitCode = 1;
  console.log(process.exitCode ? `\nHouve falhas (${failures} no navegador)` : '\nTodos os testes passaram');
})().catch(e => { console.error(e); process.exit(1); });
