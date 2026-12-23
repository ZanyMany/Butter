import THREE from '../three.js';

// ================= aircraft =================
// Real-world figures (sources in the start card): A320-200 and 737-800 airport planning data, Cessna 172S POH/TCDS.
// Jet aerodynamics: Boeing 747 power-approach derivatives (NASA CR-2144, Heffley & Jewell 1972) adapted per type.
// Cessna 172 aerodynamics: UIUC/FlightGear linear C172 model (Roskam-derived).
// Signs: elevator + = trailing edge up (nose up), aileron + = roll right, rudder + = yaw right.
const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const PLANES = {
  a320: {
    id: 'a320', name: 'A320', full: 'Airbus A320-200 class', kind: 'jet', law: 'fbw',
    blurb: 'Fly-by-wire Airbus. Holds attitude for you, protects against stalls. Flaps FULL to land.',
    stats: ['35.8 m span', '62 t landing', '2 × 120 kN', 'VAPP ~140 kt'],
    M: 62000, S: 122.6, B: 35.8, CH: 4.19, IX: 3.6e6, IY: 4.9e6, IZ: 1.4e6,
    TMAX: 120000, engines: 2, TARM: 1.6, spool: [7, 16], idle: 20, idleFlt: 25, idleApp: 30, revMax: 72, engine: 'CFM56-5B4',
    // Airbus thrust levers: IDLE, CL, FLX/MCT, TOGA detents (TLA 0/25/35/45 deg); A/THR works between idle and CL
    leverMap: [[0, 0], [0.555, 88], [0.78, 95], [1, 100]], detents: [[0.555, 'CL'], [0.78, 'FLX'], [1, 'TOGA']], vappK: 1.23, vappAdd: 5,
    flaps: [ // A320: 0, 1, 2, 3, FULL (VFE 230/200/185/177)
      { n: '0', cl0: 0.18, ac: 15.0, cd: 0.000, cm: 0.00, vfe: 350, deg: 0 },
      { n: '1', cl0: 0.40, ac: 15.5, cd: 0.008, cm: -0.02, vfe: 230, deg: 0 },
      { n: '2', cl0: 0.62, ac: 15.0, cd: 0.022, cm: -0.04, vfe: 200, deg: 15 },
      { n: '3', cl0: 0.80, ac: 14.8, cd: 0.040, cm: -0.06, vfe: 185, deg: 20 },
      { n: 'FULL', cl0: 1.00, ac: 14.5, cd: 0.065, cm: -0.08, vfe: 177, deg: 35 }],
    startFlap: 3, landFlap: 3, toFlap: 1,
    CLA: 5.7, KIND: 0.040, CD0: 0.021, CDG: 0.018,
    CLQ: 5.4, CLDE: -0.338, CM0: 0.04, CMA: -1.26, CMQ: -20.8, CMAD: -3.2, CMDE: 1.34,
    CYB: -0.96, CYDR: -0.175, CLB: -0.15, CLP: -0.45, CLR: 0.101, CLDA: 0.2, CLDR: -0.007,
    CNB: 0.15, CNP: -0.121, CNR: -0.30, CNDA: -0.004, CNDR: 0.109,
    DEMAX: 0.44, DAMAX: 0.35, DRMAX: 0.45, yawDamper: true, spoilers: true, reverse: true, retract: true,
    gear: [ // wheelbase 12.64 m, track 7.59 m
      { o: V(0, -3.5, -11.64), Fst: 5.1e4, stroke: 0.40, cc: 1.6e4, cr: 6e4, c1: 9e3, nose: true },
      { o: V(-3.795, -3.55, 1.0), Fst: 2.79e5, stroke: 0.50, cc: 8e4, cr: 3e5, c1: 3e4 },
      { o: V(3.795, -3.55, 1.0), Fst: 2.79e5, stroke: 0.50, cc: 8e4, cr: 3e5, c1: 3e4 }],
    hard: { belly: [V(0, -2.0, -9), V(0, -2.0, 6)], tail: V(0, 0.1, 16.5), eng: [V(-5.75, -2.85, -4), V(5.75, -2.85, -4)], tip: [V(-17.9, 0.6, 4), V(17.9, 0.6, 4)] }, // tail strike 11.5° (struts compressed)
    eye: V(-0.53, 0.85, -14.2), chase: [44, 9], path: { final: [4300, 3000], r: 1100, lead: 250 }, shadowR: 15
  },
  a330: {
    id: 'a330', name: 'A330', full: 'Airbus A330-300 class', kind: 'jet', law: 'fbw', size: 1.6, flexTip: 1.5,
    blurb: 'The butter machine. Three times the weight of an A320, the same calm controls, and a huge wing that rides its own cushion of air onto the runway.',
    stats: ['60.3 m span', '180 t landing', '2 × 316 kN', 'VAPP ~140 kt'],
    M: 180000, S: 361.6, B: 60.3, CH: 7.27, IX: 2.4e7, IY: 3.4e7, IZ: 1.2e7,
    TMAX: 316000, engines: 2, TARM: 2.3, spool: [8, 17], idle: 22, idleFlt: 26, idleApp: 32, revMax: 75, engine: 'CF6-80E1',
    leverMap: [[0, 0], [0.555, 88], [0.78, 95], [1, 100]], detents: [[0.555, 'CL'], [0.78, 'FLX'], [1, 'TOGA']], vappK: 1.23, vappAdd: 5,
    flaps: [ // A330: 0, 1, 2, 3, FULL (VFE 240/196/186/180)
      { n: '0', cl0: 0.19, ac: 15.0, cd: 0.000, cm: 0.00, vfe: 330, deg: 0 },
      { n: '1', cl0: 0.40, ac: 15.5, cd: 0.007, cm: -0.02, vfe: 240, deg: 0 },
      { n: '2', cl0: 0.61, ac: 15.0, cd: 0.020, cm: -0.04, vfe: 196, deg: 14 },
      { n: '3', cl0: 0.79, ac: 14.8, cd: 0.037, cm: -0.06, vfe: 186, deg: 22 },
      { n: 'FULL', cl0: 0.98, ac: 14.5, cd: 0.060, cm: -0.08, vfe: 180, deg: 32 }],
    startFlap: 3, landFlap: 3, toFlap: 1,
    CLA: 5.7, KIND: 0.038, CD0: 0.019, CDG: 0.016,
    CLQ: 5.4, CLDE: -0.338, CM0: 0.04, CMA: -1.26, CMQ: -20.8, CMAD: -3.2, CMDE: 1.34,
    CYB: -0.96, CYDR: -0.175, CLB: -0.15, CLP: -0.45, CLR: 0.101, CLDA: 0.2, CLDR: -0.007,
    CNB: 0.15, CNP: -0.121, CNR: -0.30, CNDA: -0.004, CNDR: 0.109,
    DEMAX: 0.44, DAMAX: 0.35, DRMAX: 0.45, yawDamper: true, spoilers: true, reverse: true, retract: true,
    gear: [ // wheelbase 25.38 m, track 10.68 m; the mains are four-wheel bogies
      { o: V(0, -4.8, -23.38), Fst: 1.45e5, stroke: 0.50, cc: 4.6e4, cr: 1.7e5, c1: 2.6e4, nose: true },
      { o: V(-5.34, -4.9, 2.0), Fst: 8.1e5, stroke: 0.62, cc: 2.0e5, cr: 8.7e5, c1: 8.7e4 },
      { o: V(5.34, -4.9, 2.0), Fst: 8.1e5, stroke: 0.62, cc: 2.0e5, cr: 8.7e5, c1: 8.7e4 }],
    hard: { belly: [V(0, -2.7, -16), V(0, -2.7, 9)], tail: V(0, -1.75, 16.5), eng: [V(-9.37, -3.95, -6), V(9.37, -3.95, -6)], tip: [V(-30, 1.0, 11), V(30, 1.0, 11)] },
    eye: V(-0.53, 0.97, -26.95), chase: [71, 14.5], path: { final: [4300, 3000], r: 1100, lead: 250 }, shadowR: 26
  },
  b738: {
    id: 'b738', name: '737-800', full: 'Boeing 737-800 class', kind: 'jet', law: 'direct',
    blurb: 'Conventional Boeing: stick moves the surfaces, yaw damper only. Low engines, strong pitch-up with power, tail strikes past ~9°. Flaps 30 to land.',
    stats: ['35.8 m span', '62 t landing', '2 × 117 kN', 'VREF30 ~140 kt'],
    M: 62000, S: 124.6, B: 35.8, CH: 3.96, IX: 4.3e6, IY: 5.7e6, IZ: 1.45e6,
    TMAX: 117000, engines: 2, TARM: 1.9, spool: [7, 15], idle: 21, idleFlt: 26, idleApp: 32, revMax: 80, engine: 'CFM56-7B26',
    // Boeing: no detents, lever angle maps straight to an N1 command; the autothrottle physically moves the levers
    leverMap: [[0, 0], [1, 100]], detents: [], vappK: 1.23, vappAdd: 5,
    flaps: [ // 737NG detents UP 1 2 5 10 15 25 30 40 (VFE 250 250 250 210 200 190 175 162)
      { n: 'UP', cl0: 0.18, ac: 15.0, cd: 0.000, cm: 0.00, vfe: 340, deg: 0 },
      { n: '1', cl0: 0.30, ac: 15.5, cd: 0.004, cm: -0.01, vfe: 250, deg: 1 },
      { n: '2', cl0: 0.37, ac: 15.5, cd: 0.007, cm: -0.015, vfe: 250, deg: 2 },
      { n: '5', cl0: 0.48, ac: 15.2, cd: 0.012, cm: -0.02, vfe: 250, deg: 5 },
      { n: '10', cl0: 0.60, ac: 15.0, cd: 0.020, cm: -0.03, vfe: 210, deg: 10 },
      { n: '15', cl0: 0.68, ac: 14.8, cd: 0.028, cm: -0.04, vfe: 200, deg: 15 },
      { n: '25', cl0: 0.80, ac: 14.5, cd: 0.045, cm: -0.05, vfe: 190, deg: 25 },
      { n: '30', cl0: 0.93, ac: 14.3, cd: 0.062, cm: -0.06, vfe: 175, deg: 30 },
      { n: '40', cl0: 1.04, ac: 14.0, cd: 0.090, cm: -0.07, vfe: 162, deg: 40 }],
    startFlap: 5, gameFlap: 6, landFlap: 7, toFlap: 3,
    CLA: 5.8, KIND: 0.042, CD0: 0.022, CDG: 0.020,
    CLQ: 5.4, CLDE: -0.32, CM0: 0.03, CMA: -1.35, CMQ: -22, CMAD: -3.4, CMDE: 1.30,
    CYB: -0.96, CYDR: -0.17, CLB: -0.17, CLP: -0.43, CLR: 0.11, CLDA: 0.17, CLDR: -0.007,
    CNB: 0.16, CNP: -0.12, CNR: -0.30, CNDA: -0.006, CNDR: 0.105,
    DEMAX: 0.44, DAMAX: 0.35, DRMAX: 0.45, yawDamper: true, spoilers: true, reverse: true, retract: true,
    gear: [ // wheelbase 15.6 m, track 5.72 m; sits lower than the A320
      { o: V(0, -3.15, -14.6), Fst: 4.4e4, stroke: 0.36, cc: 1.5e4, cr: 6e4, c1: 9e3, nose: true },
      { o: V(-2.86, -3.2, 1.0), Fst: 2.82e5, stroke: 0.45, cc: 8e4, cr: 3e5, c1: 3e4 },
      { o: V(2.86, -3.2, 1.0), Fst: 2.82e5, stroke: 0.45, cc: 8e4, cr: 3e5, c1: 3e4 }],
    hard: { belly: [V(0, -1.8, -11), V(0, -1.8, 7)], tail: V(0, -0.1, 17.8), eng: [V(-4.9, -2.55, -6), V(4.9, -2.55, -6)], tip: [V(-17.8, 1.4, 5), V(17.8, 1.4, 5)] }, // tail strike ~9° compressed / 11° extended
    eye: V(-0.53, 0.72, -16.1), chase: [46, 9], path: { final: [4300, 3000], r: 1100, lead: 250 }, shadowR: 16
  },
  c172: {
    id: 'c172', name: 'Cessna 172', full: 'Cessna 172S class', kind: 'prop', law: 'direct',
    blurb: 'Light single. Slow, very responsive, no yaw damper: use rudder against adverse yaw and engine torque. Flaps 30 to land.',
    stats: ['11.0 m span', '1,045 kg', '180 hp', 'Approach 65 kt'],
    M: 1045, S: 16.2, B: 11.0, CH: 1.49, IX: 1825, IY: 2667, IZ: 1285,
    HP: 134000, PROP_T0: 2600, TARM: 0.05, spool: [70, 90], idle: 25, engine: 'Lycoming IO-360-L2A',
    // 180 hp at 2700 rpm, 76 in fixed-pitch prop: thrust/power coefficients vs advance ratio J = V/(nD)
    rpmMax: 2700, D: 1.93, Ct0: 0.10, Jt: 0.95, Cp0: 0.058, Jp: 1.05, Iprop: 1.7, leverMap: [[0, 0], [1, 100]], detents: [], vappK: 1.3, vappAdd: 0,
    flaps: [ // 0 10 20 30 (VFE 110 for 10°, 85 beyond)
      { n: '0', cl0: 0.31, ac: 15.0, cd: 0.000, cm: 0.00, vfe: 163, deg: 0 },
      { n: '10', cl0: 0.45, ac: 14.5, cd: 0.010, cm: -0.01, vfe: 110, deg: 10 },
      { n: '20', cl0: 0.58, ac: 14.0, cd: 0.025, cm: -0.02, vfe: 85, deg: 20 },
      { n: '30', cl0: 0.68, ac: 13.5, cd: 0.045, cm: -0.03, vfe: 85, deg: 30 }],
    startFlap: 2, landFlap: 2, toFlap: 0,
    CLA: 5.143, KIND: 0.054, CD0: 0.031, CDG: 0,
    CLQ: 3.9, CLDE: -0.43, CM0: -0.015, CMA: -0.89, CMQ: -12.4, CMAD: -5.2, CMDE: 1.28,
    CYB: -0.31, CYDR: -0.187, CLB: -0.089, CLP: -0.47, CLR: 0.096, CLDA: 0.178, CLDR: -0.0147,
    CNB: 0.065, CNP: -0.03, CNR: -0.099, CNDA: -0.053, CNDR: 0.0657,
    DEMAX: 0.40, DAMAX: 0.35, DRMAX: 0.30, yawDamper: false, spoilers: false, reverse: false, retract: false,
    gear: [ // wheelbase 65 in (1.65 m), track 2.54 m; spring-steel mains, oleo nose strut
      { o: V(0, -1.2, -1.35), Fst: 1900, stroke: 0.12, cc: 2.5e3, cr: 8e3, c1: 600, nose: true },
      { o: V(-1.27, -1.15, 0.3), Fst: 4400, stroke: 0.14, cc: 7e3, cr: 2.4e4, c1: 1800 },
      { o: V(1.27, -1.15, 0.3), Fst: 4400, stroke: 0.14, cc: 7e3, cr: 2.4e4, c1: 1800 }],
    hard: { belly: [V(0, -0.75, -1.0), V(0, -0.6, 2.0)], tail: V(0, -0.35, 5.0), eng: [V(0, -0.86, -2.05), V(0, -0.86, -2.05)], tip: [V(-5.5, 1.15, 0.2), V(5.5, 1.15, 0.2)] }, // prop tip clearance 11.25 in
    eye: V(-0.3, 0.55, -0.45), chase: [15, 3.2], path: { final: [1900, 1500], r: 320, lead: 120 }, shadowR: 5
  }
};
export const PLANE_IDS = ['a320', 'a330', 'b738', 'c172'];
export const DAILY_IDS = ['a320', 'b738', 'c172']; // the daily draw is published ahead of time, so this list stays as it is
