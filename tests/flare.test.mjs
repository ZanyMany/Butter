// The flare as the game flies it: pulling the way people do must end in a glide, not on the tail.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const sim = await import('../js/core/sim.js'), { makeEnv } = await import('../js/core/challenge.js'), { stick, step, centre } = await import('../js/stick.js'), { makePilot, refPath, tuned } = await import('./autopilot.mjs');
const D = 180 / Math.PI;
function flare(plane, law, pull) {
  sim.setGlide(true); sim.setEnv(makeEnv({ airport: 'kestrel', plane, time: 'midday', wx: 'clear', windRelDeg: 0, windKt: 4, gustKt: 0, seed: 3 })); sim.setMode('daily'); sim.setSpawn('approach'); sim.applyPlane(plane, { turnDeg: 0, finalLen: 2000 }); sim.reset(); Object.assign(sim.ctl, { soft: true, hold: true, raw: false, law, at: false }); centre();
  const a = sim.A, fly = makePilot({ P: sim.P, ...refPath(sim.P, 0, 1), t: tuned(plane, law) }), ft = plane === 'c172' ? 18 : 30; let from = 0, th0 = 0, down = 0;
  for (let n = 0; n < 240 * 80 && !a.crashed && !(down && a.t - down > 4); n++) {
    if (!from && (a.pos.y - sim.mainH()) * 3.28 < ft) { from = a.t; th0 = sim.attitude(a.q).th * D; sim.ctl.sx = sim.ctl.sy = 0; }
    if (!from) fly(a, sim.ctl, sim.attitude(a.q)); else { sim.ctl.lever = Math.max(0, sim.ctl.lever - 0.4 / 240); stick.y = down && a.t - down > 2 ? 0 : pull; step(1 / 240, sim.ctl); }
    sim.step(1 / 240); if (a.td && !down) down = a.t;
  }
  sim.setGlide(false); return { a, th0, float: down - from };
}
for (const plane of ['a320', 'a330', 'b738', 'c172']) for (const law of ['fbw', 'real']) test(`${plane} ${law}: a held pull glides on and keeps the tail off the runway`, () => {
  const firm = flare(plane, law, 0), held = flare(plane, law, 0.6);
  if (plane !== 'c172') assert.ok(firm.th0 > 2 && firm.th0 < 6, `approach attitude ${firm.th0.toFixed(1)}`);
  assert.equal(held.a.crashed, ''); assert.equal(held.a.tail, false); assert.ok(held.float > firm.float + 0.8, `float ${held.float.toFixed(1)} against ${firm.float.toFixed(1)}`); assert.ok(held.a.td.vs > -500, `sink ${held.a.td.vs.toFixed(0)}`); assert.ok(held.float < 9, `hangs in the air for ${held.float.toFixed(1)} s`);
});
