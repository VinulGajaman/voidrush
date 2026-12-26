import { expect, it } from 'vitest';
import { power } from '../src/game/power';
import { Adapt, budgetOf, slowestOf } from '../src/game/adapt';
import { guess } from '../src/game/clock';
import { levelOf } from '../src/game/probe';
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

it('lets a small computer begin small, and asks again when the card is another one', () => {
  Object.assign(settings, { graphics: 'auto', power: 3, scale: 5, card: '', small: false });
  expect(power.knows('intelxe')).toBe(false); power.meet('intelxe', 1); expect(settings.power).toBe(1); expect(settings.scale).toBeLessThan(5); expect(power.start(null)).toBe(1); expect(power.light).toBe(true);
  // What it has learned since then counts more than the short test.
  expect(power.knows('intelxe')).toBe(true); settings.power = 2; expect(power.start(null)).toBe(2); expect(power.light).toBe(false);
  expect(power.knows('nvidiaampere')).toBe(false); power.meet('nvidiaampere', 3); expect(settings.power).toBe(3); expect(settings.scale).toBe(5);
  // Who played before there was this test has already found out what is too much.
  Object.assign(settings, { power: 1, card: '' }); power.meet('nvidiaampere', 3); expect(settings.power).toBe(1);
  // A choice of the player is never touched.
  Object.assign(settings, { graphics: 'best', power: 3, card: '' }); expect(power.knows('intelxe')).toBe(true); expect(power.start(null)).toBe(3); settings.graphics = 'auto';
});
it('takes one last step where even the lowest level is too much', () => {
  Object.assign(settings, { graphics: 'auto', power: 1, small: false }); power.start(null); expect(power.lines).toBe(720);
  expect(run(24, true, false, 30)).toBe(0); expect(run(40, true, false, 5)).toBe(1); expect(power.lines).toBe(600); expect(settings.small).toBe(true); expect(run(40, true, false, 30)).toBe(0);
  expect(power.start(null)).toBe(1); expect(power.lines).toBe(600); expect(run(4, false, true, 30)).toBe(1); expect(power.lines).toBe(720); expect(power.level).toBe(1);
});
it('sorts cards by how long they need', () => { expect([0.5, 4.5, 10, 20, 60, Infinity].map(levelOf)).toEqual([3, 3, 2, 1, 1, 1]); });
it('guesses from the pictures where a card cannot be timed', () => {
  // On the beat: nothing is known but that it is fast enough. Late: the card, unless the processor was busy all the time.
  const b = budgetOf(16.7); expect(guess(16.7, 5, 16.7)).toBeLessThan(b); expect(guess(33.3, 5, 16.7)).toBeGreaterThan(25); expect(guess(33.3, 31, 16.7)).toBeLessThan(b); expect(guess(500, 5, 16.7)).toBeLessThan(b);
});
it('gives a fast card that cannot be timed the full size on every screen, and a slow one a small size for this time only', () => {
  const play = (hz: number, start: number, gap: number) => {
    const beat = 1000 / hz, adapt = new Adapt(start, budgetOf(beat), slowestOf(beat)); let gpu = 6;
    for (let t = 0; t < 240; t += gap / 1000) { gpu += (guess(gap, 4, beat) - gpu) * 0.06; adapt.update(gpu, gap / 1000); power.update(gpu, adapt.lowest, adapt.highest, gap / 1000, false); }
    return adapt.index;
  };
  for (const hz of [60, 75, 90, 100, 120, 144, 165, 200, 240, 300, 360]) for (const start of [0, 5]) {
    Object.assign(settings, { graphics: 'auto', power: 3, small: false }); power.start(null); expect(play(hz, start, 1000 / hz), `${hz} from ${start}`).toBe(5); expect(power.level).toBe(3);
  }
  expect(play(60, 5, 50)).toBe(0); expect(power.level).toBe(1); expect(settings.power).toBe(3); expect(settings.small).toBe(false); expect(power.start(null)).toBe(3);
});
it('draws what the player has chosen in its own size, whatever was found out before', () => {
  Object.assign(settings, { graphics: 'auto', power: 1, small: true }); power.start(null); expect(power.lines).toBe(600);
  settings.graphics = 'fast'; expect(power.chosen()).toBe(true); expect(power.level).toBe(1); expect(power.lines).toBe(720); expect(power.chosen()).toBe(false); power.start(null); expect(power.lines).toBe(720);
  settings.graphics = 'auto'; expect(power.chosen()).toBe(true); expect(power.lines).toBe(600);
});
