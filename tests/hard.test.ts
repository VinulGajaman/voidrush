import { describe, expect, it } from 'vitest';
import { Chauffeur, Drive } from '../src/car/drive';
import { Road } from '../src/car/road';
import { Bot } from '../src/sim/bot';
import { Course, type MapName } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import { hardAt } from '../src/sim/tuning';

/** A run that has already lasted ten minutes: as fast and as hard as it gets. */
function late(map: MapName, seed: number, seconds: number, keys = 0) {
  const c = new Course(seed, { map, from: { s: 0, y: 0, time: 600 }, drive: 1e9, fly: 1e9 }), r = new Runner(c), bot = new Bot(c, keys); r.s = r.ps = 20; r.time = 600; r.vs = r.cruise;
  while (r.time < 600 + seconds && r.mode !== 'dead') { c.update(r.s, r.time); r.step(bot.play(r)); r.events.length = 0; }
  return { r, where: r.mode === 'dead' ? `${r.cause} in ${c.placed.find((p) => r.s < p.s1)?.name}` : 'alive' };
}

for (const map of ['city', 'forest'] as const) describe(`late in the ${map}`, () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %d can still be run', (seed) => { expect(late(map, seed, 150).where).toBe('alive'); });
  it('still forgives keys pressed 30 ms early or late', () => {
    const died: string[] = []; for (const keys of [-0.03, 0.03]) for (let seed = 40; seed < 46; seed++) { const { where } = late(map, seed, 70, keys); if (where !== 'alive') died.push(`${seed} ${keys}: ${where}`); }
    expect(died).toEqual([]);
  });
});

describe('late on the road', () => {
  it('there are more cars, and nearly every road can be driven to its end', () => {
    let done = 0, more = 0; const n = 40;
    for (let seed = 1; seed <= n; seed++) {
      const road = new Road(seed, undefined, 0.95), d = new Drive(road, seed % 2 === 0), who = new Chauffeur(); more += road.spawns.length - new Road(seed).spawns.length;
      for (let t = 0; t < 90 && d.phase !== 'done' && d.wreck < 1; t += 1 / 120) { d.step(who.play(d)); d.events.length = 0; } if (d.phase === 'done') done++;
    }
    expect(more / n).toBeGreaterThan(1.5); expect(done).toBeGreaterThanOrEqual(n * 0.8);
  }, 60000);
  it('never closes all three lanes at one place', () => {
    for (let seed = 1; seed < 200; seed++) { const { spawns } = new Road(seed, undefined, 1); for (const a of spawns) expect(new Set(spawns.filter((b) => Math.abs(b.meet - a.meet) < 14 && b.pace > 0).map((b) => b.lane)).size, `${seed} at ${a.meet}`).toBeLessThan(3); }
  });
});

it('gets hard slowly, and never quite', () => { expect(hardAt(45)).toBe(0); expect(hardAt(180)).toBeLessThan(0.45); expect(hardAt(600)).toBeGreaterThan(0.85); expect(hardAt(1e5)).toBeLessThanOrEqual(1); });
