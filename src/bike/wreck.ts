import { Quaternion, Vector3 } from 'three/webgpu';
import { Rigid, stop } from '../car/rigid';
import type { Track } from './track';

const { exp, min, max, abs, PI, round } = Math;
/** What of the bike can touch the ground, seen from its origin between the axles: both wheels all round, bars, pegs, seat, tail and lamp tower. */
const TOUCH = [[0, 0, -0.72], [0, 0.2, -1.03], [0, 0.56, -1.0], [0, 0.71, -0.72], [0, 0, 0.72], [0, 0.2, 1.02], [0, 0.52, 1.0], [0, 0.67, 0.72], [-0.41, 1.21, -0.18], [0.41, 1.21, -0.18], [-0.25, 0.36, 0.02], [0.25, 0.36, 0.02], [-0.15, 0.92, 0.35], [0.15, 0.92, 0.35], [0, 0.95, 0.92], [0, 1.34, -0.34]].map(([x, y, z]) => new Vector3(x, y, z));
/** The middle of its weight. */
export const HEART = new Vector3(0, 0.56, 0.02);
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), r = new Vector3(), n = new Vector3(), q = new Quaternion(), p = new Vector3();
/** Earth holds about seven tenths of what presses on it; a body that slides a little more, because it digs in. */
const RUB = 0.62, G = 9.81;

/** The bike after it has thrown its rider: 130 kilograms that tumble, dig in and slide until they lie still. */
export class Wreck {
  readonly bike = new Rigid(130, new Vector3(0.22, 0.45, 0.88)); quiet = 0; private hitAt = -9; private clock = 0;
  onHit: (hard: number, at: Vector3) => void = () => {};
  /** `hard` 1: the front wheel has met a stone. Less: it has slid away sideways. */
  constructor(private track: Track, x: number, y: number, s: number, yaw: number, pitch: number, lean: number, vx: number, vy: number, v: number, hard: number, side: number) {
    const b = this.bike; b.q.setFromAxisAngle(Y, -yaw).multiply(q.setFromAxisAngle(X, pitch)).multiply(q.setFromAxisAngle(Z, -lean)); b.p.copy(HEART).applyQuaternion(b.q).add(p.set(x, y, -s));
    if (hard > 0.85) { b.v.set(vx * 0.4 + side * 1.4, vy + 1.6 + 0.09 * v, -v * 0.5); b.w.set(-(2.6 + 0.27 * v), -side * 1.5, -side * 2.1); } else { b.v.set(vx * 0.6 + side * 1.2, max(vy, 0) + 0.8, -v * 0.72); b.w.set(-0.6, -side * 2.6, -side * (4.2 + 0.06 * v)); }
    b.w.applyAxisAngle(Y, -yaw); b.remember();
  }
  step(dt: number) {
    const { bike: b, track } = this; this.clock += dt; b.remember(); b.v.y -= G * dt; let touches = 0, hard = 0;
    for (const at of TOUCH) {
      b.out(r, p.copy(at).sub(HEART)); const s = -(b.p.z + r.z), x = b.p.x + r.x, u = x - track.mid(s), floor = track.ground(max(-6, min(6, u)), s), deep = floor - (b.p.y + r.y); if (deep < 0) continue; touches++;
      const e = 0.3; n.set(-(track.ground(u + e, s) - track.ground(u - e, s)) / (2 * e), 1, (track.ground(u, s + e) - track.ground(u, s - e)) / (2 * e)); if (abs(n.x) > 1.5 || abs(n.z) > 1.5) n.set(0, 1, 0); n.normalize();
      hard = max(hard, stop(b, r, n, 0.24, RUB)); if (deep > 0.01) b.p.y += min(0.03, (deep - 0.01) * 0.35);
    }
    b.v.multiplyScalar(exp(-0.05 * dt)); b.w.multiplyScalar(exp(-(touches ? 1.1 : 0.12) * dt)); const l = b.w.length(); if (l > 13) b.w.multiplyScalar(13 / l);
    if (touches && b.v.length() < 0.5 && l < 0.9) { this.quiet += dt; const k = exp(-6 * dt); b.v.x *= k; b.v.z *= k; b.w.multiplyScalar(k); } else this.quiet = 0;
    b.move(dt); if (hard > 1.6 && this.clock - this.hitAt > 0.16) { this.hitAt = this.clock; b.out(r, p.set(0, -0.4, 0)); this.onHit(min(1.2, hard / 6), p.copy(b.p).setY(track.ground(max(-6, min(6, b.p.x - track.mid(-b.p.z))), -b.p.z))); }
  }
}

/** Whoever is thrown off: flies in an arc, comes down on hands and shoulder, rolls over and over while the earth slows them, and lies there. */
export class Thrown {
  x = 0; y = 0; s = 0; vx = 0; vy = 0; vs = 0;
  /** Turn about the shoulders (forward is less than 0), and how fast. */
  turn = 0; spin = 0; blows = 0; /** Seconds on the ground, how much of the body lies, and how fast it slides. */ lies = 0; rest = 0; slides = 0;
  onHit: (hard: number) => void = () => {};
  step(dt: number, track: Track) {
    this.vy -= G * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.s += this.vs * dt; const out = this.x - track.mid(this.s), u = max(-5.5, min(5.5, out)), past = Math.abs(out) - 3.4;
    // Beside the way the bank and the bushes catch whoever flies there, long before the trees do.
    if (past > 0) { const way = out < 0 ? -1 : 1, away = max(0, (this.vx - track.dmid(this.s) * this.vs) * way); this.vx -= way * (away * min(1, 9 * dt) + 14 * past * dt); this.vs *= 1 - min(0.5, 1.1 * dt); if (past > 1.6) this.x -= way * (past - 1.6); }
    // A curled body is no ball: its head is higher when it is upright than when its back is on the ground.
    const speed = Math.hypot(this.vx, this.vs), high = 0.27 + 0.34 * (0.5 + 0.5 * Math.cos(this.turn)) * min(1, speed / 6) * (1 - this.rest), floor = track.ground(u, this.s) + high, on = this.y <= floor + 0.02; this.slides = 0;
    if (on) {
      if (this.vy < -1.6) { const k = min(1, -this.vy / 7); this.blows++; this.onHit(k); this.vs *= 1 - 0.22 * k; this.spin *= 0.8; this.vy = -0.26 * this.vy; } else this.vy = max(this.vy, 0);
      this.y = max(this.y, floor - 0.04); if (this.y < floor) this.y += (floor - this.y) * min(1, 18 * dt); this.lies += dt; this.slides = speed;
      const slow = min(speed, 7.2 * dt); if (speed > 1e-3) { this.vs -= (this.vs / speed) * slow; this.vx -= (this.vx / speed) * slow; }
      // It rolls as fast as the ground goes by, until it has too little speed to come over once more.
      if (speed > 5.5) this.spin += (-(speed / 1.5) - this.spin) * min(1, 5 * dt); else { const goal = round(this.turn / (2 * PI) - 0.12) * 2 * PI; this.spin += (22 * (goal - this.turn) - 9.5 * this.spin) * dt; this.rest = min(1, this.rest + dt / 0.8); }
    }
    this.turn += this.spin * dt;
  }
}
