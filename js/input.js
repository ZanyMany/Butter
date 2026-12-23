// Keyboard, touch, mouse and gamepad. Everything ends up in sim.ctl or in a named action.
import { clamp } from './core/math.js';
import * as sim from './core/sim.js';
import { settings } from './state.js';
import { freeLook, view } from './world/stage.js';
import { stick, centre } from './stick.js';
import { read, dead, edges, NAMES } from './pad.js';

const { ctl } = sim, keys = {};
export const input = { act() {}, flying: () => false, typing: () => false, pad: 'ps', device: matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard' };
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
// touch: in the cockpit, a finger on the free part of the left side looks around
addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' && input.flying() && view.cockpit && !look && e.clientX < innerWidth * 0.5 && !(e.target.closest && e.target.closest('button,.thr,.rud,.zone,.sysp,.htop'))) { seen('touch'); look = { id: e.pointerId, x: e.clientX, y: e.clientY, k: 1.5 }; } });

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
addEventListener('pointermove', e => { if (look && e.pointerId === look.id) { const k = look.k || 1; freeLook.x = clamp(-(e.clientX - look.x) * k / 260, -2.4, 2.4); freeLook.y = clamp((e.clientY - look.y) * k / 420, -0.5, 0.5); } });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (look && e.pointerId === look.id) { look = null; freeLook.x = freeLook.y = 0; } });
for (const ev of ['gesturestart', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });

// ---- gamepad, laid out like Flight Simulator: left stick flies, right stick looks around, triggers are the rudder, the bottom and right
// buttons move the thrust. RC transmitters and joysticks with a throttle keep a mode-2 layout with an absolute throttle axis.
const pad = { i: null, fly: null, at: 0, t: 0, held: false, rud: false, kt: false, brk: false, look: false, lt: null, rep: 0, dir: 0, e: edges() };
const lively = r => r.b.some(v => v > 0.5) || r.axes.some(v => Math.abs(v) > 0.45);
export function padLost(i) { if (pad.i !== i) return false; pad.i = null; Object.assign(pad, { held: false, rud: false, kt: false, brk: false, look: false, lt: null }); pad.e = edges(); const f = input.flying() && input.device === 'gamepad'; if (f) release(); return f; }
// what the browser can see right now, in words, for the settings screen
export function padStatus() {
  if (!navigator.getGamepads) return 'This browser cannot use controllers.'; let l = []; try { l = [...navigator.getGamepads()].filter(p => p && p.connected !== false); } catch (e) { return 'This browser is blocking controllers on this page.'; }
  if (!l.length) return 'No controller found yet. Press any button on it.'; const p = l.find(q => q.index === pad.i) || l[0], r = read(p), n = NAMES[r.ps ? 'ps' : 'xbox'], dpad = { 12: 'D-pad up', 13: 'D-pad down', 14: 'D-pad left', 15: 'D-pad right', 10: 'L3', 17: 'Touchpad' };
  const on = r.b.map((v, i) => v > 0.3 ? n[i] || dpad[i] || 'Button ' + i : '').filter(Boolean); if (Math.hypot(r.axes[0], r.axes[1]) > 0.3) on.push('Left stick'); if (Math.hypot(r.axes[2], r.axes[3]) > 0.3) on.push('Right stick');
  return (r.ps ? 'PlayStation controller' : 'Controller') + ' connected. ' + (on.length ? on.join(', ') : 'Press something to test it.');
}
export function pollPad() {
  let list = []; try { list = navigator.getGamepads ? [...navigator.getGamepads()] : []; } catch (e) {} list = list.filter(p => p && p.connected !== false && p.axes.length >= 4);
  let p = list.find(q => q.index === pad.i); // the pad in use, unless it is resting and another one is picked up
  if (!p || !lively(read(p))) { const q = list.find(q => q !== p && (read(q).kind === 'rc' ? q.buttons.some(b => b.pressed) || q.axes.some(v => Math.abs(v) > 0.3 && Math.abs(v) < 0.95) : lively(read(q)))); if (q) { p = q; pad.i = q.index; pad.lt = null; } } if (!p) return;
  const r = read(p), flying = input.flying(), now = performance.now(), dt = clamp((now - pad.t) / 1000, 0, 0.1); pad.t = now; input.pad = r.ps ? 'ps' : 'xbox';
  const woke = pad.fly === null; if (flying !== pad.fly) { pad.fly = flying; pad.at = now; pad.dir = 0; pad.e.block(); } const { down, hit } = pad.e.step(r.b); if (lively(r)) seen('gamepad');
  if (!flying && woke && lively(r)) input.act('focus', 0); // browsers hide a controller until a button is pressed: that press shows where the focus is
  if (!flying && (hit[0] || hit[1])) input.act('skip');
  if (!flying) { // menus: d-pad or left stick moves the focus, bottom button selects, right button goes back
    if (now - pad.at < 450) return; const x = (down[15] ? 1 : 0) - (down[14] ? 1 : 0) || (Math.abs(r.axes[0]) > 0.6 && !(document.activeElement && document.activeElement.type === 'range') ? Math.sign(r.axes[0]) : 0), y = (down[13] ? 1 : 0) - (down[12] ? 1 : 0) || (Math.abs(r.axes[1]) > 0.6 ? Math.sign(r.axes[1]) : 0), d = y ? y * 2 : x;
    if (d && (d !== pad.dir || now > pad.rep)) { pad.rep = now + (d !== pad.dir ? 380 : 110); input.act(y ? 'focus' : 'side', y || x); } pad.dir = d; if (hit[0]) input.act('press'); if (hit[1] || hit[9]) input.act('back'); return;
  }
  const std = r.kind === 'std', [sx, sy] = std ? dead(r.axes[0], r.axes[1]) : dead(r.axes[2], r.axes[3]), rud = std ? down[7] - down[6] : dead(r.axes[0], 0)[0], moving = !!(sx || sy);
  // the pad only takes a control while it is being moved, or to let go of what it was holding
  if (moving || pad.held) { if (held.stick === null) { stick.keys = false; stick.x = clamp1(sx * settings.sens); stick.y = clamp1(sy * settings.sens) * inv(); } pad.held = moving; }
  if (rud || pad.rud) { if (held.rudder === null) { stick.keysR = false; stick.r = clamp1(rud); } pad.rud = !!rud; }
  if (!std) { // mode 2: absolute throttle on the left stick, and the buttons it always had
    const t = (1 - r.axes[1]) / 2; if (pad.lt === null) pad.lt = t; if (Math.abs(t - pad.lt) > 0.02) { if (ctl.at) input.act('atOff'); ctl.lever = clamp(t, 0, 1); pad.lt = t; }
    if (hit[0]) input.act('gear'); if (hit[1] || hit[13]) input.act('flapDown'); if (hit[2] || hit[12]) input.act('flapUp'); if (hit[3]) input.act('view'); if (hit[8]) input.act('retry'); if (hit[9]) input.act('pause'); return;
  }
  const t = (down[0] ? 1 : 0) - (down[1] ? 1 : 0); if (t || pad.kt) { if (t && ctl.at) input.act('atOff'); ctl.kt = t; pad.kt = !!t; }
  if (down[2] || pad.brk) { ctl.brake = down[2] ? 1 : 0; pad.brk = !!down[2]; }
  const [lx, ly] = dead(r.axes[2], r.axes[3], 0.12); if ((lx || ly || pad.look) && !look) { const g = (v, to) => { const n = v + (to - v) * (1 - Math.exp(-dt / 0.1)); return Math.abs(n - to) < 0.002 ? to : n; }; freeLook.x = g(freeLook.x, -lx * Math.abs(lx) ** 0.4 * 2.2); freeLook.y = g(freeLook.y, -ly * Math.abs(ly) ** 0.4 * 0.5); pad.look = !!(lx || ly || freeLook.x || freeLook.y); } // springs back to straight ahead
  if (hit[3]) input.act('gear'); if (hit[4]) input.act('flapUp'); if (hit[5]) input.act('flapDown'); if (hit[12] || hit[11] || hit[17]) input.act('view'); if (hit[14] || hit[15]) input.act('at'); if (hit[8]) input.act('retry'); if (hit[9]) input.act('pause');
}
