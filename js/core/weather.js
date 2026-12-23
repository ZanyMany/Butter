// Weather and light. `vis` is visibility in metres, `ceil`/`top` the cloud layer in metres above the field (null = no solid layer).
// Weather changes what you can see and, for rain, how much grip the runway has. Wind and gusts are separate numbers and always shown.
// `storm` (1 rough, 2 severe) is the exception: squalls that surge, veer and sink on top of the reported wind. See windAt in sim.js.
export const WEATHER = {
  clear:     { id: 'clear',     n: 'Clear',           vis: 30000, ceil: null, top: null, cloud: 0.12, grey: 0,    d: 0 },
  scattered: { id: 'scattered', n: 'Scattered cloud', vis: 26000, ceil: null, top: null, cloud: 1,    grey: 0.08, d: 0 },
  overcast:  { id: 'overcast',  n: 'Overcast',        vis: 14000, ceil: 420,  top: 800,  cloud: 0,    grey: 0.75, d: 0.3 },
  mist:      { id: 'mist',      n: 'Mist',            vis: 3500,  ceil: null, top: null, cloud: 0.3,  grey: 0.4,  d: 0.6 },
  rain:      { id: 'rain',      n: 'Rain',            vis: 6000,  ceil: 330,  top: 900,  cloud: 0,    grey: 0.85, d: 0.7, rain: 1, wet: true },
  squall:    { id: 'squall',    n: 'Squalls',         vis: 4500,  ceil: 300,  top: 1200, cloud: 0,    grey: 0.95, d: 1.0, rain: 1.7, wet: true, gusty: true },
  storm:     { id: 'storm',     n: 'Severe storm',    vis: 3200,  ceil: 260,  top: 2200, cloud: 0,    grey: 1,    d: 1.5, rain: 3.2, wet: true, gusty: true, storm: 2, gloom: 0.5 },
  lowcloud:  { id: 'lowcloud',  n: 'Low cloud',       vis: 7000,  ceil: 120,  top: 500,  cloud: 0,    grey: 0.85, d: 1.2 },
  snow:      { id: 'snow',      n: 'Snow showers',    vis: 3000,  ceil: 360,  top: 900,  cloud: 0,    grey: 0.8,  d: 0.9, snow: 1, wet: true },
  dust:      { id: 'dust',      n: 'Blowing dust',    vis: 3200,  ceil: null, top: null, cloud: 0.1,  grey: 0.35, d: 0.8, dust: true },
  fog:       { id: 'fog',       n: 'Fog',             vis: 900,   ceil: null, top: null, cloud: 0,    grey: 0.9,  d: 1.5 },
};
// clock times are for the briefing only; the sun position is what matters
export const TIMES = {
  dawn:    { id: 'dawn',    n: 'Dawn',        clock: '06:40', top: 0x4668a4, mid: 0xb99bb0, hor: 0xf8bd8e, fog: 0xe2b096, hemi: 0.72, sun: 0.95, sunC: 0xffc08c, sunEl: 7,  sunAz: 72, tint: 0.96, d: 0 },
  morning: { id: 'morning', n: 'Morning',     clock: '09:30', top: 0x3474c4, mid: 0x86b4dd, hor: 0xdfe6e6, fog: 0xcfdde4, hemi: 0.82, sun: 1.1,  sunC: 0xfff0d8, sunEl: 32, sunAz: 50, tint: 1, d: 0 },
  midday:  { id: 'midday',  n: 'Midday',      clock: '12:45', top: 0x2f78cf, mid: 0x82b7e6, hor: 0xcfe6f7, fog: 0xc6dcec, hemi: 0.88, sun: 1.12, sunC: 0xffffff, sunEl: 58, sunAz: 160, tint: 1, d: 0 },
  golden:  { id: 'golden',  n: 'Golden hour', clock: '18:10', top: 0x3d6db0, mid: 0xc4ab93, hor: 0xffcf86, fog: 0xe8bd86, hemi: 0.68, sun: 1.12, sunC: 0xffb765, sunEl: 13, sunAz: -128, tint: 0.95, d: 0 },
  dusk:    { id: 'dusk',    n: 'Dusk',        clock: '20:05', top: 0x232a58, mid: 0x75507a, hor: 0xff8a5b, fog: 0xa9676a, hemi: 0.5,  sun: 0.62, sunC: 0xff8a56, sunEl: 3.5, sunAz: -100, tint: 0.8, d: 0.2 },
  night:   { id: 'night',   n: 'Night',       clock: '23:15', top: 0x040814, mid: 0x0b1630, hor: 0x1d2c4e, fog: 0x131d33, hemi: 0.42, sun: 0.22, sunC: 0x9db4e6, sunEl: 40, sunAz: 30, tint: 0.4, dark: true, d: 0.5 },
};
export const WEATHER_IDS = Object.keys(WEATHER), TIME_IDS = Object.keys(TIMES);
