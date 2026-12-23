// Strong crosswinds and storms: rough, but the aircraft must stay flyable and the wheels must stay under it.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const sim = await import('../js/core/sim.js'), { makeEnv, quickFor, roughen, challengeFor } = await import('../js/core/challenge.js'), { centre } = await import('../js/stick.js'), { makePilot, refPath, tuned } = await import('./autopilot.mjs');
const D = 180 / Math.PI, seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
function fly(env) {
  const jet = env.plane !== 'c172'; sim.setGlide(true); sim.setEnv(env); sim.setMode('daily'); sim.setSpawn({ kind: 'approach', dSpd: jet ? -6 : 0 }); sim.applyPlane(env.plane, { turnDeg: 0, finalLen: jet ? 2600 : 1300 }); sim.reset(); Object.assign(sim.ctl, { soft: true, hold: true, raw: false, law: 'fbw', at: jet }); centre();
  const a = sim.A, p = makePilot({ P: sim.P, ...refPath(sim.P, 0, 1), t: tuned(env.plane, 'fbw') }); let roll = 0, sink = 0, side = 0; for (let k = 0; k < 240 * 80 && !a.done; k++) { p(a, sim.ctl, sim.attitude(a.q)); sim.step(1 / 240); sink = Math.min(sink, sim.windNow.y); if (a.td) { roll = Math.max(roll, Math.abs(sim.attitude(a.q).phi) * D); side = Math.max(side, Math.abs(a.pos.x)); } }
  sim.setGlide(false); return { a, roll, sink, side };
}
for (const plane of ['a320', 'a330', 'b738']) test(`${plane}: a strong crosswind landing keeps its wings level and stays on the runway`, () => {
  for (const seed of [1, 2, 3]) { const r = fly(makeEnv({ airport: 'kestrel', plane, time: 'midday', wx: 'clear', windRelDeg: seed % 2 ? 85 : -85, windKt: 20, gustKt: 8, seed })); assert.equal(r.a.crashed, ''); assert.ok(r.roll < 6, `rolls ${r.roll.toFixed(1)} deg on the runway`); assert.ok(r.side < 22, `${r.side.toFixed(0)} m off the centreline`); }
});
test('rough and extreme weather are stronger than normal, and the daily never changes', () => {
  const r = seeded(5); for (let i = 0; i < 30; i++) { const q = quickFor(r); assert.equal(roughen(q, r, 'normal'), q); const a = roughen(q, r, 'rough'), b = roughen(q, r, 'extreme'); assert.ok(a.w.storm === 1 && b.w.storm === 2); assert.ok(b.windKt > a.windKt && b.gustKt >= a.gustKt); assert.equal(b.plane, q.plane); assert.equal(b.airport, q.airport); assert.ok(b.xwKt <= 28); }
  assert.ok(!challengeFor('2026-12-24').w.storm);
});
test('most severe storms can be landed, and they do throw the aircraft about', () => {
  const r = seeded(11); let ok = 0, n = 0, sink = 0; for (const plane of ['a320', 'a330', 'b738', 'c172']) for (let i = 0; i < 3; i++) { const q = quickFor(r); q.plane = plane; const f = fly(roughen(q, r, 'extreme')); n++; if (!f.a.crashed && f.a.td) ok++; sink = Math.min(sink, f.sink); }
  assert.ok(ok >= n * 0.6, `${ok} of ${n} landed`); assert.ok(sink < -3, `sinking air ${sink.toFixed(1)} m/s`);
});
