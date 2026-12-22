// What makes each airfield look like itself: coastline, relief, ground colour, plants and buildings. All plain functions of
// position in the runway frame (metres, landing direction -z, threshold at the origin), seeded by the airport's name.
import { clamp, smooth, lerp } from '../core/math.js';
import { canvas, hex } from './noise.js';

const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const boxSD = (x, z, cx, cz, hx, hz) => { const dx = Math.abs(x - cx) - hx, dz = Math.abs(z - cz) - hz; return -(Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0)); }; // + inside
const hill = (x, z, cx, cz, r, h) => { const d = Math.hypot(x - cx, z - cz) / r; return d > 1 ? 0 : h * (1 - d * d) ** 2; };
// how far a point is outside the zone kept flat for flying (runway, approach and traffic pattern)
const outside = (x, z, RL, X0, Z1 = 12500, Z0 = 6000) => Math.max(0, -boxSD(x, z, 0, (Z1 - RL - Z0) / 2, X0, (Z1 + RL + Z0) / 2));

// ---- ground tiles (2 km squares, seamless)
function fields(R, pal) { // farmland: a square cut again and again into fields, with hedges along the cuts
  const n = 1024, [cv, g] = canvas(n), out = [];
  const cut = (x, y, w, h, d) => { if (d > 0 && (w > 150 || h > 150 || (R() < 0.45 && Math.min(w, h) > 90))) { const v = w > h ? true : w < h ? false : R() < 0.5, t = 0.35 + R() * 0.3; if (v) { cut(x, y, w * t, h, d - 1); cut(x + w * t, y, w * (1 - t), h, d - 1); } else { cut(x, y, w, h * t, d - 1); cut(x, y + h * t, w, h * (1 - t), d - 1); } } else out.push([x, y, w, h]); };
  cut(0, 0, n, n, 7);
  for (const [x, y, w, h] of out) {
    const c = pal[Math.floor(R() * pal.length)], j = (R() - 0.5) * 16; g.fillStyle = `rgb(${c.map(v => clamp(v + j, 0, 255) | 0)})`; g.fillRect(x, y, w + 1, h + 1);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,250,210'},${0.03 + R() * 0.07})`; g.lineWidth = 1.5; const v = R() < 0.5; for (let k = 0; k < (v ? w : h); k += 5) { g.beginPath(); v ? (g.moveTo(x + k, y), g.lineTo(x + k, y + h)) : (g.moveTo(x, y + k), g.lineTo(x + w, y + k)); g.stroke(); } g.restore();
  }
  g.strokeStyle = 'rgba(28,42,18,0.75)'; g.lineWidth = 3; for (const [x, y, w, h] of out) g.strokeRect(x, y, w, h);
  g.fillStyle = 'rgba(22,36,14,0.8)'; for (const [x, y, w, h] of out) for (let k = 0; k < (w + h) / 9; k++) { const s = R() * 2 * (w + h), px = s < w ? x + s : s < w + h ? x + w : s < 2 * w + h ? x + s - w - h : x, py = s < w ? y : s < w + h ? y + s - w : s < 2 * w + h ? y + h : y + s - 2 * w - h; g.beginPath(); g.arc(px, py, 1.5 + R() * 3, 0, 7); g.fill(); }
  return cv;
}
function blotches(R, base, spots, count, size) { // wild ground: soft patches of a few colours, wrapped at the edges
  const n = 1024, [cv, g] = canvas(n); g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, n, n);
  for (let i = 0; i < count; i++) { const c = spots[Math.floor(R() * spots.length)], r = size * (0.25 + R()), x = R() * n, y = R() * n, a = 0.1 + R() * 0.3; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { if (x + ox + r < 0 || x + ox - r > n || y + oy + r < 0 || y + oy - r > n) continue; const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); } }
  return cv;
}

export const THEMES = {
  farmland: {
    tile: R => fields(R, [[104, 132, 66], [122, 146, 74], [92, 118, 58], [146, 152, 88], [176, 164, 104], [112, 98, 66], [98, 134, 78], [134, 156, 82]]), strip: 0x6f8f47, runway: 'concrete',
    land: null, macro: (x, z, N) => { const v = 0.92 + (N.fbm(x / 3400, z / 3400, 3) - 0.5) * 0.5; return [v, v, v * 0.96]; },
    h: (x, z, N, RL) => { const d = outside(x, z, RL, 3200); return smooth(0, 7000, d) * (N.fbm(x / 2600 + 9, z / 2600, 4) * 420 + N.ridge(x / 7000, z / 7000, 3) * 380 - 110); },
    relief: [[-1e9, [98, 124, 62]], [180, [84, 106, 56]], [330, [116, 118, 78]]],
    trees: { kinds: ['broad', 'conifer'], n: 5200, area: 7500, dens: (x, z, N) => smooth(0.5, 0.6, N.fbm(x / 900 + 11, z / 900 + 3, 4)) + 0.02, top: 420 },
    houses: [{ x: -2300, z: -2600, r: 700, n: 150, pal: [0xb98d6a, 0xc9b79a, 0xa87c62, 0xd8d0c0], roof: 0x6b4536 }, { x: 2600, z: 1500, r: 420, n: 60, pal: [0xb98d6a, 0xc9b79a], roof: 0x5e4438 }], church: [-2300, -2600], roads: [[-950, -2000, 30000, 0], [0, 6500, 30000, Math.PI / 2], [-2300, -1500, 9000, Math.PI / 2 + 0.3]],
  },
  alpine: {
    tile: R => blotches(R, [98, 128, 62], ['72,104,44', '124,146,72', '150,152,92', '88,112,66'], 420, 90), strip: 0x6d9148, runway: 'asphalt',
    land: (x, z, N, RL) => { const c = -900 + Math.sin(z / 1500) * 210 + Math.sin(z / 640 + 1) * 60; return Math.abs(x - c) - 26; }, water: [[86, 142, 138], [70, 126, 128]], beach: 14, // a river along the valley
    macro: (x, z, N) => { const v = 0.9 + (N.fbm(x / 1500, z / 1500, 3) - 0.5) * 0.5; return [v, v, v]; },
    h: (x, z, N, RL) => { const d = outside(x, z, RL, 2500, 12500, 5200), m = smooth(0, 3300, d); return m * (N.ridge(x / 4300 + 4, z / 4300, 5) * 2900 + 260) - (1 - m) * 1 + Math.min(d, 700) * 0.12; },
    relief: [[-1e9, [70, 98, 48]], [420, [58, 82, 46]], [980, [112, 108, 98]], [1500, [150, 150, 152]], [1720, [238, 242, 248]]], jitter: 260,
    trees: { kinds: ['conifer'], n: 8200, area: 7000, dens: (x, z, N) => smooth(0.47, 0.6, N.fbm(x / 1000 + 11, z / 1000 + 3, 4)) + 0.015, top: 900, hillBoost: 0.8 },
    houses: [{ x: 1500, z: -2700, r: 520, n: 90, pal: [0xf0e8da, 0xe6d8c0, 0xd9c7a8], roof: 0x5a3a28 }, { x: -1900, z: 300, r: 380, n: 50, pal: [0xf0e8da, 0xd9c7a8], roof: 0x4c3424 }], church: [1500, -2700], roads: [[900, -2000, 26000, 0.02]],
  },
  island: {
    tile: R => blotches(R, [92, 116, 62], ['66,88,44', '120,132,80', '128,118,84', '74,100,58'], 520, 70), strip: 0x6b8449, runway: 'asphalt', pier: true,
    land: (x, z, N, RL) => { const n = (N.fbm(x / 520, z / 520, 4) - 0.5) * 620, e = (cx, cz, rx, rz) => (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz) + n * 0.55;
      return Math.max(boxSD(x, z, 60, -RL / 2, 330, RL / 2 + 95) , e(-1000, -RL / 2 - 200, 1750, RL / 2 + 100), e(4300, -7600, 1300, 900), e(-6200, -6900, 1700, 1100), e(-5200, 3600, 900, 700), e(5600, 900, 520, 800)); },
    water: [[74, 132, 134], [30, 66, 88]], beach: 26, shelf: 260,
    macro: (x, z, N) => { const v = 0.9 + (N.fbm(x / 700, z / 700, 3) - 0.5) * 0.7; return [v, v, v * 0.95]; },
    h: (x, z, N, RL) => { const r = 0.72 + N.ridge(x / 700, z / 700, 4) * 0.6; return (hill(x, z, -1750, -RL * 0.55, 950, 250) + hill(x, z, -1250, -RL * 0.95, 620, 120) + hill(x, z, 4300, -7600, 1500, 420) + hill(x, z, -6200, -6900, 1900, 560) + hill(x, z, -5200, 3600, 950, 190) + hill(x, z, 5600, 900, 700, 130)) * r - 3; },
    relief: [[-1e9, [92, 112, 62]], [90, [106, 112, 78]], [170, [122, 116, 104]], [300, [138, 134, 126]]], jitter: 60, steep: [116, 110, 104],
    trees: { kinds: ['shrub'], n: 900, area: 4200, dens: (x, z, N) => smooth(0.5, 0.65, N.fbm(x / 400, z / 400, 3)), top: 80 },
    houses: [{ x: -640, z: -700, r: 330, n: 34, pal: [0xf4f2ea, 0xf4f2ea, 0xe8e4d6], roof: 0x3d4248 }], lighthouse: [-420, 60], boats: { n: 14, area: 5200 }, stacks: [[-2900, 700], [-3080, 860], [1500, -3300], [900, 1500]],
  },
  desert: {
    tile: R => blotches(R, [196, 142, 96], ['216,164,112', '172,116,76', '208,150,98', '156,104,72', '222,178,128'], 480, 80), strip: 0xb98a5e, runway: 'asphalt',
    land: null, macro: (x, z, N) => { const v = 0.9 + (N.fbm(x / 1900, z / 1900, 4) - 0.5) * 0.55, wash = smooth(0.03, 0, Math.abs(N.fbm(x / 2600 + 5, z / 2600, 3) - 0.5)); return [v + wash * 0.14, v + wash * 0.15, v + wash * 0.17]; },
    h: (x, z, N, RL) => { const d = outside(x, z, RL, 2300, 12000, 3800), f = N.fbm(x / 2300 + 2, z / 2300 + 8, 4) + smooth(0, 9000, d) * 0.13; const m = smooth(0, 900, d); return m * (smooth(0.545, 0.575, f) * 190 + smooth(0.6, 0.625, f) * 150 + smooth(0.67, 0.69, f) * 160 + smooth(0.4, 0.56, f) * 60 + (N.fbm(x / 300, z / 300, 3) - 0.4) * 34) - 5; },
    relief: [[-1e9, [190, 134, 92]], [70, [178, 104, 68]], [130, [206, 140, 96]], [170, [164, 88, 58]], [235, [210, 148, 104]], [300, [170, 94, 62]], [390, [202, 138, 98]], [450, [160, 92, 64]]], jitter: 14, strata: true,
    trees: { kinds: ['shrub', 'cactus'], n: 2600, area: 5200, dens: (x, z, N) => 0.25 + 0.5 * N.fbm(x / 300, z / 300, 2), top: 40 },
    houses: [{ x: 1900, z: -3300, r: 420, n: 40, pal: [0xd9b48c, 0xcaa27a, 0xe4c7a2], roof: 0xb98f68, flat: true }], roads: [[1100, -1500, 30000, 0.04], [0, 5200, 30000, Math.PI / 2 - 0.1]],
  },
  harbour: {
    tile: R => blotches(R, [120, 124, 108], ['96,110,78', '142,140,128', '110,118,92', '130,126,116'], 420, 70), strip: 0x7d8f5c, runway: 'asphalt', pier: true,
    land: (x, z, N, RL) => { const n = (N.fbm(x / 900, z / 900, 4) - 0.5) * 700;
      return Math.max(boxSD(x, z, 230, -RL / 2, 420, RL / 2 + 110), boxSD(x, z, 4200, -5200, 3560, 5100) + n * 0.12, boxSD(x, z, -8200, -6500, 4300, 4600) + n, boxSD(x, z, -400, -13500, 14000, 4500) + n, boxSD(x, z, 11000, 0, 4200, 12000) + n, boxSD(x, z, -11500, 9000, 3200, 3200) + n); },
    water: [[52, 112, 122], [22, 66, 88]], beach: 0, shelf: 420,
    macro: (x, z, N) => { const v = 0.86 + (N.fbm(x / 700, z / 700, 3) - 0.5) * 0.4; return [v, v, v]; },
    h: (x, z, N, RL) => { const r = N.ridge(x / 3000 + 7, z / 3000, 5), g = N.ridge(x / 2100, z / 2100 + 4, 4); return Math.max(smooth(5600, 9500, x) * smooth(9500, 4500, z) * (r * 900 + 60), smooth(-8200, -11500, x) * (r * 760 + 40), smooth(-12500, -15500, z) * (r * 1000 + 60), hill(x, z, -4300, 3300, 1100, 260) * (0.5 + g)) - 3; },
    relief: [[-1e9, [72, 100, 58]], [260, [82, 108, 66]], [520, [106, 118, 84]]], jitter: 90,
    trees: { kinds: ['broad'], n: 3000, area: 9000, dens: (x, z, N) => x > 5200 ? 0.8 : 0.03, top: 380 },
    city: [{ x: 2300, z: -3300, rx: 1650, rz: 2500, n: 620, hi: 300 }, { x: -6200, z: -5200, rx: 1500, rz: 2600, n: 420, hi: 380 }], boats: { n: 30, area: 6200 },
  },
  atoll: {
    tile: R => blotches(R, [112, 138, 76], ['86,118,56', '146,158,98', '196,184,140', '98,130,66'], 420, 60), strip: 0x86a25c, runway: 'asphalt', pier: true,
    land: (x, z, N, RL) => { const cx = -3300, cz = -RL / 2, d = Math.hypot(x - cx, z - cz), a = Math.atan2(z - cz, x - cx), w = N.fbm(Math.cos(a) * 5 + 9, Math.sin(a) * 5 + 9, 3);
      return Math.max(boxSD(x, z, 80, -RL / 2, 290, RL / 2 + 100) + (N.n(x / 90, z / 90) - 0.5) * 26, (w - 0.5) * 900 - Math.abs(d - 3300 - (N.n(a * 9, 2) - 0.5) * 120) * 1.15 + (N.n(x / 80, z / 80) - 0.5) * 30, (1 - Math.hypot((x + 1500) / 210, (z + 700) / 330)) * 200); },
    water: [[96, 214, 204], [16, 84, 132]], beach: 38, shelf: 330, lagoon: (x, z, RL) => smooth(3650, 3150, Math.hypot(x + 3300, z + RL / 2)), lagoonC: [64, 186, 190],
    macro: (x, z, N) => { const v = 0.95 + (N.fbm(x / 300, z / 300, 3) - 0.5) * 0.4; return [v, v, v]; }, h: null,
    trees: { kinds: ['palm', 'shrub'], n: 3600, area: 7200, dens: (x, z, N) => 0.75, top: 5 },
    houses: [{ x: 430, z: -500, r: 200, n: 16, pal: [0xf3ead8, 0xe9dcc2], roof: 0x8f6b45 }, { x: -1500, z: -700, r: 260, n: 34, pal: [0xf3ead8, 0xdfeceb], roof: 0x9b7650, water: true }], boats: { n: 16, area: 4200 },
  },
  arctic: {
    tile: R => blotches(R, [222, 229, 238], ['200,212,226', '238,242,248', '186,198,212', '156,158,158'], 360, 90), strip: 0xdbe3ec, runway: 'asphalt', snowy: true,
    land: (x, z, N, RL) => x + 1350 + Math.sin(z / 2100) * 260 + (N.fbm(x / 800, z / 800, 4) - 0.5) * 700 + (x < -4600 ? (-4600 - x) * 2.2 : 0),
    water: [[92, 134, 152], [32, 62, 84]], beach: 0, shelf: 240,
    macro: (x, z, N) => { const v = 0.97 + (N.fbm(x / 1600, z / 1600, 4) - 0.5) * 0.24; return [v * 0.985, v, v * 1.01]; },
    h: (x, z, N, RL) => { const r = N.ridge(x / 3600 + 1, z / 3600 + 6, 5); return Math.max(smooth(-4900, -7400, x) * (r * 1500 + 130), smooth(2700, 6200, x) * (r * 1050 + 60), smooth(-RL - 5500, -RL - 9500, z) * smooth(-2400, 200, x) * (r * 1200 + 60)) - 3; },
    relief: [[-1e9, [214, 224, 236]], [150, [170, 178, 188]], [330, [112, 116, 124]], [560, [222, 230, 240]], [900, [240, 245, 251]]], jitter: 330, steep: [98, 102, 112],
    trees: { kinds: ['snowfir'], n: 2600, area: 5800, dens: (x, z, N) => smooth(0.5, 0.6, N.fbm(x / 800 + 11, z / 800 + 3, 4)), top: 220 },
    houses: [{ x: -950, z: -2300, r: 360, n: 46, pal: [0xa83c2e, 0xc7a24a, 0x3f6a8c, 0xe9e4da, 0xa83c2e], roof: 0xe6ecf3 }], roads: [[700, -2000, 26000, 0]],
  },
};
