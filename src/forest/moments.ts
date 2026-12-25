import { quads } from '../game/quads';
import { DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Vector4 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Course } from '../sim/course';

import { W } from '../sim/pieces';
import type { View } from '../game/camera';
import { layer } from '../game/layers';
import { moverVelocity } from '../game/metal';
import { Surface, T3, noise, shared, stillVelocity, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import type { ForestArt } from './art';
import { trunk } from './grow';
import { bird } from './life';
import { barkMatter, leafMatter, thingMatter } from './matter';
import { chance, type Shape } from './shape';
const { abs, attribute, cross, exp, float, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, uv, varying, vec2, vec3 } = T3;

/** The giant begins to fall when the runner is this far before it, and lies this far before it. */
const FALLS = 40, LIES = 13;
/** A boulder comes down between these two distances. */
const ROLLS = 52, RESTS = 15;
const LONG = 19, BATS = 54, CHIPS = 150, ROCKS = 5;
export type Noise = 'timber' | 'thud' | 'rumble' | 'bats';

/** Where a tall thing that tips over stands: 0 upright, 1 lying, with a small rebound. */
export function toppled(b: { s0: number }, s: number, f = 1) {
  const k = Math.min(1, Math.max(0, (s - (b.s0 - FALLS * f)) / ((FALLS - LIES) * f))), after = Math.max(0, s - (b.s0 - LIES * f)) / f;
  return 0.05 * k + 0.95 * k ** 4.2 - 0.022 * Math.abs(Math.sin(after * 1.1)) * Math.exp(-after * 0.7);
}

/** A tree that falls, or a rock that comes down: on foot, or `f` times as far ahead because one rides. `x` is the middle of the way there. */
interface Tall { s0: number; s1: number; y0: number; x: number; f: number; side?: number }
interface Rolls extends Tall { x0: number; x1: number; y1: number }
interface Mover { mesh: Mesh; was: { value: Matrix4 } }
/** Big things that happen just when the runner comes: a giant falls across the trail, a slope lets go of its rocks, bats leave the hollow tree. */
export class Moments {
  readonly group = new Group();
  onNoise: (what: Noise, k: number, pan: number) => void = () => {};
  /** Worth a slow scene. */
  onScene: (what: 'timber' | 'boulder' | 'bats') => void = () => {};
  onDust: (x: number, y: number, z: number, wide: number, long: number) => void = () => {};
  /** A tree is struck: only asked for in a thunderstorm. */
  onStrike: () => void = () => {};
  private tree: Mover[] = []; private rocks: Mover[] = []; private bats: Mesh; private chips: Mesh;
  private cave = uniform(new Vector4(0, -1e4, 0, -99)); private burst = uniform(new Vector4(0, -1e4, 0, -99)); private spread = uniform(new Vector4(5, 1, 1, 0));
  private done = new Map<string, number>(); private m = new Matrix4(); private turn = new Matrix4(); private shift = new Matrix4();

  constructor(parent: Group, art: ForestArt) {
    const mover = (make: (was: N) => Surface, g: Mesh['geometry'], size: 'large' | 'small' = 'large') => { const was = uniform(new Matrix4()), m = make(was); m.mrtNode = moverVelocity(was); const mesh = new Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; layer(mesh, size); this.group.add(mesh); return { mesh, was }; };
    // The giant stands along y with its foot at 0. It lies with its lower side at 0.95 above the trail.
    const parts = [trunk(20, 26, 0.09, 0, 0.72).rotateZ(Math.PI / 2).translate(0, 0.5, 0).scale(1.42, LONG, 1.42)];
    for (let k = 0; k < 14; k++) { const r = (i: number) => chance(k, i + 160), y = 11.5 + 7.2 * (k / 14), long = 1 + 2.6 * r(1), thick = 0.1 + 0.13 * r(2); parts.push(trunk(6, 4, 0.12, 0, 0.3).translate(0.5, 0, 0).scale(long, thick, thick).rotateZ(0.25 + 0.7 * r(3)).rotateY(k * 2.4 + r(4)).translate(0, y, 0)); }
    for (let k = 0; k < 13; k++) { const r = (i: number) => chance(k, i + 180), a = (k / 13) * 6.283; parts.push(trunk(5, 3, 0.1, 0, 0.1).rotateZ(Math.PI / 2).translate(0, -0.5, 0).scale(0.34, 0.5 + 0.9 * r(1), 0.24).rotateY(a).translate(Math.cos(a) * 0.5, 0.15, -Math.sin(a) * 0.5)); }
    const crown = art.shapes.get('bush0_leaf')!, green = []; for (let k = 0; k < 9; k++) { const r = (i: number) => chance(k, i + 200); green.push(crown.clone().scale(1.5 + r(1), 1.4 + r(2), 1.5 + r(3)).rotateY(k * 2.1).translate((r(4) - 0.5) * 2.6, 12.4 + 0.75 * k, (r(5) - 0.5) * 2.6)); }
    this.tree = [mover(() => { const m = barkMatter(art, true); m.side = DoubleSide; return m; }, mergeGeometries(parts)!), mover(() => leafMatter(art, float(1).greaterThan(0)), mergeGeometries(green)!)];
    const g = art.shapes.get('boulder')!; g.computeBoundingBox(); const box = g.boundingBox!, c = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2], size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
    const round = g.clone().translate(-c[0], -c[1], -c[2]).scale(2 / size[0], 2 / size[1], 2 / size[2]);
    for (let k = 0; k < ROCKS; k++) this.rocks.push(mover(() => thingMatter(art, float(1).greaterThan(0), true), round));

    // Bats: they all leave at once and pass the runner on every side.
    const b = new InstancedBufferGeometry(), one = bird(); b.setIndex(one.index); for (const n of ['position', 'normal', 'wing']) b.setAttribute(n, one.attributes[n]);
    b.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: BATS * 4 }, (_, i) => chance(i * 1.7, 211)), 4)); b.instanceCount = BATS;
    const s = attribute('seed', 'vec4'), wing = attribute('wing', 'float'), p = positionGeometry, path = (age: N): N => {
      const t = age.sub(s.x.mul(0.9)).max(0), a = s.y.mul(6.283), out = t.mul(mix(1.1, 2.6, s.z)).add(0.25);
      return this.cave.xyz.add(vec3(sin(a).mul(out).mul(1.15).add(sin(t.mul(7).add(s.w.mul(30))).mul(0.22)), sin(a.add(1.571)).mul(out).mul(0.55).add(t.mul(0.75)).add(sin(t.mul(9).add(s.x.mul(40))).mul(0.18)), t.mul(mix(6.5, 10, s.w))));
    };
    const age = shared.time.sub(this.cave.w), at = path(age), dir = normalize(path(age.add(0.04)).sub(at)), right = normalize(cross(dir, vec3(0, 1, 0))), up = cross(right, dir), beat = sin(shared.time.mul(mix(58, 74, s.y)).add(s.z.mul(20)).sub(abs(wing).mul(1.3))), alive = step(0.001, age.sub(s.x.mul(0.9))).mul(step(age, 5)), big = mix(0.34, 0.5, s.z).mul(alive);
    const bat = new Surface({ side: DoubleSide }), wide = p.x.mul(beat.abs().mul(0.3).oneMinus()), lift = p.y.mul(0.7).add(beat.mul(abs(wing)).mul(0.42)), deep = p.z.mul(mix(0.55, 1.35, abs(wing)));
    bat.positionNode = at.add(right.mul(wide.mul(big))).add(up.mul(lift.mul(big))).sub(dir.mul(deep.mul(big))); bat.colorNode = mix(vec3(0.012, 0.01, 0.009), vec3(0.03, 0.02, 0.015), varying(abs(wing))); bat.roughnessNode = float(1); bat.metalnessNode = float(0); bat.mrtNode = stillVelocity();
    this.bats = new Mesh(b, bat); this.bats.frustumCulled = false; this.bats.castShadow = false; this.bats.receiveShadow = true; this.group.add(this.bats);
    this.chips = chips(this.burst, this.spread); this.group.add(this.chips); this.group.name = 'moments'; parent.add(this.group);
  }

  reset() { this.done.clear(); this.cave.value.set(0, -1e4, 0, -99); this.burst.value.set(0, -1e4, 0, -99); for (const v of [...this.tree, ...this.rocks]) v.mesh.visible = false; }
  moved(shift: number) { this.cave.value.z += shift; this.burst.value.z += shift; }
  showAll() { for (const v of [...this.tree, ...this.rocks]) v.mesh.visible = true; }
  private once(what: string, s: number, job: () => void) { const key = `${what}${Math.round(s * 10)}`; if (this.done.has(key)) return; this.done.set(key, s); job(); if (this.done.size > 40) for (const [k, v] of this.done) if (v < s - 200) this.done.delete(k); }
  private scatter(x: number, y: number, z: number, wide: number, up: number, stone: number) { this.burst.value.set(x, y, z, shared.time.value); this.spread.value.set(wide, up, 1.2, stone); }
  private set(v: Mover, s: number, before: number, place: (s: number, out: Matrix4) => Matrix4) { place(before, v.was.value); place(s, v.mesh.matrix); v.mesh.matrixWorld.copy(v.mesh.matrix); v.mesh.visible = true; }

  update(course: Course, shape: Shape, view: View, ahead: number, originS: number) {
    const s = view.s, before = s - ahead, z = (at: number) => originS - at;
    // The giant.
    const talls: Tall[] = [...course.boxes.filter((b) => b.as === 'timber').map((b) => ({ s0: b.s0, s1: b.s1, y0: b.y0, x: 0, f: 1 })), ...course.tracks.flatMap((d) => d.track.giants.map((g) => ({ s0: d.s0 + g.s, s1: d.s0 + g.s + 1.4, y0: d.y0, x: d.track.mid(g.s), f: 2, side: g.side })))], t = talls.find((b) => b.s1 > s - 24); for (const v of this.tree) v.mesh.visible = false;
    if (t && t.s0 < s + 175) {
      const rides = t.f > 1, side = t.side ?? (chance(t.s0, 91) < 0.5 ? -1 : 1), mid = (t.s0 + t.s1) / 2, ground = shape.top(t.s0) ?? t.y0;
      const at = (q: number, out: Matrix4) => { const k = toppled(t, q, t.f); return out.makeTranslation(t.x + side * (W + (rides ? 2.6 : 1.7)), ground + 0.55 + (rides ? 0.5 : 1.08) * k, z(mid)).multiply(this.turn.makeRotationZ(side * (Math.PI / 2) * (0.03 + (rides ? 0.68 : 0.97) * k))).multiply(this.shift.makeRotationY(chance(t.s0, 92) * 6)); };
      for (const v of this.tree) this.set(v, s, before, at);
      if (s > t.s0 - (FALLS - 5) * t.f) this.once('creak', t.s0, () => { this.onNoise('timber', 0.8, side * 0.6); if (sky.rain.value > 0.5) this.onStrike(); });
      if (s > t.s0 - LIES * t.f) this.once('fell', t.s0, () => { this.onNoise('thud', 1, 0); this.onDust(t.x - (rides ? side * 7 : 0), ground + 0.1, z(mid), 0.8, 1.2); this.scatter(t.x, ground + (rides ? 4.2 : 0.5), z(mid), 6.5, rides ? 1.2 : 3.4, 0); this.onScene('timber'); });
    }
    // The slope: some rocks stop on the trail, others go right over it.
    const stones: Rolls[] = course.tracks.flatMap((d) => d.track.things.filter((q) => q.rolls).map((q) => { const s1 = d.s0 + q.s, x = d.track.mid(q.s), y = d.y0 + d.track.base(q.s), w = q.w / 2; return { s0: s1 - w, s1: s1 + w, y0: y - 0.06, y1: y + q.h, x0: q.u - w, x1: q.u + w, x, f: 1.35, side: q.rolls }; })), list: Rolls[] = [...course.boxes.filter((b) => b.as === 'boulder').map((b) => ({ s0: b.s0, s1: b.s1, y0: b.y0, y1: b.y1, x0: b.x0, x1: b.x1, x: 0, f: 1 })), ...stones].filter((b) => b.s1 > s - 20 && b.s0 < s + 150); let n = 0;
    for (const b of list) {
      if (n >= ROCKS - 2) break; const mid = (b.s0 + b.s1) / 2, xm = (b.x0 + b.x1) / 2, r = (b.x1 - b.x0) / 2 + 0.1, tall = (b.y1 - b.y0) / 2 + 0.06, side = b.side ?? (xm < 0 ? -1 : 1), seed = b.s0;
      this.set(this.rocks[n++], s, before, (q, out) => {
        const k = Math.min(1, Math.max(0, (q - (b.s0 - ROLLS * b.f)) / ((ROLLS - RESTS) * b.f))), e = 1 - (1 - k) ** 1.7, x = side * 30 * (1 - e) + xm * e, hop = Math.abs(Math.sin(k * 3.1416 * 4.5)) * 2.4 * (1 - k) ** 1.3, land = k >= 1 ? b.y0 : shape.height(x, mid);
        return this.pose(out, b.x + x, land + tall - 0.05 - 0.3 * k ** 6 + hop, z(mid), -(x - xm) / r, chance(seed, 93) * 6, r, tall, (b.s1 - b.s0) / 2 + 0.1);
      });
      if (s > b.s0 - (ROLLS - 6) * b.f) this.once('roll', b.s0, () => this.onNoise('rumble', 0.9, side * 0.7));
      if (s > b.s0 - (RESTS + 1) * b.f) this.once('stop', b.s0, () => { this.onNoise('thud', 0.7, xm / 5); this.onDust(b.x + xm, b.y0 + 0.1, z(mid), 1.4, 1.5); this.scatter(b.x + xm, b.y0 + 0.3, z(mid), 1.8, 3.2, 1); });
    }
    const last = list.filter((b) => !list.some((q) => q !== b && Math.abs(q.s0 - b.s0) < 30 && q.s0 > b.s0)).slice(0, 1);
    for (const b of last) for (let j = 0; j < 2; j++) {
      // One a good way ahead of the eyes, and one that flies right over the head.
      const over = b.s1 + (j ? 13 : 22) * (b.f > 1 ? 1.25 : 1), at = over + (j ? 6 : 11), side = b.side ?? (chance(b.s0, 95) < 0.5 ? -1 : 1), r = (j ? 0.95 : 1.15) * (b.f > 1 ? 1.25 : 1), base = shape.top(at) ?? b.y0;
      this.set(this.rocks[ROCKS - 2 + j], s, before, (q, out) => { const x = (side * (over - q) * 1.45) / b.f, land = shape.height(x, at), y = Math.max(land + r * 0.8, base + (j ? 2.75 : 2.5) + r * 0.5 - 0.032 * x * x + (j ? 0.05 : 0) * x * side); return this.pose(out, b.x + x, y, z(at), -x / r, chance(b.s0, 96 + j) * 6, r, r * 0.9, r); });
      if (s > over - 17 * b.f) this.once(`leap${j}`, b.s0, () => this.onNoise('rumble', 1, side * 0.8));
      if (j && s > over - 3.6 * b.f) this.once('over', b.s0, () => { this.onScene('boulder'); this.scatter(b.x + side * 5, base + 3.2, z(at), 2.5, 1.5, 1); });
    }
    for (; n < ROCKS - 2; n++) this.rocks[n].mesh.visible = false; if (!last.length) for (const v of this.rocks.slice(ROCKS - 2)) v.mesh.visible = false;
    // Bats sleep in the hollow tree.
    const h = course.boxes.find((b) => b.as === 'hollow' && b.look === 'beam' && b.s0 > s - 2 && b.s0 < s + 40);
    if (h && s > h.s0 - 13) this.once('bats', h.s0, () => { this.cave.value.set(0, h.y0 - 1.3, z(h.s0 + 6), shared.time.value); this.onNoise('bats', 1, 0); });
    if (h && s > h.s0 - 5) this.once('swarm', h.s0, () => this.onScene('bats'));
  }
  private pose(out: Matrix4, x: number, y: number, z: number, roll: number, own: number, rx: number, ry: number, rz: number) { return out.makeTranslation(x, y, z).multiply(this.turn.makeRotationZ(roll)).multiply(this.shift.makeScale(rx, ry, rz)).multiply(this.m.makeRotationY(own)); }
}

/** Bark, needles, earth and splinters that fly when something heavy lands. */
function chips(burst: N, spread: N) {
  const g = quads(1, 2);
  for (const [n, k] of [['seed', 221], ['dice', 222]] as const) g.setAttribute(n, new InstancedBufferAttribute(Float32Array.from({ length: CHIPS * 4 }, (_, i) => chance(i * 1.3, k)), 4)); g.instanceCount = CHIPS;
  const s = attribute('seed', 'vec4'), d = attribute('dice', 'vec4'), age = shared.time.sub(burst.w).max(0), leaf = step(0.45, s.w).mul(spread.w.oneMinus()), drag = mix(0.9, 2.8, leaf), slow = float(1).sub(exp(age.mul(drag).negate())).div(drag);
  const v = vec3(s.x.sub(0.5).mul(5.5), mix(0.35, 1.25, s.y).mul(spread.y), mix(-2.2, 3.4, s.z)), from = burst.xyz.add(vec3(d.x.sub(0.5).mul(2).mul(spread.x), d.y.mul(0.8), d.z.sub(0.5).mul(2).mul(spread.z)));
  // Heavy bits fly like stones, needles sink slowly.
  const fall = mix(age.mul(age).mul(4.9), age.sub(slow).mul(1.5).max(0), leaf), at = from.add(v.mul(mix(age.mul(exp(age.mul(-0.4))), slow.mul(1.6), leaf))).sub(vec3(0, fall, 0)).add(vec3(sin(age.mul(3).add(d.w.mul(20))), 0, sin(age.mul(2.3).add(d.x.mul(20)))).mul(leaf.mul(0.16).mul(age.min(1))));
  const a = age.mul(mix(3, 13, d.w)).add(s.x.mul(9)), b = age.mul(mix(2, 9, d.z)).add(s.y.mul(9)), e1 = normalize(vec3(sin(a), sin(b), sin(a.add(1.571)))), e2 = normalize(cross(e1, vec3(0.31, 0.9, 0.22))), size = mix(mix(0.03, 0.12, d.y.mul(d.y)), 0.055, leaf).mul(step(0.0001, age)).mul(smoothstep(3.6, 2.8, age)), q = positionGeometry;
  const m = new Surface({ side: DoubleSide }); m.positionNode = at.add(e1.mul(q.x.mul(size).mul(mix(2.1, 1.5, leaf)))).add(e2.mul(q.y.mul(size))).add(cross(e1, e2).mul(abs(q.x).mul(size).mul(0.6)));
  const rag = noise(uv().mul(0.33).add(vec2(varying(s.x).mul(7), varying(s.y).mul(5)))); m.maskNode = uv().sub(0.5).length().add(rag.x.sub(0.5).mul(0.7)).lessThan(0.47);
  m.colorNode = mix(mix(mix(vec3(0.16, 0.1, 0.055), vec3(0.055, 0.038, 0.024), varying(step(0.5, d.x))), vec3(0.11, 0.105, 0.095), varying(spread.w)), mix(vec3(0.055, 0.1, 0.02), vec3(0.2, 0.13, 0.03), varying(step(0.7, d.x))), varying(leaf)).mul(mix(0.7, 1.2, rag.y)); m.roughnessNode = float(0.9); m.metalnessNode = float(0); m.emissiveNode = (m.colorNode as N).mul(sky.even).mul(0.25).mul(now.soak.mul(0.3).oneMinus()); m.mrtNode = stillVelocity();
  const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; return mesh;
}
