import { describe, expect, it } from 'vitest';
import { Drops, MOST } from '../src/game/drops';

const still = { x: 0, y: 0, z: 0 }, none = { x: 0, y: 0 }, down = { x: 0, y: 1 };
/** One drop on the glass; `hold` is made the same for all. */
function one(x: number, y: number, r: number) { const d = new Drops(); d.add(x, y, r); d.list[0].hold = 1; d.list[0].seed = 0.5; return d; }
const run = (d: Drops, seconds: number, air = still, pull = down) => { for (let t = 0; t < seconds; t += 1 / 60) d.step(1 / 60, air, pull, none); };
const biggest = (d: Drops) => d.list.reduce((a, b) => (b.r > a.r ? b : a));

describe('water on the glass', () => {
  it('a small drop sticks to a still pane, a big one runs down', () => {
    const small = one(0.1, 0, 0.009), big = one(0.1, -0.2, 0.034); run(small, 0.6); run(big, 0.6);
    expect(small.list[0].x).toBe(0.1); expect(small.list[0].y).toBe(0); expect(biggest(big).y).toBeGreaterThan(-0.15);
  });
  it('the wind of a fast run drives drops from the middle outward, the faster the more', () => {
    const way = (z: number) => { const d = one(0.5, 0, 0.022); run(d, 0.15, { x: 0, y: 0, z }, none); return biggest(d).x - 0.5; };
    expect(way(1)).toBeLessThan(0.002); expect(way(9)).toBeGreaterThan(0.01); expect(way(14)).toBeGreaterThan(way(9));
  });
  it('in a fall the air pushes the water up the glass', () => {
    const d = one(0, 0.1, 0.022); run(d, 0.3, { x: 0, y: -16, z: 6 }, none); expect(biggest(d).y).toBeLessThan(0.09);
  });
  it('two drops that touch become one and lose no water', () => {
    const d = one(0, 0, 0.01); d.add(0.012, 0, 0.012); d.step(1 / 120, still, none, none);
    expect(d.list.length).toBe(1); expect(d.list[0].r ** 3 / (0.01 ** 3 + 0.012 ** 3)).toBeGreaterThan(0.97); expect(d.list[0].r ** 3 / (0.01 ** 3 + 0.012 ** 3)).toBeLessThan(1.001);
  });
  it('never holds more than it can draw, and dries', () => {
    const d = new Drops(); for (let i = 0; i < 1200; i++) { d.rain(); if (i % 30 === 0) d.splash(1, i % 60 === 0); d.step(1 / 60, { x: 2, y: 0, z: 13 }, down, none); expect(d.list.length).toBeLessThanOrEqual(MOST); for (const q of d.list) expect(Number.isFinite(q.x + q.y + q.r)).toBe(true); }
    run(d, 40, { x: 0, y: 0, z: 10 }); expect(d.list.length).toBe(0);
  });
});
