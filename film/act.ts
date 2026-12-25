/**
 * Acts out the intro film: every joint of the runner and of the guard, picture by picture, with the same body the game uses.
 * `npm run film:act` writes art/build/film.json and film.bin, which blender/film.py plays and renders.
 * Room: x right, y up, the runner looks along -z. The bed stands at the origin, the glass front at z = -GLASS.
 */
import { it } from 'vitest';
import { Bone, BoxGeometry, BufferAttribute, BufferGeometry, DataTexture, Float32BufferAttribute, Group, Matrix4, MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Skeleton, SkinnedMesh, Texture, Vector3 } from 'three/webgpu';
import { settle } from '../src/game/anatomy';
import type { Art } from '../src/game/assets';
import { Body } from '../src/game/body';
import { Head, type View } from '../src/game/camera';
import { Guard } from '../src/game/guard';
import { stance, recorded, running, halt, blend, timeOf, gone, type Extra, type Skeleton27 } from '../src/game/figure';
import type { Trunk } from '../src/game/suit';
import { strideLength } from '../src/game/stride';
import { HIP, NECK, SEAT, SHOULDER, WAIST } from '../src/game/suit';
import { Runner } from '../src/sim/runner';
import type { Box, Pane, Solids } from '../src/sim/types';

const FPS = 24, GLASS = 18, ROOF = -3.95, BED = 0.8, RUNX = -0.62;
const { sin, cos, PI, min, max, exp, abs, floor } = Math, RAD = PI / 180;
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), X = V(1, 0, 0);
const soft = (k: number) => { k = min(1, max(0, k)); return k * k * k * (k * (6 * k - 15) + 10); };
const drift = (t: number, k: number) => sin(t * 1.7 + k * 13) * 0.5 + sin(t * 3.1 + k * 7) * 0.3 + sin(t * 5.3 + k * 3) * 0.2;
/** Between keys, like muscles do it: from rest to rest. Every key is reached at its time, beginning `lead` seconds before. */
type Key<T> = [time: number, lead: number, value: T];
function along<T extends number[]>(keys: Key<T>[], t: number): T {
  const v = [...keys[0][2]] as T;
  for (const [at, lead, to] of keys.slice(1)) { const k = soft((t - at + lead) / lead); if (k > 0) for (let i = 0; i < v.length; i++) v[i] += (to[i] - v[i]) * k; }
  return v;
}

/** When things happen, in seconds of film. */
const T = { open: 1.6, look: 4.2, right: 7.0, left: 10.2, sit: 13.2, hands: 16.6, turn: 18.0, wave: 19.4, fist: 22.1, burst: 23.0, alarm: 25.4, guard: 26.1, off: 27.7, whip: 28.3 };

async function parts() {
  // @ts-expect-error node is only there in tests
  const { readFileSync } = await import('node:fs');
  const read = (name: string) => {
    const b = readFileSync(`public/art/${name}.glb`), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), start = 28 + n;
    const skin = j.skins[0], a = j.accessors[skin.inverseBindMatrices], v = j.bufferViews[a.bufferView], at = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return { names: skin.joints.map((i: number) => j.nodes[i].name as string) as string[], inverse: skin.joints.map((_: number, i: number) => new Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => b.readFloatLE(at + (i * 16 + k) * 4)))) as Matrix4[] };
  };
  const plain = (name: string) => {
    const { names, inverse } = read(name), g = new BufferGeometry(); for (const n of ['position', 'normal']) g.setAttribute(n, new Float32BufferAttribute([0, 0, 0], 3)); g.setIndex([0, 0, 0]);
    const m = new MeshStandardMaterial(); m.name = name === 'legs' ? 'kit_upper' : 'skin'; const mesh = new SkinnedMesh(g, m);
    mesh.bind(new Skeleton(names.map((n) => Object.assign(new Bone(), { name: n })), inverse), new Matrix4()); return new Group().add(mesh);
  };
  const { names, inverse } = read('guard'), out = new Group(), bones = names.map((n) => Object.assign(new Bone(), { name: n }));
  for (const name of ['guard_body', 'guard_kit']) {
    const t = () => new DataTexture(new Uint8Array(4), 1, 1), geo = new BoxGeometry(), n = geo.attributes.position.count;
    geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(n * 4), 4)); geo.setAttribute('skinWeight', new BufferAttribute(new Float32Array(n * 4).fill(0.25), 4));
    const mesh = new SkinnedMesh(geo, new MeshStandardMaterial({ map: t(), normalMap: t(), roughnessMap: t() })); mesh.material.name = name; mesh.skeleton = new Skeleton(bones, inverse); out.add(mesh);
  }
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  return { arms: plain('arms'), legs: plain('legs'), suit: plain('suit'), guard: out, maps: { plaster: maps } } as unknown as Art;
}

interface LimbLike { bones: Map<string, Bone>; meshes: SkinnedMesh[] }
const limbOf = (o: unknown) => (o as { limb: LimbLike }).limb;

it('acts', async () => {
  // @ts-expect-error node is only there in tests
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const art = await parts(), scene = new Scene(), body = new Body(scene, art);
  const inner = body as unknown as { arms: { side: -1 | 1; real: import('../src/game/limbs').RealArm }[]; legs: { side: -1 | 1; real: import('../src/game/limbs').RealLeg }[]; suit: import('../src/game/suit').Suit };
  const { arms, legs, suit } = inner;
  const skeletons: [string, LimbLike][] = [['armL', limbOf(arms[0].real)], ['armR', limbOf(arms[1].real)], ['suit', limbOf(suit)], ['legL', limbOf(legs[0].real)], ['legR', limbOf(legs[1].real)]];
  const guard = new Guard(scene, art), gLimb = limbOf(guard), gBones = (guard as unknown as { bones: Skeleton27 }).bones, { gear } = guard as unknown as { gear: import('../src/game/gear').Gear };
  const m = new Matrix4();
  const grab = (l: LimbLike) => { const s = l.meshes[0].skeleton, out: number[] = []; s.bones.forEach((b, i) => { m.multiplyMatrices(b.matrixWorld, s.boneInverses[i]); const e = m.elements; out.push(e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]); }); return out; };
  type Shot = { eye: Vector3; look: Quaternion; fov: number; bones: number[][] };
  const q = new Quaternion(), a = V(), b = V(), c = V();

  // ---- part one: on the bed ----
  const facing = (fingers: Vector3, palm: Vector3) => { const z = fingers.clone().normalize().negate(), y = palm.clone().negate().addScaledVector(z, palm.dot(z)).normalize(), x = V().crossVectors(y, z); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)); };
  const joint = (from: Vector3, to: Vector3, pole: Vector3, A: number, B: number) => {
    const d0 = to.clone().sub(from); let d = d0.length(); if (d > A + B - 0.004) { d0.multiplyScalar((A + B - 0.004) / d); to.copy(from).add(d0); d = A + B - 0.004; } d = max(d, 0.1); d0.normalize();
    const x = (A * A - B * B + d * d) / (2 * d), h = Math.sqrt(max(0, A * A - x * x)), bend = pole.clone().addScaledVector(d0, -pole.dot(d0)).normalize();
    return { mid: from.clone().addScaledVector(d0, x).addScaledVector(bend, h), bend };
  };
  /** Bends of hips, chest and head in degrees (90 lies on the back), and where the seat is. */
  const spine: Key<number[]>[] = [[0, 1, [90, 87, 68, 0, BED + 0.105, -0.02]], [T.right - 0.2, 1.3, [90, 80, 44, 0, BED + 0.105, -0.02]], [T.sit - 1.6, 1.2, [88, 82, 52, 0, BED + 0.105, -0.02]], [T.sit + 1.5, 1.9, [24, -12, -4, 0, BED + 0.11, -0.05]], [T.hands + 0.6, 1.4, [20, 2, 4, 0, BED + 0.11, -0.05]],
    [T.off + 0.75, 0.95, [4, -8, -2, RUNX - 0.02, 0.9, -0.42]]];
  const looks: Key<number[]>[] = [[0, 1, [0.03, 3.2, 0.1]], [3.6, 0.8, [0.35, 3.0, -0.35]], [4.9, 0.7, [-0.4, 2.7, -0.1]], [6.0, 0.6, [0.02, 2.6, -0.7]],
    [T.right, 0.75, [0.44, 0.86, -0.42]], [T.right + 1.7, 0.5, [1.9, 1.15, -1.2]], [T.left, 0.85, [-0.44, 0.86, -0.44]], [T.left + 1.7, 0.6, [-3.0, 1.35, -3.6]], [T.sit + 0.3, 1.2, [0, 1.1, -3]], [T.sit + 1.7, 0.9, [0, 1.35, -14]],
    [T.hands + 0.4, 0.9, [0, 1.55, -0.75]], [T.turn + 1.2, 0.8, [0.05, 1.62, -0.75]], [T.wave + 1.4, 0.8, [-0.04, 1.62, -0.75]], [T.fist, 0.6, [0, 1.58, -0.75]], [T.burst + 0.2, 0.3, [0, 1.63, -0.75]], [T.alarm, 0.3, [0.5, 1.6, -0.9]], [T.guard, 0.42, [4.2, 1.46, -1.5]], [T.off + 0.2, 0.6, [3.7, 1.5, -1.6]], [T.whip + 0.32, 0.36, [RUNX, 1.45, -30]]];
  /** Wrist seen from the shoulder (x outward), fingers, palm, elbow: twelve numbers for the right hand; the left one is its mirror. */
  type Hand = [number, number, number, number, number, number, number, number, number, number, number, number];
  const rest: Hand = [0.115, -0.035, -0.47, 0.03, -0.03, -1, 0, -1, 0.02, 1, 0.1, 0.1];
  // In front of the face, seen from the middle between the shoulders.
  const mine: Hand = [-0.075, 0.075, -0.45, -0.12, 1, 0.05, -0.2, -0.05, 1, 0.55, -1, 0.1], out: Hand = [-0.045, 0.085, -0.46, 0.1, 1, -0.16, 0.12, -0.15, -1, 0.7, -1, 0.1], fist: Hand = [-0.085, 0.04, -0.42, -0.2, 1, 0.0, -0.35, 0, 1, 0.5, -1, 0.1], burst: Hand = [-0.02, 0.085, -0.48, 0.14, 1, -0.05, -0.3, 0.05, 1, 0.7, -1, 0.1];
  const prop: Hand = [0.12, -0.47, 0.02, 0.22, -0.02, -1, 0, -1, 0, 0.4, 0.1, 1];
  // Half way round: the palms look at each other, the thumbs at the eyes. A hand can only turn over by this way, with both bones of the forearm.
  const half: Hand = [-0.06, 0.085, -0.455, 0.0, 1, -0.06, -1, 0, 0.05, 0.6, -1, 0.1];
  const hands = (side: number): Key<Hand>[] => { const l = side > 0 ? 0 : 0.12; return [[0, 1, rest], [T.sit + 0.9, 1.2, prop], [T.hands + 0.2 + l, 1.0, half], [T.hands + 0.9 + l, 1.0, mine], [T.turn + 0.55 + l, 0.75, half], [T.turn + 1.15 + l, 0.8, out], [T.wave + 1.5 + l, 0.75, half], [T.wave + 2.0 + l, 0.75, mine], [T.fist + l, 0.7, fist], [T.burst + 0.16, 0.2, burst], [T.alarm + 0.5, 0.5, mine], [T.guard + 0.6 + l, 0.6, prop]]; };
  /** Bends of the fingers in degrees: base, middle, end, spread; thumb first. */
  const LOOSE = [2, 12, 14, 14, 16, 26, 12, 0, 20, 30, 14, 2, 24, 32, 15, 5, 28, 32, 15, 9], WIDE = [-8, 0, -6, 40, -6, 4, 3, -13, -4, 5, 3, -1, -4, 6, 3, 10, -4, 7, 4, 22], LEAN = [0, -4, 2, 13, 27], FIST = [6, 40, 46, 42, 76, 94, 52, 0, 86, 101, 60, 0, 88, 102, 60, 0, 88, 102, 60, 0], REST = [0, 8, 10, 6, 10, 18, 8, -3, 12, 20, 9, 1, 14, 22, 10, 5, 16, 24, 11, 10];
  const fingers = (side: number, t: number) => {
    const l = side > 0 ? 0 : 0.09;
    const keys: Key<number[]>[] = [[0, 1, REST], [T.hands + 0.6 + l, 1.2, LOOSE], [T.turn + 1.45 + l, 0.95, WIDE], [T.wave + 0.5, 0.7, LOOSE], [T.fist + 0.2 + l, 0.8, FIST], [T.burst + 0.1, 0.13, WIDE], [T.alarm + 0.7, 0.7, LOOSE]];
    // Every finger has its own moment, and in every finger the knuckle leads, the middle joint comes after it. Only the burst takes all of them at once.
    const late = [0.05, 0, 0.04, 0.09, 0.14], own = 1 - soft((t - T.burst + 0.2) / 0.1) * (1 - soft((t - T.burst - 0.5) / 0.3)), v: number[] = [];
    for (let f = 0; f < 5; f++) for (let j = 0; j < 4; j++) v.push(along(keys, t - own * (late[f] * 1.25 + (j < 3 ? j * 0.055 : 0)))[f * 4 + j]);
    // While the eyes rest on them the fingers wake up one after the other.
    for (const from of [T.right + 0.25, T.left + 0.25]) if ((side > 0) === (from < T.left)) for (let f = 1; f < 5; f++) { const k = (t - from - (f - 1) * 0.16) / 1.15; if (k > 0 && k < 1) { const u = sin(PI * k) ** 2; v[f * 4] -= 24 * u; v[f * 4 + 1] += 14 * u; } }
    // Then a wave runs through them, from the little finger to the thumb and back.
    for (let r = 0; r < 2; r++) for (let f = 0; f < 5; f++) { for (let j = 0; j < 2; j++) { const k = (t - T.wave - 0.2 - r * 1.0 - (r ? f : 4 - f) * 0.13 - j * 0.05) / 0.85; if (k > 0 && k < 1) v[f * 4 + j] += sin(PI * k) ** 2 * (f ? [30, 44][j] : [9, 20][j]); } }
    // Strained hands tremble.
    const shake = max(0, 1 - abs(t - T.burst - 0.7) / 1.1) * 1.4 + 0.25; for (let i = 0; i < 20; i++) v[i] += shake * drift(t * 6 + i * 0.7, i + side) ;
    // Neighbours hang on common muscles: nobody bends one finger all alone, least of all the ring finger.
    const w = [...v], tie = [0, 0.1, 0.14, 0.3, 0.2]; for (let f = 1; f < 5; f++) for (let j = 0; j < 2; j++) { const a = f > 1 ? v[(f - 1) * 4 + j] : v[(f + 1) * 4 + j], b = f < 4 ? v[(f + 1) * 4 + j] : v[(f - 1) * 4 + j]; w[f * 4 + j] += ((a + b) / 2 - v[f * 4 + j]) * tie[f]; }
    for (let f = 1; f < 5; f++) {
      // The last joint has no will of its own, it follows the tendon of the middle one; and bent knuckles cannot spread.
      w[f * 4 + 2] = w[f * 4 + 1] > 6 ? min(68, 3 + (w[f * 4 + 1] - 6) * 0.6) : w[f * 4 + 2]; w[f * 4 + 3] *= (f < 2 ? -1 : 1) * w[f * 4 + 3] > 0 ? 1 - 0.8 * soft((w[f * 4] - 10) / 65) : 1;
      // Folded fingers all point at the ball of the thumb, so the outer ones lean the more the further they close.
      w[f * 4 + 3] += LEAN[f] * soft((w[f * 4] + w[f * 4 + 1] - 70) / 90);
    }
    return [0, 1, 2, 3, 4].map((f) => w.slice(f * 4, f * 4 + 4));
  };
  /** Turning from one hold into the next goes round the shortest way, as a turn and not as two arrows that cross. */
  const turned = (keys: Key<Hand>[], t: number, side: number) => { const at = (h: Hand) => facing(V(side * h[3], h[4], h[5]), V(side * h[6], h[7], h[8])), out = at(keys[0][2]); for (const [when, lead, h] of keys.slice(1)) { const k = soft((t - when + lead) / lead); if (k > 0) out.slerp(at(h), k); } return out; };
  /** How far each knuckle has been lifted or lowered so that the finger tips lie on the bed: they feel their way, picture by picture. */
  const feel = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]], tip = V();
  const touching: number[][] = [], sharp: number[][] = [];
  const dir = V(0, 1, 0);
  const lie = (t: number): Shot => {
    const breath = sin(2 * PI * (t / (t < T.sit ? 2.5 : 1.9))), s = along(spine, t), Q = (deg: number) => new Quaternion().setFromAxisAngle(X, deg * RAD);
    const hop = t > T.off ? -0.1 * sin(PI * min(1, (t - T.off) / 0.8)) ** 2 : 0;
    const hips = Q(s[0]), chest = Q(s[1] + 0.9 * breath), belly = hips.clone().slerp(chest, 0.5), head = Q(s[2]);
    const seat = V(s[3], s[4] + hop, s[5]), waist = seat.clone().add(WAIST.clone().sub(SEAT).applyQuaternion(hips.clone().slerp(belly, 0.5))), neck = waist.clone().add(NECK.clone().sub(WAIST).applyQuaternion(belly.clone().slerp(chest, 0.5)));
    const trunk: Trunk = { neck, chest, waist, belly, seat, hips }; suit.trunk(trunk);
    const eye = neck.clone().add(NECK.clone().negate().applyQuaternion(head)); eye.y += 0.004 * breath;
    const to = along(looks, t), want = V(to[0], to[1], to[2]).sub(eye).normalize(); if (t < T.alarm) dir.lerp(want, 0.55).normalize(); else dir.copy(want);
    const up = V(0, 1, 0).applyQuaternion(head).addScaledVector(V(0, 1, 0), s[2] < 30 ? 1 : 0.15), tired = t < T.sit ? 1 : 0.6;
    const look = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(V(), dir, up)).multiply(new Quaternion().setFromAxisAngle(X, 0.011 * tired * drift(t * 0.7, 1) + 0.004 * breath)).multiply(new Quaternion().setFromAxisAngle(V(0, 1, 0), 0.013 * tired * drift(t * 0.6, 2))).multiply(new Quaternion().setFromAxisAngle(V(0, 0, 1), 0.02 * tired * drift(t * 0.5, 3)));
    for (const arm of arms) {
      const { side } = arm, h = along(hands(side), t), free = soft((t - T.hands + 0.6) / 1.3) * (1 - soft((t - T.guard) / 0.6)), shoulder = SHOULDER.clone().sub(NECK).setX(SHOULDER.x * side).applyQuaternion(chest).add(neck);
      shoulder.y += 0.02 * free; shoulder.z -= 0.04 * free;
      const from = shoulder.clone().lerp(V(side * 0.19 + s[3], eye.y - 0.2, eye.z + 0.02), free), wrist = from.add(V(side * h[0], h[1], h[2])).add(V(0.006 * drift(t, side), 0.006 * drift(t * 1.2, side + 4) + 0.003 * breath, 0));
      const on = 1 - soft((t - T.hands + 0.85) / 0.35), low = BED + 0.03; wrist.y += (low - wrist.y) * on;
      wrist.x = side * min(abs(wrist.x), 0.335 + 2 * (1 - on));
      // On their way up the hands keep clear of each other.
      const clear = soft((t - T.hands) / 0.35) * (1 - soft((t - T.hands - 0.9) / 0.6)); wrist.x += side * 0.018 * clear;
      const turn = turned(hands(side), t, side).premultiply(new Quaternion().setFromAxisAngle(V(0, 0, 1).applyQuaternion(look), -side * 9 * RAD * clear)), pole = V(side * h[9], h[10], h[11]); let { mid, bend } = joint(shoulder, wrist, pole, arm.real.upper, arm.real.fore);
      // The elbow lies on the bed too, not in it.
      for (let i = 0; i < 14 && mid.y < BED + 0.052 && abs(mid.x) < 0.4 && on > 0; i++) { pole.y += 0.12; ({ mid, bend } = joint(shoulder, wrist, pole, arm.real.upper, arm.real.fore)); }
      settle(turn, shoulder, mid, wrist, side, 0, 1, 0);
      const real = arm.real as unknown as { rest: number[][]; goals: Map<string, number[][]> }; const lift = feel[side > 0 ? 1 : 0], down = on * (1 - soft((wrist.y - low - 0.015) / 0.04));
      real.goals.set('loose', fingers(side, t).map((f, i) => (i ? f : f.map((v, j) => v + ([0, 2, -4, -32][j] - v) * down))).map((f, i) => f.map((v, j) => v * RAD - real.rest[i][j] - (j === (i ? 0 : 1) ? lift[i] * down : 0))));
      arm.real.place(shoulder, mid, wrist, turn, bend, 'loose', 0.4, 1 / FPS);
      if (down > 0) { const bones = limbOf(arm.real).bones, row: number[] = []; for (let i = 0; i < 5; i++) { let deep = -1; for (const [n, r] of [[`f${i}t`, 0.0055], [`f${i}2`, 0.0088], [`f${i}1`, 0.0098]] as const) { tip.setFromMatrixPosition(bones.get(n)!.matrixWorld); deep = max(deep, BED + r - tip.y); } row.push(deep); lift[i] = max(-0.55, min(0.9, lift[i] + min(0.03, max(-0.012, deep)) * (i ? (deep > 0 ? 10 : 5) : 4))); } touching.push([t, side, wrist.y - BED, mid.y - BED, ...row]); } suit.arm(side, chest, shoulder, mid, wrist, bend, turn);
    }
    for (const leg of legs) {
      const { side } = leg, hip = HIP.clone().sub(SEAT).setX(HIP.x * side).applyQuaternion(hips).add(seat), away = soft((t - T.off) / 0.6), foot = V(side * (0.14 + 0.01 * drift(t * 0.6, side)), BED + 0.1, seat.z - 0.82 + (side > 0 ? 0.03 : 0));
      foot.lerp(V(s[3] + side * 0.12, 0.09, seat.z - 0.1 + side * 0.15), away); const { mid, bend } = joint(hip, foot, V(side * 0.12, 1, -0.6 * away), leg.real.thigh, leg.real.shin);
      const toes = V(side * 0.25, 1, -0.25).lerp(V(0, 0, -1), away), z = toes.normalize().negate(), x = V(1, 0, 0).addScaledVector(z, -z.x).normalize(), turn = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, V().crossVectors(z, x), z));
      leg.real.place(foot, turn); suit.leg(side, hips, hip, mid, foot, bend, turn);
    }
    // The eyes narrow on what matters.
    const [fov] = along<number[]>([[0, 1, [84]], [T.hands + 1, 1.5, [76]], [T.alarm + 0.3, 0.4, [84]], [T.guard + 0.55, 0.5, [50]], [T.whip + 0.2, 0.3, [90]]], t);
    // How far the hands are from the eye, for the focus of the camera.
    const ahead = V(0, 0, -1).applyQuaternion(look), deepOf = (k: number) => { const b = limbOf(arms[k].real).bones; return ['f11', 'f20', 'hand'].reduce((a, n) => a + V().setFromMatrixPosition(b.get(n)!.matrixWorld).sub(eye).dot(ahead) / 3, 0); };
    sharp[Math.round(t * FPS)] = [deepOf(0), deepOf(1)];
    return { eye, look, fov, bones: skeletons.map(([, l]) => grab(l)) };
  };

  // ---- part two: the run, played by the game itself ----
  const box = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number): Box => ({ x0, x1, y0, y1, s0, s1 }), pane: Pane = { x0: -3, x1: 3, y0: 0, y1: 3.4, s: GLASS };
  const world: Solids = { boxes: [box(-6, 6, -1, 0, -6, GLASS + 0.25), box(-14, 14, ROOF - 1, ROOF, GLASS + 0.6, 120)], bars: [], leaps: [], dives: [], zips: [], panes: [pane] };
  const r = new Runner(world, RUNX, 0, 0.5), head = new Head(), camera = new PerspectiveCamera(95, 16 / 9), runner = new Body(scene, art), view: View = { x: 0, y: 0, s: 0, angle: 0 }, run: Shot[] = [], ways: number[] = [];
  const own = runner as unknown as typeof inner, list = [limbOf(own.arms[0].real), limbOf(own.arms[1].real), limbOf(own.suit), limbOf(own.legs[0].real), limbOf(own.legs[1].real)], heard: { t: number; what: string }[] = [];
  // What the game does with its arms is written down, so that the fingers can be led picture by picture where time stands still.
  type Way = [Vector3, Vector3, Vector3, Quaternion, Vector3]; type Inside = { now: number[][]; speed: number[][]; rest: number[][]; place: (...a: unknown[]) => void };
  const real = own.arms.map((o) => o.real as unknown as Inside), put = real.map((o) => o.place.bind(o)), wayNow: Way[] = [], armWays: { way: Way; now: number[][] }[][] = [];
  real.forEach((o, k) => { o.place = (...a) => { wayNow[k] = [(a[0] as Vector3).clone(), (a[1] as Vector3).clone(), (a[2] as Vector3).clone(), (a[3] as Quaternion).clone(), (a[4] as Vector3).clone()]; put[k](...a); }; });
  r.vs = 4.2; r.fixedCruise = 9.8; let jumped = false, glassAt = 0, landAt = 0;
  for (let i = 0; i < 120 * 6.4; i++) {
    const jump = !jumped && r.s > GLASS - 2.1; if (jump) jumped = true;
    r.step({ steer: 0, jump, down: false, up: false });
    for (const e of r.events.splice(0)) { head.event(e); heard.push({ t: i / 120, what: e.type + (e.type === 'land' && e.roll ? '+roll' : '') }); if (e.type === 'glass') glassAt = i / 120; if (e.type === 'land') landAt = i / 120; }
    Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
    head.update(camera, r, view, 0, 1 / 120, 1 / 120, 0, 0); runner.update(r, view, head, 0, 1 / 120);
    armWays.push(real.map((o, k) => ({ way: wayNow[k], now: o.now.map((v) => [...v]) }))); ways.push(r.s); run.push({ eye: camera.position.clone(), look: camera.quaternion.clone(), fov: 2 * Math.atan(Math.tan(camera.fov * RAD / 2) * 16 / 9) / RAD, bones: list.map(grab) });
  }
  /** Seconds of the run at a moment of film: slow while the glass breaks. */
  const clock: number[] = [0], runFrom = T.whip + 0.02, D = 1 / (FPS * 8);
  for (let t = 0, at = 0; at < 6.2; ) { const slow = 0.0255 + 0.16 * exp(-max(0, at - glassAt) / 0.022), k = at < glassAt - 0.13 ? 0 : at < glassAt + 0.015 ? soft((at - glassAt + 0.13) / 0.12) : at < glassAt + 0.25 ? 1 : 1 - soft((at - glassAt - 0.247) / 0.045); at += D * (1 + (slow - 1) * k); t += D; clock.push(at); }
  const simAt = (t: number) => clock[min(clock.length - 1, max(0, Math.round((t - runFrom) / D)))];
  const filmAt = (s: number) => runFrom + clock.findIndex((v) => v >= s) * D;
  const between = (x: Shot, y: Shot, k: number): Shot => ({ eye: x.eye.clone().lerp(y.eye, k), look: x.look.clone().slerp(y.look, k), fov: x.fov + (y.fov - x.fov) * k, bones: x.bones.map((l, i) => l.map((v, j) => v + (y.bones[i][j] - v) * k)) });
  const dash = (t: number) => { const f = simAt(t) * 120, i = min(run.length - 2, floor(f)); return between(run[i], run[i + 1], f - i); };
  /** Behind the glass nothing has weight: the fists come open, finger by finger, and the hands float and feel the air. */
  const FLOAT = [-3, 9, 12, 30, 8, 19, 9, -8, 15, 27, 13, 0, 21, 31, 15, 6, 24, 29, 14, 14];
  const gaps: string[] = [], shown: string[] = [];
  const float = (s: Shot, t: number) => {
    const f = simAt(t) * 120, i = min(run.length - 2, floor(f)), u = f - i;
    real.forEach((o, k) => {
      const A = armWays[i][k], B = armWays[i + 1][k], side = own.arms[k].side, w = A.way.map((v, j) => (v instanceof Quaternion ? v.clone().slerp(B.way[j] as Quaternion, u) : v.clone().lerp(B.way[j] as Vector3, u)));
      for (let n = 0; n < 5; n++) for (let j = 0; j < 4; j++) {
        const late = [0, 0.1, 0.22, 0.36, 0.5][n] + (j < 3 ? 0.1 * j : 0) + (side > 0 ? 0 : 0.14), open = soft((t - G0 - 0.12 - late) / 1.25) * (1 - soft((t - S.again + 0.3) / 0.3));
        const sway = j < 2 ? 7 * drift((t - late) * 0.62, 11 + side * 3 + n * 0.35) + (n ? 9 : 4) * sin((t - G0 - late * 1.6) * 1.5 + side) * soft((t - G0 - 1.6) / 1.5) * [0.5, 0.75][j] : j === 2 ? 3 * drift(t * 0.6, n) : 2.5 * drift(t * 0.5, 5 + n);
        const game = A.now[n][j] + (B.now[n][j] - A.now[n][j]) * u; o.now[n][j] = game + ((FLOAT[n * 4 + j] + sway) * RAD - o.rest[n][j] - game) * open; o.speed[n][j] = 0;
      }
      // The hands keep a hand's breadth between them, or two fingers would read as one.
      // They turn a little outward in the wrists, so that a hand's breadth stays between them: two finger tips that meet would read as one finger.
      const part = soft((t - G0 - 0.25) / 1.3) * (1 - soft((t - S.again + 0.9) / 0.6)), wide = V(side * 0.012 * part, 0, 0).applyQuaternion(s.look);
      (w[2] as Vector3).add(wide); (w[3] as Quaternion).premultiply(new Quaternion().setFromAxisAngle(V(0, 0, 1).applyQuaternion(s.look), -side * 13 * RAD * part));
      put[k](...w, 'loose', 0.35, 0); s.bones[k] = grab(list[k]);
    });
    const ends = [0, 1].map((k) => ['f0t', 'f1t', 'f2t', 'f3t', 'f4t', 'f12', 'f22', 'f32', 'f42'].map((n) => V().setFromMatrixPosition(list[k].bones.get(n)!.matrixWorld))); let near = 9; for (const p of ends[0]) for (const q of ends[1]) near = min(near, p.distanceTo(q)); gaps.push(`${Math.round(t * FPS)}:${(near * 100).toFixed(1)}`);
  };

  // ---- the guard ----
  const p = stance(), p2 = stance(), extra: Extra = { look: V(0, 1.5, -8), follow: 1, grip: [0.7, 0.8], breath: 0, palm: 0 }, DOOR = 4.5, GZ = -1.65; let phase = 0.1, gx = 7.4, v = 3.6;
  // Seen from the front, the stretched arm would hide his face: he holds it lower and to the side.
  const aside = (s: ReturnType<typeof stance>, k: number) => { for (const o of [0, 3]) { s[o] -= 0.42 * k; s[o + 1] -= 0.26 * k; const l = Math.hypot(s[o], s[o + 1], s[o + 2]); for (let i = 0; i < 3; i++) s[o + i] /= l; } };
  const patrol = (t: number, dt: number) => {
    const comes = T.guard - 0.75, u = t - comes; if (u < 0) return;
    const calls = soft((u - 0.95) / 0.4), goes = T.off + 0.15;
    if (t < goes) { v = max(0, 3.6 - max(0, u - 0.35) * 4.6); gx -= v * dt; phase += (v * dt) / 1.9; running(p, max(1.2, v), phase, -0.3); recorded(p2, 'point', min(0.42, max(0, (u - 0.7) / timeOf('point')))); aside(halt(p2, calls, t), calls); blend(p, p2, calls); }
    else { const k = min(1, 0.3 + (t - goes) / timeOf('start')), before = min(1, 0.3 + (t - dt - goes) / timeOf('start')); gx -= max(0, gone('start', k) - gone('start', before)); recorded(p2, 'start', k); recorded(p, 'point', 0.42); aside(halt(p, 1 - soft((t - goes) / 0.3), t), 1 - soft((t - goes) / 0.3)); blend(p, p2, soft((t - goes) / 0.25)); }
    const turn = new Quaternion().setFromAxisAngle(V(0, 1, 0), PI / 2 - 0.06), root = V(gx, 0, GZ); extra.palm = calls * (t < goes ? 1 : 0); extra.grip = [0.6 - 0.55 * extra.palm, 0.7]; extra.breath = sin(t * 8);
    extra.look.set(0, 1.6, 0).sub(root).applyQuaternion(turn.clone().invert()); if (u < dt * 1.5) { gBones.reset(); gear.reset(); } gBones.solve(p, extra, root, turn, dt); gear.update(dt);
  };

  // ---- the camera breaks free of the body ----
  const G0 = filmAt(glassAt), G1 = filmAt(glassAt + 0.25), S = { roll: G0 + 0.15, rolled: G0 + 2.7, back: G0 + 2.75, behind: G0 + 3.65, ahead: G0 + 5.15, logo: G0 + 5.0, set: G0 + 6.75, again: G1 };
  /** Right, up, ahead in metres; turn, nod and tilt in degrees; width of the picture (0 keeps the body's) and how far the eyes let go of the body, 0 to 1. */
  type Wild = [number, number, number, number, number, number, number, number];
  const wild: Key<Wild>[] = [[0, 1, [0, 0, 0, 0, 0, -9, 0, 0]], [3.4, 1.8, [0, 0, 0, 0, 0, 7, 0, 0]], [T.right, 1.6, [0.05, 0.10, 0.10, 0, -3, -5, -14, 0]], [T.left, 1.4, [-0.05, 0.10, 0.10, 0, -3, 6, -14, 0]], [T.sit + 0.2, 1.3, [0, 0, 0, 0, 0, -13, 0, 0]], [T.sit + 1.9, 1.3, [0, 0, 0, 0, 0, 0, 0, 0]],
    [T.turn, 1.4, [0.03, -0.02, 0, 0, 5, -7, 0, 0]], [T.wave + 1.4, 2.2, [-0.05, -0.03, 0.02, 0, 5, 9, -4, 0]], [T.burst - 0.05, 1.4, [0, -0.02, 0.05, 0, 4, -4, -12, 0]], [T.burst + 0.14, 0.17, [0, 0.03, -0.1, 0, 3, 7, 20, 0]], [T.alarm - 0.1, 1.6, [0, 0, 0, 0, 0, 0, 0, 0]],
    [T.guard + 0.1, 0.45, [0, 0, 0, 0, 0, -11, 0, 0]], [T.guard + 1.2, 0.9, [0.05, 0, 0.1, 0, 0, -4, -6, 0]], [T.whip + 0.2, 0.35, [0, 0, 0, 0, 0, 20, 8, 0]], [T.whip + 0.8, 0.6, [0, -0.06, 0, 0, 0, -9, 10, 0]], [T.whip + 1.5, 0.7, [0, -0.1, 0, 0, 0, 8, 14, 0]], [G0 - 0.1, 0.8, [0, -0.05, 0.03, 0, 0, -6, 4, 0]],
    [S.rolled, 2.2, [0, 0.08, 0.18, 0, 0, 0, -20, 1]], [S.behind, 0.9, [0.1, 0.0, 0.35, 0, 0, -13, -52, 1]], [S.ahead, 1.4, [-0.05, -0.1, 0.0, 0, 0, 10, -66, 1]], [S.ahead + 0.8, 0.85, [-0.7, 0.02, 0.2, 0, 0, -10, -34, 1]], [S.again - 0.2, S.again - S.ahead - 1.1, [0.6, 0.12, 0.7, 0, 0, 6, -40, 1]], [S.again + 0.28, 0.42, [0, 0, 0, 0, -16, 24, 6, 0.35]], [S.again + 0.8, 0.5, [0, 0, 0, 0, 0, 0, 0, 0]]];
  /** Middle of the name, seen from where the body's eyes are. */
  const NAME = V(0, 0.3, -3.95), away0 = V(), qa = new Quaternion(), Y = V(0, 1, 0), Z = V(0, 0, 1);
  const paths: number[][] = [];
  const free = (s: Shot, t: number): Shot => {
    const w = along(wild, t), let_ = w[7], turnedOnce = 360 * soft((t - S.roll) / (S.rolled - S.roll)), round = 180 * soft((t - S.back) / (S.behind - S.back)) + 8 * sin((t - S.behind) * 1.3) * soft((t - S.behind) / 0.8) * (1 - soft((t - S.ahead) / 0.6)) + 180 * soft((t - S.ahead) / 0.85);
    const flat = qa.setFromAxisAngle(X, 0.02).clone(), look = s.look.clone().slerp(flat, let_), eye = s.eye.clone().add(away0.set(w[0], w[1], -w[2]).applyQuaternion(let_ > 0.5 ? flat : look));
    // The corkscrew: the head goes round in a small circle while it turns over.
    if (t > S.roll && t < S.rolled) { const a = turnedOnce * RAD, k = sin(PI * (t - S.roll) / (S.rolled - S.roll)); eye.x += 0.2 * sin(a) * k; eye.y += 0.16 * (1 - cos(a)) * k; }
    // Then the eyes hold on to the name, from wherever they are.
    const at = NAME.clone().add(s.eye).sub(eye), k = soft((t - S.ahead) / 0.85) * (1 - soft((t - S.again + 0.25) / 0.3)); const aimYaw = Math.atan2(-at.x, -at.z) * k, aimNod = Math.atan2(at.y, Math.hypot(at.x, at.z)) * k;
    // Looking back they hold on to the guard's face.
    const face = V(RUNX + 0.5, 1.42, s.eye.z + 3.7).sub(eye), kb = soft((t - S.back - 0.25) / 0.6) * (1 - soft((t - S.ahead) / 0.5)), backNod = Math.atan2(face.y, Math.hypot(face.x, face.z)) * kb, backYaw = Math.atan2(face.x, face.z) * kb;
    look.premultiply(new Quaternion().setFromAxisAngle(Y, -(round % 360) * RAD + w[3] * RAD + aimYaw + backYaw)).multiply(new Quaternion().setFromAxisAngle(X, w[4] * RAD + aimNod + backNod - 0.05 * sin(PI * min(1, max(0, round / 360))) * let_)).multiply(new Quaternion().setFromAxisAngle(Z, (w[5] + turnedOnce) * RAD));
    // Hard hits shake the head.
    let shake = 0; for (const [when, much, fade] of [[T.burst, 1.4, 0.35], [T.alarm, 0.5, 0.2], [G0, 3.2, 0.3], [S.set, 0.5, 0.25], [S.again + 0.1, 1.6, 0.3], [filmAt(landAt), 2.4, 0.3]] as const) if (t >= when) shake += much * exp(-(t - when) / fade);
    look.multiply(new Quaternion().setFromAxisAngle(X, shake * RAD * sin(t * 97))).multiply(new Quaternion().setFromAxisAngle(Z, shake * RAD * 1.3 * sin(t * 71 + 1)));
    const wide = t > T.whip && let_ > 0 ? s.fov + (104 + w[6] - s.fov) * let_ : s.fov + w[6];
    return { ...s, eye, look, fov: max(30, min(118, wide)) };
  };
  /** While nobody looks, the guard has come after us; he reaches out as the glass flies. */
  let chaseWas = -1;
  const after = (t: number) => {
    const now = simAt(t), i = min(ways.length - 1, floor(now * 120)), dt = chaseWas < 0 ? 1 / FPS : max(1e-4, now - chaseWas), s = min(ways[i], ways[min(ways.length - 1, i + 1)]) - 3.7, speed = 9.6;
    running(p, speed, s / strideLength(speed), 0.5); const k = soft((now - glassAt + 0.25) / 0.3); for (const [o, d] of [[9, V(0.22, -0.18, -1)], [12, V(-0.12, 0.12, -1)], [15, V(-0.1, -0.05, -1)]] as const) { const v = V(p[o], p[o + 1], p[o + 2]).lerp(d.normalize(), k).normalize(); p[o] = v.x; p[o + 1] = v.y; p[o + 2] = v.z; }
    extra.palm = 0; extra.grip = [0.8, 0.8 - 0.7 * k]; extra.breath = 0; const root = V(RUNX + 0.5, 0, -s); extra.look.copy(run[i].eye).sub(root); if (chaseWas < 0) { gBones.reset(); gear.reset(); } gBones.solve(p, extra, root, new Quaternion(), dt); gear.update(dt); chaseWas = now;
  };

  // ---- all of it ----
  const end = filmAt(landAt + 0.78 + 1.55), frames = floor(end * FPS), cam: number[][] = [], data: number[] = [], seen: number[] = [];
  let last: Shot | null = null;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS; let s: Shot;
    if (t < runFrom) s = last = lie(t); else { s = dash(t); const k = soft((t - runFrom) / 0.3); if (k < 1 && last) { const l = lie(t), e = between(l, s, k); e.look.copy(l.look).slerp(s.look, k); s = e; } }
    if (t < T.whip + 1.25) patrol(t, 1 / FPS); else after(t);
    seen.push((t > T.guard - 0.8 && t < T.whip + 1.2) || (t > S.back - 0.1 && t < S.ahead + 0.9) ? 1 : 0); paths.push([s.eye.x, s.eye.y, s.eye.z]); if (t > G0 - 0.05 && t < S.again + 0.1) { s = { ...s, bones: [...s.bones] }; float(s, t); } s = free(s, t);
    if ((t > G0 + 0.3 && t < S.back + 0.25) || (t > T.hands + 0.15 && t < T.hands + 1.6)) {
      // The same gap as the eye sees it, in hundredths of the picture's width.
      const inv = s.look.clone().invert(), k = 0.5 / Math.tan(s.fov * RAD / 2), see = (l: number) => [1, 2, 3, 4].flatMap((n) => { const [p, q] = [`f${n}2`, `f${n}t`].map((b) => V().setFromMatrixPosition((t < runFrom ? limbOf(arms[l].real) : list[l]).bones.get(b)!.matrixWorld)); return [0, 0.35, 0.7, 1].map((u) => p.clone().lerp(q, u).sub(s.eye).applyQuaternion(inv)).filter((v) => v.z < -0.05).map((v) => [v.x / -v.z * k, v.y / -v.z * k]); });
      let near = 9; const L = see(0), R = see(1); for (const p of L) for (const q of R) near = min(near, Math.hypot(p[0] - q[0], p[1] - q[1])); if (near < 9) shown.push(`${f}:${(near * 100).toFixed(1)}`);
    }
    if (t > G0 - 0.05 && t < S.again + 0.1) { const ahead = V(0, 0, -1).applyQuaternion(s.look); sharp[f] = [0, 1].map((k) => ['f11', 'f20', 'hand'].reduce((n, name) => n + V().setFromMatrixPosition(list[k].bones.get(name)!.matrixWorld).sub(s.eye).dot(ahead) / 3, 0)); }
    cam.push([s.eye.x, s.eye.y, s.eye.z, s.look.x, s.look.y, s.look.z, s.look.w, s.fov]);
    for (const l of [...s.bones, grab(gLimb)]) data.push(...l);
  }
  const energy = Array.from({ length: frames }, (_, f) => { const t = f / FPS; return +(0.22 * soft((t - T.hands - 0.6) / 1.6) + 0.35 * soft((t - T.fist) / 0.6) + 1.2 * soft((t - T.burst + 0.05) / 0.14) * exp(-max(0, t - T.burst - 0.1) * 0.75) - 0.42 * soft((t - T.alarm) / 1)).toFixed(4); });
  const info = {
    fps: FPS, frames, cam, paths, sharp: sharp.map((v) => v.map((x) => +x.toFixed(4))), wild: S, name: NAME.toArray(), energy, guardSeen: seen, marks: T, runFrom, glass: { film: filmAt(glassAt), sim: glassAt, at: GLASS, x: RUNX }, sim: Array.from({ length: frames }, (_, f) => +simAt(f / FPS).toFixed(5)), land: { film: filmAt(landAt), sim: landAt }, roof: ROOF, door: { x: DOOR, z: GZ },
    heard: heard.map((h) => ({ film: +filmAt(h.t).toFixed(3), what: h.what })), bones: [...skeletons.map(([n, l]) => ({ name: n, bones: l.meshes[0].skeleton.bones.map((x) => x.name) })), { name: 'guard', bones: gLimb.meshes[0].skeleton.bones.map((x) => x.name) }],
  };
  const deep = touching.filter((r) => r[0] > 1.3 && r[0] < T.sit + 2.2), worst = (i: number) => max(...deep.map((r) => r[i])).toFixed(4), mean = (i: number) => (deep.reduce((a, r) => a + r[i], 0) / deep.length).toFixed(4);
  console.log('in the bed at most, per finger (m)', [4, 5, 6, 7, 8].map(worst).join(' '), 'on average', [4, 5, 6, 7, 8].map(mean).join(' '), 'wrist over it', min(...deep.map((r) => r[2])).toFixed(3), 'elbow', min(...deep.map((r) => r[3])).toFixed(3));
  console.log('deepest moments', deep.filter((r) => max(...r.slice(4)) > 0.004).map((r) => `${r[0].toFixed(2)}${r[1] > 0 ? 'R' : 'L'}:${r.slice(4).map((x) => (x * 1000).toFixed(0)).join('/')}`).slice(0, 60).join('  '));
  mkdirSync('art/build', { recursive: true }); writeFileSync('art/build/film.json', JSON.stringify(info)); writeFileSync('art/build/film.bin', new Uint8Array(new Float32Array(data).buffer));
  console.log('between the hands (cm)', gaps.slice(0, 80).join(' '), 'seen', shown.join(' '));
  console.log(`${frames} pictures, ${(frames / FPS).toFixed(1)} s, glass ${info.glass.film.toFixed(2)}, lands ${info.land.film.toFixed(2)}, again ${G1.toFixed(2)}`, JSON.stringify(info.heard));
}, 60000);
