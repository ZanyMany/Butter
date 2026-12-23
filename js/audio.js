// Sound. Real CC0 recordings from Freesound (credits in the README), a few synthesized layers where no clip fits, spoken callouts,
// and the interface sounds. Four buses (engines, effects, voice, interface) under one master level.
import { clamp } from './core/math.js';
import * as sim from './core/sim.js';
import * as stage from './world/stage.js';
import { settings, onSettings } from './state.js';

// Spoken lines are clips played through the same mixer. The browser's own speech is never used: on phones it can take the
// audio session away from the game and leave everything else silent.
const LINES = { retard: 'retard', STALL: 'stall', 'PULL UP': 'pullup', 'SINK RATE': 'sink', 'TOO LOW · GEAR': 'gear', 'OVERSPEED · FLAPS': 'flaps', 'BANK ANGLE': 'bank', GLIDESLOPE: 'glide' };
export function say(k, cut) { sfx.speak('v_' + (LINES[k] || k), cut); }
export const hush = () => sfx.quiet();
export const callout = n => say(n, true);
export function buzz(ms, strong = 0.5) { if (!settings.haptics) return; try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} try { for (const p of navigator.getGamepads()) if (p && p.vibrationActuator) p.vibrationActuator.playEffect('dual-rumble', { duration: [].concat(ms)[0] * 2, strongMagnitude: strong, weakMagnitude: strong * 0.6 }); } catch (e) {} }

const CLIPS = ['eng_ext', 'eng_int', 'prop_hi', 'prop_lo', 'prop_ext', 'fan', 'fan_up', 'switch', 'beep', 'chime', 'gear', 'flaps', 'touch', 'rollout', ...[1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10].map(n => 'v_' + n), ...Object.values(LINES).map(n => 'v_' + n)];
const phone = () => { try { return matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } };
// Ask a parameter to glide to a value. Called every frame, so it only bothers the audio engine when something changed.
function aim(p, v, t, tc) { const d = Math.abs(v - p.aimV), dt = t - p.aimT; if (dt >= 0 && dt < 0.25 && (d <= Math.abs(v) * 0.01 || dt < 0.03)) return; p.aimV = v; p.aimT = t; p.setTargetAtTime(v, t, tc); }
export const sfx = {
  ctx: null, buf: {}, loops: {}, ready: false, wantBoot: false, dist: 0,
  start() {
    if (this.ctx) { this.wake(); return; }
    try {
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {} // iOS: play even with the ring switch on silent
      const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)(); c.onstatechange = () => this.wake();
      if (!navigator.audioSession && phone()) this.unmute(); this.wake(); const s0 = c.createBufferSource(); s0.buffer = c.createBuffer(1, 1, 22050); s0.connect(c.destination); s0.start(0); // unlocks the output inside the tap
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -9; comp.ratio.value = 2.5; comp.knee.value = 12; comp.attack.value = 0.006; comp.release.value = 0.22;
      const lim = c.createDynamicsCompressor(); lim.threshold.value = -2.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08; comp.connect(lim).connect(c.destination); this.lim = lim; // loud touchdowns stay clean
      this.out = c.createGain(); this.out.gain.value = 0; this.out.connect(comp); this.ui = c.createGain(); this.ui.connect(comp); this.comp = comp;
      this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 20000; this.dk = c.createGain(); this.cabin.connect(this.dk).connect(this.out); // dk dips under spoken callouts
      this.engB = c.createGain(); this.engD = c.createGain(); this.engB.connect(this.engD).connect(this.cabin); this.fx = c.createGain(); this.fx.connect(this.cabin); 
      this.vo = c.createGain(); this.vo.connect(comp); this.levels();
      // Phone speakers play almost nothing below 400 Hz, where most of an aircraft lives. This adds the overtones of the low end, so it is heard as well as felt.
      const lo = c.createBiquadFilter(), hot = c.createGain(), sh0 = c.createWaveShaper(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), eg = this.over = c.createGain(), cv = new Float32Array(1025);
      for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; cv[i] = Math.tanh(x * 2.6 + 0.35) - Math.tanh(0.35); } lo.type = 'lowpass'; lo.frequency.value = 420; hot.gain.value = 1.5; sh0.curve = cv; hp.type = 'highpass'; hp.frequency.value = 380; lp.type = 'lowpass'; lp.frequency.value = 3400; eg.gain.value = phone() ? 0.85 : 0.22;
      this.cabin.connect(lo).connect(hot).connect(sh0).connect(hp).connect(lp).connect(eg).connect(this.dk);
      // two small spaces: a tight cabin and open tarmac, so knocks and clicks sit somewhere instead of in a void
      const space = (len, damp, wet, from, to) => { const n = Math.floor(c.sampleRate * len), b = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { const t = i / n; l += ((Math.random() * 2 - 1) - l) * (1 - damp * (0.4 + 0.6 * t)); d[i] = l * Math.pow(1 - t, 3.2); } } const v = c.createConvolver(), g = c.createGain(); v.buffer = b; g.gain.value = wet; from.connect(v).connect(g).connect(to); return g; };
      this.room = space(0.24, 0.75, 0.3, this.fx, this.cabin); this.field = space(1.5, 0.92, 0, this.fx, this.cabin); space(1.1, 0.6, 0.16, this.ui, comp);
      const nb = (len, brown) => { const b = c.createBuffer(1, c.sampleRate * len, c.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w * 0.5; } return b; };
      const loopN = (buf, type, f, q) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.fx); s.start(); return { f: fl, g }; };
      this.white = nb(2, false); this.brown = nb(3, true);
      this.wind = loopN(this.white, 'bandpass', 800, 0.5);
      this.windL = loopN(this.brown, 'lowpass', 220, 0.6);         // the weight under the hiss
      const drops = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), dd = drops.getChannelData(0); for (let k = 0; k < 900; k++) { const at = Math.floor(Math.random() * dd.length), a = Math.pow(Math.random(), 3) * 0.9, n = 60 + Math.random() * 260, f = 0.15 + Math.random() * 0.5; for (let i = 0; i < n; i++) dd[(at + i) % dd.length] += a * Math.exp(-i / n * 5) * Math.sin(i * f); }
      this.rain = loopN(this.white, 'highpass', 3200, 0.4); this.drops = loopN(drops, 'lowpass', 5200, 0.3); // rain in the air, and drops on the skin and glass
      this.roll = loopN(this.brown, 'lowpass', 170, 1);          // airframe rumble through the gear
      this.tyre = loopN(this.white, 'bandpass', 400, 0.8);         // tyre roar: pitch rises with ground speed
      this.brk = loopN(this.brown, 'bandpass', 110, 2.2);          // carbon brakes groan + anti-skid pulsing
      this.gearR = loopN(this.brown, 'lowpass', 140, 0.7);         // gear and doors in the airflow
      this.buffet = loopN(this.brown, 'lowpass', 70, 0.7);         // speedbrake / turbulence buffet
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 1100; const og = c.createGain(), of = c.createBiquadFilter(); of.type = 'bandpass'; of.frequency.value = 1500; of.Q.value = 1.4; og.gain.value = 0; o.connect(of).connect(og).connect(this.fx); o.start(); this.tone = { o, g: og };
      // instrument gyro: a clean, soft whine (sine + a quiet octave), no electrical buzz
      const gy = c.createOscillator(), gy2 = c.createOscillator(), gg = c.createGain(); gy.type = gy2.type = 'sine'; gy.frequency.value = 60; gy2.frequency.value = 120;
      const g2 = c.createGain(); g2.gain.value = 0.25; gy.connect(gg); gy2.connect(g2).connect(gg); gg.gain.value = 0; gg.connect(this.engB); gy.start(); gy2.start(); this.gyro = { o: gy, o2: gy2, g: gg };
      const wh = c.createOscillator(), wf = c.createBiquadFilter(), wg = c.createGain(); wh.type = 'triangle'; wh.frequency.value = 900; wf.type = 'bandpass'; wf.Q.value = 1.2; wg.gain.value = 0; wh.connect(wf).connect(wg).connect(this.engB); wh.start(); this.whine = { o: wh, f: wf, g: wg }; // fan blades passing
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
  unmute() { // older iPhones silence web audio with the ring switch unless a media element is playing
    try { const n = 4000, b = new DataView(new ArrayBuffer(44 + n)), w = (o, t) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); }; w(0, 'RIFF'); b.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); w(36, 'data'); b.setUint32(40, n, true); for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
      const a = this.el = new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' }))); a.loop = true; a.setAttribute('playsinline', ''); const p = a.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  },
  quiet() { if (this.talk) { try { this.talk.stop(); } catch (e) {} this.talk = null; } },
  speak(n, cut) {
    const c = this.ctx, b = this.buf[n]; if (!c || !b) return; const t = c.currentTime; if (this.talk && !cut && t < this.talkEnd) return; this.quiet();
    const s = this.talk = c.createBufferSource(); s.buffer = b; s.connect(this.vo); s.start(t); this.talkEnd = t + b.duration; this.duck(b.duration);
  },
  reset() { this.dist = 0; this.lastSpl = 0; this.lastRev = 0; this.gearWas = this.flapWas = null; this.bolt = 0; },
  duck(sec) { if (!this.dk) return; const g = this.dk.gain, t = this.ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(0.62, t, 0.05); g.setTargetAtTime(1, t + sec, 0.25); },
  squeal(f, dur, gain, pan, t0 = 0) { // rubber gripping: noise through two tight resonances that slide down as the wheel catches up, chattering as it slips and grips
    const c = this.ctx, t = c.currentTime + t0, g = c.createGain(), n = c.createBufferSource(), am = c.createGain(), lf = c.createOscillator(), ld = c.createGain(); n.buffer = this.white; am.gain.value = 0.62; lf.type = 'triangle'; lf.frequency.setValueAtTime(74, t); lf.frequency.linearRampToValueAtTime(128, t + dur); ld.gain.value = 0.38; lf.connect(ld).connect(am.gain);
    for (const [m, q, v] of [[1, 16, 5], [1.93, 12, 2.6], [0.55, 5, 1.6]]) { const b = c.createBiquadFilter(), bg = c.createGain(); b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f * m * 1.12, t); b.frequency.exponentialRampToValueAtTime(f * m * 0.74, t + dur); bg.gain.value = v; n.connect(b).connect(bg).connect(am); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.007); g.gain.setValueAtTime(Math.max(0.0002, gain), t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); am.connect(g).connect(this.out2(pan)); n.start(t, Math.random()); lf.start(t); n.stop(t + dur + 0.05); lf.stop(t + dur + 0.05);
  },
  body(k, small, pan, t0 = 0) { // the airframe taking the load: struts, then the fuselage ringing in its own low modes
    const c = this.ctx, t = c.currentTime + t0, out = this.out2(pan); for (const [f, d, v] of small ? [[118, 0.16, 0.5], [196, 0.12, 0.45], [335, 0.09, 0.32], [610, 0.05, 0.16]] : [[52, 0.42, 0.6], [88, 0.3, 0.55], [147, 0.22, 0.5], [236, 0.15, 0.42], [392, 0.1, 0.24]]) { const o = c.createOscillator(), g = c.createGain(), ff = f * (0.96 + Math.random() * 0.08); o.frequency.setValueAtTime(ff * 1.25, t); o.frequency.exponentialRampToValueAtTime(ff, t + 0.05); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * k), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.03); }
    this.burst('lowpass', small ? 1300 : 900, 0.7, 0.07, k * 0.9, pan, t0); this.burst('bandpass', small ? 640 : 420, 1.1, small ? 0.13 : 0.24, k * 0.8, pan, t0 + 0.012);
  },
  rattle(k) { for (let i = 0, n = 3 + Math.round(k * 7); i < n; i++) this.burst('bandpass', 900 + Math.random() * 3200, 6, 0.03 + Math.random() * 0.05, k * 0.1 * Math.random(), Math.random() * 1.4 - 0.7, 0.03 + Math.random() * 0.4); }, // galley and trim after a firm one
  crash(k, water) { // the blow, metal tearing, then pieces coming down and scraping along
    if (!this.ctx || !this.white) return; this.thump(70, 22, 1.1, k, 0); this.burst('lowpass', water ? 700 : 260, 0.6, 1.5, k, 0);
    if (water) { this.burst('highpass', 1200, 0.5, 2.2, k * 0.5, 0, 0.05); return; } this.body(k, false, 0); for (let i = 0; i < 9; i++) this.burst('bandpass', 380 + Math.random() * 2100, 3 + Math.random() * 5, 0.12 + Math.random() * 0.4, k * 0.45 * Math.random(), Math.random() * 1.4 - 0.7, 0.05 + Math.random() * 1.3); for (let i = 0; i < 3; i++) this.squeal(260 + Math.random() * 420, 0.7 + Math.random() * 0.8, k * 0.1, Math.random() - 0.5, 0.4 + i * 0.6);
    this.burst('lowpass', 520, 0.8, 3.4, k * 0.35, 0, 0.5);
  },
  thunder() { if (!this.ctx || !this.brown) return; const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), far = Math.random(); s.buffer = this.brown; s.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(420 - far * 260, t); f.frequency.exponentialRampToValueAtTime(70, t + 5); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 - far * 0.3, t + 0.12 + far * 0.5); for (let i = 1; i < 6; i++) g.gain.linearRampToValueAtTime((0.4 - far * 0.2) * Math.random() * (1 - i / 6) + 0.01, t + i * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + 5.6); s.connect(f).connect(g).connect(this.out2(Math.random() * 1.4 - 0.7)); s.start(t, Math.random() * 2); s.stop(t + 5.8); },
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
    const small = sim.P.kind === 'prop', pn = this.pan(x), t = this.ctx.currentTime, k = clamp(sink / 2.5, 0.06, 1) * (nose ? 0.5 : 1);
    const spin = clamp(slip / (small ? 28 : 60), 0, 1), wet = sim.env && sim.env.w.wet, side = nose ? 0.5 : 1, ed = this.engD.gain;
    if (!nose) { ed.cancelScheduledValues(t); ed.setTargetAtTime(0.38, t, 0.012); ed.setTargetAtTime(1, t + 0.35, 0.4); } // everything else steps back for the hit
    if (spin > 0.08) { if (wet) this.burst('highpass', 1800, 0.5, 0.5, spin * side * 0.4, pn); else this.squeal((small ? 1180 : 760) * (0.92 + Math.random() * 0.16), (small ? 0.12 : 0.2) + spin * 0.1, spin * side * (small ? 0.4 : 0.55), pn); this.burst('bandpass', small ? 2300 : 1500, 0.9, 0.28, spin * side * 0.2, pn, 0.02); }
    const load = (0.16 + 0.95 * clamp(sink / 2.6, 0, 1)) * side * (small ? 0.85 : 1); this.body(load, small, pn, 0.018); // a gentle one is mostly tyre, a firm one is mostly airframe
    if (!nose) this.play('touch', (0.3 + load * 0.75) * (small ? 0.65 : 1), 0.01, (small ? 1.4 : 0.9) + Math.random() * 0.1, this.out2(pn)); if (!small && sink > 0.9) this.rattle(k);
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
    if (sim.P.kind === 'prop') { // a light aircraft on final: the engine is already running, with no airliner systems behind it
      for (const p of [this.gyro.g.gain, L.fan && L.fan.g.gain]) if (p) { p.cancelScheduledValues(t); p.setTargetAtTime(0, t, 0.05); } this.engHold = t; return;
    }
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
  touch(k) { if (this.ctx) sim.P.kind === 'prop' ? this.play('rollout', 0.3 + k * 0.2, 0.05, 1.3) : this.play('rollout', 0.75 + k * 0.35, 0.1); }, // per-wheel hits come from wheel()
  detent() { this.play('switch', 0.16, 0, 1.5); }, // a lever dropping into its notch
  clunk() { this.play('switch', 0.7); },
  gearMove() { this.play('switch', 0.7); this.play('gear', 0.8, 0.25); },
  flapMove() { this.play('switch', 0.7); this.play('flaps', 0.55, 0.15); },
  set(a, live, level = 1) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, t0 = performance.now();
    aim(this.out.gain, settings.sound ? settings.vol.master * level : 0, t, 0.08);
    const k = (node, v, tc = 0.12) => aim(node.g.gain, live ? v : 0, t, tc);
    if (live && t0 - (this.woke || 0) > 1000) { this.woke = t0; this.wake(); } // calls, alarms and other apps can stop the sound mid-flight
    const n = clamp((a.n1 - 20) / 80, 0, 1), dn = this.nWas === undefined || !live ? 0 : clamp((a.n1 - this.nWas) / Math.max(0.004, t - this.tWas), -30, 30), sp = this.spool = (this.spool || 0) + (dn / 12 - (this.spool || 0)) * 0.12, up = clamp(sp, 0, 1), chg = clamp(Math.abs(sp), 0, 1), cockpit = stage.view.mode === 'fly' && stage.view.cockpit, L = this.loops; if (t > (this.tWas || 0)) { this.nWas = a.n1; this.tWas = t; }
    aim(this.cabin.frequency, cockpit ? 5000 : 20000, t, 0.2);
    if (this.ready && t > (this.engHold || 0) && sim.P.kind === 'prop') {
      for (const nn of ['eng_ext', 'eng_int']) if (L[nn]) k(L[nn], 0, 0.2);
      const r = n; // throttle / rpm fraction
      if (L.prop_lo) { k(L.prop_lo, (cockpit ? 0.4 : 0.25) * (1 - r) + 0.03, 0.2); aim(L.prop_lo.s.playbackRate, 0.62 + 0.6 * r, t, 0.25); }
      if (L.prop_hi) { k(L.prop_hi, (cockpit ? 1.5 : 0.5) * (0.06 + 0.94 * r ** 1.2), 0.2); aim(L.prop_hi.s.playbackRate, 0.66 + 0.42 * r, t, 0.25); }
      if (L.prop_ext) { k(L.prop_ext, (cockpit ? 0.45 : 0.9) * (0.1 + 0.9 * r ** 1.3), 0.2); aim(L.prop_ext.s.playbackRate, 0.62 + 0.58 * r, t, 0.25); }
    } else if (this.ready && t > (this.engHold || 0)) {
      for (const nn of ['prop_hi', 'prop_lo', 'prop_ext']) if (L[nn]) k(L[nn], 0, 0.2);
      if (L.eng_ext) { k(L.eng_ext, (cockpit ? 0.3 : 1.15) * (0.1 + 0.9 * n + up * 0.12) + a.rev * 0.55, 0.25); aim(L.eng_ext.s.playbackRate, (0.62 + 0.68 * n + a.rev * 0.08) * (1 + 0.004 * Math.sin(t * 0.9)), t, 0.4); aim(L.eng_ext.f.frequency, cockpit ? 1500 + 1500 * n : 1500 + 10000 * n, t, 0.3); }
      if (L.eng_int) { k(L.eng_int, (cockpit ? 1 : 0.35) * (0.14 + 0.86 * n ** 1.2 + up * 0.1) + a.rev * 0.3, 0.25); aim(L.eng_int.s.playbackRate, 0.76 + 0.44 * n, t, 0.3); }
    }
    const v = a.Vias / 75, jet = sim.P.kind === 'jet', W = sim.env.w, gust = 1 + 0.35 * Math.sin(t * 0.7) * Math.sin(t * 0.43 + 1) + sim.env.turb * 0.25 * Math.sin(t * 2.3 + Math.sin(t * 1.1)), fl = a.flapPos / Math.max(1, sim.FL.length - 1);
    aim(this.room.gain, cockpit ? 0.34 : 0.05, t, 0.2); aim(this.field.gain, cockpit ? 0.02 : 0.2, t, 0.2);
    const flare = a.onGround || !a.pos ? 0 : clamp(1 - (a.pos.y - sim.mainH()) / 14, 0, 1) * clamp((a.alpha - 0.05) / 0.09, 0, 1); // nose up near the ground: the air under the wing gets loud
    k(this.wind, (v * v * (cockpit ? 0.02 : 0.03) + a.gearPos * 0.012 * Math.min(1, v) + a.spl * 0.04 * v + fl * v * v * 0.014 + flare * 0.075) * gust);
    aim(this.wind.f.frequency, (500 + v * 500) * (0.9 + 0.1 * gust), t, 0.3);
    k(this.windL, v * v * (cockpit ? 0.1 : 0.07) * gust * (jet ? 1 : 0.7), 0.25); aim(this.windL.f.frequency, 130 + v * 130, t, 0.3);
    const wet = W.rain || 0; k(this.rain, wet * (0.012 + 0.018 * Math.min(1.4, v)) * (cockpit ? 1 : 0.6), 0.4); k(this.drops, wet * (cockpit ? 0.09 + 0.1 * Math.min(1.4, v) : 0.03), 0.4); aim(this.drops.f.frequency, cockpit ? 5200 : 2600, t, 0.3);
    if (live && W.gusty && wet > 1 && !W.storm) { if (!this.bolt) this.bolt = t + 6 + Math.random() * 14; else if (t > this.bolt) { this.thunder(); this.bolt = t + 14 + Math.random() * 26; } }
    k(this.whine, jet && t > (this.engHold || 0) ? (cockpit ? 0.02 : 0.04) * (0.25 + 0.9 * n + chg * 1.1) : 0, 0.3); aim(this.whine.o.frequency, 500 + 2300 * a.n1 / 100, t, 0.2); aim(this.whine.f.frequency, 500 + 2300 * a.n1 / 100, t, 0.2);
    if (live) { // the systems finish their travel with a knock you can hear
      if (this.gearWas !== null && a.gearPos !== this.gearWas && (a.gearPos === 0 || a.gearPos === 1)) for (const [d, p] of [[0, -0.4], [0.13, 0.4], [0.32, 0]]) { this.thump(92, 48, 0.12, 0.3, p, d); this.burst('bandpass', 1400, 2, 0.05, 0.12, p, d); }
      if (this.flapWas !== null && a.flapPos === a.flap && this.flapWas !== a.flap) { this.thump(120, 70, 0.07, 0.12, 0); this.burst('bandpass', 900, 2, 0.04, 0.05, 0); }
      this.gearWas = a.gearPos; this.flapWas = a.flapPos; }
    const gs = Math.hypot(a.vel.x, a.vel.z), gk = clamp(gs / 70, 0, 1), grass = a.onGround && !a.surf[1], big = sim.P.kind === 'jet';
    k(this.roll, a.onGround ? gk * (grass ? 0.9 : 0.6) : 0, 0.04);
    k(this.tyre, a.onGround ? Math.pow(gk, 1.2) * (grass ? 0.12 : 0.3) * (big ? 1 : 0.5) : 0, 0.05); aim(this.tyre.f.frequency, 220 + gs * 9, t, 0.1);
    const brake = a.onGround ? ((a.brakeIn ?? sim.ctl.brake) || a.abrakeCmd || 0) * clamp(gs / 30, 0, 1) : 0;
    k(this.brk, brake * (big ? 0.5 : 0.2) * ((t * 11) % 1 < 0.5 ? 1 : 0.6), 0.02);
    k(this.gearR, !a.onGround ? a.gearPos * v * v * (cockpit ? 0.05 : 0.025) * (big ? 1 : 0.3) : 0, 0.2);
    k(this.buffet, a.spl * v * v * 0.07 + (!a.onGround ? sim.env.turb * v * clamp(Math.abs(sim.TS[2]) + Math.abs(sim.TS[3]), 0, 2) * 0.03 : 0), 0.08);
    if (live && a.spl > 0.05 && this.lastSpl <= 0.05) { this.play('switch', 0.7, 0, 0.55); this.burst('lowpass', 600, 0.7, 0.9, 0.12, 0); } // ground spoilers pop up
    if (live && a.rev > 0.05 && this.lastRev <= 0.05) { this.play('switch', 0.8, 0, 0.45); this.play('gear', 0.35, 0.05, 1.4); } // reverser sleeves unlock and run
    if (live && a.rev < 0.95 && this.lastRev >= 0.95) this.play('switch', 0.6, 0, 0.5);
    this.lastSpl = a.spl; this.lastRev = a.rev;
    k(this.shaker, a.stallW ? 0.07 : 0, 0.03);
    if (sim.warnText === 'STALL' && live && stage.view.mode === 'fly') { const reed = sim.P.kind === 'prop'; aim(this.tone.o.frequency, reed ? 620 + 90 * clamp((a.alpha || 0) * 4, 0, 1) + 12 * Math.sin(t * 40) : 1250, t, 0.02); k(this.tone, reed ? 0.09 : (t * 7 % 1) < 0.5 ? 0.11 : 0, 0.012); } else k(this.tone, 0, 0.04);
  }
};
Object.assign(sfx, {
  levels() { if (!this.ctx) return; const t = this.ctx.currentTime, v = settings.vol, on = settings.sound ? 1 : 0; this.engB.gain.setTargetAtTime(v.engine, t, 0.05); this.fx.gain.setTargetAtTime(v.effects, t, 0.05); this.vo.gain.setTargetAtTime(on * v.master * v.voice * 0.7, t, 0.03); this.ui.gain.setTargetAtTime(on * v.master * v.ui, t, 0.03); },
  wake() { // iOS reports "interrupted" after a call or a lock, and can also say "running" while the clock stands still
    const c = this.ctx; if (!c || document.hidden || c.state === 'closed') return; const ok = p => { if (p && p.catch) p.catch(() => {}); }, now = performance.now();
    if (c.state !== 'running') ok(c.resume()); else if (this.seenT === c.currentTime && now - this.seenAt > 900) { this.seenAt = now; const p = c.suspend(); if (p && p.then) p.then(() => c.resume()).catch(() => {}); } if (this.seenT !== c.currentTime) { this.seenT = c.currentTime; this.seenAt = now; }
    if (this.el && this.el.paused) ok(this.el.play());
  },
  note(f, { t0 = 0, dur = 0.5, gain = 0.1, type = 'sine', to = 0, cut = 0 } = {}) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + t0, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); let n = o; if (cut) { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = cut; n = o.connect(q); } n.connect(g).connect(this.ui); o.start(t); o.stop(t + dur + 0.05);
  },
  tap() { this.note(640, { dur: 0.045, gain: 0.045, to: 470, type: 'triangle', cut: 2400 }); this.note(1920, { dur: 0.018, gain: 0.012 }); },
  open() { this.note(392, { dur: 0.16, gain: 0.04, cut: 2400, type: 'triangle' }); this.note(587.3, { t0: 0.055, dur: 0.22, gain: 0.032 }); },
  shut() { this.note(587.3, { dur: 0.12, gain: 0.028 }); this.note(392, { t0: 0.05, dur: 0.18, gain: 0.034, type: 'triangle', cut: 2000 }); },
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
document.addEventListener('visibilitychange', () => { if (!sfx.ctx) return; if (document.hidden) { hush(); sfx.ctx.suspend(); if (sfx.el) sfx.el.pause(); } else sfx.wake(); });
for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, () => sfx.wake(), { passive: true, capture: true });
