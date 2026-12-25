import { describe, expect, it } from 'vitest';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import { WOODS } from '../src/sim/woods';

/** Plays a stretch of forest and says where it went wrong. */
function play(course: Course, metres: number, late = 0, speed: number | null = null) {
  const r = new Runner(course), bot = new Bot(course, late); let stumbles = 0;
  r.fixedCruise = speed; if (speed) r.vs = speed;
  while (r.s < metres && r.mode !== 'dead' && r.time < 600) { course.update(r.s, r.time); r.step(bot.play(r)); for (const e of r.events.splice(0)) if (e.type === 'stumble') stumbles++; }
  const at = course.placed.find((p) => r.s >= p.s0 && r.s < p.s1);
  return { r, stumbles, where: r.mode === 'dead' ? `${at?.name} at ${(r.s - (at?.s0 ?? 0)).toFixed(1)} m, y ${(r.y - (at?.y0 ?? 0)).toFixed(1)}, ${r.cause}` : 'fine' };
}
const names = WOODS.map((r) => r.name);

describe('every forest piece', () => {
  it.each(names)('%s can be passed at every speed, in many forms', (name) => {
    for (const speed of [8, 10, 12.5, 14]) for (let seed = 1; seed <= 7; seed++) {
      const { where, stumbles } = play(new Course(seed, { map: 'forest', only: [name], speed }), 420, 0, speed);
      expect(`${speed} m/s, seed ${seed}: ${where}, ${stumbles}`).toBe(`${speed} m/s, seed ${seed}: fine, 0`);
    }
  });
});
describe('whole forest runs', () => {
  it.each([1, 2, 3, 4, 5, 6])('seed %d is passed for 10 km, shows the great moments early and every piece, has a bike ride, a flight and no cars', (seed) => {
    const c = new Course(seed, { map: 'forest' }), seen = new Set<string>(), r = new Runner(c), bot = new Bot(c); let rode = false, flew = false;
    const early = new Set<string>();
    while (r.s < 10000 && r.mode !== 'dead') { c.update(r.s, r.time); r.step(bot.play(r)); for (const p of c.placed) { seen.add(p.name); if (r.s < 6000) early.add(p.name); } r.events.length = 0; expect(c.rides.length).toBe(0); rode ||= r.mode === 'bike'; flew ||= r.mode === 'fly'; }
    expect(r.mode).not.toBe('dead'); expect(rode && flew).toBe(true); expect(['timber', 'rockslide', 'falls'].filter((n) => !early.has(n))).toEqual([]); expect([...names].filter((n) => !seen.has(n))).toEqual([]);
  });
});
