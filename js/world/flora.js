// Plants seen up close: trees grown by a branching rule, with leaves cut out of a painted texture by an alpha mask, and grass
// beside the runway. Only the nearest few hundred are drawn this way; the simple shapes take over farther out.
import THREE from '../three.js';
import { mulberry, lerp } from '../core/math.js';
import { canvas } from './noise.js';
import { tier } from './fx.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
// One sheet of cut-outs: broad leaves, needles, a palm frond and bark, each in its own quarter
let sheet = null;
function atlas() {
  if (sheet) return sheet; const n = 512, h = n / 2, [cv, g] = canvas(n), r = mulberry(77); g.clearRect(0, 0, n, n); const grey = (a, b) => { const v = Math.round(lerp(a, b, r())); return `rgb(${v},${v},${Math.round(v * 0.94)})`; };
  g.save(); for (let i = 0; i < 300; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * h * 0.44, x = h / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d; g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 2); g.fillStyle = grey(120, 255); g.beginPath(); g.ellipse(0, 0, 13, 6, 0, 0, 7); g.fill(); g.restore(); } g.restore();
  g.save(); g.translate(h, 0); g.lineCap = 'round'; g.strokeStyle = grey(90, 120); g.lineWidth = 5; g.beginPath(); g.moveTo(8, h / 2); g.lineTo(h - 14, h / 2); g.stroke(); for (let i = 0; i < 330; i++) { const x = 8 + r() * (h - 34), k = 1 - x / h, len = 24 + 84 * k * (0.5 + 0.5 * r()), s = r() < 0.5 ? 1 : -1; g.strokeStyle = grey(110, 255); g.lineWidth = 3.4; g.beginPath(); g.moveTo(x, h / 2); g.lineTo(Math.min(h - 4, x + len * 0.55), h / 2 + s * len); g.stroke(); } g.restore();
  g.save(); g.translate(0, h); g.strokeStyle = grey(200, 220); g.lineWidth = 6; g.beginPath(); g.moveTo(4, h / 2); g.lineTo(h - 8, h / 2); g.stroke(); for (let i = 0; i < 46; i++) for (const s of [1, -1]) { const x = 14 + i * 5, len = 108 * Math.sin(Math.PI * (0.16 + 0.8 * i / 46)); g.fillStyle = grey(140, 255); g.beginPath(); g.moveTo(x, h / 2 - 3); g.lineTo(x + 8, h / 2 + 3); g.lineTo(Math.min(h - 3, x + len * 0.42), h / 2 + s * len); g.fill(); } g.restore();
  g.save(); g.translate(h, h); g.fillStyle = '#b9b9b9'; g.fillRect(0, 0, h, h); for (let i = 0; i < 500; i++) { const v = r() < 0.6 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${0.05 + r() * 0.16})`; g.fillRect(r() * h, r() * h, 2 + r() * 5, 14 + r() * 60); } g.restore();
  // spread the leaf colour under the mask, so that no dark rim shows where the mask is blended
  const im = g.getImageData(0, 0, n, n), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = d[i + 1] = d[i + 2] = 150; d[i + 3] = 1; } g.putImageData(im, 0, 0);
  sheet = new THREE.CanvasTexture(cv); sheet.anisotropy = 4; return sheet;
}
const QUARTER = { leaf: [0, 0.5], needle: [0.5, 0.5], frond: [0, 0], bark: [0.5, 0] };

function grower() {
  const pos = [], nor = [], col = [], uv = [], c = new THREE.Color();
  const tri = (P, N, T, q, colour) => { const [u, v] = QUARTER[q]; c.set(colour); for (let i = 0; i < 3; i++) { pos.push(P[i].x, P[i].y, P[i].z); nor.push(N[i].x, N[i].y, N[i].z); col.push(c.r, c.g, c.b); uv.push(u + (0.01 + 0.98 * T[i][0]) * 0.5, v + (0.01 + 0.98 * T[i][1]) * 0.5); } };
  const limb = (a, b, r0, r1, colour, sides = 5) => { const ax = b.clone().sub(a).normalize(), s = Math.abs(ax.y) > 0.9 ? V(1, 0, 0) : UP, x = V().crossVectors(ax, s).normalize(), y = V().crossVectors(ax, x); const ring = (p, r) => Array.from({ length: sides + 1 }, (_, i) => { const q = i / sides * 6.283, n = x.clone().multiplyScalar(Math.cos(q)).addScaledVector(y, Math.sin(q)); return [p.clone().addScaledVector(n, r), n]; }); const A = ring(a, r0), B = ring(b, r1);
    for (let i = 0; i < sides; i++) { const j = i + 1, u = i / sides, w = j / sides; tri([A[i][0], A[j][0], B[i][0]], [A[i][1], A[j][1], B[i][1]], [[u, 0], [w, 0], [u, 1]], 'bark', colour); tri([A[j][0], B[j][0], B[i][0]], [A[j][1], B[j][1], B[i][1]], [[w, 0], [w, 1], [u, 1]], 'bark', colour); } };
  // a card is drawn on both sides with one normal that points out of the crown, so the tree is lit as a rounded mass
  const card = (o, along, side, q, colour, heart) => { const P = [o.clone().sub(side), o.clone().add(along).sub(side), o.clone().add(along).add(side), o.clone().add(side)], N = P.map(p => p.clone().sub(heart).normalize().addScaledVector(UP, 0.35).normalize()), T = [[0, 0], [1, 0], [1, 1], [0, 1]]; for (const [i, j, k] of [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]]) tri([P[i], P[j], P[k]], [N[i], N[j], N[k]], [T[i], T[j], T[k]], q, colour); };
  return { limb, card, done() { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['uv', uv, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); return g; } };
}
// The branching rule: every branch splits into smaller copies of itself until it is thin enough to carry leaves
function fractal(seed, { height, girth, splits, depth, spread, shrink, leaf, colours, bark, droop = 0 }) {
  const r = mulberry(seed), T = grower(), heart = V(0, height * 0.62, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const grow = (p, dir, len, rad, n) => { const mid = p.clone().addScaledVector(dir, len); T.limb(p, mid, rad, rad * 0.68, bark, n > 1 ? 6 : 4);
    if (n <= 1) for (let i = 0; i < 2; i++) { const a = r() * 6.283, along = V(Math.cos(a), (r() - 0.35) * 1.1, Math.sin(a)).normalize().multiplyScalar(leaf * (0.85 + r() * 0.4)), side = V().crossVectors(along, V(r() - 0.5, 1, r() - 0.5)).normalize().multiplyScalar(leaf * 0.5); T.card(mid.clone().addScaledVector(along, -0.5), along, side, 'leaf', colours[Math.floor(r() * colours.length)], heart); }
    if (!n) return; const turn = r() * 6.283; for (let i = 0; i < splits; i++) { const axis = V(1, 0, 0).applyQuaternion(q.setFromAxisAngle(UP, turn + i / splits * 6.283 + (r() - 0.5) * 0.7)), d = dir.clone().applyQuaternion(q2.setFromAxisAngle(axis, spread * (0.75 + r() * 0.5))); d.y += droop; grow(mid, d.normalize(), len * shrink * (0.85 + r() * 0.3), rad * 0.62, n - 1); } };
  grow(V(0, -1, 0), V((r() - 0.5) * 0.1, 1, (r() - 0.5) * 0.1).normalize(), height * 0.36, girth, depth); return T.done();
}
function fir(seed, snow) { // whorls of boughs, each a smaller copy of the one below
  const r = mulberry(seed), T = grower(), H = 16.5; T.limb(V(0, -1, 0), V(0, H, 0), 0.42, 0.06, 0x4a3a2c, 6);
  for (let i = 0; i < 15; i++) { const k = i / 14, y = 1.7 + k * (H - 2.6), R = lerp(5.2, 1.5, k ** 0.9), n = i > 11 ? 5 : 7, t = r() * 6; for (let j = 0; j < n; j++) { const a = t + j / n * 6.283, along = V(Math.cos(a), lerp(-0.34, 0.5, k ** 2) + (r() - 0.5) * 0.12, Math.sin(a)).multiplyScalar(R * (0.85 + r() * 0.25)), side = V(-Math.sin(a), (j % 2 ? 1 : -1) * (0.55 + r() * 0.4), Math.cos(a)).normalize().multiplyScalar(R * 0.46); T.card(V(0, y, 0), along, side, 'needle', snow ? (r() < 0.6 ? 0xdfe8ee : 0x7d9086) : [0x5a8a4c, 0x669858, 0x4d7a42][Math.floor(r() * 3)], V(0, y - 1.5, 0)); } }
  return T.done();
}
function palm(seed) { const r = mulberry(seed), T = grower(); let p = V(0, -0.6, 0); for (let i = 1; i <= 6; i++) { const q = V(0.045 * i * i, i * 1.85 - 0.6, 0); T.limb(p, q, lerp(0.4, 0.2, (i - 1) / 6), lerp(0.4, 0.2, i / 6), 0x9a8462, 6); p = q; }
  for (let i = 0; i < 13; i++) { const a = i * 2.4, e = lerp(0.75, -0.25, i / 13), o = p.clone(), d1 = V(Math.cos(a), e, Math.sin(a)).normalize(), d2 = V(Math.cos(a), e - 0.95, Math.sin(a)).normalize(); const s = V(-Math.sin(a), 0, Math.cos(a)), along = d1.clone().lerp(d2, 0.45).multiplyScalar(4.4 + r() * 0.8); T.card(o, along, s.multiplyScalar(1.15), 'frond', [0x5f9440, 0x6ea54a, 0x4f8436][i % 3], o.clone().setY(o.y - 3)); } return T.done(); }
const KINDS = {
  broad: s => fractal(s, { height: 12.8, girth: 0.6, splits: 3, depth: 4, spread: 0.66, shrink: 0.74, leaf: 4.1, colours: [0x7da046, 0x8cb050, 0x6f913e, 0x9ab75c], bark: 0x5a4a38 }),
  shrub: s => fractal(s, { height: 2.7, girth: 0.14, splits: 3, depth: 3, spread: 0.72, shrink: 0.75, leaf: 1.15, colours: [0x74804a, 0x66753f, 0x828a56], bark: 0x5c4e3c }),
  conifer: s => fir(s, false), snowfir: s => fir(s, true), palm,
};
const made = {}; const grown = k => made[k] || (made[k] = KINDS[k](k.length * 131 + 7)); // the same trees serve every airfield
const cut = (o, key, patch) => { const m = new THREE.MeshLambertMaterial(Object.assign({ map: atlas(), vertexColors: true, alphaTest: 0.36, alphaToCoverage: true }, o)); m.onBeforeCompile = patch; m.customProgramCacheKey = () => key; return m; };

// `far` is the simple instanced mesh; `list` holds each plant's place, size and tint
export function nearPlants(kind, list, far, dark, wind) {
  if (!KINDS[kind] || !list.length) return null; const max = 240, u = { at: { value: new THREE.Vector3(0, 0, 0) }, wind, t: { value: 0 } };
  far.material = far.material.clone(); far.material.onBeforeCompile = sh => { sh.uniforms.nearAt = u.at; sh.vertexShader = 'uniform vec3 nearAt;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n if (distance(instanceMatrix[3].xz, nearAt.xy) < nearAt.z) transformed = vec3(0.0, -200.0, 0.0);'); }; far.material.customProgramCacheKey = () => 'farplant';
  const mesh = new THREE.InstancedMesh(grown(kind), cut({}, 'nearplant', sh => { sh.uniforms.wind = wind; sh.uniforms.t = u.t; sh.vertexShader = 'uniform vec3 wind; uniform float t;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n { float k = max(position.y, 0.0); k = k * k * 0.0016; float ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17; transformed.xz += (wind.xz * (0.35 + 0.3 * sin(t * 1.7 + ph)) * 0.16 + 0.16 * vec2(sin(t * 3.1 + ph + position.y), cos(t * 2.7 + ph + position.x))) * k * min(length(wind.xz) * 0.25 + 0.2, 2.0); }'); }), max);
  for (let i = 0; i < max; i++) mesh.setColorAt(i, new THREE.Color(1, 1, 1)); mesh.count = 0; mesh.frustumCulled = false; mesh.userData.shared = true; const last = V(1e9, 0, 0); let lv = -1;
  return { mesh, update(cam, t) { u.t.value = t; const want = tier.level > 2 ? max : tier.level > 1 ? 130 : tier.level ? 60 : 0; if (lv === want && Math.hypot(cam.x - last.x, cam.z - last.z) < 35 && Math.abs(cam.y - last.y) < 60) return; lv = want; last.copy(cam); const R = cam.y > 420 ? 0 : 720, near = []; if (want && R) for (const p of list) { const d = Math.hypot(p.x - cam.x, p.z - cam.z); if (d < R) near.push([d, p]); }
    near.sort((a, b) => a[0] - b[0]); const n = Math.min(want, near.length), reach = !n ? 0 : near.length > n ? near[n][0] - 0.01 : R; for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, near[i][1].m); mesh.instanceColor.setXYZ(i, ...near[i][1].c); } mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; u.at.value.set(cam.x, cam.z, reach); } };
}

// Grass tufts on the mown strip. They wrap around the camera, so a few thousand cover the whole airfield.
let blades = null; const bladeTex = () => { if (blades) return blades; const n = 128, [cv, g] = canvas(n), r = mulberry(5); g.fillStyle = 'rgba(150,150,140,0.01)'; g.fillRect(0, 0, n, n); for (let i = 0; i < 34; i++) { const x = 8 + r() * (n - 16), w = 3 + r() * 3, h = n * (0.4 + r() * 0.55), b = (r() - 0.5) * 34, v = 175 + r() * 80; const q = g.createLinearGradient(0, n, 0, n - h); q.addColorStop(0, `rgb(${v * 0.8},${v * 0.8},${v * 0.7})`); q.addColorStop(1, `rgb(${v},${v},${v * 0.9})`); g.fillStyle = q; g.beginPath(); g.moveTo(x - w, n); g.quadraticCurveTo(x - w * 0.4 + b * 0.3, n - h * 0.6, x + b, n - h); g.quadraticCurveTo(x + w * 0.6 + b * 0.3, n - h * 0.6, x + w, n); g.fill(); } return blades = new THREE.CanvasTexture(cv); };
export function grass({ RL, tint, quality, wind, R }) {
  const n = quality > 0.7 ? 9000 : 4200, pos = [], uv = [], nor = [], idx = []; for (const a of [0.4, 1.97]) { const b = pos.length / 3, x = Math.cos(a) * 0.55, z = Math.sin(a) * 0.55; pos.push(-x, 0, -z, x, 0, z, x, 0.44, z, -x, 0.44, -z); uv.push(0, 0, 1, 0, 1, 1, 0, 1); for (let i = 0; i < 4; i++) nor.push(0, 1, 0); idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); const s = new Float32Array(n * 4); for (let i = 0; i < s.length; i++) s[i] = R(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n;
  const u = { eye: { value: V(0, 0, 0) }, t: { value: 0 } }, m = new THREE.MeshLambertMaterial({ map: bladeTex(), color: tint, alphaTest: 0.4, alphaToCoverage: true });
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, u, { wind }); sh.vertexShader = 'attribute vec4 seed; uniform vec3 eye, wind; uniform float t;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
    vec2 box = vec2(${quality > 0.7 ? '92.0, 92.0' : '70.0, 70.0'}), w = (fract(seed.xy - eye.xz / box) - 0.5) * box + eye.xz; float far = length(w - eye.xz) / (box.x * 0.5);
    float ok = step(${(26.5 + 7).toFixed(1)}, abs(w.x)) * step(abs(w.x), 148.0) * step(w.y, 420.0) * step(${(-RL - 380).toFixed(1)}, w.y); if (w.x > 0.0 && w.y < 60.0 && w.y > ${(-RL - 60).toFixed(1)}) ok = 0.0; ok *= 1.0 - smoothstep(0.7, 1.0, far);
    float a = seed.z * 6.28, k = (0.45 + 0.6 * seed.w) * ok, up = position.y / 0.44; vec3 transformed = vec3(position.x * cos(a) - position.z * sin(a), position.y, position.x * sin(a) + position.z * cos(a)) * k; float gust = 0.6 + 0.4 * sin(t * 2.6 - dot(w, normalize(wind.xz + 1e-3)) * 0.22); transformed.xz += (wind.xz * 0.022 * gust + 0.025 * vec2(sin(t * 5.0 + seed.x * 40.0), cos(t * 4.3 + seed.y * 40.0))) * up * up * k; transformed += vec3(w.x, 0.0, w.y);`); };
  m.customProgramCacheKey = () => 'grass' + quality + RL; const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.userData.ground = true;
  return { mesh, update(cam, t) { mesh.visible = tier.level > 1 && cam.y < 45; u.eye.value.copy(cam); u.t.value = t; } };
}
