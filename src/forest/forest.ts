import { rainPool } from '../game/water';
import { Group, Matrix4, Mesh, type Scene } from 'three/webgpu';
import type { Course } from '../sim/course';
import type { Runner } from '../sim/runner';
import type { Box } from '../sim/types';
import type { View } from '../game/camera';
import { layer } from '../game/layers';
import { moverVelocity } from '../game/metal';
import type { Areas } from '../game/areas';
import type { Stunts } from '../game/stunts';
import { T3, shared } from '../game/surface';
import { sky } from '../game/weather';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BikeShow } from '../bike/show';
import { Saddle } from '../bike/saddle';
import { STAND } from '../bike/track';
import { loadForest, type ForestArt } from './art';
import { Falls } from './falls';
import { Moments } from './moments';
import { Lanterns } from './lanterns';
import { Life } from './life';
import { Growth, hanging, trunk } from './grow';
import { Land } from './land';
import { barkMatter, groundMatter, leafMatter } from './matter';
import { Shape, chance } from './shape';

const T3_time = () => shared.time.value as number;
/** How far the forest is grown ahead of the eyes and kept behind them. */
const AHEAD = 232, BACK = 46;

/** Everything one sees in the forest. */
export class Forest {
  readonly group = new Group();
  private land: Land; private growth: Growth; readonly falls: Falls; private shape!: Shape; private seen: Box[] | null = null;
  puddle(x: number, s: number) { if (!this.shape) return 0; const u = x - this.shape.mid(s), wide = this.shape.dirt(s) ? 3.7 : 2.2; return Math.max(this.shape.puddle(u, s), Math.abs(u) < wide ? 0.55 * rainPool(x, s) : 0); }
  readonly bike: BikeShow; readonly saddle: Saddle; readonly life: Life; private lanterns: Lanterns; readonly moments: Moments;
  private tree: Mesh; private creeper: Mesh; private was = T3.uniform(new Matrix4()); private turn = new Matrix4();
  static async load(progress: (part: number) => void) { return loadForest(progress); }

  constructor(scene: Scene, art: ForestArt, private stunts: Stunts, private areas: Areas) {
    this.group.name = 'forest'; scene.add(this.group); this.bike = new BikeShow(this.group as unknown as Scene, art.bike); this.saddle = new Saddle(this.bike);
    this.land = new Land(this.group, groundMatter(art)); this.growth = new Growth(this.group, art); this.falls = new Falls(this.group, art); this.life = new Life(this.group); this.moments = new Moments(this.group, art); this.moments.onDust = (...at) => this.stunts.puff(...at); this.lanterns = new Lanterns(this.group, art, () => this.shape);
    // The dead giant that tips over the gorge. It stands on its lower end and falls away from the runner.
    const bark = barkMatter(art, true); bark.mrtNode = moverVelocity(this.was);
    const parts = [trunk(22, 30, 0.1).rotateZ(Math.PI / 2).translate(0, 0.5, 0).scale(3.5, 16.6, 1.7).translate(0, -0.2, -0.76)]; bark.side = 2;
    // Dead limbs on its sides and underneath, and splinters where the top has broken off.
    for (let k = 0; k < 15; k++) { const r = (i: number) => chance(k, i + 60), side = k % 2 ? 1 : -1, y = 5 + 10.5 * r(1), long = 1.2 + 2.8 * r(2), thick = 0.16 + 0.2 * r(3); parts.push(trunk(7, 5, 0.12, 0, 0.35).translate(0.5, 0, 0).scale(long, thick, thick).rotateZ(0.35 + 0.6 * r(4)).rotateY(-(0.25 + 1.0 * r(5))).scale(side, 1, 1).translate(side * 1.35, y, -0.95)); }
    for (let k = 0; k < 16; k++) { const r = (i: number) => chance(k, i + 80), a = (k / 16) * 6.283; parts.push(trunk(5, 3, 0.1, 0, 0.12).rotateZ(Math.PI / 2).translate(0, 0.5, 0).scale(0.42, 0.7 + 1.5 * r(1), 0.3).translate(Math.cos(a) * 1.25, 16.1, -0.76 + Math.sin(a) * 0.55 - 0.05)); }
    this.tree = new Mesh(mergeGeometries(parts), bark);
    this.tree.castShadow = this.tree.receiveShadow = true; this.tree.frustumCulled = false; this.tree.matrixAutoUpdate = false; layer(this.tree, 'large'); this.group.add(this.tree);
    // Leaves on the vine one swings on. They bend with it and make room for the hands.
    const leaves = leafMatter(art, T3.float(1).greaterThan(0)), p = T3.positionGeometry, { ropeShape } = areas, down = p.y.negate().mul(ropeShape.x), loose = down.sub(ropeShape.y).max(0), free = T3.smoothstep(0.25, 0.75, T3.abs(down.sub(ropeShape.y.add(0.35))));
    leaves.positionNode = T3.vec3(p.x.mul(free), p.y, p.z.mul(free).add(loose.mul(loose).mul(ropeShape.z))); this.creeper = new Mesh(hanging(16, 0.3), leaves); this.creeper.castShadow = true; this.creeper.frustumCulled = false; layer(this.creeper, 'small'); this.group.add(this.creeper);
  }

  /** The waters of the wood that was prepared come at the last moment, in the dark: they are made in one go. */
  arrive() { if (this.seen) this.falls.update(this.shape, true); }
  moved(shift: number) { this.life.shift(shift); this.moments.moved(shift); }
  reset() { this.land.reset(); this.growth.reset(); this.falls.reset(); this.life.reset(); this.moments.reset(); this.saddle.reset(); this.seen = null; }
  get counts() { return `${this.growth.counts} strips ${this.land.list.length} ${this.growth.table} slow ${this.slowest.toFixed(1)} water ${this.wet.toFixed(1)}`; }
  private cleared: Box[] | null = null;
  private wet = 0;
  private slowest = 0;
  /** Grows the wood another run will come into, a little in every picture, while nobody sees it. */
  prepare(course: Course, s: number) {
    if (this.cleared !== course.boxes && this.seen !== course.boxes) { const t = performance.now(); this.reset(); this.cleared = course.boxes; console.info(`T reset ${performance.now() - t}`); return; }
    if (this.seen !== course.boxes) { const t = performance.now(); this.seen = course.boxes; this.shape = new Shape(course); console.info(`T shape ${performance.now() - t}`); return; }
    if (this.growth.step()) return; const k = this.land.update(course, this.shape, s, BACK, AHEAD, false); if (k !== null) this.growth.plant(k, course, this.shape, false);
  }

  update(course: Course, s: number, x: number, originS: number, view: { x: number; s: number }) {
    const fresh = this.seen === null;
    if (this.seen !== course.boxes) { this.seen = course.boxes; this.shape = new Shape(course); const t = performance.now(); this.falls.update(this.shape, fresh); if (!fresh) this.wet = Math.max(this.wet, performance.now() - t); }
    const t0 = performance.now(); this.falls.step(); this.wet = Math.max(this.wet, performance.now() - t0);
    // At the start everything at once, afterwards one strip in one picture.
    for (let grown = false; ; grown = true) { if (!fresh && this.growth.step()) break; const t = performance.now(), k = this.land.update(course, this.shape, s, BACK, AHEAD, fresh); if (k !== null) { this.growth.plant(k, course, this.shape, fresh); if (!fresh) this.slowest = Math.max(this.slowest, performance.now() - t); } if (k === null || !fresh) { if (k !== null || grown) this.growth.drop(this.land.list); break; } }
    this.land.place(originS); this.falls.place(originS); this.growth.show(s, x, originS, view);
  }

  /** Sets the bike: the one that is ridden, or the next one that waits. Must come before the eyes. */
  ride(course: Course, r: Runner, originS: number, dt: number) {
    const own = r.dirt, gone = !own || r.s > own.s0 + own.track.length + 40, next = course.tracks.find((d) => !d.used && d.s0 + STAND < r.s + 170); if (!gone) this.bike.update(r, originS, dt); else if (next) this.bike.waits(next.s0, next.y0, STAND, originS); else this.bike.dark();
  }

  /** The forest is entered or left. */
  wake(on: boolean) { this.lanterns.wake(on); if (!on) this.bike.dark(); }
  /** What is to be heard here. */
  readonly heard = { fall: 0, river: 0, pan: 0, dark: 0, cave: 0 };
  /** The runner goes through a curtain of water. */
  onDrench: () => void = () => {};
  private through = 0;
  private listen(view: View) {
    const h = this.heard; let sum = 0, side = 0, wet = 0; for (const l of this.falls.loud) { const d = Math.hypot(l.x - view.x, (l.y - view.y) * 0.6, l.s - view.s), k = l.big / (1 + (d / 11) ** 2); sum += k; side += k * (l.x - view.x) / (4 + d); wet += Math.min(1, l.big * 2) / (1 + (d / 16) ** 2); }
    h.fall = Math.min(1, sum); h.pan = sum ? Math.max(-1, Math.min(1, side / sum)) : 0; h.river = Math.min(1, wet); h.dark = Math.min(1, Math.max(0, (sky.lights.value - 0.3) / 0.5));
    h.cave = this.shape.caves.reduce((k, c) => Math.max(k, Math.min(1, (view.s - c.a) / 2, (c.b - view.s) / 2)), 0);
    for (const c of this.falls.curtains) if (this.through < c.s && view.s >= c.s && view.s - this.through < 3 && Math.abs(view.x - c.x) < c.wide && view.y < c.y) this.onDrench(); this.through = view.s;
  }

  play(course: Course, r: Runner, view: View, originS: number, dt: number) {
    const b = course.boxes.find((q) => q.look === 'panel' && q.s1 > view.s - 20); this.tree.visible = !!b && b.s0 < view.s + 170;
    if (b) { const at = (s: number, out: Matrix4) => out.makeTranslation(0, b.y1 - 0.12, originS - b.s0).multiply(this.turn.makeRotationX(-this.stunts.tipped(b, s))); at(view.s - r.vs * dt, this.was.value); at(view.s, this.tree.matrix); }
    const { rope } = this.areas, c = this.creeper; c.visible = rope.visible; c.position.copy(rope.position); c.rotation.copy(rope.rotation); c.scale.copy(rope.scale);
    this.moments.update(course, this.shape, view, r.vs * dt, originS); this.life.update(course, view, originS, T3_time(), dt); this.lanterns.update(course, view.s, originS, dt); this.listen(view);
  }
  showAll() { this.bike.showAll(); this.moments.showAll(); this.tree.visible = this.creeper.visible = true; this.falls.showAll(); this.lanterns.showAll(); }
}
