// One flight from set-up to result: owns the simulation clock, the recorder and the hand-over to the replay.
import { D2R, FT, KT, clamp, lerp } from './core/math.js';
import * as sim from './core/sim.js';
import * as stage from './world/stage.js';
import * as replay from './replay.js';
import { sfx, say, hush, callout, buzz } from './audio.js';
import { settings, onSettings, rec, persist, reload, today, LEVEL } from './state.js';
import { groundFor } from './world/scenery.js';
import { scoreOf, tierOf, advice } from './core/scoring.js';
import { record, LEVELS, personalBest, streaks } from './core/store.js';
import { input, pollPad, release } from './input.js';
import * as stick from './stick.js';

export const G = { phase: 'menu', paused: false, daily: true, env: null, opts: {}, level: 'assisted', used: 'assisted', result: null, clip: null, end: 0, t: 0, legs: [], tutorial: null };
export const on = { hud() {}, result() {}, call() {}, toast() {}, landing() {}, started() {}, gate() {}, frame() {}, caution() {} };
const { ctl } = sim; let worldKey = '', acc = 0, clock = 0, demo = replay.makeState(), play = replay.makeState(), playT = 0, evI = 0, pend = null, lastWarn = '', lastCaut = '', dripT = 0;

sim.setGlide(true); onSettings(s => { stage.setLook(s.look); stage.setShake(s.shake); });
// How much help is drawn over the view. Simple leaves out the path marker, the diamonds, the gates and the landing box, and brings the
// diamonds and gates back only where there is no other way to find the runway: in fog, or on an approach that starts with a turn.
export function aids() {
  const full = !!G.tutorial || settings.hud === 'full', e = G.env, lost = !!e && e.w.vis < 2000, turning = !!sim.approach && (sim.approach.turnDeg >= 45 || !!sim.approach.circuit), some = settings.hud !== 'off';
  return { marker: full, ils: full || (some && lost), gates: full || (some && (turning || lost)), box: full, info: settings.hud !== 'off' || !!G.tutorial };
}
const guides = () => { const k = aids(); stage.guide.gates = G.level !== 'expert' && k.gates; stage.guide.box = G.level === 'assisted' && k.box; };
onSettings(() => guides());
export function applyLevel(level) { // changing it in flight keeps the easiest level used on the result
  G.level = level; ctl.law = LEVEL[level].law; ctl.hold = true; ctl.raw = level === 'expert'; /* expert: nothing looks after the tail */ guides(); if (G.phase === 'fly' && LEVELS.indexOf(level) < LEVELS.indexOf(G.used)) G.used = level;
  if (sim.A) sim.A.trim = sim.A.de; if (level === 'expert') setAT(false);
}
// ---- set-up
export async function prepare(env, opts = {}, progress) {
  if (G.phase !== 'menu') menu(); // stop the clock first: the old flight must not tick on with the new aircraft
  const g = groundFor(env); env.isWater = g.isWater; env.terrainH = g.terrainH; G.env = env; G.opts = opts; G.daily = !!opts.daily; G.quick = !!opts.quick;
  sim.setEnv(env); sim.setMode(opts.daily || opts.quick ? 'daily' : 'free'); sim.setSpawn(opts.spawn || 'approach'); sim.applyPlane(env.plane, opts.approach);
  const key = [env.airport, env.time, env.wx, env.seed, env.w.vis, env.w.ceil, env.windRelDeg, env.windKt, stage.stats().quality].join();
  if (key !== worldKey) { worldKey = ''; const ok = await stage.loadWorld(env, progress); if (!ok) return false; worldKey = key; } else if (progress) progress(1);
  stage.selectPlane(env.plane); sim.reset(); seedDemo(); return true;
}
export function begin(level = settings.level) {
  hush(); release(); G.level = G.used = level; G.result = null; G.clip = null; G.end = 0; G.hit = null; document.body.classList.remove('wreck'); G.legs = []; pend = null; acc = 0; lastWarn = lastCaut = '';
  if (sim.spawn.kind === 'approach') sim.setSpawn({ kind: 'approach', dSpd: sim.P.kind === 'jet' && settings.autothrust && level !== 'expert' ? ((sim.P.gameFlap || sim.P.startFlap) < sim.P.landFlap ? -5 : -8) : 0 }); // on the speed autothrust holds, or the first thing it does is close the throttles
  sim.ctl.soft = true; sim.reset(); applyLevel(level); if (!settings.autothrust && ctl.at) ctl.at = false; if (level === 'expert') ctl.at = false;
  if (sim.A) sim.A.trim = sim.A.de; replay.start(); stage.clearSmoke(); sfx.reset(); G.phase = 'fly'; G.paused = false; stage.view.mode = 'fly'; stage.setView(settings.view === 'cockpit'); stage.view.init = stage.view.fresh = true; stage.view.dip = 1; stage.buildGates(); sfx.start(); sfx.boot(); on.started();
}
export function menu(mode = 'attract') { hush(); release(); G.phase = 'menu'; G.paused = false; stage.view.mode = mode; stage.view.dip = 1; seedDemo(); }
export function pause(v) { if (G.phase !== 'fly' || G.end) return false; G.paused = v; release(); if (v) hush(); return true; }

// ---- pilot actions
export function setAT(v) { if (v && (sim.P.kind !== 'jet' || G.level === 'expert' || !sim.A || sim.A.onGround)) return; if (ctl.at !== v) { ctl.at = v; sfx.clunk(); } }
export function gear() { const a = sim.A; if (!a || a.onGround || !sim.P.retract) return; a.gear = 1 - a.gear; sfx.gearMove(); }
export function flap(d) { const a = sim.A; if (!a) return; const f = clamp(a.flap + d, 0, sim.FL.length - 1); if (f !== a.flap) { a.flap = f; sfx.flapMove(); } }
export function toggleView() { const cp = !stage.view.cockpit; stage.setView(cp); sfx.tap(); return cp; }

// ---- events from the simulation
Object.assign(sim.hooks, {
  wheel(i, nose, slip, sink, x) { sfx.wheel(i, nose, slip, sink, x); if (!sim.env.w.wet && slip > 12) stage.smoke(sim.A, x, nose, clamp(slip / 70, 0.15, 0.75)); stage.thud(clamp(sink, 0.3, 4) * (nose ? 0.5 : 1.3)); replay.mark(sim.A.t, 'wheel', [i, nose, slip, sink, x]); }, joint(...a) { sfx.joint(...a); replay.mark(sim.A.t, 'joint', a); }, clLight(g) { sfx.clLight(g); },
  callout(n) { callout(n); on.call(n); }, retard() { if (sim.P.law === 'fbw') say('retard'); }, gate(g) { sfx.gate(g.hit); on.gate(g); },
  touchdown(td, k) { sfx.touch(k); replay.mark(sim.A.t, 'touch', [k]); buzz(clamp(-td.vs / 8, 20, 120), clamp(-td.vs / 700, 0.1, 1)); pend = { td, t: sim.A.t, tail: false, bounce: false }; if (!td.why) on.call(Math.abs(Math.round(td.vs)) + ' fpm', 1800); },
  finish(a) {
    G.end = 1e-4; G.hit = null; if (!a.crashed) return; hush();
    if (!/Floated past|Lost the approach/.test(a.crashed)) { // it hit something: break it up. The harder the arrival, the more pieces
      const v = a.hitV, water = /water/i.test(a.crashed), big = !water && (/terrain/i.test(a.crashed) || v.y < -9 || Math.abs(sim.attitude(a.q).phi) > 0.6);
      G.hit = { plane: sim.P.id, pos: a.pos.clone(), q: a.q.clone(), v: v.clone(), big, water, gear: a.gearPos > 0.9, seed: Math.floor(a.t * 1000) }; stage.crashScene(G.hit); document.body.classList.add('wreck'); sfx.crash(big ? 1 : 0.6, water); replay.mark(a.t, 'crash', [big ? 1 : 0.6, water]);
    } else sfx.thump(52, 24, 0.7, 0.5, 0);
    buzz([120, 60, 200], 1);
  },
});
export function resultOf(td, a, crashed) {
  const sc = td && !crashed ? scoreOf(td, a) : { smooth: 0, centre: 0, zone: 0, total: 0, penalties: [] }, total = crashed ? 0 : sc.total;
  return { env: G.env, daily: G.daily, quick: G.quick, level: G.used, plane: sim.P.id, td, sc, total, crashed: crashed || '', bounce: a.bounce, tail: a.tail, tier: crashed ? tierOf(-1) : tierOf(Math.max(1, total)), advice: advice(sc, td, { bounce: a.bounce, tail: a.tail, crashed, plane: sim.P.id }), info: {} };
}
function finish() {
  const a = sim.A, r = G.result = resultOf(a.td, a, a.crashed); G.clip = replay.clip({ td: a.crashed && !a.td ? null : a.td, tdT: a.tdT, after: 5 }); G.full = replay.clip({ td: a.crashed && !a.td ? null : a.td, tdT: a.tdT, before: 16, after: 10 }) || G.clip;
  if (G.daily) { reload(); r.info = record(rec.data, { key: G.env.key, plane: r.plane, apt: G.env.airport, level: r.level, s: r.total, a: r.sc.smooth, b: r.sc.centre, c: r.sc.zone, vs: a.td ? a.td.vs : 0, x: a.td ? a.td.x : 0, d: a.td ? a.td.d : 0, crashed: !!a.crashed }, { device: rec.device }); r.saved = persist(); r.pbNow = personalBest(rec.data, r.level === 'assisted'); r.streak = streaks(rec.data, today.key); }
  else if (G.quick || !a.td || a.crashed) { reload(); record(rec.data, { level: r.level, s: r.total, crashed: !a.td || !!a.crashed }, { daily: false, device: rec.device }); persist(); }
  if (a.crashed && G.hit) for (const c of new Set([G.clip, G.full])) if (c) { c.crashT = a.t; c.t1 = a.t + 6; } // the replay keeps rolling through the break-up
  startReplay(); on.result(r);
}
// watching the landing back on its own, with the result out of the way
export const watch = { on: false, play: true, slow: false, keep: null };
export function watchReplay(v) { if (v === watch.on || (v && !G.full)) return; if (v) { watch.keep = G.clip; G.clip = G.full; } else G.clip = watch.keep; Object.assign(watch, { on: v, play: true, slow: false }); stage.view.centre = v; stage.view.cam = 'auto'; startReplay(); }
export const replayAt = () => G.clip ? (playT - G.clip.t0) / (G.clip.t1 - G.clip.t0) : 0, replaySeek = k => { if (!G.clip) return; playT = lerp(G.clip.t0, G.clip.t1, k); evI = 0; };
export function startReplay() { release(); G.phase = 'replay'; stage.view.mode = 'replay'; stage.view.dip = 1; playT = G.clip ? G.clip.t0 : 0; evI = 0; }
function legDone() { // free flight: every landing gets its own small result
  const p = pend; pend = null; const a = sim.A, r = resultOf(p.td, p, ''); G.legs.push(r); reload(); record(rec.data, { level: r.level, s: r.total, crashed: false }, { daily: false, device: rec.device }); persist(); r.n = G.legs.length; r.clip = replay.clip({ td: p.td, tdT: p.t, after: 5 }); r.full = replay.clip({ td: p.td, tdT: p.t, before: 16, after: 10 }) || r.clip; on.landing(r); void a;
}
export function showLeg(r) { G.result = r; G.clip = r.clip; G.full = r.full; startReplay(); on.result(r); }

// ---- the aircraft behind the menus glides down a very long final
function seedDemo() { dripT = 0; const d = demo, P = sim.P; Object.assign(d, { da: 0, de: 0, dr: 0, spl: 0, rev: 0, gearPos: 1, flapPos: P.startFlap, flap: P.startFlap, n1: P.kind === 'prop' ? 62 : 52, steer: 0, flex: 1.1, Vias: 68, jolt: 0, shake: 0, rpm: 1900, t: 0 }); }
function moveDemo(dt, t) {
  const jet = sim.P.kind === 'jet', L = jet ? 5600 : 3000, v = jet ? 62 : 30; dripT += dt; const s = (dripT * v) % L; if (dripT * v >= L) { dripT = 0; stage.view.dip = 1; }
  const z = L + 900 - s, y = (z + sim.AIM) * Math.tan(3 * D2R) + sim.mainH() + 14, r = Math.sin(t * 0.31) * 0.02 + Math.sin(t * 0.73) * 0.011; demo.pos.set(Math.sin(t * 0.17) * 4, y + Math.sin(t * 0.4) * 1.2, z); demo.q.set(0, 0, 0, 1).setFromAxisAngle(AX, 0.045 + Math.sin(t * 0.5) * 0.006); Q.setFromAxisAngle(AZ, r); demo.q.multiply(Q); demo.da = Math.sin(t * 1.3) * 0.05; demo.vel.set(0, -3.4, -v); demo.t = t; demo.flex = 1 + Math.sin(t * 2.1) * 0.05; return demo;
}
import THREE from './three.js'; const AX = new THREE.Vector3(1, 0, 0), AZ = new THREE.Vector3(0, 0, 1), Q = new THREE.Quaternion();

// ---- clock
export function advance(dt) { // physics in fixed 240 Hz steps, so the result does not depend on the frame rate
  acc = Math.min(acc + dt, 0.25); while (acc > sim.DT) { stick.step(sim.DT, ctl); sim.step(sim.DT); acc -= sim.DT; replay.capture(sim.A, ctl.brake); if (sim.A.crashed && sim.A.done) { acc = 0; break; } }
}
function speakWarnings() { const w = sim.warnText, c = sim.cautText; if (w && w !== lastWarn) say(w, true); if (c && c !== lastCaut) say(c); lastWarn = w; lastCaut = c; }
export function frame(dt) {
  G.t += dt; pollPad(); stage.pace(dt); let a, o = {}, vdt = dt;
  if (G.phase === 'fly') {
    a = sim.A; const live = !G.paused;
    if (live) { if (!(a.crashed && a.done)) advance(dt); a = sim.A; stage.feel(a, dt); if (!G.end) speakWarnings();
      if (pend) { pend.tail = a.tail; pend.bounce = pend.bounce || a.bounce; if (G.tutorial) { if (!a.crashed && a.t - pend.t > 4 && a.td) { pend = null; G.tutorial.finished(a); } } else if (!G.daily && !G.quick && !a.crashed && (a.t - pend.t > 3.5 || !a.td)) legDone(); }
      if (G.end) { G.end += dt; if (G.end > (a.crashed ? G.hit ? 5.6 : 1.3 : 0.9)) { G.end = 0; document.body.classList.remove('wreck'); if (G.tutorial) G.tutorial.finished(a); else finish(); a = G.phase === 'replay' && G.clip ? replay.sample(G.clip, playT, play) : a; } } } else vdt = 0;
    if (G.phase === 'fly') on.hud(a, vdt); sfx.set(a, live && !(a.crashed && a.done), live ? 1 : 0); // level 0 also mutes one-shots that are still ringing
  } else if (G.phase === 'replay') {
    if (G.clip) { const s = playT - G.clip.ref, k = G.clip.td && s > -0.9 && s < 1.1 && !(playT > G.clip.crashT) ? 0.4 : 1, t0 = playT, rate = watch.on ? (watch.play ? watch.slow ? 0.3 : 1 : 0) : k; if (!(tap && tapHold)) playT += dt * rate; if (playT > G.clip.t1) { playT = G.clip.t0; evI = 0; stage.view.dip = 1; }
      for (const e of G.clip.events) if (e.t > t0 && e.t <= playT && sfx.ready) sfx[e.name](...e.args); a = replay.sample(G.clip, playT, play); o = { s: playT - G.clip.ref, td: G.clip.td, wreck: G.clip.crashT ? playT - G.clip.crashT : -1 }; sfx.set(a, !watch.on || watch.play, watch.on ? 0.9 : 0.45); } else { a = sim.A; o = { s: 0, td: a.td, wreck: G.hit ? 7 : -1 }; sfx.set(a, false); }
  } else { a = moveDemo(dt, G.t); sfx.set(a, stage.view.mode === 'attract', 0.3); }
  if (G.phase === 'fly' && G.end && G.hit && a.crashed) o.wreck = G.end;
  stage.render(a, vdt, G.paused ? clock : (clock += dt), o); if (tap && G.phase === 'replay') tapHold = tap(playT); on.frame(dt, a);
}
let tap = null, tapHold = false; export const seek = t => { playT = t; evI = 0; }, tapFrames = f => { tap = f; tapHold = false; };
export const skipCrash = () => { if (G.end > 0.9 && G.hit && G.phase === 'fly') G.end = 99; }; // a tap or a key goes straight to the result
stage.onBolt.fn = late => { if (G.phase === 'fly' && sfx.ready) setTimeout(() => { if (G.phase === 'fly' && !G.paused) sfx.thunder(); }, late * 1000); };
export const live = () => G.phase === 'fly' && !G.paused && !G.end;
input.flying = live;
export const replayState = () => play;
export { lerp, FT, KT };
// Portraits for the aircraft cards: each type photographed over whatever scenery is loaded, then everything is put back.
export function portrait(id) {
  const back = sim.P.id, o = G.opts, d = replay.makeState(); sim.applyPlane(id); stage.selectPlane(id); const P = sim.P, jet = P.kind === 'jet', k = jet ? P.size || 1 : 0.31; Object.assign(d, { da: 0, de: 0, dr: 0, spl: 0, rev: 0, gearPos: 1, flapPos: P.startFlap, flap: P.startFlap, n1: 70, flex: 1, t: 0.5 }); d.pos.set(-60, 210, 2600); d.q.setFromAxisAngle(AX, 0.06);
  const c = stage.snapshot(d, 640, 336, (look, fov) => { look(d.pos.x + 25 * k, d.pos.y + 5 * k, d.pos.z - 29 * k, d.pos.x + 1.5 * k, d.pos.y + 0.6 * k, d.pos.z + 1 * k); fov(jet ? 42 : 40, 0); }); sim.applyPlane(back, o.approach); stage.selectPlane(back); return c;
}
