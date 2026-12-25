import { Quaternion, Vector3 } from 'three/webgpu';
import { strain, TURN, wristOf, type Wrist } from '../game/anatomy';
import { clear, PALM, type Shape } from '../game/grasp';
import { COLUMN, LOW } from './column';

const { sin, cos, max, min, abs, exp, PI } = Math, DEG = PI / 180;
export type Field = Extract<Shape, { kind: 'field' }>;

/** Reads a baked shape: how far every point round it is from its surface. */
export function fieldOf(b: ArrayBuffer): Field {
  const v = new DataView(b), n = [0, 4, 8].map((i) => v.getInt32(i, true)), lo = [12, 16, 20].map((i) => v.getFloat32(i, true));
  return { kind: 'field', n, lo, step: v.getFloat32(24, true), unit: v.getFloat32(28, true), data: new Int8Array(b, 32), origin: new Vector3(), back: new Quaternion(), at: new Vector3(), along: new Vector3(1, 0, 0), r: 0.018, loose: 0 };
}

const PARTS = 72, p = new Vector3(), a1 = new Vector3(), X = new Vector3(), Y = new Vector3(), Z = new Vector3(), q = new Quaternion(), wrist = new Vector3();
/** The middle of the rim all the way round, found on the real shape, in the plane of the wheel. */
export function rimOf(f: Field) {
  const list: [number, number][] = [], keep = { o: f.origin.clone(), b: f.back.clone(), l: f.loose }; f.origin.set(0, 0, 0); f.back.identity(); f.loose = 0;
  for (let i = 0; i < PARTS; i++) {
    const a = (i / PARTS) * 2 * PI; let r = 0.2;
    for (let k = 0; k < 40; k++) { const d = clear(f, p.set(r * cos(a), r * sin(a), 0.003)); if (d < 0.0004) break; r -= d; }
    r -= 0.0155; list.push([r * cos(a), r * sin(a)]);
  }
  f.origin.copy(keep.o); f.back.copy(keep.b); f.loose = keep.l; return list;
}

/** From the plane of the wheel (x right, y up in it, z to the driver) to the car. */
const PLANE = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.atan2(-0.38, 0.925));
const HUB = new Vector3(-0.3265, 0.584, -0.571).add(LOW);
/** Where on the rim a hand likes to be, how the rim lies across the palm, and how far the hand is rolled round it to the driver. */
const HOME = 12 * DEG, SLOPE = 26 * DEG, ROUND = 16 * DEG;
/** So far a hand goes with the wheel before it lets the rim slide through and takes hold again. */
const REACH = 58 * DEG;

/**
 * One hand on the steering wheel. It keeps its place on the rim while the wheel turns; round the rim it rolls to where wrist and
 * forearm are bent least; when the wheel goes too far it loosens, lets the rim slide through and grips again.
 */
export class Hold {
  /** Place on the rim, counted on the wheel from its middle height, upward. */
  place = HOME; slope = SLOPE; round = ROUND;
  /** 1 while the rim slides through the hand. */
  slides = 0; private calm = 0; private goal: number | null = null; private pace = 0;
  readonly fingers = new Vector3(); readonly palm = new Vector3();
  private w: Wrist = { flex: 0, thumb: 0, turn: 0 };
  constructor(readonly side: -1 | 1, readonly field: Field, private rim: [number, number][]) {}
  reset() { this.place = HOME; this.slope = SLOPE; this.round = ROUND; this.slides = 0; this.goal = null; this.pace = 0; }
  /** The hand is not on the wheel: it will take hold where it is easiest. */
  rest(wheel: number) { this.place = HOME + this.side * wheel; this.goal = null; this.pace = this.slides = 0; }
  get sliding() { return this.goal !== null; }

  private point(out: Vector3, a: number) { const n = this.rim.length, u = ((a / (2 * PI)) * n % n + n) % n, i = Math.floor(u), k = u - i, b = this.rim[i], c = this.rim[(i + 1) % n]; return out.set(b[0] + (c[0] - b[0]) * k, b[1] + (c[1] - b[1]) * k, 0.003); }
  /** The hand's axes for a slope and a roll, in the car. `along` runs up the rim. */
  private turn(along: Vector3, out: Vector3, near: Vector3, slope: number, round: number) {
    Y.copy(out).multiplyScalar(cos(round)).addScaledVector(near, sin(round)).addScaledVector(along, 0); Y.addScaledVector(along, -Y.dot(along)).normalize();
    Z.crossVectors(along, Y).multiplyScalar(-this.side).normalize();
    // -z are the fingers: over the far side of the rim, and up along it.
    Z.multiplyScalar(cos(slope)).addScaledVector(along, -sin(slope)).normalize(); X.crossVectors(Y, Z);
  }

  /** `shoulder` and `elbow` are in the car; `wheel` is how far the wheel is turned, to the right. */
  update(shoulder: Vector3, elbow: Vector3, wheel: number, dt: number, other: Hold) {
    const { side, field } = this, up = -side * wheel;
    let here = this.place + up;
    // Slides through the hand when it has gone too far, one hand at a time.
    // Once the wheel is nearly straight again, a hand that has wandered off goes back to its place.
    this.calm = abs(wheel) < 0.3 ? this.calm + dt : 0;
    if (this.goal === null && !other.sliding) { if (abs(here - HOME) > REACH) this.goal = HOME + 0.3 * (here - HOME); else if (this.calm > 0.3 && abs(here - HOME) > 0.42) this.goal = HOME; }
    if (this.goal !== null) {
      const d = here - this.goal, r = 11; const t = (this.pace + r * d) * dt; this.pace = (this.pace - r * t) * exp(-r * dt); here = this.goal + (d + t) * exp(-r * dt); this.place = here - up;
      if (abs(d) < 0.02) this.goal = null;
    } else this.pace = 0;
    this.slides += ((this.goal !== null ? 1 : 0) - this.slides) * (1 - exp(-24 * dt));

    const turn = q.setFromAxisAngle(COLUMN, -wheel).multiply(PLANE), place = side > 0 ? this.place : PI - this.place;
    this.point(p, place - side * 0.12); this.point(field.along, place + side * 0.12); this.point(field.at, place); field.along.sub(p).applyQuaternion(turn).normalize();
    // The way out of the wheel, square to the rim, and the way to the driver.
    const near = a1.set(0, 0, 1).applyQuaternion(turn), out = p.crossVectors(field.along, near).multiplyScalar(side).normalize();
    field.at.applyQuaternion(turn).add(HUB); field.origin.copy(HUB); field.back.copy(turn).invert(); field.loose = 0.005 * this.slides;
    const cost = (slope: number, round: number) => {
      this.turn(field.along, out, near, slope, round);
      // The hand as it would lie there, its wrist, and how the forearm that comes from the elbow meets it.
      wrist.copy(field.at).addScaledVector(Y, PALM + 0.017).addScaledVector(Z, 0.077);
      const w = wristOf(this.w, shoulder, elbow, wrist, basis(), side), e = strain(w), t = w.turn > 0 ? w.turn / TURN.down : -w.turn / TURN.up;
      return e * e + (e > 1 ? 3 * (e - 1) : 0) + 0.5 * t ** 4 + 0.55 * ((slope - SLOPE) / (14 * DEG)) ** 2 * 0.25 + 0.3 * ((round - ROUND) / (45 * DEG)) ** 2;
    };
    // A few steps downhill in every picture: the hand glides to where it is easiest and never jumps.
    const S = 2.5 * DEG;
    for (let i = 0; i < 2; i++) {
      const c = cost(this.slope, this.round), a = cost(this.slope + S, this.round), b = cost(this.slope - S, this.round), d = cost(this.slope, this.round + S), e = cost(this.slope, this.round - S);
      const go = (l: number, r: number) => { const k = l + r - 2 * c; return k > 1e-6 ? max(-2, min(2, (l - r) / (2 * k))) : l < r ? -1.5 : 1.5; }, k = 1 - exp(-9 * dt);
      this.slope = min(44 * DEG, max(8 * DEG, this.slope + go(b, a) * S * k)); this.round = min(75 * DEG, max(-45 * DEG, this.round + go(e, d) * S * k));
    }
    this.turn(field.along, out, near, this.slope, this.round);
    this.fingers.copy(Z).negate(); this.palm.copy(Y).negate();
    // How thick the rim is where the palm lies on it.
    let t = PALM + 0.017; for (let i = 0; i < 5; i++) t += PALM - clear(field, p.copy(field.at).addScaledVector(Y, t)); field.r = min(0.03, max(0.01, t - PALM));
  }
}
const basisQ = new Quaternion();
/** The turn made of X, Y and Z. */
function basis() {
  const { x: a, y: d, z: g } = X, { x: b, y: e, z: h } = Y, { x: c, y: f, z: i } = Z, t = a + e + i;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; basisQ.set((h - f) / s, (c - g) / s, (d - b) / s, s / 4); }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; basisQ.set(s / 4, (b + d) / s, (c + g) / s, (h - f) / s); }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; basisQ.set((b + d) / s, s / 4, (f + h) / s, (c - g) / s); }
  else { const s = Math.sqrt(1 + i - a - e) * 2; basisQ.set((c + g) / s, (f + h) / s, s / 4, (d - b) / s); }
  return basisQ;
}
