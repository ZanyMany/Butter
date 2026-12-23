// A simple closed-loop pilot used by the tests. It flies with the same inputs a person has (stick, rudder, throttle)
// and never touches the simulation state. Plain functions with no imports, so it can also be injected into a browser page.
export function makePilot({ P, path, finalS, AIM = 320, t = {} }) {
  const cl = (v, a, b) => Math.max(a, Math.min(b, v)), KT = 1.94384, D2R = Math.PI / 180;
  const jet = P.kind === 'jet', mainH = -P.gear[1].o.y, T = Object.assign(jet ? { hf: 13, drop: 0, v0: 0.35, k: 0.26, g: 0.55, gi: 0.022, gp: 0.02 } : { hf: 3.6, drop: 0, v0: 0.35, k: 0.42, g: 0.55, gi: 0.022, gp: 0.02 }, t);
  let iTh = null, iLever = null, near = path.length - 1;
  const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };
  return function fly(a, ctl, att) {
    const law = ctl.law === 'fbw' ? 'fbw' : P.law, h = a.pos.y - mainH, V = Math.max(20, a.Vias), gs = Math.hypot(a.vel.x, a.vel.z);
    if (a.onGround || a.td) { // rollout: idle, steer back to the centreline, lower the nose
      ctl.lever = 0; ctl.at = false; ctl.sx = 0; ctl.brake = 0; ctl.sy = a.onGround ? -0.05 : 0.1;
      ctl.ped = cl(-a.pos.x * 0.02 + wrap(att.psi) * 3 + a.w.y * 2, -0.6, 0.6); return;
    }
    while (near > 0 && Math.hypot(path[near - 1].x - a.pos.x, path[near - 1].z - a.pos.z) <= Math.hypot(path[near].x - a.pos.x, path[near].z - a.pos.z)) near--;
    // ---- lateral: aim the ground track at a point ahead on the path
    const s = near > 0 ? path[near].s : a.pos.z + AIM, ahead = jet ? 420 : 170;
    let tx = 0, tz = a.pos.z - ahead;
    if (path[near].s - ahead > 0 && near > 0) { let k = near; while (k > 0 && path[near].s - path[k].s < ahead) k--; tx = path[k].x; tz = path[k].z; }
    const trk = Math.atan2(-a.vel.x, -a.vel.z), want = Math.atan2(-(tx - a.pos.x), -(tz - a.pos.z));
    const curve = path[near].s > finalS && near < path.length - 2 ? wrap(path[Math.max(0, near - 1)].psi - path[Math.min(path.length - 1, near + 1)].psi) / (path[Math.min(path.length - 1, near + 1)].s - path[Math.max(0, near - 1)].s) : 0;
    let bank = -wrap(want - trk) * (jet ? 2.4 : 2.0) - Math.atan(gs * gs * curve / 9.81);
    bank = cl(bank, -28 * D2R, 28 * D2R);
    if (h < 12) bank = cl(bank, -5 * D2R, 5 * D2R);
    const pR = -a.w.z;
    ctl.sx = law === 'fbw' ? cl((bank - att.phi) * 4, -1, 1) : cl((bank - att.phi) * (jet ? 2.2 : 1.6) - pR * 0.9, -1, 1);
    // ---- vertical: 3 degree path, then an exponential flare
    const tail = near > 0 ? path[near].y : Math.max(0, (a.pos.z + AIM) * Math.tan(3 * D2R));
    const flare = h < T.hf;
    let vsT = -gs * Math.tan(3 * D2R) + cl((tail - T.drop * cl((90 - h) / 50, 0, 1) + mainH - a.pos.y) * (jet ? 0.16 : 0.25), -3, 2.5);
    if (flare) vsT = Math.max(-gs * 0.0524, -T.v0 - h * T.k);
    const e = vsT - a.vel.y, q = a.w.x;
    if (law === 'fbw') ctl.sy = cl(e * (flare ? T.g : 0.14) - (flare ? q * 4 : 0), -0.8, 0.9);
    else {
      if (iTh === null) iTh = att.th;
      iTh = cl(iTh + cl(e, -3, 3) * (flare ? T.gi : 0.0045) / 240 * (jet ? 1 : 1.6), -8 * D2R, 11 * D2R);
      const thT = iTh + cl(e * (flare ? T.gp : 0.012), -0.07, 0.07);
      ctl.sy = cl((thT - att.th) * (jet ? 7 : 5) - q * (jet ? 4.5 : 2.2), -0.9, 0.95);
    }
    // ---- rudder: hold the crab until the flare, then straighten the nose along the track
    ctl.ped = h < (jet ? 7 : 2.5) ? cl(wrap(att.psi) * (law === 'fbw' ? 7 : 9) + a.w.y * 3, -1, 1) : 0;
    // ---- thrust
    if (!jet || !ctl.at) {
      if (iLever === null) iLever = ctl.lever;
      const tgt = (P.id === 'c172' ? 65 : 140) / KT, ev = tgt - V;
      iLever = cl(iLever + ev * 0.012 / 240, 0, 1);
      ctl.lever = h < (jet ? 6 : 2.5) ? 0 : cl(iLever + ev * 0.05, 0, 1);
    } else if (h < 5) { ctl.at = false; ctl.lever = 0; }
  };
}
// Geometry of the approach path, written out independently of the game so the tests can cross-check it.
export function refPath(P, turnDeg, turnSign, AIM = 320) {
  const D2R = Math.PI / 180, path = []; let x = 0, z = -AIM, psi = 0, s = 0;
  const push = () => path.push({ x, z, psi, s, y: s * Math.tan(3 * D2R) }); push();
  const ds = P.kind === 'prop' ? 8 : 20, finalLen = P.path.final[turnDeg === 0 ? 0 : 1], go = () => { x += Math.sin(psi) * ds; z += Math.cos(psi) * ds; s += ds; push(); };
  for (let d = 0; d < finalLen; d += ds) go();
  const r = P.path.r, arc = turnDeg * D2R * r;
  for (let d = 0; d < arc; d += ds) { psi += turnSign * ds / r; go(); }
  if (turnDeg > 0) for (let d = 0; d < P.path.lead; d += ds) go();
  return { path, finalS: finalLen };
}
// Flare tuning per aircraft and control law (the defaults above are the ones the reference trajectories were flown with).
export const TUNED = {
  a320: { hf: 14.6, drop: 1.07, v0: 0.305, k: 0.255, g: 0.635, gi: 0.03, gp: 0.036 },
  a330: { hf: 14.6, drop: 1.07, v0: 0.305, k: 0.255, g: 0.635, gi: 0.03, gp: 0.036 },
  b738real: { hf: 15, drop: 3.29, v0: 0.33, k: 0.386, g: 0.516, gi: 0.016, gp: 0.043 },
  b738fbw: { hf: 12.4, drop: 3.9, v0: 0.14, k: 0.587, g: 0.377, gi: 0.03, gp: 0.066 },
  c172real: { hf: 2.5, drop: 1.73, v0: 0.03, k: 0.29, g: 0.68, gi: 0.04, gp: 0.044 },
  c172fbw: { hf: 3.32, drop: 0.335, v0: 0.07, k: 0.231, g: 0.6, gi: 0.018, gp: 0.041 },
};
export const tuned = (id, law) => TUNED[id] || TUNED[id + law];
