import './setup.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the soft shadow patch finds its place in the shader library and leaves the rest alone', async () => {
  const { softShadows } = await import('../js/world/fx.js'), C = THREE.ShaderChunk, k = 'shadowmap_pars_fragment', before = C[k]; softShadows(true); const after = C[k];
  assert.ok(after.includes('// PCSS')); assert.ok(after.includes('SHADOWMAP_TYPE_VSM')); assert.equal((after.match(/\{/g) || []).length, (after.match(/\}/g) || []).length); assert.notEqual(before, after);
  softShadows(true); assert.equal(C[k], after, 'patched once only');
});
test('lamps are only brighter than white when bloom is there to catch it', async () => { const { setTier, EMIT } = await import('../js/world/fx.js'); setTier(3); assert.ok(EMIT.value > 1); setTier(0); assert.equal(EMIT.value, 1); });
test('the flow map neither piles particles up nor thins them out', async () => {
  const { flowMap } = await import('../js/world/drift.js'), t = flowMap(), n = t.image.width, d = t.image.data, at = (x, y, c) => (d[(((y + n) % n) * n + (x + n) % n) * 4 + c] / 255 - 0.5) * 2; let worst = 0, speed = 0;
  for (let y = 0; y < n; y += 3) for (let x = 0; x < n; x += 3) { const div = (at(x + 1, y, 0) - at(x - 1, y, 0) + at(x, y + 1, 1) - at(x, y - 1, 1)) / 2; worst = Math.max(worst, Math.abs(div)); speed = Math.max(speed, Math.hypot(at(x, y, 0), at(x, y, 1))); }
  assert.ok(speed > 0.5, 'it moves'); assert.ok(worst < 0.02, `divergence ${worst}`);
});
test('the daily draw and the flight model know nothing about the effects', () => { for (const f of ['challenge', 'sim', 'weather', 'score']) { let s = ''; try { s = readFileSync(new URL(`../js/core/${f}.js`, import.meta.url), 'utf8'); } catch (e) { continue; } assert.ok(!/world\/(fx|flora|drift)/.test(s)); } });
