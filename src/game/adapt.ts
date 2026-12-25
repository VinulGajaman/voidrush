/** The steps the internal resolution can take, per axis. Each one costs a short hiccup, so changes are rare. */
export const STEPS = [0.5, 0.58, 0.67, 0.75, 0.85, 1];

/**
 * How long one picture may take on this screen, in ms. A screen shows pictures only at its own beat: one that is ready a little
 * after a beat waits for the next, and then some stay longer than others. That looks like stumbling, even at 75 pictures a second.
 * So every picture gets a whole number of beats, 60 to 100 pictures a second, and has to be ready a little before.
 */
export const budgetOf = (beat: number) => Math.min(13.4, beat * Math.max(1, Math.ceil(9.9 / beat)) * 0.92);

/** Finds the beat of the screen while the game loads and draws nothing: then every picture comes exactly on it, or a whole beat late. */
export class Beat {
  private times: number[] = []; private last = 0; private on = true;
  /** Starts to listen; ends with `find`. */
  listen() { const next = (now: number) => { if (!this.on) return; if (this.last) this.times.push(now - this.last); this.last = now; requestAnimationFrame(next); }; requestAnimationFrame(next); return this; }
  /** ms. An ordinary screen if nothing certain was heard. */
  find(times = this.times) {
    this.on = false;
    const hz = [360, 300, 280, 240, 200, 180, 170, 165, 144, 120, 100, 90, 75, 60], near = (h: number) => times.filter((t) => Math.abs(t - 1000 / h) < 14 / h).length, most = Math.max(...hz.map(near));
    const clear = most >= 8 ? hz.filter((h) => near(h) >= Math.max(8, most * 0.5)) : []; if (!clear.length) return 1000 / 60;
    // Neighbours such as 165 and 170 hear each other: the one with the most counts.
    const best = clear.filter((h) => h > clear[0] * 0.9).sort((a, b) => near(b) - near(a))[0]; return 1000 / best;
  }
}

/** Below this step a wood becomes a blur. The game only goes there when it would otherwise fall under some 60 pictures a second. */
export const CLEAR = 2;
/** The longest a picture may take before that: whole beats of the screen again, and some 55 pictures a second at the least. */
export const slowestOf = (beat: number) => Math.min(14.5, Math.floor(18.5 / beat) * beat * 0.92);

/** Picks the internal resolution from how long the graphics card needs. */
export class Adapt {
  index: number;
  private bad = 0;
  private good = 0;
  private wait = 0;
  /** The part of the work that grows with the number of dots. It differs from card to card, so every step up is used to measure it; a step down comes from a sudden load and would teach nonsense. */
  private dots = 0.3;
  private before: { ms: number; step: number } | null = null;
  /** Seconds of room asked for before a step up. More after each step up that had to be taken back, less after each one that lasted. A place too heavy for the smaller size as well does not count. */
  private calm = 5;
  private since = Infinity;
  constructor(start = STEPS.length - 1, public budget = 13.2, public slowest = 14.5) { this.index = Math.max(0, Math.min(STEPS.length - 1, Math.round(start) || 0)); }
  get lowest() { return this.index === 0; }
  get highest() { return this.index === STEPS.length - 1; }
  get scale() { return STEPS[this.index]; }
  /** How long a picture may take at this step before the next smaller one is worth it. */
  private limit(step: number) { return step > CLEAR ? this.budget : Math.max(this.budget, this.slowest); }
  /** `gpuMs` is the smoothed time for one picture. Returns true when the resolution has changed. */
  update(gpuMs: number, dt: number): boolean {
    this.wait -= dt; const was = this.since; this.since += dt; if (was < 20 && this.since >= 20) this.calm = Math.max(5, this.calm / 2); if (this.wait <= 0) this.learn(gpuMs);
    // The next step up costs about this much more.
    const up = this.index < STEPS.length - 1 ? this.from(gpuMs, this.index, this.index + 1) : Infinity;
    this.bad = gpuMs > this.limit(this.index) ? this.bad + dt : 0;
    this.good = up < (this.index < CLEAR ? this.limit(0) : this.budget) * 0.9 ? this.good + dt : Math.max(0, this.good - 3 * dt);
    if (this.wait > 0) return false;
    // Far too slow: at once to the size that fits, one hiccup instead of five.
    if (this.bad > 0.4 && this.index > 0) { const now = this.index; if (this.since < 20 && this.from(gpuMs, now, now - 1) < this.limit(now - 1)) this.calm = Math.min(80, this.calm * 2); this.since = Infinity; this.before = null; do this.index--; while (this.index > 0 && this.from(gpuMs, now) > this.limit(this.index)); this.wait = 1.5; this.bad = this.good = 0; return true; }
    if (this.good > this.calm && this.index < STEPS.length - 1) { this.before = { ms: gpuMs, step: this.index }; this.since = 0; this.index++; this.wait = 6; this.bad = this.good = 0; return true; }
    return false;
  }
  private cost(step: number) { return 1 - this.dots + this.dots * STEPS[step] ** 2; }
  private from(gpuMs: number, was: number, to = this.index) { return gpuMs * this.cost(to) / this.cost(was); }
  /** Compares the time before the last change with the time now. The view changes too, so one look counts only half. */
  private learn(gpuMs: number) {
    const b = this.before; if (!b) return; this.before = null;
    const q = gpuMs / b.ms, now = STEPS[this.index] ** 2 - 1, was = STEPS[b.step] ** 2 - 1, d = (q - 1) / (now - q * was);
    if (Number.isFinite(d)) this.dots += (Math.min(0.95, Math.max(0.25, d)) - this.dots) / 2;
  }
}
