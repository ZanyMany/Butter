// Control feel: what happens between the hand and sim.ctl. No page code, so it is tested in Node.
// A thumb on glass jumps; a yoke does not. Every device sets a target here and the stick travels to it with a little weight,
// with fine control near the centre and full authority at the edge.
import { clamp } from './core/math.js';

export const shape = v => v * (0.42 + 0.58 * Math.abs(v) ** 1.5);
export const stick = { x: 0, y: 0, r: 0, dx: 0, dy: 0, dr: 0, keys: false, keysR: false, busyX: false, busyY: false, busyR: false }; // x, y, r: target; dx, dy, dr: where the stick is
export function centre() { Object.assign(stick, { x: 0, y: 0, r: 0, dx: 0, dy: 0, dr: 0, busyX: false, busyY: false, busyR: false }); }
const slew = (v, t, up, back, dt) => { const k = Math.abs(t) > Math.abs(v) && t * v >= 0 ? up : back; return v + clamp(t - v, -k * dt, k * dt); };
const lag = (v, t, tau, dt) => { const n = v + (t - v) * (1 - Math.exp(-dt / tau)); return Math.abs(n - t) < 0.002 ? t : n; };

// Letting go only centres the stick: the aircraft keeps the attitude it was left in. Nothing here levels the wings.
// Controls that nobody is touching are left alone, so other writers of ctl (tests, a scripted pilot) are not disturbed.
export function step(dt, ctl) {
  const s = stick;
  if (s.keys) { s.dx = slew(s.dx, s.x, 2.6, 7, dt); s.dy = slew(s.dy, s.y, 2.2, 6, dt); } // a key is all or nothing, so it moves the stick at a hand's pace
  else { s.dx = lag(s.dx, s.x, 0.045, dt); s.dy = lag(s.dy, s.y, 0.055, dt); }
  s.dr = s.keysR ? slew(s.dr, s.r, 2.2, 5, dt) : lag(s.dr, s.r, s.r ? 0.05 : 0.11, dt);
  if (s.x || s.dx) { s.busyX = true; ctl.sx = shape(s.dx); } else if (s.busyX) { s.busyX = false; ctl.sx = 0; }
  if (s.y || s.dy) { s.busyY = true; ctl.sy = shape(s.dy); } else if (s.busyY) { s.busyY = false; ctl.sy = 0; }
  if (s.r || s.dr) { s.busyR = true; ctl.ped = shape(s.dr); } else if (s.busyR) { s.busyR = false; ctl.ped = 0; }
}
