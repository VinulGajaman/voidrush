import { Bone, BufferAttribute, Color, Matrix4, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Vector3, Vector4, type BufferGeometry, type Material, type Object3D, type Scene } from 'three/webgpu';
import { meshesOf, type Art } from './assets';
import { FINGER } from './anatomy';
import { THICK, clear, close, type Finger, type Shape } from './grasp';
import { lampHere } from './lamps';
import { Hand, type Bend, type Pose } from './pose';
import { layer } from './layers';
import { SkinSurface, Surface, T3, noise, shared, type N, raised } from './surface';
import { sky as mood } from './weather';
const { Fn, Loop, normalGeometry, uniformArray, varying, abs, float, uniform, normalMap, floor, fract, fwidth, mix, normalLocal, positionGeometry, positionLocal, smoothstep, step, vec2, normalView, positionViewDirection, saturate, texture, uv, vec3 } = T3;

export type Grip = 'run' | 'sprint' | 'loose' | 'spread' | 'bar' | 'wheel' | 'hook' | 'claw' | 'lip' | 'press' | 'ledge' | 'flat' | 'fist' | 'reach';

const POSES: Record<Grip, Pose> = {
  // A runner's hand is half open and easy, the fingers side by side, the thumb beside the first one.
  run: { fold: [[26, 40], [33, 46], [38, 48], [40, 45]], air: [0.6, 0.6, 1], thumb: [4, 10, 12, 18], on: [1, 1, 0.3, 1, -0.2, 2] },
  // Flat out, hands close into loose fists: the thumb lies on the first finger.
  sprint: { fold: [[50, 80], [57, 85], [61, 86], [63, 82]], air: [0, 0, 0], thumb: [6, 24, 34, 30], on: [1, 1, 0.1, 1, 0.3, -0.5] },
  loose: { fold: [[24, 34], [31, 41], [37, 43], [41, 41]], air: [1.5, 1.5, 3], thumb: [2, 8, 12, 14] },
  spread: { fold: [[8, 16], [11, 20], [13, 22], [13, 23]], air: [9, 9, 13], thumb: [-2, 0, -2, -12] },
  reach: { fold: [[12, 24], [14, 27], [16, 29], [18, 28]], air: [4, 4, 7], thumb: [-4, 4, 4, 22] },
  // Reaching for a bar: the thumb already stands opposite the fingers, so that the bar comes in between.
  claw: { fold: [[12, 24], [14, 27], [16, 29], [18, 28]], air: [4, 4, 7], thumb: [-14, 0, 2, 50] },
  bar: { fold: [[55, 66], [58, 70], [60, 70], [62, 66]], air: [0.4, 0.4, 0.8], thumb: [4, 24, 34, 46] },
  // The rim runs slantwise through the hand; the thumb lies along it on the driver's side.
  wheel: { fold: [[48, 58], [54, 64], [58, 66], [60, 62]], air: [1, 0.8, 1], thumb: [0, 14, 14, 12] },
  // Fingers under an edge to lift it, over an edge to pull it, and the index alone on a button.
  hook: { fold: [[38, 62], [40, 66], [42, 66], [46, 62]], air: [1, 0.8, 1.2], thumb: [-2, 6, 10, 10] },
  lip: { fold: [[40, 40], [42, 44], [44, 44], [46, 42]], air: [2, 1.5, 2.5], thumb: [0, 14, 20, 10] },
  press: { fold: [[30, 22], [52, 66], [60, 74], [64, 74]], air: [2, 0.4, 0.4], thumb: [4, 18, 26, 18] },
  ledge: { fold: [[48, 50], [46, 54], [48, 54], [52, 50]], air: [2, 2, 3], thumb: [0, 4, 6, -26] },
  flat: { fold: [[0, 9], [0, 10], [0, 11], [1, 13]], air: [7, 7, 12], thumb: [0, 0, -6, -32] },
  fist: { fold: [[86, 103], [90, 104], [93, 103], [91, 99]], air: [-0.7, -0.7, -0.7], thumb: [10, 38, 70, 48], on: [2, 1, 0.3, 0.3, 1, -0.6] },
};
/** What closes round what it holds: how far the thumb swings under the palm, and how much the two outer bones of the palm fold in. */
/** Measured on films of a real hand: it opens with all fingers at once, but closes from the little finger to the index, and the thumb lays itself over them last. Seconds, in a calm fist. */
const LATER = [0.4, 0.27, 0.16, 0.06, 0];
const CLOSED: Partial<Record<Grip, { round: number; cup: number }>> = { bar: { round: 50, cup: 0.4 }, wheel: { round: 14, cup: 0.6 }, hook: { round: -10, cup: 0.25 }, lip: { round: 24, cup: 0.3 }, ledge: { round: -28, cup: 0.1 }, flat: { round: -32, cup: 0 } };
const DEG = Math.PI / 180;
const REST = { wheel: [-4, 1, 2], flat: [-13, 4, 5] };
const UP = new Vector3(0, 1, 0);

/** Skinned meshes whose joints rest without any turn (or with the one given by `turned`), so that a joint's turn is simply where it points. */
export class Limb {
  readonly rest = new Map<string, Vector3>();
  readonly bones = new Map<string, Bone>();
  readonly meshes: SkinnedMesh[] = [];
  constructor(scene: Scene, source: Object3D, left: boolean, material: (m: MeshStandardMaterial) => Material, turned?: (name: string) => Quaternion | undefined) {
    const from = meshesOf(source) as SkinnedMesh[], names = from[0].skeleton.bones.map((b) => b.name), m = new Matrix4();
    const bones = names.map((name, i) => {
      const at = new Vector3().setFromMatrixPosition(m.copy(from[0].skeleton.boneInverses[i]).invert()), bone = new Bone();
      if (left) at.x = -at.x;
      bone.name = name;
      bone.matrixAutoUpdate = false;
      bone.matrixWorldAutoUpdate = false;
      this.rest.set(name, at);
      this.bones.set(name, bone);
      return bone;
    });
    const skeleton = new Skeleton(bones, names.map((n) => {
      const turn = turned?.(n), rest = turn ? new Matrix4().makeRotationFromQuaternion(turn) : new Matrix4();
      return rest.setPosition(this.rest.get(n)!).invert();
    }));
    for (const o of from) {
      const mesh = new SkinnedMesh(left ? mirrored(o.geometry) : o.geometry, material(o.material as MeshStandardMaterial));
      mesh.bind(skeleton, new Matrix4());
      mesh.name = o.name;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      layer(mesh, 'body');
      this.meshes.push(mesh);
      scene.add(mesh);
    }
  }
  set(name: string, at: Vector3, turn: Quaternion) { this.bones.get(name)!.matrixWorld.makeRotationFromQuaternion(turn).setPosition(at); }
}

function mirrored(g: BufferGeometry) {
  const out = g.clone();
  for (const name of ['position', 'normal']) { const a = out.attributes[name] as BufferAttribute; for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i)); }
  if (out.attributes.tangent) out.deleteAttribute('tangent');
  const index = out.index!;
  for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, a); }
  return out;
}

/** Which way the back of each finger looks on the model, thumb first: see NAIL in blender/hand.py. */
const BACK = [[-0.88, 0.42, -0.1], [-0.12, 1, 0], [0, 1, 0], [0.12, 1, 0], [0.2, 1, 0]];

export class RealArm {
  private limb: Limb;
  private sign: number;
  /** Bends and direction of every finger now, in radians, counted from the rest of the model. */
  private now: Bend[]; private rest: Bend[] = [];
  private hand: Hand; private goals = new Map<Grip, Bend[]>();
  private speed: Bend[] = [0, 1, 2, 3, 4].map(() => [0, 0, 0, 0]);
  /** 1 while the thumb presses a button on the wheel. */
  tap = 0;
  private clock = Math.random() * 10; private cup = 0.2; private wristWas = new Vector3(NaN); private pace = new Vector3(); private pull = new Vector3(); private tendons = uniform(0.2); private folded = uniform(0.3);
  private spread: Vector3[] = []; private lay = new Vector3();
  private fingers: Finger[] = []; private bends = [0, 0, 0]; private root = new Vector3(); private open = [0, 0, 0];
  readonly upper: number; readonly fore: number;
  /** Which pose the hand goes to, since when, which fingers shut for it and where they were. */
  private kind = ''; private since = 9; private shuts = [false, false, false, false, false]; private stays = Array.from({ length: 5 }, () => [0, 0, 0, 0]);
  private q = new Quaternion(); private r = new Quaternion(); private p = new Vector3(); private a = new Vector3(); private was = new Quaternion(); private outer = [new Quaternion(), new Quaternion()]; private fold: Vector3;

  constructor(scene: Scene, art: Art, readonly side: -1 | 1) {
    const left = side < 0;
    this.sign = left ? -1 : 1;
    const joints = Array.from({ length: 14 }, () => new Vector4(0, 1, 0, 1));
    this.limb = new Limb(scene, art.arms, left, (m) => skin(m, this.tendons, left ? -1 : 1, this.folded, joints));
    const at = (n: string) => this.limb.rest.get(n)!, unit = (from: string, to: string) => at(to).clone().sub(at(from)).normalize();
    this.fore = at('fore').length();
    this.upper = at('upper').distanceTo(at('fore'));
    // An axis is the mirror image of a turn, not of an arrow: on the left hand its other two parts change their sign.
    this.fold = new Vector3(-1, 0, -0.25 * this.sign).normalize();
    for (let f = 0; f < 5; f++) {
      const name = (j: number) => (j < 3 ? `f${f}${j}` : `f${f}t`), way = [0, 1, 2].map((j) => unit(name(j), name(j + 1))), back = new Vector3(BACK[f][0] * this.sign, BACK[f][1], BACK[f][2]);
      const curls = way.map((d) => new Vector3().crossVectors(back.clone().addScaledVector(d, -back.dot(d)), d).normalize());
      // The middle of the wrinkled skin over every joint, and how far it reaches.
      for (let j = f ? 0 : 1; j < 3; j++) { const p = at(name(j)); joints[f ? f * 3 - 1 + j : j - 1].set(p.x, p.y, p.z, [0.0105, f ? 0.0085 : 0.0095, 0.0066][j]); }
      this.fingers.push({ base: at(`f${f}0`), parts: [0, 1, 2].map((j) => at(name(j + 1)).clone().sub(at(name(j)))), curls, thick: THICK[f] });
      this.spread.push(f ? new Vector3(0, -this.sign, 0) : new Vector3(-0.25, 0.1 * this.sign, this.sign).normalize());
      this.rest.push(f ? [Math.asin(-way[0].y), way[0].angleTo(way[1]), way[1].angleTo(way[2]), Math.atan2(way[0].x * this.sign, -way[0].z)] : [0, 0, 0, 0]);
    }
    // From where the thumb rests to where it lies in one plane with the palm.
    this.lay.crossVectors(new Vector3(0.755 * this.sign, 0.05, 0.655), new Vector3(0.39 * this.sign, 0.36, 0.85)).normalize();
    this.hand = new Hand({ fingers: this.fingers, spread: this.spread, lay: this.lay, fold: this.fold, p3: at('p3'), p4: at('p4'), rest: this.rest, back: BACK, sign: this.sign });
    for (const g of Object.keys(POSES) as Grip[]) this.goals.set(g, this.goal(g));
    this.now = this.goals.get('loose')!.map((b) => [...b] as Bend);
  }
  /** A pose counted from the rest of the model. */
  private goal(grip: Grip): Bend[] { return this.hand.solve(POSES[grip]); }

  /** Where the tip of a finger is in a pose, seen from the wrist of a hand that points to -z. */
  tip(grip: Grip, f: number, out: Vector3) {
    const goal = this.goals.get(grip)![f], finger = this.fingers[f], q = this.q.setFromAxisAngle(this.spread[f], goal[3]); out.copy(finger.base);
    for (let j = 0; j < 3; j++) { q.multiply(this.r.setFromAxisAngle(finger.curls[j], goal[j])); out.add(this.a.copy(finger.parts[j]).applyQuaternion(q)); }
    return out;
  }
  /** For checks: how far every part of the four fingers and the thumb is from `shape`, less its own thickness. */
  gaps(shape: Shape) {
    const at = (n: string) => new Vector3().setFromMatrixPosition(this.limb.bones.get(n)!.matrixWorld);
    return this.fingers.map((f, i) => [0, 1, 2].map((j) => { const a = at(`f${i}${j}`), b = at(j < 2 ? `f${i}${j + 1}` : `f${i}t`); return Math.min(...[0.65, 1].map((k) => clear(shape, a.clone().lerp(b, k)) - f.thick[j])); }));
  }
  /** For checks: the bends of all joints from a straight finger, in radians. */
  joints() { return this.now.map((b, f) => b.map((v, j) => v + this.rest[f][j])); }

  /** `turn` is the hand's, fingers to -z and palm to -y. With a `shape` the fingers close until they touch it. */
  place(shoulder: Vector3, elbow: Vector3, wrist: Vector3, turn: Quaternion, pole: Vector3, grip: Grip, tension: number, dt: number, shape: Shape | null = null) {
    const { limb } = this;
    // Palm up or down is made by the two bones of the forearm: all of the turn at the wrist, little of it at the elbow.
    aim(this.q, shoulder, elbow, this.a.copy(pole).negate());
    limb.set('upper', shoulder, this.q);
    aim(this.r, elbow, wrist, this.a.copy(pole).negate());
    aim(this.q, elbow, wrist, this.a.copy(UP).applyQuaternion(turn));
    limb.set('fore', elbow, this.r.slerp(this.q, 0.6));
    limb.set('foreT', this.p.copy(limb.rest.get('foreT')!).applyQuaternion(this.q).add(wrist), this.q);
    limb.set('wrist', wrist, this.q.slerp(turn, 0.5));
    limb.set('hand', wrist, turn);

    this.clock += dt;
    // The fingers have a weight of their own: when the hand starts, stops or turns round, they come after it.
    const pull = this.pull;
    if (dt > 0) {
      const v = this.a.copy(wrist).sub(this.wristWas).divideScalar(dt); if (v.length() < 40) { this.p.copy(v).sub(this.pace).divideScalar(Math.max(dt, 1 / 120)).clampLength(0, 70).applyQuaternion(this.q.copy(turn).invert()); pull.lerp(this.p, 1 - Math.exp(-40 * dt)); } else pull.set(0, 0, 0);
      if (Number.isFinite(v.x)) this.pace.copy(v); else pull.set(0, 0, 0); this.wristWas.copy(wrist);
    }
    const goal = this.goals.get(grip)!;
    const closed = shape && CLOSED[grip], held = closed ? shape : null;
    // A closing hand gets hollow: the bones behind ring and little finger give way.
    const cup = closed ? closed.cup : Math.min(1, Math.max(0, (this.now[4][0] + this.rest[4][0] - 0.25) / 1.1));
    this.cup += (cup - this.cup) * (1 - Math.exp(-14 * dt));
    for (const [i, n] of [[0, 'p3'], [1, 'p4']] as const) limb.set(n, this.a.copy(limb.rest.get(n)!).applyQuaternion(turn).add(wrist), this.outer[i].copy(turn).multiply(this.r.setFromAxisAngle(this.fold, (i ? 20 : 10) * DEG * this.cup)));
    const kind = closed ? `${grip}!` : grip;
    if (kind !== this.kind) { this.kind = kind; this.since = 0; for (let f = 0; f < 5; f++) { this.shuts[f] = !!closed || goal[f][0] + goal[f][1] - this.now[f][0] - this.now[f][1] > 0.35; for (let j = 0; j < 4; j++) this.stays[f][j] = this.now[f][j]; } }
    this.since += dt;
    for (let f = 0; f < 5; f++) {
      const now = this.now[f], speed = this.speed[f], finger = this.fingers[f], rest = this.rest[f], palm = f < 3 ? turn : this.outer[f - 3];
      // Muscles speed up and slow down, they never jump. In a hurry the fingers follow each other faster.
      const waits = this.shuts[f] && this.since < LATER[f] * (closed ? 0.2 : 0.3 + 0.25 * (1 - tension)), rate = closed ? 32 : this.shuts[f] ? 19 : 22, fall = Math.exp(-rate * dt);
      const move = (j: number, aim: number) => { const to = waits ? this.stays[f][j] : aim, d = now[j] - to, t = (speed[j] + rate * d) * dt; speed[j] = (speed[j] - rate * t) * fall; now[j] = to + (d + t) * fall; };
      if (!shape && grip !== 'reach' && grip !== 'claw' && dt > 0) for (let j = 0; j < 3; j++) speed[j] += pull.y * dt * (4.5 + ((f * 7) % 5) * 0.8) * (f ? 1 - 0.25 * j : 0.35) * (1 - 0.75 * tension);
      const base = this.root.copy(finger.base);
      if (f < 3) base.applyQuaternion(turn).add(wrist);
      else { const n = f === 3 ? 'p3' : 'p4'; base.sub(limb.rest.get(n)!).applyQuaternion(palm).add(this.a.copy(limb.rest.get(n)!).applyQuaternion(turn)).add(wrist); }
      move(3, closed && !f ? closed.round * DEG : goal[f][3]);
      const q = this.q.copy(palm).multiply(this.r.setFromAxisAngle(!f && now[3] < 0 ? this.lay : this.spread[f], now[3]));
      if (held) {
        const most = f ? FINGER.other : FINGER.thumb;
        for (let j = 0; j < 3; j++) this.open[j] = most[j] - rest[j];
        close(this.bends, finger, base, q, held, this.open, (f ? (held.kind === 'rod' ? 0.06 - Math.max(0, held.r - 0.02) * 22 : FINGER.open) : -0.35) - rest[0]);
        // On a wheel or a flat floor the thumb just lies there, along the rim or beside the hand: feeling for a hold it would jump between two places.
        const lies = !f && (grip === 'wheel' || (grip === 'flat' && held?.kind === 'floor'));
        if (lies) for (let j = 0; j < 3; j++) this.bends[j] = REST[grip as 'wheel' | 'flat'][j] * DEG + (j ? 0.3 : 0.45) * this.tap;
        // Opening is quicker than closing, so that a finger never stays inside what it holds. Once the hand has settled, fingers only follow slowly: a hold is calm.
        if (lies || (this.since > 0.45 && this.bends.every((b, j) => b > now[j] - 0.12))) { const e = Math.exp(-(f ? 9 : 16) * dt); for (let j = 0; j < 3; j++) { now[j] = this.bends[j] + (now[j] - this.bends[j]) * e; speed[j] = 0; } }
        else for (let j = 0; j < 3; j++) if (this.bends[j] < now[j]) { now[j] = this.bends[j]; speed[j] = Math.min(0, speed[j]); } else move(j, this.bends[j]);
      } else for (let j = 0; j < 3; j++) {
        move(j, goal[f][j]);
        // However hard it is thrown, a joint has an end.
        const least = Math.min(goal[f][j], (f ? -0.2 : -0.3) - rest[j]), top = Math.max(goal[f][j], (f ? FINGER.other : FINGER.thumb)[j] - rest[j]);
        if (now[j] < least) { now[j] = least; speed[j] = Math.max(0, speed[j]); } else if (now[j] > top) { now[j] = top; speed[j] = Math.min(0, speed[j]); }
      }
      const alive = closed ? 0 : (0.02 + 0.025 * tension) * Math.sin(this.clock * (1.7 + f * 0.31) + f * 1.9);
      const p = this.p.copy(base); this.was.copy(palm);
      for (let j = 0; j < 3; j++) {
        q.multiply(this.r.setFromAxisAngle(finger.curls[j], now[j] + alive * (1 - j * 0.25)));
        // Halfway between the two bones of a joint lies the skin over the knuckle.
        limb.set(`f${f}${j}h`, p, this.was.slerp(q, 0.5));
        limb.set(`f${f}${j}`, p, q);
        this.was.copy(q);
        p.add(this.a.copy(finger.parts[j]).applyQuaternion(q));
      }
      limb.set(`f${f}t`, p, q);
    }
    // The skin over a bent knuckle is stretched: its wrinkles are gone.
    this.folded.value = Math.min(1, Math.max(0, (this.now[2][1] + this.rest[2][1]) / 1.3));
    // Tendons on the back of the hand stand out when the fingers are stretched or the grip is hard.
    const straight = 1 - Math.min(1, Math.max(0, (this.now[2][0] + this.rest[2][0]) / 0.6)), strain = Math.min(1, straight * (0.35 + 0.65 * tension) + (closed ? 0.35 * tension : 0)); this.tendons.value += (strain - this.tendons.value) * (1 - Math.exp(-12 * dt));
  }
}

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), M = new Matrix4();
/** The turn that points -z from `a` to `b` with y as near to `up` as possible. */
export function aim(out: Quaternion, a: Vector3, b: Vector3, up: Vector3) {
  Z.copy(a).sub(b).normalize();
  Y.copy(up).addScaledVector(Z, -up.dot(Z));
  if (Y.lengthSq() < 1e-6) Y.set(0, 1, 0.01).addScaledVector(Z, -Z.y);
  Y.normalize();
  return out.setFromRotationMatrix(M.makeBasis(X.crossVectors(Y, Z), Y, Z));
}

export class RealLeg {
  private limb: Limb;
  readonly thigh: number; readonly shin: number;
  constructor(scene: Scene, art: Art, side: -1 | 1) {
    const colors: Record<string, [number, number]> = { kit_upper: [0x6c7178, 0.9], kit_trim: [0x2b2e33, 0.62], kit_sole: [0xc9c7c0, 0.7], kit_rubber: [0x15161a, 0.85], kit_lace: [0xa9a8a4, 0.9] };
    this.limb = new Limb(scene, art.legs, side < 0, (from) => {
      const m = new Surface(), [c, rough] = colors[from.name], k = new Color(c), dirt = noise(uv().div(2.5));
      let tone: N = vec3(k.r, k.g, k.b), slope: N = null;
      const at = uv(), fine = float(1).sub(saturate(fwidth(at.y.mul(150)).mul(0.9)));
      if (from.name === 'kit_upper') {
        // Knitted mesh: rows of small stitches, with red overlays welded on along the side.
        const st = vec2(at.x.mul(95).add(floor(at.y.mul(150)).mod(2).mul(0.5)), at.y.mul(150)), q = fract(st).sub(0.5), hole = smoothstep(0.42, 0.12, q.length());
        const band = abs(fract(at.y.mul(2.6).add(abs(at.x.sub(1)).mul(0.55))).sub(0.5)), over = smoothstep(0.13, 0.12, band).mul(smoothstep(0.3, 0.33, abs(at.x.sub(1))));
        const seam = smoothstep(0.018, 0.008, abs(band.sub(0.145))).mul(step(0.4, fract(at.x.mul(60)))).mul(smoothstep(0.3, 0.33, abs(at.x.sub(1))));
        tone = mix(tone.mul(mix(1.5, 0.45, hole.mul(fine))), vec3(0.36, 0.022, 0.012), over).add(seam.mul(0.12));
        slope = q.mul(hole).mul(fine).mul(1.3).mul(over.oneMinus());
        m.roughnessNode = mix(float(rough), 0.42, over);
      } else {
        m.roughnessNode = float(rough).add(dirt.w.sub(0.5).mul(0.15));
        if (from.name === 'kit_sole') { const rib = fract(at.y.mul(5)).sub(0.5); tone = tone.mul(mix(0.72, 1, smoothstep(0.02, 0.1, abs(rib)))); }
        if (from.name === 'kit_lace') tone = tone.mul(0.85);
      }
      m.colorNode = mix(tone.mul(mix(0.62, 1.04, dirt.y)).mul(mix(0.85, 1.05, dirt.w)), vec3(0.06, 0.036, 0.02), smoothstep(shared.soil.oneMinus(), shared.soil.oneMinus().add(0.12), dirt.y.mul(0.7).add(dirt.w.mul(0.3))).mul(step(0.01, shared.soil)));
      // Creases and dents of a worn shoe, on every part.
      const worn = noise(at.mul(1.7)).xy.sub(0.5).mul(0.34).add(noise(at.mul(6)).zw.sub(0.5).mul(0.16)), all = slope ? worn.add(slope.mul(0.6)) : worn;
      m.normalNode = normalView.add(vec3(all.x, all.y, 0)).normalize();
      return m;
    });
    this.shin = this.limb.rest.get('shin')!.distanceTo(this.limb.rest.get('foot')!);
    this.thigh = this.limb.rest.get('thigh')!.distanceTo(this.limb.rest.get('shin')!);
  }
  /** Only the shoe is seen; everything above the ankle belongs to the suit. */
  place(ankle: Vector3, foot: Quaternion) { for (const n of ['thigh', 'shin', 'foot']) this.limb.set(n, ankle, foot); }
}
/** The turn that points -y from `a` to `b` with -z as near to `front` as possible. */
export function stand(out: Quaternion, a: Vector3, b: Vector3, front: Vector3) {
  Y.copy(a).sub(b).normalize();
  Z.copy(front).negate().addScaledVector(Y, front.dot(Y)).normalize();
  return out.setFromRotationMatrix(M.makeBasis(X.crossVectors(Y, Z), Y, Z));
}

/**
 * Light that reaches the runner without the sun: ceiling lamps from above when inside, and always a thin cool edge from the open sky,
 * so that arms in the shade keep their shape instead of turning into black patches.
 */
export function ambient(tone: N) {
  const above = T3.normalWorld.y.mul(0.5).add(0.5), edge = float(1).sub(saturate(normalView.dot(positionViewDirection))).pow(2.2);
  const lamps = vec3(0.95, 1, 1.04).mul(above.pow(1.6).mul(2.3).add(edge.mul(0.8)).add(0.5)).mul(shared.lamp).add(lampHere()), sky = vec3(0.62, 0.78, 1).mul(mood.air.max(vec3(0.34, 0.38, 0.46))).mul(edge.mul(0.3).mul(above.mul(0.7).add(0.3)).add(0.045)).mul(T3.smoothstep(0, 0.6, mood.lights).mul(2.6).add(1));
  // At night the streets below glow up at arms and legs.
  const city = vec3(1, 0.66, 0.4).mul(above.oneMinus().mul(0.075).add(edge.mul(0.05))).mul(T3.smoothstep(0.2, 1, mood.lights));
  // In the car the windshield is one wide lamp in front of the hands.
  const cab = mood.air.max(vec3(0.05, 0.055, 0.07)).mul(above.pow(1.5).mul(0.95).add(edge.mul(0.5)).add(0.12)).mul(shared.cab);
  return tone.mul(lamps.add(sky).add(city).add(cab));
}

export const SOIL = vec3(0.085, 0.06, 0.042);
/** Where hands and clothes are wet or splashed with mud. */
export function soiled(at: N) {
  const a = noise(at.mul(1.3)), b = noise(at.mul(3.7).add(0.37)), spots = a.z.mul(0.55).add(b.w.mul(0.45));
  const drops = smoothstep(0, 0.25, shared.wet.mul(1.25).sub(b.z.mul(0.55).add(a.y.mul(0.45))));
  // Soft smudges of dust and mud. Spots with a hard edge look like holes in the skin.
  const mud = smoothstep(0, 0.45, spots.sub(float(1).sub(shared.soil.mul(0.7)))).mul(0.6).mul(step(0.01, shared.soil));
  return { drops, mud };
}

/** Hand and glove: painted after real ones (blender/hand.py), and blood shining through where light grazes it. */
/** Where the tendons run: from the middle of the wrist to each knuckle (x, and how far in front of the wrist). */
const CORDS = [[-0.023, -0.089], [0, -0.09], [0.027, -0.081], [0.052, -0.068]];
function skin(from: MeshStandardMaterial, tendons: N = float(0), side = 1, folded: N = float(0), joints: Vector4[] = []) {
  const m = new SkinSurface();
  Object.assign(m, { map: from.map, normalMap: from.normalMap, metalness: 0, roughness: 0.55 });
  m.specularIntensity = 0.6;
  // Inside the sleeve the arm is thinner, so that it never comes through the cloth.
  m.positionNode = positionLocal.sub(normalLocal.mul(smoothstep(0.1, 0.13, positionGeometry.z)).mul(0.017));
  if (!from.map) return m;
  const packed = from.roughnessMap ? texture(from.roughnessMap, uv()) : vec3(0, 0.55, 1), living = smoothstep(0.35, 0.65, packed.b);
  const at = uv(), painted = texture(from.map, at).rgb, blotch = noise(at.mul(4)), { drops, mud } = soiled(at.mul(1.6));
  // Over every joint of a finger lies loose skin: darker, and with fine wrinkles across.
  const patches = joints.length ? varying(Fn(() => {
    const sum = vec2(0).toVar(), list = uniformArray(joints);
    Loop(joints.length, ({ i }: { i: N }) => {
      const j = list.element(i), d = positionGeometry.sub(j.xyz), k = d.dot(d).sub(0.00009).max(0).div(j.w.mul(j.w)).negate().exp(), up = smoothstep(-0.1, 0.65, normalGeometry.dot(i.lessThan(2).select(vec3(-0.88 * side, 0.42, -0.1), vec3(0, 1, 0))));
      sum.addAssign(vec2(k.mul(up), 0));
    });
    return sum.x.min(1);
  })()) : float(0);
  const speck = noise(at.mul(9)), worn = patches.mul(living).mul(speck.w.mul(0.5).add(0.7));
  // No light reaches into the sleeve.
  const dark = smoothstep(0.122, 0.096, positionGeometry.z).mul(0.97).add(0.03);
  // Living skin is never one colour, and wet skin is darker and shines.
  m.colorNode = mix(painted.mul(mix(vec3(1), vec3(0.9, 0.81, 0.73), living)).mul(mix(vec3(1), vec3(0.6, 0.5, 0.45), worn.mul(0.72))).mul(mix(vec3(1), mix(vec3(0.97, 0.99, 1.01), vec3(1.04, 0.96, 0.94), blotch.y), living)).mul(mix(1, 0.84, drops)), SOIL, mud.mul(mix(0.6, 0.22, living))).mul(dark);
  // Nails let light through like the skin does; without that they would be black mirrors in the evening sun.
  const nail = smoothstep(0.43, 0.36, packed.g), base = mix(packed.g, 0.42, nail);
  m.roughnessNode = mix(mix(base, mix(0.5, 0.26, living), drops), 0.8, mud.mul(living.oneMinus()).max(dark.oneMinus()));
  m.specularIntensityNode = dark.mul(0.6);
  if (from.normalMap) m.normalNode = normalMap(texture(from.normalMap, at).xyz, vec2(mix(0.42, 0.13, folded).mul(from.normalScale.x)));
  // Four cords under the skin, only on the back of the hand.
  const x = positionGeometry.x.mul(side), z = positionGeometry.z, along = smoothstep(0.03, -0.02, z).mul(smoothstep(-0.098, -0.078, z)).mul(smoothstep(0.004, 0.014, positionGeometry.y)); let cords: N = float(0);
  for (const [kx, kz] of CORDS) { const d = x.sub(mix(float(kx * 0.32), float(kx), saturate(z.div(kz)))).div(0.0034); cords = cords.add(d.mul(d).negate().exp()); }
  m.normalNode = raised((m.normalNode ?? normalView) as N, cords.mul(along).mul(tendons).mul(0.0013));
  // The wrinkles themselves: short folds across the finger, which a bent joint pulls flat.
  const across = positionGeometry.z.mul(1500).add(speck.z.mul(9)), wrinkle = T3.sin(across).mul(0.5).add(0.5).pow(3).mul(saturate(float(1.4).sub(fwidth(across))));
  m.normalNode = raised(m.normalNode as N, wrinkle.mul(worn).mul(mix(1, 0.35, folded)).mul(-0.00016));
  const c = m.colorNode as N, edge = float(1).sub(saturate(normalView.dot(positionViewDirection))).pow(2.5);
  m.emissiveNode = c.mul(vec3(1, 0.32, 0.2)).mul(edge.mul(0.16).add(0.02)).mul(living).add(ambient(c)).add(c.mul(nail).mul(vec3(1.05, 0.8, 0.7)).mul(mood.air.max(vec3(0.12))).mul(0.55));
  return m;
}
