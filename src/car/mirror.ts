import { Node, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { T3, noise, shared, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import { covered, lampsN, lampCount, roadLight } from './light';
const { Fn, If, Loop, abs, exp, float, floor, fract, max, min, mix, saturate, sign, sin, smoothstep, step, uniform, uniformArray, vec2, vec3, vec4 } = T3;

/** The cars that stand or drive near: middle of each, half its size, and its colour with the strength of its brake lights. */
const CARS = 6;
const mid = Array.from({ length: CARS }, () => new Vector4(0, -1e4, 0, 0)), half = Array.from({ length: CARS }, () => new Vector4(0.01, 0.01, 0.01, 0)), tint = Array.from({ length: CARS }, () => new Vector4());
const midN: N = uniformArray(mid), halfN: N = uniformArray(half), tintN: N = uniformArray(tint);
let n = 0;
export const clearCars = () => { n = 0; for (const m of mid) m.y = -1e4; };
/** `at` is where the car touches the road. */
export const addCar = (at: Vector3, w: number, h: number, l: number, r: number, g: number, b: number, lamp: number, brake: number) => { if (n >= CARS) return; mid[n].set(at.x, at.y + h / 2 + 0.06, at.z, lamp); half[n].set(w / 2 + 0.02, h / 2, l / 2 + 0.02, brake); tint[n++].set(r, g, b, 0); };

/** Where a thing stands on the road: the middle of the road there, how it leans per metre forward, and whether it is a bridge (1) or an open roof (0). */
export interface Frame { mid: N; lean: N; bridge: N }
export const here = { mid: uniform(new Vector3()), lean: uniform(new Vector2()), bridge: uniform(0) };
/** z of the beginning of the drive, so that what is mirrored has a fixed place along the road. */
export const start = uniform(0);

const day = () => sky.air.mul(0.5), sunOn = (k: N) => sky.beam.mul(saturate(k)).mul(0.318);
/**
 * Follows a ray from a point on or above the road until it meets the road, a barrier, a house, the ceiling of a tunnel or another car.
 * Gives its light, and how much of the sky it hides. `soft` is how dull the surface is that mirrors it, `foot` how far
 * the rays of two dots of the picture beside each other point apart: nothing finer than that may be drawn, or it glitters.
 */
export const follow: N = Fn(([p, d, soft, at, lean, bridge, lamps, foot]: N[]) => {
  const ds = d.z.negate(), q = p.sub(at), along = q.z.negate(), x = q.x.sub(lean.x.mul(along)).toVar(), y = q.y.sub(lean.y.mul(along)).max(0.01).toVar(), dx = d.x.sub(lean.x.mul(ds)).toVar(), dy = d.y.sub(lean.y.mul(ds)).toVar(), s0 = start.sub(p.z);
  const sharp = soft.lessThan(0.32), light = vec3(0).toVar(), hides = float(0).toVar(), wide = soft.mul(0.55).add(0.004).max(foot.mul(0.8));
  // Houses along both sides, each with its own height, and rooms with light at night.
  const tw = sign(dx).mul(38).sub(x).div(dx.abs().max(1e-3).mul(sign(dx))), hs = s0.add(ds.mul(tw)), hy = y.add(dy.mul(tw)), id = floor(hs.div(23)).add(sign(dx).mul(17)), r = fract(sin(id.mul(12.9898)).mul(43758.5453));
  const top = r.mul(r).mul(46).sub(6), gapAt = abs(fract(hs.div(23)).sub(0.5)), body = smoothstep(top.add(wide.mul(tw)), top.sub(wide.mul(tw)).sub(0.3), hy).mul(smoothstep(float(0.44).add(wide.mul(0.5)), float(0.43).sub(wide.mul(0.5)), gapAt)).mul(step(0.12, r)).mul(smoothstep(320, 130, tw)).mul(covered.oneMinus());
  const win = vec2(hs.div(2.9), hy.div(3.4)), wf = fract(win), hole = step(0.22, wf.x).mul(step(0.3, wf.y)), wh = fract(sin(floor(win).dot(vec2(41.3, 289.1))).mul(43758.5453)), side = saturate(now.sun.x.mul(sign(dx)).negate());
  const stone = vec3(0.13, 0.125, 0.12).mul(r.mul(0.6).add(0.55)).mul(day().add(sunOn(side))), rooms = mix(stone.mul(0.7).add(vec3(1, 0.72, 0.42).mul(sky.lights).mul(0.13)), mix(stone, sky.air.mul(0.09), hole).add(vec3(1, 0.72, 0.42).mul(hole).mul(step(0.72, wh)).mul(sky.lights).mul(0.9)), sharp.select(smoothstep(0.55, 0.2, foot.mul(tw).div(2.9)), float(0)));
  light.assign(mix(rooms, mix(sky.hazeCool, sky.hazeFlat, sky.flat).mul(0.9), smoothstep(30, 420, tw).mul(0.75))); hides.assign(body);
  // The barrier, or in a tunnel the wall up to the ceiling with its rows of lamps.
  const bw = sign(dx).mul(6.1).sub(x).div(dx.abs().max(1e-3).mul(sign(dx))).max(0), by = y.add(dy.mul(bw)), rail = mix(float(0.88), 9, covered), bars = smoothstep(0.06, 0.03, by.sub(1.16).abs()).mul(covered.oneMinus()).mul(0.8), wall = smoothstep(rail.add(wide.mul(bw)).add(0.01), rail.sub(wide.mul(bw)).sub(0.01), by).max(bars).mul(bridge);
  const bs = s0.add(ds.mul(bw)), wallTone = mix(vec3(0.27, 0.26, 0.245), vec3(0.5, 0.42, 0.31).mul(sin(bs.mul(0.7854)).mul(0.2).add(0.5)), covered).mul(noise(vec2(bs.div(9), by.div(4))).z.mul(0.4).add(0.7));
  light.assign(mix(light, wallTone.mul(mix(day().add(sunOn(now.sun.x.mul(sign(dx)).negate())), vec3(1), covered)), wall)); hides.assign(hides.max(wall));
  If(covered.greaterThan(0.02), () => {
    const tc = float(5.8).sub(y).div(dy.max(1e-3)), cx = x.add(dx.mul(tc)), cs = s0.add(ds.mul(tc)), up = step(0.001, dy).mul(step(cx.abs(), 5.4)), tube = smoothstep(float(0.17).add(wide.mul(tc)), float(0.15).sub(wide.mul(tc)), cx.abs().sub(2.5).abs()).mul(smoothstep(1.7, 1.5, abs(fract(cs.div(8)).sub(0.2).mul(8)))).mul(float(0.16).div(wide.mul(tc).add(0.16)));
    light.assign(mix(light, vec3(0.2, 0.17, 0.13).add(vec3(1, 0.86, 0.62).mul(tube).mul(7)), up.mul(covered))); hides.assign(hides.max(up.mul(covered)));
  });
  // The road itself, with its lines, lit by sun, sky and lamps, and dark right under the thing that mirrors it.
  const down = smoothstep(wide, wide.negate(), dy), tr = y.div(dy.negate().max(0.004)), rx = x.add(dx.mul(tr)), rs = s0.add(ds.mul(tr)), onRoad = mix(float(1), step(rx.abs(), 6.1), bridge).mul(down), hit = p.add(d.mul(tr));
  const line = smoothstep(0.1, 0.06, rx.abs().sub(5.5).abs()).max(smoothstep(0.1, 0.06, rx.abs().sub(1.825).abs()).mul(step(fract(rs.div(9)), 0.34))).mul(bridge).mul(smoothstep(26, 8, tr)), ground = mix(mix(vec3(0.15, 0.145, 0.138), vec3(0.062, 0.061, 0.06), bridge), vec3(0.5), line).mul(now.soak.mul(-0.5).add(1));
  const near = smoothstep(0, 1.7, tr).mul(0.78).add(0.22), lit = ground.mul(day().add(sunOn(now.sun.y)).mul(covered.mul(-0.7).add(1)).add(roadLight(hit, vec3(0, 1, 0))));
  light.assign(mix(light, mix(lit.mul(near), sky.air.mul(0.12), smoothstep(40, 300, tr).mul(0.7)), onRoad)); hides.assign(hides.max(onRoad));
  // Other cars.
  const first = float(1e3).toVar();
  Loop(CARS, ({ i }: { i: N }) => {
    const c = midN.element(i), h = halfN.element(i), o = p.sub(c.xyz), inv = float(1).div(d.abs().max(1e-4)).mul(sign(d)), a = h.xyz.negate().sub(o).mul(inv), b = h.xyz.sub(o).mul(inv), lo = min(a, b), hi = max(a, b), t0 = max(max(lo.x, lo.y), lo.z), t1 = min(min(hi.x, hi.y), hi.z);
    If(t0.greaterThan(0.02).and(t1.greaterThan(t0)).and(t0.lessThan(first)), () => {
      first.assign(t0); const e = o.add(d.mul(t0)).div(h.xyz), up = e.y.mul(0.5).add(0.5), glass = smoothstep(0.5, 0.56, up).mul(smoothstep(0.96, 0.9, up)), roof = step(0.99, e.y), back = step(0.99, e.z), front = step(e.z, -0.99), lampAt = smoothstep(0.3, 0.12, up.sub(0.42).abs().mul(2)).mul(smoothstep(0.5, 0.62, e.x.abs())), low = smoothstep(0.22, 0.12, up);
      const own = tintN.element(i).xyz, col = mix(mix(own, vec3(0.012), glass.max(low)), own, roof).mul(day().mul(roof.mul(0.8).add(0.7)).add(sunOn(mix(side, now.sun.y, roof)).mul(0.7))).add(sky.air.mul(0.05));
      light.assign(col.add(vec3(1, 0.02, 0.01).mul(back).mul(lampAt).mul(c.w.mul(0.8).add(h.w.mul(6)))).add(vec3(1, 0.93, 0.8).mul(front).mul(lampAt).mul(c.w).mul(8))); hides.assign(1);
    });
  });
  If(sharp.and(lamps.greaterThan(0.5)).and(sky.lights.greaterThan(0.15)), () => {
    Loop(lampCount, ({ i }: { i: N }) => {
      const l = lampsN.element(i), way = l.xyz.sub(p), t = way.dot(d).max(0.01), off = way.sub(d.mul(t)).mul(vec3(0.6, 1.6, 1.6)).length(), size = soft.mul(t).mul(0.8).add(0.24);
      light.addAssign(vec3(1, 0.72, 0.44).mul(smoothstep(size, size.mul(0.4), off)).mul(float(0.24).div(size).pow(1.6)).mul(l.w).mul(sky.lights).mul(step(t, first)).mul(16));
    });
  });
  return vec4(light, hides);
});

/** How much of the light from the sky the cars take away from a point on the road beside and under them: 1 none. */
export const beside: N = Fn(([p]: [N]) => {
  const left = float(1).toVar();
  Loop(CARS, ({ i }: { i: N }) => { const c = midN.element(i), h = halfN.element(i), o = abs(p.sub(c.xyz)).sub(h.xyz.mul(vec3(0.93, 1, 0.96))), far = vec2(o.x.max(0), o.z.max(0)).length(), up = o.y.max(0); left.mulAssign(float(1).sub(exp(far.mul(-2.6)).mul(0.86).mul(exp(up.mul(-1.6))))); });
  return left;
});

/** The sky as a light, set once by the air of the world. */
let heaven: N = null; export const setHeaven = (h: N) => { heaven = h; };
/** What surrounds a car: the sky as a light, and before it everything that stands along the road. */
class Corridor extends (Node as any) {
  static get type() { return 'Corridor'; }
  constructor(private frame: Frame, private lamps = true) { super('vec3'); }
  setup(b: N) {
    const d = b.context.getUV(this, b), soft = b.context.getTextureLevel(this), f = this.frame, hit = follow(T3.positionWorld, d, float(soft), f.mid, f.lean, f.bridge, float(this.lamps ? 1 : 0), T3.fwidth(d).length()).toVar();
    // The sky is dimmed for the picture; what stands along the road already has its true brightness.
    return mix(heaven, hit.rgb.div(0.42), hit.a).add(hit.rgb.mul(0));
  }
}
export const surrounded = (frame: Frame = here, lamps = true): N => T3.nodeObject(new Corridor(frame, lamps));
void shared;
