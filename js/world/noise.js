// Seeded value noise and a few canvas helpers shared by the scenery.
import THREE from '../three.js';
import { lerp, mulberry } from '../core/math.js';

export function makeNoise(seed) {
  const p = new Uint8Array(512), r = mulberry(seed ^ 0x9e3779b9);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const h = (a, b) => p[(p[a & 255] + b) & 255] / 255;
  const n = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v); };
  const fbm = (x, y, o = 4) => { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < o; i++) { s += a * n(x * f, y * f); t += a; f *= 2.03; a *= 0.5; } return s / t; };
  const ridge = (x, y, o = 5) => { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < o; i++) { const v = 1 - Math.abs(n(x * f, y * f) * 2 - 1); s += a * v * v; t += a; f *= 2.07; a *= 0.5; } return s / t; };
  return { n, fbm, ridge };
}
export const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
export function texture(cv, aniso = 1, repeat = true) { const t = new THREE.CanvasTexture(cv); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t; }
export const hex = c => [(c >> 16 & 255), (c >> 8 & 255), (c & 255)];
// tiling grain around mid grey, multiplied over surfaces so they stay sharp up close
export function grainTex(R, n, amp, aniso, streak = 1) {
  const [cv, g] = canvas(n); g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < n * n / 6; i++) { const v = Math.floor(128 + (R() - 0.5) * amp * 255); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(R() * n, R() * n, 1 + R() * 2, (1 + R() * 2) * streak); }
  for (let i = 0; i < 60; i++) { const x = R() * n, y = R() * n, r = 4 + R() * n / 6, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, R() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.1)'); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  return texture(cv, aniso);
}
export function addDetail(mat, tex, sx, sy, amt) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.dMap = { value: tex }; sh.uniforms.dSc = { value: new THREE.Vector2(sx, sy) };
    sh.fragmentShader = 'uniform sampler2D dMap; uniform vec2 dSc;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(vec3(1.0), texture2D(dMap, vUv * dSc).rgb * 2.0, ' + amt.toFixed(2) + ');');
  };
  mat.customProgramCacheKey = () => 'detail' + amt; return mat;
}
// joins simple geometries into one, each with a flat vertex colour
export function merge(list) {
  const pos = [], nor = [], col = [];
  for (const [geo, c, m] of list) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); if (m) g.applyMatrix4(m); g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, k = new THREE.Color(c);
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(k.r, k.g, k.b); }
    g.dispose();
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return o;
}
export const at = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
