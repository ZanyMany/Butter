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
for (const plane of ['a320', 'a330', 'b738', 'c172']) for (const law of ['fbw', 'real']) test(`${plane} ${law}: a held pull softens the landing, without floating or a tail strike`, () => {
  const firm = flare(plane, law, 0), held = flare(plane, law, 0.6);
  if (plane !== 'c172') assert.ok(firm.th0 > 2 && firm.th0 < 6, `approach attitude ${firm.th0.toFixed(1)}`);
  assert.equal(held.a.crashed, ''); assert.equal(held.a.tail, false); assert.ok(held.a.td.vs > firm.a.td.vs + 150 && held.a.td.vs > -400, `sink ${held.a.td.vs.toFixed(0)} against ${firm.a.td.vs.toFixed(0)} with no pull`); assert.ok(held.float < 6, `hangs in the air for ${held.float.toFixed(1)} s`);
});

// From 45 ft over the threshold at a chosen speed, with the pull starting at 32 ft.
function low(plane, law, kt, pull, power) {
  const K = 1.94384; sim.setGlide(true); sim.setEnv(makeEnv({ airport: 'kestrel', plane, time: 'midday', wx: 'clear', windRelDeg: 0, windKt: 0, gustKt: 0, seed: 3 })); sim.setMode('free'); sim.setSpawn('approach'); sim.applyPlane(plane, { turnDeg: 0, finalLen: 5000 }); sim.reset(); centre(); Object.assign(sim.ctl, { soft: true, hold: true, raw: false, law, at: false, lever: 0.45, sx: 0, sy: 0 });
  const a = sim.A, P = sim.P, V = kt / K, fc = sim.FL[a.flap], al = (P.M * 9.81 / (0.5 * 1.225 * V * V * P.S) - fc.cl0 - 0.02) / P.CLA, th = al - 0.0523; a.pos.set(0, sim.mainH() + 14, -20); a.vel.set(0, -V * 0.0523, -V * 0.9986); a.q.set(Math.sin(th / 2), 0, 0, Math.cos(th / 2)); a.lastAlpha = al; a.w.set(0, 0, 0); a.trim = a.de = -(P.CM0 + fc.cm + P.CMA * al) / P.CMDE; a.n1 = 60; a.gamHold = -0.0523;
  let lowest = 99, rise = 0, air = 0, nose = 0, rate = 0; for (let i = 0; i < 240 * 30 && !nose && !a.crashed; i++) { const h = a.pos.y - sim.mainH(); sim.ctl.lever = power ? sim.n1ToLever(60, 30) : Math.max(0, sim.ctl.lever - 0.6 / 240) /* 60% is what an approach needs */; stick.y = h * 3.28 < 32 || a.td ? pull : 0; step(1 / 240, sim.ctl); sim.step(1 / 240); if (!a.td) { lowest = Math.min(lowest, h); rise = Math.max(rise, h - lowest); air = i / 240; if (air > 14) break; } else if (a.wow[0]) { nose = i / 240 - air; rate = -a.w.x * D; } }
  sim.setGlide(false); return { a, air, rise: rise * 3.28, nose, rate };
}
for (const [plane, law] of [['a320', 'fbw'], ['a330', 'fbw'], ['b738', 'fbw'], ['b738', 'real']]) test(`${plane} ${law}: a full pull at approach speed lands, and the nose wheel comes down gently`, () => {
  for (const kt of [130, 145]) { const r = low(plane, law, kt, 1); assert.equal(r.a.crashed, ''); assert.ok(r.air < 7.5, `${kt} kt: in the air for ${r.air.toFixed(1)} s`); assert.ok(r.rise < 2, `${kt} kt: climbs ${r.rise.toFixed(0)} ft`); }
  for (const [pull, min] of [[0.7, 2], [1, 3]]) { const r = low(plane, law, 130, pull); assert.ok(r.nose > min, `pull ${pull}: nose down after ${r.nose.toFixed(1)} s`); assert.ok(r.rate < 3.6, `pull ${pull}: nose wheel arrives at ${r.rate.toFixed(1)} deg/s`); }
  const slow = low(plane, law, 120, 1, true); assert.ok(slow.rise < 6, `slow with power on it climbs ${slow.rise.toFixed(0)} ft`);
});
test('the Cessna sits still in calm air, shrugs off gusts and turns the way it is banked', () => {
  for (const law of ['fbw', 'real']) for (const gust of [0, 6]) { let sum = 0, n = 0;
    for (const seed of [1, 2, 3]) { sim.setGlide(true); sim.setEnv(makeEnv({ airport: 'kestrel', plane: 'c172', time: 'midday', wx: 'clear', windRelDeg: 70, windKt: gust ? 11 : 0, gustKt: gust, seed })); sim.setMode('daily'); sim.setSpawn('approach'); sim.applyPlane('c172', { turnDeg: 0, finalLen: 4000 }); sim.reset(); centre(); Object.assign(sim.ctl, { soft: true, hold: true, raw: false, law, at: false, sx: 0, sy: 0, ped: 0 }); const a = sim.A; a.trim = a.de;
      for (let i = 0; i < 240 * 20; i++) { step(1 / 240, sim.ctl); sim.step(1 / 240); if (i > 240 * 8) { sum += sim.attitude(a.q).phi ** 2; n++; } }
      if (!gust && seed === 1) { const h0 = sim.attitude(a.q).psi; let wrong = 0, slip = 0; for (let i = 0; i < 480; i++) { stick.x = i < 240 ? 0.6 : 0; step(1 / 240, sim.ctl); sim.step(1 / 240); wrong = Math.max(wrong, (sim.attitude(a.q).psi - h0) * D); slip = Math.max(slip, Math.abs(a.beta) * D); } assert.ok(wrong < 1.5, `nose swings ${wrong.toFixed(1)} deg the wrong way`); assert.ok(slip < 4, `slips ${slip.toFixed(1)} deg`); } }
    const rms = Math.sqrt(sum / n) * D; assert.ok(rms < (gust ? 3 : 0.8), `${law} gust ${gust}: bank wanders ${rms.toFixed(1)} deg`); }
  sim.setGlide(false);
});
