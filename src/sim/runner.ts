import { Drive } from '../car/drive';
import { PARK } from '../car/road';
import { SIT } from '../car/car';
import { Flight } from '../wing/flight';
import { DROP, EDGE } from '../wing/route';
import { Moto } from '../bike/moto';
import { STAND } from '../bike/track';
import { STEP, T, cruiseAt, jumpSpeed } from './tuning';
import { topAt, type Bar, type Box, type Death, type Dirt, type Input, type JumpKind, type Mode, type Ride, type SimEvent, type Soar, type Solids, type Zip } from './types';

const NEVER = -99;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const toward = (v: number, target: number, by: number) =>
  v < target ? Math.min(target, v + by) : Math.max(target, v - by);

/** Height of a cable, which hangs through a little in the middle. */
export const cableAt = (z: Zip, s: number) => { const k = (s - z.s0) / (z.s1 - z.s0); return z.y0 + (z.y1 - z.y0) * k - (z.sag ?? 0.9) * 4 * k * (1 - k); };

/** From the middle of the car to where one stands beside the open door, and how far ahead of that one runs off again. */
export const DOOR = { x: -1.62, s: -0.35 }, OUT = 0.75;
/** A wreck is watched for so long before the run is over. */
const WRECKED = 2.4;

/** The player. Knows nothing about drawing; it reads the world, takes input and reports events. */
export class Runner {
  // Feet position and speed.
  x = 0; y = 0; s = 0;
  vx = 0; vy = 0; vs: number = T.speedStart;
  // The same one step earlier, for smooth drawing between steps.
  px = 0; py = 0; ps = 0; pangle = 0;

  mode: Mode = 'run';
  /** Seconds in the current mode, and seconds of running in total. */
  modeTime = 0;
  time = 0;
  /** Counts steps taken; the whole part's parity is the foot. */
  stride = 0;
  /** Which side the wall is on while wall running. */
  side: -1 | 1 = 1;
  /** Bar swing: 0 hangs straight down, positive is forward. */
  angle = 0;
  spin = 0;
  turned = 0;
  /** Seconds since a flip began, or -1. */
  flip = -1;
  private flipFor = 0;
  lastJump: JumpKind = 'run';
  diving = false;
  leaping = false;
  cause: Death | null = null;
  /** The road and the car, from the last steps toward it until the feet are back on a roof. */
  ride: Ride | null = null; drive: Drive | null = null;
  /** The flight in the wingsuit, and which one it is. It stays known until the next one begins. */
  soar: Soar | null = null; flight: Flight | null = null;
  /** The last steps to the door: from where, how fast and how long. */
  come = { x: 0, y: 0, s: 0, v: 0, for: 1 };
  /** The road is wet. */
  wet = false;
  /** What the hands or body are on. */
  box: Box | null = null;
  bar: Bar | null = null;
  zip: Zip | null = null;
  /** Space was pressed on the bar or rope: the hands open as soon as the swing carries forward. */
  letting = false;
  /** From the bar or the top of the rope to the middle of the body. */
  reach: number = T.barLength;
  /** How steep the floor is under the feet, positive uphill. */
  incline = 0;

  /** What the feet stand on, how fast it moves, and whether it is a narrow beam. */
  on: Box | null = null;
  get belt() { return this.on?.moves ?? 0; }
  get balancing() { return !!this.on?.thin && this.mode === 'run'; }

  events: SimEvent[] = [];
  /** Tests and benchmarks can hold the speed still. */
  fixedCruise: number | null = null;

  private jumpAt = NEVER;
  private downAt = NEVER;
  private groundAt = 0;
  private jumped = false;
  private peakY = 0;
  private groundY = 0;
  private lastWall: Box | null = null;
  private lastWallAt = NEVER;
  private lastBarAt = NEVER;
  private lastZip: Zip | null = null;
  private kickAt = NEVER;
  private stumbleAt = NEVER;
  /** A ledge the grip gave out on; it cannot be caught again in the same fall. */
  private slipped: Box | null = null;
  private climbFrom = 0;
  private fromS = 0;
  private fromY = 0;
  private mistimed = false;
  private rollNext = false;
  private world: Solids;
  /** Runs on in another world, whose way is the same here. */
  cross(world: Solids) { this.world = world; if (this.mode === 'run' || this.mode === 'slide') this.on = null; this.slipped = null; this.lastZip = null; }

  constructor(world: Solids, x = 0, y = 0, s = 0) {
    this.world = world;
    this.x = this.px = x;
    this.y = this.py = this.peakY = this.groundY = y;
    this.s = this.ps = s;
  }

  /** The rally bike the runner is on, and where its track begins. */
  moto: Moto | null = null; dirt: Dirt | null = null;

  get cruise() { return this.fixedCruise ?? cruiseAt(this.time); }

  /** Where the feet stand beside the door. */
  get beside() { return { x: PARK.x + DOOR.x, s: this.ride!.s0 + PARK.s + DOOR.s }; }

  get grounded() { return this.mode === 'run' || this.mode === 'slide' || this.mode === 'roll'; }

  /** Feet walk up small steps, but in the air an edge must be cleared or vaulted. */
  private get stepOver() { return this.grounded ? T.stepUp : 0.05; }

  get height() {
    if (this.mode === 'slide' || this.mode === 'roll') return T.lowHeight;
    return this.diving ? T.diveHeight : T.standHeight;
  }

  step(input: Input) {
    this.px = this.x; this.py = this.y; this.ps = this.s; this.pangle = this.angle;
    this.time += STEP;
    this.modeTime += STEP;
    if (this.flip >= 0 && (this.flip += STEP) > this.flipFor && this.mode === 'air') this.flip = -1;
    if (input.jump) this.jumpAt = this.time;
    if (input.down) this.downAt = this.time;
    if (this.mode !== 'car' && this.mode !== 'dead' && this.world.rides) for (const ride of this.world.rides) {
      const left = ride.s0 + PARK.s + DOOR.s - this.s;
      if (!ride.used && left < 9 && left > -3 && ((this.grounded && this.mode !== 'roll') || left < 2.5)) { this.reachCar(ride); break; }
    }

    if (this.mode !== 'car' && this.mode !== 'fly' && this.mode !== 'dead' && this.world.soars) for (const f of this.world.soars) if (!f.used && this.s > f.s0 + EDGE - 0.75 && Math.abs(this.y - f.y0) < 2.5) { this.leapOff(f); break; }

    if (this.mode !== 'bike' && this.mode !== 'dead' && this.world.tracks) for (const f of this.world.tracks) {
      const left = f.s0 + STAND - this.s; if (!f.used && left < 9 && left > -3 && Math.abs(this.y - f.y0) < 4 && ((this.grounded && this.mode !== 'roll') || left < 2.5)) { this.reachBike(f); break; }
    }

    switch (this.mode) {
      case 'run': case 'slide': case 'roll': this.onGround(input); break;
      case 'air': this.inAir(input); break;
      case 'vault': this.vaulting(input); break;
      case 'wall': this.onWall(input); break;
      case 'climb': this.climbing(input); break;
      case 'hang': this.hanging(input); break;
      case 'mantle': this.pullingUp(); break;
      case 'swing': this.swinging(input); break;
      case 'zip': this.riding(input); break;
      case 'car': this.driving(input); break;
      case 'fly': this.flying(input); break;
      case 'bike': this.biking(input); break;
      case 'dead': if (this.drive && this.cause === 'crash') this.follow(input); else if (this.moto && this.cause === 'spill') this.along(input); else this.afterDeath(); break;
    }
    if (this.world.panes) this.breakGlass();
    for (const b of this.world.boxes) if (b.look === 'bricks' && b.x0 > 0 && this.ps < b.s0 && this.s >= b.s0) this.emit({ type: 'wreck' });
  }

  /** Seconds until the feet touch something if nothing is pressed, or Infinity. Also gives the fall height. */
  predictLanding(): { time: number; drop: number } {
    const dt = 1 / 60;
    let y = this.y, vy = this.vy, s = this.s, peak = this.peakY;
    for (let t = dt; t < 2.2; t += dt) {
      const before = y;
      vy -= T.gravity * dt;
      y += vy * dt;
      s += this.vs * dt;
      peak = Math.max(peak, y);
      if (vy > 0) continue;
      const top = this.support(this.x, s, before + 0.02);
      if (top >= y) return { time: t, drop: peak - top };
    }
    return { time: Infinity, drop: Infinity };
  }

  // ---- moves ----

  /** How long this slide lasts. */
  private slideFor: number = T.slideTime;

  private onGround(input: Input) {
    this.steer(input, T.steerGround);
    const { belt } = this, slips = this.incline < -T.slipSlope, wanted = this.cruise * (slips ? T.slopeSpeed : 1) + belt;
    this.vs = toward(this.vs, wanted, (this.vs < wanted ? T.accelerate * (belt ? 4 : slips ? 2 : 1) : this.vs > wanted * 1.12 ? 14 : T.brake) * STEP);
    if (slips && this.mode === 'run') { this.downAt = NEVER; this.enter('slide'); this.emit({ type: 'slide' }); }

    if (this.mode !== 'run') {
      // Down pressed again while still on the ground: stay low, there is one more thing to get under.
      if (this.mode === 'slide' && input.down) { this.slideFor = this.modeTime + T.slideTime * 0.85; this.downAt = NEVER; }
      const over = this.modeTime >= (this.mode === 'slide' ? this.slideFor : T.rollTime);
      if (over && !(slips && this.mode === 'slide') && this.room(T.standHeight)) this.enter('run');
    }
    // A jump asked for under a low ceiling waits until there is room; one from long before the slide is forgotten.
    if (this.wants(this.jumpAt, this.mode === 'slide' ? Math.min(T.slideTime, this.modeTime + T.jumpEarly) : T.jumpEarly) && this.room(T.standHeight)) {
      this.jump(this.mode === 'slide' ? 'slide' : 'run');
      this.vy -= T.gravity * STEP;
      this.moveForward();
      this.moveUp();
      return;
    }
    if (this.mode === 'run' && this.wants(this.downAt, T.jumpEarly)) {
      this.downAt = NEVER;
      this.enter('slide');
      this.emit({ type: 'slide' });
    }

    this.moveSideways();
    this.moveForward();
    if (this.mode === 'dead' || this.mode === 'vault' || this.mode === 'climb') return;

    const top = this.support(this.x, this.s, this.y + T.stepUp);
    this.incline = this.slopeAt(this.x, this.s, top);
    if (top >= this.y - T.stepUp) {
      this.stand(top);
      this.y = top;
      this.groundY = this.peakY = top;
      this.groundAt = this.time;
    } else {
      this.vy = 0;
      this.jumped = false;
      this.peakY = this.y;
      this.enter('air');
      return;
    }
    if (this.mode === 'run') {
      const before = Math.floor(this.stride);
      const pace = Math.max(0, this.vs - belt);
      this.stride += (pace * STEP) / (1 + 0.12 * pace);
      if (Math.floor(this.stride) !== before) {
        this.emit({ type: 'step', foot: (Math.floor(this.stride) % 2) as 0 | 1 });
      }
    }
  }

  /** Remembers what is under the feet; the first step onto something special is a stunt. */
  private stand(top: number) {
    let found: Box | null = null;
    for (const b of this.world.boxes) if (Math.abs(topAt(b, this.s) - top) < 1e-6 && this.covers(b, this.x, this.s, T.footReach, T.footReach) && (!found || b.look !== 'floor')) found = b;
    if (found === this.on) return;
    const before = this.on?.look, look = found?.look;
    this.on = found;
    if (look !== before && (look === 'panel' || look === 'plank' || look === 'train' || look === 'girder' || look === 'slab')) this.emit({ type: look });
  }

  private reachCar(ride: Ride) {
    ride.used = true; this.ride = ride; this.drive = new Drive(ride.road, this.wet);
    const to = this.beside, far = Math.hypot(to.x - this.x, Math.max(0.6, to.s - this.s));
    this.come = { x: this.x, y: this.y, s: this.s, v: this.vs, for: Math.max(0.35, (1.75 * far) / Math.max(5, this.vs)) };
    this.flip = -1; this.diving = this.leaping = false; this.on = null; this.box = this.bar = null; this.zip = null; this.vy = 0;
    this.enter('car');
  }
  /** Runs up to the door, then the car goes its own way and the runner with it. */
  private driving(input: Input) {
    const { come } = this, to = this.beside;
    if (this.modeTime < come.for) {
      const t = this.modeTime / come.for, a = 2 * t ** 3 - 3 * t * t + 1, b = (t ** 3 - 2 * t * t + t) * come.for, c = 1 - a, x = this.x;
      this.x = a * come.x + c * to.x; this.s = a * come.s + b * come.v + c * to.s; this.y = this.ride!.y0 + (come.y - this.ride!.y0) * Math.max(0, 1 - 3 * t) ** 2;
      this.vs = (this.s - this.ps) / STEP; this.vx = (this.x - x) / STEP;
      const before = Math.floor(this.stride), pace = Math.max(0, this.vs); this.stride += (pace * STEP) / (0.8 + 0.12 * pace);
      if (Math.floor(this.stride) !== before) this.emit({ type: 'step', foot: (Math.floor(this.stride) % 2) as 0 | 1 });
      return;
    }
    const drive = this.drive!; this.follow(input);
    if (drive.wreck > WRECKED) { this.die('crash'); return; }
    if (drive.phase !== 'done') return;
    // Out again: the first step is already part of the run.
    this.x = this.px = drive.car.p.x - 1.95; this.s = this.ps = this.ride!.s0 + drive.s + OUT; this.y = this.py = this.groundY = this.peakY = this.ride!.y0; this.vs = 4.5; this.vx = 0; this.groundAt = this.time; this.jumped = false;
    this.ride = null; this.enter('run');
  }
  /** Moves the car on by one step and goes with it. */
  private follow(input: Input) {
    const drive = this.drive!, { car } = drive, { s0, y0 } = this.ride!; drive.step(input);
    for (const e of drive.events) this.emit({ type: 'car', what: e.what, ...('k' in e ? { k: e.k, x: e.x, y: e.y, z: e.z } : { k: 0, x: car.p.x, y: car.p.y, z: car.p.z }) });
    drive.events.length = 0;
    this.x = car.p.x; this.y = y0 + car.p.y - SIT; this.s = s0 + drive.s; this.vx = car.v.x; this.vy = car.v.y; this.vs = -car.v.z;
    // The first steps beside the car.
    if (drive.phase === 'leave' && drive.time > 1.62) { const before = Math.floor(this.stride), v = 4.5 * Math.min(1, (drive.time - 1.62) / 0.5); this.stride += (v * STEP) / (0.8 + 0.12 * v); if (Math.floor(this.stride) !== before) this.emit({ type: 'step', foot: (Math.floor(this.stride) % 2) as 0 | 1 }); }
  }

  private reachBike(f: Dirt) {
    f.used = true; this.dirt = f; this.moto = new Moto(f.track, this.wet); const far = Math.hypot(-0.62 - this.x, Math.max(0.6, f.s0 + STAND - this.s));
    this.come = { x: this.x, y: this.y, s: this.s, v: this.vs, for: Math.max(0.35, (1.7 * far) / Math.max(5, this.vs)) };
    this.flip = -1; this.diving = this.leaping = false; this.on = null; this.box = this.bar = null; this.zip = null; this.vy = 0; this.jumpAt = this.downAt = NEVER; this.enter('bike');
  }
  /** Up to the bike, then away on it. */
  private biking(input: Input) {
    const { come } = this, f = this.dirt!, m = this.moto!;
    if (this.modeTime < come.for) {
      const t = this.modeTime / come.for, a = 2 * t ** 3 - 3 * t * t + 1, b = (t ** 3 - 2 * t * t + t) * come.for, c = 1 - a, x = this.x;
      this.x = a * come.x + c * -0.62; this.s = a * come.s + b * come.v + c * (f.s0 + STAND + 0.1); this.y = f.y0 + (come.y - f.y0) * Math.max(0, 1 - 3 * t) ** 2; this.vs = (this.s - this.ps) / STEP; this.vx = (this.x - x) / STEP;
      const before = Math.floor(this.stride), pace = Math.max(0, this.vs); this.stride += (pace * STEP) / (0.8 + 0.12 * pace); if (Math.floor(this.stride) !== before) this.emit({ type: 'step', foot: (Math.floor(this.stride) % 2) as 0 | 1 });
      return;
    }
    this.along(input); if (m.phase === 'spill') { this.die('spill'); return; } if (m.phase !== 'done') return;
    this.x = this.px = m.x - 0.62; this.s = this.ps = f.s0 + m.s + 0.1; this.y = this.py = this.groundY = this.peakY = f.y0 + f.track.rise; this.vs = 3.5; this.vx = 0; this.groundAt = this.time; this.jumped = false; this.enter('run');
  }
  /** Moves the bike on by one step and goes with it. */
  private along(input: Input) {
    const m = this.moto!, { s0, y0 } = this.dirt!; m.step(input); for (const e of m.events) this.emit({ type: 'bike', what: e.what, k: e.k, x: e.x, y: y0 + e.y, s: s0 + e.s }); m.events.length = 0;
    const b = m.phase === 'spill' ? m.body : null; this.vs = b ? b.vs : m.v; this.vx = b ? b.vx : (m.x - this.x) / STEP; this.vy = b ? b.vy : m.vy; this.x = b ? b.x : m.x; this.y = y0 + (b ? b.y - 0.24 : m.y); this.s = s0 + (b ? b.s : m.s);
  }

  /** The dead end: off through the window, whatever the feet were doing. */
  private leapOff(f: Soar) {
    f.used = true; this.soar = f; this.flight = new Flight(f.route, this.x, Math.max(this.vs, 9) * 1.12, this.y - f.y0); this.flight.s = this.s - f.s0;
    this.endStunts(); this.on = null; this.box = this.bar = null; this.zip = null; this.jumpAt = this.downAt = NEVER;
    this.enter('fly'); this.emit({ type: 'wing', what: 'off', k: this.vs, x: this.x, y: this.y, s: this.s });
  }
  /** Goes with the flight; at its end the feet come down on the roof and the body rolls. */
  private flying(input: Input) {
    const f = this.flight!, { s0, y0 } = this.soar!; f.step(input);
    this.x = f.x; this.y = y0 + f.y; this.s = s0 + f.s; this.vx = f.vx; this.vy = f.vy; this.vs = f.vs;
    // Glass breaks where the panes of the piece are, like everywhere else.
    for (const e of f.events) if (e.what !== 'glass' && e.what !== 'hit') this.emit({ type: 'wing', what: e.what, k: e.k, x: e.x, y: y0 + e.y, s: s0 + e.s });
    f.events.length = 0;
    // In the air y is the middle of the lying body; from here on it is the feet again, which hang below.
    if (f.phase === 'hit' || f.phase === 'down') this.y -= 1.3;
    if (f.phase === 'hit') { this.emit({ type: 'wing', what: 'hit', k: f.speed, x: this.x, y: this.y, s: this.s }); this.die('hit'); this.vx = f.vx; this.vy = Math.min(3, f.vy * 0.25); this.vs = f.vs; return; }
    if (f.phase !== 'down') return;
    this.groundY = y0 - DROP; this.y = Math.max(this.y, this.groundY + 0.05); this.peakY = this.groundY + T.heavyDrop + 0.3; this.vx *= 0.4; this.jumped = true;
    this.emit({ type: 'wing', what: 'down', k: this.vs, x: this.x, y: this.y, s: this.s });
    this.enter('air'); this.rollNext = true;
  }

  private inAir(input: Input) {
    this.steer(input, this.time - this.kickAt < 0.35 ? 4 : T.steerAir);

    if (this.wants(this.jumpAt, T.jumpEarly) && !this.jumped && this.time - this.groundAt <= T.jumpLate) {
      this.jump('run');
    } else if (input.jump) {
      this.tryFlip(input);
    }
    if (input.down && !this.diving && this.flip < 0) this.tryDive();

    this.vy -= T.gravity * STEP;
    this.moveSideways();
    this.moveForward();
    if (this.mode !== 'air') return;
    this.moveUp();
    if (this.mode !== 'air') return;
    if (this.tryWall(input) || this.tryBar() || this.tryZip()) return;
    if (this.peakY - this.y > T.deadlyDrop || this.groundY - this.y > T.deadlyDrop) this.die('fall');
  }

  private vaulting(input: Input) {
    const box = this.box!;
    this.steer(input, T.steerAir);
    this.s += this.vs * STEP;
    this.y = Math.max(this.y, Math.min(box.y1 + 0.02, this.fromY + (box.y1 + 0.02 - this.fromY) * (this.modeTime / 0.1)));
    if (this.modeTime < 0.1) return;
    if (this.modeTime > 0.35 || this.s > box.s1) {
      this.vy = 1.5;
      this.jumped = true;
      this.peakY = this.y;
      this.enter('air');
    }
  }

  private onWall(input: Input) {
    const wall = this.box!;
    const face = this.side > 0 ? wall.x0 - T.halfWidth : wall.x1 + T.halfWidth;
    this.x = toward(this.x, face, 8 * STEP);
    this.vx = 0;
    this.vs = toward(this.vs, this.cruise, T.accelerate * STEP);
    this.vy -= T.wallGravity * STEP;
    this.stride += (this.vs * STEP) / (1 + 0.12 * this.vs);
    if (Math.floor(this.stride) !== Math.floor(this.stride - (this.vs * STEP) / (1 + 0.12 * this.vs))) {
      this.emit({ type: 'step', foot: (Math.floor(this.stride) % 2) as 0 | 1 });
    }
    if (this.wants(this.jumpAt, T.jumpEarly)) {
      this.leaveWall();
      this.kickAt = this.time;
      this.vx = -this.side * T.wallKickSide;
      this.startJump('wall', T.wallKickUp);
      return;
    }
    this.moveForward();
    if (this.mode !== 'wall') return;
    this.moveUp();
    if (this.mode !== 'wall') return;
    const past = this.s > wall.s1 || this.y + 1 < wall.y0 || this.y + 0.3 > wall.y1;
    if (past || this.modeTime >= T.wallTime || input.down) {
      this.leaveWall();
      this.jumped = true;
      this.peakY = this.y;
      this.enter('air');
    }
  }

  private climbing(input: Input) {
    const wall = this.box!;
    this.vs = 0;
    this.x = clamp(this.x + input.steer * T.hangSpeed * STEP, wall.x0 + 0.35, wall.x1 - 0.35);
    this.y += T.climbSpeed * STEP;
    this.peakY = this.y;
    if (this.y >= wall.y1 - T.handReach) this.grab(wall);
    else if (this.y - this.climbFrom >= T.climbHeight) this.letGo();
  }

  private hanging(input: Input) {
    const wall = this.box!;
    this.vx = input.steer * T.hangSpeed;
    this.x = clamp(this.x + this.vx * STEP, wall.x0 + 0.35, wall.x1 - 0.35);
    // A press during the climb still counts, so a quick player never has to stop.
    if (this.jumpAt >= this.time - this.modeTime - 0.4 && this.jumpAt > NEVER) {
      if (this.fits(this.x, wall.y1, wall.s0 + 0.4, T.standHeight)) {
        this.jumpAt = NEVER;
        this.fromS = this.s;
        this.fromY = this.y;
        this.enter('mantle');
        this.emit({ type: 'mantle' });
        return;
      }
      if (this.modeTime > 0.1) this.jumpAt = NEVER;
    }
    if (this.modeTime >= T.hangTime) this.letGo();
  }

  private pullingUp() {
    const wall = this.box!;
    const k = Math.min(1, this.modeTime / T.mantleTime);
    const up = Math.min(1, k / 0.7), over = clamp((k - 0.45) / 0.55, 0, 1);
    this.y = this.fromY + (wall.y1 - this.fromY) * (1 - (1 - up) ** 2);
    this.s = this.fromS + (wall.s0 + 0.4 - this.fromS) * over * over * (3 - 2 * over);
    if (k < 1) return;
    this.y = this.groundY = this.peakY = wall.y1;
    this.vy = 0;
    this.vs = this.cruise * 0.6;
    this.groundAt = this.time;
    this.enter('run');
  }

  private swinging(input: Input) {
    const bar = this.bar!, rope = !!bar.rope;
    const g = T.gravity / this.reach;
    this.spin -= g * Math.sin(this.angle) * STEP;
    if (input.up) {
      // Push with the swing until there is enough for a full circle.
      const enough = rope ? -g * Math.cos(1.25) : g + 4.5;
      // Only ever forward: pushing along with the backswing would send the runner round the wrong way.
      if (this.spin >= 0 && this.energy() < enough) this.spin += (rope ? 1.2 : 14) * STEP;
    }
    const before = this.turned;
    this.angle += this.spin * STEP;
    this.turned += this.spin * STEP;
    if (Math.floor((Math.abs(this.turned) + Math.PI) / (2 * Math.PI)) > Math.floor((Math.abs(before) + Math.PI) / (2 * Math.PI))) {
      this.emit({ type: 'circle' });
    }
    if (rope) this.x = toward(this.x, (bar.x0 + bar.x1) / 2, 3 * STEP);
    else this.x = clamp(this.x + input.steer * 0.8 * STEP, bar.x0 + 0.3, bar.x1 - 0.3);
    this.placeOnBar();
    // A press at any moment is enough: the body lets go by itself where the swing throws it forward, never on the way back.
    if (this.wants(this.jumpAt, T.jumpEarly)) { this.jumpAt = NEVER; this.letting = true; }
    if (!this.letting && (Math.abs(this.turned) >= (T.barTurns - 0.05) * 2 * Math.PI || (this.modeTime >= (rope ? T.ropeTime : T.barTime) && Math.abs(this.turned) < Math.PI))) {
      this.emit({ type: 'slip' });
      this.letting = true;
    }
    const at = Math.atan2(Math.sin(this.angle), Math.cos(this.angle)), good = at > (rope ? 0.42 : 0.6) && at < (rope ? 1.4 : 1.75) && this.spin > (rope ? -0.7 : -2.5);
    if (this.letting && this.modeTime > 0.12 && (good || this.modeTime > T.ropeTime + 4)) this.releaseBar();
  }

  /** Down the cable, hanging by both hands. */
  private riding(input: Input) {
    const z = this.zip!, fall = (z.y1 - z.y0) / (z.s1 - z.s0);
    this.vs = toward(this.vs, this.cruise * T.zipSpeed, T.accelerate * STEP);
    this.s += this.vs * STEP;
    this.x = toward(this.x, z.x, 4 * STEP);
    this.y = toward(this.y, cableAt(z, this.s) - T.handReach, (6 + Math.abs(fall) * this.vs) * STEP);
    this.vy = this.vs * fall;
    const end = this.s >= z.s1 - 1.2;
    if (!end && !(this.wants(this.jumpAt, T.jumpEarly) && this.modeTime > 0.2) && !(input.down && this.modeTime > 0.2)) return;
    this.lastZip = z;
    this.zip = null;
    this.groundY = this.y;
    this.startJump('bar', end ? 1.2 : this.wants(this.jumpAt, T.jumpEarly) ? 4 : 0);
  }

  private tryZip() {
    if (this.diving || !this.world.zips) return false;
    const s = this.s + 0.35;
    for (const z of this.world.zips) {
      if (z === this.lastZip || s < z.s0 || s > z.s1 - 4 || Math.abs(this.x - z.x) > 1.8 || Math.abs(cableAt(z, s) - (this.y + T.handReach)) > T.zipReach) continue;
      this.zip = z;
      this.jumpAt = NEVER;
      this.endStunts();
      this.enter('zip');
      this.emit({ type: z.heli ? 'heli' : 'zip' });
      return true;
    }
    return false;
  }

  private breakGlass() {
    const front = this.s + 0.45, before = this.ps + 0.45;
    for (const p of this.world.panes!) {
      if (before >= p.s || front < p.s || this.x < p.x0 || this.x > p.x1 || this.y > p.y1 || this.y + this.height < p.y0) continue;
      this.emit({ type: 'glass', x: this.x, y: this.y, s: p.s });
    }
  }

  private afterDeath() {
    // Knocked out of the air: back from the wall, turning over, and down.
    if (this.smashed) { const slows = Math.exp(-0.9 * STEP); this.vx *= slows; this.vs *= slows; this.vy = Math.max(-40, this.vy - T.gravity * STEP); this.x += this.vx * STEP; this.y += this.vy * STEP; this.s += this.vs * STEP; return; }
    // Thrown back by what was hit: two short steps, and the body stands there, dazed.
    if (this.cause === 'hit') { this.vs *= Math.exp(-4.6 * STEP); if (this.vs > -0.05) this.vs = 0; this.stride -= (this.vs * STEP) / 1.1; this.vx = 0; if (this.y < this.fromY - 4) { this.cause = 'fall'; this.modeTime = 0; } }
    // Held from behind: the feet brace, and within a few steps it is over.
    if (this.cause === 'caught') { this.vs = Math.max(0, this.vs - (9 + 9 * Math.min(1, this.modeTime / 0.35)) * STEP); this.stride += (this.vs * STEP) / 1.9; this.vx = 0; }
    const floor = this.cause !== 'fall' ? this.support(this.x, this.s, this.y + 0.02) : -Infinity;
    this.vy = Math.max(-40, this.vy - T.gravity * STEP);
    this.y = Math.max(floor, this.y + this.vy * STEP);
    if (this.y === floor) this.vy = 0;
    this.s += this.vs * STEP;
  }

  // ---- starting and ending moves ----

  private jump(kind: 'run' | 'slide') {
    const edge = this.world.leaps.find((l) =>
      l.s - this.s <= T.leapZone && this.s - l.s <= 1.5 && this.x > l.x0 && this.x < l.x1 && Math.abs(this.y - l.y) < 1);
    if (edge) {
      const quality = clamp(1 - (edge.s - this.s) / T.leapZone, 0, 1);
      this.vs = Math.max(this.vs, this.cruise) * (1 + 0.06 * quality);
      this.rollNext = quality > 0.6;
      this.leaping = true;
      this.startJump('leap', jumpSpeed(T.jumpHeight), quality);
    } else if (kind === 'slide') {
      this.vs *= T.slideJumpBoost;
      this.startJump('slide', jumpSpeed(T.slideJumpHeight));
    } else {
      this.startJump('run', jumpSpeed(T.jumpHeight));
    }
  }

  private startJump(kind: JumpKind, up: number, quality = 1) {
    this.jumpAt = NEVER;
    this.jumped = true;
    this.vy = up;
    this.peakY = this.y;
    this.lastJump = kind;
    this.enter('air');
    this.emit({ type: 'jump', kind, quality });
  }

  /** A flip can be done in any jump with enough air left: forward, back with up held, or to the side steered to. */
  private tryFlip(input: Input) {
    if (this.flip >= 0 || this.diving || this.mistimed || this.modeTime < 0.12) return;
    const { time, drop } = this.predictLanding();
    // Close to landing the press means the next jump; close to a wall or bar it means that.
    if (time <= T.jumpEarly || this.somethingAhead(Math.min(time, 0.45))) return;
    const big = drop >= T.flipDrop;
    if (time < (big ? T.flipLatest : T.flipNeeds)) {
      // From high up, a late flip goes wrong. From an ordinary jump nothing happens.
      if (big) { this.mistimed = true; this.jumpAt = NEVER; }
      return;
    }
    const kind = input.up ? 'back' : input.steer < -0.2 ? 'left' : input.steer > 0.2 ? 'right' : 'front';
    const last = time <= T.flipTime + 0.05;
    this.jumpAt = NEVER;
    this.flip = 0;
    this.flipFor = Math.min(time, T.flipTime);
    if (big) this.rollNext = true;
    this.emit({ type: 'flip', kind, time: this.flipFor, roll: big && last && kind === 'front', big });
  }

  private somethingAhead(seconds: number) {
    const reach = this.s + T.halfDepth + this.vs * seconds;
    return this.world.boxes.some((b) => b.s0 > this.s && b.s0 < reach && this.x + T.halfWidth > b.x0 && this.x - T.halfWidth < b.x1
        && b.y1 > this.y + 0.6 && b.y0 < this.y + 1.5)
      || this.world.bars.some((b) => b.s > this.s && b.s < reach + 0.5 && this.x > b.x0 && this.x < b.x1 && Math.abs(b.y - this.y - 2) < 1.2);
  }

  private tryDive() {
    const gap = this.world.dives.find((d) =>
      this.s > d.s0 - 7 && this.s < d.s1 && this.x > d.x0 && this.x < d.x1);
    if (!gap && this.predictLanding().time < T.diveNeeds) return; // too low: slide on landing instead
    this.downAt = NEVER;
    this.diving = true;
    this.rollNext = true;
    this.lastJump = 'dive';
    this.emit({ type: 'jump', kind: 'dive', quality: 1 });
    if (!gap) { this.y += 0.4; return; }
    this.vs *= 1.1;
    // The body goes flat around its middle, then aims for the centre of the opening.
    const middle = Math.min(0.5, Math.max(0, (gap.y0 + gap.y1) / 2 - T.diveHeight / 2 - this.y));
    this.y += middle;
    const time = Math.max(0.12, (gap.s0 - this.s) / this.vs);
    this.vy = clamp(((gap.y0 + gap.y1 - T.diveHeight) / 2 - this.y) / time + (T.gravity * time) / 2, -6, 6);
  }

  private tryWall(input: Input) {
    if (this.diving || this.modeTime < 0.05 || this.vs < 4 || Math.abs(input.steer) < 0.2) return false;
    const side = input.steer > 0 ? 1 : -1;
    for (const b of this.world.boxes) {
      // Any wall that is long and high enough will do.
      if (b.s1 - b.s0 < 2.5 || this.s < b.s0 || this.s > b.s1 - 1 || this.y + 0.9 < b.y0 || this.y + 1.4 > b.y1) continue;
      if (b === this.lastWall && this.time - this.lastWallAt < 0.6) continue;
      const gap = side > 0 ? b.x0 - (this.x + T.halfWidth) : this.x - T.halfWidth - b.x1;
      if (gap < -0.05 || gap > T.wallReach) continue;
      this.side = side;
      this.box = b;
      this.vy = clamp(this.vy + 1.5, 1.5, T.wallRise);
      this.jumpAt = NEVER;
      this.endStunts();
      this.enter('wall');
      this.emit({ type: 'wall', side });
      return true;
    }
    return false;
  }

  private leaveWall() {
    this.lastWall = this.box;
    this.lastWallAt = this.time;
    this.box = null;
  }

  private tryBar() {
    if (this.diving || this.time - this.lastBarAt < 0.5) return false;
    for (const b of this.world.bars) {
      if (this.x < b.x0 || this.x > b.x1) continue;
      const hand = this.y + T.handReach;
      if (b.rope) { if (Math.abs(b.s - (this.s + 0.35)) > 0.7 || hand < b.y - b.rope || hand > b.y - b.rope + 2.4) continue; }
      else if (Math.hypot(b.s - (this.s + 0.35), b.y - hand) > T.barReach) continue;
      this.reach = b.rope ? Math.hypot(this.s - b.s, b.y - this.y - 1) : T.barLength;
      this.bar = b;
      this.angle = this.pangle = Math.atan2(this.s - b.s, b.y - (this.y + 1));
      this.spin = (this.vs * Math.cos(this.angle) + this.vy * Math.sin(this.angle)) / this.reach;
      // Arriving fast must not throw the player round; that is their choice.
      const g = T.gravity / this.reach, most = b.rope ? -g * Math.cos(1.25) : g * 0.17;
      if (this.energy() > most) this.spin = Math.sqrt(Math.max(1, 2 * (most + g * Math.cos(this.angle))));
      this.turned = this.angle;
      this.letting = false;
      this.jumpAt = NEVER;
      this.endStunts();
      this.placeOnBar();
      this.enter('swing');
      this.emit({ type: b.rope ? 'rope' : 'swing' });
      return true;
    }
    return false;
  }

  /** Swing energy per unit of inertia; above gravity/length it goes over the top. */
  energy() { return 0.5 * this.spin ** 2 - (T.gravity / this.reach) * Math.cos(this.angle); }

  private placeOnBar() {
    this.s = this.bar!.s + this.reach * Math.sin(this.angle);
    this.y = this.bar!.y - this.reach * Math.cos(this.angle) - 1;
    this.vs = this.spin * this.reach * Math.cos(this.angle);
    this.vy = this.spin * this.reach * Math.sin(this.angle);
  }

  private releaseBar() {
    const forward = Math.sin(this.angle) > 0.2 && Math.cos(this.angle) > -0.2;
    this.lastBarAt = this.time;
    this.bar = null;
    this.vs *= 1.15;
    if (forward) this.vs = Math.max(this.vs, 6.5, this.cruise * 0.8);
    this.startJump('bar', forward ? Math.max(3, this.vy * 1.15 + 1.2) : this.vy * 1.15);
    if (Math.abs(this.turned) > 1.5 * Math.PI && forward) {
      this.flip = 0;
      this.flipFor = Math.min(1, this.predictLanding().time);
      this.emit({ type: 'flip', kind: 'back', time: this.flipFor, roll: false, big: true });
    }
  }

  private grab(wall: Box) {
    this.box = wall;
    this.y = wall.y1 - T.handReach;
    this.s = wall.s0 - T.halfDepth;
    this.vs = this.vy = 0;
    this.endStunts();
    this.enter('hang');
    this.emit({ type: 'grab' });
  }

  private letGo() {
    this.vs = this.vx = this.vy = 0;
    this.jumped = true;
    this.peakY = this.y;
    this.slipped = this.box;
    this.box = null;
    this.enter('air');
    this.emit({ type: 'slip' });
  }

  private land(top: number) {
    const drop = this.peakY - top;
    const roll = this.rolls(drop);
    const heavy = drop >= T.heavyDrop && !roll;
    const failed = this.mistimed;
    this.y = this.groundY = this.peakY = top;
    this.vy = 0;
    this.groundAt = this.time;
    this.slipped = null;
    this.endStunts();
    this.emit({ type: 'land', drop, heavy, roll });
    this.enter(roll ? 'roll' : 'run');
    if (failed) this.stumble();
    else if (heavy) this.vs *= 0.75;
  }

  /** From high up a body saves itself with a roll over the hands, unless the jump went wrong. */
  private rolls(drop: number) { return this.rollNext || (drop >= T.heavyDrop && !this.mistimed && !this.leaping); }
  /** Seconds until the feet touch something, or 0 on the ground. */
  landsIn(): number { return this.mode === 'air' ? Math.min(3, this.predictLanding().time) : 0; }
  /** Seconds until a landing that ends in a roll, or Infinity. */
  rollIn(): number {
    if (this.mode !== 'air' || this.vy > 0) return Infinity;
    const { time, drop } = this.predictLanding();
    return drop < T.deadlyDrop && this.rolls(drop) ? time : Infinity;
  }

  private endStunts() {
    this.flip = -1;
    this.diving = this.leaping = this.mistimed = this.rollNext = false;
  }

  private stumble() {
    if (this.time - this.stumbleAt < 0.4) return;
    this.stumbleAt = this.time;
    this.vs = Math.max(4, this.vs * T.stumbleKeeps);
    this.emit({ type: 'stumble' });
  }

  /** Whether the floor goes on flat and free for so many metres, so that somebody can be stopped here. */
  freeAhead(metres: number) {
    if (this.mode !== 'run' || Math.abs(this.incline) > 0.12 || this.beam()) return false;
    for (let d = 0; d <= metres; d += 0.5) if (Math.abs(this.support(this.x, this.s + d, this.y + 0.3) - this.y) > 0.12) return false;
    return !this.world.boxes.some((b) => b.s1 > this.s && b.s0 < this.s + metres + 0.4 && b.x0 < this.x + 0.5 && b.x1 > this.x - 0.5 && b.y0 < this.y + 1.8 && b.y1 > this.y + 0.15);
  }
  /** Whether somebody could stand close behind here: floor, and nothing in the way. */
  freeBehind(metres = 1.5) {
    for (let d = 0.4; d <= metres; d += 0.2) if (Math.abs(this.support(this.x, this.s - d, this.y + 0.3) - this.y) > 0.15) return false;
    return !this.world.boxes.some((b) => b.s0 < this.s - 0.35 && b.s1 > this.s - metres - 0.3 && b.x0 < this.x + 0.35 && b.x1 > this.x - 0.45 && b.y0 < this.y + 1.8 && b.y1 > this.y + 0.15);
  }
  /** The guard has got hold of the runner. */
  caught() { this.die('caught'); }
  /** The flight that ended against something hard. */
  get smashed() { return this.mode === 'dead' && this.flight?.phase === 'hit' ? this.flight : null; }

  private die(cause: Death) {
    this.cause = cause;
    if (cause === 'hit') { this.fromY = this.y; this.vs = this.freeBehind(1) ? -2.6 : 0; }
    this.enter('dead');
    this.emit({ type: 'dead', cause });
  }

  // ---- contact ----

  private steer(input: Input, grip: number) {
    let want = input.steer * T.steerSpeed;
    // Nobody steps beside a narrow beam by accident: the feet find its middle, and only a firm turn leaves it.
    const beam = this.beam();
    if (beam) { const off = (beam.x0 + beam.x1) / 2 - this.x; want = want * 0.3 + clamp(off * 7, -T.steerSpeed, T.steerSpeed) * (1 - 0.6 * Math.abs(input.steer)); }
    this.vx = toward(this.vx, want, grip * STEP);
  }

  /** The narrow beam under the feet or just ahead of them. */
  private beam(): Box | null {
    if (this.mode !== 'run' && this.mode !== 'air') return null;
    if (this.on?.thin && this.mode === 'run') return this.on;
    for (const b of this.world.boxes) if (b.thin && this.s > b.s0 - 5 && this.s < b.s1 && Math.abs(this.y - b.y1) < 1.6 && Math.abs(this.x - (b.x0 + b.x1) / 2) < 1.7) return b;
    return null;
  }

  private moveSideways() {
    // Railings along the sides keep the runner on the roofs.
    const x = clamp(this.x + this.vx * STEP, -T.edge, T.edge);
    for (const b of this.world.boxes) {
      if (this.s + T.halfDepth <= b.s0 || this.s - T.halfDepth >= b.s1) continue;
      if (this.y + this.stepOver >= topAt(b, this.s) || this.y + this.height <= b.y0) continue;
      if (x + T.halfWidth > b.x0 && x - T.halfWidth < b.x1) {
        // Only stop movement into the block, so nothing can ever get stuck in one.
        const into = this.x < (b.x0 + b.x1) / 2 ? this.vx > 0 : this.vx < 0;
        if (into) { this.vx = 0; return; }
      }
    }
    this.x = x;
  }

  private moveForward() {
    const front = this.s + T.halfDepth;
    const next = front + this.vs * STEP;
    let hit: Box | null = null;
    for (const b of this.world.boxes) {
      if (next <= b.s0 || front > b.s0 + 0.25) continue;
      if (this.y + this.stepOver >= topAt(b, next) || this.y + this.height <= b.y0) continue;
      const gap = Math.max(b.x0 - (this.x + T.halfWidth), this.x - T.halfWidth - b.x1);
      if (gap >= 0) {
        if (gap < 0.2 && !b.run && b.y1 - this.y > T.vaultHeight && front <= b.s0) this.emit({ type: 'near' });
        continue;
      }
      if (!hit || (b.climb && !hit.climb)) hit = b;
    }
    if (hit && this.block(hit)) return;
    this.s += this.vs * STEP;
  }

  /** Seconds until a pane of glass is hit; negative for a moment after. Infinity when there is none. */
  glassIn(): number {
    let best = Infinity;
    for (const p of this.world.panes ?? []) { const t = (p.s - this.s - 0.45) / Math.max(4, this.vs); if (t > -0.14 && t < best && this.x > p.x0 && this.x < p.x1) best = t; }
    return best;
  }

  /** What the hands will take hold of within `most` seconds, and when: people reach out long before they touch. */
  graspIn(most = 0.4): { kind: 'bar' | 'rope' | 'zip' | 'wall'; in: number; y: number; s: number; x: number } | null {
    if (this.mode !== 'air' || this.diving || this.mistimed) return null;
    // Out of a somersault the arms open just before the hands arrive.
    if (this.flip >= 0) most = Math.min(most, 0.24);
    const high = (t: number) => this.y + this.vy * t - (T.gravity * t * t) / 2 + T.handReach, speed = Math.max(4, this.vs);
    if (this.time - this.lastBarAt >= 0.3) for (const b of this.world.bars) {
      const t = (b.s - this.s - 0.35 - (b.rope ? 0.7 : T.barReach * 0.8)) / speed;
      if (t < -0.12 || t > most || this.x < b.x0 - 0.3 || this.x > b.x1 + 0.3) continue;
      const hand = high(Math.max(0, t));
      if (b.rope ? hand > b.y - b.rope - 0.3 && hand < b.y - b.rope + 2.8 : Math.abs(hand - b.y) < T.barReach + 0.45) return { kind: b.rope ? 'rope' : 'bar', in: Math.max(0, t), y: b.rope ? hand : b.y, s: b.s, x: b.rope ? (b.x0 + b.x1) / 2 : this.x };
    }
    for (const z of this.world.zips ?? []) if (z !== this.lastZip && Math.abs(this.x - z.x) < 1.8) for (let t = 0; t <= most; t += 0.05) {
      const s = this.s + 0.45 + this.vs * t;
      if (s > z.s0 && s < z.s1 - 4 && Math.abs(cableAt(z, s) - high(t)) < T.zipReach) return { kind: 'zip', in: t, y: cableAt(z, s) - 0.27, s, x: z.x };
    }
    for (const b of this.world.boxes) {
      const t = (b.s0 - this.s - T.halfDepth) / speed;
      if (t < 0 || t > most || !b.climb || this.x < b.x0 || this.x > b.x1) continue;
      const hand = high(t) - T.handReach;
      if (b.y1 - hand > T.vaultHeight && b.y0 < hand + 0.5) return { kind: 'wall', in: t, y: Math.min(b.y1, hand + 1.88), s: b.s0, x: this.x };
    }
    return null;
  }

  /** The low block the hands will be put on within `time` seconds, if any. */
  vaultAhead(time = 0.24): Box | null {
    if (this.mode === 'vault') return this.box;
    if ((this.mode !== 'run' && this.mode !== 'air') || this.flip >= 0) return null;
    const front = this.s + T.halfDepth;
    for (const b of this.world.boxes) {
      if (b.s0 < front - 0.05 || b.s0 > front + this.vs * time) continue;
      const rise = b.y1 - this.y;
      if (rise <= this.stepOver || rise > T.vaultHeight || b.y0 >= this.y + 0.5) continue;
      if (this.x + T.halfWidth > b.x0 && this.x - T.halfWidth < b.x1) return b;
    }
    return null;
  }

  /** Decides what running into a block means. Returns true when forward movement stops here. */
  private block(b: Box): boolean {
    const rise = b.y1 - this.y;
    const flying = this.mode === 'air' || this.mode === 'wall';
    if (rise <= T.vaultHeight && b.y0 < this.y + 0.5) {
      if (!flying) this.stumble();
      else this.emit({ type: 'vault' });
      this.box = b;
      this.fromY = this.y;
      this.endStunts();
      this.enter('vault');
      return true;
    }
    const solid = b.look !== 'beam' && b.y0 <= this.y + 0.5;
    if ((b.climb || solid) && b !== this.slipped && flying && this.vy > -14) {
      if (rise <= T.handReach + 0.1) { this.grab(b); return true; }
      if (this.vy > -4) {
        this.box = b;
        this.s = b.s0 - T.halfDepth;
        this.climbFrom = this.y;
        this.endStunts();
        this.enter('climb');
        this.emit({ type: 'climb' });
        return true;
      }
    }
    const over = Math.min(this.x + T.halfWidth - b.x0, b.x1 - (this.x - T.halfWidth));
    if (over < T.clipWidth) {
      this.x += this.x < (b.x0 + b.x1) / 2 ? -over - 0.01 : over + 0.01;
      this.vx = 0;
      this.stumble();
      return false;
    }
    if (b.y0 - this.y >= 1.45 && this.grounded) {
      // Only the head touches: duck and stumble.
      this.enter('slide');
      this.stumble();
      return false;
    }
    if (flying && (this.vy <= -4 || b === this.slipped)) {
      // Missed or lost the roof: fall down the side of the building.
      this.vs = 0;
      this.jumped = true;
      return true;
    }
    this.box = b;
    this.die('hit');
    return true;
  }

  private moveUp() {
    const before = this.y;
    // Half a step of gravity back makes the arc exact, whatever the step.
    this.y += (this.vy + (T.gravity * STEP) / 2) * STEP;
    this.peakY = Math.max(this.peakY, this.y);
    if (this.vy > 0) {
      for (const b of this.world.boxes) {
        if (!this.covers(b, this.x, this.s, T.halfWidth, T.halfDepth)) continue;
        if (before + this.height <= b.y0 + 0.05 && this.y + this.height > b.y0) {
          this.y = b.y0 - this.height;
          this.vy = 0;
          return;
        }
      }
      return;
    }
    const top = this.support(this.x, this.s, before + 0.05);
    if (top >= this.y) this.land(top);
  }

  private covers(b: Box, x: number, s: number, hx: number, hs: number) {
    return x + hx > b.x0 && x - hx < b.x1 && s + hs > b.s0 && s - hs < b.s1;
  }

  /** Highest floor under the feet that is not above `limit`. */
  private support(x: number, s: number, limit: number) {
    let top = -Infinity;
    for (const b of this.world.boxes) {
      const y = topAt(b, s);
      // A slope may rise a little within one step.
      if (y <= limit + (b.ramp ? 0.25 : 0) && y > top && this.covers(b, x, s, T.footReach, T.footReach)) top = y;
    }
    return top;
  }

  private slopeAt(x: number, s: number, top: number) {
    for (const b of this.world.boxes) if (b.ramp && s > b.s0 && s < b.s1 && Math.abs(topAt(b, s) - top) < 0.01 && this.covers(b, x, s, 0, 0)) return b.ramp / (b.s1 - b.s0);
    return 0;
  }

  private fits(x: number, y: number, s: number, height: number) {
    return !this.world.boxes.some((b) =>
      this.covers(b, x, s, T.halfWidth - 0.02, T.halfDepth) && y + T.stepUp < topAt(b, s) && y + height > b.y0);
  }

  private room(height: number) { return this.fits(this.x, this.y, this.s, height); }

  // ---- small helpers ----

  private wants(pressedAt: number, within: number) { return this.time - pressedAt <= within + 1e-6; }

  private enter(mode: Mode) { this.mode = mode; this.modeTime = 0; this.slideFor = T.slideTime; }

  private emit(e: SimEvent) { this.events.push(e); }
}
