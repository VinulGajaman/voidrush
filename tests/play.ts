import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Skeleton, SkinnedMesh, Texture, Vector3 } from 'three/webgpu';
import type { Art } from '../src/game/assets';
import type { Limbs } from '../src/game/apart';
import { Body } from '../src/game/body';
import { Head, type View } from '../src/game/camera';
import type { Shape } from '../src/game/grasp';
import { Seat } from '../src/car/seat';
import type { Show } from '../src/car/show';
import { COLUMN } from '../src/car/column';
import { PARK } from '../src/car/road';
import { SIT } from '../src/car/car';
import type { Drive } from '../src/car/drive';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import { STEP } from '../src/sim/tuning';

// @ts-expect-error node is only there in tests
const { readFileSync } = await import('node:fs');
/** The real joints of a model file, without its surface. */
export function bones(name: string) {
  const b = readFileSync(`public/art/${name}.glb`), length = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + length)), start = 28 + length;
  const skin = j.skins[0], a = j.accessors[skin.inverseBindMatrices], v = j.bufferViews[a.bufferView], at = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const inverse = skin.joints.map((_: number, i: number) => new Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => b.readFloatLE(at + (i * 16 + k) * 4))));
  const g = new BufferGeometry();
  for (const n of ['position', 'normal']) g.setAttribute(n, new Float32BufferAttribute([0, 0, 0], 3));
  g.setIndex([0, 0, 0]);
  const m = new MeshStandardMaterial(); m.name = name === 'legs' ? 'kit_upper' : 'skin';
  const mesh = new SkinnedMesh(g, m);
  mesh.bind(new Skeleton(skin.joints.map((n: number) => Object.assign(new Bone(), { name: j.nodes[n].name })), inverse), new Matrix4());
  return new Group().add(mesh);
}
const file = (name: string): ArrayBuffer => { const b = readFileSync(`public/art/${name}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

/** The car as the hands and eyes need it, without its surface: see `place`, `panel` and `spot` in src/car/show.ts. */
class Stand {
  body = new Group(); stage = new Group(); door = new Group(); steer = new Group(); out = false; eyeSide = 1;
  constructor() { const j = readFileSync('public/art/car.glb'), n = j.readUInt32LE(12), d = JSON.parse(j.toString('utf8', 20, 20 + n)).nodes.find((o: { name: string }) => o.name === 'doorL'); if (d?.translation) this.door.position.fromArray(d.translation); }
  get hinge() { return this.door.quaternion; }
  panel(o: Vector3, x: number, y: number, z: number) { return this.spot(o.set(x, y, z).sub(this.door.position).applyQuaternion(this.door.quaternion).add(this.door.position), o.x, o.y, o.z); }
  spot(o: Vector3, x: number, y: number, z: number) { return o.set(x, y, z).applyQuaternion(this.body.quaternion).add(this.body.position).add(this.stage.position); }
  place(r: Runner) {
    const ride = r.ride, drive: Drive | null = r.drive, { body } = this; if (ride) this.stage.position.set(0, ride.y0, -ride.s0);
    if (!drive) { body.position.set(PARK.x, 0, -PARK.s); body.quaternion.identity(); this.door.quaternion.identity(); return; }
    body.quaternion.copy(drive.car.q); body.position.copy(drive.car.p).add(new Vector3(0, -SIT, 0).applyQuaternion(body.quaternion));
    const d = drive.door, k = d * d * (3 - 2 * d); this.door.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.42 * k).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -1.12 * k));
    this.steer.quaternion.setFromAxisAngle(COLUMN, -1.3 * Math.tanh(drive.wheel / 1.3));
  }
}
export interface ArmSeen { side: -1 | 1; root: Vector3; limbs: Limbs; now: Quaternion; grip: number; ease: number; touching: Shape | null; wrist: Vector3; real: { joints(): number[][]; gaps(s: Shape): number[][]; upper: number; fore: number } }
export interface Seen { r: Runner; arms: ArmSeen[]; head: Head; camera: PerspectiveCamera; i: number; trunk: { chest: Quaternion } }
/** Plays areas by itself at 60 pictures a second and shows every one to `see`. */
export function play(only: string[], o: { speed?: number; seed?: number; seconds?: number; habit?: '' | 'dive' | 'flip'; until?: (r: Runner) => boolean }, see: (s: Seen) => void) {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 }, art = { arms: bones('arms'), legs: bones('legs'), suit: bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const speed = o.speed ?? 11, course = new Course(o.seed ?? 3, { speed, only }), r = new Runner(course), bot = new Bot(course), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
  const stand = new Stand(), seat = new Seat(stand as unknown as Show, file('wheel.bin'), file('door.bin')), body = new Body(new Scene(), art, seat); seat.shots = false; head.seat = seat;
  if (o.habit) bot.habit = o.habit; r.fixedCruise = r.vs = speed;
  const { arms, trunk } = body as unknown as Seen;
  for (let i = 0; i < (o.seconds ?? 16) * 60 && r.mode !== 'dead' && !o.until?.(r); i++) {
    for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
    for (const e of r.events.splice(0)) head.event(e);
    Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle }); stand.place(r);
    head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0); body.update(r, view, head, 0, 2 * STEP);
    see({ r, arms, head, camera, i, trunk });
  }
}
