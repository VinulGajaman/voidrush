import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three/webgpu';

const { atan2, ceil, exp, floor, hypot, max, min, random, sin, PI } = Math;

/** The windshield as a flat sheet, in metres: `u` across, `v` up along the glass. Each cell of the sheet holds one drop at most. */
export const SHEET = { u: -0.51, v: -0.02, cell: 0.014, wide: 73, high: 73 };
/** One drop: place in metres, half its width in millimetres, how fast it runs in metres a second. */
export interface Drop { u: number; v: number; r: number; du: number; dv: number; moves: boolean; trail: number; own: number }

/** What holds a drop to the glass, for each millimetre of its edge, against its weight along the slope (1). A drop of 5 mm slides by itself. */
const GRIP = 25;
/** A drop that slides already is held much less. */
const SLIDES = 0.55;
/** Push of the wind on a drop, for each square metre a second. */
const WIND = 0.0069;
/** Metres a second for each unit of push that is left over. */
const EASY = 0.011;
const MOST = 300;
/** Drops a second on the whole glass in the heaviest rain. */
const FALL = 58;

export interface Blade { u: number; v: number; long: number; from: number; to: number }

/**
 * Rain on the windshield. Every drop has its own weight. It sits still until its weight or the wind is stronger than what
 * holds it to the glass; then it runs, swallows what it meets, grows faster by that, and leaves small beads behind.
 */
export class Rain {
  readonly drops: Drop[] = [];
  private due = 0;
  private cells = new Int16Array(SHEET.wide * SHEET.high).fill(-1);
  private data = new Float32Array(SHEET.wide * SHEET.high * 4);
  readonly map = new DataTexture(this.data, SHEET.wide, SHEET.high, RGBAFormat, FloatType);
  constructor() { this.map.minFilter = this.map.magFilter = NearestFilter; this.map.needsUpdate = true; }

  clear() { if (this.drops.length) { this.drops.length = 0; this.draw(); } this.due = 0; }
  add(u: number, v: number, r: number) {
    if (this.drops.length < MOST) this.drops.push({ u, v, r, du: 0, dv: 0, moves: false, trail: 0.01 + 0.02 * random(), own: random() * 100 });
  }
  /** Water thrown against the glass all at once. */
  splash(k: number) { for (let i = 0; i < 34 * k; i++) this.add(SHEET.u + random() * SHEET.wide * SHEET.cell, SHEET.v + random() ** 1.5 * SHEET.high * SHEET.cell, 1.3 + 2.4 * random() ** 2); }

  /** `falls` 0 to 1 is how hard it rains, `speed` the wind over the car, `blade` the way the wiper has gone since the last step. */
  step(dt: number, falls: number, speed: number, blade: Blade | null, time: number) {
    if (dt <= 0) return;
    for (this.due += falls * FALL * dt; this.due >= 1; this.due--) this.add(SHEET.u + random() * SHEET.wide * SHEET.cell, SHEET.v + random() * SHEET.high * SHEET.cell, 1.6 + 2.1 * random() ** 2.2);
    if (!this.drops.length) return;
    // Never further than a third of a cell at once, so that no drop jumps over another.
    const n = min(6, ceil(dt / 0.006)); for (let i = 0; i < n; i++) this.run(dt / n, speed, time + (i * dt) / n);
    if (blade) this.wipe(blade);
    this.join(); this.draw();
  }

  private run(dt: number, speed: number, time: number) {
    const wind = WIND * speed * speed, beads: [number, number, number][] = [];
    for (const d of this.drops) {
      // The air goes up the glass and out to both sides, a little faster higher up, and it is never quite steady.
      const gust = 0.88 + 0.24 * sin(time * 7 + d.own) * sin(time * 2.3 + d.u * 5), push = wind * d.r * d.r * gust * (0.8 + 0.35 * max(0, d.v)), heavy = d.r ** 3;
      const fu = push * 0.62 * d.u + (d.moves ? push * 0.16 * sin(time * 13 + d.own * 3 + d.v * 60) : 0), fv = push - heavy, force = hypot(fu, fv), held = GRIP * d.r * (d.moves ? SLIDES : 1);
      d.moves = force > held;
      const v = d.moves ? min(0.8, (EASY * (force - held)) / d.r) : 0, ease = 1 - exp(-dt * 14);
      d.du += ((v * fu) / (force || 1) - d.du) * ease; d.dv += ((v * fv) / (force || 1) - d.dv) * ease;
      d.u += d.du * dt; d.v += d.dv * dt;
      const gone = hypot(d.du, d.dv) * dt; d.trail -= gone;
      // What runs leaves a broken line of beads, and gets lighter by them.
      if (d.trail < 0 && d.r > 1.7) { const r = d.r * (0.3 + 0.2 * random()), back = 0.0016 * d.r + 0.001, s = hypot(d.du, d.dv) || 1; beads.push([d.u - (d.du / s) * back, d.v - (d.dv / s) * back, r]); d.r = Math.cbrt(d.r ** 3 - r ** 3); d.trail = 0.012 + 0.026 * random(); }
      // The smallest ones dry in the wind.
      if (d.r < 1.1) d.r -= dt * (0.02 + speed * 0.0022);
    }
    for (const [u, v, r] of beads) this.add(u, v, r);
  }

  /** The blade takes away everything it goes over. */
  private wipe({ u, v, long, from, to }: Blade) {
    const low = min(from, to) - 0.006, high = max(from, to) + 0.006; if (high - low < 0.013) return;
    for (const d of this.drops) { const x = u - d.u, y = d.v - v, a = atan2(y, x); if (hypot(x, y) < long && a > low && a < high) d.r = 0; }
  }

  /** Drops that touch become one: the bigger keeps its place, both keep their water. */
  private join() {
    const { cells, drops } = this, { wide, high, cell } = SHEET; cells.fill(-1);
    drops.sort((a, b) => b.r - a.r); let kept = 0;
    each: for (const d of drops) {
      const x = floor((d.u - SHEET.u) / cell), y = floor((d.v - SHEET.v) / cell); if (d.r < 0.35 || x < 0 || y < 0 || x >= wide || y >= high) continue;
      for (let j = max(0, y - 1); j <= min(high - 1, y + 1); j++) for (let i = max(0, x - 1); i <= min(wide - 1, x + 1); i++) {
        const k = cells[j * wide + i]; if (k < 0) continue;
        const o = drops[k]; if (!(i === x && j === y) && hypot(o.u - d.u, o.v - d.v) * 1000 > (o.r + d.r) * 0.95) continue;
        const a = o.r ** 3, b = d.r ** 3, s = a + b; o.u = (o.u * a + d.u * b) / s; o.v = (o.v * a + d.v * b) / s; o.du = (o.du * a + d.du * b) / s; o.dv = (o.dv * a + d.dv * b) / s; o.r = min(5.4, Math.cbrt(s)); continue each;
      }
      drops[kept] = d; cells[y * wide + x] = kept++;
    }
    drops.length = kept;
  }

  /** The drops for the graphics card: place inside the cell, half width, and the way it runs (its angle, and in whole steps of ten how long it is drawn out). */
  private draw() {
    const { data } = this, { wide, high, cell } = SHEET; data.fill(0);
    for (const d of this.drops) {
      const x = min(wide - 1, max(0, floor((d.u - SHEET.u) / cell))), y = min(high - 1, max(0, floor((d.v - SHEET.v) / cell))), i = (y * wide + x) * 4, s = hypot(d.du, d.dv);
      data[i] = d.u - SHEET.u; data[i + 1] = d.v - SHEET.v; data[i + 2] = d.r / 1000; data[i + 3] = atan2(d.dv, d.du) + PI + 10 * floor(min(9, s * 45));
    }
    this.map.needsUpdate = true;
  }
}
