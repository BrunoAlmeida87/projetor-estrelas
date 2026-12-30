'use strict';
/*
 * Distribuição homogênea de estrelas.
 *
 * Módulo puro: não conhece a tela nem o estado do site. Recebe medidas em cm e
 * devolve posições. Também roda no Node (ver tests/distribution.js).
 *
 * Regras rígidas, nunca relaxadas:
 *  - entre as pontas de duas estrelas sobra pelo menos `minDist`;
 *  - entre a ponta da estrela e a borda da imagem sobra pelo menos `margin`;
 *  - nenhuma estrela encosta numa faixa.
 * Quem não cabe com essas regras fica de fora e é contado em `missing`.
 *
 * Como o equilíbrio visual é obtido (modo homogêneo):
 *  1. melhor candidato: cada ponto nasce o mais longe possível dos outros;
 *  2. relaxamento: cada ponto anda para o centro da sua região (Lloyd), o que
 *     fecha os vazios. Poucas voltas, para não virar uma grade;
 *  3. mistura: os tamanhos são trocados entre os pontos até que estrelas iguais
 *     fiquem longe umas das outras;
 *  4. naturalidade: pequenos deslocamentos desfazem as fileiras;
 *  5. várias versões são geradas e fica a de melhor nota.
 */
const Distribution = (() => {

const BAR_GAP = 0.5;                 // folga entre a estrela e a faixa, em cm
const GRID = 0.1;                    // as posições são arredondadas para 0,1 cm
const EPS = 1e-6;
const HEX_LIMIT = Math.PI / Math.sqrt(12); // ocupação máxima possível de círculos no plano
const EASY_FILL = 0.6;               // ocupação que o algoritmo alcança com sobra

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sum = a => a.reduce((x, y) => x + y, 0);
function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- área permitida ---------- */

function makeArea({ w, h, margin, bars }) {
  const barDist = (b, x, y) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
  const range = r => [margin + r, w - margin - r, margin + r, h - margin - r];
  // Uma estrela de raio r pode ter o centro aqui?
  function ok(x, y, r) {
    const [x0, x1, y0, y1] = range(r);
    if (x < x0 - EPS || x > x1 + EPS || y < y0 - EPS || y > y1 + EPS) return false;
    for (const b of bars) if (barDist(b, x, y) < r + BAR_GAP - EPS) return false;
    return true;
  }
  // Leva o ponto para o lugar permitido mais próximo (pode falhar entre duas faixas; ok() confere depois).
  function push(p, r) {
    const [x0, x1, y0, y1] = range(r);
    p.x = clamp(p.x, x0, x1); p.y = clamp(p.y, y0, y1);
    for (const b of bars) {
      const need = r + BAR_GAP;
      if (barDist(b, p.x, p.y) >= need) continue;
      const exits = [
        [b.x - need, p.y], [b.x + b.w + need, p.y], [p.x, b.y - need], [p.x, b.y + b.h + need],
      ].filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
        .sort((a, c) => Math.hypot(a[0] - p.x, a[1] - p.y) - Math.hypot(c[0] - p.x, c[1] - p.y));
      if (exits.length) [p.x, p.y] = exits[0];
    }
  }
  // Pontos espalhados por igual na área livre: medem a área e servem de amostra para o relaxamento.
  function samples(r, wanted, rng) {
    const [x0, x1, y0, y1] = range(r);
    if (x1 < x0 || y1 < y0) return { pts: [], area: 0 };
    const W = Math.max(x1 - x0, GRID), H = Math.max(y1 - y0, GRID);
    let step = Math.sqrt(W * H / wanted), pts = [], cell = 0;
    for (let round = 0; round < 4; round++) {
      const nx = Math.max(1, Math.round(W / step)), ny = Math.max(1, Math.round(H / step));
      pts = []; cell = (W / nx) * (H / ny);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const x = x0 + (x1 - x0) * (i + rng()) / nx, y = y0 + (y1 - y0) * (j + rng()) / ny;
        if (ok(x, y, r)) pts.push([x, y]);
      }
      if (pts.length >= wanted / 4) break;
      step /= 2; // quase tudo coberto por faixas: olha mais de perto
    }
    return { pts, area: pts.length * cell };
  }
  return { ok, push, samples };
}

/* ---------- busca de vizinhos ---------- */

function makeIndex(cell, w, h) {
  const cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
  const cells = Array.from({ length: cols * rows }, () => []);
  const cx = x => clamp(Math.floor(x / cell), 0, cols - 1), cy = y => clamp(Math.floor(y / cell), 0, rows - 1);
  const at = p => cells[cy(p.y) * cols + cx(p.x)];
  const add = p => at(p).push(p);
  const remove = p => { const c = at(p), i = c.indexOf(p); if (i >= 0) c.splice(i, 1); };
  function near(x, y, radius, fn) {
    const i1 = cx(x + radius), j1 = cy(y + radius);
    for (let j = cy(y - radius); j <= j1; j++) for (let i = cx(x - radius); i <= i1; i++) {
      for (const p of cells[j * cols + i]) fn(p);
    }
  }
  function nearest(x, y) {
    const limit = Math.max(cols, rows) * cell;
    for (let radius = cell; ; radius *= 2) {
      let best = null, d = Infinity;
      near(x, y, radius, p => { const e = Math.hypot(p.x - x, p.y - y); if (e < d) { d = e; best = p; } });
      if (d <= radius || radius > limit) return { p: best, d };
    }
  }
  return { add, remove, near, nearest };
}
function indexOf(points, cell, w, h) { const ix = makeIndex(cell, w, h); points.forEach(ix.add); return ix; }

/* ---------- etapas ---------- */

// 1. Melhor candidato: entre vários lugares sorteados, fica o mais longe de todos.
function seedPoints(n, ctx) {
  const { free, fixed, spacing, rng, w, h } = ctx;
  const ix = indexOf(fixed, spacing, w, h), pts = [];
  for (let i = 0; i < n; i++) {
    let best = null, bestD = -1;
    for (let c = 0; c < 16; c++) {
      const [x, y] = free[Math.floor(rng() * free.length)], { d } = ix.nearest(x, y);
      if (d > bestD) { bestD = d; best = { x, y }; }
    }
    pts.push(best); ix.add(best);
  }
  return pts;
}

// 2. Relaxamento de Lloyd: anda parte do caminho até o centro da região de cada ponto.
function relax(pts, ctx, amount) {
  const { free, fixed, spacing, w, h } = ctx;
  const ix = indexOf([...fixed, ...pts], spacing, w, h);
  for (const p of pts) { p.sx = 0; p.sy = 0; p.sn = 0; }
  for (const [x, y] of free) { const { p } = ix.nearest(x, y); if (p && p.sn !== undefined) { p.sx += x; p.sy += y; p.sn++; } }
  for (const p of pts) {
    if (!p.sn) continue;
    p.x += (p.sx / p.sn - p.x) * amount; p.y += (p.sy / p.sn - p.y) * amount;
  }
}

// Afasta pares que violam a distância mínima e devolve quem ainda está em conflito.
function separate(pts, ctx, rounds) {
  const { area, fixed, minDist, maxR, rng, w, h } = ctx;
  const reach = minDist + 2 * maxR;
  let bad = [];
  for (let round = 0; round <= rounds; round++) {
    const ix = indexOf([...fixed, ...pts], Math.max(reach, 0.5), w, h), last = round === rounds;
    bad = [];
    for (const p of pts) {
      let hit = !area.ok(p.x, p.y, p.r), dx = 0, dy = 0;
      ix.near(p.x, p.y, reach, q => {
        if (q === p) return;
        const need = minDist + p.r + q.r + GRID * 1.5; // sobra para o arredondamento
        let ex = p.x - q.x, ey = p.y - q.y, d = Math.hypot(ex, ey);
        if (d >= need) return;
        if (d < need - GRID * 1.5 - EPS) hit = true;
        if (d < EPS) { const a = rng() * 2 * Math.PI; ex = Math.cos(a); ey = Math.sin(a); d = 1; }
        const f = (need - Math.min(d, need)) / d * (q.fixed ? 1 : 0.5);
        dx += ex * f; dy += ey * f;
      });
      p.dx = dx; p.dy = dy;
      if (hit) bad.push(p);
    }
    if (last || !pts.some(p => p.dx || p.dy)) break;
    for (const p of pts) { p.x += p.dx * 0.9; p.y += p.dy * 0.9; area.push(p, p.r); }
  }
  return bad;
}

// 3. Mistura: energia alta quando estrelas do mesmo tipo estão próximas demais para a quantidade delas.
function mixTypes(pts, ctx) {
  const { fixed, areaSize, minDist, maxR, rng, w, h } = ctx;
  const all = [...fixed, ...pts], n = {};
  for (const p of all) n[p.type] = (n[p.type] || 0) + 1;
  const kinds = Object.keys(n);
  if (kinds.length < 2 || pts.length < 2) return;
  const ideal = Object.fromEntries(kinds.map(t => [t, Math.sqrt(areaSize / n[t])]));
  const reach = Math.max(...kinds.map(t => ideal[t])) * 1.5;
  const ix = indexOf(all, Math.max(reach / 2, 0.5), w, h);
  for (const p of pts) { p.nb = []; ix.near(p.x, p.y, reach, q => { if (q !== p) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < reach) p.nb.push([q, d]); } }); }
  const bond = (t, d) => { const k = d / (ideal[t] * 0.75); return Math.exp(-k * k); };
  const cost = (p, t, other) => { let e = 0; for (const [q, d] of p.nb) if (q !== other && q.type === t) e += bond(t, d); return e; };
  const fits = (p, r, other) => ctx.area.ok(p.x, p.y, r) &&
    p.nb.every(([q, d]) => q === other || d >= minDist + r + q.r - EPS) && reach >= minDist + 2 * maxR;
  const sameSize = new Set(all.map(p => p.r)).size === 1;
  let idle = 0;
  const limit = Math.min(pts.length * 120, 60000), patience = pts.length * 12;
  for (let i = 0; i < limit && idle < patience; i++, idle++) {
    const a = pts[Math.floor(rng() * pts.length)], b = pts[Math.floor(rng() * pts.length)];
    if (a.type === b.type) continue;
    const before = cost(a, a.type, b) + cost(b, b.type, a), after = cost(a, b.type, b) + cost(b, a.type, a);
    if (after >= before - 1e-4) continue;
    // trocar de tamanho só se os dois continuarem respeitando as distâncias
    if (ctx.strict && !sameSize && !(fits(a, b.r, b) && fits(b, a.r, a) && Math.hypot(a.x - b.x, a.y - b.y) >= minDist + a.r + b.r - EPS)) continue;
    [a.type, b.type] = [b.type, a.type]; [a.r, b.r] = [b.r, a.r];
    idle = 0;
  }
}

// Quanto uma posição participa de fileiras: vizinhas na mesma linha horizontal ou vertical
// e três estrelas seguidas em linha reta, igualmente espaçadas (pior nos eixos e diagonais).
function rowCost(x, y, self, near, spacing) {
  let cost = 0;
  const tol = 0.3 * spacing;
  const add = (ex, ey, ux, uy) => {
    const e = Math.hypot(ex, ey);
    if (e >= tol) return;
    const a = Math.abs(Math.atan2(uy, ux)) % (Math.PI / 4), axis = Math.min(a, Math.PI / 4 - a) < 0.09 ? 1.6 : 1;
    cost += (1 - e / tol) * axis;
  };
  for (let i = 0; i < near.length; i++) {
    const a = near[i];
    // vizinha quase na mesma linha horizontal ou vertical (acontece muito junto das bordas)
    const level = Math.min(Math.abs(a.x - x), Math.abs(a.y - y)) / spacing;
    if (level < 0.14 && Math.hypot(a.x - x, a.y - y) < 1.8 * spacing) cost += (1 - level / 0.14) * 0.45;
    for (let j = 0; j < near.length; j++) {
      if (i === j) continue;
      const b = near[j];
      if (j > i) add(a.x + b.x - 2 * x, a.y + b.y - 2 * y, b.x - a.x, b.y - a.y); // no meio de a e b
      add(2 * a.x - x - b.x, 2 * a.y - y - b.y, a.x - x, a.y - y);                 // na ponta: self, a, b
    }
  }
  return cost;
}

// 4. Naturalidade: tenta pequenos deslocamentos que desfaçam fileiras sem abrir vazios nem juntar estrelas.
function loosen(pts, ctx, rounds) {
  const { area, fixed, spacing, minDist, maxR, rng, w, h } = ctx;
  const reach = Math.max(1.7 * spacing, minDist + 2 * maxR);
  const ix = indexOf([...fixed, ...pts], Math.max(reach / 2, 0.5), w, h);
  for (const p of pts) { p.ox = p.x; p.oy = p.y; }
  for (let round = 0; round < rounds; round++) {
    for (const p of pts) {
      const near = [];
      ix.near(p.x, p.y, reach * 1.4, q => { if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) < reach * 1.4) near.push(q); });
      const cost = (x, y) => {
        let tight = 0;
        for (const q of near) { const d = Math.hypot(q.x - x, q.y - y) / spacing; if (d < 0.85) tight += (0.85 - d) * (0.85 - d); }
        const moved = Math.hypot(x - p.ox, y - p.oy) / spacing;
        return rowCost(x, y, p, near, spacing) * 0.35 + tight * 14 + moved * moved * 5;
      };
      let bx = p.x, by = p.y, best = cost(bx, by);
      for (let c = 0; c < 6; c++) {
        const a = rng() * 2 * Math.PI, m = Math.sqrt(rng()) * 0.3 * spacing;
        const x = p.ox + Math.cos(a) * m, y = p.oy + Math.sin(a) * m;
        if (!area.ok(x, y, p.r) || near.some(q => Math.hypot(q.x - x, q.y - y) < minDist + p.r + q.r + GRID * 1.5)) continue;
        const e = cost(x, y);
        if (e < best) { best = e; bx = x; by = y; }
      }
      if (bx !== p.x || by !== p.y) { ix.remove(p); p.x = bx; p.y = by; ix.add(p); }
    }
  }
}

// Arredonda e confere as regras rígidas, uma estrela por vez. Quem viola fica de fora.
function settle(pts, ctx) {
  const { area, fixed, minDist, maxR, w, h } = ctx, reach = minDist + 2 * maxR;
  const ix = indexOf(fixed, Math.max(reach, 0.5), w, h), placed = [], out = [];
  const free = (x, y, r) => {
    if (!area.ok(x, y, r)) return false;
    let ok = true;
    ix.near(x, y, reach, q => { if (ok && Math.hypot(q.x - x, q.y - y) < minDist + r + q.r - EPS) ok = false; });
    return ok;
  };
  const round = v => Math.round(v / GRID) * GRID;
  for (const p of pts) {
    let spot = null;
    for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const x = +(round(p.x) + i * GRID).toFixed(1), y = +(round(p.y) + j * GRID).toFixed(1);
      if (free(x, y, p.r)) { spot = { type: p.type, r: p.r, x, y }; break; }
    }
    if (spot) { placed.push(spot); ix.add(spot); } else out.push(p);
  }
  // quem sobrou tenta o melhor lugar livre em qualquer ponto da área
  const missing = [];
  for (const p of out) {
    let best = null, bestD = -1;
    for (const [fx, fy] of ctx.free) {
      const x = +round(fx).toFixed(1), y = +round(fy).toFixed(1);
      if (!free(x, y, p.r)) continue;
      const { d } = ix.nearest(x, y);
      if (d > bestD) { bestD = d; best = { type: p.type, r: p.r, x, y }; }
    }
    if (best) { placed.push(best); ix.add(best); } else missing.push(p);
  }
  return { placed, missing };
}

/* ---------- nota da distribuição ---------- */

// Quanto menor, melhor: vazios grandes, estrelas coladas, tamanhos repetidos juntos e fileiras.
function measure(stars, ctx) {
  const { free, fixed, areaSize, w, h } = ctx;
  const all = [...fixed, ...stars];
  if (all.length < 3) return { gap: 0, cv: 0, same: 0, rows: 0, score: 0 };
  const spacing = Math.sqrt(areaSize / all.length);
  const ix = indexOf(all, spacing, w, h), cells = new Map(all.map(p => [p, 0]));
  let gap = 0;
  for (const [x, y] of free) { const { p, d } = ix.nearest(x, y); cells.set(p, cells.get(p) + 1); if (d > gap) gap = d; }
  const mean = free.length / all.length;
  const cv = Math.sqrt(sum([...cells.values()].map(c => (c - mean) ** 2)) / all.length) / mean;
  // mesmo tamanho: distância até o igual mais próximo, comparada com o ideal para a quantidade
  const kinds = {};
  for (const p of all) (kinds[p.type] = kinds[p.type] || []).push(p);
  let same = 0, sameN = 0;
  for (const list of Object.values(kinds)) {
    if (list.length < 2) continue;
    const ideal = Math.sqrt(areaSize / list.length), kx = indexOf(list, ideal, w, h);
    for (const p of list) { kx.remove(p); same += Math.max(0, 0.8 - kx.nearest(p.x, p.y).d / ideal); sameN++; kx.add(p); }
  }
  let rows = 0;
  for (const p of stars) {
    const near = [];
    ix.near(p.x, p.y, 1.7 * spacing, q => { if (q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 1.7 * spacing) near.push(q); });
    rows += rowCost(p.x, p.y, p, near, spacing);
  }
  const m = { gap: gap / spacing, cv, same: sameN ? same / sameN : 0, rows: rows / Math.max(1, stars.length) };
  m.score = m.gap * 1.2 + m.cv * 2 + m.same * 2.5 + m.rows * 0.12;
  return m;
}

/* ---------- montagem ---------- */

function makeContext(o) {
  const { w, h, margin, minDist, bars, fixed, groups, rng } = o;
  const area = makeArea({ w, h, margin, bars });
  const total = sum(groups.map(g => g.count));
  const minR = Math.min(...groups.map(g => g.r)), maxR = Math.max(...groups.map(g => g.r), ...fixed.map(f => f.r));
  const inside = fixed.filter(f => f.x > 0 && f.y > 0 && f.x < w && f.y < h);
  const { pts: free, area: areaSize } = area.samples(minR, clamp((total + inside.length) * 40, 3000, 40000), rng);
  const spacing = Math.max(Math.sqrt(areaSize / Math.max(1, total + inside.length)), GRID);
  return { w, h, margin, minDist, bars, fixed: inside, area, free, areaSize, spacing, minR, maxR, rng, strict: false };
}

// Sequência de tipos já misturada na proporção pedida.
function typeSequence(groups, rng) {
  const total = sum(groups.map(g => g.count));
  const list = groups.flatMap(g => Array.from({ length: g.count }, (_, i) => ({ g, at: (i + rng()) / g.count })));
  return list.sort((a, b) => a.at - b.at).slice(0, total).map(x => x.g);
}

function solveEven(ctx, groups) {
  const seq = typeSequence(groups, ctx.rng);
  if (!seq.length || !ctx.free.length) return { placed: [], missing: seq.map(g => ({ type: g.type })) };
  const pts = seedPoints(seq.length, ctx);
  pts.forEach((p, i) => { p.type = seq[i].type; p.r = seq[i].r; });
  for (let i = 0; i < 4; i++) relax(pts, ctx, 0.75);
  ctx.strict = false; mixTypes(pts, ctx);
  pts.forEach(p => ctx.area.push(p, p.r));
  let bad = separate(pts, ctx, 40);
  // apertado: alterna relaxamento e afastamento até acomodar
  for (let i = 0; i < 10 && bad.length; i++) { relax(pts, ctx, 0.5); pts.forEach(p => ctx.area.push(p, p.r)); bad = separate(pts, ctx, 60); }
  if (!bad.length) { ctx.strict = true; mixTypes(pts, ctx); loosen(pts, ctx, 3); }
  else { const set = new Set(bad); pts.sort((a, b) => set.has(a) - set.has(b)); }
  return settle(pts, ctx);
}

// Modo solto: sorteio simples, só respeitando as regras rígidas.
function solveLoose(ctx, groups) {
  const { rng, free, area, minDist, maxR, fixed, w, h } = ctx, reach = minDist + 2 * maxR;
  const ix = indexOf(fixed, Math.max(reach, 0.5), w, h), placed = [], missing = [];
  for (const g of shuffle(groups.flatMap(g => Array(g.count).fill(g)), rng)) {
    let spot = null;
    for (let t = 0; t < 600 && !spot && free.length; t++) {
      const [fx, fy] = free[Math.floor(rng() * free.length)];
      const x = +fx.toFixed(1), y = +fy.toFixed(1);
      if (!area.ok(x, y, g.r)) continue;
      let ok = true;
      ix.near(x, y, reach, q => { if (ok && Math.hypot(q.x - x, q.y - y) < minDist + g.r + q.r - EPS) ok = false; });
      if (ok) spot = { type: g.type, r: g.r, x, y };
    }
    if (spot) { placed.push(spot); ix.add(spot); } else missing.push(g);
  }
  return { placed, missing };
}

// Reduz as quantidades mantendo a proporção entre os tamanhos.
function scaleGroups(groups, target) {
  const total = sum(groups.map(g => g.count)), out = groups.map(g => ({ ...g, exact: g.count * target / total }));
  out.forEach(g => { g.count = Math.floor(g.exact); });
  let left = target - sum(out.map(g => g.count));
  for (const g of [...out].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) g.count++;
  return out;
}

// Fração da área ocupada pelas estrelas somadas à metade da distância mínima em volta de cada uma.
function fill(ctx, groups, minDist) {
  const discs = groups.reduce((a, g) => a + g.count * Math.PI * (g.r + minDist / 2) ** 2, 0) +
    ctx.fixed.reduce((a, f) => a + Math.PI * (f.r + minDist / 2) ** 2, 0);
  const side = Math.sqrt(ctx.areaSize);                   // os círculos podem passar da área dos centros
  return discs / (ctx.areaSize + 4 * side * (ctx.minR + minDist / 2) * 0.9 + Math.PI * (ctx.minR + minDist / 2) ** 2);
}

/*
 * distribute({ w, h, margin, minDist, bars, fixed, groups, even, rng })
 *   groups: [{ type, count, r }]   r = raio da estrela, do centro à ponta
 *   fixed:  [{ x, y, r, type }]    estrelas que já estão na parede e não se mexem
 * devolve { placed: [{ type, x, y }], missing: { tipo: quantas }, missingTotal, quality }
 */
function distribute(options) {
  const o = { margin: 0, minDist: 0, bars: [], fixed: [], even: true, rng: Math.random, ...options };
  o.groups = o.groups.filter(g => g.count > 0);
  o.fixed = o.fixed.map(f => ({ ...f, fixed: true }));
  const total = sum(o.groups.map(g => g.count));
  const finish = (res, quality = null) => {
    const missing = Object.fromEntries(o.groups.map(g => [g.type, g.count - res.placed.filter(p => p.type === g.type).length]));
    return { placed: res.placed.map(({ type, x, y }) => ({ type, x, y })), missing, missingTotal: total - res.placed.length, quality };
  };
  if (!total) return finish({ placed: [] });
  const ctx = makeContext(o);
  if (!ctx.free.length) return finish({ placed: [] });
  if (!o.even) return finish(solveLoose(ctx, o.groups));

  const t0 = Date.now(), budget = ms => Date.now() - t0 < ms;
  let best = null, bestQ = null;
  const tryCounts = groups => {
    const res = solveEven(ctx, groups), q = measure(res.placed, ctx);
    if (!best || res.placed.length > best.placed.length || (res.placed.length === best.placed.length && q.score < bestQ.score)) { best = res; bestQ = q; }
    return res.placed.length >= sum(groups.map(g => g.count));
  };
  const impossible = fill(ctx, o.groups, o.minDist) > HEX_LIMIT * 1.15;
  let fits = !impossible && tryCounts(o.groups);
  // faltou muito pouco: vale insistir
  for (let i = 0; i < 4 && !fits && best && best.placed.length > total * 0.96; i++) fits = tryCounts(o.groups);
  if (fits) {
    for (let i = 0; i < 7 && budget(350); i++) tryCounts(o.groups); // coube: fica com a versão mais bonita
  } else {
    // não coube: procura a maior quantidade que cabe, na mesma proporção de tamanhos
    let lo = best ? best.placed.length : 0;
    let hi = Math.min(total - 1, Math.ceil(lo * 1.35) || total - 1);
    if (impossible) hi = Math.min(total - 1, Math.max(1, Math.floor(total * HEX_LIMIT / fill(ctx, o.groups, o.minDist) * 1.1)));
    for (let i = 0; i < 9 && lo < hi && budget(900); i++) {
      const mid = Math.ceil((lo + hi) / 2);
      tryCounts(scaleGroups(o.groups, mid));
      if (best.placed.length >= mid) lo = Math.max(mid, best.placed.length); else hi = mid - 1;
    }
  }
  return finish(best, bestQ);
}

// Maior distância mínima com que as mesmas quantidades cabem, ou null se nem encostadas cabem.
// A resposta é testada antes de ser sugerida.
function suggestMinDist(options) {
  const o = { margin: 0, bars: [], fixed: [], rng: Math.random, ...options, minDist: 0, even: true };
  o.groups = o.groups.filter(g => g.count > 0);
  o.fixed = o.fixed.map(f => ({ ...f, fixed: true }));
  const total = sum(o.groups.map(g => g.count)), ctx = makeContext(o);
  if (!total || !ctx.free.length) return null;
  let lo = 0, hi = options.minDist;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fill(ctx, o.groups, mid) <= EASY_FILL) lo = mid; else hi = mid; }
  for (let d = Math.floor(lo * 2) / 2, tries = 0; tries < 5; tries++) {
    ctx.minDist = d;
    if (solveEven(ctx, o.groups).placed.length >= total) return d;
    if (d <= 0) return null;
    d = Math.max(0, Math.floor(d * 0.8 * 2) / 2);
  }
  return null;
}

return { distribute, suggestMinDist, BAR_GAP };
})();
if (typeof module !== 'undefined') module.exports = Distribution;
