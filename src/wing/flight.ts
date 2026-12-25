import { STEP } from '../sim/tuning';
import type { Input } from '../sim/types';
import { CANYON, DIVE, EDGE, SUIT, fill, type Route } from './route';

const { abs, atan2, cos, exp, hypot, max, min, sign, sin, sqrt } = Math;
const clamp = (v: number, a: number, b: number) => max(a, min(b, v));

/** Lean of the body at most, and how fast it follows the arms. */
const LEAN = 1.0, ROLL = 11;
/** Metres a second sideways at full steering, and how far up and down the pilot may leave the middle of the way. */
const ASIDE = 13, RISE = 13, ROOM = { up: 10, down: 10 };
/** Seconds before a way through at which the help begins, and how many metres a second it gives. */
const HELP = { before: 0.95, most: 5, brake: 9 };
/** How firmly the way aside follows the hands, per second. */
const GRIP = 7.5;
/** Half the size of the body, for what it hits. */
const BODY = { x: 0.45, y: 0.28, s: 0.7 };

export type FlightEvent = { what: 'spread' | 'near' | 'glass' | 'lift' | 'hit' | 'flare' | 'chute'; k: number; x: number; y: number; s: number };

/** One flight, from the edge to the roof. Heights and lengths count as in the route. */
export class Flight {
  x: number; y: number; s = EDGE; vx: number; vy: number; vs: number;
  /** Lean to the right, and how fast it changes; how hard the cloth carries (0 to 1.15); how far it is filled with air. */
  lean = 0; leanSpeed = 0; lift = 0; full = 0;
  /** Side wish of the pilot, smoothly: the arms show it before the body turns. */
  wish = 0; rise = 0;
  time = 0; phase: 'dive' | 'glide' | 'flare' | 'down' | 'hit' = 'dive';
  /** Load on the arms in units of the own weight. */
  load = 0; /** Upward wind here. */ warm = 0;
  /** Metres to the nearest solid thing. */
  gap = 99;
  /** How far the small brake parachute is open, 0 to 1. */
  chute = 0;
  readonly events: FlightEvent[] = [];
  /** How far off the middle height the pilot wants to be. */
  private off = 0; private out = false; private was = new Set<object>(); private wasWarm = false; private broken = new Set<object>();

  constructor(readonly route: Route, x: number, vs: number, y = 0) { this.x = x; this.y = y; this.vx = 0; this.vy = 0.6; this.vs = max(8, vs); }

  get speed() { return hypot(this.vx, this.vy, this.vs); }
  /** How far the picture tips: the lean of the body, and a little already with the first pull of the hands. */
  get bank() { return this.lean * 0.5 + this.wish * 0.24; }
  /** Angle of the way down. */
  get sink() { return atan2(-this.vy, this.vs); }
  private tell(what: FlightEvent['what'], k = 1) { this.events.push({ what, k, x: this.x, y: this.y, s: this.s }); }

  step(input: Input) {
    if (this.phase === 'down' || this.phase === 'hit') return;
    const dt = STEP, { route } = this, g = SUIT.gravity; this.time += dt;
    this.wish += (clamp(input.steer, -1, 1) - this.wish) * (1 - exp(-16 * dt)); this.rise += ((input.up ? 1 : input.down ? -1 : 0) - this.rise) * (1 - exp(-15 * dt));

    // The cloth fills once there is wind, and arms and legs open.
    const before = this.full, V = this.speed; this.full = fill(this.full, this.time, V, dt);
    if (before < 0.35 && this.full >= 0.35) this.tell('spread');

    // Warm air that rises.
    this.warm = 0; for (const w of route.warm) { const d = hypot(this.x - w.x, (this.s - w.s) * 0.35) / w.r; if (d < 1) this.warm = max(this.warm, w.up * (1 - d * d)); }
    if (this.warm > 3 && !this.wasWarm) this.tell('lift'); this.wasWarm = this.warm > 3;

    // Where the pilot wants to go: along the way, higher or lower as asked for, and near the end in to the roof.
    const last = this.s > route.flare, end = clamp((this.s - route.flare) / (route.roof - route.flare), 0, 1);
    if (last && this.phase !== 'flare') { this.phase = 'flare'; this.tell('flare'); }
    // While a key is down the body simply rises or sinks at a steady rate; let go, it stays on the height it has reached. Near the highest and the lowest way it eases off.
    const mid = route.y(this.s), asks = last || this.phase === 'dive' ? 0 : this.rise; if (abs(asks) > 0.06) this.off = clamp(this.y - mid + (this.vy - route.dy(this.s) * this.vs) * 0.17, -ROOM.down, ROOM.up); if (last) this.off *= exp(-1.6 * dt);
    const goal = mid + this.off, slope = route.dy(this.s), under = goal - this.y, left = asks > 0 ? ROOM.up - (this.y - mid) : ROOM.down + (this.y - mid);
    let climb = slope * this.vs + asks * RISE * clamp(left / 3, 0, 1) + (1 - abs(asks)) * clamp(under * 1.6, -15, 15);
    if (V > DIVE.fast) this.out = true; if (this.phase === 'dive' && this.out && this.sink < 0.5) this.phase = 'glide';

    // The lean that gives the wanted way aside. Close to the fronts of the houses the air is pressed together and holds the body off.
    let aside = this.wish * ASIDE; const wall = CANYON - 2.6;
    if (abs(this.x) > wall - 3) { const over = (abs(this.x) - (wall - 3)) / 3, away = -sign(this.x); if (aside * away < 0) aside *= max(0, 1 - over); aside += away * max(0, over - 1) * 14; }
    // A little help that nobody notices: shortly before a way through, the body drifts to it by itself, as long as the pilot does not steer off.
    const gate = last ? undefined : route.gates.find((q) => q.s > this.s - 2), soon = gate ? (gate.s - this.s) / max(10, this.vs) : 9;
    if (gate && soon < HELP.before) {
      const miss = gate.x - this.x, free = max(0, gate.w / 2 - 2.2), over = sign(miss) * max(0, abs(miss) - free), k = min(1, (HELP.before - soon) / 0.5), drift = clamp(over / max(0.4, soon * 0.6), -HELP.most, HELP.most);
      // Steering off is still possible, only slower. Steering to it never gets faster than what can be stopped in time.
      if (over * this.wish < -0.1) aside *= 1 - 0.35 * k;
      else { if (abs(drift) > abs(aside)) aside += (drift - aside) * k; const stop = sqrt(2 * HELP.brake * (over * aside > 0 ? abs(over) + free : max(0, free - abs(miss)) + (aside * miss > 0 ? abs(miss) : 0))) + 1; aside += (clamp(aside, -stop, stop) - aside) * k; }
    }
    // The same help up and down: over what lies below and under what hangs above.
    if (gate && soon < HELP.before && this.phase === 'glide') {
      const miss = gate.y - this.y, free = max(0.5, gate.h / 2 - 2.4), over = sign(miss) * max(0, abs(miss) - free), k = min(1, (HELP.before - soon) / 0.4);
      if (over * asks < -0.1) climb -= asks * RISE * 0.3 * k; else if (over) climb += clamp(over / max(0.3, soon * 0.6), -9, 9) * k;
    }
    if (last) aside = aside * (1 - 0.75 * end) - clamp(this.x * 1.5 * (0.3 + end), -9, 9);
    const force = clamp((aside - this.vx) * 2.6, -13.5, 13.5), lean = clamp(atan2(force, g), -LEAN, LEAN) * (1 - 0.3 * clamp((under - 1.5) / 8, 0, 1)) * (0.25 + 0.75 * this.full);
    this.leanSpeed += (ROLL * ROLL * (lean - this.lean) - 2 * ROLL * this.leanSpeed) * dt; this.lean += this.leanSpeed * dt;

    // Air against the body: speed through the air, and what the cloth makes of it.
    const ay = this.vy - this.warm, A = max(1, hypot(this.vx, ay, this.vs)), q = 0.5 * SUIT.air * A * A * SUIT.area, down = -ay / A, flat = sqrt(max(1e-4, 1 - down * down));
    const need = (SUIT.mass * ((climb - this.vy) * 4 + g * max(0.2, flat))) / (q * max(0.35, cos(this.lean)) * max(0.3, flat));
    // In the dive the pilot waits for speed with only a little lift, head first, and then pulls out. Later nobody pulls so hard that the speed is lost.
    const most = last ? SUIT.most : clamp(0.45 + (A - 27) * 0.05, 0.45, 0.95) + 0.2 * max(clamp(under / 5, 0, 1), asks) * clamp((A - 27) / 6, 0, 1);
    const want = this.phase === 'dive' ? (this.out ? min(0.85, (DIVE.load * SUIT.mass * g) / q) : DIVE.lift) : clamp(need, 0, most);
    this.lift += (want * this.full - this.lift) * (1 - exp(-13 * dt));
    // Who has lost height gets a little of it back: the air between the houses carries better there.
    const L = q * this.lift, D = q * (SUIT.drag + (1 - this.full) * 0.1 + SUIT.induced * (1 - 0.6 * clamp((under - 0.4) / 3, 0, 1)) * this.lift * this.lift) + q * this.chute * clamp((V - 20) / 9, 0, 1) * 1.05;
    // Shortly before the roof a small parachute opens behind the back: from flying to running speed in two seconds.
    if (this.s > route.roof - 46) { if (!this.chute) this.tell('chute', V); this.chute = min(1, this.chute + dt / 0.45); }
    // Lift stands square on the way through the air and leans with the body.
    const tx = this.vx / A, ty = ay / A, ts = this.vs / A, h = max(0.05, hypot(tx, ts)), rx = ts / h, rs = -tx / h, nx = -ty * (tx / h), ny = h, ns = -ty * (ts / h), c = cos(this.lean), n = sin(this.lean);
    const m = SUIT.mass, axx = (L * (nx * c + rx * n) - D * tx) / m, ayy = (L * ny * c - D * ty) / m - g, ass = (L * (ns * c + rs * n) - D * ts) / m;
    this.load += (hypot(L, D) / (m * g) - this.load) * (1 - exp(-20 * dt));
    // Arms and legs also push the body aside directly; without that it would swim on for a second after letting go.
    this.vx += (axx + clamp((aside - this.vx) * GRIP, -30, 30)) * dt; this.vy += (ayy + (this.phase === 'glide' ? clamp((climb - this.vy) * 5, -17, 17) * this.full : 0)) * dt; this.vs = max(6, this.vs + ass * dt);
    const ps = this.s; this.x += this.vx * dt; this.y += this.vy * dt; this.s += this.vs * dt;
    this.touch(ps);
    if (this.s > route.roof - 1 && this.y < -route.drop + 2.3 && this.y > -route.drop - 0.6) this.phase = 'down';
  }

  /** What the body meets on this step. */
  private touch(before: number) {
    const { route } = this; let gap = 99;
    for (const b of route.solids) {
      if (this.s < b.s0 - 30 || this.s > b.s1 + 6) continue;
      const dx = max(b.x0 - this.x, this.x - b.x1, 0), dy = max(b.y0 - this.y, this.y - b.y1, 0), ds = max(b.s0 - this.s, this.s - b.s1, 0);
      if (dx < BODY.x && dy < BODY.y && ds < BODY.s) {
        // Thrown back from the side of it that was met, with a little of the speed; along the wall about half of it is left.
        const kx = dx / BODY.x, ky = dy / BODY.y, ks = ds / BODY.s;
        if (kx >= ky && kx >= ks) { this.vx = (this.x > (b.x0 + b.x1) / 2 ? 1 : -1) * clamp(abs(this.vx) * 0.3, 3.5, 6); this.vs *= 0.4; } else if (ks >= ky) { this.vs = -clamp(this.vs * 0.14, 3.5, 6.5); this.vx *= 0.4; } else { this.vy = (this.y > (b.y0 + b.y1) / 2 ? 1 : -1) * 3; this.vs *= 0.4; }
        this.phase = 'hit'; this.tell('hit', this.speed); return;
      }
      const d = hypot(dx, dy, ds); gap = min(gap, d);
      if (d < 2.4 && !this.was.has(b)) { this.was.add(b); this.tell('near', 1 - d / 2.4); }
    }
    for (const p of route.sheets) if (!this.broken.has(p) && before < p.s - 0.8 && this.s >= p.s - 0.8 && this.x > p.x0 && this.x < p.x1 && this.y > p.y0 && this.y < p.y1) { this.broken.add(p); this.events.push({ what: 'glass', k: this.speed, x: this.x, y: this.y, s: p.s }); this.vs *= 0.965; }
    this.gap = min(gap, CANYON - abs(this.x));
    // Nobody gets below the roof he wants to land on.
    if (this.s > route.roof + 1 && this.y < -route.drop - 0.5) { this.phase = 'hit'; this.tell('hit', this.speed); }
  }
}

/** Flies by the gates, for tests, checks and the menu. */
export class Pilot {
  private readonly input: Input = { steer: 0, jump: false, down: false, up: false };
  play(f: Flight): Input {
    const next = f.route.gates.find((g) => g.s > f.s - 1), t = next ? max(0.35, (next.s - f.s) / max(10, f.vs)) : 1, i = this.input;
    i.steer = next && t < 4.5 ? clamp(((next.x - f.x) / max(0.5, t * 0.62) - 0.25 * f.vx) / 12, -1, 1) : clamp(-f.vx / 12 - f.x * 0.03, -1, 1);
    i.up = i.down = i.jump = false; return i;
  }
}
