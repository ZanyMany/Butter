// Start-up and wiring.
import * as stage from './world/stage.js';
import * as sim from './core/sim.js';
import * as game from './game.js';
import { G, on } from './game.js';
import { input, release, padLost } from './input.js';
import { settings, set, today } from './state.js';
import { dateKey } from './core/challenge.js';
import * as scr from './ui/screens.js';
import * as hud from './ui/hud.js';
import { tutorial } from './tutorial.js';
import { $, $$, toast } from './ui/dom.js';
import { sfx, buzz } from './audio.js';

document.body.dataset.input = input.device;
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => game.skipCrash(), true);
addEventListener('keydown', e => { if (/^(Tab|Arrow|Enter)/.test(e.code)) document.body.classList.add('keyed'); }, true); addEventListener('pointerdown', () => document.body.classList.remove('keyed'), true); hud.build();
on.result = r => scr.result(r); on.frame = dt => tutorial.frame(dt);
input.act = (a, e) => {
  const c = sim.ctl; if (a === 'pause') scr.pause(); else if (a === 'back') scr.back(); else if (a === 'menukey') { if (e.code === 'Escape' || (e.code === 'KeyP' && scr.current === 'fly' && scr.busy())) { e.preventDefault(); scr.back(); } else if ((e.code === 'Enter' || e.code === 'Space') && document.activeElement === document.body) { const g = $('.dlg .go') || $('#ui .go'); if (g) { e.preventDefault(); g.click(); } } else if (e.code === 'KeyR' && scr.current === 'result' && !scr.busy()) scr.retry(); }
  else if (a === 'skip') game.skipCrash(); else if (a === 'detent') { sfx.detent(); buzz(6, 0.15); } else if (a === 'focus') { const box = $$('.dlg').pop() || $('#ui'), l = $$('button:not([disabled]),input,summary', box).filter(x => x.offsetParent), i = l.indexOf(document.activeElement); if (l.length) { const n = i < 0 ? l.find(x => x.classList.contains('go')) || l[0] : l[(i + e + l.length) % l.length]; n.focus(); n.scrollIntoView({ block: 'nearest' }); } } else if (a === 'side') { const f = document.activeElement; if (f && f.type === 'range') { f[e > 0 ? 'stepUp' : 'stepDown'](f.max > 20 && !(f.step > 1) ? 5 : 1); f.dispatchEvent(new Event('input', { bubbles: true })); } else input.act('focus', e); } else if (a === 'press') { const f = document.activeElement; if (f && f !== document.body) f.click(); }
  else if (game.live()) { if (a === 'mouse') { set({ mouse: !settings.mouse }); sim.ctl.sx = sim.ctl.sy = 0; release(); toast(settings.mouse ? 'Mouse steering on' : 'Mouse steering off'); } else if (a === 'retry') scr.retry(); else if (a === 'view') game.toggleView(); else if (a === 'at') game.setAT(!c.at); else if (a === 'atOff') game.setAT(false); else if (a === 'gear') game.gear(); else if (a === 'flapDown') game.flap(1); else if (a === 'flapUp') game.flap(-1); }
};
addEventListener('gamepadconnected', () => toast('Controller connected')); addEventListener('gamepaddisconnected', e => { const f = padLost(e.gamepad.index); toast('Controller disconnected'); if (f) scr.pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) scr.pause(); else newDay(); });
addEventListener('resize', () => { stage.resize(); if (G.result && G.result.redraw && scr.current === 'result') G.result.redraw(); });
function newDay() { scr.tickClock(); if (dateKey() !== today.key && scr.current === 'brief' && !scr.busy()) scr.home(); }
setInterval(newDay, 20000);
function fail(h, t) { const l = $('.load'); $('#cover').classList.remove('off'); l.innerHTML = `<b style="font-size:26px;font-stretch:100%">${h}</b><p style="margin-top:12px">${t}</p>`; }

(async () => {
  if (!globalThis.THREE) return fail('Butter could not load', 'Check your connection and reload the page.');
  try { stage.init($('#view')); } catch (e) { console.error(e); return fail('This browser cannot show 3D graphics', 'Turn on hardware acceleration, or try another browser.'); }
  $('#view').addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The graphics stopped', 'Reload the page to carry on. Your results are saved.'); });
  stage.setQuality(settings.quality); try { await Promise.all(['700 20px B612', '400 20px B612', '800 60px Archivo'].map(f => document.fonts.load(f))); } catch (e) {}
  today.refresh(); if (location.search.includes('debug')) window.__b = { sim, stage, game, G, scr, sfx, input, settings, tutorial, today };
  await scr.home(); try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  let last = performance.now(); const hold = () => window.__hold; (function loop(t) { requestAnimationFrame(loop); if (hold()) { last = t; return; } const dt = Math.min(0.1, Math.max(0, (t - last) / 1000)); last = t; game.frame(dt); })(last);
})().catch(e => { console.error(e); fail('Something went wrong while loading', 'Reload the page to try again.'); });
