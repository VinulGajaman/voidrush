import { describe, expect, it } from 'vitest';
import { Bot } from '../src/sim/bot';
import { Course, TUNNEL, type MapName } from '../src/sim/course';
import { Runner } from '../src/sim/runner';

/** Runs through several worlds as the game does: at the turn of each tunnel the next course takes over. */
function tour(seed: number, visits: number, stay: number) {
  let c = new Course(seed, { map: 'city', visit: 170, stay, drive: Infinity, fly: Infinity }), b = new Bot(c); const r = new Runner(c), seen: MapName[] = ['city'], jumps: number[] = [];
  for (let i = 0; i < 120 * 240 && r.mode !== 'dead' && seen.length <= visits; i++) {
    c.update(r.s, r.time); r.step(b.play(r)); r.events.length = 0;
    if (c.exit && r.s >= c.exit.turn) {
      const map = c.map === 'city' ? 'forest' : 'city', y = r.y, next = new Course(seed + 7919 * seen.length, { map, visit: 170, stay, drive: Infinity, fly: Infinity, from: { s: c.exit.s, y: c.exit.y, time: r.time } });
      expect(next.placed[0].s0).toBe(c.exit.s); expect(c.placed.at(-1)!.s1).toBeGreaterThan(r.s + 20);
      seen.push(map); r.cross((c = next)); b = new Bot(c); r.step(b.play(r)); jumps.push(Math.abs(r.y - y));
    }
  }
  return { r, seen, jumps };
}

describe('the run through both worlds', () => {
  it('goes on without a step from city to forest and back', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) { const { r, seen, jumps } = tour(seed, 4, 130); expect(r.mode, `seed ${seed} at ${r.s.toFixed(0)}, ${seen}`).not.toBe('dead'); expect(seen).toEqual(['city', 'forest', 'city', 'forest', 'city']); expect(Math.max(...jumps)).toBeLessThan(0.1); }
  });
  it('has the same walls on both sides of the turn', () => {
    const near = (map: MapName, leave: boolean) => { const c = new Course(4, leave ? { map, stay: 1, walk: true } : { map, walk: true, from: { s: 0, y: 0, time: 0 } }), s = leave ? c.exit!.s : 0, y = leave ? c.exit!.y : 0; return c.boxes.filter((q) => q.s0 - s <= TUNNEL.turn && q.s1 - s >= TUNNEL.turn).map((q) => [q.x0, q.x1, q.look === 'floor' ? 0 : q.y0 - y, q.look === 'ceiling' ? 9 : q.y1 - y, q.look].join()).sort(); };
    expect(near('city', true)).toEqual(near('forest', false)); expect(near('forest', true)).toEqual(near('city', false));
  });
  it('brings one ride in every visit, and the tunnel soon after it', () => {
    for (const [map, how] of [['city', 'drive'], ['city', 'fly'], ['forest', 'ride'], ['forest', 'fly']] as const) {
      const c = new Course(9, { map, visit: 170, drive: how === 'fly' ? Infinity : 20, fly: how === 'fly' ? 20 : Infinity }), names: string[] = []; let last = -1;
      for (let s = 0; s < 6000 && !c.exit; s += 5) { c.update(s, s / 10); for (const p of c.placed) if (p.id > last) { last = p.id; names.push(p.name); } }
      expect(names.filter((n) => n === 'drive' || n === 'ride' || n === 'fly')).toEqual([how]); expect(names.at(-1)).toBe('leave');
    }
  });
});
