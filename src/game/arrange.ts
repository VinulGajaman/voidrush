import { Quaternion, Vector3 } from 'three/webgpu';
import { WRIST, TURN, wristOf, type Wrist } from './anatomy';

const DEG = Math.PI / 180, { abs, min, max, exp } = Math;
/** What feels easy, not what is just possible: past these angles a hand looks forced. */
export const EASY = { flex: 24 * DEG, back: 34 * DEG, pushed: 72 * DEG, thumb: 11 * DEG, little: 20 * DEG, down: 62 * DEG, up: 52 * DEG };

/** 0 for a wrist and forearm at rest, 1 where it stops being easy, and steep after that. */
export function effort(w: Wrist, pushed = 0) {
  const back = EASY.back + (EASY.pushed - EASY.back) * pushed, a = w.flex / (w.flex > 0 ? EASY.flex : back), b = w.thumb / (w.thumb > 0 ? EASY.thumb : EASY.little), c = w.turn / (w.turn > 0 ? EASY.down : EASY.up);
  const e = a * a + 0.8 * b * b, t = c * c; return e + 3 * max(0, e - 1) + 0.6 * t * t + 2 * max(0, t - 1);
}
/** One way a hand may turn without losing what it holds: round `axis` (as the hand sees it), so far each way, and how gladly it leaves the middle. */
export interface Freedom { axis: Vector3; lo: number; hi: number; stiff: number }
export const free = (x: number, y: number, z: number, lo: number, hi: number, stiff = 0.35): Freedom => ({ axis: new Vector3(x, y, z).normalize(), lo: lo * DEG, hi: hi * DEG, stiff });

/** The palm lies on something flat: the hand may turn on the spot. */
const FLAT = [free(0, 1, 0, -75, 75, 0.22)];
/** Fingers over or under an edge. */
const EDGE = [free(0, 1, 0, -34, 34), free(1, 0, 0, -38, 30, 0.3)];
/** One finger tip on a point: the hand may come from anywhere round it. */
const POINT = [free(1, 0, 0, -45, 45, 0.25), free(0, 1, 0, -60, 60, 0.25), free(0, 0, 1, -65, 65, 0.2)];
/** Round a bar or a rope the hand rolls, and the bar may run a little slantwise through it. */
const ROD = [free(1, 0, 0, -75, 75, 0.12), free(0, 1, 0, -12, 12, 0.5)];
export const FREEDOM = { flat: FLAT, edge: EDGE, point: POINT, rod: ROD };

const q = new Quaternion(), w: Wrist = { flex: 0, thumb: 0, turn: 0 };
/**
 * People do not put a hand somewhere and let the arm follow: the whole arm settles together. This finds, for a hand that holds something,
 * the turn within what the hold allows that is easiest for wrist and forearm. When it takes hold it looks everywhere; after that it
 * glides downhill, so that it never jumps.
 */
export class Arrange {
  readonly give = [0, 0, 0];
  private apply(out: Quaternion, from: Quaternion, f: readonly Freedom[], give: readonly number[]) { out.copy(from); for (let i = 0; i < f.length; i++) out.multiply(q.setFromAxisAngle(f[i].axis, give[i])); return out; }
  /** `elbow` tells where the elbow and the wrist would be with the hand turned like that. */
  fit(hand: Quaternion, f: readonly Freedom[], side: number, shoulder: Vector3, place: (hand: Quaternion, wrist: Vector3) => Vector3, pushed: number, fresh: boolean, dt: number) {
    const { give } = this, base = this.base.copy(hand);
    const cost = () => {
      this.apply(this.trial, base, f, give); const elbow = place(this.trial, this.wrist);
      let c = effort(wristOf(w, shoulder, elbow, this.wrist, this.trial, side), pushed);
      f.forEach((k, i) => { const a = give[i] / (give[i] > 0 ? k.hi : -k.lo); c += k.stiff * a * a; }); return c;
    };
    if (fresh) {
      give.fill(0);
      for (let pass = 0; pass < 2; pass++) f.forEach((k, i) => { let best = give[i], least = cost(); for (let n = 0; n <= 10; n++) { give[i] = k.lo + ((k.hi - k.lo) * n) / 10; const c = cost(); if (c < least - 1e-6) { least = c; best = give[i]; } } give[i] = best; });
    }
    const S = 3 * DEG, k = fresh ? 1 : 1 - exp(-14 * dt);
    for (let pass = fresh ? 4 : 2; pass--;) f.forEach((l, i) => {
      const now = give[i], c = cost(); give[i] = now + S; const b = cost(); give[i] = now - S; const a = cost(), bow = a + b - 2 * c;
      const go = bow > 1e-6 ? max(-3, min(3, (a - b) / (2 * bow))) : a < b ? -2 : 2; give[i] = min(l.hi, max(l.lo, now + go * S * k));
    });
    return this.apply(hand, base, f, give);
  }
  private base = new Quaternion(); private trial = new Quaternion(); private wrist = new Vector3();
}
/** How far a wrist is past the easiest range, for checks: 1 is where it begins to look forced. */
export function forced(x: Wrist, pushed: number) { return max(x.flex / WRIST.flex, -x.flex / (pushed ? WRIST.pushed : WRIST.back), abs(x.turn) / TURN.down); }
