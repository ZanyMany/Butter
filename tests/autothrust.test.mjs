// The game's autothrust: quick back to speed, steady in gusts, and never the reason an aircraft will not land.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const sim = await import('../js/core/sim.js'), { makeEnv } = await import('../js/core/challenge.js'), { stick, step, centre } = await import('../js/stick.js'), { makePilot, refPath, tuned } = await import('./autopilot.mjs');
const KT = 1.94384, start = (plane, finalLen, windKt, gustKt, seed = 1) => { sim.setGlide(true); sim.setEnv(makeEnv({ airport: 'kestrel', plane, time: 'midday', wx: 'clear', windRelDeg: 20, windKt, gustKt, seed })); sim.setMode('daily'); sim.setSpawn({ kind: 'approach', dSpd: plane === 'b738' ? -5 : -8 }); sim.applyPlane(plane, { turnDeg: 0, finalLen }); sim.reset(); Object.assign(sim.ctl, { soft: true, hold: true, raw: false, law: 'fbw', at: true }); centre(); return sim.A; };
const tick = () => { step(1 / 240, sim.ctl); sim.step(1 / 240); }, err = a => a.Vias * KT - sim.VAPP[a.flap] * KT - (a.flap < sim.P.landFlap ? 3 : 0);
for (const plane of ['a320', 'a330', 'b738']) test(`${plane}: autothrust recovers speed, rides gusts and lets go in the flare`, () => {
  let a = start(plane, 9000, 0, 0); for (let i = 0; i < 240 * 12; i++) tick(); assert.ok(Math.abs(err(a)) < 2, `holds speed within ${err(a).toFixed(1)} kt`);
  a.vel.multiplyScalar(1 - 10 / KT / a.vel.length()); let back = 0, over = 0; for (let i = 0; i < 240 * 20; i++) { tick(); if (!back && err(a) > -2) back = i / 240; over = Math.max(over, err(a)); }
  assert.ok(back > 0 && back < 6, `10 kt lost is back in ${back.toFixed(1)} s`); assert.ok(over < 2, `overshoots by ${over.toFixed(1)} kt`);
  let sum = 0, n = 0; for (const seed of [1, 2]) { a = start(plane, 9000, 20, 10, seed); for (let i = 0; i < 240 * 45; i++) { tick(); if (i > 240 * 8) { sum += err(a) ** 2; n++; } } } assert.ok(Math.sqrt(sum / n) < 5.5, `gusts ${Math.sqrt(sum / n).toFixed(1)} kt rms`);
  a = start(plane, 3000, 4, 0, 3); const fly = makePilot({ P: sim.P, ...refPath(sim.P, 0, 1), t: tuned(plane, 'fbw') }); let flare = false; for (let i = 0; i < 240 * 90 && !a.td && !a.crashed; i++) { if (!flare && (a.pos.y - sim.mainH()) * 3.28 < 30) { flare = true; sim.ctl.sx = sim.ctl.sy = 0; } if (flare) { stick.y = 0.6; step(1 / 240, sim.ctl); } else fly(a, sim.ctl, sim.attitude(a.q)); sim.step(1 / 240); }
  assert.ok(a.td && !a.crashed, 'lands with autothrust left on'); assert.ok(a.td.vs > -500, `sink ${a.td.vs.toFixed(0)}`); sim.setGlide(false);
});
