// Sky dome, cloud layers, rain and snow. The dome is shaded per pixel, so the horizon always meets the fog without a seam and the
// cloud layer is drawn where the view ray would hit it.
import THREE from '../three.js';
import { clamp, smooth, lerp, D2R } from '../core/math.js';
import { canvas, texture } from './noise.js';
import { EMIT } from './fx.js';

const C = h => new THREE.Color(h);
export function lightFor(env) { // colours and light levels for a time of day under a given weather
  const t = env.tod, g = env.w.grey, dark = !!t.dark, lum = dark ? 0.1 : t.id === 'dusk' ? 0.38 : t.id === 'dawn' ? 0.62 : t.id === 'golden' ? 0.7 : 0.8;
  const grey = env.w.dust ? C(dark ? 0x2a2018 : 0xd2a678).multiplyScalar(dark ? 1 : lum + 0.2) : C(dark ? 0x141a26 : 0xc9d0d8).multiplyScalar(dark ? 1 : lum + 0.12);
  if (env.w.gloom) grey.multiplyScalar(1 - env.w.gloom).lerp(C(0x4a5a66).multiplyScalar(dark ? 0.2 : lum), 0.3); // storm light
  const warm = C(t.hor).lerp(grey, 0.72), overcast = grey.clone().lerp(warm, dark || env.w.dust ? 0 : 0.35);
  return { dark, grey: overcast,
    top: C(t.top).lerp(overcast.clone().multiplyScalar(0.82), g), mid: C(t.mid).lerp(overcast.clone().multiplyScalar(0.92), g), hor: C(t.hor).lerp(overcast, Math.min(1, g * 1.1)),
    fog: C(t.fog).lerp(overcast, Math.min(1, g * 1.1)), hemi: lerp(t.hemi, dark ? 0.36 : Math.max(0.62, t.hemi * 0.98) * (1 - (env.w.gloom || 0) * 0.55), g), sun: t.sun * (1 - g * 0.93), sunC: C(t.sunC),
    sunDir: new THREE.Vector3(Math.cos(t.sunAz * D2R) * Math.cos(t.sunEl * D2R), Math.sin(t.sunEl * D2R), Math.sin(t.sunAz * D2R) * Math.cos(t.sunEl * D2R)).normalize(), clearSky: { top: C(t.top), mid: C(t.mid), hor: C(t.hor), fog: C(t.fog) } };
}

let cloudTex = null;
function tileNoise() { // seamless soft noise used for the cloud base
  if (cloudTex) return cloudTex; const n = 256, d = new Uint8Array(n * n * 4), P = [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]].map(([f, a], k) => { const g = []; let s = 91 + k * 77; for (let i = 0; i < f * f; i++) { s = (s * 16807) % 2147483647; g.push(s / 2147483647); } return [f, a, g]; });
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let v = 0; for (const [f, a, g] of P) { const u = x / n * f, w = y / n * f, i = Math.floor(u), j = Math.floor(w), p = u - i, q = w - j, s = p * p * (3 - 2 * p), t = q * q * (3 - 2 * q), G = (i, j) => g[(j % f) * f + (i % f)]; v += a * lerp(lerp(G(i, j), G(i + 1, j), s), lerp(G(i, j + 1), G(i + 1, j + 1), s), t); } const k = (y * n + x) * 4; d[k] = d[k + 1] = d[k + 2] = clamp(v, 0, 1) * 255; d[k + 3] = 255; }
  cloudTex = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping; cloudTex.magFilter = THREE.LinearFilter; cloudTex.minFilter = THREE.LinearMipmapLinearFilter; cloudTex.generateMipmaps = true; cloudTex.needsUpdate = true; return cloudTex;
}
export const noiseTexture = tileNoise;

export function buildSky(env, L, R, Q) {
  const group = new THREE.Group(), clearNight = L.dark && env.w.grey < 0.3;
  const u = { em: EMIT, top: { value: L.top.clone() }, mid: { value: L.mid.clone() }, hor: { value: L.hor.clone() }, sunDir: { value: L.sunDir }, sunC: { value: L.sunC }, glow: { value: (1 - env.w.grey) * (L.dark ? 0.35 : 1) }, low: { value: smooth(25, 3, env.tod.sunEl) }, moon: { value: L.dark ? 1 : 0 },
    layer: { value: 0 }, layerH: { value: 400 }, tC: { value: tileNoise() }, camXZ: { value: new THREE.Vector2() }, time: { value: 0 }, stars: { value: clearNight ? 1 : 0 }, aurora: { value: clearNight && env.airport === 'nordlys' ? 1 : 0 }, cloudC: { value: L.grey.clone() } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 20), new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, mid, hor, sunDir, sunC, cloudC; uniform float em, glow, low, moon, layer, layerH, time, stars, aurora; uniform sampler2D tC; uniform vec2 camXZ; varying vec3 d;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main(){
        vec3 v = normalize(d); float e = max(v.y, 0.0);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.2, e)); c = mix(c, top, smoothstep(0.12, 0.75, e));
        float s = max(dot(v, sunDir), 0.0), az = max(dot(normalize(v.xz + 1e-5), normalize(sunDir.xz)), 0.0);
        c += sunC * glow * (0.34 * low * pow(az, 5.0) * exp(-e * 7.0) + 0.22 * pow(s, 12.0) + 0.4 * pow(s, 220.0));
        c = mix(c, vec3(1.0, 0.97, 0.9) * mix(1.25, 0.95, moon) * (1.0 + (em - 1.0) * 1.6), glow * smoothstep(mix(0.99955, 0.99992, moon), mix(0.99978, 0.99996, moon), s));
        if (stars > 0.0) { vec3 g = floor(v * 190.0); float r = h3(g); vec3 q = fract(v * 190.0) - 0.5; c += stars * smoothstep(0.02, 0.3, e) * step(0.9972, r) * smoothstep(0.42, 0.0, length(q)) * (0.45 + 0.55 * h3(g + 7.0)); }
        if (aurora > 0.0) { float a = atan(v.z, v.x), w = texture2D(tC, vec2(a * 0.42 + time * 0.0012, 0.31)).r, band = 0.24 + 0.3 * (w - 0.45) + 0.05 * sin(a * 3.0 + time * 0.05);
          float ray = texture2D(tC, vec2(a * 3.1 + time * 0.004, 0.7 + e * 0.05)).r, f = smoothstep(band - 0.015, band + 0.03, e) * exp(-(e - band) * 6.5) * (0.35 + 1.1 * ray);
          c += aurora * f * smoothstep(0.28, 0.62, texture2D(tC, vec2(a * 0.23 + 0.13, time * 0.0009)).r) * mix(vec3(0.12, 0.85, 0.5), vec3(0.5, 0.25, 0.85), smoothstep(0.0, 0.3, e - band)) * 0.85; }
        if (layer > 0.0) { vec2 p = camXZ + v.xz / max(v.y, 0.012) * layerH; float n = texture2D(tC, p / 5200.0 + time * 0.0006).r * 0.62 + texture2D(tC, p / 1500.0 - time * 0.0011).r * 0.38;
          vec3 k = cloudC * (0.74 + 0.5 * n); k = mix(k, hor, exp(-max(v.y, 0.0) * 16.0)); c = mix(c, k, layer); }
        if (v.y < 0.0) c = hor; gl_FragColor = vec4(c, 1.0); }` }));
  dome.renderOrder = -100; dome.frustumCulled = false; group.add(dome);

  // fair-weather cumulus
  const puffs = [], clouds = new THREE.Group(); group.add(clouds);
  if (env.w.cloud > 0) {
    const tex = [0, 1, 2].map(() => { const n = 256, [cv, g] = canvas(n); for (let i = 0; i < 46; i++) { const x = n * (0.16 + R() * 0.68), up = 1 - Math.abs(x / n - 0.5) * 1.7, y = n * (0.62 - R() * 0.34 * up), r = n * (0.05 + R() * 0.12 * up); const gr = g.createRadialGradient(x, y, 0, x, y, r); const k = Math.round(214 + 41 * clamp((n * 0.66 - y) / (n * 0.3), 0, 1)); gr.addColorStop(0, `rgba(${k},${k},${k},0.5)`); gr.addColorStop(1, `rgba(${k},${k},${k},0)`); g.fillStyle = gr; g.fillRect(0, 0, n, n); } return texture(cv, 1, false); });
    const lit = L.dark ? C(0x39435c) : C(0xffffff).lerp(L.sunC, env.tod.sunEl < 15 ? 0.75 : 0.1).lerp(L.hor, env.tod.sunEl < 15 ? 0.25 : 0);
    const N = Math.round(64 * env.w.cloud * (0.5 + 0.5 * Q));
    for (let i = 0; i < N; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex[i % 3], color: lit, transparent: true, depthWrite: false, fog: true, opacity: (0.6 + R() * 0.35) * (L.dark ? 0.6 : 1) })); const a = R() * 6.283, d = 2600 + R() * 16000, sc = 900 + R() * 2000; sp.position.set(Math.cos(a) * d, 900 + R() * 1000, Math.sin(a) * d - 1500); sp.scale.set(sc, sc * 0.55, 1); clouds.add(sp); puffs.push(sp); }
  }
  // the top of a solid layer, seen from above
  let deckTop = null;
  if (env.w.ceil) { const [cv, g] = canvas(4); g.fillStyle = '#fff'; g.fillRect(0, 0, 4, 4); deckTop = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.ShaderMaterial({ uniforms: { tC: u.tC, c: { value: (L.dark ? C(0x2a3246) : C(0xf4f6fa).lerp(L.clearSky.hor, 0.35)) }, f: { value: L.clearSky.fog }, op: { value: 0 }, cam: u.camXZ }, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 p; varying float z; void main(){ vec4 w = modelMatrix * vec4(position,1.0); p = w.xz; vec4 m = viewMatrix * w; z = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform sampler2D tC; uniform vec3 c, f; uniform float op; varying vec2 p; varying float z; void main(){ float n = texture2D(tC, p / 4200.0).r * 0.6 + texture2D(tC, p / 1300.0).r * 0.4; gl_FragColor = vec4(mix(c * (0.72 + 0.5 * n), f, smoothstep(4000.0, 26000.0, z)), op); }' }));
    deckTop.rotation.x = -Math.PI / 2; deckTop.position.y = env.w.top; deckTop.visible = false; group.add(deckTop); }

  // rain and snow: streaks wrapped in a box that travels with the camera, stretched along the relative wind
  let fall = null; const kind = env.w.rain ? 'rain' : env.w.snow ? 'snow' : env.w.dust ? 'dust' : null;
  if (kind) {
    const n = Math.round((kind === 'rain' ? 1500 * env.w.rain : kind === 'snow' ? 1500 : 500) * (0.35 + 0.65 * Q)), pos = [], end = []; for (let i = 0; i < n; i++) { const p = [R(), R(), R()]; pos.push(...p, ...p); end.push(0, 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('e', new THREE.Float32BufferAttribute(end, 1));
    fall = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: { off: { value: new THREE.Vector3() }, box: { value: new THREE.Vector3(46, 26, 46) }, cam: { value: new THREE.Vector3() }, st: { value: new THREE.Vector3() }, c: { value: L.fog.clone().lerp(C(0xffffff), kind === 'dust' ? 0.1 : L.dark ? 0.35 : 0.55) }, op: { value: kind === 'rain' ? 0.34 + (env.w.storm ? 0.1 : 0) : kind === 'snow' ? 0.8 : 0.25 } },
      vertexShader: 'attribute float e; uniform vec3 off, box, cam, st; varying float a; void main(){ vec3 p = (fract(position + off) - 0.5) * box + cam + st * e; vec4 m = viewMatrix * vec4(p, 1.0); a = smoothstep(1.5, 4.0, -m.z) * (1.0 - smoothstep(12.0, 23.0, -m.z)) * (1.0 - e * 0.7); gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform vec3 c; uniform float op; varying float a; void main(){ gl_FragColor = vec4(c, op * a); }' }));
    fall.frustumCulled = false; fall.renderOrder = 50; group.add(fall);
  }
  const lastCam = new THREE.Vector3(), rel = new THREE.Vector3(); let first = true;
  const fallV = kind === 'rain' ? 9 : kind === 'snow' ? 1.6 : 0.4;
  return { group, u, fall,
    // returns the state of the air at the camera: fog range and colour
    update(cam, dt, time, fog, wind) {
      dome.position.copy(cam); u.time.value = time; u.camXZ.value.set(cam.x, cam.z);
      const w = env.w; let near, far; fog.color.copy(L.fog); u.top.value.copy(L.top); u.mid.value.copy(L.mid); u.hor.value.copy(L.fog).lerp(L.hor, clamp((w.vis - 4000) / 12000, 0, 1)); u.layer.value = 0; clouds.visible = true;
      if (w.vis < 9000) { const k = smooth(9000, 1500, w.vis); u.mid.value.lerp(L.fog, k); u.top.value.lerp(L.fog, k * 0.82); }
      near = w.vis * 0.1; far = w.vis * 1.05;
      if (w.ceil) {
        const inside = smooth(w.ceil - 25, w.ceil + 15, cam.y) * (1 - smooth(w.top - 15, w.top + 20, cam.y)), above = smooth(w.top - 5, w.top + 25, cam.y);
        u.layer.value = 1 - Math.max(inside, above); u.layerH.value = Math.max(15, w.ceil - cam.y);
        if (above > 0) { u.top.value.lerp(L.clearSky.top, above); u.mid.value.lerp(L.clearSky.mid, above); u.hor.value.lerp(L.clearSky.hor, above); fog.color.lerp(L.clearSky.fog, above); near = lerp(near, 6000, above); far = lerp(far, 32000, above); u.stars.value = L.dark ? above : 0; }
        if (inside > 0) { const c = L.grey; for (const k of ['top', 'mid', 'hor']) u[k].value.lerp(c, inside); fog.color.lerp(c, inside); near = lerp(near, 5, inside); far = lerp(far, 170, inside ** 0.5); }
        u.glow.value = above * (L.dark ? 0.35 : 1); deckTop.visible = above > 0.01; deckTop.material.uniforms.op.value = above; deckTop.position.x = cam.x; deckTop.position.z = cam.z;
        if (fall) fall.visible = above < 0.5;
      }
      fog.near = near; fog.far = far;
      if (fall && dt > 0) { const fu = fall.material.uniforms; if (first) { lastCam.copy(cam); first = false; } rel.copy(cam).sub(lastCam); lastCam.copy(cam); if (rel.lengthSq() > 900) rel.set(0, 0, 0);
        const vx = wind.x - rel.x / dt, vy = -fallV - rel.y / dt, vz = wind.z - rel.z / dt, b = fu.box.value; fu.off.value.x = (fu.off.value.x + vx * dt / b.x) % 1; fu.off.value.y = (fu.off.value.y + vy * dt / b.y) % 1; fu.off.value.z = (fu.off.value.z + vz * dt / b.z) % 1;
        const k = kind === 'rain' ? 0.022 : kind === 'snow' ? 0.006 : 0.02; fu.st.value.set(-vx * k, -vy * k, -vz * k); fu.cam.value.copy(cam); if (kind === 'snow') fu.st.value.addScalar(0.035); }
    } };
}
