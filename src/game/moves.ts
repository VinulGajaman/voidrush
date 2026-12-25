import data from './moves.json';

/** Recordings of real people, made by motion/bake.py. Running holds two different runners; the rest are single moves. */
export type Move = 'runA' | 'runB' | 'jump' | 'leap' | 'roll' | 'back' | 'side' | 'slide';
/**
 * One moment of a move, seen from the trunk (x right, y up the spine, z out of the back). For the left and then the right side:
 * directions of upper arm, forearm, hand, thigh, shin and foot. Then how the chest and the hips turn against the trunk.
 */
export type Pose = Float64Array;
export const SIZE = 42, CHEST = 36, HIPS = 39;
export const armAt = (side: number, part: number) => (side > 0 ? 18 : 0) + part * 3;
export const legAt = (side: number, part: number) => (side > 0 ? 27 : 9) + part * 3;
export const pose = (): Pose => new Float64Array(SIZE);
const moves = data as Record<Move, number[][]>;

/** The moment `u` (0 to 1) of a move, or its mirror image. Running repeats without a seam. */
export function sample(out: Pose, move: Move, u: number, mirror = false): Pose {
  const list = moves[move], n = list.length, loop = move === 'runA' || move === 'runB';
  const f = loop ? (u - Math.floor(u)) * n : Math.min(1, Math.max(0, u)) * (n - 1), i = Math.min(n - 1, Math.floor(f)), k = f - i;
  const a = list[i], b = list[loop ? (i + 1) % n : Math.min(n - 1, i + 1)];
  for (let q = 0; q < SIZE; q++) {
    const from = !mirror || q >= CHEST ? q : (q + 18) % 36, flip = mirror && (q < CHEST ? q % 3 === 0 : (q - CHEST) % 3 !== 0);
    const v = (a[from] * (1 - k) + b[from] * k) / 1000;
    out[q] = flip ? -v : v;
  }
  return out;
}
/** Moves `out` toward `other` by `k`. */
export function mix(out: Pose, other: Pose, k: number) { for (let q = 0; q < SIZE; q++) out[q] += (other[q] - out[q]) * k; return out; }
