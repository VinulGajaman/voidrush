import { expect, it } from 'vitest';
import { gaze } from '../src/game/camera';

it('keeps the eyes on the way ahead while swinging, and turns them smoothly in a full circle', () => {
  for (let a = -1.15; a <= 1.15; a += 0.05) expect(Math.abs(a + gaze(a))).toBeLessThan(0.35);
  // Over the top there is no jump and the view never turns back.
  for (let a = 0, before = gaze(0); a < 13; a += 0.02) { const now = a + gaze(a); expect(now - before).toBeGreaterThan(-0.001); expect(now - before).toBeLessThan(0.075); before = now; }
});
