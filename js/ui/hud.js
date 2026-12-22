// In-flight display. Text is only written when it changes, moving parts use transforms.
import THREE from '../three.js';
import { D2R, FT, KT, FPM, clamp, lerp } from '../core/math.js';
import * as sim from '../core/sim.js';
import * as stage from '../world/stage.js';
import * as game from '../game.js';
import { G, on } from '../game.js';
import { bindZones, input } from '../input.js';
import { fmt } from '../core/scoring.js';
import { TIER_C } from '../share.js';
import { $, el, icon } from './dom.js';
import { coach } from '../coach.js';

const root = $('#hud'); let q = {}, memo = {}, papiC = [0, 0, 0, 0], callT, landT, trend = 0, lastKt = 0, coachMsg = '', coachAge = 0; const v = new THREE.Vector3();
const PAPI = [3.5, 3.17, 2.83, 2.5];
const put = (k, val) => { if (memo[k] !== val) { memo[k] = val; q[k].textContent = val; } }, sty = (k, prop, val) => { const m = k + prop; if (memo[m] !== val) { memo[m] = val; q[k].style[prop] = val; } }, cls = (k, c, onoff) => { const m = k + '.' + c; if (memo[m] !== onoff) { memo[m] = onoff; q[k].classList.toggle(c, onoff); } }, vis = (k, onoff) => { const m = k + 'h'; if (memo[m] !== onoff) { memo[m] = onoff; q[k].hidden = !onoff; } };
export function build() {
  root.innerHTML = `<div id="lz" class="zone"></div><div id="rz" class="zone"></div><div class="ring" id="lr"><i></i></div><div class="ring" id="rr"><i></i></div>
  <div class="htop"><button class="icon" data-a="pause" aria-label="Pause">${icon('pause')}</button><div class="hinfo"><span class="plc" id="hplc"></span><span><svg id="hwa" class="i" viewBox="0 0 24 24"><path d="M12 20V5M6.5 10.5L12 5l5.5 5.5"/></svg><span id="hw"></span></span><span id="hd"></span></div><button class="icon" data-a="view" aria-label="Change view">${icon('cam')}</button></div>
  <div class="hs"><b><span id="spd"></span><span class="u">kt</span></b><small id="tgt"></small><div class="dev" id="devb"><i id="dev"></i></div></div>
  <div class="ha"><b><span id="alt"></span><span class="u">ft</span></b><small id="vs"></small><div class="vsb"><i id="vsb"></i></div></div>
  <div class="loc" id="loc"><s></s><div class="dia" id="locd"></div></div><div class="gs" id="gs"><s></s><div class="dia" id="gsd"></div></div><div class="papi" id="papi" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
  <div class="fpm" id="fpm"><svg viewBox="-36 -36 72 72"><circle r="8"/><path d="M-26 0H-8M8 0H26M0-8V-15"/><circle class="cue" id="cue" r="30" opacity="0"/></svg></div>
  <div class="call" id="call" aria-hidden="true"></div><div class="warn" id="warn" role="alert" hidden></div><div class="caut" id="caut" hidden></div><div class="coach glass" id="coach" aria-live="polite" hidden></div>
  <div class="thr" id="thr"><u id="thrN"></u><i id="thrL"></i></div><div class="thrt"><span id="thrT"></span><b id="n1"></b></div>
  <canvas class="adi" id="adi" width="168" height="168"></canvas><div class="sys" id="sys"></div><div class="rud"><i id="rud"></i></div>
  <div class="hb"><button data-a="at" id="bAT">Autothrust <kbd>T</kbd></button><button data-a="gear" id="bGear"><span id="gearT"></span> <kbd>G</kbd></button><div class="flap"><button data-a="flapUp" aria-label="Flaps up">−</button><span><span class="w">Flaps</span> <b id="flapN"></b> <kbd>F</kbd></span><button data-a="flapDown" aria-label="Flaps down">+</button></div></div>
  <div class="land glass" id="land" hidden></div>`;
  q = {}; for (const e of root.querySelectorAll('[id]')) q[e.id] = e; memo = {}; bindZones(q.lz, q.rz, q.lr, q.rr);
  root.addEventListener('pointerdown', e => { const b = e.target.closest('[data-a]'); if (b && b.dataset.a !== 'pause') { e.preventDefault(); input.act(b.dataset.a); } }); root.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && (b.dataset.a === 'pause' || e.detail === 0)) input.act(b.dataset.a); });
}
export function show(x) { root.hidden = !x; }
export function started() {
  const P = sim.P, prop = P.kind === 'prop', e = G.env; memo = {}; vis('bAT', !prop && G.level !== 'expert'); vis('bGear', !!P.retract); vis('land', false); vis('coach', false); q.thr.querySelectorAll('s').forEach(s => s.remove()); for (const [d, n] of P.detents) q.thr.appendChild(el(`<s data-n="${n}" style="bottom:${(P.reverse ? 18 : 0) + d * (P.reverse ? 82 : 100)}%"></s>`));
  put('hplc', e.ap.name + ' ' + e.ap.num); put('hw', e.windStr); lastKt = sim.A.Vias * KT; trend = 0; coachMsg = ''; q.call.style.opacity = 0; root.classList.toggle('teaching', !!G.tutorial);
}
export function call(t, ms = 950) { q.call.textContent = t; q.call.style.opacity = 1; clearTimeout(callT); callT = setTimeout(() => { q.call.style.opacity = 0; }, ms); }
export function landing(r) {
  q.land.style.setProperty('--c', TIER_C[r.tier.id]); q.land.innerHTML = `<div><b>${r.tier.n} ${r.total}</b><small>Landing ${r.n}: ${fmt.rate(r.td.vs)}, ${fmt.centre(r.td.x)}, ${fmt.zone(r.td.d - sim.AIM)}</small></div><button class="btn">See it</button>`; q.land.querySelector('button').onclick = () => { vis('land', false); game.showLeg(r); }; memo.landh = undefined; vis('land', true); clearTimeout(landT); landT = setTimeout(() => { memo.landh = undefined; vis('land', false); }, 9000);
}
const pad3 = x => String(x).padStart(3, '0');
export function update(a, dt) {
  const P = sim.P, FL = sim.FL, att = sim.attitude(a.q), kt = a.Vias * KT, prop = P.kind === 'prop', expert = G.level === 'expert', cp = stage.view.cockpit, vapp = sim.VAPP[a.flap] * KT; memo.x !== G.level + cp && (memo.x = G.level + cp, root.classList.toggle('x-expert', expert), root.classList.toggle('x-cockpit', cp));
  if (dt > 0) { trend = lerp(trend, (kt - lastKt) / dt, 0.05); lastKt = kt; }
  put('spd', Math.round(kt)); const climb = !a.onGround && (a.vel.y > 1.5 || a.pos.z < -sim.RL), off = kt - vapp, slow = off < -8, fast = !climb && off > 15; put('tgt', a.onGround || climb && !slow ? '' : expert ? '' : 'Target ' + Math.round(vapp) + (Math.abs(off) < 5 ? '' : slow ? ', slow' : fast ? ', fast' : '')); sty('spd', 'color', a.onGround || expert ? '' : slow || fast ? '#ff9c8d' : !climb && Math.abs(off) < 5 ? '#a9f0c4' : ''); sty('dev', 'transform', `translateY(${(clamp(-off, -25, 25) * 2.4).toFixed(0)}px)`); vis('devb', !a.onGround && !expert && !climb);
  const ra = Math.max(0, (a.pos.y - sim.mainH()) * FT); put('alt', ra < 100 ? Math.round(ra) : Math.round(ra / 10) * 10); const vs = Math.round(a.vel.y * FPM / 10) * 10; put('vs', a.onGround ? '' : (vs > 0 ? '+' : vs < 0 ? '−' : '') + Math.abs(vs) + ' fpm'); sty('vs', 'color', ra < 50 && vs < -600 ? '#ff9c8d' : ''); sty('vsb', 'transform', `scaleY(${clamp(-vs / 1500, -1, 1).toFixed(3)})`);
  const dist = Math.hypot(a.pos.x, a.pos.z + (a.pos.z < 0 ? 0 : 0)) / 1852; put('hd', a.onGround ? 'On the ground' : dist.toFixed(1) + ' nm'); sty('hwa', 'transform', `rotate(${((G.env.windRel + att.psi) / D2R + 180).toFixed(0)}deg)`);
  const ang = Math.atan2(a.pos.y, Math.hypot(a.pos.x + 45, a.pos.z + sim.AIM)) / D2R, col = stage.world && stage.world.papiCol; let ch = false; PAPI.forEach((th, i) => { const w = ang > th ? 1 : 2; if (papiC[i] !== w || memo.papi !== col) { papiC[i] = w; ch = true; if (col) col.setXYZ(i, 1, w === 1 ? 1 : 0.1, w === 1 ? 1 : 0.1); q.papi.children[3 - i].style.background = w === 1 ? '#fff' : '#ff4b38'; } }); if (ch && col) { col.needsUpdate = true; memo.papi = col; }
  const w = sim.warnText, c = sim.cautText; vis('warn', !!w); if (w) put('warn', w); vis('caut', !!c && !w); if (c) put('caut', c.replace(' · ', ' '));
  // path marker: where the aircraft is really going. Below 60 ft in assisted mode a ring closes on it: when they meet, flare.
  const sp = a.vel.lengthSq(); if (!a.onGround && sp > 4 && !expert) { v.copy(a.vel).normalize().multiplyScalar(500).add(a.pos).project(stage.camera); const ok = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2; vis('fpm', ok); if (ok) q.fpm.style.transform = `translate(${((v.x + 1) / 2 * innerWidth).toFixed(1)}px,${((1 - v.y) / 2 * innerHeight).toFixed(1)}px)`;
    const fl = prop ? 12 : 32, cue = G.level === 'assisted' && ra < fl * 3.5 && a.vel.y < 0 && !a.td; q.cue.setAttribute('opacity', cue ? 0.9 : 0); if (cue) q.cue.setAttribute('r', (8 + clamp((ra - fl) / (fl * 2.5), 0, 1) * 27).toFixed(1)); } else vis('fpm', false);
  const I = sim.ils(); for (const k of ['loc', 'gs']) vis(k, I.ils); vis('papi', I.ils); if (I.ils) { sty('locd', 'transform', `translateX(${(I.loc * 32).toFixed(1)}px) rotate(45deg)`); const u = q.gs.clientHeight / 5; sty('gsd', 'transform', `translateY(${(-I.gs * u).toFixed(1)}px) rotate(45deg)`); }
  // thrust: orange bar = lever, white fill = what the engine is really doing
  const base = P.reverse ? 0.18 : 0, up = 1 - base, lev = sim.ctl.lever >= 0 ? base + sim.ctl.lever * up : base * (1 + sim.ctl.lever / 0.35), eng = prop ? clamp((a.rpm - 700) / (P.rpmMax - 700), 0, 1) : sim.n1ToLever(a.n1, sim.idleN1(a)); sty('thrL', 'bottom', (lev * 100).toFixed(1) + '%'); sty('thrN', 'transform', `scaleY(${(a.rev > 0.1 ? base * (1 - (a.n1 - P.idle) / (P.revMax - P.idle)) : base + eng * up).toFixed(3)})`);
  put('n1', prop ? Math.round(a.rpm / 10) * 10 : a.n1.toFixed(0) + '%'); put('thrT', a.rev > 0.1 ? 'Reverse' : prop ? 'RPM' : sim.ctl.at ? 'Autothrust' : 'Thrust'); cls('bAT', 'on', sim.ctl.at);
  put('gearT', a.gearPos > 0.99 ? 'Gear down' : a.gearPos < 0.01 ? 'Gear up' : 'Gear moving'); cls('bGear', 'on', a.gearPos > 0.99); cls('bGear', 'mv', a.gearPos > 0.01 && a.gearPos < 0.99); put('flapN', FL[a.flap].n + (Math.abs(a.flapPos - a.flap) > 0.03 ? '…' : ''));
  put('sys', [P.spoilers ? (a.spl > 0.1 ? 'Spoilers out' : a.splArmed && !a.onGround ? 'Spoilers armed' : '') : '', a.abrake ? 'Autobrake' : sim.ctl.brake && a.onGround ? 'Brakes' : ''].filter(Boolean).join('\n')); q.sys.style.whiteSpace = 'pre';
  sty('rud', 'transform', `translateX(${(clamp(sim.ctl.ped + sim.ctl.kp, -1, 1) * 37).toFixed(0)}px)`); if (!cp && !expert) adi(att);
  // coach
  if (!G.tutorial) { const m = G.level === 'assisted' && !w ? coach(a, att, G.env) : null, t = m ? m.t : ''; coachAge += dt; if (t !== coachMsg && (coachAge > 1.1 || (m && m.hot))) { coachMsg = t; coachAge = 0; vis('coach', !!t); if (t) { put('coach', t); cls('coach', 'hot', !!m.hot); } } }
  void pad3;
}
export function say(t, hot) { vis('coach', !!t); if (t) { put('coach', t); cls('coach', 'hot', !!hot); } }
function adi(att) { const g = q.adi.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 168, 168); g.save(); g.beginPath(); g.arc(84, 84, 80, 0, 7); g.clip(); g.translate(84, 84); g.rotate(-att.phi); const py = att.th / D2R * 5; g.fillStyle = '#2f7fcb'; g.fillRect(-160, -320 + py, 320, 320); g.fillStyle = '#7a5230'; g.fillRect(-160, py, 320, 320); g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(-160, py); g.lineTo(160, py); g.stroke(); g.lineWidth = 2; for (const d of [-10, -5, 5, 10]) { const y = py - d * 5, w = Math.abs(d) === 10 ? 28 : 15; g.beginPath(); g.moveTo(-w, y); g.lineTo(w, y); g.stroke(); } g.restore(); g.strokeStyle = '#ffd872'; g.lineWidth = 5; g.beginPath(); g.moveTo(38, 84); g.lineTo(68, 84); g.moveTo(100, 84); g.lineTo(130, 84); g.stroke(); g.fillStyle = '#ffd872'; g.fillRect(80, 80, 8, 8); g.strokeStyle = '#ffffff80'; g.lineWidth = 2; g.beginPath(); g.arc(84, 84, 81, 0, 7); g.stroke(); }
Object.assign(on, { hud: update, call, landing, started });
