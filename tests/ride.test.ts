import { expect, test } from 'vitest';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import { Bot } from '../src/sim/bot';
test.each([1, 2, 3, 4])('seed %d: a car comes after half a minute and then every two to three minutes, and running goes on after it', (seed) => {
  const c = new Course(seed), r = new Runner(c), bot = new Bot(c), at: number[] = []; let was = false;
  while (r.time < 420 && r.mode !== 'dead') { c.update(r.s, r.time); r.step(bot.play(r)); r.events.length = 0; const on = c.placed.some((p) => p.name === 'drive' && r.s >= p.s0 && r.s < p.s1); if (on && !was) at.push(r.time); was = on; }
  expect(r.mode).not.toBe('dead'); expect(at.length).toBe(3); expect(at[0]).toBeLessThan(50);
  for (let i = 1; i < at.length; i++) { expect(at[i] - at[i - 1]).toBeGreaterThan(120); expect(at[i] - at[i - 1]).toBeLessThan(180); }
}, 30000);
