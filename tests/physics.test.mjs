import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as sim from '../js/core/sim.js';
import { PLANES, PLANE_IDS } from '../js/core/aircraft.js';
import { mulberry, KT, D2R } from '../js/core/math.js';
import { makePilot, refPath } from './autopilot.mjs';

// the environment exactly as the first release derived it from the date
function legacyEnv(day) {
  let seed = 7; for (const ch of day) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const R = mulberry(seed); R();
  const rwyHdg = (1 + Math.floor(R() * 36)) * 10, turnDeg = [0, 45, 90, 90, 135][Math.floor(R() * 5)], turnSign = R() < 0.5 ? 1 : -1;
  const windRel = (R() * 2 - 1) * 110 * D2R; let windSpd = (3 + R() * 15) / KT; const maxX = 14 / KT;
  if (Math.abs(windSpd * Math.sin(windRel)) > maxX) windSpd = maxX / Math.abs(Math.sin(windRel));
  const gustAmt = (R() * 9) / KT, turb = 0.25 + (gustAmt * KT / 9) * 0.75, ph = Array.from({ length: 16 }, () => R() * 6.283);
  return { seed, rwyHdg, turnDeg, turnSign, windRel, windSpd, gustAmt, turb, ph, startDX: (R() * 2 - 1) * 40, startDY: (R() * 2 - 1) * 15 };
}
const snap = () => { const a = sim.A; return [a.pos.x, a.pos.y, a.pos.z, a.vel.x, a.vel.y, a.vel.z, a.q.x, a.q.y, a.q.z, a.q.w, a.w.x, a.w.y, a.w.z, a.n1, a.de, a.da, a.dr, a.spl, a.rev, sim.ctl.lever]; };

test('flight model matches trajectories recorded from the original release', () => {
  const golden = JSON.parse(readFileSync(new URL('./golden/flight.json', import.meta.url)));
  assert.equal(golden.length, 72);
  let worst = 0;
  for (const g of golden) {
    if (g.id === 'c172' && g.law === 'fbw') continue; // the assisted law for the Cessna was broken and is fixed on purpose (see the next test)
    sim.setEnv(legacyEnv(g.day)); sim.setMode('free'); sim.setSpawn(g.kind === 'pilot' ? 'approach' : g.kind);
    const c = sim.ctl; Object.assign(c, { sx: 0, sy: 0, ped: 0, kx: 0, ky: 0, kp: 0, kt: 0, brake: 0, law: g.law });
    sim.applyPlane(g.id); sim.reset();
    const fly = g.kind === 'pilot' && makePilot({ P: sim.P, ...refPath(sim.P, sim.env.turnDeg, sim.env.turnSign) });
    const tr = [snap()]; let i = 0, sec = 0;
    for (; i < (fly ? 34000 : 9600) && !sim.A.crashed; i++) {
      if (fly) fly(sim.A, c, sim.attitude(sim.A.q));
      else { const t = i / 240; c.sx = 0.35 * Math.sin(t * 0.9); c.sy = 0.25 * Math.sin(t * 0.6 + 1); c.ped = 0.2 * Math.sin(t * 0.4); c.kt = t % 10 < 2 ? 1 : t % 10 > 8 ? -1 : 0; if (i === 240) sim.A.flap = 1; if (i === 1200) sim.A.gear = 1 - sim.A.gear * (sim.P.retract ? 1 : 0); if (g.kind === 'runway') { c.sx *= .2; c.sy = t > 25 ? .25 : 0; c.kt = 1; c.ped = 0; } if (i === 4800) c.at = false; }
      sim.step(1 / 240); if (i % 240 === 239 && ++sec % 4 === 0) tr.push(snap());
    }
    const name = [g.day, g.id, g.law, g.kind].join(' ');
    assert.equal(i, g.steps, name + ': duration'); assert.equal(sim.A.crashed, g.crashed, name);
    if (g.td) for (const k of ['vs', 'x', 'd', 'crab', 'spd']) assert.ok(Math.abs(sim.A.td[k] - g.td[k]) < 1e-4, `${name}: touchdown ${k} ${sim.A.td[k]} vs ${g.td[k]}`);
    tr.push(snap());
    tr.forEach((s, k) => s.forEach((v, j) => { const e = Math.abs(v - g.tr[k][j]) / Math.max(1, Math.abs(v)); worst = Math.max(worst, e); assert.ok(e < 1e-5, `${name}: sample ${k} value ${j}: ${v} vs ${g.tr[k][j]}`); }));
  }
  assert.ok(worst < 1e-5);
});

test('assisted controls: the nose goes where the stick points, on every aircraft', () => {
  for (const id of PLANE_IDS) for (const dir of [-1, 1]) {
    sim.setEnv({ ...legacyEnv('2026-12-25'), windSpd: 0, gustAmt: 0, turb: 0 }); sim.setMode('free'); sim.setSpawn('approach'); sim.applyPlane(id); Object.assign(sim.ctl, { law: 'fbw', kx: 0, ky: 0 }); sim.reset();
    for (let i = 0; i < 240; i++) sim.step(1 / 240);
    const th0 = sim.attitude(sim.A.q).th; sim.ctl.sy = dir * 0.5; sim.ctl.lever = 0.5;
    for (let i = 0; i < 480; i++) sim.step(1 / 240);
    const d = (sim.attitude(sim.A.q).th - th0) / D2R; assert.ok(d * dir > 2 && d * dir < 9, `${id} stick ${dir}: pitch moved ${d.toFixed(1)} deg`);
  }
});

test('every aircraft starts trimmed and settled on the approach', () => {
  for (const id of PLANE_IDS) {
    sim.setEnv({ ...legacyEnv('2026-12-25'), windSpd: 0, gustAmt: 0, turb: 0 }); sim.setMode('daily'); sim.setSpawn('approach'); sim.applyPlane(id); Object.assign(sim.ctl, { law: 'real', kx: 0, ky: 0 }); sim.reset();
    const V0 = sim.A.Vias; assert.equal(sim.A.onGround, false); assert.equal(sim.A.flap, PLANES[id].startFlap);
    for (let i = 0; i < 240 * 5; i++) sim.step(1 / 240);
    const att = sim.attitude(sim.A.q);
    assert.ok(Math.abs(att.phi) < 3 * D2R, id + ' stays level'); assert.ok(Math.abs(sim.A.Vias - V0) < 6, `${id} holds speed (${V0} -> ${sim.A.Vias})`);
    assert.ok(sim.A.vel.y < 0 && sim.A.vel.y > -7, `${id} descends normally (${sim.A.vel.y})`);
  }
});

test('stall speeds, ground effect inputs and engines are in the real range', () => {
  sim.setEnv(legacyEnv('2026-12-25'));
  sim.applyPlane('a320'); assert.ok(sim.vstall(4) * KT > 100 && sim.vstall(4) * KT < 122);
  assert.ok(Math.abs(sim.engThrust(100, 0) - 240000) < 1); assert.ok(sim.engThrust(sim.P.idleApp, 72) < 15000);
  sim.applyPlane('c172'); assert.ok(sim.vstall(3) * KT > 36 && sim.vstall(3) * KT < 52);
  const p = sim.propEq(1, 0); assert.ok(p.rpm > 2000 && p.rpm < 2700, 'static rpm ' + p.rpm);
});

test('wet concrete lengthens the stop, and touch and go releases the brakes', () => {
  const stop = wet => {
    sim.setEnv({ ...legacyEnv('2026-12-25'), windSpd: 0, gustAmt: 0, turb: 0, wet }); sim.setMode('free'); sim.setSpawn('runway'); sim.applyPlane('a320'); sim.reset();
    sim.A.vel.z = -60; sim.ctl.brake = 1; sim.ctl.lever = 0; let n = 0; while (Math.hypot(sim.A.vel.x, sim.A.vel.z) > 5 && n++ < 240 * 90) sim.step(1 / 240); sim.ctl.brake = 0; return -60 - sim.A.pos.z;
  };
  const dry = stop(false), wet = stop(true); assert.ok(wet > dry * 1.15, `dry ${dry.toFixed(0)} m, wet ${wet.toFixed(0)} m`);
  sim.A.vel.z = -60; sim.A.abrake = true; sim.A.spl = 1; sim.ctl.lever = 1; for (let i = 0; i < 240; i++) sim.step(1 / 240);
  assert.equal(sim.A.abrake, false); assert.ok(sim.A.spl < 0.1);
});
