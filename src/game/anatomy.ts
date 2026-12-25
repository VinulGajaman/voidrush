import { Quaternion, Vector3 } from 'three/webgpu';

/**
 * What a human arm can do, in radians, and what it does by itself.
 * Wrist: the range people really use (Ryu 1991: 54° bent, 60° back, 17° to the thumb, 40° to the little finger); with the body's
 * weight on the palm it is pushed back further. Forearm: 80° palm down, 85° palm up from the handshake.
 */
const DEG = Math.PI / 180;
export const WRIST = { flex: 54 * DEG, back: 60 * DEG, pushed: 84 * DEG, thumb: 17 * DEG, little: 38 * DEG };
/** An elbow folds until forearm and upper arm press against each other, sleeve and all; the upper arm turns in the shoulder this far in and out. */
export const ELBOW = 138 * DEG, SHOULDER_TURN = { in: 62 * DEG, out: 68 * DEG };
export const TURN = { down: 80 * DEG, up: 85 * DEG };
/**
 * What a hand does that holds nothing. It could hang down 54°, but nobody carries it like that: that is how an animal holds its paw.
 * The hand goes on where the forearm ends, a little pushed back, and the forearm lies between handshake and palm down.
 */
export const EASE = { flex: 7 * DEG, back: 42 * DEG, thumb: 9 * DEG, little: 17 * DEG, down: 66 * DEG, up: 30 * DEG };
const blend = (a: number, b: number, k: number) => a + (b - a) * k;
/** A wrist that bends also leans to the little finger, one that goes back leans to the thumb: the movement of throwing a dart. */
const DART = 0.25;
/** Fingers: how far knuckle, middle and tip joint bend, thumb first. The tip joint hangs on the same tendon as the middle one and follows it. */
export const FINGER = { thumb: [30 * DEG, 55 * DEG, 75 * DEG], other: [90 * DEG, 105 * DEG, 72 * DEG], follow: 0.7, open: -15 * DEG };

const { abs, atan2, cos, hypot, max, min, sin, PI } = Math;
const f = new Vector3(), g = new Vector3(), palm = new Vector3(), neutral = new Vector3(), upper = new Vector3(), axis = new Vector3(), q = new Quaternion(), inverse = new Quaternion();

export interface Wrist { flex: number; thumb: number; turn: number }
/** How the hand stands on the forearm: bent toward the palm, toward the thumb, and how far the palm is turned down from the handshake. */
export function wristOf(out: Wrist, shoulder: Vector3, elbow: Vector3, wrist: Vector3, hand: Quaternion, side: number): Wrist {
  f.copy(wrist).sub(elbow).normalize(); upper.copy(elbow).sub(shoulder).normalize();
  g.copy(f).applyQuaternion(inverse.copy(hand).invert());
  const across = hypot(g.x, g.y), angle = atan2(across, -g.z), k = across > 1e-6 ? angle / across : 1;
  out.flex = g.y * k; out.thumb = side * g.x * k;
  // In a handshake the palm looks to the middle of the body, straight out of the plane of the bent arm.
  neutral.crossVectors(upper, f).multiplyScalar(-side); palm.set(0, -1, 0).applyQuaternion(hand); palm.addScaledVector(f, -palm.dot(f));
  out.turn = neutral.lengthSq() < 1e-6 || palm.lengthSq() < 1e-6 ? 0 : -side * atan2(axis.crossVectors(neutral, palm).dot(f), neutral.dot(palm));
  return out;
}
/** 1 at the end of what a wrist can do. The range is round: a wrist that is bent all the way cannot lean aside as well. */
export function strain(w: Wrist, pushed = 0, ease = 0) {
  const lean = w.thumb + DART * w.flex, back = blend(WRIST.back + (WRIST.pushed - WRIST.back) * pushed, EASE.back, ease);
  return hypot(w.flex / (w.flex > 0 ? blend(WRIST.flex, EASE.flex, ease) : back), lean / (lean > 0 ? blend(WRIST.thumb, EASE.thumb, ease) : blend(WRIST.little, EASE.little, ease)));
}

const w: Wrist = { flex: 0, thumb: 0, turn: 0 }, was = new Vector3(), now = new Vector3();
/** `ease` is 1 for a hand that holds nothing. Turns `hand` as little as possible, so that wrist and forearm stay within `most` of what they can do. Returns how far it turned. */
export function settle(hand: Quaternion, shoulder: Vector3, elbow: Vector3, wrist: Vector3, side: number, pushed = 0, most = 1, ease = 0) {
  wristOf(w, shoulder, elbow, wrist, hand, side);
  const from = strain(w, pushed, ease);
  let moved = 0;
  if (from > most) {
    const flex = (w.flex * most) / from, lean = ((w.thumb + DART * w.flex) * most) / from, thumb = lean - DART * flex, angle = hypot(flex, thumb), k = angle > 1e-6 ? sin(angle) / angle : 1;
    now.set(side * thumb * k, flex * k, -cos(angle)); was.copy(f).applyQuaternion(inverse.copy(hand).invert());
    hand.multiply(q.setFromUnitVectors(now, was));
    moved = now.angleTo(was);
    wristOf(w, shoulder, elbow, wrist, hand, side);
  }
  const down = blend(TURN.down, EASE.down, ease) * most, up = blend(TURN.up, EASE.up, ease) * most, over = w.turn > down ? w.turn - down : w.turn < -up ? w.turn + up : 0;
  if (over) { hand.premultiply(q.setFromAxisAngle(f, side * over)); moved += abs(over); }
  return moved;
}

/** The nearest a wrist can come to its shoulder, with bones of these lengths. */
export const nearest = (a: number, b: number) => Math.sqrt(a * a + b * b + 2 * a * b * cos(ELBOW));
const hang = new Vector3(0, -1, 0), bone = new Vector3(), ahead0 = new Vector3(), way = new Vector3(), swung = new Quaternion(), toChest = new Quaternion();
/** How far the upper arm is turned round itself in the shoulder: plus is in, toward the middle of the body. An arm that hangs with the forearm straight ahead is at 0. */
export function shoulderTurn(shoulder: Vector3, elbow: Vector3, wrist: Vector3, chest: Quaternion, side: number) {
  toChest.copy(chest).invert(); bone.copy(elbow).sub(shoulder).normalize().applyQuaternion(toChest); way.copy(wrist).sub(elbow).applyQuaternion(toChest); way.addScaledVector(bone, -way.dot(bone));
  if (way.lengthSq() < 1e-5) return 0; ahead0.set(0, 0, -1).applyQuaternion(swung.setFromUnitVectors(hang, bone)); way.normalize();
  return side * -atan2(at0.crossVectors(ahead0, way).dot(bone), ahead0.dot(way));
}
const at0 = new Vector3();
const line = new Vector3(), u = new Vector3(), v = new Vector3(), trial = new Vector3(), end = new Vector3(), inward = new Vector3(), up = new Vector3(), at = new Vector3();
const t: Wrist = { flex: 0, thumb: 0, turn: 0 };
/**
 * Where the elbow goes. Shoulder and wrist are given, so it can only swing on a circle round the line between them; people hold it
 * where the wrist is least bent, the forearm least twisted and the arm hangs easily. `pole` is where it would like to be. Returns
 * the angle from there, positive around the line from shoulder to wrist. `free` is how much the elbow may leave that wish.
 */
export function swivel(shoulder: Vector3, wrist: Vector3, hand: Quaternion, pole: Vector3, side: number, chest: Quaternion, a: number, b: number, last: number, free = 1, pushed = 0, eye: Vector3 | null = null, ahead: Vector3 | null = null) {
  line.copy(wrist).sub(shoulder);
  const d = min(max(line.length(), abs(a - b) + 0.01), a + b - 0.004); line.normalize();
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(max(0, a * a - x * x));
  u.copy(pole).addScaledVector(line, -pole.dot(line));
  if (u.lengthSq() < 1e-8) return 0;
  u.normalize(); v.crossVectors(line, u); inward.set(-side, 0, 0).applyQuaternion(chest); up.set(0, 1, 0).applyQuaternion(chest);
  // Weight pulls the elbow under the line from shoulder to hand. One that stands further out than both looks like a wing.
  const rim = max(0, -line.dot(inward) * d) + 0.035;
  // An arm that is nearly straight has its elbow on the line, wherever it turns: then it may turn as the hand likes.
  const loose = min(1, h / 0.11), tries = 5 + Math.round(4 * (1 - loose));
  const cost = (angle: number) => {
    trial.copy(shoulder).addScaledVector(line, x).addScaledVector(u, cos(angle) * h).addScaledVector(v, sin(angle) * h);
    wristOf(t, shoulder, trial, at.copy(shoulder).addScaledVector(line, d), hand, side);
    const e = strain(t, pushed), turn = t.turn > 0 ? t.turn / TURN.down : -t.turn / TURN.up; at.copy(trial).sub(shoulder);
    // Nobody holds an elbow in front of their own eyes.
    let blocks = 0;
    if (eye && ahead) { at.copy(trial).sub(eye); const far = at.length(), c = at.dot(ahead) / max(far, 0.01); blocks = max(0, c - 0.25) * max(0, 1 - far / 0.6); at.copy(trial).sub(shoulder); }
    const high = max(0, at.dot(up) / a - 0.15), inside = max(0, at.dot(inward) / a - 0.1), wing = max(0, -at.dot(inward) - rim);
    // Past its limit the joint of the shoulder locks. A nearly straight arm shows nothing of it.
    const twist = shoulderTurn(shoulder, trial, end.copy(shoulder).addScaledVector(line, d), chest, side), lock = min(1, h / 0.09) * max(0, twist > 0 ? twist / SHOULDER_TURN.in - 0.8 : -twist / SHOULDER_TURN.out - 0.8);
    return 14 * lock * lock + e * e + (e > 1 ? 3 * (e - 1) : 0) + 0.5 * turn ** 4 + (1.5 / max(free, 0.05)) * loose * (1 - cos(angle)) * 0.4 + 0.12 * (1 - cos(angle - last)) + 2.5 * high * high + 24 * inside * inside + 9 * blocks + 650 * wing * wing;
  };
  let best = 0, least = Infinity;
  const STEP = PI / 14;
  for (let i = -tries; i <= tries; i++) { const c = cost(i * STEP); if (c < least) { least = c; best = i * STEP; } }
  // Between two tries the lowest point lies where a curve through three of them has it: the elbow glides and does not click.
  const l = cost(best - STEP), r = cost(best + STEP), k = l + r - 2 * least;
  return best + (k > 1e-9 ? min(0.5, max(-0.5, (l - r) / (2 * k))) * STEP : 0);
}
