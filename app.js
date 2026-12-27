'use strict';
/*
 * Projetor de estrelas
 *
 * Todas as medidas do layout ficam em centímetros, com origem no canto
 * superior esquerdo da imagem projetada. A calibração (S.scale) converte cm
 * em pixels CSS da tela que vai para a parede.
 *
 * Duas janelas podem ficar abertas ao mesmo tempo: o editor (com o painel)
 * e a janela do projetor (#projecao). Elas trocam o estado completo por
 * BroadcastChannel, e qualquer uma das duas pode editar.
 */
{
/* ================= constantes ================= */

// Mude ao alterar o formato do estado ou das mensagens entre janelas:
// janelas com versões diferentes param de sincronizar e avisam.
const APP_VERSION = 8;
const STORE_KEY = 'projetor-estrelas-v1';
const DIST_KEY = 'projetor-estrelas-dist';
const CHANNEL = 'projetor-estrelas';
const IS_PROJ = location.hash === '#projecao';
const DEFAULT_PX_PER_CM = 96 / 2.54;   // escala até calibrar
const HISTORY_MAX = 200;

// Tipos de estrela: tudo que depende do tipo sai desta lista.
const TYPES = [
  { id: 'grande',  name: 'Grande',  plural: 'Grandes',  size: 2,   color: '#8fa3b5', key: '1', distId: 'r-g',  count: 20, icon: 22 },
  { id: 'media',   name: 'Média',   plural: 'Médias',   size: 1.5, color: '#aab9c6', key: '2', distId: 'r-md', count: 20, icon: 18 },
  { id: 'pequena', name: 'Pequena', plural: 'Pequenas', size: 1,   color: '#e3cfa8', key: '3', distId: 'r-p',  count: 40, icon: 14 },
];
const TYPE = Object.fromEntries(TYPES.map(t => [t.id, t]));
const SELECT_TOOL = { id: 'mover', name: 'Selecionar', key: '4' };
const BAR_DEFAULT = { h: 7, y: 80, color: '#a9c4dc' };
const SHOW_KEYS = ['border', 'grid', 'outline', 'num', 'lock', 'test'];

// Estrela de 5 pontas com raio externo 1. Largura de ponta a ponta = 2·sen72°·R.
const STAR_WIDTH_PER_R = 2 * Math.sin(72 * Math.PI / 180);
const STAR_INNER = 0.45;
const STAR_POINTS = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? STAR_INNER : 1;
  return [r * Math.cos(a), r * Math.sin(a)];
});
const STAR_PATH = new Path2D('M' + STAR_POINTS.map(p => p.join(' ')).join('L') + 'Z');
const starRadius = size => size / STAR_WIDTH_PER_R;

/* ================= utilitários ================= */

const $ = id => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 9);
const round1 = n => Math.round(n * 10) / 10;
const fmt = n => round1(n).toLocaleString('pt-BR');
const isColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const num = (v, fallback) => (v !== null && v !== '' && Number.isFinite(+v)) ? +v : fallback;
const positive = (v, fallback) => num(v, 0) > 0 ? +v : fallback;
const wrapDeg = d => ((d % 360) + 360) % 360;
const clone = o => JSON.parse(JSON.stringify(o));

/* ================= estado ================= */

function defaults() {
  return {
    types: Object.fromEntries(TYPES.map(t => [t.id, { size: t.size, color: t.color }])),
    scale: { x: DEFAULT_PX_PER_CM, y: DEFAULT_PX_PER_CM, dpr: window.devicePixelRatio || 1, calibrated: false },
    show: { border: true, grid: false, outline: false, num: false, lock: false, test: false },
    barNew: { ...BAR_DEFAULT },
    stars: [],
    bars: [],
  };
}

// Valida qualquer objeto (salvo, importado ou vindo da outra janela) campo a campo.
// Nada é copiado por referência, então dois tipos nunca compartilham objetos.
function normalize(o) {
  const d = defaults();
  if (!o || typeof o !== 'object') return d;
  for (const t of TYPES) {
    const src = o.types && o.types[t.id];
    if (!src) continue;
    d.types[t.id].size = positive(src.size, t.size);
    if (isColor(src.color)) d.types[t.id].color = src.color;
  }
  if (o.scale) {
    d.scale.x = positive(o.scale.x, d.scale.x);
    d.scale.y = positive(o.scale.y, d.scale.x);
    d.scale.dpr = positive(o.scale.dpr, d.scale.dpr);
    d.scale.calibrated = !!o.scale.calibrated;
  }
  if (o.show) for (const k of SHOW_KEYS) if (k in o.show) d.show[k] = !!o.show[k];
  if (o.barNew) {
    d.barNew.h = positive(o.barNew.h, BAR_DEFAULT.h);
    d.barNew.y = Math.max(0, num(o.barNew.y, BAR_DEFAULT.y));
    if (isColor(o.barNew.color)) d.barNew.color = o.barNew.color;
  }
  const seen = new Set();
  const freshId = id => { id = String(id || uid()); while (seen.has(id)) id = uid(); seen.add(id); return id; };
  d.stars = (Array.isArray(o.stars) ? o.stars : [])
    .filter(s => s && Number.isFinite(+s.x) && Number.isFinite(+s.y))
    .map(s => {
      const type = TYPE[s.type] ? s.type : 'grande';
      return { id: freshId(s.id), type, x: +s.x, y: +s.y, rot: wrapDeg(num(s.rot, 0)), size: positive(s.size, d.types[type].size) };
    });
  d.bars = (Array.isArray(o.bars) ? o.bars : [])
    .filter(b => b && Number.isFinite(+b.x) && Number.isFinite(+b.y) && num(b.w, 0) > 0 && num(b.h, 0) > 0)
    .map(b => ({ id: freshId(b.id), x: +b.x, y: +b.y, w: +b.w, h: +b.h, color: isColor(b.color) ? b.color : BAR_DEFAULT.color }));
  return d;
}

function loadSaved() {
  try { return normalize(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { return defaults(); }
}

let S = loadSaved();          // estado salvo e sincronizado
const view = {                // estado só desta janela
  tool: 'grande',
  selId: null,
  calibOn: false,
  W: 0, H: 0, dpr: 1,
  peer: null,                 // { W, H, dpr, fs, t } da janela do projetor, visto do editor
  cam: { x: 0, y: 0, z: 1, auto: true },  // câmera da prévia no editor
};

const selStar = () => S.stars.find(s => s.id === view.selId) || null;
const selBar = () => S.bars.find(b => b.id === view.selId) || null;
const selected = () => selStar() || selBar();

/* ================= salvar ================= */

let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) {}
}
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); }
addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });

/* ================= histórico (desfazer/refazer) ================= */

const history = { undo: [], redo: [], group: null };
const snapshot = () => JSON.stringify({ stars: S.stars, bars: S.bars, types: S.types, barNew: S.barNew });
function restore(json) {
  const o = JSON.parse(json);
  S = normalize({ ...S, ...o });
  if (!selected()) view.selId = null;
}

/*
 * Toda mudança no layout passa por edit(fn, group).
 * - Guarda um ponto de desfazer antes de mudar.
 * - Mudanças seguidas com o mesmo "group" (arrastar, digitar num campo)
 *   viram um único passo de desfazer.
 * - Se fn devolver false, nada mudou e o ponto de desfazer é descartado.
 */
function edit(fn, group = null) {
  const newStep = group === null || group !== history.group;
  if (newStep) history.undo.push(snapshot());
  history.group = group;
  if (fn() === false) {
    if (newStep) { history.undo.pop(); history.group = null; }
    return false;
  }
  if (history.undo.length > HISTORY_MAX) history.undo.shift();
  history.redo = [];
  commit();
  return true;
}
function endGroup() { history.group = null; }
function undo() {
  if (!history.undo.length) return;
  history.redo.push(snapshot()); restore(history.undo.pop()); endGroup(); commit();
}
function redo() {
  if (!history.redo.length) return;
  history.undo.push(snapshot()); restore(history.redo.pop()); endGroup(); commit();
}

// Mudou algo que precisa ser salvo e enviado para a outra janela.
function commit() { saveSoon(); sync.sendState(); render(); }

/* ================= sincronização entre janelas ================= */

const sync = (() => {
  let chan = null;
  try { chan = new BroadcastChannel(CHANNEL); } catch (e) {}
  const me = IS_PROJ ? 'proj' : 'main';
  const post = m => { try { chan && chan.postMessage({ ...m, v: APP_VERSION, from: me }); } catch (e) {} };

  function onMessage(m) {
    if (!m || m.from === me) return;
    if (m.v !== APP_VERSION) { $('verWarn').hidden = false; return; }
    $('verWarn').hidden = true;
    if (m.type === 'state') {
      S = normalize(m.S);
      view.selId = m.selId;
      if (TYPE[m.tool] || m.tool === SELECT_TOOL.id) view.tool = m.tool;
      if (IS_PROJ) view.calibOn = !!m.calibOn;
      render();
    } else if (IS_PROJ && m.type === 'ping') {
      announce();
    } else if (!IS_PROJ && m.type === 'screen') {
      const first = !view.peer;
      view.peer = { W: m.W, H: m.H, dpr: m.dpr, fs: m.fs, t: Date.now() };
      if (first) { sendState(); toast('Janela do projetor conectada'); }
      render();
    } else if (!IS_PROJ && m.type === 'bye') {
      view.peer = null; render();
    }
  }
  if (chan) chan.onmessage = e => onMessage(e.data);

  function sendState() { post({ type: 'state', S, selId: view.selId, tool: view.tool, calibOn: view.calibOn }); }
  function announce() { post({ type: 'screen', W: view.W, H: view.H, dpr: view.dpr, fs: !!document.fullscreenElement }); }

  if (IS_PROJ) {
    setInterval(announce, 2000);
    addEventListener('pagehide', () => post({ type: 'bye' }));
  } else {
    setInterval(() => { if (view.peer && Date.now() - view.peer.t > 6000) { view.peer = null; render(); } }, 2000);
    post({ type: 'ping' });
  }
  return { available: !!chan, sendState, announce };
})();

/* ================= geometria da tela ================= */

// Tela que vai para a parede: a janela do projetor, se conectada; senão esta.
const wallScreen = () => view.peer || { W: view.W, H: view.H, dpr: view.dpr };
// O quadro é a imagem projetada inteira, em cm.
function board() {
  const d = wallScreen();
  return { w: Math.floor(d.W / S.scale.x * 10) / 10, h: Math.floor(d.H / S.scale.y * 10) / 10 };
}
// Modo real: a tela mostra a parede em tamanho real (janela do projetor, ou painel escondido).
const realMode = () => IS_PROJ || document.body.classList.contains('hide');
const panelWidth = () => document.body.classList.contains('hide') ? 0 : $('panel').offsetWidth;

function fitCam() {
  const b = board();
  const aw = Math.max(100, view.W - panelWidth() - 48);
  const ah = Math.max(100, view.H - (S.scale.calibrated ? 130 : 190));
  const z = Math.min(aw / (b.w * S.scale.x), ah / (b.h * S.scale.y));
  view.cam = {
    z, auto: true,
    x: -(aw / (S.scale.x * z) - b.w) / 2 - 24 / (S.scale.x * z),
    y: -50 / (S.scale.y * z),
  };
}
function camera() {
  if (realMode()) return { x: 0, y: 0, z: 1 };
  if (view.cam.auto) fitCam();
  return view.cam;
}
const pxPerCmX = () => S.scale.x * camera().z;
const pxPerCmY = () => S.scale.y * camera().z;
function toCm(px, py) { const c = camera(); return [px / pxPerCmX() + c.x, py / pxPerCmY() + c.y]; }
function zoomAt(factor, px, py) {
  const [cx, cy] = toCm(px, py);
  view.cam = { ...camera(), auto: false };
  view.cam.z = Math.min(4, Math.max(0.02, view.cam.z * factor));
  view.cam.x = cx - px / pxPerCmX();
  view.cam.y = cy - py / pxPerCmY();
  render();
}
function calibRect(W, H) {
  const x = Math.round(W * 0.1), y = Math.round(H * 0.1);
  return { x, y, w: W - 2 * x, h: H - 2 * y };
}

/* ================= desenho ================= */

const cv = $('cv'), ctx = cv.getContext('2d');
let frame = 0;
function render() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); updatePanel(); });
}

function resize() {
  view.dpr = window.devicePixelRatio || 1;
  view.W = innerWidth; view.H = innerHeight;
  cv.width = Math.round(view.W * view.dpr); cv.height = Math.round(view.H * view.dpr);
  cv.style.width = view.W + 'px'; cv.style.height = view.H + 'px';
  if (IS_PROJ) {
    const fs = !!document.fullscreenElement;
    if (fs) $('projHint').hidden = true;
    $('projFs').hidden = fs;
    sync.announce();
  }
  draw(); updatePanel();
}

function draw() {
  const { dpr } = view, c = camera(), sx = pxPerCmX(), sy = pxPerCmY(), px = 1 / sx;
  const { w, h } = board();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr * sx, 0, 0, dpr * sy, -c.x * sx * dpr, -c.y * sy * dpr);
  const font = size => `${size * px}px Outfit, sans-serif`;
  const line = (a, b, c2, d) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c2, d); ctx.stroke(); };

  if (S.show.grid) {
    ctx.lineWidth = px;
    for (let x = 10; x < w; x += 10) { ctx.strokeStyle = x % 50 ? '#1a1f28' : '#2c3442'; line(x, 0, x, h); }
    for (let y = 10; y < h; y += 10) { ctx.strokeStyle = y % 50 ? '#1a1f28' : '#2c3442'; line(0, y, w, y); }
    ctx.fillStyle = '#4a5568'; ctx.font = font(11);
    for (let x = 50; x < w; x += 50) ctx.fillText(x + ' cm', x + 3 * px, 12 * px);
    for (let y = 50; y < h; y += 50) ctx.fillText(y + ' cm', 3 * px, y - 3 * px);
  }
  if (S.show.border) {
    ctx.strokeStyle = '#5b6678'; ctx.lineWidth = 2 * px; ctx.setLineDash([8 * px, 6 * px]);
    ctx.strokeRect(0, 0, w, h); ctx.setLineDash([]);
  }
  if (S.show.test) {
    const x0 = 20 * px, y0 = 20 * px;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * px; ctx.strokeRect(x0, y0, 10, 10);
    ctx.fillStyle = '#fff'; ctx.font = font(13);
    ctx.fillText('10 × 10 cm', x0, y0 + 10 + 16 * px);
  }

  for (const b of S.bars) {
    if (S.show.outline) { ctx.strokeStyle = b.color; ctx.lineWidth = 1.5 * px; ctx.strokeRect(b.x, b.y, b.w, b.h); }
    else { ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, b.w, b.h); }
    if (b.id === view.selId) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([4 * px, 4 * px]);
      ctx.strokeRect(b.x - 3 * px, b.y - 3 * px, b.w + 6 * px, b.h + 6 * px); ctx.setLineDash([]);
      const hw = 10 * px, hh = 10 / sy;
      ctx.fillStyle = '#fff';
      for (const [fx, fy] of [[0, 0], [.5, 0], [1, 0], [0, .5], [1, .5], [0, 1], [.5, 1], [1, 1]]) {
        ctx.fillRect(b.x + b.w * fx - hw / 2, b.y + b.h * fy - hh / 2, hw, hh);
      }
    }
  }

  S.stars.forEach((s, i) => {
    const R = starRadius(s.size), color = S.types[s.type].color;
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(s.rot * Math.PI / 180); ctx.scale(R, R);
    if (S.show.outline) { ctx.strokeStyle = color; ctx.lineWidth = 1.5 * px / R; ctx.stroke(STAR_PATH); }
    else { ctx.fillStyle = color; ctx.fill(STAR_PATH); }
    ctx.restore();
    if (s.id === view.selId) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([3 * px, 3 * px]);
      ctx.beginPath(); ctx.ellipse(s.x, s.y, R + 4 * px, R + 4 * px, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (S.show.num) { ctx.fillStyle = '#c9d3df'; ctx.font = font(11); ctx.fillText(i + 1, s.x + R + 3 * px, s.y - R); }
  });

  if (!realMode()) {
    ctx.fillStyle = '#f2c879'; ctx.font = font(13);
    ctx.fillText(`Imagem do projetor${view.peer ? '' : ' (esta tela)'}: ${fmt(w)} × ${fmt(h)} cm${S.scale.calibrated ? '' : ' — ainda não calibrado'}`, 0, -8 * px);
  }
  if (view.calibOn && realMode()) drawCalibration();
}

function drawCalibration() {
  const { W, H, dpr } = view, r = calibRect(W, H);
  const line = (a, b, c, d) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); };
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.lineWidth = 1;
  for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
    line(x - 20, y, x + 20, y); line(x, y - 20, x, y + 20);
  }
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.font = '600 28px Outfit, sans-serif'; ctx.fillText('A', r.x + r.w / 2, r.y - 12);
  ctx.textBaseline = 'middle'; ctx.fillText('B', r.x - 24, r.y + r.h / 2);
  ctx.font = '18px Outfit, sans-serif';
  ctx.fillText('Meça a largura A e a altura B deste retângulo na parede', r.x + r.w / 2, r.y + 40);
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}

/* ================= painel ================= */

// Escreve no campo, a não ser que a pessoa esteja digitando nele agora.
function setVal(id, v) {
  const el = $(id);
  if (el !== document.activeElement || !document.hasFocus()) el.value = v;
}

function buildPanel() {
  const starIcon = (color, size) =>
    `<svg viewBox="-1 -1 2 2" width="${size}" height="${size}"><path fill="${color}" d="M${STAR_POINTS.map(p => p.map(n => (n * .95).toFixed(3)).join(' ')).join('L')}Z"/></svg>`;
  $('tools').innerHTML = TYPES.map(t =>
    `<button id="t-${t.id}" data-tool="${t.id}">${starIcon(t.color, t.icon)}${t.name} <kbd>${t.key}</kbd></button>`
  ).join('') + `<button id="t-${SELECT_TOOL.id}" data-tool="${SELECT_TOOL.id}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3l14 9-6 1-3 6z"/></svg>${SELECT_TOOL.name} <kbd>${SELECT_TOOL.key}</kbd></button>`;
  $('typeRows').innerHTML = TYPES.map(t => `
    <div class="type">
      <input type="color" id="c-${t.id}" aria-label="Cor das estrelas: ${t.name.toLowerCase()}">
      <label>${t.name}: tamanho (cm)<input type="number" id="z-${t.id}" step="0.1" min="0.2"></label>
      <div class="stat">Na tela: <b id="n-${t.id}">0</b></div>
    </div>`).join('');
  $('distCounts').innerHTML = TYPES.map(t =>
    `<label>${t.plural}<input type="number" id="${t.distId}" min="0" step="1" value="${t.count}"></label>`
  ).join('');
}

function updatePanel() {
  if (IS_PROJ) return;
  for (const t of [...TYPES, SELECT_TOOL]) $('t-' + t.id).classList.toggle('on', view.tool === t.id);
  for (const t of TYPES) {
    setVal('z-' + t.id, S.types[t.id].size);
    setVal('c-' + t.id, S.types[t.id].color);
    $('n-' + t.id).textContent = S.stars.filter(s => s.type === t.id).length;
  }
  const bt = selBar() || S.bars[S.bars.length - 1];
  setVal('nb-h', round1(bt ? bt.h : S.barNew.h));
  setVal('nb-y', round1(bt ? bt.y : S.barNew.y));
  setVal('nb-c', bt ? bt.color : S.barNew.color);
  $('n-bars').textContent = S.bars.length ? `Faixas no quadro: ${S.bars.length}.` : '';

  for (const k of SHOW_KEYS) $('o-' + k).checked = S.show[k];
  $('scaleTxt').textContent = `${fmt(S.scale.x)} × ${fmt(S.scale.y)} px/cm` + (S.scale.calibrated ? '' : ' (não calibrado)');
  const b = board(), ws = wallScreen();
  $('boardTxt').textContent = `Imagem do projetor: ${fmt(b.w)} × ${fmt(b.h)} cm` + (S.scale.calibrated ? '' : ' (calibre para ficar certo)');
  $('dprWarn').hidden = !S.scale.calibrated || Math.abs(ws.dpr - S.scale.dpr) < 0.01;

  const ps = $('projStatus');
  ps.textContent = view.peer ? `Projetor conectado: ${view.peer.W} × ${view.peer.H} px${view.peer.fs ? ', tela cheia' : ''}` : 'Projetor não conectado';
  ps.classList.toggle('ok', !!view.peer);

  const s = selStar(), fb = selBar();
  $('selStar').hidden = !s; $('selBar').hidden = !fb;
  if (s) {
    $('s-name').textContent = TYPE[s.type].name.toLowerCase();
    setVal('s-x', round1(s.x)); setVal('s-y', round1(s.y)); setVal('s-z', s.size); setVal('s-r', Math.round(s.rot));
  }
  if (fb) { setVal('f-x', round1(fb.x)); setVal('f-y', round1(fb.y)); setVal('f-w', round1(fb.w)); setVal('f-h', round1(fb.h)); setVal('f-c', fb.color); }

  const r = calibRect(ws.W, ws.H);
  $('calibPx').textContent = `Retângulo: ${r.w} × ${r.h} px` + (view.peer ? ' (na janela do projetor)' : '');
  $('calibHelp').textContent = view.peer
    ? 'O retângulo branco aparece na janela do projetor. Deixe ela em tela cheia, meça na parede a largura A e a altura B e digite aqui.'
    : 'Meça na parede, com trena, a largura A e a altura B do retângulo branco. Use tela cheia e zoom do navegador em 100%.';
  $('calibBox').hidden = !view.calibOn;

  $('zoomBar').hidden = realMode();
  $('z-txt').textContent = Math.round(camera().z * 100) + '%';
  $('calWarn').hidden = S.scale.calibrated || realMode();
  $('undo').disabled = !history.undo.length;
  $('redo').disabled = !history.redo.length;
}

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ================= ações ================= */

function setTool(id) {
  view.tool = id; sync.sendState(); render();
  if (IS_PROJ) toast(TYPE[id] ? 'Estrela ' + TYPE[id].name.toLowerCase() : 'Selecionar');
}
function select(id) { view.selId = id; endGroup(); sync.sendState(); render(); }

function addStar(type, x, y) {
  const s = { id: uid(), type, x: round1(x), y: round1(y), rot: 0, size: S.types[type].size };
  S.stars.push(s); view.selId = s.id;
  return s;
}
function rotateSelected(deg) {
  const s = selStar(), b = selBar();
  if (s) edit(() => { s.rot = wrapDeg(s.rot + deg); });
  else if (b && Math.abs(deg) >= 90) turnBar(b);
}
function turnBar(b) {
  edit(() => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    [b.w, b.h] = [b.h, b.w];
    b.x = round1(cx - b.w / 2); b.y = round1(cy - b.h / 2);
  });
}
function deleteSelected() {
  if (!selected()) return;
  edit(() => {
    S.stars = S.stars.filter(s => s.id !== view.selId);
    S.bars = S.bars.filter(b => b.id !== view.selId);
    view.selId = null;
  });
}
function moveSelected(dx, dy) {
  const o = selected(); if (!o) return;
  edit(() => { o.x = round1(o.x + dx); o.y = round1(o.y + dy); }, 'nudge:' + o.id);
}
function duplicateSelected() {
  const s = selStar(), b = selBar();
  if (s) edit(() => { const n = { ...s, id: uid(), x: round1(s.x + s.size * 1.5) }; S.stars.push(n); view.selId = n.id; });
  if (b) edit(() => { const n = { ...b, id: uid(), y: round1(b.y + b.h + 5) }; S.bars.push(n); view.selId = n.id; });
}
function cycleType() {
  const s = selStar(); if (!s) return;
  edit(() => {
    s.type = TYPES[(TYPES.findIndex(t => t.id === s.type) + 1) % TYPES.length].id;
    s.size = S.types[s.type].size;
  });
}
function addBar() {
  const n = S.barNew, b = board();
  edit(() => {
    const bar = { id: uid(), x: 0, y: round1(Math.min(n.y, Math.max(0, b.h - n.h))), w: b.w, h: n.h, color: n.color };
    S.bars.push(bar); view.selId = bar.id;
  });
  toast('Faixa adicionada — arraste ou ajuste no painel');
}

// Tamanho de um tipo: muda o padrão e todas as estrelas DAQUELE tipo.
function setTypeSize(typeId, size) {
  S.types[typeId].size = size;
  for (const s of S.stars) if (s.type === typeId) s.size = size;
}
// Tamanho de uma estrela: muda só ela e vira o padrão das próximas do mesmo tipo.
function setStarSize(s, size) { s.size = size; S.types[s.type].size = size; }

function distribute(opts) {
  const { counts, minDist, margin, randomRotation, even, replace } = opts;
  const { w, h } = board();
  if (w - 2 * margin <= 0 || h - 2 * margin <= 0) { toast('Margem grande demais para o quadro'); return; }
  const types = TYPES.flatMap(t => Array(counts[t.id] || 0).fill(t.id));
  for (let i = types.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [types[i], types[j]] = [types[j], types[i]]; }
  let failed = 0;
  edit(() => {
    const pts = replace ? [] : S.stars.slice();
    const onBar = (x, y, r) => S.bars.some(b => x > b.x - r && x < b.x + b.w + r && y > b.y - r && y < b.y + b.h + r);
    const nearest = (x, y) => pts.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.y - y)), Infinity);
    const sample = () => [margin + Math.random() * (w - 2 * margin), margin + Math.random() * (h - 2 * margin)];
    for (const type of types) {
      const size = S.types[type].size, r = starRadius(size) + 0.5;
      let best = null;
      if (even) {
        // melhor candidato: entre vários pontos sorteados, fica o mais longe dos já colocados
        for (let c = 0; c < 40; c++) {
          const [x, y] = sample(); if (onBar(x, y, r)) continue;
          const d = nearest(x, y);
          if (!best || d > best.d) best = { x, y, d };
        }
        if (best && best.d < minDist * 0.5) best = null;
      } else {
        for (let tries = 0; tries < 400 && !best; tries++) {
          const [x, y] = sample();
          const d = tries < 300 ? minDist : minDist * (1 - (tries - 300) / 100); // relaxa aos poucos
          if (!onBar(x, y, r) && nearest(x, y) >= d) best = { x, y };
        }
      }
      if (best) pts.push({ id: uid(), type, x: round1(best.x), y: round1(best.y), rot: randomRotation ? Math.round(Math.random() * 72) : 0, size });
      else failed++;
    }
    S.stars = pts; view.selId = null;
  });
  toast(failed ? `${failed} estrela(s) não couberam com essa distância` : `${types.length} estrelas distribuídas`);
}

function setCalibration(on) {
  view.calibOn = on;
  if (!view.peer && !IS_PROJ) togglePanel(on);
  sync.sendState(); render();
  if (on && !IS_PROJ) setTimeout(() => $('m-w').focus(), 50);
}
function applyCalibration(measuredW, measuredH) {
  const ws = wallScreen(), r = calibRect(ws.W, ws.H);
  S.scale.x = r.w / measuredW;
  S.scale.y = measuredH > 0 ? r.h / measuredH : S.scale.x;
  S.scale.dpr = ws.dpr; S.scale.calibrated = true;
  setCalibration(false); commit();
  const b = board();
  toast(`Calibrado: imagem de ${fmt(b.w)} × ${fmt(b.h)} cm, estrelas em tamanho real`);
}
function resetCalibration() {
  S.scale = { x: DEFAULT_PX_PER_CM, y: DEFAULT_PX_PER_CM, dpr: wallScreen().dpr, calibrated: false };
  commit(); toast('Calibração apagada. Clique em “Calibrar escala” para medir de novo.');
}

function togglePanel(force) { document.body.classList.toggle('hide', force); render(); }
async function fullscreen(on) {
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    else if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch (e) { toast('Tela cheia bloqueada aqui; use F11 no navegador'); }
}

/* ================= ponteiro ================= */

function starAt(cx, cy) {
  const tol = 8 / pxPerCmX();
  for (let i = S.stars.length - 1; i >= 0; i--) {
    const s = S.stars[i];
    if (Math.hypot(s.x - cx, s.y - cy) <= starRadius(s.size) + tol) return s;
  }
  return null;
}
function barAt(cx, cy) {
  const tx = 8 / pxPerCmX(), ty = 8 / pxPerCmY();
  for (let i = S.bars.length - 1; i >= 0; i--) {
    const b = S.bars[i];
    if (cx >= b.x - tx && cx <= b.x + b.w + tx && cy >= b.y - ty && cy <= b.y + b.h + ty) return b;
  }
  return null;
}
// Borda ou canto de faixa sob o ponteiro: { o, l, r, t, b }. A faixa selecionada tem prioridade.
function barEdgeAt(cx, cy) {
  const tx = 7 / pxPerCmX(), ty = 7 / pxPerCmY();
  const order = [...S.bars].reverse().sort((a, b) => (b.id === view.selId) - (a.id === view.selId));
  for (const o of order) {
    if (cx < o.x - tx || cx > o.x + o.w + tx || cy < o.y - ty || cy > o.y + o.h + ty) continue;
    const e = { o, l: Math.abs(cx - o.x) < tx, r: Math.abs(cx - o.x - o.w) < tx, t: Math.abs(cy - o.y) < ty, b: Math.abs(cy - o.y - o.h) < ty };
    if (e.l && e.r) { e.l = cx < o.x + o.w / 2; e.r = !e.l; }
    if (e.t && e.b) { e.t = cy < o.y + o.h / 2; e.b = !e.t; }
    if (e.l || e.r || e.t || e.b) return e;
  }
  return null;
}
const edgeCursor = e => (e.l && e.t) || (e.r && e.b) ? 'nwse-resize' : (e.r && e.t) || (e.l && e.b) ? 'nesw-resize' : e.l || e.r ? 'ew-resize' : 'ns-resize';

const insideBoard = (x, y) => { const b = board(); return x >= 0 && y >= 0 && x <= b.w && y <= b.h; };
let drag = null, dragSerial = 0;
function onPointerDown(e) {
  if (view.calibOn) return;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  cv.setPointerCapture(e.pointerId);
  const [cx, cy] = toCm(e.clientX, e.clientY);
  const panButton = e.button === 1 || e.button === 2;
  const locked = S.show.lock;
  const group = 'drag:' + (++dragSerial);
  const star = panButton ? null : starAt(cx, cy);
  const edge = panButton || star || locked ? null : barEdgeAt(cx, cy);
  const bar = panButton || star || edge ? null : barAt(cx, cy);
  endGroup();

  if (edge) {
    view.selId = edge.o.id;
    drag = { mode: 'resize', o: edge.o, edge, x0: cx, y0: cy, r0: { x: edge.o.x, y: edge.o.y, w: edge.o.w, h: edge.o.h }, group };
  } else if (star || bar) {
    const o = star || bar;
    view.selId = o.id;
    if (!locked) drag = { mode: 'move', o, dx: o.x - cx, dy: o.y - cy, group };
  } else if (!panButton && TYPE[view.tool] && !locked && insideBoard(cx, cy)) {
    edit(() => { const s = addStar(view.tool, cx, cy); drag = { mode: 'move', o: s, dx: s.x - cx, dy: s.y - cy, group }; }, group);
  } else {
    view.selId = null;
    if (!realMode()) { const c = camera(); drag = { mode: 'pan', x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, z: c.z }; }
  }
  sync.sendState(); render();
}
function onPointerMove(e) {
  const [cx, cy] = toCm(e.clientX, e.clientY);
  if (!drag) {
    const edge = !view.calibOn && !S.show.lock && !starAt(cx, cy) && barEdgeAt(cx, cy);
    cv.style.cursor = view.calibOn ? 'default' : edge ? edgeCursor(edge)
      : (starAt(cx, cy) || barAt(cx, cy)) ? 'grab' : TYPE[view.tool] && insideBoard(cx, cy) ? 'crosshair' : 'default';
    return;
  }
  if (drag.mode === 'pan') {
    view.cam = { x: drag.cx - (e.clientX - drag.x) / (S.scale.x * drag.z), y: drag.cy - (e.clientY - drag.y) / (S.scale.y * drag.z), z: drag.z, auto: false };
    render(); return;
  }
  const { o } = drag;
  if (drag.mode === 'move') {
    edit(() => { o.x = round1(cx + drag.dx); o.y = round1(cy + drag.dy); }, drag.group);
    cv.style.cursor = 'grabbing';
  } else if (drag.mode === 'resize') {
    const { edge, r0 } = drag, dx = cx - drag.x0, dy = cy - drag.y0, MIN = 0.5;
    edit(() => {
      if (edge.r) o.w = Math.max(MIN, round1(r0.w + dx));
      if (edge.l) { o.x = round1(Math.min(r0.x + r0.w - MIN, r0.x + dx)); o.w = round1(r0.x + r0.w - o.x); }
      if (edge.b) o.h = Math.max(MIN, round1(r0.h + dy));
      if (edge.t) { o.y = round1(Math.min(r0.y + r0.h - MIN, r0.y + dy)); o.h = round1(r0.y + r0.h - o.y); }
      S.barNew.h = o.h;
    }, drag.group);
  }
}
function onPointerUp() { if (drag) { drag = null; endGroup(); saveNow(); render(); } }

let wheelGroup = 0, wheelTimer = null;
function onWheel(e) {
  const s = selStar();
  if (!realMode() && (!s || e.ctrlKey)) {
    e.preventDefault();
    zoomAt(e.deltaY > 0 ? 1 / 1.15 : 1.15, e.clientX, e.clientY);
    return;
  }
  if (!s || S.show.lock) return;
  e.preventDefault();
  if (!wheelTimer) wheelGroup++;
  clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { wheelTimer = null; }, 400);
  edit(() => { s.rot = wrapDeg(s.rot + (e.deltaY > 0 ? 5 : -5)); }, 'wheel:' + wheelGroup);
}

cv.addEventListener('pointerdown', onPointerDown);
cv.addEventListener('pointermove', onPointerMove);
cv.addEventListener('pointerup', onPointerUp);
cv.addEventListener('pointercancel', onPointerUp);
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('wheel', onWheel, { passive: false });

/* ================= teclado ================= */

addEventListener('keydown', e => {
  const tag = e.target.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (typing || (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' '))) {
    if (e.key === 'Escape') e.target.blur();
    if (e.key === 'Enter' && view.calibOn && typing) $('m-apply').click();
    return;
  }
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
  if (ctrl) return;

  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  if (arrows[k]) {
    e.preventDefault();
    const step = e.shiftKey ? 5 : e.altKey ? 0.1 : 0.5;
    if (!S.show.lock) moveSelected(arrows[k][0] * step, arrows[k][1] * step);
    return;
  }
  const tool = [...TYPES, SELECT_TOOL].find(t => t.key === k);
  if (tool) setTool(tool.id);
  else if (k === 'b' && !S.show.lock) addBar();
  else if ((k === 'delete' || k === 'backspace') && !S.show.lock) deleteSelected();
  else if (k === 'r' && !S.show.lock) rotateSelected(e.shiftKey ? -15 : 15);
  else if (k === 'h' && !IS_PROJ) togglePanel();
  else if (k === 'f') fullscreen(!document.fullscreenElement);
  else if (k === 'g') { S.show.grid = !S.show.grid; commit(); }
  else if (k === 'escape') { if (view.calibOn) setCalibration(false); select(null); }
});

/* ================= ligação do painel ================= */

// Campo numérico que aplica enquanto digita. Cada vez que o campo recebe o
// foco começa um novo passo de desfazer. apply(v) devolve false se não mudou nada.
function bindNumber(id, apply, min = -Infinity) {
  const el = $(id);
  let serial = 0;
  el.addEventListener('focus', () => { serial++; });
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    if (!Number.isFinite(v) || v < min) return;
    edit(() => apply(v), id + ':' + serial);
  });
  el.addEventListener('change', endGroup);
}
function bindColor(id, apply) {
  const el = $(id);
  let serial = 0;
  el.addEventListener('focus', () => { serial++; });
  el.addEventListener('click', () => { serial++; });
  el.addEventListener('input', () => edit(() => apply(el.value), id + ':' + serial));
}
const on = (id, fn) => $(id).addEventListener('click', fn);

function bindPanel() {
  document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  on('openProj', openProjectorWindow);
  on('project', () => { select(null); togglePanel(true); fullscreen(true); toast('H mostra o painel'); });
  on('toggle', () => togglePanel());

  // tipos de estrela: cada campo só conhece o próprio tipo
  for (const t of TYPES) {
    bindNumber('z-' + t.id, v => setTypeSize(t.id, v), 0.2);
    bindColor('c-' + t.id, c => { S.types[t.id].color = c; });
  }

  // estrela selecionada
  bindNumber('s-x', v => { const s = selStar(); if (!s) return false; s.x = v; });
  bindNumber('s-y', v => { const s = selStar(); if (!s) return false; s.y = v; });
  bindNumber('s-r', v => { const s = selStar(); if (!s) return false; s.rot = wrapDeg(v); });
  bindNumber('s-z', v => { const s = selStar(); if (!s) return false; setStarSize(s, v); }, 0.2);
  on('s-type', cycleType);
  on('s-rl', () => rotateSelected(-15));
  on('s-rr', () => rotateSelected(15));
  on('s-dup', duplicateSelected);
  on('s-del', deleteSelected);

  // faixa selecionada
  bindNumber('f-x', v => { const b = selBar(); if (!b) return false; b.x = v; });
  bindNumber('f-y', v => { const b = selBar(); if (!b) return false; b.y = v; S.barNew.y = v; });
  bindNumber('f-w', v => { const b = selBar(); if (!b) return false; b.w = v; }, 0.5);
  bindNumber('f-h', v => { const b = selBar(); if (!b) return false; b.h = v; S.barNew.h = v; }, 0.5);
  bindColor('f-c', c => { const b = selBar(); if (!b) return false; b.color = S.barNew.color = c; });
  on('f-full', () => { const b = selBar(); if (b) edit(() => { b.x = 0; b.w = board().w; }); });
  on('f-turn', () => { const b = selBar(); if (b) turnBar(b); });
  on('f-dup', duplicateSelected);
  on('f-del', deleteSelected);

  // faixas: a selecionada, ou todas se nenhuma estiver selecionada
  const barTargets = () => selBar() ? [selBar()] : S.bars;
  bindNumber('nb-h', v => { S.barNew.h = v; barTargets().forEach(b => { b.h = v; }); }, 0.5);
  bindNumber('nb-y', v => { S.barNew.y = v; barTargets().forEach(b => { b.y = v; }); }, 0);
  bindColor('nb-c', c => { S.barNew.color = c; barTargets().forEach(b => { b.color = c; }); });
  on('nb-add', addBar);

  // calibração
  on('calib', () => setCalibration(!view.calibOn));
  on('calibReset', resetCalibration);
  on('m-cancel', () => setCalibration(false));
  on('m-fs', () => { if (view.peer) toast('Clique em “Tela cheia” na janela do projetor'); else fullscreen(!document.fullscreenElement); });
  on('m-apply', () => {
    const mw = parseFloat($('m-w').value), mh = parseFloat($('m-h').value);
    if (!(mw > 0)) { toast('Informe a largura A medida em cm'); return; }
    applyCalibration(mw, mh);
  });
  on('calWarn', () => setCalibration(true));

  // exibição
  // opções de exibição não entram no desfazer
  for (const k of SHOW_KEYS) $('o-' + k).addEventListener('change', e => { S.show[k] = e.target.checked; commit(); });

  // distribuição (opções lembradas neste navegador)
  const distIds = [...TYPES.map(t => t.distId), 'r-d', 'r-m', 'r-rot', 'r-even', 'r-rep'];
  const fieldValue = el => el.type === 'checkbox' ? el.checked : el.value;
  try {
    const saved = JSON.parse(localStorage.getItem(DIST_KEY)) || {};
    for (const id of distIds) if (id in saved) { const el = $(id); if (el.type === 'checkbox') el.checked = !!saved[id]; else el.value = saved[id]; }
  } catch (e) {}
  const keepDist = () => { try { localStorage.setItem(DIST_KEY, JSON.stringify(Object.fromEntries(distIds.map(id => [id, fieldValue($(id))])))); } catch (e) {} };
  distIds.forEach(id => $(id).addEventListener('change', keepDist));
  on('r-go', () => distribute({
    counts: Object.fromEntries(TYPES.map(t => [t.id, Math.max(0, parseInt($(t.distId).value, 10) || 0)])),
    minDist: Math.max(0, parseFloat($('r-d').value) || 0),
    margin: Math.max(0, parseFloat($('r-m').value) || 0),
    randomRotation: $('r-rot').value === 'random',
    even: $('r-even').checked,
    replace: $('r-rep').checked,
  }));

  // arquivo
  on('undo', undo);
  on('redo', redo);
  on('f-save', downloadJSON);
  on('f-copy', async () => {
    try { await navigator.clipboard.writeText(layoutJSON()); toast('JSON copiado'); } catch (e) { toast('Não foi possível copiar'); }
  });
  on('f-load', () => $('file').click());
  $('file').addEventListener('change', importJSON);
  on('f-clear', () => {
    if (!S.stars.length && !S.bars.length) return;
    edit(() => { S.stars = []; S.bars = []; view.selId = null; });
    toast('Tudo apagado — Ctrl+Z desfaz');
  });

  // zoom da prévia
  const center = () => [(view.W - panelWidth()) / 2, view.H / 2];
  on('z-in', () => zoomAt(1.25, ...center()));
  on('z-out', () => zoomAt(1 / 1.25, ...center()));
  on('z-fit', () => { fitCam(); render(); });
  on('z-real', () => { view.cam = { x: 0, y: 0, z: 1, auto: false }; render(); });
}

/* ================= arquivo ================= */

const layoutJSON = () => JSON.stringify({ app: 'projetor-estrelas', version: APP_VERSION, ...S }, null, 1);
function downloadJSON() {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([layoutJSON()], { type: 'application/json' }));
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    a.download = `estrelas-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { toast('Download bloqueado; use “Copiar JSON”'); }
}
async function importJSON() {
  const f = $('file').files[0]; if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    edit(() => { S = normalize(o); view.selId = null; });
    toast('Layout carregado');
  } catch (e) { toast('Arquivo inválido'); }
  $('file').value = '';
}

/* ================= janela do projetor ================= */

function openProjectorWindow() {
  if (!sync.available) { toast('Este navegador não permite a janela separada; use “Projetar nesta tela”'); return; }
  let w = null;
  try { w = window.open(location.href.split('#')[0] + '#projecao', 'projetor-estrelas-tela', 'popup,width=960,height=600'); } catch (e) {}
  if (!w) { toast('O navegador bloqueou a janela. Permita pop-ups para este site.'); return; }
  try { w.focus(); } catch (e) {}
}

function setupProjectorWindow() {
  document.body.classList.add('proj');
  $('projHint').hidden = false;
  on('ph-fs', () => fullscreen(true));
  on('ph-x', () => { $('projHint').hidden = true; });
  on('projFs', () => fullscreen(true));
  let idleTimer;
  addEventListener('pointermove', () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer); idleTimer = setTimeout(() => document.body.classList.add('idle'), 2500);
  });
}

/* ================= início ================= */

buildPanel();
if (IS_PROJ) setupProjectorWindow(); else bindPanel();
addEventListener('resize', resize);
document.addEventListener('fullscreenchange', resize);
if (document.fonts) document.fonts.ready.then(render);
resize();
if (IS_PROJ) sync.announce();
else if (!S.scale.calibrated) toast('Comece pela calibração para ver o tamanho real');

// para os testes automáticos
window.__estrelas = { get state() { return clone(S); }, view, TYPES, APP_VERSION };
}
