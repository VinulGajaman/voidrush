import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three/webgpu';
import { cableAt, type Runner } from '../sim/runner';
import { T } from '../sim/tuning';
import type { FlipKind, Mode, SimEvent } from '../sim/types';
import { settings } from './settings';
import type { Seat } from '../car/seat';
import type { Saddle } from '../bike/saddle';

const { sin, cos, exp, PI, abs, min, max } = Math;
const ease = (from: number, to: number, rate: number, dt: number) => to + (from - to) * exp(-rate * dt);
const smooth = (k: number) => k * k * (3 - 2 * k);
/** Eyes stay on their goal while the body turns away under them, up to `most`, and then let go over `over`. */
const hold = (turned: number, most: number, over: number) => (turned < most ? turned : most * max(0, 1 - (turned - most) / over));
/** On a bar the eyes stay on the way ahead while the body swings below them. Only when it goes over the top do they go round with it. `angle` may be many turns. */
export function gaze(angle: number) {
  const a = angle - 2 * PI * Math.round(angle / (2 * PI)), far = min(1, max(0, (abs(a) - 1.15) / (PI - 1.15)));
  return 0.1 - 0.86 * a * (1 - smooth(far));
}
/** Cheap smooth noise, -1 to 1. */
export const drift = (t: number, k: number) => sin(t * 1.7 + k * 13) * 0.5 + sin(t * 3.1 + k * 7) * 0.3 + sin(t * 5.3 + k * 3) * 0.2;
/** `wide`: how many degrees are seen from the left rim of a 16:9 picture to the right one. */
export const widen = (camera: PerspectiveCamera, wide: number) => { camera.fov = (2 * Math.atan(Math.tan((wide * PI) / 360) * (9 / 16)) * 180) / PI; };

/** Middle of the body above the feet, and the distance from there to the eyes. */
const SHAPE: Partial<Record<Mode, [number, number]>> = { slide: [0.35, 0.33], roll: [0.5, 0.31], vault: [0.52, 0.46], hang: [0.85, 0.69], zip: [0.95, 0.5] };
const STAND: [number, number] = [0.95, 0.67];
const DIVE: [number, number] = [0.3, 0.12];

/** How far the eyes are below and behind a bar when the arms are nearly straight, and how far the handle of a cable is ahead of the runner's place. */
export const HANG = { up: 0.41, behind: 0.36 }, TRAIL = { up: 0.325, behind: 0.45 }, HANDLE = 0.45;

/** The runner's place between two simulation steps. */
export interface View { x: number; y: number; s: number; angle: number }

/** The head: where the eyes are and where they look. It moves only because the body does. */
export class Head {
  /** Eyes and body turn in drawing space (z = -s). */
  readonly eye = new Vector3();
  readonly body = new Quaternion();
  readonly look = new Quaternion();
  /** 0 to 1, how fast it feels; also used for wind. */
  rush = 0;

  /** Looking back over the shoulder: whether it is wanted, how far the head has come (0 to 1), and over which side: 1 left, -1 right. */
  wantsBack = false; over = 0; overSide: -1 | 1 = 1;
  /** Which way the one who follows is: metres to the right and behind. */
  readonly chaser = { x: 0, up: 0, behind: 8 };
  private overSpeed = 0; private overYaw = 2.7; private overTilt = -0.06; private calmTurn = 0;
  private raw = new Vector3();
  private lag = new Vector3();
  private lastMode: Mode | 'dive' | null = null;
  private roll = 0;
  private lean = 0;
  private tilt = 0;
  private yaw = 0;
  private pitch = 0;
  private idle = 0;
  private dip = 0;
  private dipSpeed = 0;
  private trauma = 0;
  private sway = 0; private teeter = 0;
  private spin = 0;
  private spinTo = 0;
  private spinFrom = 0; private spinAt = 0; private spinTime = 1; private rollFrom = NaN;
  /** Sideways flips turn around the direction of travel. */
  private sideways = false;
  private fov = 95;
  /** The place in the car, once there is one. */
  seat: Seat | null = null; saddle: Saddle | null = null; private rode = false;
  /** Slope of the floor under the feet, smoothly. */
  slope = 0;
  private clock = 0;
  private back = 0;
  private spinQ = new Quaternion(); private axis = new Vector3();
  /** The shoulder a roll goes over, and the hand of a vault: -1 left, 1 right, 0 both. People change sides. */
  rollSide: -1 | 1 = 1; vaultHand: -1 | 0 | 1 = -1;
  private vaults = 0; private atVault = false;
  flipKind: FlipKind = 'front';
  private euler = new Euler(0, 0, 0, 'YXZ');
  private q = new Quaternion();
  private v = new Vector3();

  reset() {
    this.over = this.overSpeed = this.calmTurn = 0; this.wantsBack = false; this.lastMode = null;
    this.lag.set(0, 0, 0);
    this.sway = this.roll = this.lean = this.tilt = this.yaw = this.pitch = this.dip = this.dipSpeed = this.trauma = this.back = this.slope = 0;
    this.spin = this.spinTo = 0; this.rollFrom = NaN; this.spinning = this.finished = this.spunBefore = this.sideways = false; this.slack.identity();
  }

  event(e: SimEvent) {
    switch (e.type) {
      // Every step lands a little: down on the spring, and toward the foot.
      case 'step': this.dipSpeed -= 0.46 * settings.bob; this.sway += (e.foot ? 1 : -1) * 0.0045 * settings.bob; break;
      case 'jump': this.dipSpeed += e.kind === 'leap' ? 1.2 : 0.7; break;
      case 'flip':
        // Most of the turn happens in the air, the rest in the landing roll.
        this.flipKind = e.kind;
        this.sideways = e.kind === 'left' || e.kind === 'right';
        this.turnTo(0, (e.kind === 'back' || e.kind === 'left' ? 1 : -1) * 2 * PI, max(0.25, e.time) * 0.94);
        break;
      case 'land': {
        this.dipSpeed -= min(5.6, 0.8 + e.drop * 0.68);
        this.trauma = min(1, this.trauma + (e.heavy ? 0.85 : e.drop * 0.04));
        if (e.roll) {
          this.rollSide = this.rollSide > 0 ? -1 : 1;
          // What a flip has left to turn, or a little too much, goes on into the roll.
          let from = this.spinning && !this.sideways ? Math.atan2(sin(this.spin), cos(this.spin)) : 0;
          if (from > 1.3) from -= 2 * PI;
          this.rollFrom = this.spin = from;
          this.spinning = true;
          this.sideways = false;
          this.spinTo = -2 * PI;
        } else this.finishSpin();
        break;
      }
      case 'stumble': this.trauma = min(1, this.trauma + 0.7); this.dipSpeed -= 2.2; break;
      case 'grab': this.finishSpin(); this.trauma = min(1, this.trauma + 0.35); this.dipSpeed -= 1.4; break;
      case 'climb': case 'wall': case 'vault': this.finishSpin(); this.trauma = min(1, this.trauma + 0.18); break;
      case 'glass': this.trauma = min(1, this.trauma + 0.62); this.dipSpeed -= 1; break;
      case 'swing': case 'rope': case 'zip': case 'heli': this.endSpin(); this.dipSpeed -= 1.2; break;
      case 'wing': {
        const [shock, drop] = ({ off: [0.15, 1], spread: [0.4, -2.2], near: [0.32 * e.k + 0.1, 0], lift: [0.2, 1.4], flare: [0.12, 0], chute: [0.55, -1.6], hit: [1, -2], down: [0.1, 0], glass: [0, 0] } as const)[e.what];
        this.trauma = min(1, this.trauma + shock); this.dipSpeed += drop; break;
      }
      case 'dead': if (e.cause === 'hit') { this.finishSpin(); this.dipSpeed -= 1.6; } this.trauma = e.cause === 'hit' ? 1 : e.cause === 'caught' ? 0.75 : 0.4; if (e.cause === 'caught') { this.dipSpeed -= 1.9; this.sway -= 0.07 * settings.shake; } break;
    }
  }

  /** Goes on in full run, as the film ends. */
  startRun(v: number) { this.rush = min(1, max(0, (v - 5) / 7.5)); this.fov = 95 + 17 * this.rush; this.roll = settings.bob; }

  /** The opening begins with the look back. The first turn is slower than those in the middle of a run. */
  startBack() { this.wantsBack = true; this.fov = 55; this.over = 1; this.overSpeed = 0; this.overSide = 1; this.overYaw = 2.95; this.calmTurn = 1; }

  /**
   * A person who runs looks back in stages: eyes first, then the neck, then the shoulders come along. All together that is about 160
   * degrees. The turn speeds up and slows down like a head on muscles, dips a little on the way and goes a touch too far.
   */
  private turnBack(r: Runner, dt: number) {
    const free = !this.spinning && r.flip < 0 && r.mode !== 'roll' && r.mode !== 'swing' && r.mode !== 'climb' && r.mode !== 'hang' && r.mode !== 'mantle' && (r.mode !== 'dead' || r.cause === 'caught') && !r.diving, to = this.wantsBack && free ? 1 : 0;
    if (to && this.over < 0.02) this.overSide = r.mode === 'wall' ? (r.side > 0 ? 1 : -1) : this.chaser.x <= 0.1 ? 1 : -1;
    const w = this.calmTurn ? 6.2 : to ? 11.5 : 12.5, z = to ? 0.8 : 0.92;
    for (let left = dt; left > 0; left -= 0.008) { const h = min(left, 0.008); this.overSpeed += (w * w * (to - this.over) - 2 * z * w * this.overSpeed) * h; this.over += this.overSpeed * h; }
    if (!to && this.over < 0.003 && abs(this.overSpeed) < 0.02) this.over = this.overSpeed = this.calmTurn = 0;
    // The eyes stay on the one who follows, as far as neck and back allow.
    const aside = Math.atan2(-this.chaser.x * this.overSide, max(r.cause === 'caught' ? 0.6 : 1.5, this.chaser.behind));
    this.overYaw = ease(this.overYaw, min(2.98, PI - aside), 5, dt);
    this.overTilt = ease(this.overTilt, max(-0.35, min(0.35, Math.atan2(this.chaser.up - 0.45, max(r.cause === 'caught' ? 0.7 : 2, this.chaser.behind)))), 5, dt);
    return this.over;
  }

  /** Something heavy lands nearby. */
  jolt(k: number) { this.trauma = min(1, this.trauma + k); this.dipSpeed -= k * 1.5; }

  /** Contact in mid-flip: come round to level quickly. */
  private finishSpin() {
    if (this.spinning) {
      // Hardly begun: back again. Else on over, but no faster than a body can.
      const share = abs(this.spin) / (2 * PI), done = share > 0.34;
      this.turnTo(this.spin, done ? Math.sign(this.spin) * 2 * PI : 0, 0.17 + 0.48 * (done ? 1 - share : share));
    }
    this.rollFrom = NaN;
  }
  private turnTo(from: number, to: number, time: number) { this.spin = this.spinFrom = from; this.spinTo = to; this.spinTime = time; this.spinAt = 0; this.spinning = true; }
  private endSpin() { this.spin = this.spinTo = 0; this.spinning = false; this.finished = true; this.rollFrom = NaN; }
  private pulled = 0; private stun = 0; private daze = 0;
  private spinning = false;
  /** The turn is complete although the roll or flip still goes on for a moment. */
  private finished = false;
  private slack = new Quaternion(); private bodyBefore = new Quaternion(); private spunBefore = false;
  /** 0 to 1: how far a flip or roll has come. */
  get turned() {
    if (!this.spinning) return this.finished ? 1 : 0;
    return this.rollFrom === this.rollFrom ? max(0, -this.spin / (2 * PI)) : min(1, abs(this.spin) / (2 * PI));
  }

  /** `dt` is game time, so everything the body does slows down with it. `mouse` is in pixels since last time. */
  update(camera: PerspectiveCamera, r: Runner, view: View, originS: number, dt: number, realDt: number, mouseX: number, mouseY: number) {
    this.clock += dt;
    if (this.seat?.update(camera, r, this.eye, this.body, this.look, dt, realDt, mouseX, mouseY)) { this.rush = this.seat.rush; this.rode = true; this.over = this.overSpeed = 0; return; }
    if (this.saddle?.update(camera, r, this.eye, this.body, this.look, dt, realDt, mouseX, mouseY)) { this.rush = this.saddle.rush; this.rode = true; this.over = this.overSpeed = 0; return; }
    // Out of the car: nothing of the run before it is left.
    if (this.rode) { this.rode = false; const { trauma } = this; this.reset(); this.trauma = trauma; this.fov = 95; this.spinQ.identity(); this.bodyBefore.copy(this.body); this.tilt = -0.035; }
    // Held by the guard, the body stands and walks as it does in running.
    const caught = r.cause === 'caught', mode = caught || r.mode === 'car' || r.mode === 'bike' ? 'run' : r.mode;

    // Flips and rolls.
    if (this.rollFrom === this.rollFrom && mode !== 'roll') this.finishSpin();
    if (mode === 'roll' && this.rollFrom === this.rollFrom) {
      // The arms take the first shock, then the body goes over quickly, and the legs slow it down again.
      const u = r.modeTime / T.rollTime, k = min(1, max(0, (u - 0.07) / 0.87));
      this.spin = this.rollFrom + (this.spinTo - this.rollFrom) * (0.25 * k + 0.75 * smooth(k));
      if (k >= 1) this.endSpin();
    } else if (this.spinning) {
      this.spinAt += dt;
      const k = min(1, this.spinAt / this.spinTime);
      // Drawing up the knees makes a body turn faster in the middle of a flip.
      this.spin = this.spinFrom + (this.spinTo - this.spinFrom) * (0.45 * k + 0.55 * smooth(k));
      if (k >= 1) this.endSpin();
    }
    if (mode !== 'roll' && r.flip < 0 && !this.spinning) this.finished = false;
    const calm = settings.calmFlips;
    const progress = this.turned;
    const flip = calm ? (this.spinning ? Math.sign(this.spinTo) * 0.35 * sin(progress * PI) : 0) : this.spin;
    let turn = this.sideways ? 0 : flip;
    const over = this.sideways ? flip : 0;
    const swinging = mode === 'swing' && r.bar;
    if (swinging) turn = calm ? 0.45 * sin(view.angle) : view.angle;

    // A roll goes slantwise over one shoulder and across the back to the other hip, never straight over the neck.
    const slant = calm ? 0 : mode === 'roll' ? 0.6 * this.rollSide : this.flipKind === 'back' ? -0.07 : 0.09;
    if (over) this.axis.set(0.1, 0, 1).normalize(); else this.axis.set(cos(slant), 0, sin(slant));
    this.spinQ.setFromAxisAngle(this.axis, over || turn);

    // Every third vault uses both hands, the others the left or the right one.
    const ahead = r.vaultAhead();
    if (ahead && !this.atVault && mode !== 'vault') this.vaultHand = ([-1, 0, 1] as const)[this.vaults++ % 3];
    this.atVault = !!ahead || mode === 'vault';

    // Where the eyes are.
    if (swinging) {
      // So far below and behind the hands that the arms are nearly straight, as they are on everybody who hangs.
      const rope = !!r.bar!.rope, up = rope ? r.reach - 0.53 : HANG.up, behind = rope ? 0.455 : HANG.behind, c = cos(view.angle), n = sin(view.angle);
      this.raw.set(view.x, r.bar!.y - up * c - behind * n, -(r.bar!.s + up * n - behind * c - originS));
    } else {
      const [middle, reach] = r.diving ? DIVE : SHAPE[mode] ?? STAND;
      this.raw.set(0, reach, 0).applyQuaternion(this.spinQ);
      // Lying on hands or back, the head is close to the floor.
      if (mode === 'roll') this.raw.y -= 0.15 * sin(this.spin) ** 2;
      this.raw.x += view.x; this.raw.y += view.y + middle; this.raw.z -= view.s - originS;
      if (mode === 'zip' && r.zip) {
        // The hands are where the handle is, and the body hangs from them. The wind presses it back.
        const s = view.s + HANDLE;
        this.raw.y = cableAt(r.zip, s) - 0.27 - TRAIL.up; this.raw.z = -(s - originS) + TRAIL.behind;
      }
      // Close to the wall, or the arms could not reach its edge.
      if (mode === 'climb' || mode === 'hang') this.raw.z += 0.09;
      if (mode === 'wall') this.raw.x -= r.side * 0.16;
    }
    // Off the edge the body tips from standing to lying in the air: the eyes come down to it.
    const wing = mode === 'fly' ? r.flight : null; if (wing) this.raw.set(view.x, view.y + 0.3 + 1.32 * (1 - smooth(min(1, wing.time / 0.8))), -(view.s - originS));
    // When the body changes shape at once, the eyes glide there.
    const shape = r.diving ? 'dive' : mode, changed = this.lastMode !== null && shape !== this.lastMode;
    if (changed) {
      this.v.copy(this.eye).sub(this.raw);
      this.v.z -= r.vs * dt;
      if (this.v.length() < 2.5) this.lag.copy(this.v);
    }
    this.lastMode = shape;
    this.lag.multiplyScalar(exp(-13 * dt));

    // Steps.
    const running = mode === 'run' || mode === 'wall';
    const bob = settings.bob * (running ? 1 : 0) * min(1, r.vs / 8);
    this.roll = ease(this.roll, bob, 10, dt);
    const beat = r.stride * PI;
    const stepY = -abs(cos(beat)) * 0.058 * this.roll, stepX = sin(beat) * 0.034 * this.roll;

    // Landings push down on a spring.
    this.dipSpeed += (-this.dip * 190 - this.dipSpeed * 19) * dt;
    this.dip += this.dipSpeed * dt;
    this.dip = max(-0.5, min(0.12, this.dip));

    this.eye.copy(this.raw).add(this.lag);
    this.eye.x += stepX;
    this.eye.y += stepY + this.dip * (r.grounded ? 1 : 0.4);

    this.slope = ease(this.slope, r.grounded ? Math.atan(r.incline) : 0, 8, dt);
    // The body leans; the head looks.
    this.lean = ease(this.lean, (wing ? -wing.bank : mode === 'wall' ? r.side * 0.25 : mode === 'slide' ? 0.13 : mode === 'vault' ? -this.vaultHand * 0.2 : -r.vx * 0.024) * settings.roll, 9, dt);
    // Lying back in a slide, folding forward over a vault: the trunk moves, the eyes stay ahead.
    this.back = ease(this.back, wing ? -0.2 : mode === 'slide' ? 0.34 + 0.75 * this.slope : mode === 'zip' ? -0.16 : mode === 'vault' ? -0.22 : r.leaping ? 0.1 : caught ? 0.26 * exp(-3.2 * r.modeTime) : 0, 9, dt);
    this.body.setFromEuler(this.euler.set(this.back, 0, this.lean)).multiply(this.spinQ);
    // Grabbing or leaving a bar and landing in mid-turn change what the body turns around: glide over, never cut.
    if (changed || (this.spunBefore && !this.spinning)) this.slack.copy(this.bodyBefore).multiply(this.q.copy(this.body).invert());
    this.spunBefore = this.spinning;
    this.slack.slerp(this.q.identity(), 1 - exp(-11 * dt));
    this.body.premultiply(this.slack);
    this.bodyBefore.copy(this.body);

    this.idle += realDt;
    if (mouseX || mouseY) this.idle = 0;
    const limit = (40 * PI) / 180, home = this.idle > 0.7 ? 2.5 : 0;
    this.yaw = max(-limit, min(limit, ease(this.yaw - mouseX * 0.0018 * settings.look, 0, home, realDt)));
    this.pitch = max(-limit, min(limit, ease(this.pitch - mouseY * 0.0018 * settings.look, 0, home, realDt)));

    let nod = -0.035;
    const ground = r.rollIn();
    if (mode === 'climb' || mode === 'hang') nod = 0.55;
    // On a bar: look up at the hands behind it, and ahead to the landing in front of it.
    // First down into the depth, then along the way: whoever flies looks where he will be in a second.
    else if (wing) nod = -max(wing.sink * 0.86 + 0.03, 0.62 * exp(-(((wing.time - 0.42) / 0.3) ** 2)));
    else if (mode === 'zip') nod = r.zip?.heli ? 0.34 * (1 - smooth(min(1, max(0, r.modeTime - 1) / 1.1))) + 0.04 : 0.1;
    else if (mode === 'swing' && r.bar?.rope) nod = -0.93 * view.angle + 0.2;
    else if (mode === 'swing') nod = calm ? 0.12 - 0.45 * sin(view.angle) : gaze(view.angle);
    else if (mode === 'slide') nod = -0.15;
    else if (mode === 'mantle') nod = 0.55 - 1.1 * smooth(min(1, r.modeTime / T.mantleTime));
    else if (mode === 'vault' || ahead) nod = -0.5;
    // The eyes look for the place where the hands will go.
    else if (ground < 0.42 && !this.spinning) nod = r.diving ? -0.3 : -0.75;
    else if (r.diving) nod = -0.14;
    // On a narrow beam the eyes stay on the place where the feet go.
    else if (r.balancing) nod = -0.3 + 0.02 * sin(this.clock * 1.7);
    else if (mode === 'air') nod = r.glassIn() < 0.4 ? -0.1 : r.leaping ? -0.3 * smooth(min(1, r.modeTime / 0.45)) : max(-0.3, min(0.05, r.vy * 0.018));
    else if (mode === 'dead' && r.cause === 'fall') nod = -0.9;
    // Thrown off the wall the body turns over: the sky for a moment, then the street.
    else if (r.smashed) nod = 0.5 * exp(-(((r.modeTime - 0.22) / 0.16) ** 2)) - 1.0 * smooth(min(1, max(0, (r.modeTime - 0.35) / 0.5)));
    if (r.grounded && mode !== 'roll') nod += this.slope * (mode === 'slide' ? 0.75 : 0.45);
    const spinning = this.spinning && !this.sideways && !calm;
    if (spinning) {
      // The chin goes to the chest, and the eyes find the horizon again before the body does.
      const p = this.turned, done = 2 * PI * p, left = 2 * PI - done;
      if (this.spinTo > 0 || (this.spinTo === 0 && this.spin > 0)) nod = hold(left, 0.75, 1.4) - hold(done, 0.3, 0.7);
      else nod = (mode === 'roll' ? -0.75 * max(0, 1 - p / 0.35) : hold(done, 0.45, 0.8)) - 0.3 * sin(p * PI) - hold(left, 0.95, 1.7);
    }
    const tiltTo = ease(this.tilt, nod - (spinning ? 0 : this.back * 0.85), r.smashed ? 11 : mode === 'dead' ? 3 : spinning ? 24 : mode === 'swing' ? 16 : 9, dt);
    // No neck turns faster than this.
    this.tilt += max(-10 * dt, min(10 * dt, tiltTo - this.tilt));

    // Against something hard: the chin snaps forward, the head is thrown back, then it hangs, and the world sways.
    const hurt = mode === 'dead' && r.cause === 'hit', h = r.modeTime, bump = (at: number, wide: number) => exp(-(((h - at) / wide) ** 2));
    this.stun = ease(this.stun, hurt ? -0.2 * bump(0.05, 0.05) + 0.2 * bump(0.24, 0.12) - 0.36 * smooth(min(1, max(0, (h - 0.38) / 0.45))) : 0, hurt ? 26 : 7, dt);
    this.daze = ease(this.daze, r.smashed ? (r.vx > 0 ? -1 : 1) * 1.5 * h * min(1, h * 5) : hurt ? 0.07 * sin(h * 5.2) * min(1, h * 4) : 0, hurt ? 16 : 5, dt);
    // Face to face he pulls the runner up to him, and there is nothing left to see but his visor.
    const pulled = caught ? smooth(min(1, max(0, (h - 1.02) / 0.22))) : 0; if (pulled > 0 && this.pulled <= 0) { this.trauma = max(this.trauma, 0.55); this.dipSpeed -= 1.5; this.sway += 0.06 * settings.shake; } this.pulled = pulled;
    const behind = this.turnBack(r, dt), midway = sin(PI * min(1, max(0, behind)));
    this.trauma = max(0, this.trauma - 1.7 * dt);
    this.sway = ease(this.sway, 0, 7, dt);
    this.teeter = ease(this.teeter, r.balancing ? 0.075 * settings.roll : 0, 4, dt);
    this.rush = ease(this.rush, max(0, min(1, (r.vs - 5) / 7.5)) * (mode === 'dead' ? 0 : 1), 3, dt);
    const shake = settings.shake * (this.trauma ** 2 * 0.075 + this.rush * 0.0035 + (mode === 'slide' ? 0.0055 : 0) + (r.belt ? 0.0045 : 0) + (wing ? 0.0062 * min(1.6, (wing.speed / 40) ** 2) + 0.004 * max(0, wing.load - 1.2) : 0)), t = this.clock * 11;
    this.euler.set(
      max(-1.2, this.pitch + (this.tilt + this.stun) * (1 - behind) + (this.overTilt + this.back) * behind - 0.13 * midway) + this.dip * 0.3 + shake * drift(t, 1) - (0.0015 + 0.0035 * this.rush) * this.roll * cos(beat * 2 + 0.6),
      this.yaw + this.overSide * this.overYaw * behind + shake * drift(t, 2) + (0.0015 + 0.005 * this.rush) * this.roll * sin(beat + 0.4) - stepX / 15,
      this.lean * 1.5 * behind + this.overSide * (0.13 * midway + 0.045 * behind) + (behind > 0 ? 0.012 * behind * drift(this.clock * 2.3, 9) : 0) + shake * 1.3 * drift(t, 3) + this.teeter * drift(this.clock * 1.6, 5) + this.sway + this.daze * settings.roll + (0.004 + 0.011 * this.rush) * this.roll * sin(beat + 0.25) * settings.roll,
    );
    this.look.copy(this.body).multiply(this.q.setFromEuler(this.euler));

    // Wider at speed. 95 degrees is measured across a 16:9 picture.
    this.fov = ease(this.fov, (95 + 17 * this.rush + (r.leaping ? 4 : 0) + (wing ? 7 * min(1, max(0, (wing.speed - 28) / 22)) : 0)) * (1 - behind) + ((this.calmTurn ? 55 : 60) - 9 * pulled - (caught ? 5 * min(1, max(0, h - 1.2)) : 0)) * behind, behind > 0 ? 9 : 4, dt);
    // A head turns on the neck, which is behind and below the eyes: looking down carries them forward, out over the chest.
    const down = max(0, min(1, -this.euler.x / 1.1)), aside = sin(this.euler.y);
    camera.position.set(0.05 * aside * (1 - behind), -0.012 * down, -0.135 * smooth(down) - 0.03 * abs(aside));
    // Looking back, the eyes swing round the neck and the shoulders turn with them: the head comes out over the shoulder.
    if (behind) camera.position.add(this.v.set(-this.overSide * (0.1 * sin(this.euler.y * this.overSide) + 0.09 * behind), 0.015 * behind, (r.cause === 'caught' ? -0.09 : 0.095) * (1 - cos(this.euler.y)) * behind));
    camera.position.applyQuaternion(this.body).add(this.eye); camera.position.z += 0.11 * pulled * behind; camera.position.y += 0.03 * pulled * behind;
    camera.quaternion.copy(this.look);
    widen(camera, this.fov);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
}
