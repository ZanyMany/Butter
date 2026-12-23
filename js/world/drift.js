// Particles carried by a flow map: a small texture of swirling, divergence-free velocities. Each particle starts from its own
// seed and is walked through the map in the vertex shader, so nothing is simulated or stored and a replay shows the same air.
// `air` is what the wind carries across the field; `wake` is what the wheels and engines throw up on a wet, snowy or dusty runway.
import THREE from '../three.js';
import { clamp } from '../core/math.js';
import { tier } from './fx.js';

let flow = null;
export function flowMap() { // the curl of a tiling height field: it swirls, but never piles up or thins out
  if (flow) return flow; const n = 128, h = new Float32Array(n * n), d = new Uint8Array(n * n * 4), W = [[1, 2, 0.4], [2, -1, 1.9], [3, 1, 4.1], [-2, 3, 0.8], [4, -3, 2.6], [5, 2, 5.2], [-3, 5, 3.3]]; const tau = Math.PI * 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (const [a, b, p] of W) v += Math.sin((a * x + b * y) / n * tau + p) / Math.hypot(a, b); h[y * n + x] = v; }
  const H = (x, y) => h[((y + n) % n) * n + (x + n) % n]; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = (y * n + x) * 4, u = (H(x, y + 1) - H(x, y - 1)) * 2.2, v = -(H(x + 1, y) - H(x - 1, y)) * 2.2; d[k] = clamp(u * 0.5 + 0.5, 0, 1) * 255; d[k + 1] = clamp(v * 0.5 + 0.5, 0, 1) * 255; d[k + 2] = clamp(H(x, y) * 0.16 + 0.5, 0, 1) * 255; d[k + 3] = 255; }
  flow = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); flow.wrapS = flow.wrapT = THREE.RepeatWrapping; flow.magFilter = flow.minFilter = THREE.LinearFilter; flow.needsUpdate = true; return flow;
}
const WALK = 'uniform sampler2D flowT; vec2 fl(vec2 p, float t){ return texture2D(flowT, p / 64.0 + vec2(t * 0.013, -t * 0.009)).rg * 2.0 - 1.0; } vec2 walk(vec2 p, float t, float amt){ for (int i = 0; i < 5; i++) p += fl(p, t) * amt; return p; }\n';
const FS = 'uniform vec3 c; varying float a; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(c, a * (1.0 - smoothstep(SOFT, 1.0, d))); }';
export function buildDrift({ env, theme, L, R, quality, pr }) {
  const w = env.w, snowy = !!w.snow || theme === 'arctic', dusty = theme === 'desert' || !!w.dust, wet = env.wet && !w.snow, group = new THREE.Group(), lit = L.dark ? 0.3 : 0.55 + 0.45 * Math.min(1, L.sun + L.hemi * 0.4), col = new THREE.Color(snowy ? 0xf2f6fb : dusty ? 0xd9b184 : wet ? 0xd5dde4 : 0xf3efd2).multiplyScalar(lit);
  const seeds = n => { const g = new THREE.BufferGeometry(), a = new Float32Array(n * 3), b = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) { a[i] = R(); b[i] = R(); } g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('s', new THREE.BufferAttribute(b, 3)); return g; };
  const points = (n, u, vs, soft) => { const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, defines: { SOFT: soft }, uniforms: Object.assign({ flowT: { value: flowMap() }, t: { value: 0 }, pr, c: { value: col }, wind: { value: new THREE.Vector3() } }, u), vertexShader: 'attribute vec3 s; uniform float t, pr; uniform vec3 wind; varying float a;\n' + WALK + vs, fragmentShader: FS }), p = new THREE.Points(seeds(n), m); p.frustumCulled = false; p.renderOrder = 7; p.userData.ground = true; group.add(p); return p; };
  const heavy = snowy || dusty || wet; // sheets of snow, dust or spray low over the ground; otherwise a few seeds and flecks catching the light
  const air = points(Math.round((heavy ? 900 : 420) * (0.4 + 0.6 * quality)), { eye: { value: new THREE.Vector3() }, go: { value: new THREE.Vector2() }, k: { value: 0 } }, `uniform vec3 eye; uniform vec2 go; uniform float k;
    void main(){ vec2 box = vec2(${heavy ? '190.0' : '60.0'}), p = (fract(position.xz + (go - eye.xz) / box) - 0.5) * box + eye.xz; float edge = 1.0 - smoothstep(0.36, 0.5, max(abs(p.x - eye.x), abs(p.y - eye.z)) / box.x); p = walk(p, t, ${heavy ? '1.6' : '0.7'});
      float y = ${heavy ? '0.25 + position.y * position.y * 5.0' : '0.4 + position.y * 9.0 + 0.5 * sin(t * 0.7 + s.x * 40.0)'}; vec4 m = viewMatrix * vec4(p.x, y, p.y, 1.0); float d = -m.z; a = k * edge * smoothstep(${heavy ? '4.0, 14.0' : '0.8, 2.5'}, d) * (0.35 + 0.65 * s.y); gl_PointSize = min(pr * ${heavy ? '(900.0 + 1900.0 * s.z)' : '(26.0 + 26.0 * s.z)'} / max(d, 1.0), pr * ${heavy ? '190.0' : '7.0'}); gl_Position = projectionMatrix * m; }`, heavy ? '0.0' : '0.4');
  const wake = heavy ? points(Math.round(620 * (0.4 + 0.6 * quality)), { from: { value: new THREE.Vector3() }, vel: { value: new THREE.Vector3() }, size: { value: 1 }, k: { value: 0 } }, `uniform vec3 from, vel; uniform float size, k;
    void main(){ float life = 0.7 + 1.5 * s.x, age = fract(position.x + t / life) * life, side = position.y < 0.5 ? -1.0 : 1.0; vec3 p = from - vel * age; p += vel * 0.3 * (1.0 - exp(-age * 2.0)); p.x += side * size * (2.6 + 2.6 * position.z + age * 3.6 * s.y) + wind.x * age * 0.6; p.z += (s.z - 0.5) * 6.0 * size + wind.z * age * 0.6; p.xz = walk(p.xz, t, 0.55 * age); float y = 0.2 + size * age * (1.6 + 3.2 * s.y) * (1.0 - age / life * 0.35);
      vec4 m = viewMatrix * vec4(p.x, y, p.z, 1.0); float d = -m.z; a = k * smoothstep(0.0, 0.12, age) * pow(1.0 - age / life, 1.3) * smoothstep(2.0, 9.0, d); gl_PointSize = min(pr * size * (620.0 + 2300.0 * age / life) / max(d, 1.0), pr * 230.0); gl_Position = projectionMatrix * m; }`, '0.0') : null;
  const go = new THREE.Vector2(), v = new THREE.Vector3(); let lt = 0;
  return { group, heavy, update(cam, a, t, wind, size, alive) {
    const on = tier.level > 0; group.visible = on; if (!on) return; const dt = clamp(t - lt, 0, 0.1); lt = t; go.x += wind.x * dt * (heavy ? 1 : 0.55); go.y += wind.z * dt * (heavy ? 1 : 0.55); const kt = Math.hypot(wind.x, wind.z);
    const A = air.material.uniforms; A.t.value = t; A.eye.value.copy(cam); A.go.value.copy(go); A.k.value = heavy ? clamp((kt - 4) / 12, 0, 1) * (wet ? 0.1 : 0.16) : L.dark ? 0 : 0.5; air.visible = cam.y < (heavy ? 90 : 25) && A.k.value > 0.004;
    if (wake) { const sp = Math.hypot(a.vel.x, a.vel.z), k = alive && a.onGround ? clamp((sp - 14) / 40, 0, 1) * (0.5 + 0.5 * (a.rev || 0)) : 0, B = wake.material.uniforms; wake.visible = k > 0.01; if (wake.visible) { B.t.value = a.t % 1000; B.from.value.copy(a.pos).addScaledVector(v.copy(a.vel).normalize(), -3 * size); B.vel.value.copy(a.vel).setY(0); B.wind.value.copy(wind); B.size.value = size; B.k.value = k * 0.3; } }
  } };
}
