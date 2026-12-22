// Sound. Real CC0 recordings from Freesound (credits in the README), a few synthesized layers where no clip fits, spoken callouts,
// and the interface sounds. Four buses (engines, effects, voice, interface) under one master level.
import { clamp } from './core/math.js';
import * as sim from './core/sim.js';
import * as stage from './world/stage.js';
import { settings, onSettings } from './state.js';

let voice = null;
const synth = () => { try { return window.speechSynthesis; } catch (e) { return null; } };
export function say(t, cut) {
  try {
    const s = synth(), v = settings.sound ? settings.vol.master * settings.vol.voice : 0; if (!s) return; if (cut) s.cancel(); if (v < 0.02) return;
    const u = new SpeechSynthesisUtterance(t); u.rate = 1.1; u.pitch = 0.55; u.volume = v; u.lang = 'en-US';
    if (!voice) voice = s.getVoices().find(x => /en(-|_)(US|GB)/i.test(x.lang)) || null; if (voice) u.voice = voice; s.speak(u);
  } catch (e) {}
}
export const hush = () => { try { synth().cancel(); } catch (e) {} };
const NUMW = { 1000: 'one thousand', 500: 'five hundred', 400: 'four hundred', 300: 'three hundred', 200: 'two hundred', 100: 'one hundred', 50: 'fifty', 40: 'forty', 30: 'thirty', 20: 'twenty', 10: 'ten' };
export const callout = n => say(NUMW[n], true);
export function buzz(ms, strong = 0.5) { if (!settings.haptics) return; try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} try { for (const p of navigator.getGamepads()) if (p && p.vibrationActuator) p.vibrationActuator.playEffect('dual-rumble', { duration: [].concat(ms)[0] * 2, strongMagnitude: strong, weakMagnitude: strong * 0.6 }); } catch (e) {} }

const CLIPS = ['eng_ext', 'eng_int', 'prop_hi', 'prop_lo', 'prop_ext', 'fan', 'fan_up', 'switch', 'beep', 'chime', 'gear', 'flaps', 'touch', 'rollout'];
export const sfx = {
  ctx: null, buf: {}, loops: {}, ready: false, wantBoot: false, dist: 0,
  start() {
    if (this.ctx) { this.wake(); return; }
    try {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {} // iOS: play even with the ring switch on silent
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 3.5; comp.connect(c.destination);
      this.out = c.createGain(); this.out.gain.value = 0; this.out.connect(comp); this.ui = c.createGain(); this.ui.connect(comp); this.comp = comp;
      this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 20000; this.cabin.connect(this.out);
      this.engB = c.createGain(); this.engB.connect(this.cabin); this.fx = c.createGain(); this.fx.connect(this.cabin); this.levels();
      const nb = (len, brown) => { const b = c.createBuffer(1, c.sampleRate * len, c.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w * 0.5; } return b; };
      const loopN = (buf, type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.fx); s.start(); return { f: fl, g }; };
      this.white = nb(2, false); this.brown = nb(3, true);
      this.wind = loopN(this.white, 'bandpass', 800, 0.5);
      this.roll = loopN(this.brown, 'lowpass', 170, 1);          // airframe rumble through the gear
      this.tyre = loopN(this.white, 'bandpass', 400, 0.8);         // tyre roar: pitch rises with ground speed
      this.brk = loopN(this.brown, 'bandpass', 110, 2.2);          // carbon brakes groan + anti-skid pulsing
      this.gearR = loopN(this.brown, 'lowpass', 140, 0.7);         // gear and doors in the airflow
      this.buffet = loopN(this.brown, 'lowpass', 70, 0.7);         // speedbrake / turbulence buffet
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 1100; const og = c.createGain(); og.gain.value = 0; o.connect(og).connect(this.fx); o.start(); this.tone = { o, g: og };
      // instrument gyro: a clean, soft whine (sine + a quiet octave), no electrical buzz
      const gy = c.createOscillator(), gy2 = c.createOscillator(), gg = c.createGain(); gy.type = gy2.type = 'sine'; gy.frequency.value = 60; gy2.frequency.value = 120;
      const g2 = c.createGain(); g2.gain.value = 0.25; gy.connect(gg); gy2.connect(g2).connect(gg); gg.gain.value = 0; gg.connect(this.engB); gy.start(); gy2.start(); this.gyro = { o: gy, o2: gy2, g: gg };
      const sh = c.createOscillator(); sh.type = 'square'; sh.frequency.value = 26; const sf = c.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 300; const sg = c.createGain(); sg.gain.value = 0; sh.connect(sf).connect(sg).connect(this.fx); sh.start(); this.shaker = { g: sg };
      const dec = ab => new Promise((res, rej) => { const p = c.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
      Promise.all(CLIPS.map(n => fetch(new URL('../snd/' + n + '.mp3', import.meta.url)).then(r => r.arrayBuffer()).then(dec).then(b => { this.buf[n] = b; }).catch(() => {})))
        .then(() => {
          for (const n of ['eng_ext', 'eng_int', 'prop_hi', 'prop_lo', 'prop_ext', 'fan']) {
            if (!this.buf[n]) continue;
            const s = c.createBufferSource(); s.buffer = this.buf[n]; s.loop = true;
            const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 20000;
            const g = c.createGain(); g.gain.value = 0; s.connect(f).connect(g).connect(this.engB); s.start(0, Math.random() * this.buf[n].duration);
            this.loops[n] = { s, f, g };
          }
          this.ready = true; if (this.wantBoot) this.boot();
        });
    } catch (e) { this.ctx = null; }
  },
  reset() { this.dist = 0; this.lastSpl = 0; this.lastRev = 0; },
  pan(x) { return clamp(x / 4, -1, 1) * (stage.view.cockpit ? 0.35 : 0.7); },
  out2(pan) { const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null; if (!p) return this.fx; p.pan.value = pan || 0; p.connect(this.fx); return p; },
  burst(type, f, q, dur, gain, pan, t0 = 0) { // filtered noise hit (tyre scrub, clicks, whooshes)
    const c = this.ctx, t = c.currentTime + t0, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.white; s.playbackRate.value = 0.9 + Math.random() * 0.2; fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + Math.min(0.012, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(this.out2(pan)); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  },
  thump(f0, f1, dur, gain, pan, t0 = 0) { // low sine knock (strut, joints)
    const c = this.ctx, t = c.currentTime + t0, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(Math.max(0.0002, gain), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out2(pan)); o.start(t); o.stop(t + dur + 0.02);
  },
  wheel(i, nose, slip, sink, x) { // a tyre meets the runway: scrub chirp from spin-up, strut thump from the sink rate
    if (!this.ctx || !this.white) return;
    const small = sim.P.kind === 'prop', pn = this.pan(x), k = clamp(sink / 2.5, 0.06, 1) * (nose ? 0.5 : 1) * (small ? 0.45 : 1);
    const sq = clamp(slip / 55, 0, 1) * (nose ? 0.3 : 0.75) * (small ? 0.5 : 1);
    if (sq > 0.03) { this.burst('bandpass', (small ? 2600 : 1700) + Math.random() * 500, 5, 0.1 + slip / 500, sq * 0.5, pn); this.burst('bandpass', 900 + Math.random() * 200, 2, 0.16, sq * 0.25, pn, 0.01); }
    this.thump(small ? 110 : 68, small ? 55 : 32, 0.22, k * 0.5, pn);
    if (!nose) this.play('touch', (0.25 + k * 0.6) * (small ? 0.4 : 0.85), 0, (small ? 1.5 : 0.92) + Math.random() * 0.12, this.out2(pn));
  },
  joint(i, gs, nose, x) { // a slab joint under one axle: nose then mains give the classic "da-dum"
    if (!this.ctx || !this.white) return;
    const k = clamp(gs / 70, 0, 1) * (sim.P.kind === 'prop' ? 0.5 : 1) * (nose ? 0.75 : 1), pn = this.pan(x);
    this.thump(nose ? 75 : 58, 36, 0.08, k * 0.16, pn); this.burst('lowpass', 500, 0.7, 0.05, k * 0.08, pn);
  },
  clLight(gs) { if (!this.ctx || !this.white) return; const k = clamp(gs / 60, 0, 1); this.thump(150, 85, 0.05, k * 0.09, 0); this.burst('bandpass', 1100, 3, 0.03, k * 0.06, 0); },
  play(n, gain = 1, t0 = 0, rate = 1, dest) {
    if (!this.ctx || !this.buf[n]) return;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = gain;
    s.connect(g).connect(dest || this.fx); s.start(c.currentTime + t0);
  },
  boot() { // battery master + avionics power-up: switch clicks, gyro spinning up, avionics fan ramping, two beeps
    if (!this.ctx) return;
    if (!this.ready) { this.wantBoot = true; return; }
    this.wantBoot = false;
    const c = this.ctx, t = c.currentTime, L = this.loops;
    for (const n of ['eng_ext', 'eng_int', 'prop_hi', 'prop_lo', 'prop_ext']) if (L[n]) { L[n].g.gain.cancelScheduledValues(t); L[n].g.gain.setValueAtTime(0, t); }
    if (L.fan) { L.fan.g.gain.cancelScheduledValues(t); L.fan.g.gain.setValueAtTime(0, t); }
    this.engHold = t + 0.9;
    this.play('switch', 0.9, 0); this.play('switch', 0.7, 0.18, 0.92);
    const G = this.gyro; // spin-up: 60 Hz to ~520 Hz over about 3 s, then settles quietly
    G.o.frequency.cancelScheduledValues(t); G.o2.frequency.cancelScheduledValues(t); G.g.gain.cancelScheduledValues(t);
    G.o.frequency.setValueAtTime(60, t + 0.2); G.o.frequency.exponentialRampToValueAtTime(520, t + 3.2);
    G.o2.frequency.setValueAtTime(120, t + 0.2); G.o2.frequency.exponentialRampToValueAtTime(1040, t + 3.2);
    G.g.gain.setValueAtTime(0.0001, t + 0.2); G.g.gain.exponentialRampToValueAtTime(0.035, t + 1.2); G.g.gain.setTargetAtTime(0.012, t + 3.2, 1.5);
    this.play('fan_up', 0.45, 0.3);
    if (L.fan) L.fan.g.gain.setTargetAtTime(0.05, t + 5.5, 1.0);
    this.play('switch', 0.6, 0.7, 1.05); this.play('beep', 0.4, 1.5); this.play('beep', 0.4, 1.72);
    this.play('chime', 0.22, 2.6); // the only chime: once, when the systems come up
  },
  touch(k, crab) { if (this.ctx && sim.P.kind !== 'prop') this.play('rollout', 0.5 + k * 0.3, 0.12); }, // per-wheel hits come from wheel()
  detent() { this.play('switch', 0.16, 0, 1.5); }, // a lever dropping into its notch
  clunk() { this.play('switch', 0.7); },
  gearMove() { this.play('switch', 0.7); this.play('gear', 0.8, 0.25); },
  flapMove() { this.play('switch', 0.7); this.play('flaps', 0.55, 0.15); },
  set(a, live, level = 1) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    this.out.gain.setTargetAtTime(settings.sound ? settings.vol.master * level : 0, t, 0.08);
    const k = (node, v, tc = 0.12) => node.g.gain.setTargetAtTime(live ? v : 0, t, tc);
    const n = clamp((a.n1 - 20) / 80, 0, 1), cockpit = stage.view.mode === 'fly' && stage.view.cockpit, L = this.loops;
    this.cabin.frequency.setTargetAtTime(cockpit ? 5000 : 20000, t, 0.2);
    if (this.ready && t > (this.engHold || 0) && sim.P.kind === 'prop') {
      for (const nn of ['eng_ext', 'eng_int']) if (L[nn]) k(L[nn], 0, 0.2);
      const r = n; // throttle / rpm fraction
      if (L.prop_lo) { k(L.prop_lo, (cockpit ? 0.8 : 0.3) * (1 - r) + 0.05, 0.2); L.prop_lo.s.playbackRate.setTargetAtTime(0.75 + 0.45 * r, t, 0.25); }
      if (L.prop_hi) { k(L.prop_hi, (cockpit ? 0.85 : 0.35) * r, 0.2); L.prop_hi.s.playbackRate.setTargetAtTime(0.82 + 0.2 * r, t, 0.25); }
      if (L.prop_ext) { k(L.prop_ext, (cockpit ? 0.05 : 0.6) * (0.3 + 0.7 * r), 0.2); L.prop_ext.s.playbackRate.setTargetAtTime(0.75 + 0.4 * r, t, 0.25); }
    } else if (this.ready && t > (this.engHold || 0)) {
      for (const nn of ['prop_hi', 'prop_lo', 'prop_ext']) if (L[nn]) k(L[nn], 0, 0.2);
      if (L.eng_ext) { k(L.eng_ext, (cockpit ? 0.12 : 0.75) * (0.35 + 0.65 * n) + a.rev * 0.45, 0.25); L.eng_ext.s.playbackRate.setTargetAtTime(0.72 + 0.5 * n + a.rev * 0.08, t, 0.4); L.eng_ext.f.frequency.setTargetAtTime(cockpit ? 900 : 1800 + 9000 * n, t, 0.3); }
      if (L.eng_int) { k(L.eng_int, (cockpit ? 0.85 : 0.3) * (0.5 + 0.5 * n) + a.rev * 0.3, 0.25); L.eng_int.s.playbackRate.setTargetAtTime(0.85 + 0.3 * n, t, 0.4); }
    }
    const v = a.Vias / 75;
    k(this.wind, v * v * (cockpit ? 0.02 : 0.03) + a.gearPos * 0.015 + a.spl * 0.04);
    this.wind.f.frequency.setTargetAtTime(500 + v * 500, t, 0.4);
    const gs = Math.hypot(a.vel.x, a.vel.z), gk = clamp(gs / 70, 0, 1), grass = a.onGround && !a.surf[1], big = sim.P.kind === 'jet';
    k(this.roll, a.onGround ? gk * (grass ? 0.65 : 0.38) : 0, 0.04);
    k(this.tyre, a.onGround ? Math.pow(gk, 1.2) * (grass ? 0.06 : 0.16) * (big ? 1 : 0.5) : 0, 0.05); this.tyre.f.frequency.setTargetAtTime(220 + gs * 9, t, 0.1);
    const brake = a.onGround ? ((a.brakeIn ?? sim.ctl.brake) || a.abrakeCmd || 0) * clamp(gs / 30, 0, 1) : 0;
    k(this.brk, brake * (big ? 0.5 : 0.2) * ((t * 11) % 1 < 0.5 ? 1 : 0.6), 0.02);
    k(this.gearR, !a.onGround ? a.gearPos * v * v * (cockpit ? 0.05 : 0.025) * (big ? 1 : 0.3) : 0, 0.2);
    k(this.buffet, a.spl * v * v * 0.07 + (!a.onGround ? sim.env.turb * v * clamp(Math.abs(sim.TS[2]) + Math.abs(sim.TS[3]), 0, 2) * 0.03 : 0), 0.08);
    if (live && a.spl > 0.05 && this.lastSpl <= 0.05) { this.play('switch', 0.7, 0, 0.55); this.burst('lowpass', 600, 0.7, 0.9, 0.12, 0); } // ground spoilers pop up
    if (live && a.rev > 0.05 && this.lastRev <= 0.05) { this.play('switch', 0.8, 0, 0.45); this.play('gear', 0.35, 0.05, 1.4); } // reverser sleeves unlock and run
    if (live && a.rev < 0.95 && this.lastRev >= 0.95) this.play('switch', 0.6, 0, 0.5);
    this.lastSpl = a.spl; this.lastRev = a.rev;
    k(this.shaker, a.stallW ? 0.07 : 0, 0.03);
    if (sim.warnText === 'STALL' && live && stage.view.mode === 'fly') { this.tone.o.frequency.setValueAtTime((t * 6 % 1) < 0.5 ? 1100 : 0.01, t); k(this.tone, 0.035, 0.01); } else k(this.tone, 0, 0.04);
  }
};
Object.assign(sfx, {
  levels() { if (!this.ctx) return; const t = this.ctx.currentTime, v = settings.vol, on = settings.sound ? 1 : 0; this.engB.gain.setTargetAtTime(v.engine, t, 0.05); this.fx.gain.setTargetAtTime(v.effects, t, 0.05); this.ui.gain.setTargetAtTime(on * v.master * v.ui, t, 0.03); },
  wake() { const c = this.ctx; if (c && c.state !== 'running' && !document.hidden) { const p = c.resume(); if (p && p.catch) p.catch(() => {}); } }, // iOS reports "interrupted" after a call or a lock
  note(f, { t0 = 0, dur = 0.5, gain = 0.1, type = 'sine', to = 0, cut = 0 } = {}) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + t0, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); let n = o; if (cut) { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = cut; n = o.connect(q); } n.connect(g).connect(this.ui); o.start(t); o.stop(t + dur + 0.05);
  },
  tap() { this.note(520, { dur: 0.05, gain: 0.05, to: 380, type: 'triangle' }); },
  open() { this.note(300, { dur: 0.16, gain: 0.05, to: 460, type: 'triangle' }); },
  tick(k) { this.note(330 + k * 420, { dur: 0.045, gain: 0.028, type: 'triangle' }); },
  row(k) { this.note(392 + k * 260, { dur: 0.22, gain: 0.05 }); this.note((392 + k * 260) * 2, { dur: 0.12, gain: 0.015 }); },
  gate(hit) { if (hit) { this.note(660, { dur: 0.14, gain: 0.045 }); this.note(990, { dur: 0.2, gain: 0.03, t0: 0.06 }); } else this.note(240, { dur: 0.14, gain: 0.03 }); },
  // one short figure per class of landing, from a warm open chord down to two low notes
  sting(id) {
    const chord = (fs, step, dur, gain, type = 'sine') => fs.forEach((f, i) => { this.note(f, { t0: i * step, dur, gain, type }); this.note(f * 2.003, { t0: i * step, dur: dur * 0.5, gain: gain * 0.22 }); });
    if (id === 'butter') { chord([196, 293.7, 392, 493.9, 587.3, 880], 0.085, 2.6, 0.075); chord([1174.7, 1480, 1760], 0.11, 1.4, 0.018); } else if (id === 'greaser') chord([196, 293.7, 392, 493.9], 0.09, 1.7, 0.07); else if (id === 'solid') chord([220, 329.6, 440], 0.1, 1.1, 0.065);
    else if (id === 'firm') chord([174.6, 261.6], 0.12, 0.8, 0.07, 'triangle'); else if (id === 'survived') chord([196, 155.6], 0.2, 0.9, 0.07, 'triangle'); else this.note(98, { dur: 1.3, gain: 0.09, type: 'triangle', to: 62, cut: 400 });
  },
});
onSettings(() => { sfx.levels(); if (!settings.sound) hush(); });
document.addEventListener('visibilitychange', () => { if (!sfx.ctx) return; if (document.hidden) { hush(); sfx.ctx.suspend(); } else sfx.wake(); });
for (const e of ['pointerup', 'touchend', 'keydown']) addEventListener(e, () => sfx.wake(), { passive: true, capture: true });
