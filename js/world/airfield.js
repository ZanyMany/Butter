// The airfield itself: pavement, paint, signs, lights' fittings, apron, terminal and everything standing on it.
// Pavement is worked out per pixel in world space, so slabs, joints, tyre marks and stains stay sharp at any distance and every piece matches
// its neighbours. Paint is real geometry near the camera and fades into a mip-mapped picture of the same markings far away, so it never flickers.
import THREE from '../three.js';
import { clamp, lerp } from '../core/math.js';
import { RW, AIM } from '../core/sim.js';
import { canvas, texture, merge, at } from './noise.js';

export const TAXI = 140, HOLD = 90;
// ---- markings of a 45 m precision runway. d is the distance from the landing threshold, both ends are painted.
export function markings(RL) {
  const out = [], both = (x0, x1, d0, d1) => { out.push([x0, x1, d0, d1], [-x1, -x0, RL - d1, RL - d0]); }, pair = (x0, x1, d0, d1) => { both(x0, x1, d0, d1); both(-x1, -x0, d0, d1); };
  for (let i = 0; i < 6; i++) pair(2.7 + i * 3.4, 4.5 + i * 3.4, 6, 36);                     // threshold: twelve stripes
  both(-22, 22, 0, 1.8);                                                                      // threshold bar
  for (let d = 92; d < RL - 105; d += 50) out.push([-0.45, 0.45, d, Math.min(d + 30, RL - 92)]); // centreline
  out.push([-22.05, -21.15, 0, RL], [21.15, 22.05, 0, RL]);                                    // side stripes
  pair(9, 17, AIM - 25, AIM + 25);                                                            // aiming point
  for (const [d, n] of [[150, 3], [470, 2], [620, 2], [770, 1], [920, 1]]) if (d < RL / 2 - 80) for (let q = 0; q < n; q++) pair(9 + q * 3.3, 10.8 + q * 3.3, d, d + 22.5); // touchdown zone
  return out;
}
const digits = (txt, px = 512) => { const [cv, g] = canvas(px, px); g.fillStyle = '#fff'; g.font = `800 ${px * 0.62}px Archivo, "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.save(); g.translate(px / 2, px / 2); g.scale(1, 1.45); g.fillText(txt, 0, px * 0.02); g.restore(); return cv; };

// ---- shared shader pieces
const HEAD = `varying vec3 wP; uniform sampler2D nT, gT; uniform float RLn, slab, joint, rub, soft;
  float line1(float v, float w){ float f = abs(fract(v + 0.5) - 0.5), a = fwidth(v) + 1e-5; return (1.0 - smoothstep(w, w + a * 1.4, f)) * clamp(w / a, 0.0, 1.0); }
  float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float tyre(vec2 p){ // rubber: many thin streaks each side of the centreline, densest around both touchdown zones
    float d = -p.y, ax = abs(p.x), e = min(d, RLn - d), z = exp(-pow((e - 420.0) / 250.0, 2.0)) + 0.25 * exp(-pow((e - 800.0) / 420.0, 2.0)) + 0.05;
    float a = texture2D(nT, vec2(p.x * 0.31, p.y * 0.0011)).r, b = texture2D(nT, vec2(p.x * 0.083 + 0.4, p.y * 0.0031 + 0.2)).g, c = texture2D(gT, vec2(p.x * 0.23, p.y * 0.012)).r;
    float gear = exp(-pow((ax - 4.3) / 1.6, 2.0)) + 0.16 * exp(-pow(ax / 1.1, 2.0));
    return clamp(gear * z * smoothstep(0.30, 0.74, a * 0.62 + b * 0.38) * (0.55 + c * 0.9) * 1.25, 0.0, 0.8) * rub; }
`;
// Standing water: puddles gather in the low spots, and both they and the damp surface around them show the scene upside down
const WETLOOK = k => `if (mirOn > 0.5) { vec2 p = wP.xz; vec3 V = normalize(cameraPosition - wP); float dist = length(cameraPosition - wP), pool = smoothstep(0.50, 0.66, texture2D(nT, p / 47.0 + 0.17).r * 0.75 + texture2D(nT, p / 12.0).g * 0.25), fr = 0.05 + 0.95 * pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
  vec2 rip = (vec2(texture2D(nT, p / 3.1 + rainT * 0.21).r, texture2D(nT, p.yx / 2.7 - rainT * 0.17).r) - 0.5) * mix(0.05, 0.014, pool) / (1.0 + dist * 0.03); vec3 r = mirror(wP, rip, mix(0.02, 0.003, pool)); gl_FragColor.rgb = mix(gl_FragColor.rgb * (1.0 - 0.25 * pool), r, clamp(fr * mix(0.42, 1.0, pool) * ${k}, 0.0, 0.92)); }
#include <fog_fragment>`;
const RAIN = { value: 0 };
const VERT = sh => { sh.vertexShader = 'varying vec3 wP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n wP = (modelMatrix * vec4(position, 1.0)).xyz;'); };

import { MIRROR_GLSL, mirrorU } from './fx.js';
export function buildAirfield({ env, T, L, R, tone, wet, quality, aniso, renderer, grain, noise, group, lights, animated, N }) {
  const RL = env.RL, dark = L.dark, theme = env.ap.theme, asphalt = T.runway === 'asphalt', pave = wet ? 0.6 : 1, sheen = wet ? 0x5a6068 : 0x0c0c0c, small = ['island', 'atoll', 'arctic'].includes(theme), snowy = !!T.snowy;
  const U = (o = {}) => Object.assign({ nT: { value: noise }, gT: { value: grain }, RLn: { value: RL }, slab: { value: 7.5 }, joint: { value: 0.5 }, rub: { value: 0 }, soft: { value: 0 } }, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }])));
  const flatMat = m => { m.depthTest = m.depthWrite = false; return m; };
  const lay = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.position.y = 0.02; m.renderOrder = order; m.receiveShadow = true; m.userData.ground = true; group.add(m); return m; };
  if (wet) animated.push(t => { RAIN.value = t % 1000; });
  const quad = (x, d, w, l) => new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(x, 0, -d);

  function pavement(color, { slab = 7.5, joint = 0.5, rub = 0, far = null, spec = sheen } = {}) {
    const u = U({ slab, joint, rub }); if (far) u.farT = { value: far };
    const m = flatMat(new THREE.MeshPhongMaterial({ color, specular: spec, shininess: wet ? 90 : 22 }));
    m.onBeforeCompile = sh => { Object.assign(sh.uniforms, u); VERT(sh); if (wet) { mirrorU(sh.uniforms); sh.uniforms.rainT = RAIN; sh.fragmentShader = MIRROR_GLSL + 'uniform float rainT;\n' + sh.fragmentShader.replace('#include <fog_fragment>', WETLOOK('1.0')); } sh.fragmentShader = HEAD + (far ? 'uniform sampler2D farT;\n' : '') + sh.fragmentShader.replace('#include <map_fragment>', `
      { vec2 p = wP.xz; float dist = length(cameraPosition - wP), near = exp(-dist / 260.0); vec2 q = vec2(p.x + slab * 0.5 * step(20.0, slab * 0.0), p.y) / slab, id = floor(q);
        float big = texture2D(nT, p / 71.0).r, mid = texture2D(nT, p / 19.0 + 0.3).g, fine = texture2D(gT, p / 2.7).r, fine2 = texture2D(gT, p / 11.0).r;
        float k = 0.80 + 0.26 * big + 0.16 * (mid - 0.5) + (h21(id) - 0.5) * 0.10 * joint; k *= mix(1.0, fine * 2.0, 0.42 * near) * mix(1.0, fine2 * 2.0, 0.30);
        float j = max(line1(q.x, 0.0045), line1(q.y, 0.0045)); k *= 1.0 - 0.5 * j * joint;
        ${quality < 1 ? '' : `float crack = smoothstep(0.012, 0.0, abs(texture2D(nT, p / 13.0 + fine2 * 0.02).r - 0.5)) * smoothstep(0.62, 0.8, big) * exp(-dist / 70.0); k *= 1.0 - 0.22 * crack;`}
        diffuseColor.rgb *= k; ${rub ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.053, 0.055), tyre(p));' : ''}
        ${far ? 'vec4 f = texture2D(farT, vec2(p.x / 45.0 + 0.5, -p.y / RLn)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.86, 0.83) * (1.0 - tyre(p) * 0.8), f.r * smoothstep(420.0, 760.0, dist));' : ''} }`).replace('#include <common>', '#include <common>\n#define PAVE 1'); };
    m.extensions = { derivatives: true }; m.customProgramCacheKey = () => 'pave' + (wet ? 'w' : '') + (quality < 1 ? 0 : 1) + (rub ? 1 : 0) + (far ? 1 : 0); m.userData.own = far; return m;
  }
  // paint: worn by traffic, dirtied by rubber, bright enough to read. `fade`: the runway's own paint hands over to the far picture.
  function paintMat(color, { rub = 0, fade = false, map = null, wear = 1 } = {}) {
    const u = U({ rub }), m = flatMat(new THREE.MeshPhongMaterial({ color, specular: wet ? 0x40464c : 0x080808, shininess: 50, map })); Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); // blended, yet drawn with the solid ground so that aircraft cover it
    m.onBeforeCompile = sh => { Object.assign(sh.uniforms, u); VERT(sh); if (wet) { mirrorU(sh.uniforms); sh.uniforms.rainT = RAIN; sh.fragmentShader = MIRROR_GLSL + 'uniform float rainT;\n' + sh.fragmentShader.replace('#include <fog_fragment>', WETLOOK('0.8')); } sh.fragmentShader = HEAD + sh.fragmentShader.replace('#include <map_fragment>', `
      ${map ? 'float ma = texture2D(map, vUv).a; diffuseColor.a *= ma;' : ''} { vec2 p = wP.xz; float dist = length(cameraPosition - wP), chip = texture2D(gT, p / 1.9).r * 0.6 + texture2D(nT, p / 9.0).r * 0.55; diffuseColor.a *= 1.0 - ${wear.toFixed(2)} * (0.18 + 0.75 * smoothstep(0.62, 0.86, chip)) * mix(0.35, 1.0, exp(-dist / 160.0));
        diffuseColor.rgb *= 0.90 + 0.14 * texture2D(nT, p / 14.0).g; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09), tyre(p) * 0.92); ${fade ? 'diffuseColor.a *= smoothstep(760.0, 420.0, dist);' : 'diffuseColor.a *= smoothstep(2600.0, 900.0, dist);'} }`); };
    m.customProgramCacheKey = () => 'paint' + (wet ? 'w' : '') + (fade ? 1 : 0) + (map ? 1 : 0) + wear; m.extensions = { derivatives: true }; return m;
  }

  // ---- geometry helpers: a ribbon follows a line of points [x, d]
  const arc = (x, d, r, a0, a1, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const a = lerp(a0, a1, i / n); return [x + Math.cos(a) * r, d + Math.sin(a) * r]; });
  function ribbon(pts, w, dash = 0, gap = 0) {
    const pos = [], push = (a, b) => { const dx = b[0] - a[0], dd = b[1] - a[1], l = Math.hypot(dx, dd) || 1, nx = -dd / l * w / 2, nd = dx / l * w / 2; const A = [a[0] + nx, a[1] + nd], B = [a[0] - nx, a[1] - nd], C = [b[0] - nx, b[1] - nd], D = [b[0] + nx, b[1] + nd]; for (const p of [A, C, B, A, D, C]) pos.push(p[0], 0, -p[1]); };
    if (!dash) for (let i = 0; i < pts.length - 1; i++) { let a = pts[i], b = pts[i + 1]; if (w > 2 && i) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = Math.min(1.5, l * 0.3); a = [a[0] - (b[0] - a[0]) / l * e, a[1] - (b[1] - a[1]) / l * e]; } push(a, b); }
    else { let on = true, left = dash; for (let i = 0; i < pts.length - 1; i++) { let a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), s = 0; while (s < l - 1e-6) { const t = Math.min(left, l - s); if (on) push([lerp(a[0], b[0], s / l), lerp(a[1], b[1], s / l)], [lerp(a[0], b[0], (s + t) / l), lerp(a[1], b[1], (s + t) / l)]); s += t; left -= t; if (left < 1e-6) { on = !on; left = on ? dash : gap; } } } }
    const n = pos.length / 3; for (let i = 0; i < n; i += 3) { const ax = pos[i * 3 + 3] - pos[i * 3], az = pos[i * 3 + 5] - pos[i * 3 + 2], bx = pos[i * 3 + 6] - pos[i * 3], bz = pos[i * 3 + 8] - pos[i * 3 + 2]; if (az * bx - ax * bz < 0) for (const k of [0, 1, 2]) { const t = pos[i * 3 + 3 + k]; pos[i * 3 + 3 + k] = pos[i * 3 + 6 + k]; pos[i * 3 + 6 + k] = t; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(n).fill([0, 1, 0]).flat(), 3)); return g;
  }
  const join = gs => { const pos = []; for (const g of gs) { const k = g.index ? g.toNonIndexed() : g; pos.push(...k.attributes.position.array); g.dispose(); } const n = pos.length / 3, o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => i % 3 === 1 ? 1 : 0), 3)); return o; };
  const rects = l => join(l.map(([x0, x1, d0, d1]) => quad((x0 + x1) / 2, (d0 + d1) / 2, x1 - x0, d1 - d0)));

  // ---- taxiway layout. Links are square to the runway; the angled ones are high-speed exits for traffic landing this way.
  const links = [14, Math.round(RL * 0.5), RL - 14], fast = [Math.round(RL * 0.36), Math.round(RL * 0.62)].map(d => d + 40), a30 = Math.PI / 6;
  const lines = [], wide = [], q = Math.PI / 2;
  for (const d of links) {
    wide.push([[0, d], [TAXI, d]]); lines.push([[24, d], [TAXI, d]]);
    for (const s of [1, -1]) { if (d + s * 60 < 0 || d + s * 60 > RL) continue; // the turn on and off the runway, and onto the parallel
      const r = 45; const on = arc(r + 0.9, d + s * r, r, Math.PI, Math.PI + s * q), off = arc(TAXI - r, d + s * r, r, -s * q, 0); lines.push(off); if (d > 200 && d < RL - 200) lines.push(on); wide.push(on, off); }
  }
  for (const d of fast) { const r = 260, p = arc(r + 0.9, d, r, Math.PI, Math.PI - a30, 12), e = p[p.length - 1], dx = Math.sin(a30), dd = Math.cos(a30), far = [TAXI - 14, e[1] + (TAXI - 14 - e[0]) / dx * dd], r2 = 105, o = arc(far[0] + 14 - r2, far[1] + r2 * dx * 0 + r2 * 0.5 - 28, r2, -a30, 0, 8); const l = [...p, ...[[o[0][0], o[0][1]]], ...o.slice(1)]; lines.push(l); wide.push(l); }
  const [ad0, ad1] = [650, Math.min(1950, RL - 50)], tcol = new THREE.Color(snowy ? 0x55595f : 0x4c4d51), base = tone(tcol, pave), sh = tone(snowy ? 0x3f4349 : 0x3b3c3f, pave);
  lay(join([...wide.map(p => ribbon(p, 38)), quad(TAXI, RL / 2, 40, RL + 26)]), pavement(sh, { joint: 0 }), -84);
  lay(quad(219, (ad0 + ad1) / 2, 138, ad1 - ad0), pavement(tone(theme === 'desert' ? 0xa89a86 : snowy ? 0x8f959d : 0x8f908f, pave), { slab: 7.5, joint: 1 }), -83.5);
  lay(quad(0, RL / 2, RW + 15, RL + 120), pavement(sh, { joint: 0 }), -83);
  lay(join([...wide.map(p => ribbon(p, 24)), quad(TAXI, RL / 2, 24, RL)]), pavement(base, { joint: 0.35 }), -82);

  // ---- the runway and its paint
  const marks = markings(RL), num = env.ap.num, opp = String((+num + 17) % 36 + 1).padStart(2, '0'), white = dark ? 0xdcdcd6 : 0xf4f3ec, dig = [digits(num), digits(opp)];
  const far = (() => { const W = 256, H = Math.min(renderer.capabilities.maxTextureSize, 4096), [cv, g] = canvas(W, H), X = x => (x / RW + 0.5) * W, Y = d => H - d / RL * H; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; for (const [x0, x1, d0, d1] of marks) g.fillRect(X(x0), Y(d1), (x1 - x0) / RW * W, (d1 - d0) / RL * H);
    g.drawImage(dig[0], X(-13), Y(86), 26 / RW * W, 44 / RL * H); g.save(); g.translate(X(0), Y(RL - 64)); g.rotate(Math.PI); g.drawImage(dig[1], -13 / RW * W, -22 / RL * H, 26 / RW * W, 44 / RL * H); g.restore(); return texture(cv, renderer.capabilities.getMaxAnisotropy(), false); })();
  lay(quad(0, RL / 2, RW, RL), pavement(tone(asphalt ? 0x5c5d61 : 0x8d8c86, pave), { slab: asphalt ? 11.25 : 7.5, joint: asphalt ? 0.35 : 1, rub: 1, far }), -80);
  const wp = paintMat(tone(white, dark ? 0.9 : 1), { rub: 1, fade: true }); lay(rects(marks), wp, -79);
  dig.forEach((cv, i) => { const g = new THREE.PlaneGeometry(26, 44).rotateX(-Math.PI / 2); if (i) g.rotateY(Math.PI); g.translate(0, 0, i ? -(RL - 64) : -64); lay(g, paintMat(tone(white, dark ? 0.9 : 1), { rub: 1, fade: true, map: texture(cv, aniso, false) }), -79); });

  // ---- yellow paint: blast pad chevrons, taxi lines, edges, holding points, stands
  const yl = [], Y = tone(0xf0bd2c, dark ? 0.75 : 1);
  for (const s of [0, 1]) { const D = d => s ? RL + d : -d; for (let k = 0; k < 2; k++) { const d = 14 + k * 24; for (const m of [1, -1]) yl.push(ribbon([[0, D(d - 11)], [m * 22, D(d + 11)]], 0.9)); } }
  for (const l of lines) yl.push(ribbon(l, 0.3)); yl.push(ribbon([[TAXI, 2], [TAXI, RL - 2]], 0.3));
  for (const s of [-1, 1]) for (const o of [0, 0.4]) { const x = TAXI + s * (11 + o), cut = s < 0 ? [...links.map(d => [d - 58, d + 58]), ...fast.map(d => [d + 120, d + 262])] : [[ad0 - 2, ad1 + 2]]; let d = 0; for (const [a, b] of cut.sort((p, r) => p[0] - r[0])) { if (a > d) yl.push(ribbon([[x, d], [x, a]], 0.16)); d = Math.max(d, b); } if (d < RL) yl.push(ribbon([[x, d], [x, RL]], 0.16)); }
  const holdAt = (d, x = HOLD, w = 24) => { for (const [o, dash] of [[0, 0], [0.6, 0], [1.2, 1], [1.8, 1]]) yl.push(ribbon([[x - o, d - w / 2], [x - o, d + w / 2]], 0.3, dash ? 0.9 : 0, 0.9)); for (const s of [-1, 1]) yl.push(ribbon([[x + 2, d + s * 0.45], [x + 45, d + s * 0.45]], 0.16, 1.6, 1.6)); };
  for (const d of links) if (d > 0) holdAt(clamp(d, 12.5, RL - 12.5));
  const stands = (small ? [-60, 60] : [-240, -120, 0, 120, 240]).map(o => 1300 + o).filter(d => d > ad0 + 60 && d < ad1 - 60), sx = 232, red = [], wl = [];
  yl.push(ribbon([[172, ad0 + 14], [172, ad1 - 14]], 0.3)); for (const d of [ad0 + 40, (ad0 + 1300) / 2, ad1 - 40]) yl.push(ribbon([[TAXI, d], [172, d]], 0.3));
  for (const d of stands) { yl.push(ribbon([...arc(172 + 26, d - 26, 26, Math.PI, q), [252, d]], 0.3), ribbon([...arc(172 + 26, d + 26, 26, -Math.PI, -q), [200, d]], 0.3), ribbon([[251, d - 2.5], [251, d + 2.5]], 0.4)); for (const w of [4, 7, 10]) yl.push(ribbon([[232 + w * 1.6, d - 1.2], [232 + w * 1.6, d + 1.2]], 0.2)); for (const s of [-1, 1]) { red.push(ribbon([[194, d + s * 21], [256, d + s * 21]], 0.25)); red.push(ribbon([[256, d + s * 21], [256, d + s * 5]], 0.25)); } }
  for (const s of [0, 1]) wl.push(ribbon([[259 + s * 9, ad0 + 5], [259 + s * 9, ad1 - 5]], 0.18)); wl.push(ribbon([[263.5, ad0 + 5], [263.5, ad1 - 5]], 0.18, 3, 4)); for (const d of stands) for (let k = 0; k < 6; k++) wl.push(ribbon([[259.6 + k * 1.5, d + 28], [259.6 + k * 1.5, d + 32]], 0.7));
  lay(join(yl), paintMat(Y), -78); lay(join(red), paintMat(tone(0xc8452f, dark ? 0.7 : 1)), -78); lay(join(wl), paintMat(tone(white, dark ? 0.7 : 1)), -78);
  const decal = (txt, bg, fg, w, l, x, d, rot = 0) => { const [cv, g] = canvas(256, Math.round(256 * l / w)); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height); } g.fillStyle = fg; g.font = `800 ${Math.round(Math.min(cv.height * 0.8, 400 / txt.length))}px Archivo, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 128, cv.height * 0.53); const m = paintMat(0xffffff, { map: texture(cv, aniso, false) }); m.onBeforeCompile = (f => s => { f(s); s.fragmentShader = s.fragmentShader.replace('float ma = texture2D(map, vUv).a; diffuseColor.a *= ma;', 'vec4 mt = texture2D(map, vUv); diffuseColor *= mt;'); })(m.onBeforeCompile); m.customProgramCacheKey = () => 'decal'; if (dark) m.color.setScalar(0.7); const ge = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).rotateY(rot); ge.translate(x, 0, -d); lay(ge, m, -77); };
  for (const d of links) decal(d < RL / 2 ? num + '-' + opp : opp + '-' + num, '#b3261c', '#fff', 7, 3, HOLD + 5, d + (d < 20 ? 6 : -6), q); stands.forEach((d, i) => decal(String(i + 1), '#f0bd2c', '#15171a', 3.4, 3.4, 214, d - 5, -q));

  // ---- things standing beside the runway
  const P = [], add = (g, c, m) => P.push([g, c, m]), box = (w, h, l) => new THREE.BoxGeometry(w, h, l), cyl = (a, b, h, n = 8) => new THREE.CylinderGeometry(a, b, h, n), OR = 0xe8622a, WH = 0xeef0f0, GR = 0x8b9197, YE = 0xe9b62c;
  const fit = new THREE.InstancedMesh(merge([[cyl(0.16, 0.2, 0.34, 8), 0xd9a92b, at(0, 0.17, 0)], [new THREE.SphereGeometry(0.13, 8, 5), 0xdfe8ee, at(0, 0.4, 0)]]), new THREE.MeshLambertMaterial({ vertexColors: true, color: tone(0xffffff) }), Math.ceil(RL / 60 + 1) * 2), M = new THREE.Matrix4(); let fn = 0; for (let d = 0; d <= RL; d += 60) for (const s of [-1, 1]) { M.makeTranslation(s * 23.5, 0, -d); fit.setMatrixAt(fn++, M); } fit.count = fn; fit.frustumCulled = false; group.add(fit);
  for (const x of [-32, -41, -50, -59]) { add(box(1.6, 0.55, 1.3), WH, at(x, 0.85, -AIM, 0.05)); add(box(1.4, 0.3, 0.1), 0x20242a, at(x, 0.86, -AIM + 0.67, 0.05)); for (const s of [-0.6, 0.6]) add(cyl(0.05, 0.05, 0.7, 5), OR, at(x + s, 0.35, -AIM)); }
  { const x = -120, z = -AIM + 20; for (let k = 0; k < 6; k++) { add(cyl(0.16, 0.16, 2.6, 5), k % 2 ? WH : OR, at(x - 0.6, 1.3 + k * 2.6, z)); add(cyl(0.16, 0.16, 2.6, 5), k % 2 ? WH : OR, at(x + 0.6, 1.3 + k * 2.6, z)); add(box(1.3, 0.12, 0.12), GR, at(x, 2.6 + k * 2.6, z, 0, 0, k % 2 ? 0.7 : -0.7)); } for (const y of [5, 9.5, 14]) add(box(2.2, 0.9, 0.5), WH, at(x, y, z + 0.5)); add(box(5, 2.8, 3.4), OR, at(x - 7, 1.4, z)); add(box(5.2, 0.25, 3.6), WH, at(x - 7, 2.9, z)); add(box(1, 2, 0.1), 0x5b636b, at(x - 7, 1.05, z + 1.75)); } // glide path mast and hut
  if (!T.pier) { for (let k = -7; k <= 7; k++) { const x = k * 2.2, z = -RL - 290; add(cyl(0.06, 0.06, 2.4, 5), OR, at(x, 1.2, z)); add(cyl(0.05, 0.05, 3.2, 5), k % 2 ? WH : OR, at(x, 2.4, z, Math.PI / 2)); for (const s of [-1.2, -0.4, 0.4, 1.2]) add(box(1.5 - Math.abs(s) * 0.3, 0.05, 0.05), GR, at(x, 2.4, z + s)); } add(box(34, 0.1, 0.1), OR, at(0, 1.5, -RL - 290)); add(box(5, 2.7, 3), OR, at(38, 1.35, -RL - 296)); add(box(5.2, 0.2, 3.2), WH, at(38, 2.8, -RL - 296));
    for (let d = 60; d <= 900; d += 30) { const y = 1.2 + d * 0.004; if (y > 1.35) { add(cyl(0.06, 0.09, y, 5), d % 60 ? OR : WH, at(0, y / 2 - 0.1, d)); add(box(4, 0.1, 0.14), GR, at(0, y - 0.12, d)); if (d % 150 === 0) { add(box(25, 0.12, 0.14), GR, at(0, y - 0.12, d)); for (const x of [-12, -6, 6, 12]) add(cyl(0.06, 0.09, y, 5), OR, at(x, y / 2 - 0.1, d)); } } } }

  // signs: red at the holding points, yellow for the taxiway, black with the distance left
  const sign = (parts, x, d, rot, h = 1.15) => { const W = parts.map(p => Math.max(1.1, p[0].length * 0.62 + 0.5)), w = W.reduce((s, v) => s + v, 0), [cv, g] = canvas(Math.round(w * 110), Math.round(h * 110)); let o = 0; parts.forEach(([t, bg, fg], i) => { g.fillStyle = bg; g.fillRect(o, 0, W[i] * 110 + 1, cv.height); g.fillStyle = fg; g.font = `800 ${Math.round(h * 84)}px Archivo, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, o + W[i] * 55, cv.height * 0.54); o += W[i] * 110; });
    const face = new THREE.MeshLambertMaterial({ map: texture(cv, 4, false), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0 }); face.emissiveMap = face.map; face.emissiveIntensity = dark ? 0.85 : 0.12; const back = new THREE.MeshLambertMaterial({ color: tone(0x2b2e33) }), m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), [back, back, back, back, face, back]); m.position.set(x, 0.35 + h / 2, -d); m.rotation.y = rot; group.add(m); for (const s of [-w / 2 + 0.3, w / 2 - 0.3]) add(cyl(0.05, 0.05, 0.4, 5), YE, at(x + Math.cos(rot) * s, 0.2, -d - Math.sin(rot) * s)); };
  const RD = ['#b3261c', '#fff'], YB = ['#f0bd2c', '#15171a'], BY = ['#15171a', '#f0bd2c'];
  links.forEach((d, i) => { for (const s of [-1, 1]) { const dd = d + s * 19; if (dd > 0 && dd < RL) sign([['A' + (i + 1), ...BY], [d < RL / 2 ? num + '-' + opp : opp + '-' + num, ...RD]], HOLD, dd, q); } sign([['A' + (i + 1) + '→', ...YB]], 36, clamp(d - 45, 5, RL), 0); });
  fast.forEach((d, i) => sign([['B' + (i + 1) + '→', ...YB]], 36, d - 20, 0)); for (let d = 300; d < RL - 100; d += 300) sign([[String(Math.round((RL - d) / 300)), '#15171a', '#fff']], -37, d, 0, 1.4); for (const d of [ad0 + 40, ad1 - 40]) sign([['A', ...BY], ['←↑', ...YB]], TAXI - 19, d - 25, 0);

  // ---- terminal and stands
  const wallC = theme === 'desert' ? 0xdcc3a2 : theme === 'atoll' ? 0xf2ead9 : theme === 'arctic' ? 0x9d3f33 : 0xd2d5d8, roofC = theme === 'arctic' ? 0xdde4ec : theme === 'atoll' ? 0x94704c : 0xe3e6e8, glassT = (() => { const [cv, g] = canvas(512, 128); g.fillStyle = dark ? '#ffd58c' : '#3b5468'; g.fillRect(0, 0, 512, 128); for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { const v = R(); g.fillStyle = dark ? (v < 0.25 ? '#4a4030' : `rgba(255,${190 + v * 50 | 0},${110 + v * 70 | 0},1)`) : `rgba(${v < 0.5 ? '150,190,215' : '20,34,48'},${0.12 + v * 0.22})`; g.fillRect(i * 16, j * 32, 16, 32); } g.fillStyle = dark ? '#2c2a28' : '#dfe4e8'; for (let i = 0; i < 32; i++) g.fillRect(i * 16, 0, i % 4 ? 1.4 : 3, 128); for (let j = 0; j < 4; j++) g.fillRect(0, j * 32, 512, j ? 1.5 : 5); const t = texture(cv, aniso); return t; })();
  const lam = (c, o) => new THREE.MeshLambertMaterial(Object.assign({ color: tone(c) }, o)), glassM = rep => { const t = glassT.clone(); t.needsUpdate = true; t.repeat.set(rep, 1); return new THREE.MeshPhongMaterial({ map: t, emissive: dark ? 0xffffff : 0, emissiveMap: dark ? t : null, emissiveIntensity: dark ? 0.75 : 0, specular: 0x8899a8, shininess: 80 }); };
  const mesh = (g, m, x = 0, y = 0, z = 0, ry = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; group.add(o); return o; }, len = small ? 130 : 420, hgt = small ? 9 : 15, x0 = 282, dep = small ? 26 : 52;
  { // the hall: a glass front under a curved roof with a deep overhang
    const wall = lam(wallC), g = new THREE.PlaneGeometry(len, hgt * 0.66); mesh(g, glassM(len / 48), x0 - 0.1, hgt * 0.62, -1300, -q); mesh(box(dep, hgt * 0.9, len), wall, x0 + dep / 2, hgt * 0.45, -1300); mesh(new THREE.PlaneGeometry(len, hgt * 0.27), lam(0x565c63), x0 - 0.12, hgt * 0.15, -1300, -q);
    const s = new THREE.Shape(), N = 14, prof = t => hgt * (0.98 + 0.42 * Math.sin(Math.PI * (0.12 + t * 0.76))); for (let i = 0; i <= N; i++) { const t = i / N, x = -7 + t * (dep + 12); i ? s.lineTo(x, prof(t)) : s.moveTo(x, prof(t)); } for (let i = N; i >= 0; i--) { const t = i / N; s.lineTo(-7 + t * (dep + 12), prof(t) - 0.9); } const rg = new THREE.ExtrudeGeometry(s, { depth: len + 10, bevelEnabled: false }); rg.translate(0, 0, -len / 2 - 5); mesh(rg, lam(roofC), x0, 0, -1300);
    for (const e of [-1, 1]) { const gs = new THREE.Shape(); gs.moveTo(0, 0); for (let i = 0; i <= N; i++) { const t = (i / N * dep + 7) / (dep + 12); gs.lineTo(i / N * dep, prof(t) - 0.5); } gs.lineTo(dep, 0); mesh(new THREE.ShapeGeometry(gs), lam(wallC, { side: THREE.DoubleSide }), x0, 0, -1300 + e * (len / 2 + 0.05)); }
    for (let d = -len / 2 + 6; d < len / 2; d += 12) { add(cyl(0.28, 0.28, hgt * 1.12, 6), WH, at(x0 - 4.5, hgt * 0.56, -1300 + d, 0, 0, 0.12)); add(box(4, 1.7, 3), GR, at(x0 + dep * 0.6 + (d % 5), hgt * 1.4, -1300 + d)); }
    const nameT = (() => { const [cv, g2] = canvas(1024, 96); g2.font = '800 74px Archivo, Arial, sans-serif'; g2.fillStyle = dark ? '#ffe9c4' : '#23303c'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(env.ap.name, 512, 50); return texture(cv, 4, false); })(); mesh(new THREE.PlaneGeometry(small ? 38 : 62, small ? 3.6 : 5.8), new THREE.MeshBasicMaterial({ map: nameT, transparent: true, color: dark ? 0xffffff : 0xdddddd }), x0 - 7.4, hgt * 1.06 + 2.6, -1300, -q);
  }
  // jet bridges, ground vehicles and light masts
  const truck = (x, d, ry, body, cab = WH, l = 7) => { const m = at(x, 0, -d, 0, ry), p = (g, c, xx, y, z) => { const k = at(xx, y, z); k.premultiply(m); P.push([g, c, k]); }; p(box(2.4, 2.3, l * 0.68), body, 0, 1.75, l * 0.14); p(box(2.3, 1.9, l * 0.25), cab, 0, 1.45, -l * 0.35); p(box(2.1, 0.7, 0.1), 0x1a2129, 0, 1.85, -l * 0.48); for (const a of [-1, 1]) for (const b of [-0.33, 0.33]) p(cyl(0.48, 0.48, 0.35, 10).rotateZ(q), 0x16181b, a * 1.05, 0.48, b * l); };
  const cart = (x, d, n) => { add(box(1.5, 1.2, 2.8), YE, at(x, 0.9, -d)); add(box(1.4, 0.5, 1.1), 0x22262b, at(x, 1.6, -d + 0.4)); for (let i = 1; i <= n; i++) { add(box(1.7, 0.2, 3), GR, at(x, 0.65, -d + i * 3.6)); add(box(1.5, 1, 2.6), [0x3b5b87, 0x8a3c34, 0x4f5a5e][i % 3], at(x, 1.25, -d + i * 3.6)); } };
  stands.forEach((d, i) => { if (!small || i) { const z = -d - 13; add(cyl(2.3, 2.3, 4, 12), WH, at(268, 5.6, z)); add(cyl(0.6, 0.8, 4, 8), GR, at(268, 1.9, z)); add(box(18, 3, 3), WH, at(277, 5.6, z)); add(box(20, 2.9, 2.8), 0xdfe3e6, at(257, 5.3, z + 3.5, 0, 0.35, -0.02)); add(box(20.2, 1, 2.9), 0x2c3a48, at(257, 5.7, z + 3.5, 0, 0.35, -0.02)); add(box(4, 3.4, 4), WH, at(246.5, 5.1, z + 7.3, 0, 0.35)); add(box(3.2, 3, 0.8), 0x23272c, at(245, 5.1, z + 9)); add(cyl(0.35, 0.35, 4, 6), GR, at(250, 2.2, z + 6)); add(box(3.4, 0.9, 1.2), 0x33383e, at(250, 0.5, z + 6)); }
    if (i % 2 === 0) { truck(224, d + 13, q * 0.9, [0xc8452f, 0xf0bd2c, 0x3b6ea5][i % 3]); cart(238, d + 11, 3); } else { truck(218, d - 14, -q, 0xe9ecef, 0x3b6ea5, 10); cart(243, d - 10, 2); } });
  for (const d of [ad0 + 60, 1000, 1170, 1430, 1600, ad1 - 60]) { const x = 270; add(cyl(0.2, 0.36, 22, 7), GR, at(x, 11, -d)); add(box(0.5, 0.9, 5), WH, at(x - 0.3, 22, -d)); for (const s of [-1.8, -0.6, 0.6, 1.8]) add(box(0.3, 0.6, 0.9), 0xfff3d0, at(x - 0.7, 22, -d + s)); }
  for (let k = 0; k < 9; k++) truck(276 - (k % 2) * 4.5, ad0 + 70 + k * (small ? 60 : 118) + R() * 40, k % 2 ? 0 : Math.PI, [0xe9ecef, 0xf0bd2c, 0x3b6ea5, 0xc8452f][k % 4], WH, 5 + R() * 3); truck(TAXI + 1, 420, 0, 0xf0bd2c, 0xf0bd2c, 5);
  // control tower: tapered shaft, gallery and a glass cab that leans outward
  const tH = small ? 20 : 46, tx = small ? 306 : 300, tz = small ? -1080 : -1580; for (let k = 0; k < 5; k++) add(cyl(small ? 2.6 : 3.8, small ? 2.7 : 4 , tH / 5 - 0.25, 12), k % 2 ? 0xc9cdd1 : wallC, at(tx, tH / 10 + k * tH / 5, tz)); const cr = small ? 4 : 6.6; add(cyl(cr * 1.1, cr * 0.62, 3, 12), wallC, at(tx, tH + 1.2, tz)); add(cyl(cr * 1.28, cr * 1.28, 0.3, 16), GR, at(tx, tH + 2.8, tz)); mesh(cyl(cr * 1.22, cr * 0.98, 3.6, 10), new THREE.MeshPhongMaterial({ color: dark ? 0x9cc4de : 0x24404f, emissive: dark ? 0x40586c : 0, shininess: 100, specular: 0x9fb4c4, flatShading: true }), tx, tH + 4.8, tz); for (let k = 0; k < 10; k++) { const a = (k + 0.5) / 10 * 6.283; add(cyl(0.1, 0.1, 3.7, 4), WH, at(tx + Math.sin(a) * cr * 1.1, tH + 4.8, tz + Math.cos(a) * cr * 1.1)); } add(cyl(cr * 1.3, cr * 1.36, 0.9, 12), 0x565c63, at(tx, tH + 7, tz)); add(cyl(0.12, 0.12, 8, 5), OR, at(tx, tH + 11, tz)); add(cyl(0.07, 0.07, 5, 4), WH, at(tx + 2, tH + 9.6, tz)); add(box(4.5, 0.9, 0.3), WH, at(tx - 1.4, tH + 8.6, tz, 0, 0.6)); lights([tx, tH + 15.4, tz], 0xff4030, 4);
  // hangars and fire station
  const arch = (() => { const s = new THREE.Shape(); s.absellipse(0, 0, 30, 15, 0, Math.PI, false); const g = new THREE.ExtrudeGeometry(s, { depth: 64, bevelEnabled: false, curveSegments: 22 }); g.rotateY(q); return g; })();
  for (const d of small ? [860] : [740, 850, 1830]) { if (d > RL - 60) continue; mesh(arch, lam(theme === 'arctic' ? 0x3f6a8c : 0xb3bac1, { side: THREE.DoubleSide }), 290, 0, -d); for (let k = 0; k < 8; k++) add(box(0.2, 11.5, 5.9), k % 2 ? 0x737a82 : 0x7f868e, at(289.8 - (k % 2) * 0.12, 5.75, -d - 21 + k * 6)); add(box(0.3, 0.6, 49), WH, at(289.6, 11.8, -d)); add(box(0.15, 1.2, 49), 0x33414e, at(289.7, 12.8, -d)); for (let k = 1; k < 9; k++) add(cyl(1, 1, 0.1, 8).rotateX(0), GR, at(292 + k * 6.5, 15, -d)); }
  { const d = 560, m = theme === 'atoll' ? 0xe5d9bd : 0xd6d9db; add(box(18, 7, 34), m, at(196, 3.5, -d)); add(box(19, 0.5, 35), 0x565c63, at(196, 7.2, -d)); add(box(7, 13, 7), m, at(198, 6.5, -d - 20)); for (let k = 0; k < 4; k++) add(box(0.3, 4.8, 6), 0xb5332a, at(186.9, 2.5, -d - 12 + k * 8)); truck(178, d + 4, q, 0xc8302a, 0xc8302a, 10); truck(178, d - 8, q, 0xc8302a, 0xc8302a, 10); lay(join([quad(168, d, 34, 40)]), pavement(tone(0x8f908f, pave), { joint: 1 }), -83.4); }
  group.add(new THREE.Mesh(merge(P), new THREE.MeshLambertMaterial({ vertexColors: true, color: tone(0xffffff) })));

  // perimeter fence with a service road inside it
  if (!T.pier && theme !== 'atoll') { const [cv, g] = canvas(64, 64); g.strokeStyle = 'rgba(196,202,206,0.75)'; g.lineWidth = 1.2; for (let k = -64; k < 128; k += 8) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke(); } g.fillStyle = '#aab0b4'; g.fillRect(0, 0, 4, 64); g.fillRect(0, 0, 64, 3); const seg = [], f = (x1, z1, x2, z2) => { const l = Math.hypot(x2 - x1, z2 - z1), p = new THREE.PlaneGeometry(l, 2.6), t = texture(cv, 4); t.repeat.set(l / 3, 1); const m = new THREE.Mesh(p, new THREE.MeshLambertMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, color: tone(0xffffff) })); m.position.set((x1 + x2) / 2, 1.3, (z1 + z2) / 2); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1); group.add(m); seg.push(m); }; const zs = 300, zn = -RL - 360, n = 12; for (let i = 0; i < n; i++) { const z0 = lerp(zs, zn, i / n), z1 = lerp(zs, zn, (i + 1) / n), dry = z => !T.land || T.land(-190, z, N, RL) > 15; if (dry(z0) && dry(z1)) f(-172, z0, -172, z1); } }
  if (dark) { const w = []; for (const d of [ad0 + 60, 1000, 1170, 1430, 1600, ad1 - 60]) w.push(269, 22, -d); lights(w, 0xffe2b0, 9, 0.9); const e = []; for (const p of wide) for (let i = 0; i < p.length; i += 2) { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; for (const s of [-1, 1]) { const x = p[i][0] - (b[1] - a[1]) / l * 13 * s; if (x > 34 && x < 126) e.push(x, 0.4, -(p[i][1] + (b[0] - a[0]) / l * 13 * s)); } } if (e.length) lights(e, 0x3a78ff, 2.6); const g = []; for (const l of lines) for (let i = 0; i < l.length - 1; i++) { const n = Math.max(1, Math.round(Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]) / 15)); for (let k = 0; k < n; k++) g.push(lerp(l[i][0], l[i + 1][0], k / n), 0.1, -lerp(l[i][1], l[i + 1][1], k / n)); } lights(g, 0x35e07a, 2); }
  return { stands, standX: sx };
}
