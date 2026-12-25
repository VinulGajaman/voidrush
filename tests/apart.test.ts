import { expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { apart, between, HAND, limbs, SLEEVE } from '../src/game/apart';

it('finds the shortest way between two lines', () => {
  const out = new Vector3(), v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  between(out, v(-1, 0, 0), v(1, 0, 0), v(0, 1, -1), v(0, 1, 1));
  expect(out.distanceTo(v(0, 1, 0))).toBeLessThan(1e-6);
  between(out, v(0, 0, 0), v(1, 0, 0), v(3, 0, 0), v(4, 1, 0));
  expect(out.distanceTo(v(2, 0, 0))).toBeLessThan(1e-6);
});
it('pushes a hand back to the side it came from, never through the other arm', () => {
  const a = limbs(), b = limbs(), last = new Vector3(), move = new Vector3();
  a.elbow.set(-0.3, 0, 0); a.wrist.set(-0.05, 0, 0); a.tip.set(0.1, 0, 0);
  // It comes from above and wants to go straight through.
  for (let y = 0.2; y > -0.06; y -= 0.004) {
    b.elbow.set(0.3, y + 0.1, 0); b.wrist.set(0.05, y, 0); b.tip.set(-0.1, y, 0);
    for (let i = 0; i < 4; i++) { apart(move, a, b, last); b.wrist.add(move); b.tip.add(move); }
    expect(b.wrist.y).toBeGreaterThan(HAND + Math.min(HAND, SLEEVE) - 0.012);
  }
});
