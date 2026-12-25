import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three/webgpu';
import { THICK, clear, close, wristAt, type Finger, type Shape } from '../src/game/grasp';

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
// The middle finger of the model as it rests: fingers point to -z, the palm faces -y.
const joints = [V(0, 0, -0.0899), V(0.0108, -0.0093, -0.1425), V(0.0149, -0.0198, -0.1649), V(0.0192, -0.0322, -0.1909)], parts = [0, 1, 2].map((j) => joints[j + 1].clone().sub(joints[j]));
const finger: Finger = { base: joints[0], parts, curls: parts.map((d) => V(0, 1, 0).cross(d).normalize()), thick: THICK[2] };
/** Points along the closed finger. */
function points(bends: number[], root: Vector3, turn: Quaternion) {
  const q = turn.clone(), at = root.clone(), out: [Vector3, number][] = [];
  finger.parts.forEach((part, j) => {
    q.multiply(new Quaternion().setFromAxisAngle(finger.curls[j], bends[j]));
    const d = part.clone().applyQuaternion(q);
    for (const k of [0.65, 1]) out.push([at.clone().addScaledVector(d, k), finger.thick[j]]);
    at.add(d);
  });
  return out;
}
const hold = (shape: Shape, wrist: Vector3, turn = new Quaternion()) => {
  const bends = [0, 0, 0], root = finger.base.clone().applyQuaternion(turn).add(wrist);
  close(bends, finger, root, turn, shape, [1.6, 1.8, 1.3]);
  return { bends, gaps: points(bends, root, turn).map(([p, thick]) => clear(shape, p) - thick) };
};

describe('hands', () => {
  it.each([0.018, 0.021, 0.028])('close round a bar of radius %d until they touch it, and never go into it', (r) => {
    for (const lean of [0, 0.4, 0.7]) {
      const rod: Shape = { kind: 'rod', at: V(1, 2, 3), along: V(Math.cos(lean), 0, Math.sin(lean)), r };
      const { bends, gaps } = hold(rod, wristAt(V(0, 0, 0), rod.at, r, new Quaternion()));
      expect(Math.min(...gaps)).toBeGreaterThan(-0.0015);
      expect(Math.min(...gaps)).toBeLessThan(0.002);
      expect(bends[0] + bends[1] + bends[2]).toBeGreaterThan(1.3);
    }
  });
  it('lie flat on a floor', () => {
    const { bends, gaps } = hold({ kind: 'floor', y: 0 }, V(0, 0.0195, 0));
    expect(Math.min(...gaps)).toBeGreaterThan(-0.001);
    expect(gaps.at(-1)).toBeLessThan(0.003);
    expect(Math.max(...bends)).toBeLessThan(0.6);
  });
  it('hook over the edge of a wall', () => {
    // Fingers up, palm to the wall in front.
    const turn = new Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2), wall: Shape = { kind: 'block', x0: -3, x1: 3, y0: -9, y1: 0, z0: -9, z1: 0 };
    const { bends, gaps } = hold(wall, V(0, -0.082, 0.0195), turn);
    expect(Math.min(...gaps)).toBeGreaterThan(-0.0015);
    expect(Math.min(...gaps)).toBeLessThan(0.003);
    expect(bends[0] + bends[1]).toBeGreaterThan(0.8);
  });
});
