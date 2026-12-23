// Reads any controller into one shape. No page code, so it is tested in Node.
// Button numbers follow the browsers' standard layout: 0 bottom, 1 right, 2 left, 3 top, 4 5 bumpers, 6 7 triggers, 8 9 middle, 10 11 stick presses, 12 to 15 d-pad, 17 touchpad.
import { clamp } from './core/math.js';

export const isPS = id => /054c|dualsense|dualshock|playstation|sony/i.test(id) || (/wireless controller/i.test(id) && !/xbox/i.test(id));
export const NAMES = {
  ps: { 0: 'Cross', 1: 'Circle', 2: 'Square', 3: 'Triangle', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Create', 9: 'Options', 11: 'R3' },
  xbox: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'View', 9: 'Menu', 11: 'Right stick press' },
};
const HAT = [[12], [12, 15], [15], [15, 13], [13], [13, 14], [14], [14, 12]], RAW = [2, 0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17]; // the order a PlayStation pad reports by itself: square, cross, circle, triangle
// returns { kind: 'std' | 'rc', ps, axes: [left x, left y, right x, right y], b: values 0 to 1 }
export function read(p) {
  const ps = isPS(p.id || ''), v = b => b ? Math.max(b.value || 0, b.pressed ? 1 : 0) : 0, b = new Array(18).fill(0), ax = i => p.axes[i] || 0;
  // a trigger is analogue: a light squeeze already counts as pressed, so its value is used when there is one
  const trig = q => q ? q.value > 0 ? q.value : q.pressed ? 1 : 0 : 0;
  if (p.mapping === 'standard' || (ps && p.axes.length < 6) || (p.axes.length === 4 && p.buttons.length >= 16)) { // some browsers use the standard order without saying so
    for (let i = 0; i < 18; i++) b[i] = i === 6 || i === 7 ? trig(p.buttons[i]) : v(p.buttons[i]); return { kind: 'std', ps, axes: [0, 1, 2, 3].map(ax), b }; }
  if (ps && p.axes.length >= 6 && p.buttons.length >= 13) { // a browser that does not know the pad hands it over unsorted
    RAW.forEach((to, i) => { b[to] = v(p.buttons[i]); }); for (const [t, a, i] of [[6, 3, 6], [7, 4, 7]]) b[t] = p.buttons[i] && p.buttons[i].pressed ? clamp((ax(a) + 1) / 2, 0, 1) : 0; // a resting trigger reads 0 until it is first touched, so the button decides
    if (p.axes.length > 9 && ax(9) >= -1.01 && ax(9) <= 1.01 && ax(9) !== 0) for (const i of HAT[Math.round((ax(9) + 1) * 3.5) % 8]) b[i] = 1;
    return { kind: 'std', ps, axes: [ax(0), ax(1), ax(2), ax(5)], b };
  }
  for (let i = 0; i < 18; i++) b[i] = v(p.buttons[i]); return { kind: 'rc', ps, axes: [0, 1, 2, 3].map(ax), b };
}
// dead zone taken round the whole stick, so a pure pitch input does not pick up a little roll and diagonals stay smooth
export function dead(x, y, d = 0.1) { const m = Math.hypot(x, y); if (m < d) return [0, 0]; const k = Math.min(1, (m - d) / (0.97 - d)) / m; return [x * k, y * k]; }
// Which buttons are down and which were just pressed. A button that is held while the screen changes counts for nothing until it is let go.
export function edges() {
  const was = [], lock = [];
  return { block() { for (let i = 0; i < 18; i++) lock[i] = true; }, step(b) { const down = [], hit = []; for (let i = 0; i < 18; i++) { const on = b[i] > (i === 6 || i === 7 ? 0.05 : 0.5); if (!on) lock[i] = false; down[i] = lock[i] ? 0 : on ? b[i] : 0; hit[i] = !!down[i] && !was[i]; was[i] = !!down[i]; } return { down, hit }; } };
}
