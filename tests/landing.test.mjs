// The simulated pilot flies real daily challenges end to end with stick, rudder and throttle.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as sim from '../js/core/sim.js';
import { challengeFor, keyOf, serial } from '../js/core/challenge.js';
import { scoreOf } from '../js/core/scoring.js';
import { makePilot, refPath, tuned } from './autopilot.mjs';

const START = serial('2026-12-22');
export function flyDay(key, law) {
  const e = challengeFor(key); sim.setEnv(e); sim.setMode('daily'); sim.setSpawn('approach'); sim.applyPlane(e.plane); Object.assign(sim.ctl, { law, kx: 0, ky: 0, kp: 0, kt: 0, brake: 0 }); sim.reset();
  const fly = makePilot({ P: sim.P, ...refPath(sim.P, e.turnDeg, e.turnSign), t: tuned(e.plane, law) }); let n = 0;
  while (!sim.A.done && n++ < 240 * 240) { fly(sim.A, sim.ctl, sim.attitude(sim.A.q)); sim.step(sim.DT); }
  const a = sim.A; return { e, td: a.td, crashed: a.crashed, done: a.done, score: a.td && !a.crashed ? scoreOf(a.td, a).total : 0, end: [a.pos.x, a.pos.y, a.pos.z] };
}
for (const law of ['fbw', 'real']) test(`sixty daily challenges can be landed with ${law === 'fbw' ? 'assisted' : 'realistic'} controls`, () => {
  const out = Array.from({ length: 60 }, (_, i) => flyDay(keyOf(START + i), law)), bad = out.filter(r => !r.score);
  assert.ok(out.every(r => r.done), 'every flight ends with a result');
  assert.ok(bad.length <= 3, // the script has no feel for gusts, a person does better
     bad.map(r => `${r.e.key} ${r.e.plane} ${r.e.windStr}: ${r.crashed}`).join('; '));
  for (const id of ['a320', 'b738', 'c172']) { const s = out.filter(r => r.e.plane === id).map(r => r.score), avg = s.reduce((a, b) => a + b, 0) / s.length; assert.ok(avg > 48, `${id} average ${avg.toFixed(0)}`); assert.ok(Math.max(...s) >= 70, `${id} can score well (${Math.max(...s)})`); }
});
test('the same inputs give exactly the same landing', () => { const a = flyDay('2026-12-24', 'real'), b = flyDay('2026-12-24', 'real'); assert.deepEqual([a.td, a.end], [b.td, b.end]); });
