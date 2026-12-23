// Settings, saved records and small helpers shared by the interface.
import { kv, load, save, deviceId } from './core/store.js';
import { dateKey, challengeFor } from './core/challenge.js';

const KEY = 'butter-settings', parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
const DEF = { level: 'assisted', look: 'film', quality: 'auto', view: 'chase', invert: false, sens: 1, shake: true, haptics: true, hints: false, mouse: true, storm: 'normal', hud: 'simple', autothrust: true, taught: false, sound: true, vol: { master: 1, engine: 1, effects: 1, voice: 1, ui: 0.8 } };
const num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d, pick = (v, set, d) => set.includes(v) ? v : d;
function read() {
  const raw = kv.get(KEY), s = parse(raw), o = JSON.parse(JSON.stringify(DEF));
  if (!raw) { // carry over choices made in the first release
    const law = kv.get('butter-law2'); if (law === 'real') o.level = 'realistic';
    o.look = pick(kv.get('butter-look2'), ['film', 'retro', 'clean'], 'film'); if (kv.get('butter-mute') === '1') o.sound = false; return o;
  }
  o.level = pick(s.level, ['assisted', 'realistic', 'expert'], o.level); o.look = pick(s.look, ['film', 'retro', 'clean'], o.look); o.quality = pick(s.quality, ['auto', 'low', 'medium', 'high'], o.quality); o.view = pick(s.view, ['chase', 'cockpit'], o.view); o.hud = pick(s.hud, ['simple', 'full', 'off'], o.hud); o.storm = pick(s.storm, ['normal', 'rough', 'extreme'], o.storm);
  for (const k of ['invert', 'shake', 'haptics', 'hints', 'mouse', 'autothrust', 'taught', 'sound']) if (typeof s[k] === 'boolean') o[k] = s[k];
  o.sens = num(s.sens, 0.5, 1.6, 1); for (const k of Object.keys(o.vol)) o.vol[k] = num(s.vol && s.vol[k], 0, 1, o.vol[k]); return o;
}
export const settings = read();
const subs = []; export const onSettings = f => { subs.push(f); f(settings); };
export function set(patch) { if (patch.vol) patch = Object.assign({}, patch, { vol: Object.assign({}, settings.vol, patch.vol) }); Object.assign(settings, patch); kv.set(KEY, JSON.stringify(settings)); for (const f of subs) f(settings); }

export const rec = { data: load(), device: deviceId() };
export const persist = () => save(rec.data);
export const reload = () => { rec.data = load(); }; // another tab may have saved since
export const today = { key: '', c: null, refresh(k = dateKey()) { if (k === this.key) return false; this.key = k; this.c = challengeFor(k); return true; } };
export const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const longDate = key => dateOf(key).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = key => dateOf(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const LEVEL = {
  assisted: { n: 'Assisted', line: 'Steadier controls and a marked landing zone.', law: 'fbw' },
  realistic: { n: 'Realistic', line: 'Each aircraft handles like the real one.', law: 'real' },
  expert: { n: 'Expert', line: 'Realistic, with no gates, path marker or autothrust.', law: 'real' },
};
