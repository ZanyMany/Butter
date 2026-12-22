// Player records, kept in local storage. The shape is ready for syncing: days are keyed by calendar date and hold best results,
// counters are kept per device, and merge() combines two copies without losing or double-counting anything.
import { serial, keyOf, dayNumber } from './challenge.js';
import { tierOf, TIERS } from './scoring.js';

const KEY = 'butter3';
export const LEVELS = ['assisted', 'realistic', 'expert'];
const blankCount = () => ({ landings: 0, crashes: 0, free: 0, sum: 0, tiers: {}, planes: {} });
export const blank = () => ({ v: 1, days: {}, dev: {} });
const mem = {}; // session-only fallback for keys that storage refused (private mode, full disk)
export const kv = {
  get(k) { if (k in mem) return mem[k]; try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); delete mem[k]; return true; } catch (e) { mem[k] = v; return false; } },
  keys() { try { return Object.keys(localStorage); } catch (e) { return Object.keys(mem); } },
};
const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const isKey = k => /^\d{4}-\d\d-\d\d$/.test(k);

export function sanitize(d) { // never trust what comes out of storage or a backup file
  const out = blank(); if (!d || typeof d !== 'object') return out;
  for (const k of Object.keys(d.days || {})) {
    const x = d.days[k]; if (!isKey(k) || !x || typeof x !== 'object') continue;
    const best = {}; for (const l of LEVELS) { const b = x.best && x.best[l]; if (b && Number.isFinite(b.s)) best[l] = { s: Math.max(0, Math.min(100, Math.round(b.s))), a: +b.a || 0, b: +b.b || 0, c: +b.c || 0, vs: +b.vs || 0, x: +b.x || 0, d: +b.d || 0 }; }
    out.days[k] = { plane: String(x.plane || ''), apt: String(x.apt || ''), tries: Math.max(0, +x.tries || 0), best, at: +x.at || 0, tz: +x.tz || 0 };
  }
  for (const id of Object.keys(d.dev || {})) {
    const s = d.dev[id] || {}, c = blankCount();
    for (const f of ['landings', 'crashes', 'free', 'sum']) c[f] = Math.max(0, +s[f] || 0);
    for (const t of TIERS) if (s.tiers && s.tiers[t.id] > 0) c.tiers[t.id] = +s.tiers[t.id];
    for (const p of Object.keys(s.planes || {})) if (s.planes[p] > 0) c.planes[p] = +s.planes[p];
    out.dev[id] = c;
  }
  return out;
}
export function load() {
  const d = sanitize(parse(kv.get(KEY)));
  if (!kv.get(KEY)) for (const k of kv.keys()) { // bring over results saved by the first release (a different daily draw, so only past days)
    const m = /^butter2-best-(\d{4}-\d\d-\d\d)$/.exec(k), b = m && parse(kv.get(k));
    if (b && b.total > 0) d.days[m[1]] = { plane: '', apt: '', tries: 1, best: { realistic: { s: b.total, a: 0, b: 0, c: 0, vs: b.vs || 0, x: b.x || 0, d: b.d || 0 } }, at: 0, tz: 0 };
  }
  return d;
}
export function save(d) { return kv.set(KEY, JSON.stringify(d)); }
export function deviceId() { let id = kv.get('butter-device'); if (!id) { id = Math.random().toString(36).slice(2, 10); kv.set('butter-device', id); } return id; }

const better = (a, b) => !a ? b : !b ? a : b.s > a.s || (b.s === a.s && Math.abs(b.vs) < Math.abs(a.vs)) ? b : a;
// headline result of a day: the best flight without assistance, or the best assisted one if that is all there is
export function dayBest(day) {
  if (!day) return null;
  const full = better(day.best.realistic, day.best.expert);
  if (full && full.s > 0) return Object.assign({ level: full === day.best.expert ? 'expert' : 'realistic' }, full);
  return day.best.assisted && day.best.assisted.s > 0 ? Object.assign({ level: 'assisted' }, day.best.assisted) : null;
}
// personal best over all days, assisted and unassisted kept apart
export function personalBest(d, assisted) {
  let best = null; for (const k of Object.keys(d.days)) { const b = d.days[k].best, r = assisted ? b.assisted : better(b.realistic, b.expert); if (r && r.s > 0 && (!best || r.s > best.s)) best = Object.assign({ key: k }, r); }
  return best;
}
// r: { key, plane, apt, level, s, a, b, c, vs, x, d, crashed }. Returns what changed so the result screen can say so.
export function record(d, r, { daily = true, device = 'local', now = Date.now(), tz = new Date().getTimezoneOffset() } = {}) {
  const c = d.dev[device] = d.dev[device] || blankCount(), ok = !r.crashed && r.s > 0;
  if (!daily) { if (ok) c.free++; return {}; }
  const prevPB = personalBest(d, r.level === 'assisted');
  if (ok) { c.landings++; c.sum += r.s; const t = tierOf(r.s).id; c.tiers[t] = (c.tiers[t] || 0) + 1; c.planes[r.plane] = (c.planes[r.plane] || 0) + 1; } else c.crashes++;
  const day = d.days[r.key] = d.days[r.key] || { plane: r.plane, apt: r.apt, tries: 0, best: {}, at: 0, tz: 0 };
  const firstToday = !dayBest(day), prevDay = day.best[r.level] ? day.best[r.level].s : null;
  day.tries++;
  if (ok) {
    if (!day.at) { day.at = now; day.tz = tz; }
    day.best[r.level] = better(day.best[r.level], { s: r.s, a: Math.round(r.a), b: Math.round(r.b), c: Math.round(r.c), vs: Math.round(r.vs), x: +r.x.toFixed(1), d: Math.round(r.d) });
  }
  return { firstToday: ok && firstToday, dayBest: ok && (prevDay === null || r.s > prevDay), prevDay, pb: ok && !!prevPB && r.s > prevPB.s, prevPB: prevPB ? prevPB.s : null, tries: day.tries };
}

// Streaks run on calendar days. A day counts once the aircraft is landed (any score). Two travel cases are forgiven: flying west
// can put "today" behind the last day played, and flying east can skip a date in less than two real days.
export function streaks(d, todayKey) {
  const days = Object.keys(d.days).filter(k => dayBest(d.days[k])).sort(), out = { current: 0, longest: 0, playedToday: false };
  if (!days.length) return out;
  const joined = (a, b) => { const gap = serial(b) - serial(a); if (gap === 1) return true; const A = d.days[a], B = d.days[b]; return gap === 2 && A.at > 0 && B.at > 0 && A.tz !== B.tz && B.at - A.at < 48 * 36e5; };
  let run = 1; out.longest = 1;
  for (let i = 1; i < days.length; i++) { run = joined(days[i - 1], days[i]) ? run + 1 : 1; out.longest = Math.max(out.longest, run); }
  const today = serial(todayKey), last = serial(days[days.length - 1]);
  out.playedToday = days.includes(todayKey);
  if (last >= today - 1 && last <= today + 1) out.current = run;
  return out;
}
export function summary(d, todayKey) {
  const c = blankCount();
  for (const id of Object.keys(d.dev)) { const s = d.dev[id]; for (const f of ['landings', 'crashes', 'free', 'sum']) c[f] += s[f]; for (const t of Object.keys(s.tiers)) c.tiers[t] = (c.tiers[t] || 0) + s.tiers[t]; for (const p of Object.keys(s.planes)) c.planes[p] = (c.planes[p] || 0) + s.planes[p]; }
  const history = Object.keys(d.days).sort().map(k => ({ key: k, no: dayNumber(k), day: d.days[k], best: dayBest(d.days[k]) })).filter(x => x.best);
  return { ...c, total: c.landings + c.free, average: c.landings ? c.sum / c.landings : 0, completed: history.length, history, streak: streaks(d, todayKey), pb: personalBest(d, false), pbAssisted: personalBest(d, true) };
}
export function merge(a, b) {
  const out = sanitize(a), o = sanitize(b);
  for (const k of Object.keys(o.days)) {
    const x = out.days[k], y = o.days[k]; if (!x) { out.days[k] = y; continue; }
    for (const l of LEVELS) { const m = better(x.best[l], y.best[l]); if (m) x.best[l] = m; }
    x.tries = Math.max(x.tries, y.tries); if (y.at && (!x.at || y.at < x.at)) { x.at = y.at; x.tz = y.tz; }
  }
  for (const id of Object.keys(o.dev)) if (!out.dev[id] || o.dev[id].landings + o.dev[id].free + o.dev[id].crashes > out.dev[id].landings + out.dev[id].free + out.dev[id].crashes) out.dev[id] = o.dev[id];
  return out;
}
export { keyOf };
