import { expect, it } from 'vitest';
import { power } from '../src/game/power';
import { settings } from '../src/game/settings';

const run = (gpu: number, bottom: boolean, top: boolean, seconds: number) => { let n = 0; for (let t = 0; t < seconds; t += 1 / 60) if (power.update(gpu, bottom, top, 1 / 60)) n++; return n; };
it('finds the right level by itself, remembers it, and leaves a choice alone', () => {
  settings.graphics = 'auto'; settings.power = 3; expect(power.start(null)).toBe(3);
  expect(run(14, true, false, 30)).toBe(0); expect(run(25, false, false, 30)).toBe(0); expect(run(25, true, false, 1.5)).toBe(0); run(10, false, false, 0.1);
  expect(run(25, true, false, 3)).toBe(1); expect(settings.power).toBe(2); expect(run(30, true, false, 30)).toBe(1); expect(power.level).toBe(1); expect(power.lines).toBe(720);
  expect(power.start(null)).toBe(1); expect(run(4, false, true, 20)).toBe(0); expect(run(4, false, true, 10)).toBe(1); expect(power.level).toBe(2);
  settings.graphics = 'best'; expect(power.chosen()).toBe(true); expect(power.level).toBe(3); expect(run(60, true, false, 30)).toBe(0);
  settings.graphics = 'auto'; settings.power = 2; power.gaveUp(); expect(settings.power).toBe(1); power.gaveUp(); expect(settings.power).toBe(1);
});
