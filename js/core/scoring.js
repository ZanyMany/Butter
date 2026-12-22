// Scoring. The three categories and their formulas are the ones Butter launched with.
import { clamp } from './math.js';
import { AIM } from './sim.js';

export function scoreOf(td, { bounce = false, tail = false } = {}) {
  const rate = Math.max(0, -td.vs - 60) / 4.6, crab = Math.max(0, td.crab - 4) * 3;
  const smooth = clamp(100 - rate - crab - (bounce ? 20 : 0) - (tail ? 25 : 0), 0, 100);
  const centre = clamp(100 - Math.max(0, Math.abs(td.x) - 0.6) * 8, 0, 100);
  const zone = clamp(100 - Math.max(0, Math.abs(td.d - AIM) - 25) * 0.3, 0, 100);
  const penalties = [];
  if (crab >= 1) penalties.push({ n: Math.round(td.crab) + '° sideways', v: -Math.round(crab) });
  if (bounce) penalties.push({ n: 'Bounced', v: -20 });
  if (tail) penalties.push({ n: 'Tail strike', v: -25 });
  return { smooth, centre, zone, total: Math.round((smooth + centre + zone) / 3), penalties };
}
export const TIERS = [
  { id: 'butter', n: 'Butter', min: 92, line: 'They will be talking about that one in the cabin.' },
  { id: 'greaser', n: 'Greaser', min: 80, line: 'Barely felt it.' },
  { id: 'solid', n: 'Solid', min: 65, line: 'A good, honest landing.' },
  { id: 'firm', n: 'Firm', min: 45, line: 'Everyone knows we have arrived.' },
  { id: 'survived', n: 'Survived', min: 1, line: 'Any landing you can walk away from.' },
  { id: 'crashed', n: 'Crashed', min: -1, line: '' },
];
export const tierOf = t => TIERS.find(x => t >= x.min);

export const fmt = {
  rate: vs => Math.abs(Math.round(vs)) + ' fpm',
  centre: x => { const v = Math.abs(x).toFixed(1); return v === '0.0' ? 'on the line' : v + ' m ' + (x > 0 ? 'right' : 'left'); },
  zone: dz => Math.abs(dz) <= 25 ? 'in the blocks' : Math.abs(Math.round(dz)) + ' m ' + (dz > 0 ? 'long' : 'short'),
};
// One sentence: what cost the most, and what to do about it next time.
export function advice(sc, td, { bounce, tail, crashed, plane } = {}) {
  const flare = plane === 'c172' ? '10 ft' : '30 ft';
  if (crashed) {
    if (/short/i.test(crashed)) return 'Add thrust earlier and keep the path marker on the white blocks.';
    if (/end of the runway/i.test(crashed)) return 'Fly down to the runway, then close the throttle. It is fine to touch down before it feels perfect.';
    if (/hard|bottomed|strike|hit/i.test(crashed)) return `Start raising the nose at about ${flare} and let the descent slow before the wheels touch.`;
    if (/nose/i.test(crashed)) return 'Hold the nose up in the flare so the main wheels touch first.';
    if (/gear/i.test(crashed)) return 'Lower the landing gear before you reach 1,000 ft.';
    if (/off the runway/i.test(crashed)) return 'Line up early. Small bank angles are enough once you are on final.';
    if (/lost/i.test(crashed)) return 'Follow the gates round the turn, then line up with the runway.';
    return 'Keep the path marker on the runway and fly small corrections.';
  }
  if (tail) return 'Too much nose-up. Hold the attitude in the flare instead of pulling further.';
  if (bounce) return 'Close the throttle and hold the nose where it is after the first touch.';
  const w = Math.min(sc.smooth, sc.centre, sc.zone);
  if (w >= 92) return 'Nothing to fix. Do that again.';
  if (w === sc.smooth) return td.crab > 6 && (td.crab - 4) * 3 > (-td.vs - 60) / 4.6 ? 'Straighten the nose with rudder in the last few feet.' : `Begin the flare at about ${flare} and ease the nose up a little more.`;
  if (w === sc.centre) return `You drifted ${td.x > 0 ? 'right' : 'left'}. Aim to be lined up by 500 ft and keep correcting to touchdown.`;
  return td.d > AIM ? 'You floated. Close the throttle in the flare and aim for the white blocks.' : 'You touched down early. Keep a little more height over the threshold.';
}
