// Aircraft models: procedural, built once from each type's real dimensions. Day and night only change emissive light and glow sizes.
import THREE from '../three.js';
import { D2R, lerp, clamp } from '../core/math.js';
import { PLANES, PLANE_IDS } from '../core/aircraft.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const plane = new THREE.Group(); export let parts = {};
export const LIGHTRES = { value: 720 }; // drawing height for light sizes
// wing flex uniforms: plane frame inverse, plane 'up' in view space, tip deflection (m), semi-span
export const FLEXT = { inv: { value: new THREE.Matrix4() }, up: { value: new THREE.Vector3(0, 1, 0) }, amt: { value: 0 }, semi: { value: 17 }, tip: 0.75 };
export const MODELS = {};
const emissives = [], glows = []; // everything that changes between day and night
export function buildModels(maxAniso) {
  const DS = THREE.DoubleSide, em = 0x000000, note = m => { emissives.push(m); return m; };
  const mat = (c, o = {}) => { const m = new THREE.MeshLambertMaterial(Object.assign({ color: c, side: DS, emissive: em }, o)); return 'emissive' in o ? m : note(m); };
  const dark = mat(0x1d1f23, { emissive: 0 }), metal = mat(0x8a9098), rubber = mat(0x151515, { emissive: 0 }), glass = mat(0x101418, { emissive: 0 });
  const add = (parent, geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };
  // Aircraft lights: round glows sized in metres (so they stay on the wingtip at any distance), never smaller than a couple of
  // pixels, bigger halo at night, and bent with the wing flex so they ride on the tips.
  const glowPt = (parent, c, x, y, z, metres, flex = 0) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([x, y, z], 3));
    const m = new THREE.ShaderMaterial({
      uniforms: { col: { value: new THREE.Color(c) }, op: { value: 1 }, size: { value: metres }, minPx: { value: 2 }, resY: LIGHTRES, flexOn: { value: flex },
        flexInv: FLEXT.inv, flexUp: FLEXT.up, flexAmt: FLEXT.amt, flexSemi: FLEXT.semi },
      vertexShader: `uniform float size, minPx, resY, flexOn, flexAmt, flexSemi; uniform mat4 flexInv; uniform vec3 flexUp;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0), mv = viewMatrix * wp;
          vec4 plP = flexInv * wp; float fk = clamp((abs(plP.x) - 1.9) / (flexSemi - 1.9), 0.0, 1.35);
          mv.xyz += flexUp * flexAmt * fk * fk * flexOn;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(minPx, size * projectionMatrix[1][1] * resY * 0.5 / max(0.5, -mv.z));
        }`,
      fragmentShader: `uniform vec3 col; uniform float op;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
          float core = smoothstep(0.38, 0.0, d), halo = pow(1.0 - d, 2.2) * 0.55;
          gl_FragColor = vec4(mix(col, vec3(1.0), core * 0.6) * (core + halo) * op, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    Object.defineProperty(m, 'opacity', { get() { return m.uniforms.op.value; }, set(v) { if (m.uniforms) m.uniforms.op.value = v; } });
    glows.push({ m, day: metres, night: metres * 3.4 }); const p = new THREE.Points(g, m); p.frustumCulled = false; parent.add(p); return p;
  };
  const ext = (pts, depth) => { const sh = new THREE.Shape(); pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false }); return g; };
  // lathe body along z (nose at -z): prof = [[z, r]...], scaled per axis for non-round sections
  const body = (prof, segs, tex, m, sx = 1, sy = 1) => {
    const Z0 = prof[0][0], Z1 = prof[prof.length - 1][0], N = 110;
    const rAt = z => { for (let i = 1; i < prof.length; i++) if (z <= prof[i][0]) { const a = prof[i - 1], b = prof[i]; const t = (z - a[0]) / (b[0] - a[0]); return lerp(a[1], b[1], t * t * (3 - 2 * t) * 0.35 + t * 0.65); } return 0; };
    const pts = Array.from({ length: N }, (_, i) => { const z = Z0 + (Z1 - Z0) * i / (N - 1); return new THREE.Vector2(Math.max(0.001, rAt(z)), -z); });
    const o = new THREE.Mesh(new THREE.LatheGeometry(pts, segs), m); o.rotation.x = -Math.PI / 2; o.scale.set(sx, 1, sy);
    return o;
  };
  // trailing-edge hinged surface on a wing group (local x span, z chord)
  const hinged = (wg, x0, z0, x1, z1, depth, thick, m, arr, top) => {
    const h = new THREE.Group(); h.position.set(x0, top ? 0.12 : 0, z0 - depth); h.rotation.y = -Math.atan2(z1 - z0, x1 - x0); wg.add(h);
    const len = Math.hypot(x1 - x0, z1 - z0); const o = new THREE.Mesh(new THREE.BoxGeometry(len, thick, depth), m); o.position.set(len / 2, 0, depth / 2); h.add(o);
    arr.push(h); return h;
  };
  function fuseTexture(o) {
    const TW = 1024, TH = 2048, cv = document.createElement('canvas'); cv.width = TW; cv.height = TH; const g = cv.getContext('2d');
    const cy = z => TH * (1 - (z - o.Z0) / (o.Z1 - o.Z0)), cx = u => u * TW;
    g.fillStyle = o.body; g.fillRect(0, 0, TW, TH);
    g.fillStyle = o.belly; g.fillRect(cx(0.36), 0, cx(0.28), TH);
    if (o.cheat) { g.fillStyle = o.cheat; for (const u of [o.cheatU, 1 - o.cheatU - 0.022]) g.fillRect(cx(u), cy(o.wz[1] + 4), cx(0.022), cy(o.wz[0] - 3) - cy(o.wz[1] + 4)); }
    if (o.crown) { g.fillStyle = o.crown; g.fillRect(cx(0.88), 0, cx(0.24), TH); g.fillRect(0, 0, cx(0.12), TH); }
    g.fillStyle = '#1c1f26';
    for (const u of [o.winU, 1 - o.winU]) for (let z = o.wz[0]; z < o.wz[1]; z += o.wp) { if (o.gap && z > o.gap[0] && z < o.gap[1]) continue; g.beginPath(); g.roundRect ? g.roundRect(cx(u) - o.ww, cy(z) - o.wh, o.ww * 2, o.wh * 2, o.ww * 0.8) : g.rect(cx(u) - o.ww, cy(z) - o.wh, o.ww * 2, o.wh * 2); g.fill(); }
    g.strokeStyle = 'rgba(80,86,96,0.85)'; g.lineWidth = 3;
    for (const u of [o.winU + 0.012, 1 - o.winU - 0.012]) for (const [z, h, w] of o.doors) g.strokeRect(cx(u) - w, cy(z + h / 2), w * 2, cy(z - h / 2) - cy(z + h / 2));
    g.fillStyle = '#14171c'; o.cockpit(g, cx, cy);
    if (o.tail) { g.fillStyle = o.tail; g.fillRect(0, 0, TW, cy(o.tailZ)); }
    if (o.cone) { g.fillStyle = o.cone; g.fillRect(0, 0, TW, cy(o.Z1 - 0.8)); }
    g.strokeStyle = 'rgba(0,0,0,0.055)'; g.lineWidth = 2; for (let z = o.Z0 + 3; z < o.Z1 - 2; z += o.panel) { g.beginPath(); g.moveTo(0, cy(z)); g.lineTo(TW, cy(z)); g.stroke(); }
    if (o.title) { g.save(); g.fillStyle = o.titleC; g.font = 'bold 54px Barlow Condensed, sans-serif'; g.textAlign = 'center';
      for (const [u, flip] of [[o.winU - 0.045, 1], [1 - o.winU + 0.045, -1]]) { g.save(); g.translate(cx(u), cy(o.titleZ)); g.rotate(flip * Math.PI / 2); g.scale(-1, 1); g.fillText(o.title, 0, 18); g.restore(); } g.restore(); }
    const t = new THREE.CanvasTexture(cv); t.anisotropy = maxAniso; return t;
  }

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
  const flexify = m => { m.onBeforeCompile = sh => {
      sh.uniforms.flexInv = FLEXT.inv; sh.uniforms.flexUp = FLEXT.up; sh.uniforms.flexAmt = FLEXT.amt; sh.uniforms.flexSemi = FLEXT.semi;
      sh.vertexShader = 'uniform mat4 flexInv; uniform vec3 flexUp; uniform float flexAmt; uniform float flexSemi;\n' + sh.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\n vec4 plP = flexInv * modelMatrix * vec4(transformed, 1.0); float fk = clamp((abs(plP.x) - 1.9) / (flexSemi - 1.9), 0.0, 1.35) * step(plP.z, 9.0); mvPosition.xyz += flexUp * flexAmt * fk * fk; gl_Position = projectionMatrix * mvPosition;');
    }; m.customProgramCacheKey = () => 'flex'; return m; };
  const paint = (c, o = {}) => { const m = new THREE.MeshPhongMaterial(Object.assign({ color: c, side: DS, emissive: em, shininess: 60, specular: 0x2c2c2c }, o)); return 'emissive' in o ? m : note(m); };
  const chrome = paint(0xd7dadf, { shininess: 90, specular: 0x777777 });

  // Fuselage: stations [s from nose, top, bottom, half-width] in metres (heights above the belly datum).
  // Cross-section = superellipse, rounder above (nU) and flatter below (nL), like a real double-bubble section.
  function fuselage(F) {
    const S = F.st.map(r => r[0]), L = S[S.length - 1];
    const top = mono(S, F.st.map(r => r[1])), bot = mono(S, F.st.map(r => r[2])), hw = mono(S, F.st.map(r => r[3]));
    const sec = (s, th) => {
      const t = top(s), b = bot(s), a = hw(s), yc = (t + b) / 2, hb = (t - b) / 2, c = Math.cos(th), sn = Math.sin(th), n = c >= 0 ? F.nU : F.nL;
      return [a * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n), yc + hb * Math.sign(c) * Math.pow(Math.abs(c), 2 / n)];
    };
    const thH = (s, h, side) => { const t = top(s), b = bot(s), yc = (t + b) / 2, hb = Math.max(1e-4, (t - b) / 2), q = clamp((h - yc) / hb, -1, 1), n = q >= 0 ? F.nU : F.nL, th = Math.acos(clamp(Math.sign(q) * Math.pow(Math.abs(q), n / 2), -1, 1)); return side > 0 ? th : 2 * Math.PI - th; };
    const thX = (s, x) => { const q = clamp(Math.abs(x) / Math.max(1e-4, hw(s)), 0, 1), th = Math.asin(Math.pow(q, F.nU / 2)); return x >= 0 ? th : 2 * Math.PI - th; };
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
    const R = ring.length;
    secs.forEach((sc, j) => {
      const f0 = sc.f0 || 0, f1 = sc.f1 === undefined ? 1 : sc.f1, v = j / (secs.length - 1);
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
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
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
    const TW = 1024, TH = 4096, cv = document.createElement('canvas'); cv.width = TW; cv.height = TH; const g = cv.getContext('2d');
    const X = th => th / (2 * Math.PI) * TW, Y = s => TH * (1 - s / FU.L);
    const side = (s, h, sd) => [X(FU.thH(s, h, sd)), Y(s)], plan = (s, x) => [X(FU.thX(s, x)), Y(s)];
    const poly = (pts, map, col, fill = true) => { g.beginPath(); for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; for (let t = 0; t < 1; t += 0.125) { const [px, py] = map(lerp(a[0], b[0], t), lerp(a[1], b[1], t)); k || t ? g.lineTo(px, py) : g.moveTo(px, py); } } g.closePath(); if (fill) { g.fillStyle = col; g.fill(); } else { g.strokeStyle = col; g.stroke(); } };
    // horizontal band between two height lines on both sides (wraps under the belly when lo is below the section)
    const band = (s0, s1, lo, hi, col) => { g.fillStyle = col; for (let y = Math.floor(Y(s1)); y <= Math.ceil(Y(s0)); y++) { const s = FU.L * (1 - y / TH); if (s < s0 || s > s1) continue; const l = lo(s), u = hi(s); if (u <= l) continue; const a = X(FU.thH(s, u, 1)), b = X(FU.thH(s, l, 1)); g.fillRect(a, y, b - a + 0.5, 1.6); g.fillRect(TW - b, y, b - a + 0.5, 1.6); } };
    g.fillStyle = L.body; g.fillRect(0, 0, TW, TH);
    L.bands.forEach(b => band(...b));
    // panel seams (frames every ~0.5 m) and a lap joint line
    g.fillStyle = 'rgba(40,46,56,0.07)'; for (let s = 2; s < FU.L - 1; s += 0.508) g.fillRect(0, Y(s), TW, 1.2);
    g.strokeStyle = 'rgba(40,46,56,0.10)'; g.lineWidth = 1.5; for (const sd of [1, -1]) { g.beginPath(); for (let s = 3; s < FU.L - 6; s += 0.5) { const [px, py] = side(s, L.lap, sd); s === 3 ? g.moveTo(px, py) : g.lineTo(px, py); } g.stroke(); }
    // cabin windows: real 20-inch pitch, rounded
    g.fillStyle = '#121720';
    for (const sd of [1, -1]) for (let s = L.win[0]; s <= L.win[1]; s += L.win[2]) {
      if (L.gaps.some(([a, b]) => s > a && s < b)) continue;
      const [cx, cy] = side(s, L.winH, sd), hgt = Math.abs(X(FU.thH(s, L.winH + 0.17, sd)) - X(FU.thH(s, L.winH - 0.17, sd))) / 2, wid = 0.115 * TH / FU.L;
      g.beginPath(); g.roundRect ? g.roundRect(cx - hgt, cy - wid, hgt * 2, wid * 2, Math.min(hgt, wid) * 0.9) : g.rect(cx - hgt, cy - wid, hgt * 2, wid * 2); g.fill();
    }
    // doors, overwing exits, cargo doors (outlines, as painted on the real skin)
    g.lineWidth = 2.2;
    for (const sd of [1, -1]) for (const [s0, s1, h0, h1, col] of L.doors) { poly([[s0, h0], [s1, h0], [s1, h1], [s0, h1]], (a, b) => side(a, b, sd), col || 'rgba(70,78,90,0.8)', false); }
    // flight deck windows: W1 is placed in plan view (on the sloping nose), W2/W3 in side view
    for (const w of L.w1) for (const sd of [1, -1]) poly(w.map(([s, x]) => [s, x * sd]), plan, '#0e131b');
    for (const w of L.w23) for (const sd of [1, -1]) poly(w, (a, b) => side(a, b, sd), '#0e131b');
    // titles: drawn along the fuselage, readable from both sides
    if (L.title) for (const sd of [1, -1]) {
      const [cx, cy] = side(L.title.s, L.title.h, sd), px = L.title.size * TH / FU.L;
      g.save(); g.translate(cx, cy); g.rotate(sd > 0 ? -Math.PI / 2 : Math.PI / 2); if (sd > 0 ? L.flipR : L.flipL) g.scale(-1, 1);
      g.fillStyle = L.title.col; g.font = `800 ${px}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.scale(1, Math.abs(X(FU.thH(L.title.s, L.title.h + 0.3, sd)) - X(FU.thH(L.title.s, L.title.h - 0.3, sd))) / (0.6 * TH / FU.L)); if (L.title.track) g.letterSpacing = L.title.track; g.fillText(L.title.text, 0, 0); g.restore(); g.restore();
    }
    // APU exhaust + tail cone
    g.fillStyle = L.cone; g.fillRect(0, 0, TW, Y(FU.L - 0.35));
    const t = new THREE.CanvasTexture(cv); t.anisotropy = maxAniso; return t;
  }
  function wingTex(base, le) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const g = cv.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 512, 256);
    g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, 0, 230, 256); // lower surface a touch darker
    g.fillStyle = le; g.fillRect(226, 0, 60, 256);              // bare-metal leading edge
    g.fillStyle = 'rgba(30,34,40,0.10)'; for (const u of [0.18, 0.33, 0.67, 0.8, 0.9]) g.fillRect(u * 512, 0, 1.5, 256); for (let v = 0; v < 256; v += 21) g.fillRect(0, v, 512, 1);
    const t = new THREE.CanvasTexture(cv); t.anisotropy = 8; return t;
  }
  function emblem(draw, w, h) { const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round(512 * h / w); const g = cv.getContext('2d'); draw(g, cv.width, cv.height); const t = new THREE.CanvasTexture(cv); return note(new THREE.MeshPhongMaterial({ map: t, transparent: true, side: DS, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, emissive: em, shininess: 60, specular: 0x2c2c2c })); }

  function buildAirliner(sp) {
    const grp = new THREE.Group(), pp = { flaps: [], ail: [], spl: [], elev: [], fans: [], gear: [], rev: [] };
    const FU = fuselage(sp.fus), z0 = sp.fus.z0, y0 = sp.fus.y0;
    const ft = paintFuse(FU, sp.livery);
    grp.add(new THREE.Mesh(FU.g, paint(0xffffff, { map: ft })));
    const wt = wingTex(sp.wingCol, '#e9ebee'), wingM = flexify(paint(0xffffff, { map: wt, shininess: 40 })), flapM = flexify(paint(0xb9bec5, { shininess: 40 })), splM = flexify(paint(0xc3c8ce, { shininess: 40 }));
    const W = sp.wing, tanD = Math.tan(W.dih * D2R);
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
      // flap track fairings ("canoes")
      for (const x of W.canoes) { const c = TE(x) - LE(x), len = c * 0.95; const cn = new THREE.Mesh(lathe([[0, 0.02], [0.25, 0.14], [0.55, 0.2], [0.85, 0.15], [1, 0.03]].map(p => [p[0] * len, p[1] * (0.7 + c * 0.08)]), 14), flapM); cn.scale.set(0.75, 1.1, 1); cn.position.set(x * sd, wy(x) - TC(x) * c * 0.25, LE(x) + c * 0.55); grp.add(cn); }
      // engine
      const E = sp.eng, ex = E.x * sd;
      const lip = new THREE.Mesh(rings(E.rings.slice(0, E.lipN + 1), 2, E.nL), chrome); lip.position.set(ex, E.y, E.z); grp.add(lip);
      // fan cowl + translating thrust-reverser sleeve (slides aft ~0.6 m to uncover the cascades)
      const si = E.rings.findIndex(r => r[0] > 1.4 && r[0] < 1.8), cm = paint(E.col);
      const cowl = new THREE.Mesh(rings(E.rings.slice(E.lipN, si + 1), 2, E.nL), cm); cowl.position.set(ex, E.y, E.z); grp.add(cowl);
      const sleeve = new THREE.Mesh(rings(E.rings.slice(si), 2, E.nL), cm); sleeve.position.set(ex, E.y, E.z); sleeve.userData.z0 = E.z; grp.add(sleeve); pp.rev.push(sleeve);
      const rr = E.rings[si], casc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.62, 40, 1, true).rotateX(Math.PI / 2), paint(0x23262b, { shininess: 10 }));
      casc.scale.set(rr[3] * 0.97, (rr[1] - rr[2]) / 2 * 0.97, 1); casc.position.set(ex, E.y + (rr[1] + rr[2]) / 2, E.z + rr[0] + 0.31); grp.add(casc);
      const core = new THREE.Mesh(lathe(E.core), paint(0x8b9098, { shininess: 30 })); core.position.set(ex, E.y + E.coreY, E.z); grp.add(core);
      const plug = new THREE.Mesh(lathe(E.plug), paint(0x3a3d43, { shininess: 20 })); plug.position.set(ex, E.y + E.coreY, E.z); grp.add(plug);
      const fan = new THREE.Group(); fan.position.set(ex, E.y + E.fanY, E.z + E.fanZ); grp.add(fan);
      add(fan, new THREE.CircleGeometry(E.fanR, 32), dark, 0, 0, 0.05).rotation.y = Math.PI;
      const bladeG = new THREE.BoxGeometry(0.16, E.fanR * 0.78, 0.02); bladeG.translate(0, E.fanR * 0.5, 0);
      const bladeM = paint(0x6f747c, { shininess: 80, specular: 0x555555 });
      for (let k = 0; k < 24; k++) { const b = new THREE.Mesh(bladeG, bladeM); b.rotation.z = k * Math.PI / 12; b.rotateY(0.55); fan.add(b); }
      const spin = add(fan, new THREE.ConeGeometry(E.fanR * 0.32, E.fanR * 0.7, 20), paint(0x2a2d33, { shininess: 90 }), 0, 0, -E.fanR * 0.3); spin.rotation.x = -Math.PI / 2;
      add(fan, new THREE.CircleGeometry(0.05, 8), paint(0xffffff), 0, E.fanR * 0.12, -E.fanR * 0.5).rotation.y = Math.PI; // spinner marking: shows rotation
      pp.fans.push(fan);
      if (E.chine) { const ch = add(grp, new THREE.BoxGeometry(0.02, 0.24, 0.9), paint(E.col), ex - sd * 0.62, E.y + 0.66, E.z + 0.95); ch.rotation.z = sd * 0.75; }
      const pyl = new THREE.Mesh(ext(E.pylon, 0.36), wingM); pyl.rotation.y = -Math.PI / 2; pyl.position.x = ex + 0.18; grp.add(pyl);
    }
    // horizontal tail
    const HT = sp.htail, hLE = pl(HT.X, HT.le), hTE = pl(HT.X, HT.te), htan = Math.tan(HT.dih * D2R);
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
    const tailM = paint(sp.tailCol, { shininess: 70 });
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
    const bf = add(grp, new THREE.SphereGeometry(1, 28, 16), paint(sp.fairCol), 0, sp.fair[1], sp.fair[2]); bf.scale.set(sp.fair[0], sp.fair[3], sp.fair[4]);
    // antennas and lights
    for (const [s, up] of sp.antennas) { const h = up ? FU.top(s) : FU.bot(s); const a = add(grp, ext([[0, 0], [0.32, 0], [0.42, 0.26], [0.34, 0.26]], 0.03), dark, -0.015, y0 + h, z0 + s); a.rotation.y = -Math.PI / 2; if (!up) a.scale.y = -1; }
    // landing gear (sizes from the flight model's contact points)
    sp.gear.forEach(gd => {
      const gg = new THREE.Group(); const top = gd.nose ? sp.gearTopN : sp.gearTopM; gg.position.set(gd.o.x, top, gd.o.z); grp.add(gg);
      const r = gd.nose ? sp.wheelN : sp.wheelM, len = top - gd.o.y - r;
      add(gg, new THREE.CylinderGeometry(gd.nose ? 0.11 : 0.16, gd.nose ? 0.11 : 0.16, len * 0.62, 12), chrome, 0, -len * 0.31, 0);
      const sl = new THREE.Group(); gg.add(sl); const wheels = []; // piston, axle and wheels slide up as the oleo compresses
      add(sl, new THREE.CylinderGeometry(gd.nose ? 0.08 : 0.12, gd.nose ? 0.08 : 0.12, len * 0.5, 12), paint(0xe9ecef, { shininess: 120, specular: 0x999999 }), 0, -len * 0.72, 0);
      const brace = add(gg, new THREE.CylinderGeometry(0.06, 0.06, len * 0.85, 8), metal, gd.nose ? 0 : (gd.o.x > 0 ? 0.45 : -0.45), -len * 0.38, gd.nose ? 0.42 : 0); brace.rotation[gd.nose ? 'x' : 'z'] = gd.nose ? -0.5 : (gd.o.x > 0 ? 0.35 : -0.35);
      const tl = add(sl, new THREE.BoxGeometry(0.05, len * 0.25, 0.28), metal, 0, -len * 0.75, gd.nose ? -0.15 : 0.16); // torque links
      const tyre = new THREE.CylinderGeometry(r, r, gd.nose ? 0.24 : 0.36, 22); tyre.rotateZ(Math.PI / 2);
      const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, gd.nose ? 0.26 : 0.38, 16); hub.rotateZ(Math.PI / 2);
      add(sl, new THREE.CylinderGeometry(0.06, 0.06, gd.nose ? 0.7 : 1.05, 8).rotateZ(Math.PI / 2), metal, 0, -len, 0);
      const hubM = paint(0xbfc3c9, { shininess: 70 }), spoke = new THREE.BoxGeometry(gd.nose ? 0.27 : 0.39, r * 0.9, 0.06);
      for (const dx of gd.nose ? [-0.2, 0.2] : [-0.36, 0.36]) { const wg = new THREE.Group(); wg.position.set(dx, -len, 0); sl.add(wg); add(wg, tyre, rubber); add(wg, hub, hubM); add(wg, spoke, dark); wheels.push(wg); }
      if (!gd.nose && sp.mainDoors) add(gg, new THREE.BoxGeometry(0.05, len * 0.8, 1.2), paint(sp.livery.body2 || 0xf3f4f6), (gd.o.x > 0 ? 0.62 : -0.62), -len * 0.45, 0);
      if (gd.nose) add(gg, new THREE.SphereGeometry(0.07, 8, 6), paint(0xffffff, { emissive: 0x555555 }), 0, -len * 0.3, -0.25); // taxi light
      gg.userData = { nose: gd.nose, x: gd.o.x, fwd: sp.noseFwd, slide: sl, wheels, r, stroke: gd.stroke }; pp.gear.push(gg);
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
    fus: { z0: -18.65, y0: -2.0, nU: 2.05, nL: 2.35, st: [
      [0, 1.55, 1.55, 0], [0.1, 1.86, 1.2, 0.3], [0.35, 2.06, 0.95, 0.5], [0.9, 2.3, 0.63, 0.7], [1.25, 2.5, 0.43, 0.88], [1.9, 2.8, 0.26, 1.1],
      [2.25, 2.99, 0.19, 1.19], [3.0, 3.32, 0.07, 1.43], [3.6, 3.54, 0.01, 1.58], [4.8, 3.82, 0, 1.8], [6.1, 3.96, 0, 1.88], [8.3, 4.0, 0, 1.88],
      [24.8, 4.0, 0, 1.88], [27.5, 4.0, 0.29, 1.86], [28.7, 4.0, 0.47, 1.84], [30.1, 4.0, 0.74, 1.74], [31.3, 4.0, 1.0, 1.64], [32.8, 3.99, 1.35, 1.42],
      [33.7, 3.98, 1.58, 1.28], [35.4, 3.97, 2.07, 0.86], [35.8, 3.96, 2.17, 0.74], [37.2, 3.94, 2.5, 0.3], [38.05, 3.9, 2.72, 0.12]] },
    livery: { body: '#f4f5f7', cone: '#2a2f38', lap: 1.55, winH: 2.38, win: [6.0, 31.0, 0.508], gaps: [[15.9, 18.6], [26.9, 27.2]], flipR: true, flipL: true,
      bands: [
        [0, 38.1, s => -1, s => (s < 5 ? 0.55 + s * 0.12 : s < 24 ? 1.15 + (s - 5) * 0.004 : 1.23 + Math.pow((s - 24) / 14, 1.8) * 2.9), '#14294b'],
        [2, 38.1, s => (s < 5 ? 0.55 + s * 0.12 : s < 24 ? 1.15 + (s - 5) * 0.004 : 1.23 + Math.pow((s - 24) / 14, 1.8) * 2.9), s => 0.09 + (s < 5 ? 0.55 + s * 0.12 : s < 24 ? 1.15 + (s - 5) * 0.004 : 1.23 + Math.pow((s - 24) / 14, 1.8) * 2.9), '#e2552f'],
        [33.0, 38.1, s => 3.2 - (s - 33) * 0.05, s => 9, '#14294b']],
      doors: [[4.3, 5.15, 1.42, 3.27], [31.55, 32.4, 1.38, 3.25], [16.55, 17.05, 2.05, 3.05], [17.6, 18.1, 2.05, 3.05], [8.0, 9.2, 0.16, 0.97, 'rgba(255,255,255,0.35)'], [27.5, 28.7, 0.62, 1.5, 'rgba(255,255,255,0.35)']],
      w1: [[[1.3, 0.06], [1.55, 0.6], [2.0, 0.72], [1.92, 0.06]]],
      w23: [[[1.85, 2.42], [2.55, 2.47], [2.55, 2.92], [2.0, 2.7]], [[2.68, 2.5], [3.25, 2.78], [3.25, 3.2], [2.68, 3.0]]],
      title: { text: 'NORTHWIND', s: 11.6, h: 3.1, size: 0.62, col: '#14294b', track: '6px' } },
    wingCol: '#c4c9cf', tailCol: 0x14294b, fairCol: 0xc9ced4,
    wing: { X: [0.9, 1.96, 5.62, 17.16], le: [-4.44, -3.7, -1.16, 4.82], te: [2.69, 2.69, 2.69, 6.34], tc: [0.14, 0.135, 0.115, 0.095], y: -1.32, dih: 6,
      stations: [0.9, 1.96, 3.8, 5.62, 8.5, 11.0, 14.0, 16.4, 17.16], ail: [11.75, 15.85], ailF: 0.25,
      flaps: [[2.0, 5.55, 0.7], [5.75, 11.55, 0.72]], spoilers: [[2.3, 3.8], [3.9, 5.4], [6.1, 7.4], [7.5, 8.8], [8.9, 10.1], [10.2, 11.4]], splF: 0.56,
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
    fair: [2.05, -1.62, -0.4, 0.55, 6.3], antennas: [[9, true], [14, true], [7, false], [22, false]], beaconS: 15,
    gear: PLANES.b738.gear, gearTopN: -1.75, gearTopM: -1.0, wheelN: 0.34, wheelM: 0.565, mainDoors: false, noseFwd: true
  });

  // ---- Airbus A320-200 class (Airbus A320 Aircraft Characteristics): 37.57 m long, 3.95 m wide x 4.14 m tall fuselage,
  // 34.10 m span (35.80 m with sharklets), 12.64 m wheelbase, 7.59 m track, nose gear ~5.07 m behind the nose. Nose at z = -16.7.
  MODELS.a320 = buildAirliner({
    fus: { z0: -16.7, y0: -2.07, nU: 2.0, nL: 2.15, st: [
      [0, 1.75, 1.75, 0], [0.12, 2.15, 1.3, 0.4], [0.45, 2.46, 0.92, 0.68], [1.0, 2.82, 0.56, 1.0], [1.7, 3.17, 0.3, 1.29], [2.4, 3.49, 0.14, 1.53],
      [3.3, 3.79, 0.04, 1.74], [4.6, 4.03, 0, 1.91], [6.0, 4.12, 0, 1.97], [7.5, 4.14, 0, 1.975], [26.0, 4.14, 0, 1.975], [28.0, 4.14, 0.22, 1.95],
      [30.0, 4.13, 0.62, 1.82], [32.0, 4.1, 1.12, 1.56], [34.0, 4.02, 1.68, 1.16], [36.0, 3.86, 2.25, 0.66], [37.45, 3.62, 2.7, 0.22]] },
    livery: { body: '#f5f6f8', body2: 0xf5f6f8, cone: '#9aa0a8', lap: 1.6, winH: 2.45, win: [5.6, 30.0, 0.533], gaps: [[14.2, 16.1]], flipR: true, flipL: true,
      bands: [
        [0, 37.5, s => -1, s => 0.95, '#d4d8de'],
        [9, 37.5, s => (s < 22 ? 0.55 + (s - 9) * 0.02 : 0.81 + Math.pow((s - 22) / 15.5, 1.6) * 3.4), s => (s < 22 ? 0.92 + (s - 9) * 0.035 : 1.375 + Math.pow((s - 22) / 15.5, 1.5) * 2.9), '#ffc21a'],
        [32.5, 37.5, s => 3.4, s => 9, '#ffc21a']],
      doors: [[3.6, 4.45, 1.45, 3.3], [32.3, 33.15, 1.45, 3.3], [14.55, 15.05, 2.15, 3.1], [15.45, 15.95, 2.15, 3.1], [7.6, 9.4, 0.15, 1.25, 'rgba(120,126,136,0.5)'], [24.8, 26.6, 0.2, 1.3, 'rgba(120,126,136,0.5)']],
      w1: [[[1.25, 0.05], [1.4, 0.66], [2.05, 0.72], [1.95, 0.05]]],
      w23: [[[1.55, 2.55], [2.25, 2.52], [2.25, 3.18], [1.75, 3.0]], [[2.38, 2.53], [2.9, 2.55], [2.9, 3.35], [2.38, 3.33]]],
      title: { text: 'BUTTER AIR', s: 10.8, h: 3.2, size: 0.62, col: '#23262c', track: '5px' } },
    wingCol: '#c6cad0', tailCol: 0xffc21a, fairCol: 0xd4d8de,
    wing: { X: [0.9, 1.98, 6.3, 17.05], le: [-4.36, -3.8, -1.55, 4.04], te: [2.6, 2.6, 2.6, 5.54], tc: [0.15, 0.145, 0.12, 0.105], y: -1.38, dih: 5.1,
      stations: [0.9, 1.98, 4.0, 6.3, 9.0, 12.0, 14.5, 16.4, 17.05], ail: [12.2, 15.9], ailF: 0.24,
      flaps: [[2.05, 6.2, 0.7], [6.4, 12.0, 0.72]], spoilers: [[2.4, 4.1], [4.2, 6.0], [6.6, 8.0], [8.1, 9.6], [9.7, 11.3]], splF: 0.56,
      canoes: [4.3, 8.6, 10.9, 12.6] },
    winglet: { r: 0.42, cant: 10, h: 2.15, c0: 1.3, c1: 0.42, dz0: 0.2, sweep: 1.75 },
    eng: { x: 5.75, y: -1.91, z: -6.2, nL: 2.0, lipN: 3, col: 0xf3f4f6, chine: false, fanR: 0.84, fanZ: 0.36, fanY: 0, coreY: 0,
      rings: [[0.36, 0.82, -0.82, 0.82], [0.06, 0.9, -0.9, 0.9], [0, 0.96, -0.96, 0.96], [0.06, 1.03, -1.03, 1.03], [0.3, 1.08, -1.08, 1.08], [1.5, 1.09, -1.09, 1.09], [2.6, 1.02, -1.02, 1.02], [3.6, 0.82, -0.82, 0.82], [4.25, 0.62, -0.62, 0.62], [4.3, 0.58, -0.58, 0.58]],
      core: [[3.8, 0.56], [4.3, 0.52]], plug: [[4.0, 0.4], [4.4, 0.36], [4.8, 0.18], [5.0, 0.04]],
      pylon: [[-5.0, -0.86], [-2.0, -0.86], [1.2, -1.12], [1.8, -1.02], [-0.5, -0.62], [-4.4, -0.56]] },
    htail: { X: [0.4, 1.2, 6.22], le: [14.35, 14.9, 17.75], te: [18.3, 18.55, 19.25], y: 0.95, dih: 6, elev: [1.3, 6.0], elevF: 0.3 },
    vtail: { y: 2.07, H: [-0.3, 0, 0.4, 0.9, 1.3, 3.0, 5.6, 5.95, 6.1], le: [10.6, 11.0, 12.2, 12.9, 13.3, 14.45, 16.2, 16.6, 17.0], te: [17.45, 17.5, 17.55, 17.6, 17.65, 17.85, 18.1, 18.15, 18.2], tc: [0.05, 0.06, 0.075, 0.09, 0.1, 0.11, 0.1, 0.1, 0.1],
      rud: { h: [0.35, 5.6], z: [16.0, 17.62] } },
    finArt: { w: 2.2, h: 2.2, h0: 3.0, f: 0.45, mat: emblem((g, w, h) => { // a pat of butter: rounded block with a highlight
      g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect ? g.roundRect(w * 0.12, h * 0.3, w * 0.76, h * 0.42, w * 0.1) : g.rect(w * 0.12, h * 0.3, w * 0.76, h * 0.42); g.fill();
      g.fillStyle = '#ffc21a'; g.beginPath(); g.roundRect ? g.roundRect(w * 0.2, h * 0.38, w * 0.6, h * 0.26, w * 0.06) : g.rect(w * 0.2, h * 0.38, w * 0.6, h * 0.26); g.fill(); }, 2.2, 2.2) },
    fair: [2.15, -1.75, -0.6, 0.6, 6.0], antennas: [[8, true], [13, true], [6, false], [21, false]], beaconS: 14,
    gear: PLANES.a320.gear, gearTopN: -1.85, gearTopM: -1.05, wheelN: 0.38, wheelM: 0.585, mainDoors: true, noseFwd: true
  });

  // ---- Cessna 172S-class: 8.28 m long, 11.0 m span high wing with struts, fixed gear with wheel pants, 1.93 m prop
  MODELS.c172 = (() => {
    const grp = new THREE.Group(), pp = { flaps: [], ail: [], spl: [], elev: [], fans: [], gear: [] };
    const white = mat(0xf5f5f2), blue = mat(0x1f4fa0), yel = mat(0xf2b705), wingM = mat(0xf1f1ee);
    const prof = [[-2.25, 0.05], [-2.15, 0.33], [-1.9, 0.5], [-1.4, 0.6], [-0.9, 0.66], [0.6, 0.66], [1.4, 0.6], [2.6, 0.45], [4.0, 0.3], [5.3, 0.18], [5.95, 0.1]];
    const tex = fuseTexture({ Z0: -2.25, Z1: 5.95, body: '#f6f6f3', belly: '#f6f6f3', cheat: '#1f4fa0', cheatU: 0.30, winU: 0.20, wz: [0, 0], wp: 9, ww: 1, wh: 1, doors: [], panel: 0.8,
      cockpit: (g, cx, cy) => { g.fillStyle = '#f2b705'; for (const u of [0.335, 0.645]) g.fillRect(cx(u), cy(5.6), cx(0.012), cy(-1.8) - cy(5.6)); } });
    const fus = body(prof, 10, tex, note(new THREE.MeshLambertMaterial({ map: tex, emissive: em, side: DS })), 0.82, 1.12); grp.add(fus);
    // cabin glazing: windshield, side windows, rear window
    const ws = add(grp, new THREE.BoxGeometry(0.98, 0.02, 0.9), glass, 0, 0.58, -1.1); ws.rotation.x = -0.75;
    for (const s of [-1, 1]) { const sw = add(grp, new THREE.BoxGeometry(0.02, 0.42, 1.4), glass, s * 0.545, 0.42, -0.15); sw.rotation.z = s * 0.12; const rw = add(grp, new THREE.BoxGeometry(0.02, 0.3, 0.6), glass, s * 0.5, 0.42, 0.95); rw.rotation.z = s * 0.15; }
    add(grp, new THREE.BoxGeometry(0.7, 0.02, 0.7), glass, 0, 0.62, 1.05).rotation.x = 0.45;
    // high wing: constant-chord inboard, tapered outboard, 1.73° dihedral; Fowler flaps + ailerons; lift struts
    const semi = 5.5, c0 = 1.63, wgeo = ext([[0, -0.55], [2.5, -0.55], [semi, -0.4], [semi, 0.72], [2.5, 1.08], [0, 1.08]], 0.16); wgeo.rotateX(Math.PI / 2); wgeo.translate(0, 0.08, 0);
    for (const s of [-1, 1]) {
      const wg = new THREE.Group(); wg.position.set(s * 0.05, 0.86, 0); wg.rotation.z = s * 1.73 * D2R; wg.scale.x = s; grp.add(wg);
      add(wg, wgeo, wingM);
      hinged(wg, 0.55, 1.1, 2.55, 1.1, 0.42, 0.06, wingM, pp.flaps);
      hinged(wg, 2.7, 1.07, 5.2, 0.75, 0.36, 0.05, wingM, pp.ail);
      add(wg, new THREE.BoxGeometry(0.4, 0.04, 0.14), yel, semi - 0.15, 0.06, -0.48);
      const st = add(grp, new THREE.CylinderGeometry(0.035, 0.035, 2.3, 6), metal, s * 1.55, 0.18, 0.05); st.rotation.z = s * -1.12;
    }
    // tail
    const hgeo = ext([[0, 0], [1.73, 0.25], [1.73, 0.95], [0, 1.15]], 0.07); hgeo.rotateX(Math.PI / 2);
    for (const s of [-1, 1]) { const tg = new THREE.Group(); tg.position.set(s * 0.1, 0.1, 4.75); tg.scale.x = s; grp.add(tg); add(tg, hgeo, white); hinged(tg, 0.05, 1.17, 1.7, 0.97, 0.42, 0.05, white, pp.elev); }
    const fin = add(grp, ext([[-1.3, 0], [-0.4, 0.25], [0.55, 1.45], [1.05, 1.45], [0.95, 0]], 0.06), white); fin.rotation.y = -Math.PI / 2; fin.position.set(0.03, 0.15, 4.9);
    add(grp, new THREE.BoxGeometry(0.07, 0.12, 0.9), blue, 0, 1.05, 5.55);
    const rh = new THREE.Group(); rh.position.set(0, 0.15, 5.85); grp.add(rh); add(rh, new THREE.BoxGeometry(0.05, 1.45, 0.42), white, 0, 0.72, 0.2); pp.rud = rh;
    // fixed gear: spring-steel main legs with wheel pants, nose strut
    PLANES.c172.gear.forEach(gd => {
      const gg = new THREE.Group(); grp.add(gg);
      if (gd.nose) { gg.position.set(0, -0.35, gd.o.z); add(gg, new THREE.CylinderGeometry(0.04, 0.04, 0.6, 8), metal, 0, -0.3, 0); }
      else { const leg = add(grp, new THREE.BoxGeometry(0.05, 0.03, 1.0), metal, gd.o.x * 0.62, -0.75, gd.o.z); leg.rotation.y = Math.PI / 2; leg.rotation.x = 0; leg.rotation.z = (gd.o.x > 0 ? -1 : 1) * 0.55; gg.position.set(gd.o.x, 0, gd.o.z); }
      const r = gd.nose ? 0.17 : 0.2, wy = gd.o.y + r - (gd.nose ? -0.35 : 0);
      const wgeo2 = new THREE.CylinderGeometry(r, r, 0.13, 16); wgeo2.rotateZ(Math.PI / 2); add(gg, wgeo2, rubber, 0, gd.nose ? gd.o.y + r + 0.35 : gd.o.y + r, 0);
      const pant = add(gg, new THREE.SphereGeometry(0.3, 12, 8), white, 0, (gd.nose ? gd.o.y + r + 0.35 : gd.o.y + r) + 0.04, 0.02); pant.scale.set(0.5, 0.75, 1.55);
      gg.userData = { nose: gd.nose, x: gd.o.x, fixed: true, base: gg.position.y, stroke: gd.stroke }; pp.gear.push(gg);
    });
    // propeller: spinner + two blades, replaced by a disc when spinning fast
    const prop = new THREE.Group(); prop.position.set(0, 0.02, -2.3); grp.add(prop);
    add(prop, new THREE.ConeGeometry(0.15, 0.4, 14), white, 0, 0, -0.1).rotation.x = -Math.PI / 2;
    const blades = new THREE.Group(); prop.add(blades);
    for (const s of [-1, 1]) { const b = add(blades, new THREE.BoxGeometry(0.11, 0.92, 0.03), dark, 0, s * 0.5, 0); b.rotation.y = s * 0.3; const tipm = add(blades, new THREE.BoxGeometry(0.11, 0.08, 0.035), yel, 0, s * 0.92, 0); }
    const disc = add(prop, new THREE.CircleGeometry(0.97, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.18, side: DS, depthWrite: false }));
    pp.prop = { blades, disc };
    glowPt(grp, 0xff2a1a, -5.53, 1.06, -0.52, 0.18); glowPt(grp, 0x2aff55, 5.53, 1.06, -0.52, 0.18); // wingtip fairings
    pp.strobe = [glowPt(grp, 0xffffff, -5.55, 1.08, -0.4, 0.5), glowPt(grp, 0xffffff, 5.55, 1.08, -0.4, 0.5)];
    pp.beacon = glowPt(grp, 0xff2a1a, 0, 1.62, 5.55, 0.25);
    pp.landing = glowPt(grp, 0xfff6dd, -1.6, 0.86, -0.6, 0.35);
    return { grp, parts: pp };
  })();
  for (const id of PLANE_IDS) { const m = MODELS[id]; m.grp.visible = false; plane.add(m.grp); m.grp.traverse(o => { if (o.isMesh) o.castShadow = true; }); }
}
plane.rotation.order = 'YXZ';
export function showModel(id) { for (const k of PLANE_IDS) MODELS[k].grp.visible = k === id; parts = MODELS[id].parts; FLEXT.semi.value = id === 'a320' ? 17.05 : 17.16; }
export function setNight(dark) { for (const m of emissives) m.emissive.setHex(dark ? 0x2b303b : 0); for (const g of glows) { g.m.uniforms.size.value = dark ? g.night : g.day; g.m.uniforms.minPx.value = dark ? 3 : 2; } }
// a still copy for the apron: no lights, no wing flex, struts loaded
export function parkedCopy(id) {
  const g = MODELS[id].grp.clone(true); g.visible = true; g.userData = { parked: true }; const rm = [];
  g.traverse(o => { if (o.isPoints) rm.push(o); if (o.isMesh) { o.castShadow = false; if (o.material.customProgramCacheKey && o.material.customProgramCacheKey() === 'flex') { const m2 = o.material.clone(); m2.onBeforeCompile = () => {}; m2.customProgramCacheKey = () => 'noflex'; o.material = m2; } } });
  rm.forEach(o => o.parent.remove(o));
  g.traverse(o => { if (o.userData && o.userData.slide) { const sl = o.children.find(c => c.isGroup); if (sl) sl.position.y = (o.userData.stroke || 0.4) * 0.5; } });
  return g;
}
