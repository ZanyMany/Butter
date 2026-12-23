// Every approach starts on the path and, with nobody touching anything, is still on it a few seconds later, whatever the wind.
import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const sim = await import('../js/core/sim.js'), { makeEnv } = await import('../js/core/challenge.js'), { step, centre } = await import('../js/stick.js');
for (const plane of ['a320', 'a330', 'b738', 'c172']) for (const law of ['fbw', 'real']) test(`${plane} ${law}: approaches start on the path and stay there`, () => {
  const jet = plane !== 'c172', kt = jet ? 20 : 11, gust = jet ? 12 : 7;
  for (const rel of [-90, -45, 0, 45, 90, 180]) for (const g of [0, gust]) for (const turnDeg of [0, 90, 135]) {
    sim.setGlide(true); sim.setEnv(makeEnv({ airport: 'kestrel', plane, time: 'midday', wx: 'clear', windRelDeg: rel, windKt: rel === 180 ? 5 : kt, gustKt: g, seed: 5, dx: 40, dy: 15 }));
    sim.setMode('daily'); sim.setSpawn({ kind: 'approach', dSpd: jet ? (plane === 'b738' ? -5 : -8) : 0 }); sim.applyPlane(plane, { turnDeg, turnSign: 1 }); sim.reset(); Object.assign(sim.ctl, { soft: true, hold: true, raw: false, law, at: jet }); centre();
    const a = sim.A, p = sim.startP, name = `wind ${rel} gust ${g} turn ${turnDeg}`, off = () => { const dx = a.pos.x - p.x, dz = a.pos.z - p.z, along = -dx * Math.sin(p.psi) - dz * Math.cos(p.psi); return [Math.abs(dx * Math.cos(p.psi) - dz * Math.sin(p.psi)), Math.abs(a.pos.y - sim.mainH() - p.y + along * Math.tan(3 * Math.PI / 180))]; };
    let [x, y] = off(); assert.ok(x < 1 && y < 1, `${name}: starts ${x.toFixed(1)} m across, ${y.toFixed(1)} m high or low`);
    for (let i = 0; i < 240 * 5; i++) { step(1 / 240, sim.ctl); sim.step(1 / 240); }
    [x, y] = off(); assert.ok(x < 12 && y < (g ? 10 : 6), `${name}: after 5 s ${x.toFixed(1)} m across, ${y.toFixed(1)} m high or low`);
  }
  sim.setGlide(false);
});
