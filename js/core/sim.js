// Flight simulation: aerodynamics, engines, landing gear and the approach path. No DOM and no rendering in here, so it runs
// the same in the browser and in the tests. tests/physics.test.mjs compares it with trajectories recorded from the first release.
import THREE from '../three.js';
import { D2R, G, FPM, KT, FT, clamp, lerp, mulberry } from './math.js';
import { PLANES } from './aircraft.js';

export const RW = 45, AIM = 320, RHO = 1.225, GS = 3 * D2R, DT = 1 / 240;
export let RL = 2700; // runway length, set per airport
export let P = PLANES.a320, FL, VAPP;
let M, S, B, CH, IX, IY, IZ, TMAX, TARM, CLA, KIND, CD0, CDG, CLQ, CLDE, CM0, CMA, CMQ, CMAD, CMDE,
  CYB, CYDR, CLB, CLP, CLR, CLDA, CLDR, CNB, CNP, CNR, CNDA, CNDR, DEMAX, DAMAX, DRMAX, GEAR, HARD;
// gas spring (polytropic, n = 1.35, static load at half stroke) + oil orifice damping (velocity squared, stiffer on rebound)
const OLEO_K = Math.pow(2, 1.35) - 1;
function oleo(s, sd, g) {
  const x = Math.min(s / g.stroke, 0.985);
  const spring = g.Fst * (Math.pow(1 / (1 - x), 1.35) - 1) / OLEO_K;
  const damp = sd > 0 ? g.cc * sd * sd : -g.cr * sd * sd;
  return Math.max(0, spring + damp + g.c1 * sd);
}

// ================= environment (set by the daily challenge or free flight) =================
// windRel is where the wind comes from relative to the runway heading (radians, + = from the right), speeds in m/s.
export let env = { seed: 1, rwyHdg: 360, windRel: 0, windSpd: 0, gustAmt: 0, turb: 0.25, ph: new Array(16).fill(0), startDX: 0, startDY: 0, turnDeg: 0, turnSign: 1, wet: false };
export function setEnv(e) {
  env = Object.assign({ wet: false, isWater: null, terrainH: null }, e);
  ({ seed, ph, windRel, windSpd, gustAmt, turb, startDX, startDY } = env); RL = env.RL || 2700;
}
let seed = 1, ph = env.ph, windRel = 0, windSpd = 0, gustAmt = 0, turb = 0.25, startDX = 0, startDY = 0;
// what the game wants to hear about: sounds, callouts, results. Everything is optional.
export const hooks = {};
const emit = (n, ...a) => { if (hooks[n]) hooks[n](...a); };

// Surface under a wheel. Concrete: long undulation (~1 cm over ~250 m), short waves, and the rock of 7.5 m slabs.
// Grass: rough and soft (bumps of a few cm, more rolling drag, less grip).
export const PAVED = (x, z) => (Math.abs(x) < RW / 2 + 7.5 && z < 80 && z > -RL - 30) || (x > 127 && x < 153 && z < 0 && z > -RL) || (x > 0 && x < 128 && (z > -26 && z < 0 || Math.abs(z + RL / 2) < 12 || z < -RL + 26 && z > -RL)) || (x > 150 && x < 260 && z < -650 && z > -1950);
function groundH(x, z) {
  if (PAVED(x, z)) return 0.010 * Math.sin(z / 41 + ph[3]) + 0.004 * Math.sin(z / 13.7 + x / 9 + ph[4]) + 0.0016 * Math.sin(z * 0.8378 + ph[5]);
  return 0.014 * Math.sin(z / 4.1 + x / 3.3) + 0.01 * Math.sin(x / 2.7 - z / 5.3 + ph[6]) + 0.005 * Math.sin(x * 1.9 + z * 2.3);
}
function flapCoef(fp) {
  const n = FL.length - 1, i = Math.min(n - 1, Math.floor(fp)), t = fp - i, a = FL[i], b = FL[Math.min(n, i + 1)];
  return { cl0: lerp(a.cl0, b.cl0, t), ac: lerp(a.ac, b.ac, t) * D2R, cd: lerp(a.cd, b.cd, t), cm: lerp(a.cm, b.cm, t) };
}
export function vstall(fi) { const f = FL[fi]; const clmax = f.cl0 + CLA * f.ac * D2R; return Math.sqrt(M * G / (0.5 * RHO * S * clmax)); }
// engines: jets via N1 (fan thrust falls off with speed); the Cessna via power and a fixed-pitch propeller
// --- turbofan (CFM56): gross thrust follows the fan law (~N1^2.3: idle ~25% N1 gives ~4% of rated thrust), minus ram drag
// (intake momentum, grows with airflow x speed). Net idle thrust on approach is about zero, as in the real engine.
const jetGross = n1 => P.engines * TMAX * Math.pow(Math.max(0, n1) / 100, 2.3);
const jetRam = (n1, V) => P.engines * TMAX * 0.00236 * Math.max(0, n1) / 100 * V;
// --- fixed-pitch propeller + piston engine. Power ~ manifold pressure x rpm; prop absorbs Cp(J)*rho*n^3*D^5, gives Ct(J)*rho*n^2*D^4
function propCoef(J) {
  const Ct = J < P.Jt ? P.Ct0 * (1 - Math.pow(J / P.Jt, 1.5)) : Math.max(-0.04, -0.12 * (J - P.Jt));
  const Cp = Math.max(-0.025, P.Cp0 * (1 - (J / P.Jp) ** 2));
  return [Ct, Cp];
}
function propState(rpm, thr, V) { // [thrust N, prop power W, engine power W]
  const n = Math.max(1, rpm / 60), J = Math.max(0, V) / (n * P.D), [Ct, Cp] = propCoef(J), r = rpm / P.rpmMax;
  const mapF = 0.11 + 0.89 * Math.pow(clamp(thr, 0, 1), 0.75); // throttle butterfly: manifold pressure rises fastest early in the travel
  return [Ct * RHO * n * n * P.D ** 4, Cp * RHO * n ** 3 * P.D ** 5, P.HP * r * mapF - 0.08 * P.HP * r * r];
}
export function propEq(thr, V) { let lo = 300, hi = 3300; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2, s = propState(m, thr, V); if (s[2] > s[1]) lo = m; else hi = m; } const rpm = (lo + hi) / 2; return { rpm, T: propState(rpm, thr, V)[0] }; }
export function engThrust(n1, V) { return jetGross(n1) - jetRam(n1, V); }
export function thrustToN1(T, V) { let lo = P.idleFlt || P.idle, hi = 100; for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (engThrust(mid, V) < T) lo = mid; else hi = mid; } return (lo + hi) / 2; }
function propLeverFor(T, V) { let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (propEq(m, V).T < T) lo = m; else hi = m; } return (lo + hi) / 2; }
// thrust lever -> N1 command (FADEC schedule) and back
export function leverToN1(l, idle) { const m = P.leverMap; for (let i = 1; i < m.length; i++) if (l <= m[i][0]) { const a0 = i === 1 ? idle : m[i - 1][1]; return lerp(a0, m[i][1], (l - m[i - 1][0]) / (m[i][0] - m[i - 1][0])); } return m[m.length - 1][1]; }
export function n1ToLever(n, idle) { const m = P.leverMap; for (let i = 1; i < m.length; i++) { const a0 = i === 1 ? idle : m[i - 1][1]; if (n <= m[i][1]) return clamp(lerp(m[i - 1][0], m[i][0], (n - a0) / (m[i][1] - a0)), 0, 1); } return 1; }
export function idleN1(a) { return a.onGround ? P.idle : (a.gear || a.flapPos >= 1 ? P.idleApp : P.idleFlt); } // ground / flight / approach idle

// ================= approach path (depends on aircraft speed) =================
export let path = [], startP = null, finalS = 0, gates = [], approach = {};
// approach: { turnDeg, turnSign, finalLen, circuit }. Built backwards from the aiming point, 3 degrees all the way.
export function buildPath(o = {}) {
  approach = Object.assign({ turnDeg: env.turnDeg, turnSign: env.turnSign }, o);
  const { turnDeg, turnSign } = approach;
  path = [];
  const fwd = psi => [-Math.sin(psi), -Math.cos(psi)];
  let x = 0, z = -AIM, psi = 0, s = 0;
  const push = () => path.push({ x, z, psi, s, y: s * Math.tan(GS) });
  push();
  const ds = P.kind === 'prop' ? 8 : 20, finalLen = approach.finalLen || P.path.final[turnDeg === 0 ? 0 : 1];
  const straight = len => { for (let d = 0; d < len; d += ds) { const f = fwd(psi); x -= f[0] * ds; z -= f[1] * ds; s += ds; push(); } };
  const turn = (deg, r) => { for (let d = 0; d < deg * D2R * r; d += ds) { psi += turnSign * ds / r; const f = fwd(psi); x -= f[0] * ds; z -= f[1] * ds; s += ds; push(); } };
  const r = P.path.r;
  straight(finalLen);
  if (approach.circuit) { // a full traffic pattern: final, base turn, downwind, crosswind turn, climb-out
    turn(180, r); straight(finalLen + RL + (P.kind === 'prop' ? 500 : 1800)); turn(180, r); straight(P.kind === 'prop' ? 500 : 1800);
    const alt = P.kind === 'prop' ? 245 : 400, end = s, climb = P.kind === 'prop' ? 0.085 : 0.13;
    for (const p of path) p.y = Math.min(p.s * Math.tan(GS), alt, (end - p.s) * climb + 40);
  } else {
    turn(turnDeg, r);
    if (turnDeg > 0) straight(P.path.lead);
  }
  startP = path[path.length - 1]; finalS = finalLen;
  // gates sit on the curved part only; on final the ILS takes over
  gates = [];
  const small = P.kind === 'prop', step = small ? 160 : 400;
  for (let i = path.length - 1; i > 0; i--) {
    const p = path[i];
    if (p.s < (approach.finalGates ? step * 1.4 : finalS - step * 0.75) || p.s > startP.s - step * 0.5 || Math.round(p.s) % (approach.circuit ? step * 2 : step) !== 0) continue;
    gates.push({ p, w: small ? 16 : 28, h: small ? 9 : 15, passed: false, hit: false });
  }
}
// How the game flies its landings (the bare model stays as it is, and the reference flights test that).
// The wing is set at a slightly higher angle as the flaps come down, so a jet comes down the approach about 3 degrees nose-up, like the real
// ones, instead of nearly 7. Same lift, same speeds, same trim: only the body angle changes, and the flare gets room above the runway.
// tailTh: the body angle at which the tail meets the runway with the main wheels on it.
export let glide = false, tailTh = 1; export const setGlide = v => { glide = v; };
const INC = { a320: 3, a330: 3, b738: 3.4 };
const setWing = fl => { const inc = glide ? INC[P.id] || 0 : 0; return inc ? fl.map((f, i) => { const d = inc * Math.min(1, i / P.landFlap); return { ...f, cl0: f.cl0 + CLA * d * D2R, ac: f.ac - d, cm: f.cm + CMA * d * D2R }; }) : fl; };
export function applyPlane(id, o) {
  P = PLANES[id];
  ({ M, S, B, CH, IX, IY, IZ, TARM, CLA, KIND, CD0, CDG, CLQ, CLDE, CM0, CMA, CMQ, CMAD, CMDE, CYB, CYDR, CLB, CLP, CLR, CLDA, CLDR, CNB, CNP, CNR, CNDA, CNDR, DEMAX, DAMAX, DRMAX } = P);
  TMAX = P.TMAX || 0; GEAR = P.gear; HARD = P.hard; FL = setWing(P.flaps); { const g = P.gear[1]; tailTh = Math.atan2(HARD.tail.y - g.o.y - 0.45 * g.stroke, HARD.tail.z - g.o.z); }
  VAPP = FL.map((f, i) => vstall(i) * P.vappK + P.vappAdd / KT + gustAmt * 0.5);
  buildPath(o);
}

// ================= simulation state =================
export const ctl = { sx: 0, sy: 0, ped: 0, lever: 0.4, kx: 0, ky: 0, kp: 0, kt: 0, brake: 0, at: true, law: 'real' };
export let mode = 'daily', spawn = { kind: 'approach' }; // spawn: { kind: approach | runway | air, alt, dist, dSpd }
export const setMode = m => { mode = m; }, setSpawn = o => { spawn = typeof o === 'string' ? { kind: o } : o; };
export const mainH = () => -GEAR[1].o.y;
export let A = null;
const V3 = () => new THREE.Vector3();
const tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion();
const tv = [V3(), V3(), V3(), V3(), V3(), V3(), V3(), V3()];
const W = V3();
export const windNow = W; // wind at the aircraft right now, in world axes

export function noise(t, i) { return (Math.sin(t * 0.37 + ph[i]) + 0.6 * Math.sin(t * 0.91 + ph[i + 1]) + 0.35 * Math.sin(t * 2.3 + ph[i + 2])) / 1.95; }
let TR = mulberry(seed ^ 0x5bd1e995); export const TS = [0, 0, 0, 0, 0];
function resetTurb() { TR = mulberry(seed ^ 0x5bd1e995); TS.fill(0); }
const gauss = () => (TR() + TR() + TR() + TR() - 2) * 1.732;
function stepTurb(dt, h, V) { // first-order (Dryden-like) filters; low-altitude length scale ~ height
  const L = clamp(Math.max(h, 4), 4, 300);
  for (let i = 0; i < 5; i++) { const k = Math.exp(-Math.max(V, 30) * dt / (i === 2 ? L * 0.5 : i > 2 ? 60 : L)); TS[i] = k * TS[i] + Math.sqrt(1 - k * k) * gauss(); }
}
// A squall line: surges that arrive over a few seconds and let go again, the wind veering as they pass, and sinking air underneath.
function squall(t, h, k, shear, sig, s) {
  const wave = (f, i) => Math.sin(t * f + ph[i]), surge = Math.max(0, wave(0.46, 0) * 0.6 + wave(0.27, 1) * 0.6) ** 2, veer = s * 0.3 * (wave(0.33, 2) * 0.6 + wave(0.19, 3) * 0.4) * k, near = clamp(h / 45, 0, 1);
  const mag = windSpd * shear + gustAmt * clamp(0.35 + 0.35 * TS[0] * k, 0, 1) + surge * s * 6 * k + TS[0] * k * sig * 0.25, a = windRel + veer;
  W.set(-Math.sin(a) * mag + TS[1] * k * sig * 0.35, (TS[2] * sig * 0.3 * clamp(h / 30, 0.2, 1) - Math.max(0, wave(0.38, 4)) ** 3 * s * 3.4 * near) * k, Math.cos(a) * mag);
  return W;
}
let gustIn = 1;
export function windAt(t, h) {
  const shear = clamp(Math.pow(Math.max(h, 0.5) / 10, 1 / 7), 0.55, 1.35); // 1/7 power law, reported wind at 10 m
  const sig = (0.35 + gustAmt * 0.3) * turb;
  const k = gustIn = glide && spawn.kind === 'approach' ? clamp(t / 8, 0, 1) : 1; // an approach opens in steady wind, and the gusts build while the pilot takes over
  const mag = windSpd * shear + gustAmt * clamp(0.5 + 0.5 * TS[0] * k, 0, 1) + TS[0] * k * sig * 0.4;
  if (glide && env.w && env.w.storm) return squall(t, h, k, shear, sig, env.w.storm === 2 ? 1 : 0.45);
  W.set(-Math.sin(windRel) * mag + TS[1] * k * sig * 0.6, TS[2] * k * sig * 0.5 * clamp(h / 30, 0.25, 1), Math.cos(windRel) * mag);
  return W;
}

export function attitude(q) {
  const f = tv[6].set(0, 0, -1).applyQuaternion(q), r = tv[7].set(1, 0, 0).applyQuaternion(q);
  const u = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  return { th: Math.asin(clamp(f.y, -1, 1)), phi: Math.atan2(-r.y, u.y), psi: Math.atan2(-f.x, -f.z) };
}

export function reset() {
  let fi, V, gam, psi, pos, gearDn = 1;
  if (spawn.kind === 'runway') { fi = P.toFlap; V = 0.5; gam = 0; psi = 0; pos = new THREE.Vector3(0, Math.max(...GEAR.map(g => -g.o.y - g.stroke * 0.45)), -60); }
  else if (spawn.kind === 'air') { fi = 0; V = (P.kind === 'prop' ? 100 : 210) / KT; gam = 0; psi = 0; gearDn = P.retract ? 0 : 1; V += (spawn.dSpd || 0) / KT; pos = new THREE.Vector3(spawn.x || 0, spawn.alt ?? (P.kind === 'prop' ? 450 : 760), spawn.dist ?? (P.kind === 'prop' ? 5000 : 11000)); }
  else { fi = (glide && P.gameFlap) || P.startFlap; V = VAPP[fi] + (P.kind === 'prop' ? 5 : 8) / KT + (spawn.dSpd || 0) / KT; gam = -GS; psi = startP.psi; const rx = Math.cos(psi), rz = -Math.sin(psi), k = glide ? 0 : P.kind === 'prop' ? 0.35 : 1; // the game starts exactly on the path
    pos = new THREE.Vector3(startP.x + rx * startDX * k, startP.y + startDY * k + mainH() + 0.5, startP.z + rz * startDX * k); }
  const track = gam; // an approach starts established: nose already into the wind, so that the path over the ground is the centreline and the 3 degree slope
  if (glide && spawn.kind === 'approach') {
    resetTurb(); windAt(0, pos.y); const d = new THREE.Vector3(-Math.sin(psi) * Math.cos(gam), Math.sin(gam), -Math.cos(psi) * Math.cos(gam)), along = d.dot(W);
    d.multiplyScalar(along + Math.sqrt(Math.max(0, V * V - W.lengthSq() + along * along))).sub(W); psi = Math.atan2(-d.x, -d.z); gam = Math.asin(clamp(d.y / V, -1, 1));
  }
  const qd = 0.5 * RHO * V * V, fc = flapCoef(fi);
  let alpha = 0, T = 0, deTrim = 0;
  if (spawn.kind !== 'runway') {
    const CL = M * G * Math.cos(gam) / (qd * S);
    const D = (CD0 + fc.cd + CDG * gearDn + KIND * CL * CL) * qd * S;
    T = D + M * G * Math.sin(gam);
    const Cm0p = CM0 + fc.cm + T * TARM / (qd * S * CH);
    alpha = (CL - fc.cl0 + CLDE * Cm0p / CMDE) / (CLA - CLDE * CMA / CMDE); // trim: lift = weight and pitching moment = 0
    deTrim = -(Cm0p + CMA * alpha) / CMDE;
  }
  const th = gam + alpha;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(th, psi, 0, 'YXZ'));
  const vel = new THREE.Vector3(-Math.sin(psi) * Math.cos(gam) * V, Math.sin(gam) * V, -Math.cos(psi) * Math.cos(gam) * V);
  resetTurb(); windAt(0, pos.y); if (spawn.kind !== 'runway') vel.add(W);
  const prop0 = P.kind === 'prop';
  let n1, lever0, rpm0 = 0;
  if (prop0) { lever0 = spawn.kind === 'runway' ? 0 : propLeverFor(T, V); rpm0 = propEq(lever0, spawn.kind === 'runway' ? 0 : V).rpm; n1 = rpm0 / 27; }
  else { const id = spawn.kind === 'runway' ? P.idle : gearDn || fi >= 1 ? P.idleApp : P.idleFlt; n1 = spawn.kind === 'runway' ? P.idle : Math.max(id, thrustToN1(T, V)); lever0 = n1ToLever(n1, id); }
  A = {
    pos, vel, q, w: V3(), t: 0,
    flap: fi, flapPos: fi, gear: gearDn, gearPos: gearDn, splArmed: P.spoilers, spl: 0, rev: 0,
    n1, de: deTrim, da: 0, dr: 0, ie: deTrim, steer: 0,
    gamHold: track, bankHold: 0, flareTh: null, flareT: 0, trim: deTrim, adot: 0, lastAlpha: alpha, spin: glide && spawn.kind !== 'runway' ? [0, 0, 0] : [1, 1, 1], comp: [0, 0, 0],
    onGround: spawn.kind === 'runway', wow: [false, false, false], td: null, bounce: false, airAfter: 0, tail: false, crashed: '', done: false,
    calls: new Set(), abrakeCmd: 0, noseFirst: false, offRwy: false, alpha, beta: 0, Vias: V, shake: 0, stallW: false, retard: false, maxComp: 0, lastV: V, tdT: 0, abrake: false,
    landings: 0, airborne: spawn.kind !== 'runway', wheelV: [0, 0, 0], surf: [1, 1, 1], slab: [-1, -1, -1], jolt: 0, wowPrev: [false, false, false], flex: 0, flexV: 0, nzM: 1, head: [0, 0, 0, 0], rpm: rpm0, n1Cmd: n1, thrust: T, detHold: 0, atN1: n1
  };
  if (spawn.kind === 'runway') { A.spin = [1, 1, 1]; A.td = null; } else A.spin = [0, 0, 0]; // wheels are stopped in flight: they spin up on contact
  ctl.lever = lever0; ctl.sx = ctl.sy = ctl.ped = 0;
  ctl.at = (P.kind === 'jet' && spawn.kind === 'approach');
  for (const g of gates) g.passed = g.hit = false;
  warnText = cautText = '';
  emit('reset');
}

// ================= physics step =================
export let warnText = '', cautText = '';
// The Cessna has no yaw damper, so a pilot's feet do that work: they cancel the yaw from the ailerons and the engine, stop the tail
// from wagging, and let the nose follow a gust slowly. The pedals add a steady sideslip on top.
function feet(a, dt, ped, rR, pR, rc, beta, hV0, qdS) {
  const want = -ped * 11 * D2R, k = ctl.raw ? 0.45 : 1; a.betaS = lerp(a.betaS ?? beta, beta, dt / 1.6);
  const torque = Math.max(0, a.thrust) * (0.035 + 0.03 * clamp(a.alpha, 0, 0.3)) / (qdS * B);
  const need = IY * ((rc + (a.betaS - want) * 1.1 + (beta - a.betaS) * 0.25) - rR) * 2.6 / (qdS * B) - CNB * beta - (CNP * pR + CNR * rR) * B * hV0 - CNDA * a.da + torque;
  return clamp(need / CNDR * k + (1 - k) * ped * DRMAX, -DRMAX, DRMAX);
}
export function step(dt) {
  const a = A; a.t += dt;
  const q = a.q;
  // ---- frames ----
  const fwd = tv[0].set(0, 0, -1).applyQuaternion(q);
  const att = attitude(q);
  const h = a.pos.y - mainH(); // main gear height (uncompressed)
  stepTurb(dt, Math.max(0, h), a.Vias || 70);
  windAt(a.t, Math.max(0, h + 3));
  const air = tv[1].copy(a.vel).sub(W);
  const vb = tv[2].copy(air).applyQuaternion(tq.copy(q).invert());
  const V = Math.max(1, vb.length());
  const u = -vb.z;
  const alpha = Math.atan2(-vb.y, Math.max(1, u));
  const beta = Math.asin(clamp(vb.x / V, -1, 1));
  a.alpha = alpha; a.beta = beta; a.Vias = V;
  a.adot = lerp(a.adot, clamp((alpha - a.lastAlpha) / dt, -1, 1), 0.08); a.lastAlpha = alpha;
  a.thdot = lerp(a.thdot || 0, (att.th - (a.lastTh ?? att.th)) / dt, 0.05); a.lastTh = att.th;
  const qd = 0.5 * RHO * V * V;
  const pR = -a.w.z, qR = a.w.x, rR = -a.w.y; // roll right+, pitch up+, yaw right+

  // ---- systems ----
  const fTarget = a.flap; a.flapPos += clamp(fTarget - a.flapPos, -dt / 3.5, dt / 3.5);
  a.gearPos += clamp(a.gear - a.gearPos, -dt / 6, dt / 6);
  const fc = flapCoef(a.flapPos);
  const sx = clamp(ctl.sx + ctl.kx, -1, 1), sy = clamp(ctl.sy + ctl.ky, -1, 1), ped = clamp(ctl.ped + ctl.kp, -1, 1);

  // ---- thrust levers, autothrust and engine dynamics ----
  const prop = P.kind === 'prop', idle = prop ? 0 : idleN1(a);
  if (ctl.kt) { // keyboard: levers move at a hand's pace and click into the Airbus detents
    const prev = ctl.lever;
    if (a.detHold > 0) a.detHold -= dt;
    else ctl.lever = clamp(ctl.lever + ctl.kt * (prop ? 0.6 : 0.35) * dt, a.onGround && P.reverse ? -0.35 : 0, 1);
    for (const [d] of P.detents) if (d < 1 && (prev - d) * (ctl.lever - d) < 0) { ctl.lever = d; a.detHold = 0.35; }
  } else a.detHold = 0;
  if ((!a.onGround || !P.reverse) && ctl.lever < 0) ctl.lever = 0;
  if (ctl.at && !prop && !a.onGround) {
    // speed mode: thrust needed = current thrust minus the measured deceleration plus a gentle speed correction,
    // turned into an N1 command through the engine model and limited between idle and climb thrust
    const tgt = a.flap >= P.landFlap ? VAPP[a.flap] : glide && a.flap >= P.landFlap - 2 ? VAPP[a.flap] + 3 / KT : Math.max(VAPP[a.flap], Math.min(165 / KT, FL[a.flap].vfe / KT - 12 / KT));
    const thrustNow = a.thrust, gsp = a.vel.length(); a.accF = lerp(a.accF || 0, (gsp - (a.lastGs ?? gsp)) / dt, 0.01); a.lastGs = gsp; // inertial speed trend (gust-free)
    a.vF = lerp(a.vF ?? u, u, 0.01); const err = clamp(tgt - a.vF, -8, 8); // pitot-like: forward airspeed, ~0.4 s smoothing
    const clN1 = leverToN1(P.detents.length ? P.detents[0][0] : 0.9, idle), Tlo = engThrust(idle, V), Thi = engThrust(clN1, V);
    a.Tint = clamp((a.Tint ?? a.thrust) + M * 0.05 * err * dt, Tlo, Thi); // anti-windup: integrator stays within what the engines can give
    let Treq = a.Tint + M * (0.25 * err - 0.7 * a.accF), rate = 4;
    if (glide) { // the game's autothrust looks ahead: the thrust that would hold this speed right now, plus what it takes to be back on speed in about three seconds
      const acc = (gsp - (a.gsP ?? gsp)) / dt, trend = (u - (a.uP ?? u)) / dt; a.gsP = gsp; a.uP = u;
      a.accQ = lerp(a.accQ || 0, acc, dt / 0.15); a.trendF = lerp(a.trendF || 0, clamp(trend - acc, -6, 6), dt / 0.6); // the wind's share of the speed trend
      a.Thold = lerp(a.Thold ?? thrustNow, thrustNow - M * a.accQ, dt / 0.35);
      const e = tgt - u + clamp(-a.trendF * 1.2, -2.5, 2.5); a.errF = lerp(a.errF ?? e, e, dt / 0.3);
      Treq = a.Thold + M * clamp(a.errF * 0.36, -0.8, 1.3); if (a.errF > -2) Treq = Math.max(Treq, a.Thold * 0.4); rate = 22;
      if (h < 12 && a.errF < 5) Treq = Math.min(Treq, engThrust(a.atN1, V)); // in the flare the speed is meant to bleed off: no more power, unless it is really getting slow
      // small excess speed never closes the throttles
    }
    a.atN1 = Math.max(idle, a.atN1 + clamp(clamp(thrustToN1(Treq, V), idle, clN1) - a.atN1, -rate * dt, rate * dt));
    ctl.lever = n1ToLever(a.atN1, idle);
    if (h < (P.id === 'b738' ? 6 : 3)) { ctl.lever = 0; a.atN1 = idle; } // 737 autothrottle retards itself; Airbus waits for "RETARD"
  } else { a.atN1 = a.n1; a.Tint = a.thrust; a.gsP = a.uP = a.errF = a.Thold = undefined; a.accQ = a.trendF = 0; }
  a.lastV = V;
  let thrust, gross = 0;
  if (prop) {
    // piston + fixed-pitch prop: rpm comes from the balance of engine and prop power (so it climbs with airspeed in a dive)
    const st = propState(a.rpm, ctl.lever, Math.max(0, u)), w = a.rpm * Math.PI / 30;
    a.rpm = clamp(a.rpm + (st[2] - st[1]) / (P.Iprop * Math.max(w, 30)) * dt * 30 / Math.PI, 350, 3200);
    a.n1 = a.rpm / 27; a.n1Cmd = a.n1; a.propQ = Math.max(0, st[1]) / Math.max(w, 30);
    thrust = st[0]; gross = Math.max(0, thrust);
  } else {
    // FADEC: lever -> N1 command; reverser sleeves take ~2 s to translate and reverse thrust is locked out until they're open
    const revCmd = P.reverse && ctl.lever < -0.05 && a.onGround;
    a.rev += clamp((revCmd ? 1 : 0) - a.rev, -dt / 2, dt / 2);
    let cmd = ctl.lever >= 0 ? leverToN1(ctl.lever, idle) : idle;
    if (revCmd) cmd = a.rev > 0.95 ? idle + (-ctl.lever / 0.35) * (P.revMax - idle) : idle;
    if (!revCmd && a.rev > 0.05) cmd = idle;
    a.n1Cmd = cmd;
    // spool: acceleration limited by the fuel schedule (slow from low N1: ~6 s flight idle -> go-around thrust, ~5 s from approach idle,
    // ~7 s from ground idle; cf. the 8 s rule in 14 CFR 33.73), a deceleration limit, and first-order settling near the target
    const brisk = glide ? 1.5 : 1, acc = Math.min(15, 3 + 0.3 * (a.n1 - 20)) * brisk, dec = 5 + 0.12 * a.n1; // the game's engines pick up sooner; they wind down as before
    a.n1 += clamp((cmd - a.n1) / (glide && cmd > a.n1 ? 0.4 : 0.6), -dec, acc) * dt;
    gross = jetGross(a.n1);
    thrust = gross - jetRam(a.n1, V);
  }
  a.thrust = thrust;

  // ---- flight controls ----
  const qdS = Math.max(qd, 300) * S, hV0 = 1 / (2 * Math.max(V, 20));
  const ra = h * FT;
  const guard = glide && ctl.hold && !ctl.raw && ra < 90, room = guard ? clamp((tailTh - 0.9 * D2R - att.th - a.thdot * 0.7) / (3 * D2R), 0, 1) : 1;
  a.vyA = lerp(a.vyA || 0, (a.vel.y - (a.vyP ?? a.vel.y)) / dt, dt / 0.12); a.vyP = a.vel.y;
  const slack = -(a.vel.y + clamp(a.vyA, -3, 3) * 0.45) - Math.min(2.6, 0.6 + h * 0.31), settle = clamp(slack / 0.6, 0, 1), ease = clamp(slack * 1.6, -2.2, 0) * D2R; // ease: once the sink is slower than that, the nose comes down a little, so the aircraft keeps settling instead of floating along the runway
  // settle: // how much of a pull is still wanted: it eases as the sink nears a gentle glide, slower the closer the wheels are
  const law = ctl.law === 'fbw' ? 'fbw' : P.law, light = glide && prop && ctl.hold; // light: the Cessna in the game, whose small inertia needs a quicker hand and foot than an airliner
  if (!a.onGround && law === 'fbw') {
    // Assisted: Airbus-style normal law (dynamic inversion): stick = roll rate / pitch rate, neutral holds bank and flight path
    let pCmd;
    if (Math.abs(sx) > 0.03) { pCmd = sx * 22 * D2R; a.bankHold = att.phi + pR * (ctl.soft ? 0.2 : 0.5); }
    else { a.bankHold = clamp(a.bankHold, -33 * D2R, 33 * D2R); if (Math.abs(a.bankHold) < 1.5 * D2R) a.bankHold *= 1 - dt; pCmd = clamp((a.bankHold - att.phi) * 1.5, -8 * D2R, 8 * D2R); }
    if (Math.abs(att.phi) > 67 * D2R) pCmd = -Math.sign(att.phi) * 12 * D2R;
    const ClNeed = IZ * (pCmd - pR) * (light ? 8 : 3) / (qdS * B) - (CLP * pR + CLR * rR) * B * hV0 - CLB * beta - CLDR * a.dr + (light ? (a.propQ || 0) * 0.9 / (qdS * B) : 0);
    a.da = clamp(ClNeed / CLDA, -DAMAX, DAMAX);
    const gam = Math.asin(clamp(a.vel.y / Math.max(1, a.vel.length()), -1, 1));
    const turnFF = (G / V) * Math.tan(att.phi) * Math.sin(att.phi);
    let qCmd;
    if (ra < 50) {
      if (a.flareTh === null) { a.flareTh = att.th; a.flareT = 0; }
      a.flareT += dt;
      if (Math.abs(sy) > 0.03) a.flareTh = att.th;
      const target = a.flareTh - Math.min(2 * D2R, ctl.hold ? 0 : a.flareT * 2 * D2R / 8);
      qCmd = Math.abs(sy) > 0.03 ? sy * (glide && sy > 0 ? 8.5 : 5) * D2R : (target - att.th) * 1.2; // the flare answers the hand faster than the approach does
    } else {
      if (a.flareTh !== null && ra > 60) a.flareTh = null;
      if (Math.abs(sy) > 0.03) { qCmd = sy * 5 * D2R + turnFF; a.gamHold = gam + (ctl.soft ? clamp((fc.cl0 + CLA * alpha + CLDE * a.de - M * G / (qdS * Math.cos(att.phi))) / CLA, -0.05, 0.05) * 0.9 : 0); } // soft: hold the path the nose is already taking us to, so the nose does not drop back when the stick is let go
      else qCmd = clamp((a.gamHold - gam) * 1.0, -3 * D2R, 3 * D2R) + turnFF;
    }
    if (guard) qCmd = Math.min(qCmd, Math.max(-1.5 * D2R, (tailTh - 1.6 * D2R - att.th) * 1.1)); if (guard && ctl.lever < 0.3 && settle < 1 && qCmd > 0) qCmd = slack < 0 ? Math.min(qCmd, ease) : qCmd * settle; // at idle, a pull stops the descent but does not climb away again // near the runway the nose comes up more and more slowly as the tail runs out of room
    const aProt = fc.ac - 2.5 * D2R;
    if (alpha > aProt && qCmd > 0) qCmd = Math.min(qCmd, (aProt - alpha) * 3);
    if (att.th > 28 * D2R) qCmd = Math.min(qCmd, 0);
    if (att.th < -14 * D2R) qCmd = Math.max(qCmd, 0);
    const CmRest = CM0 + fc.cm + CMA * alpha + (CMQ * qR + CMAD * a.adot) * CH * hV0 + Math.max(0, thrust) * (1 - a.rev) * TARM / (qdS * CH);
    if (prop) { // on a light aircraft the propwash over the elevator and the ground-effect moment are too big to leave out
      const r16p = (16 * Math.max(0.3, h + 3.3) / B) ** 2, wash = 1 + 0.35 * clamp(a.thrust / P.PROP_T0, 0, 1);
      a.de = clamp((IX * (qCmd - qR) * 2.5 / (qdS * CH) - CmRest + 0.11 / (1 + r16p)) / (CMDE * wash), -DEMAX, DEMAX);
    } else a.de = clamp((IX * (qCmd - qR) * 2.5 / (qdS * CH) - CmRest) / CMDE, -DEMAX, DEMAX);
    a.trim = a.de;
    const rc = G * Math.tan(att.phi) / V, betaCmd = -ped * 8 * D2R;
    if (light) a.dr = feet(a, dt, ped, rR, pR, rc, beta, hV0, qdS); else {
    const CnNeed = IY * ((rc + (beta - betaCmd) * 1.5) - rR) * 2 / (qdS * B) - CNB * beta - (CNP * pR + CNR * rR) * B * hV0 - CNDA * a.da;
    a.dr = clamp(CnNeed / CNDR, -DRMAX, DRMAX); }
  } else if (!a.onGround) {
    // Realistic: stick moves the surfaces directly. Trim slowly follows to hold attitude when the stick is centred
    // (frozen below 50 ft, so the flare is yours). Yaw damper with turn coordination, limited to +/-6 deg of rudder.
    const es = Math.sign(sy) * Math.abs(sy) ** 1.35;
    const near = glide && ctl.hold && ra < 60; // the nose stays where it is left in the flare too
    let hold = 0; if (near) { // the trim keeps up with the thrust coming off and the cushion of air under the wing, so the pull that is left is all flare
      const need = -(CM0 + fc.cm + CMA * alpha + Math.max(0, thrust) * (1 - a.rev) * TARM / (qdS * CH) - 0.11 / (1 + (16 * Math.max(0.3, h + 3.3) / B) ** 2)) / (CMDE * (prop ? 1 + 0.35 * clamp(a.thrust / P.PROP_T0, 0, 1) : 1));
      a.trim = clamp(a.trim + clamp((need - a.trim) * 5, -0.35, 0.35) * dt, -DEMAX, DEMAX);
      const free = Math.abs(sy) < 0.05; if (!free || a.nearTh == null) a.nearTh = att.th + (free ? 0 : a.thdot * 0.25);
      let q = free ? clamp((a.nearTh - att.th) * 1.2, -2 * D2R, 2 * D2R) : 9; if (guard) { q = Math.min(q, (tailTh - 1.6 * D2R - att.th) * 1.1 + (free ? 0 : 0.8 * D2R)); if (ctl.lever < 0.3 && slack < 0 && (!free || a.vel.y > 0.2)) q = Math.min(q, ease); else if (!free && ctl.lever < 0.3 && settle < 1) q = Math.min(q, settle * 4 * D2R); }
      const least = Math.min(q, clamp(sy, 0, 1) * 5 * D2R * (ctl.lever < 0.3 ? settle : 1)); if (!free && sy > 0 && slack > 0 && qR < least) q = least; // a pull always raises the nose, even while the thrust coming off is lowering it
      if (free || q < qR || q === least) hold = clamp(IX * (q - qR) * 1.8 / (qdS * CH * CMDE), -0.3 * DEMAX, 0.3 * DEMAX);
    } else { a.nearTh = null; if (Math.abs(sy) < 0.05 && ra > 50) a.trim = clamp(a.trim + clamp(-a.thdot * 1.5, -1.2 * D2R, 1.2 * D2R) * dt, -DEMAX, DEMAX); }
    const up = near && !ctl.raw && ctl.lever < 0.3 && settle < 1 ? room * settle : room;
    a.de = clamp(a.trim + hold + (es > 0 ? es * up : es) * DEMAX * (prop ? near ? 0.35 : 0.85 : near ? 0.5 : 0.55), -DEMAX, DEMAX);
    a.da = clamp(sx, -1, 1) * DAMAX;
    if (ctl.hold) { // hands off: a light, limited trim keeps the bank where the pilot left it. Gusts still push it around.
      if (Math.abs(sx) > 0.03) a.bankHold = att.phi + pR * 0.2;
      else a.da = clamp((IZ * (clamp((a.bankHold - att.phi) * 1.2, -8 * D2R, 8 * D2R) - pR) * (light ? 6 : 2.5) / (qdS * B) - (CLP * pR + CLR * rR) * B * hV0 - CLB * beta - CLDR * a.dr) / CLDA, -0.4 * DAMAX, 0.4 * DAMAX);
    }
    const rc = G * Math.tan(att.phi) / V;
    if (light) { a.dr = feet(a, dt, ped, rR, pR, rc, beta, hV0, qdS); a.da = clamp(a.da + (ctl.raw ? 0 : (a.propQ || 0) * 0.9 / (qdS * B * CLDA)), -DAMAX, DAMAX); } else {
    const yd = P.yawDamper ? clamp((-(rR - rc) * 2.2 + beta * 1.4) * clamp(3175 / qd, 0.4, 3), -10 * D2R, 10 * D2R) : 0;
    a.dr = clamp(ped * DRMAX * 0.6 + yd * (1 - Math.abs(ped) * 0.7), -DRMAX, DRMAX); }
  } else {
    a.da = clamp(sx, -1, 1) * DAMAX;
    if (glide && ctl.hold && Math.abs(sx) < 0.6) a.da = clamp(a.da - (att.phi * 5 + pR * 2.2) * DAMAX * (ctl.raw ? 0.6 : 1) * (1 - Math.abs(sx) / 0.6), -DAMAX, DAMAX); // into-wind aileron keeps the wings level on the runway
    a.de = clamp(a.trim * 0.3 * (guard ? room : 1) + (sy > 0 ? sy * room : sy) * DEMAX * 0.8, -DEMAX, DEMAX);
    a.dr = ped * DRMAX;
    if (glide && ctl.hold && a.td && !a.wow[0] && ctl.lever < 0.3) { // rolling on the main wheels: the nose is flown down, not dropped. A pull holds it off for as long as the tail has the airflow to do it
      const d = Math.max(0, att.th / D2R), down = Math.min(2.6, 0.7 + 0.45 * d), grip = clamp((V / VAPP[P.landFlap] - 0.74) / 0.12, 0, 1), want = (sy > 0.03 ? -down * (1 - Math.min(1, sy * 1.25) * 0.9 * grip) : -down + Math.min(0, sy) * 3) * D2R; // grip: as the speed goes, even a full pull lets the nose down while the tail can still do it gently
      a.qdF = lerp(a.qdF || 0, (qR - (a.qP ?? qR)) / dt, dt / 0.06); a.qP = qR;
      a.deN = clamp((a.deN ?? a.deAir ?? 0) + IX * ((want - qR) * 4 - a.qdF) / (qdS * CH * CMDE) * dt / 0.1, -DEMAX, DEMAX * 1.5); // the stabiliser helps, so it reaches past the elevator alone
      a.de = a.deN;
    } else a.deN = a.qP = undefined;
  }
  if (!a.onGround) a.deAir = a.de;

  // ---- aerodynamics ----
  const F = tv[3].set(0, 0, 0), Mb = tv[4].set(0, 0, 0); // body frame
  if (V > 2) {
    // ground effect (McCormick): induced drag x phi, plus lift gain and nose-down moment seen in flight tests
    const hw = Math.max(0.3, h + 3.3), r16 = (16 * hw / B) ** 2, gphi = r16 / (1 + r16), gef = 1 - gphi;
    const hV = 1 / (2 * V), ph_ = pR * B * hV, qh = qR * CH * hV, rh = rR * B * hV;
    let CL;
    const ac = fc.ac;
    if (alpha <= ac) CL = fc.cl0 + CLA * alpha;
    else { const clmax = fc.cl0 + CLA * ac; CL = clmax - Math.min(1, (alpha - ac) / (6 * D2R)) * clmax * 0.38; }
    if (alpha < -10 * D2R) CL = fc.cl0 + CLA * -10 * D2R;
    CL += CLQ * qh + CLDE * a.de + (glide ? 0.2 : 0.37) * gef; if (glide && ctl.hold && !a.onGround && sy > 0 && ra < 60) CL += 0.14 * sy * room * clamp((60 - ra) / 20, 0, 1) * settle; // the wing takes hold with the pull, instead of first losing lift to the elevator
    CL -= a.spl * Math.max(0, CL) * 0.6;
    const CD = CD0 + fc.cd + CDG * a.gearPos + KIND * CL * CL * gphi + a.spl * 0.07 + Math.abs(beta) * 0.25 + (glide && ctl.hold && !a.onGround && ra < 50 && ctl.lever < 0.12 && P.kind === 'jet' ? 0.05 * clamp((50 - ra) / 20, 0, 1) : 0); // idle in the flare: the speed comes off, so the aircraft settles instead of hanging
    const CY = CYB * beta + CYDR * a.dr;
    const vh = tv[5].copy(vb).divideScalar(V);
    const liftDir = tv[6].set(1, 0, 0).cross(vh).normalize();
    F.addScaledVector(liftDir, CL * qd * S).addScaledVector(vh, -CD * qd * S);
    F.x += CY * qd * S;
    const Cm = CM0 + fc.cm + CMA * alpha + CMQ * qh + CMAD * a.adot * CH * hV + CMDE * a.de * (P.kind === 'prop' ? 1 + 0.35 * clamp(a.thrust / P.PROP_T0, 0, 1) : 1) - 0.11 * gef;
    const Cl = CLB * beta + CLP * ph_ + CLR * rh + CLDA * a.da + CLDR * a.dr;
    const Cn = CNB * beta + CNP * ph_ + CNR * rh + CNDA * a.da + CNDR * a.dr;
    Mb.x += Cm * qd * S * CH;
    Mb.z += -Cl * qd * S * B;
    Mb.y += -Cn * qd * S * B;
    a.stallT = alpha > fc.ac - 1.5 * D2R && !a.onGround ? (a.stallT || 0) + dt : 0; a.stallW = a.stallT > 0.35; // filtered like a real stall warning
    if (alpha > fc.ac) { Mb.z += noise(a.t * 9, 9) * 0.012 * qd * S * B; Mb.x += noise(a.t * 11, 10) * 0.03 * qd * S * CH; } // stall buffet
    const tq_ = (light ? 0.7 : 1) * turb * clamp(h / 40, 0.25, 1) * qd * S; // turbulence moments (as coefficients, so they scale with the airframe)
    Mb.z += TS[3] * gustIn * 0.0035 * tq_ * B; Mb.x += TS[4] * gustIn * 0.005 * tq_ * CH;
  }
  // thrust (forward, or reverse) with nose-up couple from underslung engines
  const tFwd = prop ? thrust : gross * (1 - a.rev) - gross * a.rev * 0.35 - jetRam(a.n1, V); // reverse: cascades turn ~35% of fan flow forward
  F.z += -tFwd;
  Mb.x += Math.max(0, tFwd) * TARM;
  if (P.kind === 'prop') { // engine torque rolls left, slipstream/P-factor yaws left
    Mb.z += (a.propQ || 0) * 0.9; Mb.y += Math.max(0, thrust) * (0.035 + 0.03 * clamp(alpha, 0, 0.3)); // torque reaction + slipstream/P-factor
  }

  // to world
  const Fw = tv[5].copy(F).applyQuaternion(q);
  Fw.y -= M * G;
  const Mw = tv[7].copy(Mb); // body torque (kept in body)

  // ---- ground contacts ----
  let wowCount = 0, firstTouch = false; a.wowPrev = a.wow.slice();
  const qi = tq2.copy(q).invert();
  for (let i = 0; i < 3; i++) {
    const g = GEAR[i];
    if (a.gearPos < 0.98) { a.wow[i] = false; continue; }
    const Pt = tv[1].copy(g.o).applyQuaternion(q).add(a.pos);
    const gh = groundH(Pt.x, Pt.z), paved = PAVED(Pt.x, Pt.z);
    if (Pt.y >= gh) { a.wow[i] = false; a.comp[i] = 0; a.spin[i] = Math.max(0, a.spin[i] - dt / 25); a.wheelV[i] *= 1 - dt * 0.3; continue; }
    const comp = gh - Pt.y;
    const r = tv[2].copy(g.o).applyQuaternion(q);
    const vp = tv[6].copy(a.vel).add(tv[0].set(0, 0, 0).copy(new THREE.Vector3().copy(a.w).applyQuaternion(q)).cross(r));
    a.comp[i] = comp / g.stroke;
    if (!a.wow[i] && !g.nose && !a.td && a.airborne) firstTouch = vp.y;
    if (!a.wow[i] && !g.nose && a.td && a.airAfter > 0.25) a.bounce = true;
    a.wow[i] = true; if (!g.nose) wowCount++;
    a.maxComp = Math.max(a.maxComp, comp / g.stroke);
    // road input: the strut sees the ground rising under it as the wheel rolls; seal friction makes small bumps come through sharp
    const ghd = (groundH(Pt.x + vp.x * 0.004, Pt.z + vp.z * 0.004) - gh) / 0.004, sd = -(vp.y - ghd);
    const Fy = Math.max(0, oleo(comp, sd, g) + 0.05 * g.Fst * Math.tanh(sd / 0.03));
    // wheel frame on the ground
    const wpsi = att.psi - (g.nose ? a.steer : 0);
    const fx = -Math.sin(wpsi), fz = -Math.cos(wpsi);
    if (g.nose && !a.td && a.airborne) a.noseFirst = true;
    const vf = vp.x * fx + vp.z * fz, vl = vp.x * -fz + vp.z * fx; // lateral axis = right
    const mu = paved ? (env.wet ? 0.5 : 0.8) : 0.45; // wet concrete gives up about a third of its grip
    const Flat = -clamp(vl / (glide ? Math.max(0.35, Math.abs(vf) * 0.2) : 0.35), -1, 1) * mu * Fy; // in the game a tyre's side grip builds with its slip angle, so touching down with some crab left tugs the nose straight instead of tripping the aircraft
    let brakeF = 0;
    if (!g.nose) brakeF = (ctl.brake || a.abrakeCmd || 0) * (env.wet && paved ? 0.3 : 0.45) * Fy;
    const spinDrag = (1 - a.spin[i]) * 0.55 * Fy; a.spin[i] = Math.min(1, a.spin[i] + dt / 0.09); // wheel spin-up drag at touchdown
    const Flong = -Math.sign(vf) * ((paved ? 0.015 : 0.07) * Fy + brakeF + spinDrag) * clamp(Math.abs(vf) / 0.3, 0, 1);
    // sound + feel events: tyre contact, slab joints (every 7.5 m), centreline lights under the nose wheel (every 30 m)
    if (!a.wowPrev[i]) { emit('wheel', i, g.nose, (1 - a.spin[i]) * Math.abs(vf), -vp.y, g.o.x); a.jolt = Math.max(a.jolt, clamp(-vp.y / 2.5, 0.05, 1) * (g.nose ? 0.6 : 1)); }
    const slab = paved && Math.abs(Pt.x) < RW / 2 && Pt.z < 0 ? Math.floor(-Pt.z / 7.5) : -1;
    if (slab >= 0 && slab !== a.slab[i] && a.slab[i] >= 0 && Math.abs(vf) > 3) { emit('joint', i, Math.abs(vf), g.nose, g.o.x); a.jolt = Math.max(a.jolt, clamp(Math.abs(vf) / 70, 0, 1) * (g.nose ? 0.22 : 0.3)); }
    a.slab[i] = slab;
    if (g.nose && Math.abs(Pt.x) < 0.3 && Pt.z < 0) { const cl = Math.floor(-Pt.z / 30 + 0.5); if (cl !== a.clLight && a.clLight !== undefined && Math.abs(vf) > 3) { emit('clLight', Math.abs(vf)); a.jolt = Math.max(a.jolt, 0.18); } a.clLight = cl; }
    a.wheelV[i] = Math.abs(vf) * a.spin[i]; a.surf[i] = paved ? 1 : 0;
    const Fg = tv[0].set(fx * Flong + -fz * Flat, Fy, fz * Flong + fx * Flat);
    Fw.add(Fg);
    // torque in body = r_b x F_b
    const Fb = Fg.applyQuaternion(qi);
    Mw.add(new THREE.Vector3().copy(g.o).cross(Fb));
  }
  // touchdown bookkeeping (before damage checks, so a hard landing still records its numbers)
  if (firstTouch !== false) touchdown(firstTouch, att);
  // hard points
  const hp = (o) => tv[1].copy(o).applyQuaternion(q).add(a.pos).y;
  if (!a.crashed) {
    if (hp(HARD.tail) < 0) { a.tail = true; }
    if (hp(HARD.eng[0]) < 0 || hp(HARD.eng[1]) < 0) a.crashed = a.gearPos < 0.98 ? 'Gear was up. Belly landing.' : 'Engine pod strike';
    else if (hp(HARD.tip[0]) < 0 || hp(HARD.tip[1]) < 0) a.crashed = 'Wingtip strike';
    else if (hp(HARD.belly[0]) < 0 || hp(HARD.belly[1]) < 0) a.crashed = a.gearPos < 0.98 ? 'Gear was up. Belly landing.' : 'Hit the ground';
    if (a.maxComp > 0.97) a.crashed = 'Too hard. The gear bottomed out.';
  }
  if (!a.crashed && h < 0.2 && env.isWater && env.isWater(a.pos.x, a.pos.z)) { a.crashed = 'Ditched in the water'; }
  if (!a.crashed && h > 5 && env.terrainH && env.terrainH(a.pos.x, a.pos.z) > a.pos.y + 6) a.crashed = 'Flew into the terrain';
  if (a.tail && hp(HARD.tail) < 0) { // keep the tail out of the ground
    const Pt = tv[1].copy(HARD.tail).applyQuaternion(q).add(a.pos);
    Fw.y += M * 50 * -Pt.y; Mw.add(new THREE.Vector3().copy(HARD.tail).cross(new THREE.Vector3(0, M * 50 * -Pt.y, 0).applyQuaternion(qi)));
  }


  const wasGround = a.onGround;
  a.onGround = wowCount > 0;
  if (a.td) { if (!a.onGround) a.airAfter += dt; else a.airAfter = 0; }
  if (!a.airborne) { if (!a.onGround && !a.wow[0] && h > 3) { a.airT = (a.airT || 0) + dt; if (a.airT > 1) { a.airborne = true; if (mode === 'free') { a.td = null; a.bounce = a.tail = a.noseFirst = false; for (const g of gates) g.passed = g.hit = false; a.maxComp = 0; a.calls.clear(); a.retard = false; a.spl = 0; a.abrake = false; a.abrakeCmd = 0; } } } else a.airT = 0; }
  // ground spoilers + autobrake
  if (a.onGround && a.splArmed && ctl.lever <= 0.02 && a.td) { a.spl = Math.min(1, a.spl + dt * 2); a.abrake = !glide || a.wow[0] || a.abrake || a.t - a.tdT > 4; } // the brakes wait for the nose wheel
  else if (!a.onGround) a.spl = Math.max(0, a.spl - dt * 2);
  if (a.onGround && a.abrake && ctl.lever > 0.15) { a.abrake = false; a.abrakeCmd = 0; } // touch and go: thrust up releases the brakes and stows the spoilers
  if (a.onGround && !a.abrake && a.spl > 0) a.spl = Math.max(0, a.spl - dt * 2);
  if (a.abrake && a.onGround) { const gs = Math.hypot(a.vel.x, a.vel.z); a.abrakeCmd = gs > 3 ? clamp(a.abrakeCmd + ((a.decel || 0) < 2.4 ? 0.8 : -0.8) * dt, 0, 1) : 0; }
  // nose wheel steering by pedals (fades with speed)
  const gsp = Math.hypot(a.vel.x, a.vel.z);
  a.steer = ped * 7 * D2R * clamp(1 - gsp / 70, 0.15, 1);

  // ---- integrate ----
  const prevGs = gsp;
  a.vel.addScaledVector(Fw, dt / M);
  a.pos.addScaledVector(a.vel, dt);
  const w = a.w;
  const Iw = tv[2].set(w.x * IX, w.y * IY, w.z * IZ);
  const gyro = tv[6].copy(w).cross(Iw);
  w.x += (Mw.x - gyro.x) / IX * dt; w.y += (Mw.y - gyro.y) / IY * dt; w.z += (Mw.z - gyro.z) / IZ * dt;
  tq.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0);
  tq2.copy(q).multiply(tq);
  q.set(q.x + tq2.x, q.y + tq2.y, q.z + tq2.z, q.w + tq2.w).normalize();
  a.decel = (prevGs - Math.hypot(a.vel.x, a.vel.z)) / dt;

  // ---- events ----
  if (a.crashed && !a.done) { a.hitV = a.vel.clone(); a.vel.multiplyScalar(0); a.w.set(0, 0, 0); finish(); return; }
  if (!a.td) {
    if (a.vel.y > 2 && a.calls.size) { for (const c of a.calls) if (c === 'ret' ? ra > 80 : ra > c + 60) a.calls.delete(c); a.retard = a.calls.has('ret'); } // going around: arm the callouts again
    for (const c of [1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10]) if (a.airborne && a.vel.y < 0 && ra < c && ra > c - 40 && !a.calls.has(c) && a.pos.z < 4000 && a.pos.z > -RL) { a.calls.add(c); emit('callout', c); }
    if (a.airborne && a.vel.y < 0 && P.kind === 'jet' && ra < 22 && !a.calls.has('ret') && (a.n1 > 30 || ctl.at)) { a.calls.add('ret'); a.retard = true; emit('retard'); }
    for (const g of gates) {
      if (g.passed) continue;
      const p = g.p, gfx = -Math.sin(p.psi), gfz = -Math.cos(p.psi);
      const along = (a.pos.x - p.x) * gfx + (a.pos.z - p.z) * gfz;
      if (along > 0 && along < 100) {
        const lat = Math.abs((a.pos.x - p.x) * gfz - (a.pos.z - p.z) * gfx), vert = Math.abs(a.pos.y - p.y - 4);
        if (approach.circuit && (lat > 400 || vert > 200)) continue; // another leg of the pattern
        g.passed = true; g.hit = lat < g.w && vert < g.h; emit('gate', g);
      }
    }
    if (mode === 'daily' && a.airborne && a.pos.z < -RL) { a.crashed = 'Floated past the end of the runway'; finish(); }
    else if (mode === 'daily' && (a.pos.y > 1500 || Math.abs(a.pos.x) > 10000)) { a.crashed = 'Lost the approach'; finish(); }
  } else if (!a.done) {
    if (mode === 'daily' && (gsp < VAPP[P.landFlap] * 0.45 || a.t - a.tdT > 4)) finish();
  }
  if (a.onGround && (Math.abs(a.pos.x) > RW / 2 + 3) && !a.crashed && !a.offRwy) a.offRwy = true;
  // warnings
  const vsFpm = a.vel.y * FPM;
  warnText = ''; cautText = '';
  if (!a.onGround && !a.td) {
    if (a.stallW) warnText = 'STALL';
    else if (ra < 2500 && vsFpm < -2000 + ra * 0.3 && ra > 50) warnText = 'PULL UP';
    else if (ra < 2500 && ra > 30 && vsFpm < -1300 + ra * 0.2) warnText = 'SINK RATE';
    if (ra < 750 && a.gear === 0) cautText = 'TOO LOW · GEAR';
    else if (V * KT > FL[Math.round(a.flapPos)].vfe + 4) cautText = 'OVERSPEED · FLAPS';
    else if (Math.abs(att.phi) > 35 * D2R) cautText = 'BANK ANGLE';
    else if (P.kind === 'jet' && ra < 1000 && a.pos.z > 0 && glideDots() > 1.3) cautText = 'GLIDESLOPE';
  }
  a.jolt *= 1 - 6 * dt;
  a.shake = Math.max(a.shake * (1 - 3 * dt), a.onGround ? gsp / 600 * (a.surf[1] ? 1 : 2.5) : 0, (alpha > fc.ac - 2 * D2R ? 0.25 : 0), turb * 0.04 * clamp(1 - h / 400, 0.3, 1));
}

export function glideDots() {
  const ang = Math.atan2(A.pos.y - mainH() + 0.5, A.pos.z + AIM) / D2R;
  return (3 - ang) / 0.35; // positive = below
}

// ILS deviation in dots: loc + = course is to the right, gs + = glideslope is above
export function ils() {
  const a = A, on = a.pos.z > -AIM && a.pos.z < Math.max(finalS, 6000) + 800 && !a.onGround && a.vel.z < 0;
  return { ils: on, loc: clamp(-Math.atan2(a.pos.x, a.pos.z + RL + 300) / D2R / 1.25, -2.2, 2.2), gs: clamp(glideDots(), -2.2, 2.2) };
}
function touchdown(vpY, att) {
  const a = A;
  const vs = vpY * FPM, d = -a.pos.z, x = a.pos.x;
  const trk = Math.atan2(-a.vel.x, -a.vel.z);
  const crab = Math.abs(((trk - att.psi + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) / D2R;
  a.td = { vs, x, d, crab, bank: att.phi / D2R, pitch: att.th / D2R, flaps: FL[a.flap].n, spd: a.Vias * KT };
  a.tdT = a.t;
  let why = '';
  if (d < 0) why = 'Landed short of the runway';
  else if (Math.abs(x) > RW / 2) why = 'Touched down off the runway';
  else if (vs < -1000) why = 'Too hard. The gear gave way.';
  else if (a.noseFirst) why = 'Nose wheel first';
  a.td.why = why; a.airborne = false;
  if (mode === 'free' && why && !/hard/i.test(why)) why = '';
  if (why) { a.crashed = why; }
  emit('touchdown', a.td, clamp(-vs / 600, 0.1, 1));
  a.shake = Math.max(a.shake, clamp(-vs / 500, 0.2, 1.5));
}

function finish() { const a = A; if (a.done) return; a.done = true; emit('finish', a); }
