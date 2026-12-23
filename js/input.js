// Keyboard, touch, mouse and gamepad. Everything ends up in sim.ctl or in a named action.
import { clamp } from './core/math.js';
import * as sim from './core/sim.js';
import { settings } from './state.js';
import { freeLook } from './world/stage.js';
import { stick, centre } from './stick.js';

const { ctl } = sim, keys = {};
export const input = { act() {}, flying: () => false, typing: () => false, device: matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard' };
const seen = d => { if (input.device !== d) { input.device = d; document.body.dataset.input = d; input.act('device', d); } };
const inv = () => settings.invert ? -1 : 1;
export function release() { for (const k in keys) keys[k] = false; centre(); ctl.sx = ctl.sy = ctl.ped = ctl.kx = ctl.ky = ctl.kp = ctl.kt = ctl.brake = 0; for (const f of drops) f(); freeLook.x = freeLook.y = 0; look = null; mouse.armed = false; }
const drops = [];

// ---- mouse steering: the aircraft follows the cursor. The middle of the screen is neutral, so parking the cursor there holds the angle.
// It wakes up once the cursor has been through the middle, because a flight starts with the cursor wherever the button was.
export const mouse = { armed: false, x: 0, y: 0, vx: 0, vy: 0, fine: matchMedia('(any-pointer:fine)').matches, on: () => mouse.fine && settings.mouse && input.device === 'keyboard', R: () => Math.min(innerWidth * 0.36, innerHeight * 0.4) };
const arrows = () => keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
function steer() { if (!mouse.armed || arrows() || held.stick !== null) return; const dz = v => Math.abs(v) < 0.05 ? 0 : (v - Math.sign(v) * 0.05) / 0.95; stick.keys = false; stick.x = clamp1(dz(mouse.vx) * settings.sens); stick.y = clamp1(-dz(mouse.vy) * settings.sens); }
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || !input.flying() || !settings.mouse || look) return; if (input.device === 'touch' && (e.movementX || e.movementY)) seen('keyboard'); if (!mouse.on()) return;
  const R = mouse.R(); mouse.x = e.clientX; mouse.y = e.clientY; const dx = (e.clientX - innerWidth / 2) / R, dy = (e.clientY - innerHeight / 2) / R; if (!mouse.armed && Math.hypot(dx, dy) < 0.22) { mouse.armed = true; for (const k in keys) keys[k] = false; ctl.kt = ctl.brake = stick.r = 0; }
  const busy = held.thrust !== null || held.rudder !== null || (e.target.closest && e.target.closest('.sysp,.thr,.rud,.htop')); mouse.vx = busy ? 0 : clamp(dx, -1, 1); mouse.vy = busy ? 0 : clamp(dy, -1, 1); steer(); // over a button or lever the stick rests, and the angle is held
});
document.addEventListener('mouseleave', () => { if (mouse.armed) { mouse.vx = mouse.vy = 0; steer(); } });
addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 2 && input.flying() && !look) look = { id: e.pointerId, x: e.clientX, y: e.clientY }; }); addEventListener('contextmenu', e => { if (input.flying()) e.preventDefault(); });

// ---- keyboard
const HOLD = /^(Arrow(Up|Down|Left|Right)|Key[WASDQEZB]|Shift(Left|Right)|Control(Left|Right)|Space)$/;
function readKeys() {
  const k = settings.sens, on = (...c) => c.some(x => keys[x]) ? 1 : 0, m = mouse.on() && mouse.armed; stick.keysR = true; // with the mouse steering, W S is thrust and A D is rudder
  if (!m || arrows()) {
    stick.keys = true; stick.x = (on('ArrowRight', m ? '' : 'KeyD') - on('ArrowLeft', m ? '' : 'KeyA')) * clamp(0.85 * k, 0, 1);
    stick.y = (on('ArrowDown', m ? '' : 'KeyS') - on('ArrowUp', m ? '' : 'KeyW')) * clamp(0.75 * k, 0, 1) * inv();
  } else steer();
  stick.r = (on('KeyE', m ? 'KeyD' : '') - on('KeyQ', m ? 'KeyA' : '')) * 0.9; ctl.kt = on('ShiftLeft', 'ShiftRight', m ? 'KeyW' : '') - on('ControlLeft', 'ControlRight', 'KeyZ', m ? 'KeyS' : ''); ctl.brake = on('Space', m ? 'KeyB' : '');
}
const ACT = { KeyR: 'retry', KeyT: 'at', KeyC: 'view', KeyM: 'mouse', KeyG: 'gear', KeyF: 'flapDown', KeyV: 'flapUp', KeyP: 'pause', Escape: 'pause' };
addEventListener('keydown', e => {
  if (e.code === 'Escape' || !input.flying()) { if (!e.repeat) input.act('menukey', e); return; }
  if (e.metaKey || e.altKey) return;
  if (HOLD.test(e.code)) { e.preventDefault(); if (!e.repeat) { seen('keyboard'); keys[e.code] = true; if (ctl.at && (/^(Shift|Control|KeyZ)/.test(e.code) || (mouse.on() && mouse.armed && /^Key[WS]$/.test(e.code)))) input.act('atOff'); readKeys(); } return; }
  if (e.ctrlKey) { e.preventDefault(); return; }
  if (!e.repeat && ACT[e.code]) { e.preventDefault(); seen('keyboard'); input.act(ACT[e.code]); }
});
addEventListener('keyup', e => { if (keys[e.code]) { keys[e.code] = false; if (/^Arrow/.test(e.code) && !arrows() && mouse.on() && mouse.armed) steer(); readKeys(); } });
addEventListener('blur', () => { if (input.flying()) release(); });
// Ctrl lowers the thrust and W pushes the nose down. Browsers never let a page block Ctrl+W, so at least ask before the tab closes.
addEventListener('beforeunload', e => { if (input.flying() && (keys.ControlLeft || keys.ControlRight)) { e.preventDefault(); e.returnValue = ''; } });

// ---- touch and mouse. Three separate controls: a stick that comes to the thumb, a thrust lever and a rudder bar. A finger only ever moves the one it picked up.
let look = null; const cap = (el, e) => { try { el.setPointerCapture(e.pointerId); } catch (er) {} }, clamp1 = v => clamp(v, -1, 1);
const held = { stick: null, thrust: null, rudder: null };
function grab(el, name, { down, move, up }) {
  const drop = () => { if (held[name] === null) return; held[name] = null; el.classList.remove('held'); up(); }; drops.push(drop);
  el.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse') seen('touch'); if (e.pointerType === 'mouse' && e.button === 2) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; cap(el, e); return; }
    if (held[name] !== null || e.button > 0 || (name === 'stick' && e.pointerType === 'mouse' && mouse.on())) return; e.preventDefault(); held[name] = e.pointerId; el.classList.add('held'); cap(el, e); down(e);
  });
  el.addEventListener('pointermove', e => { if (e.pointerId === held[name]) move(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, e => { if (e.pointerId === held[name]) drop(); });
  el.addEventListener('contextmenu', e => e.preventDefault());
}
export function bindStick(zone, base) {
  const knob = base.firstElementChild; let ox = 0, oy = 0, hx = 0, hy = 0;
  grab(zone, 'stick', {
    down(e) { const r = base.getBoundingClientRect(); base.classList.add('on'); const t = new DOMMatrix(getComputedStyle(base).transform); hx = r.left + r.width / 2 - t.e; hy = r.top + r.height / 2 - t.f; ox = e.clientX; oy = e.clientY; stick.keys = false; stick.x = stick.y = 0; base.style.transform = `translate(${ox - hx}px,${oy - hy}px)`; },
    move(e) { // past full travel the base follows the thumb, so turning back answers at once
      const R = 74 / settings.sens; let dx = e.clientX - ox, dy = e.clientY - oy; const ex = Math.abs(dx) - R, ey = Math.abs(dy) - R; if (ex > 0) { ox += Math.sign(dx) * ex; dx = Math.sign(dx) * R; } if (ey > 0) { oy += Math.sign(dy) * ey; dy = Math.sign(dy) * R; }
      base.style.transform = `translate(${ox - hx}px,${oy - hy}px)`; stick.keys = false; const dz = v => Math.abs(v) < 0.035 ? 0 : (v - Math.sign(v) * 0.035) / 0.965; stick.x = dz(dx / R); stick.y = dz(dy / R) * inv(); knob.style.transform = `translate(${dx * 50 / R}px,${dy * 50 / R}px)`;
    },
    up() { stick.x = stick.y = 0; base.classList.remove('on'); base.style.transform = knob.style.transform = ''; },
  });
}
export const LEVER = 40; // px: height of the thrust handle
export const leverPos = () => { const b = sim.P.reverse ? 0.16 : 0, l = ctl.lever; return l >= 0 ? b + l * (1 - b) : b * (1 + l / 0.35); };
export function bindThrust(el) {
  let y0 = 0, p0 = 0, moved = false, last = 0;
  const go = e => { const run = el.clientHeight - LEVER, b = sim.P.reverse ? 0.16 : 0, p = clamp(p0 - (e.clientY - y0) / run, 0, 1); let l = p >= b ? (p - b) / (1 - b) : -(1 - p / b) * 0.35; if (l < 0 && !(sim.A && sim.A.onGround)) l = 0; if (Math.abs(l) < 0.035) l = 0; for (const [d] of sim.P.detents) if (Math.abs(l - d) < 0.028) l = d; if (l !== last && (l === 0 || l === 1 || sim.P.detents.some(d => d[0] === l))) input.act('detent'); last = ctl.lever = l; };
  grab(el, 'thrust', {
    down(e) { const r = el.getBoundingClientRect(), run = r.height - LEVER, at = 1 - (e.clientY - r.top - LEVER / 2) / run; p0 = leverPos(); y0 = e.clientY; moved = false; last = ctl.lever; if (Math.abs(at - p0) * run > LEVER * 0.75) { p0 = clamp(at, 0, 1); moved = true; if (ctl.at) input.act('atOff'); go(e); } }, // touching the track brings the lever to the finger
    move(e) { if (!moved && Math.abs(e.clientY - y0) > 5) { moved = true; y0 = e.clientY; p0 = leverPos(); if (ctl.at) input.act('atOff'); } if (moved) go(e); }, up() {},
  });
}
export function bindRudder(el) {
  let x0 = 0, was = 0;
  grab(el, 'rudder', { down(e) { x0 = e.clientX - stick.r * (el.clientWidth / 2 - 30); stick.keysR = false; was = 0; }, move(e) { const v = clamp1((e.clientX - x0) / (el.clientWidth / 2 - 30)); stick.r = Math.abs(v) < 0.05 ? 0 : v; const s = Math.sign(stick.r); if (s !== was && !s) input.act('detent'); was = s; }, up() { stick.r = 0; } });
}
addEventListener('pointermove', e => { if (look && e.pointerId === look.id) { freeLook.x = clamp(-(e.clientX - look.x) / 260, -2.4, 2.4); freeLook.y = clamp((e.clientY - look.y) / 420, -0.5, 0.5); } });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (look && e.pointerId === look.id) { look = null; freeLook.x = freeLook.y = 0; } });
for (const ev of ['gesturestart', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });

// ---- gamepad. Standard pads: right stick flies, left stick is rudder, triggers move the thrust. Anything else (RC transmitters,
// joysticks with a throttle) keeps the original mode-2 layout with an absolute throttle axis.
const pad = { on: false, held: false, b: [], lt: null, mx: 0 };
export function pollPad() {
  let list = []; try { list = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) {}
  for (const p of list) {
    if (!p || p.axes.length < 4) continue; const dz = v => { const a = Math.abs(v); return a < 0.09 ? 0 : Math.sign(v) * (a - 0.09) / 0.91; }, val = i => p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0;
    if (!pad.on) { if (p.axes.slice(0, 4).some(v => Math.abs(v) > 0.4) && p.mapping === 'standard' || p.buttons.some(b => b.pressed)) { pad.on = true; seen('gamepad'); } else if (p.mapping !== 'standard' && p.axes.some(v => Math.abs(v) > 0.3)) pad.on = true; else continue; }
    const hit = i => { const d = val(i) > 0.5, h = d && !pad.b[i]; pad.b[i] = d; return h; }, std = p.mapping === 'standard';
    if (!input.flying()) { // menus: d-pad or stick moves the focus, A selects, B goes back
      const mx = Math.abs(p.axes[0]) > 0.6 ? Math.sign(p.axes[0]) : 0, my = Math.abs(p.axes[1]) > 0.6 ? Math.sign(p.axes[1]) : 0, m = my || mx, step = m && m !== pad.mx ? m : 0; pad.mx = m;
      const d = (hit(13) || hit(15) ? 1 : 0) - (hit(12) || hit(14) ? 1 : 0) || step; if (d) { seen('gamepad'); input.act('focus', d); } if (hit(0)) { seen('gamepad'); input.act('press'); } if (hit(1)) input.act('back'); if (hit(9)) input.act('back'); return;
    }
    const v = [2, 3, 0].map(i => dz(p.axes[i])), moving = v.some(Boolean); // the pad only takes the stick while it is being moved, or to let go of what it was holding
    if (moving || pad.held) { stick.keys = stick.keysR = false; if (held.stick === null) { stick.x = clamp1(v[0] * settings.sens); stick.y = clamp1(v[1] * settings.sens) * inv(); } if (held.rudder === null) stick.r = v[2]; pad.held = moving; }
    if ([0, 2, 3].some(i => Math.abs(p.axes[i]) > 0.4)) seen('gamepad');
    if (std) { const t = val(7) - val(6), kb = keys.ShiftLeft || keys.ShiftRight || keys.ControlLeft || keys.ControlRight || keys.KeyZ; if (!kb) ctl.kt = Math.abs(t) > 0.08 ? t : 0; if (Math.abs(t) > 0.08 && ctl.at) input.act('atOff'); ctl.brake = keys.Space || val(4) > 0.5 ? 1 : 0; }
    else { const t = (1 - p.axes[1]) / 2; if (pad.lt === null) pad.lt = t; if (Math.abs(t - pad.lt) > 0.02) { if (ctl.at) input.act('atOff'); ctl.lever = clamp(t, 0, 1); pad.lt = t; } }
    if (hit(0)) input.act('gear'); if (hit(1) || hit(13)) input.act('flapDown'); if (hit(2) || hit(12)) input.act('flapUp'); if (hit(3)) input.act('view'); if (std && hit(5)) input.act('at'); if (hit(8)) input.act('retry'); if (hit(9)) input.act('pause'); return;
  }
}
