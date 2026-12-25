import { Vector3 } from 'three/webgpu';
import { STEP } from '../sim/tuning';
import type { Input } from '../sim/types';
import { Car, SIT, type Shape } from './car';
import { Rigid, clash, touch } from './rigid';
import { HALF, LANE, PARK, ROOF, type Block, type Kind, type Road, type Spawn } from './road';

const { min, max, abs, sign, atan, exp, sqrt, hypot } = Math;
export const SUPER: Shape = { mass: 1380, w: 2.06, h: 0.84, l: 4.56, axles: [-1.491, 1.462], track: 1.68, wheel: 0.32, sit: SIT, clear: 0.14 };
export const SHAPES: Record<Kind, Shape> = {
  sedan: { mass: 1350, w: 1.76, h: 1.24, l: 4.5, axles: [-1.48, 1.34], track: 1.54, wheel: 0.31, sit: 0.56, clear: 0.2 }, suv: { mass: 1700, w: 1.9, h: 1.3, l: 4.36, axles: [-1.39, 1.35], track: 1.56, wheel: 0.33, sit: 0.66, clear: 0.24 },
  compact: { mass: 900, w: 1.68, h: 1.28, l: 2.7, axles: [-0.93, 0.97], track: 1.42, wheel: 0.29, sit: 0.58, clear: 0.2 }, truck: { mass: 4600, w: 2.3, h: 2.8, l: 6.3, axles: [-2.05, 1.61], track: 2.06, wheel: 0.39, sit: 1.12, clear: 0.28 },
  security: { mass: 2000, w: 1.96, h: 1.44, l: 4.56, axles: [-1.4, 1.42], track: 1.62, wheel: 0.37, sit: 0.72, clear: 0.26 },
};
/** Seconds: getting in, until the car rolls, getting out. */
export const ENTER = 3.9, ROLLS = 3.25, LEAVE = 2.2, STARTS = 2.85;
const CRUISE = 52, FAST = 74;
/** Metres a second across the road when a key stays down. */
const ACROSS = 9.15;

/** How far to steer to get `off` metres across without going too far. */
const go = (off: number) => max(-1, min(1, (sign(off) * min(4 * abs(off), sqrt(40 * abs(off)))) / ACROSS));

export type DriveEvent =
  | { what: 'open' | 'sit' | 'shut' | 'start' | 'go' | 'nitro' | 'air' | 'near' | 'stop' | 'out' | 'over' }
  | { what: 'hit' | 'scrape' | 'land' | 'barrel' | 'glass' | 'wreck'; k: number; x: number; y: number; z: number };

/** One of the others on the road. Until something hits it, it follows its lane. */
export interface Other { spawn: Spawn; car: Car; free: boolean; shown: boolean; passed: boolean; x: number; brakes: boolean; /** Metres along the road once it goes at its own speed. */ at: number; /** How far its driver has braked because of the wreck, 0 to 1. */ scared: number; /** What is left of its speed behind somebody else, 0 to 1. */ pace: number }
/** A barrel or a block of concrete. */
export interface Thing { block: Block; body: Rigid; free: boolean }

/**
 * From the moment the runner reaches the car until the feet are back on a roof. Places count from the beginning of the piece:
 * z is minus the metres along the road, y 0 is the roof the car stands on.
 */
export class Drive {
  phase: 'enter' | 'drive' | 'leave' | 'done' = 'enter';
  /** Seconds in this phase, and since the runner reached the car. */
  time = 0; clock = 0;
  readonly car: Car; readonly others: Other[]; readonly things: Thing[];
  events: DriveEvent[] = [];
  /** How much nitro is left, 0 to 1, and how strongly it burns now. */
  nitro = 0.6; burn = 0;
  /** How broken the car is, 0 to 1. */
  damage = 0;
  /** Seconds since the car was wrecked, or -1. */
  wreck = -1;
  /** How the steering wheel stands, in radians, and whether the player drives by hand. */
  wheel = 0;
  /** Which gear, and how fast the engine turns, 0 to 1. */
  gear = 1; revs = 0; private shift = 0;
  /** 0 shut to 1 open. */
  door = 0;
  /** How the wind blows across the road, metres a second to the right. */
  gale = 0;
  /** Glass the car still has to break: the metres along the road. */
  readonly panes: number[];
  private flew = 0; private nearAt = -9; private rubbed = 0; private hitAt = -9; private over = 0;
  private n = new Vector3(); private p = new Vector3(); private yawed = 0;
  /** How fast the driver means to go across the road and how that changes: hands and tyres need their time for both. */
  across = 0; private leans = 0; /** Seconds the same key has been down. */ private held = 0; private side = 0; private hands = 0; private help = new Vector3(); private low = new Vector3(); private turning = 0; private place = 0; private jolt = 0; private otherAt = -9;

  constructor(readonly road: Road, readonly wet = false) {
    this.car = new Car(SUPER, road); this.car.grip = wet ? 1.34 : 1.55;
    this.car.p.set(PARK.x, SIT, -PARK.s); this.car.remember();
    this.others = road.spawns.map((spawn) => {
      const car = new Car(SHAPES[spawn.kind], road); car.grip = 0.95;
      return { spawn, car, free: false, shown: false, passed: false, x: spawn.lane * LANE, brakes: false, at: -1, scared: 0, pace: 1 };
    });
    this.things = road.blocks.map((block) => { const body = new Rigid(block.light ? 14 : 2600, new Vector3(block.w / 2, block.h / 2, block.l / 2), 0); body.p.set(block.x, road.height(block.x, block.s) + block.h / 2, -block.s); body.remember(); return { block, body, free: false }; });
    this.panes = road.towers.flatMap((t) => [t.a, t.b]);
  }

  get s() { return -this.car.p.z; }
  get speed() { return this.car.v.length(); }
  /** The car stands and the runner may get out. */
  get stops() { return this.s > this.road.end - 175; }

  private emit(e: DriveEvent) { this.events.push(e); }
  private go(phase: Drive['phase']) { this.phase = phase; this.time = 0; }

  step(input: Input) {
    const { car } = this, dt = STEP;
    const before = this.time; this.time += dt; this.clock += dt;
    const passes = (t: number) => before < t && this.time >= t;
    car.remember();
    if (this.phase === 'enter') {
      if (passes(0.52)) this.emit({ what: 'open' }); if (passes(1.95)) this.emit({ what: 'sit' }); if (passes(2.66)) this.emit({ what: 'shut' }); if (passes(STARTS)) this.emit({ what: 'start' });
      // The door has a motor: one touch lets it swing up, and it comes down by itself when somebody sits inside.
      this.door = min(1, max(0, (this.time - 0.58) / 0.75)) * (1 - min(1, max(0, (this.time - 2) / 0.72)));
      if (passes(ROLLS)) this.emit({ what: 'go' });
      if (this.time >= ENTER) this.go('drive');
    } else if (this.phase === 'leave') {
      if (passes(0.05)) this.emit({ what: 'open' }); if (passes(0.9)) this.emit({ what: 'out' });
      this.door = min(1, max(0, (this.time - 0.05) / 0.5));
      if (this.time >= LEAVE) this.go('done');
    }
    const rolls = this.phase === 'drive' || (this.phase === 'enter' && this.time > ROLLS);
    this.steerIt(rolls ? input : null);
    this.blow(dt); car.step(dt);
    this.traffic(dt); this.meet(dt); this.engine(dt);
    if (this.wreck >= 0) this.wreck += dt;
  }

  /** Gusts come over the edge of the bridge, none in tunnels. A truck pushes the air away in front of it and drags it along behind it. */
  private blow(dt: number) {
    const { car, road, s } = this, t = this.clock + road.length * 0.37, shut = road.roof(s) || road.covered(s), high = road.open(s) || car.flying > 0.1 ? 1.5 : 1;
    let goal = shut ? 0 : (this.wet ? 7.5 : 5) * high * Math.sin(t * 0.31) * (1 + 0.55 * Math.sin(t * 1.37 + 1) + 0.3 * Math.sin(t * 3.7));
    for (const o of this.others) { if (!o.shown || o.free) continue; const past = s - o.at, off = car.p.x - o.car.p.x, big = o.car.half.y * o.car.half.x; if (o.at >= 0 && abs(past) < 9 && abs(off) < 4.2) goal += sign(off) * 5.5 * big * Math.sin(((past + 1) / 9) * -Math.PI * 0.9) * (1 - abs(off) / 4.6); }
    this.gale += (goal - this.gale) * (1 - exp(-7 * dt)); car.wind.set(this.gale, 0, 0);
  }

  /** Follows the bends by itself; the player moves the car across the road, burns nitro and lets the tail slide. */
  private steerIt(input: Input | null) {
    const { car, road, s } = this, v = max(4, car.v.length()), dt = STEP;
    if (this.wreck >= 0 || !input) { car.pull = 0; car.brake = this.wreck >= 0 ? 0 : 1; this.burn = max(0, this.burn - 4 * dt); car.boost = this.burn; if (this.phase !== 'drive') car.steer *= 0.97; this.across = this.leans = 0; this.place = car.p.x - road.x(s); this.hands = car.steer; this.hold(this.wreck >= 0 ? car.steer * 4 : 0, dt); return; }
    const ends = this.stops, out = car.p.x - road.x(s), left = road.end - s;
    let want = ends ? go(-out) : input.steer;
    // Close to a barrier the hands ease off, so that the car brushes along it instead of diving in.
    const room = HALF - car.half.x - 0.3 - out * sign(want) - max(0, 0.1 * this.across * sign(want)), most0 = room > 0 ? sqrt(70 * room) / ACROSS : 0; if (want && abs(want) > most0) want = sign(want) * most0;
    if (abs(out) > HALF - car.half.x && !input.steer) want = -sign(out) * 0.25;
    const slides = input.down && !ends && v > 18 && abs(input.steer) > 0.3; car.slide = slides;
    // A key is only on or off. A short tap is a small, exact move; who keeps it down goes over faster. The car must be on its way to the asked side
    // before the eye notices a delay, so whatever is left of the last move is stopped first and hardest: real tyres would carry it on for a car's width,
    // and that feels like a car that does not obey.
    const way = sign(input.steer); this.held = way && way === this.side ? this.held + dt : 0; this.side = way;
    const most1 = min(slides ? 15 : ACROSS * (0.66 + 0.34 * min(1, this.held / 0.3)), ends ? 99 : 0.32 * car.v.length()), to = want * most1, err = to - this.across;
    const back = this.across * err < 0, grips = this.wet ? 0.9 : 1, push = (slides ? 42 : back ? 105 : 72) * grips, jerk = back ? 4200 : 2400;
    const lean = max(-push, min(push, sign(err) * min(24 * abs(err), sqrt(1.6 * jerk * abs(err)))));
    this.leans += max(-jerk * dt, min(jerk * dt, lean - this.leans)); this.across += this.leans * dt;
    // The place on the road where this should have brought the car. The car stays there when nobody steers, in bends and in the wind, too.
    this.place = max(out - 0.7, min(out + 0.7, this.place + this.across * dt)); if (abs(this.leans) > 0.5 && sign(this.place - out) !== sign(this.across)) this.place += (out - this.place) * min(1, 5 * dt);
    const slope = road.dx(s), turn = (atan(road.dx(s + 5)) - atan(road.dx(s - 5))) / 10, along = max(1, -car.v.z), yaw = car.yaw, goes = car.v.length() > 3 ? Math.atan2(car.v.x, -car.v.z) : yaw, slip = goes - yaw;
    // Tyres alone answer a wheel late: first the nose turns, then the body leans, then the car goes that way. Every racing game helps here,
    // so that the car goes where it is sent at once: a push at the height of the road, never more than such tyres could hold.
    const wish = slope * along + this.across + max(-3.5, min(3.5, 5 * (this.place - out))), holds = car.flying ? 0.3 : 1, still = min(1, car.v.length() / 9), over = slides ? 60 : 125, soft = max(-17, min(17, this.leans));
    const force = max(-over, min(over, 30 * (wish - car.v.x) + turn * v * v + this.leans)) * holds * still;
    this.help.set(force * car.mass * dt, 0, 0); car.push(this.help, this.low.set(0, 0, 0));
    // The body leans out of the turn on its springs, but stiff bars between the wheels hold it flat, so that no quick change of side ever lifts a wheel.
    if (!car.flying) { const f = this.n.set(0, 0, -1).applyQuaternion(car.q), rolls = Math.asin(max(-1, min(1, this.p.set(1, 0, 0).applyQuaternion(car.q).y))) - atan(road.bank(s)), goal = 0.0016 * (soft + turn * v * v); car.w.addScaledVector(f, -max(-60, min(60, 260 * (goal - rolls) + 26 * car.w.dot(f))) * dt); }
    // The nose points where the car goes and a little further into the turn; with the hand brake much further, so that the tail comes round.
    const nose = Math.atan2(wish - 0.42 * this.across, along) + (0.0042 * (soft + turn * v * v) + (slides ? 0.4 * want : 0)) * min(1, v / 20);
    if (!car.flying) { const w = slides ? 8 : 15, d = Math.atan2(Math.sin(nose - yaw), Math.cos(nose - yaw)), rate = -car.w.y, spin = max(-60, min(60, w * w * d + 2 * w * (turn * v + 0.58 * soft / v - rate))); car.w.y -= spin * dt * still; }
    // The front wheels as they have to stand for this bend.
    const aim = max(-0.5, min(0.5, 2.95 * (turn * v + soft / v) / v * 1.5 + slip * (slides ? 0.85 : 0.6))) * min(1, 0.12 + car.v.length() / 9);
    this.hands += (aim - this.hands) * (1 - exp(-22 * dt)); car.steer = this.hands;
    const lit = input.up && !ends && this.nitro > 0.004 && this.phase === 'drive'; if (lit && this.burn < 0.05) this.emit({ what: 'nitro' });
    this.burn += ((lit ? 1 : 0) - this.burn) * min(1, (lit ? 7 : 3.5) * dt); this.nitro = lit ? max(0, this.nitro - 0.27 * dt) : min(1, this.nitro + 0.022 * dt * min(1, car.v.length() / 40)); car.boost = this.burn;
    const top = CRUISE + (FAST - CRUISE) * min(1, this.burn * 1.2) - this.damage * 8, stopAt = ends ? sqrt(max(0, 2 * 10.4 * (left - 0.6))) : top, goal = min(top, stopAt);
    const more = goal - v; car.pull = max(0, min(1, more * 0.5 + (more > 0 ? 0.24 : 0))); car.brake = ends && left < 0.8 ? 1 : max(input.down && !ends && v > 15 ? 0.42 : 0, min(1, -more * (ends ? 0.45 : 0.06))); if (input.down && !ends) car.pull *= v > 24 ? 0 : 0.5;
    // What the driver's hands do of all this: they turn into the bend and out of it, and against a slide. The quick small corrections are the work of the power steering.
    const bends = turn * v + (0.62 * soft + 0.5 * this.across) / v, aimed = 9.5 * ((1.49 * bends) / v + (0.085 * bends * v) / (car.grip * 9.81) + slip * min(1, max(0, (abs(slip) - 0.05) / 0.1)));
    this.hold(max(-1.7, min(1.7, aimed)), dt);
    if (ends && this.phase === 'drive' && (car.v.length() < 0.7 || left < -2)) { this.emit({ what: 'stop' }); this.go('leave'); }
  }

  /** Arms have weight: the wheel in the hands speeds up, swings over and comes to rest without a jerk, at most two thirds of a turn in a second. */
  private hold(to: number, dt: number) {
    const k = 13, d = this.wheel - to, t = (this.turning + k * d) * dt, e = exp(-k * dt); this.turning = max(-4.2, min(4.2, (this.turning - k * t) * e));
    this.wheel += max(-4.2 * dt, min(4.2 * dt, to + (d + t) * e - this.wheel));
  }

  private engine(dt: number) {
    const v = abs(this.car.wheels[2].speed), tops = [0, 17, 27, 38, 50, 63, 80];
    this.shift = max(0, this.shift - dt);
    if (!this.shift) { if (this.gear < 6 && v > tops[this.gear] * 0.97) { this.gear++; this.shift = 0.16; } else if (this.gear > 1 && v < tops[this.gear - 1] * 0.7) { this.gear--; this.shift = 0.12; } }
    const on = this.clock > STARTS && this.wreck < 0.5, revving = this.phase === 'enter' && this.time > STARTS + 0.05 ? 0.55 * Math.sin(min(1, (this.time - STARTS - 0.05) / 0.5) * Math.PI) : 0;
    const goal = !on ? 0 : max(0.13 + revving, min(1, v / tops[this.gear])) * (this.shift ? 0.8 : 1);
    this.revs += (goal - this.revs) * min(1, 13 * dt);
  }

  private limits = new Map<Spawn, [number, number]>();
  /** Between which metres of the road one of the others can drive: the bridge it stands on, up to the gaps. */
  private reachOf(p: Spawn) {
    let l = this.limits.get(p); if (l) return l; const { road } = this; l = [ROOF + 12, road.length - 78];
    for (const g of road.gaps) if (g.a > p.meet - 5) l[1] = min(l[1], g.a - 30); else l[0] = max(l[0], g.b + 14);
    if (l[1] < l[0]) l[1] = l[0]; this.limits.set(p, l); return l;
  }

  private traffic(dt: number) {
    const { road, car, s } = this;
    for (const o of this.others) {
      const { spawn } = o; o.car.remember();
      if (o.free) { o.car.step(dt); if (o.car.p.y < road.y(-o.car.p.z) - 30) o.shown = false; continue; }
      const guard = spawn.kind === 'security', d = spawn.meet - s, back = spawn.pace < 0;
      // It is where it has to be to be met at its place, whatever the player's speed is.
      // Nearer than that it has a speed of its own, so braking and nitro make a difference.
      let at = spawn.meet - spawn.pace * d, own = this.speed * spawn.pace;
      const last = o.at;
      if (o.at >= 0 || d < 150) { own = spawn.pace * CRUISE * (1 - (o.scared = min(1, o.scared + (this.wreck >= 0 && abs(at - s) < 160 ? 0.55 * dt : 0)))) * o.pace; at = (o.at < 0 ? at : o.at) + own * dt; }
      // Nobody drives where there is no bridge: before a gap and before the end of the road they brake, put to the side and stand.
      const [low, high] = this.reachOf(spawn), left = back ? at - low : high - at, slow = left < 34 ? sqrt(max(0, left - 0.5) / 34) : 1; at = max(low, min(high, at));
      // Nobody drives through somebody else either: behind another car or a wreck in the same lane they keep their distance.
      let room = 99; for (const q of this.others) if (q !== o && q.shown && abs(q.car.p.x - road.x(-q.car.p.z) - o.x) < 1.9) { const gap = (-q.car.p.z - at) * (back ? -1 : 1) - q.car.half.z - o.car.half.z; if (gap > -1 && gap < room && (q.free || (q.spawn.pace < 0) === back)) room = gap; }
      if (this.wreck >= 0 && abs(car.p.x - road.x(s) - o.x) < 2.2) { const gap = (s - at) * (back ? -1 : 1) - car.half.z - o.car.half.z; if (gap > -1 && gap < room) room = gap; }
      o.pace += (min(slow, max(0, min(1, (room - 2.5) / 9))) - o.pace) * (1 - exp(-3.2 * dt)); if (o.at >= 0 || d < 150) o.at = at;
      if (last >= 0 && at === last) own = 0;
      o.shown = abs(at - s) < 460;
      // The guards try to stand in the way; nobody else leaves the lane, except for a little swaying, to let somebody by who comes the wrong way, or to stop at the side.
      const meets = !back && this.others.some((q) => q !== o && q.shown && !q.free && q.spawn.pace < 0 && abs(q.x - o.x) < 1.6 && q.car.p.z < -at && -q.car.p.z - at < 90);
      const goal = guard ? (at - s > 26 && at - s < 80 ? max(-LANE, min(LANE, car.p.x - road.x(s))) : at - s < 80 ? o.x : spawn.lane * LANE) : slow < 1 ? (o.x < 0 ? -1 : 1) * LANE * 1.06 : meets ? (spawn.lane < 1 ? spawn.lane + 1 : 0) * LANE : spawn.lane * LANE + 0.12 * Math.sin(this.clock * 0.7 + spawn.meet), was = o.x;
      const swerve = (guard ? 1.9 : 2.6) * min(1, abs(own) / 8) * dt; o.x += max(-swerve, min(swerve, goal - o.x)); o.brakes = (guard && d < 26 && d > 0) || (o.scared > 0 && o.scared < 1) || slow < 1 || o.pace < 0.9;
      const c = o.car, x = road.x(at) + o.x, v = own, yaw = atan(road.dx(at)) + sign(v || 1) * ((o.x - was) / dt) / max(8, abs(v)) + (back ? Math.PI : 0);
      c.p.set(x, road.height(x, at) + c.sit, -at); c.v.set(road.dx(at) * v + (o.x - was) / dt, road.dy(at) * v, -v); c.w.set(0, 0, 0);
      c.q.setFromAxisAngle(this.n.set(0, 1, 0), -yaw); for (const w of c.wheels) { w.speed = abs(v); w.angle += (w.speed / w.r) * dt; w.press = 0.05; }
      if (!o.passed && at < s - 1) {
        o.passed = true;
        const gap = abs(c.p.x - car.p.x) - c.half.x - car.half.x;
        if (gap < 1.15 && this.wreck < 0 && this.clock - this.hitAt > 1 && this.clock - this.nearAt > 0.5) { this.nearAt = this.clock; this.nitro = min(1, this.nitro + 0.18); this.emit({ what: 'near' }); }
      }
    }
    for (const t of this.things) if (t.free) this.tumble(t, dt);
  }
  /** Barrels fly, bounce and roll out. */
  private tumble(t: Thing, dt: number) {
    const b = t.body, s = -b.p.z; b.remember();
    if (!t.block.light) {
      const v = hypot(b.v.x, b.v.z), k = max(0, 1 - (5.5 * dt) / max(v, 1e-3)); b.v.x *= k; b.v.z *= k; b.w.y *= exp(-3 * dt); b.move(dt);
      const out = b.p.x - this.road.x(s), most = HALF - b.half.x; if (abs(out) > most) { b.p.x = this.road.x(s) + sign(out) * most; b.v.x *= -0.2; } b.p.y = this.road.height(b.p.x, s) + b.half.y; return;
    }
    b.v.y -= 9.81 * dt; b.move(dt);
    const floor = this.road.open(s) ? -Infinity : this.road.height(b.p.x, s) + 0.26 + 0.2 * abs(b.upright);
    if (b.p.y < floor && b.p.y > floor - 1.5) { b.p.y = floor; b.v.y = abs(b.v.y) * 0.34; const k = exp(-1.6 * dt * (b.v.y < 0.6 ? 1 : 12)); b.v.x *= k; b.v.z *= k; b.w.multiplyScalar(exp(-1.3 * dt)); const out = b.p.x - this.road.x(s); if (abs(out) > HALF - 0.3 && abs(out) < HALF + 0.6 && b.p.y < floor + 0.7) b.v.x = -sign(out) * abs(b.v.x) * 0.5; }
  }

  private meet(dt: number) {
    const { car, road, n, p, s } = this;
    const crash = (k: number) => {
      // One crash takes a few steps, in which the metal folds: it counts once, unless it gets worse.
      if (k < 0.25 || (this.clock - this.hitAt < 0.25 && k < this.jolt * 1.25)) { if (k > 0.25) this.hitAt = this.clock; return; }
      this.hitAt = this.clock; this.jolt = k; this.damage = min(1, this.damage + k * 0.024); this.emit({ what: 'hit', k, x: p.x, y: p.y, z: p.z });
      if (k > 12.5 || this.damage >= 1) this.lose(k);
    };
    const near = this.others.filter((o) => o.shown);
    for (const o of near) {
      const deep = touch(car, o.car, n, p); if (!deep) continue;
      if (!o.free) { o.free = true; o.car.lost = true; }
      this.wedge(car, o.car); const k = clash(car, o.car, p, n, deep, dt); crash(k); if (k > 3) this.marks(o.car, k);
    }
    // Whoever was hit can hit the next one.
    for (let i = 0; i < near.length; i++) if (near[i].free) for (const o of near) if (o !== near[i] && !(o.free && near.indexOf(o) < i)) {
      const deep = touch(near[i].car, o.car, n, p); if (!deep) continue;
      if (!o.free) { o.free = true; o.car.lost = true; }
      this.wedge(near[i].car, o.car); const k = clash(near[i].car, o.car, p, n, deep, dt); if (k > 2 && this.clock - this.otherAt > 0.12 && (this.otherAt = this.clock)) this.emit({ what: 'hit', k: k * 0.5, x: p.x, y: p.y, z: p.z });
    }
    for (const t of this.things) {
      if (abs(t.block.s - s) > 9 && !t.free) continue;
      if (t.free && t.body.p.distanceToSquared(car.p) > 25) continue;
      const deep = touch(car, t.body, n, p); if (!deep) continue;
      if (t.block.light) {
        // It weighs next to nothing: the car hardly feels it, but it flies.
        const v = car.v.length(), b = t.body, off = b.p.x - car.p.x;
        if (!t.free) {
          t.free = true; this.emit({ what: 'barrel', k: min(1, v / 50), x: p.x, y: p.y, z: p.z }); car.v.multiplyScalar(0.994);
          b.v.copy(car.v).multiplyScalar(0.75 + 0.4 * Math.random()); b.v.x += off * 5; b.v.y += 1.5 + v * (0.03 + 0.09 * Math.random()); b.w.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 16);
        } else { b.v.x += sign(off) * 1.5; b.v.y = max(b.v.y, 2); b.v.z = min(b.v.z, car.v.z * 1.05); }
        continue;
      }
      // A block of concrete weighs more than two cars, but it is not bolted to the road.
      // Its foot is a slope: a wheel that comes fast runs up on it, and that side of the car is thrown up.
      const fast = min(1, max(0, (car.v.distanceTo(t.body.v) - 9) / 16)), beside = p.x - car.p.x; if (abs(n.z) > 0.6 || abs(beside) > 0.3) { n.y = 0.52 * fast; n.normalize(); p.y = car.p.y - 0.2; }
      const k = clash(car, t.body, p, n, deep, dt, 0.3); crash(k); if (k > 2) t.free = true; t.body.v.y = 0; t.body.w.x = t.body.w.z = 0;
    }
    while (this.panes.length && s + 2.2 > this.panes[0]) { const at = this.panes.shift()!; if (abs(car.p.y - road.y(at)) < 5) this.emit({ what: 'glass', k: car.v.length(), x: car.p.x, y: car.p.y, z: -at }); }

    // Barriers and the ground.
    if (car.scrape > 0.4) {
      const k = car.scrape, at = car.spot;
      if (k > 2.2 && !car.belly) { this.damage = min(1, this.damage + k * 0.012); this.hitAt = this.clock; this.emit({ what: 'hit', k: k * 0.7, x: at.x, y: at.y, z: at.z }); if (k > 15) this.lose(k); }
      this.rubbed = 0.12;
    }
    if (this.rubbed > 0) { this.rubbed -= dt; if (Math.floor(this.clock * 30) !== Math.floor((this.clock - dt) * 30) && this.speed > 6) this.emit({ what: 'scrape', k: min(1, this.speed / 40), x: car.spot.x, y: car.spot.y, z: car.spot.z }); }

    // In the air, and down again.
    if (car.flying > 0.12 && this.flew <= 0.12) this.emit({ what: 'air' });
    if (!car.flying && this.flew > 0.25) { this.emit({ what: 'land', k: min(1, this.flew / 1.6), x: car.p.x, y: car.p.y, z: car.p.z }); this.nitro = min(1, this.nitro + 0.2); }
    this.flew = car.flying;

    if (this.wreck < 0) {
      this.over = car.upright < 0.35 ? this.over + dt : 0;
      const yaw = car.yaw - atan(road.dx(s)); this.yawed = abs(Math.atan2(Math.sin(yaw), Math.cos(yaw))) > 1.5 ? this.yawed + dt : 0;
      if (this.over > 0.25 || this.yawed > 0.5) this.lose(6);
      if (car.p.y < road.y(s) - 5) this.lose(4);
      if (this.phase === 'drive' && this.time > 6 && !this.stops && this.speed < 5) this.lose(3);
    }
  }
  /**
   * The lower nose goes under the higher car and lifts it. When only the corners meet, a wheel climbs up the other wheel:
   * that is what throws cars into the air and makes them roll.
   */
  private wedge(x: Car, y: Car) {
    const { n } = this, fast = min(1, max(0, (x.v.distanceTo(y.v) - 9) / 16)), off = abs(x.p.x - y.p.x) / (x.half.x + y.half.x), corner = max(0, 1 - abs(off - 0.68) / 0.26);
    const low = x.half.y < y.half.y - 0.05 ? -0.22 : x.half.y > y.half.y + 0.05 ? 0.22 : 0, climbs = (x.v.lengthSq() > y.v.lengthSq() ? 1 : -1) * CLIMB; n.y = (abs(n.z) > 0.6 ? low * (1 - corner) + corner * climbs : low * 0.5) * fast; n.normalize();
  }
  /** Where another car has just been hit hard, for sparks, glass and parts. */
  readonly broken: { car: Car; k: number; x: number; y: number; z: number }[] = [];
  private marks(c: Car, k: number) { const { p } = this; if (this.broken.length < 12 && !this.broken.some((b) => b.car === c)) this.broken.push({ car: c, k, x: p.x, y: p.y, z: p.z }); }
  private lose(k: number) { if (this.wreck >= 0) return; this.wreck = 0; this.damage = 1; this.car.lost = true; const { x, y, z } = this.car.p; this.emit({ what: 'wreck', k, x, y, z }); }
}

/** How steeply a wheel climbs up another one. */
const CLIMB = 1.05;
const LOOK = 20, TICK = 0.2, MOVE = 5;
/** Drives by itself, for the menu and for tests: looks four seconds ahead, picks the way through the traffic, hits the ramps straight and burns nitro where there is room. */
export class Chauffeur {
  private lane = 0; private wait = 0; private readonly input: Input = { steer: 0, jump: false, down: false, up: false };
  private taken = [0, 1, 2].map(() => new Float32Array(LOOK + MOVE + 1)); private cost = [0, 1, 2].map(() => new Float32Array(LOOK + MOVE + 1));
  play(d: Drive): Input {
    const { road, s, car } = d, { input, taken, cost } = this, v = max(10, d.speed);
    input.jump = input.down = input.up = false;
    const gap = road.gaps.some((g) => s > g.a - 105 && s < g.b + 30), out = car.p.x - road.x(s);
    let ahead = LOOK;
    if ((this.wait -= STEP) <= 0) {
      this.wait = 0.05;
      for (let l = 0; l < 3; l++) for (let k = 0; k < taken[l].length; k++) {
        const x = (l - 1) * LANE, at = s + v * k * TICK; let full = 0;
        for (const o of d.others) if (o.shown) { const os = o.at < 0 && !o.free ? max(o.spawn.from, o.spawn.meet - o.spawn.pace * (o.spawn.meet - at)) : -o.car.p.z - o.car.v.z * k * TICK; if (abs(os - at) < o.car.half.z + car.half.z + 5 && abs(o.car.p.x - road.x(-o.car.p.z) - x) < o.car.half.x + 1.45) full = 1; }
        for (const t of d.things) if (!t.block.light && abs(t.block.s - at) < 6 && abs(t.block.x - road.x(t.block.s) - x) < 1.7) full = 1;
        taken[l][k] = full;
      }
      // From the end back to now: what it costs to be in this lane at this time. A change of lane takes a little while and needs both lanes.
      for (let k = LOOK + MOVE; k >= 0; k--) for (let l = 0; l < 3; l++) {
        const here = taken[l][k] * (60 + 3 * (LOOK + MOVE - k)) + (gap && l !== 1 ? 1 : 0) + (l === 1 ? 0 : 0.02);
        cost[l][k] = here + (k < LOOK + MOVE ? this.next(l, k)[0] : 0);
      }
      const now = max(0, min(2, Math.round(out / LANE) + 1)), was = this.lane + 1;
      this.lane = this.next(now, 0, was)[1] - 1;
    }
    for (let k = LOOK; k >= 0; k--) if (taken[this.lane + 1][k]) ahead = k;
    input.steer = go(this.lane * LANE - out);
    // Nowhere to go: slow down and let them drive on. But never on the way to a jump.
    if (ahead < 7 && !gap && !d.stops && v > 30) input.down = Math.abs(input.steer) < 0.3;
    input.up = d.nitro > 0.12 && ahead > 17 && Math.abs(input.steer) < 0.3 && !d.stops && (d.burn > 0.2 || d.nitro > 0.4) && !road.gaps.some((g) => g.a > s && g.a < s + 160 && road.towers.some((t) => abs(t.a - g.b) < 1));
    return input;
  }
  /** The best thing to do from here: how much it costs, and in which lane that ends. */
  private next(l: number, k: number, wants = -1): [number, number] {
    const { taken, cost } = this, last = LOOK + MOVE; let best = cost[l][min(last, k + 1)], to = l;
    for (const o of [l - 1, l + 1]) {
      if (o < 0 || o > 2) continue;
      let c = 0.35 + 0.03 * k - (o === wants ? 0.6 : 0) + cost[o][min(last, k + MOVE)];
      for (let j = 0; j < MOVE; j++) c += (taken[o][min(last, k + j)] && j > 0 ? 60 : 0) + (taken[l][min(last, k + j)] && j < 5 ? 60 : 0);
      if (c < best) { best = c; to = o; }
    }
    return [best, to];
  }
}
