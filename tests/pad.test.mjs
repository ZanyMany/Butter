import test from 'node:test';
import assert from 'node:assert/strict';
import { read, dead, edges, isPS } from '../js/pad.js';
const btn = (n, on = {}) => Array.from({ length: n }, (_, i) => ({ pressed: (on[i] || 0) > 0, value: on[i] || 0 }));
test('PlayStation pads are recognised and Xbox pads are not', () => {
  for (const id of ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', '054c-0ce6-Wireless Controller', 'DualSense Wireless Controller Extended Gamepad']) assert.ok(isPS(id), id);
  for (const id of ['Xbox Wireless Controller', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'FrSky Taranis Joystick']) assert.ok(!isPS(id), id);
});
test('a standard pad keeps its analogue triggers', () => { const r = read({ id: 'DualSense', mapping: 'standard', axes: [0.5, -0.2, 0, 0], buttons: btn(18, { 0: 1, 7: 0.3 }) }); assert.equal(r.kind, 'std'); assert.equal(r.b[0], 1); assert.equal(r.b[7], 0.3); assert.deepEqual(r.axes, [0.5, -0.2, 0, 0]); });
test('an unsorted DualSense is put in order, not taken for a transmitter', () => {
  const r = (axes, on) => read({ id: '054c-0ce6-DualSense Wireless Controller', mapping: '', axes, buttons: btn(14, on) }), rest = [0, 0, 0, -1, -1, 0, 0, 0, 0, 1.28];
  let q = r(rest, { 1: 1 }); assert.equal(q.kind, 'std'); assert.equal(q.b[0], 1, 'cross'); assert.equal(q.b[2], 0); q = r(rest, { 0: 1 }); assert.equal(q.b[2], 1, 'square');
  q = r([0, 0, 0.4, -1, 0, -0.6, 0, 0, 0, 1.28], { 7: 1 }); assert.equal(q.b[7], 0.5, 'half R2'); assert.equal(q.b[6], 0); assert.deepEqual(q.axes, [0, 0, 0.4, -0.6]);
  const hat = v => { const a = [...rest]; a[9] = v; return r(a).b.slice(12, 16); }; assert.deepEqual(hat(-1), [1, 0, 0, 0]); assert.deepEqual(hat(1 / 7), [0, 1, 0, 0]); assert.deepEqual(hat(5 / 7), [0, 0, 1, 0]); assert.deepEqual(hat(-3 / 7), [0, 0, 0, 1]); assert.deepEqual(hat(1.28), [0, 0, 0, 0]);
  assert.deepEqual(read({ id: 'x', mapping: '', axes: [0, 0, 0, 0], buttons: [] }).kind, 'rc');
});
test('dead zone: drift is ignored, the edge is full travel', () => { assert.deepEqual(dead(0.06, -0.05), [0, 0]); assert.ok(dead(1, 0)[0] === 1); const [x, y] = dead(0.5, 0.5); assert.ok(Math.abs(x - y) < 1e-9 && x > 0.3); });
test('a button held across a screen change does nothing until it is let go', () => { const e = edges(), on = (...i) => { const b = new Array(18).fill(0); i.forEach(k => { b[k] = 1; }); return b; }; assert.ok(e.step(on(0)).hit[0]); assert.ok(!e.step(on(0)).hit[0]); e.block(); assert.equal(e.step(on(0)).down[0], 0); e.step(on()); assert.ok(e.step(on(0)).hit[0]); });
test('a PlayStation pad in the standard order works even when the browser does not say so', () => { const r = read({ id: 'DualSense Wireless Controller Extended Gamepad', mapping: '', axes: [0, 0.7, 0, 0], buttons: btn(17, { 0: 1 }) }); assert.equal(r.kind, 'std'); assert.equal(r.b[0], 1); assert.equal(r.axes[1], 0.7); });
