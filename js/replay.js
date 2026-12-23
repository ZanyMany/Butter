// Flight recorder. Keeps the last part of a flight as compact samples and plays it back into the same shape the renderer and the
// sound engine read from the live simulation.
import THREE from './three.js';
import { lerp } from './core/math.js';

const F = ['da', 'de', 'dr', 'spl', 'rev', 'gearPos', 'flapPos', 'n1', 'steer', 'flex', 'Vias', 'jolt', 'shake', 'rpm', 'abrakeCmd', 'brakeIn'], N = 11 + F.length + 6, HZ = 30, KEEP = 60;
let samples = [], events = [], next = 0;
export function start() { samples = []; events = []; next = 0; }
export function capture(a, brake) {
  if (a.t < next) return; next = a.t + 1 / HZ; const s = new Float32Array(N); s[0] = a.t; s.set([a.pos.x, a.pos.y, a.pos.z, a.q.x, a.q.y, a.q.z, a.q.w, a.vel.x, a.vel.y, a.vel.z], 1);
  F.forEach((k, i) => { s[11 + i] = k === 'brakeIn' ? brake : a[k] || 0; }); for (let i = 0; i < 3; i++) { s[11 + F.length + i] = a.comp[i]; s[14 + F.length + i] = a.wheelV[i] || 0; }
  s.g = a.onGround; s.f = a.flap; s.p = a.surf[1]; samples.push(s); if (samples.length > HZ * KEEP) samples.shift();
}
export const mark = (t, name, args) => { events.push({ t, name, args }); if (events.length > 600) events.shift(); };
// A finished recording, trimmed around the touchdown (or the last seconds of a crash)
export function clip({ td = null, tdT = 0, before = 8, after = 6 } = {}) {
  if (samples.length < 4) return null; // even the shortest flight can be watched back
  const end = samples[samples.length - 1][0], ref = td ? tdT : end, t0 = ref - before, t1 = Math.min(end, ref + after), list = samples.filter(s => s[0] >= t0 - 0.05 && s[0] <= t1 + 0.05);
  if (list.length < 3) return null;
  return { list, td, ref, t0: list[0][0], t1: list[list.length - 1][0], events: events.filter(e => e.t >= t0 && e.t <= t1) };
}
export function makeState() { const v = () => new THREE.Vector3(); return { pos: v(), q: new THREE.Quaternion(), vel: v(), comp: [0, 0, 0], wheelV: [0, 0, 0], surf: [1, 1, 1], head: [0, 0, 0, 0], w: v(), alpha: 0, beta: 0, gear: 1, retard: false, splArmed: false }; }
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
export function sample(c, t, o) {
  const L = c.list; let i = Math.min(L.length - 2, Math.max(0, Math.floor((t - c.t0) * HZ))); while (i > 0 && L[i][0] > t) i--; while (i < L.length - 2 && L[i + 1][0] < t) i++;
  const a = L[i], b = L[i + 1], k = Math.max(0, Math.min(1, (t - a[0]) / Math.max(1e-4, b[0] - a[0]))), m = j => lerp(a[j], b[j], k);
  o.t = t; o.pos.set(m(1), m(2), m(3)); qa.set(a[4], a[5], a[6], a[7]); qb.set(b[4], b[5], b[6], b[7]); o.q.copy(qa).slerp(qb, k); o.vel.set(m(8), m(9), m(10)); F.forEach((f, j) => { o[f] = m(11 + j); });
  for (let j = 0; j < 3; j++) { o.comp[j] = m(11 + F.length + j); o.wheelV[j] = m(14 + F.length + j); } o.onGround = a.g; o.flap = a.f; o.surf[1] = a.p; return o;
}
