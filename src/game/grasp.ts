import { Quaternion, Vector3 } from 'three/webgpu';

/** What a hand holds or rests on: a round bar or rope, a block, or the floor. */
export type Shape =
  | { kind: 'rod'; at: Vector3; along: Vector3; r: number }
  | { kind: 'block'; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
  | { kind: 'floor'; y: number }
  /** A thing with a shape of its own, as a grid of distances to its surface. `origin` and `back` bring a point into the grid; `at`, `along` and `r` are the piece of it the palm lies on. `loose`: so far the fingers stay away. */
  | { kind: 'field'; n: number[]; lo: number[]; step: number; unit: number; data: Int8Array; origin: Vector3; back: Quaternion; at: Vector3; along: Vector3; r: number; loose: number; /** Only a spot the palm rests on, not something long to lie along. */ spot?: boolean };

const D = new Vector3(), { max, min, abs, hypot, sqrt } = Math;
/** How far a point is from the surface; negative inside. */
export function clear(s: Shape, p: Vector3) {
  if (s.kind === 'floor') return p.y - s.y;
  if (s.kind === 'rod') { D.copy(p).sub(s.at); const t = D.dot(s.along); return sqrt(max(0, D.lengthSq() - t * t)) - s.r; }
  if (s.kind === 'field') {
    D.copy(p).sub(s.origin).applyQuaternion(s.back); const { n, data } = s, x = (D.x - s.lo[0]) / s.step, y = (D.y - s.lo[1]) / s.step, z = (D.z - s.lo[2]) / s.step;
    const i = min(n[0] - 2, max(0, Math.floor(x))), j = min(n[1] - 2, max(0, Math.floor(y))), k = min(n[2] - 2, max(0, Math.floor(z))), u = min(1, max(0, x - i)), v = min(1, max(0, y - j)), w = min(1, max(0, z - k));
    const beyond = hypot(x - i - u, y - j - v, z - k - w) * s.step, a = i + n[0] * (j + n[1] * k), b = n[0], c = n[0] * n[1];
    const row = (o: number) => data[o] + (data[o + 1] - data[o]) * u, flat = (o: number) => { const l = row(o); return l + (row(o + b) - l) * v; }, near = flat(a);
    return (near + (flat(a + c) - near) * w) * s.unit + beyond - s.loose;
  }
  const x = abs(p.x - (s.x0 + s.x1) / 2) - (s.x1 - s.x0) / 2, y = abs(p.y - (s.y0 + s.y1) / 2) - (s.y1 - s.y0) / 2, z = abs(p.z - (s.z0 + s.z1) / 2) - (s.z1 - s.z0) / 2;
  return hypot(max(x, 0), max(y, 0), max(z, 0)) + min(0, max(x, y, z));
}

/** Whether the palm lies along it, as on a bar. */
export const long = (s: Shape | null | undefined): s is Extract<Shape, { along: Vector3 }> => !!s && (s.kind === 'rod' || (s.kind === 'field' && !s.spot));
/** Finds how far the hollow of the palm stays from `at`, with the palm looking to -`back`, so that it just touches the shape. */
export function lean(s: Extract<Shape, { kind: 'field' }>, back: Vector3) {
  let t = PALM + 0.012; for (let i = 0; i < 6; i++) t += PALM - clear(s, spot.copy(s.at).addScaledVector(back, t)); s.r = min(0.04, max(-0.02, t - PALM));
}
const spot = new Vector3();

/** Half the thickness of every part of a finger on its inner side, measured on the model with its glove (thumb first), and of the palm. */
export const THICK = [[0.0135, 0.0095, 0.0082], [0.0094, 0.0074, 0.0086], [0.0090, 0.0077, 0.0092], [0.0083, 0.0072, 0.0088], [0.0080, 0.0065, 0.0078]];
export const PALM = 0.0166;
/** Where the palm is hollow enough to hold a bar, seen from the wrist: this far toward the fingers, just before the knuckles. */
const HOLLOW = 0.077;

/** The wrist's place when the hollow of the hand lies on a rod at `at`, with the hand turned by `turn`. */
export function wristAt(out: Vector3, at: Vector3, r: number, turn: Quaternion) {
  return out.set(0, PALM + r, HOLLOW).applyQuaternion(turn).add(at);
}

const q = new Quaternion(), t = new Quaternion(), dir = new Vector3(), p = new Vector3(), probe = new Vector3(), from = new Vector3();
/** One finger: where it starts, its three resting parts, the axis each of them bends round. */
export interface Finger { base: Vector3; parts: readonly Vector3[]; curls: readonly Vector3[]; thick: readonly number[] }

/**
 * Closes a finger joint by joint, each until it touches `shape` or is bent by `most`. `root` is where the finger starts in the world
 * and `turn` the hand's turn with the finger's sideways spread. Writes the three bends to `out`.
 */
export function close(out: number[], finger: Finger, root: Vector3, turn: Quaternion, shape: Shape, most: readonly number[], least = -0.3) {
  q.copy(turn); from.copy(root);
  for (let j = 0; j < 3; j++) {
    const part = finger.parts[j];
    // Where the palm already presses, the soft side of the finger gives way: it must only not go deeper than that.
    let press = 0;
    const deep = (a: number) => {
      t.setFromAxisAngle(finger.curls[j], a).premultiply(q); p.copy(from); let most = 0;
      for (let i = j; i < 3; i++) { dir.copy(finger.parts[i]).applyQuaternion(t); for (const k of i ? [0.5, 1] : [0.65, 1]) most = max(most, finger.thick[i] - clear(shape, probe.copy(p).addScaledVector(dir, k))); p.add(dir); }
      return most;
    };
    // The parts beyond this joint are still straight, and must not go into anything either.
    const free = (a: number) => {
      t.setFromAxisAngle(finger.curls[j], a).premultiply(q); p.copy(from);
      for (let i = j; i < 3; i++) {
        dir.copy(finger.parts[i]).applyQuaternion(t);
        for (const k of i ? [0.5, 1] : [0.65, 1]) if (clear(shape, probe.copy(p).addScaledVector(dir, k)) < finger.thick[i] - press) return false;
        p.add(dir);
      }
      return true;
    };
    let a = j ? 0 : least;
    // It opens away from what is already there first.
    // But never further back than a finger goes.
    const back = j ? -0.12 : least;
    if (!j) a = Math.max(least, 0);
    for (let n = 0; n < 14 && a > back && !free(a); n++) a = Math.max(back, a - 0.1);
    if (!free(a)) press = min(0.004, deep(a)) + 1e-5;
    const by = (most[j] - a) / 12;
    if (free(a)) {
      let n = 0;
      while (n < 12 && free(a + by)) { a += by; n++; }
      if (n < 12) for (let half = by / 2, i = 0; i < 5; i++, half /= 2) if (free(a + half)) a += half;
    }
    out[j] = a;
    q.multiply(t.setFromAxisAngle(finger.curls[j], a));
    from.add(dir.copy(part).applyQuaternion(q));
  }
}
