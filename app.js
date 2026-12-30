'use strict';
/*
 * Projetor de estrelas
 *
 * Todas as medidas do layout ficam em centímetros, com origem no canto
 * superior esquerdo da imagem projetada. A calibração (S.scale) converte cm
 * em pixels CSS da tela que vai para a parede. O zoom da prévia (view.cam) só
 * existe no editor e nunca entra nessa conta.
 *
 * Duas janelas podem ficar abertas ao mesmo tempo: o editor (com o painel)
 * e a janela do projetor (#projecao). Elas trocam o estado completo por
 * BroadcastChannel, e qualquer uma das duas pode editar.
 */
{
/* ================= constantes ================= */

// Mude ao alterar o formato do estado ou das mensagens entre janelas:
// janelas com versões diferentes param de sincronizar e avisam.
const APP_VERSION = 9;
const STORE_KEY = 'projetor-estrelas-v1';
const DIST_KEY = 'projetor-estrelas-dist';
const UI_KEY = 'projetor-estrelas-ui';
const CHANNEL = 'projetor-estrelas';
const IS_PROJ = location.hash === '#projecao';
const DEFAULT_PX_PER_CM = 96 / 2.54;   // escala até calibrar
const HISTORY_MAX = 200;
const SCALE_WARN = 0.02;               // diferença entre as escalas H e V que merece aviso
const SCALE_WRONG = 0.5;               // diferença que só um erro de medida explica
const CHECK_CM = 10;                   // lado dos quadrados de conferência

// Tipos de estrela: tudo que depende do tipo sai desta lista.
const TYPES = [
  { id: 'grande',  name: 'Grande',  plural: 'Grandes',  short: 'G', size: 2,   color: '#8fa3b5', key: '1', distId: 'r-g',  count: 20 },
  { id: 'media',   name: 'Média',   plural: 'Médias',   short: 'M', size: 1.5, color: '#aab9c6', key: '2', distId: 'r-md', count: 20 },
  { id: 'pequena', name: 'Pequena', plural: 'Pequenas', short: 'P', size: 1,   color: '#e3cfa8', key: '3', distId: 'r-p',  count: 40 },
];
const TYPE = Object.fromEntries(TYPES.map(t => [t.id, t]));
const SELECT_TOOL = { id: 'mover', name: 'Selecionar', key: '4' };
const BAR_DEFAULT = { h: 7, y: 80, color: '#a9c4dc' };
const WALL_COLOR = '#f4f1ea';
const SHOW_KEYS = ['border', 'grid', 'outline', 'num', 'lock'];
const ALL_STARS = 'todas';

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
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = n => round1(n).toLocaleString('pt-BR');
const fmt1 = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const isColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const num = (v, fallback) => (v !== null && v !== '' && Number.isFinite(+v)) ? +v : fallback;
const positive = (v, fallback) => num(v, 0) > 0 ? +v : fallback;
const wrapDeg = d => ((d % 360) + 360) % 360;
const clone = o => JSON.parse(JSON.stringify(o));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Número digitado com vírgula ou ponto ("2,5", "2.5", "1.234,5", "150 cm"). NaN se não for número.
function parseDecimal(text) {
  let s = String(text).trim().replace(/\s*cm$/i, '').replace(/\s/g, '');
  const cut = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (cut >= 0) s = s.slice(0, cut).replace(/[.,]/g, '') + '.' + s.slice(cut + 1);
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}
// Como o número aparece nos campos: vírgula e pelo menos `min` casas.
const fieldText = (n, min = 1) => n.toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: 2, useGrouping: false });

const readJSON = key => { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } };
const writeJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} };

/* ================= estado ================= */

function defaults() {
  return {
    types: Object.fromEntries(TYPES.map(t => [t.id, { size: t.size, color: t.color }])),
    // ref: condições da tela na hora da calibração, para avisar se mudarem
    scale: { x: DEFAULT_PX_PER_CM, y: DEFAULT_PX_PER_CM, calibrated: false, ref: null },
    show: { border: true, grid: false, outline: false, num: false, lock: false },
    paste: { on: false, type: ALL_STARS, bars: true },   // modo de colagem: não toca em show nem nas estrelas
    wallColor: WALL_COLOR,                               // só na prévia do notebook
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
    const r = o.scale.ref;
    d.scale.x = positive(o.scale.x, d.scale.x);
    d.scale.y = positive(o.scale.y, d.scale.x);
    d.scale.calibrated = !!o.scale.calibrated;
    if (r && positive(r.W, 0) && positive(r.H, 0)) {
      d.scale.ref = { W: +r.W, H: +r.H, dpr: positive(r.dpr, 1), zoom: positive(r.zoom, 1), fs: !!r.fs, proj: !!r.proj };
    }
  }
  if (o.show) for (const k of SHOW_KEYS) if (k in o.show) d.show[k] = !!o.show[k];
  if (o.paste) {
    d.paste = { on: !!o.paste.on, type: TYPE[o.paste.type] ? o.paste.type : ALL_STARS, bars: o.paste.bars !== false };
  }
  if (isColor(o.wallColor)) d.wallColor = o.wallColor;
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
      const star = { id: freshId(s.id), type, x: +s.x, y: +s.y, rot: wrapDeg(num(s.rot, 0)), size: positive(s.size, d.types[type].size) };
      if (s.auto) star.auto = true;   // veio da última distribuição
      return star;
    });
  d.bars = (Array.isArray(o.bars) ? o.bars : [])
    .filter(b => b && Number.isFinite(+b.x) && Number.isFinite(+b.y) && num(b.w, 0) > 0 && num(b.h, 0) > 0)
    .map(b => ({ id: freshId(b.id), x: +b.x, y: +b.y, w: +b.w, h: +b.h, color: isColor(b.color) ? b.color : BAR_DEFAULT.color }));
  return d;
}

let S = normalize(readJSON(STORE_KEY));   // estado salvo e sincronizado
const view = {                // estado só desta janela
  tool: 'grande',
  selId: null,
  step: null,                 // calibração guiada: 'prep' | 'rect' | 'squares' | 'stars'
  // o que vai para a parede: o desenho ('normal') ou uma das telas da calibração.
  // O editor manda, a janela do projetor obedece.
  wall: { mode: 'normal', sizes: null, outline: true },
  projecting: false,          // projeção em tela cheia nesta mesma tela
  preview: false,             // prévia da parede pronta
  W: 0, H: 0, dpr: 1,
  peer: null,                 // { W, H, dpr, zoom, fs, proj, t } da janela do projetor, visto do editor
  cam: { x: 0, y: 0, z: 1, auto: true },  // câmera da prévia no editor
  distNote: null,             // resultado da última distribuição, quando algo ficou de fora
};

const selStar = () => S.stars.find(s => s.id === view.selId) || null;
const selBar = () => S.bars.find(b => b.id === view.selId) || null;
const selected = () => selStar() || selBar();
const locked = () => S.show.lock || S.paste.on;
// Na imagem e no teclado não dá para editar enquanto outra coisa ocupa a tela.
const frozen = () => S.paste.on || view.preview || view.step !== null || view.wall.mode !== 'normal';
const inPaste = s => S.paste.type === ALL_STARS || S.paste.type === s.type;

/* ================= salvar ================= */

let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  writeJSON(STORE_KEY, S);
}
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); }
addEventListener('pagehide', () => { if (saveTimer) saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow(); });

/* ================= histórico (desfazer/refazer) ================= */

const history = { undo: [], redo: [], group: null };
const snapshot = () => JSON.stringify({ stars: S.stars, bars: S.bars, types: S.types, barNew: S.barNew });
function restore(json) {
  S = normalize({ ...S, ...JSON.parse(json) });
  if (!selected()) view.selId = null;
  view.distNote = null;
}
function pasteBlocks() {
  if (S.paste.on) toast('Saia do modo de colagem para alterar o desenho');
  return S.paste.on;
}

/*
 * Toda mudança no layout passa por edit(fn, group).
 * - Guarda um ponto de desfazer antes de mudar.
 * - Mudanças seguidas com o mesmo "group" (arrastar, digitar num campo)
 *   viram um único passo de desfazer.
 * - Se fn devolver false, nada mudou e o ponto de desfazer é descartado.
 * - No modo de colagem nada muda.
 */
function edit(fn, group = null) {
  if (pasteBlocks()) return false;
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
  if (!history.undo.length || pasteBlocks()) return;
  history.redo.push(snapshot()); restore(history.undo.pop()); endGroup(); commit();
}
function redo() {
  if (!history.redo.length || pasteBlocks()) return;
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
      if (IS_PROJ && m.wall) view.wall = m.wall;
      render();
    } else if (IS_PROJ && m.type === 'ping') {
      announce();
    } else if (!IS_PROJ && m.type === 'screen') {
      const first = !view.peer;
      view.peer = { ...m.screen, proj: true, t: Date.now() };
      if (first) { sendState(); toast('Janela do projetor conectada'); }
      render();
    } else if (!IS_PROJ && m.type === 'bye') {
      losePeer();
    }
  }
  if (chan) chan.onmessage = e => onMessage(e.data);

  function sendState() { post({ type: 'state', S, selId: view.selId, tool: view.tool, wall: view.wall }); }
  function announce() { post({ type: 'screen', screen: thisScreen() }); }
  function losePeer() {
    view.peer = null;
    if (view.wall.mode !== 'normal') { goStep(view.step === 'rect' ? 'prep' : null); toast('A janela do projetor foi fechada'); }
    render();
  }

  if (IS_PROJ) {
    setInterval(announce, 2000);
    addEventListener('pagehide', () => post({ type: 'bye' }));
  } else {
    setInterval(() => { if (view.peer && Date.now() - view.peer.t > 6000) losePeer(); }, 2000);
  }
  return { available: !!chan, sendState, announce, ping: () => post({ type: 'ping' }) };
})();

/* ================= geometria da tela ================= */

// Zoom do navegador, estimado pelas medidas da janela e ajustado aos níveis que os navegadores usam.
const ZOOM_LEVELS = [.25, .33, .5, .67, .75, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
function browserZoom() {
  const z = outerWidth / innerWidth;
  const near = ZOOM_LEVELS.find(l => Math.abs(z / l - 1) < 0.04);
  return near || 1;
}
function thisScreen() {
  return { W: view.W, H: view.H, dpr: view.dpr, zoom: browserZoom(), fs: !!document.fullscreenElement, proj: IS_PROJ };
}
// Modo real: esta janela mostra a parede em tamanho real.
const realMode = () => IS_PROJ || view.projecting || (!view.peer && view.wall.mode !== 'normal');
// A tela que está indo para a parede agora, ou null se nenhuma estiver.
const liveScreen = () => view.peer || (realMode() ? thisScreen() : null);
// Sem nenhuma, vale a tela da calibração: por isso redimensionar o editor não muda o quadro.
const wallScreen = () => liveScreen() || (S.scale.calibrated && S.scale.ref) || thisScreen();
// O quadro é a imagem projetada inteira, em cm.
function board() {
  const d = wallScreen(), cm = (px, scale) => Math.floor(px / scale * 10 + 1e-6) / 10;
  return { w: cm(d.W, S.scale.x), h: cm(d.H, S.scale.y) };
}

// A mesma medida sem arredondar, para mostrar na tela.
function boardSize() { const d = wallScreen(); return { w: d.W / S.scale.x, h: d.H / S.scale.y }; }

// Parte da janela do editor livre para a prévia, sem as barras e o painel.
function viewArea() {
  const bar = $('modeBar'), wiz = $('wizard'), panel = $('panel').offsetWidth;
  const top = $('topbar').offsetHeight + (bar.hidden ? 0 : bar.offsetHeight + 8);
  const bottom = $('statusbar').offsetHeight + (wiz.hidden ? 0 : wiz.offsetHeight + 12);
  return { x: 0, y: top, w: Math.max(100, view.W - panel), h: Math.max(80, view.H - top - bottom) };
}
const areaCenter = () => { const a = viewArea(); return [a.x + a.w / 2, a.y + a.h / 2]; };

// Estrelas do teste de tamanhos: centro e distância entre elas, em cm.
function starTestLayout() {
  const { w, h } = board(), max = Math.max(...Object.values(view.wall.sizes));
  return { max, x: w / 2, y: h * 0.42, gap: Math.min(Math.max(20, max * 4), Math.max(max * 1.2, (w * 0.94 - max) / 2)) };
}

function fitCam() {
  const a = viewArea(), pad = 22, label = view.preview ? 0 : 14;
  let b = { x: 0, y: 0, ...board() };
  if (view.wall.mode === 'stars') { // de longe não dá para ver a diferença entre os tamanhos
    const t = starTestLayout();
    b = { x: t.x - t.gap * 1.6, y: t.y - t.gap * 0.55, w: t.gap * 3.2, h: t.gap * 1.1 };
  }
  const bw = b.w * S.scale.x, bh = b.h * S.scale.y;
  const z = Math.min((a.w - 2 * pad) / bw, (a.h - 2 * pad - label) / bh);
  view.cam = {
    z, auto: true,
    x: b.x - (a.x + (a.w - bw * z) / 2) / (S.scale.x * z),
    y: b.y - (a.y + label + (a.h - label - bh * z) / 2) / (S.scale.y * z),
  };
}
function camera() {
  if (realMode()) return { x: 0, y: 0, z: 1 };
  if (view.cam.auto) fitCam();
  return view.cam;
}
// Muda o espaço da prévia (painel, tamanho da janela) sem mudar o que está enquadrado.
function reframe(change) {
  const before = areaCenter();
  change();
  if (view.cam.auto) return;
  const after = areaCenter();
  view.cam.x += (before[0] - after[0]) / (S.scale.x * view.cam.z);
  view.cam.y += (before[1] - after[1]) / (S.scale.y * view.cam.z);
}
const pxPerCmX = () => S.scale.x * camera().z;
const pxPerCmY = () => S.scale.y * camera().z;
function toCm(px, py) { const c = camera(); return [px / pxPerCmX() + c.x, py / pxPerCmY() + c.y]; }
function zoomTo(z, px, py) {
  const [cx, cy] = toCm(px, py);
  view.cam = { ...camera(), auto: false, z: clamp(z, 0.02, 6) };
  view.cam.x = cx - px / pxPerCmX();
  view.cam.y = cy - py / pxPerCmY();
  render();
}
const zoomAt = (factor, px, py) => zoomTo(camera().z * factor, px, py);

// Retângulo de medição: 80% da imagem do projetor, em pixels dela.
function calibRect(W, H) {
  const x = Math.round(W * 0.1), y = Math.round(H * 0.1);
  return { x, y, w: W - 2 * x, h: H - 2 * y };
}
// Quadrados de conferência, em cm: quatro cantos e centro.
function checkSquares() {
  const { w, h } = board(), s = CHECK_CM;
  const mx = clamp(w * 0.06, 0, 15), my = clamp(h * 0.08, 0, 15);
  return [[mx, my], [w - mx - s, my], [(w - s) / 2, (h - s) / 2], [mx, h - my - s], [w - mx - s, h - my - s]]
    .map(([x, y]) => ({ x, y, s }));
}

/* ================= desenho ================= */

const cv = $('cv'), ctx = cv.getContext('2d');
let frame = 0;
function render() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; updateModes(); draw(); updatePanel(); });
}

function resize() {
  reframe(() => { view.W = innerWidth; view.H = innerHeight; });
  view.dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(view.W * view.dpr); cv.height = Math.round(view.H * view.dpr);
  cv.style.width = view.W + 'px'; cv.style.height = view.H + 'px';
  if (IS_PROJ) {
    const fs = !!document.fullscreenElement;
    if (fs) $('projHint').hidden = true;
    $('projFs').hidden = fs;
    sync.announce();
  }
  updateModes(); draw(); updatePanel();
}

const strokeLine = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
const font = (size, weight = 400) => `${weight} ${size}px Outfit, system-ui, sans-serif`;

// Unidade do desenho: cm da parede, ou pixels da imagem do projetor.
function useCm() { const c = camera(), k = view.dpr, sx = pxPerCmX(), sy = pxPerCmY(); ctx.setTransform(k * sx, 0, 0, k * sy, -c.x * sx * k, -c.y * sy * k); }
function useWallPx() { const c = camera(), k = view.dpr; ctx.setTransform(k * c.z, 0, 0, k * c.z, -c.x * pxPerCmX() * k, -c.y * pxPerCmY() * k); }

// O contorno é traçado para dentro, para a medida de ponta a ponta continuar exata.
function drawStar(x, y, size, rot, color, outline, lineCm) {
  const R = starRadius(size);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot * Math.PI / 180); ctx.scale(R, R);
  if (outline) { ctx.clip(STAR_PATH); ctx.strokeStyle = color; ctx.lineWidth = 2 * lineCm / R; ctx.stroke(STAR_PATH); }
  else { ctx.fillStyle = color; ctx.fill(STAR_PATH); }
  ctx.restore();
}

function draw() {
  const real = realMode(), wallMode = view.wall.mode, { w, h } = board();
  const preview = view.preview && !real;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = real ? '#000' : '#0b0e14'; ctx.fillRect(0, 0, cv.width, cv.height);
  useCm();
  if (!real) { ctx.fillStyle = preview ? S.wallColor : '#000'; ctx.fillRect(0, 0, w, h); }

  if (wallMode === 'normal') drawLayout(w, h, preview);
  else if (wallMode === 'rect') drawMeasure();
  else if (wallMode === 'squares') drawSquares();
  else if (wallMode === 'stars') drawStarTest();

  if (!real && !preview) {
    const c = camera(), size = boardSize();
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = '#9eabbb'; ctx.font = font(12);
    ctx.fillText(`${view.peer ? 'Imagem do projetor' : 'Área projetada'}: ${fmt(size.w)} × ${fmt(size.h)} cm${S.scale.calibrated ? '' : ' (ainda não calibrado)'}`,
      -c.x * pxPerCmX(), -c.y * pxPerCmY() - 7);
  }
}

function drawLayout(w, h, preview) {
  const sx = pxPerCmX(), sy = pxPerCmY(), px = 1 / sx, real = realMode();
  const clean = preview || S.paste.on;            // só estrelas e faixas
  const show = clean ? {} : S.show;
  const outline = S.show.outline && !preview;
  const selId = clean ? null : view.selId;

  if (show.grid) {
    ctx.lineWidth = px;
    for (let x = 10; x < w; x += 10) { ctx.strokeStyle = x % 50 ? '#1a1f28' : '#2c3442'; strokeLine(x, 0, x, h); }
    for (let y = 10; y < h; y += 10) { ctx.strokeStyle = y % 50 ? '#1a1f28' : '#2c3442'; strokeLine(0, y, w, y); }
    ctx.fillStyle = '#5a6679'; ctx.font = font(11 * px);
    for (let x = 50; x < w; x += 50) ctx.fillText(x + ' cm', x + 3 * px, 12 * px);
    for (let y = 50; y < h; y += 50) ctx.fillText(y + ' cm', 3 * px, y - 3 * px);
  }
  if (show.border) {
    ctx.strokeStyle = '#5b6678'; ctx.lineWidth = 2 * px; ctx.setLineDash([8 * px, 6 * px]);
    ctx.strokeRect(0, 0, w, h); ctx.setLineDash([]);
  }

  // No modo de colagem o que não vai para a parede some do projetor e fica apagado no notebook.
  const alpha = visible => visible ? 1 : real ? 0 : 0.16;

  for (const b of S.bars) {
    ctx.globalAlpha = alpha(!S.paste.on || S.paste.bars);
    if (!ctx.globalAlpha) continue;
    if (outline) {
      const lx = 1.5 * px, ly = 1.5 / sy;
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.y, b.w, ly); ctx.fillRect(b.x, b.y + b.h - ly, b.w, ly);
      ctx.fillRect(b.x, b.y, lx, b.h); ctx.fillRect(b.x + b.w - lx, b.y, lx, b.h);
    } else { ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, b.w, b.h); }
    if (b.id === selId) {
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
    ctx.globalAlpha = alpha(!S.paste.on || inPaste(s));
    if (!ctx.globalAlpha) return;
    const R = starRadius(s.size);
    drawStar(s.x, s.y, s.size, s.rot, S.types[s.type].color, outline, 1.5 * px);
    if (s.id === selId) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * px; ctx.setLineDash([3 * px, 3 * px]);
      ctx.beginPath(); ctx.ellipse(s.x, s.y, R + 4 * px, R + 4 * px, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (show.num) { ctx.fillStyle = '#c9d3df'; ctx.font = font(11 * px); ctx.fillText(i + 1, s.x + R + 3 * px, s.y - R); }
  });
  ctx.globalAlpha = 1;
}

/* ---------- telas da calibração ---------- */

// Retângulo cuja medida por fora é exatamente w × h.
function frameRect(x, y, w, h, line) { ctx.lineWidth = line; ctx.strokeRect(x + line / 2, y + line / 2, w - line, h - line); }
// Traço mínimo visível: na prévia reduzida as linhas engrossam em pixels da parede.
const wallLine = px => Math.max(px, 1.2 / camera().z);

function arrow(x1, y1, x2, y2, head) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  strokeLine(x1, y1, x2, y2);
  for (const [x, y, dir] of [[x1, y1, a], [x2, y2, a + Math.PI]]) {
    for (const s of [-0.45, 0.45]) strokeLine(x, y, x + Math.cos(dir + s) * head, y + Math.sin(dir + s) * head);
  }
}

// Etapa 2: retângulo branco com a largura A em cima e a altura B à direita.
function drawMeasure() {
  const { W, H } = wallScreen(), r = calibRect(W, H), right = r.x + r.w, bottom = r.y + r.h;
  useWallPx();
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  frameRect(r.x, r.y, r.w, r.h, wallLine(2));
  ctx.lineWidth = wallLine(1);
  // marcas nas pontas, do lado de fora, onde a trena encosta
  const t0 = H * 0.008, t1 = H * 0.03;
  for (const x of [r.x, right]) for (const [y, d] of [[r.y, -1], [bottom, 1]]) {
    strokeLine(x, y + d * t0, x, y + d * t1);
    const e = x === r.x ? -1 : 1; strokeLine(x + e * t0, y, x + e * t1, y);
  }
  const mid = r.x + r.w / 2, cy = r.y + r.h / 2, cross = H * 0.025;
  strokeLine(mid - cross, cy, mid + cross, cy); strokeLine(mid, cy - cross, mid, cy + cross);

  ctx.lineWidth = wallLine(2);
  const ay = r.y - H * 0.02, bx = right + W * 0.014, head = H * 0.02;
  arrow(r.x, ay, right, ay, head);
  arrow(bx, r.y, bx, bottom, head);
  const big = Math.min(H * 0.045, W * 0.03);
  ctx.textAlign = 'center'; ctx.font = font(big, 600);
  ctx.fillText('LARGURA A', mid, r.y - H * 0.04);
  const tx = (bx + W) / 2;
  ctx.fillText('B', tx, cy);
  ctx.font = font(Math.min(H * 0.028, W * 0.0165), 600);
  ctx.fillText('ALTURA', tx, cy + big * 0.8);
  ctx.textAlign = 'start';
}

// Etapa 3: cinco quadrados de 10 × 10 cm.
function drawSquares() {
  useWallPx();
  const { x: kx, y: ky } = S.scale, size = CHECK_CM * Math.min(kx, ky) * 0.26;
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = font(size, 500);
  for (const q of checkSquares()) {
    frameRect(q.x * kx, q.y * ky, q.s * kx, q.s * ky, wallLine(1.5));
    ctx.fillText(`${CHECK_CM} cm`, (q.x + q.s / 2) * kx, (q.y + q.s / 2) * ky);
  }
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}

// Uma estrela de cada tamanho, lado a lado, para comparar com o adesivo.
function drawStarTest() {
  const { sizes, outline } = view.wall, { x: kx, y: ky } = S.scale, { max, gap, x: mid, y } = starTestLayout();
  const label = gap * kx * 0.15, off = (starRadius(max) + 1) * ky + label; // sobra espaço em volta para segurar o adesivo
  TYPES.forEach((t, i) => {
    const x = mid + (i - 1) * gap;
    useCm();
    drawStar(x, y, sizes[t.id], 0, S.types[t.id].color, outline, (realMode() ? 1 : 2) / pxPerCmX());
    useWallPx();
    ctx.fillStyle = '#c9d3df'; ctx.textAlign = 'center';
    ctx.font = font(label, 600); ctx.fillText(t.name.toUpperCase(), x * kx, y * ky - off);
    ctx.font = font(label); ctx.fillText(fieldText(sizes[t.id]) + ' cm', x * kx, y * ky + off + label * 0.7);
  });
  ctx.textAlign = 'start';
}

/* ================= painel ================= */

// Escreve no campo, a não ser que a pessoa esteja digitando nele agora.
function setVal(id, v) {
  const el = $(id);
  if (el !== document.activeElement || !document.hasFocus()) { el.value = v; el.removeAttribute('aria-invalid'); }
}
const setNum = (id, v, min) => setVal(id, fieldText(v, min));

const starSvg = `<svg viewBox="-1 -1 2 2"><path style="stroke:none" d="M${STAR_POINTS.map(p => p.map(n => (n * .98).toFixed(3)).join(' ')).join('L')}Z"/></svg>`;
function buildPanel() {
  $('tools').innerHTML = TYPES.map(t =>
    `<button id="t-${t.id}" data-tool="${t.id}" title="Colocar estrela ${t.name.toLowerCase()} (${t.key})"><span class="pic">${starSvg}</span><span>${t.name}</span><kbd>${t.key}</kbd></button>`
  ).join('') + `<button id="t-${SELECT_TOOL.id}" data-tool="${SELECT_TOOL.id}" title="Selecionar e mover (${SELECT_TOOL.key})"><span class="pic"><svg viewBox="0 0 24 24" style="width:22px;height:22px"><use href="#i-pointer"/></svg></span><span>Mover</span><kbd>${SELECT_TOOL.key}</kbd></button>`;
  $('typeRows').innerHTML = '<span class="head">Tipo</span><span class="head">Cor</span><span class="head">Tamanho</span>' + TYPES.map(t => `
    <label for="z-${t.id}">${t.name}</label>
    <input type="color" id="c-${t.id}" aria-label="Cor das estrelas: ${t.name.toLowerCase()}">
    <span class="unit" title="Largura de ponta a ponta. Muda todas as estrelas deste tipo."><input type="text" inputmode="decimal" class="num" id="z-${t.id}" data-step="0.1"><i>cm</i></span>`).join('');
  $('distCounts').innerHTML = TYPES.map(t =>
    `<label class="field">${t.plural}<input type="number" id="${t.distId}" min="0" max="999" step="1" value="${t.count}"></label>`).join('');
  $('s-type').innerHTML = TYPES.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
  $('counts').innerHTML = '<b id="n-total">0</b> <span id="n-word"></span>' +
    TYPES.map(t => `<i title="${t.plural}">${t.short}: <b id="n-${t.id}">0</b></i>`).join('');
  $('pasteFilter').innerHTML = [{ id: ALL_STARS, plural: 'Todas' }, ...TYPES].map(t => `<button data-filter="${t.id}">${t.plural}</button>`).join('');
  $('testRows').innerHTML = TYPES.map(t =>
    `<label>${t.name}<span class="unit"><input type="text" inputmode="decimal" class="num" id="v-${t.id}" data-step="0.1"><i>cm</i></span></label>`).join('');
}

// O que está visível muda o espaço da prévia, então roda antes de draw().
function updateModes() {
  const cl = document.body.classList;
  cl.toggle('real', realMode());
  cl.toggle('measuring', view.wall.mode !== 'normal');
  if (IS_PROJ) return;
  $('wizard').hidden = view.step === null;
  $('modeBar').hidden = view.step !== null || !(S.paste.on || view.preview);
  $('pasteBar').hidden = !S.paste.on;
  $('previewBar').hidden = S.paste.on;
  if (view.step !== null) updateWizard();
  const center = realMode() ? view.W / 2 : areaCenter()[0];
  for (const id of ['wizard', 'modeBar', 'toast']) $(id).style.left = center + 'px';
  $('toast').style.bottom = view.step === null ? '' : view.H - $('wizard').offsetTop + 10 + 'px';
}

function updatePanel() {
  if (IS_PROJ) return;
  const paste = S.paste.on;

  // ferramentas: ícones com as cores e a proporção dos tamanhos configurados
  const biggest = Math.max(...TYPES.map(t => S.types[t.id].size));
  for (const t of [...TYPES, SELECT_TOOL]) {
    const b = $('t-' + t.id), active = view.tool === t.id;
    b.classList.toggle('on', active); b.setAttribute('aria-pressed', active);
    if (!TYPE[t.id]) continue;
    const pic = b.querySelector('.pic svg'), size = clamp(28 * S.types[t.id].size / biggest, 9, 28);
    pic.style.width = pic.style.height = size + 'px'; pic.style.fill = S.types[t.id].color;
  }

  for (const t of TYPES) {
    setNum('z-' + t.id, S.types[t.id].size);
    setVal('c-' + t.id, S.types[t.id].color);
    $('n-' + t.id).textContent = S.stars.filter(s => s.type === t.id).length;
  }
  $('n-total').textContent = S.stars.length;
  $('n-word').textContent = S.stars.length === 1 ? 'estrela' : 'estrelas';

  const bt = selBar() || S.bars[S.bars.length - 1] || S.barNew;
  setNum('nb-h', round1(bt.h)); setNum('nb-y', round1(bt.y)); setVal('nb-c', bt.color);
  $('n-bars').textContent = S.bars.length || '';

  for (const k of SHOW_KEYS) $('o-' + k).checked = S.show[k];
  $('o-preview').checked = view.preview;
  $('wallRow').hidden = !view.preview;
  setVal('o-wall', S.wallColor);

  updateCalibration();
  updateContext();
  updateDistNote();

  // modo de colagem: o que muda o desenho fica inacessível
  for (const el of document.querySelectorAll('.lockable')) el.inert = paste;
  $('panel').inert = view.step !== null;
  $('paste').setAttribute('aria-pressed', paste);
  $('paste').disabled = view.step !== null;
  for (const b of $('pasteFilter').children) { const active = b.dataset.filter === S.paste.type; b.classList.toggle('on', active); b.setAttribute('aria-pressed', active); }
  $('pasteBars').checked = S.paste.bars;

  $('z-txt').textContent = Math.round(camera().z * 100) + '%';
  $('undo').disabled = !history.undo.length || paste;
  $('redo').disabled = !history.redo.length || paste;
  $('f-load').disabled = paste;
  $('project').title = view.peer ? 'Põe a janela do projetor em tela cheia' : 'Projeta nesta tela, em tela cheia (H volta)';
  $('toggle').setAttribute('aria-expanded', !document.body.classList.contains('nopanel'));
  watchCalibration();
}

const CAL_LABEL = { none: 'Não calibrado', check: 'Verificar calibração', ok: 'Calibrado' };
function updateCalibration() {
  const { state, issues } = calibStatus(), b = boardSize(), ws = wallScreen();
  for (const id of ['calState', 'calPill']) { $(id).textContent = CAL_LABEL[state]; $(id).className = 'state ' + state; }
  $('calNone').hidden = state !== 'none'; $('calDone').hidden = state === 'none';
  $('cal-w').textContent = fmt1(b.w) + ' cm';
  $('cal-h').textContent = fmt1(b.h) + ' cm';
  $('cal-res').textContent = physical(ws).join(' × ') + ' px';
  $('cal-res').title = `Escala: ${fmt(S.scale.x)} × ${fmt(S.scale.y)} px/cm`;
  const list = $('calIssues');
  list.hidden = !issues.length;
  if (list.textContent !== issues.join('')) list.replaceChildren(...issues.map(t => Object.assign(document.createElement('li'), { textContent: t })));

  const ps = $('projStatus');
  ps.textContent = view.peer ? `Projetor conectado: ${physical(view.peer).join(' × ')} px${view.peer.fs ? ', tela cheia' : ''}` : 'Projetor não conectado';
  ps.className = 'state ' + (view.peer ? 'ok' : '');
}

// Propriedades do elemento selecionado, num cartão sobre a prévia.
let ctxLeft = false;
function updateContext() {
  const can = !realMode() && !frozen(), s = can && selStar(), b = can && selBar();
  $('ctxStar').hidden = !s; $('ctxBar').hidden = !b;
  if (!s && !b) return;
  const card = $(s ? 'ctxStar' : 'ctxBar'), a = viewArea();
  card.querySelector('fieldset').disabled = locked();
  card.title = locked() ? 'Elementos travados: destrave em Exibição para alterar' : '';
  if (s) {
    setVal('s-type', s.type); setNum('s-z', s.size); setNum('s-r', Math.round(s.rot), 0);
    setNum('s-x', round1(s.x)); setNum('s-y', round1(s.y));
    if (!drag) { // passa para o outro lado se for cobrir a estrela
      const c = camera(), px = (s.x - c.x) * pxPerCmX(), py = (s.y - c.y) * pxPerCmY();
      ctxLeft = px > a.w - card.offsetWidth - 40 && py < card.offsetTop + card.offsetHeight + 24;
    }
  } else {
    setNum('f-x', round1(b.x)); setNum('f-y', round1(b.y)); setNum('f-w', round1(b.w)); setNum('f-h', round1(b.h)); setVal('f-c', b.color);
    ctxLeft = false;
  }
  card.style.left = (ctxLeft ? 12 : a.w - card.offsetWidth - 12) + 'px';
}

let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), Math.max(2400, msg.length * 55));
}

/* ================= ações ================= */

function setTool(id) {
  view.tool = id; sync.sendState(); render();
  if (realMode()) toast(TYPE[id] ? 'Estrela ' + TYPE[id].name.toLowerCase() : 'Selecionar e mover');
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
  if (s) edit(() => { const n = { ...s, id: uid(), x: round1(s.x + s.size * 1.5) }; delete n.auto; S.stars.push(n); view.selId = n.id; });
  if (b) edit(() => { const n = { ...b, id: uid(), y: round1(b.y + b.h + 5) }; S.bars.push(n); view.selId = n.id; });
}
function setStarType(typeId) {
  const s = selStar(); if (!s || !TYPE[typeId]) return;
  edit(() => { s.type = typeId; s.size = S.types[typeId].size; });
}
function addBar() {
  const n = S.barNew, b = board();
  const added = edit(() => {
    const bar = { id: uid(), x: 0, y: round1(Math.min(n.y, Math.max(0, b.h - n.h))), w: b.w, h: n.h, color: n.color };
    S.bars.push(bar); view.selId = bar.id;
  });
  if (added) toast('Faixa adicionada');
}

// Tamanho de um tipo: muda o padrão e todas as estrelas DAQUELE tipo.
function setTypeSize(typeId, size) {
  S.types[typeId].size = size;
  for (const s of S.stars) if (s.type === typeId) s.size = size;
}
// Tamanho de uma estrela: muda só ela e vira o padrão das próximas do mesmo tipo.
function setStarSize(s, size) { s.size = size; S.types[s.type].size = size; }

/* ================= distribuição (algoritmo em distribute.js) ================= */

// Opções do formulário, lembradas neste navegador.
const DIST_FIELDS = [...TYPES.map(t => t.distId), 'r-d', 'r-m', 'r-rot', 'r-even', 'r-rep'];
function loadDistOptions() {
  const saved = readJSON(DIST_KEY) || {};
  if (typeof saved['r-rot'] === 'string') saved['r-rot'] = saved['r-rot'] === 'random'; // era uma lista até a versão 8
  for (const id of DIST_FIELDS) {
    if (!(id in saved)) continue;
    const el = $(id);
    if (el.type === 'checkbox') el.checked = !!saved[id];
    else if (Number.isFinite(parseDecimal(saved[id]))) el.value = el.type === 'number' ? saved[id] : fieldText(parseDecimal(saved[id]), 0);
  }
}
function saveDistOptions() {
  writeJSON(DIST_KEY, Object.fromEntries(DIST_FIELDS.map(id => { const el = $(id); return [id, el.type === 'checkbox' ? el.checked : el.value]; })));
}
function distOptions() {
  const cm = id => Math.max(0, parseDecimal($(id).value) || 0);
  return {
    counts: Object.fromEntries(TYPES.map(t => [t.id, clamp(parseInt($(t.distId).value, 10) || 0, 0, 999)])),
    minDist: cm('r-d'), margin: cm('r-m'),
    randomRotation: $('r-rot').checked, even: $('r-even').checked, replace: $('r-rep').checked,
  };
}
const distTotal = counts => TYPES.reduce((n, t) => n + counts[t.id], 0);

// renew: "Gerar nova versão" sempre troca a última distribuição, mesmo sem "Substituir estrelas atuais".
function runDistribution(renew) {
  if (pasteBlocks()) return;
  const o = distOptions(), total = distTotal(o.counts), { w, h } = board();
  if (!total) { toast('Informe quantas estrelas distribuir'); return; }
  const kept = o.replace ? [] : S.stars.filter(s => !(renew && s.auto));
  const input = {
    w, h, margin: o.margin, minDist: o.minDist, bars: S.bars, even: o.even,
    fixed: kept.map(s => ({ x: s.x, y: s.y, r: starRadius(s.size), type: s.type })),
    groups: TYPES.map(t => ({ type: t.id, count: o.counts[t.id], r: starRadius(S.types[t.id].size) })),
  };
  const res = Distribution.distribute(input), placed = res.placed.length;
  if (placed) {
    edit(() => {
      const fresh = res.placed.map(p => ({
        id: uid(), type: p.type, x: p.x, y: p.y, rot: o.randomRotation ? Math.round(Math.random() * 72) : 0,
        size: S.types[p.type].size, auto: true,
      }));
      S.stars = [...kept.map(({ auto, ...s }) => s), ...fresh];
      view.selId = null;
    });
  }
  view.distNote = res.missingTotal ? distReport(o, input, res, total) : null;
  toast(res.missingTotal ? `${placed} de ${total} estrelas posicionadas` : `${plural(total, 'estrela distribuída', 'estrelas distribuídas')}`);
  render();
}

// Explica o que ficou de fora e o que fazer para caber.
function distReport(o, input, res, total) {
  const placed = res.placed.length, left = res.missingTotal, tips = [];
  const which = TYPES.filter(t => res.missing[t.id]).map(t => plural(res.missing[t.id], t.name.toLowerCase(), t.plural.toLowerCase())).join(', ');
  const d = Distribution.suggestMinDist(input);
  if (!S.scale.calibrated) tips.push(`Calibre o projetor: sem calibração a área tem só ${fmt(input.w)} × ${fmt(input.h)} cm.`);
  if (d !== null && d < o.minDist) tips.push(`Use distância mínima de até ${fmt(d)} cm.`);
  if (placed) tips.push(`Peça no máximo ${plural(placed, 'estrela', 'estrelas')}.`);
  if (!o.even) tips.push('Ligue a distribuição homogênea, que aproveita melhor o espaço.');
  if (d === null) {
    tips.push(o.margin > 0 ? 'Diminua a margem da borda.' : 'Diminua as estrelas ou as faixas.');
    if (input.fixed.length) tips.push('Ligue “Substituir estrelas atuais”.');
  }
  return { title: placed ? `${placed} de ${total} estrelas posicionadas.` : 'Nenhuma estrela coube. O desenho não mudou.',
    text: `${left === 1 ? 'Ficou' : 'Ficaram'} de fora ${left} (${which}) para respeitar as distâncias. Para caber:`, tips };
}
function updateDistNote() {
  const n = view.distNote, el = $('distNote');
  el.hidden = !n;
  if (!n || el.note === n) return;
  el.note = n;
  const make = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const ul = document.createElement('ul'); ul.append(...n.tips.map(t => make('li', t)));
  el.replaceChildren(make('b', n.title), make('div', n.text), ul);
}

/* ================= calibração ================= */

const physical = s => [Math.round(s.W * s.dpr), Math.round(s.H * s.dpr)];
const percent = v => Math.round(v * 100) + '%';

// Compara a tela de agora com a da calibração. Devolve o que mudou e pode afetar as medidas.
function calibStatus() {
  const { calibrated, ref } = S.scale;
  if (!calibrated) return { state: 'none', issues: [] };
  if (!ref) return { state: 'check', issues: ['Calibração feita em uma versão anterior do site. Confira os quadrados de 10 cm.'] };
  const live = liveScreen(), issues = [];
  // editando na mesma tela que foi calibrada: o tamanho da janela não importa, o zoom sim
  const now = live || (ref.proj ? null : thisScreen());
  if (now) {
    const [w0, h0] = physical(ref), [w1, h1] = physical(now), name = now.proj ? 'A janela do projetor' : 'A projeção';
    if (live && (Math.abs(w1 - w0) > 2 || Math.abs(h1 - h0) > 2)) {
      if (ref.fs && !now.fs) issues.push(`${name} saiu da tela cheia.`);
      else if (!ref.fs && now.fs) issues.push(`${name} entrou em tela cheia depois da calibração.`);
      else if (now.fs) issues.push(`A resolução mudou de ${w0} × ${h0} para ${w1} × ${h1} px.`);
      else issues.push(`${name} mudou de tamanho: de ${w0} × ${h0} para ${w1} × ${h1} px.`);
    }
    if (Math.abs(now.dpr / ref.dpr - 1) > 0.01) {
      issues.push(now.zoom !== ref.zoom
        ? `O zoom do navegador mudou de ${percent(ref.zoom)} para ${percent(now.zoom)}. Ctrl + 0 volta para 100%.`
        : `A escala de exibição da tela mudou de ${percent(ref.dpr)} para ${percent(now.dpr)}.`);
    }
  }
  return { state: issues.length ? 'check' : 'ok', issues };
}

// Avisa quando o estado muda, depois de estabilizar (entrar em tela cheia gera medidas passageiras).
const watch = { key: null, timer: null };
function watchCalibration() {
  const { state, issues } = calibStatus(), key = state + issues.join();
  if (key === watch.key || view.step !== null) return;
  const first = watch.key === null;
  watch.key = key;
  clearTimeout(watch.timer);
  const apply = () => {
    if (calibStatus().state !== state) return;
    $('sec-calib').open = state !== 'ok';
    if (state === 'check') toast('Verifique a calibração. ' + issues[0]);
  };
  if (first) apply(); else watch.timer = setTimeout(apply, 700);
}

const WALL_MODE = { rect: 'rect', squares: 'squares', stars: 'stars' };
const STEP_TITLE = { prep: 'Preparar o projetor', rect: 'Medir a projeção', squares: 'Conferir a precisão', stars: 'Teste com estrelas reais' };
const STEP_NUM = { prep: 1, rect: 2, squares: 3 };

// Vai para uma etapa da calibração guiada (null fecha). Sem janela do projetor, as
// etapas projetadas usam esta tela, em tela cheia.
function goStep(step) {
  const wasMeasuring = view.wall.mode !== 'normal';
  if (step && view.step === null) { setPreview(false); view.selId = null; view.cam = { ...view.cam, auto: true }; }
  view.step = step;
  view.wall = { ...view.wall, mode: WALL_MODE[step] || 'normal' };
  view.measured = false;
  if (!view.peer) {
    if (view.wall.mode !== 'normal') fullscreen(true);
    else if (wasMeasuring) fullscreen(false);
  }
  $('toast').classList.remove('show');
  endGroup(); sync.sendState(); render();
  if (step === 'rect') setTimeout(() => { $('m-w').focus(); $('m-w').select(); }, 60);
}
function startCalibration() { $('m-w').value = $('m-h').value = ''; goStep('prep'); }

function updateWizard() {
  const { step } = view;
  for (const el of document.querySelectorAll('[data-stage]')) el.hidden = el.dataset.stage !== step;
  $('wizTitle').textContent = STEP_TITLE[step];
  $('wizard').classList.toggle('low', step === 'squares');
  $('wizSteps').textContent = STEP_NUM[step] ? `Etapa ${STEP_NUM[step]} de 3` : '';
  if (step === 'prep') {
    const p = view.peer;
    $('prepTarget').innerHTML = !p ? 'Nenhuma segunda tela conectada: a medição será feita <b>nesta tela</b>, em tela cheia.'
      : `A medição usa a <b>janela do projetor</b>: ${physical(p).join(' × ')} px, ${p.fs ? 'em tela cheia' : '<b>ainda fora da tela cheia</b>'}${p.fs && p.zoom !== 1 ? `, <b>com zoom de ${percent(p.zoom)}</b>` : ''}.`;
    $('m-open').hidden = !!p;
    $('m-fs').hidden = !p || p.fs;
  } else if (step === 'rect') {
    const m = readMeasures(), msg = view.measured && m.error ? m.error : m.warning;
    $('m-note').hidden = !msg; $('m-note').textContent = msg || '';
    $('m-w').toggleAttribute('aria-invalid', false); $('m-h').toggleAttribute('aria-invalid', false);
    if (view.measured && m.error) $(m.field).setAttribute('aria-invalid', 'true');
  } else if (step === 'squares') {
    const b = boardSize(), { issues } = calibStatus(), diff = scaleDiff(S.scale.x, S.scale.y);
    $('sq-area').innerHTML = `Área projetada: <b>${fmt1(b.w)} × ${fmt1(b.h)} cm</b>`;
    const msg = issues.length ? issues.join(' ') : diff > SCALE_WARN ? diffWarning(diff) : '';
    $('sq-note').hidden = !msg; $('sq-note').textContent = msg;
    $('q-stars').hidden = S.paste.on;
  } else if (step === 'stars') {
    for (const t of TYPES) setNum('v-' + t.id, view.wall.sizes[t.id]);
    $('v-outline').classList.toggle('on', view.wall.outline); $('v-fill').classList.toggle('on', !view.wall.outline);
  }
}

const scaleDiff = (a, b) => Math.max(a / b, b / a) - 1;
const diffWarning = diff => `As escalas horizontal e vertical diferem ${fmt(diff * 100)}%. Confira as duas medidas e se o projetor está de frente para a parede.`;

// Lê e valida as medidas da etapa 2.
function readMeasures() {
  const ws = wallScreen(), r = calibRect(ws.W, ws.H), a = parseDecimal($('m-w').value), b = parseDecimal($('m-h').value);
  for (const [field, v, name] of [['m-w', a, 'largura A'], ['m-h', b, 'altura B']]) {
    if (!(v > 0)) return { field, error: `Informe a ${name} em centímetros, por exemplo 135,5.` };
    if (v < 10) return { field, error: `${fmt(v)} cm é pequeno demais para a ${name}. A medida é em centímetros: 1,5 m são 150 cm.` };
    if (v > 3000) return { field, error: `${fmt(v)} cm é grande demais para a ${name}. A medida é em centímetros.` };
  }
  const x = r.w / a, y = r.h / b, diff = scaleDiff(x, y);
  if (diff > SCALE_WRONG) {
    return { field: 'm-h', error: `As medidas não combinam com o retângulo: com ${fmt(a)} cm de largura, a altura deve ficar perto de ${fmt(a * r.h / r.w)} cm. Confira se A e B não estão trocadas.` };
  }
  return { x, y, warning: diff > SCALE_WARN ? diffWarning(diff) : null };
}
const screenRef = () => { const { W, H, dpr, zoom, fs, proj } = liveScreen() || thisScreen(); return { W, H, dpr, zoom, fs, proj }; };

function applyCalibration() {
  const m = readMeasures();
  if (m.error) { view.measured = true; render(); $(m.field).focus(); return; }
  S.scale = { x: m.x, y: m.y, calibrated: true, ref: screenRef() };
  view.cam = { ...view.cam, auto: true };
  commit(); goStep('squares');
}
// Os quadrados foram medidos e estão certos: as condições de agora viram a referência.
function confirmCalibration() {
  S.scale.ref = screenRef();
  commit(); goStep(null);
  toast('Calibração confirmada: estrelas em tamanho real');
}
function resetCalibration() {
  S.scale = defaults().scale;
  commit(); toast('Calibração apagada');
}

// Teste com estrelas reais: usa uma cópia dos tamanhos. O desenho da parede só muda ao confirmar.
function startStarTest() {
  if (!S.scale.calibrated) { startCalibration(); toast('Calibre primeiro: sem isso o tamanho na parede não é o real'); return; }
  view.wall = { ...view.wall, outline: true, sizes: Object.fromEntries(TYPES.map(t => [t.id, S.types[t.id].size])) };
  goStep('stars');
}
function confirmStarTest() {
  const { sizes } = view.wall, changed = TYPES.filter(t => sizes[t.id] !== S.types[t.id].size);
  goStep(null);
  if (changed.length) edit(() => { for (const t of changed) setTypeSize(t.id, sizes[t.id]); });
  toast('Tamanhos confirmados: ' + TYPES.map(t => fieldText(sizes[t.id])).join(' / ') + ' cm');
}

/* ================= prévia, colagem e projeção ================= */

// Prévia da parede pronta: só neste notebook, o projetor continua igual.
function setPreview(on) {
  if (on === view.preview || (on && (S.paste.on || view.step !== null))) return;
  view.preview = on;
  if (on) { view.camBefore = view.cam; view.cam = { ...view.cam, auto: true }; select(null); }
  else view.cam = view.camBefore;
  render();
}

// Modo de colagem: camada por cima do desenho. show, lock e as estrelas não são tocados,
// então sair do modo já devolve tudo como estava.
function setPaste(on) {
  setPreview(false);
  drag = null; view.selId = null;
  S.paste = { on, type: ALL_STARS, bars: true };
  endGroup(); commit();
}
function setPasteFilter(change) { S.paste = { ...S.paste, ...change }; commit(); }

function setPanel(open) {
  reframe(() => document.body.classList.toggle('nopanel', !open));
  saveUI(); render();
}
function saveUI() {
  writeJSON(UI_KEY, {
    panel: !document.body.classList.contains('nopanel'),
    sections: Object.fromEntries([...document.querySelectorAll('.sec:not(#sec-calib)')].map(s => [s.id, s.open])),
  });
}
function loadUI() {
  const ui = readJSON(UI_KEY) || {};
  document.body.classList.toggle('nopanel', ui.panel === false);
  for (const [id, open] of Object.entries(ui.sections || {})) if ($(id)) $(id).open = !!open;
}

async function fullscreen(on, quiet = false) {
  try {
    if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
    else if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch (e) { if (!quiet) toast('Tela cheia bloqueada aqui; use F11 no navegador'); }
}
function setProjecting(on) {
  if (on) { setPreview(false); select(null); }
  view.projecting = on;
  fullscreen(on); render();
  if (on) toast('H volta para o painel');
}
// Com a janela do projetor aberta, é ela que vai para a tela cheia; senão, esta tela.
function project() {
  if (!view.peer) setProjecting(true);
  else if (view.peer.fs) toast('A janela do projetor já está em tela cheia');
  else fullscreenProjector();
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
  if (frozen() && realMode()) return;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  cv.setPointerCapture(e.pointerId);
  const [cx, cy] = toCm(e.clientX, e.clientY);
  const panButton = e.button === 1 || e.button === 2 || frozen();
  const group = 'drag:' + (++dragSerial);
  const star = panButton ? null : starAt(cx, cy);
  const edge = panButton || star || locked() ? null : barEdgeAt(cx, cy);
  const bar = panButton || star || edge ? null : barAt(cx, cy);
  endGroup();

  if (edge) {
    view.selId = edge.o.id;
    drag = { mode: 'resize', o: edge.o, edge, x0: cx, y0: cy, r0: { x: edge.o.x, y: edge.o.y, w: edge.o.w, h: edge.o.h }, group };
  } else if (star || bar) {
    const o = star || bar;
    view.selId = o.id;
    if (!locked()) drag = { mode: 'move', o, dx: o.x - cx, dy: o.y - cy, group };
  } else if (!panButton && TYPE[view.tool] && !locked() && insideBoard(cx, cy)) {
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
    const edge = !frozen() && !locked() && !starAt(cx, cy) && barEdgeAt(cx, cy);
    cv.style.cursor = frozen() ? 'default' : edge ? edgeCursor(edge)
      : (starAt(cx, cy) || barAt(cx, cy)) ? 'grab' : TYPE[view.tool] && !locked() && insideBoard(cx, cy) ? 'crosshair' : 'default';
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
  const s = frozen() ? null : selStar();
  if (e.ctrlKey) e.preventDefault(); // o zoom do navegador estragaria a calibração
  if (!realMode() && (!s || e.ctrlKey)) {
    e.preventDefault();
    zoomAt(e.deltaY > 0 ? 1 / 1.15 : 1.15, e.clientX, e.clientY);
    return;
  }
  if (!s || e.ctrlKey || locked()) return;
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
  const el = e.target, typing = el.matches('input[type=text], input[type=number], textarea, select');
  if (typing) {
    if (e.key === 'Escape') el.blur();
    if (e.key === 'Enter' && view.step === 'rect') $('m-apply').click();
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && el.matches('button, summary, input')) return;
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && (k === 'z' || k === 'y')) {
    e.preventDefault();
    if (view.step === null && view.wall.mode === 'normal') (k === 'y' || e.shiftKey ? redo : undo)();
    return;
  }
  if (ctrl) return;

  if (k === 'escape') {
    if (view.step !== null) goStep(null);
    else if (view.preview) setPreview(false);
    else if (view.projecting && !selected()) setProjecting(false);
    else select(null);
    return;
  }
  if (k === 'f') { fullscreen(!document.fullscreenElement); return; }
  if (k === 'h' && !IS_PROJ && view.step === null) {
    if (view.projecting) setProjecting(false);
    else setPanel(document.body.classList.contains('nopanel'));
    return;
  }
  if (k === 'p' && !realMode()) { setPreview(!view.preview); return; }
  if (frozen()) return;

  if (k === 'g') { S.show.grid = !S.show.grid; commit(); return; }
  const tool = [...TYPES, SELECT_TOOL].find(t => t.key === k);
  if (tool) { setTool(tool.id); return; }
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  if (arrows[k]) {
    e.preventDefault();
    const step = e.shiftKey ? 5 : e.altKey ? 0.1 : 0.5;
    if (!locked()) moveSelected(arrows[k][0] * step, arrows[k][1] * step);
    return;
  }
  if (locked()) return;
  if (k === 'b') addBar();
  else if (k === 'delete' || k === 'backspace') deleteSelected();
  else if (k === 'r') rotateSelected(e.shiftKey ? -15 : 15);
});

/* ================= ligação do painel ================= */

// Setas para cima e para baixo mudam o número, como num campo numérico comum.
function bindStep(el) {
  el.addEventListener('keydown', e => {
    const dir = { ArrowUp: 1, ArrowDown: -1 }[e.key], v = parseDecimal(el.value);
    if (!dir || !Number.isFinite(v)) return;
    e.preventDefault();
    el.value = fieldText(Math.round((v + dir * el.dataset.step) * 100) / 100, 0);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
// Campo numérico que aplica enquanto digita. run(v, serial) só recebe valores válidos;
// serial muda a cada foco. Ao sair, o campo volta a mostrar o valor em uso.
function bindField(id, min, run) {
  const el = $(id);
  let serial = 0;
  el.addEventListener('focus', () => { serial++; });
  el.addEventListener('input', () => {
    const v = parseDecimal(el.value), ok = Number.isFinite(v) && v >= min;
    if (ok) { el.removeAttribute('aria-invalid'); run(v, serial); } else el.setAttribute('aria-invalid', 'true');
  });
  el.addEventListener('blur', () => { endGroup(); render(); });
}
// Cada vez que o campo recebe o foco começa um novo passo de desfazer.
// apply(v) devolve false se não mudou nada.
const bindNumber = (id, apply, min = -Infinity) => bindField(id, min, (v, serial) => edit(() => apply(v), id + ':' + serial));
function bindColor(id, apply) {
  const el = $(id);
  let serial = 0;
  el.addEventListener('focus', () => { serial++; });
  el.addEventListener('click', () => { serial++; });
  el.addEventListener('input', () => edit(() => apply(el.value), id + ':' + serial));
}
const on = (id, fn) => $(id).addEventListener('click', fn);
const onCheck = (id, fn) => $(id).addEventListener('change', e => fn(e.target.checked));

function bindPanel() {
  document.querySelectorAll('.num').forEach(bindStep);
  document.querySelectorAll('.sec').forEach(s => s.addEventListener('toggle', saveUI));

  // barra superior
  on('undo', undo);
  on('redo', redo);
  on('f-load', () => $('file').click());
  on('f-save', downloadJSON);
  on('paste', () => setPaste(!S.paste.on));
  on('openProj', openProjectorWindow);
  on('project', project);
  on('toggle', () => setPanel(document.body.classList.contains('nopanel')));
  on('exitReal', () => setProjecting(false));

  document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));

  // tipos de estrela: cada campo só conhece o próprio tipo
  for (const t of TYPES) {
    bindNumber('z-' + t.id, v => setTypeSize(t.id, v), 0.2);
    bindColor('c-' + t.id, c => { S.types[t.id].color = c; });
  }
  on('testSizes', startStarTest);

  // estrela selecionada
  const onStar = fn => v => { const s = selStar(); if (!s) return false; fn(s, v); };
  bindNumber('s-x', onStar((s, v) => { s.x = v; }));
  bindNumber('s-y', onStar((s, v) => { s.y = v; }));
  bindNumber('s-r', onStar((s, v) => { s.rot = wrapDeg(v); }));
  bindNumber('s-z', onStar(setStarSize), 0.2);
  $('s-type').addEventListener('change', e => { setStarType(e.target.value); e.target.blur(); });
  on('s-rl', () => rotateSelected(-15));
  on('s-rr', () => rotateSelected(15));
  on('s-dup', duplicateSelected);
  on('s-del', deleteSelected);

  // faixa selecionada
  const onBar = fn => v => { const b = selBar(); if (!b) return false; fn(b, v); };
  bindNumber('f-x', onBar((b, v) => { b.x = v; }));
  bindNumber('f-y', onBar((b, v) => { b.y = v; S.barNew.y = Math.max(0, v); }));
  bindNumber('f-w', onBar((b, v) => { b.w = v; }), 0.5);
  bindNumber('f-h', onBar((b, v) => { b.h = S.barNew.h = v; }), 0.5);
  bindColor('f-c', onBar((b, c) => { b.color = S.barNew.color = c; }));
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
  on('calib', startCalibration);
  on('calRedo', startCalibration);
  on('calCheck', () => goStep('squares'));
  on('calibReset', resetCalibration);
  on('calPill', () => { setPanel(true); $('sec-calib').open = true; });
  on('wizClose', () => goStep(null));
  on('m-open', openProjectorWindow);
  on('m-fs', fullscreenProjector);
  on('m-start', () => goStep('rect'));
  on('m-back', () => goStep('prep'));
  on('m-apply', applyCalibration);
  for (const id of ['m-w', 'm-h']) $(id).addEventListener('input', render);
  on('q-redo', () => goStep('rect'));
  on('q-stars', startStarTest);
  on('q-ok', confirmCalibration);
  for (const t of TYPES) {
    bindField('v-' + t.id, 0.2, v => { view.wall.sizes = { ...view.wall.sizes, [t.id]: v }; sync.sendState(); render(); });
  }
  const setOutline = outline => { view.wall.outline = outline; sync.sendState(); render(); };
  on('v-outline', () => setOutline(true));
  on('v-fill', () => setOutline(false));
  on('v-cancel', () => goStep(null));
  on('v-ok', confirmStarTest);

  // distribuição
  loadDistOptions();
  const showTotal = () => { $('r-total').textContent = distTotal(distOptions().counts); };
  for (const id of DIST_FIELDS) {
    $(id).addEventListener('input', () => { showTotal(); saveDistOptions(); if (view.distNote) { view.distNote = null; render(); } });
  }
  // valores fora do limite voltam para o que vai ser usado de verdade
  for (const t of TYPES) $(t.distId).addEventListener('change', e => { e.target.value = distOptions().counts[t.id]; saveDistOptions(); });
  for (const [id, key] of [['r-d', 'minDist'], ['r-m', 'margin']]) $(id).addEventListener('change', e => { e.target.value = fieldText(distOptions()[key], 0); saveDistOptions(); });
  showTotal();
  on('r-go', () => runDistribution(false));
  on('r-new', () => runDistribution(true));

  // exibição (não entra no desfazer)
  for (const k of SHOW_KEYS) onCheck('o-' + k, v => { S.show[k] = v; commit(); });
  onCheck('o-preview', setPreview);
  $('o-wall').addEventListener('input', e => { S.wallColor = e.target.value; commit(); });
  on('previewExit', () => setPreview(false));

  // modo de colagem
  for (const b of $('pasteFilter').children) b.addEventListener('click', () => setPasteFilter({ type: b.dataset.filter }));
  onCheck('pasteBars', v => setPasteFilter({ bars: v }));
  on('pasteExit', () => setPaste(false));

  // arquivo
  on('f-copy', async () => {
    try { await navigator.clipboard.writeText(layoutJSON()); toast('JSON copiado'); } catch (e) { toast('Não foi possível copiar'); }
  });
  $('file').addEventListener('change', importJSON);
  on('f-clear', () => {
    if (!S.stars.length && !S.bars.length) return;
    if (edit(() => { S.stars = []; S.bars = []; view.selId = null; })) toast('Tudo apagado. Ctrl + Z desfaz');
  });

  // zoom da prévia
  on('z-in', () => zoomAt(1.25, ...areaCenter()));
  on('z-out', () => zoomAt(1 / 1.25, ...areaCenter()));
  on('z-fit', () => { fitCam(); render(); });
  on('z-real', () => zoomTo(1, ...areaCenter()));
}

/* ================= arquivo ================= */

// O modo de colagem é da sessão, não do desenho.
function layoutJSON() {
  const { paste, ...layout } = S;
  return JSON.stringify({ app: 'projetor-estrelas', version: APP_VERSION, ...layout }, null, 1);
}
function downloadJSON() {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([layoutJSON()], { type: 'application/json' }));
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    a.download = `estrelas-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Desenho salvo em ' + a.download);
  } catch (e) { toast('Download bloqueado; use “Copiar JSON” em Ajuda e arquivo'); }
}
async function importJSON() {
  const f = $('file').files[0]; if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    if (!o || !(Array.isArray(o.stars) || Array.isArray(o.bars) || o.types)) throw new Error('não é um desenho');
    const loaded = edit(() => {
      const n = normalize(o);
      // a calibração é deste projetor, não do arquivo: a que já está valendo não é trocada
      if (S.scale.calibrated) n.scale = S.scale;
      n.paste = S.paste;
      S = n; view.selId = null; view.distNote = null;
    });
    if (loaded) toast('Desenho aberto');
  } catch (e) { toast('Este arquivo não é um desenho do Projetor de estrelas'); }
  $('file').value = '';
}

/* ================= janela do projetor ================= */

let projWindow = null;
function openProjectorWindow() {
  if (!sync.available) { toast('Este navegador não permite a janela separada; use “Projetar em tela cheia”'); return; }
  try { projWindow = window.open(location.href.split('#')[0] + '#projecao', 'projetor-estrelas-tela', 'popup,width=960,height=600'); } catch (e) { projWindow = null; }
  if (!projWindow) { toast('O navegador bloqueou a janela. Permita pop-ups para este site.'); return; }
  try { projWindow.focus(); } catch (e) {}
}
// Tela cheia só pode ser pedida com um clique. Onde o navegador deixa, o clique daqui
// é emprestado para a janela do projetor; senão, a pessoa clica lá.
const FULLSCREEN_MSG = 'tela-cheia';
function fullscreenProjector() {
  const ask = () => { if (view.peer && !view.peer.fs) toast('Clique em “Tela cheia” na janela do projetor'); };
  if (!projWindow || projWindow.closed) { ask(); return; }
  try { projWindow.postMessage(FULLSCREEN_MSG, { targetOrigin: '/', delegate: 'fullscreen' }); setTimeout(ask, 900); } catch (e) { ask(); }
}

function setupProjectorWindow() {
  document.body.classList.add('proj');
  $('projHint').hidden = false;
  on('ph-fs', () => fullscreen(true));
  on('ph-x', () => { $('projHint').hidden = true; });
  on('projFs', () => fullscreen(true));
  addEventListener('message', e => { if (e.source === window.opener && e.data === FULLSCREEN_MSG) fullscreen(true, true); });
}

/* ================= início ================= */

// Na parede, o ponteiro e os botões somem quando o mouse para.
let idleTimer;
addEventListener('pointermove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer); idleTimer = setTimeout(() => document.body.classList.add('idle'), 2500);
});
addEventListener('resize', resize);
document.addEventListener('fullscreenchange', () => {
  // Esc na tela cheia desta janela: volta para o editor
  if (!IS_PROJ && !document.fullscreenElement) {
    if (view.projecting) setProjecting(false);
    else if (!view.peer && view.wall.mode !== 'normal') goStep(view.step === 'rect' ? 'prep' : null);
  }
  resize();
});

buildPanel();
if (IS_PROJ) setupProjectorWindow(); else { loadUI(); bindPanel(); }
if (document.fonts) document.fonts.ready.then(render);
resize();
if (IS_PROJ) sync.announce();
else {
  sync.ping();
  if (!S.scale.calibrated) toast('Comece pela calibração para ver o tamanho real');
}

// para os testes automáticos
window.__estrelas = { get state() { return clone(S); }, view, board, checkSquares, calibStatus, parseDecimal, TYPES, APP_VERSION };
}
