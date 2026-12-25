import { randomFrom } from '../sim/random';

/** Something that stands in the way of the flight; lengths count from the beginning of the piece, heights from its first roof. */
export interface Solid { x0: number; x1: number; y0: number; y1: number; s0: number; s1: number; kind: Look }
/** walk: a glass bridge between two houses; tower: a slim house in the canyon; deck: floors of a house the flight goes through; jib, mast, load: a crane. */
/** In the forest: trunk, a living giant; log: a fallen one from slope to slope; crag: a needle of rock; roof, foot, flank, post: the rock round a cave behind a waterfall. */
export type Look = 'walk' | 'tower' | 'deck' | 'wall' | 'jib' | 'mast' | 'load' | 'pillar' | 'trunk' | 'log' | 'crag' | 'roof' | 'foot' | 'flank' | 'post';
/** A good place to go through: the middle of what is open there. */
export interface Gate { s: number; x: number; y: number; w: number; h: number }
/** Warm air that rises over a vent. */
export interface Warm { s: number; x: number; r: number; up: number }
export interface Sheet { x0: number; x1: number; y0: number; y1: number; s: number }
export type Part = 'walks' | 'slot' | 'through' | 'crane' | 'open' | 'trunks' | 'logs' | 'crags' | 'cave';
/** A waterfall that comes down at the side of the valley, or, with side 0, across the way. */
export interface Fall { s: number; side: -1 | 0 | 1; x: number; wide: number; top: number; way: -1 | 1 }

/** The corridor to the window: open roof, then the house, and the edge behind the glass. */
export const HALL = { a: 12, b: 52 }, EDGE = HALL.b;
/** How far below the first roof the last one lies, half the width between the fronts of the houses, and the roof at the end. */
export const DROP = 430, CANYON = 14.2, STAND = 58;
/** Half the thickness of a giant tree where one flies past, and how far below the way the bed of the valley lies. */
export const TRUNK = 1.3, UNDER = 18;
/** Metres down for each metre forward that a good suit holds, and where the glide begins after the dive. */
const GLIDE = 0.4;
/** The last part: how steep it goes down for speed, the load of the pull up, the speed at which the suit no longer carries, and how high above the roof its edge is passed. */
const FLARE = { steep: 0.62, load: 2.2, slow: 25, over: 4.2 };
/**
 * A person of 85 kg with suit and gear, 1.9 square metres of cloth. A suit like this carries at best about 3.4 metres
 * forward for every metre down, at some 40 m/s, as the best pilots reach; slower or steeper it sinks faster.
 */
export const SUIT = { mass: 85, area: 1.9, air: 1.2, drag: 0.06, induced: 0.35, most: 1.15, gravity: 9.81 };
/** Seconds until arms and legs open, how much lift there is head down, and the load at which the pilot pulls out. */
export const DIVE = { opens: 0.55, lift: 0.1, fast: 36, load: 2.7 };
/** How far the cloth is filled with air after `dt` more, at the speed `v`. */
export const fill = (full: number, time: number, v: number, dt: number) => Math.min(1, full + dt * (time > DIVE.opens ? 0.35 + v / 34 : 0));

/** The way of a good dive from the edge, worked out with the same air as the flight itself: falls for speed, then curves out into the glide. */
const dive = (() => {
  const list = [{ s: 0, y: 0 }], dt = 1 / 120; let s = 0, y = 0, vs = 11, vy = 0.6, full = 0, lift = 0, out = false;
  for (let t = 0; t < 12; t += dt) {
    const v = Math.hypot(vs, vy), q = (0.5 * SUIT.air * v * v * SUIT.area) / SUIT.mass; full = fill(full, t, v, dt); out ||= v > DIVE.fast;
    const want = out ? Math.min(0.85, (DIVE.load * SUIT.gravity) / q) : DIVE.lift; lift += (want * full - lift) * (1 - Math.exp(-8.5 * dt));
    const L = q * lift, D = q * (SUIT.drag + (1 - full) * 0.1 + SUIT.induced * lift * lift);
    vs += ((-L * vy - D * vs) / v) * dt; vy += ((L * vs - D * vy) / v - SUIT.gravity) * dt; s += vs * dt; y += vy * dt;
    if (s - list[list.length - 1].s > 2) list.push({ s, y });
    if (out && -vy / vs < GLIDE) break;
  }
  return list;
})();
export const DIVED = dive[dive.length - 1];

/** The end of the flight, worked out in the same way: down for speed, up again, level while the speed goes, and a soft drop at last. */
const flare = (() => {
  const list = [{ s: 0, y: 0 }], dt = 1 / 120, slope = Math.atan(GLIDE); let s = 0, y = 0, vs = 38 * Math.cos(slope), vy = -38 * Math.sin(slope), lift = 0.42, part = 0;
  for (let t = 0; t < 20; t += dt) {
    const v = Math.hypot(vs, vy), q = (0.5 * SUIT.air * v * v * SUIT.area) / SUIT.mass, now = -vy / vs;
    if (part === 0 && now > FLARE.steep) part = 1; if (part === 1 && now < 0.05) part = 2; if (part === 2 && v < FLARE.slow) part = 3;
    const want = part === 0 ? 0.12 : part === 1 ? Math.min(0.95, (FLARE.load * SUIT.gravity) / q) : Math.min(0.98, (SUIT.gravity / q) * (part === 2 ? 1 + (now - 0.05) * 4 : 0.9));
    lift += (want - lift) * (1 - Math.exp(-6 * dt));
    const L = q * lift, D = q * (SUIT.drag + SUIT.induced * lift * lift);
    vs += ((-L * vy - D * vs) / v) * dt; vy += ((L * vs - D * vy) / v - SUIT.gravity) * dt; s += vs * dt; y += vy * dt;
    if (s - list[list.length - 1].s > 2) list.push({ s, y });
    if (part === 3 && -vy > 5) break;
  }
  return list;
})();
/** Length and depth of it, and how far before its end the edge of the roof lies. */
const LAST = flare[flare.length - 1], BRIM = LAST.s - flare.find((p) => p.y < LAST.y + FLARE.over - 1)!.s;
export const SHAPE = { dived: DIVED, last: LAST, brim: BRIM };

/** The way of one flight: through a canyon of houses, from a very high window down to an ordinary roof. */
export class Route {
  readonly solids: Solid[] = []; readonly gates: Gate[] = []; readonly warm: Warm[] = []; readonly sheets: Sheet[] = [];
  readonly parts: { name: Part; a: number; b: number }[] = []; readonly falls: Fall[] = [];
  /** Where the roof to land on begins, where the last pull up starts, and where the piece ends. */
  readonly roof: number; readonly flare: number; readonly length: number; readonly drop = DROP;

  constructor(readonly seed: number, only?: readonly Part[], readonly wild = false) {
    const r = randomFrom(seed), start = EDGE + DIVED.s;
    // From the end of the dive to the beginning of the last one: as far as the suit carries.
    const long = (DIVED.y + LAST.y + DROP - 1) / GLIDE; this.flare = start + long; this.roof = this.flare + LAST.s - BRIM; this.length = this.roof + STAND;
    const all: Part[] = wild ? ['trunks', 'logs', 'crags', 'cave'] : ['walks', 'slot', 'through', 'crane'], names: Part[] = only ? [...only] : [];
    if (!only) { const bag = [...all]; while (bag.length) names.push(bag.splice(Math.floor(r() * bag.length), 1)[0]); names.length = 3; if (wild && !names.includes('cave')) names[Math.floor(r() * 3)] = 'cave'; }
    const from = start + 34, each = (this.flare - 26 - from) / names.length; let x = 0;
    names.forEach((name, i) => { const a = from + each * i; this.parts.push({ name, a, b: a + each }); x = this.build(name, a, each, x, r); });
    if (wild) for (const p of this.parts) if (p.name !== 'cave') for (const k of [0.3, 0.75]) this.falls.push({ s: p.a + (p.b - p.a) * (k + 0.14 * r()), side: r() < 0.5 ? -1 : 1, x: 0, wide: 4.5 + 3 * r(), top: 23 + 6 * r(), way: 1 });
    // Warm air now and then, beside the straight way, for whoever takes it.
    for (let s = start + 60; s < this.flare - 60; s += 170 + 60 * r()) this.warm.push({ s, x: (r() < 0.5 ? -1 : 1) * (2 + 6 * r()), r: 5.5, up: 6 });
  }

  private build(name: Part, a: number, long: number, x: number, r: () => number): number {
    const wide = CANYON + 3.5, gate = (s: number, gx: number, up: number, w: number, h: number) => { this.gates.push({ s, x: gx, y: this.y(s) + up, w, h }); return gx; };
    const add = (kind: Look, x0: number, x1: number, y0: number, y1: number, s0: number, s1: number) => { if (x1 > x0) this.solids.push({ kind, x0, x1, y0, y1, s0, s1 }); };
    if (name === 'walks') {
      // Glass bridges between the houses: under the first, over the second, under the third.
      const under = r() < 0.5;
      for (let k = 0; k < 3; k++) { const s = a + long * (0.16 + 0.32 * k), y = this.y(s), low = k % 2 ? !under : under; add('walk', -wide, wide, low ? y + 5 : y - 10.4, low ? y + 9.6 : y - 5.8, s - 2.6, s + 2.6); x = gate(s, x * 0.6, low ? -1 : 1, 22, 9); }
    } else if (name === 'slot') {
      // Two slim towers leave a gap, first on one side and then on the other.
      let side = r() < 0.5 ? -1 : 1;
      for (let k = 0; k < 2; k++) { const s = a + long * (0.22 + 0.54 * k), gx = side * (3.4 + 1.8 * r()), y = this.y(s), half = 5.4; add('tower', -wide, gx - half, y - 160, y + 24 + 30 * r(), s - 9, s + 9); add('tower', gx + half, wide, y - 160, y + 16 + 40 * r(), s - 9, s + 9); x = gate(s, gx, 0, half * 2, 30); side = -side; }
    } else if (name === 'through') {
      // Straight through a house: in by one row of windows, over the desks and out by the other.
      const s = a + long * 0.5, s0 = s - 21, s1 = s + 21, y = Math.min(this.y(s0), this.y(s)) , gx = (r() - 0.5) * 6, half = 7.5, slope = this.y(s1) - this.y(s0);
      const floor = this.y(s1) - 3.3, top = this.y(s0) + 3.6; void y; void slope;
      add('wall', -wide, gx - half, floor, top, s0, s1); add('wall', gx + half, wide, floor, top, s0, s1);
      add('deck', -wide, wide, top, top + 34, s0, s1); add('deck', -wide, wide, floor - 170, floor, s0, s1);
      const side = r() < 0.5 ? -1 : 1; for (const k of [0.3, 0.7]) add('pillar', gx + side * 4.6 - 0.45, gx + side * 4.6 + 0.45, floor, top, s0 + 42 * k - 0.45, s0 + 42 * k + 0.45);
      this.sheets.push({ x0: gx - half, x1: gx + half, y0: floor, y1: top, s: s0 + 0.3 }, { x0: gx - half, x1: gx + half, y0: floor, y1: top, s: s1 - 0.3 });
      gate(s0, gx - side * 1.6, 0, 11, top - floor); x = gate(s1, gx - side * 1.6, 0, 11, top - floor);
    } else if (name === 'trunks') {
      // Living giants stand in the way, and the gap between them lies now on one side and now on the other.
      let side = r() < 0.5 ? -1 : 1;
      for (let k = 0; k < 3; k++) {
        const s = a + long * (0.14 + 0.35 * k), gx = side * (5 + 1.5 * r()), gap = 5.6, tree = (tx: number, at: number) => { const y = this.bed(at) - 1; add('trunk', tx - TRUNK, tx + TRUNK, y, y + 56, at - TRUNK, at + TRUNK); };
        tree(gx - gap, s + 3 * (r() - 0.5)); tree(gx + gap, s + 3 * (r() - 0.5)); if (Math.abs(gx + side * -gap * 2.1) < 15) tree(gx - side * gap * 2.1, s + 9 * (r() - 0.5));
        x = gate(s, gx, 0, (gap - TRUNK) * 2, 30); side = -side;
      }
    } else if (name === 'logs') {
      // Fallen giants lie from slope to slope: under one, over the next.
      const under = r() < 0.5;
      for (let k = 0; k < 3; k++) { const s = a + long * (0.16 + 0.32 * k), y = this.y(s), low = k % 2 ? !under : under; add('log', -wide - 6, wide + 6, low ? y + 5 : y - 9, low ? y + 8.6 : y - 5.4, s - 1.7, s + 1.7); x = gate(s, x * 0.6, low ? -1 : 1, 22, 9); }
    } else if (name === 'crags') {
      // Needles of rock leave a gap, first on one side and then on the other.
      let side = r() < 0.5 ? -1 : 1;
      for (let k = 0; k < 2; k++) { const s = a + long * (0.22 + 0.54 * k), gx = side * (5.6 + 1.6 * r()), y = this.y(s), half = 5.2, low = this.bed(s) - 3; add('crag', -wide - 5, gx - half, low, y + 15 + 9 * r(), s - 6, s + 6); add('crag', gx + half, wide + 5, low, y + 15 + 9 * r(), s - 6, s + 6); x = gate(s, gx, 0, half * 2, 24); side = -side; }
    } else if (name === 'cave') {
      // Through the curtain of a great waterfall into the hole behind it, and out through a second one.
      const s = a + long * 0.5, s0 = s - 17, s1 = s + 17, gx = (r() - 0.5) * 6, half = 7.5, floor = this.y(s1) - 3.5, top = this.y(s0) + 4, out = wide + 7, low = this.bed(s1) - 3;
      add('flank', -out, gx - half, floor, top, s0, s1); add('flank', gx + half, out, floor, top, s0, s1); add('roof', -out, out, top, top + 13, s0, s1); add('foot', -out, out, low, floor, s0, s1);
      const side = r() < 0.5 ? -1 : 1; add('post', gx + side * 4.9 - 0.8, gx + side * 4.9 + 0.8, floor, top, s - 0.8, s + 0.8);
      this.falls.push({ s: s0 - 0.6, side: 0, x: gx, wide: half * 2 + 1, top: top + 12, way: -1 }, { s: s1 + 0.6, side: 0, x: gx, wide: half * 2 + 1, top: top + 12, way: 1 });
      gate(s0, gx - side * 1.6, 0, 11, top - floor); x = gate(s1, gx - side * 1.6, 0, 11, top - floor);
    } else if (name === 'crane') {
      // A crane builds here: its arm lies across the way and a load hangs from it.
      const side = r() < 0.5 ? -1 : 1, s = a + long * 0.24, y = this.y(s), t = a + long * 0.8, z = this.y(t);
      add('mast', side * 11 - 1, side * 11 + 1, y - 170, y + 13, s - 1, s + 1); add('jib', -wide, wide, y + 7.6, y + 9.4, s - 0.9, s + 0.9); add('load', -side * 2 - 2.6, -side * 2 + 2.6, y - 1.4, y + 0.4, s - 1.1, s + 1.1);
      x = gate(s, side * 4.4, 0, 7, 12);
      add('tower', side > 0 ? -2.5 : -wide, side > 0 ? wide : 2.5, z - 160, z + 26, t - 8, t + 8); x = gate(t, -side * 6.6, 0, 9, 30);
    }
    return x;
  }

  /** The best way: a smooth line through the middle of all openings, well below what one flies under and well above what one flies over. */
  line(s: number, to: { x: number; y: number }) {
    const g = this.gates, end = { s: this.flare + 20, x: 0, up: 0 }, first = { s: EDGE + DIVED.s * 0.6, x: 0, up: 0 }, of = (q: Gate) => { const up = q.y - this.y(q.s); return { s: q.s, x: q.x, up: q.w > 20 ? Math.sign(up) * 2.6 : up }; };
    let i = 0; while (i < g.length && g[i].s < s) i++;
    const a = i ? of(g[i - 1]) : first, b = i < g.length ? of(g[i]) : end, k0 = Math.min(1, Math.max(0, (s - a.s) / Math.max(1, b.s - a.s))), k = k0 * k0 * (3 - 2 * k0);
    to.x = a.x + (b.x - a.x) * k; to.y = this.y(s) + a.up + (b.up - a.up) * k; return to;
  }

  private at(s: number, slope: boolean) {
    const fall = s - EDGE; if (fall <= 0) return 0;
    const along = (list: { s: number; y: number }[], d: number, y: number) => { let n = 1; while (n < list.length - 1 && list[n].s < d) n++; const a = list[n - 1], b = list[n], m = (b.y - a.y) / (b.s - a.s); return slope ? m : y + a.y + m * (d - a.s); };
    if (fall < DIVED.s) return along(dive, fall, 0);
    if (s < this.flare) return slope ? -GLIDE : DIVED.y - GLIDE * (fall - DIVED.s);
    return s < this.flare + LAST.s ? along(flare, s - this.flare, -DROP + 1 - LAST.y) : slope ? 0 : -DROP + 1;
  }
  /** Height of the way, and how it changes with every metre. */
  y(s: number) { return this.at(s, false); }
  dy(s: number) { return this.at(s, true); }
  /** How high the houses of an ordinary city would stand here: the city goes down along the way. */
  ground(s: number) { if (s < EDGE) return 0; const k = Math.min(1, (s - EDGE) / (this.roof - EDGE)); return -DROP * k; }
  /** Height of the bed of the valley a forest flight goes through: first a cliff, then well below the way, and up to the trail at its end. */
  bed(s: number) {
    const t = s - EDGE; if (t <= 0) return 0;
    const cliff = -26 * Math.sqrt(Math.min(1, t / 3.5)), deep = t < 3.5 ? cliff : Math.min(-26, this.y(s) - UNDER), low = -DROP - 3.5, d = deep - low; return (deep + low + Math.sqrt(d * d + 12)) / 2;
  }
  /** Where the stream in it runs. */
  river(s: number) { return 4.6 * Math.sin(s / 29 + this.seed) * Math.min(1, Math.max(0, (s - EDGE - 6) / 30)); }
  part(s: number) { return this.parts.find((p) => s >= p.a && s < p.b)?.name; }
}
