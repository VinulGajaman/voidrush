import { expect, test } from 'vitest';
import { between, now, sky, WOOD_MOODS, type MoodName } from '../src/game/weather';
import { rainPool } from '../src/game/water';

const names = Object.keys(WOOD_MOODS) as MoodName[];
/** How bright white ground in the open and the mist along the path come out. */
const ground = (n: MoodName) => { const m = WOOD_MOODS[n]; return (m.even[1] + m.beam[1] * 0.12) * m.exposure; }, mist = (n: MoodName) => { const m = WOOD_MOODS[n]; return (m.hazeFlat[1] * m.flat + m.ahead[1]) * m.exposure; };

test('rain and night in the wood are never black, and night stays darker than day', () => {
  for (const n of ['rain', 'dusk', 'night', 'nightRain'] as const) expect(ground(n), n).toBeGreaterThan(0.9);
  expect(ground('night')).toBeLessThan(ground('rain')); expect(ground('nightRain')).toBeLessThan(ground('rain')); expect(ground('rain')).toBeLessThan(ground('day'));
  // The mist where the path leads shines: more by day than by night.
  expect(mist('rain')).toBeGreaterThan(1.2); expect(mist('night')).toBeGreaterThan(0.3); expect(mist('night')).toBeLessThan(mist('rain'));
});
test('the light of the wood changes without a dip between night and rain at night', () => {
  const a = WOOD_MOODS.night, b = WOOD_MOODS.nightRain, low = Math.min(a.beam[1], b.beam[1]);
  for (let k = 0; k <= 1; k += 0.1) expect(between(a, b, k).beam[1]).toBeGreaterThan(low * 0.99);
  for (const p of names) for (const q of names) for (let k = 0; k <= 1; k += 0.25) for (const v of Object.values(between(WOOD_MOODS[p], WOOD_MOODS[q], k)).flat()) expect(Number.isFinite(v)).toBe(true);
});
test('rain stands on some of the trail, and on none of it when it is dry', () => {
  const share = () => { let n = 0; for (let s = 0; s < 400; s += 0.5) for (let x = -3.5; x <= 3.5; x++) if (rainPool(x, s) > 0.4) n++; return n / 6400; };
  now.soak.value = 0; expect(share()).toBe(0); now.soak.value = 1; const wet = share(); expect(wet).toBeGreaterThan(0.04); expect(wet).toBeLessThan(0.6); now.soak.value = 0; void sky;
});
