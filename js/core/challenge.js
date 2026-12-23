// The daily challenge: a pure function of the calendar date. No clock, no Math.random, integer conditions, one named random
// stream per property. Bump VERSION only when a change is meant to give every future day a new draw.
import { D2R, KT, stream, clamp, hash } from './math.js';
import { AIRPORTS, AIRPORT_IDS } from './airports.js';
import { WEATHER, TIMES } from './weather.js';
import { DAILY_IDS } from './aircraft.js';

const VERSION = 'butter-2.667';
const EPOCH = Date.UTC(2026, 11, 22) / 864e5; // challenge No. 1

// Dates are plain calendar days ("2026-12-22") in the player's own time zone. Serials count calendar days through UTC, so
// daylight saving can't add or drop one.
export const dateKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const serial = key => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
export const keyOf = n => new Date(n * 864e5).toISOString().slice(0, 10);
export const dayNumber = key => Math.max(1, serial(key) - EPOCH + 1);

// Shuffled bags: every item comes up once per cycle, and never twice in a row across the seam.
function bag(name, items, n) {
  const len = items.length, order = c => { const r = stream(VERSION, name, c), a = items.slice(); for (let i = len - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const c = Math.floor(n / len), k = ((n % len) + len) % len, now = order(c);
  // resolve the seam from the previous cycle's untouched tail: swap positions 0 and 1 when they clash
  if (order(c - 1)[len - 1] === now[0]) [now[0], now[1]] = [now[1], now[0]];
  return now[k];
}
function weighted(r, w) { const ks = Object.keys(w); let t = r() * ks.reduce((s, k) => s + w[k], 0); for (const k of ks) { t -= w[k]; if (t < 0) return k; } return ks[ks.length - 1]; }

export function windText(hdg, rel, kt, gust) {
  if (kt < 1) return 'Calm';
  const from = ((hdg + rel) % 360 + 360) % 360;
  return String(Math.round(from / 10) * 10 || 360).padStart(3, '0') + '° ' + kt + (gust > 3 ? 'G' + (kt + gust) : '') + ' kt';
}

// Turns a set of choices into everything the simulation and the scenery need. Used by the daily and by free flight.
export function makeEnv({ airport, plane, time, wx, windRelDeg, windKt, gustKt, turnDeg = 0, turnSign = 1, seed, dx = 0, dy = 0, vis, ceil }) {
  const ap = AIRPORTS[airport], w = Object.assign({}, WEATHER[wx]);
  if (vis) w.vis = vis; if (ceil && w.ceil) { w.top += ceil - w.ceil; w.ceil = ceil; }
  const r = stream(seed, 'phase');
  return {
    seed, airport, plane, time, wx, ap, w, tod: TIMES[time], RL: ap.RL, rwyHdg: ap.hdg, wet: !!w.wet,
    windRelDeg, windKt, gustKt, windRel: windRelDeg * D2R, windSpd: windKt / KT, gustAmt: gustKt / KT, turb: 0.25 + gustKt / 9 * 0.75,
    ph: Array.from({ length: 16 }, () => r() * 6.283), startDX: dx, startDY: dy, turnDeg, turnSign,
    windStr: windText(ap.hdg, windRelDeg, windKt, gustKt), xwKt: Math.round(Math.abs(windKt * Math.sin(windRelDeg * D2R))), hwKt: Math.round(windKt * Math.cos(windRelDeg * D2R)),
    appStr: turnDeg === 0 ? 'Straight in' : turnDeg + '° ' + (turnSign > 0 ? 'right' : 'left') + ' turn',
  };
}

export function challengeFor(key) {
  const n = serial(key), s = name => stream(VERSION, key, name);
  const airport = bag('airport', AIRPORT_IDS, n), plane = bag('plane', DAILY_IDS, n), jet = plane !== 'c172';
  const wx = weighted(s('weather'), AIRPORTS[airport].wx), W = WEATHER[wx];
  const time = weighted(s('time'), { dawn: 2, morning: 2, midday: 2, golden: 3, dusk: 2, night: 3 });
  // wind: most days moderate, some days strong. The crosswind stays within what each type can sensibly be landed in.
  const r = s('wind'), strong = W.gusty || r() < 0.14, still = wx === 'fog' || wx === 'mist';
  let windKt = still ? 1 + Math.floor(r() * 6) : strong ? 15 + Math.floor(r() * (jet ? 12 : 4)) : 3 + Math.floor(r() * (jet ? 15 : 11));
  const windRelDeg = Math.floor(r() * 191) - 95, maxX = jet ? (strong ? 20 : 14) : (strong ? 11 : 9);
  while (windKt * Math.abs(Math.sin(windRelDeg * D2R)) > maxX) windKt--;
  const gustKt = still ? 0 : strong ? 5 + Math.floor(r() * (jet ? 8 : 4)) : Math.floor(r() * (jet ? 9 : 6));
  const a = s('approach'), turnDeg = W.vis < 2000 ? 0 : [0, 45, 90, 90, 135][Math.floor(a() * 5)], turnSign = a() < 0.5 ? 1 : -1;
  const dx = Math.round((a() * 2 - 1) * 40), dy = Math.round((a() * 2 - 1) * 15);
  const v = s('visibility'), vis = Math.round(W.vis * (0.85 + v() * 0.4) / 100) * 100, ceil = W.ceil && Math.round(W.ceil * (0.8 + v() * 0.4) / 10) * 10;
  const env = makeEnv({ airport, plane, time, wx, windRelDeg, windKt, gustKt, turnDeg, turnSign, dx, dy, vis, ceil, seed: hash(VERSION + key) });
  return Object.assign(env, { key, no: dayNumber(key), stars: rate(env) });
}

// A quick approach: the same sensible mix of airport, aircraft and weather, straight in, in any order. `r` is a random number source.
export function quickFor(r, last) {
  let e; for (let i = 0; i < 12; i++) { e = challengeFor(keyOf(Math.floor(r() * (EPOCH - 1)))); if (!last || (e.airport !== last.airport && (e.plane !== last.plane || i > 5))) break; }
  if (e.plane !== 'c172' && (!last || last.plane !== 'a330') && r() < 0.4) e.plane = 'a330'; // the wide-body only flies quick approaches and free flight
  const q = Object.assign(e, { turnDeg: 0, appStr: 'Straight in', key: '', no: 0 }); q.stars = rate(q); return q;
}

// The weather setting for quick approaches. The daily never uses it: everyone flies the same one.
export function roughen(e, r, strength) {
  if (strength !== 'rough' && strength !== 'extreme') return e; const jet = e.plane !== 'c172', max = strength === 'extreme', pick = (a, b) => a + Math.floor(r() * (b - a + 1));
  const windKt = max ? (jet ? pick(30, 42) : pick(19, 25)) : jet ? pick(20, 28) : pick(13, 18), gustKt = max ? (jet ? pick(16, 24) : pick(9, 13)) : jet ? pick(9, 13) : pick(6, 8), cross = max ? (jet ? 28 : 14) : jet ? 21 : 11;
  let windRelDeg = pick(-80, 80); while (windKt * Math.abs(Math.sin(windRelDeg * D2R)) > cross) windRelDeg -= Math.sign(windRelDeg);
  const q = makeEnv({ airport: e.airport, plane: e.plane, time: e.time, wx: max ? 'storm' : 'squall', windRelDeg, windKt, gustKt, seed: e.seed }); if (!max) Object.assign(q.w, { storm: 1, gloom: 0.25 });
  return Object.assign(q, { key: '', no: 0, stars: rate(q) });
}

// Difficulty, 1 to 5, from what actually makes a landing harder.
export function rate(e) {
  const jet = e.plane !== 'c172';
  const p = e.xwKt / (jet ? 9 : 6) + e.gustKt / (jet ? 7 : 5) + e.w.d + e.tod.d + (e.turnDeg >= 90 ? 0.5 : 0) + (e.plane === 'b738' ? 0.3 : 0) + (e.RL < 2250 && jet ? 0.3 : 0);
  return clamp(1 + Math.round(p * 0.95), 1, 5);
}
export const STARS = ['', 'Gentle', 'Moderate', 'Tricky', 'Hard', 'Brutal'];

// Plain-language notes for the briefing: at most two, most important first.
export function briefing(e) {
  const out = [], side = e.windRelDeg > 0 ? 'right' : 'left';
  if (e.w.vis < 2000) out.push(`Visibility is ${e.w.vis} m. ${e.plane === 'c172' ? 'Follow the gates' : 'Trust the pink diamonds'} until the lights appear.`);
  else if (e.w.ceil && e.w.ceil < 230) out.push(`You break out of cloud at about ${Math.round(e.w.ceil * 3.28084 / 50) * 50} ft.`);
  if (e.xwKt >= (e.plane === 'c172' ? 6 : 9)) out.push(`${e.xwKt} kt of crosswind from the ${side}. Straighten the nose with rudder just before touchdown.`);
  if (e.w.storm === 2) out.unshift('A severe storm. The wind surges and sinks without warning, and going around is no shame.');
  if (e.gustKt >= 7) out.push('Gusty. Expect the speed to move around, and make small corrections.');
  if (e.wet) out.push('The runway is wet, so there is less grip after touchdown.');
  if (e.hwKt <= -2) out.push('A slight tailwind will carry you further down the runway.');
  if (e.tod.dark) out.push('At night the runway lights are your best height cue.');
  if (e.turnDeg >= 90) out.push('Follow the gates round the turn onto final.');
  if (!out.length) out.push(e.windKt <= 6 ? 'Calm conditions. A good day for a very high score.' : 'A steady breeze down the runway and nothing else to worry about.');
  return out.slice(0, 2);
}
