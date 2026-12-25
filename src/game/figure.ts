import { Quaternion, Vector3 } from 'three/webgpu';
import data from './guard.json';
import { SHIN, THIGH, ankleOver, bounce, duty, hipHeight, leg, legAt } from './stride';

/** Recordings of real people for a whole figure, made by motion/guard.py. The three drives are running cycles; the rest are single moves. */
export type Clip = 'driveA' | 'driveB' | 'driveC' | 'start' | 'point' | 'leapA' | 'leapB';
const clips = data as Record<Clip, { time: number; frames: number[][] }>;
export const timeOf = (c: Clip) => clips[c].time;

/**
 * A whole figure at one moment, seen from the way it goes: x right, y up, z back, starting at the ground under the hips.
 * Left and right arm: directions of upper arm, forearm and hand. Chest and hips: where up and right point. The middle of the hips.
 * Left and right leg: place of the ankle, direction from there to the ball of the foot, direction of the thigh, slant of the toes, standing or not.
 */
export type Stance = Float64Array;
export const CHEST = 18, HIPS = 24, MID = 30, LEGS = 33, LEG = 11, SIZE = 55;
export const stance = (): Stance => new Float64Array(SIZE);
const UNITS = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, LEGS + 3, LEGS + 6, LEGS + LEG + 3, LEGS + LEG + 6];
const { sin, cos, min, max, PI, atan2, hypot } = Math, LEGLONG = THIGH + SHIN;
/** From the middle of the hips to the right hip joint. */
const SOCKET = [0.098, -0.025, 0];

/** Moves `out` toward `other` by `k`. */
export function blend(out: Stance, other: Stance, k: number) {
  if (k <= 0) return out;
  for (let i = 0; i < SIZE; i++) out[i] += (other[i] - out[i]) * k;
  for (const u of UNITS) { const l = hypot(out[u], out[u + 1], out[u + 2]) || 1; out[u] /= l; out[u + 1] /= l; out[u + 2] /= l; }
  return out;
}
/** The same figure in a mirror. */
export function flip(out: Stance) {
  const swap = (a: number, b: number, n: number) => { for (let i = 0; i < n; i++) { const t = out[a + i]; out[a + i] = out[b + i]; out[b + i] = t; } };
  swap(0, 9, 9); swap(LEGS, LEGS + LEG, LEG);
  for (const x of [0, 3, 6, 9, 12, 15, CHEST, HIPS, MID, LEGS, LEGS + 3, LEGS + 6, LEGS + LEG, LEGS + LEG + 3, LEGS + LEG + 6]) out[x] = -out[x];
  for (const u of [CHEST + 3, HIPS + 3]) { out[u + 1] = -out[u + 1]; out[u + 2] = -out[u + 2]; }
  return out;
}

const raw = new Float64Array(50);
function read(clip: Clip, u: number, loop: boolean) {
  const list = clips[clip].frames, n = list.length, f = loop ? (u - Math.floor(u)) * n : min(1, max(0, u)) * (n - 1), i = min(n - 1, Math.floor(f)), k = f - i, a = list[i], b = list[loop ? (i + 1) % n : min(n - 1, i + 1)];
  for (let q = 0; q < 50; q++) raw[q] = (a[q] + (b[q] - a[q]) * k) / 1000;
}
/** How far a move has gone forward by `u`, in metres. */
export function gone(clip: Clip, u: number) { read(clip, u, false); return raw[49] * LEGLONG; }

/** How far a flat foot slants from the ankle down to the toes, in the recordings and on the figure. */
const FLAT = 0.28, SLANT = Math.atan2(0.068, 0.124);
/** The moment `u` (0 to 1) of a recorded move. */
export function recorded(out: Stance, clip: Clip, u: number, mirror = false): Stance {
  read(clip, u, false);
  for (let s = 0; s < 2; s++) for (let i = 0; i < 9; i++) out[s * 9 + i] = raw[s * 18 + i];
  for (let i = 0; i < 12; i++) out[CHEST + i] = raw[36 + i];
  out[MID] = out[MID + 2] = 0; out[MID + 1] = raw[48] * LEGLONG + 0.055;
  const [rx, ry, rz] = [raw[45], raw[46], raw[47]], [ux, uy, uz] = [raw[42], raw[43], raw[44]];
  for (let s = 0; s < 2; s++) {
    const o = LEGS + s * LEG, t = s * 18 + 9, side = s ? 1 : -1;
    const hip = [rx * SOCKET[0] * side + ux * SOCKET[1], out[MID + 1] + ry * SOCKET[0] * side + uy * SOCKET[1], rz * SOCKET[0] * side + uz * SOCKET[1]];
    for (let i = 0; i < 3; i++) { out[o + i] = hip[i] + raw[t + i] * THIGH + raw[t + 3 + i] * SHIN; out[o + 3 + i] = raw[t + 6 + i]; out[o + 6 + i] = raw[t + i]; }
    const l = hypot(out[o + 3], out[o + 4], out[o + 5]) || 1, pitch = Math.asin(max(-1, min(1, -out[o + 4] / l))) - FLAT, level = hypot(out[o + 3], out[o + 5]) || 1, slant = min(1.5, pitch + SLANT);
    out[o + 3] *= cos(slant) / level; out[o + 5] *= cos(slant) / level; out[o + 4] = -sin(slant);
    const ball = out[o + 1] - sin(slant) * 0.141;
    out[o + 9] = ball < 0.06 ? min(pitch, 0.05) : pitch - 0.1; out[o + 10] = ball < 0.075 ? 1 : 0;
  }
  return mirror ? flip(out) : out;
}

/** Sliding feet first: one leg stretched ahead, the other folded under it, leaning back on one hand. `u` is a little unrest. */
export function sliding(out: Stance, u: number, mirror = false): Stance {
  const w = 0.03 * sin(u * 9), q = 0.02 * sin(u * 23);
  out.set([
    -0.5, -0.62, 0.6, -0.12, -0.98, 0.12 + w, -0.2, -0.6, 0.75, 0.5, -0.4 + w, -0.76, 0.05, 0.3 + w, -0.95, -0.05, 0.25, -0.97,
    0.04, 0.74 + q, 0.67, 0.97, -0.02, -0.2, 0, 0.84, 0.54, 0.99, 0.05, -0.08,
    0, 0.235 + q * 0.5, 0,
    0.03, 0.115, -0.3, 0.72, -0.2, -0.1, -0.72, 0.18, -0.66, 0.2, 0,
    0.12, 0.13 + q, -0.77, 0.08, 0.8, -0.58, 0.08, 0.4, -0.9, -1.1, 0,
  ]);
  for (const o of UNITS) { const l = hypot(out[o], out[o + 1], out[o + 2]); for (let i = 0; i < 3; i++) out[o + i] /= l; }
  return mirror ? flip(out) : out;
}
/** Turns a standing figure into one that calls "stop": the left arm stretched out with the palm forward, the other hanging loosely ready. */
export function halt(out: Stance, k: number, u: number) {
  const s = 0.015 * sin(u * 2.1), to = [-0.2, 0.1 + s, -0.97, 0.04, 0.2 + s, -0.98, 0.02, 0.96, -0.28], hang = [0.3, -0.94, 0.12 + s, 0.1, -0.78, -0.6, 0.02, -0.8, -0.55];
  for (let i = 0; i < 9; i++) { out[i] += (to[i] - out[i]) * k; out[9 + i] += (hang[i] - out[9 + i]) * 0.88; }
  for (let o = 0; o < 18; o += 3) { const l = hypot(out[o], out[o + 1], out[o + 2]) || 1; for (let i = 0; i < 3; i++) out[o + i] /= l; }
  return out;
}

const L0 = leg(), up = new Vector3(), across = new Vector3(), tip = new Quaternion(), v3 = new Vector3(), X = new Vector3(1, 0, 0);
const other = stance(), third = stance();
/** How far forward the chest leans in each cycle, on average. */
const LEAN: Partial<Record<Clip, number>> = {};
for (const c of ['driveA', 'driveB', 'driveC'] as const) { let a = 0; for (const f of clips[c].frames) a += atan2(-f[38], f[37]) / clips[c].frames.length; LEAN[c] = a; }
/** Arms, chest and hips of one cycle, leaning forward by `lean`. */
function upper(out: Stance, clip: Clip, u: number, lean: number) {
  read(clip, u, true);
  for (let s = 0; s < 2; s++) for (let i = 0; i < 9; i++) out[s * 9 + i] = raw[s * 18 + i];
  for (let i = 0; i < 12; i++) out[CHEST + i] = raw[36 + i];
  const d = lean - LEAN[clip]!;
  for (const [a, b, k] of [[0, 24, 1], [24, 30, 0.45]] as const) { tip.setFromAxisAngle(X, -d * k); for (let i = a; i < b; i += 3) { v3.set(out[i], out[i + 1], out[i + 2]).applyQuaternion(tip); out[i] = v3.x; out[i + 1] = v3.y; out[i + 2] = v3.z; } }
}
/**
 * Running at `v` metres per second. `p` runs from 0 to 1 over a double step, beginning when the right foot lands. `drive` says how hard
 * the figure speeds up (1) or slows down (-0.6). The legs follow from the laws of running; arms, chest and hips are those of real runners.
 */
export function running(out: Stance, v: number, p: number, drive: number): Stance {
  const push = max(0, drive), u = p - 0.5 - duty(v, drive) / 2, fast = min(1, max(0, (v - 5) / 4)), lean = (10 + 0.4 * v + 6 * fast + 15 * push + 14 * min(0, drive)) * (PI / 180);
  upper(out, 'driveA', u, lean); upper(other, 'driveC', u, lean); blend(out, other, 0.42 * (1 - push)); upper(third, 'driveB', u, lean); blend(out, third, 0.35 + 0.35 * push);
  // Faster means bigger swings of the arms, out of the shoulder.
  const wide = 1.12 + 0.62 * fast;
  for (const s of [0, 9]) { const z = out[s + 2]; out[s + 2] = (z - 0.25) * wide + 0.25; const l = hypot(out[s], out[s + 1], out[s + 2]); for (let i = 0; i < 3; i++) out[s + i] /= l; }
  // Shoulders and hips turn against each other: that is where the force of a sprint comes from. The forearms drive up in front.
  const twist = cos(2 * PI * p) * fast, turnBy = (o: number, a: number) => { const x = out[o], z = out[o + 2]; out[o] = x * cos(a) - z * sin(a); out[o + 2] = x * sin(a) + z * cos(a); };
  turnBy(CHEST + 3, 0.2 * twist); turnBy(HIPS + 3, -0.1 * twist);
  for (const s of [0, 9]) { const front = max(0, -out[s + 2]) * fast; out[s + 4] += 0.55 * front; const l = hypot(out[s + 3], out[s + 4], out[s + 5]); for (let i = 3; i < 6; i++) out[s + i] /= l; }
  const step = 2 * p - Math.floor(2 * p), hips = hipHeight(v, drive) + bounce(v, step, drive);
  // The hips shift over the leg that stands.
  out[MID] = 0.018 * sin(2 * PI * (p + 0.12)); out[MID + 1] = hips - SOCKET[1]; out[MID + 2] = 0;
  const wideness = max(0.045, 0.1 - 0.007 * v);
  for (let s = 0; s < 2; s++) {
    const o = LEGS + s * LEG, side = s ? 1 : -1, l = legAt(L0, v, p + (s ? 0 : 0.5), hips, drive), a = ankleOver(l.pitch), open = l.stands ? 1 : 1 + 0.35 * sin(min(PI, l.knee));
    out[o] = side * wideness * open; out[o + 1] = l.h + a.h; out[o + 2] = -(l.f + a.f);
    const far = hypot(a.h, a.f); out[o + 3] = side * 0.06; out[o + 4] = -a.h / far; out[o + 5] = a.f / far;
    out[o + 6] = side * 0.05; out[o + 7] = -cos(l.thigh); out[o + 8] = -sin(l.thigh);
    out[o + 9] = l.toe; out[o + 10] = l.stands ? 1 : 0;
  }
  return out;
}
/** The moment of the double step that comes nearest to how the legs are now, so that a move can flow into running. */
export function matching(from: Stance, v: number, drive: number) {
  let best = 0, least = Infinity;
  for (let i = 0; i < 32; i++) {
    running(third2, v, i / 32, drive); let far = 0;
    for (let s = 0; s < 2; s++) { const o = LEGS + s * LEG; for (const q of [0, 1, 2, 6, 7, 8]) far += (from[o + q] - third2[o + q]) ** 2; }
    if (far < least) { least = far; best = i / 32; }
  }
  return best;
}
const third2 = stance();
/** Whether a move or its mirror image goes on better from how the legs are now. */
export function mirrorFits(from: Stance, clip: Clip, u: number) {
  const far = (m: boolean) => { recorded(third2, clip, u, m); let d = 0; for (let s = 0; s < 2; s++) { const o = LEGS + s * LEG; for (const q of [6, 7, 8]) d += (from[o + q] - third2[o + q]) ** 2; } return d; };
  return far(true) < far(false);
}

// ---- the skeleton ----

/** Where every joint is while the figure stands, right side; see blender/guard.py. */
const REST: Record<string, [number, number, number]> = {
  pelvis: [0, 0.95, 0], belly: [0, 1.07, 0.005], chest: [0, 1.24, 0.005], neck: [0, 1.535, 0.035], head: [0, 1.625, 0.005],
};
export interface Bones { rest(name: string): Vector3; set(name: string, at: Vector3, turn: Quaternion): void }
const frame = (out: Quaternion, y: Vector3, x: Vector3) => {
  // From where up and right point.
  across.copy(x).addScaledVector(y, -x.dot(y)).normalize(); const z = v3.crossVectors(across, y);
  const m00 = across.x, m10 = across.y, m20 = across.z, m01 = y.x, m11 = y.y, m21 = y.z, m02 = z.x, m12 = z.y, m22 = z.z, tr = m00 + m11 + m22;
  if (tr > 0) { const s = 0.5 / Math.sqrt(tr + 1); return out.set((m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s); }
  if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); return out.set(0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s); }
  if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); return out.set((m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s); }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11); return out.set((m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s);
};

/** What the figure does besides its stance. */
export interface Extra {
  /** Where the eyes look, seen from the figure. */
  look: Vector3; /** How far they follow it, 0 to 1. */ follow: number;
  /** How far the fingers are closed, left and right, 0 to 1. */
  grip: [number, number]; breath: number;
  /** How far the left palm is turned forward to stop somebody. */ palm: number;
}

/** Turns a stance into the places and turns of all bones. */
export class Skeleton27 {
  private at = new Map<string, Vector3>(); private turn = new Map<string, Quaternion>();
  private q = new Quaternion(); private r = new Quaternion(); private a = new Vector3(); private b = new Vector3(); private c = new Vector3(); private d = new Vector3(); private e = new Vector3(); private g = new Vector3();
  private headTurn = new Quaternion(); private fresh = true;
  private restTurn = new Map<string, Quaternion>();
  constructor(private bones: Bones) {
    for (const s of ['L', 'R']) {
      const R = (n: string) => bones.rest(n + s), u = this.a.copy(R('fore')).sub(R('upper')).normalize().clone(), f = this.a.copy(R('hand')).sub(R('fore')).normalize().clone(), h = this.a.copy(R('fing')).sub(R('hand')).normalize().clone();
      const hinge = u.clone().cross(f).normalize();
      const put = (n: string, dir: Vector3, side: Vector3) => this.restTurn.set(n + s, frame(new Quaternion(), dir, side.clone()).invert());
      put('upper', u, hinge); put('fore', f, hinge); put('hand', h, hinge);
      put('thigh', this.a.copy(R('shin')).sub(R('thigh')).normalize().clone(), X); put('shin', this.a.copy(R('foot')).sub(R('shin')).normalize().clone(), X);
      put('foot', this.a.copy(R('toe')).sub(R('foot')).normalize().clone(), X); put('toe', new Vector3(0, 0, -1), X);
    }
  }
  reset() { this.fresh = true; }
  private put(name: string, at: Vector3, turn: Quaternion) {
    let p = this.at.get(name), q = this.turn.get(name);
    if (!p || !q) { this.at.set(name, (p = new Vector3())); this.turn.set(name, (q = new Quaternion())); }
    p.copy(at); q.copy(turn);
  }
  private spine(name: string, parent: string, q: Quaternion) {
    const a = REST[name], b = REST[parent];
    this.put(name, this.a.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]).applyQuaternion(this.turn.get(parent)!).add(this.at.get(parent)!), q);
  }
  /** Turn of a bone that points along `dir` and whose hinge lies along `side`. */
  private bone(name: string, at: Vector3, dir: Vector3, side: Vector3) { frame(this.q, dir, side).multiply(this.restTurn.get(name)!); this.put(name, at, this.q); }

  solve(p: Stance, x: Extra, root: Vector3, way: Quaternion, dt: number) {
    const { q, r, a, b, c, d, e, g } = this;
    const get = (o: Vector3, i: number) => o.set(p[i], p[i + 1], p[i + 2]);
    // Hips, belly and chest: the back bends evenly between them.
    frame(q, get(b, HIPS), get(c, HIPS + 3)); this.put('pelvis', a.set(p[MID], p[MID + 1], p[MID + 2]), q);
    const chest = frame(new Quaternion(), get(b, CHEST), get(c, CHEST + 3)); chest.multiply(q.setFromAxisAngle(X, 0.02 * x.breath));
    this.spine('belly', 'pelvis', q.copy(this.turn.get('pelvis')!).slerp(chest, 0.45)); this.spine('chest', 'belly', chest);
    // The head is held still by the neck: eyes level and on their goal, while chest and shoulders work below.
    const goal = r.identity(); this.a.set(0, 0, 0);
    a.copy(x.look).sub(b.set(p[MID], p[MID + 1] + 0.7, p[MID + 2])); if (a.z > -0.3) a.z = -0.3; const yaw = max(-1, min(1, atan2(-a.x, -a.z))) * x.follow, tilt = max(-0.5, min(0.5, atan2(a.y, hypot(a.x, a.z)))) * x.follow;
    goal.setFromAxisAngle(up.set(0, 1, 0), yaw).multiply(q.setFromAxisAngle(X, tilt));
    // A little of the chest's movement gets through.
    goal.slerp(chest, 0.16); if (this.fresh) { this.headTurn.copy(goal); this.fresh = false; } else this.headTurn.slerp(goal, 1 - Math.exp(-14 * dt));
    this.spine('neck', 'chest', q.copy(chest).slerp(this.headTurn, 0.5)); this.spine('head', 'neck', this.headTurn);

    for (let s = 0; s < 2; s++) {
      const S = s ? 'R' : 'L', side = s ? 1 : -1, R = (n: string) => this.bones.rest(n + S), chestAt = this.at.get('chest')!;
      // The shoulder blade goes along with the arm: up with it, forward and back with it.
      const u = get(new Vector3(), s * 9), f = get(new Vector3(), s * 9 + 3), h = get(new Vector3(), s * 9 + 6);
      a.copy(u).applyQuaternion(q.copy(chest).invert()); const lift = max(-0.1, min(0.5, (a.y + 0.75) * 0.33)), fore = max(-0.3, min(0.4, -a.z * 0.3));
      q.setFromAxisAngle(b.set(0, 0, 1), side * lift).premultiply(r.setFromAxisAngle(b.set(0, 1, 0), side * fore)).premultiply(chest);
      a.copy(R('clav')).sub(b.fromArray(REST.chest)).applyQuaternion(chest).add(chestAt); this.put('clav' + S, a, q);
      const shoulder = c.copy(R('upper')).sub(R('clav')).applyQuaternion(q).add(a);
      // The elbow is a hinge: upper arm and forearm share its axis. Nearly straight arms keep the elbow pointing back and out.
      const hinge = d.crossVectors(u, f), bent = hinge.length(); hinge.multiplyScalar(1 / max(1e-5, bent));
      b.set(side * 0.9, 0.35, -0.15).applyQuaternion(chest); if (hinge.dot(b) < 0 && bent < 0.25) hinge.negate(); hinge.lerp(b, max(0, 1 - bent / 0.3) * 0.8).normalize();
      this.bone('upper' + S, shoulder, u, hinge);
      const elbow = e.copy(shoulder).addScaledVector(u, a.copy(R('fore')).sub(R('upper')).length());
      const palm = s ? 0 : x.palm, open = new Vector3().copy(hinge); if (palm) open.lerp(b.set(0, 0, -1), palm);
      this.bone('fore' + S, elbow, f, b.copy(hinge).lerp(a.set(0, -1, 0), palm * 0.55));
      const wrist = g.copy(elbow).addScaledVector(f, a.copy(R('hand')).sub(R('fore')).length());
      // Wrists of runners stay nearly in line with the forearm.
      this.bone('hand' + S, wrist, h.lerp(f, 0.45 * (1 - palm)).normalize(), open); r.copy(q);
      // Fingers close toward the palm: about the axis that lies across the hand.
      const curl = x.grip[s], knuckle = b.copy(R('fing')).sub(R('hand')).applyQuaternion(r).add(wrist);
      const bendBy = q.setFromAxisAngle(a.set(0, 0, 1), -side * curl * 1.15).premultiply(r); this.put('fing' + S, knuckle, bendBy);
      const middle = a.copy(R('tips')).sub(R('fing')).applyQuaternion(bendBy).add(knuckle);
      this.put('tips' + S, middle, r.setFromAxisAngle(b.set(0, 0, 1), -side * curl * 1.3).premultiply(bendBy));

      // Legs: from the hip joint to where the ankle has to be, the knee toward where the thigh points.
      const o = LEGS + s * LEG, hip = c.set(side * SOCKET[0], SOCKET[1], SOCKET[2]).applyQuaternion(this.turn.get('pelvis')!).add(this.at.get('pelvis')!), ankle = get(g, o);
      const pole = get(new Vector3(), o + 6), T = THIGH, F = SHIN, line = d.copy(ankle).sub(hip), far0 = line.length(), far = min(far0, T + F - 0.004);
      line.multiplyScalar(1 / far0); if (far < far0) ankle.copy(hip).addScaledVector(line, far);
      const along = (T * T - F * F + far * far) / (2 * far), out = Math.sqrt(max(0, T * T - along * along));
      // Where the thigh points minus where the ankle lies gives the side on which the knee is; it never bends backward.
      pole.addScaledVector(line, -pole.dot(line)); if (pole.length() < 0.12) pole.addScaledVector(b.set(side * 0.05, 0, -1).addScaledVector(line, line.z), 0.4); pole.normalize();
      const knee = e.copy(hip).addScaledVector(line, along).addScaledVector(pole, out), right = new Vector3().crossVectors(line, pole);
      this.bone('thigh' + S, hip, a.copy(knee).sub(hip).normalize(), right); this.bone('shin' + S, knee, a.copy(ankle).sub(knee).normalize(), right);
      const dir = get(a, o + 3).normalize(), flat = b.set(1, 0, 0).lerp(right, 0.35).normalize(); this.bone('foot' + S, ankle, dir, flat);
      const toe = new Vector3().copy(R('toe')).sub(R('foot')).applyQuaternion(this.q).add(ankle), slant = p[o + 9], w = hypot(dir.x, dir.z) || 1;
      if (w > 0.12) d.set((dir.x / w) * cos(slant), -sin(slant), (dir.z / w) * cos(slant)); else d.copy(dir);
      this.bone('toe' + S, toe, d, flat);
    }
    // Into the world.
    for (const [name, at] of this.at) this.bones.set(name, a.copy(at).applyQuaternion(way).add(root), q.copy(this.turn.get(name)!).premultiply(way));
  }
  /** Place of a joint, seen from the figure. */
  where(name: string) { return this.at.get(name)!; }
}
