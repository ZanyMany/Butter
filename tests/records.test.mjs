import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreOf, tierOf, advice } from '../js/core/scoring.js';
import { AIM } from '../js/core/sim.js';
import { keyOf, serial } from '../js/core/challenge.js';

// a small localStorage so the persistence code runs for real
const box = {}; let broken = false;
globalThis.localStorage = new Proxy({ getItem: k => { if (broken) throw new Error('blocked'); return k in box ? box[k] : null; }, setItem: (k, v) => { if (broken) throw new Error('blocked'); box[k] = String(v); } }, { ownKeys: () => Object.keys(box), getOwnPropertyDescriptor: (t, k) => k in box ? { enumerable: true, configurable: true, value: box[k] } : undefined });
const S = await import('../js/core/store.js');
const wipe = () => { for (const k of Object.keys(box)) delete box[k]; };
const td = o => ({ vs: -60, x: 0, d: AIM, crab: 0, ...o });

test('scores match the launch formulas', () => {
  // [vs, x, d, crab, bounce, tail] -> [smooth, centre, zone, total], worked out by hand from the original formulas
  for (const [i, want] of [[[-60, 0, 320, 0], [100, 100, 100, 100]], [[-290, 0, 320, 0], [50, 100, 100, 83]], [[-60, 3.1, 320, 0], [100, 80, 100, 93]], [[-60, -3.1, 445, 0], [100, 80, 70, 83]], [[-60, 0, 195, 0], [100, 100, 70, 90]], [[-60, 0, 320, 9], [85, 100, 100, 95]], [[-60, 0, 320, 0, true], [80, 100, 100, 93]], [[-60, 0, 320, 0, true, true], [55, 100, 100, 85]], [[-999, 22, 1500, 0], [0, 0, 0, 0]]]) {
    const r = scoreOf(td({ vs: i[0], x: i[1], d: i[2], crab: i[3] }), { bounce: i[4], tail: i[5] });
    [r.smooth, r.centre, r.zone, r.total].forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 0.01, `${i}: got ${v}, want ${want[k]}`));
  }
});
test('classification thresholds', () => { for (const [s, t] of [[100, 'butter'], [92, 'butter'], [91, 'greaser'], [80, 'greaser'], [79, 'solid'], [65, 'solid'], [64, 'firm'], [45, 'firm'], [44, 'survived'], [1, 'survived'], [0, 'crashed']]) assert.equal(tierOf(s).id, t); });
test('advice names the weakest category', () => {
  const a = o => { const t = td(o); return advice(scoreOf(t), t, { plane: 'a320' }); };
  assert.match(a({ vs: -400 }), /flare/i); assert.match(a({ x: 8 }), /drifted right/); assert.match(a({ x: -8 }), /drifted left/); assert.match(a({ d: AIM + 300 }), /floated/); assert.match(a({ d: AIM - 200 }), /early/); assert.match(a({}), /Nothing to fix/);
});

const res = (key, s, level = 'realistic', o = {}) => ({ key, plane: 'a320', apt: 'mesa', level, s, a: s, b: s, c: s, vs: -100, x: 1, d: 10, crashed: '', ...o });
const at = (key, h = 12, tz = 0) => ({ now: serial(key) * 864e5 + h * 36e5 + tz * 6e4, tz });
const play = (d, key, s = 80, o = {}) => S.record(d, res(key, s, o.level, o), { ...at(key, o.h, o.tz) });

test('results survive a reload', () => {
  wipe(); const d = S.load(); play(d, '2026-12-22', 81); play(d, '2026-12-22', 95); play(d, '2026-12-22', 60); assert.ok(S.save(d));
  const e = S.load(); assert.deepEqual(e, d); assert.equal(S.dayBest(e.days['2026-12-22']).s, 95); assert.equal(e.days['2026-12-22'].tries, 3);
});
test('records say what changed', () => {
  const d = S.blank(); let r = play(d, '2026-12-22', 70); assert.ok(r.firstToday && r.dayBest && !r.pb);
  r = play(d, '2026-12-22', 90); assert.ok(r.pb && r.dayBest && !r.firstToday); assert.equal(r.prevPB, 70);
  r = play(d, '2026-12-22', 85); assert.ok(!r.pb && !r.dayBest); r = play(d, '2026-12-22', 0, { crashed: 'Hit the ground' }); assert.ok(!r.dayBest && r.tries === 4);
});
test('assisted scores never replace unassisted ones', () => {
  const d = S.blank(); play(d, '2026-12-22', 99, { level: 'assisted' }); assert.equal(S.dayBest(d.days['2026-12-22']).level, 'assisted');
  play(d, '2026-12-22', 70); assert.deepEqual([S.dayBest(d.days['2026-12-22']).s, S.dayBest(d.days['2026-12-22']).level], [70, 'realistic']);
  assert.equal(S.personalBest(d, true).s, 99); assert.equal(S.personalBest(d, false).s, 70);
});
test('streaks: consecutive days, gaps, crashes and month ends', () => {
  const d = S.blank(); for (const k of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']) play(d, k);
  assert.deepEqual(S.streaks(d, '2027-01-01'), { current: 5, longest: 5, playedToday: true });
  assert.equal(S.streaks(d, '2027-01-02').current, 5, 'today not flown yet keeps the streak'); assert.equal(S.streaks(d, '2027-01-03').current, 0, 'a missed day ends it');
  play(d, '2027-01-02', 0, { crashed: 'x' }); assert.equal(S.streaks(d, '2027-01-03').current, 0, 'a crash is not a landing');
  play(d, '2027-01-04'); assert.deepEqual([S.streaks(d, '2027-01-04').current, S.streaks(d, '2027-01-04').longest], [1, 5]);
});
test('streaks survive time zones and daylight saving', () => {
  let d = S.blank(); play(d, '2027-03-27', 80, { h: 23 }); play(d, '2027-03-28', 80, { h: 1 }); play(d, '2027-03-29'); assert.equal(S.streaks(d, '2027-03-29').current, 3);
  // Tokyo -> Los Angeles: the phone goes back to yesterday's date
  d = S.blank(); play(d, '2027-05-01', 80, { tz: -540 }); play(d, '2027-05-02', 80, { tz: -540 }); assert.equal(S.streaks(d, '2027-05-01').current, 2);
  // Los Angeles 11 pm on the 1st -> Tokyo: the 2nd passes in the air
  d = S.blank(); play(d, '2027-05-01', 80, { h: 23, tz: 420 }); play(d, '2027-05-03', 80, { h: 20, tz: -540 }); assert.equal(S.streaks(d, '2027-05-03').current, 2);
  // the same gap without travelling is a missed day
  d = S.blank(); play(d, '2027-05-01', 80, { h: 23 }); play(d, '2027-05-03', 80, { h: 1 }); assert.equal(S.streaks(d, '2027-05-03').current, 1);
});
test('summary adds up', () => {
  const d = S.blank(); play(d, '2026-12-22', 95); play(d, '2026-12-22', 85); play(d, '2026-12-23', 60); play(d, '2026-12-23', 0, { crashed: 'x' }); S.record(d, res('2026-12-23', 50), { daily: false });
  const s = S.summary(d, '2026-12-23'); assert.equal(s.landings, 3); assert.equal(s.free, 1); assert.equal(s.total, 4); assert.equal(s.crashes, 1); assert.equal(s.average, 80); assert.equal(s.completed, 2); assert.deepEqual(s.tiers, { butter: 1, greaser: 1, firm: 1 }); assert.equal(s.streak.current, 2); assert.equal(s.pb.s, 95);
});
test('corrupt, hostile or missing storage never breaks the game', () => {
  for (const bad of ['{', 'null', '[]', '"x"', '{"days":{"2026-12-22":null,"nope":{},"2026-12-23":{"best":{"realistic":{"s":"<img>"}}}},"dev":{"a":null}}']) { wipe(); box.butter3 = bad; const d = S.load(); assert.ok(d.days && d.dev); S.summary(d, '2026-12-22'); }
  assert.equal(S.sanitize({ days: { '2026-12-22': { best: { realistic: { s: 5000 } } } } }).days['2026-12-22'].best.realistic.s, 100);
  broken = true; const d = S.load(); play(d, '2026-12-22'); assert.equal(S.save(d), false); assert.equal(S.load().days['2026-12-22'].tries, 1, 'kept in memory for the session'); broken = false; assert.ok(S.save(S.blank())); wipe();
});
test('results from the first release are carried over', () => { wipe(); box['butter2-best-2026-12-20'] = JSON.stringify({ total: 88, vs: -120, x: 1.2, d: 14 }); const d = S.load(); assert.equal(S.dayBest(d.days['2026-12-20']).s, 88); wipe(); });
test('merging two copies keeps the best of both and counts nothing twice', () => {
  const a = S.blank(), b = S.blank(); S.record(a, res('2026-12-22', 70), { device: 'a' }); S.record(b, res('2026-12-22', 90), { device: 'b' }); S.record(b, res('2026-12-23', 80), { device: 'b' });
  const m = S.merge(a, b); assert.equal(S.dayBest(m.days['2026-12-22']).s, 90); assert.equal(S.summary(m, '2026-12-23').landings, 3); assert.deepEqual(S.merge(m, b), m); assert.deepEqual(S.merge(m, m), m);
});
