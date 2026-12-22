import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { challengeFor, dateKey, serial, keyOf, dayNumber, briefing } from '../js/core/challenge.js';
import { AIRPORTS, AIRPORT_IDS } from '../js/core/airports.js';
import { WEATHER } from '../js/core/weather.js';
import { hash } from '../js/core/math.js';

const START = serial('2026-12-22'), days = n => Array.from({ length: n }, (_, i) => keyOf(START + i));
const digest = n => hash(JSON.stringify(days(n).map(challengeFor)));

test('the same date always gives the same challenge', () => {
  for (const k of days(60)) assert.deepEqual(challengeFor(k), challengeFor(k));
});
test('challenges do not depend on the time zone or the locale of the device', () => {
  const run = env => execFileSync(process.execPath, ['--import', new URL('./setup.mjs', import.meta.url).href, '--input-type=module', '-e',
    `import { challengeFor, keyOf, serial } from '${new URL('../js/core/challenge.js', import.meta.url)}'; import { hash } from '${new URL('../js/core/math.js', import.meta.url)}';
     const s = serial('2026-12-22'); console.log(hash(JSON.stringify(Array.from({ length: 40 }, (_, i) => challengeFor(keyOf(s + i))))));`], { env: { ...process.env, ...env } }).toString().trim();
  const out = [{ TZ: 'UTC' }, { TZ: 'Pacific/Auckland', LANG: 'de_DE.UTF-8' }, { TZ: 'America/Los_Angeles' }].map(run);
  assert.equal(new Set(out).size, 1); assert.equal(out[0], String(digest(40)));
});
test('published challenges are frozen: changing the generator must be a deliberate decision', () => {
  const e = challengeFor('2026-12-22');
  assert.deepEqual([e.no, e.airport, e.plane, e.time, e.wx, e.windStr, e.appStr], [1,"meridian","a320","golden","scattered","100° 13G17 kt","45° right turn"]);
  assert.equal(digest(120), 1853499006);
});
test('airports and aircraft rotate without repeating on consecutive days', () => {
  const ks = days(210).map(challengeFor);
  for (let i = 1; i < ks.length; i++) { assert.notEqual(ks[i].airport, ks[i - 1].airport); assert.notEqual(ks[i].plane, ks[i - 1].plane); }
  for (const id of AIRPORT_IDS) assert.ok(ks.filter(k => k.airport === id).length >= 28, id);
});
test('conditions are sensible every day for a year', () => {
  for (const k of days(365)) {
    const e = challengeFor(k); assert.ok(AIRPORTS[e.airport].wx[e.wx] > 0, 'weather belongs to the airport'); assert.ok(WEATHER[e.wx]);
    for (const v of [e.windKt, e.windRelDeg, e.gustKt, e.startDX, e.startDY]) assert.ok(Number.isInteger(v));
    assert.ok(e.xwKt <= (e.plane === 'c172' ? 11 : 20)); assert.ok(e.stars >= 1 && e.stars <= 5); assert.ok(e.w.vis >= 700); assert.ok(!e.w.ceil || e.w.ceil >= 90);
    const b = briefing(e); assert.ok(b.length >= 1 && b.length <= 2);
  }
});
test('day numbers follow the calendar through daylight saving and leap years', () => {
  assert.equal(dayNumber('2026-12-22'), 1); assert.equal(dayNumber('2027-12-22'), 366); assert.equal(dayNumber('2028-03-01') - dayNumber('2028-02-28'), 2);
  assert.equal(dateKey(new Date(2027, 2, 28, 23, 59)), '2027-03-28'); assert.equal(dateKey(new Date(2027, 2, 29, 0, 1)), '2027-03-29');
});
