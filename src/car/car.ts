import { Quaternion, Vector3 } from 'three/webgpu';
import { HALF, type Road } from './road';
import { Crush } from './crush';
import { Rigid, stop } from './rigid';

/** The centre of mass of the runner's car is this high above the road when it stands. */
export const SIT = 0.44;
export const G = 9.81;
const DIG = 2.2;
const { min, max, abs, sign, hypot, atan2, sin, atan } = Math;

export interface Wheel { x: number; y: number; z: number; r: number; press: number; speed: number; angle: number; steer: number; down: boolean; /** How fast the rubber slides over the road. */ slip: number; load: number }
export interface Shape { mass: number; w: number; h: number; l: number; axles: [number, number]; track: number; wheel: number; /** How high the centre of mass is, and the lowest edge of the body. */ sit: number; clear: number }

/** The way a tyre holds: more with every degree it slants, up to a point, and then less. */
const hold = (slant: number) => sin(1.55 * atan(9 * slant));

const r = new Vector3(), at = new Vector3(), up = new Vector3(), f = new Vector3(), side = new Vector3(), v = new Vector3(), force = new Vector3(), n = new Vector3(), total = new Vector3(), twist = new Vector3(), arm = new Vector3(), lp = new Vector3(), back = new Quaternion();
/** Where a car touches things: shares of half its width, height and length. */
const EDGES = [[-1, -1], [1, -1]].flatMap(([x, y]) => [-0.94, -0.35, 0.35, 0.94].map((z) => [x * 0.94, y, z])).concat([[-1, -0.25, -0.94], [1, -0.25, -0.94], [-1, -0.05, 0.94], [1, -0.05, 0.94], [-1, 0.02, 0], [1, 0.02, 0], [0, -0.3, -1], [0, -0.1, 1], [-0.68, 0.98, -0.18], [0.68, 0.98, -0.18], [-0.66, 0.98, 0.36], [0.66, 0.98, 0.36]]);

/** A car on four springs. Everything it does comes from the forces at its tyres and from what it hits. */
export class Car extends Rigid {
  readonly wheels: Wheel[];
  /** What the driver does: front wheels in radians, pull and brake 0 to 1, and the hand brake. */
  steer = 0; pull = 0; brake = 0; slide = false; boost = 0;
  /** How well the tyres hold on this road. */
  grip = 1.55;
  /** Nobody drives it any more. */
  lost = false;
  /** Seconds since the last wheel left the road, 0 on it. */
  flying = 0;
  /** How hard it touched the barriers or the ground with its body in this step, in metres a second, and where. */
  scrape = 0; readonly spot = new Vector3();
  /** It was only the floor of the car that touched the road, as after a jump. */
  belly = false;
  /** The wind where the car is, metres a second. */
  readonly wind = new Vector3();
  /** How its body is bent, and how high its centre of mass is over the ground of the model. */
  readonly crush: Crush; readonly sit: number;
  constructor(readonly shape: Shape, readonly road: Road) {
    super(shape.mass, new Vector3(shape.w / 2, shape.h / 2, shape.l / 2), shape.h / 2 + shape.clear - shape.sit); this.sit = shape.sit;
    this.crush = new Crush(shape.w, shape.h + shape.clear, shape.l, Math.floor(Math.random() * 99));
    this.wheels = [0, 1, 2, 3].map((i) => ({ x: (i % 2 ? 1 : -1) * shape.track / 2, y: shape.wheel - shape.sit, z: shape.axles[i >> 1], r: shape.wheel, press: 0.05, speed: 0, angle: 0, steer: 0, down: true, slip: 0, load: 0 }));
  }
  get down() { return this.wheels.some((w) => w.down); }

  step(dt: number) {
    const { road, mass } = this, k = (mass / 4) * (2 * Math.PI * 2.1) ** 2, c = 2 * 0.5 * Math.sqrt((k * mass) / 4);
    total.set(0, -G * mass, 0); twist.set(0, 0, 0); this.scrape = 0;
    up.set(0, 1, 0).applyQuaternion(this.q);
    let touching = 0;
    this.wheels.forEach((w, i) => {
      r.set(w.x, w.y, w.z).applyQuaternion(this.q); at.copy(this.p).add(r);
      const s = -at.z, floor = road.open(s) || abs(at.x - road.x(s)) > HALF + 0.6 ? -Infinity : road.height(at.x, s), deep = floor + w.r - at.y;
      // A wheel hangs down until it finds the road. Far below the road there is nothing to stand on any more.
      const press = up.y > 0.25 && deep > -0.09 && deep < 0.9 ? min(0.2, deep + 0.09) : 0, before = w.press; w.press = press; w.down = press > 0;
      if (!w.down) { w.slip = 0; w.load = 0; w.speed *= 1 - 0.4 * dt; if (!this.lost && i > 1 && this.pull) w.speed = min(95, w.speed + 60 * dt); w.angle += (w.speed / w.r) * dt; return; }
      touching++;
      const load = max(0, k * press * 0.62 + c * max(-3, min(3, (press - before) / dt)) + (press > 0.15 ? (press - 0.15) * k * 5 : 0)); w.load = load;
      n.set(-road.bank(s), 1, road.dy(s)).normalize();
      force.copy(n).multiplyScalar(load);
      w.steer = i < 2 ? this.steer : 0;
      f.set(sin(w.steer), 0, -Math.cos(w.steer)).applyQuaternion(this.q); f.addScaledVector(n, -f.dot(n)).normalize(); side.crossVectors(f, n);
      arm.copy(r).addScaledVector(up, -w.r * 0.9); this.speedAt(v, arm);
      const ahead = v.dot(f), across = v.dot(side);
      // A car that slides sideways on bent wheels digs its rims into the road on the side that goes first: that is how cars trip and roll over.
      const digs = this.lost && this.crush.hurt && abs(across) > 6.5 && w.x * across > 0, most = this.grip * load * (digs ? DIG : 1);
      const locked = this.lost ? 0.75 : this.brake, drive = this.lost || i < 2 ? 0 : (this.pull * min(15500 + this.boost * 5000, (880000 + this.boost * 640000) / max(6, abs(ahead)))) / 2;
      let along = drive - sign(ahead) * min(abs(ahead) * mass * 0.25 / dt * 0.5, locked * most * (i < 2 ? 0.98 : 0.8));
      const hand = this.slide && i > 1 && !this.lost; if (hand) along *= 0.75;
      along = max(-most, min(most, along));
      const left = Math.sqrt(max(0.06, 1 - (along / (most + 1)) ** 2)) * (hand ? 0.6 : 1), slant = atan2(across, abs(ahead) + 2.5);
      // At walking pace the tyre just stops the car from sliding away.
      const sideways = -max(-1, min(1, hold(slant))) * most * left, calm = min(1, abs(across) * mass * 0.25 / dt / (abs(sideways) + 1));
      force.addScaledVector(f, along).addScaledVector(side, sideways * calm);
      total.add(force); twist.add(arm.cross(force));
      const spins = drive > most * 0.8 && ahead < 26 ? 9 * (1 - ahead / 26) : 0;
      w.speed = locked > 0.95 ? ahead * 0.25 : ahead + spins; w.angle += (w.speed / w.r) * dt; w.slip = hypot(across, spins, locked > 0.95 ? ahead * 0.6 : 0);
    });
    // The air holds it back and presses it down.
    const speed = this.v.length(); v.copy(this.v).sub(this.wind); const rush = v.length(); total.addScaledVector(v, -0.42 * rush);
    // Wind from the side meets the whole flank, a little in front of the middle and above it: it pushes, leans on the car and turns the nose away.
    if (this.wind.x || this.wind.z) { side.set(1, 0, 0).applyQuaternion(this.q); force.copy(side).multiplyScalar(-1.15 * this.half.z * 2 * this.half.y * 0.9 * rush * (v.dot(side) - this.v.dot(side))); total.add(force); arm.set(0, 0.28, -0.22).applyQuaternion(this.q); twist.add(arm.cross(force)); }
     if (touching) total.addScaledVector(up, -1.05 * speed * speed);
    this.flying = touching ? 0 : this.flying + dt;
    this.v.addScaledVector(total, dt / mass); this.twist(twist, dt);
    if (!touching && !this.lost) {
      // Its tail and floor keep the nose in the wind, as on an arrow.
      f.set(0, 0, -1).applyQuaternion(this.q); v.copy(this.v).normalize(); v.y = max(-0.2, v.y * 0.8); v.normalize(); arm.crossVectors(f, v).multiplyScalar(7.5); arm.addScaledVector(n.set(0, 1, 0).cross(up).negate(), 7); arm.addScaledVector(this.w, -3.4); this.w.addScaledVector(arm, dt);
    } else this.w.multiplyScalar(1 - 0.25 * dt);
    this.move(dt); this.rub();
  }

  /** The body touches the ground, the barriers and the walls of tunnels with its edges: sills, bumpers, shoulders and the narrower roof. */
  private rub() {
    // While somebody drives it, the car stands on its wheels and only the corners of its floor may touch the road.
    const { road, half, crush } = this, drives = !this.lost && this.upright > 0.7; let lift = 0, push = 0, pushWay = 0;
    for (let i = 0; i < EDGES.length; i++) {
      const e = EDGES[i]; r.set(e[0] * half.x, e[1] * half.y + this.up, e[2] * half.z); if (crush.hurt) r.add(crush.moved(v, r.x, r.y + this.sit, r.z)); lp.copy(r); lp.y += this.sit;
      r.applyQuaternion(this.q); at.copy(this.p).add(r);
      const s = -at.z; if (road.open(s) || s < 4) continue;
      const floor = road.height(at.x, s), over = at.y - floor, middle = road.x(s), roof = road.roof(s), edge = roof ? 7.5 : HALF, out = at.x - middle;
      // Who has fallen off beside the road falls on.
      if (over < 0 && (!drives || (i < 8 && abs(e[2]) > 0.5)) && over > -2.6 && abs(out) < edge + 0.5) {
        n.set(-road.bank(s), 1, road.dy(s)).normalize(); lift = max(lift, -over);
        const flat = this.upright > 0.7, hit = stop(this, r, n, flat ? 0 : 0.2, flat ? 0.12 : 0.46); this.note(hit, flat); if (!flat) this.dent(hit, n, 1);
      }
      const tall = roof ? 0.9 : road.covered(s) ? 7 : 0.98;
      if (!roof && over < tall && over > -0.4 && abs(out) > edge && abs(out) < edge + 1.4) {
        const k = -sign(out); n.set(k, 0, k * road.dx(s)).normalize(); if (abs(out) - edge > push) { push = abs(out) - edge; pushWay = k; }
        const hit = stop(this, r, n, 0.22, 0.16); this.note(hit, false); this.dent(hit, n, 1);
      }
    }
    // Nothing solid ever stays inside something else: what went in too far is put back on the surface.
    if (lift > 0.01) this.p.y += (lift - 0.008) * (drives ? 0.15 : 0.8); if (push > 0.01) this.p.x += pushWay * (push - 0.008) * 0.6;
  }
  /** What a hard blow on road or concrete leaves behind in the metal. */
  private dent(hit: number, way: Vector3, k: number) { const deep = Crush.dent(hit, this.mass) * k; if (deep > 0.004) { back.copy(this.q).invert(); this.crush.hit(lp, v.copy(way).applyQuaternion(back), deep, 0.22); } }
  private note(hit: number, belly: boolean) { if (hit > this.scrape) { this.scrape = hit; this.belly = belly; this.spot.copy(at); } }
}
