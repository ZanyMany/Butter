// A crash: the aircraft's own mesh is cut into sections and each one tumbles as a rigid body, with sparks, fire, smoke and shards.
// Everything is seeded and stepped at a fixed rate from the moment of impact, so show(t) gives the same picture in flight and in a replay.
import THREE from '../three.js';
import { PLANES } from '../core/aircraft.js';
import * as sim from '../core/sim.js';
import { clamp, lerp } from '../core/math.js';
import { parkedCopy } from './models.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), DT = 1 / 90, N = 620, SH = 46;
const group = new THREE.Group(); group.visible = false; group.matrixAutoUpdate = false;
const inner = new THREE.MeshLambertMaterial({ color: 0x24272b, side: THREE.BackSide }), cache = {};
let hit = null, bodies = [], parts = [], shards = [], now = 0, seed = 1, host = null, clouds = null, chips = null, scars = 0;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, sp = k => (rnd() * 2 - 1) * k;

// ---- which section a triangle belongs to, from where it sits on the airframe
function sorter(id, box) {
  const P = PLANES[id], jet = P.kind === 'jet', L = box.max.z - box.min.z, zN = box.min.z + L * (jet ? 0.24 : 0.27), zT = box.max.z - L * (jet ? 0.27 : 0.34), R = jet ? (P.size ? 3 : 2.15) : 0.72, e = P.hard.eng[1], er = jet ? (P.size ? 2.4 : 1.5) : 0, belly = P.hard.belly[0].y, semi = P.B / 2;
  return (x, y, z) => {
    const ax = Math.abs(x), s = x < 0 ? 'L' : 'R';
    if (jet && Math.abs(ax - e.x) < er && y < e.y + er * 1.75 && z < e.z + er * 2.4) return 'eng' + s;
    if (y < belly - (jet ? 0.12 : 0.02) && (jet || y < -0.75)) for (const g of P.gear) if (Math.abs(x - g.o.x) < (jet ? 1.5 : 0.7) && Math.abs(z - g.o.z) < (jet ? 2.4 : 0.6)) return g.nose ? 'gearN' : 'gear' + s;
    if (z > zT) return 'tail'; if (ax > R) return ax > semi * 0.62 ? 'tip' + s : 'wing' + s; return z < zN ? 'nose' : 'mid';
  };
}
function cut(id) {
  if (cache[id]) return cache[id]; const src = parkedCopy(id), box = new THREE.Box3(), out = {}; for (const m of src.children) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); } const of = sorter(id, box);
  for (const m of src.children) {
    const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color, ix = g.index, by = {};
    for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i), b = ix.getX(i + 1), d = ix.getX(i + 2), k = of((p.getX(a) + p.getX(b) + p.getX(d)) / 3, (p.getY(a) + p.getY(b) + p.getY(d)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(d)) / 3); (by[k] || (by[k] = [])).push(a, b, d); }
    for (const k in by) { const map = new Map(), P = [], Q = [], U = [], C = [], I = []; for (const v of by[k]) { let j = map.get(v); if (j === undefined) { j = map.size; map.set(v, j); P.push(p.getX(v), p.getY(v), p.getZ(v)); Q.push(n.getX(v), n.getY(v), n.getZ(v)); U.push(u.getX(v), u.getY(v)); if (c) C.push(c.getX(v), c.getY(v), c.getZ(v)); } I.push(j); }
      const h = new THREE.BufferGeometry(); h.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); h.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); h.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); if (c) h.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); h.setIndex(I); h.computeBoundingBox(); (out[k] || (out[k] = [])).push([h, m.material]); }
  }
  return cache[id] = out;
}

const skins = new Map(), outside = m => { if (!skins.has(m)) { const c = m.clone(); c.side = THREE.FrontSide; c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; skins.set(m, c); } return skins.get(m); }; // seen from inside, a torn fuselage is dark
// ---- bodies
const JOIN = { // sections that stay together
  big: jet => jet ? [['mid', 'wingL'], ['wingR'], ['nose', 'gearN'], ['tail'], ['tipL'], ['tipR'], ['engL'], ['engR'], ['gearL'], ['gearR']] : [['mid'], ['wingL', 'tipL'], ['wingR', 'tipR'], ['nose', 'gearN'], ['tail'], ['gearL'], ['gearR']],
  hard: jet => jet ? [['mid', 'wingL', 'wingR', 'nose', 'tipL'], ['tail'], ['tipR'], ['engL'], ['engR'], ['gearN'], ['gearL'], ['gearR']] : [['mid', 'nose', 'wingL', 'tipL'], ['wingR', 'tipR'], ['tail'], ['gearN'], ['gearL'], ['gearR']]
};
function build() {
  for (const b of bodies) { group.remove(b.g); } bodies = []; const secs = cut(hit.plane), jet = PLANES[hit.plane].kind === 'jet';
  for (const names of JOIN[hit.big ? 'big' : 'hard'](jet)) {
    const list = names.filter(n => secs[n] && (hit.gear || !/gear/.test(n) || !jet)); if (!list.length) continue;
    const box = new THREE.Box3(), corners = [], g = new THREE.Group(), hold = new THREE.Group(); g.add(hold);
    for (const n of list) { const bb = new THREE.Box3(); for (const [h, m] of secs[n]) { bb.union(h.boundingBox); const o = new THREE.Mesh(h, /nose|mid|tail/.test(n) && !m.transparent ? outside(m) : m); o.castShadow = true; o.renderOrder = m.transparent ? 1 : 0; hold.add(o); if (/nose|mid|tail/.test(n) && !m.transparent) hold.add(new THREE.Mesh(h, inner)); } box.union(bb); const { min: a, max: b } = bb, in_ = /nose|mid/.test(n) ? 0.6 : 1; for (let i = 0; i < 8; i++) corners.push(V3(i & 1 ? b.x * in_ : a.x * in_, i & 2 ? b.y : a.y, i & 4 ? b.z : a.z)); }
    const c = box.getCenter(V3()), s = box.getSize(V3()); if (names[0] === 'mid') c.set(0, -0.2, c.z); hold.position.copy(c).negate(); corners.forEach(v => v.sub(c)); g.visible = true; group.add(g);
    const I = V3((s.y * s.y + s.z * s.z) / 14, (s.x * s.x + s.z * s.z) / 14, (s.x * s.x + s.y * s.y) / 14); I.x = Math.max(I.x, 0.05); I.y = Math.max(I.y, 0.05); I.z = Math.max(I.z, 0.05);
    bodies.push({ n: names[0], g, c, corners, I, size: s.length(), pos: V3(), q: new THREE.Quaternion(), v: V3(), w: V3(), touch: 0, hot: /eng|tip/.test(names[0]) || names[0] === 'mid' });
  }
}
const lift = V3();
function restart() {
  seed = (hit.seed * 7919 + 17) >>> 0; now = 0; parts = []; shards = []; scars = 0; const V = Math.max(8, hit.v.length()), jet = PLANES[hit.plane].kind === 'jet', k = jet ? 1 : 0.45; lift.set(0, Math.max(0, ground(hit.pos.x, hit.pos.z) - hit.pos.y + (jet ? 2 : 0.8)), 0);
  for (const b of bodies) { const out = tv.copy(b.c).applyQuaternion(hit.q); b.pos.copy(hit.pos).add(out).add(lift); b.q.copy(hit.q); const main = b.n === 'mid', f = hit.big ? 1 : 0.45; b.v.copy(hit.v); b.v.y *= 0.3; if (!main) { b.v.multiplyScalar(1 - rnd() * 0.22 * f); b.v.x += out.x * 0.35 * f + sp(3) * k * f; b.v.y += (1.5 + rnd() * (hit.big ? 9 : 4)) * k; b.v.z += sp(4) * k * f; }
    const spin = (main ? 0.25 : /eng|gear/.test(b.n) ? 4.5 : 1.5) * f * clamp(V / 60, 0.3, 1.2) * (jet ? 1 : 1.5); b.w.set(sp(spin), sp(spin), sp(spin)); b.touch = 0; if (hit.water) { b.v.multiplyScalar(0.7); } }
  const M = bodies[0]; for (let i = 0; i < (hit.water ? 0 : SH); i++) shards.push({ p: V3(sp(5 * k), sp(2 * k), sp(9 * k)).add(M.pos), v: V3(sp(13), 4 + rnd() * 15, sp(13)).multiplyScalar(k * (hit.big ? 1.2 : 0.7)).addScaledVector(hit.v, 0.4 + rnd() * 0.5), a: V3(sp(1), sp(1), sp(1)).normalize(), r: rnd() * 6, w: sp(14), s: (0.25 + rnd() * 0.9) * k, on: 0 });
  if (hit.water) for (let i = 0; i < 120; i++) puff(2, M.pos.x + sp(9 * k), 0.5, M.pos.z + sp(14 * k), sp(7) + hit.v.x * 0.25, 6 + rnd() * 17 * k, sp(7) + hit.v.z * 0.25, 2 + rnd() * 4 * k, 1.6 + rnd() * 1.5);
  else for (let i = 0; i < (hit.big ? 95 : 26); i++) { const d = hit.big ? 13 : 5; puff(1, M.pos.x + sp(4 * k), M.pos.y + sp(2 * k), M.pos.z + sp(8 * k), sp(d) + hit.v.x * 0.45, 2 + rnd() * d, sp(d) + hit.v.z * 0.45, (hit.big ? 7 : 3.4) * k * (0.6 + rnd()), 0.5 + rnd() * 0.9); }
}
const tv = V3(), t1 = V3(), t2 = V3(), t3 = V3(), t4 = V3(), qi = new THREE.Quaternion(), dq = new THREE.Quaternion();
const ground = (x, z) => Math.max(0, sim.env.terrainH ? sim.env.terrainH(x, z) || 0 : 0), wetAt = (x, z) => !!(sim.env.isWater && sim.env.isWater(x, z));
// kind 0 smoke, 1 fire, 2 spray, 3 spark
function puff(kind, x, y, z, vx, vy, vz, s, life) { if (parts.length < N) parts.push({ kind, x, y, z, vx, vy, vz, s, life, t: 0, r: rnd() * 6.3 }); }
function strike(b, r, n, vn, sink) { // one contact: a normal push with a little bounce, and friction along the ground
  t2.copy(b.w).applyQuaternion(b.q).cross(r).add(b.v); const un = t2.dot(n); if (un > 0 && sink < 0.02) return 0; const arm = d => { t3.copy(r).cross(d).applyQuaternion(qi); return 1 + t3.x * t3.x / b.I.x + t3.y * t3.y / b.I.y + t3.z * t3.z / b.I.z; };
  const push = (d, j) => { b.v.addScaledVector(d, j); t3.copy(r).cross(d).applyQuaternion(qi).multiplyScalar(j); b.w.x += t3.x / b.I.x; b.w.y += t3.y / b.I.y; b.w.z += t3.z / b.I.z; };
  const jn = Math.max(0, (-un * (un < -2.5 ? 1.22 : 1) + Math.min(1.4, sink * 3)) / arm(n)); push(n, jn); t4.copy(t2).addScaledVector(n, -un); const sl = t4.length(); if (sl > 0.05) { t4.divideScalar(-sl); push(t4, Math.min(sl / arm(t4), jn * 0.5)); } return sl;
}
function step() {
  now += DT; const jet = PLANES[hit.plane].kind === 'jet', k = jet ? 1 : 0.45, wx = sim.windNow.x * 0.7, wz = sim.windNow.z * 0.7;
  for (const b of bodies) {
    b.v.y -= 9.81 * DT; qi.copy(b.q).invert(); let touch = 0, sl = 0; const wet = hit.water || wetAt(b.pos.x, b.pos.z);
    if (wet) { const d = b.pos.y - 0.2; if (d < 1) { b.v.multiplyScalar(1 - 1.7 * DT); b.w.multiplyScalar(1 - 2 * DT); b.v.y += (9.81 * clamp(1 - d, 0, 1.6) * 0.8 - 0.4) * DT; if (b.v.length() > 6 && rnd() < 0.35) puff(2, b.pos.x + sp(b.size * 0.3), 0.4, b.pos.z + sp(b.size * 0.3), sp(3) + b.v.x * 0.3, 4 + rnd() * 6, sp(3) + b.v.z * 0.3, 2 * k + rnd() * 2, 1.2); } }
    else for (const c of b.corners) { const r = t1.copy(c).applyQuaternion(b.q), x = b.pos.x + r.x, z = b.pos.z + r.z, gy = ground(x, z), sink = gy - (b.pos.y + r.y); if (sink <= 0) continue; const e = 1.5, n = sim.env.terrainH ? V3(ground(x - e, z) - ground(x + e, z), 2 * e, ground(x, z - e) - ground(x, z + e)).normalize() : V3(0, 1, 0); const s = strike(b, r, n, 0, sink); touch++; if (s > sl) sl = s;
      if (s > 9 && rnd() < 0.3) for (let i = 0; i < 2; i++) puff(3, x, gy + 0.1, z, b.v.x * 0.75 + sp(5), 1 + rnd() * 6 * k, b.v.z * 0.75 + sp(5), 0.06 + rnd() * 0.07, 0.35 + rnd() * 0.5); }
    if (touch) { b.w.multiplyScalar(1 - 1.4 * DT); if (sl < 1.2 && touch > 2) { b.v.multiplyScalar(1 - 5 * DT); b.w.multiplyScalar(1 - 6 * DT); } if (sl > 6 && rnd() < 0.22) puff(0, b.pos.x + sp(b.size * 0.25), b.pos.y - 0.5, b.pos.z + sp(b.size * 0.25), b.v.x * 0.25 + wx, 0.6 + rnd(), b.v.z * 0.25 + wz, (1.6 + rnd() * 2) * k, 1.4 + rnd()); }
    const wm = b.w.length(); if (wm > 9) b.w.multiplyScalar(9 / wm); b.pos.addScaledVector(b.v, DT); dq.set(b.w.x * DT / 2, b.w.y * DT / 2, b.w.z * DT / 2, 0).premultiply(b.q); b.q.set(b.q.x + dq.x, b.q.y + dq.y, b.q.z + dq.z, b.q.w + dq.w).normalize();
    if (b.hot && !wet && (hit.big || b.n !== 'tipR')) { const f = b.n === 'mid' ? 1 : 0.55, x = b.pos.x + sp(b.size * 0.1), z = b.pos.z + sp(b.size * 0.1); if (rnd() < (hit.big ? 0.5 : 0.24) * f) puff(1, x, b.pos.y, z, b.v.x * 0.5 + sp(1.5), 2.5 + rnd() * 3 * k, b.v.z * 0.5 + sp(1.5), (hit.big ? 3.6 : 2.1) * k * (0.6 + rnd() * 0.8) * (0.6 + f * 0.4), 0.45 + rnd() * 0.5); if (rnd() < 0.24 * f) puff(0, x, b.pos.y + 1.5 * k, z, b.v.x * 0.3 + wx + sp(1), 3 + rnd() * 3.5, b.v.z * 0.3 + wz + sp(1), (3.4 + rnd() * 2.6) * k, 2.4 + rnd() * 1.6); }
  }
  for (const s of shards) { if (s.on > 3) continue; s.v.y -= 9.81 * DT; s.p.addScaledVector(s.v, DT); s.r += s.w * DT; const gy = ground(s.p.x, s.p.z) + 0.05; if (s.p.y < gy) { s.p.y = gy; s.v.y = Math.abs(s.v.y) * 0.32; s.v.x *= 0.7; s.v.z *= 0.7; s.w *= 0.6; if (s.v.lengthSq() < 1) s.on = 9; } }
  let j = 0; for (const p of parts) { p.t += DT; if (p.t >= p.life) continue; const drag = p.kind === 3 ? 0.4 : 1.5; p.vx += (wx - p.vx) * drag * DT * (p.kind === 3 ? 0 : 1); p.vz += (wz - p.vz) * drag * DT * (p.kind === 3 ? 0 : 1); p.vy += (p.kind > 1 ? -9.81 : (1.6 - p.vy) * 0.8) * DT; p.x += p.vx * DT; p.y += p.vy * DT; p.z += p.vz * DT; if (p.kind === 3 && p.y < 0.05 && p.vy < 0) p.vy *= -0.4; if (p.kind === 1 && p.t + DT >= p.life && rnd() < 0.3) { p.kind = 0; p.t = 0; p.life = 1.8 + rnd(); p.s *= 1.15; } parts[j++] = p; } parts.length = j;
}

// ---- drawing
const VS = 'attribute float size; attribute vec4 tint; attribute float turn; varying vec4 vC; varying float vT; uniform float res; void main(){ vC=tint; vT=turn; vec4 m=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*m; gl_PointSize=min(size*res*projectionMatrix[1][1]*0.5/max(0.5,-m.z),900.0); }';
const FS = 'varying vec4 vC; varying float vT; uniform sampler2D map; void main(){ vec2 p=gl_PointCoord-0.5; float c=cos(vT),s=sin(vT); p=mat2(c,-s,s,c)*p+0.5; float a=texture2D(map,p).a*vC.a; if(a<0.004) discard; gl_FragColor=vec4(vC.rgb,a); }';
function setup() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 30; i++) { const an = r() * 6.3, d = r() * 32, rad = 13 + r() * 18, x = 64 + Math.cos(an) * d, y = 64 + Math.sin(an) * d, q = g.createRadialGradient(x, y, 0, x, y, rad); q.addColorStop(0, '#ffffff66'); q.addColorStop(1, '#ffffff00'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }
  const map = new THREE.CanvasTexture(cv); clouds = [THREE.NormalBlending, THREE.AdditiveBlending].map((blending, i) => { const geo = new THREE.BufferGeometry(); for (const [n, k] of [['position', 3], ['size', 1], ['tint', 4], ['turn', 1]]) geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(N * k), k).setUsage(THREE.DynamicDrawUsage)); const o = new THREE.Points(geo, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { map: { value: map }, res: { value: 720 } }, transparent: true, depthWrite: false, blending })); o.frustumCulled = false; o.renderOrder = 7 + i; o.onBeforeRender = ren => { const t = ren.getRenderTarget(); o.material.uniforms.res.value = t ? t.height : ren.domElement.height; }; group.add(o); return o; });
  chips = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.6), new THREE.MeshLambertMaterial({ color: 0xc9ced3 }), SH); chips.frustumCulled = false; chips.castShadow = true; group.add(chips); const c = new THREE.Color(); for (let i = 0; i < SH; i++) chips.setColorAt(i, c.setHex([0xd6dadd, 0x4a4f55, 0x8d949b][i % 3]));
}
const FIRE = [[1, 0.88, 0.55], [1, 0.5, 0.12], [0.55, 0.12, 0.03]], m4 = new THREE.Matrix4(), one = V3();
function draw() {
  for (const b of bodies) { b.g.position.copy(b.pos); b.g.quaternion.copy(b.q); }
  shards.forEach((s, i) => chips.setMatrixAt(i, m4.compose(s.p, dq.setFromAxisAngle(s.a, s.r), one.setScalar(s.s)))); chips.count = shards.length; chips.instanceMatrix.needsUpdate = true;
  const lit = sim.env.tod && sim.env.tod.id === 'night' ? 0.3 : 1, n = [0, 0];
  for (const p of parts) { const i = p.kind === 3 ? 1 : 0, o = clouds[i].geometry.attributes, j = n[i]++, k = p.t / p.life; o.position.setXYZ(j, p.x, p.y, p.z); o.turn.setX(j, p.r + p.t * 0.5);
    if (p.kind === 3) { o.size.setX(j, p.s * 2.4); o.tint.setXYZW(j, 1, lerp(0.85, 0.4, k), lerp(0.55, 0.08, k), (1 - k) * 2.5); } else if (p.kind === 1) { const a = k * 2, f = FIRE[Math.floor(a)], h = FIRE[Math.floor(a) + 1] || f, e = a % 1; o.size.setX(j, p.s * (0.7 + k * 1.5)); o.tint.setXYZW(j, lerp(f[0], h[0], e), lerp(f[1], h[1], e), lerp(f[2], h[2], e), 0.95 * Math.min(1, k * 9) * (1 - k)); } else { const c = (p.kind === 2 ? 0.92 : lerp(0.09, 0.3, k)) * lit; o.size.setX(j, p.s * (0.8 + k * (p.kind === 2 ? 1.3 : 2.4))); o.tint.setXYZW(j, c, c, c * 1.02, (p.kind === 2 ? 0.75 : 0.62) * Math.min(1, k * 7) * (1 - k) ** 1.3); } }
  clouds.forEach((o, i) => { o.geometry.setDrawRange(0, n[i]); for (const a of Object.values(o.geometry.attributes)) a.needsUpdate = true; });
}

// ---- outside
export function set(scene, h) { if (!clouds) setup(); if (host !== scene) { scene.add(group); host = scene; } hit = h; build(); restart(); }
export const ready = () => !!hit, hide = () => { group.visible = false; }, centre = () => bodies[0].pos;
const slow = t => t < 1.4 ? t * 0.5 : t - 0.7; // the first moments run at half speed
export function show(t) { if (!hit) return false; const T = slow(t); if (T < now - DT * 2) restart(); let n = 0; while (now < T && n++ < 700) step(); draw(); group.visible = true; return true; }
