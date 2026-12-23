import test from 'node:test';
import assert from 'node:assert/strict';
import { stick, step, centre, shape } from '../js/stick.js';
import * as sim from '../js/core/sim.js';
import { makeEnv } from '../js/core/challenge.js';

const DT = 1 / 240, D = Math.PI / 180, fresh = () => { centre(); stick.keys = stick.keysR = false; return { ctl: { sx: 0, sy: 0, ped: 0, lever: 0.4 } }; };
const run = (s, w, each) => { for (let i = 0; i < s * 240; i++) { step(DT, w.ctl); each && each(i); } };

test('fine near the centre, full authority at the edge, and the same both ways', () => {
  assert.equal(shape(1), 1); assert.equal(shape(-1), -1); assert.ok(shape(0.2) < 0.12 && shape(0.2) > 0.05);
  for (let v = 0; v < 1; v += 0.05) { assert.ok(shape(v + 0.05) > shape(v)); assert.equal(shape(-v), -shape(v)); }
});
test('the stick follows a thumb without a jump, yet arrives within a fifth of a second', () => {
  const w = fresh(); stick.x = stick.y = 1; let last = 0, jump = 0; run(0.2, w, () => { jump = Math.max(jump, w.ctl.sx - last); last = w.ctl.sx; });
  assert.ok(jump < 0.15, 'jump ' + jump); assert.ok(w.ctl.sx > 0.9 && w.ctl.sy > 0.9);
});
test('the rudder moves the rudder and nothing else, then centres', () => {
  const w = fresh(); stick.r = 0.8; run(0.4, w); assert.ok(w.ctl.ped > 0.5); assert.deepEqual([w.ctl.sx, w.ctl.sy, w.ctl.lever], [0, 0, 0.4]);
  stick.r = 0; run(1, w); assert.equal(w.ctl.ped, 0); assert.equal(w.ctl.lever, 0.4);
});
for (const plane of ['a320', 'a330', 'b738', 'c172']) for (const law of ['fbw', 'real']) test(`${plane} keeps its bank when the stick is let go (${law})`, () => {
  for (const dir of [1, -1]) {
    sim.setEnv(makeEnv({ airport: 'kestrel', plane, time: 'midday', wx: 'clear', windRelDeg: 0, windKt: 0, gustKt: 0, seed: 3 })); sim.setMode('free'); sim.setSpawn('approach'); sim.applyPlane(plane, { turnDeg: 0, finalLen: 9000 }); sim.reset(); Object.assign(sim.ctl, { soft: true, hold: true, law }); sim.A.trim = sim.A.de; fresh();
    const phi = () => sim.attitude(sim.A.q).phi / D, fly = (s, f) => { for (let i = 0; i < s * 240; i++) { f && f(); step(DT, sim.ctl); sim.step(DT); } }; let let0 = false; fly(4, () => { if (Math.abs(phi()) > 15) let0 = true; stick.x = let0 ? 0 : 0.7 * dir; });
    const a = phi(); fly(8); assert.ok(phi() * dir > 9, 'still banked: ' + phi()); assert.ok(Math.abs(phi() - a) < 4, `drifted from ${a} to ${phi()}`);
  }
  Object.assign(sim.ctl, { soft: false, hold: false });
});
test('controls nobody touches are left to whoever else is flying', () => {
  const w = fresh(); w.ctl.sx = 0.3; w.ctl.sy = -0.2; w.ctl.ped = 0.1; run(0.5, w); assert.deepEqual([w.ctl.sx, w.ctl.sy, w.ctl.ped], [0.3, -0.2, 0.1]);
});
