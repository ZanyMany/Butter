// Airbus main panel and autopilot panel (A320 and A330 share this layout). Displays, number windows, gear lever and lights are live.
import THREE from '../three.js';
import { canvas, grain, rr, label, plateOn, knob, selector, vinyl, X0, PW, PH } from './deck737.js';

const P = '#566d80', D = '#445869', X = x => (x - X0) * 1000;
export const BUS = { w: 0.98, h: 0.086, screens: [-0.185, 0.09, 0.53], mirror: [0.97, 1.245], sd: [0.53, -0.236] };
const key = (g, x, y, w, h, t, on) => { g.fillStyle = '#0c0f13'; rr(g, x - 1.5, y - 1.5, w + 3, h + 3, 3); g.fill(); g.fillStyle = '#262c33'; rr(g, x, y, w, h, 2.5); g.fill(); g.fillStyle = '#ffffff12'; g.fillRect(x + 2, y + 2, w - 4, h * 0.35); label(g, t, x + w / 2, y + h / 2, Math.min(10, w / t.length * 1.5)); if (on) { g.fillStyle = on; g.fillRect(x + 5, y + h - 6, w - 10, 3); } };
function panel() {
  const [c, g] = canvas(2560, 620); g.fillStyle = D; g.fillRect(0, 0, 2560, 620);
  plateOn(g, 6, 8, X(-0.345) - 6, 604, P); plateOn(g, X(-0.335), 8, X(0.235) - X(-0.335), 420, P); plateOn(g, X(0.245), 8, X(0.385) - X(0.245), 420, P); plateOn(g, X(0.395), 8, X(0.665) - X(0.395), 604, P); plateOn(g, X(0.675), 8, X(0.815) - X(0.675), 420, P); plateOn(g, X(0.825), 8, X(1.395) - X(0.825), 420, P); plateOn(g, X(1.405), 8, 2554 - X(1.405), 604, P);
  plateOn(g, X(-0.335), 440, X(0.385) - X(-0.335), 172, P); plateOn(g, X(0.675), 440, X(1.395) - X(0.675), 172, P);
  // gear: indicator, autobrake, anti-skid, and the slot of the lever
  const gx = X(0.745); label(g, 'LDG GEAR', gx, 30, 11); label(g, 'AUTO BRK', gx, 118, 10); ['LO', 'MED', 'MAX'].forEach((t, i) => key(g, gx - 60 + i * 42, 128, 36, 30, t, i ? '' : '#5fe39a')); g.fillStyle = '#0a0c0e'; rr(g, gx - 14, 196, 28, 196, 10); g.fill(); label(g, 'UP', gx + 40, 212, 13); label(g, 'DOWN', gx + 42, 376, 13); label(g, 'A/SKID', gx - 44, 250, 9); selector(g, gx - 44, 280, 11, ['', ''], 1, '');
  // standby instruments column: buttons under the live display, clock and brake pressure
  const sx = X(0.315); for (let i = 0; i < 4; i++) key(g, sx - 56 + i * 29, 162, 24, 18, ['BUGS', 'LS', '+', '-'][i]); knob(g, sx + 44, 200, 9); g.fillStyle = '#0a0c0e'; g.beginPath(); g.arc(sx, 300, 58, 0, 7); g.fill(); g.strokeStyle = '#8c98a1'; g.lineWidth = 3; g.stroke(); g.fillStyle = '#e8f0b0'; g.font = '700 27px B612, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('14:06', sx, 290); g.font = '700 16px B612, Arial'; g.fillText('00:42', sx, 322); label(g, 'CHR', sx - 40, 382, 10); label(g, 'GMT', sx + 40, 382, 10);
  // lower strip: display brightness knobs, loudspeakers, pull-out tables, foot warmers
  for (const a of [-0.335, 0.675]) { ['PFD', 'PFD/ND XFR', 'ND', 'LOUD SPKR', 'CONSOLE', 'FLOOR'].forEach((t, i) => { const x = X(a) + 60 + i * 118; i === 1 ? key(g, x - 22, 478, 44, 34, 'XFR') : knob(g, x, 496, 17, i - 2); label(g, t, x, 532, 10); }); g.fillStyle = '#3a4c5b'; rr(g, X(a) + 40, 552, 640, 44, 6); g.fill(); g.fillStyle = '#00000055'; g.fillRect(X(a) + 300, 566, 120, 14); }
  for (const x of [X(-0.55), X(1.61)]) { g.fillStyle = '#121518'; g.beginPath(); g.arc(x, 150, 74, 0, 7); g.fill(); for (let i = -5; i <= 5; i++) { g.fillStyle = '#4d5b66'; const w = Math.sqrt(66 * 66 - (i * 12) ** 2); g.fillRect(x - w, 147 + i * 12, w * 2, 5); } g.fillStyle = '#20262c'; rr(g, x - 90, 280, 180, 90, 10); g.fill(); label(g, 'AIR', x, 326, 14); knob(g, x - 40, 450, 22); knob(g, x + 40, 450, 22); }
  grain(g, 2560, 620, 0.05, 60000); return c;
}
export const WIN = { spd: [700, 96], hdg: [866, 96], alt: [1110, 128], vs: [1290, 122], baroL: [116, 96], baroR: [1844, 96] };
function fcu() {
  const [c, g] = canvas(1960, 172), T = '#3d4c59'; g.fillStyle = '#222a32'; g.fillRect(0, 0, 1960, 172); plateOn(g, 8, 6, 560, 160, T); plateOn(g, 580, 6, 800, 160, T); plateOn(g, 1392, 6, 560, 160, T);
  const win = ([x, w], t) => { g.fillStyle = '#05080a'; rr(g, x - w / 2 - 4, 26, w + 8, 40, 4); g.fill(); g.strokeStyle = '#1a2026'; g.lineWidth = 3; g.stroke(); label(g, t, x, 16, 11); }; win(WIN.spd, 'SPD'); win(WIN.hdg, 'HDG'); win(WIN.alt, 'ALT'); win(WIN.vs, 'V/S'); win(WIN.baroL, 'QNH'); win(WIN.baroR, 'QNH');
  for (const [x] of [WIN.spd, WIN.hdg, WIN.alt, WIN.vs]) { knob(g, x, 114, 25, 0); label(g, 'PULL', x + 42, 150, 8); } key(g, 954, 84, 46, 30, 'LOC', ''); key(g, 954, 124, 46, 30, 'AP 1', ''); key(g, 1004, 124, 46, 30, 'AP 2', ''); key(g, 1182, 124, 44, 30, 'EXPED', ''); key(g, 1182, 84, 44, 30, 'APPR', '#5fe39a'); key(g, 1004, 84, 46, 30, 'A/THR', '');
  for (const [o, m] of [[0, 1], [1960, -1]]) { const at = x => o + m * x; knob(g, at(116), 118, 23, 0); key(g, at(206) - 22, 34, 44, 28, 'FD', '#5fe39a'); key(g, at(206) - 22, 78, 44, 28, 'LS', '#5fe39a'); ['CSTR', 'WPT', 'VOR', 'NDB', 'ARPT'].forEach((t, i) => key(g, at(284 + i * 54) - 23, 14, 46, 24, t)); selector(g, at(320), 118, 22, ['LS', 'VOR', 'NAV', 'ARC', 'PLAN'], 3, ''); selector(g, at(460), 118, 22, ['10', '20', '40', '80', '160'], 0, ''); }
  grain(g, 1960, 172, 0.04, 12000); return c;
}
export function buildBus(g, { mat, box, screen, L, tilt }) {
  const plane = (w, h, m, x, y, z, rx = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o; };
  const n = [0, Math.sin(-tilt), Math.cos(tilt)], at = (x, ly, lift) => [x, -0.57 + ly * Math.cos(tilt) + n[1] * (0.056 + lift), -1.165 + ly * Math.sin(tilt) + n[2] * (0.056 + lift)];
  plane(PW, PH, mat(panel(), 0.2), X0 + PW / 2, ...at(0, 0, 0).slice(1), tilt); const bez = L(0x14171a, 0.05), body = mat(vinyl('#20262c', 0.03, 64, 64), 0.05);
  for (const x of [...BUS.screens, ...BUS.mirror]) { box(g, 0.283, 0.283, 0.01, bez, ...at(x, 0.02, 0.0015), tilt); } box(g, 0.283, 0.283, 0.02, bez, ...at(BUS.sd[0], BUS.sd[1] - 0.025, 0.0), tilt);
  // autopilot panel, set into the glareshield with a display control panel at each end
  const mx = 0.53, my = -0.258, mz = -0.925, mr = -0.1; box(g, BUS.w + 0.02, BUS.h + 0.012, 0.05, body, mx, my, mz - 0.027, mr); plane(BUS.w, BUS.h, mat(fcu(), 0.22), mx, my, mz, mr); const digits = screen(g, BUS.w, BUS.h, mx, my, mz + 0.0012, mr, 1960, null, true); digits.k = 1; digits.W = 1960; digits.H = 172;
  const kn = L(0x2c343b, 0.12); for (const k of ['spd', 'hdg', 'alt', 'vs', 'baroL', 'baroR']) { const x = mx + (WIN[k][0] / 1960 - 0.5) * BUS.w, y = my + (0.5 - 114 / 172) * BUS.h, o = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0125, 0.022, 20), kn); o.position.set(x, y, mz + 0.012); o.rotation.x = Math.PI / 2 + mr; g.add(o); }
  const flat = c => new THREE.MeshBasicMaterial({ color: c }), fire = [], caution = []; for (const x of [-0.06, 1.12]) { box(g, 0.1, 0.05, 0.03, body, x, -0.26, -0.94, mr); const a = flat(0x35100c), b = flat(0x3a2a0a); fire.push(a); caution.push(b); plane(0.042, 0.034, a, x - 0.024, -0.26, -0.9242, mr); plane(0.042, 0.034, b, x + 0.024, -0.26, -0.9242, mr); }
  // glareshield
  const vin = mat(vinyl('#2a3037', 0.06), 0.04); vin.map.wrapS = vin.map.wrapT = THREE.RepeatWrapping; vin.map.repeat.set(5, 1); box(g, 2.6, 0.034, 0.36, vin, 0.53, -0.236, -1.12, 0.1); { const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 2.6, 18), vin); lip.rotation.z = Math.PI / 2; lip.position.set(0.53, -0.258, -0.955); g.add(lip); }
  // gear lever and its lights
  const gear = new THREE.Group(); g.add(gear); const cream = new THREE.MeshLambertMaterial({ color: 0xe2ded2 }); box(gear, 0.012, 0.014, 0.05, body, 0, 0, 0.02); const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 22), cream); wh.rotation.z = Math.PI / 2; wh.position.z = 0.05; gear.add(wh); gear.rotation.x = tilt;
  const isis = screen(g, 0.1, 0.1, ...at(0.315, 0.2, 0.003), tilt, 180, null), lg = screen(g, 0.12, 0.05, ...at(0.745, 0.25, 0.003), tilt, 240, null); let was = -1;
  return { digits, isis,
    update(a, warn, caut) {
      gear.position.set(...at(0.745, 0.09 - 0.14 * a.gearPos, 0)); for (const m of fire) m.color.setHex(warn ? 0xff3a28 : 0x4a1812); for (const m of caution) m.color.setHex(caut || warn ? 0xffb020 : 0x4a360e);
      const k = a.gearPos > 0.99 ? 2 : a.gearPos < 0.01 ? 0 : 1; if (k !== was) { was = k; const q = lg.g; q.setTransform(1, 0, 0, 1, 0, 0); q.fillStyle = '#0a0d10'; q.fillRect(0, 0, 240, 100); for (let i = 0; i < 3; i++) { const x = 40 + i * 80; q.strokeStyle = '#4a555e'; q.lineWidth = 2; q.strokeRect(x - 34, 6, 68, 88); q.strokeStyle = k === 2 ? '#5fe39a' : '#28313a'; q.lineWidth = 6; q.beginPath(); q.moveTo(x - 17, 54); q.lineTo(x + 17, 54); q.lineTo(x, 82); q.closePath(); q.stroke(); q.fillStyle = k === 1 ? '#ff4a3a' : '#28313a'; q.font = '700 17px B612, Arial'; q.textAlign = 'center'; q.fillText('UNLK', x, 32); } lg.tex.needsUpdate = true; }
    } };
}
