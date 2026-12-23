// Flight school: six short steps flown in the real simulation, in calm air.
import { D2R, FT, KT, FPM, clamp } from './core/math.js';
import * as sim from './core/sim.js';
import { G } from './game.js';
import * as game from './game.js';
import { makeEnv } from './core/challenge.js';
import { input } from './input.js';
import { NAMES } from './pad.js';
import { sfx } from './audio.js';
import { $, el } from './ui/dom.js';

export const lessonEnv = () => makeEnv({ airport: 'kestrel', plane: 'a320', time: 'morning', wx: 'scattered', windRelDeg: 0, windKt: 2, gustKt: 0, seed: 11 });
export const lessonOpts = { daily: false, approach: { turnDeg: 0, finalLen: 9000 } };
const how = o => o[input.device] || o.keyboard;
const side = 'M8 47Q8 41 18 40L78 39L92 24H99L95 41Q95 47 84 48H18Q9 50 8 47Z', back = 'M5 41L48 37Q50 30 56 30Q62 30 64 37L107 41L64 44Q62 50 56 50Q50 50 48 44ZM54 31V14H58V31Z';
const demo = (body, anim) => `<svg viewBox="0 0 112 84" aria-hidden="true"><path d="M0 62H112" stroke="#ffffff40" stroke-width="1.5" stroke-dasharray="5 5"/><g fill="#f7f6f2"><path d="${body}"/>${anim}</g></svg>`;
const rot = (v, d = 3) => `<animateTransform attributeName="transform" type="rotate" values="${v}" dur="${d}s" repeatCount="indefinite" calcMode="spline" keySplines=".4 0 .3 1;.4 0 .3 1;.4 0 .3 1;.4 0 .3 1"/>`;
const mark = (extra) => `<svg viewBox="0 0 112 84" aria-hidden="true"><path d="M46 30H66L84 80H28Z" fill="#39414b"/><path d="M56 36V76" stroke="#fff" stroke-width="2" stroke-dasharray="6 5"/><path d="M42 62h7v8h-8zM63 62h7l1 8h-8z" fill="#fff"/><g fill="none" stroke="#ffd872" stroke-width="2.6">${extra}</g></svg>`;
const ring = '<circle r="7"/><path d="M-20 0H-7M7 0H20M0-7V-13"/>';

let i = 0, prog = 0, memo = {}, box, phase = '';
const STEPS = [
  { h: 'Raise and lower the nose', p: () => how({ touch: 'Put your right thumb on the stick. Pull down to raise the nose, push up to lower it.', keyboard: 'Hold ↓ or S to raise the nose. ↑ or W lowers it.', gamepad: 'Pull the left stick back to raise the nose, forward to lower it.' }) + ' Try both.', art: demo(side, rot('0 52 44;-11 52 44;-11 52 44;7 52 44;0 52 44')),
    run(a, att, dt) { const d = (att.th - memo.th0) / D2R; if (d > 2.5) memo.up = 1; if (d < -1.5 && memo.up) memo.dn = 1; if (sim.ctl.sy > 0.2) memo.pull = (memo.pull || 0) + dt; return clamp(d / 2.5, 0, 1) * 0.5 * (memo.up ? 0 : 1) + (memo.up ? 0.5 : 0) + (memo.dn ? 0.5 : 0); } },
  { h: 'Bank left and right', p: () => how({ touch: 'Move the stick sideways.', keyboard: 'Hold ← or →, or A or D.', gamepad: 'Move the left stick sideways.' }) + ' Let go and the bank stays, so level the wings yourself. Bank both ways, then level off.', art: demo(back, rot('0 56 40;-18 56 40;-18 56 40;18 56 40;0 56 40')),
    run(a, att) { const b = att.phi / D2R; if (b > 8) memo.r = 1; if (b < -8) memo.l = 1; const n = (memo.r || 0) + (memo.l || 0); return n < 2 ? n * 0.35 : Math.abs(b) < 4 ? 1 : 0.75; } },
  { h: 'Use the thrust', p: () => how({ touch: 'Slide the tall lever on the left: up for more thrust, down for less.', keyboard: 'Hold Shift for more thrust, Z for less.', gamepad: `Hold ${NAMES[input.pad][0]} for more thrust, ${NAMES[input.pad][1]} for less.` }) + ' Get ' + (memo.want || 0) + ' kt on the clock.', art: demo(side, '').replace('</g></svg>', '</g><path d="M104 44h-18" stroke="#ffb574" stroke-width="4" stroke-linecap="round"><animate attributeName="d" values="M100 44h2;M100 44h10;M100 44h2" dur="2.4s" repeatCount="indefinite"/></path></svg>'),
    start(a) { memo.k0 = a.Vias * KT; memo.want = Math.round(memo.k0 + 8); }, run(a) { return clamp((a.Vias * KT - memo.k0) / (memo.want - memo.k0), 0, 1); }, end() { game.setAT(true); } },
  { h: 'Point the path marker at the runway', p: () => 'The yellow marker shows where you are really heading. Put it on the white blocks near the start of the runway and hold it there.', art: mark(`<g>${ring}<animateTransform attributeName="transform" type="translate" values="30 20;56 64;56 64;30 20" dur="4s" repeatCount="indefinite" calcMode="spline" keySplines=".4 0 .3 1;0 0 1 1;.4 0 .3 1"/></g>`),
    run(a, att, dt) { const gam = Math.atan2(-a.vel.y, Math.hypot(a.vel.x, a.vel.z)) / D2R, need = Math.atan2(a.pos.y - sim.mainH(), a.pos.z + sim.AIM) / D2R, trk = Math.atan2(a.vel.x, -a.vel.z) / D2R, br = Math.atan2(-a.pos.x, a.pos.z) / D2R; const ok = Math.abs(gam - need) < 0.9 && Math.abs(trk - br) < 2; memo.hold = Math.max(0, (memo.hold || 0) + (ok ? dt : -dt * 0.7)); return memo.hold / 3.5; } },
  { h: 'Centre the pink diamonds', p: () => 'They show the ideal path. If the side one is above the middle line, you are low. If the bottom one is to the right, fly right.', art: '<svg viewBox="0 0 112 84" aria-hidden="true"><g fill="#fff"><path d="M94 12h4v4h-4zM94 26h4v4h-4zM94 54h4v4h-4zM94 68h4v4h-4zM88 41h16v2H88zM14 72h4v4h-4zM28 72h4v4h-4zM56 72h4v4h-4zM70 72h4v4h-4zM43 66h2v16h-2z"/></g><g fill="#ff7ad9"><path d="M96 35l7 7-7 7-7-7z"><animateTransform attributeName="transform" type="translate" values="0 -22;0 0;0 0;0 -22" dur="4s" repeatCount="indefinite"/></path><path d="M44 67l7 7-7 7-7-7z"><animateTransform attributeName="transform" type="translate" values="24 0;0 0;0 0;24 0" dur="4s" repeatCount="indefinite"/></path></g></svg>',
    run(a, att, dt) { const I = sim.ils(), ok = I.ils && Math.abs(I.loc) < 0.75 && Math.abs(I.gs) < 0.75; memo.hold = Math.max(0, (memo.hold || 0) + (ok ? dt : -dt * 0.6)); return memo.hold / 4; } },
  { h: 'Flare and touch down', p: () => how({ touch: 'Keep the marker on the blocks. When the ring closes, slide the thrust lever to the bottom and pull gently back.', keyboard: 'Keep the marker on the blocks. When the ring closes, cut the thrust with Z and hold ↓ in short presses.', gamepad: 'Keep the marker on the blocks. When the ring closes, hold ' + NAMES[input.pad][1] + ' to cut the thrust and ease the stick back.' }), art: mark(`<g transform="translate(56 58)">${ring}<circle r="30" stroke="#fff" stroke-width="2"><animate attributeName="r" values="32;8;8;32" keyTimes="0;.6;.8;1" dur="3s" repeatCount="indefinite"/></circle></g>`),
    start(a) { if (a.pos.z > 4300 || a.pos.y * FT > 1200 || a.pos.z < 1500) hop(2300); }, run(a) { return clamp(1 - a.pos.y / 130, 0, 0.98); } },
];
function hop(len) { const lv = G.level; sim.buildPath({ turnDeg: 0, finalLen: len }); game.begin(lv); render(); }
function render() {
  const old = $('.teach'); if (old) old.remove(); const s = STEPS[i]; box = el(`<div class="teach glass" role="status">${s.art}<h2>${i + 1}. ${s.h}</h2><p>${s.p()}</p><div class="pg"><i></i></div></div>`); box.dataset.dev = input.device; $('#hud').appendChild(box);
}
function enter(n) { i = n; prog = 0; memo = {}; const a = sim.A, s = STEPS[i]; memo.th0 = sim.attitude(a.q).th; s.start && s.start(a); if (!memo.th0) memo.th0 = sim.attitude(sim.A.q).th; render(); phase = 'run'; }
export const tutorial = {
  tries: 0, done() {}, begin() { G.tutorial = tutorial; this.tries = 0; enter(0); },
  stop() { G.tutorial = null; const b = $('.teach'); if (b) b.remove(); phase = ''; },
  frame(dt) {
    if (G.tutorial !== tutorial || G.phase !== 'fly' || G.paused || G.end || !phase) return; const a = sim.A, s = STEPS[i], att = sim.attitude(a.q); if (box && box.dataset.dev !== input.device) render();
    if (phase === 'ok') { memo.w -= dt; if (memo.w <= 0) enter(i + 1); return; }
    if (i < 5 && (a.pos.y * FT < 420 || a.pos.z < 1700 || Math.abs(a.pos.x) > 1500 || a.pos.y > 900)) { const keep = i; hop(9000); memo = {}; i = keep; enter(keep); return; } // ran out of sky: back to the top of the approach
    prog = clamp(s.run(a, att, dt), 0, 1); box.querySelector('.pg i').style.transform = `scaleX(${prog})`;
    if (prog >= 1 && i < 5) { s.end && s.end(); sfx.gate(true); phase = 'ok'; memo.w = 1.1; box.querySelector('p').textContent = ['Good. Down stick, nose up.', 'That is all a turn is.', 'Good. The autothrust takes it from here.', 'That marker is your best friend.', 'On the ideal path. Now land it.'][i]; }
  },
  finished(a) { // the landing itself: a result card, then on to the real thing
    const td = a.td, ok = td && !a.crashed; this.tries++; const r = game.resultOf(td, a, a.crashed); G.paused = true; phase = ''; this.done(ok, r);
  },
  again() { G.tutorial = tutorial; hop(2300); enter(5); },
};
void FPM;
