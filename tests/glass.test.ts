import { expect, it } from 'vitest';
import { shatter } from '../src/game/glass';
import { randomFrom } from '../src/sim/course';

it('a broken pane falls into many different pieces that fill it without a gap', () => {
  for (const [x, y] of [[0, 1], [4.8, 0.6], [-5.1, 3]]) {
    const pieces = shatter(-5.5 - x, 5.5 - x, -y, 4.8 - y, randomFrom(3)), sizes: number[] = [];
    for (const { shape } of pieces) {
      let a = 0;
      shape.forEach((p, i) => { const q = shape[(i + 1) % shape.length]; a += (p[0] * q[1] - q[0] * p[1]) / 2; expect(p[0]).toBeGreaterThan(-5.5 - x - 1e-9); expect(p[1]).toBeLessThan(4.8 - y + 1e-9); });
      sizes.push(a);
    }
    expect(sizes.reduce((a, b) => a + b, 0)).toBeCloseTo(11 * 4.8, 1);
    expect(pieces.length).toBeGreaterThan(200); expect(pieces.length).toBeLessThan(600);
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(100);
    expect(pieces.some((p) => p.edge)).toBe(true);
  }
});
