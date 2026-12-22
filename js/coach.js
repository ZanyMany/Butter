// The assisted-mode coach: one plain instruction at a time, picked from the live flight state. It never touches the controls.
import { D2R, FT, KT, FPM } from './core/math.js';
import * as sim from './core/sim.js';
import { ctl } from './core/sim.js';

export function coach(a, att, env) {
  const P = sim.P, ra = Math.max(0, (a.pos.y - sim.mainH()) * FT), kt = a.Vias * KT, tgt = sim.VAPP[a.flap] * KT, prop = P.kind === 'prop', flareAt = prop ? 13 : 34, vs = a.vel.y * FPM, over = a.pos.z < 150 && a.pos.z > -sim.RL;
  if (a.td || a.onGround) { if (a.t - (a.tdT || 0) < 0.2 || !a.td) return a.onGround && !a.td ? { t: kt < 5 ? 'Full thrust to take off' : kt > tgt * 0.98 ? 'Ease the nose up' : 'Keep it straight with the rudder' } : null; return Math.abs(a.pos.x) > 6 ? { t: 'Steer back to the centreline with the rudder' } : { t: 'Hold it straight' }; }
  if (over && ra < flareAt) { if (sim.ctl.lever > 0.12 && !ctl.at) return { t: 'Close the thrust and raise the nose', hot: true }; return vs > -60 ? { t: 'Hold it there, let it settle' } : vs < -330 ? { t: 'Raise the nose', hot: true } : { t: 'Hold it off gently' }; }
  if (over && ra < flareAt * 1.7) return { t: 'Get ready to flare' };
  if (a.flap < P.landFlap && a.pos.z < 6000 && a.pos.z > 0 && kt < sim.FL[Math.min(P.landFlap, a.flap + 1)].vfe) return { t: 'Lower the flaps one step' };
  if (a.gear === 0 && P.retract && ra < 1800) return { t: 'Lower the landing gear' };
  if (!ctl.at && kt < tgt - 8) return { t: 'Too slow. Add thrust' }; if (!ctl.at && kt > tgt + 16) return { t: 'Too fast. Reduce thrust' };
  const I = sim.ils(), onFinal = I.ils && a.pos.z < sim.finalS - 100 && Math.abs(att.psi) < 40 * D2R;
  if (!onFinal) { const g = sim.gates.find(x => !x.passed); if (g) { const y = a.pos.y - g.p.y - 4; return y > 30 ? { t: 'High. Lower the nose' } : y < -30 ? { t: 'Low. Raise the nose' } : { t: 'Fly through the gates' }; } return Math.abs(a.pos.x) > 200 ? { t: 'Turn toward the runway' } : null; }
  const cross = a.pos.x, close = a.vel.x; // m right of the centreline, and drift speed
  if (Math.abs(I.gs) > 0.9) return I.gs > 0 ? { t: 'Low. Raise the nose a little' } : { t: 'High. Lower the nose a little' };
  if (Math.abs(cross) > (ra < 300 ? 7 : 25) && cross * close > -Math.abs(cross) * 0.6) return { t: cross > 0 ? 'Drifted right. Bank gently left' : 'Drifted left. Bank gently right' };
  if (ra < 260 && env.xwKt >= 7 && Math.abs(att.psi) > 3 * D2R) return { t: 'Nose into wind is normal. Straighten it with rudder at the end' };
  return ra > 200 ? { t: 'On path. Small corrections' } : { t: 'Keep the marker on the white blocks' };
}
