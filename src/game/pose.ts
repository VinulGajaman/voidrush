import { Quaternion, Vector3 } from 'three/webgpu';
import type { Finger } from './grasp';

/**
 * How a real hand looks in every pose. Only how far each finger folds is written down. How the fingers lie against each other follows from
 * their bodies: each leans until skin meets skin, and the thumb looks for the place where it rests. A finger that folds cannot be spread,
 * because the bands at its knuckle get tight, and all folded fingers point to the root of the thumb.
 */
export type Bend = [number, number, number, number];
export interface Pose {
  /** Bend of knuckle and middle joint in degrees from a straight finger, index to little finger. The end joint hangs on the same tendon. */
  fold: readonly (readonly [number, number])[];
  /** Air between neighbours in millimetres; negative: pressed together. */
  air: number | readonly number[];
  /** Where the middle finger points, in degrees away from the thumb. */
  aim?: number;
  /** The thumb's own bends (three joints, swing under the palm), and what its pad lies on: finger, part, how far along it, how much on the thumb's side and on the back of it, millimetres of air. */
  thumb: Bend; on?: readonly [number, number, number, number, number, number];
}
const DEG = Math.PI / 180, { abs, max, min, hypot } = Math;
/** Half the width of every finger part in metres, measured on the model. */
export const WIDTH = [[0.0112, 0.0108, 0.0098], [0.0104, 0.0098, 0.0092], [0.0106, 0.0098, 0.0092], [0.0097, 0.0091, 0.0086], [0.0089, 0.0085, 0.008]];
/** The end joint does about two thirds of what the middle one does, and hardly moves at first. */
export const endOf = (middle: number) => max(2, min(74, middle < 20 ? middle * 0.4 : 8 + (middle - 20) * 0.8));

/** Where a finger points by itself, in degrees away from the thumb: open ones fan out a little; folded ones all lean toward the root of the thumb. */
const OPEN = [0, 0, 3, 6, 10], SHUT = [0, -4, 2, 13, 27];
export function natural(f: number, [a, m]: readonly [number, number]) {
  const s = (x: number) => { const k = min(1, max(0, x)); return k * k * (3 - 2 * k); };
  return OPEN[f] * (1 - 0.8 * s((a - 10) / 65)) + SHUT[f] * s((a - 42) / 44) * s((m - 20) / 60);
}

export interface Build { fingers: readonly Finger[]; /** Axis of the sideways movement of each finger. */ spread: readonly Vector3[]; lay: Vector3; fold: Vector3; p3: Vector3; p4: Vector3; rest: readonly Bend[]; back: readonly (readonly number[])[]; sign: number }
interface Placed { at: Vector3[]; back: Vector3[]; side: Vector3[] }

export class Hand {
  private q = new Quaternion(); private r = new Quaternion(); private v = new Vector3(); private w = new Vector3();
  constructor(private b: Build) {}
  /** Where one finger's joints are, seen from the wrist. `now` counts from the rest of the model. */
  place(f: number, now: readonly number[], cup: number): Placed {
    const { b, q, r } = this, finger = b.fingers[f], base = finger.base.clone(), at: Vector3[] = [], back: Vector3[] = [], side: Vector3[] = [];
    q.identity();
    if (f > 2) { const root = f === 3 ? b.p3 : b.p4; q.setFromAxisAngle(b.fold, (f === 3 ? 10 : 20) * DEG * cup); base.sub(root).applyQuaternion(q).add(root); }
    q.multiply(r.setFromAxisAngle(!f && now[3] < 0 ? b.lay : b.spread[f], now[3])); at.push(base.clone());
    for (let j = 0; j < 3; j++) {
      q.multiply(r.setFromAxisAngle(finger.curls[j], now[j]));
      const d = this.v.copy(finger.parts[j]).applyQuaternion(q), n = new Vector3(b.back[f][0] * b.sign, b.back[f][1], b.back[f][2]).applyQuaternion(q); n.addScaledVector(d, -n.dot(d) / d.lengthSq()).normalize();
      back.push(n); side.push(new Vector3().crossVectors(n, d).normalize().multiplyScalar(-b.sign)); at.push(base.add(d).clone());
    }
    return { at, back, side };
  }
  private mean = 0;
  /** Air between two fingers in metres. The web between their roots does not count. */
  private air(a: Placed, fa: number, b: Placed, fb: number) {
    let all = 1, sum = 0, n = 0;
    for (let i = 0; i < 3; i++) for (let k = i ? 0 : 0.6; k <= 1.001; k += 0.2) {
      let least = 1;
      const p = this.v.lerpVectors(a.at[i], a.at[i + 1], i === 2 ? k * 0.72 : k);
      for (let j = 0; j < 3; j++) {
        const s = b.at[j], d = this.w.copy(b.at[j + 1]).sub(s), t = min(j === 2 ? 0.72 : 1, max(j || !fb ? 0 : 0.55, ((p.x - s.x) * d.x + (p.y - s.y) * d.y + (p.z - s.z) * d.z) / d.lengthSq()));
        least = min(least, hypot(p.x - s.x - d.x * t, p.y - s.y - d.y * t, p.z - s.z - d.z * t) - WIDTH[fa][i] - WIDTH[fb][j]);
      }
      all = min(all, least); sum += least; n++;
    }
    this.mean = sum / n; return all;
  }

  /** All bends of a pose in radians, counted from the rest of the model. */
  solve(pose: Pose): Bend[] {
    const { rest, sign } = this.b, cup = min(1, max(0, (pose.fold[3][0] * DEG - 0.25) / 1.1)), out: Bend[] = [[0, 0, 0, 0]], placed: Placed[] = [];
    const bend = (f: number, lean: number): Bend => { const [a, m] = pose.fold[f - 1]; return [a * DEG - rest[f][0], m * DEG - rest[f][1], endOf(m) * DEG - rest[f][2], lean * DEG - rest[f][3]]; };
    out[2] = bend(2, pose.aim ?? natural(2, pose.fold[1])); placed[2] = this.place(2, out[2], cup);
    for (const [f, by] of [[1, 2], [3, 2], [4, 3]]) {
      const want = (typeof pose.air === 'number' ? pose.air : pose.air[f === 1 ? 0 : f - 2]) / 1000; let best = Infinity;
      const own = natural(f, pose.fold[f - 1]);
      for (let lean = own - 9; lean <= own + 9; lean += 0.5) {
        const now = bend(f, lean), p = this.place(f, now, cup), n = placed[by];
        // It stays on its own side of the neighbour.
        const over = [1, 2, 3].reduce((s, j) => s + max(0, -sign * (f === 1 ? -1 : 1) * (p.at[j].x - n.at[j].x) + 0.004), 0);
        const least = this.air(p, f, n, by), cost = abs(least - want) + 0.7 * abs(this.mean - want) + over * 4 + abs(lean - own) * 0.00012;
        if (cost < best) { best = cost; out[f] = now; placed[f] = p; }
      }
    }
    out[0] = pose.thumb.map((v) => v * DEG) as Bend;
    if (pose.on) out[0] = this.thumb(pose, placed, out[0]);
    return out;
  }
  /** Lets the thumb feel its way until its pad lies where it should, its nail looks outward and it goes through nothing. */
  private thumb(pose: Pose, placed: Placed[], from: Bend): Bend {
    const [f, j, k, side, back, air] = pose.on!, on = placed[f], out = on.side[j].clone().multiplyScalar(side).addScaledVector(on.back[j], back).normalize();
    const goal = on.at[j].clone().lerp(on.at[j + 1], k).addScaledVector(out, WIDTH[f][j] * 0.94 + WIDTH[0][2] * 0.86 + air / 1000);
    const least = [-0.3, -0.2, -0.25, -0.5], most = [0.6, 1, 1.25, 1.05], pad = new Vector3();
    const cost = (b: Bend) => {
      const t = this.place(0, b, 0); pad.lerpVectors(t.at[2], t.at[3], 0.5); let c = pad.distanceToSquared(goal) * 4e4 + (1 - t.back[2].dot(out)) * 1.6;
      for (let i = 1; i < 5; i++) c += max(0, -0.0012 - this.air(t, 0, placed[i], i)) ** 2 * 1.2e5;
      for (let i = 0; i < 4; i++) c += (b[i] - from[i]) ** 2 * 0.12;
      return c;
    };
    let now = [...from] as Bend, best = cost(now);
    for (let step = 0.3; step > 0.004; step *= 0.7) for (let turn = 0; turn < 6; turn++) {
      let moved = false;
      for (let i = 0; i < 4; i++) for (const d of [step, -step]) { const next = [...now] as Bend; next[i] = min(most[i], max(least[i], next[i] + d)); const c = cost(next); if (c < best) { best = c; now = next; moved = true; } }
      if (!moved) break;
    }
    return now;
  }
}
