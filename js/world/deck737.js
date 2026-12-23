// 737NG flight deck. The main panel and the autopilot panel are flattened from a photograph of a real 737-800 (see img/README.md);
// the displays, number windows, gear lever and warning lights on top of them are live. The rest is painted to match.
import THREE from '../three.js';

export const TONE = { panel: '#56636b', panelDark: '#495459', shield: '#29292b', liner: '#75808a', wall: '#c4c2b6', knob: '#17181b', ink: '#efece3', bezel: '#1c1d20' };
const FONT = 'B612, Arial, sans-serif';
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
// fine speckle, soft stains and handling wear, so paint does not look like a flat fill
function grain(g, w, h, amt, n = w * h / 14) {
  for (let i = 0; i < n; i++) { g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${amt * rnd()})` : `rgba(0,0,0,${amt * 1.3 * rnd()})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.4, 1 + rnd() * 1.4); }
  for (let i = 0; i < w / 60; i++) { const x = rnd() * w, y = rnd() * h, r = 30 + rnd() * 120, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rnd() < 0.5 ? '#ffffff0b' : '#0000000f'); q.addColorStop(1, '#0000'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
}
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
const label = (g, t, x, y, px = 9, a = 'center') => { g.font = `700 ${px}px ${FONT}`; g.textAlign = a; g.textBaseline = 'middle'; g.fillStyle = TONE.ink; g.fillText(t, x, y); };
function screw(g, x, y, r = 3.4) { g.fillStyle = '#0006'; g.beginPath(); g.arc(x + 0.6, y + 1, r + 0.6, 0, 7); g.fill(); g.fillStyle = '#a19e96'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); const a = rnd() * 3; g.strokeStyle = '#3b3a37'; g.lineWidth = 1; g.beginPath(); g.moveTo(x - Math.cos(a) * r * 0.8, y - Math.sin(a) * r * 0.8); g.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8); g.stroke(); }
function plateOn(g, x, y, w, h, tone = TONE.panel, screws = true) { // a separate module set into the panel, with its shadow gap and lit top edge
  g.fillStyle = '#1b1b1a'; rr(g, x - 1.8, y - 1.8, w + 3.6, h + 3.6, 5); g.fill(); g.fillStyle = tone; rr(g, x, y, w, h, 4); g.fill(); const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#ffffff1c'); q.addColorStop(0.15, '#fff0'); q.addColorStop(1, '#0000002a'); g.fillStyle = q; rr(g, x, y, w, h, 4); g.fill(); g.strokeStyle = '#ffffff2e'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 4, y + 0.8); g.lineTo(x + w - 4, y + 0.8); g.stroke();
  if (screws) for (const [a, b] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + h - 7], [x + w - 7, y + h - 7]]) screw(g, a, b);
}
function knob(g, x, y, r, a = -0.6) { g.fillStyle = '#0007'; g.beginPath(); g.arc(x + 1.5, y + 3, r + 1.5, 0, 7); g.fill(); const q = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r); q.addColorStop(0, '#f6f3e8'); q.addColorStop(0.65, '#d3cfc2'); q.addColorStop(1, '#7d7a70'); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = '#1b1c1e'; g.lineWidth = Math.max(1.4, r * 0.15); g.beginPath(); g.moveTo(x + Math.sin(a) * r * 0.25, y - Math.cos(a) * r * 0.25); g.lineTo(x + Math.sin(a) * r * 0.92, y - Math.cos(a) * r * 0.92); g.stroke(); }
function selector(g, x, y, r, names, at, title) { names.forEach((n, i) => { const a = (i - (names.length - 1) / 2) * 0.62; g.strokeStyle = TONE.ink; g.lineWidth = 1; g.beginPath(); g.moveTo(x + Math.sin(a) * (r + 2), y - Math.cos(a) * (r + 2)); g.lineTo(x + Math.sin(a) * (r + 5), y - Math.cos(a) * (r + 5)); g.stroke(); label(g, n, x + Math.sin(a) * (r + 12), y - Math.cos(a) * (r + 10), 6); }); knob(g, x, y, r, (at - (names.length - 1) / 2) * 0.62); if (title) label(g, title, x, y + r + 8, 7); }
function gauge(g, x, y, r, title, marks, v) { g.fillStyle = '#111'; g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.fill(); g.strokeStyle = '#8d8a83'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, r + 4.4, 3.3, 5.9); g.stroke(); g.fillStyle = '#060708'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); marks.forEach((m, i) => { const a = -2.3 + i / (marks.length - 1) * 4.6; g.strokeStyle = TONE.ink; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x + Math.sin(a) * r * 0.94, y - Math.cos(a) * r * 0.94); g.lineTo(x + Math.sin(a) * r * 0.78, y - Math.cos(a) * r * 0.78); g.stroke(); label(g, m, x + Math.sin(a) * r * 0.58, y - Math.cos(a) * r * 0.58, r * 0.24); }); label(g, title, x, y + r * 0.62, r * 0.19); const a = -2.3 + v * 4.6; g.strokeStyle = '#fff'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(a) * r * 0.8, y - Math.cos(a) * r * 0.8); g.stroke(); g.fillStyle = '#3c3d40'; g.beginPath(); g.arc(x, y, r * 0.12, 0, 7); g.fill(); }
const lamp = (g, x, y, w, h, t, c = '#3c3427') => { g.fillStyle = '#0b0b0b'; g.fillRect(x - 1.5, y - 1.5, w + 3, h + 3); g.fillStyle = c; g.fillRect(x, y, w, h); g.fillStyle = '#ffffff14'; g.fillRect(x, y, w, h * 0.35); g.font = `700 6px ${FONT}`; g.textAlign = 'center'; g.fillStyle = '#b9a982'; t.split('|').forEach((s, i, l) => g.fillText(s, x + w / 2, y + h / 2 + (i - (l.length - 1) / 2) * 7 + 0.5)); };

export const X0 = -0.75, PW = 2.56, PH = 0.62, SCREENS = [-0.198, 0.095, 0.53, 0.897, 1.189], SCREEN_K = 0.264 / 0.29, SCREEN_Y = 0.02;
const X = x => (x - X0) * 1000;
function backPanel() { // what surrounds the photograph: the sides, and the lower panel with its knobs and vents
  const [c, g] = canvas(2560, 620); g.fillStyle = TONE.panelDark; g.fillRect(0, 0, 2560, 620); plateOn(g, 6, 8, X(-0.522) - 6, 424); plateOn(g, X(1.506), 8, 2554 - X(1.506), 424);
  plateOn(g, 8, 444, 990, 168); plateOn(g, 1034, 444, 500, 168); plateOn(g, 1570, 444, 982, 168);
  for (const [x, t] of [[0.33, 'MAIN PANEL'], [0.4, 'BACKGND'], [0.47, 'AFDS'], [0.6, 'UPPER DU'], [0.67, 'LOWER DU'], [0.74, 'GND PROX']]) selector(g, X(x), 486, 12, ['', '', ''], 1, t); for (const [x, t] of [[-0.25, 'MAIN PANEL'], [-0.14, 'UPPER DU'], [0.04, 'BACKGROUND'], [0.15, 'AFDS FLOOD'], [0.95, 'LOWER DU'], [1.2, 'FLOOD']]) selector(g, X(x), 490, 14, ['', '', ''], 2, t);
  for (const x of [-0.5, 1.5]) { g.fillStyle = '#141416'; g.beginPath(); g.arc(X(x), 528, 40, 0, 7); g.fill(); g.strokeStyle = '#4b4b4b'; g.lineWidth = 3; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(X(x) - 34, 528 + i * 12); g.lineTo(X(x) + 34, 528 + i * 12); g.stroke(); } }
  grain(g, 2560, 620, 0.07); return c;
}
// autopilot panel, 0.8 m wide with a display control panel at each end. Windows: centre x, width, centre y in photo pixels of 1600 x 156
export const MCP = { w: 0.8, h: 0.078, win: { crs: [366, 67, 27], spd: [531, 116, 27], hdg: [698, 64, 27], alt: [865, 116, 27], vs: [1004, 117, 27], crs2: [1232, 68, 29] } };
// surfaces that repeat
function vinyl(base, amt, w = 512, h = 256) { const [c, g] = canvas(w, h); g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < w * h / 26; i++) { const x = rnd() * w, y = rnd() * h, r = 1 + rnd() * 2.2; g.strokeStyle = rnd() < 0.5 ? `rgba(255,255,255,${amt * rnd()})` : `rgba(0,0,0,${amt * 1.6 * rnd()})`; g.lineWidth = 0.9; g.beginPath(); g.arc(x, y, r, rnd() * 6, rnd() * 6 + 2); g.stroke(); } grain(g, w, h, amt * 0.6); return c; }
function overhead() { const [c, g] = canvas(1200, 320); g.fillStyle = TONE.panelDark; g.fillRect(0, 0, 1200, 320); const T = ['FUEL', 'HYD PUMPS', 'ANTI-ICE', 'PROBE HEAT', 'WINDOW HEAT', 'AIR COND', 'BLEED AIR', 'PRESS']; for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { const x = 8 + i * 148.5, y = 8 + j * 154; plateOn(g, x, y, 143, 148); label(g, T[(i + j * 3) % 8], x + 71, y + 15, 9); for (let k = 0; k < 3; k++) { lamp(g, x + 14 + k * 41, y + 28, 32, 15, ''); g.fillStyle = '#111'; g.beginPath(); g.arc(x + 30 + k * 41, y + 78, 9, 0, 7); g.fill(); g.fillStyle = '#d4d0c5'; rr(g, x + 26.500 + k * 41, y + 62, 7, 18, 3); g.fill(); label(g, 'OFF', x + 30 + k * 41, y + 97, 7); } knob(g, x + 40, y + 124, 10); knob(g, x + 104, y + 124, 10); } grain(g, 1200, 320, 0.08); return c; }

// Builds the 737 parts into `g`. `mat` makes a daylight-aware material from a canvas.
export function build737(g, { mat, photo, box, rod, screen, tilt }) {
  const plane = (w, h, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  const k = 0.056, n = [0, Math.sin(-tilt), Math.cos(tilt)], at = (x, ly, lift) => [x, -0.57 + ly * Math.cos(tilt) + n[1] * (k + lift), -1.165 + ly * Math.sin(tilt) + n[2] * (k + lift)];
  plane(PW, PH, mat(backPanel(), 0.2), X0 + PW / 2, ...at(0, 0, 0).slice(1), tilt); plane(2.0362, 0.415, photo('737-panel.jpg', 0.2), 0.4924, ...at(0, 0.0827, 0.0015).slice(1), tilt);
  const mx = 0.53, my = -0.262, mz = -0.925, mr = -0.1, metal = mat(vinyl('#1b1c1f', 0.03, 64, 64), 0.05); box(g, MCP.w + 0.02, MCP.h + 0.012, 0.05, metal, mx, my, mz - 0.027, mr); plane(MCP.w, MCP.h, photo('737-mcp.jpg', 0.25), mx, my, mz, mr);
  const digits = screen(g, MCP.w, MCP.h, mx, my, mz + 0.0012, mr, 1600, null, true); digits.k = 1; digits.W = 1600; digits.H = 156;
  // warning lights at each end of the glareshield
  const flat = c => new THREE.MeshBasicMaterial({ color: c }), fire = [], caution = []; for (const [x, s] of [[-0.0, 1], [1.06, -1]]) { box(g, 0.1, 0.045, 0.03, metal, x, -0.262, -0.94, mr); const a = flat(0x35100c), b = flat(0x3a2a0a); fire.push(a); caution.push(b); plane(0.038, 0.03, a, x - 0.022 * s, -0.262, -0.9242, mr); plane(0.038, 0.03, b, x + 0.022 * s, -0.262, -0.9242, mr); }
  // gear lever with its wheel-shaped knob, and the three greens
  const gear = new THREE.Group(); g.add(gear); const cream = new THREE.MeshLambertMaterial({ color: 0xe2ded2 }); box(gear, 0.012, 0.014, 0.05, metal, 0, 0, 0.02); const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.018, 20), cream); wh.rotation.z = Math.PI / 2; wh.position.z = 0.05; gear.add(wh); gear.rotation.x = tilt; const down = plane(0.062, 0.075, flat(0x15191a), ...at(0.717, 0.219, 0.003), tilt); // covers the lit gear lights in the photograph while the gear is not locked down

  const isfd = screen(g, 0.066, 0.083, ...at(0.2997, 0.076, 0.003), tilt, 160, null);
  // soft dark glareshield with a rolled edge, and the lining round the windows
  const vin = mat(vinyl(TONE.shield, 0.07), 0.04); vin.map.wrapS = vin.map.wrapT = THREE.RepeatWrapping; vin.map.repeat.set(5, 1); box(g, 2.56, 0.034, 0.36, vin, 0.53, -0.24, -1.12, 0.1); { const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 2.56, 18), vin); lip.rotation.z = Math.PI / 2; lip.position.set(0.53, -0.262, -0.955); g.add(lip); }
  const lin = mat(vinyl(TONE.liner, 0.05), 0.12); lin.map.wrapS = lin.map.wrapT = THREE.RepeatWrapping;
  plane(1.2, 0.32, mat(overhead(), 0.2), 0.53, 0.44, -0.72, 1.05);
  const wall = mat(vinyl(TONE.wall, 0.035), 0.14), paint = (w, h, d, m, x, y, z, rx = 0, ry = 0, rz = 0) => box(g, w, h, d, m, x, y, z, rx, ry, rz);
  paint(0.03, 0.8, 1.7, wall, -0.79, -0.67, -0.45); paint(0.03, 0.8, 1.7, wall, 1.85, -0.67, -0.45); // pale side walls under a slate sill
  paint(0.13, 0.05, 1.3, lin, -0.77, -0.245, -0.35); paint(0.13, 0.05, 1.3, lin, 1.83, -0.245, -0.35);
  { const s = new THREE.Shape(); [[-0.034, -0.4], [0.034, -0.4], [0.024, 0.4], [-0.024, 0.4]].forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p)); const o = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }), lin); o.position.set(0.53, 0.14, -1.08); g.add(o); }
  for (const s of [-1, 1]) { paint(0.085, 0.98, 0.07, lin, 0.53 + s * 1.17, 0.1, -0.9, 0.1, 0, s * 0.3); paint(0.02, 0.98, 0.02, metal, 0.53 + s * 1.122, 0.1, -0.93, 0.1, 0, s * 0.3); } paint(2.6, 0.09, 0.3, lin, 0.5, 0.525, -0.98, 0.35);
  return { digits, isfd, vin, lin,
    update(a, warn, caut) { gear.position.set(...at(0.727, 0.125 - 0.12 * a.gearPos, 0)); down.visible = a.gearPos < 0.99; down.material.color.setHex(a.gearPos < 0.01 ? 0x15191a : 0x5a1510); for (const m of fire) m.color.setHex(warn ? 0xff3a28 : 0x4a1812); for (const m of caution) m.color.setHex(caut || warn ? 0xffb020 : 0x4a360e); } };
}
