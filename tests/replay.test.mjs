// The recorder has to give back the flight it was given, because the result screen, the share photo and the clip are built from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../js/core/sim.js';
import * as replay from '../js/replay.js';
import { challengeFor } from '../js/core/challenge.js';
import { makePilot, refPath, tuned } from './autopilot.mjs';

test('a recorded landing plays back where it was flown', () => {
  const e = challengeFor('2026-12-22'); sim.setEnv(e); sim.setMode('daily'); sim.setSpawn('approach'); sim.applyPlane(e.plane); Object.assign(sim.ctl, { law: 'fbw', kx: 0, ky: 0, kp: 0, kt: 0, brake: 0 }); sim.reset(); replay.start();
  const fly = makePilot({ P: sim.P, ...refPath(sim.P, e.turnDeg, e.turnSign), t: tuned(e.plane, 'fbw') }), truth = [];
  while (!sim.A.done) { fly(sim.A, sim.ctl, sim.attitude(sim.A.q)); sim.step(sim.DT); replay.capture(sim.A, 0); truth.push([sim.A.t, sim.A.pos.x, sim.A.pos.y, sim.A.pos.z]); }
  const c = replay.clip({ td: sim.A.td, tdT: sim.A.tdT }), o = replay.makeState(); assert.ok(c && c.t0 < c.ref - 7 && c.t1 > c.ref + 3, 'covers the approach and the roll-out');
  for (const [t, x, y, z] of truth) if (t > c.t0 && t < c.t1) { replay.sample(c, t, o); assert.ok(Math.hypot(o.pos.x - x, o.pos.y - y, o.pos.z - z) < 0.12, `within 12 cm at ${t.toFixed(2)} s`); assert.ok(Math.abs(o.q.length() - 1) < 1e-3); }
});
test('a very short flight has no clip rather than a broken one', () => { replay.start(); assert.equal(replay.clip(), null); });
test('sampling outside the recording stays on its ends', () => { replay.start(); sim.reset(); for (let i = 0; i < 480; i++) { sim.step(sim.DT); replay.capture(sim.A, 0); } const c = replay.clip(), o = replay.makeState(); replay.sample(c, c.t1 + 99, o); assert.ok(Number.isFinite(o.pos.z)); replay.sample(c, -99, o); assert.ok(Number.isFinite(o.pos.z)); });
