// The stage: renderer, film look, camera work and everything that turns simulation state into a picture.
import THREE from '../three.js';
import { D2R, G, clamp, lerp, smooth } from '../core/math.js';
import * as sim from '../core/sim.js';
import { buildModels, showModel, setSky, plane, parts, FLEXT, LIGHTRES, MODELS } from './models.js';
import { buildScenery } from './scenery.js';
import { buildDeck } from './deck.js';

import * as wreck from './wreck.js';
import { makeFx, softShadows, reflect, noMirror, tier, setTier, EMIT } from './fx.js';
export const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x0a0e16, 100, 20000);
export const camera = new THREE.PerspectiveCamera(56, 1, 0.3, 40000); scene.add(camera);
export let renderer, deck, world = null, canvas;
export const view = { mode: 'attract', cockpit: false, init: true, shotT: 0, dip: 0 }; // mode: attract | brief | fly | replay | still
let post, lookMode = 'film', scale = 1, maxPR = 2, quality = 1, W = 1, H = 1;
const V3 = () => new THREE.Vector3(), tv = Array.from({ length: 8 }, V3), tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), camPos = V3(), camQ = new THREE.Quaternion(), tmp = V3(), E = new THREE.Euler();
const noise = sim.noise;

export function init(cv) {
  canvas = cv;
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.info.autoReset = true;
  if (renderer.capabilities.isWebGL2) softShadows(quality > 0.7);
  buildModels(Math.min(8, renderer.capabilities.getMaxAnisotropy())); scene.add(plane);
  deck = buildDeck(camera); post = makePost(); addGuides(); resize();
}

// ---- film look (kept from the first release): full resolution with a warm grade, or a 540-line retro image, or the raw render
function makePost() {
  const gl2 = renderer.capabilities.isWebGL2, ms = gl2 && THREE.WebGLMultisampleRenderTarget, hdr = gl2 && renderer.extensions.get('EXT_color_buffer_float') ? { type: THREE.HalfFloatType } : {};
  const film = ms ? new THREE.WebGLMultisampleRenderTarget(4, 4, Object.assign({ depthBuffer: true }, hdr)) : new THREE.WebGLRenderTarget(4, 4, Object.assign({ depthBuffer: true }, hdr)); if (ms) film.samples = 4; const can = !!(ms && hdr.type), fx = can ? makeFx(renderer) : null; if (can) { film.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); film.depthTexture.minFilter = film.depthTexture.magFilter = THREE.NearestFilter; }
  const retro = new THREE.WebGLRenderTarget(4, 4, Object.assign({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true }, hdr));
  const mat = new THREE.ShaderMaterial({ uniforms: { tD: { value: null }, res: { value: new THREE.Vector2(4, 4) }, lv: { value: 160 }, grain: { value: 0.012 }, time: { value: 0 }, dip: { value: 1 }, flash: { value: 0 }, tAO: { value: null }, tSh: { value: null }, tBl: { value: null }, fxK: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tD, tAO, tSh, tBl; uniform vec3 fxK; uniform vec2 res; uniform float lv, grain, time, dip, flash; varying vec2 vUv;
      float b2(vec2 a){ a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 px = floor(vUv * res); vec3 c = texture2D(tD, (px + 0.5) / res).rgb;
        if (fxK.x > 0.0) { float o = texture2D(tAO, vUv).r; c *= mix(1.0, mix(o * o * 0.35 + o * 0.65, 1.0, smoothstep(1.0, 1.8, dot(c, vec3(0.333)))), fxK.x); } vec2 q4 = 4.0 / res; if (fxK.y > 0.0) c += (texture2D(tSh, vUv + q4).rgb + texture2D(tSh, vUv - q4).rgb + texture2D(tSh, vUv + vec2(q4.x, -q4.y)).rgb + texture2D(tSh, vUv + vec2(-q4.x, q4.y)).rgb) * 0.25 * fxK.y; c += texture2D(tBl, vUv).rgb * fxK.z;
        c += flash * (0.18 + c * 1.3) * vec3(0.85, 0.93, 1.1);
        c = mix(c, 0.78 + 0.22 * (1.0 - exp(-(c - 0.78) / 0.22)), step(0.78, c)); // soft highlight shoulder
        c = mix(c, c * vec3(1.03, 1.0, 0.95), 0.5); c = c * 1.03 - 0.012; c = c + 0.03 * (1.0 - c) * (1.0 - c);
        float d = b2(0.5 * px) * 0.25 + b2(px) - 0.5; c = floor(c * lv + 0.5 + d) / lv; c += (hash(px + fract(time) * 91.0) - 0.5) * grain;
        vec2 q = vUv - 0.5; c *= 1.0 - 0.24 * pow(length(q * vec2(1.1, 1.0)) * 1.25, 2.4);
        gl_FragColor = vec4(clamp(c * dip, 0.0, 1.0), 1.0); }` });
  const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), bs = new THREE.Vector2(); sc.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  return { mat, sc, cam, film, retro, fx, rt: film, size() { if (fx) { renderer.getDrawingBufferSize(bs); fx.size(bs.x, bs.y); }
    if (lookMode === 'retro') { const l = 540, w = Math.max(16, Math.round(l * W / H)); retro.setSize(w, l); this.rt = retro; mat.uniforms.res.value.set(w, l); mat.uniforms.lv.value = 40; mat.uniforms.grain.value = 0.016; }
    else { renderer.getDrawingBufferSize(bs); film.setSize(bs.x, bs.y); this.rt = film; mat.uniforms.res.value.copy(bs); mat.uniforms.lv.value = 160; mat.uniforms.grain.value = 0.012; }
    mat.uniforms.tD.value = this.rt.texture; } };
}
export function resize() { W = Math.max(1, innerWidth); H = Math.max(1, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, maxPR) * scale); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); post.size(); }
export function setLook(m) { lookMode = ['film', 'retro', 'clean'].includes(m) ? m : 'film'; if (post) post.size(); }
// ---- quality. "auto" starts high and lets the resolution follow the measured frame time.
let wantTier = 3, auto = true, slow = 0, fast = 0, avg = 16, settle = 0;
export function setQuality(q) { auto = q === 'auto'; const phone = matchMedia('(pointer:coarse)').matches; maxPR = q === 'low' ? 1.1 : q === 'medium' ? 1.5 : 2; quality = q === 'low' ? 0.3 : q === 'medium' || (auto && phone) ? 0.6 : 1; scale = 1; settle = 90; wantTier = q === 'low' ? 0 : phone && q !== 'high' ? 2 : q === 'medium' ? 2 : 3; setTier(wantTier); if (renderer) resize(); return quality; }
export function pace(dt) { if (!auto || document.hidden) return; if (settle-- > 0) return; avg = lerp(avg, Math.min(dt * 1000, 80), 0.06); if (avg > 21) { slow++; fast = 0; } else if (avg < 14) { fast++; slow = 0; } else slow = fast = 0; if (slow > 50 && tier.level > 0 && scale < 0.9) { setTier(tier.level - 1); slow = 0; settle = 60; if (scale < 1) { scale = Math.min(1, scale * 1.1); resize(); } } else if (slow > 50 && scale > 0.55) { scale = Math.max(0.55, scale * 0.85); slow = 0; settle = 40; resize(); } else if (fast > 600 && scale < 1) { scale = Math.min(1, scale * 1.12); fast = 0; settle = 40; resize(); } }
export const stats = () => ({ tier: tier.level, scale, quality, avg, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures });

// ---- airfields
let building = 0;
export async function loadWorld(env, progress) {
  const me = ++building, next = await buildScenery(env, { renderer, quality, progress });
  if (me !== building) { next.dispose(); return false; }
  if (world) { scene.remove(world.group); world.dispose(); }
  world = next; scene.add(world.group); deck.light(world.L.dark); setSky(world.L); scene.fog.color.copy(world.L.fog); view.init = true;
  renderer.compile(scene, camera); return true;
}
export function selectPlane(id) { showModel(id); deck.select(id); buildGates(); view.init = true; }

// ---- guidance in the world: gates to fly through, and in assisted mode a marked touchdown box
let guides, gateMeshes = [], aimBox, frameGeo = {};
function addGuides() {
  guides = new THREE.Group(); scene.add(guides);
  aimBox = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { t: { value: 0 }, a: { value: 1 } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 u; uniform float t, a; void main(){ vec2 e = min(u, 1.0 - u) * vec2(36.0, 120.0); float b = step(min(e.x, e.y), 0.9); float s = smoothstep(0.75, 1.0, fract(u.y * 5.0 - t * 0.7)) * 0.28; gl_FragColor = vec4(1.0, 0.72, 0.36, a * max(b * 0.85, 0.1 + s)); }' }));
  aimBox.rotation.x = -Math.PI / 2; aimBox.scale.set(36, 120, 1); aimBox.position.set(0, 0.06, -sim.AIM - 20); aimBox.renderOrder = -70; aimBox.visible = false; scene.add(aimBox);
}
const frame = (w, h, t) => frameGeo[w] || (frameGeo[w] = (() => { const rr = (s, x, y, r) => { s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y); }; const s = new THREE.Shape(); rr(s, w, h, h * 0.35); const o = new THREE.Path(); rr(o, w - t, h - t, h * 0.35 - t * 0.6); s.holes.push(o); return new THREE.ShapeGeometry(s, 8); })());
export function buildGates() {
  for (const m of gateMeshes) { guides.remove(m); m.material.dispose(); } gateMeshes = [];
  for (const g of sim.gates) { const m = new THREE.Mesh(frame(g.w, g.h, g.w * 0.055), new THREE.MeshBasicMaterial({ color: 0xffb574, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, fog: false })); m.position.set(g.p.x, g.p.y + 4, g.p.z); m.rotation.y = g.p.psi; m.userData = { g, k: 0 }; guides.add(m); gateMeshes.push(m); }
}
export const guide = { gates: true, box: false };
function updateGuides(a, dt, t) {
  const fly = view.mode === 'fly'; guides.visible = fly && guide.gates; aimBox.visible = fly && guide.box && !a.td; aimBox.material.uniforms.t.value = t;
  let n = 0; for (const m of gateMeshes) { const { g } = m.userData; if (!g.passed) { m.userData.k = 0; m.visible = n < 5; m.material.color.setHex(n ? 0xffe3c4 : 0xff9a3c); m.material.opacity = [1, 0.75, 0.5, 0.32, 0.2][n] || 0; m.scale.setScalar(1); n++; } else { const k = m.userData.k += dt; m.visible = k < 0.6; m.material.color.setHex(g.hit ? 0x7dffb0 : 0x9aa3ad); m.material.opacity = (g.hit ? 0.9 : 0.35) * (1 - k / 0.6); m.scale.setScalar(1 + (g.hit ? k * 0.5 : 0)); } }
}

// ---- simulation state -> aircraft
export function pose(a, dt, t) {
  const att = sim.attitude(a.q), P = sim.P, FL = sim.FL;
  plane.position.copy(a.pos); plane.quaternion.copy(a.q);
  parts.ail[0].rotation.x = a.da; parts.ail[1].rotation.x = -a.da;
  const nF = FL.length - 1, fd = lerp(FL[Math.min(nF, Math.floor(a.flapPos))].deg, FL[Math.min(nF, Math.ceil(a.flapPos))].deg, a.flapPos % 1) * D2R;
  for (const f of parts.flaps) { const c = f.children[0]; if (c.userData.z0 === undefined) { c.userData.z0 = c.position.z; c.userData.d = c.geometry.parameters.depth; } f.rotation.x = fd; c.position.z = c.userData.z0 + fd * c.userData.d * 0.9; }
  if (parts.slats) { const k = clamp(a.flapPos / 1.5, 0, 1); for (const s of parts.slats) { s.position.set(0, -0.2 * k, -0.3 * k); s.visible = true; } }
  for (const s of parts.spl) s.rotation.x = -a.spl * 0.8; for (const e of parts.elev) e.rotation.x = -a.de * 0.9; parts.rud.rotation.y = a.dr;
  parts.gear.forEach((g, i) => { const ud = g.userData; if (ud.fixed) { g.position.y = ud.base + a.comp[i] * ud.stroke; if (ud.nose) g.rotation.y = a.steer || 0; for (const w of ud.wheels) w.rotation.x -= (a.wheelV[i] || 0) / ud.r * dt; return; }
    ud.slide.position.y = a.comp[i] * ud.stroke; if (ud.bogie) { const q = clamp(1 - a.comp[i] * 9, 0, 1) * 0.19; ud.bogie.rotation.x = q; ud.bogie.position.y = ud.bogie.userData.y0 ?? (ud.bogie.userData.y0 = ud.bogie.position.y); ud.bogie.position.y += Math.sin(q) * 0.99; } if (ud.nose) ud.slide.rotation.y = a.steer || 0; for (const w of ud.wheels) w.rotation.x -= (a.wheelV[i] || 0) / ud.r * dt;
    const up = 1 - a.gearPos; g.rotation.x = ud.nose ? (ud.fwd ? up : -up) * 1.5 : 0; g.rotation.z = ud.nose ? 0 : (ud.x > 0 ? 1 : -1) * -up * 1.5; g.visible = a.gearPos > 0.02; });
  for (const f of parts.fans) f.rotation.z += a.n1 * 0.02 * dt * 60; if (parts.rev) for (const s of parts.rev) s.position.z = s.userData.z0 + a.rev * 0.6;
  if (parts.prop) { const r = a.n1 / 100; parts.prop.blades.rotation.z += r * 45 * dt; parts.prop.blades.visible = r < 0.3; parts.prop.disc.material.opacity = clamp((r - 0.2) * 0.5, 0, 0.22); }
  const st = (t % 1.3) < 0.06; parts.strobe.forEach(s => s.material.opacity = st ? 1 : 0); parts.beacon.material.opacity = (t % 1) < 0.12 ? 1 : 0.15; parts.landing.material.opacity = 1;
  FLEXT.amt.value = P.kind === 'jet' ? a.flex || 0 : 0; return att;
}
// wing flex (spring-mass, ~1.4 Hz) and the pilot's head (spring-damper, ~2 Hz) from the load factor felt by the airframe
export function feel(a, dt) {
  if (dt <= 0) return; const acc = tmp.copy(a.vel).sub(a.lastVelV || a.vel).divideScalar(dt); a.lastVelV = (a.lastVelV || V3()).copy(a.vel);
  acc.y += G; const up = tv[3].set(0, 1, 0).applyQuaternion(a.q), rt = tv[4].set(1, 0, 0).applyQuaternion(a.q);
  a.nzM = lerp(a.nzM, clamp(acc.dot(up) / G, -1, 4), 1 - Math.exp(-dt * 25)); const ny = clamp(acc.dot(rt) / G, -1, 1), P = sim.P;
  const lift = 0.5 * sim.RHO * a.Vias * a.Vias * P.S * (sim.FL[a.flap].cl0 + P.CLA * a.alpha) / (P.M * G), tgt = (P.flexTip || FLEXT.tip) * (clamp(lift, -0.3, 2.5) - 0.32 * (a.nzM - clamp(lift, 0, 2.5)));
  const wn = 2 * Math.PI * 1.4, hw = 2 * Math.PI * 2.1, hd = a.head, rum = a.onGround ? (Math.hypot(a.vel.x, a.vel.z) / 70) * (a.surf[1] ? 0.35 : 1.4) * noise(a.t * 37, 7) : 0;
  for (let n = Math.ceil(dt / 0.012), h = dt / n; n > 0; n--) { // small steps keep the springs stable at low frame rates
    a.flexV += ((tgt - a.flex) * wn * wn - 0.18 * wn * a.flexV) * h; a.flex += a.flexV * h;
    hd[1] += (-hd[0] * hw * hw - 0.9 * hw * hd[1] - (a.nzM - 1) * G * 0.5 + rum * 6 + a.jolt * noise(a.t * 61, 8) * 30) * h; hd[0] += hd[1] * h; hd[3] += (-hd[2] * hw * hw - hw * hd[3] - ny * G * 0.4) * h; hd[2] += hd[3] * h; }
  a.flex = clamp(a.flex, -1.5, 3.6); hd[0] = clamp(hd[0], -0.12, 0.12); hd[2] = clamp(hd[2], -0.08, 0.08);
}

// ---- cameras
let gaze = 0, gazeV = 0, fovNow = 56; export const freeLook = { x: 0, y: 0 };
const setFov = (f, dt) => { fovNow = dt > 0 ? lerp(fovNow, f, 1 - Math.exp(-dt * 6)) : f; if (Math.abs(camera.fov - fovNow) > 0.02) { camera.fov = fovNow; camera.updateProjectionMatrix(); } };
const setNear = n => { if (camera.near !== n) { camera.near = n; camera.updateProjectionMatrix(); } }; // turned away from the runway, the window sill comes close; looking ahead, distance matters more
const floorY = (x, z) => { let y = 1.6; if (world && world.env.terrainH) y = Math.max(y, world.env.terrainH(x, z) + 3); return y; };
export const portrait = () => H > W;
let near = 0, dropV = 0, drop = 0; export const thud = k => { dropV -= k; }; // the camera sinks with a touchdown and springs back
function chase(a, att, dt) {
  // Close to the ground the camera stops following the nose, comes lower and nearer, so the flare shows as the aircraft rotating
  const hgt = a.pos.y - sim.mainH(), jet = sim.P.kind === 'jet', want = a.onGround && Math.hypot(a.vel.x, a.vel.z) < (jet ? 35 : 14) ? 0.3 : clamp(1 - (hgt - (jet ? 5 : 2)) / (jet ? 26 : 11), 0, 1); near = view.init ? want : lerp(near, want, 1 - Math.exp(-dt * 1.8));
  for (let n = Math.ceil(dt / 0.01), h = n ? dt / n : 0; n > 0; n--) { dropV += (-drop * 130 - dropV * 11) * h; drop += dropV * h; }
  const P = sim.P, rig = tq.setFromEuler(E.set(att.th * lerp(0.75, 0.06, near) + freeLook.y, att.psi + freeLook.x, -att.phi * 0.45, 'YXZ')), k = portrait() ? 1.22 : 1;
  tmp.set(0, P.chase[1] * (portrait() ? 1.1 : 1) * lerp(1, 0.62, near), P.chase[0] * k * lerp(1, 0.84, near)).applyQuaternion(rig).add(a.pos);
  if (view.init) { camPos.copy(tmp); camQ.copy(rig); view.init = false; } else { camPos.lerp(tmp, 1 - Math.exp(-dt * 7)); camQ.slerp(rig, 1 - Math.exp(-dt * 5)); }
  camPos.y = Math.max(camPos.y, 2.5); camera.position.copy(camPos); camera.position.y = Math.max(1.6, camera.position.y + drop * (jet ? 1 : 0.4)); camera.quaternion.copy(camQ).multiply(tq2.setFromEuler(E.set((portrait() ? -3 : lerp(-7, -4.5, near)) * D2R, 0, 0, 'XYZ'))); setFov(portrait() ? 70 : 56, view.fresh ? 0 : dt);
}
const showBody = on => { if (parts.body) { const m = parts.body[0].material; m.colorWrite = m.depthWrite = on; parts.body[1].visible = on; } }; // an unseen fuselage still casts its shadow
let lookX = 0, lookY = 0; const base = new THREE.Quaternion(), eye = V3();
function cockpit(a, att, dt) {
  const P = sim.P; // the pilot glances toward the runway in the turn, and eases back once it is ahead
  const to = Math.atan2(-(0 - a.pos.x), -(-sim.AIM - a.pos.z)), off = ((to - att.psi + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, want = a.onGround || sim.mode === 'free' && a.pos.z < 0 ? 0 : clamp(Math.abs(off) > 0.16 && Math.abs(off) < 2.3 ? off * 0.45 : 0, -0.5, 0.5);
  gazeV += ((want - gaze) * 5 - gazeV * 4.2) * Math.min(dt, 0.05); gaze += gazeV * Math.min(dt, 0.05); if (view.init) { gaze = want; gazeV = 0; view.init = false; }
  { const k = dt > 0 ? 1 - Math.exp(-dt / 0.07) : 1; lookX += (freeLook.x - lookX) * k; lookY += (freeLook.y * 2 - lookY) * k; if (view.fresh) { lookX = freeLook.x; lookY = freeLook.y * 2; } }
  const yaw = gaze + lookX, turn = Math.abs(yaw); // the head turns on a neck and leans a little toward the window
  tmp.set(P.eye.x + a.head[2] - Math.sin(yaw) * (P.kind === 'prop' ? 0.02 : 0.1), P.eye.y + a.head[0] + Math.min(0, lookY) * 0.02, P.eye.z + (1 - Math.cos(yaw)) * 0.05).applyQuaternion(a.q).add(a.pos); camera.position.copy(tmp);
  camera.quaternion.copy(a.q).multiply(tq.setFromEuler(E.set((portrait() ? -9 * D2R : deck.tip()) * Math.max(0, 1 - turn * 0.6) - a.head[0] * 0.25 + lookY, yaw, -a.head[2] * 0.3 + gaze * 0.04, 'YXZ'))); setFov(portrait() ? 84 : 62, view.fresh ? 0 : dt);
}
// the flight deck belongs to the airframe: undo the head movement, so the panel stays where it is when the pilot looks around
function seatDeck(a) { camera.updateMatrixWorld(); base.copy(camera.quaternion).invert(); deck.root.quaternion.copy(base).multiply(a.q).multiply(tq.setFromEuler(E.set(deck.tip(), 0, 0, 'YXZ'))); eye.copy(sim.P.eye).applyQuaternion(a.q).add(a.pos).sub(camera.position).applyQuaternion(base); deck.root.position.copy(eye); }
const lookFrom = (px, py, pz, tx, ty, tz) => { camera.position.set(px, Math.max(py, floorY(px, pz)), pz); camera.up.set(0, 1, 0); camera.lookAt(tx, ty, tz); };
function attract(a, t) { // slow orbit around the aircraft on final, framed so the menu text has room
  const P = sim.P, R = P.chase[0] * (P.kind === 'prop' ? 0.86 : 0.92) * (portrait() ? 1.5 : H < 520 ? 1.28 : 1), q = -0.62 + Math.sin(t * 0.05) * 0.32, psi = sim.attitude(a.q).psi, A = psi + Math.PI + q, y = R * (0.1 + 0.05 * Math.sin(t * 0.037));
  const cx = a.pos.x + Math.sin(A + Math.PI) * -R, cz = a.pos.z + Math.cos(A + Math.PI) * -R; lookFrom(cx, a.pos.y + y, cz, a.pos.x, a.pos.y, a.pos.z);
  camera.rotateY((portrait() ? 0 : H < 520 ? 21 : 14) * D2R); camera.rotateX((portrait() ? -13 : H < 520 ? -6 : -2) * D2R); setFov(portrait() ? 58 : 42, 0);
}
function brief(a, t) { // a slow drift down the approach, looking at the runway
  const k = (t * 0.021) % 1, e = 0.5 - 0.5 * Math.cos(k * Math.PI * 2), z = lerp(1500, 700, e), x = lerp(-420, 300, e), y = Math.min(lerp(230, 150, e), world && world.env.w.ceil ? world.env.w.ceil * 0.75 : 999); lookFrom(x, y, z, 0, 0, -760); camera.rotateX((portrait() ? -11 : 0) * D2R); setFov(portrait() ? 62 : 46, 0);
}
// ---- tyre smoke: puffs are stamped with flight time, so a replay shows the same smoke at the same moment
const puffs = [], pool = []; let puffTex = null;
export const clearSmoke = () => { puffs.length = 0; };
export function smoke(a, x, nose, k) {
  const g = sim.P.gear.find(q => !!q.nose === !!nose && (nose || Math.sign(q.o.x) === Math.sign(x))), v = tv[3].set(x, 0, g ? g.o.z : 0).applyQuaternion(a.q).add(a.pos), n = nose ? 3 : 6; for (let i = 0; i < n; i++) puffs.push({ t: a.t + i * 0.035, x: v.x + (Math.random() - 0.5) * 0.6, z: v.z + a.vel.z * i * 0.035, vx: a.vel.x * 0.3 + (Math.random() - 0.5) * 2 + sim.windNow.x * 0.6, vz: a.vel.z * 0.32 + sim.windNow.z * 0.6, k: k * (0.7 + Math.random() * 0.5), r: Math.random() * 6 });
  while (puffs.length > 90) puffs.shift();
}
function drawSmoke(t) {
  if (!puffTex) { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); for (let i = 0; i < 26; i++) { const an = Math.random() * 6.3, d = Math.random() * 34, r = 14 + Math.random() * 18, x = 64 + Math.cos(an) * d, y = 64 + Math.sin(an) * d, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, '#ffffff70'); q.addColorStop(1, '#ffffff00'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); } puffTex = new THREE.CanvasTexture(c); for (let i = 0; i < 24; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, fog: true })); s.visible = false; s.renderOrder = 6; scene.add(s); pool.push(s); } }
  const light = sim.env.tod.id === 'night' ? 0.24 : 0.8, big = sim.P.kind === 'jet' ? sim.P.size ? 1.35 : 1 : 0.4; let i = 0; for (let j = puffs.length - 1; j >= 0 && i < pool.length; j--) { const p = puffs[j], g = t - p.t; if (g < 0 || g > 2.2) continue; const s = pool[i++], e = 1 - Math.exp(-g * 2.2), z = (1.6 + e * 6.5) * big; s.visible = true; s.position.set(p.x + p.vx * e * 0.8, z * 0.34 + e * 0.5, p.z + p.vz * e * 0.8); s.scale.set(z * 1.25, z, 1); s.material.rotation = p.r + g * 0.4; s.material.opacity = Math.min(1, p.k * 1.7) * Math.min(1, g * 30) * (1 - g / 2.2) ** 1.6; s.material.color.setScalar(light); }
  for (; i < pool.length; i++) pool[i].visible = false;
}
// replay: four fixed shots cut to the moment of touchdown. `s` is seconds from touchdown, `td` the touchdown point.
export function replayShot(a, s, td, cam = 'auto') {
  if (cam === 'follow') { const at = sim.attitude(a.q), kk = sim.P.kind === 'jet' ? sim.P.size || 1 : 0.36, q = at.psi; lookFrom(a.pos.x + Math.sin(q) * 40 * kk - 5 * kk, a.pos.y + 7 * kk, a.pos.z + Math.cos(q) * 40 * kk, a.pos.x, a.pos.y + 1.5 * kk, a.pos.z); setFov(46, 0); return cam; }
  if (cam === 'side') { const kk = sim.P.kind === 'jet' ? sim.P.size || 1 : 0.36; lookFrom(a.pos.x + 44 * kk, a.pos.y + 1.5 * kk, a.pos.z - 2 * kk, a.pos.x, a.pos.y, a.pos.z); setFov(44, 0); return cam; }
  if (cam === 'runway') { const kk = sim.P.kind === 'jet' ? sim.P.size || 1 : 0.5, z = (td ? -td.d : -sim.AIM) - 70 * kk; lookFrom((td ? td.x : 0) + 34 * kk, 2.2, z, a.pos.x, a.pos.y, a.pos.z); setFov(clamp(2100 * kk / Math.max(30, camera.position.distanceTo(a.pos)) + 6, 9, 62), 0); return cam; }
  const P = sim.P, jet = P.kind === 'jet', k = jet ? P.size || 1 : 0.42, p = a.pos, tx = td ? td.x : 0, tz = td ? -td.d : -sim.AIM;
  if (!td) { lookFrom(p.x + 34 * k, p.y + 7 * k, p.z + 34 * k, p.x, p.y, p.z); setFov(42, 0); return 'chase'; }
  if (s < -5) { const q = p.z + (jet ? 30 : 12); lookFrom(tx - 26 * k, 5, tz + 190 * k, p.x, p.y, p.z); setFov(clamp(2400 * k / Math.max(60, camera.position.distanceTo(p)) + 8, 9, 50), 0); return 'threshold' + (q > 0 ? '' : ''); }
  if (s < -1.7) { lookFrom(p.x + 31 * k, p.y + 2.5 * k, p.z + 24 * k, p.x, p.y - 0.4, p.z - 4 * k); setFov(40, 0); return 'wing'; }
  if (s < 2.4) { lookFrom(tx + 15 * k + (jet ? 4 : 2), 1.0, p.z - (jet ? 6 : 3) + s * 1.2, p.x + 1.2 * k, p.y - (jet ? 2.4 * k : 0.7), p.z + 1); setFov(38, 0); return 'wheels'; }
  lookFrom(p.x - 24 * k, 5.5 * k + 1, p.z + 46 * k, p.x, p.y, p.z - 8 * k); setFov(42, 0); return 'roll';
}
export let shake = true; export const setShake = v => { shake = v; };

// ---- lightning: a forked bolt out ahead, one soft flash of the whole scene, and thunder after the time sound takes to arrive
let bolt = null, boltAt = 0, boltT = 9, boltHold = false; export const onBolt = { fn: null }; const calm = matchMedia('(prefers-reduced-motion:reduce)');
function lightning(dt, live) {
  const w = world && world.env.w, pf = post.mat.uniforms.flash; if (!w || !w.storm || !live) { pf.value = 0; if (bolt) bolt.visible = false; boltT = 9; return; }
  if (!bolt) { bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, fog: false, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); bolt.frustumCulled = false; bolt.renderOrder = 3; scene.add(bolt); }
  if (!boltHold || boltAt <= 0) boltT += dt; if ((boltAt -= dt) <= 0) { 
    boltAt = (w.storm === 2 ? 3.5 : 9) + Math.random() * (w.storm === 2 ? 7 : 14); boltT = 0; const near = 900 + Math.random() * 2600, yaw = Math.atan2(-(camera.matrixWorld.elements[8]), -(camera.matrixWorld.elements[10])) + (Math.random() - 0.5) * 1.5, X = camera.position.x + Math.sin(yaw) * near, Z = camera.position.z + Math.cos(yaw) * near, sx = Math.cos(yaw), sz = -Math.sin(yaw), P = [];
    const arm = (x, y, end, wd, n) => { for (let i = 0; i < n; i++) { const x2 = x + (Math.random() - 0.5) * 95, y2 = y + (end - y) / (n - i), q = [[x - wd, y], [x + wd, y], [x2 + wd * 0.9, y2], [x2 - wd * 0.9, y2]].map(([a, b]) => [X + sx * a, b, Z + sz * a]); P.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]); if (n > 9 && Math.random() < 0.3) arm(x2, y2, y2 * 0.45, wd * 0.45, 5); x = x2; y = y2; wd *= 0.97; } };
    arm(0, (w.ceil || 300) * 1.4 + 480, 0, near * 0.0016, 16); bolt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); if (onBolt.fn) onBolt.fn(near / 340);
  }
  const k = boltT < 0.06 ? 1 : Math.max(0, 1 - (boltT - 0.06) / 0.42) ** 2; bolt.visible = k > 0.02; bolt.material.opacity = k; pf.value = calm.matches ? 0 : k * 0.55;
}
export const boltNow = hold => { boltAt = 0; boltHold = !!hold; }; // for checks: strike now, and keep it lit
// the wreck is a function of the time since the crash, so the live view and the replay show the same break-up
export const crashScene = hit => { wreck.set(scene, hit); }, wrecked = () => wreck.ready();
function wreckShot(psi, s) {
  const P = sim.P, c = wreck.centre(), e = 1 - Math.exp(-s * 0.55), q = psi + 1.15 * e, R = P.chase[0] * (portrait() ? 1.5 : 1.06) * (1 + 0.12 * e), y = P.chase[1] * lerp(0.9, 0.62, e);
  lookFrom(c.x + Math.sin(q) * R, c.y + y, c.z + Math.cos(q) * R, c.x, c.y + (portrait() ? -2 : 0.5), c.z); setFov(portrait() ? 62 : 52, 0); view.init = true;
}
export function render(a, dt, t, o = {}) {
  const broken = o.wreck >= 0 && wreck.show(o.wreck); if (!broken) wreck.hide();
  const att = pose(a, dt, t); updateGuides(a, dt, t); const cp = !broken && view.mode === 'fly' && view.cockpit;
  if (broken) { wreckShot(att.psi, o.wreck); if (view.mode === 'replay' && !view.centre) { const v = Math.tan(camera.fov * D2R / 2); portrait() ? camera.rotateX(-Math.atan(0.52 * v)) : camera.rotateY(Math.atan(0.42 * v * W / H)); } } else if (view.mode === 'fly') (cp ? cockpit : chase)(a, att, dt); else if (view.mode === 'attract') attract(a, t); else if (view.mode === 'brief') brief(a, t); else if (view.mode === 'replay') { replayShot(a, o.s, o.td, view.centre ? view.cam : 'auto'); if (!view.centre) { const v = Math.tan(camera.fov * D2R / 2); portrait() ? camera.rotateX(-Math.atan(0.52 * v)) : camera.rotateY(Math.atan(0.42 * v * W / H)); } } // keep the aircraft clear of the result panel
  // from the seat only the wings and tail are drawn: they show in the rear windows
  setNear(cp && Math.abs(lookX) + Math.abs(lookY) > 0.12 ? 0.1 : 0.3);
  view.fresh = false; if (cp) seatDeck(a); plane.visible = !broken && view.mode !== 'brief' && !(cp && sim.P.kind === 'prop'); showBody(!cp);
  deck.update(dt, a, cp, quality > 0.7 ? 24 : 15);
  if (broken && shake) { const k = Math.exp(-o.wreck * 1.8) * 0.02; camera.rotateX(noise(o.wreck * 17, 9) * k); camera.rotateZ(noise(o.wreck * 15, 10) * k); }
  const vib = !broken && view.mode === 'fly' && shake ? (cp ? 0.35 : 1) * a.shake + a.jolt * 0.8 : 0;
  if (vib > 0.005) { camera.rotateX(noise(a.t * 23, 9) * vib * 0.006); camera.rotateY(noise(a.t * 19, 10) * vib * 0.004); camera.position.y += noise(a.t * 29, 11) * vib * (cp ? 0.02 : 0.12); }
  drawSmoke(a.t);
  if (world) world.update(camera.position, broken ? wreck.centre() : a.pos, a.q, t, dt, scene.fog, sim.windNow);
  if (world && world.drift) world.drift.update(camera.position, a, t, sim.windNow, sim.P.kind === 'jet' ? sim.P.size || 1 : 0.4, !broken && plane.visible && !(cp && Math.abs(lookX) < 1));
  lightning(dt, view.mode === 'fly' || view.mode === 'attract'); view.dip = Math.max(0, view.dip - dt * 4.5); draw();
}
const tv5 = new THREE.Vector2(), lampS = { on: false, p: V3(), d: V3() };
export function draw() {
  plane.updateMatrixWorld(); camera.updateMatrixWorld(); FLEXT.inv.value.copy(plane.matrixWorld).invert(); FLEXT.up.value.set(0, 1, 0).applyQuaternion(plane.quaternion).transformDirection(camera.matrixWorldInverse);
  LIGHTRES.value = lookMode === 'retro' ? post.rt.height : renderer.getDrawingBufferSize(tv[5]).y;
  if (lookMode === 'clean') { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
  const fx = lookMode === 'film' && tier.level > 0 && world ? post.fx : null; EMIT.value = fx ? 2.4 : 1;
  if (fx && camera.position.y < 500 && (world.wet || (world.water && tier.level > 1))) { renderer.getDrawingBufferSize(tv5); const hide = [...world.ground, ...(tier.level < 2 ? world.plants : []), deck.root, guides, aimBox]; if (bolt) hide.push(bolt); reflect(renderer, scene, camera, hide, tv5); } else noMirror();
  if (view.mode === 'still') post.mat.uniforms.flash.value = 0; post.mat.uniforms.time.value = performance.now() / 1000 % 100; post.mat.uniforms.dip.value = 1 - view.dip * 0.9; renderer.setRenderTarget(post.rt); renderer.render(scene, camera);
  if (fx && !post.proven) { // a device that cannot give back the depth of the picture keeps the plain one
    const gl = renderer.getContext(), f = renderer.properties.get(post.film).__webglFramebuffer; gl.bindFramebuffer(gl.FRAMEBUFFER, f); post.proven = true; const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (!ok) { post.fx = null; post.film.depthTexture = null; post.film.dispose(); setTier(0); noMirror(); draw(); return; } }
  const pu = post.mat.uniforms; if (fx) { lampS.on = plane.visible && !!parts.landing; lampS.p.set(0, 0.2, -4).applyQuaternion(plane.quaternion).add(plane.position); lampS.d.set(0, -0.07, -1).normalize().applyQuaternion(plane.quaternion); fx.run(post.film, camera, world, scene.fog, lampS); pu.tAO.value = fx.ao.texture; pu.tSh.value = fx.shafts.texture; pu.tBl.value = fx.bloom.texture; pu.fxK.value.set(tier.level > 1 ? 0.85 : 0, tier.level > 1 ? 1 : 0, 0.16); } else pu.fxK.value.set(0, 0, 0);
  renderer.setRenderTarget(null); renderer.render(post.sc, post.cam);
}
export function setView(cp) { if (view.cockpit === cp) return; view.cockpit = cp; view.init = view.fresh = true; view.dip = 1; }
export const project = v => v.project(camera);
export { plane, MODELS };
// One still for the share card, rendered at its own size. Runs in a single task, so nothing flickers on screen.
export function snapshot(a, w, h, shot) {
  const pr = renderer.getPixelRatio(), keep = { W, H, mode: view.mode, cp: view.cockpit, look: lookMode, vis: guides.visible }; W = w; H = h; renderer.setPixelRatio(1); renderer.setSize(w, h, false); camera.aspect = w / h; post.size();
  view.mode = 'still'; wreck.hide(); setNear(0.3); guides.visible = aimBox.visible = false; pose(a, 0, 0.5); plane.visible = true; showBody(true); deck.root.visible = false; shot(lookFrom, setFov); if (world) world.update(camera.position, a.pos, a.q, 1, 0, scene.fog, sim.windNow); view.dip = 0; draw();
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(canvas, 0, 0, w, h); view.mode = keep.mode; W = keep.W; H = keep.H; renderer.setPixelRatio(pr); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); post.size(); return c;
}
