// The runway strip with its smear of butter, the share card, the share text and the short clip.
import { clamp } from './core/math.js';
import { AIM, RW } from './core/sim.js';
import * as sim from './core/sim.js';
import * as stage from './world/stage.js';
import * as replay from './replay.js';
import { fmt } from './core/scoring.js';
import { PLANES } from './core/aircraft.js';
import { sfx } from './audio.js';
import { shortDate } from './state.js';
import { G } from './game.js';

export const TIER_C = { butter: '#ffd872', greaser: '#ffb574', solid: '#e8edf2', firm: '#a9b6c4', survived: '#d98f6a', crashed: '#ff6b5b' };
export const URL_ = 'https://zanymany.github.io/Butter/', DISPLAY = 'Archivo, "Helvetica Neue", Arial, sans-serif';
const face = (g, px, w = 700, wide = 100) => { g.font = `${w} ${px}px ${DISPLAY}`; try { g.fontStretch = wide >= 120 ? 'expanded' : wide >= 110 ? 'semi-expanded' : 'normal'; } catch (e) {} };
const rnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

// Runway from above, landing left to right. Along the runway it shows the first `span` metres; across, the full width.
export function strip(g, x, y, w, h, { td, num = '13', tier = 'solid', k = 1, span = 900, off = false }) {
  const X = m => x + (m + 40) / (span + 40) * w, Y = m => y + h / 2 + m / (RW / 2) * h * 0.44; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#24282e'; g.fillRect(x, y, w, h); const R = rnd(77); for (let i = 0; i < w * h / 160; i++) { g.fillStyle = R() < 0.5 ? '#ffffff08' : '#00000016'; g.fillRect(x + R() * w, y + R() * h, 1.6, 1.6); }
  const ru = g.createLinearGradient(X(180), 0, X(700), 0); ru.addColorStop(0, '#0000'); ru.addColorStop(0.35, '#0006'); ru.addColorStop(1, '#0000'); g.fillStyle = ru; g.fillRect(X(180), Y(-7), X(700) - X(180), Y(-2) - Y(-7)); g.fillRect(X(180), Y(2), X(700) - X(180), Y(7) - Y(2));
  g.fillStyle = '#f2f1eccc'; g.fillRect(X(0) - 1, Y(-22), Math.max(2, w * 0.003), Y(22) - Y(-22)); g.fillRect(x, Y(-22.2), w, Math.max(1, h * 0.012)); g.fillRect(x, Y(21.8), w, Math.max(1, h * 0.012));
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) g.fillRect(X(6), Y(s * (2.7 + i * 3.1)) - h * 0.017, X(36) - X(6), h * 0.034); // threshold bars
  g.save(); g.translate(X(66), Y(0)); g.rotate(Math.PI / 2); face(g, h * 0.27, 800); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, 0, 0); g.restore();
  for (let m = 110; m < span; m += 50) g.fillRect(X(m), Y(0) - h * 0.008, X(m + 30) - X(m), h * 0.016);
  for (const s of [-1, 1]) { g.fillRect(X(AIM - 25), Y(s * 9) - h * 0.05, X(AIM + 25) - X(AIM - 25), h * 0.1); for (const m of [150, 460, 610]) for (let i = 0; i < (m === 150 ? 3 : m === 460 ? 2 : 1); i++) g.fillRect(X(m), Y(s * (7.4 + i * 2.6)) - h * 0.013, X(m + 22) - X(m), h * 0.026); }
  if (td && k > 0) {
    const px = X(clamp(td.d, -30, span - 20)), py = Y(clamp(td.x, -21, 21)), soft = clamp(1 - (-td.vs - 60) / 500, 0.06, 1), len = (0.07 + soft * 0.34) * w * k, col = TIER_C[tier];
    if (off || tier === 'crashed') { g.strokeStyle = col; g.lineWidth = h * 0.035; g.lineCap = 'round'; const r = h * 0.09; g.beginPath(); g.moveTo(px - r, py - r); g.lineTo(px + r, py + r); g.moveTo(px + r, py - r); g.lineTo(px - r, py + r); g.stroke(); }
    else { // a knife-stroke of butter: wide where the wheels met the runway, streaked where it runs out
      const th = h * (0.13 + 0.05 * soft), r2 = rnd(Math.abs(Math.round(td.vs * 7 + td.d)) + 3), base = (f, a, dy, t2) => { g.globalAlpha = a; g.fillStyle = f; g.beginPath(); g.moveTo(px - th * 0.45, py + dy); g.bezierCurveTo(px - th * 0.5, py + dy - t2 * 0.7, px + th * 0.4, py + dy - t2 * 0.6, px + len * 0.5, py + dy - t2 * 0.36); const n = 9; for (let i = 0; i <= n; i++) { const yy = py + dy - t2 * 0.34 + t2 * 0.68 * i / n; g.lineTo(px + len * (i % 2 ? 0.62 + r2() * 0.16 : 0.8 + r2() * 0.2), yy); } g.bezierCurveTo(px + th * 0.6, py + dy + t2 * 0.6, px - th * 0.4, py + dy + t2 * 0.75, px - th * 0.45, py + dy); g.fill(); };
      base('#000', 0.3, th * 0.12, th * 1.06); base(col, 1, 0, th); g.globalAlpha = 0.5; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, th * 0.07); g.lineCap = 'round'; g.beginPath(); g.moveTo(px, py - th * 0.26); g.quadraticCurveTo(px + len * 0.2, py - th * 0.3, px + len * 0.5, py - th * 0.17); g.stroke(); g.globalAlpha = 0.16; g.strokeStyle = '#6b3b00'; for (const q of [-0.05, 0.16, 0.3]) { g.beginPath(); g.moveTo(px + th * 0.3, py + th * q); g.lineTo(px + len * 0.68, py + th * q * 0.9); g.stroke(); }
    }
  }
  g.restore();
}
const heroShot = (a, td) => (look, fov) => { const jet = sim.P.kind === 'jet', k = jet ? 1 : 0.34, side = td && td.x > 6 ? -1 : 1, p = a.pos; look(p.x + side * 38 * k, 3.4 * (jet ? 1 : 0.55), p.z - 40 * k, p.x - side * 1 * k, p.y + (jet ? 3.4 : 0.9), p.z + 2 * k); fov(38, 0); };
const st = replay.makeState();
export function hero(clip, w = 1080, h = 760) { const c = clip, t = c ? (c.td ? c.ref + 0.02 : c.ref - 1.2) : 0, a = c ? replay.sample(c, t, st) : sim.A; return stage.snapshot(a, w, h, heroShot(a, c && c.td)); }

export async function card(r, photo) {
  try { await Promise.all([document.fonts.load(`800 80px Archivo`), document.fonts.load('600 30px Archivo')]); } catch (e) {}
  const c = document.createElement('canvas'), g = c.getContext('2d'), W = c.width = 1080, H = c.height = 1350, M = 64, col = TIER_C[r.tier.id], e = r.env, crashed = !!r.crashed; g.fillStyle = '#10141a'; g.fillRect(0, 0, W, H);
  if (photo) g.drawImage(photo, 0, 0, W, 760); let q = g.createLinearGradient(0, 380, 0, 762); q.addColorStop(0, '#10141a00'); q.addColorStop(0.75, '#10141ad0'); q.addColorStop(1, '#10141a'); g.fillStyle = q; g.fillRect(0, 380, W, 382); q = g.createLinearGradient(0, 0, 0, 220); q.addColorStop(0, '#0009'); q.addColorStop(1, '#0000'); g.fillStyle = q; g.fillRect(0, 0, W, 220);
  g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; face(g, 58, 800, 125); g.fillText('Butter', M, 108); g.textAlign = 'right'; face(g, 36, 700); g.fillText(r.daily ? 'Daily No. ' + e.no : 'Free flight', W - M, 90); face(g, 29, 500); g.fillStyle = '#ffffffd0'; g.fillText(shortDate(r.daily ? e.key : r.date), W - M, 128);
  g.textAlign = 'left'; g.fillStyle = col; let px = 150; do { face(g, px, 800, 125); px -= 6; } while (g.measureText(r.tier.n).width > W - M * 2 - 285 && px > 60); g.fillText(r.tier.n, M - 5, 722);
  g.textAlign = 'right'; g.fillStyle = '#fff'; if (!crashed) { face(g, 46, 600); const ow = g.measureText('/100').width; g.fillText('/100', W - M, 722); face(g, 138, 800, 100); g.fillText(r.total, W - M - ow - 10, 722); }
  g.textAlign = 'left'; g.save(); g.beginPath(); if (g.roundRect) g.roundRect(M, 772, W - M * 2, 190, 14); else g.rect(M, 772, W - M * 2, 190); g.clip(); strip(g, M, 772, W - M * 2, 190, { td: r.td, num: e.ap.num, tier: r.tier.id, off: crashed }); g.restore();
  if (crashed) { g.fillStyle = '#fff'; face(g, 44, 700); wrap(g, r.crashed, M, 1048, W - M * 2, 54); }
  else rows(r).forEach((o, i) => { const cw = (W - M * 2 - 60) / 3, x = M + i * (cw + 30); g.fillStyle = '#c3cad2'; face(g, 29, 500); g.fillText(o.n, x, 1022); g.fillStyle = '#fff'; face(g, 74, 750, 100); g.fillText(Math.round(o.v), x - 3, 1096); g.fillStyle = '#ffffff24'; bar(g, x, 1116, cw, 9); g.fillStyle = col; if (o.v > 2) bar(g, x, 1116, cw * o.v / 100, 9); g.fillStyle = '#e8edf2'; face(g, 28, 500); g.fillText(o.d, x, 1166); });
  g.fillStyle = '#ffffff24'; g.fillRect(M, 1206, W - M * 2, 2); g.fillStyle = '#fff'; face(g, 36, 700); g.fillText(e.ap.name + ', runway ' + e.ap.num, M, 1262); g.fillStyle = '#c3cad2'; face(g, 28, 500); g.fillText([PLANES[r.plane].name, 'wind ' + e.windStr, r.level === 'assisted' ? 'assisted' : r.level].join(', '), M, 1304);
  g.textAlign = 'right'; const badge = r.info && r.info.pb ? 'Personal best' : r.streak && r.streak.current > 1 ? r.streak.current + ' day streak' : ''; if (badge) { g.fillStyle = '#ffd872'; face(g, 32, 700); g.fillText(badge, W - M, 1262); } g.fillStyle = '#c3cad2'; face(g, 26, 500); g.fillText('zanymany.github.io/Butter', W - M, 1304); return c;
}
function bar(g, x, y, w, h) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, h / 2); else g.rect(x, y, w, h); g.fill(); }
function wrap(g, t, x, y, w, lh) { let l = ''; for (const word of t.split(' ')) { if (g.measureText(l + word).width > w && l) { g.fillText(l, x, y); l = ''; y += lh; } l += word + ' '; } g.fillText(l, x, y); }
export const rows = r => [{ id: 'smooth', n: 'Smoothness', v: r.sc.smooth, d: r.td ? fmt.rate(r.td.vs) : '' }, { id: 'centre', n: 'Centreline', v: r.sc.centre, d: r.td ? fmt.centre(r.td.x) : '' }, { id: 'zone', n: 'Touchdown', v: r.sc.zone, d: r.td ? fmt.zone(r.td.d - AIM) : '' }];
const boxes = v => { const n = v >= 97 ? 5 : clamp(Math.floor(v / 20), 0, 4); return '🟨'.repeat(n) + '⬛'.repeat(5 - n); };
export function text(r) {
  const e = r.env, head = (r.daily ? 'Butter No. ' + e.no : 'Butter free flight') + (r.crashed ? ' 💥' : r.tier.id === 'butter' ? ' 🧈' : ' ✈️') + ' ' + (r.crashed ? 'Crashed' : r.tier.n + ' ' + r.total + '/100'), where = `${e.ap.name}, ${PLANES[r.plane].name}, wind ${e.windStr}`;
  const body = r.crashed ? r.crashed : rows(r).map(o => boxes(o.v) + ' ' + o.n + ', ' + o.d).join('\n'), foot = [r.level === 'assisted' ? 'Assisted' : r.level === 'expert' ? 'Expert' : '', r.info && r.info.pb ? 'Personal best' : '', r.streak && r.streak.current > 1 ? '🔥 ' + r.streak.current + ' day streak' : ''].filter(Boolean).join(', ');
  return [head, where, body, foot, URL_].filter(Boolean).join('\n');
}
export const blobOf = c => new Promise(res => c.toBlob(res, 'image/png'));
export const fileName = r => `butter-${r.daily ? r.env.no : 'free'}-${r.crashed ? 'crash' : r.total}`;
export function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }

// ---- short clip: the replay canvas is copied onto a portrait canvas with the result over it, and recorded in real time
const MIME = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const clipType = () => { try { return window.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? MIME.find(m => MediaRecorder.isTypeSupported(m)) || '' : ''; } catch (e) { return ''; } };
export function recordClip(r, onProgress, seekTo, hookFrame) {
  return new Promise((resolve, reject) => {
    const type = clipType(); if (!type || !G.clip) return reject(new Error('unsupported'));
    const W = 720, H = 900, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), stream = c.captureStream(30), col = TIER_C[r.tier.id]; let dest = null;
    try { if (sfx.ctx) { dest = sfx.ctx.createMediaStreamDestination(); sfx.comp.connect(dest); for (const t of dest.stream.getAudioTracks()) stream.addTrack(t); } } catch (e) { dest = null; }
    let mr; try { mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }); } catch (e) { return reject(e); } const parts = []; mr.ondataavailable = e => e.data.size && parts.push(e.data); const tidy = () => { try { if (dest) sfx.comp.disconnect(dest); } catch (e) {} stream.getTracks().forEach(t => t.stop()); hookFrame(null); stage.view.centre = false; };
    mr.onstop = () => { tidy(); parts.length ? resolve({ blob: new Blob(parts, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm' }) : reject(new Error('empty')); }; mr.onerror = e => { tidy(); reject(e.error || e); };
    const from = Math.max(G.clip.t0, G.clip.ref - 4), to = Math.min(G.clip.t1 - 0.1, G.clip.ref + 3), hold = 1.6; seekTo(from); stage.view.centre = true; let held = 0, last = performance.now(), begun = false;
    hookFrame(t => { const now = performance.now(), cv = stage.renderer.domElement, s = Math.max(W / cv.width, H / cv.height), dw = cv.width * s, dh = cv.height * s; g.drawImage(cv, (W - dw) / 2, (H - dh) / 2, dw, dh); if (t >= to) held += (now - last) / 1000; last = now;
      const after = clamp((t - G.clip.ref - 0.5) / 0.7, 0, 1); let q = g.createLinearGradient(0, H - 330, 0, H); q.addColorStop(0, '#0000'); q.addColorStop(1, '#000d'); g.fillStyle = q; g.fillRect(0, H - 330, W, 330); g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; face(g, 38, 800, 125); g.textAlign = 'left'; g.shadowColor = '#0008'; g.shadowBlur = 8; g.fillText('Butter', 36, 66); face(g, 24, 600); g.textAlign = 'right'; g.fillText(r.daily ? 'Daily No. ' + r.env.no : 'Free flight', W - 36, 62); g.shadowBlur = 0;
      g.textAlign = 'left'; face(g, 24, 600); g.fillText(r.env.ap.name + ', ' + PLANES[r.plane].name, 36, H - 34); if (after > 0) { g.globalAlpha = after; g.fillStyle = col; face(g, 78, 800, 125); g.fillText(r.tier.n, 33, H - 80); if (!r.crashed) { g.textAlign = 'right'; g.fillStyle = '#fff'; face(g, 78, 800); g.fillText(r.total, W - 36, H - 80); g.textAlign = 'left'; } g.globalAlpha = 1; }
      if (!begun) { begun = true; mr.start(250); } onProgress(clamp((t - from) / (to - from), 0, 1)); if (held > hold && mr.state === 'recording') mr.stop(); return t >= to; });
  });
}
