// Keyboard, touch, mouse and gamepad. Everything ends up in sim.ctl or in a named action.
import { clamp } from './core/math.js';
import * as sim from './core/sim.js';
import { settings } from './state.js';
import { freeLook } from './world/stage.js';

const { ctl } = sim, keys = {};
export const input = { act() {}, flying: () => false, typing: () => false, device: matchMedia('(pointer:coarse)').matches ? 'touch' : 'keyboard' };
const seen = d => { if (input.device !== d) { input.device = d; document.body.dataset.input = d; input.act('device', d); } };
const expo = v => Math.sign(v) * Math.abs(v) ** 1.25, inv = () => settings.invert ? -1 : 1;
export function release() { for (const k in keys) keys[k] = false; ctl.sx = ctl.sy = ctl.ped = ctl.kx = ctl.ky = ctl.kp = ctl.kt = ctl.brake = 0; stk = thr = null; for (const r of Object.values(rings)) r.classList.remove('on'); freeLook.x = freeLook.y = 0; look = null; }

// ---- keyboard
const HOLD = /^(Arrow(Up|Down|Left|Right)|Key[WASDQEZ]|Shift(Left|Right)|Control(Left|Right)|Space)$/;
function readKeys() {
  const k = settings.sens, on = (...c) => c.some(x => keys[x]) ? 1 : 0;
  ctl.kx = (on('ArrowRight', 'KeyD') - on('ArrowLeft', 'KeyA')) * clamp(0.6 * k, 0, 1);
  ctl.ky = (on('ArrowDown', 'KeyS') - on('ArrowUp', 'KeyW')) * clamp(0.55 * k, 0, 1) * inv();
  ctl.kp = (on('KeyE') - on('KeyQ')) * 0.7; ctl.kt = on('ShiftLeft', 'ShiftRight') - on('ControlLeft', 'ControlRight', 'KeyZ'); ctl.brake = on('Space');
}
const ACT = { KeyR: 'retry', KeyT: 'at', KeyC: 'view', KeyG: 'gear', KeyF: 'flapDown', KeyV: 'flapUp', KeyP: 'pause', Escape: 'pause' };
addEventListener('keydown', e => {
  if (e.code === 'Escape' || !input.flying()) { if (!e.repeat) input.act('menukey', e); return; }
  if (e.metaKey || e.altKey) return;
  if (HOLD.test(e.code)) { e.preventDefault(); if (!e.repeat) { seen('keyboard'); keys[e.code] = true; if (ctl.at && /^(Shift|Control|KeyZ)/.test(e.code)) input.act('atOff'); readKeys(); } return; }
  if (e.ctrlKey) { e.preventDefault(); return; }
  if (!e.repeat && ACT[e.code]) { e.preventDefault(); seen('keyboard'); input.act(ACT[e.code]); }
});
addEventListener('keyup', e => { if (keys[e.code]) { keys[e.code] = false; readKeys(); } });
addEventListener('blur', () => { if (input.flying()) release(); });
// Ctrl lowers the thrust and W pushes the nose down. Browsers never let a page block Ctrl+W, so at least ask before the tab closes.
addEventListener('beforeunload', e => { if (input.flying() && (keys.ControlLeft || keys.ControlRight)) { e.preventDefault(); e.returnValue = ''; } });

// ---- touch and mouse: right half is the stick, left half is thrust (up and down) and rudder (left and right)
let stk = null, thr = null, look = null; const rings = {};
const place = (el, x, y) => { el.style.transform = `translate(${x}px,${y}px)`; el.classList.add('on'); el.firstElementChild.style.transform = ''; };
export function bindZones(lz, rz, lr, rr) {
  rings.l = lr; rings.r = rr; const cap = e => { try { e.target.setPointerCapture(e.pointerId); } catch (er) {} };
  const lookStart = e => { if (e.pointerType === 'mouse' && e.button === 2) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; cap(e); return true; } return e.pointerType === 'mouse' && e.button !== 0; };
  rz.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') seen('touch'); if (lookStart(e) || stk) return; stk = { id: e.pointerId, x: e.clientX, y: e.clientY }; place(rr, e.clientX, e.clientY); cap(e); });
  lz.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') seen('touch'); if (lookStart(e) || thr) return; thr = { id: e.pointerId, x: e.clientX, y: e.clientY, l: ctl.lever, moved: false }; place(lr, e.clientX, e.clientY); cap(e); });
  for (const z of [lz, rz]) z.addEventListener('contextmenu', e => e.preventDefault());
}
addEventListener('pointermove', e => {
  if (stk && e.pointerId === stk.id) {
    const R = 46 / settings.sens, dx = clamp((e.clientX - stk.x) / R, -1, 1), dy = clamp((e.clientY - stk.y) / R, -1, 1); ctl.sx = expo(dx); ctl.sy = expo(dy) * inv(); rings.r.firstElementChild.style.transform = `translate(${dx * 38}px,${dy * 38}px)`;
  } else if (thr && e.pointerId === thr.id) {
    const dy = e.clientY - thr.y, dx = e.clientX - thr.x, A = sim.A;
    if (!thr.moved && Math.abs(dy) > 10) { thr.moved = true; if (ctl.at) input.act('atOff'); thr.l = ctl.lever; thr.y = e.clientY; } // a rudder-only drag leaves the autothrust alone
    if (thr.moved) { ctl.lever = clamp(thr.l - (e.clientY - thr.y) / 150, A && A.onGround && sim.P.reverse ? -0.35 : 0, 1); for (const [d] of sim.P.detents) if (Math.abs(ctl.lever - d) < 0.025) ctl.lever = d; }
    const p = Math.abs(dx) < 8 ? 0 : clamp((dx - Math.sign(dx) * 8) / 55, -1, 1); ctl.ped = expo(p); rings.l.firstElementChild.style.transform = `translate(${clamp(dx, -40, 40)}px,${clamp(dy, -40, 40)}px)`;
  } else if (look && e.pointerId === look.id) { freeLook.x = clamp(-(e.clientX - look.x) / 260, -2.4, 2.4); freeLook.y = clamp((e.clientY - look.y) / 420, -0.5, 0.5); }
});
const up = e => {
  if (stk && e.pointerId === stk.id) { stk = null; ctl.sx = ctl.sy = 0; rings.r.classList.remove('on'); }
  if (thr && e.pointerId === thr.id) { thr = null; ctl.ped = 0; rings.l.classList.remove('on'); }
  if (look && e.pointerId === look.id) { look = null; freeLook.x = freeLook.y = 0; }
};
addEventListener('pointerup', up); addEventListener('pointercancel', up);
for (const ev of ['gesturestart', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });

// ---- gamepad. Standard pads: right stick flies, left stick is rudder, triggers move the thrust. Anything else (RC transmitters,
// joysticks with a throttle) keeps the original mode-2 layout with an absolute throttle axis.
const pad = { on: false, b: [], lt: null, mx: 0 };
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
    if (!stk) { ctl.sx = clamp(expo(dz(p.axes[2])) * settings.sens, -1, 1); ctl.sy = clamp(expo(dz(p.axes[3])) * settings.sens, -1, 1) * inv(); } if (!thr) ctl.ped = expo(dz(p.axes[0]));
    if ([0, 2, 3].some(i => Math.abs(p.axes[i]) > 0.4)) seen('gamepad');
    if (std) { const t = val(7) - val(6), kb = keys.ShiftLeft || keys.ShiftRight || keys.ControlLeft || keys.ControlRight || keys.KeyZ; if (!kb) ctl.kt = Math.abs(t) > 0.08 ? t : 0; if (Math.abs(t) > 0.08 && ctl.at) input.act('atOff'); ctl.brake = keys.Space || val(4) > 0.5 ? 1 : 0; }
    else { const t = (1 - p.axes[1]) / 2; if (pad.lt === null) pad.lt = t; if (Math.abs(t - pad.lt) > 0.02) { if (ctl.at) input.act('atOff'); ctl.lever = clamp(t, 0, 1); pad.lt = t; } }
    if (hit(0)) input.act('gear'); if (hit(1) || hit(13)) input.act('flapDown'); if (hit(2) || hit(12)) input.act('flapUp'); if (hit(3)) input.act('view'); if (std && hit(5)) input.act('at'); if (hit(8)) input.act('retry'); if (hit(9)) input.act('pause'); return;
  }
}
