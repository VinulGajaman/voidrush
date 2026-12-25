import { CapsuleGeometry, Group, Matrix4, Mesh, MeshStandardNodeMaterial, Quaternion, Vector3, type Object3D, type Scene } from 'three/webgpu';
import { ELBOW, nearest, settle, swivel } from './anatomy';
import { Arrange, FREEDOM, type Freedom } from './arrange';
import { apart, limbs, type Limbs } from './apart';
import { cableAt, type Runner } from '../sim/runner';
import { T } from '../sim/tuning';
import { GRIP, type Saddle } from '../bike/saddle';
import type { Box } from '../sim/types';
import { HANDLE, type Head, type View } from './camera';
import type { Field } from '../car/hold';
import { STEPS, type Seat } from '../car/seat';
import type { Art } from './assets';
import { PALM, wristAt, type Shape, long } from './grasp';
import { layer } from './layers';
import { RealArm, RealLeg, type Grip } from './limbs';
import { CHEST, HIPS, SIZE, armAt, legAt, mix, pose, sample, type Move } from './moves';
import { shared } from './surface';
import { Wings } from '../wing/wings';
import { HIP, NECK, SEAT, SHOULDER, Suit, WAIST, rush, sway, type Trunk } from './suit';

const { sin, cos, exp, PI, min, max, abs } = Math;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

const along = V(), bend = V();
/** Finds the middle joint of a limb of two bones, bent toward `pole` (`bend` is then exactly that way). Moves `to` closer if it is out of reach. */
function joint(out: Vector3, from: Vector3, to: Vector3, pole: Vector3, a: number, b: number) {
  along.copy(to).sub(from);
  const far = a + b - 0.004;
  let d = along.length();
  if (d > far) { along.multiplyScalar(far / d); to.copy(from).add(along); d = far; }
  // No elbow folds up completely: a wrist that is too near is pushed away.
  const near = nearest(a, b); along.normalize(); if (d < near) { if (d < 0.02) along.copy(pole).normalize(); to.copy(from).addScaledVector(along, near); d = near; }
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(max(0, a * a - x * x));
  bend.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  return out.copy(from).addScaledVector(along, x).addScaledVector(bend, h);
}

/** Moves `now` to `goal` like a muscle does: it speeds up, slows down and never jerks. */
function pull(now: Vector3, speed: Vector3, goal: Vector3, rate: number, dt: number) {
  const e = exp(-rate * dt);
  for (const a of ['x', 'y', 'z'] as const) {
    const d = now[a] - goal[a], t = (speed[a] + rate * d) * dt;
    speed[a] = (speed[a] - rate * t) * e;
    now[a] = goal[a] + (d + t) * e;
  }
}

interface Arm {
  /** A finger tip that has to be exactly somewhere: the place in the world, and the tip as the wrist sees it. */
  aims: boolean; target: Vector3; tip: Vector3;
  /** Where the elbow was last, seen from the eyes. */
  bend: Vector3;
  side: -1 | 1;
  real: RealArm;
  /** Where the wrist is now and how the hand is turned. */
  wrist: Vector3; now: Quaternion;
  /** Free position and turn, relative to the body, and the way the elbow points. */
  free: Vector3; turn: Quaternion; elbow: Vector3;
  /** What it holds in the world, and how much it holds it, 0 to 1. */
  hold: Vector3; holdTurn: Quaternion; grip: number;
  /** While it follows a recording: how far it still is from it. */
  off: Vector3; follows: boolean;
  /** The swinging hand of a runner, with its weight. */
  flow: Vector3; flowSpeed: Vector3; flows: boolean;
  /** Speed of the free hand, and where the hand is turning to: hands start and stop softly and the wrist follows late. */
  speed: Vector3; aim: Quaternion;
  /** The hold as it was last, and what is left of a change from one hold to the next: a hand moves over, it never jumps. */
  held: Vector3; heldTurn: Quaternion; wished: Quaternion; holding: boolean; slip: Vector3; slipTurn: Quaternion;
  /** Seconds left to sweep the arms open after they covered the face. */
  opens: number;
  /** 0 to 1: how far the shoulder has come up. */
  lift: number;
  /** 1 while the hand is free: then the wrist stays as relaxed as people hold it, see EASE. */
  ease: number;
  /** How far the elbow swings away from where it hangs, so that wrist and forearm stay at ease. */
  swing: number;
  /** Where the shoulder is now, which way the upper arm points (against the chest), and where the wrist was last (against the body). */
  root: Vector3; bone: Vector3; rel: Vector3; relTurn: Quaternion; gripSpeed: number;
  /** Forearm and hand as the other arm feels them, how far it was pushed aside, and to which side. */
  limbs: Limbs; nudge: Vector3; beside: Vector3;
  /** How the hand turns within its hold to where the arm is at ease. */
  arrange: Arrange;
  /** What it holds firmly at this moment. */
  touching: Shape | null;
}
interface Leg { side: -1 | 1; real: RealLeg; at: Vector3; off: Vector3; speed: Vector3; follows: boolean; knee: Vector3; toes: Vector3 }

/** Muscles bring the swinging arms along at this rate, which makes them this many seconds late. */
const FLOW = 32, LATE = 2 / FLOW;
/** Turns a recorded direction forward and up. */
function lift(p: Float64Array, at: number, angle: number) { const y = p[at + 1], z = p[at + 2], c = cos(angle), n = sin(angle); p[at + 1] = y * c - z * n; p[at + 2] = y * n + z * c; }
/** Steady chance: the same number always gives the same value, 0 to 1. */
const dice = (n: number) => { const v = sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

/** Whoever the guard holds stands and walks as always. */
const heldOr = (r: Runner) => (r.cause === 'caught' || (r.mode === 'car' && (!r.drive?.clock || (r.drive.phase !== 'enter' && r.drive.phase !== 'drive' && r.drive.time > STEPS))) || (r.mode === 'bike' && !r.moto?.clock) ? 'run' : r.mode);

/** The runner's own body as the eyes see it: one suit from collar to ankles, with hands and shoes. */
export class Body {
  private arms: Arm[];
  private legs: Leg[];
  private suit: Suit; readonly wings: Wings; private spin = new Quaternion();
  private shadow = new Group();
  private m = new Matrix4(); private q = new Quaternion(); private goal = V(); private world = V();
  private fx = V(); private fy = V(); private fz = V(); private shoulder = V(); private pole = V();
  private airTime = 0; private airFor = 1;
  /** Arms have weight: they lag behind when the body changes its speed. */
  private carry = V(); private carrySpeed = V(); private lastV = V(); private vNow = V();
  private clock = 0; private straight = V(); private handWay = V(); private back = new Quaternion(); private lead: -1 | 1 = 1; private front: -1 | 1 = 1;
  private along = V(); private mid = V(); private pole2 = V(); private pole3 = V(); private along2 = V(); private was = ''; private foot = V(); private turn = new Quaternion(); private tilt = new Quaternion();
  /** The recorded moment now shown, what is left of the one before, and how the spine bends. */
  private now = pose(); private other = pose(); private ahead = pose(); private last = pose(); private rest = new Float64Array(SIZE); private move = '';
  private steep = 0; private eyeWas = V();
  private rod: Shape & { kind: 'rod' } = { kind: 'rod', at: V(), along: V(1, 0, 0), r: 0.028 };
  private block: Shape & { kind: 'block' } = { kind: 'block', x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 };
  private ground: Shape & { kind: 'floor' } = { kind: 'floor', y: 0 };
  private curl = 0; private lean = 0; private trunkQ = new Quaternion(); private boneWas = V(); private toBody = new Quaternion(); private v = V();
  private trunk: Trunk = { neck: V(), chest: new Quaternion(), waist: V(), belly: new Quaternion(), seat: V(), hips: new Quaternion() };

  private meshes: Object3D[];
  /** Not drawn while a camera outside looks at the car. */
  set visible(v: boolean) { if (this.meshes[0].visible !== v) for (const m of this.meshes) m.visible = v; }

  saddle: Saddle | null = null;
  constructor(scene: Scene, art: Art, private seat?: Seat) {
    const first = scene.children.length;
    this.arms = ([-1, 1] as const).map((side) => ({
      side, real: new RealArm(scene, art, side), wrist: V(), now: new Quaternion(), elbow: V(side * 0.4, -1, 0.3), off: V(), follows: false, flow: V(), flowSpeed: V(), flows: false,
      aims: false, target: V(), tip: V(), bend: V(side * 0.24, -0.45, 0), free: V(side * 0.25, -0.3, -0.3), turn: new Quaternion(), hold: V(), holdTurn: new Quaternion(), grip: 0, speed: V(), aim: new Quaternion(),
      held: V(), heldTurn: new Quaternion(), wished: new Quaternion(), holding: false, slip: V(), slipTurn: new Quaternion(), opens: 0, ease: 1, lift: 0, swing: 0, root: V(), bone: V(), rel: V(), relTurn: new Quaternion(), gripSpeed: 0, limbs: limbs(), nudge: V(), beside: V(), arrange: new Arrange(), touching: null,
    }));
    this.legs = ([-1, 1] as const).map((side) => ({ side, real: new RealLeg(scene, art, side), at: V(side * 0.12, -1.6, 0), off: V(), speed: V(), follows: false, knee: V(0, 0.2, -1), toes: V(0, 0, -1) }));
    this.suit = new Suit(scene, art); this.wings = new Wings(scene);
    // The eyes sit inside the head, so the head is drawn only into the shadow.
    const head = new Mesh(new CapsuleGeometry(0.095, 0.09, 4, 10), new MeshStandardNodeMaterial());
    head.position.set(0, -0.02, 0.08);
    this.shadow.add(head);
    this.shadow.traverse((o) => { o.castShadow = true; o.frustumCulled = false; layer(o, 'unseen'); });
    scene.add(this.shadow); this.meshes = scene.children.slice(first);
  }

  /** Picks the recorded moment of a human body that fits what the runner does. */
  private record(r: Runner, head: Head, effort: number) {
    const mode = heldOr(r), { now, other } = this;
    let move: Move | 'run', mirror = false, u = 0;
    if (mode === 'roll') { move = 'roll'; u = head.turned; mirror = head.rollSide < 0; }
    else if (mode === 'slide') { move = 'slide'; u = 0.35 + 0.65 * min(1, r.modeTime / 0.35); }
    else if (mode === 'air' && r.flip >= 0) { const kind = head.flipKind; move = kind === 'left' || kind === 'right' ? 'side' : 'back'; mirror = move === 'side' ? kind === 'right' : this.lead < 0; u = head.turned; }
    else if (mode === 'air' && !r.diving) { move = r.leaping ? 'leap' : 'jump'; u = this.airTime / max(0.35, this.airFor); mirror = this.lead < 0; }
    else move = 'run';
    if (move === 'run') {
      // Nobody takes the same step twice: every double step is another mixture of two runners.
      const step = Math.floor(r.stride / 2), k = r.stride / 2 - step, w = dice(step) + (dice(step + 1) - dice(step)) * k * k * (3 - 2 * k);
      const both = (at: number) => { sample(now, 'runA', at); mix(now, sample(other, 'runB', at), 0.15 + 0.7 * w); };
      // Arms have weight and come late (see `flow`), so they are asked for that much earlier.
      both(r.stride / 2 + (LATE * r.vs) / (1 + 0.12 * r.vs) / 2);
      const arms = this.ahead; for (const side of [-1, 1]) for (let i = 0; i < 9; i++) arms[armAt(side, 0) + i] = now[armAt(side, 0) + i];
      both(r.stride / 2);
      for (const side of [-1, 1]) for (let i = 0; i < 9; i++) now[armAt(side, 0) + i] = arms[armAt(side, 0) + i];
      // The people in the recordings run slower than this one: longer strides and a stronger swing.
      const wide = 1 + 0.5 * effort;
      for (const side of [-1, 1]) {
        for (let part = 0; part < 3; part++) now[legAt(side, part) + 2] *= wide;
        now[armAt(side, 0) + 2] *= 1.1 + 0.42 * effort + 0.14 * (dice(step * 2 + side) - 0.5);
        // In a sprint the hand comes up to the chin in front, so that the runner sees it at every stride.
        const at = armAt(side, 0), front = min(1, max(0, 0.32 - now[at + 2] * 1.6)) * min(1, 0.45 + 0.75 * effort);
        lift(now, at, 0.8 * front); lift(now, at + 3, 0.12 + 1.0 * front); lift(now, at + 6, 0.1 + 0.85 * front);
        now[at] -= side * 0.12 * front; now[at + 3] += side * 0.16 * front;
      }
    } else sample(now, move, u, mirror);
    // Whoever hangs is pulled straight by their own weight. On a rope the shoulder of the upper hand goes ahead, so that both arms can be long.
    const hangs = mode === 'swing' || mode === 'zip' || mode === 'hang' ? (r.bar?.rope && mode === 'swing' ? 'rope' : 'hang') : mode === 'car' || mode === 'bike' || (mode === 'dead' && r.cause === 'spill') ? 'sit' : '';
    if (hangs) for (let i = 0; i < 3; i++) { now[CHEST + i] = i === 1 && hangs === 'rope' ? 0.2 : 0; now[HIPS + i] = 0; }
    // A new move starts from where the body is and takes over within a few steps of time.
    const key = hangs || move + (move === 'run' ? '' : mirror);
    if (key !== this.move) { for (let i = 0; i < SIZE; i++) this.rest[i] = this.move ? this.last[i] - now[i] : 0; this.move = key; }
  }

  /** Bends the spine: everything hangs from the neck, chest and hips turn against each other. */
  private spine(r: Runner, head: Head, effort: number, dt: number) {
    const mode = heldOr(r), turned = head.turned, t = this.trunk, now = this.now, tucked = max(0, sin(min(1, max(0, (turned - 0.04) / 0.8)) * PI));
    const curl = mode === 'dead' && r.cause === 'spill' && this.saddle ? 0.05 + 0.75 * this.saddle.tuck + 0.25 * this.saddle.flat : mode === 'roll' ? 0.35 + 0.65 * tucked : mode === 'air' && r.flip >= 0 ? 0.75 * tucked : mode === 'slide' ? 0.5 : mode === 'vault' ? 0.45 : r.diving ? -0.15
      : mode === 'air' ? (r.rollIn() < 0.34 ? 0.5 : 0.12) : mode === 'swing' ? 0.25 * max(0, sin(r.angle)) - 0.12 : mode === 'zip' ? -0.05 : mode === 'mantle' ? 0.35 : mode === 'car' ? 0.55 : mode === 'bike' ? 0.5 : mode === 'hang' || mode === 'climb' ? 0 : 0.1;
    const lean = mode === 'run' ? 0.07 + 0.2 * effort : mode === 'wall' ? 0.08 : r.leaping ? 0.12 : 0;
    this.curl += (curl - this.curl) * (1 - exp(-11 * dt));
    this.lean += (lean - this.lean) * (1 - exp(-7 * dt));
    const X = this.fx.set(1, 0, 0);
    this.trunkQ.copy(head.body).multiply(this.q.setFromAxisAngle(X, -this.lean));
    const part = (out: Quaternion, at: number, most: number, bent: number) => {
      const v = this.v.set(now[at], now[at + 1], now[at + 2]), a = v.length();
      out.copy(this.trunkQ).multiply(this.q.setFromAxisAngle(this.fx.set(1, 0, 0), bent));
      if (a > 1e-4) out.multiply(this.q.setFromAxisAngle(v.divideScalar(a), min(a, most)));
    };
    part(t.chest, CHEST, 0.6, -0.45 * this.curl);
    part(t.hips, HIPS, 0.7, 0.6 * this.curl);
    t.belly.copy(t.chest).slerp(t.hips, 0.5);
    t.neck.copy(NECK).applyQuaternion(head.body).add(head.eye);
    t.waist.copy(WAIST).sub(NECK).applyQuaternion(this.q.copy(t.chest).slerp(t.belly, 0.5)).add(t.neck);
    t.seat.copy(SEAT).sub(WAIST).applyQuaternion(this.q.copy(t.belly).slerp(t.hips, 0.5)).add(t.waist);
    this.suit.trunk(t);
  }
  /** A recorded direction in the world. */
  private way(out: Vector3, at: number) { return out.set(this.now[at], this.now[at + 1], this.now[at + 2]).normalize().applyQuaternion(this.trunkQ); }

  /** Sets the goal of a foot on the floor, `ahead` metres in front of the eyes. */
  private floor(side: number, ahead: number, height: number, view: View, eye: Vector3, body: Quaternion) {
    this.goal.set(view.x + side * 0.13 - eye.x, view.y + height + ahead * this.steep - eye.y, -ahead).applyQuaternion(this.back.copy(body).invert());
  }

  /** A turn with the fingers along `fingers` and the palm facing `palm`. */
  private facing(out: Quaternion, fingers: Vector3, palm: Vector3) {
    this.fz.copy(fingers).normalize().negate();
    this.fy.copy(palm).negate().addScaledVector(this.fz, palm.dot(this.fz)).normalize();
    this.fx.crossVectors(this.fy, this.fz);
    return out.setFromRotationMatrix(this.m.makeBasis(this.fx, this.fy, this.fz));
  }

  update(r: Runner, view: View, head: Head, originS: number, dt: number) {
    const mode = heldOr(r), eye = head.eye, body = head.body, inverse = this.toBody.copy(body).invert();
    const effort = min(1, r.vs / 13), beat = r.stride * PI;
    const zOf = (s: number) => -(s - originS);
    if (mode === 'air') {
      if (this.was !== 'air') { this.lead = Math.floor(r.stride) % 2 ? -1 : 1; this.airTime = 0; this.airFor = r.landsIn(); this.front = this.arms[0].rel.z < this.arms[1].rel.z ? -1 : 1; }
      this.airTime += dt;
      // What lies ahead may be higher or lower than it seemed: the guess gets better on the way.
      this.airFor += (this.airTime + r.landsIn() - this.airFor) * (1 - exp(-8 * dt));
    }

    const v = this.vNow.set(r.vx, r.vy, 0), jolt = this.lastV.sub(v);
    if (jolt.length() > 12) jolt.setLength(12);
    this.carrySpeed.addScaledVector(jolt, 0.09);
    this.lastV.copy(v);
    this.carrySpeed.addScaledVector(this.carry, -150 * dt).multiplyScalar(exp(-13 * dt));
    this.carry.addScaledVector(this.carrySpeed, dt).clampLength(0, 0.1);

    this.steep = Math.tan(head.slope);
    this.record(r, head, effort);
    const fade = exp(-10 * dt);
    for (let i = 0; i < SIZE; i++) this.last[i] = this.now[i] += this.rest[i] *= fade;
    this.spine(r, head, effort, dt);

    this.wings.update(r, dt);
    const low = r.vaultAhead(), ground = r.rollIn(), turned = head.turned;
        this.clock += dt;
    const flat = PALM + 0.005, floorShape = this.ground, moved = this.v.copy(eye).sub(this.eyeWas).length() < 1.5;
    floorShape.y = view.y;
    const solid = (b: Box) => { const q = this.block; q.x0 = b.x0; q.x1 = b.x1; q.y0 = b.y0; q.y1 = b.y1; q.z0 = zOf(b.s1); q.z1 = zOf(b.s0); return q; };
    const bar = (x: number, y: number, z: number, thick: number) => { this.rod.at.set(x, y, z); this.rod.along.set(1, 0, 0); this.rod.r = thick; return this.rod; };
    const glass = r.glassIn(), over = head.rollSide, hand = head.vaultHand, grasp = r.graspIn();
    this.was = mode;
    // The arm that holds on to something goes where it must; the free one makes room for it.
    const [left, right] = this.arms, order = right.grip > 0.5 && left.grip < 0.5 ? [right, left] : [left, right];
    for (const arm of order) {
      const { side } = arm;
      let grip: Grip = 'loose', tension = 0.3, holds = false, rate = 13, shape: Shape | null = null;
      const fingers = this.pole.set(-side * 0.15, 0.25, -1), palm = this.world.set(-side, -0.25, 0);
      // The shoulder sits on the chest and goes where the chest goes.
      const root = this.shoulder.copy(SHOULDER).sub(NECK).setX(SHOULDER.x * side);
      // Close before the eyes, on a rope or a ledge, the shoulders stay low, so that the arms come up from below and not from the sides.
      const deep = mode === 'hang' || (mode === 'swing' && !!r.bar?.rope);
      if (!deep && (mode === 'swing' || mode === 'climb' || mode === 'zip')) root.y += 0.03;
      root.applyQuaternion(this.trunk.chest).add(this.trunk.neck);
      // A driver leans back into the seat: the shoulders lie behind the eyes.
      if (mode === 'car' && this.seat?.drive) root.add(this.seat.way(this.v.set(0, -0.012, 0.062)).multiplyScalar(this.seat.sits));
      let follows = false, shield = false; arm.aims = false;
      this.goal.set(side * 0.24, -0.3, -0.34);

      if (mode === 'car' && this.seat?.drive) {
        const d = this.seat.drive, t = d.time, into = d.phase === 'enter', gone = d.phase === 'leave', { seat } = this, show = seat.show;
        const soft = (a: number, b: number) => { const k = min(1, max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
        const wheel = (into && t < (side < 0 ? 2.3 : 2.36)) || (gone && t > (side < 0 ? 0.22 : 0.36)) ? false : true;
        if (!wheel) seat.holds[side].rest(seat.wheel);
        // The start button sits on the wheel, under the right thumb: nobody has to let go of anything.
        arm.real.tap = into && side > 0 ? soft(2.72, 2.85) * (1 - soft(2.95, 3.12)) : 0;
        if (wheel) {
          // Both hands on the rim, a little above its middle, the rim slantwise across the palm; see `Hold`.
          holds = true; grip = 'wheel'; tension = 0.75; const way = this.back.copy(seat.turn).invert(), zero = show.spot(this.mid, 0, 0, 0);
          const hand = seat.hand(side, this.v.copy(root).sub(zero).applyQuaternion(way), this.straight.copy(arm.bend).add(eye).sub(zero).applyQuaternion(way), dt), f = hand.field; shape = f;
          show.spot(f.at, f.at.x, f.at.y, f.at.z); show.spot(f.origin, f.origin.x, f.origin.y, f.origin.z); seat.way(f.along); f.back.multiply(way); fingers.copy(seat.way(this.v.copy(hand.fingers))); palm.copy(seat.way(this.v.copy(hand.palm)));
        } else if (into && side < 0 && t > 0.08 && t < 0.72) {
          // One finger touches the sensor in the door, with a long, easy arm; the motor does the rest.
          const near = soft(0.12, 0.44), press = soft(0.46, 0.54); holds = true; grip = 'press'; tension = 0.6;
          palm.set(0.92, -0.38, 0); const skin = seat.touch(-1, 0.7, 0.1, seat.way(palm)) as Field; arm.target.copy(skin.at).addScaledVector(this.v.copy(palm).normalize(), -skin.r - 0.002 - 0.05 * (1 - near) - 0.008 * (1 - press));
          fingers.copy(arm.target).sub(root).normalize(); palm.set(-side * 0.35, -1, 0.1); palm.addScaledVector(fingers, -palm.dot(fingers)).normalize(); shape = null; arm.real.tip('press', 1, arm.tip); arm.aims = true;
        } else {
          // A hand without work hangs low and easy at the side.
          const bows = seat.sits; this.goal.set(side * (0.27 - 0.05 * bows), -0.5 + 0.03 * bows, -0.26 - 0.12 * bows); fingers.set(-side * 0.12, -0.55 + 0.25 * bows, -0.8); palm.set(-side * (1 - 0.6 * bows), -0.3 - 0.6 * bows, 0.1); grip = 'run'; tension = 0.25; rate = 8;
        }
      } else if (mode === 'bike' && this.saddle?.active) {
        // Both hands lie over the grips from above, elbows out and high; the right one turns the throttle.
        const { saddle } = this, { show } = saddle, on = saddle.holds[side], m = r.moto!, twist = side > 0 ? 0.35 * m.gas : 0; show.spot(this.rod.at, side * GRIP.at.x, GRIP.at.y, GRIP.at.z, true); show.way(this.rod.along.set(side * GRIP.along.x, GRIP.along.y, GRIP.along.z), true); this.rod.r = GRIP.r;
        fingers.set(-side * 0.1, -0.42 - twist, -1); palm.set(0, -1, 0.42 + twist); show.way(fingers, true); show.way(palm, true);
        if (on > 0.96) { holds = true; grip = 'bar'; tension = 0.85; shape = this.rod; fingers.addScaledVector(this.rod.along, -0.85 * fingers.dot(this.rod.along)); palm.addScaledVector(this.rod.along, -palm.dot(this.rod.along)); }
        else {
          const free = m.trick === 'free'; this.mid.copy(this.rod.at).sub(eye).applyQuaternion(inverse); this.mid.y += 0.055; this.mid.z += 0.09; if (free) this.goal.set(side * 0.52, 0.02, -0.4); else this.goal.set(side * 0.27, -0.45, -0.25);
          this.goal.lerp(this.mid, on); fingers.applyQuaternion(inverse); palm.applyQuaternion(inverse); if (free) { fingers.lerp(this.v.set(side * 0.7, 0.45, -0.6), 1 - on); } grip = on > 0.5 ? 'claw' : free ? 'spread' : 'loose'; tension = 0.6; rate = 16;
        }
      } else if (mode === 'dead' && r.cause === 'spill' && this.saddle?.active) {
        // Whoever flies stretches the hands to where the ground comes.
        // In the air each arm looks for balance in its own time; on the ground they come in before the face, and fall loose in the end.
        const { tuck, flat: lies, lower } = this.saddle, t = r.moto!.time, air = max(0, 1 - tuck - lies), sway = sin(t * 5.2 + (side > 0 ? 0 : 1.9)), low = side === lower;
        this.goal.set(side * (0.25 + 0.05 * sway), -0.2 + 0.09 * sway, -0.5 - 0.03 * sway).multiplyScalar(air).add(this.v.set(side * 0.15, -0.25, -0.36).multiplyScalar(tuck)).add(this.v.set(lower * (low ? 0.17 : 0.15), low ? 0.05 : -0.19, low ? -0.53 : -0.47).multiplyScalar(lies));
        fingers.set(-side * 0.12, 0.42, -1).multiplyScalar(air).add(this.v.set(-side * 0.35, 0.8, -0.6).multiplyScalar(tuck)).add(this.v.set(low ? 0 : lower * 0.3, 0.3, -1).multiplyScalar(lies));
        palm.set(-side * 0.35, -0.75, -0.45).multiplyScalar(air).add(this.v.set(-side * 0.85, -0.2, 0.25).multiplyScalar(tuck)).add(this.v.set(low ? -lower : lower, -0.35, 0).multiplyScalar(lies)); grip = air > 0.5 ? 'spread' : 'loose'; tension = 0.55 * air + 0.45 * tuck + 0.12; rate = 12;
      } else if (glass < 0.3 && mode !== 'slide' && !(mode === 'zip' && side !== over)) {
        // Both forearms stand up before the face, elbows down and close, fists loose, like a boxer who covers up: that is how people
        // run through something that breaks.
        shield = true;
        // While one hand holds the bar, the free arm stays below it, across the chin.
        if (mode === 'zip') { this.goal.set(side * 0.07, -0.13, -0.37); fingers.set(-side * 0.8, 1, 0.05); palm.set(-side * 0.2, -0.1, 1); }
        else if (side === over) { this.goal.set(side * 0.125, -0.03, -0.39); fingers.set(-side * 0.22, 1, -0.4); palm.set(-side * 0.72, 0.25, 0.66); }
        else { this.goal.set(side * 0.125, -0.07, -0.36); fingers.set(-side * 0.22, 1, -0.4); palm.set(-side * 0.72, 0.25, 0.66); }
        grip = 'fist'; tension = 1; rate = 17; arm.opens = 0.42;
      } else if (mode === 'fly' && r.flight) {
        // Arms out like wings, a little forward, where the eyes still see them. In the dive they lie back along the body; the air pulls them
        // open with a jerk. The arm on the inside of a turn sinks, the load of a pull up bends both upward, and the wind shakes them all the time.
        const f = r.flight, open = min(1, max(0, (f.time - 0.5) / 0.75)), wide = open * open * (3 - 2 * open), q = min(1.7, (f.speed / 38) ** 2), t = this.clock, n = side * 1.7, last = f.chute;
        const shiver = (a: number) => (sin(t * 46 + a + n) + 0.7 * sin(t * 74 + a * 2.1 - n) + 0.45 * sin(t * 109 + a * 3.3 + n)) * 0.0021 * q, gust = (a: number) => (sin(t * 7.1 + a + n * 2) + 0.6 * sin(t * 12.7 + a * 1.7 - n)) * 0.0065 * q;
        this.goal.set(side * 0.3, -0.34, -0.3).lerp(this.v.set(side * (0.43 + 0.02 * f.load), -0.235 + 0.022 * min(3, f.load) - side * f.wish * 0.07 + f.rise * 0.03, -0.43 - side * f.wish * 0.035), wide).lerp(this.v.set(side * 0.34, -0.12, -0.46), last);
        this.goal.x += gust(0.4) * 0.5 + shiver(1); this.goal.y += gust(2) + shiver(2.6); this.goal.z += shiver(4) * 0.6;
        fingers.set(side * (0.1 + 0.32 * wide), 0.05 + gust(3) * 6 + shiver(0.7) * 9, -1); palm.set(-side * (0.55 - 0.45 * wide), -1, -0.05 + gust(1) * 3 + side * f.wish * 0.12);
        this.spin.setFromAxisAngle(this.v.set(0, 0, 1), -f.bank); for (const d of [this.goal, fingers, palm]) d.applyQuaternion(this.spin).applyQuaternion(inverse);
        grip = 'spread'; tension = 0.75; rate = 13 + 6 * (1 - wide);
      } else if (arm.opens > 0 && (mode === 'air' || mode === 'run') && ground > 0.34) {
        // Behind the glass the arms sweep down and out, which throws the splinters off and finds the balance again.
        arm.opens -= dt;
        this.goal.set(side * 0.36, -0.24, -0.42); fingers.set(side * 0.35, 0.05, -1); palm.set(-side * 0.35, -1, 0.1); grip = 'spread'; tension = 0.8; rate = 7;
      } else if (grasp) {
        // The hands go to where the bar, rope or edge will be when the body arrives, and open on the way.
        const k = 1 - min(1, max(0, (grasp.in - 0.05) / 0.32)), near = k * k * (3 - 2 * k), t = grasp.in;
        const apartBy = grasp.kind === 'bar' ? 0.21 : grasp.kind === 'zip' ? 0.19 : grasp.kind === 'rope' ? 0.03 : 0.21;
        this.mid.set(grasp.x + side * apartBy, grasp.y + (grasp.kind === 'rope' ? 0.12 * side : grasp.kind === 'wall' ? 0 : -0.09), zOf(grasp.s) + 0.03);
        this.mid.sub(eye).sub(this.v.set(r.vx * t, r.vy * t - 4 * t * t, -r.vs * t)).applyQuaternion(inverse).clampLength(0.3, 0.72);
        this.goal.lerp(this.mid, near); rate = 9 + 13 * near; tension = 1; grip = grasp.kind === 'wall' ? 'reach' : 'claw';
        // The hand comes turned the way it will hold.
        if (grasp.kind === 'rope') { const up = side > 0 ? 0.53 : 0.77; fingers.set(-side * 0.12, up, -0.75); palm.set(-side, 0, 0.12); }
        else if (grasp.kind === 'wall') { fingers.set(-side * 0.1, 1, -0.25); palm.set(0, -0.2, -1); }
        else { this.v.copy(root).sub(eye).applyQuaternion(inverse); fingers.copy(this.goal).sub(this.v).setX(0).normalize(); palm.set(0, fingers.z, -fingers.y); fingers.addScaledVector(palm, -0.2); fingers.x -= side * 0.24; }
      } else if (mode === 'zip' && r.zip) {
        holds = true; grip = 'bar'; tension = 1;
        const s = view.s + HANDLE;
        shape = bar(r.zip.x + side * 0.19, cableAt(r.zip, s) - 0.27, zOf(s), 0.018);
        fingers.set(0, 1, 0); palm.set(0, 0, -1);
      } else if (mode === 'swing' && r.bar?.rope) {
        // One hand over the other round the rope.
        holds = true; grip = 'bar'; tension = 1;
        const c = cos(view.angle), n = sin(view.angle), d = r.reach - (side > 0 ? 0.85 : 0.705);
        const rod = bar((r.bar.x0 + r.bar.x1) / 2, r.bar.y - d * c, zOf(r.bar.s) - d * n, 0.021);
        rod.along.set(0, c, n); shape = rod;
        // The rope runs slantwise through the hand, from the root of the first finger to the heel, as in every strong grip.
        // Seen from above it points where the forearm comes from; the palm looks to the middle.
        const cross = side > 0 ? 0.85 : 0.64, up = side > 0 ? 0.53 : 0.77;
        fingers.copy(rod.at).sub(root); fingers.x -= side * (side > 0 ? 0.14 : 0.04); fingers.addScaledVector(rod.along, -fingers.dot(rod.along)).normalize();
        palm.crossVectors(rod.along, fingers).multiplyScalar(side); fingers.multiplyScalar(cross).addScaledVector(rod.along, up);
      } else if (mode === 'air' && r.diving) {
        // Stretched out toward where they will land, elbows soft, the palms ready for the floor.
        this.goal.set(side * 0.19, -0.2, -0.66); fingers.set(-side * 0.06, 0.12 + 0.5 * max(0, 1 - ground / 0.3), -1); palm.set(-side * 0.45, -1, -0.15); grip = 'spread'; tension = 1; rate = 18;
      } else if (mode === 'air' && r.flip < 0 && ground < 0.42) {
        // Both hands go for the floor before the feet touch it.
        // The hand of the shoulder it will roll over comes a little later and closer to the middle.
        const first = side === over;
        this.goal.set(side * (first ? 0.24 : 0.2), first ? -0.5 : -0.46, first ? -0.52 : -0.47); fingers.set(-side * (first ? 0.06 : 0.12), -0.3, -1); palm.set(-side * 0.15, -1, 0.3); grip = 'spread'; tension = 0.9; rate = 15;
      } else if (mode === 'slide') {
        // One hand skims the ground, the other keeps the balance.
        if (side < 0) {
          const from = root;
          holds = r.modeTime > 0.09; grip = 'flat'; shape = floorShape;
          this.goal.set(-0.4, -0.45, -0.1);
          arm.hold.set(view.x - 0.42 + 0.012 * sin(view.s * 3.1), view.y + flat + 0.012 * max(0, sin(view.s * 5.3)), eye.z - 0.14).sub(from).clampLength(0, 0.62).add(from);
          fingers.set(-0.75, 0.04, -0.8); palm.set(0.1, -1, 0);
        } else { this.goal.set(0.33 + 0.015 * sin(this.clock * 5), -0.25 + 0.012 * sin(this.clock * 7.3), -0.42); fingers.set(-0.05, 0.12, -1); palm.set(-0.25, -1, 0); grip = 'spread'; rate = 7; }
        tension = 0.8;
      } else if (mode === 'roll') {
        // Over one shoulder: the far hand meets the floor first and brakes, the near one follows, turned inward,
        // and folds under so that the arm becomes the round edge the body rolls over.
        // At a run nobody can keep a palm on one spot: the gloves press down and slide along under the chest until the shoulder is over them.
        const near = side === over, leaves = near ? 0.2 : 0.32, k = min(1, turned / leaves), from = root;
        if (turned < leaves) {
          holds = true; grip = 'flat'; tension = 1; shape = floorShape;
          arm.hold.set(view.x + side * (near ? 0.21 : 0.31), view.y + flat, eye.z - (near ? 0.5 - 0.3 * k : 0.56 - 0.26 * k)).sub(from).clampLength(0, 0.62).add(from);
          fingers.set(-side * (near ? 0.25 : 0.05), 0, -1); palm.set(0, -1, 0);
        } else follows = true;
      } else if (mode === 'climb' && r.box) {
        // Hand over hand up the wall.
        // Each hand stays where it was put until the body has passed it, then reaches for the next place.
        const shift = side > 0 ? 0 : 0.5, at = view.y / 1.1 + shift, i = Math.floor(at), k = min(1, max(0, (at - i - 0.5) / 0.5)), m = k * k * (3 - 2 * k);
        holds = true; grip = 'flat'; tension = 1; shape = solid(r.box);
        arm.hold.set(view.x + side * 0.2, min(r.box.y1 - 0.09, (i - shift + m) * 1.1 + 1.88), zOf(r.box.s0) + flat + 0.09 * sin(k * PI));
        fingers.set(-side * 0.1, 1, 0); palm.set(0, 0, -1);
      } else if ((mode === 'hang' || mode === 'mantle') && r.box) {
        const k = mode === 'mantle' ? min(1, r.modeTime / T.mantleTime) : 0;
        holds = k < 0.85; tension = 1;
        const shuffle = mode === 'hang' ? 0.05 * sin(view.x * 9 + side) : 0;
        shape = solid(r.box);
        arm.hold.set(view.x + side * 0.23 + shuffle, r.box.y1 + (k > 0.3 ? flat : -0.088), zOf(r.box.s0) + (k > 0.3 ? -0.05 : flat + 0.006));
        if (k > 0.3) { fingers.set(-side * 0.3, 0.1, -1); palm.set(0, -1, 0); grip = 'flat'; }
        else { fingers.set(0, 1, -0.05); palm.set(0, 0, -1); grip = 'ledge'; }
      } else if (mode === 'swing' && r.bar) {
        holds = true; grip = 'bar'; tension = 1;
        // Up and forward turn with the body around the bar.
        const c = cos(view.angle), n = sin(view.angle);
        shape = bar(view.x + side * 0.21, r.bar.y, zOf(r.bar.s), 0.028);
        fingers.set(0, c, n); palm.set(0, n, -c);
      } else if (low && view.s < low.s0 + 0.45 && (hand === 0 || hand === side)) {
        // Reach out before the block is there, plant both hands on its edge and push past them.
        holds = true; grip = 'flat'; tension = 1; shape = solid(low);
        const from = root;
        arm.hold.set(view.x + side * 0.2, low.y1 + flat, zOf(low.s0 + (hand ? 0.26 : 0.2 + 0.05 * side))).sub(from).clampLength(0, 0.6).add(from);
        fingers.set(-side * (hand ? 0.7 : 0.3), 0.05, -1); palm.set(0, -1, 0);
      } else if (mode === 'vault' || low) {
        // The hand that pushed trails behind, the free one keeps the balance high and to the front.
        const pushed = hand === 0 || hand === side;
        if (pushed) { this.goal.set(side * 0.33, -0.36, -0.2); fingers.set(side * 0.1, -0.35, -1); palm.set(-side * 0.4, -1, 0.2); }
        else { this.goal.set(side * 0.34, -0.21, -0.43); fingers.set(-side * 0.08, 0.14, -1); palm.set(-side * 0.25, -1, 0); }
        grip = 'spread'; tension = 0.4; rate = 12;
      } else if (mode === 'wall' && r.box && side === r.side) {
        // The wall is nearer than a forearm is long, so no arm could lay its palm flat on it: the tips of the fingers brush along the wall
        // and lift a little at every other step.
        holds = true; grip = 'spread'; tension = 0.6;
        const face = side > 0 ? r.box.x0 : r.box.x1;
        arm.target.set(face - side * (0.007 + 0.035 * max(0, sin(beat))), eye.y - 0.17 + 0.035 * cos(beat), eye.z - 0.53); arm.real.tip('spread', 2, arm.tip); arm.aims = true;
        fingers.set(side * 0.62, 0.3, -0.8); palm.set(side * 0.1, -1, -0.2);
      } else if (r.balancing) {
        // Both arms go out like a tightrope walker's: when one sinks, the other rises.
        const tip = 0.085 * sin(this.clock * 3.1) + 0.05 * sin(this.clock * 5.3 + 1);
        this.goal.set(side * (0.47 - 0.04 * abs(tip)), -0.2 + side * tip, -0.4 - 0.05 * sin(beat + side)); fingers.set(side * 0.8, 0.45, -1); palm.set(-side * 0.35, -1, -0.25); grip = 'spread'; tension = 0.75; rate = 8;
      } else if (mode === 'air' && r.flip < 0) {
        // The swing of the last step carries on: one arm drives up and forward, the other back. Then both float low and wide with the palms
        // down and turn a little against each other, which keeps the body upright. The faster the fall, the more the air lifts them;
        // just before the floor they press down and catch the shock.
        const t = this.airTime, big = r.leaping ? 1 : 0.55, first = side === this.front, drive = exp(-t / (0.16 + 0.12 * big)), falls = min(1, max(0, -r.vy / 10)), near = min(1, max(0, 1 - r.landsIn() / 0.24)), down = near * near * (3 - 2 * near), turn = t * 4.4 + (first ? 0 : PI);
        const float = (1 - drive) * (1 - down);
        this.goal.set(side * (0.29 + 0.05 * big + 0.05 * falls), -0.27 + 0.06 * falls + 0.035 * big * float * sin(turn), -0.43 - 0.05 * big * float * cos(turn));
        this.goal.lerp(first ? this.v.set(side * 0.18, -0.17, -0.5) : this.v.set(side * 0.33, -0.44, -0.08), drive * 0.9).lerp(this.v.set(side * 0.27, -0.36, -0.46), 0.8 * down);
        fingers.set(-side * 0.1, 0.06 + 0.14 * falls + 0.12 * down, -1); palm.set(-side * (0.35 + 0.5 * drive), -1, 0);
        grip = 'spread'; tension = 0.3 + 0.4 * down; rate = 7.5 + 4 * down;
      } else if (r.smashed) {
        // Limp and thrown about: first both arms are flung forward by the blow, then they whirl beside the body.
        const t = r.modeTime, k = min(1, max(0, (t - 0.12) / 0.35)), a = t * 7.5 + (side > 0 ? 0 : 2.3);
        this.goal.set(side * (0.24 + 0.16 * k), -0.12 - 0.08 * k + 0.13 * k * sin(a), -0.5 + 0.07 * k * cos(a)); fingers.set(side * 0.3 * k, 0.5 + 0.5 * sin(a + 1) * k, -1); palm.set(-side * 0.3, -1, -0.5 + 0.5 * k); grip = 'loose'; tension = 0.4; rate = 14;
      } else if (mode === 'dead' && r.cause === 'hit') {
        const t = r.modeTime, b = r.box;
        if (b && t < 0.2) {
          // Both palms catch what they can of the blow.
          holds = true; grip = 'flat'; tension = 1; rate = 24; shape = solid(b);
          arm.hold.set(max(b.x0 + 0.06, min(b.x1 - 0.06, view.x + side * 0.21)), max(b.y0 + 0.1, min(b.y1 - 0.12, eye.y - 0.2 - 0.05 * side)), zOf(b.s0) + flat).sub(root).clampLength(0, 0.6).add(root);
          fingers.set(-side * 0.18, 1, 0); palm.set(0, 0, -1);
        } else {
          // Then they sink before the chest, half open, and shake.
          const k = min(1, (t - 0.2) / 0.5), shiver = 0.006 * sin(this.clock * 47 + side);
          this.goal.set(side * (0.17 + 0.05 * k), -0.2 - 0.12 * k + shiver, -0.4 + 0.03 * k); fingers.set(-side * 0.3, 0.42 - 0.3 * k, -1); palm.set(-side * 0.7, -0.75, -0.3 * (1 - k)); grip = 'loose'; tension = 0.5; rate = 9;
        }
      } else if (mode === 'dead') {
        this.goal.set(side * 0.4, r.cause === 'fall' ? 0.0 : -0.35, -0.4); grip = 'spread'; tension = 1;
      } else follows = true;

      const bow = this.along.set(side * 0.34, -1, 0.3);
      if (mode === 'mantle' && r.modeTime > T.mantleTime * 0.3) bow.set(side, 0.35, 0.8);
      const swings = mode === 'swing' || mode === 'zip' || mode === 'hang';
      const rope = mode === 'swing' && !!r.bar?.rope;
      // The weight of the body pulls the arms long. What bend is left points down, forward and a little out: never to the side like a wing.
      if (swings) bow.set(side * 0.35, -0.8, -0.45);
      if (r.balancing && !holds) bow.set(side * 0.35, -1, 0.3);
      // Stretched out, seen from the head: the elbow lies behind the line from hand to shoulder, so the arm looks as straight as it is.
      const reaches = ((mode === 'air' && r.diving) || mode === 'fly') && !holds;
      if (reaches) bow.set(side * 0.6, -0.8, 0.05);
      if (mode === 'bike') bow.set(side * 0.95, -0.42, 0.32);
      if (mode === 'fly') bow.set(side * 0.5, -0.75, 0.45);
      if (rope) bow.set(side * 0.4, -1, -0.2);
      if (grip === 'wheel') bow.set(side * (0.62 + 0.95 * max(0, -side * this.seat!.wheel)), -1, 0.1);
      if (shield && mode === 'zip') bow.set(side * 0.3, -1, 0.1);
      else if (shield) bow.set(side * 0.35, -1, -0.05);
      if (follows) {
        // Exactly what the arm of the recorded person does, on this body.
        const running = mode === 'run' || mode === 'wall', at = armAt(side, 0);
        this.way(this.straight, at).multiplyScalar(arm.real.upper).add(root);
        this.way(this.goal, at + 3).multiplyScalar(arm.real.fore).add(this.straight);
        bow.copy(this.straight).addScaledVector(root, -0.5).addScaledVector(this.goal, -0.5).applyQuaternion(inverse).addScaledVector(this.v.set(side * 0.3, -1, 0.3), 0.02);
        this.way(fingers, at + 6).applyQuaternion(inverse); palm.set(-side, -0.55, running ? 0.15 : -0.1);
        this.goal.sub(eye).applyQuaternion(inverse);
        if (mode === 'run') {
          // Runners see their own hands: each swings up to the chin in front, a little toward the middle.
          const k = min(1, max(0, (0.24 - this.goal.z) / 0.58)), up = k * k * (3 - 2 * k) * min(1, 0.45 + 0.8 * effort);
          this.goal.y += (-0.1 - this.goal.y) * 0.92 * up; this.goal.x += (side * 0.125 - this.goal.x) * 0.8 * up; this.goal.z += (-0.43 - this.goal.z) * 0.72 * up;
          // The open hand goes on where the forearm ends.
          this.straight.sub(eye).applyQuaternion(inverse); fingers.normalize().lerp(this.straight.sub(this.goal).negate().normalize(), 0.75); fingers.y += 0.25 * up;
        } else if (mode === 'air' && r.flip < 0 && turned === 0) {
          // In the air the arms keep the balance, where the eyes can see them.
          const k = min(1, max(0, (-this.goal.z - 0.05) / 0.25)) * 0.7;
          this.goal.y += (-0.17 - this.goal.y) * k; this.goal.z += (-0.42 - this.goal.z) * k; fingers.y += 0.3 * k;
          bow.normalize().lerp(this.v.set(side * 0.15, -1, 0.15), 1.4 * k);
        }
        if (mode === 'roll') {
          // While the back is on the floor the body is a ball: hands near the knees, elbows at the ribs, nothing in front of the face.
          const k = 0.96 * min(1, max(0, (turned - 0.005) / 0.04)), up = min(1, max(0, (turned - 0.6) / 0.35)), rise = up * up * (3 - 2 * up);
          this.goal.lerp(this.v.set(side * (0.29 - 0.03 * rise), -0.46 + 0.14 * rise, -0.42 - 0.03 * rise), k); bow.normalize().lerp(this.v.set(side * 0.3, -1, 0.35), k);
          fingers.normalize().lerp(this.v.set(-side * 0.12, -0.45 + 0.5 * rise, -1).normalize(), k);
          // Coming up, the eyes look ahead before the body does. The hands stay below that look, ready for the first step.
          if (rise > 0) this.goal.lerp(this.v.set(side * 0.27, -0.4, -0.38).applyQuaternion(head.look).applyQuaternion(inverse), rise * min(1, (1.6 - rise))); palm.normalize().lerp(this.v.set(-side * 0.4, -1, 0).normalize(), k);
        }
        if (arm.flows !== (mode === 'run')) arm.follows = false;
        if (mode === 'run') {
          if (!arm.flows) { arm.flow.copy(this.goal); arm.flowSpeed.set(0, 0, 0); arm.flows = true; }
          pull(arm.flow, arm.flowSpeed, this.goal, FLOW, dt); this.goal.copy(arm.flow);
        }
        grip = running ? (mode === 'run' && effort > 0.45 ? 'sprint' : 'run') : r.leaping || turned > 0.6 ? 'spread' : 'loose'; tension = running ? 0.35 : 0.7; rate = running ? 26 : 16;
      }

      if (shape?.kind === 'rod' && abs(shape.along.x) > 0.9) {
        // Hands turn round the bar with the arm that hangs from them: the back of the hand goes on where the forearm ends, a little pushed back, where a grip is strongest.
        fingers.copy(shape.at).sub(root).setX(0).normalize(); palm.addScaledVector(fingers, -palm.dot(fingers)).normalize(); fingers.addScaledVector(palm, -0.2);
        // The knuckles of a hand do not stand in a straight line; it leans to the thumb until they all lie on the bar.
        fingers.x -= side * 0.18;
      }
      if (!follows || mode !== 'run') arm.flows = false;
      this.facing(this.q, fingers, palm);
      if (holds && grip !== 'wheel') {
        // The hold says where the hand is; how it is turned there, wrist, forearm and elbow settle among themselves.
        const kind: readonly Freedom[] = arm.aims ? FREEDOM.point : long(shape) ? FREEDOM.rod : grip === 'flat' ? FREEDOM.flat : FREEDOM.edge, fresh = !arm.holding || arm.wished.angleTo(this.q) > 0.6;
        if (long(shape)) kind[0].axis.copy(shape.along).applyQuaternion(this.back.copy(this.q).invert());
        const seat = this.pole2.copy(bow).normalize().applyQuaternion(body), low = this.along2.set(0, 0, 0);
        arm.wished.copy(this.q);
        arm.arrange.fit(this.q, kind, side, this.shoulder, (hand, wrist) => {
          if (arm.aims) wrist.copy(arm.target).sub(this.v.copy(arm.tip).applyQuaternion(hand)); else if (long(shape)) wristAt(wrist, shape.at, shape.r, hand); else wrist.copy(arm.hold);
          this.pole3.copy(seat).applyAxisAngle(low.copy(wrist).sub(this.shoulder).normalize(), arm.swing);
          return joint(this.mid, this.shoulder, wrist, this.pole3, arm.real.upper, arm.real.fore);
        }, long(shape) ? 0 : 1, fresh, dt);
      }
      if (holds) {
        if (arm.aims) arm.hold.copy(arm.target).sub(this.v.copy(arm.tip).applyQuaternion(this.q));
        if (shape && 'at' in shape) wristAt(arm.hold, shape.at, shape.r, this.q);
        // A new place to hold: the hand travels there from where it was.
        if (arm.holding && moved) {
          this.v.copy(arm.held).add(eye).sub(this.eyeWas).sub(arm.hold);
          if (this.v.length() > 0.05 && this.v.length() < 0.8) arm.slip.add(this.v);
          if (arm.heldTurn.angleTo(this.q) > 0.3) arm.slipTurn.multiply(this.back.copy(arm.heldTurn)).multiply(this.tilt.copy(this.q).invert());
        }
        arm.held.copy(arm.hold); arm.heldTurn.copy(this.q);
        const settles = exp(-(long(shape) ? 24 : 15) * dt); arm.slip.multiplyScalar(settles); arm.slipTurn.slerp(this.back.identity(), 1 - settles);
        arm.hold.add(arm.slip); arm.hold.y += 0.5 * arm.slip.length() * exp(-3 * arm.slip.length());
        arm.holdTurn.copy(arm.slipTurn).multiply(this.q); arm.speed.set(0, 0, 0);
      } else { arm.slip.set(0, 0, 0); arm.slipTurn.identity(); }
      arm.holding = holds;
      if (!holds) {
        if (arm.grip > 0) {
          // Letting go starts from where the hand really was.
          arm.free.copy(arm.rel).clampLength(0.2, 0.75); arm.turn.copy(arm.relTurn); arm.aim.copy(arm.turn);
          arm.grip = arm.gripSpeed = 0; arm.follows = false; arm.speed.set(0, 0, 0);
        }
        // Nobody holds a hand perfectly still.
        this.goal.x += 0.006 * sin(this.clock * 2.3 + side); this.goal.y += 0.007 * sin(this.clock * 1.7 + side * 2);
        if (follows) {
          if (!arm.follows) { arm.off.copy(arm.free).sub(this.goal); arm.speed.set(0, 0, 0); }
          pull(arm.off, arm.speed, this.v.set(0, 0, 0), 11, dt);
          arm.free.copy(this.goal).add(arm.off);
        } else pull(arm.free, arm.speed, this.goal, rate * 1.7, dt);
        arm.aim.slerp(this.q, 1 - exp(-rate * 1.9 * dt));
        arm.turn.slerp(arm.aim, 1 - exp(-rate * 1.6 * dt));
        // Never right in front of the eyes, where an arm would fill the whole picture.
        if (arm.free.length() < 0.3) arm.free.setLength(0.3);
        // The higher it comes before the face, the further off it stays: so near, a hand would look like a giant's.
        const high = min(1, max(0, (arm.free.y + 0.46) / 0.24)), off = 0.3 + 0.13 * high * high * (3 - 2 * high), flatOff = Math.hypot(arm.free.y, arm.free.z);
        if (!shield && arm.free.z < 0.12 && flatOff < off) { const fade = min(1, max(0, (0.12 - arm.free.z) / 0.16)), more = (off - flatOff) * fade; arm.free.z -= more * 0.85; arm.free.y -= more * 0.5; }
      }
      arm.follows = follows;
      // An elbow swings round, it never flips over.
      this.back.setFromUnitVectors(arm.elbow.normalize(), bow.normalize());
      const swingBy = 2 * Math.acos(min(1, abs(this.back.w)));
      arm.elbow.applyQuaternion(this.tilt.identity().slerp(this.back, min(1 - exp(-(follows ? 30 : 13) * dt), (14 * dt) / max(swingBy, 1e-4))));
      if (holds) {
        // A hand needs its time to get there: it speeds up, and slows down before it touches.
        const k = side === this.lead ? 36 : 29, d = arm.grip - 1, t = (arm.gripSpeed + k * d) * dt, e = exp(-k * dt);
        arm.gripSpeed = (arm.gripSpeed - k * t) * e; arm.grip = 1 + (d + t) * e;
        if (arm.grip > 0.985) arm.grip = 1;
      }

      // Wrist: free in front of the body, or fixed on what it holds.
      const wrist = arm.wrist.copy(arm.free).add(this.carry).applyQuaternion(body).add(eye);
      arm.now.copy(body).multiply(arm.turn);
      if (holds) { wrist.lerp(arm.hold, arm.grip); arm.now.slerp(arm.holdTurn, arm.grip); }
      // Of every three degrees an arm goes up, the shoulder blade turns one: the shoulder itself rises and comes in.
      this.v.copy(wrist).sub(this.shoulder).normalize();
      const lifts = min(1, max(0, (this.v.dot(this.straight.set(0, 1, 0).applyQuaternion(this.trunk.chest)) + 0.35) / 1.2));
      arm.lift += (lifts * lifts * (3 - 2 * lifts) * (deep ? 0.25 : 1) - arm.lift) * (1 - exp(-16 * dt));
      this.shoulder.addScaledVector(this.straight, 0.04 * arm.lift).addScaledVector(this.v.set(-side, 0, 0).applyQuaternion(this.trunk.chest), 0.022 * arm.lift);
      // It also slides toward what the arm reaches for.
      this.straight.copy(wrist).sub(this.shoulder);
      const far = this.straight.length(), full = arm.real.upper + arm.real.fore;
      this.shoulder.addScaledVector(this.straight, max(min(swings ? 0.045 : 0.06, 0.75 * max(0, far - full * 0.8)), long(shape) ? min(0.1, arm.grip * max(0, far - full + 0.008)) : 0) / max(far, 0.01)); // and further only when the hand would otherwise not reach the bar or rope
      if (!holds) { this.straight.copy(wrist).sub(this.shoulder).clampLength(0, full * (reaches ? 0.985 : 0.95)); wrist.copy(this.shoulder).add(this.straight); }
      this.pole.copy(arm.elbow).applyQuaternion(body).normalize();
      // Only the elbow is free between shoulder and hand. It goes where the wrist is bent least and the forearm twisted least.
      const pushed = shape && !long(shape) ? arm.grip : 0;
      // A free hand goes on where its forearm ends; it tenses only when it is about to take hold of something.
      const touches = min(1, max(0, (arm.grip - 0.5) / 0.4)); arm.ease += ((holds ? 1 - touches * touches * (3 - 2 * touches) : 1) - arm.ease) * (1 - exp(-(holds ? 40 : 12) * dt));
      if (arm.ease > 0.01) { joint(this.mid, this.shoulder, wrist, this.pole, arm.real.upper, arm.real.fore); settle(arm.now, this.shoulder, this.mid, wrist, side, pushed, 1, arm.ease); }
      this.handWay.set(0, 0, -1).applyQuaternion(arm.now);
      const want = swivel(this.shoulder, wrist, arm.now, this.pole, side, this.trunk.chest, arm.real.upper, arm.real.fore, arm.swing, follows ? (mode === 'run' ? 0.25 : 0.7) : rope || reaches ? 0.3 : 1, pushed, eye, this.straight.set(0, 0, -1).applyQuaternion(body)) - arm.swing;
      arm.swing += min(9 * dt, max(-9 * dt, want * (1 - exp(-13 * dt))));
      this.pole.applyAxisAngle(this.along.copy(wrist).sub(this.shoulder).normalize(), arm.swing);
      joint(this.mid, this.shoulder, wrist, this.pole, arm.real.upper, arm.real.fore);
      if (arm === order[1] && !holds) {
        // Two arms can touch but never share a place: this one goes round the other.
        wrist.add(arm.nudge.multiplyScalar(exp(-9 * dt)));
        for (let i = 0; i < 4; i++) {
          joint(this.mid, this.shoulder, wrist, this.pole, arm.real.upper, arm.real.fore);
          arm.limbs.elbow.copy(this.mid); arm.limbs.wrist.copy(wrist); arm.limbs.tip.copy(wrist).addScaledVector(this.handWay, 0.15);
          if (apart(this.v, order[0].limbs, arm.limbs, arm.beside) < 0.001) break;
          wrist.add(this.v); arm.nudge.add(this.v);
        }
        arm.nudge.clampLength(0, 0.3);
      } else arm.nudge.multiplyScalar(exp(-9 * dt));
      // What the elbow could not solve: the hand itself stays within what a wrist and a forearm can do.
      settle(arm.now, this.shoulder, this.mid, wrist, side, pushed, holds ? 1 : 0.95, arm.ease);
      if (arm.aims && arm.grip > 0.6) { wrist.lerp(this.v.copy(arm.tip).applyQuaternion(arm.now).negate().add(arm.target).add(arm.slip), (arm.grip - 0.6) / 0.4); joint(this.mid, this.shoulder, wrist, this.pole, arm.real.upper, arm.real.fore); }
      if (long(shape) && arm.grip > 0.75) {
        const lies = (arm.grip - 0.75) / 0.25;
        // The palm lies along what it holds, whatever the wrist would like better.
        this.straight.copy(shape.along).applyQuaternion(this.back.copy(arm.now).invert()); this.v.copy(this.straight).setY(0).normalize();
        arm.now.multiply(this.tilt.identity().slerp(this.back.setFromUnitVectors(this.v, this.straight), lies));
        // The wrist may have kept the hand from turning all the way. What it holds still lies in its hollow, not inside it.
        wrist.lerp(wristAt(this.v, shape.at, shape.r, arm.now).add(arm.slip), lies);
        joint(this.mid, this.shoulder, wrist, this.pole, arm.real.upper, arm.real.fore);
      }
      // The upper arm has weight: its elbow travels, it never jumps. A free hand waits for it.
      const was = this.boneWas.copy(arm.bone).applyQuaternion(this.trunk.chest);
      const trail = (quick: number) => {
        this.straight.copy(this.mid).sub(this.shoulder).normalize();
        if (was.lengthSq() < 0.5) return;
        const turn = was.angleTo(this.straight);
        if (turn <= quick || turn >= 3.1 || arm.grip >= 1) return;
        this.back.setFromUnitVectors(was, this.straight); this.straight.copy(was).applyQuaternion(this.tilt.identity().slerp(this.back, quick / turn));
        this.mid.copy(this.shoulder).addScaledVector(this.straight, arm.real.upper);
        wrist.sub(this.mid).setLength(arm.real.fore); if (wrist.angleTo(this.straight) > ELBOW) { const folds = this.v.crossVectors(this.straight, wrist).normalize(); if (folds.lengthSq() > 0.5) wrist.copy(this.straight).multiplyScalar(arm.real.fore).applyAxisAngle(folds, ELBOW); }
        wrist.add(this.mid);
        settle(arm.now, this.shoulder, this.mid, wrist, side, pushed, 1, arm.ease);
        bend.copy(this.mid).sub(this.shoulder).addScaledVector(this.v.copy(wrist).sub(this.shoulder).normalize(), -this.straight.dot(this.v) * arm.real.upper).normalize();
      };
      trail((23 + 9 * arm.grip ** 4) * dt);
      if (mode !== 'mantle' || r.modeTime < 0.3 * T.mantleTime) {
        // On the way from one place to the next an elbow may trail behind, but it never stands out to the side like a wing: it swings down until it lies under the arm.
        // Only in a roll the arm makes a round hoop.
        const hoop = mode === 'roll' ? 0.4 * min(1, turned / 0.14) * min(1, max(0, (0.85 - turned) / 0.2)) : 0;
        // It swings in from where it was a moment ago, quickly but without a jump.
        const right = this.along.set(side, 0, 0).applyQuaternion(body), last = this.shoulder.dot(right) + was.dot(right) * arm.real.upper - 5 * dt;
        const rim = max(max(this.shoulder.dot(right), wrist.dot(right)) + 0.075 + hoop, last);
        if (this.mid.dot(right) > rim) {
          const line = this.v.copy(wrist).sub(this.shoulder), x = this.mid.clone().sub(this.shoulder).dot(line) / max(line.lengthSq(), 1e-6), foot = line.multiplyScalar(x).add(this.shoulder);
          const now = this.mid.clone().sub(foot), h = now.length(), under = now.clone().normalize().addScaledVector(right, -2).addScaledVector(this.straight.set(0, -1, 0).applyQuaternion(body), 1);
          const axis = wrist.clone().sub(this.shoulder).normalize(); under.addScaledVector(axis, -under.dot(axis)).normalize(); now.divideScalar(max(h, 1e-6));
          let a = 0, b = 1; const at = new Vector3();
          for (let i = 0; i < 9; i++) { const k = (a + b) / 2; at.copy(now).lerp(under, k).normalize().multiplyScalar(h).add(foot); if (at.dot(right) > rim) a = k; else b = k; }
          this.mid.copy(now).lerp(under, b).normalize().multiplyScalar(h).add(foot);
          bend.copy(this.mid).sub(foot).normalize();
          if (!holds) settle(arm.now, this.shoulder, this.mid, wrist, side, pushed, 0.95, arm.ease);
          if (arm.grip < 0.98) trail(28 * dt);
        }
        this.straight.copy(this.mid).sub(this.shoulder).normalize();
      }
      arm.bone.copy(this.straight).applyQuaternion(this.back.copy(this.trunk.chest).invert());
      arm.limbs.elbow.copy(this.mid); arm.limbs.wrist.copy(wrist); arm.limbs.tip.set(0, 0, -0.15).applyQuaternion(arm.now).add(wrist);
      arm.root.copy(this.shoulder); arm.bend.copy(this.mid).sub(eye);
      arm.rel.copy(wrist).sub(eye).applyQuaternion(inverse); arm.relTurn.copy(inverse).multiply(arm.now);
      // The fingers stay open until the palm is there; only then they close. A palm that comes down flat is laid open on its way already.
      const there = arm.grip > 0.8 && arm.slip.length() < 0.035;
      this.v.copy(bend);
      arm.touching = arm.grip > 0.98 && arm.slip.length() < 0.01 ? shape : null;
      arm.real.place(this.shoulder, this.mid, wrist, arm.now, this.v, holds && !there && grip !== 'flat' && !arm.aims ? grip === 'bar' ? 'claw' : 'reach' : grip, tension, dt, there ? shape : null);
      this.suit.arm(side, this.trunk.chest, this.shoulder, this.mid, wrist, this.v, arm.now); this.wings.arm(side, eye, this.shoulder, this.mid, wrist, body, arm.now);
    }

    this.eyeWas.copy(eye);
    const { hips, seat } = this.trunk, floorY = view.y + 0.088, standing = mode === 'run' || mode === 'roll' || mode === 'slide';
    for (const leg of this.legs) {
      const { side } = leg, toes = this.world.set(0, -0.35, -1), knee = this.along.set(side * 0.1, 0.2, -1);
      let follows = false;
      const root = this.shoulder.copy(HIP).sub(SEAT).setX(HIP.x * side).applyQuaternion(hips).add(seat);
      // One leg out in front, the other folded under it.
      if (mode === 'car' && this.seat) { this.goal.copy(side < 0 ? this.seat.spots.left : this.seat.spots.right).sub(eye).applyQuaternion(inverse); const up = min(1, max(0, (view.y + 1.45 - eye.y) / 0.5)); knee.set(side * 0.22, 0.2 + 0.7 * up, -1); toes.set(side * 0.1, -0.35 + 0.95 * up, -1); }
      else if (this.saddle?.active) { this.goal.copy(side < 0 ? this.saddle.spots.left : this.saddle.spots.right).sub(eye).applyQuaternion(inverse); knee.set(side * 0.3, 0.45, -1); toes.set(side * 0.14, -0.28, -1); if (mode === 'dead') { knee.set(side * 0.14, 0.12, -1); toes.set(0, -0.75, -0.65); } }
      else if (mode === 'slide') { this.floor(side, side > 0 ? 0.98 : 0.5, side > 0 ? 0.13 : 0.1, view, eye, body); if (side < 0) knee.set(-0.9, 0.35, -0.8); toes.set(side * 0.15, side > 0 ? 0.9 : -0.1, -0.7); }
      else if (mode === 'vault' || low) { if (mode !== 'vault') this.goal.set(side * 0.12, -0.75, -0.25); else if (hand) this.goal.set(-hand * (0.34 + 0.09 * side * hand), -0.56, side === hand ? -0.3 : -0.48); else this.goal.set(side * 0.1, -0.52, -0.22); }
      else if (mode === 'roll' && (turned < 0.1 || turned > 0.8)) {
        // Feet push off, and come down again one after the other.
        const near = side === over;
        this.floor(side, turned < 0.1 ? (near ? 0.05 : -0.2) : near ? 0.12 : 0.34, 0.09, view, eye, body);
        if (turned < 0.2) knee.set(side * 1.1, 0.2, -0.6);
      }
      else if (mode === 'air' && r.flip < 0 && !r.diving && ground < 0.3) { this.goal.set(side * 0.18, -1.0, 0.02); knee.set(side * 0.6, 0.2, -0.8); }
      else if (mode === 'fly') { this.goal.set(side * (0.13 + 0.14 * min(1, r.flight?.full ?? 0)), -0.62, 1.15); toes.set(0, -0.4, 1); knee.set(side * 0.2, -1, 0.2); }
      else if (r.diving && mode === 'air') { this.goal.set(side * 0.1, -1.45, 0.42 + 0.06 * side); toes.set(0, -1, 0.3); }
      else if (mode === 'zip') { this.goal.set(side * 0.1, -1.18 - 0.05 * side, -0.42 + 0.12 * side + 0.05 * sin(this.clock * 3)); knee.set(side * 0.15, 0.4, -1); toes.set(0, -0.8, -0.7); }
      else if (mode === 'swing') { const n = sin(view.angle); this.goal.set(side * 0.08, -1.4 + 0.3 * max(0, n), -0.08 - 0.62 * max(0, n) + 0.4 * max(0, -n) - 0.05 * side); toes.set(0, -1, -0.5); }
      else if (mode === 'climb') this.goal.set(side * 0.13, -1.15 - 0.2 * sin(r.modeTime * 13) * side, -0.24);
      // The legs swing in under the ledge and hang out; then one knee comes up over it.
      else if (mode === 'hang') { this.goal.set(side * 0.12, -1.3 + 0.05 * side, -0.05 - 0.42 * sin(r.modeTime * 5.2) * exp(-2.4 * r.modeTime) - 0.05 * side); toes.set(0, -0.8, -0.6); }
      else if (mode === 'mantle') { const k = r.modeTime / T.mantleTime; this.goal.set(side * 0.16, side > 0 && k > 0.4 ? -0.62 : -1.15, side > 0 && k > 0.4 ? -0.4 : 0.05); }
      else if (mode === 'dead') this.goal.set(side * 0.14, -1.1, -0.1 - 0.12 * side);
      else {
        follows = true;
        const at = legAt(side, 0);
        this.way(this.straight, at).multiplyScalar(leg.real.thigh).add(root);
        this.way(this.goal, at + 3).multiplyScalar(leg.real.shin).add(this.straight);
        // Under the ball of the foot, which the recordings measure, the shoe itself lies flatter.
        this.way(toes, at + 6).addScaledVector(this.v.set(0, 1, 0).applyQuaternion(this.trunkQ), 0.3).applyQuaternion(inverse);
        knee.copy(this.straight).addScaledVector(root, -0.5).addScaledVector(this.goal, -0.5).applyQuaternion(inverse).addScaledVector(this.v.set(0, 0.1, -1), 0.03);
        this.goal.sub(eye).applyQuaternion(inverse);
      }
      if (follows) {
        if (!leg.follows) { leg.off.copy(leg.at).sub(this.goal); leg.speed.set(0, 0, 0); }
        pull(leg.off, leg.speed, this.v.set(0, 0, 0), 12, dt);
        leg.at.copy(this.goal).add(leg.off);
      } else pull(leg.at, leg.speed, this.goal, 17, dt);
      leg.follows = follows;
      leg.knee.lerp(knee.normalize(), 1 - exp(-(follows ? 40 : 14) * dt));
      leg.toes.lerp(toes.normalize(), 1 - exp(-(follows ? 40 : 16) * dt));
      const foot = this.foot.copy(leg.at).applyQuaternion(body).add(eye), front = this.fz.copy(leg.toes).normalize().applyQuaternion(body);
      if (standing) {
        // The floor is hard: a sole lies flat on it and never sinks in.
        const sole = floorY + this.steep * (eye.z - foot.z);
        foot.y = max(foot.y, sole + max(0, -front.y - 0.05) * 0.1);
        const least = (sole - foot.y) / 0.2 - 0.05 + this.steep;
        if (front.y < least) { front.y = least; front.normalize(); }
      }
      this.pole.copy(leg.knee).applyQuaternion(body);
      joint(this.mid, root, foot, this.pole, leg.real.thigh, leg.real.shin);
      this.v.copy(bend);
      this.fz.negate();
      this.fx.set(1, 0, 0).applyQuaternion(hips); this.fx.addScaledVector(this.fz, -this.fx.dot(this.fz)).normalize();
      this.fy.crossVectors(this.fz, this.fx);
      this.turn.setFromRotationMatrix(this.m.makeBasis(this.fx, this.fy, this.fz));
      leg.real.place(foot, this.turn);
      this.suit.leg(side, hips, root, this.mid, foot, this.v, this.turn);
    }
    // In the car only the open door lets the wind in: it shakes the sleeves until the door is shut.
    rush.value = mode === 'car' && r.drive ? 0.05 + r.drive.door * (0.22 + 0.45 * (shared.gust.value as number)) : mode === 'bike' && r.moto ? min(2.2, 0.3 + 1.5 * (r.moto.speed / 26) ** 2) : mode === 'fly' && r.flight ? min(3.2, 1 + 1.6 * (r.flight.speed / 38) ** 2) : min(1.4, Math.hypot(r.vs, r.vy) / 11);
    // A step throws the body up by about half a metre a second.
    sway((mode === 'fly' ? 0.5 * sin(this.clock * 31) + 0.35 * sin(this.clock * 53) : r.vy) + (mode === 'run' ? 0.55 * cos(beat * 2) * effort : 0), 0, dt);
    this.shadow.position.copy(eye);
    this.shadow.quaternion.copy(body);
  }
}
