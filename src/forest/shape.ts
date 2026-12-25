import type { Course } from '../sim/course';
import { W } from '../sim/pieces';
import { topAt, type Box } from '../sim/types';
import type { Track } from '../bike/track';
import { EDGE, type Route } from '../wing/route';

// The shape of the land. Where the trail runs, the ground is exactly where the floors of the course are; beside it hills, valleys
// and gorges grow out of it. Everything follows from the course alone, so a place always looks the same.

const frac = (v: number) => v - Math.floor(v);
export const chance = (a: number, b = 0) => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
/** Soft noise from 0 to 1. */
export function soft(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (chance(i, j) * (1 - a) + chance(i + 1, j) * a) * (1 - b) + (chance(i, j + 1) * (1 - a) + chance(i + 1, j + 1) * a) * b;
}
export const step01 = (a: number, b: number, v: number) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** A gap in the trail with a stream far down in it. On its upper side (`u`) a waterfall comes down at `foot` metres from the trail. */
export interface Gorge { a: number; b: number; ya: number; yb: number; bed: number; u: -1 | 1; foot: number; wide: number; top: number }
/** A hill the trail goes through. */
/** `shut`: nobody comes out at its far end. */
export interface Cave { a: number; b: number; y: number; shut: boolean }
/** A shallow stream that crosses the dirt track: the height of its water, and how wide it is. */
export interface Brook { a: number; b: number; y: number }
/** A piece of the way that belongs to the rally bike. There the way winds, and `x` counts from its middle. */
export interface Dirt { track: Track; s0: number; y0: number; s1: number }
/** The valley of a flight: from the cliff down to the trail at its end. */
export interface Valley { route: Route; s0: number; y0: number; a: number; b: number }
const REACH = 16;

/** Everything about the land that one state of the course decides. */
export class Shape {
  readonly dirts: Dirt[]; readonly valleys: Valley[]; readonly brooks: Brook[] = [];
  readonly gorges: Gorge[] = []; readonly caves: Cave[] = [];
  /** Places where the trail begins, ends or steps up or down. */
  readonly breaks: { s: number; left: number | null; right: number | null }[] = [];
  /** Where rain water stays in a hollow of the trail: middle, half length and half width. */
  readonly pools: { s: number; x: number; long: number; wide: number; seed: number }[] = [];
  private floors: Box[]; private even = new Map<number, number>();

  constructor(course: Course) {
    this.floors = course.boxes.filter((b) => b.look === 'floor');
    this.dirts = course.tracks.map((d) => ({ track: d.track, s0: d.s0, y0: d.y0, s1: d.s0 + d.track.length })); for (const d of this.dirts) for (const c of d.track.creeks) this.brooks.push({ a: d.s0 + c.a, b: d.s0 + c.b, y: d.y0 + d.track.level(c) });
    this.valleys = course.soars.map((f) => ({ route: f.route, s0: f.s0, y0: f.y0, a: f.s0 + EDGE, b: f.s0 + f.route.roof }));
    const edges = [...new Set(this.floors.flatMap((b) => [b.s0, b.s1]).concat(this.dirts.flatMap((d) => d.track.lips.map((s) => d.s0 + s))))].sort((a, b) => a - b);
    for (const s of edges) {
      if (this.valleys.some((v) => Math.abs(s - v.b) < 0.1)) continue;
      const left = this.top(s, -1), right = this.top(s, 1);
      if (left === null || right === null || Math.abs(left - right) > 0.05) this.breaks.push({ s, left, right });
    }
    for (let i = 0; i + 1 < this.breaks.length; i++) {
      const p = this.breaks[i], q = this.breaks[i + 1]; if (p.right !== null || q.left !== null || this.valleyAt(p.s + 1)) continue;
      if (this.dirt((p.s + q.s) / 2)) { const id = Math.round(p.s * 10); this.gorges.push({ a: p.s, b: q.s, ya: p.left!, yb: q.right!, bed: Math.min(p.left!, q.right!) - 15, u: chance(id, 1) < 0.5 ? -1 : 1, foot: 13.5, wide: 7.5, top: 9 }); continue; }
      const long = q.s - p.s, deep = Math.min(24, 7.5 + 0.55 * long), id = Math.round(p.s * 10), wide = Math.min(7.5, 2.6 + long * 0.16 + 1.5 * chance(id, 3));
      this.gorges.push({ a: p.s, b: q.s, ya: p.left!, yb: q.right!, bed: Math.min(p.left!, q.right!) - deep, u: chance(id, 1) < 0.5 ? -1 : 1, foot: long > 14 ? 26 : 14, wide, top: 4 + 9 * chance(id, 2) });
    }
    for (const b of course.boxes) if (b.as === 'cave' && b.look === 'ceiling') this.caves.push({ a: b.s0, b: b.s1, y: b.y1, shut: course.boxes.some((q) => q.as === 'cave' && q.look === 'wall' && q.x0 > -W && q.x1 < W && q.s1 === b.s1) });
    // Feet and bodies have worn the ground hollow where one slides under something, and here and there between.
    const pool = (s: number, x: number, long: number, wide: number) => { const y = this.top(s); if (this.dirt(s) || y === null || [-1, 1].some((k) => { const t = this.top(s + k * long); return t === null || Math.abs(t - y) > 0.12; }) || this.pools.some((p) => Math.abs(p.s - s) < p.long + long + 2)) return; this.pools.push({ s, x, long, wide, seed: chance(s, 77) * 50 }); };
    for (const b of course.boxes) { const y = this.top(b.s0); if (y !== null && b.x0 < 0.6 && b.x1 > -0.6 && b.y0 - y > 0.55 && b.y0 - y < 1.6 && b.s1 - b.s0 < 12) pool((b.s0 + b.s1) / 2 + 0.6, 0.5 * (chance(b.s0, 71) - 0.5), 3.6 + 1.2 * chance(b.s0, 72), 1.35 + 0.5 * chance(b.s0, 73)); }
    if (this.floors.length) for (let k = Math.floor(this.floors[0].s0 / 27); k * 27 < this.floors[this.floors.length - 1].s1; k++) if (k > 0 && chance(k, 74) < 0.62) pool(k * 27 + 14 * chance(k, 75), 2.2 * (chance(k, 76) - 0.5), 1.1 + 1.5 * chance(k, 78), 0.6 + 0.6 * chance(k, 79));
  }

  /** The trail at `s`, seen from just before (-1) or just behind (1), or null over a gap. */
  top(s: number, from = 1): number | null {
    const d = this.dirt(s + from * 1e-6); if (d) { const t = d.track.top(s - d.s0, from); return t === null ? null : t + d.y0; }
    let y: number | null = null;
    for (const f of this.floors) if (from > 0 ? s >= f.s0 && s < f.s1 : s > f.s0 && s <= f.s1) { const t = topAt(f, s); if (y === null || t > y) y = t; }
    return y;
  }
  /** The valley of a flight at this place, not counting its rims. */
  valleyAt(s: number, more = 0) { for (const v of this.valleys) if (s > v.a - more && s < v.b + more) return v; return null; }
  dirt(s: number) { for (const d of this.dirts) if (s >= d.s0 && s < d.s1) return d; return null; }
  /** Where the middle of the way lies in the world, and how it turns aside. */
  mid(s: number) { const d = this.dirt(s); return d ? d.track.mid(s - d.s0) : 0; }
  dmid(s: number) { const d = this.dirt(s); return d ? d.track.dmid(s - d.s0) : 0; }
  /** Over gaps: the straight line from edge to edge. */
  private line(s: number): number {
    const d = this.dirt(s); if (d) return d.y0 + d.track.base(s - d.s0);
    const y = this.top(s); if (y !== null) return y;
    const g = this.gorges.find((q) => s >= q.a && s <= q.b); if (g) return mix(g.ya, g.yb, (s - g.a) / (g.b - g.a));
    const near = this.floors.reduce((a, b) => (Math.min(Math.abs(b.s0 - s), Math.abs(b.s1 - s)) < Math.min(Math.abs(a.s0 - s), Math.abs(a.s1 - s)) ? b : a)); return topAt(near, s);
  }
  /** The trail without its steps. */
  smooth(s: number) {
    const at = (k: number) => { let v = this.even.get(k); if (v === undefined) { let sum = 0, all = 0; for (let d = -14; d <= 14; d += 2) { const w = Math.exp(-(d * d) / 40); sum += w * this.line(k * 2 + d); all += w; } this.even.set(k, (v = sum / all)); } return v; };
    const k = Math.floor(s / 2); return mix(at(k), at(k + 1), s / 2 - k);
  }
  /** Hills and valleys beside the trail. */
  private hills(x: number, s: number) {
    const side = Math.sign(x) || 1, d = Math.max(0, Math.abs(x) - 6), lean = soft(s / 85 + side * 40, 7.3) * 1.15 - 0.42, far = Math.min(1, d / 22);
    let y = Math.max(-20, lean * d * (d / (d + 14))) + (soft(x / 7 + 90, s / 7) - 0.5) * 1.5 * Math.min(1, d / 4) + (soft(x / 24 + 30, s / 24) - 0.5) * 9 * far;
    for (const c of this.caves) y += Math.max(0, c.y - 1.2 - this.smooth((c.a + c.b) / 2) + 2.5 * (soft(x / 5, s / 5) - 0.5) - y * 0.5) * step01(W - 0.6, W + 1.6, Math.abs(x)) * step01(70, 24, Math.abs(x)) * step01(c.a - 5, c.a + 0.6, s) * step01(c.b + 5, c.b - 0.6, s);
    return y;
  }

  /** How far the ground lies at this place, 0 on the trail's level and 1 on the bed of a gorge. */
  private cut(g: Gorge, x: number, s: number) {
    const out = Math.max(0, Math.abs(x) - W), bend = (soft(x / 13 + g.a, 3.1) - 0.5) * Math.min(13, out * 0.9), more = Math.min(3.5, out * 0.25), a = g.a + bend - more, b = g.b + bend + more;
    if (s <= a || s >= b) return 0;
    const long = b - a, w = Math.min(long * 0.42, 1.2 + (Math.min(g.ya, g.yb) - g.bed) * 0.2), t = Math.min(s - a, b - s);
    return Math.min(1, (t / w) ** 0.5);
  }
  /** Where the middle of the stream is at `x`. */
  course(g: Gorge, x: number) { const out = Math.max(0, Math.abs(x) - W); return (g.a + g.b) / 2 + (soft(x / 13 + g.a, 3.1) - 0.5) * Math.min(13, out * 0.9); }

  /** How bare and rocky a valley is at this place: its cliffs and the banks of its stream. */
  bareness(v: Valley, x: number, s: number) { const r = s - v.s0, steep = v.route.bed(r - 1.5) - v.route.bed(r + 1.5); return Math.max(step01(2.2, 3.6, steep + 1.6 * (soft(x / 5, s / 5) - 0.5)), 0.95 * step01(7.4, 4.6, Math.abs(x - v.route.river(r)) + 3 * (soft(x / 3, s / 3) - 0.5))); }
  /** Height of the ground. `from` only matters exactly at a step of the trail. */
  height(x: number, s: number, from = 1) {
    let y = this.bare(x, s, from); for (const c of this.brooks) if (s > c.a - 14 && s < c.b + 14) { const bend = (soft(x / 9 + c.a, 5.1) - 0.5) * Math.min(12, Math.max(0, Math.abs(x) - 4)), k = step01(c.a + bend - 5, c.a + bend + 1.5, s) * step01(c.b + bend + 5, c.b + bend - 1.5, s) * step01(3.5, 6, Math.abs(x)); if (k > 0) y += (c.y - 0.42 + (soft(x / 2, s / 2) - 0.5) * 0.35 - y) * k; }
    // The passage between the worlds has a floor of its own.
    if (Math.abs(x) < 3.6) for (const f of this.floors) if (f.pass && s > f.s0 && s < f.s1) y -= 0.1 * step01(f.s0, f.s0 + 1, s) * step01(f.s1, f.s1 - 1, s) * step01(3.3, 2.9, Math.abs(x));
    return y;
  }
  private bare(x: number, s: number, from: number) {
    const v = this.valleys.find((q) => s >= q.a - 1 && s < q.b + 3), k = v ? (Math.abs(x) < W ? +(s > v.a || (s === v.a && from > 0)) : step01(v.a - 0.8, v.a + 4, s)) * step01(v.b + 2, v.b - 26, s) : 0;
    return k <= 0 ? this.usual(x, s, from) : k >= 1 ? this.valley(v!, x, s) : mix(this.usual(x, s, from), this.valley(v!, x, s), k);
  }
  /** The valley a flight goes through: a bed with a stream, steep sides, and woods above them. */
  private valley(v: Valley, x: number, s: number) {
    const r = s - v.s0, ax = Math.abs(x), way = Math.max(0, ax - 7) / 8, c = Math.abs(x - v.route.river(r)); let foot = 11, rise = 15, back = 23;
    for (const f of v.route.falls) if (f.side && x * f.side > 0) { const k = step01(f.wide * 1.5 + 5, f.wide * 0.5 + 1, Math.abs(r - f.s)); if (k > 0) { foot = mix(foot, 19.4, k); back = mix(back, 21, k); rise = mix(rise, f.top + 0.7, k); } }
    let y = v.y0 + v.route.bed(r) + rise * step01(foot, back, ax) + Math.max(0, ax - 21) * (0.42 + 0.4 * soft(s / 70 + Math.sign(x) * 9, 2.2));
    y += (soft(x / 6 + 40, s / 6) - 0.5) * 2.2 * Math.min(1, 0.35 + way) + (soft(x / 26 + 30, s / 26) - 0.5) * 11 * step01(17, 42, ax);
    // The banks come in and go back, so the water never has a straight edge.
    const wet = step01(6.6, 2.2, c * (0.72 + 0.75 * soft(s / 7 + Math.sign(x) * 30, x / 9)) + 1.5 * (soft(s / 2.3, x / 2.3) - 0.5)); return y - 1.5 * wet + (soft(x / 1.7, s / 1.7) - 0.5) * 0.5 * wet;
  }
  private usual(x: number, s: number, from: number) {
    const ax = Math.abs(x), side = step01(W + 0.15, W + 3.4, ax), g = this.gorges.find((q) => s > q.a - 12 && s < q.b + 12);
    let y = side > 0 ? this.smooth(s) + this.hills(x, s) : 0;
    const d = side < 1 && this.dirt(s + from * 1e-6);
    if (d && !(g && s > g.a && s < g.b)) { const r = s - d.s0; y = mix(d.y0 + d.track.ground(x, r, from) - 0.05 * Math.exp(-(((Math.abs(x) - 0.5) / 0.32) ** 2)) - 0.12 * d.track.mud(r) * soft(x * 0.8, s * 0.5) + (soft(x * 0.9, s * 0.9) - 0.4) * 0.12 * step01(2.4, 4, ax), y, side); }
    else if (side < 1) { const t = this.top(s, from) ?? (g ? mix(g.ya, g.yb, step01(g.a, g.b, s)) : this.line(s)); y = mix(t + (soft(x * 0.9, s * 0.9) - 0.4) * 0.07 * step01(1.2, 3, ax), y, side); }
    if (g) {
      const q = this.cut(g, x, s);
      if (q > 0) {
        const down = -x * g.u, bed = g.bed - Math.max(0, down - 12) * 0.12 + (soft(x / 3, s / 3) - 0.5) * 0.7, wall = step01(g.foot - 0.7, g.foot + 0.7, x * g.u);
        const mid = Math.abs(s - this.course(g, x)), rim = Math.max(y, g.ya, g.yb) + g.top - 1.3 * step01(g.wide * 0.75, g.wide * 0.35, mid);
        y = mix(mix(y, bed, q), rim, wall);
      }
      // The land behind the fall lies higher, else its water would come from nowhere.
      else { const wall = step01(g.foot - 4, g.foot + 2, x * g.u) * step01(g.b + 12, g.b + 1, s) * step01(g.a - 12, g.a - 1, s); if (wall > 0) y += (Math.max(0, Math.max(g.ya, g.yb) + g.top - y)) * wall; }
    }
    return y;
  }
  /** Which way the ground faces: the upward part of its normal, 1 where it is level. */
  level(x: number, s: number) { const e = 0.4, dx = this.height(x + e, s) - this.height(x - e, s), ds = this.height(x, s + e) - this.height(x, s - e); return 1 / Math.hypot(1, dx / (2 * e), ds / (2 * e)); }
  /** How deep a place lies in a puddle: 0 dry, from about 0.45 under water. */
  puddle(x: number, s: number) {
    const d = this.dirt(s); if (d) { const m = d.track.mud(s - d.s0); return m > 0 ? m * step01(4.6, 3.6, Math.abs(x)) * (0.3 + 0.5 * step01(0.42, 0.62, soft(x * 0.55 + 7, s * 0.26))) : 0; }
    let k = 0; for (const p of this.pools) { const a = (s - p.s) / p.long, b = (x - p.x) / p.wide; if (Math.abs(a) < 1.5 && Math.abs(b) < 1.5) k = Math.max(k, 1.15 - Math.hypot(a, b) * 0.7 + (soft(x * 0.9 + p.seed, s * 0.7) - 0.5) * 0.5); }
    return Math.min(1, Math.max(0, k));
  }
  /** The shelf of rock on which a waterfall bursts on its way down. */
  ledge(g: Gorge) { const top = Math.max(g.ya, g.yb) + g.top - 1.15; return { x: g.u * (g.foot - 1.7), y: g.bed + (top - g.bed) * (0.36 + 0.2 * chance(g.a, 11)) }; }
  gorgeAt(s: number, more = 0) { return this.gorges.find((g) => s > g.a - more && s < g.b + more); }
  /** The land from here on back to `s` is known for good. */
  static known(course: Course) { if (course.exit) return Infinity; const last = course.placed[course.placed.length - 1]; return (last.dirt || last.soar ? last.s1 : last.s0) - REACH; }
}
