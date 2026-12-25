import { STEP } from '../sim/tuning';
import type { Input } from '../sim/types';
import { Thrown, Wreck } from './wreck';
import { AXLE, EDGE, STAND, type Track } from './track';

const { abs, atan, atan2, exp, hypot, max, min, sign, sin, PI } = Math;
const clamp = (v: number, a: number, b: number) => max(a, min(b, v)), soft = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

/** Speeds in metres a second: with both hands calm, with full throttle, and with the brakes on. */
export const PACE = { cruise: 19.5, full: 26, slow: 11 };
const G = 9.81;
/** Springs of each wheel, for one kilogram of bike and rider: stiffness, damping, and how far they go in. */
const SPRING = { k: 62, c: 6.4, travel: 0.3, stop: 900 };
/** Square of the radius of gyration for nodding. */
const NOD = 0.36;
/** How fast it goes aside at full steering, and how firmly it follows. */
const ASIDE = 7.6, FOLLOW = 9;
/** Seconds to get on and off. */
export const ON = 1.55, GETS_OFF = 0.85;

export type BikeSound = 'on' | 'kick' | 'go' | 'air' | 'trick' | 'land' | 'bump' | 'mud' | 'splash' | 'near' | 'hop' | 'spill' | 'stop' | 'off' | 'brush' | 'clatter';
export type Trick = 'flip' | 'whip' | 'free';
export interface BikeEvent { what: BikeSound; k: number; x: number; y: number; s: number }

/** The rally bike with somebody on it. Heights count from the beginning of the piece; `u` is the place beside the middle of the track. */
export class Moto {
  phase: 'on' | 'ride' | 'stop' | 'off' | 'done' | 'spill' = 'on';
  /** Seconds in this phase, and since the runner reached the bike. */
  time = 0; clock = 0;
  s = STAND; u = 0; y: number; v = 0; vu = 0; vy = 0;
  /** Nose up, lean to the right, turn of the bars to the right, and how fast the first two change. */
  pitch = 0; nod = 0; lean = 0; leanSpeed = 0; bars = 0; yaw = 0;
  /** How far the springs are pressed, front and rear, in metres. */
  front = 0.07; rear = 0.07;
  down = true; /** Seconds in the air, and how much longer it will take. */ air = 0; left = 0;
  trick: Trick | null = null; trickAt = 0; trickFor = 1; trickSide = 1; flips = 0;
  /** Engine speed 0 to 1, gear, throttle and brake. */
  revs = 0; gear = 1; gas = 0; brake = 0; /** How much the rear wheel spins faster than the ground. */ spin = 0;
  /** Turn of the wheels. */
  rollFront = 0; rollRear = 0;
  /** How dirty the bike and the rider are, 0 to 1. */
  dirt = 0.12;
  knocks = 0;
  readonly events: BikeEvent[] = [];
  private jumpAt = -9; private knockAt = -9; private near = new Set<object>(); private wasMud = false; private wasWater = false; private shift = 0; private hopped = -9; private brushAt = -9; private goes = false;

  constructor(readonly track: Track, readonly wet = false) { this.y = track.ground(0, STAND) - 0.07; }
  get x() { return this.track.mid(this.s) + this.u; }
  get speed() { return hypot(this.v, this.vy); }
  private tell(what: BikeSound, k = 1) { this.events.push({ what, k, x: this.x, y: this.y, s: this.s }); }
  private go(phase: Moto['phase']) { this.phase = phase; this.time = 0; }

  /** How long the bike will still fly, and how steep the ground is where it comes down. */
  private landing() {
    const { track } = this; let { s, y, vy } = this, t = 0; const u = this.u, dt = 1 / 40;
    while (t < 3.2) { t += dt; vy -= G * dt; y += vy * dt; s += this.v * dt; const g = track.ground(u, s); if (vy < 0 && y < g + 0.02) return { t, slope: (track.ground(u, s + 0.7) - track.ground(u, s - 0.7)) / 1.4 }; }
    return { t, slope: 0 };
  }

  step(input: Input) {
    const dt = STEP, { track } = this; this.time += dt; this.clock += dt;
    if (this.phase === 'done') return;
    if (this.phase === 'spill') return this.tumble(dt);
    if (this.phase === 'on') {
      if (this.clock > 0.95 && !this.goes) { this.goes = true; this.tell('kick'); }
      const t = this.clock; this.revs = t < 0.95 ? 0 : t < 1.12 ? 0.32 : 0.14 + 0.5 * soft(1.2, 1.5, t);
      this.lean = -0.17 * (1 - soft(0.35, 0.8, t)); if (this.time > ON) { this.go('ride'); this.tell('go'); } return;
    }
    if (this.phase === 'off') { this.revs *= exp(-3 * dt); if (this.time > GETS_OFF) this.go('done'); return; }
    if (input.jump) this.jumpAt = this.clock;
    const ends = this.phase === 'stop'; if (!ends && this.s > track.end) { this.go('stop'); this.tell('stop'); }

    // Speed: the throttle stays open by itself; more or less of it is up to the rider.
    const mud = track.mud(this.s), water = track.water(this.s), need = track.need(this.s), grip = (1 - 0.45 * mud) * (this.wet ? 0.88 : 1);
    let wish = ends ? 0 : input.up ? PACE.full : input.down ? PACE.slow : PACE.cruise; wish *= 1 - 0.36 * mud * (input.up ? 0.7 : 1); wish *= 1 - min(0.3, water * 0.9); wish = max(wish, need);
    const slope = this.down ? sin(this.pitch) : 0; let push = 0;
    if (this.down) { push = clamp((wish - this.v) * 2.4, ends ? -9.5 : input.down ? -10 : -4.5, (this.v < 9 ? 9 : 7) * grip + (need ? 3 : 0)); this.v += (push - 0.5 * G * slope) * dt; }
    else this.v -= 0.0012 * this.v * this.v * dt;
    this.gas += ((this.down ? clamp(push / 6 + 0.35, 0, 1) : input.up ? 0.8 : 0.15) * (ends ? 0 : 1) - this.gas) * (1 - exp(-12 * dt)); this.brake += ((push < -2 ? clamp(-push / 9, 0, 1) : 0) - this.brake) * (1 - exp(-12 * dt));
    this.spin += (((this.down ? max(0, push) / 7 : this.gas * 1.2) * (0.25 + 1.5 * mud) - (ends && this.v > 2 ? 0.75 * this.brake : 0)) - this.spin) * (1 - exp(-9 * dt));
    if (ends && this.v < 0.4) { this.v = 0; this.go('off'); this.tell('off'); }

    // Aside: the way itself is followed by the bike, the rider only says how far beside its middle it goes.
    const room = track.room(this.s), firm = this.down ? FOLLOW * (1 - 0.35 * mud) : 1.6, k = clamp(this.v / 9, 0, 1); let aside = (ends ? clamp(-this.u, -1, 1) : clamp(input.steer, -1, 1)) * ASIDE * k;
    const over = abs(this.u) - (room - 0.7); if (over > 0 && aside * this.u > 0) aside *= max(0, 1 - over / 0.7); if (abs(this.u) > room) aside -= sign(this.u) * min(6, (abs(this.u) - room) * 7);
    const before = this.vu; this.vu += (aside - this.vu) * (1 - exp(-firm * dt)); this.u += this.vu * dt; this.s += this.v * dt;
    if (abs(this.u) > EDGE - 0.45 && this.down && this.clock - this.brushAt > 0.9 && this.v > 8) { this.brushAt = this.clock; this.tell('brush', this.v / 20); }

    // Lean: what is needed for the bend and for going aside.
    const pull = track.curve(this.s) * this.v * this.v + clamp((this.vu - before) / dt, -30, 30) * 0.32, tilt = this.down ? clamp(atan(pull / G), -0.86, 0.86) : 0, w = this.down ? 10 : 4;
    const whip = this.trick === 'whip' ? this.trickSide * sin(PI * clamp((this.clock - this.trickAt) / this.trickFor, 0, 1)) : 0;
    this.leanSpeed += (w * w * (tilt + 0.95 * whip - this.lean) - 2 * 0.9 * w * this.leanSpeed) * dt; this.lean += this.leanSpeed * dt;
    this.yaw = atan(track.dmid(this.s)) + 0.75 * atan2(this.vu, max(6, this.v)) + this.lean * 0.1 * this.gas * (1 + 2.4 * mud) - 0.85 * whip + (ends ? 0.62 * soft(0.2, 1.3, this.time) * soft(0, 3, this.v + this.time * 2) : 0);
    this.bars += (clamp(atan(2 * AXLE * track.curve(this.s)) * 1.6 + 0.055 * this.vu * 0.4 - 0.12 * this.lean * (1 + 3 * mud) - 0.3 * whip, -0.5, 0.5) + mud * 0.07 * sin(this.clock * 9) - this.bars) * (1 - exp(-14 * dt));

    this.springs(dt, input); this.touch(input);
    this.rollFront += (this.v * (this.brake > 0.9 && ends ? 0.4 : 1) * dt) / 0.355; this.rollRear += (this.v * (1 + this.spin) * dt) / 0.33;

    // Gears: the engine climbs, falls back at every shift, and screams when the wheel is in the air.
    this.shift = max(0, this.shift - dt); const wheel = this.v * (1 + this.spin), g = wheel < 7 ? 1 : wheel < 12 ? 2 : wheel < 18 ? 3 : wheel < 24 ? 4 : 5; if (g !== this.gear && this.shift <= 0 && this.down) { this.shift = g > this.gear ? 0.16 : 0.1; this.gear = g; }
    const spread = [0, 7.5, 13, 19.5, 26, 32][this.gear], goal = clamp(0.2 + 0.72 * (wheel / spread) * (0.72 + 0.28 * this.gas) - (this.shift > 0 ? 0.25 : 0) + (this.down ? 0 : 0.12 * this.gas), 0.13, 1); this.revs += (goal - this.revs) * (1 - exp(-(this.down ? 11 : 6) * dt));
    this.dirt = min(1, this.dirt + dt * (0.006 + 0.32 * mud * k)); if (water > 0.1) this.dirt = max(0.15, this.dirt - 0.5 * dt);

    if (mud > 0.5 !== this.wasMud) { this.wasMud = mud > 0.5; if (this.wasMud) this.tell('mud', this.v / 20); }
    if (water > 0.12 !== this.wasWater && this.down) { this.wasWater = water > 0.12; if (this.wasWater) this.tell('splash', this.v / 20); } else if (water <= 0.12) this.wasWater = false;
    if (this.down && this.y < track.base(this.s) - 6) this.spill(1);
  }

  private springs(dt: number, input: Input) {
    const { track } = this, tip = atan(track.dmid(this.s)) * 0, su = this.u, ps = this.pitch, reach = AXLE * Math.cos(ps), rise = AXLE * sin(ps), gf = track.ground(su, this.s + reach), gr = track.ground(su, this.s - reach), f = this.front, r = this.rear;
    const flips = this.trick === 'flip'; this.front = gf - (this.y + rise) + tip; this.rear = gr - (this.y - rise);
    const force = (x: number, was: number) => { if (x <= 0) return 0; const v = clamp((x - was) / dt, -9, 9); return max(0, SPRING.k * x + SPRING.c * v * (v > 0 ? 0.8 : 1.25) + (x > SPRING.travel ? SPRING.stop * (x - SPRING.travel) : 0)); };
    let a = flips ? 0 : force(this.front, f), b = force(this.rear, r); if (flips && this.clock - this.trickAt < this.trickFor * 0.93) b = 0; else if (flips) a = force(this.front, f);
    const was = this.down, vy = this.vy; this.vy += (a + b - G) * dt; this.nod += ((AXLE * (a - b)) / NOD) * dt;
    // The rider moves back and forth on the pegs and keeps the bike from rocking; with the throttle the nose comes up a little.
    const touching = a > 0 || b > 0;
    if (touching) { const ground = atan2(gf - gr, 2 * reach); this.nod += (-(5.5 * this.nod) + 26 * (ground + 0.035 * this.gas - 0.05 * this.brake - this.pitch)) * dt; }
    this.pitch += this.nod * dt; this.y += this.vy * dt;
    // Through the end of the springs: the ground wins.
    const deep = max(this.front, this.rear) - SPRING.travel - 0.05; if (deep > 0 && !flips) { this.y += deep * 0.5; if (this.vy < 0) this.vy *= 0.8; }

    if (touching && !was) {
      const fall = max(0, -(vy - (track.ground(su, this.s + 0.3) - track.ground(su, this.s - 0.3)) / 0.6 * this.v)), long = this.air; this.down = true; this.air = 0; this.left = 0;
      if (this.trick === 'flip') { const off = abs(this.pitch - 2 * PI * this.flips - atan2(gf - gr, 2 * reach)); this.pitch -= 2 * PI * this.flips; this.flips = 0; if (off > 1.1) { this.trick = null; this.spill(0.6); return; } }
      this.trick = null; if (long > 0.16) this.tell('land', clamp(fall / 9, 0.1, 1.2));
    } else if (!touching && was) { this.down = false; this.air = 0; }
    if (!this.down) {
      this.air += dt; const l = this.landing(); this.left = l.t;
      if (this.air > 0.09 && this.air - dt <= 0.09 && l.t > 0.35) { if (this.clock - this.hopped > 0.3 && this.clock - this.jumpAt < 0.35) { this.vy += 1.5; this.jumpAt = -9; } this.tell('air', this.air + this.landing().t); }
      if (this.trick === 'flip') {
        // The rear wheel is braked against the frame and the rider pulls: the whole thing goes over backward, fast in the middle.
        const k = clamp((this.clock - this.trickAt) / this.trickFor, 0, 1), last = this.pitch, goal = this.flipFrom + (2 * PI + atan(l.slope) - this.flipFrom) * (0.35 * k + 0.65 * k * k * (3 - 2 * k)); this.pitch = goal; this.nod = k < 1 ? (goal - last) / dt : 0; this.flips = 1;
      } else { const want = clamp(atan(l.slope) + (l.t < 0.25 ? 0.05 : 0.02) + (input.up ? 0.08 : input.down ? -0.1 : 0), -0.6, 0.6); this.nod += (7.5 * (want - this.pitch) * min(1, 1.1 / max(0.3, l.t)) - 3.4 * this.nod) * dt * 3; }
      // The key in the air: over backward if there is time for it, or the bike laid flat to the side.
      if (!this.trick && this.clock - this.jumpAt < 0.12 && this.air > 0.1) {
        const t = l.t - 0.12, side = sign(abs(input.steer) > 0.3 ? input.steer : 0); if (t > 0.5) { this.jumpAt = -9; this.trick = side ? 'whip' : t > 0.92 ? 'flip' : 'free'; this.trickSide = side || 1; this.trickAt = this.clock; this.trickFor = this.trick === 'flip' ? t : min(1.2, t); this.flipFrom = this.pitch; this.tell('trick', this.trick === 'flip' ? 1 : 0.5); }
      }
    } else if (this.clock - this.jumpAt < 0.14 && this.phase === 'ride' && this.clock - this.hopped > 0.5) {
      // Pressed down into the springs and up again: a hop, or a much bigger leap from a lip.
      this.jumpAt = -9; this.hopped = this.clock; this.vy = max(this.vy, 0) + 3.5; this.nod += 0.9; this.tell('hop');
    }
  }
  private flipFrom = 0;

  /** Logs, stones and stumps. */
  private touch(_input: Input) {
    if (this.phase !== 'ride') return;
    for (const t of this.track.things) {
      const ds = this.s - t.s; if (abs(ds) > 1.4) continue; const foot = this.track.base(t.s), low = this.y - foot + 0.07, du = abs(this.u - t.u) - t.w / 2;
      if (t.kind === 'log') {
        if (this.near.has(t) || abs(ds) > 0.5 || low > t.h - 0.13) continue; this.near.add(t);
        // A wheel climbs over a log, but it costs speed and shakes everything; three such blows are too many.
        this.v *= 0.66; this.vy = max(this.vy, 2.9); this.nod += 1.5; this.knock(0.75);
      } else if (du < 0.26 && abs(ds) < t.w * 0.45 + 0.35 && low < t.h - 0.2) {
        const side = sign(this.u - t.u) || 1, deep = 0.26 - du;
        if (deep < 0.24 && !this.near.has(t)) { this.near.add(t); this.vu = side * 5.5; this.u += side * deep; this.v *= 0.86; this.knock(0.5); }
        else if (deep >= 0.24 && !this.near.has(t)) { this.spill(1); return; }
      } else if (du < 0.75 && abs(ds) < 0.3 && !this.near.has(t)) { this.near.add(t); this.tell('near', 1 - du); }
    }
  }
  private knock(k: number) { if (this.clock - this.knockAt > 12) this.knocks = 0; this.knockAt = this.clock; this.knocks++; this.tell('bump', k); if (this.knocks > 2) this.spill(0.7); }

  // ---- thrown off ----
  /** The rider by themself, after a spill, and the bike by itself. */
  readonly body = new Thrown(); wreck: Wreck | null = null;
  private spill(k: number) {
    const side = sign(this.vu || (this.u > 0 ? -1 : 1)); this.go('spill'); this.trick = null; const b = this.body, stone = k > 0.85;
    b.x = this.x; b.y = this.y + 1.15; b.s = this.s; b.vs = this.v * (stone ? 0.8 : 0.7); b.vx = this.vu * 0.6 + track1(this) * this.v - side * 0.9; b.vy = max(0, this.vy) + (stone ? 2.6 + 0.05 * this.v : 1.4); b.spin = stone ? -(3.6 + 0.09 * this.v) : -2.4; b.turn = 0;
    b.onHit = (h) => this.events.push({ what: 'bump', k: h, x: b.x, y: b.y, s: b.s });
    this.wreck = new Wreck(this.track, this.x, this.y + 0.07, this.s, this.yaw, this.pitch, this.lean, this.vu + track1(this) * this.v, this.vy, this.v, k, side); this.wreck.onHit = (h, at) => this.events.push({ what: 'clatter', k: h, x: at.x, y: at.y, s: -at.z }); this.tell('spill', k);
  }
  private tumble(dt: number) {
    this.revs *= exp(-1.3 * dt); this.gas = this.brake = 0; const spins = 15 * exp(-0.55 * this.time); this.rollRear += spins * dt; this.rollFront += spins * 0.6 * dt; this.front += (-0.02 - this.front) * min(1, 9 * dt); this.rear += (-0.02 - this.rear) * min(1, 9 * dt); this.bars += ((this.lean > 0 ? 0.55 : -0.55) - this.bars) * min(1, 4 * dt);
    if (this.wreck!.quiet < 0.8) this.wreck!.step(dt); if (this.body.rest < 1 || Math.abs(this.body.vs) > 0.01) this.body.step(dt, this.track);
  }
}
const track1 = (m: Moto) => m.track.dmid(m.s);

/** Rides by itself: round the stones, over the logs, for tests, checks and the menu. */
export class Rider {
  private readonly input: Input = { steer: 0, jump: false, down: false, up: false };
  /** Does tricks over the big jumps. */
  shows = true;
  play(m: Moto): Input {
    const i = this.input, { track } = m; i.jump = i.down = i.up = false; if (m.phase !== 'ride') { i.steer = 0; return i; }
    let goal = 0; const next = track.things.find((t) => t.kind !== 'log' && t.s > m.s - 1.5 && t.s < m.s + 26 && abs(t.u) < 3); if (next) { const free = next.w / 2 + 0.95; goal = next.u > 0 ? next.u - free : next.u + free; }
    const v = clamp((goal - m.u) * 3.2, -ASIDE, ASIDE); i.steer = clamp(v / ASIDE, -1, 1);
    const log = track.things.find((t) => t.kind === 'log' && t.s > m.s); if (log && m.down && (log.s - m.s) / max(5, m.v) < 0.2 && (log.s - m.s) / max(5, m.v) > 0.05) i.jump = true;
    if (this.shows && !m.down && !m.trick && m.air > 0.12 && m.left > 0.65) { const n = Math.floor(m.s / 7) % 3; i.jump = true; if (n || m.left < 1.05) i.steer = n === 1 ? 1 : -1; }
    return i;
  }
}
