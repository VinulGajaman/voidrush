import { randomFrom } from '../sim/random';

// The dirt track through the forest. `s` is metres along it, `u` metres beside its middle; its middle winds through the wood (`mid`),
// and its height is a gentle base with mounds of earth on it. Everything about the ride, the land and the drawing comes from here.

const { min, max, abs, PI, cos } = Math;
const clamp = (v: number, a: number, b: number) => max(a, min(b, v));
const smooth = (k: number) => { k = clamp(k, 0, 1); return k * k * k * (k * (k * 6 - 15) + 10); };
/** Slope and curve of `smooth`. */
const smooth1 = (k: number) => (k <= 0 || k >= 1 ? 0 : 30 * k * k * (k - 1) ** 2), smooth2 = (k: number) => (k <= 0 || k >= 1 ? 0 : 60 * k * (2 * k * k - 3 * k + 1));

/** Where the bike stands, where the rider gets off, and half the wheelbase. */
export const STAND = 17, OFF = 34, AXLE = 0.7175;
/** How far the rider may leave the middle, and how wide the earth is bare. */
export const EDGE = 4.1, BARE = 3.3;

export type SceneKind = 'bends' | 'rollers' | 'mud' | 'table' | 'gorge' | 'creek' | 'slalom' | 'hops' | 'step' | 'giant' | 'rocks';
/** A jump: the earth rises from `a` to its lip at `lip`, and comes down again from `down` to `b`. `open` means that there is nothing between. */
export interface Jump { a: number; lip: number; down: number; b: number; h: number; land: number; open: boolean; big: boolean }
/** Something solid: a stone or a stump to go round, or a log right across the way to hop over. */
export interface Thing { kind: 'stone' | 'stump' | 'log'; s: number; u: number; w: number; h: number; seed: number; /** It comes down the slope just before the rider does. */ rolls?: number }
export interface Stretch { a: number; b: number }

export class Track {
  readonly length: number; readonly rise: number;
  readonly jumps: Jump[] = []; readonly things: Thing[] = []; readonly muds: Stretch[] = []; readonly creeks: Stretch[] = []; readonly waves: (Stretch & { n: number; h: number })[] = [];
  /** Deep gaps with a river in them. */
  readonly gaps: Stretch[] = [];
  /** Trees that fall over the way just before the rider goes under them, and the side they stand on. */
  readonly giants: { s: number; side: number }[] = [];
  /** Steps down of the ground itself. */
  private steps: { s: number; h: number }[] = [];
  readonly scenes: { kind: SceneKind; a: number; b: number }[] = [];
  /** The middle goes from `x0` to `x1` on each of these. */
  private bends: { a: number; b: number; x0: number; x1: number }[] = [];
  private hills: { a: number; b: number; h: number }[] = [];

  constructor(readonly seed: number, only?: SceneKind[]) {
    const random = randomFrom(seed), at = (a: number, b: number) => a + (b - a) * random(), is = (p: number) => random() < p, either = <T>(a: T, b: T): [T, T] => (is(0.5) ? [a, b] : [b, a]);
    const [b1, b2] = either<SceneKind>('bends', 'slalom'), [, r2] = either<SceneKind>('rollers', 'hops'), [w1, w2] = either<SceneKind>('mud', 'creek');
    const parts: SceneKind[] = [b1, 'table', w1, 'giant', 'gorge', 'rocks', w2, b2, 'step', 'table'], plan: SceneKind[] = only ?? (is(0.4) ? [r2, 'step', w1, 'rocks', b2, 'gorge', w2, 'table', 'giant', 'table'] : parts);
    let s = 48, x = 0, side = is(0.5) ? 1 : -1, tables = 0; const bend = (long: number, to: number) => { this.bends.push({ a: s, b: s + long, x0: x, x1: to }); s += long; x = to; };
    for (const kind of plan) {
      const a = s;
      if (kind === 'bends') { for (let k = 0, n = is(0.5) ? 3 : 4; k < n; k++) { bend(at(40, 46), side * at(3.6, 6.2)); side = -side; } this.hills.push({ a, b: s, h: at(1.2, 2.6) }); s += 8; }
      else if (kind === 'slalom') {
        bend(48, side * at(3, 5)); side = -side; bend(48, side * at(2, 4)); side = -side; let u = is(0.5) ? 1 : -1;
        for (let q = a + 18; q < s - 10; q += at(17, 21)) { const stone = is(0.6), w = stone ? at(1.5, 2.1) : at(1.0, 1.3); this.things.push({ kind: stone ? 'stone' : 'stump', s: q, u: u * at(0.9, 1.7), w, h: stone ? at(0.95, 1.3) : at(0.9, 1.1), seed: random() }); if (is(0.45)) this.things.push({ kind: 'stone', s: q + at(-1, 1), u: -u * at(3.5, 3.9), w: 1.2, h: 0.8, seed: random() }); u = is(0.8) ? -u : u; }
        s += 10;
      } else if (kind === 'rollers') { const n = 6, long = at(8.6, 9.6); this.waves.push({ a: s + 6, b: s + 6 + n * long, n, h: at(0.62, 0.78) }); s += 14 + n * long; }
      else if (kind === 'mud') { bend(22, x); bend(44, x + side * at(1.5, 3) * (abs(x) > 4 ? -Math.sign(x) * side : 1)); this.muds.push({ a: a + 12, b: s - 6 }); s += 8; }
      else if (kind === 'table') { const big = tables++ > 0, h = big ? at(2.7, 3.0) : at(1.9, 2.2), ramp = h * 5.2, lip = s + 6 + ramp, gap = big ? at(18, 20) : at(13, 15); this.jumps.push({ a: s + 6, lip, down: lip + gap, b: lip + gap + h * 5.6, h, land: h - 0.15, open: false, big }); s = lip + gap + h * 5.6 + 26; }
      else if (kind === 'gorge') {
        // Straight ahead, and all the speed there is.
        if (abs(x) > 3) bend(40, Math.sign(x) * 2); const h = 2.7, lip = s + 12 + h * 5.2, gap = at(18, 20.5); this.jumps.push({ a: s + 12, lip, down: lip + gap, b: lip + gap + 11, h, land: 1.7, open: true, big: true }); this.gaps.push({ a: lip, b: lip + gap }); s = lip + gap + 11 + 34;
      } else if (kind === 'creek') { bend(20, x); const c = s; bend(16, x); this.creeks.push({ a: c, b: c + at(11, 13) }); bend(20, x); }
      else if (kind === 'hops') { const n = 3; let q = s + 14; for (let k = 0; k < n; k++) { this.things.push({ kind: 'log', s: q, u: 0, w: 9, h: at(0.36, 0.44), seed: random() }); q += at(21, 25); } this.hills.push({ a: s, b: q, h: at(0.5, 1.1) }); s = q + 2; }
      else if (kind === 'giant') { this.giants.push({ s: s + 58, side: is(0.5) ? 1 : -1 }); s += 84; }
      else if (kind === 'rocks') { const from = is(0.5) ? 1 : -1; let u = is(0.5) ? 1 : -1, q = s + 44; for (let k = 0; k < 3; k++) { this.things.push({ kind: 'stone', s: q, u: u * at(1.0, 1.7), w: at(1.9, 2.3), h: at(1.35, 1.7), seed: random(), rolls: from }); u = -u; q += at(18, 22); } s = q + 40; }
      else if (kind === 'step') { const h = 1.1, lip = s + 10 + h * 5, fall = at(2.4, 3); this.jumps.push({ a: s + 10, lip, down: lip, b: lip, h, land: 0, open: false, big: true }); this.steps.push({ s: lip, h: fall }); s = lip + 48; }
      this.scenes.push({ kind, a, b: s });
    }
    bend(44, 0); this.length = s + 74; this.rise = -this.steps.reduce((v, q) => v + q.h, 0);
  }

  /** From here on the bike slows down by itself and the rider gets off. */
  get end() { return this.length - 64; }

  private bendAt(s: number) { return this.bends.find((q) => s >= q.a && s < q.b); }
  /** Where the middle of the way is, how it turns aside and how it curves. */
  mid(s: number) { const q = this.bendAt(s); if (q) return q.x0 + (q.x1 - q.x0) * smooth((s - q.a) / (q.b - q.a)); let x = 0; for (const p of this.bends) if (p.b <= s) x = p.x1; return x; }
  dmid(s: number) { const q = this.bendAt(s); return q ? ((q.x1 - q.x0) * smooth1((s - q.a) / (q.b - q.a))) / (q.b - q.a) : 0; }
  curve(s: number) { const q = this.bendAt(s); return q ? ((q.x1 - q.x0) * smooth2((s - q.a) / (q.b - q.a))) / (q.b - q.a) ** 2 : 0; }

  /** The ground without the mounds. */
  base(s: number) {
    let y = 0; for (const h of this.hills) if (s > h.a && s < h.b) y += h.h * 0.5 * (1 - cos((2 * PI * (s - h.a)) / (h.b - h.a)));
    for (const q of this.steps) if (s >= q.s) y -= q.h;
    for (const c of this.creeks) y -= 0.75 * smooth((s - c.a + 7) / 7) * smooth((c.b + 7 - s) / 7);
    for (const m of this.muds) y -= 0.14 * smooth((s - m.a + 3) / 5) * smooth((m.b + 3 - s) / 5);
    return y;
  }
  /** The earth heaped on it in the middle. */
  private mound(s: number) {
    for (const j of this.jumps) if (s > j.a && s < j.b) {
      // The way up gets steeper to the lip, like the ones that riders build.
      if (s < j.lip) return j.h * ((s - j.a) / (j.lip - j.a)) ** 1.75;
      if (s < j.down) return j.open ? j.land : j.h + (j.land - j.h) * ((s - j.lip) / (j.down - j.lip));
      const k = (s - j.down) / (j.b - j.down); return j.land * (k < 0.5 ? 1 - 1.25 * k - 0.0 : 0.375 * (1 - smooth((k - 0.5) / 0.5)) / 1);
    }
    for (const w of this.waves) if (s > w.a && s < w.b) return w.h * 0.5 * (1 - cos((2 * PI * w.n * (s - w.a)) / (w.b - w.a)));
    return 0;
  }
  /** Height of the middle, or null over a gap. Seen from just before (-1) or just behind (1). */
  top(s: number, from = 1): number | null { s += from * 1e-5; for (const g of this.gaps) if (s > g.a && s < g.b) return null; return this.base(s) + this.mound(s); }
  /** Height of the ground anywhere on the way. Over a gap it is far down. */
  ground(u: number, s: number, from = 1) {
    s += from * 1e-5; for (const g of this.gaps) if (s > g.a && s < g.b) return this.base(s) - 14;
    const au = abs(u), k = this.curve(s), out = max(0, -Math.sign(k) * u - 0.7), bank = min(1.15, 0.13 * out * out) * min(1, abs(k) / 0.02);
    let y = this.base(s) + bank; const m = this.mound(s); if (m > 0) y += m * (1 - smooth((au - 3.3) / 1.5));
    return y;
  }
  /** The places where the ground breaks off: the drawing needs an edge there. */
  get lips() { return [...this.jumps.flatMap((j) => (j.open ? [j.lip, j.down] : [j.lip])), ...this.steps.map((q) => q.s)].filter((v, i, a) => a.indexOf(v) === i); }

  /** How much mud there is, 0 to 1. */
  mud(s: number) { let k = 0; for (const m of this.muds) k = max(k, min(smooth((s - m.a) / 4), smooth((m.b - s) / 4))); return k; }
  /** How deep the water of a stream stands over the way, in metres. */
  water(s: number) { for (const c of this.creeks) if (s > c.a - 7 && s < c.b + 7) return max(0, this.level(c) - this.base(s)); return 0; }
  /** The height of the water in a stream. */
  level(c: Stretch) { return this.base((c.a + c.b) / 2) + 0.3; }
  /** Nothing may hang low over these places. */
  high(s: number, more = 0) { return this.jumps.some((j) => s > j.lip - 12 - more && s < j.b + 14 + more) || this.giants.some((g) => abs(s - g.s) < 13 + more); }
  /** The slowest speed at which the next gap can still be crossed, or 0. */
  need(s: number) { const g = this.gaps.find((q) => s > q.a - 70 && s <= q.a + 1); return g ? 19.5 : 0; }
  /** How far to the side the rider can go here: next to a mound there is less room. */
  room(s: number) { return this.jumps.some((j) => s > j.a - 6 && s < j.b + 4) ? 2.7 : EDGE; }
}
