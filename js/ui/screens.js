// Every screen outside the flight itself. One screen at a time, dialogs stack on top.
import * as sim from '../core/sim.js';
import * as stage from '../world/stage.js';
import * as game from '../game.js';
import { G } from '../game.js';
import { clamp } from '../core/math.js';
import { AIRPORTS, AIRPORT_IDS } from '../core/airports.js';
import { PLANES, PLANE_IDS } from '../core/aircraft.js';
import { WEATHER, WEATHER_IDS, TIMES, TIME_IDS } from '../core/weather.js';
import { makeEnv, quickFor, roughen, STARS, briefing, windText, dateKey } from '../core/challenge.js';
import { summary, dayBest, streaks, sanitize, merge } from '../core/store.js';
import { settings, set, rec, persist, reload, today, longDate, shortDate, LEVEL } from '../state.js';
import { sfx } from '../audio.js';
import * as share from '../share.js';
import { TIER_C, rows, strip } from '../share.js';
import { input, padStatus } from '../input.js';
import { NAMES } from '../pad.js';
import { tutorial, lessonEnv, lessonOpts } from '../tutorial.js';
import * as hud from './hud.js';
import { VERSION, UPDATED } from '../version.js';
import { plate } from './diagram.js';
import { $, $$, el, esc, icon, toast, reduced } from './dom.js';
import { statsView } from './stats.js';

const ui = $('#ui'), cover = $('#cover'); export let current = ''; let backTo = null, dialogs = [], timers = [];
const keyed = () => document.body.classList.contains('keyed') || input.device === 'gamepad';
const later = (f, ms) => { const t = setTimeout(f, ms); timers.push(t); return t; };
export function show(name, html, { back = null, focus = '.go' } = {}) {
  game.watchReplay(false);  timers.forEach(clearTimeout); timers = []; closeAll(); current = name; backTo = back; hud.show(false); ui.innerHTML = html; const f = $(focus, ui); if (f && keyed()) f.focus({ preventScroll: true }); return ui.firstElementChild;
}
export function flight() { timers.forEach(clearTimeout); timers = []; closeAll(); current = 'fly'; backTo = null; ui.innerHTML = ''; hud.show(true); if (document.activeElement) document.activeElement.blur(); }
export async function covered(txt, work) {
  $('#loadTxt').textContent = txt; const bar = $('.cl i', cover); bar.style.transform = 'scaleX(0.03)'; cover.classList.remove('off'); await new Promise(r => setTimeout(r, 60));
  try { return await work(p => { bar.style.transform = `scaleX(${clamp(p, 0.03, 1)})`; }); } finally { bar.style.transform = 'scaleX(1)'; await new Promise(r => setTimeout(r, 160)); cover.classList.add('off'); }
}
const seg = (name, items, val) => `<div class="seg" role="group" aria-label="${name}" data-seg="${name}">${items.map(([v, n]) => `<button data-v="${v}" aria-pressed="${v === val}">${n}</button>`).join('')}</div>`;
const press = (g, v) => $$('[data-v]', g).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === String(v)));
const stars = n => `<span class="diff" role="img" aria-label="Difficulty ${n} of 5, ${STARS[n]}">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}<span>${STARS[n]}</span></span>`;

// ---- home
function countdown() { const n = new Date(), m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1), s = Math.max(0, m - n) / 6e4; return s >= 60 ? Math.floor(s / 60) + ' h ' + Math.floor(s % 60) + ' min' : Math.ceil(s) + ' min'; }
let quick = null, quickSet = ''; const drawQuick = last => { quickSet = settings.storm; return roughen(quickFor(Math.random, last), Math.random, settings.storm); }; const readyQuick = () => covered('Heading to ' + quick.ap.name, p => game.prepare(quick, { quick: true, approach: { turnDeg: 0 } }, p));
export async function home() {
  if (!quick || quickSet !== settings.storm) quick = drawQuick(quick); if (G.env !== quick || !G.quick) await readyQuick(); else sim.reset(); const c = quick; game.menu('attract');
  const s = show('home', `<section class="scr home in"><div class="shade"></div><header class="top"><span class="word">Butter</span><span class="ver">Version ${VERSION}</span><span class="grow"></span><button class="icon" data-mute></button><button class="icon" data-go="stats" aria-label="Statistics">${icon('stats')}</button><button class="icon" data-go="settings" aria-label="Settings">${icon('gear')}</button></header>
  <div class="day"><div class="rwy" aria-hidden="true">${c.ap.num}</div><div><h1>${c.ap.name}</h1><p class="line">${c.ap.line}</p></div></div>
  <dl class="facts"><div><dt>Aircraft</dt><dd>${PLANES[c.plane].name}</dd></div><div><dt>Weather</dt><dd>${c.w.n}</dd></div><div><dt>Wind</dt><dd>${c.windStr}</dd></div></dl>
  <div class="acts"><button class="btn go" data-go="quick">Fly this approach</button><button class="btn" data-go="another">Another</button><button class="btn flat" data-go="free">Custom</button><button class="btn flat" data-go="brief">Daily</button></div></section>`);
  const m = $('[data-mute]', s), paint = () => { m.innerHTML = icon(settings.sound ? 'sound' : 'mute'); m.setAttribute('aria-label', settings.sound ? 'Turn the sound off' : 'Turn the sound on'); }; paint();
  s.onclick = e => { if (e.target.closest('[data-mute]')) { set({ sound: !settings.sound }); sfx.start(); sfx.tap(); paint(); toast(settings.sound ? 'Sound on' : 'Sound off'); } else nav(e); };
}
async function another(go) { sfx.start(); quick = drawQuick(quick); if (!go) return home(); await readyQuick(); fly(); }
import { tierOf } from '../core/scoring.js'; const tier = s => tierOf(s).id, tierName = s => tierOf(s).n;
const GO = { stats: () => statsScreen(), settings: () => settingsDlg(), brief: () => brief(), free: () => free(), learn: () => learn(), home: () => home(), quick: () => fly(), another: () => another() };
function nav(e) { const b = e.target.closest('[data-go]'); if (b) { sfx.start(); sfx.open(); GO[b.dataset.go](); } }

// ---- briefing
export async function brief() {
  reload(); if (today.refresh() || G.env !== today.c || !G.daily) await covered('Heading to ' + today.c.ap.name, p => game.prepare(today.c, { daily: true }, p)); const c = today.c; game.menu('brief');
  const s = show('brief', `<section class="scr brief in"><div class="shade"></div><header class="top"><button class="icon" data-go="home" aria-label="Back">${icon('back')}</button><span class="word">Butter</span></header>
  <div class="bgrid"><div><h2>${c.ap.name}</h2><p class="sub">${c.ap.place}. Daily No. ${c.no}, ${longDate(c.key)}</p>
  <dl class="cond"><div><dt>Runway</dt><dd>${c.ap.num}, ${c.ap.RL.toLocaleString('en-GB')} m</dd></div><div><dt>Aircraft</dt><dd>${PLANES[c.plane].name}</dd></div><div><dt>Local time</dt><dd>${c.tod.clock}, ${c.tod.n.toLowerCase()}</dd></div><div><dt>Weather</dt><dd>${c.w.n}</dd></div><div><dt>Wind</dt><dd>${c.windStr}${c.xwKt >= 5 ? `<br><span style="font-weight:500;font-size:15px">${c.xwKt} kt across</span>` : ''}</dd></div><div><dt>Difficulty</dt><dd>${stars(c.stars)}</dd></div></dl>
  <ul class="tips">${briefing(c).map(t => `<li>${t}</li>`).join('')}</ul></div><div class="plate glass">${plate(c)}</div></div>
  <div class="bbar"><div class="lvl">${seg('Flying mode', Object.entries(LEVEL).map(([k, v]) => [k, v.n]), settings.level)}<p id="lv">${LEVEL[settings.level].line} Same wind and weather in every mode.</p></div><button class="btn go" id="fly">Start the approach</button></div></section>`, { back: home });
  s.onclick = e => { nav(e); const b = e.target.closest('[data-seg] [data-v]'); if (b) { set({ level: b.dataset.v }); press(b.parentNode, b.dataset.v); $('#lv').textContent = LEVEL[b.dataset.v].line + ' Same wind and weather in every mode.'; sfx.start(); sfx.tap(); } if (e.target.closest('#fly')) fly(); };
}
export function fly(level) { sfx.start(); wake(true); game.begin(level); flight(); }
let lock = null; async function wake(v) { try { if (v && navigator.wakeLock && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } else if (!v && lock) { await lock.release(); lock = null; } } catch (e) { lock = null; } }
export function retry() { if (!G.env) return; if (G.tutorial) { tutorial.again(); flight(); return; } if (G.daily && dateKey() !== today.key) { home(); toast('A new day has started. Here is the new approach.'); return; } game.begin(G.level); flight(); }

// ---- flight school
export async function learn() {
  sfx.start(); await covered('Heading to flight school', p => game.prepare(lessonEnv(), lessonOpts, p)); game.begin('assisted'); flight(); tutorial.begin(); hud.started();
  tutorial.done = (ok, r) => { set({ taught: true }); tutorial.stop(); const d = dialog(`<h2>${ok ? r.tier.n + ', ' + r.total + ' out of 100' : 'So close'}</h2><p style="margin-top:8px">${ok ? 'You landed it. ' + (r.advice === 'Nothing to fix. Do that again.' ? 'Genuinely nothing to fix.' : r.advice) : esc(r.crashed) + '. ' + r.advice}</p><div class="stackb"><button class="btn go" data-k="${ok ? 'day' : 'again'}">${ok ? 'Start flying' : 'Try the landing again'}</button><button class="btn" data-k="${ok ? 'again' : 'day'}">${ok ? 'Practise the landing again' : 'Go to today’s approach'}</button></div>`, { locked: true });
    if (ok) sfx.sting(r.tier.id); d.onclick = e => { const k = e.target.closest('[data-k]'); if (!k) return; closeAll(); if (k.dataset.k === 'day') home(); else { tutorial.again(); flight(); } }; };
}

// ---- dialogs
export function dialog(html, { wide = false, locked = false, onclose = null, title = '' } = {}) {
  const d = el(`<div class="dlg in" role="dialog" aria-modal="true"${title ? ` aria-label="${title}"` : ''}><div class="box${wide ? ' wide' : ''}">${html}</div></div>`); d.locked = locked; d.onclose = onclose; d.prev = document.activeElement; ui.appendChild(d); dialogs.push(d); d.addEventListener('pointerdown', e => { if (e.target === d && !locked) close(); });
  const f = $('.go,button', d); if (f && keyed()) f.focus({ preventScroll: true }); else if (document.activeElement) document.activeElement.blur(); return d;
}
export function close() { const d = dialogs.pop(); if (!d) return; sfx.shut(); d.remove(); if (d.onclose) d.onclose(); if (d.prev && d.prev.isConnected) d.prev.focus({ preventScroll: true }); }
function closeAll() { while (dialogs.length) { const d = dialogs.pop(); d.remove(); if (d.cleanup) d.cleanup(); } }
const dtop = t => `<div class="top"><h2 class="grow">${t}</h2><button class="icon" data-x aria-label="Close">${icon('x')}</button></div>`;

// ---- pause
export function pause() {
  if (current !== 'fly' || dialogs.length || !game.pause(true)) return; const d = dialog(`<h2>Paused</h2><p style="color:var(--soft);margin-top:2px">${esc(G.tutorial ? 'Flight school' : G.env.ap.name + ', ' + PLANES[sim.P.id].name)}</p><div class="stackb"><button class="btn go" data-k="on">Keep flying</button><button class="btn" data-k="re">Start this approach again</button><button class="btn" data-k="set">Settings and controls</button><button class="btn flat" data-k="quit">${G.tutorial ? 'Leave flight school' : G.daily ? 'Leave the approach' : 'Leave this flight'}</button></div>`, { onclose: () => game.pause(false), title: 'Paused' });
  d.onclick = e => { const k = e.target.closest('[data-k]'); if (!k) return; sfx.tap(); if (k.dataset.k === 'on') close(); else if (k.dataset.k === 're') { closeAll(); retry(); } else if (k.dataset.k === 'set') settingsDlg(); else { closeAll(); const f = !G.daily && !G.quick && !G.tutorial; tutorial.stop(); set({ taught: true }); wake(false); f ? free() : home(); } };
}

// ---- settings
const padKeys = () => { const n = NAMES[input.pad], k = (a, b) => `<dt>${a.map(x => `<kbd>${x}</kbd>`).join(' ')}</dt><dd>${b}</dd>`; return `<dl class="keys">${k(['Left stick'], 'Fly. Pull back to raise the nose')}${k(['Right stick'], 'Look around')}${k([n[6], n[7]], 'Rudder, left and right')}${k([n[0]], 'More thrust')}${k([n[1]], 'Less thrust, then reverse on the runway')}${k([n[2]], 'Brakes')}${k([n[4], n[5]], 'Flaps up, flaps down')}${k([n[3]], 'Landing gear')}${k(['D-pad up', n[11]], 'Change view')}${k(['D-pad left'], 'Autothrust')}${k([n[8]], 'Start again')}${k([n[9]], 'Pause')}</dl><p class="note" style="margin-top:10px">On iPhone and iPad, pair it in Settings, Bluetooth. A cable may only charge it.</p>`; };
const HUDS = { simple: 'Speed, height and the controls. Guidance appears only in fog or on a turning approach.', full: 'Adds the path marker, glideslope diamonds, gates and landing box.', off: 'Just the controls and warnings. Best from the cockpit.' };
const STORM = { normal: 'Whatever the airport is having that day.', rough: 'Squalls, wind up to 28 kt with gusts on top, and turbulence.', extreme: 'Severe storms: gusts past 60 kt, sinking air, lightning and heavy rain.' };
export function settingsDlg() {
  const v = settings.vol, sl = (k, n) => `<div class="sl"><label for="v-${k}">${n}</label><input type="range" id="v-${k}" min="0" max="100" value="${Math.round(v[k] * 100)}" data-vol="${k}"><output>${Math.round(v[k] * 100)}%</output></div>`, sw = (k, n, t) => `<button class="sw" role="switch" aria-checked="${settings[k]}" data-sw="${k}"><span>${n}${t ? `<small>${t}</small>` : ''}</span><i></i></button>`;
  const key = (a, b) => `<dt>${a.split(' ').map(x => x === 'or' || x === 'and' ? x : `<kbd>${x}</kbd>`).join(' ')}</dt><dd>${b}</dd>`, dev = input.device;
  const d = dialog(`${dtop('Settings')}<p class="note" id="padst" style="margin:0 0 14px"></p><div class="group"><div class="f"><span>Flying mode</span>${seg('level', Object.entries(LEVEL).map(([k, x]) => [k, x.n]), G.phase === 'fly' ? G.level : settings.level)}<small id="lvs">${LEVEL[settings.level].line}</small></div>
  <div class="sl"><label for="sens">Sensitivity</label><input type="range" id="sens" min="50" max="160" step="5" value="${Math.round(settings.sens * 100)}"><output>${Math.round(settings.sens * 100)}%</output></div>${sw('hints', 'Hints while flying', 'Assisted mode. Short written tips on the approach.')}${matchMedia('(any-pointer:fine)').matches ? sw('mouse', 'Mouse steering', 'The aircraft follows the cursor. W S is thrust, A D is rudder. M switches it while flying.') : ''}${sw('invert', 'Invert pitch', 'Up on the stick raises the nose.')}${sw('autothrust', 'Start with autothrust on', 'Jets only. It holds the approach speed for you.')}</div>
  <div class="group"><h3>Weather</h3><div class="f"><span>Quick approaches</span>${seg('storm', [['normal', 'Normal'], ['rough', 'Rough'], ['extreme', 'Extreme']], settings.storm)}<small id="wxs">${STORM[settings.storm]}</small></div></div>
  <div class="group"><h3>Sound</h3>${sw('sound', 'Sound')}${sl('master', 'Overall')}${sl('engine', 'Engines')}${sl('effects', 'Effects')}${sl('voice', 'Callouts')}${sl('ui', 'Interface')}</div>
  <div class="group"><h3>Picture</h3><div class="f"><span>Flight display</span>${seg('hud', [['simple', 'Simple'], ['full', 'Full'], ['off', 'Off']], settings.hud)}<small id="hudn">${HUDS[settings.hud]}</small></div><div class="f"><span>Look</span>${seg('look', [['film', 'Film'], ['clean', 'Clean'], ['retro', 'Retro']], settings.look)}</div><div class="f"><span>Detail</span>${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], settings.quality)}<small>Auto lowers effects and resolution when frames get slow. Low turns the lighting effects off. Scenery changes on the next flight.</small></div><div class="f"><span>Start each flight in</span>${seg('view', [['chase', 'Chase view'], ['cockpit', 'Cockpit']], settings.view)}</div>${sw('shake', 'Camera shake')}${sw('haptics', 'Vibration', 'On touchdown, where the device supports it.')}</div>
  <div class="group"><h3>Controls</h3><details${dev === 'keyboard' ? ' open' : ''}><summary>Keyboard</summary><dl class="keys">${key('↑ ↓ or W S', 'Nose down, nose up')}${key('← → or A D', 'Bank')}${key('Q E', 'Rudder')}${key('Shift', 'More thrust')}${key('Z or Ctrl', 'Less thrust, then reverse on the runway')}${key('Space', 'Brakes')}${key('T', 'Autothrust')}${key('F V', 'Flaps down, flaps up')}${key('G', 'Landing gear')}${key('C', 'Change view')}${key('R', 'Start again')}${key('Esc or P', 'Pause')}</dl><p class="note" style="margin-top:10px">Hold the right mouse button to look around.</p><p class="note"><b>With mouse steering:</b> cursor up raises the nose, sideways banks, and the middle of the screen holds the angle. W S change the thrust, A D work the rudder, B brakes. The arrows still fly.</p></details>
  <details${dev === 'touch' ? ' open' : ''}><summary>Touch</summary><p>Put your right thumb anywhere on the right half and the stick comes to it. Down raises the nose. On the left, the tall lever is thrust and the wide bar is rudder, which centres itself. The aircraft holds its angle when you let go. The panel in the middle works the flaps; flick it sideways for gear and autothrust. On the runway, pull the thrust lever below idle for reverse.</p></details><details${dev === 'gamepad' ? ' open' : ''}><summary>Controller</summary>${padKeys()}</details></div>${G.phase === 'fly' ? '' : '<div class="group"><h3>Practice</h3><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" data-pr="learn">Flight school</button></div></div>'}<p class="note" style="margin:18px 0 0">Butter version ${VERSION}, ${UPDATED}</p>`, { title: 'Settings' });
  const paint = r => r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%'); $$('input[type=range]', d).forEach(paint);
  d.oninput = e => { const r = e.target; if (r.type !== 'range') return; paint(r); r.nextElementSibling.textContent = r.value + '%'; if (r.dataset.vol) { sfx.start(); set({ vol: { [r.dataset.vol]: r.value / 100 } }); } else set({ sens: r.value / 100 }); }; d.onchange = e => { if (e.target.dataset.vol) sfx.tap(); };
  d.onclick = e => { const pr = e.target.closest('[data-pr]'); if (pr) { closeAll(); GO[pr.dataset.pr](); return; } if (e.target.closest('[data-x]')) return close(); const w = e.target.closest('[data-sw]'), b = e.target.closest('[data-seg] [data-v]'); if (w) { const k = w.dataset.sw; set({ [k]: !settings[k] }); w.setAttribute('aria-checked', settings[k]); sfx.start(); sfx.tap(); }
    if (b) { const k = b.parentNode.dataset.seg, x = b.dataset.v; press(b.parentNode, x); set({ [k]: x }); sfx.start(); sfx.tap(); if (k === 'quality') stage.setQuality(x); if (k === 'hud') $('#hudn').textContent = HUDS[x]; if (k === 'storm') $('#wxs').textContent = STORM[x]; if (k === 'level') { $('#lvs').textContent = LEVEL[x].line; if (G.phase === 'fly') { game.applyLevel(x); hud.started(); } } } };
  const ps = $('#padst', d), tick = () => { const t = padStatus(); if (ps.textContent !== t) ps.textContent = t; }; tick(); const tm = setInterval(() => ps.isConnected ? tick() : clearInterval(tm), 120);
  if (current === 'home' || current === 'brief') d.cleanup = null; const lv = settings.level, wx0 = settings.storm; d.onclose = () => { if (current === 'brief' && settings.level !== lv) brief(); if (current === 'home' && settings.storm !== wx0) home(); };
}

// ---- results
export function result(r) {
  wake(false); const crashed = !!r.crashed, c = TIER_C[r.tier.id], i = r.info || {}, tag = crashed ? '' : i.pb ? `Personal best, up from ${i.prevPB}` : i.firstToday && r.streak && r.streak.current > 1 ? `${r.streak.current} days in a row` : i.dayBest && i.prevDay !== null && i.prevDay !== undefined ? `Best today, up from ${i.prevDay}` : r.daily && r.pbNow && !i.dayBest ? `Your best is ${r.pbNow.s}` : r.daily && i.firstToday ? 'First landing today' : '';
  const s = show('result', `<section class="scr res t-${r.tier.id}" style="--c:${c}"><div class="shade"></div><header class="top"><span class="word">Butter</span><span class="grow"></span>${G.full ? `<button class="chip glass" data-k="watch">${icon('play')}Watch replay</button>` : ''}<span class="wh" style="font-weight:600;text-align:right">${r.daily ? 'Daily No. ' + r.env.no : r.env.ap.name}${r.level === 'assisted' ? ', assisted' : r.level === 'expert' ? ', expert' : ''}</span></header><div class="pane">
  <h1 class="tier step">${r.tier.n}</h1><p class="tline step">${crashed ? esc(r.crashed) : r.tier.line}</p>${crashed ? '' : `<div class="score step"><b id="tot">0</b><span>/100</span>${tag ? `<em class="step" id="tag">${tag}</em>` : ''}</div>`}<canvas id="rstrip" class="step" role="img" aria-label="${crashed ? 'Runway' : 'Touchdown ' + rows(r)[2].d + ', ' + rows(r)[1].d}"></canvas>
  ${crashed ? '' : `<div class="cats">${rows(r).map(o => `<div class="cat step"><span class="n">${o.n}</span><div class="meter"><i></i></div><span class="v">${Math.round(o.v)}</span><span class="d">${o.d}</span></div>`).join('')}</div>`}${r.sc.penalties.length ? `<div class="pens step">${r.sc.penalties.map(p => `<span>${p.n}, −${Math.abs(p.v)} smoothness</span>`).join('')}</div>` : ''}
  <p class="adv step">${r.advice}</p>${r.saved === false ? '<p class="note step">This browser is not storing data, so the result will be gone when you close the tab.</p>' : ''}${r.quick ? `<div class="acts step"><button class="btn go" data-k="${crashed ? 're' : 'next'}">${crashed ? 'Try again' : 'Next approach'}</button><button class="btn" data-k="${crashed ? 'next' : 're'}">${crashed ? 'Next approach' : 'Fly it again'}</button><button class="btn flat" data-k="share">Share</button><button class="btn flat" data-k="home">Home</button></div>` : `<div class="acts step"><button class="btn go" data-k="${crashed ? 're' : 'share'}">${crashed ? 'Try again' : icon('share') + 'Share'}</button><button class="btn" data-k="${crashed ? 'share' : 're'}">${crashed ? 'Share the evidence' : 'Fly it again'}</button><button class="btn flat" data-k="home">${r.daily ? 'Home' : 'Change flight'}</button></div>`}</div></section>`, { back: () => r.daily || r.quick ? home() : free() });
  r.date = today.key || dateKey(); const cv = $('#rstrip'), draw = k => { const w = cv.clientWidth, h = cv.clientHeight, dp = Math.min(devicePixelRatio || 1, 2); if (cv.width !== Math.round(w * dp)) { cv.width = Math.round(w * dp); cv.height = Math.round(h * dp); } const g = cv.getContext('2d'); g.setTransform(dp, 0, 0, dp, 0, 0); strip(g, 0, 0, w, h, { td: r.td, num: r.env.ap.num, tier: r.tier.id, k, off: crashed }); }; draw(0); r.redraw = () => draw(1);
  // the reveal: class, score counting up, the smear on the runway, then the three categories one by one
  const quick = reduced(), steps = $$('.step', s), on = x => x && x.classList.add('on'), T = quick ? 0 : 1; const byc = c2 => $(c2, s);
  const anim = (ms, f, end) => { if (quick) { f(1); end && end(); return; } const t0 = performance.now(); (function go() { if (!cv.isConnected || s.skipped) return; const k = clamp((performance.now() - t0) / ms, 0, 1); f(k); k < 1 ? requestAnimationFrame(go) : end && end(); })(); };
  const settle = () => { s.skipped = true; steps.forEach(on); $$('.cat', s).forEach((e, n) => $('.meter i', e).style.setProperty('--v', rows(r)[n].v / 100)); if ($('#tot')) $('#tot').textContent = r.total; draw(1); };
  later(() => { on(byc('.tier')); sfx.sting(r.tier.id); }, 250 * T); later(() => on(byc('.tline')), 650 * T);
  let t = 900; if (!crashed) { later(() => { on(byc('.score')); let last = -1; anim(900, k => { const n = Math.round(r.total * (1 - (1 - k) ** 3)); if (n !== last) { $('#tot').textContent = n; if (n - last > 1 || n % 2) sfx.tick(n / 100); last = n; } }, () => on($('#tag'))); }, t * T); t += 900; }
  later(() => { on(cv); anim(800, draw); }, t * T); t += 550; $$('.cat', s).forEach((e, n) => { later(() => { on(e); $('.meter i', e).style.setProperty('--v', rows(r)[n].v / 100); sfx.row(rows(r)[n].v / 100); }, t * T); t += 260; }); later(() => { steps.forEach(on); s.done = true; const f = $('.go', s); if (f && keyed() && !dialogs.length) f.focus({ preventScroll: true }); }, t * T);
  s.onclick = e => { const k = e.target.closest('[data-k]'); if (!k) { if (!s.done) { timers.forEach(clearTimeout); settle(); s.done = true; } return; } sfx.tap(); if (k.dataset.k === 'watch') { timers.forEach(clearTimeout); settle(); s.done = true; watchScreen(s); } else if (k.dataset.k === 'share') shareDlg(r); else if (k.dataset.k === 're') { wake(true); retry(); } else if (k.dataset.k === 'next') another(true); else r.daily || r.quick ? home() : free(); };
}

// ---- watching the landing back
function watchScreen(s) {
  game.watchReplay(true); s.classList.add('watching'); const cams = [['auto', 'Auto'], ['follow', 'Behind'], ['side', 'Side'], ['runway', 'Runway']], w = game.watch;
  const b = el(`<div class="rp"><button class="icon" data-r="out" aria-label="Back to the result">${icon('back')}</button><div class="rpb glass"><button class="icon" data-r="play"></button><input type="range" min="0" max="1000" value="0" aria-label="Position in the replay"><button class="btn flat" data-r="slow" aria-pressed="false">Slow</button>${seg('Camera', cams, 'auto')}</div></div>`); s.appendChild(b); const range = $('input', b), pp = $('[data-r=play]', b), paint = () => { pp.innerHTML = icon(w.play ? 'pause' : 'play'); pp.setAttribute('aria-label', w.play ? 'Pause' : 'Play'); }; paint(); let held = false;
  const tick = () => { if (!b.isConnected) return; if (!held) { const k = game.replayAt(); range.value = k * 1000; range.style.setProperty('--p', k * 100 + '%'); } requestAnimationFrame(tick); }; tick();
  range.oninput = () => { held = true; game.replaySeek(range.value / 1000); range.style.setProperty('--p', range.value / 10 + '%'); }; range.onchange = range.onpointerup = () => { held = false; };
  const out = () => { game.watchReplay(false); b.remove(); s.classList.remove('watching'); backTo = s.back0; const f = $('[data-k=watch]', s); if (f && keyed()) f.focus(); }; s.back0 = backTo; backTo = out;
  b.onclick = e => { e.stopPropagation(); const x = e.target.closest('[data-r]'), c = e.target.closest('[data-v]'); if (c) { sfx.tap(); press(c.parentNode, c.dataset.v); stage.view.cam = c.dataset.v; stage.view.dip = 1; } else if (x) { sfx.tap(); if (x.dataset.r === 'out') out(); else if (x.dataset.r === 'play') { w.play = !w.play; paint(); } else { w.slow = !w.slow; x.setAttribute('aria-pressed', w.slow); } } };
}

// ---- share
export async function shareDlg(r) {
  const txt = share.text(r), canClip = !!G.clip && !!share.clipType(), d = dialog(`${dtop('Share this landing')}<div class="shareg"><div class="pv"><img alt="Share card for this landing" id="cardimg"></div><div style="display:grid;gap:14px;align-content:start"><div class="acts"><button class="btn go" id="shImg" disabled>${icon('share')}Share image</button><button class="btn" id="svImg" disabled>Save image</button></div><pre>${esc(txt)}</pre><div class="acts"><button class="btn" id="cpTxt">Copy text</button>${canClip ? '<button class="btn" id="mkClip">Make a video clip</button>' : ''}</div></div></div>`, { wide: true, title: 'Share this landing' });
  let blob = r.cardBlob, busy = false; if (!blob) { let photo = null; try { photo = share.hero(G.clip); } catch (e) { console.warn('Share photo failed', e); } blob = r.cardBlob = await share.blobOf(await share.card(r, photo)); } if (!d.isConnected) return;
  const url = URL.createObjectURL(blob), file = new File([blob], share.fileName(r) + '.png', { type: 'image/png' }); $('#cardimg', d).src = url; d.cleanup = () => { URL.revokeObjectURL(url); game.tapFrames(null); }; d.onclose = d.cleanup;
  const canShare = (() => { try { return !!navigator.canShare && navigator.canShare({ files: [file] }); } catch (e) { return false; } })(), canCopy = !!(navigator.clipboard && window.ClipboardItem), b1 = $('#shImg', d), b2 = $('#svImg', d); if (!canShare) { b1.innerHTML = canCopy ? 'Copy image' : 'Save image'; if (!canCopy) b2.hidden = true; } b1.disabled = b2.disabled = false; if (keyed()) b1.focus();
  const save = () => { share.download(blob, file.name); toast('Image saved'); }; b2.onclick = save;
  b1.onclick = async () => { try { if (canShare) await navigator.share({ files: [file], text: txt }); else if (canCopy) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Image copied. Paste it anywhere.'); } else save(); } catch (e) { if (e.name !== 'AbortError') save(); } };
  $('#cpTxt', d).onclick = async () => { toast(await copy(txt) ? 'Text copied' : 'Copying is blocked here. Select the text instead.'); };
  const mk = $('#mkClip', d); if (mk) mk.onclick = async () => {
    if (busy) return; busy = true; mk.disabled = true; try { const out = await share.recordClip(r, p => { mk.textContent = `Recording ${Math.round(p * 100)}%`; }, game.seek, game.tapFrames); if (!d.isConnected) return; const f = new File([out.blob], share.fileName(r) + '.' + out.ext, { type: out.blob.type }); let ok = false; try { ok = navigator.canShare && navigator.canShare({ files: [f] }); } catch (e) {}
      const vu = URL.createObjectURL(out.blob); $('.pv', d).innerHTML = '<video controls playsinline loop muted autoplay></video>'; $('video', d).src = vu; const old = d.cleanup; d.cleanup = d.onclose = () => { URL.revokeObjectURL(vu); old(); }; mk.disabled = false; mk.textContent = ok ? 'Share the clip' : 'Save the clip'; mk.onclick = async () => { if (ok) try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } share.download(out.blob, f.name); toast('Clip saved'); }; } catch (e) { console.warn('Clip failed', e); mk.textContent = 'Clip not available here'; } busy = false; };
  d.onclick = e => { if (e.target.closest('[data-x]')) close(); };
}
export async function copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { try { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch (er) { return false; } } }

// ---- free flight
const FF = { plane: 'a320', airport: 'kestrel', time: 'golden', wx: 'scattered', start: 'final', dir: 20, kt: 6, gust: 0, alt: 2500, dist: 6, spd: 0 };
const SPECS = {
  a320: { p: 'Holds the attitude you leave it in. The easiest one to land well.', s: { Handling: 'Steady', 'Approach speed': '140 kt', 'Engine response': 'About 4 s', Difficulty: 'Easy' } },
  a330: { p: 'The butter machine. Big, calm and heavy, with a long wing that settles gently onto the runway.', s: { Handling: 'Smooth, heavy', 'Approach speed': '140 kt', 'Engine response': 'About 4 s', Difficulty: 'Easy' } },
  b738: { p: 'Every movement is yours. Power pitches the nose up, and the long tail sits low.', s: { Handling: 'Heavy, direct', 'Approach speed': '142 kt', 'Engine response': 'About 4 s', Difficulty: 'Hard' } },
  c172: { p: 'Small, light and quick to react. The wind moves it around, so use your feet.', s: { Handling: 'Lively', 'Approach speed': '65 kt', 'Engine response': 'Immediate', Difficulty: 'Medium' } },
};
const STARTS = { short: ['Short final', 'One minute from the runway, already lined up.'], final: ['Final', 'The normal straight approach.'], long: ['Long final', 'Plenty of time to settle.'], turn: ['Turn to final', 'A 90° turn through the gates, then straight in.'], downwind: ['Downwind', 'Beside the runway, facing the other way. Turn back and land.'], runway: ['Take-off', 'Lined up on the runway. Fly a circuit, land, or go around as often as you like.'], air: ['In the air', 'Pick your own height, distance and speed. Flaps and gear are up.'] };
try { Object.assign(FF, JSON.parse(localStorage.getItem('butter-free')) || {}); } catch (e) {} for (const [k, ids, d] of [['plane', PLANE_IDS, 'a320'], ['airport', AIRPORT_IDS, 'kestrel'], ['time', TIME_IDS, 'golden'], ['wx', WEATHER_IDS, 'scattered'], ['start', Object.keys(STARTS), 'final']]) if (!ids.includes(FF[k])) FF[k] = d; for (const [k, a, b, d] of [['dir', -180, 180, 20], ['kt', 0, 50, 6], ['gust', 0, 30, 0], ['alt', 500, 6000, 2500], ['dist', 1, 12, 6], ['spd', -20, 80, 0]]) if (!(FF[k] >= a && FF[k] <= b)) FF[k] = d;
export function freeSetup(f = FF) {
  const jet = f.plane !== 'c172', env = makeEnv({ airport: f.airport, plane: f.plane, time: f.time, wx: f.wx, windRelDeg: f.dir, windKt: f.kt, gustKt: f.gust, turnDeg: 0, seed: 4242 }), kind = f.start === 'runway' || f.start === 'air' ? f.start : 'approach';
  const approach = { short: { turnDeg: 0, finalLen: jet ? 2400 : 1000 }, final: { turnDeg: 0 }, long: { turnDeg: 0, finalLen: jet ? 9000 : 4000 }, turn: { turnDeg: 90, turnSign: 1 }, downwind: { turnDeg: 180, turnSign: -1 }, runway: { turnDeg: 0, circuit: true, turnSign: -1 }, air: { turnDeg: 0 } }[f.start];
  return { env, opts: { daily: false, approach, spawn: kind === 'air' ? { kind, alt: f.alt / 3.28084, dist: f.dist * 1852, dSpd: f.spd } : { kind } } };
}
let shots = {};
export function free() {
  game.menu('attract'); const opt = (k, items) => `<div class="opts" role="group" data-ff="${k}">${items.map(([v, n]) => `<button data-v="${v}" aria-pressed="${v === FF[k]}">${n}</button>`).join('')}</div>`, sl = (k, n, a, b, st) => `<div class="sl"><label for="ff-${k}">${n}</label><input type="range" id="ff-${k}" min="${a}" max="${b}" step="${st}" value="${FF[k]}" data-r="${k}"><output></output></div>`;
  const s = show('free', `<section class="scr scroll panel in"><div class="shade" style="position:fixed"></div><header class="top"><button class="icon" data-go="home" aria-label="Back">${icon('back')}</button><h1>Free flight</h1></header><div class="body"><div class="planes" role="group" aria-label="Aircraft" data-ff="plane">${PLANE_IDS.map(id => `<button class="pl" data-v="${id}" aria-pressed="${FF.plane === id}"><div class="ph" data-ph="${id}"></div><div class="tx"><h3>${PLANES[id].name}</h3><p>${SPECS[id].p}</p><dl class="spec">${Object.entries(SPECS[id].s).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div></button>`).join('')}</div>
  <div class="set"><div class="f"><span>Airport</span>${opt('airport', AIRPORT_IDS.map(i => [i, AIRPORTS[i].name]))}<small id="d-airport"></small></div><div class="f"><span>Start from</span>${opt('start', Object.keys(STARTS).map(i => [i, STARTS[i][0]]))}<small id="d-start"></small><div id="airopts" class="f">${sl('alt', 'Height', 500, 6000, 100)}${sl('dist', 'Distance', 1, 12, 0.5)}${sl('spd', 'Speed', -20, 80, 5)}</div></div>
  <div class="f"><span>Weather</span>${opt('wx', WEATHER_IDS.map(i => [i, WEATHER[i].n]))}<small id="d-wx"></small></div><div class="f"><span>Time of day</span>${opt('time', TIME_IDS.map(i => [i, TIMES[i].n]))}</div>
  <div class="f"><span>Wind</span>${sl('kt', 'Strength', 0, 50, 1)}${sl('dir', 'Direction', -180, 180, 10)}${sl('gust', 'Gusts', 0, 30, 1)}<small id="d-wind"></small></div><div class="f"><span>Flying mode</span>${seg('level', Object.entries(LEVEL).map(([k, v]) => [k, v.n]), settings.level)}<small id="lvf">${LEVEL[settings.level].line}</small></div></div>
  </div><div class="stick"><div class="acts"><button class="btn go" id="ffgo">Start flying</button><button class="btn flat" id="calm">Calm and clear</button></div></div></section>`, { back: home, focus: '.pl[aria-pressed=true]' });
  const paint = () => { $$('[data-ff]', s).forEach(g => press(g, FF[g.dataset.ff])); $('#d-airport').textContent = AIRPORTS[FF.airport].line; $('#d-start').textContent = STARTS[FF.start][1]; $('#airopts').hidden = FF.start !== 'air'; const w = WEATHER[FF.wx]; $('#d-wx').textContent = `Visibility ${w.vis >= 10000 ? 'over 10 km' : (w.vis / 1000).toLocaleString('en-GB') + ' km'}${w.ceil ? `, cloud at ${Math.round(w.ceil * 3.28 / 50) * 50} ft` : ''}${w.wet ? ', wet runway' : ''}.`;
    const F = { alt: v => v.toLocaleString('en-GB') + ' ft', dist: v => v + ' nm', spd: v => Math.round((FF.plane === 'c172' ? 100 : 210) + v) + ' kt', kt: v => v + ' kt', gust: v => v ? '+' + v + ' kt' : 'None', dir: v => v === 0 ? 'Ahead' : Math.abs(v) === 180 ? 'Behind' : Math.abs(v) + '° ' + (v > 0 ? 'right' : 'left') }; $$('[data-r]', s).forEach(r => { r.value = FF[r.dataset.r]; r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%'); r.nextElementSibling.textContent = F[r.dataset.r](+r.value); });
    const x = Math.round(Math.abs(FF.kt * Math.sin(FF.dir * Math.PI / 180))), hw = Math.round(FF.kt * Math.cos(FF.dir * Math.PI / 180)); $('#d-wind').textContent = FF.kt ? `${windText(AIRPORTS[FF.airport].hdg, FF.dir, FF.kt, FF.gust)}: ${x} kt across, ${Math.abs(hw)} kt ${hw >= 0 ? 'headwind' : 'tailwind'}.` : 'Calm.'; try { localStorage.setItem('butter-free', JSON.stringify(FF)); } catch (e) {} };
  s.oninput = e => { const r = e.target; if (r.dataset.r) { FF[r.dataset.r] = +r.value; paint(); } };
  s.onclick = e => { nav(e); const b = e.target.closest('[data-v]'); if (b) { const g = b.closest('[data-ff]'); sfx.start(); sfx.tap(); if (g) { FF[g.dataset.ff] = b.dataset.v; if (g.dataset.ff === 'wx' && b.dataset.v === 'storm') { const jet = FF.plane !== 'c172'; FF.kt = Math.max(FF.kt, jet ? 36 : 22); FF.gust = Math.max(FF.gust, jet ? 20 : 11); } paint(); } else { set({ level: b.dataset.v }); press(b.parentNode, b.dataset.v); $('#lvf').textContent = LEVEL[b.dataset.v].line; } } if (e.target.closest('#calm')) { Object.assign(FF, { wx: 'clear', kt: 0, gust: 0, time: 'morning' }); paint(); } if (e.target.closest('#ffgo')) flyFree(); }; paint();
  // aircraft portraits, taken in whatever scenery is loaded
  const put = id => { const h = $(`[data-ph="${id}"]`, s); if (h && shots[id]) h.replaceWith(shots[id]); }; for (const id of PLANE_IDS) shots[id] ? put(id) : later(() => { try { shots[id] = game.portrait(id); put(id); } catch (e) { console.warn(e); } }, 120 + PLANE_IDS.indexOf(id) * 160);
}
export async function flyFree() {  sfx.start(); wake(true); const { env, opts } = freeSetup(); await covered('Heading to ' + env.ap.name, p => game.prepare(env, opts, p)); game.begin(settings.level); flight(); }

// ---- statistics
function statsScreen() {
  reload(); const s = show('stats', `<section class="scr scroll panel in"><div class="shade" style="position:fixed"></div><header class="top"><button class="icon" data-go="home" aria-label="Back">${icon('back')}</button><h1>Your landings</h1></header><div class="body" id="sb"></div></section>`, { back: home, focus: '[data-go=home]' }); s.addEventListener('click', nav);
  const draw = () => statsView($('#sb'), summary(rec.data, today.key), rec.data, today.key, { backup() { share.download(new Blob([JSON.stringify(rec.data)], { type: 'application/json' }), `butter-backup-${today.key}.json`); }, async restore(file) { try { const j = JSON.parse(await file.text()); if (!j || !j.days || !j.dev) throw 0; const n = Object.keys(rec.data.days).length; rec.data = merge(rec.data, sanitize(j)); persist(); draw(); toast(`Backup added, ${Object.keys(rec.data.days).length - n} new days`); } catch (e) { toast('That file is not a Butter backup'); } } }); draw();
}
export function back() { if (dialogs.length) { if (!dialogs[dialogs.length - 1].locked) close(); } else if (current === 'fly') pause(); else if (backTo) { sfx.tap(); backTo(); } }
export function tickClock() { const c = $('#cd'); if (c) c.textContent = countdown(); }
export const busy = () => dialogs.length > 0; void shortDate;
