import { drift, widen } from '../game/camera';
import { Euler, Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import type { SimEvent } from '../sim/types';
import { lean } from '../game/grasp';
import { settings } from '../game/settings';
import { Hold, fieldOf, rimOf, type Field } from './hold';
import type { Show } from './show';
import { ENTER, type Drive } from './drive';

const { sin, cos, exp, min, max, abs, PI, atan2, asin, tanh } = Math;
const soft = (k: number) => { k = min(1, max(0, k)); return k * k * (3 - 2 * k); };
/** The picture checks look at a wreck from other sides and from nearer. */
const query = new URLSearchParams((globalThis as any).location?.search ?? ''), PROBE = { turn: Number(query.get('turn') ?? 0), far: Number(query.get('far') ?? 6.4) };
/** A way through places at given times, without corners: time, then the numbers. `out` is how fast it still goes at the end. */
type Track = number[][];
function follow(track: Track, t: number, to: number[], out?: number[]) {
  const n = track.length, size = track[0].length - 1; let i = 0; while (i < n - 2 && t > track[i + 1][0]) i++;
  const a = track[i], b = track[i + 1], w = b[0] - a[0], k = min(1, max(0, (t - a[0]) / w)), k2 = k * k, k3 = k2 * k, before = track[i - 1], after = track[i + 2];
  for (let c = 1; c <= size; c++) {
    const da = before ? (b[c] - before[c]) / (b[0] - before[0]) : 0, db = after ? (after[c] - a[c]) / (after[0] - a[0]) : out ? out[c - 1] : 0;
    to[c - 1] = (2 * k3 - 3 * k2 + 1) * a[c] + (k3 - 2 * k2 + k) * w * da + (3 * k2 - 2 * k3) * b[c] + (k3 - k2) * w * db;
  }
  return to;
}
const HEAD = [-0.324, 0.79, -0.062];
/** Everything in the car's own coordinates: metres right, up and back; angles left, up. Eyes, look, and how the trunk is turned (left, bent back). */
const IN = {
  eye: [[0, -1.62, 1.62, 0.35], [0.5, -1.38, 1.4, 0.42], [1.08, -1.68, 1.54, 0.44], [1.52, -1.08, 1.2, 0.17], [1.84, -0.42, 0.85, 0.0], [2.12, ...HEAD]],
  look: [[0, -0.35, -0.2], [0.42, -0.72, -0.66], [0.62, -0.72, -0.6], [1.05, -0.6, -0.12], [1.5, -0.35, -0.45], [1.86, 0.1, -0.32], [2.15, 0.22, -0.16], [2.55, 0.02, -0.3], [2.9, -0.03, -0.32], [3.3, 0, -0.14], [3.9, 0, -0.065]],
  trunk: [[0, 0, 0], [0.48, -0.55, -0.26], [1.05, -0.5, 0], [1.52, -0.35, -0.3], [1.84, 0, -0.02], [2.14, 0, 0.2]],
  right: [[0, -1.46, 0.09, 0.2], [1.2, -1.46, 0.09, 0.2], [1.5, -0.92, 0.6, -0.12], [1.82, -0.24, 0.34, -0.92]],
  left: [[0, -1.76, 0.09, 0.42], [1.46, -1.76, 0.09, 0.42], [1.76, -1.02, 0.6, -0.08], [2.1, -0.44, 0.34, -0.92]],
} satisfies Record<string, Track>;
const OUT = {
  eye: [[0, ...HEAD], [0.5, ...HEAD], [0.85, -0.72, 0.98, 0.14], [1.2, -1.42, 1.38, 0.3], [1.55, -1.84, 1.58, 0.16], [2.2, -1.95, 1.62, -0.75]],
  look: [[0, 0, -0.03], [0.3, 0.75, -0.12], [0.85, 0.7, -0.4], [1.2, 0.5, -0.4], [1.6, 0.05, -0.14], [2.2, 0, -0.035]],
  trunk: [[0, 0, 0.2], [0.45, 0.1, 0.16], [0.85, 0.5, -0.25], [1.25, 0.3, -0.25], [1.7, 0, -0.05], [2.2, 0, 0]],
  left: [[0, -0.44, 0.34, -0.92], [0.45, -0.44, 0.34, -0.92], [0.72, -1.05, 0.55, -0.2], [0.98, -1.62, 0.09, 0.12]],
  right: [[0, -0.24, 0.34, -0.92], [0.75, -0.24, 0.34, -0.92], [1.02, -0.95, 0.6, -0.16], [1.35, -1.72, 0.09, -0.1]],
} satisfies Record<string, Track>;
/** From here on the runner's own steps take over again. */
export const STEPS = 1.62;

type Shot = 'chase' | 'rear' | 'pass' | 'side' | 'low' | 'wreck' | 'inside';

/** The place behind the wheel: where the eyes, hands and feet of the driver are, and the cameras round the car. */
export class Seat {
  /** Whether the runner is getting in, drives or gets out. */
  active = false;
  shot: Shot = 'inside';
  /** What the player chose with the C key. */
  outside = false;
  /** The picture has jumped to another camera. */
  cut = false;
  /** Shots from outside come by themselves; checks can switch them off. */
  shots = true;
  /** The car's turn in the world, and the time of the drive. */
  readonly turn = new Quaternion(); drive: Drive | null = null;
  readonly spots = { left: new Vector3(), right: new Vector3() };
  /** How far the wheel is turned in the hands. */
  wheel = 0;
  /** 1 while the driver leans in the seat. */
  sits = 0;
  rush = 0;
  private left = 0; private clock = 0; private side = 1; private hang = new Vector3(); private hangSpeed = new Vector3(); private vWas = new Vector3(); private trauma = 0;
  private bow = 0; private tip = 0; private bend = 0; private fov = 95; private yaw = 0; private pitch = 0; private idle = 0; private away = new Vector3(); private behind = 0; private high = 0; private n = [0, 0, 0]; private jumps = 0; private boosts = 0;
  private v = new Vector3(); private at = new Vector3(); private to = new Vector3(); private e = new Euler(0, 0, 0, 'YXZ'); private q = new Quaternion(); private fix = new Vector3(); private up = new Vector3(0, 1, 0);

  /** The driver's door, as the hands feel it. */
  readonly door: Field;
  constructor(readonly show: Show, wheel: ArrayBuffer, door: ArrayBuffer) { this.door = Object.assign(fieldOf(door), { spot: true }); const f = fieldOf(wheel), rim = rimOf(f); this.holds = { [-1]: new Hold(-1, f, rim), 1: new Hold(1, { ...f, origin: f.origin.clone(), back: f.back.clone(), at: f.at.clone(), along: f.along.clone() }, rim) } as Record<-1 | 1, Hold>; }
  reset() { this.holds[-1].reset(); this.holds[1].reset(); this.active = false; this.drive = null; this.shot = 'inside'; this.left = this.trauma = 0; this.jumps = this.boosts = 0; this.show.out = false; }

  /** Whether the driver's own body is seen. */
  get within() { return this.active && this.shot === 'inside'; }
  /** A scene of a film: seen from outside by a camera of its own. */
  get filmed() { return this.active && this.shot !== 'inside' && this.shot !== 'chase' && this.shot !== 'rear'; }
  private take(shot: Shot, time: number) { if (this.shot === shot) { this.left = max(this.left, time); return; } this.shot = shot; this.left = time; this.cut = true; }

  event(e: SimEvent, r: Runner) {
    if (e.type !== 'car' || !r.drive) return; const d = r.drive, road = d.road;
    if (e.what === 'hit') this.trauma = min(1, this.trauma + 0.2 + e.k / 13); else if (e.what === 'land') { this.trauma = min(1, this.trauma + 0.3 + 0.5 * e.k); this.hangSpeed.y -= 1.1 * e.k; }
    else if (e.what === 'scrape') this.trauma = max(this.trauma, 0.3); else if (e.what === 'glass') this.trauma = min(1, this.trauma + 0.55); else if (e.what === 'barrel') this.trauma = min(1, this.trauma + 0.22);
    else if (e.what === 'wreck') { this.side = d.car.p.x > road.x(d.s) ? -1 : 1; this.take('wreck', 9); this.at.copy(this.away.set(this.side * 3.4, 1.5, 6.5).add(d.car.p)); }
    if (!this.shots) return;
    if (e.what === 'go') { this.side = -1; this.fix.set(-3.9, road.y(62) + 0.55, -62); this.next = 'pass'; this.wait = 0.55; }
    // Every jump over a gap is seen once from beside, in slow motion, before the eyes are back behind the wheel for the landing.
    else if (e.what === 'air' && road.open(d.s + 12)) { this.side = this.jumps++ % 2 ? -1 : 1; if (!road.covered(d.s + 14)) this.take('side', 2.6); }
    else if (e.what === 'nitro' && this.boosts++ % 3 === 0 && !d.stops) this.take('low', 1.5);
  }
  /** Behind the menu it is filmed from one side after the other. */
  tour = false; private rest = 0; private turns = 0;
  private next: Shot | '' = ''; private wait = 0;

  /** The two hands on the wheel. */
  readonly holds: Record<-1 | 1, Hold>;
  /** How the hand of one side holds the wheel now, in the car, for a shoulder and an elbow in the car. */
  hand(side: -1 | 1, shoulder: Vector3, elbow: Vector3, dt: number) { const h = this.holds[side]; h.update(shoulder, elbow, this.wheel, dt, this.holds[-side as -1 | 1]); return h; }
  /** The door as it hangs now, with the place (given with the door shut) where a palm that looks to `palm` lies on it. */
  touch(x: number, y: number, z: number, palm: Vector3) { const { door, show } = this; show.panel(door.at, x, y, z); show.panel(door.origin, 0, 0, 0); door.back.copy(show.body.quaternion).multiply(show.hinge).invert(); lean(door, this.v.copy(palm).normalize().negate()); return door; }
  /** Turns a direction of the door into one of the world. */
  leaf(v: Vector3) { return v.applyQuaternion(this.show.hinge).applyQuaternion(this.turn); }
  /** Turns a direction of the car into one of the world. */
  way(v: Vector3) { return v.applyQuaternion(this.turn); }

  /** Sets the eyes, the body and the camera. Returns false when nobody is in the car. */
  update(camera: PerspectiveCamera, r: Runner, eye: Vector3, body: Quaternion, look: Quaternion, dt: number, real: number, mouseX: number, mouseY: number) {
    const d = r.drive, was = this.active; this.cut = false;
    this.active = !!d && d.clock > 0 && (r.mode === 'car' || (r.mode === 'dead' && r.cause === 'crash'));
    if (!this.active || !d) { this.show.out = false; if (was) this.left = 0; return false; }
    if (!was) { this.drive = d; this.vWas.copy(d.car.v); this.hang.set(0, 0, 0); this.hangSpeed.set(0, 0, 0); this.shot = 'inside'; this.bow = this.tip = this.bend = this.trauma = this.rush = 0; this.fov = 95; this.next = ''; }
    const { show } = this, { car, road } = d, t = d.time, n = this.n; this.clock += dt; this.turn.copy(show.body.quaternion);
    this.wheel = 1.3 * tanh(d.wheel / 1.3);
    this.trauma = max(0, this.trauma - 1.5 * dt); this.rush += (min(1, d.speed / 72) - this.rush) * (1 - exp(-3 * dt));
    this.idle += real; if (mouseX || mouseY) this.idle = 0; const home = this.idle > 0.8 ? exp(-2.6 * real) : 1;
    this.yaw = max(-1.5, min(1.5, (this.yaw - mouseX * 0.0018 * settings.look) * home)); this.pitch = max(-0.6, min(0.6, (this.pitch - mouseY * 0.0018 * settings.look) * home));

    // The body hangs in the belts: it goes on when the car brakes and outward in a bend.
    const back = this.q.copy(this.turn).invert();
    if (dt > 0) {
      const a = this.v.copy(car.v).sub(this.vWas).divideScalar(dt).applyQuaternion(back).clampLength(0, 60); a.x = max(-9, min(9, 0.3 * a.x)); this.vWas.copy(car.v);
      for (let left = dt; left > 0; left -= 0.008) { const h = min(left, 0.008); this.hangSpeed.addScaledVector(a, -0.32 * h).addScaledVector(this.hang, -170 * h).multiplyScalar(exp(-17 * h)); this.hang.addScaledVector(this.hangSpeed, h); }
      this.hang.clampLength(0, 0.075);
    }
    const track: Record<string, Track> | null = d.phase === 'enter' ? IN : d.phase === 'leave' || d.phase === 'done' ? OUT : null, seated = d.phase === 'drive' ? 1 : d.phase === 'enter' ? soft((t - 1.8) / 0.35) : 1 - soft((t - 0.45) / 0.35);
    this.sits = seated;
    const quit = d.phase === 'leave' || d.phase === 'done';
    if (track) follow(track.eye, t, n, quit ? [0, 0, -4.3] : undefined); else { n[0] = HEAD[0]; n[1] = HEAD[1]; n[2] = HEAD[2]; }
    this.at.set(n[0], n[1], n[2]).addScaledVector(this.hang, seated); const shiver = seated * settings.shake * (0.0009 * this.rush + 0.012 * this.trauma ** 2 + 0.0016 * d.burn), k = this.clock * 17;
    if (quit && t > STEPS) this.at.y -= 0.035 * abs(sin(r.stride * PI)) * soft((t - STEPS) / 0.4);
    this.at.x += shiver * drift(k, 1); this.at.y += shiver * drift(k, 2); this.at.z += shiver * drift(k, 5) + 0.018 * d.burn * seated;
    show.spot(eye, this.at.x, this.at.y, this.at.z);
    if (track) follow(track.trunk, t, n); else { n[0] = 0; n[1] = 0.2; }
    body.copy(this.turn).multiply(this.q.setFromEuler(this.e.set(n[1], n[0], 0)));

    // The eyes keep the horizon more level than the car does, and look where the road goes.
    const f = this.v.set(0, 0, -1).applyQuaternion(this.turn), yaw = atan2(-f.x, -f.z), rise = asin(max(-1, min(1, f.y))), x = this.to.set(1, 0, 0).applyQuaternion(this.turn), lean = asin(max(-1, min(1, x.y)));
    this.tip += (0.72 * rise - this.tip) * (1 - exp(-14 * dt)); this.bow += (0.45 * lean - this.bow) * (1 - exp(-12 * dt));
    const goes = d.phase === 'drive' && d.wreck < 0 ? max(-0.34, min(0.34, 0.75 * (Math.atan(road.dx(d.s)) - Math.atan(road.dx(d.s + 14 + 0.62 * d.speed))) - 0.007 * d.across)) : 0; this.bend += (goes - this.bend) * (1 - exp(-5.5 * dt));
    if (track) follow(track.look, t, n); else { n[0] = 0; n[1] = -0.065 - (car.flying > 0.15 ? 0.1 * min(1, car.flying) : 0); }
    const shake = settings.shake * (this.trauma ** 2 * 0.06 + 0.0022 * this.rush * seated + 0.003 * d.burn + 0.0011 * abs(d.gale) * this.rush), jt = this.clock * 13;
    look.setFromEuler(this.e.set(this.tip + n[1] + this.pitch + shake * drift(jt, 1) + (track ? 0.012 * drift(this.clock * 1.4, 4) : 0), yaw + n[0] + this.bend + this.yaw + shake * drift(jt, 2), this.bow + shake * 1.3 * drift(jt, 3) - this.hang.x * 0.5));

    // Feet: on the way in and out, then on the pedals.
    for (const side of ['left', 'right'] as const) { if (track) follow(track[side], t, n); else { n[0] = side === 'left' ? -0.44 : -0.24; n[1] = 0.34; n[2] = -0.92; } if (side === 'right') n[2] -= 0.05 * max(car.pull, car.brake * 0.6) * seated; show.spot(this.spots[side], n[0], n[1], n[2]); }

    this.choose(d, real); show.out = this.shot !== 'inside';
    if (this.shot === 'inside') {
      const goal = 95 + (seated ? 9 * this.rush + 9 * d.burn - 7 : 0); this.fov += (goal - this.fov) * (1 - exp(-4 * dt));
      camera.position.copy(eye); camera.quaternion.copy(look);
      if (!was) this.cut = false;
    } else this.film(camera, d, dt);
    widen(camera, this.fov); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    return true;
  }

  private choose(d: Drive, real: number) {
    if (this.next && (this.wait -= real) <= 0) { this.take(this.next, 2.4); this.next = ''; }
    if (this.left > 0) { this.left -= real; const over = this.left <= 0 || (this.shot === 'pass' && d.s > -this.fix.z + 16) || (this.shot === 'side' && (d.road.covered(d.s + 18) || !d.car.flying)); if (over && this.shot !== 'wreck') { this.left = 0; this.shot = 'inside'; this.cut = true; } }
    if (this.left > 0) return;
    if (this.tour && d.phase === 'drive' && d.wreck < 0 && !d.stops && d.s > 90 && (this.rest += real) > 2.6) { this.rest = 0; this.side = -this.side; const { road } = d, a = d.s + 88, open = !road.gaps.some((g) => g.b > d.s && g.a < a + 30) && !road.covered(a) && !road.stands(a); if (this.turns++ % 2 && open) { this.fix.set(road.x(a) + this.side * 5.1, road.height(road.x(a), a) + 0.55, -a); this.take('pass', 3); } else this.take('low', 3); return; }
    const want: Shot = this.back ? 'rear' : this.outside && d.phase === 'drive' ? 'chase' : d.wreck >= 0 ? 'wreck' : 'inside';
    if (want !== this.shot) { this.shot = want; this.cut = true; if (want === 'chase') { const f = this.v.set(0, 0, -1).applyQuaternion(this.turn); this.behind = atan2(-f.x, -f.z); this.high = 0; } }
  }
  /** Looks back while the key is held. */
  back = false;

  private aside = 0; private asideTo = 0; private above = 0; private aboveTo = 0;
  /** Whether one of the others stands between the camera and what it looks at. */
  private hides(d: Drive, from: Vector3, to: Vector3) {
    for (const o of d.others) {
      if (!o.shown || o.car.p.distanceToSquared(from) > 400) continue;
      const q = this.q.copy(o.car.q).invert(), a = this.v.copy(from).sub(o.car.p).applyQuaternion(q), b = this.ray.copy(to).sub(o.car.p).applyQuaternion(q).sub(a), h = o.car.half; let t0 = 0.12, t1 = 1.05;
      for (const [p, v, r] of [[a.x, b.x, h.x + 0.35], [a.y, b.y, h.y + 0.35], [a.z, b.z, h.z + 0.35]]) { if (abs(v) < 1e-6) { if (abs(p) > r) t1 = -1; continue; } const m = (-r * Math.sign(v) - p) / v, n = (r * Math.sign(v) - p) / v; t0 = max(t0, m); t1 = min(t1, n); }
      if (t0 < t1) return true;
    }
    return false;
  }
  private ray = new Vector3();

  /** The cameras outside: they have weight, and the car moves in their picture. */
  private film(camera: PerspectiveCamera, d: Drive, dt: number) {
    const o = this.show.stage.position, p = this.at.copy(this.show.body.position), f = this.v.set(0, 0, -1).applyQuaternion(this.turn), yaw = atan2(-f.x, -f.z), { road } = d, c = camera.position, look = this.to, t = this.clock; let fov = 70, roll = 0;
    const shake = settings.shake * (0.05 * this.trauma ** 2 + 0.012 * this.rush + 0.02 * d.burn);
    const ground = (x: number, z: number, y: number) => max(y, road.open(-z) ? -1e3 : road.height(x, -z) + 0.32);
    if (this.shot === 'chase' || this.shot === 'low') {
      const low = this.shot === 'low', turn = Math.atan2(sin(yaw - this.behind), cos(yaw - this.behind)); if (this.cut) this.behind = yaw + (low ? 0.24 : 0); this.behind += turn * (1 - exp(-(low ? 2 : 5) * dt));
      const a = this.behind + this.yaw * 1.6, far = (low ? 4.3 : 5.9) + 0.9 * this.rush + 0.6 * d.burn; this.high += ((d.car.flying ? 0.5 : 0) - this.high) * (1 - exp(-3 * dt));
      c.set(p.x + far * sin(a), 0, p.z + far * cos(a)); const half = 5.4, mid = road.x(-c.z); c.x = max(mid - half, min(mid + half, c.x)); c.y = ground(c.x, c.z, p.y + (low ? 0.62 : 1.75) + this.high - this.pitch * 2);
      look.set(p.x - 5 * sin(a), p.y + (low ? 0.75 : 0.85), p.z - 5 * cos(a)); fov = (low ? 74 : 78) + 14 * this.rush + 10 * d.burn; roll = -0.02 * this.bend * 4;
    } else if (this.shot === 'rear') { c.set(0, 1.12, 2.75).applyQuaternion(this.turn).add(p); look.set(0, 0.9, 14).applyQuaternion(this.turn).add(p); fov = 80; }
    else if (this.shot === 'pass') { c.copy(this.fix); look.set(p.x, p.y + 0.55, p.z); fov = max(26, min(62, 900 / max(12, c.distanceTo(look)))); }
    else if (this.shot === 'side') {
      // Beside the car, a little slower than it, so that it draws through the picture.
      const k = (2.6 - this.left) * 0.62; c.set(p.x + this.side * (5.6 - 0.8 * k), p.y + 0.15 + 0.7 * k, p.z - 3.6 + 5.2 * k); look.set(p.x, p.y + 0.5, p.z - 0.4); fov = 62; roll = this.side * 0.05;
    } else {
      // The wreck: the camera falls back and circles.
      this.away.lerp(p, 1 - exp(-1.9 * dt)); const a = this.side * (0.55 + 0.3 * d.wreck) + PROBE.turn, far = PROBE.far; look.set(p.x, p.y + 0.5, p.z);
      const stand = (turn: number, high: number) => { c.set(this.away.x + far * sin(a + turn), this.away.y + 1.5 + high, this.away.z + far * cos(a + turn)); c.y = ground(c.x, c.z, c.y); };
      // When another car stands in the picture, it swings to where the wreck is seen again.
      stand(this.aside, this.above); if (this.cut || this.hides(d, look, c)) { let found = false; for (const high of [0, 1.7, 3.4]) { for (const turn of [0, -0.5, 0.5, -1, 1, -1.6, 1.6]) { stand(turn * this.side, high); if (!this.hides(d, look, c)) { this.asideTo = turn * this.side; this.aboveTo = high; found = true; break; } } if (found) break; } if (!found) { this.asideTo = 0; this.aboveTo = 4.6; } }
      const ease = this.cut ? 1 : 1 - exp(-3.2 * dt); this.aside += (this.asideTo - this.aside) * ease; this.above += (this.aboveTo - this.above) * ease; stand(this.aside, this.above); fov = 66;
    }
    c.x += shake * drift(t * 9, 1); c.y += shake * drift(t * 9, 2); look.x += shake * drift(t * 8, 3); look.y += shake * drift(t * 8, 4);
    if (this.shot !== 'pass') this.show.eyeSide = c.x < p.x ? -1 : 1;
    c.add(o); look.add(o); camera.up.copy(this.up); camera.lookAt(look); if (this.tour && this.shot !== 'side') camera.quaternion.multiply(this.q.setFromAxisAngle(this.v.set(0, 1, 0), 0.2 * (fov / 74))); if (roll) camera.quaternion.multiply(this.q.setFromAxisAngle(this.v.set(0, 0, 1), roll));
    this.fov = this.cut ? fov : this.fov + (fov - this.fov) * (1 - exp(-6 * dt));
  }
}
void ENTER;
