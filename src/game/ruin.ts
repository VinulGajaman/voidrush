import {
  BoxGeometry, CylinderGeometry, InstancedBufferGeometry, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3, Vector4, type BufferGeometry, type Scene,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CABLE, LEAD, TO_WALL, ballAngle, ACROSS } from '../sim/ball';
import type { Course } from '../sim/course';
import type { Runner } from '../sim/runner';
import type { Box } from '../sim/types';
import type { Art } from './assets';
import type { Boxes } from './boxes';
import type { View } from './camera';
import { OUT } from './dressing';
import { layer } from './layers';
import { KIND } from './materials';
import { paintwork, part, type Paint } from './metal';
import { Surface, T3, grey, noise, photo, plane, shared, stillVelocity, type N } from './surface';
const { abs, cos, exp, float, floor, fract, instanceIndex, max, mix, normalGeometry, positionGeometry, sin, smoothstep, step, sqrt, uniform, varying, vec2, vec3 } = T3;

const G = 9.81;
/** Size of a brick with its mortar, and how many there are. */
const BW = 0.25, BH = 0.08, COLS = 72, ROWS = 40, DEEP = 0.2;
/** Size of a piece of roof, how many lie side by side, and how deep the floor below is. */
const CELL = 1.2, WIDE = 15, LONG = 30, DOWN = 4.6;
const rnd = (v: N): N => fract(sin(v.dot(vec2(127.1, 311.7))).mul(43758.5453));
type Steel = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number) => void;

/** Turns a point around x and then around z. */
const tumble = (p: N, a: N, b: N): N => {
  const q = vec3(p.x, p.y.mul(cos(a)).sub(p.z.mul(sin(a))), p.y.mul(sin(a)).add(p.z.mul(cos(a))));
  return vec3(q.x.mul(cos(b)).sub(q.y.mul(sin(b))), q.x.mul(sin(b)).add(q.y.mul(cos(b))), q.z);
};
const many = (from: BufferGeometry, n: number) => {
  const g = new InstancedBufferGeometry();
  g.setIndex(from.index); for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, from.attributes[name]);
  g.instanceCount = n;
  return g;
};

/** Things that are destroyed: a brick wall by a wrecking ball, and a roof that falls into the house. */
export class Ruin {
  onNoise: (what: 'creak' | 'crash' | 'crack', strength: number) => void = () => {};
  onDust: (x: number, y: number, z: number, wide: number, long: number) => void = () => {};
  private wall: Mesh; private wallBox: Box | null = null;
  /** When the ball hit, and which way it went across. */
  private hit = uniform(new Vector4(1e6, 1, 0, 0));
  private ball: Mesh; private ballWas = uniform(new Matrix4()); private ballNow = new Matrix4(); private side = 1;
  /** Game time when the ball was let go. */
  private from = Infinity; private struck = false;
  private roof: Mesh; private slabs: Box[] = []; private gone = Infinity;
  /** When the roof broke, where the runner is on it, and where the strip that holds has its hole. */
  private broke = uniform(new Vector4(1e6, 0, 16, 20)); private last = uniform(26); private size = uniform(CELL);
  private q = new Quaternion(); private e = new Vector3(); private one = new Vector3(1, 1, 1);

  constructor(scene: Scene, art: Art) {
    const add = (o: Mesh, size: 'large' | 'small') => { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.visible = false; layer(o, size); scene.add(o); return o; };
    this.wall = add(new Mesh(many(new BoxGeometry(1, 1, 1), COLS * ROWS), this.brickwork(art)), 'large');

    // The ball hangs from a cable whose upper end is the zero of the model.
    const iron: Paint = [0.055, 0.052, 0.05, 0.62, 0.75, 0], line: Paint = [0.16, 0.16, 0.16, 0.5, 0.7, 0];
    const like = (g: BufferGeometry, p: Paint) => { const flat = part(0, 1, 0, 1, 0, 1, p), n = g.attributes.position.count; for (const name of ['paint', 'extra']) { const a = flat.attributes[name].clone(), size = a.itemSize; a.array = Float32Array.from({ length: n * size }, (_, i) => flat.attributes[name].array[i % size]); (a as { count: number }).count = n; g.setAttribute(name, a); } return g; };
    this.ball = add(new Mesh(mergeGeometries([
      like(new SphereGeometry(0.64, 40, 28).translate(0, -CABLE, 0), iron), like(new CylinderGeometry(0.17, 0.26, 0.3, 20).translate(0, -CABLE + 0.72, 0), iron),
      like(new CylinderGeometry(0.03, 0.03, CABLE - 0.8, 10).translate(0, -(CABLE - 0.8) / 2, 0), line), part(-0.09, 0.09, -CABLE + 0.84, -CABLE + 1.3, -0.06, 0.06, [0.93, 0.5, 0.03, 0.5, 0, 0]),
    ])!, paintwork(art, this.ballWas)), 'large');
    this.ball.matrixAutoUpdate = false;

    this.roof = add(new Mesh(many(new BoxGeometry(1, 1, 1), WIDE * LONG), this.slabwork(art)), 'large');
  }

  /** Every brick knows its place in the wall and flies by itself when the ball has hit. */
  private brickwork(art: Art) {
    const m = new Surface(), i = float(instanceIndex), row = floor(i.div(COLS)), col = i.sub(row.mul(COLS)), odd = row.mod(2), id = vec2(col, row), r1 = rnd(id.add(1.3)), r2 = rnd(id.add(7.7)), r3 = rnd(id.add(19.1)), r4 = rnd(id.add(31.9));
    const x = col.sub(COLS / 2).add(0.25).add(odd.mul(0.5)).mul(BW), y = row.add(0.5).mul(BH), p = positionGeometry.mul(vec3(BW - 0.008, BH - 0.008, DEEP));
    // Torn open unevenly, but always wide enough; everything above the hole comes down too.
    const loose = step(abs(x), r1.mul(0.42).add(1.52).add(smoothstep(1.4, 3.2, y).mul(0.5))), far = vec2(x.div(1.3), y.sub(1.35).div(1.2)).length(), push = exp(far.pow(2).mul(-0.7));
    const since = shared.time.sub(this.hit.x).sub(far.mul(0.035)).max(0).mul(loose), across = this.hit.y;
    const v = vec3(x.mul(1.7).mul(r2.add(0.5)).add(across.mul(push).mul(r3.mul(3.4).add(0.8))).add(r4.sub(0.5).mul(1.6)), push.mul(r3.mul(3.6)).add(r2.sub(0.3)), push.mul(r2.mul(6.4).add(2.6)).add(r4.mul(1.1)).negate());
    const floorAt = r4.mul(0.12).add(BH / 2), lands = v.y.add(sqrt(v.y.mul(v.y).add(y.sub(floorAt).max(0).mul(2 * G)))).div(G), t = since.min(lands), after = since.sub(lands).max(0), slide = float(1).sub(exp(after.mul(-5))).mul(0.1);
    // Each lands flat on one of its sides.
    const turns = (k: N) => floor(k.mul(lands).div(Math.PI).add(0.5)).mul(Math.PI).div(lands.max(0.05)).mul(t);
    const at = vec3(x, y, 0).add(v.mul(t)).add(vec3(v.x, 0, v.z).mul(slide)).sub(vec3(0, t.mul(t).mul(G / 2), 0)), a = turns(r1.sub(0.7).mul(15)), b = turns(r2.sub(0.5).mul(9));
    m.positionNode = tumble(p, a, b).add(at);
    m.normalNode = T3.transformNormalToView(tumble(normalGeometry, a, b));
    const f = plane(positionGeometry.mul(vec3(BW, BH, DEEP)), normalGeometry), sheet = photo(art.maps.plaster, f.uv.add(varying(vec2(x, y))), 1.6), stain = noise(varying(vec2(x.div(9), y.div(7)))), edge = varying(step(0.001, since));
    const seam = max(smoothstep(0.455, 0.49, abs(positionGeometry.x)), smoothstep(0.42, 0.48, abs(positionGeometry.y))).mul(step(0.5, abs(normalGeometry.z)));
    const clay = mix(vec3(0.27, 0.095, 0.058), vec3(0.4, 0.17, 0.1), varying(r2)).mul(mix(0.62, 1.12, varying(r3))).mul(grey(sheet.color).mul(1.3).add(0.3)).mul(mix(0.72, 1.06, stain.x));
    m.colorNode = mix(mix(clay, vec3(0.36, 0.34, 0.3), seam.mul(edge.oneMinus())), vec3(0.45, 0.36, 0.3), edge.mul(varying(r4)).mul(0.45));
    m.roughnessNode = float(0.93); m.mrtNode = stillVelocity();
    return m;
  }

  /** The roof in uneven pieces that fit together. Its corners belong to the cells around them, so no gap shows before it breaks. */
  private slabwork(art: Art) {
    const m = new Surface(), i = float(instanceIndex), row = floor(i.div(WIDE)), col = i.sub(row.mul(WIDE)), id = vec2(col, row), r1 = rnd(id.add(2.1)), r2 = rnd(id.add(9.4)), r3 = rnd(id.add(23.3)), r4 = rnd(id.add(41.7));
    const p = positionGeometry, corner = id.add(vec2(p.x, p.z.negate()).add(0.5)), inner = (v: N, n: number | N) => step(0.5, v).mul(step(v, float(n).sub(0.5)));
    const shift = vec2(rnd(corner.add(3.7)), rnd(corner.add(57.1))).sub(0.5).mul(0.62).mul(vec2(inner(corner.x, WIDE), inner(corner.y, this.last)));
    const mid = vec2(col.add(0.5).sub(WIDE / 2), row.add(0.5)).mul(vec2(CELL, this.size)), q = vec3(p.x.add(shift.x).mul(CELL), p.y.mul(0.24), p.z.sub(shift.y).mul(this.size));
    const along = mid.y, strip = step(abs(mid.x), CELL * 0.6).mul(max(step(along, this.broke.z.add(0.1)), step(this.broke.w.sub(0.1), along))), used = step(row.add(0.5), this.last);
    // It begins in front of the runner and runs away over the whole roof; the strip follows behind the feet.
    const since = shared.time.sub(this.broke.x), ahead = since.sub(along.div(19)).sub(r1.mul(0.5)).sub(max(0, abs(mid.x).sub(1.2)).mul(0.03)).max(0), behind = this.broke.y.sub(along).sub(1.6).sub(r1.mul(0.7)).div(9).max(0).mul(step(0, since)), t0 = mix(ahead, behind, strip);
    const lands = float(Math.sqrt((2 * (DOWN - 0.3)) / G)).mul(mix(0.93, 1.02, r2)), t = t0.min(lands), k = t.div(lands), a = r3.sub(0.5).mul(1.5).mul(k), b = r4.sub(0.5).mul(1.5).mul(k);
    const near = exp(along.sub(this.broke.y).div(1.5).pow(2).negate()).mul(strip).mul(step(0, since)), shake = near.mul(sin(shared.time.mul(41).add(r1.mul(6)))).mul(0.004).sub(near.mul(0.012)).add(sin(shared.time.mul(47).add(r3.mul(6))).mul(0.006).mul(smoothstep(-0.05, 0.05, since.sub(along.div(19)))).mul(step(t0, 0)).mul(strip.oneMinus()));
    m.positionNode = tumble(q, a, b).add(vec3(mid.x, float(-0.12).sub(t.mul(t).mul(G / 2)).add(shake), along.negate())).mul(used);
    m.normalNode = T3.transformNormalToView(tumble(normalGeometry, a, b));
    const top = varying(vec2(mid.x.add(q.x), along.sub(q.z))), up = step(0.6, normalGeometry.y), sheet = photo(art.maps.roof, top, 4), raw = photo(art.maps.plaster, top.add(vec2(p.y, p.y)), 1.4), spots = noise(top.div(13)), cut = noise(top.div(3)).w;
    // Broken edges are pale, with a dark skin of tar on top.
    m.colorNode = mix(vec3(0.33, 0.31, 0.285).mul(grey(raw.color).mul(1.4).add(0.25)).mul(mix(0.7, 1.1, cut)).mul(mix(1, 0.18, step(0.38, p.y))), sheet.color.mul(mix(1, 1.45, spots.x)), up);
    m.roughnessNode = mix(0.95, sheet.rough, up); m.mrtNode = stillVelocity();
    return m;
  }

  reset() { this.wallBox = null; this.slabs = []; this.from = this.gone = Infinity; this.struck = false; this.hit.value.x = this.broke.value.x = 1e6; }
  showAll() { for (const o of [this.wall, this.ball, this.roof]) o.visible = true; }

  /** Builds what stands still: the crane, the steel under the roof and the floor below it. */
  draw(course: Course, o: number, things: Boxes, steel: Steel) {
    const walls = course.boxes.filter((b) => b.look === 'bricks' && b.x0 > 0), slabs = course.boxes.filter((b) => b.look === 'slab');
    if (!this.wallBox || !walls.includes(this.wallBox)) { this.wallBox = walls[0] ?? null; this.from = Infinity; this.struck = false; this.hit.value.x = 1e6; if (this.wallBox) this.side = Math.round(this.wallBox.s0) % 2 ? 1 : -1; }
    for (const b of walls) {
      const side = Math.round(b.s0) % 2 ? 1 : -1, up = b.y0 + CABLE + 1.35, s = (b.s0 + b.s1) / 2, box = (p: number, q: number, y0: number, y1: number, w: number) => steel(Math.min(p, q), Math.max(p, q), y0, y1, s - w, s + w);
      // The crane stands beside the house; its arm reaches over the wall.
      box(side * 9.6, side * 10.4, up - 90, up + 3, 0.4); box(-side * 1.4, side * 10.4, up + 0.1, up + 0.26, 0.32); box(-side * 1.4, side * 10.4, up + 1, up + 1.1, 0.05);
      for (let k = 0; k < 12; k++) box(side * (k - 1), side * (k - 0.92), up + 0.1, up + 1.05, 0.05);
      box(-0.2, 0.2, up - 0.12, up + 0.16, 0.2);
      for (const e of [-1, 1]) things.add(Math.min(e * 8.86, e * 9.1), Math.max(e * 8.86, e * 9.1), b.y0, b.y1 + 0.12, o - s - 0.24, o - s + 0.24, 5, KIND.wall, b.y0);
    }
    if (!slabs.includes(this.slabs[0])) { this.slabs = slabs.slice(0, 2); this.gone = Infinity; this.broke.value.x = 1e6; }
    for (let i = 0; i + 1 < slabs.length; i += 2) {
      const [a, c] = [slabs[i], slabs[i + 1]], s0 = a.s0 + 0.1, s1 = c.s1 - 0.1, y = a.y1;
      // The empty floor below, its outer walls, and the beams that carry the strip.
      things.add(-OUT, OUT, y - DOWN - 60, y - DOWN, o - s1, o - s0, 3, KIND.wall, y - DOWN - 60);
      for (const e of [-1, 1]) things.add(Math.min(e * (OUT - 0.3), e * OUT), Math.max(e * (OUT - 0.3), e * OUT), y - DOWN, y + 0.95, o - s1, o - s0, 3, KIND.wall, y - DOWN);
      for (const [p, q] of [[s0, a.s1 - 0.3], [c.s0 + 0.3, s1]]) for (const e of [-0.62, 0.5]) steel(e, e + 0.12, y - 0.52, y - 0.26, p, q);
      for (let s = s0 + 2; s < s1 - 1; s += 4.4) { steel(-OUT + 0.3, OUT - 0.3, y - 0.8, y - 0.52, s - 0.07, s + 0.07); for (const e of [-3.4, 3.2]) steel(e, e + 0.2, y - DOWN, y - 0.8, s - 0.1, s + 0.1); }
    }
  }

  /** `dt` is game time. */
  update(r: Runner, view: View, o: number, dt: number) {
    const w = this.wallBox, now = shared.time.value;
    this.wall.visible = this.ball.visible = !!w && w.s0 < view.s + 170 && w.s1 > view.s - 20;
    if (w && this.wall.visible) {
      const left = w.s0 - view.s;
      if (this.from === Infinity && left / Math.max(4, r.vs) < TO_WALL + LEAD) { this.from = now; this.onNoise('creak', 0.7); }
      // Whoever is faster than planned never meets a closed wall.
      if (!this.struck && left < 4 && now - this.from < TO_WALL) this.from = now - TO_WALL;
      const t = now - this.from;
      if (!this.struck && t >= TO_WALL) {
        this.struck = true; this.hit.value.set(now, -this.side, 0, 0);
        this.onNoise('crash', 1); this.onNoise('crack', 0.8); this.onDust(0, w.y0 + 0.4, o - w.s1 - 1.2, 0.6, 1.8);
      }
      this.wall.position.set(0, w.y0, o - (w.s0 + w.s1) / 2);
      const put = (time: number, out: Matrix4) => {
        this.e.set(Math.cos(ACROSS), 0, -this.side * Math.sin(ACROSS)); this.q.setFromAxisAngle(this.e, ballAngle(time));
        return out.compose(this.e.set(0, w.y0 + CABLE + 1.35, o - (w.s0 + w.s1) / 2), this.q, this.one);
      };
      put(t - dt, this.ballWas.value); this.ball.matrix.copy(put(t, this.ballNow));
    }
    const [a, c] = this.slabs;
    this.roof.visible = !!c && a.s0 < view.s + 170 && c.s1 > view.s - 14;
    if (!c || !this.roof.visible) return;
    const s0 = a.s0 + 0.1;
    this.roof.position.set(0, a.y1, o - s0);
    const long = c.s1 - 0.1 - s0;
    this.last.value = Math.round(long / CELL); this.size.value = long / this.last.value; this.broke.value.y = view.s - s0; this.broke.value.z = a.s1 - s0; this.broke.value.w = c.s0 - s0;
    if (this.gone === Infinity && (s0 - view.s) / Math.max(4, r.vs) < 1.15) {
      this.gone = now; this.broke.value.x = now;
      this.onNoise('creak', 0.9); this.onNoise('crash', 0.8); this.onDust(0, a.y1 - 1.2, o - (s0 + c.s1) / 2, 2.5, (c.s1 - s0) / 2);
    }
  }
}
