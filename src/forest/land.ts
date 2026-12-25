import { BufferAttribute, BufferGeometry, Mesh, type Material, type Object3D } from 'three/webgpu';
import type { Course } from '../sim/course';
import { W } from '../sim/pieces';
import type { Box } from '../sim/types';
import { layer } from '../game/layers';
import { Shape, chance, soft, step01 } from './shape';

/** The ground is made in strips of this length across the way. */
export const LONG = 24;
const half = [0, 0.5, 1, 1.55, 2.1, 2.7, 3.4, 4.2, 4.9, 5.45, 5.9, 6.5, 7.3, 8.3, 9.5, 11, 12.6, 13.3, 13.8, 14.3, 14.8, 16, 18, 20.5, 23, 25, 25.6, 26.1, 26.7, 28.5, 32, 37, 44, 53, 65, 82];
const COLUMNS = [...half.slice(1).reverse().map((x) => -x), ...half];
/** In a gorge the wall is steepest at its top. */
const DOWN = [0.03, 0.1, 0.25, 0.5, 0.85, 1.35, 2, 2.8];

/** Collects corners of any shape; `mix` says how much trail, wetness and bare rock a corner shows, and how open to the sky it is. */
export class Clay {
  p: number[] = []; n: number[] = []; mix: number[] = []; i: number[] = [];
  get size() { return this.p.length / 3; }
  add(x: number, y: number, z: number, nx: number, ny: number, nz: number, trail: number, wet: number, rock: number, open: number) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.mix.push(trail, wet, rock, open); }
  geometry() {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('mix', new BufferAttribute(new Float32Array(this.mix), 4)); g.setIndex(new BufferAttribute(new Uint32Array(this.i), 1)); return g;
  }
}
const noise3 = (x: number, y: number, z: number, k: number) => soft(x + k * 17 + z * 0.37, y + z * 0.93) * 0.5 + soft(z + k * 5.3, x * 0.71 + y * 0.7) * 0.5;

/** A rock that fills a box: rounded and rough, but never far from where the body meets it. `rough` is how far it may stand out or back. `z` runs against `s`. */
/** A rock, made bit by bit: long walls would hold up the picture otherwise. */
export function* rock(c: Clay, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, rough: number, round: number, wet = 0, cell = 0.5, open = 1, below = false): Generator<void> {
  const low = [x0, y0, z0], high = [x1, y1, z1], size = high.map((v, k) => v - low[k]), r = Math.min(round, ...size.map((v) => v * 0.48)), first = c.size, known = new Map<string, number>();
  const corner = (p: number[]) => {
    const key = p.map((v) => v.toFixed(3)).join(), old = known.get(key); if (old !== undefined) return old;
    const core = p.map((v, k) => Math.min(high[k] - r, Math.max(low[k] + r, v))), d = p.map((v, k) => v - core[k]), l = Math.hypot(...d) || 1, n = d.map((v) => v / l);
    // Big ledges and small bumps; the same place always gives the same rock.
    const s = -p[2], big = noise3(p[0] * 0.55, p[1] * 0.8, s * 0.55, 1), ledge = Math.abs(((p[1] * 0.9 + big * 1.7) % 1) - 0.5) * 2, out = (big * 0.55 + noise3(p[0] * 1.9, p[1] * 2.3, s * 1.9, 2) * 0.3 + ledge * 0.25 - 0.62) * 2 * rough;
    const at = c.size; c.add(core[0] + n[0] * (r + out), core[1] + n[1] * (r + out * (n[1] > 0.7 ? 0.25 : 1)), core[2] + n[2] * (r + out), 0, 0, 0, 0, wet, 1, open * (0.55 + 0.45 * step01(y0, y0 + 0.8, p[1]))); known.set(key, at); return at;
  };
  for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
    if (axis === 1 && sign < 0 && y0 < y1 - 3 && !below) continue;
    const u = (axis + 1) % 3, v = (axis + 2) % 3, nu = Math.max(2, Math.round(size[u] / cell)), nv = Math.max(2, Math.round(size[v] / cell));
    const at = (i: number, j: number) => { const p = [0, 0, 0]; p[axis] = sign > 0 ? high[axis] : low[axis]; p[u] = low[u] + (size[u] * i) / nu; p[v] = low[v] + (size[v] * j) / nv; return corner(p); };
    let made = 0; for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { if (++made % 160 === 0) yield; const a = at(i, j), b = at(i + 1, j), d = at(i, j + 1), e = at(i + 1, j + 1); if (sign > 0) c.i.push(a, b, e, a, e, d); else c.i.push(a, e, b, a, d, e); }
  }
  normals(c, first);
}
/** Works out which way the corners from `first` on face. */
function normals(c: Clay, first: number) {
  const { p, n, i } = c; let k = i.length; while (k > 0 && i[k - 1] >= first) k -= 3;
  for (; k < i.length; k += 3) {
    const [a, b, d] = [i[k] * 3, i[k + 1] * 3, i[k + 2] * 3], ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const q of [a, b, d]) { n[q] += x; n[q + 1] += y; n[q + 2] += z; }
  }
  for (let q = first * 3; q < n.length; q += 3) { const l = Math.hypot(n[q], n[q + 1], n[q + 2]) || 1; n[q] /= l; n[q + 1] /= l; n[q + 2] /= l; }
}

/** One strip of ground from `from` to `from + LONG`, with z counted backward from `from`. */
export function* strip(c: Clay, shape: Shape, from: number): Generator<void> {
  const to = from + LONG, rows: [number, number][] = [];
  for (let k = 0; k <= 30; k++) rows.push([from + (LONG * k) / 30, k === 30 ? -1 : 1]);
  for (const b of shape.breaks) {
    const has = (s: number) => s > from + 0.01 && s < to - 0.01;
    if (has(b.s)) rows.push([b.s, -1], [b.s, 1]);
    if (b.right === null) for (const d of DOWN) if (has(b.s + d)) rows.push([b.s + d, 1]);
    if (b.left === null) for (const d of DOWN) if (has(b.s - d)) rows.push([b.s - d, 1]);
  }
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const wide = COLUMNS.length;
  let done = 0;
  for (const [s, side] of rows) {
    if (++done % 5 === 0) yield;
    const mid = shape.mid(s), turns = shape.dmid(s), dirt = shape.dirt(s + side * 1e-6), g = shape.gorgeAt(s, 6), cave = shape.caves.find((q) => s > q.a - 6 && s < q.b + 6), val = shape.valleyAt(s + side * 1e-6);
    for (const x of COLUMNS) {
      const y = shape.height(x, s, side), e = 0.35, ax = Math.abs(x), nx = shape.height(x - e, s, side) - shape.height(x + e, s, side), nz = shape.height(x, s + e, side) - shape.height(x, s - e, side) + turns * nx, l = Math.hypot(nx, 2 * e, nz);
      const near = val ? step01(5.4, 3, Math.abs(x - val.route.river(s - val.s0))) : 0, track = dirt ? step01(3.9, 2.7, ax + (soft(x * 0.7 + 5, s * 0.4) - 0.5) * 1.3) : 0, rut = dirt ? Math.exp(-(((ax - 0.5) / 0.32) ** 2)) * track : 0, trail = dirt ? track : val && s < val.b - 12 ? 0 : ax < 4.5 ? step01(2.5, 1.1, ax + (soft(x * 0.8 + 5, s * 0.55) - 0.5) * 1.6) : 0, wet = Math.max(0.3 * rut, near, val && s < val.b - 16 ? 0.62 * shape.bareness(val, x, s) : 0, g ? step01(1.6, 0.3, y - g.bed) : 0, cave && ax < 7 ? step01(4, 1, Math.min(Math.abs(s - cave.a), Math.abs(s - cave.b))) : 0, cave && s > cave.a && s < cave.b ? 0.5 : 0);
      c.add(x + mid, y, from - s, nx / l, (2 * e) / l, nz / l, trail + (ax < (dirt ? 5 : 3.5) ? shape.puddle(x, s) : 0), wet, dirt ? -track * (1 + dirt.track.mud(s - dirt.s0)) : val && s < val.b - 16 ? shape.bareness(val, x, s) : 0, val && s < val.b - 16 ? 0.68 : cave && s > cave.a && s < cave.b && ax < W ? 0.45 : g ? 0.45 + 0.55 * step01(g.bed, Math.min(g.ya, g.yb), y) : 1);
    }
  }
  for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k + 1 < wide; k++) { const a = r * wide + k, b = a + 1, d = a + wide, e = d + 1; c.i.push(a, b, e, a, e, d); }
}

/** The solid things of the course that are made of rock. */
export function* rocks(c: Clay, shape: Shape, boxes: readonly Box[], from: number): Generator<void> {
  const add = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number, rough: number, round: number, wet = 0, cell = 0.5, open = 1, below = false) => rock(c, x0, x1, y0, y1, from - s1, from - s0, rough, round, wet, cell, open, below);
  // Shadows are thrown by the undersides of things. Where a wall runs into a roof, light would shine through the seam: a slab inside the roof throws the shadow from higher up.
  const shade = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number) => add(x0, x1, y0, y1, s0, s1, 0, 0.2, 0, 4, 1, true);
  for (const b of boxes) {
    if (b.pass === 'out') continue;
    if (b.look === 'floor' || b.as === 'log' || b.as === 'hollow' || b.as === 'roots' || b.as === 'timber' || b.as === 'boulder' || b.look === 'plank' || b.look === 'girder' || b.look === 'panel') continue;
    yield;
    const ground = shape.top(b.s0 + 0.01) ?? b.y0, low = Math.max(b.y0, ground - 0.5, b.y1 - 12), tall = b.y1 - Math.max(b.y0, ground), side = b.x0 <= -W ? -1 : b.x1 >= W ? 1 : 0;
    // The passage between the worlds has its own walls; the hill keeps clear of them.
    if (b.pass && b.x0 > -W && b.x1 < W) continue;
    if (b.pass) { const roof = b.look === 'ceiling'; yield* add(roof ? b.x0 - 6 : side < 0 ? b.x0 - 2 : b.x0 + 0.85, roof ? b.x1 + 6 : side > 0 ? b.x1 + 2 : b.x1 - 0.85, b.y0 + (roof ? 0.9 : -0.4), b.y1 + (roof ? 0 : 1.9), b.s0 - (roof ? 0.6 : 0), b.s1, roof ? 0.5 : 0.26, roof ? 2.4 : 1.1, 0.8, 0.5, 0.62, roof); if (roof) yield* shade(b.x0 - 5, b.x1 + 5, b.y0 + 1.8, b.y1 - 0.8, b.s0, b.s1); continue; }
    if (b.as === 'cave') { const roof = b.look === 'ceiling'; yield* add(roof ? b.x0 - 6 : side < 0 ? b.x0 - 2 : b.x0, roof ? b.x1 + 6 : side > 0 ? b.x1 + 2 : b.x1, b.y0 - (roof ? 0 : 0.4), b.y1 + (roof ? 0 : 1.9), b.s0 - (roof ? 0.6 : 0), b.s1 + (roof ? 0.6 : 0), roof ? 0.5 : 0.26, roof ? 2.4 : 1.1, 0.8, 0.5, 0.62, roof); if (roof) yield* shade(b.x0 - 5, b.x1 + 5, b.y0 + 1.6, b.y1 - 0.8, b.s0, b.s1); continue; }
    if (b.as === 'stone') { yield* add(b.x0 - 0.15, b.x1 + 0.15, b.y1 - 3.2, b.y1 + 0.03, b.s0 - 0.1, b.s1 + 0.1, 0.1, 0.8, 0.55, 0.4); yield* add(b.x0 - 0.9, b.x1 + 0.8, b.y0 - 1, b.y1 - 1.6, b.s0 - 0.5, b.s1 + 0.5, 0.5, 1.6, 0.8, 0.8); continue; }
    if (b.run) { yield* add(b.x0 - (side < 0 ? 1.2 : 0), b.x1 + (side > 0 || b.x0 > 0 ? 1.2 : 0), shape.top(b.s0) === null || shape.top((b.s0 + b.s1) / 2) === null ? b.y1 - 9 : low, b.y1, b.s0, b.s1, 0.09, 0.45, 0, 0.55); continue; }
    // Logs are drawn elsewhere: whatever lies right across the way and is low, or hangs over it.
    const across = b.x1 - b.x0 > 2 * W - 0.5; if (b.look === 'beam' || (across && tall < 1.2)) continue;
    // Big rocks at the edge of the trail go on into the wood.
    yield* add(side < 0 ? b.x0 - 1.6 : b.x0, side > 0 ? b.x1 + 1.6 : b.x1, low, b.y1 + 0.04, b.s0 - (b.climb ? 0 : 0.05), b.s1 + (tall > 1.6 && side ? 0.7 : 0.1), Math.min(0.34, tall * 0.17), Math.min(1.5, tall * 0.46), 0, 0.34);
  }
  // Needles and caves of the valleys that are flown through.
  for (const v of shape.valleys) for (const b of v.route.solids) {
    if (v.s0 + b.s0 < from || v.s0 + b.s0 >= from + LONG || b.kind === 'trunk' || b.kind === 'log') continue;
    yield;
    const s0 = v.s0 + b.s0, s1 = v.s0 + b.s1, y0 = v.y0 + b.y0, y1 = v.y0 + b.y1;
    if (b.kind === 'post') { yield* add(b.x0 - 0.1, b.x1 + 0.1, y0 - 1, y1 + 1, s0, s1, 0.22, 0.7, 0.7, 0.55, 0.6); continue; }
    // What the body could touch keeps its place; everything else may bulge.
    const roof = b.kind === 'roof', big = b.kind === 'crag' ? 1.1 : 0.7;
    yield* add(b.x0 + (b.x0 > -14 && !roof ? 0.4 : 0), b.x1 - (b.x1 < 14 && !roof ? 0.4 : 0), y0 + (roof ? 0.4 : b.kind === 'flank' ? -3.2 : 0), y1 - (b.kind === 'foot' ? 0.35 : b.kind === 'flank' ? -3.2 : 0), s0 - (b.kind === 'flank' ? 0.7 : 0), s1 + (b.kind === 'flank' ? 0.7 : 0), big, roof || b.kind === 'crag' ? 3.2 : 1.6, b.kind === 'crag' ? 0.2 : 0.75, 1.35, b.kind === 'crag' ? 1 : 0.7, roof);
    // Weather has broken lumps and steps out of it: no edge up there is straight.
    if (roof) yield* shade(b.x0 + 3, b.x1 - 3, y0 + 2, y1 - 2.5, s0 + 1, s1 - 1);
    if (roof || b.kind === 'crag') for (let k = 0, n = roof ? 9 : 5; k < n; k++) {
      yield; const q = (i: number) => chance(b.s0 * 1.7 + b.x0 + k * 3.1, i + 230), inner = roof ? 0 : b.x0 > -14 ? 1 : -1, x0 = b.x0 + 3, x1 = b.x1 - 3, x = x0 + (x1 - x0) * (roof ? (k + q(1)) / n : (k + 0.5) / n), wide = 3 + 4.5 * q(2), deep = 3 + 4 * q(3), tall = 1.5 + 6.5 * q(4) ** 1.5 * (roof ? 1 : 1.2), z = s0 + (s1 - s0) * (roof ? (k % 2 ? 0.1 : 0.85) + 0.1 * q(5) : 0.25 + 0.5 * q(5));
      const lx = Math.max(x - wide, roof ? -99 : b.x0 + (inner > 0 ? 0.6 : 0)), hx = Math.min(x + wide, roof ? 99 : b.x1 - (inner < 0 ? 0.6 : 0)); yield* add(lx, hx, y1 - 4 - 5 * q(6), y1 + tall, z - deep * 0.6, z + deep * 0.6, 1.2, 4, 0.1, 1.2);
    }
  }
  // A face of rock wherever the trail steps up or down, and at the rims of the gorges.
  for (const b of shape.breaks) {
    if (b.s < from || b.s >= from + LONG) continue;
    const l = b.left, r = b.right, up = l !== null && r !== null, y1 = Math.max(l ?? -1e9, r ?? -1e9), y0 = up ? Math.min(l!, r!) - 0.4 : y1 - 4.5 - 2 * chance(b.s), faces = (r ?? -1e9) > (l ?? -1e9) ? 1 : -1;
    if (y1 - y0 < 1) continue;
    yield;
    const dirt = shape.dirt(b.s); if (dirt && dirt.track.gaps.length && !up) { const m = shape.mid(b.s); yield* rock(c, m - W - 1.7, m + W + 1.7, y0 - 3, Math.min(y1, dirt.y0 + dirt.track.base(b.s - dirt.s0)) - 0.35, from - b.s - (faces > 0 ? 1.7 : 0.1), from - b.s + (faces > 0 ? 0.1 : 1.7), 0.2, 0.4, 0.25, 0.6); continue; } if (dirt) continue;
    yield* rock(c, -W - 1.7, W + 1.7, y0, y1 - 0.015, from - b.s - (faces > 0 ? 1.6 : 0.02), from - b.s + (faces > 0 ? 0.02 : 1.6), 0.13, 0.28, up ? 0 : 0.25, 0.5);
  }
}

/** All the ground that is near, strip by strip. At most one new strip is made for each picture. */
export class Land {
  private strips = new Map<number, Mesh>();
  constructor(private parent: Object3D, private material: Material) {}
  reset() { this.job = null; for (const m of this.strips.values()) this.drop(m); this.strips.clear(); }
  private drop(m: Mesh) { this.parent.remove(m); m.geometry.dispose(); }
  /** Strips in use now. */
  get list() { return [...this.strips.keys()]; }
  /** The strip in the making: a little of it in every picture, so that no picture has to wait. */
  private job: { k: number; steps: Generator<void>; clay: Clay } | null = null;
  /** Returns the strip that is new, or null: then there is nothing to do, or it is not ready yet. */
  update(course: Course, shape: Shape, s: number, back: number, ahead: number, atOnce: boolean): number | null {
    for (const [k, m] of this.strips) if ((k + 1) * LONG < s - back - LONG) { this.drop(m); this.strips.delete(k); }
    const known = Shape.known(course);
    if (!this.job) for (let k = Math.floor((s - back) / LONG); k * LONG < s + ahead; k++) {
      if (this.strips.has(k)) continue;
      const from = k * LONG, clay = new Clay(); if (from + LONG > known) return null;
      this.job = { k, clay, steps: (function* () { yield* strip(clay, shape, from); yield* rocks(clay, shape, course.boxes.filter((b) => b.s0 >= from && b.s0 < from + LONG), from); })() }; break;
    }
    const job = this.job; if (!job) return null;
    for (const end = performance.now() + 1.6; ;) { if (job.steps.next().done) break; if (!atOnce && performance.now() > end) return null; }
    this.job = null; const { k, clay } = job, m = new Mesh(clay.geometry(), this.material);
    m.castShadow = m.receiveShadow = true; layer(m, 'large'); m.geometry.computeBoundingSphere(); m.name = 'land'; this.strips.set(k, m); this.parent.add(m); return k;
  }
  place(originS: number) { for (const [k, m] of this.strips) { m.position.z = originS - k * LONG; m.updateMatrixWorld(); } }
}
