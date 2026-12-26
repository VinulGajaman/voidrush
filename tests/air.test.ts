import { expect, it } from 'vitest';
import { turnOf } from '../src/game/air';

it('draws the shadow areas in turns, so that no picture has much more work than another', () => {
  for (const level of [1, 2, 3]) {
    const drawn = Array.from({ length: 12 }, (_, i) => [0, 1, 2].filter((a) => turnOf(i, a, level)));
    // None of the three is ever forgotten, and never all of them at once.
    for (const a of [0, 1, 2]) for (let i = 0; i < 6; i++) expect(drawn.slice(i, i + 6).some((d) => d.includes(a))).toBe(true);
    expect(Math.max(...drawn.map((d) => d.length))).toBeLessThan(3);
    // On a small computer there is one of them for each picture.
    if (level === 1) expect(drawn.map((d) => d.length)).toEqual(Array(12).fill(1)); else expect(drawn.every((d) => d.includes(0))).toBe(true);
  }
});
