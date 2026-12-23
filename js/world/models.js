// Aircraft models: procedural, built once from each type's real dimensions. Day and night only change emissive light and glow sizes.
import THREE from '../three.js';
import { D2R, lerp, clamp } from '../core/math.js';
import { PLANES, PLANE_IDS } from '../core/aircraft.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const plane = new THREE.Group(); export let parts = {};
import { EMIT } from './fx.js';
export const LIGHTRES = { value: 720 }; // drawing height for light sizes
// wing flex uniforms: plane frame inverse, plane 'up' in view space, tip deflection (m), semi-span
export const FLEXT = { inv: { value: new THREE.Matrix4() }, up: { value: new THREE.Vector3(0, 1, 0) }, amt: { value: 0 }, semi: { value: 17 }, tail: { value: 9 }, tip: 0.75 };
export const MODELS = {};
// a small picture of today's sky, reflected in paint, glass and metal
export const ENV = (() => { const faces = Array.from({ length: 6 }, () => { const c = document.createElement('canvas'); c.width = c.height = 64; return c; }); const t = new THREE.CubeTexture(faces); t.needsUpdate = true; return t; })();
export function setSky(L) {
  const css = (c, k = 1) => `rgb(${[c.r, c.g, c.b].map(v => Math.round(Math.min(1, v * k) * 255))})`, dirs = [[1, 0], [-1, 0], null, null, [0, 1], [0, -1]], gnd = L.fog.clone().multiplyScalar(0.42);
  ENV.images.forEach((cv, i) => { const g = cv.getContext('2d'); if (i === 2) { g.fillStyle = css(L.top); g.fillRect(0, 0, 64, 64); } else if (i === 3) { g.fillStyle = css(gnd, 0.8); g.fillRect(0, 0, 64, 64); } else { const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, css(L.top)); gr.addColorStop(0.3, css(L.mid)); gr.addColorStop(0.49, css(L.hor, 1.08)); gr.addColorStop(0.52, css(gnd, 1.15)); gr.addColorStop(1, css(gnd, 0.75)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const [dx, dz] = dirs[i], k = Math.max(0, L.sunDir.x * dx + L.sunDir.z * dz); if (k > 0.3 && L.sun > 0.3) { const y = 32 - L.sunDir.y * 40, s = g.createRadialGradient(32, y, 0, 32, y, 30); s.addColorStop(0, css(L.sunC)); s.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = k * 0.7; g.fillStyle = s; g.fillRect(0, 0, 64, 33); g.globalAlpha = 1; } } });
  ENV.needsUpdate = true;
}
// gloss: how much of the sky shows, growing toward grazing angles as on real clear coat
const glossy = m => { const f = m.onBeforeCompile, key = m.customProgramCacheKey; m.onBeforeCompile = (sh, rr) => { f.call(m, sh, rr); sh.fragmentShader = sh.fragmentShader.replace('#include <envmap_fragment>', THREE.ShaderChunk.envmap_fragment.replace(/specularStrength \* reflectivity/g, 'min(max(0.5, reflectivity), specularStrength * reflectivity * (0.35 + 3.0 * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0)))')); }; const base = key.call(m); m.customProgramCacheKey = () => 'gloss' + (/^function|=>/.test(base) ? '' : base); return m; };
const emissives = [], glows = []; // everything that changes between day and night
export function buildModels(maxAniso) {
  const DS = THREE.DoubleSide, em = 0x000000, coarse = matchMedia('(pointer:coarse)').matches, note = m => { emissives.push(m); return m; };
  const mat = (c, o = {}) => { const m = new THREE.MeshLambertMaterial(Object.assign({ color: c, side: DS, emissive: em }, o)); return 'emissive' in o ? m : note(m); };
  const dark = mat(0x1d1f23, { emissive: 0 }), metal = mat(0x8a9098), rubber = mat(0x151515, { emissive: 0 }), glass = mat(0x101418, { emissive: 0 });
  const add = (parent, geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };
  // Aircraft lights: round glows sized in metres (so they stay on the wingtip at any distance), never smaller than a couple of
  // pixels, bigger halo at night, and bent with the wing flex so they ride on the tips.
  const glowPt = (parent, c, x, y, z, metres, flex = 0) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([x, y, z], 3));
    const m = new THREE.ShaderMaterial({
      uniforms: { col: { value: new THREE.Color(c) }, op: { value: 1 }, em: EMIT, size: { value: metres }, minPx: { value: 2 }, resY: LIGHTRES, flexOn: { value: flex },
        flexInv: FLEXT.inv, flexUp: FLEXT.up, flexAmt: FLEXT.amt, flexSemi: FLEXT.semi },
      vertexShader: `uniform float size, minPx, resY, flexOn, flexAmt, flexSemi; uniform mat4 flexInv; uniform vec3 flexUp;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0), mv = viewMatrix * wp;
          vec4 plP = flexInv * wp; float fk = clamp((abs(plP.x) - 1.9) / (flexSemi - 1.9), 0.0, 1.35);
          mv.xyz += flexUp * flexAmt * fk * fk * flexOn;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(minPx, size * projectionMatrix[1][1] * resY * 0.5 / max(0.5, -mv.z));
        }`,
      fragmentShader: `uniform vec3 col; uniform float op, em;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float core = smoothstep(0.38, 0.0, d), halo = pow(1.0 - d, 2.2) * 0.55;
          gl_FragColor = vec4(mix(col, vec3(1.0), core * 0.6) * (core * em + halo) * op, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    Object.defineProperty(m, 'opacity', { get() { return m.uniforms.op.value; }, set(v) { if (m.uniforms) m.uniforms.op.value = v; } });
    glows.push({ m, day: metres, night: metres * 3.4 }); const p = new THREE.Points(g, m); p.frustumCulled = false; parent.add(p); return p;
  };
  const ext = (pts, depth) => { const sh = new THREE.Shape(); pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }); return g; };
  // ================= airliner builder v2: lofted fuselage, airfoil wings, real planform data =================
  // monotone cubic through knots (no overshoot), used for fuselage side/plan profiles
  const mono = (xs, ys) => {
    const n = xs.length, d = [], m = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    return x => {
      if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0; while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  };
  const pl = (X, Y) => x => { if (x <= X[0]) return Y[0] + (x - X[0]) * (Y[1] - Y[0]) / (X[1] - X[0]); for (let i = 1; i < X.length; i++) if (x <= X[i]) return lerp(Y[i - 1], Y[i], (x - X[i - 1]) / (X[i] - X[i - 1])); const n = X.length - 1; return Y[n] + (x - X[n]) * (Y[n] - Y[n - 1]) / (X[n] - X[n - 1]); };
  const flexify = m => { const prev = m.onBeforeCompile; m.onBeforeCompile = (sh, rr) => { prev.call(m, sh, rr);
      sh.uniforms.flexInv = FLEXT.inv; sh.uniforms.flexUp = FLEXT.up; sh.uniforms.flexAmt = FLEXT.amt; sh.uniforms.flexSemi = FLEXT.semi; sh.uniforms.flexTail = FLEXT.tail;
      sh.vertexShader = 'uniform mat4 flexInv; uniform vec3 flexUp; uniform float flexAmt; uniform float flexSemi; uniform float flexTail;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n vec4 plP = flexInv * modelMatrix * vec4(transformed, 1.0); float fk = clamp((abs(plP.x) - 1.9) / (flexSemi - 1.9), 0.0, 1.35) * step(plP.z, flexTail); mvPosition.xyz += flexUp * flexAmt * fk * fk; gl_Position = projectionMatrix * mvPosition;');
    }; m.customProgramCacheKey = () => 'flex'; return m; };
  const paint = (c, o = {}) => { const m = new THREE.MeshPhongMaterial(Object.assign({ color: c, side: DS, emissive: em, shininess: 60, specular: 0x2c2c2c, envMap: ENV, combine: THREE.MixOperation, reflectivity: 0.3 }, o)); glossy(m); return 'emissive' in o ? m : note(m); };
  const chrome = paint(0xc4c9d0, { shininess: 110, specular: 0x999999, reflectivity: 0.85 });

  // Fuselage: stations [s from nose, top, bottom, half-width] in metres (heights above the belly datum).
  // Cross-section = superellipse, rounder above (nU) and flatter below (nL), like a real double-bubble section.
  function fuselage(F) {
    const S = F.st.map(r => r[0]), L = S[S.length - 1];
    const top = mono(S, F.st.map(r => r[1])), bot = mono(S, F.st.map(r => r[2])), hw = mono(S, F.st.map(r => r[3]));
    const NU = typeof F.nU === 'function' ? F.nU : () => F.nU, NL = typeof F.nL === 'function' ? F.nL : () => F.nL;
    const sec = (s, th) => {
      const t = top(s), b = bot(s), a = hw(s), yc = (t + b) / 2, hb = (t - b) / 2, c = Math.cos(th), sn = Math.sin(th), n = c >= 0 ? NU(s) : NL(s);
      return [a * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n), yc + hb * Math.sign(c) * Math.pow(Math.abs(c), 2 / n)];
    };
    const thH = (s, h, side) => { const t = top(s), b = bot(s), yc = (t + b) / 2, hb = Math.max(1e-4, (t - b) / 2), q = clamp((h - yc) / hb, -1, 1), n = q >= 0 ? NU(s) : NL(s), th = Math.acos(clamp(Math.sign(q) * Math.pow(Math.abs(q), n / 2), -1, 1)); return side > 0 ? th : 2 * Math.PI - th; };
    const thX = (s, x) => { const q = clamp(Math.abs(x) / Math.max(1e-4, hw(s)), 0, 1), th = Math.asin(Math.pow(q, NU(s) / 2)); return x >= 0 ? th : 2 * Math.PI - th; };
    const NS = 170, NT = 72, pos = [], uv = [], idx = [];
    for (let i = 0; i < NS; i++) {
      const u = i / (NS - 1), s = L * (0.55 * u + 0.45 * (0.5 - 0.5 * Math.cos(Math.PI * u)));
      for (let j = 0; j <= NT; j++) { const th = j / NT * 2 * Math.PI, [x, h] = sec(s, th); pos.push(x, F.y0 + h, F.z0 + s); uv.push(j / NT, s / L); }
    }
    for (let i = 0; i < NS - 1; i++) for (let j = 0; j < NT; j++) { const a = i * (NT + 1) + j, b = a + NT + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    // tail cap (APU exhaust face)
    const c0 = pos.length / 3, sL = L; pos.push(0, F.y0 + (top(sL) + bot(sL)) / 2, F.z0 + sL); uv.push(0.5, 1);
    for (let j = 0; j < NT; j++) idx.push(c0, (NS - 1) * (NT + 1) + j, (NS - 1) * (NT + 1) + j + 1);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const nr = g.attributes.normal; // weld the seam normals at the crown
    for (let i = 0; i < NS; i++) { const a = i * (NT + 1), b = a + NT; const x = nr.getX(a) + nr.getX(b), y = nr.getY(a) + nr.getY(b), z = nr.getZ(a) + nr.getZ(b), l = Math.hypot(x, y, z) || 1; nr.setXYZ(a, x / l, y / l, z / l); nr.setXYZ(b, x / l, y / l, z / l); }
    return { g, L, top, bot, hw, sec, thH, thX, F };
  }

  // Lifting surface lofted through airfoil sections. Each section: le [x,y,z], c chord (along +z), t (t/c), n (unit thickness
  // direction), optional cam (camber/c) and f0 (start at this chord fraction: used for flaps, ailerons, rudder, elevators).
  const NACA = x => 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
  function surf(secs, NC = 22, caps = true) {
    const pos = [], uv = [], idx = [], ring = [];
    for (let i = NC; i >= 0; i--) ring.push([i / NC, -1]);
    for (let i = 1; i <= NC; i++) ring.push([i / NC, 1]);
    const R = ring.length, run = [0]; for (let j = 1; j < secs.length; j++) run.push(run[j - 1] + Math.hypot(...[0, 1, 2].map(k => k === 2 ? 0 : secs[j].le[k] - secs[j - 1].le[k]))); const RT = run[run.length - 1] || 1;
    secs.forEach((sc, j) => {
      const f0 = sc.f0 || 0, f1 = sc.f1 === undefined ? 1 : sc.f1, v = run[j] / RT;
      for (const [q, sd] of ring) {
        const x = f0 + (f1 - f0) * (0.5 - 0.5 * Math.cos(Math.PI * q)), off = (sc.cam || 0) * sc.c * 4 * x * (1 - x) + sd * sc.t * sc.c * NACA(x);
        pos.push(sc.le[0] + sc.n[0] * off, sc.le[1] + sc.n[1] * off, sc.le[2] + x * sc.c + sc.n[2] * off); uv.push(0.5 + sd * x * 0.5, v);
      }
    });
    for (let j = 0; j < secs.length - 1; j++) for (let i = 0; i < R - 1; i++) { const a = j * R + i, b = a + R; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    if (caps) for (const j of [0, secs.length - 1]) { const c = pos.length / 3; let cx = 0, cy = 0, cz = 0; for (let i = 0; i < R; i++) { cx += pos[(j * R + i) * 3]; cy += pos[(j * R + i) * 3 + 1]; cz += pos[(j * R + i) * 3 + 2]; } pos.push(cx / R, cy / R, cz / R); uv.push(0.5, j ? 1 : 0); for (let i = 0; i < R - 1; i++) idx.push(c, j * R + i, j * R + i + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  // nacelle / cowling loft from explicit rings [dz, top, bottom, halfWidth] (superellipse, flatter below with nL > 2)
  function rings(rs, nU, nL, NT = 40) {
    const pos = [], idx = [];
    rs.forEach(([z, t, b, a]) => { const yc = (t + b) / 2, hb = (t - b) / 2; for (let j = 0; j <= NT; j++) { const th = j / NT * 2 * Math.PI, c = Math.cos(th), sn = Math.sin(th), n = c >= 0 ? nU : nL; pos.push(a * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n), yc + hb * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), z); } });
    for (let i = 0; i < rs.length - 1; i++) for (let j = 0; j < NT; j++) { const a = i * (NT + 1) + j, b = a + NT + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const uv = [], z0 = rs[0][0], z1 = rs[rs.length - 1][0]; for (const q of rs) for (let j = 0; j <= NT; j++) uv.push(j / NT, (q[0] - z0) / (z1 - z0 || 1));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  const nacTex = E => { const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const g = cv.getContext('2d'); g.fillStyle = '#' + new THREE.Color(E.col).getHexString(); g.fillRect(0, 0, 1024, 512); g.fillStyle = 'rgba(10,14,20,0.35)'; for (const y of [6, 250, 500]) g.fillRect(0, y, 1024, 2.5); for (const x of [256, 512, 768]) g.fillRect(x, 0, 2, 512); g.fillStyle = 'rgba(200,60,40,0.8)'; for (const x of [230, 760]) g.fillRect(x, 440, 40, 5); g.strokeStyle = 'rgba(10,14,20,0.3)'; g.lineWidth = 2; for (const x of [150, 330, 700, 880]) g.strokeRect(x, 180, 46, 70); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(30,26,22,${0.03 + (i % 7) * 0.008})`; g.fillRect(420 + (i * 37) % 190, (i * 53) % 260, 3, 200); } const t = new THREE.CanvasTexture(cv); t.anisotropy = maxAniso; return t; };
  const lathe = (pr, seg = 28) => { const g = new THREE.LatheGeometry(pr.map(p => new THREE.Vector2(Math.max(0.001, p[1]), p[0])), seg); g.rotateX(Math.PI / 2); return g; };
  // control surface hinged on the line from its first to last section's leading edge. Euler order YZX = sweep, then dihedral,
  // then the deflection that updateVisuals writes into rotation.x (or rotation.y for the rudder, order XYZ with hinge tilt in x).
  function hingeOn(parent, secs, m, arr, rudder) {
    const p = sc => V(sc.le[0], sc.le[1], sc.le[2] + (sc.f0 || 0) * sc.c);
    let A = p(secs[0]), B = p(secs[secs.length - 1]);
    const h = new THREE.Group(); h.position.copy(A);
    if (rudder) { const d = B.clone().sub(A); h.rotation.set(Math.atan2(d.z, d.y), 0, 0); }
    else { if (B.x < A.x) [A, B] = [B, A]; h.position.copy(A); const d = B.clone().sub(A); h.rotation.order = 'YZX'; h.rotation.set(0, Math.atan2(-d.z, d.x), Math.atan2(d.y, Math.hypot(d.x, d.z))); }
    h.updateMatrix(); const g = surf(secs, 12); g.applyMatrix4(new THREE.Matrix4().copy(h.matrix).invert()); g.computeVertexNormals();
    const o = new THREE.Mesh(g, m); o.userData.z0 = 0; o.userData.d = secs.reduce((s, sc) => s + sc.c * (1 - (sc.f0 || 0)), 0) / secs.length; h.add(o); parent.add(h); arr && arr.push(h); return h;
  }

  // ---- livery painter: everything is placed in real side-view coordinates (s from nose, h above belly), then mapped onto the loft
  function paintFuse(FU, L) {
    const TW = coarse ? 1024 : 2048, TH = 4096, cv = document.createElement('canvas'), sv = document.createElement('canvas'); cv.width = TW; cv.height = TH; sv.width = 512; sv.height = 2048; const g = cv.getContext('2d'), sg = sv.getContext('2d'); sg.scale(512 / TW, 0.5); sg.fillStyle = '#8c8c8c'; sg.fillRect(0, 0, TW, TH); // sv: gloss
    const X = th => th / (2 * Math.PI) * TW, Y = s => TH * (1 - s / FU.L), M = TH / FU.L; // M: pixels per metre along the fuselage
    const side = (s, h, sd) => [X(FU.thH(s, h, sd)), Y(s)], plan = (s, x) => [X(FU.thX(s, x)), Y(s)];
    const path = (c, pts, map) => { c.beginPath(); for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; for (let t = 0; t < 1; t += 0.125) { const [px, py] = map(lerp(a[0], b[0], t), lerp(a[1], b[1], t)); k || t ? c.lineTo(px, py) : c.moveTo(px, py); } } c.closePath(); };
    const poly = (pts, map, col, w = 0) => { path(g, pts, map); if (w) { g.lineWidth = w; g.strokeStyle = col; g.stroke(); } else { g.fillStyle = col; g.fill(); } };
    const pane = (pts, map) => { // dark glass in a grey frame, with a hint of sky in the upper part
      path(g, pts, map); g.lineJoin = 'round'; g.lineWidth = (L.rim || 0.085) * M; g.strokeStyle = '#8f969e'; g.stroke(); g.fillStyle = '#0b1017'; g.fill(); g.lineWidth = 0.02 * M; g.strokeStyle = '#30363d'; g.stroke(); path(sg, pts, map); sg.fillStyle = '#505050'; sg.fill(); if (L.clear) { path(g, pts, map); g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over'; } };
    const band = (s0, s1, lo, hi, col) => { g.fillStyle = col; for (let y = Math.floor(Y(s1)); y <= Math.ceil(Y(s0)); y++) { const s = FU.L * (1 - y / TH); if (s < s0 || s > s1) continue; const l = lo(s), u = hi(s); if (u <= l) continue; const a = X(FU.thH(s, u, 1)), b = X(FU.thH(s, l, 1)); g.fillRect(a, y, b - a + 0.5, 1.6); g.fillRect(TW - b, y, b - a + 0.5, 1.6); } };
    const R = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    g.fillStyle = L.body; g.fillRect(0, 0, TW, TH); L.bands.forEach(b => band(...b));
    // skin: frames, lap joints, rivet rows, each panel a hair different, dirt low down and behind
    const fp = L.frame || 0.508; for (let s = 1; s < FU.L - 0.6; s += fp * 2) for (let j = 0; j < 14; j++) { const v = R() - 0.5; g.fillStyle = v > 0 ? `rgba(255,255,255,${v * 0.05})` : `rgba(30,36,46,${-v * 0.05})`; g.fillRect(j / 14 * TW, Y(s + fp * 2), TW / 14, fp * 2 * M); }
    g.fillStyle = 'rgba(30,36,46,0.17)'; for (let s = 1; s < FU.L - 0.6; s += fp * 2) g.fillRect(0, Y(s), TW, 1.3); g.fillStyle = 'rgba(30,36,46,0.055)'; for (let s = 1 + fp; s < FU.L - 0.6; s += fp * 2) g.fillRect(0, Y(s), TW, 1);
    for (const h of L.laps || [L.lap]) for (const sd of [1, -1]) { g.strokeStyle = 'rgba(30,36,46,0.2)'; g.lineWidth = 1.4; g.beginPath(); for (let s = 1.5; s < FU.L - 3; s += 0.5) { const [px, py] = side(s, h, sd); s === 1.5 ? g.moveTo(px, py) : g.lineTo(px, py); } g.stroke(); }
    if (!coarse) { g.fillStyle = 'rgba(30,36,46,0.13)'; for (let s = 1; s < FU.L - 0.6; s += fp * 2) for (let x = 0; x < TW; x += 9) { g.fillRect(x, Y(s) - 5, 1.5, 1.5); g.fillRect(x, Y(s) + 5, 1.5, 1.5); } }
    for (let i = 0; i < 260; i++) { const s = 2 + R() * (FU.L - 4), x = TW * (0.5 + (R() - 0.5) * 0.3), l = (0.3 + R() * 2.2) * M; const gr = g.createLinearGradient(0, Y(s), 0, Y(s) - l); gr.addColorStop(0, `rgba(48,42,36,${0.05 + R() * 0.08})`); gr.addColorStop(1, 'rgba(48,42,36,0)'); g.fillStyle = gr; g.fillRect(x, Y(s) - l, 1 + R() * 5, l); }
    if (L.radome) { g.fillStyle = 'rgba(30,36,46,0.3)'; g.fillRect(0, Y(L.radome), TW, 2); g.fillStyle = 'rgba(30,36,46,0.05)'; g.fillRect(0, Y(L.radome), TW, TH); }
    // cabin windows: frame, pane, inner shade on some
    if (L.win) for (const sd of [1, -1]) for (let s = L.win[0]; s <= L.win[1]; s += L.win[2]) {
      if (L.gaps.some(([a, b]) => s > a && s < b)) continue; const [cx, cy] = side(s, L.winH, sd), hgt = Math.abs(X(FU.thH(s, L.winH + 0.17, sd)) - X(FU.thH(s, L.winH - 0.17, sd))) / 2, wid = 0.115 * M, rr = (c, k, col) => { c.fillStyle = col; c.beginPath(); c.roundRect ? c.roundRect(cx - hgt * k, cy - wid * k, hgt * 2 * k, wid * 2 * k, Math.min(hgt, wid) * 0.9 * k) : c.rect(cx - hgt * k, cy - wid * k, hgt * 2 * k, wid * 2 * k); c.fill(); };
      rr(g, 1.34, 'rgba(120,128,138,0.55)'); rr(g, 1.14, '#e8ebee'); rr(g, 0.95, '#10161e'); rr(sg, 0.95, '#fff'); if (R() < 0.3) { g.save(); g.beginPath(); const up = sd > 0 ? cx - hgt : cx + hgt * (1 - 2 * 0) - hgt * 2 * (0.3 + R() * 0.5); g.rect(sd > 0 ? up : up, cy - wid * 0.95, hgt * 2 * 0.45, wid * 1.9); g.clip(); rr(g, 0.9, '#cfd4d9'); g.restore(); } }
    // doors: seam, sill, porthole, handle
    for (const sd of [1, -1]) for (const [s0, s1, h0, h1, col] of L.doors) { const f = (a, b) => side(a, b, sd), big = h1 - h0 > 1.4 && !col; if (big) poly([[s0 - 0.09, h0 - 0.09], [s1 + 0.09, h0 - 0.09], [s1 + 0.09, h1 + 0.09], [s0 - 0.09, h1 + 0.09]], f, L.doorBand || 'rgba(190,196,204,0.85)', 0.05 * M); poly([[s0, h0], [s1, h0], [s1, h1], [s0, h1]], f, col || 'rgba(46,54,66,0.85)', (L.line || 0.022) * M);
      if (big) { const c = (s0 + s1) / 2; poly([[c - 0.09, h1 - 0.62], [c + 0.09, h1 - 0.62], [c + 0.09, h1 - 0.36], [c - 0.09, h1 - 0.36]], f, '#10161e'); poly([[s0 + 0.12, h0 + 0.82], [s0 + 0.36, h0 + 0.82], [s0 + 0.36, h0 + 0.89], [s0 + 0.12, h0 + 0.89]], f, 'rgba(46,54,66,0.8)'); poly([[s0 + 0.05, h0 - 0.05], [s1 - 0.05, h0 - 0.05], [s1 - 0.05, h0 - 0.02], [s0 + 0.05, h0 - 0.02]], f, '#aeb4bb'); } }
    for (const w of L.w1 || []) for (const sd of [1, -1]) pane(w.map(([s, x]) => [s, x * sd]), plan);
    for (const w of L.w23 || []) for (const sd of [1, -1]) pane(w, (a, b) => side(a, b, sd));
    const text = (T, sd) => { const [cx, cy] = side(T.s, T.h, sd), px = T.size * M; g.save(); g.translate(cx, cy); g.rotate(sd > 0 ? -Math.PI / 2 : Math.PI / 2); g.scale(-1, Math.abs(X(FU.thH(T.s, T.h + 0.1, sd)) - X(FU.thH(T.s, T.h - 0.1, sd))) / (0.2 * M)); g.fillStyle = T.col; g.font = `${T.w || 800} ${px}px Archivo, "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (T.track) g.letterSpacing = T.track; g.fillText(T.text, 0, 0); g.restore(); };
    for (const T of L.texts || []) for (const sd of [1, -1]) text(T, sd);
    if (L.cone) { g.fillStyle = L.cone; g.fillRect(0, 0, TW, Y(FU.L - 0.45)); }
    const t = new THREE.CanvasTexture(cv), st = new THREE.CanvasTexture(sv); t.anisotropy = st.anisotropy = maxAniso; return { map: t, specularMap: st };
  }
  // wing skin: u runs trailing edge, under side, leading edge (0.5), top side, trailing edge; v from root to tip
  function wingTex(base, le, o = {}) {
    const W = coarse ? 512 : 1024, H = W * 2, k = W / 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), R = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    g.fillStyle = base; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(20,24,30,0.07)'; g.fillRect(0, 0, W * 0.45, H);
    const nR = o.ribs || 26; for (let i = 0; i < nR; i++) for (const [a, b] of [[0.05, 0.2], [0.2, 0.33], [0.33, 0.44], [0.56, 0.67], [0.67, 0.8], [0.8, 0.95]]) { const v = R() - 0.5; g.fillStyle = v > 0 ? `rgba(255,255,255,${v * 0.12})` : `rgba(20,24,30,${-v * 0.1})`; g.fillRect(a * W, i / nR * H, (b - a) * W, H / nR); }
    g.fillStyle = 'rgba(20,24,30,0.2)'; for (const u of [0.1, 0.2, 0.33, 0.44, 0.56, 0.67, 0.8, 0.9]) g.fillRect(u * W, 0, 1.3 * k, H); g.fillStyle = 'rgba(20,24,30,0.13)'; for (let i = 1; i < nR; i++) g.fillRect(0, i / nR * H, W, 1.1 * k);
    g.strokeStyle = 'rgba(20,24,30,0.28)'; g.lineWidth = 1.1 * k; if (!o.light) for (let i = 1; i < nR - 3; i++) { g.beginPath(); g.ellipse(0.265 * W, (i + 0.5) / nR * H, 13 * k, 0.2 * H / nR, 0, 0, 7); g.stroke(); } // tank access panels under the wing
    g.fillStyle = le; g.fillRect(W * 0.44, 0, W * 0.12, H); if (!o.light) { g.fillStyle = 'rgba(20,24,30,0.4)'; for (const v of [0.13, 0.33, 0.5, 0.67, 0.84]) g.fillRect(W * 0.44, v * H, W * 0.12, 2 * k); g.strokeStyle = 'rgba(40,46,54,0.6)'; g.lineWidth = 1.6 * k; g.strokeRect(0.6 * W, 0.04 * H, 0.14 * W, 0.3 * H); }
    for (let i = 0; i < 150; i++) { const top = R() < 0.5, u = top ? 0.6 + R() * 0.3 : 0.4 - R() * 0.3, w = (12 + R() * 60) * k; const gr = g.createLinearGradient(u * W, 0, u * W + (top ? w : -w), 0); gr.addColorStop(0, `rgba(44,38,32,${0.04 + R() * 0.09})`); gr.addColorStop(1, 'rgba(44,38,32,0)'); g.fillStyle = gr; g.fillRect(top ? u * W : u * W - w, R() * H, w, 1 + R() * 5 * k); }
    const t = new THREE.CanvasTexture(cv); t.anisotropy = maxAniso; return t;
  }
  function finTex(col, art) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 1024; const g = cv.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 512, 1024); if (art) art(g); g.fillStyle = 'rgba(0,0,0,0.13)'; for (const u of [0.12, 0.3, 0.44, 0.56, 0.7, 0.88]) g.fillRect(u * 512, 0, 1.3, 1024); for (let i = 1; i < 16; i++) g.fillRect(0, i * 64, 512, 1.2); const t = new THREE.CanvasTexture(cv); t.anisotropy = maxAniso; return t; }
  // a straight member between two points: struts, braces, hoses
  const beam = (par, a, b, rx, m, rz = rx, seg = 10) => { const A = V(...a), B = V(...b), l = A.distanceTo(B), o = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, l, seg), m); o.scale.set(rx, 1, rz); o.position.copy(A).add(B).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(V(0, 1, 0), B.sub(A).normalize()); par.add(o); return o; };
  const wheelTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'); g.translate(128, 128); const c = (r, f) => { g.fillStyle = f; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }; c(128, '#9ea4ab'); c(116, '#d3d7dc'); c(104, '#aab0b7'); for (let i = 0; i < 9; i++) { g.save(); g.rotate(i / 9 * 6.283); g.fillStyle = '#1b1e22'; g.beginPath(); g.ellipse(0, -76, 15, 20, 0, 0, 7); g.fill(); g.restore(); } c(44, '#c5cad0'); c(34, '#6d737a'); for (let i = 0; i < 8; i++) { g.save(); g.rotate(i / 8 * 6.283); g.translate(0, -26); g.fillStyle = '#e6e9ec'; g.fillRect(-3, -3, 6, 6); g.restore(); } c(12, '#2c3036'); return new THREE.CanvasTexture(cv); })();
  // tyre with rounded shoulders and grooves, rim with lightening holes. Axle along x.
  const wheel = (r, w) => { const o = new THREE.Group(), h = w / 2, tg = new THREE.LatheGeometry([[0.56, -h * 0.72], [0.66, -h * 0.98], [0.82, -h], [0.94, -h * 0.82], [1, -h * 0.52], [1, -h * 0.3], [0.975, -h * 0.27], [0.975, -h * 0.2], [1, -h * 0.17], [1, h * 0.17], [0.975, h * 0.2], [0.975, h * 0.27], [1, h * 0.3], [1, h * 0.52], [0.94, h * 0.82], [0.82, h], [0.66, h * 0.98], [0.56, h * 0.72]].map(p => new THREE.Vector2(p[0] * r, p[1])), 32); tg.rotateZ(Math.PI / 2); add(o, tg, rubber); const rim = paint(0xffffff, { map: wheelTex, reflectivity: 0.35 }); for (const s of [-1, 1]) { const d = add(o, new THREE.CircleGeometry(r * 0.6, 28), rim, s * h * 0.66, 0, 0); d.rotation.y = s * Math.PI / 2; } return o; };
  function emblem(draw, w, h) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * h / w); const g = cv.getContext('2d'); draw(g, cv.width, cv.height); const t = new THREE.CanvasTexture(cv); return note(new THREE.MeshPhongMaterial({ map: t, transparent: true, side: DS, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, emissive: em, shininess: 60, specular: 0x2c2c2c })); }

  function buildAirliner(sp) {
    const grp = new THREE.Group(), pp = { flaps: [], ail: [], spl: [], elev: [], fans: [], gear: [], rev: [], slats: [] };
    const FU = fuselage(sp.fus), z0 = sp.fus.z0, y0 = sp.fus.y0;
    const ft = paintFuse(FU, sp.livery);
    pp.body = new THREE.Mesh(FU.g, paint(0xffffff, Object.assign({ shininess: 90, specular: 0x4a4a4a, reflectivity: 0.42 }, ft))); grp.add(pp.body);
    const skin = new THREE.Group(); grp.add(skin); pp.body = [pp.body, skin]; // what the pilot cannot see from the seat
    const wt = wingTex(sp.wingCol, '#dfe2e6'), wingM = flexify(paint(0xffffff, { map: wt, shininess: 40 })), slatM = flexify(paint(0xdde1e5, { shininess: 90, specular: 0x666666, reflectivity: 0.5 })), flapM = flexify(paint(0xffffff, { map: finTex('#b9bec5'), shininess: 40 })), splM = flexify(paint(0xc3c8ce, { shininess: 40 }));
    const wick = flexify(paint(0x1b1d20)), W = sp.wing, tanD = Math.tan(W.dih * D2R);
    const LE = pl(W.X, W.le), TE = pl(W.X, W.te), TC = pl(W.X, W.tc), wy = x => W.y + x * tanD;
    const wsec = (x, f, cut = 0) => ({ le: [x, wy(x), LE(x)], c: TE(x) - LE(x), t: TC(x), n: [0, 1, 0], cam: 0.012, f0: f, f1: 1 - cut });
    const hsec = (x, f, sd) => ({ le: [x * sd, wy(x), LE(x)], c: TE(x) - LE(x), t: TC(x), n: [0, 1, 0], cam: 0.012, f0: f });
    for (const sd of [-1, 1]) {
      // wing with a notch for the aileron, blended winglet / sharklet
      const [a0, a1] = W.ail, ac = W.ailF;
      const secs = W.stations.map(x => wsec(x, 0, x > a0 && x < a1 ? ac : 0)).concat([wsec(a0, 0), wsec(a0 + 0.01, 0, ac), wsec(a1 - 0.01, 0, ac), wsec(a1, 0)]);
      secs.sort((p, q) => p.le[0] - q.le[0]);
      const tip = secs[secs.length - 1], wl = sp.winglet;
      for (let k = 1; k <= 7; k++) { // blend arc
        const ph = (k / 7) * (90 - wl.cant) * D2R;
        secs.push({ le: [tip.le[0] + wl.r * Math.sin(ph), tip.le[1] + wl.r * (1 - Math.cos(ph)), tip.le[2] + wl.dz0 * k / 7], c: lerp(tip.c, wl.c0, k / 7), t: lerp(tip.t, 0.085, k / 7), n: [-Math.sin(ph), Math.cos(ph), 0] });
      }
      const ph = (90 - wl.cant) * D2R, base = secs[secs.length - 1];
      for (let k = 1; k <= 5; k++) { const q = k / 5, e = q * wl.h;
        secs.push({ le: [base.le[0] + Math.cos(ph) * e, base.le[1] + Math.sin(ph) * e, base.le[2] + wl.sweep * Math.pow(q, 0.9)], c: lerp(wl.c0, wl.c1, q), t: 0.08, n: [-Math.sin(ph), Math.cos(ph), 0] }); }
      secs.forEach(s => s.le[0] *= sd); secs.forEach(s => { if (sd < 0) s.n = [-s.n[0], s.n[1], s.n[2]]; });
      const wm = new THREE.Mesh(surf(secs, 24), wingM); grp.add(wm);
      // flaps (Fowler: slide aft and down), aileron, spoilers
      for (const [x0, x1, f] of W.flaps) { const fs = [hsec(x0, f, sd), hsec(x1, f, sd)]; fs.forEach(q => q.t *= 0.88); hingeOn(grp, fs, flapM, pp.flaps); }
      const aS = [hsec(a0 + 0.04, 1 - ac, sd), hsec(a1 - 0.04, 1 - ac, sd)]; aS.forEach(s => s.cam = 0.012);
      const ah = hingeOn(grp, aS, flapM, null); pp.ail[sd < 0 ? 0 : 1] = ah;
      for (const [x0, x1] of W.spoilers) {
        const mk = x => { const c = TE(x) - LE(x), f = W.splF; return { le: [x * sd, wy(x) + TC(x) * c * NACA(f) + 0.012 * c + 0.02, LE(x) + c * f], c: c * 0.15, t: 0.04, n: [0, 1, 0] }; };
        hingeOn(grp, [mk(x0), mk(x1)], splM, pp.spl);
      }
      // slats: ride forward and down on their tracks as the flaps run
      for (const [x0, x1] of W.slats) { const q = x => { const s = hsec(x, 0, sd); s.f1 = 0.15; s.t *= 1.07; s.le[1] += 0.01; s.le[2] -= 0.025; return s; }, o = new THREE.Mesh(surf([q(x0), q((x0 + x1) / 2), q(x1)], 9), slatM); grp.add(o); pp.slats.push(o); }
      for (let i = 0; i < 6; i++) { const x = lerp(W.X[2] + 4, W.X[W.X.length - 1] - 0.4, i / 5), w = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.32), wick); w.position.set(x * sd, wy(x), TE(x) + 0.14); grp.add(w); } // static wicks
      // flap track fairings ("canoes")
      for (const x of W.canoes) { const c = TE(x) - LE(x), len = c * 0.95; const cn = new THREE.Mesh(lathe([[0, 0.02], [0.25, 0.14], [0.55, 0.2], [0.85, 0.15], [1, 0.03]].map(p => [p[0] * len, p[1] * (0.7 + c * 0.08)]), 14), flapM); cn.scale.set(0.75, 1.1, 1); cn.position.set(x * sd, wy(x) - TC(x) * c * 0.25, LE(x) + c * 0.55); grp.add(cn); }
      // engine
      const E = sp.eng, ex = E.x * sd;
      const lip = new THREE.Mesh(rings(E.rings.slice(0, E.lipN + 1), 2, E.nL), chrome); lip.position.set(ex, E.y, E.z); grp.add(lip);
      // fan cowl + translating thrust-reverser sleeve (slides aft ~0.6 m to uncover the cascades)
      const si = E.rings.findIndex(r => r[0] > 1.4 && r[0] < 1.8), cm = paint(0xffffff, { map: nacTex(E), shininess: 90, specular: 0x4a4a4a, reflectivity: 0.42 });
      const cowl = new THREE.Mesh(rings(E.rings.slice(E.lipN, si + 1), 2, E.nL), cm); cowl.position.set(ex, E.y, E.z); grp.add(cowl);
      const sleeve = new THREE.Mesh(rings(E.rings.slice(si), 2, E.nL), cm); sleeve.position.set(ex, E.y, E.z); sleeve.userData.z0 = E.z; grp.add(sleeve); pp.rev.push(sleeve);
      const rr = E.rings[si], casc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.62, 40, 1, true).rotateX(Math.PI / 2), paint(0x23262b, { shininess: 10 }));
      casc.scale.set(rr[3] * 0.97, (rr[1] - rr[2]) / 2 * 0.97, 1); casc.position.set(ex, E.y + (rr[1] + rr[2]) / 2, E.z + rr[0] + 0.31); grp.add(casc);
      const core = new THREE.Mesh(lathe(E.core), paint(0x8b9098, { shininess: 30 })); core.position.set(ex, E.y + E.coreY, E.z); grp.add(core);
      const plug = new THREE.Mesh(lathe(E.plug), paint(0x3a3d43, { shininess: 20 })); plug.position.set(ex, E.y + E.coreY, E.z); grp.add(plug);
      const fan = new THREE.Group(); fan.position.set(ex, E.y + E.fanY, E.z + E.fanZ); grp.add(fan);
      add(fan, new THREE.CircleGeometry(E.fanR, 32), dark, 0, 0, 0.16).rotation.y = Math.PI;
      const bladeM = paint(0x4d525a, { shininess: 110, specular: 0x8a8a8a, reflectivity: 0.5 }); { // 36 twisted blades in one mesh
        const pos = [], ix = [], nb = 36, nr = 6; for (let b = 0; b < nb; b++) for (let i = 0; i <= nr; i++) { const t = i / nr, rr = E.fanR * (0.28 + 0.66 * t), tw = lerp(0.5, 1.12, t), ch = lerp(0.1, 0.2, t) * E.fanR / 0.8, a = b / nb * 6.2832 + t * t * 0.12; for (const e of [-1, 0, 1]) { const da = e * ch * 0.5 * Math.sin(tw) / rr, bow = e ? 0 : 0.012; pos.push(Math.sin(a + da) * rr, Math.cos(a + da) * rr, e * ch * 0.5 * Math.cos(tw) + bow - 0.03); } }
        for (let b = 0; b < nb; b++) for (let i = 0; i < nr; i++) for (const e of [0, 1]) { const a = (b * (nr + 1) + i) * 3 + e; ix.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); } const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(ix); bg.computeVertexNormals(); fan.add(new THREE.Mesh(bg, bladeM)); }
      const spT = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#24272c'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#f4f4f2'; g.lineWidth = 7; g.beginPath(); for (let i = 0; i <= 30; i++) { const t = i / 30; i ? g.lineTo(t * 80, 128 - 18 - t * 70) : g.moveTo(0, 110); } g.stroke(); return new THREE.CanvasTexture(cv); })();
      const spin = add(fan, lathe([[-E.fanR * 0.5, 0.005], [-E.fanR * 0.42, E.fanR * 0.09], [-E.fanR * 0.25, E.fanR * 0.19], [-0.02, E.fanR * 0.3], [0.05, E.fanR * 0.31]], 24), paint(0xffffff, { map: spT, shininess: 90 })); void spin;
      add(fan, new THREE.CylinderGeometry(E.fanR * 0.96, E.fanR * 0.96, 0.3, 40, 1, true).rotateX(Math.PI / 2), paint(0x6d737b, { shininess: 30 }), 0, 0, -0.12); // acoustic liner
      pp.fans.push(fan);
      if (E.chine) { const ch = add(grp, new THREE.BoxGeometry(0.02, 0.24, 0.9), paint(E.col), ex - sd * 0.62, E.y + 0.66, E.z + 0.95); ch.rotation.z = sd * 0.75; }
      const pyl = new THREE.Mesh(ext(E.pylon, 0.36), wingM); pyl.rotation.y = -Math.PI / 2; pyl.position.x = ex + 0.18; grp.add(pyl);
    }
    // horizontal tail
    const whiteP = paint(0xf1f3f5), HT = sp.htail, hTailY = x => HT.y + x * Math.tan(HT.dih * D2R), hTailTE = x => pl(HT.X, HT.te)(x);
    const hLE = pl(HT.X, HT.le), hTE = pl(HT.X, HT.te), htan = Math.tan(HT.dih * D2R);
    const tsec = (x, f, cut = 0, sd = 1) => ({ le: [x * sd, HT.y + x * htan, hLE(x)], c: hTE(x) - hLE(x), t: 0.095, n: [0, 1, 0], f0: f, f1: 1 - cut });
    for (const sd of [-1, 1]) {
      const [e0, e1] = HT.elev, ef = HT.elevF;
      const xs = [HT.X[0], e0, e0 + 0.01, e1 - 0.01, e1, HT.X[HT.X.length - 1]];
      const secs = xs.map((x, i) => tsec(x, 0, i === 2 || i === 3 ? ef : 0, sd));
      grp.add(new THREE.Mesh(surf(secs, 18), wingM));
      const es = [tsec(e0 + 0.03, 1 - ef, 0, sd), tsec(e1 - 0.03, 1 - ef, 0, sd)]; 
      hingeOn(grp, es, wingM, pp.elev);
    }
    // vertical fin (dorsal fillet blended in) + rudder
    const VT = sp.vtail, vLE = mono(VT.H, VT.le), vTE = pl(VT.H, VT.te), vT = pl(VT.H, VT.tc), rz = pl(VT.rud.h, VT.rud.z);
    const tailM = paint(0xffffff, { map: finTex('#' + new THREE.Color(sp.tailCol).getHexString(), sp.finPaint), shininess: 90, specular: 0x4a4a4a, reflectivity: 0.42 });
    const [r0, r1] = VT.rud.h;
    const fsec = h => { const c = vTE(h) - vLE(h), cut = h > r0 + 0.005 && h < r1 - 0.005; return { le: [0, VT.y + h, vLE(h)], c, t: vT(h), n: [1, 0, 0], f1: cut ? (rz(h) - vLE(h)) / c : 1 }; };
    const fh = [r0, r0 + 0.01, r1 - 0.01, r1];
    for (let k = 0; k <= 26; k++) { const h = VT.H[0] + (VT.H[VT.H.length - 1] - VT.H[0]) * Math.pow(k / 26, 1.15); if (Math.abs(h - r0) > 0.05 && Math.abs(h - r1) > 0.05) fh.push(h); }
    fh.sort((a, b) => a - b); const fsecs = fh.map(fsec);
    grp.add(new THREE.Mesh(surf(fsecs, 22), tailM));
    const rs = [r0 + 0.04, (r0 + r1) / 2, r1 - 0.04].map(h => { const c = vTE(h) - vLE(h); return { le: [0, VT.y + h, vLE(h)], c, t: vT(h), n: [1, 0, 0], f0: (rz(h) - vLE(h)) / c }; });
    pp.rud = hingeOn(grp, rs, tailM, null, true);
    if (sp.finArt) for (const sd of [-1, 1]) { // decal wrapped onto the fin's airfoil
      const a = sp.finArt, pg = new THREE.PlaneGeometry(a.w, a.h, 20, 6), pa = pg.attributes.position, zc = vLE(a.h0) + (vTE(a.h0) - vLE(a.h0)) * a.f;
      for (let i = 0; i < pa.count; i++) { const u = pa.getX(i), v = pa.getY(i), hh = a.h0 + v, c = vTE(hh) - vLE(hh), z = zc - u * sd, fr = clamp((z - vLE(hh)) / c, 0, 1); pa.setXYZ(i, sd * (vT(hh) * c * NACA(fr) + 0.012), VT.y + hh, z); }
      pg.computeVertexNormals(); grp.add(new THREE.Mesh(pg, a.mat)); }
    // belly fairing + wheel wells (the 737 flies with its main wheels showing)
    const bf = add(skin, new THREE.SphereGeometry(1, 28, 16), paint(sp.fairCol), 0, sp.fair[1], sp.fair[2]); bf.scale.set(sp.fair[0], sp.fair[3], sp.fair[4]);
    // antennas and lights
    for (const [s, up] of sp.antennas) { const h = up ? FU.top(s) : FU.bot(s); const a = add(skin, ext([[0, 0], [0.3, 0], [0.44, 0.3], [0.33, 0.3]], 0.03), whiteP, -0.015, y0 + h, z0 + s); a.rotation.y = -Math.PI / 2; if (!up) a.scale.y = -1; }
    { const sd = sp.sat; const d = add(skin, new THREE.SphereGeometry(1, 20, 10), whiteP, 0, y0 + FU.top(sd) - 0.04, z0 + sd); d.scale.set(0.42, 0.26, 1.5); // satellite dome
      for (const s of [-1, 1]) for (const [ss, h] of sp.pitot || [[2.3, 1.35], [2.5, 1.75]]) { const [x, y] = FU.sec(ss, FU.thH(ss, h, 1)); beam(skin, [s * x, y0 + y, z0 + ss], [s * (x + 0.13), y0 + y - 0.02, z0 + ss - 0.02], 0.014, metal, 0.03); beam(skin, [s * (x + 0.13), y0 + y - 0.02, z0 + ss + 0.02], [s * (x + 0.13), y0 + y - 0.02, z0 + ss - 0.2], 0.013, metal); } // pitot probes
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const x = lerp(sp.htail.X[1] + 2, sp.htail.X[2] - 0.2, i / 2); add(grp, new THREE.BoxGeometry(0.012, 0.012, 0.26), dark, s * x, hTailY(x), hTailTE(x) + 0.1); }
      add(grp, new THREE.CylinderGeometry(0.13, 0.15, 0.25, 14).rotateX(Math.PI / 2), paint(0x3a3d42, { shininess: 20 }), 0, y0 + (FU.top(FU.L) + FU.bot(FU.L)) / 2, z0 + FU.L + 0.05); }
    // landing gear (sizes from the flight model's contact points)
    const doorM = paint(sp.livery.belly || 0xd4d8de);
    sp.gear.forEach(gd => {
      const gg = new THREE.Group(); const top = gd.nose ? sp.gearTopN : sp.gearTopM; gg.position.set(gd.o.x, top, gd.o.z); (gd.nose ? skin : grp).add(gg); const gk = sp.gearK || 1, wx = (gd.nose ? 0.2 : 0.42) * gk;
      const r = gd.nose ? sp.wheelN : sp.wheelM, len = top - gd.o.y - r;
      add(gg, new THREE.CylinderGeometry((gd.nose ? 0.11 : 0.16) * gk, (gd.nose ? 0.11 : 0.16) * gk, len * 0.62, 12), chrome, 0, -len * 0.31, 0);
      const sl = new THREE.Group(); gg.add(sl); const wheels = []; // piston, axle and wheels slide up as the oleo compresses
      add(sl, new THREE.CylinderGeometry((gd.nose ? 0.08 : 0.12) * gk, (gd.nose ? 0.08 : 0.12) * gk, len * 0.5, 12), paint(0xe9ecef, { shininess: 120, specular: 0x999999 }), 0, -len * 0.72, 0);
      const out = gd.o.x > 0 ? 1 : -1, alu = paint(0xb9bfc6, { shininess: 70, reflectivity: 0.4 }), hose = paint(0x17191c);
      if (gd.nose) { beam(gg, [0, -len * 0.42, 0], [0, -0.12, 0.95], 0.055, alu); beam(gg, [0.14, -len * 0.42, 0], [0.24, -0.1, 0.1], 0.03, alu); beam(gg, [-0.14, -len * 0.42, 0], [-0.24, -0.1, 0.1], 0.03, alu); add(gg, new THREE.CylinderGeometry(0.15, 0.15, 0.2, 14), alu, 0, -len * 0.55, 0); for (const s of [-1, 1]) { add(gg, new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8).rotateZ(Math.PI / 2), alu, s * 0.17, -len * 0.5, -0.02); const d = add(gg, new THREE.BoxGeometry(0.03, 0.55, 1.5), doorM, s * 0.42, -0.2, sp.noseFwd ? -0.5 : 0.5); d.rotation.z = s * 0.12; } }
      else { beam(gg, [0, -len * 0.4, 0], [-out * 1.35, -0.05, 0.05], 0.075, alu); beam(gg, [0, -len * 0.5, 0.05], [-out * 0.3, -0.1, 0.75], 0.045, alu); beam(gg, [0, -len * 0.2, -0.04], [-out * 0.7, -0.3, -0.12], 0.05, metal); add(gg, new THREE.CylinderGeometry(0.2, 0.2, 0.16, 16), alu, 0, -len * 0.6, 0); }
      for (const [y0b, y1b, z] of [[-0.05, -len * 0.58, -0.14]]) { beam(gg, [0.06, y0b, z], [0.05, y1b, z], 0.014, hose); beam(gg, [-0.05, y0b, z], [-0.06, y1b, z], 0.014, hose); }
      { const zs = gd.nose ? -0.2 : 0.24, ym = -len * 0.74; for (const s of [-0.05, 0.05]) { beam(gg, [s, -len * 0.58, zs * 0.5], [s, ym, zs], 0.02, alu, 0.035); beam(sl, [s, ym, zs], [s, -len * 0.93, zs * 0.4], 0.02, alu, 0.035); } } // torque links
      const bg = new THREE.Group(), axles = !gd.nose && sp.bogie ? [-sp.bogie, sp.bogie] : [0]; bg.position.y = -len; sl.add(bg); // axles: one, or two on a bogie beam
      if (axles.length > 1) { add(bg, new THREE.CylinderGeometry(0.15, 0.15, sp.bogie * 2 + 0.3, 14).rotateX(Math.PI / 2), alu); add(bg, new THREE.SphereGeometry(0.25, 14, 10), alu); for (const s of [-1, 1]) beam(bg, [s * 0.12, 0.2, -sp.bogie], [s * 0.12, 0.2, sp.bogie], 0.025, hose); }
      for (const z of axles) beam(bg, [-wx - 0.1, 0, z], [wx + 0.1, 0, z], 0.07 * gk, metal);
      for (const z of axles) for (const dx of [-wx, wx]) { const wg = new THREE.Group(); wg.position.set(dx, 0, z); bg.add(wg); wg.add(wheel(r, (gd.nose ? 0.22 : 0.38) * (gk > 1 ? 1.3 : 1))); if (!gd.nose) add(bg, new THREE.CylinderGeometry(r * 0.42, r * 0.42, 0.2 * gk, 20).rotateZ(Math.PI / 2), paint(0x3a3c40, { shininess: 15 }), dx * 0.52, 0, z); wheels.push(wg); }
      if (!gd.nose && sp.mainDoors) add(gg, new THREE.BoxGeometry(0.05, len * 0.78, 1.15), doorM, out * 0.72 * gk, -len * 0.42, 0);
      if (gd.nose) add(gg, new THREE.SphereGeometry(0.07, 8, 6), paint(0xffffff, { emissive: 0x555555 }), 0, -len * 0.3, -0.25); // taxi light
      gg.userData = { nose: gd.nose, x: gd.o.x, fwd: sp.noseFwd, slide: sl, bogie: axles.length > 1 ? bg : null, wheels, r, stroke: gd.stroke }; pp.gear.push(gg);
    });
    // nav, strobe, beacon and landing lights
    const tipX = W.X[W.X.length - 1], tY = wy(tipX) + 0.03, tLE = LE(tipX) - 0.04, tTE = TE(tipX) + 0.03;
    glowPt(grp, 0xff2a1a, -tipX - 0.1, tY, tLE, 0.32, 1); glowPt(grp, 0x2aff55, tipX + 0.1, tY, tLE, 0.32, 1); // red left, green right
    glowPt(grp, 0xffffff, -tipX - 0.06, tY, tTE, 0.22, 1); glowPt(grp, 0xffffff, tipX + 0.06, tY, tTE, 0.22, 1); // aft position lights
    pp.strobe = [glowPt(grp, 0xffffff, -tipX - 0.08, tY + 0.02, tTE - 0.15, 0.9, 1), glowPt(grp, 0xffffff, tipX + 0.08, tY + 0.02, tTE - 0.15, 0.9, 1), glowPt(grp, 0xffffff, 0, y0 + FU.top(FU.L - 0.1) - 0.3, z0 + FU.L + 0.08, 0.7)];
    pp.beacon = glowPt(grp, 0xff2a1a, 0, y0 + FU.top(sp.beaconS) + 0.1, z0 + sp.beaconS, 0.45);
    glowPt(grp, 0xff2a1a, 0, y0 + FU.bot(sp.beaconS + 5) - 0.08, z0 + sp.beaconS + 5, 0.4);
    pp.landing = glowPt(grp, 0xfff6dd, 1.6, wy(1.6) - 0.3, LE(1.6) + 0.2, 0.5);
    return { grp, parts: pp };
  }

  // ---- Boeing 737-800 class. Proportions traced from Boeing's 737NG Airport Planning document (D6-58325-7, sec. 2.2.5/2.3.2):
  // 39.47 m long, 34.32 m span (35.79 m with blended winglets), 3.76 m wide x ~4.0 m tall fuselage, 15.60 m wheelbase,
  // 5.72 m track, nose gear 4.09 m behind the nose, engines 4.83 m off centreline with the inlet 13.36 m behind the nose.
  // Model frame: nose at z = -18.65 (mains at z = +1.0), belly datum y = -2.0.
  MODELS.b738 = buildAirliner({
    fus: { z0: -18.65, y0: -2.0, nU: s => 2.05 + 0.75 * Math.max(0, 1 - Math.pow((s - 2.1) / 1.5, 2)), /* squarer across the windshield */ nL: 2.35, st: [
      [0, 1.55, 1.55, 0], [0.1, 1.86, 1.2, 0.3], [0.35, 2.06, 0.95, 0.5], [0.9, 2.29, 0.63, 0.7], [1.4, 2.5, 0.39, 0.94], [1.6, 2.62, 0.33, 1.01],
      [2.3, 3.13, 0.18, 1.22], [2.6, 3.27, 0.12, 1.31], [3.6, 3.57, 0.01, 1.58], [4.8, 3.82, 0, 1.8], [6.1, 3.96, 0, 1.88], [8.3, 4.0, 0, 1.88],
      [24.8, 4.0, 0, 1.88], [27.5, 4.0, 0.29, 1.86], [28.7, 4.0, 0.47, 1.84], [30.1, 4.0, 0.74, 1.74], [31.3, 4.0, 1.0, 1.64], [32.8, 3.99, 1.35, 1.42],
      [33.7, 3.98, 1.58, 1.28], [35.4, 3.97, 2.07, 0.86], [35.8, 3.96, 2.17, 0.74], [37.2, 3.94, 2.5, 0.3], [38.05, 3.9, 2.72, 0.12]] },
    livery: { body: '#f4f5f7', cone: '#2a2f38', laps: [0.75, 1.55, 3.35], radome: 1.35, belly: 0x14294b, doorBand: 'rgba(205,210,216,0.9)', winH: 2.38, win: [6.0, 31.0, 0.508], gaps: [[15.9, 18.6], [26.9, 27.2]],
      bands: [
        [0, 38.1, s => -1, s => (s < 5 ? 0.55 + s * 0.12 : s < 24 ? 1.15 + (s - 5) * 0.004 : 1.23 + Math.pow((s - 24) / 14, 1.8) * 2.9), '#14294b'],
        [2, 38.1, s => (s < 5 ? 0.55 + s * 0.12 : s < 24 ? 1.15 + (s - 5) * 0.004 : 1.23 + Math.pow((s - 24) / 14, 1.8) * 2.9), s => 0.09 + (s < 5 ? 0.55 + s * 0.12 : s < 24 ? 1.15 + (s - 5) * 0.004 : 1.23 + Math.pow((s - 24) / 14, 1.8) * 2.9), '#e2552f'],
        [33.0, 38.1, s => 3.2 - (s - 33) * 0.05, s => 9, '#14294b']],
      doors: [[4.3, 5.15, 1.42, 3.27], [31.55, 32.4, 1.38, 3.25], [16.55, 17.05, 2.05, 3.05], [17.6, 18.1, 2.05, 3.05], [8.0, 9.2, 0.16, 0.97, 'rgba(255,255,255,0.35)'], [27.5, 28.7, 0.62, 1.5, 'rgba(255,255,255,0.35)']],
      rim: 0.07, w1: [[[1.52, 0.045], [1.83, 0.96], [2.37, 0.88], [2.2, 0.045]]],
      w23: [[[1.93, 2.38], [2.72, 2.42], [2.72, 3.0], [2.45, 2.98]], [[2.84, 2.44], [3.08, 2.52], [3.42, 2.8], [3.4, 2.94], [2.84, 3.01]]],
      texts: [{ text: 'Northwind', s: 10.6, h: 3.13, size: 0.86, col: '#14294b' }, { text: 'NW-738', s: 29.4, h: 3.05, size: 0.36, col: '#14294b', w: 700 }] },
    wingCol: '#c4c9cf', tailCol: 0x14294b, fairCol: 0xc9ced4,
    wing: { X: [0.9, 1.96, 5.62, 17.16], le: [-4.44, -3.7, -1.16, 4.82], te: [2.69, 2.69, 2.69, 6.34], tc: [0.14, 0.135, 0.115, 0.095], y: -1.32, dih: 6,
      stations: [0.9, 1.96, 3.8, 5.62, 8.5, 11.0, 14.0, 16.4, 17.16], ail: [11.75, 15.85], ailF: 0.25,
      flaps: [[2.0, 5.55, 0.7], [5.75, 11.55, 0.72]], spoilers: [[2.3, 3.8], [3.9, 5.4], [6.1, 7.4], [7.5, 8.8], [8.9, 10.1], [10.2, 11.4]], splF: 0.56, slats: [[2.1, 4.0], [5.75, 8.5], [8.55, 11.3], [11.35, 14.1], [14.15, 16.7]],
      canoes: [6.9, 9.3, 11.5] },
    winglet: { r: 0.45, cant: 12, h: 2.2, c0: 1.35, c1: 0.55, dz0: 0.35, sweep: 1.55 },
    eng: { x: 4.83, y: -1.65, z: -5.08, nL: 3.0, lipN: 3, col: 0x14294b, chine: true, fanR: 0.8, fanZ: 0.36, fanY: -0.02, coreY: -0.05,
      rings: [[0.36, 0.7, -0.62, 0.8], [0.06, 0.78, -0.69, 0.88], [0, 0.83, -0.74, 0.93], [0.05, 0.87, -0.79, 0.99], [0.25, 0.89, -0.84, 1.05], [0.9, 0.9, -0.86, 1.06], [1.7, 0.88, -0.85, 1.04], [2.5, 0.8, -0.76, 0.94], [3.1, 0.66, -0.62, 0.78], [3.16, 0.62, -0.59, 0.74]],
      core: [[2.6, 0.62], [3.1, 0.58], [3.75, 0.45], [3.8, 0.42]], plug: [[3.6, 0.36], [3.9, 0.34], [4.3, 0.2], [4.55, 0.04]],
      pylon: [[-3.95, -0.8], [-1.6, -0.8], [1.0, -1.04], [1.55, -0.95], [0, -0.6], [-3.3, -0.6]] },
    htail: { X: [0.4, 1.3, 7.17], le: [14.44, 15.05, 19.05], te: [18.32, 18.65, 20.82], y: 1.3, dih: 7, elev: [1.4, 6.95], elevF: 0.3 },
    vtail: { y: 2.0, H: [-0.3, 0, 0.45, 0.95, 1.54, 3.0, 6.9, 7.45, 7.73], le: [9.9, 10.25, 11.9, 13.25, 14.25, 15.35, 18.3, 18.85, 19.45], te: [18.35, 18.42, 18.5, 18.6, 18.73, 18.97, 19.8, 19.9, 19.95], tc: [0.045, 0.05, 0.065, 0.08, 0.1, 0.11, 0.1, 0.1, 0.1],
      rud: { h: [0.3, 7.2], z: [16.85, 19.25] } },
    finArt: { w: 2.6, h: 2.6, h0: 3.9, f: 0.42, mat: emblem((g, w, h) => { // compass star: an original mark for the fictional airline
      g.translate(w / 2, h / 2); g.fillStyle = '#ffffff'; g.beginPath(); for (let k = 0; k < 8; k++) { const r = k % 2 ? w * 0.13 : w * 0.46, a = k * Math.PI / 4 - Math.PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill();
      g.fillStyle = '#e2552f'; g.beginPath(); g.moveTo(0, -w * 0.46); g.lineTo(w * 0.13 * 0.707, -w * 0.13 * 0.707); g.lineTo(0, 0); g.closePath(); g.fill(); }, 2.6, 2.6) },
    fair: [2.05, -1.62, -0.4, 0.55, 6.3], antennas: [[9, true], [14, true], [7, false], [22, false]], beaconS: 15, sat: 19,
    gear: PLANES.b738.gear, gearTopN: -1.75, gearTopM: -1.0, wheelN: 0.34, wheelM: 0.565, mainDoors: false, noseFwd: true
  });

  // ---- Airbus A320-200 class (Airbus A320 Aircraft Characteristics): 37.57 m long, 3.95 m wide x 4.14 m tall fuselage,
  // 34.10 m span (35.80 m with sharklets), 12.64 m wheelbase, 7.59 m track, nose gear ~5.07 m behind the nose. Nose at z = -16.7.
  const butterPat = emblem((g, w, h) => { // a pat of butter: rounded block with a highlight
      g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect ? g.roundRect(w * 0.12, h * 0.3, w * 0.76, h * 0.42, w * 0.1) : g.rect(w * 0.12, h * 0.3, w * 0.76, h * 0.42); g.fill();
      g.fillStyle = '#ffc21a'; g.beginPath(); g.roundRect ? g.roundRect(w * 0.2, h * 0.38, w * 0.6, h * 0.26, w * 0.06) : g.rect(w * 0.2, h * 0.38, w * 0.6, h * 0.26); g.fill(); }, 2.2, 2.2);
  MODELS.a320 = buildAirliner({
    fus: { z0: -16.7, y0: -2.07, nU: 2.0, nL: 2.15, st: [
      [0, 1.75, 1.75, 0], [0.12, 2.15, 1.3, 0.4], [0.45, 2.46, 0.92, 0.68], [1.0, 2.82, 0.56, 1.0], [1.7, 3.17, 0.3, 1.29], [2.4, 3.49, 0.14, 1.53],
      [3.3, 3.79, 0.04, 1.74], [4.6, 4.03, 0, 1.91], [6.0, 4.12, 0, 1.97], [7.5, 4.14, 0, 1.975], [26.0, 4.14, 0, 1.975], [28.0, 4.14, 0.22, 1.95],
      [30.0, 4.13, 0.62, 1.82], [32.0, 4.1, 1.12, 1.56], [34.0, 4.02, 1.68, 1.16], [36.0, 3.86, 2.25, 0.66], [37.45, 3.62, 2.7, 0.22]] },
    livery: { body: '#f5f6f8', body2: 0xf5f6f8, cone: '#9aa0a8', laps: [0.8, 1.6, 3.4], radome: 1.2, belly: 0xd4d8de, doorBand: 'rgba(255,194,26,0.95)', winH: 2.45, win: [5.6, 30.0, 0.533], gaps: [[14.2, 16.1]],
      bands: [
        [0, 37.5, s => -1, s => 0.95, '#d4d8de'],
        [9, 37.5, s => (s < 22 ? 0.55 + (s - 9) * 0.02 : 0.81 + Math.pow((s - 22) / 15.5, 1.6) * 3.4), s => (s < 22 ? 0.92 + (s - 9) * 0.035 : 1.375 + Math.pow((s - 22) / 15.5, 1.5) * 2.9), '#ffc21a'],
        [32.5, 37.5, s => 3.4, s => 9, '#ffc21a']],
      doors: [[3.6, 4.45, 1.45, 3.3], [32.3, 33.15, 1.45, 3.3], [14.55, 15.05, 2.15, 3.1], [15.45, 15.95, 2.15, 3.1], [7.6, 9.4, 0.15, 1.25, 'rgba(120,126,136,0.5)'], [24.8, 26.6, 0.2, 1.3, 'rgba(120,126,136,0.5)']],
      rim: 0.07, w1: [[[1.25, 0.045], [1.52, 0.93], [2.1, 0.86], [1.94, 0.045]]],
      w23: [[[1.66, 2.53], [2.3, 2.54], [2.3, 3.12], [2.2, 3.1]], [[2.42, 2.54], [2.98, 2.57], [2.98, 2.95], [2.8, 3.14], [2.42, 3.13]]],
      texts: [{ text: 'Butter Air', s: 9.6, h: 3.22, size: 0.98, col: '#23262c' }, { text: 'BU-320', s: 28.6, h: 3.15, size: 0.36, col: '#23262c', w: 700 }] },
    wingCol: '#c6cad0', tailCol: 0xffc21a, fairCol: 0xd4d8de,
    wing: { X: [0.9, 1.98, 6.3, 17.05], le: [-4.36, -3.8, -1.55, 4.04], te: [2.6, 2.6, 2.6, 5.54], tc: [0.15, 0.145, 0.12, 0.105], y: -1.38, dih: 5.1,
      stations: [0.9, 1.98, 4.0, 6.3, 9.0, 12.0, 14.5, 16.4, 17.05], ail: [12.2, 15.9], ailF: 0.24,
      flaps: [[2.05, 6.2, 0.7], [6.4, 12.0, 0.72]], spoilers: [[2.4, 4.1], [4.2, 6.0], [6.6, 8.0], [8.1, 9.6], [9.7, 11.3]], splF: 0.56, slats: [[2.15, 4.9], [6.6, 9.1], [9.15, 11.7], [11.75, 14.2], [14.25, 16.5]],
      canoes: [4.3, 8.6, 10.9, 12.6] },
    winglet: { r: 0.42, cant: 10, h: 2.15, c0: 1.3, c1: 0.42, dz0: 0.2, sweep: 1.75 },
    eng: { x: 5.75, y: -1.91, z: -6.2, nL: 2.0, lipN: 3, col: 0xf3f4f6, chine: false, fanR: 0.84, fanZ: 0.36, fanY: 0, coreY: 0,
      rings: [[0.36, 0.82, -0.82, 0.82], [0.06, 0.9, -0.9, 0.9], [0, 0.96, -0.96, 0.96], [0.06, 1.03, -1.03, 1.03], [0.3, 1.08, -1.08, 1.08], [1.5, 1.09, -1.09, 1.09], [2.6, 1.02, -1.02, 1.02], [3.6, 0.82, -0.82, 0.82], [4.25, 0.62, -0.62, 0.62], [4.3, 0.58, -0.58, 0.58]],
      core: [[3.8, 0.56], [4.3, 0.52]], plug: [[4.0, 0.4], [4.4, 0.36], [4.8, 0.18], [5.0, 0.04]],
      pylon: [[-5.0, -0.86], [-2.0, -0.86], [1.2, -1.12], [1.8, -1.02], [-0.5, -0.62], [-4.4, -0.56]] },
    htail: { X: [0.4, 1.2, 6.22], le: [14.35, 14.9, 17.75], te: [18.3, 18.55, 19.25], y: 0.95, dih: 6, elev: [1.3, 6.0], elevF: 0.3 },
    vtail: { y: 2.07, H: [-0.3, 0, 0.4, 0.9, 1.3, 3.0, 5.6, 5.95, 6.1], le: [10.6, 11.0, 12.2, 12.9, 13.3, 14.45, 16.2, 16.6, 17.0], te: [17.45, 17.5, 17.55, 17.6, 17.65, 17.85, 18.1, 18.15, 18.2], tc: [0.05, 0.06, 0.075, 0.09, 0.1, 0.11, 0.1, 0.1, 0.1],
      rud: { h: [0.35, 5.6], z: [16.0, 17.62] } },
    finArt: { w: 2.2, h: 2.2, h0: 3.0, f: 0.45, mat: butterPat },
    fair: [2.15, -1.75, -0.6, 0.6, 6.0], antennas: [[8, true], [13, true], [6, false], [21, false]], beaconS: 14, sat: 21,
    gear: PLANES.a320.gear, gearTopN: -1.85, gearTopM: -1.05, wheelN: 0.38, wheelM: 0.585, mainDoors: true, noseFwd: true
  });

  // ---- Airbus A330-300 class (Airbus A330 Aircraft Characteristics): 63.66 m long, 5.64 m round fuselage, 60.3 m span, 25.38 m
  // wheelbase, 10.68 m track, 16.8 m tall, engines 9.37 m off centreline. Nose at z = -30.05, mains at z = +2.0, belly datum y = -2.75.
  const swoop = s => s < 36 ? 0.7 + (s - 12) * 0.012 : 0.988 + Math.pow((s - 36) / 26, 1.55) * 3.4, rim330 = s => swoop(s) + (s < 36 ? 0.2 + (s - 12) * 0.02 : 0.68 + (s - 36) * 0.015);
  MODELS.a330 = buildAirliner({
    fus: { z0: -30.05, y0: -2.75, nU: 2.0, nL: 2.05, st: [
      [0, 2.0, 2.0, 0], [0.06, 2.4, 1.6, 0.4], [0.2, 2.68, 1.3, 0.68], [0.5, 2.96, 0.97, 0.99], [1.0, 3.26, 0.69, 1.3], [1.8, 3.62, 0.43, 1.62], [2.6, 3.99, 0.27, 1.87],
      [3.6, 4.42, 0.15, 2.13], [5.0, 4.9, 0.05, 2.43], [6.8, 5.32, 0, 2.67], [8.8, 5.56, 0, 2.79], [10.5, 5.64, 0, 2.82], [40, 5.64, 0, 2.82], [43, 5.64, 0.3, 2.79],
      [46, 5.64, 0.95, 2.66], [49, 5.63, 1.65, 2.42], [52, 5.6, 2.3, 2.1], [55, 5.54, 2.87, 1.72], [58, 5.42, 3.4, 1.28], [61, 5.22, 3.98, 0.76], [62.7, 4.98, 4.3, 0.36]] },
    livery: { body: '#f7f6f2', cone: '#9aa0a8', laps: [1.0, 2.1, 4.75], radome: 1.55, belly: 0xffc21a, doorBand: 'rgba(255,194,26,0.95)', winH: 3.42, win: [8.2, 53.4, 0.533], gaps: [[18.0, 19.9], [37.2, 38.8]],
      bands: [
        [0, 62.7, s => -1, s => s < 12 ? 0.3 + s * 0.033 : swoop(s), '#ffc21a'],
        [2.5, 62.7, s => (s < 12 ? 0.3 + s * 0.033 : swoop(s)) + 0.07, s => (s < 12 ? 0.3 + s * 0.033 + (s - 2.5) * 0.021 : rim330(s)), '#f08a3c'],
        [55.2, 62.7, s => 5.1 - (s - 55.2) * 0.32, s => 9, '#ffc21a']],
      doors: [[6.15, 7.2, 2.45, 4.38], [18.4, 19.45, 2.45, 4.38], [37.6, 38.4, 2.5, 4.2], [51.9, 52.95, 2.5, 4.38], [10.4, 13.1, 0.3, 1.95, 'rgba(120,96,30,0.45)'], [42.2, 44.9, 0.75, 2.15, 'rgba(120,96,30,0.45)']],
      rim: 0.07, w1: [[[1.86, 0.045], [2.16, 1.0], [2.82, 0.93], [2.62, 0.045]]],
      w23: [[[2.3, 3.23], [3.0, 3.25], [3.0, 3.86], [2.9, 3.84]], [[3.12, 3.25], [3.76, 3.29], [3.76, 3.68], [3.56, 3.89], [3.12, 3.88]]],
      texts: [{ text: 'Butter Air', s: 13.6, h: 4.42, size: 1.45, col: '#23262c' }, { text: 'The butter machine', s: 5.05, h: 2.2, size: 0.2, col: '#23262c', w: 600 }, { text: 'BU-330', s: 48.6, h: 4.35, size: 0.5, col: '#23262c', w: 700 }] },
    wingCol: '#c6cad0', tailCol: 0xffc21a, fairCol: 0xe9ad12,
    wing: { X: [1.3, 2.8, 9.4, 28.9], le: [-8.46, -7.5, -3.37, 8.96], te: [2.95, 3.0, 3.93, 11.35], tc: [0.14, 0.135, 0.115, 0.1], y: -1.85, dih: 5.6,
      stations: [1.3, 2.8, 6.0, 9.4, 13.5, 18.0, 22.5, 26.5, 28.9], ail: [20.4, 27.6], ailF: 0.24,
      flaps: [[3.0, 9.1, 0.73], [9.6, 20.0, 0.73]], spoilers: [[4.0, 6.4], [9.9, 11.8], [11.9, 13.8], [13.9, 15.8], [15.9, 17.8], [17.9, 19.6]], splF: 0.58, slats: [[3.6, 8.2], [10.8, 14.2], [14.3, 17.7], [17.8, 21.2], [21.3, 24.6], [24.7, 28.1]],
      canoes: [6.1, 11.3, 15.2, 19.2] },
    winglet: { r: 0.4, cant: 38, h: 1.75, c0: 1.75, c1: 0.75, dz0: 0.35, sweep: 1.7 },
    eng: { x: 9.37, y: -2.42, z: -8.85, nL: 2.1, lipN: 3, col: 0xf7f6f2, chine: false, fanR: 1.21, fanZ: 0.55, fanY: 0, coreY: 0,
      rings: [[0.55, 1.18, -1.18, 1.18], [0.09, 1.28, -1.28, 1.28], [0, 1.36, -1.36, 1.36], [0.09, 1.44, -1.45, 1.45], [0.45, 1.5, -1.52, 1.52], [1.7, 1.53, -1.55, 1.55], [3.2, 1.47, -1.48, 1.48], [4.5, 1.24, -1.24, 1.24], [5.1, 1.06, -1.06, 1.06], [5.16, 1.0, -1.0, 1.0]],
      core: [[4.3, 0.92], [5.1, 0.86], [6.1, 0.66], [6.2, 0.62]], plug: [[5.9, 0.52], [6.4, 0.46], [7.0, 0.22], [7.3, 0.04]],
      pylon: [[-7.0, -1.0], [-3.0, -0.92], [2.2, -1.2], [2.9, -1.08], [0.2, -0.72], [-6.0, -0.72]] },
    htail: { X: [0.6, 1.7, 9.7], le: [22.0, 22.8, 28.0], te: [28.0, 28.35, 30.35], y: 1.35, dih: 6, elev: [1.9, 9.4], elevF: 0.3 },
    vtail: { y: 2.8, H: [-0.45, 0, 0.55, 1.2, 1.9, 4.8, 8.55, 9.0, 9.25], le: [15.9, 16.6, 18.7, 19.9, 20.75, 23.7, 27.55, 28.1, 28.8], te: [28.25, 28.3, 28.45, 28.65, 28.85, 29.7, 30.85, 31.0, 31.05], tc: [0.045, 0.05, 0.065, 0.085, 0.1, 0.11, 0.1, 0.1, 0.1],
      rud: { h: [0.55, 8.55], z: [25.6, 29.65] } },
    finArt: { w: 3.6, h: 3.6, h0: 4.6, f: 0.45, mat: butterPat },
    fair: [2.95, -2.35, -1.6, 0.85, 10.5], antennas: [[11, true], [22, true], [9, false], [36, false]], beaconS: 24, sat: 34, pitot: [[3.4, 1.9], [3.7, 2.35]],
    gear: PLANES.a330.gear, gearTopN: -2.45, gearTopM: -1.5, wheelN: 0.525, wheelM: 0.7, gearK: 1.6, bogie: 0.99, mainDoors: true, noseFwd: true
  });

  // ---- Cessna 172S-class: 8.28 m long, 11.0 m span high wing with struts, fixed gear with wheel pants, 1.93 m prop
// High-wing trainer: 8.28 m long, 11.0 m span, 1.0 m wide cabin. Built from the same lofts as the airliners, with a glazed cabin you can see into.
  MODELS.c172 = (() => {
    const grp = new THREE.Group(), pp = { flaps: [], ail: [], spl: [], elev: [], fans: [], gear: [] };
    const NAVY = '#1c3f73', RED = '#d8412f', gloss = { shininess: 100, specular: 0x555555, reflectivity: 0.42 };
    const FU = fuselage({ y0: 0, z0: -2.13, nU: s => s < 0.9 ? 2.5 : s < 1.8 ? lerp(2.5, 4.2, (s - 0.9) / 0.9) : s < 3.2 ? 4.2 : lerp(4.2, 2.2, clamp((s - 3.2) / 1.6, 0, 1)), nL: s => s < 3.4 ? lerp(2.6, 3.6, clamp((s - 0.7) / 1.1, 0, 1)) : lerp(3.6, 2.4, clamp((s - 3.4) / 2, 0, 1)), st: [
      [0, 0.17, -0.2, 0.27], [0.03, 0.24, -0.29, 0.36], [0.12, 0.29, -0.38, 0.43], [0.35, 0.335, -0.47, 0.49], [0.9, 0.39, -0.56, 0.535], [1.15, 0.43, -0.6, 0.55], [1.5, 0.76, -0.62, 0.555], [1.78, 0.925, -0.63, 0.56], [2.1, 0.95, -0.63, 0.56], [2.9, 0.95, -0.62, 0.55], [3.2, 0.87, -0.59, 0.52], [3.75, 0.56, -0.5, 0.42], [4.3, 0.43, -0.4, 0.33], [5.4, 0.34, -0.22, 0.21], [6.6, 0.29, -0.06, 0.11], [7.72, 0.26, 0.05, 0.035]] });
    const base = s => -0.14 + Math.max(0, s - 0.2) * 0.02 + Math.pow(Math.max(0, s - 2.4) / 5.3, 1.6) * 0.18, ft = paintFuse(FU, { body: '#f4f4f0', line: 0.006, rim: 0.05, frame: 0.42, laps: [-0.3, 0.33], clear: true, gaps: [],
      bands: [[0.1, 7.72, s => -2, s => base(s) - 0.16, NAVY], [0.1, 7.72, s => base(s) - 0.12, s => base(s) - 0.075, RED], [0.1, 7.72, s => base(s) - 0.035, s => base(s) + 0.02, NAVY]],
      doors: [[1.42, 2.36, -0.46, 0.86, 'rgba(40,48,60,0.75)'], [3.05, 3.5, -0.2, 0.18, 'rgba(40,48,60,0.5)'], [0.16, 0.86, -0.02, 0.18, 'rgba(40,48,60,0.55)'], [0.4, 0.66, 0.2, 0.3, 'rgba(40,48,60,0.5)'], [2.18, 2.3, 0.05, 0.09, 'rgba(20,24,30,0.9)'], [0.14, 0.15, -0.6, 0.6, 'rgba(40,48,60,0.4)'], [0.93, 0.94, -0.7, 0.6, 'rgba(40,48,60,0.6)']],
      w1: [[[1.2, 0.02], [1.23, 0.46], [1.68, 0.47], [1.73, 0.02]], [[3.14, 0.012], [3.14, 0.38], [3.6, 0.27], [3.64, 0.012]]],
      w23: [[[1.52, 0.3], [2.3, 0.3], [2.3, 0.78], [1.72, 0.78]], [[2.48, 0.3], [3.02, 0.33], [2.98, 0.76], [2.48, 0.78]]],
      texts: [{ text: 'BU-172', s: 4.75, h: 0.18, size: 0.27, col: NAVY }], cone: '#f4f4f0' });
    grp.add(new THREE.Mesh(FU.g, paint(0xffffff, Object.assign({ alphaTest: 0.5, side: THREE.FrontSide }, gloss, ft))));
    const lining = mat(0x8d8880, { map: ft.map, alphaTest: 0.5, side: THREE.BackSide }); lining.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a = texture2D(map, vUv).a;'); }; lining.customProgramCacheKey = () => 'lining'; grp.add(new THREE.Mesh(FU.g, lining)); // cabin lining
    const pane = add(grp, FU.g, new THREE.MeshPhongMaterial({ color: 0x7f9db0, transparent: true, opacity: 0.3, depthWrite: false, specular: 0xffffff, shininess: 120, envMap: ENV, reflectivity: 0.5 })); pane.scale.set(0.992, 0.996, 1); pane.renderOrder = 1; pane.userData.noShadow = true;
    // cowl front: face plate, cooling inlets, landing light, air scoop, exhaust
    const face = add(grp, new THREE.SphereGeometry(1, 28, 10), paint(0xf4f4f0, gloss), 0, -0.015, -2.128); face.scale.set(0.27, 0.185, 0.03);
    const hole = mat(0x0c0d0f, { emissive: 0 }), wht = paint(0xf4f4f0, gloss), nav = paint(0x1c3f73, gloss), alu = paint(0xb9bfc6, { shininess: 80, reflectivity: 0.4 });
    for (const s of [-1, 1]) { const o = add(grp, new THREE.SphereGeometry(1, 20, 12), hole, s * 0.255, 0.06, -2.09); o.scale.set(0.1, 0.085, 0.05); const l = add(grp, new THREE.TorusGeometry(0.1, 0.014, 8, 26), wht, s * 0.255, 0.06, -2.125); l.scale.set(1, 0.86, 1.6); l.rotation.y = -s * 0.35; }
    { const o = add(grp, new THREE.SphereGeometry(1, 20, 10), hole, 0, -0.3, -2.06); o.scale.set(0.17, 0.055, 0.05); beam(grp, [0.2, -0.5, -1.6], [0.2, -0.74, -1.38], 0.035, metal); add(grp, new THREE.BoxGeometry(0.4, 0.05, 0.26), hole, 0, -0.545, -1.2); }
    // cabin: panel, seats, two people up front
    const seatM = mat(0x4a3f38), shirt = mat(0xe8e6df), skin = mat(0xb98a68), hair = mat(0x2a2320), pants = mat(0x2b3446);
    add(grp, new THREE.BoxGeometry(0.86, 0.34, 0.12), mat(0x22252a), 0, 0.17, -0.78); add(grp, new THREE.BoxGeometry(0.8, 0.03, 0.26), mat(0x2c2f34), 0, 0.355, -0.84); add(grp, new THREE.BoxGeometry(0.8, 0.04, 1.9), mat(0x3a3835), 0, -0.45, 0.05);
    for (const [x, z] of [[-0.26, -0.12], [0.26, -0.12], [-0.26, 0.72], [0.26, 0.72]]) { add(grp, new THREE.BoxGeometry(0.42, 0.13, 0.44), seatM, x, -0.2, z); add(grp, new THREE.BoxGeometry(0.42, 0.62, 0.1), seatM, x, 0.12, z + 0.24).rotation.x = 0.16; add(grp, new THREE.BoxGeometry(0.24, 0.14, 0.07), seatM, x, 0.5, z + 0.3); }
    for (const [x, m] of [[-0.26, shirt], [0.26, mat(0x7d95ab)]]) { const t = add(grp, new THREE.SphereGeometry(1, 14, 10), m, x, 0.15, -0.02); t.scale.set(0.2, 0.31, 0.13); const h = add(grp, new THREE.SphereGeometry(0.1, 16, 12), skin, x, 0.57, -0.06); h.scale.set(0.86, 1.15, 1); const c = add(grp, new THREE.SphereGeometry(0.106, 16, 8, 0, 7, 0, 1.6), hair, x, 0.6, -0.045); c.scale.set(0.9, 1, 1.02); for (const s of [-1, 1]) { beam(grp, [x + s * 0.17, 0.3, -0.04], [x + s * 0.13, 0.05, -0.5], 0.045, m); beam(grp, [x + s * 0.09, -0.12, -0.05], [x + s * 0.1, -0.16, -0.5], 0.07, pants); add(grp, new THREE.CylinderGeometry(0.045, 0.045, 0.05, 10).rotateZ(Math.PI / 2), hair, x + s * 0.095, 0.57, -0.06); } beam(grp, [x - 0.12, 0.08, -0.56], [x + 0.12, 0.08, -0.56], 0.016, hair); beam(grp, [x, 0.08, -0.56], [x, 0.1, -0.8], 0.014, metal); }
    // wing: constant chord to 2.5 m, tapered to the tip, 1.73° dihedral
    const dT = Math.tan(1.73 * D2R), lx = x => x < 2.5 ? -0.55 : lerp(-0.55, -0.4, (x - 2.5) / 2.9), cx = x => x < 2.5 ? 1.63 : lerp(1.63, 1.12, (x - 2.5) / 2.9), wy = x => 0.985 + x * dT;
    const wm = paint(0xffffff, Object.assign({}, gloss, { map: wingTex('#f1f1ed', '#f1f1ed', { light: true, ribs: 12 }) })), W = (x, s, f0 = 0, f1 = 1, k = 1) => ({ le: [x * s, wy(x), lx(x) + cx(x) * (1 - k) * 0.4], c: cx(x) * k, t: 0.12, cam: 0.022, n: [0, 1, 0], f0, f1 });
    const FF = 0.715, AF = 0.77; grp.add(new THREE.Mesh(surf([W(0.6, -1), W(0, 1), W(0.6, 1)], 20), wm));
    for (const s of [-1, 1]) {
      for (const secs of [[W(0.6, s, 0, FF), W(2.58, s, 0, FF)], [W(2.58, s, 0, AF), W(5.05, s, 0, AF)], [W(5.05, s), W(5.3, s), W(5.42, s, 0, 1, 0.94), W(5.49, s, 0, 1, 0.8)]]) grp.add(new THREE.Mesh(surf(secs, 20), wm));
      hingeOn(grp, [W(0.62, s, FF + 0.005), W(2.56, s, FF + 0.005)], wm, pp.flaps); hingeOn(grp, [W(2.61, s, AF + 0.006), W(5.03, s, AF + 0.006)], wm, pp.ail);
      const by = wy(2.62) - 0.075; beam(grp, [s * 0.52, -0.45, 0.02], [s * 2.62, by, -0.02], 0.022, wht, 0.07); add(grp, new THREE.SphereGeometry(1, 12, 8), wht, s * 2.62, by, -0.02).scale.set(0.08, 0.05, 0.13); add(grp, new THREE.SphereGeometry(1, 12, 8), wht, s * 0.53, -0.44, 0.02).scale.set(0.07, 0.07, 0.13);
      for (const x of [0.95, 2.2]) beam(grp, [s * x, wy(x) - 0.1, 0.45], [s * x, wy(x) - 0.12, 0.72], 0.02, wht, 0.05); for (const x of [3.1, 4.6]) beam(grp, [s * x, wy(x) - 0.03, lx(x) + cx(x) * AF - 0.05], [s * x, wy(x) - 0.055, lx(x) + cx(x) * AF + 0.12], 0.012, alu);
      add(grp, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), alu, s * 1.5, wy(1.5) + 0.148, -0.08); for (const x of [3.6, 4.4, 5.1]) add(grp, new THREE.BoxGeometry(0.008, 0.008, 0.2), dark, s * x, wy(x) - 0.01, lx(x) + cx(x) + 0.08);
      add(grp, new THREE.SphereGeometry(1, 12, 8), new THREE.MeshPhongMaterial({ color: s < 0 ? 0xc22418 : 0x17a04a, shininess: 100, specular: 0x888888 }), s * 5.5, wy(5.5), -0.24).scale.set(0.035, 0.03, 0.1);
      // tail plane and elevators
      const H = (x, f0, f1) => ({ le: [x * s, 0.17, lerp(4.52, 4.78, x / 1.73)], c: lerp(1.28, 0.86, x / 1.73), t: 0.085, n: [0, 1, 0], f0, f1 }), HF = 0.6; grp.add(new THREE.Mesh(surf([H(0.02, 0, HF), H(1.6, 0, HF), Object.assign(H(1.73, 0.05, HF), { t: 0.05 })], 14), wm)); hingeOn(grp, [H(0.09, HF + 0.008), H(1.71, HF + 0.008)], wm, pp.elev);
    }
    { const p = [-2.4, wy(2.4) - 0.1, -0.2]; beam(grp, p, [p[0], p[1] - 0.12, p[2]], 0.012, alu, 0.03); beam(grp, [p[0], p[1] - 0.12, p[2] + 0.05], [p[0], p[1] - 0.12, p[2] - 0.28], 0.014, alu); } // pitot
    const lens = add(grp, new THREE.BoxGeometry(0.34, 0.09, 0.03), new THREE.MeshPhongMaterial({ color: 0xeaf2f6, emissive: 0x555550, shininess: 120, specular: 0xffffff }), -3.1, wy(3.1) - 0.01, lx(3.1) - 0.005); void lens;
    // fin with its fillet, rudder
    const F = (y, f0, f1) => { const t = (y - 0.2) / 1.3; return { le: [0, y, lerp(4.36, 5.13, t)], c: lerp(1.5, 0.9, t), t: 0.085, n: [1, 0, 0], f0, f1 }; }, RF = 0.62;
    const finM = paint(0xffffff, Object.assign({ map: finTex('#f4f4f0', g => { g.fillStyle = NAVY; g.beginPath(); g.moveTo(0, 1024); g.lineTo(512, 1024); g.lineTo(512, 430); g.lineTo(256, 560); g.lineTo(0, 430); g.fill(); g.fillStyle = RED; g.beginPath(); g.moveTo(0, 400); g.lineTo(256, 530); g.lineTo(512, 400); g.lineTo(512, 350); g.lineTo(256, 480); g.lineTo(0, 350); g.fill(); }) }, gloss));
    grp.add(new THREE.Mesh(surf([F(0.15, 0, RF), F(1.42, 0, RF), Object.assign(F(1.5, 0.04, RF), { t: 0.05 })], 14), finM)); pp.rud = hingeOn(grp, [F(0.1, RF + 0.01), F(1.5, RF + 0.01)], finM, null, true);
    { const g = new THREE.BufferGeometry(), P3 = [[0, 0.3, 3.05], [0.05, 0.27, 4.7], [-0.05, 0.27, 4.7], [0, 0.72, 4.72]]; g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 3, 0, 3, 2].flatMap(i => P3[i]), 3)); g.computeVertexNormals(); add(grp, g, wht); }
    add(grp, new THREE.CylinderGeometry(0.05, 0.05, 0.05, 14), alu, 0, 1.52, 5.45); beam(grp, [-0.42, 1.38, 5.42], [0.42, 1.38, 5.42], 0.008, dark); beam(grp, [0, 0.02, 5.3], [0, -0.1, 5.42], 0.015, metal);
    for (const [x, z, h] of [[-0.18, 1.35, 0.36], [0.18, 1.35, 0.36], [0, 0.6, 0.09]]) beam(grp, [x, 0.85, z], [x * 1.1, 0.95 + h, z + h * 0.55], 0.007, dark);
    // landing gear: tapered spring legs, steps, braked wheels in streamlined fairings
    const pant = (k, m) => new THREE.Mesh(rings([[-0.4, 0.01, -0.01, 0.01], [-0.37, 0.09, -0.06, 0.055], [-0.27, 0.17, -0.1, 0.095], [-0.08, 0.235, -0.12, 0.118], [0.12, 0.225, -0.12, 0.115], [0.36, 0.15, -0.08, 0.075], [0.6, 0.055, 0.0, 0.025], [0.68, 0.03, 0.02, 0.004]].map(r => r.map(v => v * k)), 2.4, 2.8, 28), m);
    PLANES.c172.gear.forEach(gd => {
      const gg = new THREE.Group(), r = gd.nose ? 0.17 : 0.2, wyy = gd.o.y + r, out = Math.sign(gd.o.x); gg.position.set(gd.o.x, 0, gd.o.z); grp.add(gg);
      if (gd.nose) { beam(gg, [0, -0.35, 0.06], [0, wyy + 0.2, 0.0], 0.035, alu); beam(gg, [0, -0.35, 0.06], [0, wyy + 0.36, 0.02], 0.05, wht); for (const s of [-1, 1]) beam(gg, [s * 0.075, wyy + 0.2, 0], [s * 0.085, wyy, 0], 0.016, alu, 0.03); beam(gg, [-0.09, wyy + 0.2, 0], [0.09, wyy + 0.2, 0], 0.02, alu); beam(gg, [0, wyy + 0.38, 0.05], [0, wyy + 0.24, 0.13], 0.015, metal); }
      else { beam(gg, [-out * 0.87, -0.5, 0], [-out * 0.1, wyy + 0.05, 0], 0.028, wht, 0.075); beam(gg, [-out * 0.12, wyy, 0], [0, wyy, 0], 0.03, alu); beam(gg, [-out * 0.78, -0.56, 0.0], [-out * 0.7, -0.7, 0.28], 0.012, alu); add(gg, new THREE.BoxGeometry(0.16, 0.015, 0.1), dark, -out * 0.7, -0.7, 0.28); }
      const w = wheel(r, gd.nose ? 0.12 : 0.15); w.position.y = wyy; gg.add(w); const p = pant(gd.nose ? 0.86 : 1, wht); p.position.set(0, wyy + 0.02, 0); gg.add(p);
      gg.userData = { nose: gd.nose, x: gd.o.x, fixed: true, base: 0, stroke: gd.stroke, wheels: [w], r }; pp.gear.push(gg);
    });
    // propeller: twisted, tapered blades with yellow tips; a streaked disc takes over at speed
    const prop = new THREE.Group(); prop.position.set(0, 0.0, -2.24); grp.add(prop); const blades = new THREE.Group(); prop.add(blades);
    add(prop, lathe([[-0.3, 0.004], [-0.285, 0.035], [-0.22, 0.085], [-0.12, 0.13], [0, 0.155], [0.08, 0.16]], 30), nav); add(prop, new THREE.CylinderGeometry(0.162, 0.162, 0.02, 30).rotateX(Math.PI / 2), alu, 0, 0, 0.09);
    { const pos = [], col = [], ix = [], nr = 14, nk = 10, dk = new THREE.Color(0x24272b), ye = new THREE.Color(0xf2b705); for (const s of [1, -1]) for (let i = 0; i <= nr; i++) { const t = i / nr, rr = 0.1 + t * 0.865, b = lerp(0.95, 0.27, Math.pow(t, 0.7)), c = (0.085 + 0.07 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.12))) * (t > 0.96 ? 0.6 : 1), th = lerp(0.045, 0.008, t); for (let k = 0; k < nk; k++) { const a = k / nk * 6.2832, u = Math.cos(a) * c / 2, v = Math.sin(a) * th / 2; pos.push(s * (u * Math.cos(b) - v * Math.sin(b)), s * rr, u * Math.sin(b) + v * Math.cos(b)); const q = t > 0.9 ? ye : dk; col.push(q.r, q.g, q.b); } }
      for (let q = 0; q < 2; q++) for (let i = 0; i < nr; i++) for (let k = 0; k < nk; k++) { const o = q * (nr + 1) * nk, a = o + i * nk + k, b = o + i * nk + (k + 1) % nk; ix.push(a, b, a + nk, b, b + nk, a + nk); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); g.computeVertexNormals(); blades.add(new THREE.Mesh(g, paint(0xffffff, { vertexColors: true, shininess: 60 }))); }
    const dcv = document.createElement('canvas'); dcv.width = dcv.height = 256; { const g = dcv.getContext('2d'); g.translate(128, 128); for (let i = 0; i < 48; i++) { const a = i / 48 * 6.2832, k = Math.pow(0.5 + 0.5 * Math.cos(a * 2), 3); g.fillStyle = `rgba(28,30,34,${0.45 + 0.55 * k})`; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 126, a, a + 0.14); g.fill(); } g.lineWidth = 9; g.strokeStyle = 'rgba(242,183,5,0.9)'; g.beginPath(); g.arc(0, 0, 121, 0, 7); g.stroke(); }
    const disc = add(prop, new THREE.CircleGeometry(0.97, 48), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(dcv), transparent: true, opacity: 0.18, side: DS, depthWrite: false })); disc.userData.noShadow = true; disc.renderOrder = 2;
    pp.prop = { blades, disc };
    glowPt(grp, 0xff2a1a, -5.53, wy(5.5), -0.3, 0.18); glowPt(grp, 0x2aff55, 5.53, wy(5.5), -0.3, 0.18);
    pp.strobe = [glowPt(grp, 0xffffff, -5.55, wy(5.5), -0.12, 0.5), glowPt(grp, 0xffffff, 5.55, wy(5.5), -0.12, 0.5)];
    pp.beacon = glowPt(grp, 0xff2a1a, 0, 1.6, 5.45, 0.25);
    pp.landing = glowPt(grp, 0xfff6dd, -3.1, wy(3.1), -0.6, 0.35);
    return { grp, parts: pp };
  })();
  // fewer draw calls: within each moving group, still pieces that share a material become one mesh
  for (const id of PLANE_IDS) { const { grp, parts: q } = MODELS[id], keep = new Set([...(q.slats || []), ...(q.rev || []), q.prop && q.prop.disc]), groups = []; grp.traverse(o => { if (!o.isMesh && !o.isPoints) groups.push(o); }); for (const g of groups) fuse(g, g.children.filter(o => o.isMesh && !keep.has(o) && !o.children.length && !o.userData.noShadow && !Array.isArray(o.material))); }
  for (const id of PLANE_IDS) { const m = MODELS[id]; m.grp.visible = false; plane.add(m.grp); m.grp.traverse(o => { if (o.isMesh) o.castShadow = !o.userData.noShadow; }); }
}
function bakeGeo(list) { // list of [geometry, matrix]
  const pos = [], nor = [], uv = [], col = [], v = new THREE.Vector3(), nm = new THREE.Matrix3(), anyCol = list.some(([g]) => g.attributes.color), ix = [];
  for (const [g, m] of list) { const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, c = g.attributes.color, o = pos.length / 3, flip = m.determinant() < 0; nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0); if (anyCol) col.push(c ? c.getX(i) : 1, c ? c.getY(i) : 1, c ? c.getZ(i) : 1); }
    const N = g.index ? g.index.count : p.count, at = i => o + (g.index ? g.index.getX(i) : i); for (let i = 0; i < N; i += 3) flip ? ix.push(at(i), at(i + 2), at(i + 1)) : ix.push(at(i), at(i + 1), at(i + 2)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); if (anyCol) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); return g;
}
export function fuse(group, meshes) {
  const by = new Map(); for (const o of meshes) { if (!by.has(o.material)) by.set(o.material, []); by.get(o.material).push(o); }
  for (const [m, l] of by) { if (l.length < 2) continue; l.forEach(o => { o.updateMatrix(); group.remove(o); }); const o = new THREE.Mesh(bakeGeo(l.map(o => [o.geometry, o.matrix])), m); o.renderOrder = l[0].renderOrder; group.add(o); }
}
plane.rotation.order = 'YXZ';
export function showModel(id) { for (const k of PLANE_IDS) MODELS[k].grp.visible = k === id; parts = MODELS[id].parts; FLEXT.semi.value = id === 'a330' ? 28.9 : id === 'a320' ? 17.05 : 17.16; FLEXT.tail.value = id === 'a330' ? 18 : 9; }
export function setNight(dark) { for (const m of emissives) m.emissive.setHex(dark ? 0x2b303b : 0); for (const g of glows) { g.m.uniforms.size.value = dark ? g.night : g.day; g.m.uniforms.minPx.value = dark ? 3 : 2; } }
// a still copy for the apron: one mesh per material, no lights, no wing flex, struts loaded. Baked once per type and shared.
const parkedGeo = {}, stillMat = new Map();
const still = m => { if (!m.customProgramCacheKey || m.customProgramCacheKey() !== 'flex') return m; if (!stillMat.has(m)) { const c = m.clone(); c.onBeforeCompile = () => {}; c.customProgramCacheKey = () => 'noflex'; stillMat.set(m, c); } return stillMat.get(m); };
export function parkedCopy(id) {
  if (!parkedGeo[id]) {
    const src = MODELS[id].grp.clone(true), by = new Map(), hide = o => { for (; o; o = o.parent) if (o.userData.noShadow || o.isPoints) return true; return false; };
    src.traverse(o => { if (o.userData && o.userData.slide) { const sl = o.children.find(c => c.isGroup); if (sl) sl.position.y = (o.userData.stroke || 0.4) * 0.5; } });
    MODELS[id].parts.flaps.concat(MODELS[id].parts.ail).forEach(() => {}); src.position.set(0, 0, 0); src.rotation.set(0, 0, 0); src.updateMatrixWorld(true);
    src.traverse(o => { if (!o.isMesh || (hide(o) && o.material.opacity > 0.29 === false)) return; const m = Array.isArray(o.material) ? o.material[0] : o.material; if (!by.has(m)) by.set(m, []); by.get(m).push([o.geometry, o.matrixWorld.clone()]); });
    parkedGeo[id] = [...by].map(([m, l]) => [bakeGeo(l), m]);
  }
  const g = new THREE.Group(); g.userData = { parked: true }; for (const [geo, m] of parkedGeo[id]) { const o = new THREE.Mesh(geo, still(m)); o.renderOrder = m.transparent ? 1 : 0; g.add(o); } return g;
}
