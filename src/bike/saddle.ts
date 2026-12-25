import { widen } from '../game/camera';
import { Euler, Quaternion, Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import type { SimEvent } from '../sim/types';
import { settings } from '../game/settings';
import { GETS_OFF, ON, type Moto } from './moto';
import type { BikeShow } from './show';

const { abs, atan, atan2, exp, max, min, sin, cos, PI } = Math;
const soft = (a: number, b: number, v: number) => { const k = min(1, max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const drift = (t: number, k: number) => sin(t * 1.7 + k * 5.1) * 0.6 + sin(t * 3.1 + k * 2.3) * 0.4;
/** The eyes of a rider who stands on the pegs, a little bent over the bars; and the middle of the right grip, its direction and thickness. */
export const EYES = new Vector3(0, 1.5, 0.17), GRIP = { at: new Vector3(0.319, 1.2055, -0.186), along: new Vector3(0.966, -0.033, 0.256), r: 0.0148 };
const PEG = new Vector3(0.195, 0.4, 0.03);

/** What the rider sees and feels: eyes, body, hands and feet on the bike. */
export class Saddle {
  active = false; cut = false; rush = 0;
  readonly turn = new Quaternion(); readonly spots = { left: new Vector3(), right: new Vector3() };
  /** 1 while both hands are on the bars; less while getting on and off or in a trick. */
  readonly holds: Record<-1 | 1, number> = { [-1]: 0, 1: 0 };
  private hang = new Vector3(); private hangSpeed = new Vector3(); private vWas = new Vector3(); private trauma = 0; private fov = 95; private bow = 0; private tip = 0; private bend = 0; private yaw = 0; private pitch = 0; private idle = 0; private clock = 0; private squat = 0;
  private v = new Vector3(); private at = new Vector3(); private e = new Euler(0, 0, 0, 'YXZ');
  constructor(readonly show: BikeShow) {}
  reset() { this.active = false; this.trauma = this.rush = 0; }
  get within() { return this.active; }

  event(e: SimEvent) {
    if (e.type !== 'bike') return;
    if (e.what === 'land') { this.trauma = min(1, this.trauma + 0.16 + 0.42 * e.k); this.hangSpeed.y -= 1.5 * e.k; } else if (e.what === 'bump') { this.trauma = min(1, this.trauma + 0.62 * e.k); this.hangSpeed.y += 1.1 * e.k; } else if (e.what === 'spill') this.trauma = 1; else if (e.what === 'splash') this.trauma = max(this.trauma, 0.25); else if (e.what === 'hop') this.hangSpeed.y += 0.5;
  }

  /** Sets the eyes, the body and the camera. Returns false when nobody rides. */
  update(camera: PerspectiveCamera, r: Runner, eye: Vector3, body: Quaternion, look: Quaternion, dt: number, real: number, mouseX: number, mouseY: number) {
    const m = r.moto, was = this.active; this.cut = false; this.active = !!m && m.clock > 0 && (r.mode === 'bike' || (r.mode === 'dead' && r.cause === 'spill')); if (!this.active || !m) return false;
    const { show } = this, t = m.time, { track } = m; this.clock += dt; this.turn.copy(show.body.quaternion);
    if (!was) { this.vWas.set(0, 0, 0); this.hang.set(0, 0, 0); this.hangSpeed.set(0, 0, 0); this.bow = this.tip = this.bend = this.trauma = this.rush = this.squat = 0; this.fov = 95; }
    this.trauma = max(0, this.trauma - 1.7 * dt); this.rush += (min(1, m.speed / 27) - this.rush) * (1 - exp(-3 * dt));
    this.idle += real; if (mouseX || mouseY) this.idle = 0; const home = this.idle > 0.8 ? exp(-2.6 * real) : 1; this.yaw = max(-1.5, min(1.5, (this.yaw - mouseX * 0.0018 * settings.look) * home)); this.pitch = max(-0.8, min(0.6, (this.pitch - mouseY * 0.0018 * settings.look) * home));
    if (m.phase === 'spill') return this.thrown(camera, m, eye, body, look, dt);

    // Knees and elbows are springs of their own: the bike dances under a rider whose head goes on calmly.
    if (dt > 0) {
      const v = this.v.set(r.vx, m.vy, -m.v), a = this.at.copy(v).sub(this.vWas).divideScalar(dt).clampLength(0, 70); this.vWas.copy(v); a.x *= 0.25; a.z *= 0.35;
      for (let left = dt; left > 0; left -= 0.008) { const h = min(left, 0.008); this.hangSpeed.addScaledVector(a, -0.55 * h).addScaledVector(this.hang, -95 * h).multiplyScalar(exp(-12 * h)); this.hang.addScaledVector(this.hangSpeed, h); } this.hang.x = max(-0.07, min(0.07, this.hang.x)); this.hang.y = max(-0.17, min(0.1, this.hang.y)); this.hang.z = max(-0.08, min(0.08, this.hang.z));
    }
    // On from the left side: hands to the bars, the right leg over the seat, up on the pegs. The same way back.
    const on = m.phase === 'on' ? soft(0.12, 0.95, t) : m.phase === 'off' ? 1 - soft(0.1, GETS_OFF, t) : 1, up = m.phase === 'on' ? soft(1.0, ON, t) : m.phase === 'off' ? 0 : m.phase === 'stop' ? 1 - soft(1.1, 2.2, t) : 1, arc = sin(on * PI);
    this.squat += ((m.down ? 0 : 0.05) + (abs(m.lean) > 0.3 ? 0.03 : 0) - this.squat) * (1 - exp(-6 * dt));
    this.at.set(-0.64 * (1 - on), EYES.y - 0.07 * (1 - up) * on + 0.13 * (1 - on) + 0.07 * arc - this.squat, EYES.z + 0.1 * (1 - up) * on + 0.03 * (1 - on));
    // The rider leans less than the bike and moves the hips to the outside.
    const shiver = settings.shake * (0.0016 * this.rush * (m.down ? 1 : 0.2) + 0.014 * this.trauma ** 2 + 0.0011 * m.revs), k = this.clock * 21; show.spot(eye, this.at.x + shiver * drift(k, 1), this.at.y + shiver * drift(k, 2), this.at.z);
    eye.x += (show.body.position.x - eye.x) * 0.2 * on * min(1, abs(m.lean)); eye.add(this.v.copy(this.hang).multiplyScalar(on));

    const flying = m.trick === 'flip', heading = -m.yaw;
    body.setFromEuler(this.e.set((flying ? m.pitch : 0.55 * m.pitch) - 0.3 * up - 0.08, heading, -0.62 * m.lean * on));
    this.tip += ((flying ? m.pitch : 0.42 * m.pitch) - this.tip) * (flying ? 1 : 1 - exp(-13 * dt)); this.bow += (-0.42 * m.lean * on - this.bow) * (1 - exp(-11 * dt));
    const ahead = m.phase === 'ride' ? max(-0.4, min(0.4, 0.8 * (atan(track.dmid(m.s)) - atan(track.dmid(m.s + 11 + 0.55 * m.v))) - 0.012 * m.vu + (m.yaw - atan(track.dmid(m.s))) * 0.65)) : 0; this.bend += (ahead - this.bend) * (1 - exp(-6 * dt));
    const down = m.phase === 'on' ? -0.62 * soft(0, 0.3, t) * (1 - soft(0.95, 1.5, t)) : m.phase === 'off' ? -0.35 * sin(PI * soft(0, GETS_OFF, t)) : m.phase === 'stop' ? -0.05 : 0;
    const shake = settings.shake * (0.055 * this.trauma ** 2 + 0.0026 * this.rush * (m.down ? 1 : 0.15) + 0.0012 * m.revs), j = this.clock * 15, drop = !m.down && m.vy < 0 && !flying ? 0.12 * soft(0, 5, -m.vy) : 0;
    look.setFromEuler(this.e.set(this.tip - 0.155 * up - 0.07 * (1 - up) + down - drop + this.pitch + shake * drift(j, 1), heading + this.bend + this.yaw + (m.phase === 'on' ? -0.3 * (1 - on) : 0) + shake * drift(j, 2), this.bow + shake * 1.4 * drift(j, 3)));

    for (const side of [-1, 1] as const) { const out = side < 0 ? this.spots.left : this.spots.right, plant = (m.phase === 'stop' && side < 0 ? soft(1.3, 2.2, t) : m.phase === 'on' ? 1 - soft(side < 0 ? 1.15 : 0.5, side < 0 ? 1.45 : 0.95, t) : m.phase === 'off' ? 1 : 0); show.spot(out, side * PEG.x, PEG.y, PEG.z); if (plant) { this.v.set(side < 0 || m.phase !== 'on' ? -0.42 : -0.5, side > 0 && m.phase === 'on' ? 0.12 + 0.95 * sin(PI * soft(0.2, 0.95, t)) : 0.1, side > 0 ? 0.35 : 0.12); show.spot(this.at, this.v.x, this.v.y, this.v.z); out.lerp(this.at, plant); } }
    for (const side of [-1, 1] as const) this.holds[side] = m.phase === 'on' ? soft(side < 0 ? 0.08 : 0.3, side < 0 ? 0.36 : 0.62, t) : m.phase === 'off' ? 1 - soft(side < 0 ? 0.55 : 0.2, side < 0 ? 0.75 : 0.42, t) : m.trick === 'free' ? 1 - sin(PI * min(1, max(0, (m.clock - m.trickAt) / m.trickFor))) ** 0.6 : 1;

    const goal = 94 + 13 * this.rush + (m.down ? 0 : 3); this.fov += (goal - this.fov) * (1 - exp(-4 * dt)); camera.position.copy(eye); camera.quaternion.copy(look);
    widen(camera, this.fov); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); return true;
  }

  /** How far the thrown body is rolled up, how much of it lies, and on which side. */
  tuck = 0; flat = 0; lower = 1;
  /** Over the bars: the world turns over, the ground comes, and then one lies there and sees the wheel still turning. */
  private thrown(camera: PerspectiveCamera, m: Moto, eye: Vector3, body: Quaternion, look: Quaternion, dt: number) {
    const b = m.body, { show } = this, t = m.time, calm = settings.calmFlips ? 0.25 : 1, flat = b.rest * b.rest * (3 - 2 * b.rest), way = -m.yaw, wreck = show.body.position;
    eye.set(b.x, show.start.y + b.y, show.start.z - b.s); if (b.slides > 1) this.trauma = max(this.trauma, min(0.6, 0.05 * b.slides));
    // Lying there with a cheek on the earth, the eyes find the bike, whose wheel is still turning.
    const back = atan2(eye.x - wreck.x, eye.z - wreck.z), turn = atan2(sin(back - way), cos(back - way)), side = turn < 0 ? -1 : 1, look2 = soft(0.35, 1, b.rest); this.yaw *= 1 - flat; const tip = b.turn * calm + flat * (2 * PI * Math.round(b.turn / (2 * PI)) * (1 - calm));
    this.lower = -side; this.tuck += (soft(0, 0.16, b.lies) * (1 - flat) - this.tuck) * (1 - exp(-14 * dt)); this.flat = flat;
    this.bow += (side * 0.62 * flat + (1 - flat) * 0.5 * sin(b.turn * 0.5) * calm - this.bow) * (1 - exp(-7 * dt)); const shake = settings.shake * 0.085 * this.trauma ** 2, j = this.clock * 17, breath = 0.012 * sin(t * 4.4) * flat;
    // In the end the body lies on its side, one arm under the head, one before the chest.
    body.setFromEuler(this.e.set(tip + 0.12 * flat, way + turn * 0.8 * look2, this.bow * 0.8 * (1 - flat) + side * 1.42 * flat)); look.setFromEuler(this.e.set(tip - 0.22 * (1 - flat) - 0.1 * flat + breath + shake * drift(j, 1), way + turn * look2 + shake * drift(j, 2), this.bow + shake * drift(j, 3))); this.holds[-1] = this.holds[1] = 0; eye.y += breath;
    for (const k of [-1, 1] as const) {
      // Legs trail behind in the air and kick a little, come up to the belly while one rolls, and lie half bent in the end.
      const kick = sin(t * 7.5 + (k > 0 ? 0 : 2.2)), air = (1 - this.tuck) * (1 - flat), low = k === this.lower, spot = k < 0 ? this.spots.left : this.spots.right;
      spot.set(k * 0.17 * air + k * 0.14 * this.tuck + k * 0.1 * flat, (-1.4 + 0.1 * kick) * air - 1.02 * this.tuck - (low ? 1.48 : 1.26) * flat, (0.36 + 0.16 * kick) * air - 0.24 * this.tuck - (low ? 0.1 : 0.36) * flat).applyQuaternion(body).add(eye);
    } this.fov += (92 - 22 * flat - this.fov) * (1 - exp(-2.2 * dt));
    camera.position.copy(eye); camera.quaternion.copy(look); widen(camera, this.fov); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); return true;
  }
}
