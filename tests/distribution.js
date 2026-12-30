// Testes do algoritmo de distribuição (distribute.js), sem navegador.
// Uso: node tests/distribution.js
'use strict';
const { distribute, suggestMinDist, BAR_GAP } = require('../distribute.js');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FALHA'} ${name}${ok ? '' : '  ' + detail}`);
  if (!ok) failures++;
}

// gerador com semente, para os testes darem sempre o mesmo resultado
const seeded = a => () => {
  a = a + 0x6D2B79F5 | 0;
  let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const radius = size => size / (2 * Math.sin(72 * Math.PI / 180));
const stars = (g, m, p, sizes = [2, 1.5, 1]) => [['grande', g], ['media', m], ['pequena', p]].map(([type, count], i) => ({ type, count, r: radius(sizes[i]) }));
const total = groups => groups.reduce((n, g) => n + g.count, 0);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const WALL = { w: 300, h: 168.7, margin: 3, minDist: 6, bars: [] };

// As 10 pontas de uma estrela com a rotação dada: confere o desenho real, não só o círculo em volta.
function corners(s, r, rot) {
  return Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI / 5 + rot, k = i % 2 ? 0.45 * r : r;
    return [s.x + k * Math.cos(a), s.y + k * Math.sin(a)];
  });
}

// Mede as regras rígidas sem usar nada do módulo.
function rules(o, placed, fixed = []) {
  const r = Object.fromEntries(o.groups.map(g => [g.type, g.r]));
  const list = placed.map(p => ({ ...p, r: r[p.type] }));
  let gap = Infinity, edge = Infinity, bar = Infinity;
  list.forEach((a, i) => {
    for (const b of [...list.slice(0, i), ...fixed]) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
    for (let rot = 0; rot < 1.3; rot += 0.1) for (const [x, y] of corners(a, a.r, rot)) {
      edge = Math.min(edge, x, y, o.w - x, o.h - y);
      for (const b of o.bars) bar = Math.min(bar, Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h)));
    }
  });
  return { gap, edge, bar };
}
const E = 1e-6;

/* ---------- regras rígidas ---------- */
{
  const cases = {
    'padrão (80 estrelas)': { ...WALL, groups: stars(20, 20, 40) },
    'com faixa atravessando': { ...WALL, bars: [{ x: 0, y: 80, w: 300, h: 7 }], groups: stars(20, 20, 40) },
    'três faixas, uma de pé': { ...WALL, bars: [{ x: 0, y: 40, w: 300, h: 7 }, { x: 0, y: 120, w: 300, h: 10 }, { x: 150, y: 47, w: 6, h: 73 }], groups: stars(30, 30, 50) },
    'tamanhos bem diferentes': { ...WALL, minDist: 3, groups: stars(15, 25, 60, [12, 5, 0.8]) },
    'sem margem': { ...WALL, margin: 0, groups: stars(40, 40, 80) },
    'cheio (700 estrelas)': { ...WALL, groups: stars(150, 200, 350) },
    'parede pequena': { w: 60, h: 40, margin: 1, minDist: 3, bars: [], groups: stars(8, 8, 16) },
  };
  for (const [name, o] of Object.entries(cases)) for (const even of name.startsWith('padrão') || name.startsWith('com') ? [true, false] : [true]) {
    const res = distribute({ ...o, even, rng: seeded(11) }), m = rules(o, res.placed), label = `${name}${even ? '' : ', modo solto'}`;
    check(`${label}: coloca todas nas quantidades pedidas`, res.missingTotal === 0 && o.groups.every(g => res.placed.filter(p => p.type === g.type).length === g.count), JSON.stringify(res.missing));
    check(`${label}: distância, margem e faixas respeitadas`, m.gap >= o.minDist - E && m.edge >= o.margin - E && m.bar >= BAR_GAP - E, JSON.stringify(m));
  }
}

/* ---------- não cabe tudo ---------- */
{
  const o = { ...WALL, minDist: 20, groups: stars(60, 80, 160) }, res = distribute({ ...o, rng: seeded(5) }), m = rules(o, res.placed);
  check('quando não cabe, a distância mínima não é reduzida', m.gap >= 20 - E && res.placed.length > 0, JSON.stringify(m));
  check('quando não cabe, a conta fecha', res.placed.length + res.missingTotal === 300 && Object.values(res.missing).reduce((a, b) => a + b) === res.missingTotal, JSON.stringify(res.missing));
  const share = t => res.placed.filter(p => p.type === t).length / res.placed.length;
  check('o que coube mantém a proporção dos tamanhos', Math.abs(share('grande') - 0.2) < 0.05 && Math.abs(share('pequena') - 160 / 300) < 0.05, `${share('grande')} ${share('pequena')}`);
  const d = suggestMinDist({ ...o, rng: seeded(6) });
  const again = distribute({ ...o, minDist: d, rng: seeded(7) });
  check('a distância sugerida faz caber tudo', d > 0 && d < 20 && again.missingTotal === 0, `sugeriu ${d}, faltaram ${again.missingTotal}`);
  // círculos de 11 cm de raio efetivo: menos de 55% de ocupação seria desperdício
  check('aproveita bem o espaço', res.placed.length >= 100, String(res.placed.length));

  const none = distribute({ ...WALL, margin: 90, groups: stars(5, 5, 5), rng: seeded(1) });
  check('margem maior que a parede: nada é colocado', none.placed.length === 0 && none.missingTotal === 15);
  check('sem lugar nem com distância zero: não sugere distância', suggestMinDist({ ...WALL, margin: 90, groups: stars(5, 5, 5) }) === null);
  check('zero estrelas', distribute({ ...WALL, groups: stars(0, 0, 0) }).placed.length === 0);
}

/* ---------- estrelas que já estão na parede ---------- */
{
  const fixed = Array.from({ length: 12 }, (_, i) => ({ x: 20 + i * 22, y: 60 + (i % 3) * 20, r: radius(4), type: 'grande' }));
  const o = { ...WALL, groups: stars(10, 20, 40) }, res = distribute({ ...o, fixed, rng: seeded(3) }), m = rules(o, res.placed, fixed);
  check('estrelas mantidas: as novas respeitam a distância até elas', res.missingTotal === 0 && m.gap >= 6 - E, JSON.stringify(m));
}

/* ---------- equilíbrio visual ---------- */
{
  const o = { ...WALL, groups: stars(20, 20, 40) }, N = total(o.groups), RUNS = 10;
  const spacing = Math.sqrt((o.w - 6) * (o.h - 6) / N);
  const random = seed => { // referência: posições ao acaso
    const rng = seeded(seed);
    return o.groups.flatMap(g => Array.from({ length: g.count }, () => ({ type: g.type, x: 3 + rng() * (o.w - 6), y: 3 + rng() * (o.h - 6) })));
  };
  function look(list) {
    const owned = new Map(list.map(s => [s, 0])), quarters = {};
    let hole = 0, cells = 0;
    for (let x = 4; x < o.w - 3; x += 2) for (let y = 4; y < o.h - 3; y += 2) {
      let best = null, d = Infinity;
      for (const s of list) { const e = Math.hypot(s.x - x, s.y - y); if (e < d) { d = e; best = s; } }
      owned.set(best, owned.get(best) + 1); hole = Math.max(hole, d); cells++;
    }
    const avg = cells / N;
    let same = 0, aligned = 0, pairs = 0;
    for (const s of list) {
      const near = list.filter(q => q !== s).map(q => [Math.hypot(q.x - s.x, q.y - s.y), q]).sort((a, b) => a[0] - b[0]);
      if (near[0][1].type === s.type) same++;
      for (const [, q] of near.slice(0, 6)) {
        const a = (Math.atan2(q.y - s.y, q.x - s.x) * 180 / Math.PI + 360) % 90;
        pairs++; if (Math.min(a, 90 - a) < 4) aligned++;
      }
      const key = s.type + (s.x < o.w / 2 ? 'E' : 'D') + (s.y < o.h / 2 ? 'C' : 'B');
      quarters[key] = (quarters[key] || 0) + 1;
    }
    // cada quarto da parede deve ter perto de 1/4 de cada tamanho
    let off = 0;
    for (const g of o.groups) for (const q of ['EC', 'EB', 'DC', 'DB']) off = Math.max(off, Math.abs((quarters[g.type + q] || 0) / g.count - 0.25));
    return { hole: hole / spacing, spread: Math.sqrt(mean([...owned.values()].map(c => (c - avg) ** 2))) / avg, same: same / N, aligned: aligned / pairs, off };
  }
  const average = make => { const all = Array.from({ length: RUNS }, (_, i) => look(make(i + 1))); return Object.fromEntries(Object.keys(all[0]).map(k => [k, mean(all.map(a => a[k]))])); };
  const got = average(seed => distribute({ ...o, rng: seeded(seed) }).placed), ref = average(random);
  const say = m => Object.entries(m).map(([k, v]) => `${k}=${v.toFixed(3)}`).join(' ');
  console.log(`     homogênea: ${say(got)}\n     ao acaso:  ${say(ref)}`);
  check('sem grandes vazios (maior vazio perto de uma distância entre vizinhas)', got.hole < 1 && got.hole < ref.hole * 0.7, say(got));
  check('espaço por estrela parecido em toda a parede', got.spread < 0.22, say(got));
  check('estrelas iguais raramente são vizinhas', got.same < 0.2, say(got));
  check('cada quarto da parede tem perto de 1/4 de cada tamanho', got.off < 0.14, say(got));
  check('sem fileiras: alinhamentos horizontais e verticais abaixo do acaso', got.aligned < 4 * 8 / 360, say(got));

  const a = distribute({ ...o, rng: seeded(1) }).placed, b = distribute({ ...o, rng: seeded(2) }).placed;
  check('cada sorteio é diferente', JSON.stringify(a) !== JSON.stringify(b));
}

/* ---------- tempo ---------- */
{
  const t0 = Date.now();
  const big = distribute({ w: 500, h: 280, margin: 3, minDist: 2, bars: [], groups: stars(500, 700, 999), rng: seeded(9) });
  check('2.199 estrelas em menos de 4 s', big.missingTotal === 0 && Date.now() - t0 < 4000, `${Date.now() - t0} ms, faltaram ${big.missingTotal}`);
}

console.log(failures ? `\n${failures} falha(s) na distribuição` : '\nDistribuição: todos os testes passaram');
process.exit(failures ? 1 : 0);
