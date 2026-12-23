// Builds one airfield for one set of conditions: ground and water, relief, runway and lights, buildings, plants, sky.
// Everything belongs to a single group, so a whole airfield can be thrown away and replaced when the player picks another one.
import THREE from '../three.js';
import { clamp, lerp, smooth, D2R, stream, hash } from '../core/math.js';
import { RW, AIM } from '../core/sim.js';
import { THEMES } from './themes.js';
import { makeNoise, canvas, texture, grainTex, addDetail, merge, at } from './noise.js';
import { buildSky, lightFor, noiseTexture } from './sky.js';
import { parkedCopy, setNight } from './models.js';
import { buildAirfield } from './airfield.js';
import { EMIT, MIRROR_GLSL, mirrorU } from './fx.js';
import { nearPlants, grass } from './flora.js';
import { buildDrift } from './drift.js';

const MAP = 512, SPAN = 16384, REACH = 420; // coastline map: texels, metres covered, signed distance range in metres
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const pause = () => new Promise(r => setTimeout(r, 0));

// Everything the sim needs to know about the ground. Cheap, no rendering.
export function groundFor(env) {
  const T = THEMES[env.ap.theme], N = makeNoise(hash(env.airport)), RL = env.RL;
  return { T, N, isWater: T.land ? (x, z) => T.land(x, z, N, RL) < 0 && !(T.h && T.h(x, z, N, RL) > 0) : null, terrainH: T.h ? (x, z) => T.h(x, z, N, RL) : null };
}

export async function buildScenery(env, { renderer, quality = 1, progress = () => {} }) {
  const { T, N } = groundFor(env), RL = env.RL, R = stream(env.airport, 'scenery'), L = lightFor(env), dark = L.dark, theme = env.ap.theme;
  const group = new THREE.Group(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy()), pr = renderer.getPixelRatio();
  setNight(dark);
  const tone = (c, k = 1) => { const o = new THREE.Color(c); if (dark) { const l = (o.r + o.g + o.b) / 3; o.lerp(new THREE.Color(l * 0.8, l * 0.92, l * 1.15), 0.55); } return o.multiplyScalar(k); };
  const wet = env.wet && !env.w.snow, animated = [], close = [], windU = { value: new THREE.Vector3() };

  // ---- light
  const hemi = new THREE.HemisphereLight(new THREE.Color(0xdfeaff).lerp(L.mid, 0.35), tone(theme === 'arctic' ? 0xb8c2d0 : theme === 'desert' ? 0xb08a68 : 0x7f8078), L.hemi); group.add(hemi);
  const sun = new THREE.DirectionalLight(L.sunC, L.sun); sun.position.copy(L.sunDir).multiplyScalar(1500); sun.castShadow = !dark && env.w.grey < 0.6 && quality > 0.3;
  sun.shadow.mapSize.set(quality > 0.7 ? 2048 : 1024, quality > 0.7 ? 2048 : 1024); Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 10, far: 3500 }); sun.shadow.bias = -0.00012; sun.shadow.normalBias = 0.05;
  group.add(sun, sun.target);
  const lamp = dark ? new THREE.SpotLight(0xfff1d6, 1.5, 420, 0.34, 0.75, 1.2) : null; if (lamp) group.add(lamp, lamp.target);
  const sky = buildSky(env, L, R, quality); group.add(sky.group);

  // ---- light points that fade with the visibility instead of with the scene fog
  const lightU = { vis: { value: env.w.vis * (dark ? 2.6 : 1.5) }, pr: { value: pr } };
  function lights(arr, color, size, op = 1, colors) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); const n = arr.length / 3;
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors || new Array(n * 3).fill(0).map((_, i) => new THREE.Color(color).toArray()[i % 3]), 3));
    const m = new THREE.ShaderMaterial({ uniforms: { vis: lightU.vis, pr: lightU.pr, size: { value: size }, op: { value: op }, em: EMIT }, transparent: true, depthWrite: false, fog: false, blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'attribute vec3 color; uniform float vis, pr, size; varying vec3 c; varying float a; void main(){ c = color; vec4 m = modelViewMatrix * vec4(position, 1.0); float d = -m.z; a = exp(-pow(d / vis, 1.6) * 1.4); gl_PointSize = pr * size * (1.0 + 60.0 / (d + 40.0)); gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform float op, em; varying vec3 c; varying float a; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float k = smoothstep(0.55, 0.0, d) + 0.35 * pow(1.0 - d, 2.0); gl_FragColor = vec4(mix(c, vec3(1.0), smoothstep(0.35, 0.0, d) * 0.55) * mix(1.0, em, smoothstep(0.6, 0.0, d)), min(1.0, k * 1.2) * a * op); }' });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 20; group.add(p); return p;
  }

  // ---- ground: one plane, no layers fighting for depth. Coast, shallows, surf and sun glint are worked out per pixel.
  progress(0.1); await pause();
  const data = new Uint8Array(MAP * MAP * 4);
  for (let j = 0; j < MAP; j++) for (let i = 0; i < MAP; i++) {
    const x = ((i + 0.5) / MAP - 0.5) * SPAN, z = ((j + 0.5) / MAP - 0.5) * SPAN - RL / 2, k = (j * MAP + i) * 4, m = T.macro(x, z, N, RL), sd = T.land ? T.land(x, z, N, RL) : REACH;
    data[k] = clamp(m[0] * 128, 0, 255); data[k + 1] = clamp(m[2] * 128, 0, 255); data[k + 2] = T.lagoon ? T.lagoon(x, z, RL) * 255 : 0; data[k + 3] = clamp(0.5 + sd / (2 * REACH), 0, 1) * 255;
  }
  const map = new THREE.DataTexture(data, MAP, MAP, THREE.RGBAFormat); map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  progress(0.25); await pause();
  const tile = texture(T.tile(R), aniso), grain = grainTex(R, 256, 0.42, aniso), W = T.water || [[0, 0, 0], [0, 0, 0]], rgb = c => v3(...c).divideScalar(255);
  const gu = { map: { value: map }, tile: { value: tile }, grain: { value: grain }, nT: { value: noiseTexture() }, cz: { value: -RL / 2 }, shallow: { value: rgb(W[0]) }, deep: { value: rgb(W[1]) }, lagoonC: { value: rgb(T.lagoonC || [0, 0, 0]) }, beach: { value: T.beach || 0.01 }, shelf: { value: T.shelf || 60 }, sand: { value: rgb(theme === 'island' ? [186, 172, 140] : theme === 'alpine' ? [150, 146, 132] : [236, 222, 184]) },
    amb: { value: new THREE.Color(0xdfeaff).lerp(L.mid, 0.35).multiplyScalar(L.hemi) }, sunL: { value: L.sunC.clone().multiplyScalar(L.sun) }, sunDir: { value: L.sunDir }, skyT: sky.u.mid, skyH: sky.u.hor, night: { value: dark ? 1 : 0 }, glint: { value: (1 - env.w.grey) * (dark ? 0.5 : 1) }, time: { value: 0 }, fogC: { value: new THREE.Color() }, fogN: { value: 1 }, fogF: { value: 2 }, wet: { value: wet ? 0.72 : 1 }, bump: { value: new THREE.Vector2(T.pier ? 0 : T.snowy ? 0.8 : theme === 'desert' ? 1.5 : 1.15, env.w.storm ? 1.5 : 0.35 + Math.min(env.windKt, 30) * 0.022) }, fieldL: { value: RL }, hasW: { value: T.land ? 1 : 0 } };
  mirrorU(gu);
  // The ground is a disc of rings around the camera, fine near it and coarse far away, raised and lowered by a height map: waves on
  // the water, rough open country on land. The mown field and everything paved stay flat, because the wheels need them flat.
  const disc = (() => { const A = quality > 0.7 ? 144 : 96, P = [0, 0, 0], I = [], rs = []; for (let r = 1.2; r < 64000; r *= quality > 0.7 ? 1.085 : 1.12) rs.push(r); rs.push(64000); for (const r of rs) for (let i = 0; i < A; i++) P.push(Math.cos(i / A * 6.283185) * r, 0, Math.sin(i / A * 6.283185) * r); for (let i = 0; i < A; i++) I.push(0, 1 + (i + 1) % A, 1 + i); for (let j = 0; j < rs.length - 1; j++) for (let i = 0; i < A; i++) { const a = 1 + j * A + i, b = 1 + j * A + (i + 1) % A; I.push(a, b, a + A, b, b + A, a + A); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); return g; })();
  const RELIEF = `uniform vec2 bump; uniform float fieldL; float rough(vec2 p){ float f = max(max(max(p.x - 440.0, -165.0 - p.x), p.y - 420.0), -p.y - fieldL - 420.0), g = max(abs(p.x) - 60.0, p.y - 1250.0); return smoothstep(0.0, 70.0, f) * smoothstep(0.0, 40.0, max(g, 0.0) + max(p.y - 1250.0, 0.0) + max(-p.y - fieldL - 900.0, 0.0)); }
      float landH(sampler2D n, vec2 p){ return texture2D(n, p / 150.0).r * 0.7 + texture2D(n, p / 41.0 + 0.4).g * 0.3 - 0.62; }
      float seaH(sampler2D n, vec2 p, float t){ return texture2D(n, p / 170.0 + vec2(t * 0.011, t * 0.004)).r * 0.6 + texture2D(n, p.yx / 74.0 - vec2(t * 0.019, 0.0)).r * 0.4 - 0.5; }\n`;
  const ground = new THREE.Mesh(disc, new THREE.ShaderMaterial({ uniforms: gu,
    vertexShader: RELIEF + 'uniform sampler2D nT, map; uniform float time, cz, hasW; varying vec3 w; varying float dz; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); float r = length(position.xz), sd = (texture2D(map, clamp(vec2(p.x, p.z - cz) / ' + SPAN + '.0 + 0.5, 0.001, 0.999)).a - 0.5) * 840.0, wa = hasW * smoothstep(4.0, -40.0, sd); if (r < 1600.0) { p.y += exp(-r / 380.0) * mix(landH(nT, p.xz) * bump.x * rough(p.xz) * mix(1.0, smoothstep(10.0, 60.0, sd), hasW), seaH(nT, p.xz, time) * bump.y * 2.0, wa); } w = p.xyz; vec4 m = viewMatrix * p; dz = -m.z; gl_Position = projectionMatrix * m; }',
    fragmentShader: RELIEF + MIRROR_GLSL + `uniform sampler2D map, tile, grain, nT; uniform vec3 shallow, deep, lagoonC, sand, amb, sunL, sunDir, skyT, skyH, fogC; uniform float cz, beach, shelf, night, glint, time, fogN, fogF, wet, hasW; varying vec3 w; varying float dz;
      vec3 dim(vec3 c){ float l = dot(c, vec3(0.333)); return mix(c, mix(c, l * vec3(0.8, 0.92, 1.15), 0.55), night); }
      void main(){
        float dist = length(cameraPosition - w); vec4 m = texture2D(map, clamp(vec2(w.x, w.z - cz) / ${SPAN}.0 + 0.5, 0.001, 0.999));
        float sd = (m.a - 0.5) * 2.0 * ${REACH}.0 + (texture2D(nT, w.xz / 260.0).r - 0.5) * 9.0, near = exp(-dist / 900.0);
        vec3 t = texture2D(tile, w.xz / 2000.0).rgb; t = mix(t, texture2D(tile, w.zx / 5300.0 + 0.37).rgb, 0.35);
        t *= mix(1.0, texture2D(grain, w.xz / 23.0).r * 2.0, 0.5 * near) * mix(1.0, texture2D(grain, w.xz / 190.0).r * 2.0, 0.35);
        vec3 land = t * vec3(m.r, (m.r + m.g) * 0.5, m.g) * 2.0 * wet; float shore = smoothstep(beach, beach * 0.45, sd); land = mix(land, sand * (0.86 + 0.28 * texture2D(nT, w.xz / 60.0).r), shore * step(0.5, beach));
        float ro = bump.x * rough(w.xz) * near; vec3 gn = vec3(0.0, 1.0, 0.0); if (ro > 0.01) { float h0 = landH(nT, w.xz); gn = normalize(vec3((h0 - landH(nT, w.xz + vec2(1.5, 0.0))) * ro * 2.2, 1.0, (h0 - landH(nT, w.xz + vec2(0.0, 1.5))) * ro * 2.2)); }
        vec3 c = dim(land) * (amb * (0.6 + 0.4 * gn.y) + sunL * max(dot(gn, sunDir), 0.05));
        if (hasW > 0.5 && sd < 1.5) {
          float dp = clamp(-sd / shelf, 0.0, 1.0); vec3 wc = mix(shallow, deep, pow(dp, 0.6)); wc = mix(wc, lagoonC * (0.82 + 0.4 * texture2D(nT, w.xz / 700.0).r), m.b * smoothstep(0.0, 0.25, dp));
          vec2 n1 = texture2D(nT, w.xz / 170.0 + vec2(time * 0.011, time * 0.004)).rg - 0.5, n2 = texture2D(nT, w.zx / 47.0 - vec2(time * 0.019, 0.0)).rg - 0.5, n3 = texture2D(nT, w.xz / 900.0).rg - 0.5;
          float amp = 0.34 * exp(-dist / 2600.0) + 0.05; float hx = texture2D(nT, (w.xz + vec2(3.0, 0.0)) / 170.0 + vec2(time * 0.011, time * 0.004)).r - texture2D(nT, w.xz / 170.0 + vec2(time * 0.011, time * 0.004)).r, hz = texture2D(nT, (w.zx + vec2(1.4, 0.0)) / 47.0 - vec2(time * 0.019, 0.0)).r - texture2D(nT, w.zx / 47.0 - vec2(time * 0.019, 0.0)).r;
          vec3 n = normalize(vec3((hx * 5.0 + n2.x * 0.25 + n3.x * 0.12) * amp, 1.0, (hz * 4.0 + n1.x * 0.3 + n3.y * 0.12) * amp)), V = normalize(cameraPosition - w), r = reflect(-V, n);
          float fr = 0.03 + 0.75 * pow(1.0 - max(dot(V, n), 0.0), 4.0); vec3 s = mix(skyH, skyT, smoothstep(0.0, 0.45, max(r.y, 0.0))); if (mirOn > 0.5) s = mix(s, mirror(vec3(w.x, 0.0, w.z), n.xz * vec2(0.22, 0.3) / (1.0 + dist * 0.002), 0.004), 0.9);
          vec3 wl = dim(wc) * (amb * 0.75 + sunL * (0.3 + 0.4 * max(sunDir.y, 0.0))) * (0.9 + 0.35 * (n1.x + n2.x));
          vec3 sea = mix(wl, s, fr) + sunL * glint * (pow(max(dot(r, sunDir), 0.0), 160.0) * 1.3 + pow(max(dot(r, sunDir), 0.0), 18.0) * 0.16);
          float foam = smoothstep(-9.0, -1.0, sd + 4.0 * sin(time * 0.7 + w.x * 0.05 + w.z * 0.03)) * (0.35 + texture2D(nT, w.xz / 14.0).r * 0.7) * exp(-dist / 5000.0);
          sea += foam * 0.55 * (amb + sunL * 0.5); c = mix(sea, c, smoothstep(-1.5, 1.5, sd)); }
        gl_FragColor = vec4(mix(c, fogC, smoothstep(fogN, fogF, dz)), 1.0); }` }));
  ground.renderOrder = -90; ground.frustumCulled = false; ground.userData.ground = true; group.add(ground); animated.push(t => { gu.time.value = t; });

  // ---- paved and mown areas, painted in order over the ground
  const flat = (w, d, mat, x, z, order) => { mat.depthTest = mat.depthWrite = false; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z); m.renderOrder = order; m.receiveShadow = true; m.userData.ground = true; group.add(m); return m; };
  const phong = (o, sp = 0) => new THREE.MeshPhongMaterial(Object.assign({ specular: sp, shininess: 40 }, o));
  
  for (const [x, z, len, rot] of T.roads || []) { const r = flat(13, len, new THREE.MeshLambertMaterial({ color: tone(theme === 'arctic' ? 0x8d949e : 0x6b6a68) }), x, z, -88); r.rotation.z = rot; }
  const grassT = (() => { const [cv, g] = canvas(128); const b = new THREE.Color(T.strip); if (!T.snowy && theme !== 'desert') { const l = (b.r + b.g + b.b) / 3; b.lerp(new THREE.Color(l * 1.02, l * 0.98, l * 0.72), 0.42).multiplyScalar(0.8); } g.fillStyle = b.getStyle(); g.fillRect(0, 0, 128, 128); for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,210'},${R() * 0.09})`; g.fillRect(R() * 128, R() * 128, 1.5, 3); } g.fillStyle = 'rgba(255,255,220,0.05)'; g.fillRect(0, 0, 64, 128); const t = texture(cv, aniso); t.repeat.set(9, 110); return t; })();
  const mown = [T.pier ? 190 : 300, T.pier ? RL + 190 : RL + 700]; flat(mown[0], mown[1], addDetail(phong({ map: grassT, color: tone(0xffffff, wet ? 0.8 : 1) }), grain, 9, 60, 0.45), 0, T.pier ? -RL / 2 : -RL / 2 + 80, -85);
  progress(0.4); await pause();
  const field = buildAirfield({ env, T, L, R, tone, wet, quality, aniso, renderer, grain, noise: noiseTexture(), group, lights, animated, N });

  // ---- runway lights
  const ls = dark ? 4 : 2.6, e = []; for (let d = 0; d <= RL; d += 60) e.push(-23.5, 0.6, -d, 23.5, 0.6, -d); lights(e, 0xfff0cc, ls, dark || env.w.vis < 7000 ? 1 : 0.8);
  if (dark || env.w.vis < 7000) { const cl = []; for (let d = 30; d <= RL; d += 30) cl.push(0, 0.12, -d); lights(cl, 0xffffff, 2.4); const tz = []; for (let d = 60; d <= 900; d += 30) for (const x of [-6, -4.5, -3, 3, 4.5, 6]) tz.push(x, 0.12, -d); lights(tz, 0xffffff, 2); const tw = []; for (let d = 0; d <= RL; d += 50) tw.push(153, 0.4, -d); lights(tw, 0x3a78ff, 2.6); }
  const th = [], en = [], ap = []; for (let x = -22; x <= 22; x += 3) { th.push(x, 0.5, 1); en.push(x, 0.5, -RL - 1); } lights(th, 0x30ff70, ls + 1); lights(en, 0xff3030, ls);
  const apY = d => 1.2 + d * 0.004; for (let d = 60; d <= 900; d += 30) { ap.push(0, apY(d), d); if (d % 150 === 0) for (let x = -12; x <= 12; x += 3) if (x) ap.push(x, apY(d), d); } lights(ap, 0xfff8ea, ls + 0.8);
  const rabbit = lights([0, 0, 0], 0xffffff, dark ? 10 : 7);
  const papi = lights([-32, 1, -AIM, -41, 1, -AIM, -50, 1, -AIM, -59, 1, -AIM], 0xffffff, dark ? 7.5 : 6.5);
  if (T.pier) { const deckM = new THREE.MeshLambertMaterial({ color: tone(0x8b8d8f) }), list = [[new THREE.BoxGeometry(2.4, 0.4, 800), 0xffffff, at(0, 0.7, 505, -0.004)]]; for (let d = 120; d <= 900; d += 60) list.push([new THREE.CylinderGeometry(0.35, 0.35, 5, 6), 0xffffff, at(0, -1.2, d)]); for (let d = 150; d <= 900; d += 150) list.push([new THREE.BoxGeometry(26, 0.35, 1.4), 0xffffff, at(0, apY(d) - 0.5, d)]); group.add(new THREE.Mesh(merge(list), deckM)); }

  // ---- terminal, tower, hangars
  progress(0.5); await pause();
  const small = ['island', 'atoll', 'arctic'].includes(theme), add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); group.add(o); return o; };
  { const pole = add(new THREE.CylinderGeometry(0.15, 0.15, 7, 6), new THREE.MeshLambertMaterial({ color: 0xdddddd }), -60, 3.5, -AIM - 120), sg = new THREE.ConeGeometry(0.9, 5, 10, 1, true); sg.rotateX(-Math.PI / 2); sg.translate(0, 0, -2.5); const sock = add(sg, new THREE.MeshLambertMaterial({ color: 0xff6a00, side: THREE.DoubleSide, emissive: dark ? 0x552000 : 0 }), -60, 6.8, -AIM - 120); const droop = 1.1 * (1 - clamp(env.windKt / 15, 0, 1)); sock.rotation.order = 'YXZ'; animated.push(t => { sock.rotation.set(-droop - 0.06 * Math.sin(t * 5), Math.atan2(Math.sin(env.windRel), -Math.cos(env.windRel)) + 0.08 * Math.sin(t * 2.3), 0); }); }
  // parked aircraft
  progress(0.6); await pause();
  if (quality > 0.3) { const spots = [...field.stands.map((d, i) => [['b738', 'a320'][i % 2], 233, -d]).filter((_, i) => small ? i : i !== 3), ['c172', 192, -700], ['c172', 192, -722], ['c172', 192, -744]]; for (const [id, x, z] of spots) { const g = parkedCopy(id); g.rotation.y = -Math.PI / 2; g.position.set(x, id === 'a320' ? 3.3 : id === 'b738' ? 3 : 1.05, z); group.add(g); } }

  // ---- relief
  if (T.h) {
    const NA = quality > 0.5 ? 260 : 170, NR = quality > 0.5 ? 58 : 40, R0 = 700, R1 = 27000, H = [], PX = [], PZ = [];
    for (let j = 0; j <= NR; j++) for (let i = 0; i <= NA; i++) { const a = (i % NA) / NA * Math.PI * 2, r = R0 * Math.pow(R1 / R0, j / NR), x = Math.cos(a) * r, z = Math.sin(a) * r - RL / 2; PX.push(x); PZ.push(z); H.push(T.h(x, z, N, RL) - (j === 0 ? 50 : 0)); }
    const pos = [], col = [], c = new THREE.Color(), bands = T.relief.map(([h, k]) => [h, new THREE.Color(k[0] / 255, k[1] / 255, k[2] / 255)]), steep = T.steep && new THREE.Color(...T.steep.map(v => v / 255)), A = v3(), B = v3(), n = v3();
    const tri = (a, b, d) => { if (H[a] <= 0 && H[b] <= 0 && H[d] <= 0) return; A.set(PX[b] - PX[a], H[b] - H[a], PZ[b] - PZ[a]); B.set(PX[d] - PX[a], H[d] - H[a], PZ[d] - PZ[a]); n.crossVectors(A, B).normalize();
      const h = (H[a] + H[b] + H[d]) / 3, mx = (PX[a] + PX[b] + PX[d]) / 3, mz = (PZ[a] + PZ[b] + PZ[d]) / 3, hh = h + (N.n(mx / 420, mz / 420) - 0.5) * (T.jitter || 120) * 2 * Math.min(1, h / 200);
      let k = 0; while (k < bands.length - 1 && hh > bands[k + 1][0]) k++; c.copy(bands[k][1]); if (steep && Math.abs(n.y) < 0.78 && h > 25) c.lerp(steep, smooth(0.78, 0.6, Math.abs(n.y))); c.offsetHSL(0, 0, (N.n(mx / 130, mz / 130) - 0.5) * 0.05); const q = tone(c, wet ? 0.85 : 1);
      for (const i of [a, b, d]) { pos.push(PX[i], H[i], PZ[i]); col.push(q.r, q.g, q.b); } };
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; tri(a, a + 1, b); tri(a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({ vertexColors: true }); { const rock = sh => { sh.uniforms.nT = gu.nT; sh.uniforms.gT = gu.grain; sh.vertexShader = 'varying vec3 rP; varying float rS;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n rP = position; rS = 1.0 - abs(normal.y);'); sh.fragmentShader = 'uniform sampler2D nT, gT; varying vec3 rP; varying float rS;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n { float d = length(cameraPosition - rP), s = smoothstep(0.12, 0.5, rS); float a = (texture2D(nT, rP.xz / 1900.0).r - 0.5) * 0.9 + texture2D(nT, rP.xz / 310.0).r + texture2D(nT, rP.xz / 71.0).g - 1.0, b = (texture2D(nT, vec2((rP.x + rP.z) / 2100.0, rP.y / 420.0)).r - 0.5) * 0.9 + texture2D(nT, vec2((rP.x + rP.z) / 260.0, rP.y / 38.0)).r + texture2D(nT, vec2((rP.x - rP.z) / 90.0, rP.y / 21.0)).g - 1.0; diffuseColor.rgb *= 1.0 + mix(a * 0.75, b * 1.1, s) * exp(-d / 9000.0) + (texture2D(gT, rP.xz / 37.0).r - 0.5) * 0.7 * exp(-d / 1100.0); }`); }; m.onBeforeCompile = rock; m.customProgramCacheKey = () => 'relief'; m.userData.rock = rock; } if (env.w.ceil) { m.onBeforeCompile = sh => { m.userData.rock(sh); sh.uniforms.cH = { value: env.w.ceil }; sh.uniforms.cC = { value: L.grey }; sh.vertexShader = 'varying float wy;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n wy = position.y;'); sh.fragmentShader = 'varying float wy; uniform float cH; uniform vec3 cC;\n' + sh.fragmentShader.replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, cC, smoothstep(cH - 90.0, cH + 70.0, wy) * (1.0 - step(cH + 500.0, cameraPosition.y)));\n#include <fog_fragment>'); }; m.customProgramCacheKey = () => 'reliefcloud'; }
    group.add(new THREE.Mesh(g, m));
  }
  progress(0.72); await pause();

  // ---- plants
  const clear = (x, z) => (Math.abs(x) < 185 && z > -RL - 420 && z < 1300) || (x > 100 && x < 430 && z < 60 && z > -RL - 60);
  const PLANTS = {
    conifer: () => merge([[new THREE.CylinderGeometry(0.5, 0.7, 4, 5), 0x4a3a2a, at(0, 1.5, 0)], [new THREE.ConeGeometry(4.6, 9, 6), 0x2f4c2a, at(0, 7, 0)], [new THREE.ConeGeometry(3.3, 8, 6), 0x365730, at(0, 12, 0, 0, 0.5)]]),
    snowfir: () => merge([[new THREE.CylinderGeometry(0.5, 0.7, 4, 5), 0x3e342c, at(0, 1.5, 0)], [new THREE.ConeGeometry(4.4, 9, 6), 0x51675c, at(0, 7, 0)], [new THREE.ConeGeometry(3.1, 8, 6), 0xc7d3da, at(0, 12.4, 0, 0, 0.5)]]),
    broad: () => merge([[new THREE.CylinderGeometry(0.6, 0.8, 5, 5), 0x4a3a2a, at(0, 2, 0)], [new THREE.IcosahedronGeometry(5.6, 0), 0x55722f, at(0, 8, 0, 0, 0, 0, 1, 0.85, 1)], [new THREE.IcosahedronGeometry(3.8, 0), 0x618036, at(2.6, 10.4, 1.2)]]),
    shrub: () => merge([[new THREE.IcosahedronGeometry(2, 0), theme === 'desert' ? 0x7d7a48 : theme === 'atoll' ? 0x4d7a3a : 0x5b6e3c, at(0, 0.9, 0, 0, 0, 0, 1, 0.65, 1)]]),
    cactus: () => merge([[new THREE.CylinderGeometry(0.45, 0.5, 6, 6), 0x5d7a45, at(0, 3, 0)], [new THREE.CylinderGeometry(0.3, 0.3, 2.4, 5), 0x5d7a45, at(1.3, 3.8, 0)], [new THREE.CylinderGeometry(0.3, 0.3, 1.4, 5), 0x5d7a45, at(0.7, 2.8, 0, 0, 0, 1.57)]]),
    palm: () => { const l = [[new THREE.CylinderGeometry(0.22, 0.42, 11, 5), 0x8a7452, at(0.7, 5.3, 0, 0, 0, -0.13)]]; for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; l.push([new THREE.ConeGeometry(0.75, 5.4, 3), i % 2 ? 0x4f8436 : 0x5e9440, new THREE.Matrix4().multiplyMatrices(at(1.45, 10.6, 0, 0, a, 0), at(0, -0.5, 2.3, 1.85, 0, 0, 1, 1, 0.35))]); } return merge(l); },
  };
  { const kinds = T.trees.kinds, per = Math.round(T.trees.n * (0.3 + 0.7 * quality) / kinds.length), mat = new THREE.MeshLambertMaterial({ vertexColors: true }), o = new THREE.Object3D(), c = new THREE.Color(), A = T.trees.area;
    const ms = kinds.map(k => new THREE.InstancedMesh(PLANTS[k](), mat, per)), cnt = kinds.map(() => 0), lists = kinds.map(() => []);
    for (let i = 0; i < per * kinds.length * 14 && cnt.some(v => v < per); i++) {
      const q = Math.sqrt(R()), a = R() * 6.283, x = Math.cos(a) * q * A, z = Math.sin(a) * q * A - RL / 2 + 600; if (clear(x, z)) continue;
      const h = T.h ? T.h(x, z, N, RL) : 0; if (h > T.trees.top) continue; let d = T.trees.dens(x, z, N); if (T.trees.hillBoost && h > 30) d += T.trees.hillBoost; if (R() > d) continue; if (T.land && T.land(x, z, N, RL) < 14 && h < 3) continue;
      const k = kinds.length > 1 && R() > 0.55 ? 1 : 0; if (cnt[k] >= per) continue; const s = 0.6 + R() * 0.75;
      o.position.set(x, Math.max(0, h) - (h > 0 ? 4 : 0), z); o.rotation.y = R() * 6.28; o.scale.set(s, s * (0.8 + R() * 0.5), s); o.updateMatrix(); ms[k].setMatrixAt(cnt[k], o.matrix); const v = 0.85 + R() * 0.35; ms[k].setColorAt(cnt[k]++, c.copy(tone(new THREE.Color(v, v * (0.97 + R() * 0.06), v * 0.95)))); if (h <= 0 || h < 60) lists[k].push({ x, z, m: o.matrix.clone(), c: c.toArray() }); }
    ms.forEach((m, k) => { m.count = cnt[k]; m.frustumCulled = false; group.add(m); m.userData.plants = true; const np = quality > 0.3 ? nearPlants(kinds[k], lists[k], m, dark, windU) : null; if (np) { group.add(np.mesh); np.mesh.userData.plants = true; close.push(np); } }); }
  if (quality > 0.3 && !T.snowy && !T.pier) { const tint = new THREE.Color(T.strip); tint.lerp(new THREE.Color(theme === 'desert' ? 0xb79a5e : 0x7f8c45), 0.5); const gr = grass({ RL, tint: tone(tint, wet ? 1 : 1.3), quality, wind: windU, R: stream(env.airport, 'grass') }); group.add(gr.mesh); close.push(gr); }
  const drift = quality > 0.3 ? buildDrift({ env, theme, L, R: stream(env.airport, 'drift'), quality, pr: lightU.pr }) : null; if (drift) group.add(drift.group);

  // ---- houses, skyline, boats
  progress(0.85); await pause();
  const win = [], house = merge([[new THREE.BoxGeometry(1, 0.6, 1), 0xffffff, at(0, 0.3, 0)]]), gable = (() => { const s = new THREE.Shape(); s.moveTo(-0.56, 0); s.lineTo(0, 0.42); s.lineTo(0.56, 0); const g = new THREE.ExtrudeGeometry(s, { depth: 1.08, bevelEnabled: false }); g.translate(0, 0.6, -0.54); return g; })();
  for (const v of T.houses || []) { const wm = new THREE.InstancedMesh(house, new THREE.MeshLambertMaterial({ vertexColors: true }), v.n), rm = new THREE.InstancedMesh(v.flat ? new THREE.BoxGeometry(1.04, 0.06, 1.04).translate(0, 0.62, 0) : gable, new THREE.MeshLambertMaterial({ color: tone(v.roof) }), v.n), o = new THREE.Object3D(); let n = 0;
    for (let i = 0; i < v.n * 6 && n < v.n; i++) { const a = R() * 6.283, r = v.r * Math.sqrt(R()), x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r, h = T.h ? Math.max(0, T.h(x, z, N, RL)) : 0; if (clear(x, z)) continue; const sd = T.land ? T.land(x, z, N, RL) : 99; if (v.water ? sd > -6 && R() > 0.25 : sd < 14 && h < 4) continue;
      const s = 9 + R() * 8; o.position.set(x, h - 1 + (v.water ? 2 : 0), z); o.rotation.y = Math.floor(R() * 4) * Math.PI / 2 + (R() - 0.5) * 0.5; o.scale.set(s, 8 + R() * 6, s * (0.9 + R() * 0.7)); o.updateMatrix(); wm.setMatrixAt(n, o.matrix); wm.setColorAt(n, tone(v.pal[Math.floor(R() * v.pal.length)])); rm.setMatrixAt(n++, o.matrix); if (R() < 0.8) win.push(x + s * 0.6, h + 3, z); }
    wm.count = rm.count = n; wm.frustumCulled = rm.frustumCulled = false; group.add(wm, rm); }
  if (T.church) { const [x, z] = T.church, y = T.h ? Math.max(0, T.h(x, z, N, RL)) : 0; group.add(new THREE.Mesh(merge([[new THREE.BoxGeometry(9, 26, 9), 0xd9cfba, at(x, y + 13, z)], [new THREE.ConeGeometry(7, 18, 4), 0x4c5058, at(x, y + 35, z, 0, 0.785)], [new THREE.BoxGeometry(12, 12, 26), 0xd9cfba, at(x, y + 6, z + 16)]]), new THREE.MeshLambertMaterial({ vertexColors: true, color: tone(0xffffff) }))); }
  if (T.lighthouse) { const [x, z] = T.lighthouse; group.add(new THREE.Mesh(merge([[new THREE.CylinderGeometry(3, 4.4, 26, 12), 0xf4f2ea, at(x, 13, z)], [new THREE.CylinderGeometry(3.4, 3.4, 5, 12), 0xb8402e, at(x, 16, z)], [new THREE.CylinderGeometry(2.2, 2.2, 4, 10), 0x2c3a44, at(x, 28, z)], [new THREE.ConeGeometry(3, 3, 10), 0xb8402e, at(x, 31.5, z)]]), new THREE.MeshLambertMaterial({ vertexColors: true, color: tone(0xffffff) }))); const lt = lights([x, 28, z], 0xfff2c8, dark ? 16 : 7); animated.push(t => { lt.material.uniforms.op.value = 0.15 + Math.pow(Math.max(0, Math.sin(t * 0.9)), 24); }); }
  for (const [x, z] of T.stacks || []) { const h = 26 + R() * 34, g = new THREE.CylinderGeometry(9 + R() * 8, 20 + R() * 12, h, 7, 3); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (0.8 + R() * 0.4)); const m = add(g.toNonIndexed(), new THREE.MeshPhongMaterial({ color: tone(0x77746c), flatShading: true, shininess: 0, specular: 0 }), x, h / 2 - 3, z); m.geometry.computeVertexNormals(); }
  if (T.city) {
    const cm = new THREE.MeshLambertMaterial({ color: 0xffffff }), lit = dark ? 1 : env.tod.id === 'dusk' ? 0.6 : 0;
    cm.onBeforeCompile = sh => { sh.uniforms.lit = { value: lit }; sh.uniforms.skyR = sky.u.mid; sh.vertexShader = 'varying vec3 wP; varying vec3 oN; varying float bid;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vec4 iw = instanceMatrix * vec4(position, 1.0); wP = iw.xyz; oN = normal; bid = fract(instanceMatrix[3][0] * 0.137 + instanceMatrix[3][2] * 0.071);');
      sh.fragmentShader = 'varying vec3 wP; varying vec3 oN; varying float bid; uniform float lit; uniform vec3 skyR; float hh(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '').replace('#include <fog_fragment>', `if (abs(oN.y) < 0.5) { vec2 q = vec2(abs(oN.x) > 0.5 ? wP.z : wP.x, wP.y) / vec2(4.6, 3.8), f = fract(q), id = floor(q); float aa = clamp(1.4 - length(fwidth(q)) * 1.1, 0.0, 1.0);
          float glass = step(0.16, f.x) * step(f.x, 0.88) * step(0.24, f.y) * step(f.y, 0.86); glass = mix(0.45, glass, aa); float on = step(1.0 - lit * (0.32 + 0.3 * bid), hh(id + bid * 91.0)); vec2 q2 = q / 7.0; float a2 = clamp(1.5 - length(fwidth(q2)) * 1.1, 0.0, 1.0); vec2 g2 = abs(fract(q2) - 0.5); float far = step(0.62, hh(floor(q2) + bid * 37.0)) * smoothstep(0.5, 0.2, max(g2.x, g2.y)) * 1.5; far = mix(0.24 + 0.3 * bid, far, a2) * lit; on = mix(far, on, aa);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, skyR * 0.55 + gl_FragColor.rgb * 0.22, glass * 0.8 * (1.0 - lit)); gl_FragColor.rgb += glass * on * mix(vec3(1.0, 0.78, 0.46), vec3(0.8, 0.9, 1.0), step(0.72, hh(id.yy + bid))) * 0.8; }\n#include <fog_fragment>`); };
    cm.extensions = { derivatives: true }; cm.customProgramCacheKey = () => 'city';
    const total = T.city.reduce((s, c) => s + c.n, 0), im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cm, total), o = new THREE.Object3D(), red = []; let n = 0; const pal = [0xb7b9bd, 0xc7bba9, 0x8f9aa6, 0xd3cfc6, 0x7e8894, 0xb4a08c];
    for (const C of T.city) { const cores = Array.from({ length: 4 }, () => [C.x + (R() - 0.5) * C.rx * 1.3, C.z + (R() - 0.5) * C.rz * 1.4, 260 + R() * 320]); for (let i = 0, m = 0; i < C.n * 5 && m < C.n; i++) { const x = Math.round((C.x + (R() - 0.5) * 2 * C.rx) / 62) * 62 + (R() - 0.5) * 10, z = Math.round((C.z + (R() - 0.5) * 2 * C.rz) / 62) * 62 + (R() - 0.5) * 10; if (T.land(x, z, N, RL) < 40 || (x > 0 && x < 640)) continue;
        const core = Math.max(...cores.map(([cx, cz, r]) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r)))), h = 16 + R() * 44 + core * (0.35 + 0.65 * R()) * C.hi, w = 20 + R() * 24; o.position.set(x, h / 2, z); o.rotation.y = 0; o.scale.set(w, h, 20 + R() * 24); o.updateMatrix(); im.setMatrixAt(n, o.matrix); im.setColorAt(n++, tone(pal[Math.floor(R() * pal.length)], dark ? 0.35 : 1)); m++; if (h > 170) red.push(x, h + 2, z); } }
    im.count = n; im.frustumCulled = false; group.add(im); if (red.length && (dark || lit)) lights(red, 0xff3524, 3.2);
  }
  if (T.boats) { const g = merge([[new THREE.BoxGeometry(5, 2.2, 18), 0xe9e6df, at(0, 1, 0)], [new THREE.ConeGeometry(2.6, 6, 4), 0xe9e6df, at(0, 1, -11.5, -1.57, 0, 0.785, 1, 1, 0.45)], [new THREE.BoxGeometry(3.6, 2.6, 6), 0xffffff, at(0, 3.2, 3)]]), im = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, color: tone(0xffffff) }), T.boats.n), o = new THREE.Object3D(), bl = []; let n = 0;
    for (let i = 0; i < 900 && n < T.boats.n; i++) { const x = (R() - 0.5) * 2 * T.boats.area, z = (R() - 0.5) * 2 * T.boats.area - RL / 2; if (T.land(x, z, N, RL) > -90 || Math.abs(x) < 130) continue; const s = 0.7 + R() * 1.4; o.position.set(x, 0, z); o.rotation.y = R() * 6.28; o.scale.setScalar(s); o.updateMatrix(); im.setMatrixAt(n++, o.matrix); bl.push(x, 6 * s, z); } im.count = n; im.frustumCulled = false; group.add(im); if (dark) lights(bl, 0xffe9c4, 3); }
  if (dark && win.length) lights(win, 0xffc878, 2.4);

  group.traverse(o => { if (!o.isLight) { o.matrixAutoUpdate = true; } });
  progress(0.95); await pause();
  const ground0 = [], plants = []; group.traverse(o => { if (o.userData.ground) ground0.push(o); if (o.userData.plants) plants.push(o); });
  const shadowOn = sun.castShadow, papiCol = papi.geometry.attributes.color, tv = v3();
  return { group, sky, L, sun, shadowOn, papiCol, env, wet, water: !!T.land, drift, ground: ground0.concat(sky.fall ? [sky.fall] : []), plants,
    update(cam, planePos, planeQ, t, dt, fog, wind) {
      sky.update(cam, dt, t, fog, wind); ground.position.set(cam.x, 0, cam.z); if (wind) windU.value.copy(wind); for (const c of close) c.update(cam, t); gu.fogC.value.copy(fog.color); gu.fogN.value = fog.near; gu.fogF.value = fog.far; for (const f of animated) f(t);
      const rp = 900 - ((t * 2) % 1) * 840; rabbit.position.set(0, apY(rp), rp);
      if (shadowOn) { sun.position.copy(planePos).addScaledVector(L.sunDir, 1500); sun.target.position.copy(planePos); sun.target.updateMatrixWorld(); }
      if (lamp) { lamp.position.copy(tv.set(0, 0.5, -5).applyQuaternion(planeQ).add(planePos)); lamp.target.position.copy(tv.set(0, -9, -100).applyQuaternion(planeQ).add(planePos)); lamp.target.updateMatrixWorld(); }
      lightU.pr.value = renderer.getPixelRatio();
    },
    dispose() { // aircraft on the apron share their geometry with the flying models, so those are left alone
      group.traverse(o => { if (o.userData.keep) return; let p = o, parked = false; while (p) { if (p.userData.parked) { parked = true; break; } p = p.parent; } if (parked) return; if (o.geometry) o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const m of ms) { for (const k of ['map']) if (m[k] && m[k] !== noiseTexture()) m[k].dispose(); if (m.userData.own) m.userData.own.dispose(); if (m.uniforms) for (const k of ['map', 'tile', 'grain']) if (m.uniforms[k] && m.uniforms[k].value && m.uniforms[k].value.dispose) m.uniforms[k].value.dispose(); m.dispose(); } if (o.isInstancedMesh) o.dispose(); });
      if (sun.shadow.map) sun.shadow.map.dispose(); } };
}
