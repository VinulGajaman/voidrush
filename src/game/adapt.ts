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
  constructor(start = STEPS.length - 1, public budget = 13.2, public slowest = 14.5) { this.index = Math.max(0, Math.min(STEPS.length - 1, Math.round(start) || 0)); }
  get lowest() { return this.index === 0; }
  get highest() { return this.index === STEPS.length - 1; }
  get scale() { return STEPS[this.index]; }
  /** How long a picture may take at this step before the next smaller one is worth it. */
  private limit(step: number) { return step > CLEAR ? this.budget : Math.max(this.budget, this.slowest); }
  /** `gpuMs` is the smoothed time for one picture. Returns true when the resolution has changed. */
  update(gpuMs: number, dt: number): boolean {
    this.wait -= dt;
    // The next step up costs about this much more.
    const up = this.index < STEPS.length - 1 ? this.from(gpuMs, this.index, this.index + 1) : Infinity;
    this.bad = gpuMs > this.limit(this.index) ? this.bad + dt : 0;
    this.good = up < (this.index < CLEAR ? this.limit(0) : this.budget) * 0.9 ? this.good + dt : 0;
    if (this.wait > 0) return false;
    // Far too slow: at once to the size that fits, one hiccup instead of five.
    if (this.bad > 0.4 && this.index > 0) { const now = this.index; do this.index--; while (this.index > 0 && this.from(gpuMs, now) > this.limit(this.index)); this.wait = 1.5; this.bad = this.good = 0; return true; }
    if (this.good > 5 && this.index < STEPS.length - 1) { this.index++; this.wait = 6; this.bad = this.good = 0; return true; }
    return false;
  }
  /** About half of the work does not get less with fewer dots. */
  private from(gpuMs: number, was: number, to = this.index) { const k = STEPS[to] / STEPS[was]; return gpuMs * (0.45 + 0.55 * k * k); }
}
