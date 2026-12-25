import { calm } from '../game/calm';
import { power } from '../game/power';
import { BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Quaternion, Vector3, type Material, type Object3D } from 'three/webgpu';
import { W } from '../sim/pieces';
import type { Course, Placed } from '../sim/course';
import type { Box } from '../sim/types';
import { LAYER, layer } from '../game/layers';
import { SUN } from '../game/weather';
import type { ForestArt } from './art';
import { LONG } from './land';
import { barkMatter, from, leafMatter, plantMatter, thingMatter, until } from './matter';
import { Shape, chance, soft, step01 } from './shape';

/** One kind of thing that stands in the forest: how it looks near and far, and between which distances one becomes the other. */
interface Kind { near: InstancedMesh[]; far: InstancedMesh[]; swap: number; end: number; band: number; back: number }
/** What stands on one strip of ground, by kind: matrices in a row, and where each thing is. */
interface Plot { kinds: Map<string, { m: number[]; at: number[] }> }
/** For checks: &hide=<part of a name>,… leaves things out. */
const HIDE = new URLSearchParams(globalThis.location?.search).get('hide')?.split(',');
const UP = new Vector3(0, 1, 0), r3 = (v: number) => chance(v, 9);

/** A tree trunk lying on its side along x, one metre long and one thick each way; it gets its size when it is placed. */
export function trunk(sides = 16, rings = 13, uneven = 0.1, hollow = 0, tip = 0.88) {
  const p: number[] = [], n: number[] = [], u: number[] = [], look: number[] = [], index: number[] = [];
  const skin = (r0: number, into: number, back: boolean) => {
    const first = p.length / 3;
    for (let k = 0; k <= rings; k++) for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2, x = k / rings, w = (j % sides) / sides, bow = back || hollow ? 0 : Math.sin(x * 3.1 + 0.4) * 0.16 - 0.1, r = r0 * (hollow ? 1 : 1.04 + (tip - 1.04) * x) * (1 + uneven * (Math.sin(w * 6.283 * 3 + x * 5) * 0.5 + Math.sin(w * 6.283 * 5 + x * 11 + into) * 0.3 + (soft(x * 9 + into, w * 7) - 0.5) * 0.9 * Math.min(1, w * 6, (1 - w) * 6)));
      p.push(x - 0.5, Math.cos(a) * r + bow * 0.5, Math.sin(a) * r + bow); n.push(0, Math.cos(a) * (back ? -1 : 1), Math.sin(a) * (back ? -1 : 1)); u.push(w * 3 + (j === sides ? 3 : 0), x * 10); look.push(back ? 90 : 235, 0, 0, back ? 0 : 255);
    }
    for (let k = 0; k < rings; k++) for (let j = 0; j < sides; j++) { const a = first + k * (sides + 1) + j, b = a + 1, c = a + sides + 1, d = c + 1; if (back) index.push(a, b, d, a, d, c); else index.push(a, d, b, a, c, d); }
    return first;
  };
  const a = skin(0.5, 0, false);
  // The broken ends.
  if (!hollow) for (const [ring, out] of [[0, -1], [rings, 1]] as const) {
    const c = p.length / 3; p.push(ring / rings - 0.5 + out * 0.004, 0, 0); n.push(out, 0, 0); u.push(0.5, 0.5); look.push(150, 0, 0, 0);
    for (let j = 0; j <= sides; j++) { const q = (a + ring * (sides + 1) + j) * 3; p.push(p[q], p[q + 1], p[q + 2]); n.push(out, 0, 0); u.push(0.5 + p[q + 1], 0.5 + p[q + 2]); look.push(150, 0, 0, 0); }
    for (let j = 0; j < sides; j++) if (out > 0) index.push(c, c + 1 + j + 1, c + 1 + j); else index.push(c, c + 1 + j, c + 1 + j + 1);
  } else {
    const b = skin(hollow, 3, true);
    for (const [ring, out] of [[0, -1], [rings, 1]] as const) for (let j = 0; j < sides; j++) { const i = a + ring * (sides + 1) + j, o = b + ring * (sides + 1) + j; if (out > 0) index.push(i, o, i + 1, i + 1, o, o + 1); else index.push(i, i + 1, o, i + 1, o + 1, o); }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2)); g.setAttribute('look', new BufferAttribute(new Uint8Array(look), 4, true)); g.setIndex(index); return g;
}

/** A tree that has grown in a bow from its foot at x = 1 over the way and a little beyond the middle. Height and reach are 1. */
function bow(kind: number, sides = 9, rings = 26) {
  const p: number[] = [], n: number[] = [], u: number[] = [], look: number[] = [], index: number[] = [], X = 6.2, Y = 7, q = (i: number) => chance(kind, i + 3);
  const at = (t: number) => { const w = t * 1.98 + 0.03; return new Vector3(X * (Math.cos(w) * 0.99 + 0.035 * Math.sin(t * 8 + kind * 2) * t), (Y + 0.5) * Math.sin(Math.min(w, 1.72)) ** 0.82 - 0.5 + 0.12 * Math.sin(t * 11 + kind), (q(1) - 0.5) * 2.2 * t * t + 0.22 * Math.sin(t * 6 + kind * 3)); };
  let long = 0, was = at(0), side = new Vector3(0, 0, 1); const thick = 0.22 + 0.06 * q(2);
  for (let k = 0; k <= rings; k++) {
    const t = k / rings, c = at(t), way = at(t + 0.01).sub(at(t - 0.01)).normalize(); long += c.distanceTo(was); was = c; side = side.addScaledVector(way, -side.dot(way)).normalize(); const out = new Vector3().crossVectors(way, side), r0 = thick * (1 - 0.72 * t) * (1 + 0.9 * Math.exp(-t * 26));
    for (let j = 0; j <= sides; j++) { const a = (j / sides) * 6.2832, r = r0 * (1 + 0.1 * Math.sin(a * 2 + t * 9 + kind) + 0.07 * Math.sin(a * 3 + t * 23)), nx = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(out, Math.sin(a)); p.push((c.x + nx.x * r) / X, (c.y + nx.y * r) / Y, c.z + nx.z * r); n.push(nx.x * X, nx.y * Y, nx.z); u.push(j / sides, long / 1.5); look.push(170 + 60 * Math.min(1, t * 4), 0, 0, 255); }
  }
  for (let k = 0; k < rings; k++) for (let j = 0; j < sides; j++) { const a = k * (sides + 1) + j, b = a + 1, c = a + sides + 1, d = c + 1; index.push(a, b, d, a, d, c); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2)); g.setAttribute('look', new BufferAttribute(new Uint8Array(look), 4, true)); g.setIndex(index); return g;
}

/** Two crossed strips with a climbing plant on them, one metre long, hanging down from 0. The picture repeats along them. */
export function hanging(parts = 5, wide = 0.42) {
  const p: number[] = [], n: number[] = [], u: number[] = [], look: number[] = [], index: number[] = [];
  for (const [ax, az] of [[1, 0], [0.2, 1]]) for (let k = 0; k < parts; k++) {
    const i = p.length / 3, cell = k % 2 ? 0.875 : 0.75; for (const [y, v] of [[-k / parts, 0.752], [-(k + 1) / parts, 0.998]]) for (const e of [-0.5, 0.5]) { p.push(e * wide * ax, y, e * wide * az); n.push(-az * 0.8, 0.6, ax * 0.8); u.push(cell + 0.002 + (e + 0.5) * 0.121, v); look.push(225, Math.round(-y * 90), Math.round(k * 40), 120); }
    index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2)); g.setAttribute('look', new BufferAttribute(new Uint8Array(look), 4, true)); g.setIndex(index); return g;
}

/** Everything that grows or lies on the ground. */
export class Growth {
  private kinds = new Map<string, Kind>(); private plots = new Map<number, Plot>();
  private m = new Matrix4(); private p = new Vector3(); private q = new Quaternion(); private k = new Vector3(); private e = new Vector3(); private q2 = new Quaternion();
  /** For checks: how many of each kind are drawn. */
  counts = '';

  constructor(parent: Object3D, art: ForestArt) {
    const made = new Map<string, Material>(), once = (key: string, make: () => Material) => { let m = made.get(key); if (!m) made.set(key, (m = make())); return m; };
    const mesh = (shape: string, m: Material, max: number, shadow: 'large' | 'small' | 'body' | null) => {
      const i = new InstancedMesh<BufferGeometry, Material>(typeof shape === 'string' ? art.shapes.get(shape)! : shape, m, max); i.count = 0; i.frustumCulled = false; i.receiveShadow = true; i.castShadow = !!shadow; if (shadow) layer(i, shadow); i.name = shape; parent.add(calm(i));
      // Only what is close enough to throw its shadow there is drawn into the shadow areas round the runner.
      if (shadow === 'large') { let all = 0; const o = i as unknown as { onBeforeShadow(...a: unknown[]): void; onAfterShadow(): void };
        o.onBeforeShadow = (_r, _o, _c, eye) => { all = i.count; const area = LAYER.shadows.indexOf((eye as { layers: { mask: number } }).layers.mask), n = area >= 0 && area < 2 ? (i.userData.casts as number[] | undefined)?.[area] : undefined; if (n !== undefined && all > 2) i.count = Math.min(all, Math.max(2, n)); };
        o.onAfterShadow = () => { i.count = all; }; }
      return i;
    };
    const tree = (name: string, whole: number, end: number, near: number, far: number) => {
      const swap = Math.round(whole * power.reach), b = 7 * power.reach, near1 = once(`nl${swap}`, () => leafMatter(art, until(swap - b, swap + b))), far1 = once(`fl${swap}${end}`, () => leafMatter(art, from(swap - b, swap + b).and(until(end - 25, end)))), bark = once(`nb${swap}`, () => barkMatter(art, false, until(swap - b, swap + b))), bark2 = once(`fb${swap}${end}`, () => barkMatter(art, false, from(swap - b, swap + b).and(until(end - 25, end))));
      this.kinds.set(name, { near: [mesh(`${name}_wood`, bark, near, 'small'), mesh(`${name}_leaf`, near1, near, 'small')], far: [mesh(`${name}_far_wood`, bark2, far, 'large'), mesh(`${name}_far_leaf`, far1, far, 'large')], swap, end, band: b, back: 30 });
    };
    for (const n of ['giant0', 'giant1']) tree(n, 32, 250, 36, 220);
    for (const n of ['fir0', 'fir1', 'maple0', 'maple1', 'snag']) tree(n, 24, 250, 46, 260);
    for (const n of ['young0', 'young1', 'bush0', 'bush1']) tree(n, 18, 170, 40, 260);
    const plain = (name: string, end: number, max: number, m: 'plant' | 'thing' | 'log', shadow: 'large' | 'small' | 'body' | null, whole = 0, far = 0) => {
      if (end < 40) end *= power.reach; const swap = whole * power.reach, cut = swap || end, keep = until(cut * 0.75, cut), make = m === 'plant' ? plantMatter : thingMatter, near = [mesh(name, once(`${m}${cut}`, () => make(art, keep)), max, shadow)];
      this.kinds.set(name, { near, far: far ? [mesh(`${name}_far`, once(`card${cut}${end}`, () => leafMatter(art, from(cut * 0.8, cut).and(until(end * 0.8, end)))), far, null)] : [], swap: swap || end, end, band: cut * 0.2, back: 5 });
    };
    plain('fern0', 85, 420, 'plant', 'body', 14.5, 1500); plain('fern1', 85, 330, 'plant', 'body', 11, 1500); plain('fern2', 20, 150, 'plant', null);
    for (const n of ['shrub0', 'shrub1']) plain(n, 34, 60, 'plant', 'small');
    for (const n of ['grass0', 'grass1']) plain(n, 15, 260, 'plant', null); for (const n of ['weed0', 'weed1']) plain(n, 16, 170, 'plant', null); plain('nettle', 18, 90, 'plant', null);
    for (const n of ['rock1', 'rock2', 'rock3', 'rock4', 'rock5', 'rock6']) plain(n, 140, 60, 'thing', 'large'); for (const n of ['stone0', 'stone1', 'stone2', 'stone3']) plain(n, 60, 90, 'thing', 'small');
    plain('boulder', 170, 90, 'thing', 'large'); plain('trunk', 90, 30, 'thing', 'large'); plain('stump', 80, 24, 'thing', 'large'); plain('roots', 40, 40, 'thing', 'small'); plain('sticks0', 22, 60, 'thing', null); plain('sticks1', 22, 60, 'thing', null);
    // Leaves by themselves, for the roof of the tree tunnel, and vines that hang down from anywhere: two strips across each other.
    art.shapes.set('crown', art.shapes.get('bush0_leaf')!); art.shapes.set('vine', hanging()); for (const [n, max] of [['crown', 460], ['vine', 220]] as const) this.kinds.set(n, { near: [mesh(n, once('l150', () => leafMatter(art, until(125, 150))), max, 'large')], far: [], swap: 150, end: 150, band: 0, back: 10 });
    // Logs belong to the course; they are always whole.
    art.shapes.set('log', trunk()); art.shapes.set('limb', trunk(9, 12, 0.16, 0, 0.22)); art.shapes.set('hollow', trunk(28, 26, 0.09, 0.36));
    for (let k = 0; k < 3; k++) art.shapes.set(`bow${k}`, bow(k)); const log = barkMatter(art, true); log.side = 2;
    for (const [n, max] of [['bow0', 40], ['bow1', 40], ['bow2', 40], ['log', 220], ['limb', 90], ['hollow', 4]] as const) this.kinds.set(n, { near: [mesh(n, log, max, 'large')], far: [], swap: 300, end: 300, band: 0, back: 20 });
  }

  /** For checks: what costs how many triangles, in thousands. */
  get table() { const t: [string, number][] = []; for (const kind of this.kinds.values()) for (const m of [...kind.near, ...kind.far]) if (m.visible) t.push([`${m.name}x${m.count}`, Math.round((m.geometry.index!.count / 3) * m.count / 1000)]); return t.sort((a, b) => b[1] - a[1]).slice(0, 26).map((v) => v.join(':')).join(' '); }
  private land!: Shape;
  private plot!: Plot; private s0 = 0;
  /** Puts one thing down. Its matrix counts from the beginning of the strip. */
  private put(kind: string, x: number, y: number, s: number, turn: number, size: number, tall = size, tilt = 0, deep = size) {
    this.q.setFromAxisAngle(UP, turn); if (tilt) this.q.premultiply(this.q2.setFromAxisAngle(this.e.set(Math.cos(turn * 3.1), 0, Math.sin(turn * 3.1)), tilt));
    this.store(kind, this.m.compose(this.p.set(x, y, this.s0 - s), this.q, this.k.set(size, tall, deep)), x, s);
  }
  private store(kind: string, m: Matrix4, x: number, s: number) { const mid = this.land.mid(s); m.elements[12] += mid; x += mid; let list = this.plot.kinds.get(kind); if (!list) this.plot.kinds.set(kind, (list = { m: [], at: [] })); list.m.push(...m.elements); list.at.push(x, s); }
  /** A log from one place to another. */
  private beam(a: [number, number, number], b: [number, number, number], thick: number, tall = thick, kind = 'log') {
    const from = this.p.set(a[0], a[1], this.s0 - a[2]).clone(), to = new Vector3(b[0], b[1], this.s0 - b[2]), way = to.sub(from), long = way.length(); this.q.setFromUnitVectors(this.e.set(1, 0, 0), way.normalize());
    this.store(kind, this.m.compose(from.addScaledVector(way, long / 2), this.q, this.k.set(long, tall, thick)), (a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
  }

  reset() { this.work.length = 0; this.plots.clear(); this.last = NaN; }
  drop(list: number[]) { for (const k of this.plots.keys()) if (!list.includes(k)) this.plots.delete(k); }

  /** Plants strip `k`. The same place always gets the same plants. */
  plant(k: number, course: Course, shape: Shape, atOnce: boolean) { this.land = shape; this.work.push(...this.stages(k, course, shape)); if (atOnce) while (this.step()); }
  /** Does the next piece of planting; false when there is none left. */
  step() { const job = this.work.shift(); if (!job) return false; job(); if (!this.work.length) this.last = NaN; return true; }
  private work: (() => void)[] = [];
  private stages(k: number, course: Course, shape: Shape): (() => void)[] {
    const s0 = k * LONG, s1 = s0 + LONG, plot: Plot = { kinds: new Map() }, on = (job: () => void) => () => { this.plot = plot; this.s0 = s0; job(); }; this.plots.set(k, plot);
    const passage = course.boxes.find((b) => b.pass === 'out' && b.look === 'wall'), boxes = course.boxes.filter((b) => b.look !== 'floor' && b.pass !== 'out'), near = boxes.filter((b) => b.s1 > s0 - 8 && b.s0 < s1 + 8), piece = (s: number): Placed | undefined => course.placed.find((p) => s >= p.s0 && s < p.s1);
    const inRock = (x: number, s: number, more: number) => !!passage && Math.abs(x) < (more > 0.4 ? 9.5 : 3) + more && s > passage.s0 - more && s < passage.s1 + more || near.some((b) => x > b.x0 - more - (b.x0 <= -W ? 2 : 0) && x < b.x1 + more + (b.x1 >= W ? 2 : 0) && s > b.s0 - more && s < b.s1 + more) || shape.caves.some((c) => s > c.a - more && s < c.b + more && Math.abs(x) < 9 + more);
    /** Goes over a grid of squares and leaves chance to decide in each. */
    const grid = (cell: number, from: number, to: number, id: number, each: (x: number, s: number, r: (n: number) => number) => void) => {
      const wide = Math.ceil(to / cell), rows = Math.round(LONG / cell);
      for (let i = 0; i < rows; i++) for (let j = -wide; j < wide; j++) { const a = Math.round(s0 / cell) + i, r = (n: number) => chance(a * 1.37 + id * 13.1 + n * 7.7, j * 2.11 + n * 3.3), s = s0 + (i + r(1)) * (LONG / rows), x = (j + r(2)) * cell; if (Math.abs(x) >= from && Math.abs(x) <= to) each(x, s, r); }
    };
    // Along a flight only low things grow where one flies, and nothing in the stream or in the rock.
    const valley = shape.valleyAt((s0 + s1) / 2, LONG / 2), barred = (x: number, s: number, more: number) => { const v = shape.valleyAt(s); if (!v) return 0; const r = s - v.s0; return Math.abs(x - v.route.river(r)) < 4.4 + more || v.route.solids.some((b) => b.kind !== 'log' && x > b.x0 - more && x < b.x1 + more && r > b.s0 - more && r < b.s1 + more) || v.route.falls.some((f) => Math.abs(r - f.s) < f.wide * 0.5 + 1.5 && (!f.side || (x * f.side > 14 && x * f.side < 22))) ? 2 : 1; };
    // The floor of a valley is seen from above and from far away: bushes, young trees and stones cover it, and boulders lie in its stream.
    const floor = () => { if (!valley) return; grid(2.5, 0, 26, 9, (x, s, r) => {
      const v = shape.valleyAt(s, -3); if (!v || s > v.b - 14) return; const c = Math.abs(x - v.route.river(s - v.s0)), size = 0.6 + 0.7 * r(4), y = shape.height(x, s), pick = r(3);
      if (v.route.solids.some((b) => b.kind !== 'log' && x > b.x0 - 1 && x < b.x1 + 1 && s - v.s0 > b.s0 - 1 && s - v.s0 < b.s1 + 1)) return;
      if (c < 5) { if (pick < 0.3) this.put(r(5) < 0.35 ? 'boulder' : `rock${1 + Math.floor(r(6) * 6)}`, x, y - 0.2, s, r(7) * 6.28, size * 1.15, size * (0.9 + 0.5 * r(8)), (r(9) - 0.5) * 0.5); return; }
      const bare = shape.bareness(v, x, s); if (pick < 0.1 + 0.3 * bare) this.put(r(5) < 0.3 ? 'boulder' : `rock${1 + Math.floor(r(6) * 6)}`, x, y - 0.3 * size, s, r(7) * 6.28, size * 1.3, size * 1.2, (r(9) - 0.5) * 0.5);
      else if (pick < 0.8 - 0.35 * bare) this.put(r(5) < 0.3 ? 'bush0' : r(5) < 0.72 ? 'bush1' : 'young1', x, y - 0.2, s, r(6) * 6.28, 0.6 + 0.6 * r(7));
    }); };
    const inGorge = (x: number, s: number) => { const g = shape.gorgeAt(s, 7); return g ? { g, y: shape.height(x, s) } : null; };
    // Trees. The closer to the trail, the fewer big ones: light falls on it.
    const trees = () => grid(4.4, W + 1.5, 80, 1, (x, s, r) => {
      const d = Math.abs(x) - W, wild = piece(s)?.name === 'arbor', thick = soft(x / 26 + 60, s / 26), pick = r(3), level = shape.level(x, s); if (r(4) > 0.52 + 0.4 * thick || level < (valley ? 0.4 : 0.55) || inRock(x, s, 0.8)) return;
      const free = barred(x, s, 1.2); if (free === 2) return; if (free && Math.abs(x) < 15.5) { if (r(8) < 0.6) this.put(r(3) < 0.5 ? 'bush0' : r(3) < 0.75 ? 'bush1' : 'young1', x, shape.height(x, s) - 0.15, s, r(6) * 6.28, 0.7 + 0.5 * r(7)); return; }
      const c = inGorge(x, s), y = c ? c.y : shape.height(x, s); if (c && y < Math.min(c.g.ya, c.g.yb) - 2.5) return; if (c && x * c.g.u > c.g.foot - 2 && Math.abs(s - shape.course(c.g, x)) < c.g.wide * 0.5 + 1.8) return;
      const kind = pick < 0.13 && d > 2.6 ? 'giant0' : pick < 0.27 && d > 2.2 ? 'giant1' : pick < 0.46 ? 'fir0' : pick < 0.62 ? 'fir1' : pick < 0.72 ? 'young0' : pick < 0.79 ? 'young1' : pick < 0.9 && !wild ? (r(5) < 0.5 ? 'maple0' : 'maple1') : pick < 0.93 ? 'snag' : 'bush0';
      this.put(kind, x, y - 0.25, s, r(6) * 6.28, 0.78 + 0.5 * r(7), (0.78 + 0.5 * r(7)) * (0.9 + 0.25 * r(8)), (r(9) - 0.5) * 0.09);
    });
    // Under them ferns, thick at the edge of the trail and thinner where it is dark.
    const slope = (x: number, s: number) => shape.level(x, s);
    const ferns = () => grid(1.05, 1.75, 34, 2, (x, s, r) => {
      const d = Math.abs(x); if (d < 4 && shape.dirt(s)) return; const lush = soft(x / 6 + 20, s / 6), want = (0.35 + 0.75 * lush) * step01(1.5, 3.1, d + (r(5) - 0.5)) * (d > 13 ? 0.6 : 1); if (r(3) > want || (d < W + 0.3 && inRock(x, s, 0.35)) || (d >= W + 0.3 && inRock(x, s, -0.4)) || slope(x, s) < 0.6) return;
      const y = shape.height(x, s), c = shape.gorgeAt(s, 7); if (c && y < c.bed + 1.4) return; const free = barred(x, s, 0.3); if (free === 2 || (!free && shape.top(s) === null && d < W + 1)) return;
      const size = (1.15 + 1.25 * r(4)) * (0.72 + 0.28 * step01(1.8, 5, d)); this.put(r(6) < 0.12 ? 'fern2' : r(6) < 0.56 ? 'fern0' : 'fern1', x, y - 0.03, s, r(7) * 6.28, size, size * (0.95 + 0.45 * r(8)), (r(9) - 0.5) * 0.3);
    });
    const grass = () => grid(0.72, 0.95, 7.5, 3, (x, s, r) => {
      const d = Math.abs(x); if (d < 3.5 && shape.dirt(s)) return; if (r(3) > 0.42 * step01(0.8, 2.6, d) + 0.05 || shape.top(s) === null || inRock(x, s, 0.1) || (d > W && slope(x, s) < 0.7)) return;
      const y = shape.height(x, s), pick = r(4), size = 1.1 + 1.4 * r(5); this.put(pick < 0.34 ? 'grass0' : pick < 0.62 ? 'grass1' : pick < 0.76 ? 'weed0' : pick < 0.88 ? 'weed1' : 'nettle', x, y - 0.012, s, r(6) * 6.28, pick < 0.62 ? size : pick < 0.88 ? size * 1.5 : size * 3.4);
    });
    const shrubs = () => grid(3.2, 3.6, 24, 4, (x, s, r) => {
      if (r(3) > 0.34 || (Math.abs(x) < 5.2 && shape.dirt(s)) || inRock(x, s, 0.5) || barred(x, s, 0.5) === 2 || slope(x, s) < 0.62 || (shape.top(s) === null && Math.abs(x) < 9)) return; const y = shape.height(x, s), c = shape.gorgeAt(s, 7), pick = r(4); if (c && y < c.bed + 1.4) return;
      if (pick < 0.42) this.put(pick < 0.21 ? 'shrub0' : 'shrub1', x, y - 0.05, s, r(5) * 6.28, 0.7 + 0.6 * r(6)); else if (pick < 0.62 && Math.abs(x) > 6) this.put('bush1', x, y - 0.1, s, r(5) * 6.28, 0.7 + 0.6 * r(6));
      else if (pick < 0.7 && Math.abs(x) > 6) this.put('stump', x, y - 0.1, s, r(5) * 6.28, 0.8 + 0.7 * r(6)); else if (pick < 0.84 && Math.abs(x) > 6.6) this.put('trunk', x, y - 0.05, s, r(5) * 6.28, 1.6 + 1.6 * r(6), 2 + 1.8 * r(7), 0, 2 + 1.8 * r(7)); else if (Math.abs(x) > 5) this.put('young1', x, y - 0.1, s, r(5) * 6.28, 0.45 + 0.6 * r(6));
    });
    // Stones, sticks and roots on and beside the trail, where feet have washed them free.
    const stones = () => grid(1.9, 0, 9, 5, (x, s, r) => {
      const d = Math.abs(x); if (shape.top(s) === null || inRock(x, s, 0.2) || (d < 2.9 && shape.dirt(s))) return; const y = shape.height(x, s), pick = r(3);
      if (pick < 0.07 && d > 0.5) this.put(r(4) < 0.5 ? 'sticks0' : 'sticks1', x, y - 0.03, s, r(5) * 6.28, 0.6 + 0.5 * r(6)); else if (pick < 0.13 && d < 3.4) this.put('roots', x, y - 0.075, s, 1.2 + r(5) * 0.8, 1 + 0.7 * r(6), 0.62); else if (pick < 0.24 && d > 1.3) this.put(`stone${Math.floor(r(4) * 4)}`, x, y - 0.1, s, r(5) * 6.28, 0.1 + 0.26 * r(6) ** 2);
    });
    const rocks = () => grid(6, W + 1.6, 46, 6, (x, s, r) => { if (r(3) > 0.4 || inRock(x, s, 0) || (Math.abs(x) > 14 && barred(x, s, 0.5) === 2) || slope(x, s) < 0.62) return; const size = 0.45 + 1.1 * r(4) ** 2; this.put(r(5) < 0.18 ? 'boulder' : `rock${1 + Math.floor(r(6) * 6)}`, x, shape.height(x, s) - 0.35 * size, s, r(7) * 6.28, size, size * (0.8 + 0.4 * r(8)), (r(9) - 0.5) * 0.4); });
    const flown = () => { for (const v of shape.valleys) for (const b of v.route.solids) {
      const s = v.s0 + (b.s0 + b.s1) / 2, x = (b.x0 + b.x1) / 2, q = (i: number) => chance(b.s0 * 1.3 + b.x0, i + 210); if (s < s0 || s >= s1) continue;
      if (b.kind === 'trunk') this.put(q(1) < 0.6 ? 'giant0' : 'giant1', x, v.y0 + b.y0, s, q(2) * 6.28, 1.5, 1.45 + 0.15 * q(3));
      else if (b.kind === 'log') {
        const t = b.y1 - b.y0, y = v.y0 + (b.y0 + b.y1) / 2; this.beam([b.x0, y + 0.8 * (q(1) - 0.5), s - 0.6], [b.x1, y + 0.8 * (q(2) - 0.5), s + 0.6], t * 1.04, t * 1.04); this.dress(13, v.y0 + b.y1, s, t, q(3));
        for (let k = 0; k < 9; k++) { const vx = (k - 4) * 3 + 2 * q(10 + k); this.put('vine', vx, v.y0 + b.y0 + 0.5, s + (q(20 + k) - 0.5) * 2.4, q(30 + k) * 6.28, 1.1, 1.6 + 2.6 * q(40 + k)); }
      } else if (b.kind === 'crag' || b.kind === 'roof') for (let k = 0; k < 7; k++) { const tx = Math.max(-19, b.x0) + (Math.min(19, b.x1) - Math.max(-19, b.x0)) * (0.12 + 0.76 * q(50 + k)), ts = v.s0 + b.s0 + (b.s1 - b.s0) * (0.2 + 0.6 * q(60 + k)); if (ts >= s0 && ts < s1) this.put(k < 3 ? (q(70 + k) < 0.5 ? 'fir0' : 'fir1') : k < 5 ? 'bush0' : 'young0', tx, v.y0 + b.y1 - 0.7, ts, q(80 + k) * 6.28, 0.6 + 0.4 * q(90 + k)); }
    } };
    const rest = () => { flown(); for (const p of course.placed) if (p.name === 'arbor') this.arbor(shape, Math.max(s0, p.s0 + 5), Math.min(s1, p.s1 - 5));
    this.gorges(shape, s0, s1); this.course(course, shape, near.filter((b) => b.s0 >= s0 && b.s0 < s1), s0, s1); };
    return [trees, floor, () => this.canopy(course, shape, s0, s1, piece, inRock), ferns, grass, shrubs, stones, rocks, rest].map(on);
  }

  /** Leafy trees at the edge lean over the trail, so that sunlight reaches it only in patches; here and there a dead one has fallen against the others. */
  private canopy(course: Course, shape: Shape, s0: number, s1: number, piece: (s: number) => Placed | undefined, inRock: (x: number, s: number, more: number) => boolean) {
    const free = (s: number, more: number) => !shape.valleyAt(s, more) && !shape.dirts.some((d) => s > d.s0 && s < d.s1 && d.track.high(s - d.s0, more * 0.5)) && !course.bars.some((b) => Math.abs(b.s - s) < more) && !course.zips.some((z) => s > z.s0 - more && s < z.s1 + more) && !shape.gorgeAt(s, more) && !shape.caves.some((c) => s > c.a - more && s < c.b + more);
    for (let k = Math.ceil(s0 / 4.6); k * 4.6 < s1; k++) {
      const q = (i: number) => chance(k * 1.73, i + 80), side = k % 2 ? 1 : -1, s = k * 4.6 + 2.4 * q(1), x = side * (W + 1.1 + 2.6 * q(2)), name = piece(s)?.name; if (name === 'arbor' || q(3) > 0.8 || inRock(x, s, 0.7) || !free(s, 6)) continue;
      const y = shape.height(x, s), size = 0.95 + 0.5 * q(4), lean = 0.08 + 0.2 * q(5); this.q.setFromAxisAngle(this.e.set(0, 0, 1), side * lean).multiply(this.q2.setFromAxisAngle(UP, q(6) * 6.28));
      this.store(q(7) < 0.55 ? 'maple0' : 'maple1', this.m.compose(this.p.set(x, y - 0.3, this.s0 - s), this.q, this.k.set(size, size * 1.12, size)), x, s);
      const top = (shape.top(s) ?? y) + 7.2; for (let j = 0; j < 4; j++) { const c = side * (4.6 - 1.75 * j - q(20 + j)); this.put('crown', c, top + 1.6 * q(10 + j) + 0.25 * j, s + (q(30 + j) - 0.5) * 3.4, q(40 + j) * 6.28, 0.95 + 0.6 * q(50 + j)); }
      this.beam([x - side * 0.8, y + 5.2, s], [x - side * (4.6 + 2 * q(8)), top + 0.9, s + (q(9) - 0.5) * 2], 0.26, 0.26, 'limb');
    }
    for (let k = Math.ceil(s0 / 34); k * 34 < s1; k++) {
      const q = (i: number) => chance(k * 2.9, i + 140), s = k * 34 + 14 * q(1), side = q(2) < 0.5 ? 1 : -1, ground = Math.max(shape.top(s - 3) ?? -1e9, shape.top(s) ?? -1e9, shape.top(s + 3) ?? -1e9), name = piece(s)?.name;
      if (ground < -1e8 || q(3) > 0.7 || name === 'arbor' || s - 4 < s0 || s + 4 > s1 || !free(s, 14) || course.boxes.some((b) => b.look !== 'floor' && b.s1 > s - 7 && b.s0 < s + 7 && b.y1 > ground + 1.6)) continue;
      const a: [number, number, number] = [side * (W + 8), shape.height(side * (W + 8), s) - 0.2, s + 1.5], b: [number, number, number] = [-side * (W + 6), ground + 11.5, s - 2.5], at = (t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; this.beam(a, b, 0.85);
      for (let j = 0; j < 22; j++) { const c = at(0.04 + 0.9 * q(20 + j)); this.put(j % 4 ? 'fern0' : 'fern2', c[0], c[1] + 0.34, c[2], q(50 + j) * 6.28, 0.55 + 0.6 * q(80 + j)); if (j % 5 === 0) this.put('vine', c[0], c[1] - 0.2, c[2], q(90 + j) * 6, 0.9, 0.8 + 1.6 * q(100 + j)); }
      for (let j = 0; j < 5; j++) { const c = at(0.35 + 0.13 * j), d = (q(110 + j) - 0.5) * 3; this.beam(c, [c[0] + (q(115 + j) - 0.5) * 1.6, c[1] + 0.6 + q(120 + j), c[2] + d], 0.15, 0.15, 'limb'); }
    }
  }

  /** Trees on both sides lean over the trail until their branches meet: a green tunnel. */
  private arbor(shape: Shape, a: number, b: number) {
    for (let k = Math.ceil(a / 1.9); k * 1.9 < b; k++) {
      const q = (i: number) => chance(k * 1.9, i + 50), side = k % 2 ? 1 : -1, s = k * 1.9 + q(1) * 0.7, x = side * (W + 0.1 + 0.9 * q(2)), y = shape.height(x, s), top = 6.4 + 1.1 * q(3), at = (t: number): [number, number, number] => { const w = t * 1.98 + 0.03; return [x * Math.cos(w), y + top * 1.07 * Math.sin(Math.min(w, 1.72)) ** 0.82 - 0.5, s]; };
      this.store(`bow${Math.floor(q(5) * 3)}`, this.m.compose(this.p.set(0, y, this.s0 - s), this.q.setFromAxisAngle(UP, side > 0 ? 0 : Math.PI), this.k.set(Math.abs(x), top, 1)), x, s);
      for (let j = 0; j < 7; j++) { const c = at(0.42 + 0.085 * j), o = (q(10 + j) - 0.5) * 2.2, up = 0.5 + 0.8 * q(20 + j); this.put('crown', c[0] + (q(40 + j) - 0.5), c[1] - 1.1 + up, c[2] + o, q(30 + j) * 6.28, 0.75 + 0.5 * q(35 + j)); if (j % 3 === 0) this.beam(c, [c[0] + (q(j) - 0.5) * 2, c[1] + up, c[2] + o], 0.13, 0.13, 'limb'); }
      for (let j = 0; j < 2; j++) { const c = at(0.4 + 0.5 * q(60 + j)); if (Math.abs(c[0]) > 1.6) this.put('vine', c[0], c[1] - 0.1, c[2], q(62 + j) * 6, 1, 1 + 2.6 * q(64 + j)); }
    }
  }

  /** Blocks of stone on the walls and in the bed of a gorge. */
  private gorges(shape: Shape, s0: number, s1: number) {
    for (const g of shape.gorges) for (let k = 0; k < 90; k++) {
      const r = (n: number) => chance(g.a * 3.3 + k * 1.7, n), x = (r(1) - 0.5) * 2 * (k < 34 ? 13 : 34), s = k % 3 ? shape.course(g, x) + (r(2) - 0.5) * (g.b - g.a) * 0.55 : r(2) < 0.5 ? g.a + 0.4 + 2.2 * r(3) : g.b - 0.4 - 2.2 * r(3); if (s < s0 || s >= s1 || x * g.u > g.foot + 0.5) continue;
      const y = shape.height(x, s), size = 0.5 + 1.3 * r(4) ** 2; if (y > Math.min(g.ya, g.yb) - 1.6 || shape.level(x, s) < 0.5) continue; this.put(r(5) < 0.25 ? 'boulder' : `rock${1 + Math.floor(r(6) * 6)}`, x, y - 0.4 * size, s, r(7) * 6.28, size, size, (r(8) - 0.5) * 0.7);
    }
    // The shelf below the first leap.
    for (const g of shape.gorges) { const l = shape.ledge(g), mid = shape.course(g, l.x), n = Math.ceil(g.wide / 1.25) + 1; if (mid < s0 || mid >= s1) continue;
      for (let k = 0; k <= n; k++) { const r = (i: number) => chance(g.a * 2.7 + k * 1.9, i), size = 1.0 + 0.55 * r(1), s = mid + (k / n - 0.5) * (g.wide + 1.2); this.put(k % 3 === 1 ? 'boulder' : `rock${1 + Math.floor(r(2) * 6)}`, l.x + g.u * (0.55 + 0.7 * r(3)), l.y - size * (0.8 + 0.35 * r(4)), s, r(5) * 6.28, size * 1.25, size, (r(6) - 0.5) * 0.35); } }
    // Big rocks frame the waterfall.
    for (const g of shape.gorges) for (let k = 0; k < 16; k++) {
      const r = (n: number) => chance(g.a * 5.1 + k * 2.3, n), side = k % 2 ? 1 : -1, x = g.u * (g.foot + 0.2 - 1.6 * r(1)), mid = shape.course(g, x), s = mid + side * (g.wide * 0.5 + 0.5 + 1.8 * r(2)), high = r(3); if (s < s0 || s >= s1) continue;
      const top = Math.max(g.ya, g.yb) + g.top; this.put(`rock${1 + Math.floor(r(4) * 6)}`, x + g.u * high * 0.9, g.bed + (top - g.bed) * high - 0.6, s, r(5) * 6.28, 1 + 1.1 * r(6), 1.1 + 1.3 * r(7), (r(8) - 0.5) * 0.6);
    }
  }

  /** What the course itself needs: logs to vault and to slide under, trunks that lead over a gorge, the branch and the tree that hold a vine. */
  private course(course: Course, shape: Shape, boxes: Box[], s0: number, s1: number) {
    const low = (x: number, s: number) => shape.height(x, s);
    for (const b of boxes) {
      const mid = (b.s0 + b.s1) / 2, tall = b.y1 - b.y0, deep = b.s1 - b.s0, across = b.x1 - b.x0 > 2 * W - 0.5, r = chance(b.s0, 5), lean = (r - 0.5) * 0.5;
      if (b.as === 'hollow') { if (b.look === 'beam') { const long = deep + 0.8; this.store('hollow', this.m.compose(this.p.set(0, b.y0 - 1.85, s0 - mid), this.q.setFromAxisAngle(UP, Math.PI / 2), this.k.set(long, 5.55, 5.6)), 0, mid); } continue; }
      if (b.as === 'log' || (across && tall < 1.2 && b.look !== 'beam' && !b.run)) { const x = b.as === 'log' && !across ? 1.9 : W + 3.2, y = b.y1 - tall / 2; this.beam([-x, y + 0.25 * lean * (across ? 1 : 0), mid + lean], [x, y - 0.25 * lean * (across ? 1 : 0), mid - lean], Math.max(deep, tall * 0.92), tall * 1.02); this.dress(x, y + tall * 0.42, mid, tall, r); if (across && r < 0.6) this.put('stump', b.x0 - 3.6, low(b.x0 - 3.6, mid) - 0.1, mid, r * 6, 1.3); continue; }
      if (b.as === 'timber') { const side = chance(b.s0, 91) < 0.5 ? -1 : 1, x = side * (W + 1.7); this.put('stump', x, low(x, mid) - 0.15, mid, r * 6, 1.5, 0.75); for (const [q, h] of [[-side * (W + 1.4), 1.3], [-side * (W + 2.7), 1.1]]) this.put(h > 1.2 ? 'boulder' : 'rock5', q, low(q, mid) - 0.35, mid + (h - 1.2) * 4, r * 5, 1.5, h); continue; }
      if (b.as === 'boulder') continue;
      if (b.look === 'beam') {
        if (!across) { this.beam([b.x0 - 0.8, b.y0 + 0.36, mid], [b.x1 + 0.8, b.y0 + 0.36, mid], 0.72); this.beam([b.x0 - 0.5, b.y0 + 1.05, mid + 0.25], [b.x1 + 0.5, b.y0 + 1.4, mid + 0.1], 0.6); this.beam([b.x0 - 0.5, b.y0 + 1.95, mid], [b.x1 + 0.5, b.y0 + 1.75, mid], 0.55); continue; }
        // One giant, or two or three trunks side by side when it is deep. Its root end rests on rocks.
        const t = Math.min(tall, 1.5), n = Math.max(1, Math.round(deep / 1.35)); for (let k = 0; k < n; k++) { const s = b.s0 + ((k + 0.5) * deep) / n, w = Math.max(t * 0.95, deep / n); if (!k) this.dress(W + 6, b.y0 + t, s, t, r); this.beam([-W - 7, b.y0 + t / 2 - 0.25 + 0.12 * k, s - lean], [W + 8, b.y0 + t / 2 + 0.3 + 0.1 * k, s + lean], w, t); }
        for (const side of [-1, 1]) { const x = side * (W + 1.5); this.put(side < 0 ? 'boulder' : 'rock4', x, low(x, mid) - 0.3, mid, r * 6, 1.7, side < 0 ? 1.45 : 0.85); this.put('rock5', side * (W + 3), low(side * (W + 3), mid + 1) - 0.3, mid + 1, r * 4, 1.2, 1.1); }
        continue;
      }
      if (b.look === 'prop' && !b.run && b.as !== 'stone' && tall > 0.9 && b.x1 - b.x0 < 2 * W - 0.5) {
        // What grows on top of rocks.
        const n = Math.min(26, Math.round((b.x1 - b.x0 + 1) * (deep + 0.6) * 1.5)); for (let k = 0; k < n; k++) { const q = (i: number) => chance(b.s0 + k * 1.3, i + b.x0), x = b.x0 + 0.2 + (b.x1 - b.x0 - 0.4) * q(1); this.put(q(2) < 0.6 ? 'fern0' : q(2) < 0.8 ? 'fern2' : 'grass0', x, b.y1 - 0.12, b.s0 + 0.2 + (deep - 0.4) * q(3), q(4) * 6.28, 0.7 + 0.8 * q(5)); }
      }
      if (b.as === 'cave' && b.look === 'ceiling') {
        for (let k = 0; k < 110; k++) { const q = (i: number) => chance(b.s0 + k * 1.3, i), x = (q(1) - 0.5) * 2 * (W + 2), s = b.s0 - 0.2 + (deep + 0.4) * q(2); this.put(q(3) < 0.75 ? 'fern0' : q(3) < 0.9 ? 'shrub0' : 'young1', x, b.y1 - 0.35 - Math.max(0, Math.abs(x) - W) * 0.3, s, q(4) * 6.28, (0.9 + q(5)) * (q(3) < 0.75 ? 1 : 0.6)); }
        for (const s of [b.s0 - 0.75, b.s1 + 0.75]) for (let k = 0; k < 26; k++) { const q = chance(s, k + 70), o = chance(s, k + 110); this.put(k % 3 ? 'vine' : 'fern0', ((k + o) / 26 - 0.5) * 2 * (W + 1.4), b.y1 - (k % 3 ? 1.5 : 1.9) - 0.9 * q, s + (o - 0.5) * 0.4, q * 6, k % 3 ? 2 + o : 1 + 0.6 * o, k % 3 ? 0.7 + 2.3 * q * q : 0.8, k % 3 ? 0 : 0.5); }
        for (const s of [b.s0 - 0.5, b.s1 + 0.5]) for (let k = 0; k < 16; k++) { const q = (i: number) => chance(s + k * 1.7, i), side = k % 2 ? 1 : -1, x = side * (W - 0.4 + 4 * q(1)), up = q(2) ** 1.4 * 7; this.put(`rock${1 + Math.floor(q(3) * 6)}`, x, b.y0 - 4.2 + up - 0.7, s + (q(4) - 0.5) * 1.6, q(5) * 6.28, 0.7 + 0.7 * q(6), 0.7 + 0.8 * q(7), (q(8) - 0.5) * 0.7); }
      }
      if (b.look === 'girder') { const t = 0.86; this.beam([0, b.y1 - t * 0.47, b.s0 - 1.4], [0, b.y1 - t * 0.47, b.s1 + (shape.top(b.s1 + 0.4) === null ? 0 : 1.4)], t); this.beam([0.1, b.y1 - 1.6, b.s0 + deep * 0.4], [2.4, b.y1 - 3.4, b.s0 + deep * 0.52], 0.2); continue; }
    }
    // Beside and on the dirt track: what one rides round, and what one hops over.
    for (const d of shape.dirts) for (const t of d.track.things) if (!t.rolls) {
      const s = d.s0 + t.s; if (s < s0 || s >= s1) continue; const y = d.y0 + d.track.base(t.s);
      if (t.kind === 'log') { this.beam([-W - 1.6, y + t.h / 2 + 0.06, s + 0.3], [W + 1.9, y + t.h / 2 - 0.04, s - 0.3], t.h * 1.06, t.h * 1.04); this.dress(W, y + t.h * 0.9, s, t.h, t.seed); }
      else if (t.kind === 'stump') this.put('stump', t.u, y - 0.12, s, t.seed * 6.28, t.w * 0.95, t.h * 1.1); else this.put(`rock${1 + Math.floor(t.seed * 6)}`, t.u, y - 0.3, s, t.seed * 40, t.w * 0.62, t.h * 0.82);
      if (t.kind !== 'log') for (let k = 0; k < 5; k++) { const a = k * 1.3 + t.seed * 6; this.put(k % 2 ? 'fern0' : 'grass1', t.u + Math.cos(a) * t.w * 0.55, y - 0.03, s + Math.sin(a) * t.w * 0.55, a, 0.5 + 0.4 * chance(t.seed, k)); }
    }
    for (const b of course.bars) {
      if (b.s < s0 || b.s >= s1) continue; const side = chance(b.s) < 0.5 ? -1 : 1;
      if (b.rope) { const x = side * (W + 2.6); this.put('giant1', x, low(x, b.s) - 0.4, b.s, b.s, 1.05); const at = (k: number): [number, number, number] => [x + side * 0.5 - side * k * (Math.abs(x) + 4.2), b.y - 1.5 + 1.62 * Math.sin(k * 2.1) - 0.25 * Math.max(0, k - 0.6) * 4, b.s + 0.5 * Math.sin(k * 5) * (k < 0.4 || k > 0.8 ? 1 : 0.2)], thick = (k: number) => 0.62 - 0.42 * k;
        for (let k = 0; k < 7; k++) this.beam(at(k / 7), at((k + 1.12) / 7), thick(k / 7)); for (let k = 0; k < 9; k++) { const q = chance(b.s, 30 + k), p = at(0.3 + 0.075 * k), up = q < 0.5 ? 1 : 0.2; this.beam(p, [p[0] - side * (0.5 + q), p[1] + up * (0.6 + q), p[2] + (k % 2 ? 1 : -1) * (0.7 + 1.4 * q)], 0.16, 0.16, 'limb'); this.put('crown', p[0] - side * (0.5 + q), p[1] + up * (0.6 + q) - 0.7, p[2] + (k % 2 ? 1 : -1) * (0.7 + 1.4 * q), q * 60, 0.5 + 0.3 * q); if (k % 2) this.put('vine', p[0], p[1], p[2] + 0.4 * q, q * 40, 1, 1.2 + 2.6 * q); }
        continue; }
      // A long low limb of a big tree at the side; where the hands go it is thin.
      const x = side * (W + 2.4), near = side > 0 ? b.x1 : b.x0, far = side > 0 ? b.x0 : b.x1; this.put(r3(b.s) < 0.5 ? 'fir1' : 'giant1', x, low(x, b.s) - 0.4, b.s, b.s, 1.02);
      this.beam([x + side * 0.2, b.y - 0.75, b.s - 0.12], [near + side * 0.12, b.y, b.s], 0.42, 0.42, 'limb'); this.beam([near + side * 0.3, b.y, b.s], [far - side * 0.4, b.y, b.s], 0.088); this.beam([far - side * 0.3, b.y, b.s], [far - side * 3.2, b.y + 0.9, b.s + 0.5], 0.085, 0.085, 'limb');
      for (let k = 0; k < 5; k++) { const q = chance(b.s, 20 + k), x1 = k < 3 ? near + (x - near) * (0.15 + 0.25 * k) : far - side * (0.6 + 0.9 * (k - 3)), y1 = b.y + (k < 3 ? -0.1 * k : 0.25 * (k - 2)); this.beam([x1, y1, b.s], [x1 - side * (0.4 + q), y1 + 0.5 + 0.7 * q, b.s + (q - 0.5) * 2.4], 0.075, 0.075, 'limb'); }
    }
    for (const z of course.zips) for (const [s, y] of [[z.s0, z.y0], [z.s1, z.y1]]) if (s >= s0 && s < s1) { const foot = shape.top(s) ?? y - 4; for (const x of [-1.7, 1.7]) this.beam([z.x + x * 1.15, foot - 0.6, s], [z.x + x, y + 0.5, s], 0.2); this.beam([z.x - 2, y + 0.12, s], [z.x + 2, y + 0.12, s], 0.17); }
  }

  /** Broken limbs and ferns on a lying trunk, away from where the runner crosses it. */
  private dress(half: number, y: number, s: number, tall: number, r: number) {
    for (let k = 0; k < 7; k++) { const q = (i: number) => chance(s + k * 2.3, i + r), side = q(1) < 0.5 ? -1 : 1, x = side * Math.min(half - 0.3, 2.6 + 6 * q(2)); if (Math.abs(x) > half) continue;
      if (k < 4) { const a = (q(3) - 0.35) * 2.4, l = 0.35 + 0.9 * q(4), z = (q(5) < 0.5 ? -1 : 1) * tall * 0.3; this.beam([x, y - tall * 0.3, s + z], [x + (q(6) - 0.5) * 0.5, y - tall * 0.3 + Math.cos(a) * l, s + z + Math.sign(z) * Math.abs(Math.sin(a)) * l], 0.13 + 0.07 * q(7), 0.13 + 0.07 * q(7), 'limb'); }
      else this.put(q(3) < 0.5 ? 'fern0' : 'fern2', x, y - 0.03, s, q(4) * 6.28, 0.7 + 0.7 * q(5)); }
  }

  private last = NaN; private wasOrigin = NaN; private wasBack = false; private was = { x: 0, s: 1 };
  /** Fills the lists for the picture card with everything that can be seen from `s`. */
  show(s: number, x: number, originS: number, view: { x: number; s: number }) {
    // Only what the eyes can turn to before the lists are filled again; near things stay all round, for their shadows.
    const l = Math.hypot(view.x, view.s) || 1, vx = view.x / l, vs = view.s / l, back = false, turned = Math.abs(vx - this.was.x) + Math.abs(vs - this.was.s) > 0.07;
    const step = Math.floor(s / 5); if (!turned && step === this.last && originS === this.wasOrigin && back === this.wasBack) return; this.was.x = vx; this.was.s = vs; this.last = step; this.wasOrigin = originS; this.wasBack = back;
    const notes: string[] = [];
    // Measured from the middle of the way until the next filling, so that little more than what is seen has to be drawn.
    s = step * 5 + 2.5;
    for (const [name, kind] of this.kinds) {
      let n = 0, f = 0; const maxN = kind.near[0].instanceMatrix.count, maxF = kind.far[0]?.instanceMatrix.count ?? 0, a = kind.near[0].instanceMatrix.array as Float32Array, b = kind.far[0]?.instanceMatrix.array as Float32Array | undefined;
      // Far things come in three rings: what throws shadows round the runner, what does so a little further on, and the rest.
      // A shadow is a line on the ground away from the sun: only where that line comes near does the thing count.
      const box = kind.far[0] ? (kind.far[0].geometry.boundingBox ?? (kind.far[0].geometry.computeBoundingBox(), kind.far[0].geometry.boundingBox!)) : null, tall = (box?.max.y ?? 0) * 1.35, wide = box ? Math.max(box.max.x, box.max.z, -box.min.x, -box.min.z) * 1.35 : 0;
      const flat = Math.hypot(SUN.x, SUN.z) || 1, long = tall * Math.min(9, flat / Math.max(0.02, SUN.y)), wx = -SUN.x / flat, ws = SUN.z / flat, casts = [0, 0], rings: [number[], number, number][][] = [[], [], []];
      const ringOf = (dx: number, ds: number) => { const k = Math.max(0, Math.min(long, -(dx * wx + ds * ws))), d = Math.hypot(dx + wx * k, ds + ws * k) - wide; return d < 27 ? 0 : d < 92 ? 1 : 2; };
      // Nearest strips first: if a list is ever full, only what is furthest away is left out.
      for (const [k, plot] of this.plots) {
        const list = plot.kinds.get(name); if (!list) continue; const shift = originS - k * LONG;
        for (let i = 0; i < list.at.length; i += 2) {
          const ds = list.at[i + 1] - s, dx = list.at[i] - x, d = Math.hypot(ds, dx); if (d > kind.end + 6 || (d > kind.back && ds * vs + dx * vx < d * 0.46 - 6)) continue;
          if (d < kind.swap + kind.band + 3.6 && n < maxN) { for (let j = 0; j < 16; j++) a[n * 16 + j] = list.m[i * 8 + j]; a[n * 16 + 14] += shift; n++; }
        }
      }
      if (b) {
        for (const [k, plot] of this.plots) {
          const list = plot.kinds.get(name); if (!list) continue; const shift = originS - k * LONG;
          for (let i = 0; i < list.at.length; i += 2) {
            const ds = list.at[i + 1] - s, dx = list.at[i] - x, d = Math.hypot(ds, dx); if (d <= kind.swap - kind.band - 3.6 || d > kind.end + 6 || (d > kind.back && ds * vs + dx * vx < d * 0.46 - 6)) continue;
            rings[ringOf(dx, ds)].push([list.m, i * 8, shift]);
          }
        }
        for (let ring = 0; ring < 3; ring++) { for (const [m, at, shift] of rings[ring]) { if (f >= maxF) break; for (let j = 0; j < 16; j++) b[f * 16 + j] = m[at + j]; b[f * 16 + 14] += shift; f++; } if (ring < 2) casts[ring] = f; }
      }
      for (const m of kind.far) m.userData.casts = casts;
      for (let j = 1; j < kind.near.length; j++) (kind.near[j].instanceMatrix.array as Float32Array).set(a.subarray(0, n * 16)); for (let j = 1; j < kind.far.length; j++) (kind.far[j].instanceMatrix.array as Float32Array).set(b!.subarray(0, f * 16));
      for (const [list, c] of [[kind.near, n], [kind.far, f]] as const) for (const m of list) { m.count = c; m.visible = c > 0; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, Math.max(1, c) * 16); m.instanceMatrix.needsUpdate = true; }
      if (n >= maxN || (maxF && f >= maxF)) notes.push(`${name} FULL ${n}/${f}`); else if (n + f > 60) notes.push(`${name} ${n}/${f}`);
    }
    this.counts = notes.join(' ');
    if (HIDE) for (const kind of this.kinds.values()) for (const m of [...kind.near, ...kind.far]) if (HIDE.some((h) => m.name.includes(h))) m.visible = false;
  }
}
