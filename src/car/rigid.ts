import { Quaternion, Vector3 } from 'three/webgpu';
import type { Crush } from './crush';

const V = () => new Vector3();
const a = V(), b = V(), c = V(), d = V(), turn = new Quaternion();

/** A solid box that moves, turns, falls and is pushed about: the body of every car. x right, y up, -z forward, all in metres, kilograms and seconds. */
export class Rigid {
  readonly p = V(); readonly v = V(); readonly q = new Quaternion(); readonly w = V();
  /** The same one step earlier, for smooth drawing between steps. */
  readonly pp = V(); readonly pq = new Quaternion();
  readonly inverse: Vector3;
  /** Half the size of the box, and how high its middle is above the centre of mass. */
  constructor(readonly mass: number, readonly half: Vector3, readonly up = 0.12) {
    const { x, y, z } = half, k = mass / 3;
    this.inverse = new Vector3(1 / (k * (y * y + z * z)), 1 / (k * (x * x + z * z)), 1 / (k * (x * x + y * y)));
  }
  remember() { this.pp.copy(this.p); this.pq.copy(this.q); }
  /** A point or a direction of the body in the world. */
  out(o: Vector3, v: Vector3) { return o.copy(v).applyQuaternion(this.q); }
  /** Inverse inertia times a torque, in the world. */
  private give(o: Vector3, t: Vector3) { turn.copy(this.q).invert(); return o.copy(t).applyQuaternion(turn).multiply(this.inverse).applyQuaternion(this.q); }
  /** Speed of a point `r` away from the centre of mass. */
  speedAt(o: Vector3, r: Vector3) { return o.copy(this.w).cross(r).add(this.v); }
  push(j: Vector3, r: Vector3) { this.v.addScaledVector(j, 1 / this.mass); this.w.add(this.give(a, b.copy(r).cross(j))); }
  twist(t: Vector3, dt: number) { this.w.add(this.give(a, b.copy(t).multiplyScalar(dt))); }
  /** How hard it is to push the body at `r` along `n`. */
  ease(r: Vector3, n: Vector3) { return 1 / this.mass + this.give(a, b.copy(r).cross(n)).cross(r).dot(n); }
  move(dt: number) {
    this.p.addScaledVector(this.v, dt);
    const l = this.w.length();
    if (l > 1e-6) this.q.premultiply(turn.setFromAxisAngle(c.copy(this.w).divideScalar(l), l * dt)).normalize();
  }
  /** Forward along the ground. */
  get yaw() { d.set(0, 0, -1).applyQuaternion(this.q); return Math.atan2(d.x, -d.z); }
  /** 1 upright, -1 on the roof. */
  get upright() { return 1 - 2 * (this.q.x * this.q.x + this.q.z * this.q.z); }
}

const n = V(), t = V(), s = V(), j = V();
/**
 * Stops a point of a body from going into something that does not move: `normal` points out of it.
 * Returns how fast it hit.
 */
export function stop(body: Rigid, r: Vector3, normal: Vector3, bounce: number, rub: number) {
  n.copy(normal); body.speedAt(s, r);
  const into = s.dot(n);
    if (into >= 0) return 0;
  const J = (-(1 + (into < -1.2 ? bounce * Math.exp(into / 9) : 0)) * into) / body.ease(r, n);
  t.copy(s).addScaledVector(n, -into); const slide = t.length();
  j.copy(n).multiplyScalar(J);
  if (slide > 1e-3) { t.divideScalar(slide); j.addScaledVector(t, -Math.min(rub * J, slide / body.ease(r, t))); }
  body.push(j, r);
  return -into;
}

const rb = V(), li = V(), lp = V(), way = V(), back = new Quaternion();
/** A body that can be bent, and where its ground is in its own coordinates. */
export interface Soft { crush: Crush | null; sit: number }
/** Newton for each kilogram that the cage round the people pushes back with when nothing folds any more, and how fast a crash can make a car turn. */
const CAGE = 620, SPIN = 6;
const calmed = (o: Rigid) => { const l = o.w.length(); if (l > SPIN) o.w.multiplyScalar(SPIN / l); };
/** How fast two things come out of a crash compared with how fast they went in: light bumps spring back, hard ones only fold. */
const spring = (into: number) => 0.05 + 0.3 * Math.exp(-into / 3.5);
/** The strength of the side of `o` that is pushed along `n` (into it), or null when it does not give way any more. */
function yields(o: Rigid & Partial<Soft>, n: Vector3) { if (!o.crush) return null; li.copy(n).applyQuaternion(back.copy(o.q).invert()); const f = o.crush.face(li); return o.crush.room(f) > 0.004 ? { f, force: o.crush.force(f, o.mass) } : null; }
function fold(o: Rigid & Partial<Soft>, n: Vector3, point: Vector3, deep: number, wide: number) { if (!o.crush || deep <= 0) return; back.copy(o.q).invert(); li.copy(n).applyQuaternion(back); lp.copy(point).sub(o.p).applyQuaternion(back); lp.y += o.sit ?? 0; o.crush.hit(lp, li, deep, wide); }
/**
 * Two bodies meet at a point: both are pushed apart, slow each other down and begin to turn. Metal can only push back so hard: what is
 * more than that folds it, and the crash goes on in the next step until nothing moves together any more. Returns the change of speed
 * that `x` would need to stop the crash at once.
 */
export function clash(x: Rigid & Partial<Soft>, y: Rigid & Partial<Soft>, point: Vector3, normal: Vector3, deep: number, dt = 1 / 120, rub = 0.45) {
  const rx = d.copy(point).sub(x.p).clone(), ry = rb.copy(point).sub(y.p); n.copy(normal);
  x.speedAt(s, rx).sub(y.speedAt(t, ry));
  const into = s.dot(n), give = 1 / (x.ease(rx, n) + y.ease(ry, n)), need = into < 0 ? -(1 + spring(-into)) * into * give : 0;
  const sx = yields(x, n), sy = yields(y, way.copy(n).negate()), stiff = (o: Rigid & Partial<Soft>) => (o.crush ? o.mass * CAGE : Infinity), most = Math.min(sx?.force ?? stiff(x), sy?.force ?? stiff(y)) * dt, J = Math.min(need, most);
  // The softer one of the two folds more.
  if (into < -2 && (sx || sy)) {
    const a = sx ? 1 / sx.force : 0, b = sy ? 1 / sy.force : 0, much = Math.min(0.45, deep), wide = Math.min(x.half.x, y.half.x) * 0.62;
    if (sx) fold(x, n, point, (much * a) / (a + b), wide); if (sy) fold(y, way.copy(n).negate(), point, (much * b) / (a + b), wide);
    n.copy(normal); deep -= much;
  }
  const share = y.mass / (x.mass + y.mass); if (deep > 0) { const push = Math.min(0.12, deep * 0.6); x.p.x += n.x * push * share; x.p.z += n.z * push * share; y.p.x -= n.x * push * (1 - share); y.p.z -= n.z * push * (1 - share); }
  if (into >= 0) return 0;
  t.copy(s).addScaledVector(n, -into); const slide = t.length();
  j.copy(n).multiplyScalar(J);
  if (slide > 1e-3) { t.divideScalar(slide); j.addScaledVector(t, -Math.min(rub * J, slide / (x.ease(rx, t) + y.ease(ry, t)))); }
  x.push(j, rx); y.push(j.negate(), ry); calmed(x); calmed(y);
  return need / x.mass;
}

/** Points round the outside of a car seen from above, as shares of half its width and length: its corners are rounded. */
const ROUND = [[-0.86, -1], [-0.45, -1], [0, -1], [0.45, -1], [0.86, -1], [1, -0.9], [1, -0.55], [1, -0.18], [1, 0.18], [1, 0.55], [1, 0.9], [0.86, 1], [0.45, 1], [0, 1], [-0.45, 1], [-0.86, 1], [-1, 0.9], [-1, 0.55], [-1, 0.18], [-1, -0.18], [-1, -0.55], [-1, -0.9]];
const SQUARE = [[-1, -1], [1, -1], [1, 1], [-1, 1]], PLACES = 13;
interface Outline { n: number; x: Float64Array; z: Float64Array; cs: number; sn: number }
const outline = (): Outline => ({ n: 0, x: new Float64Array(ROUND.length), z: new Float64Array(ROUND.length), cs: 1, sn: 0 }), oa = outline(), ob = outline(), dented = V();
/** The outside of a body seen from above, with every dent it has. */
function trace(o: Rigid & Partial<Soft>, out: Outline) {
  const list = o.crush ? ROUND : SQUARE, sn = Math.sin(o.yaw), cs = Math.cos(o.yaw), hurt = o.crush?.hurt; out.n = list.length; out.cs = cs; out.sn = sn;
  list.forEach(([kx, kz], i) => { let u = kx * o.half.x, w = kz * o.half.z; if (hurt) { o.crush!.moved(dented, u, o.crush!.h * 0.42, w); u += dented.x; w += dented.z; } out.x[i] = o.p.x + u * cs - w * sn; out.z[i] = o.p.z + u * sn + w * cs; });
}
/** How far the outline reaches along (ux, uz) at the place `t` beside it: the furthest edge there, or -Infinity. */
function reach(o: Outline, ux: number, uz: number, t: number) {
  let most = -Infinity;
  for (let i = 0, k = o.n - 1; i < o.n; k = i++) {
    const a = -o.x[k] * uz + o.z[k] * ux, b = -o.x[i] * uz + o.z[i] * ux; if ((a < t && b < t) || (a > t && b > t)) continue;
    const f = Math.abs(b - a) < 1e-9 ? 0 : (t - a) / (b - a), x = o.x[k] + (o.x[i] - o.x[k]) * f, z = o.z[k] + (o.z[i] - o.z[k]) * f; most = Math.max(most, x * ux + z * uz);
  }
  return most;
}
const span = (o: Outline, ux: number, uz: number) => { let a = Infinity, b = -Infinity; for (let i = 0; i < o.n; i++) { const t = -o.x[i] * uz + o.z[i] * ux; a = Math.min(a, t); b = Math.max(b, t); } return [a, b]; };
/**
 * Whether two bodies touch, seen from above and at the same height. What counts is where their metal really is now, dents and all: along
 * the way out it looks beside every place of one for the metal of the other. Gives the way out for `x`, how deep they are in each other and where.
 */
export function touch(x: Rigid, y: Rigid, normal: Vector3, point: Vector3): number {
  if (Math.abs(x.p.y + x.up - y.p.y - y.up) > x.half.y + y.half.y) return 0;
  const far = x.half.length() + y.half.length(), dx = x.p.x - y.p.x, dz = x.p.z - y.p.z;
  if (dx * dx + dz * dz > far * far) return 0;
  trace(x, oa); trace(y, ob); let least = Infinity, px = 0, pz = 0;
  for (const o of [oa, ob]) for (const turned of [false, true]) {
    let ux = turned ? -o.sn : o.cs, uz = turned ? o.cs : o.sn; if (dx * ux + dz * uz < 0) { ux = -ux; uz = -uz; }
    const [a0, a1] = span(oa, ux, uz), [b0, b1] = span(ob, ux, uz), from = Math.max(a0, b0), to = Math.min(a1, b1); if (to - from < 1e-4) return 0;
    let most = 0, sum = 0, at = 0, level = 0;
    for (let i = 0; i < PLACES; i++) {
      const t = from + ((to - from) * (i + 0.5)) / PLACES, front = -reach(oa, -ux, -uz, -t), back = reach(ob, ux, uz, t), deep = back - front; if (!(deep > 0)) continue;
      most = Math.max(most, deep); sum += deep; at += deep * t; level += (deep * (front + back)) / 2;
    }
    if (most <= 0) return 0;
    if (most < least) { least = most; const t = at / sum, l = level / sum; normal.set(ux, 0, uz); px = l * ux - t * uz; pz = l * uz + t * ux; }
  }
  point.set(px, (Math.max(x.p.y + x.up - x.half.y, y.p.y + y.up - y.half.y) + Math.min(x.p.y + x.up + x.half.y, y.p.y + y.up + y.half.y)) / 2, pz);
  return least;
}
