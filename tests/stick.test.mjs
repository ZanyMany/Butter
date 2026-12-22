import test from 'node:test';
import assert from 'node:assert/strict';
import { stick, step, centre, shape, BANK } from '../js/stick.js';

const DT = 1 / 240, D = Math.PI / 180, fresh = () => { centre(); stick.keys = stick.keysR = false; return { ctl: { sx: 0, sy: 0, ped: 0, lever: 0.4 }, a: { onGround: false }, att: { phi: 0 } }; };
const run = (s, w, assist = false, each) => { for (let i = 0; i < s * 240; i++) { step(DT, w.ctl, w.a, w.att, assist); each && each(i); } };

test('fine near the centre, full authority at the edge, and the same both ways', () => {
  assert.equal(shape(1), 1); assert.equal(shape(-1), -1); assert.ok(shape(0.2) < 0.12 && shape(0.2) > 0.05);
  for (let v = 0; v < 1; v += 0.05) { assert.ok(shape(v + 0.05) > shape(v)); assert.equal(shape(-v), -shape(v)); }
});
test('the stick follows a thumb without a jump, yet arrives within a fifth of a second', () => {
  const w = fresh(); stick.x = stick.y = 1; let last = 0, jump = 0; run(0.2, w, false, () => { jump = Math.max(jump, w.ctl.sx - last); last = w.ctl.sx; });
  assert.ok(jump < 0.15, 'jump ' + jump); assert.ok(w.ctl.sx > 0.9 && w.ctl.sy > 0.9);
});
test('the rudder moves the rudder and nothing else, then centres', () => {
  const w = fresh(); stick.r = 0.8; run(0.4, w); assert.ok(w.ctl.ped > 0.5); assert.deepEqual([w.ctl.sx, w.ctl.sy, w.ctl.lever], [0, 0, 0.4]);
  stick.r = 0; run(1, w); assert.equal(w.ctl.ped, 0); assert.equal(w.ctl.lever, 0.4);
});
test('assisted mode turns the stick into a bank angle and levels the wings on release', () => {
  const w = fresh(), roll = () => { w.att.phi += w.ctl.sx * 22 * D * DT; }; stick.x = 1; run(4, w, true, roll); assert.ok(Math.abs(w.att.phi / D - BANK) < 2, 'bank ' + w.att.phi / D);
  stick.x = 0; run(6, w, true, roll); assert.ok(Math.abs(w.att.phi / D) < 1.1); assert.equal(w.ctl.sx, 0);
});
test('controls nobody touches are left to whoever else is flying', () => {
  const w = fresh(); w.ctl.sx = 0.3; w.ctl.sy = -0.2; w.ctl.ped = 0.1; run(0.5, w, true); assert.deepEqual([w.ctl.sx, w.ctl.sy, w.ctl.ped], [0.3, -0.2, 0.1]);
});
