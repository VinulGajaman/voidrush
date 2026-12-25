import { Vector3, Vector4 } from 'three/webgpu';
import { T3, noise, type N } from '../game/surface';
import { sky } from '../game/weather';
const { Fn, If, Loop, cameraPosition, float, max, normalize, reflect, saturate, smoothstep, uniform, uniformArray, vec2, vec3 } = T3;

/** The lamps above the road that are near, and the front and back lights of the cars around: place and strength, and colour. */
const LAMPS = 6, GLOWS = 12;
const lamps = Array.from({ length: LAMPS }, () => new Vector4(0, 0, 0, 0)), glows = Array.from({ length: GLOWS }, () => new Vector4(0, 0, 0, 0)), tints = Array.from({ length: GLOWS }, () => new Vector4(0, 0, 0, 0));
export const lampsN: N = uniformArray(lamps), glowsN: N = uniformArray(glows), tintsN: N = uniformArray(tints);
/** The headlights of the own car: between them, which way, and how bright. */
export const beam = { at: uniform(new Vector3(0, -1e4, 0)), way: uniform(new Vector3(0, 0, -1)), power: uniform(0) };
/** How much stands above the road here: 0 open sky, 1 inside a tunnel. */
export const covered = uniform(0);

let n = 0;
export const setLamp = (i: number, x: number, y: number, z: number, k: number) => { lamps[i]?.set(x, y, z, k); };
export const lampCount = LAMPS;
export const clearGlows = () => { n = 0; for (const g of glows) g.w = 0; };
export const glow = (p: Vector3, k: number, r: number, g: number, b: number) => { if (n < GLOWS && k > 0) { glows[n].set(p.x, p.y, p.z, k); tints[n].set(r, g, b, 0); n++; } };

/** Light of the headlights: a wide bright field on the road and a longer one ahead. */
export const headLight: N = Fn(([p, normal]: [N, N]) => {
  const sum = float(0).toVar();
  If(beam.power.greaterThan(0.01), () => {
    const way = p.sub(beam.at).toVar(), d = way.length().max(0.5), to = way.div(d), ahead = to.dot(beam.way);
    const across = to.x.mul(beam.way.z).sub(to.z.mul(beam.way.x)), up = to.y.sub(beam.way.y);
    const field = smoothstep(0.55, 0.05, across.abs()).mul(smoothstep(0.012, -0.03, up)).mul(smoothstep(-0.5, -0.02, up)), spot = smoothstep(0.965, 0.9995, ahead).mul(0.8);
    sum.assign(field.add(spot).mul(saturate(ahead.mul(4))).mul(saturate(normal.dot(to).negate()).mul(0.8).add(0.12)).mul(beam.power).mul(900).div(d.mul(d).add(60)));
  });
  return vec3(1, 0.95, 0.86).mul(sum);
});

/** Light of the road lamps and of all cars on something here, without its own colour. */
export const roadLight: N = Fn(([p, normal]: [N, N]) => {
  const sum = vec3(0).toVar();
  If(sky.lights.greaterThan(0.15), () => {
    Loop(LAMPS, ({ i }: { i: N }) => {
      const l = lampsN.element(i), way = l.xyz.sub(p), d2 = way.dot(way).add(1.5), to = way.div(d2.sqrt());
      sum.addAssign(vec3(1, 0.7, 0.4).mul(saturate(normal.dot(to)).add(0.05)).mul(smoothstep(0.1, 0.75, to.y)).mul(l.w).mul(105).div(d2));
    });
    sum.mulAssign(smoothstep(0.15, 0.75, sky.lights));
  });
  Loop(GLOWS, ({ i }: { i: N }) => {
    const l = glowsN.element(i), way = l.xyz.sub(p), d2 = way.dot(way).add(0.35), to = way.div(d2.sqrt());
    sum.addAssign(tintsN.element(i).xyz.mul(saturate(normal.dot(to)).add(0.1)).mul(l.w).div(d2));
  });
  return sum.add(headLight(p, normal));
});

/** The long wet streaks that lamps and car lights draw on a road in the rain. `gloss` 0 dull to 1 a mirror. */
export const streaks: N = Fn(([p, normal, gloss]: [N, N, N]) => {
  const sum = vec3(0).toVar();
  If(gloss.greaterThan(0.05), () => {
    const look = normalize(p.sub(cameraPosition)), r = reflect(look, normal).toVar(), flat = normalize(r.xz), broken = noise(p.xz.div(vec2(0.9, 5))).w.mul(0.8).add(0.45);
    const one = (at: N, k: N, tint: N, wide: number) => {
      const way = at.sub(p), d = way.length().max(0.3), to = way.div(d), side = flat.x.mul(to.z).sub(flat.y.mul(to.x)).abs(), front = smoothstep(0, 0.2, flat.dot(to.xz));
      // Narrow across, long toward the eyes: that is how a rough wet floor mirrors a light.
      const a = side.mul(d).div(wide), b = max(to.y.sub(r.y), 0).mul(3.1).add(max(r.y.sub(to.y), 0).mul(7));
      sum.addAssign(tint.mul(k).mul(front).mul(a.mul(a).negate().exp()).mul(b.mul(b).negate().exp()));
    };
    If(sky.lights.greaterThan(0.15), () => { Loop(LAMPS, ({ i }: { i: N }) => { const l = lampsN.element(i); one(l.xyz, l.w.mul(2.4).mul(sky.lights), vec3(1, 0.7, 0.4), 0.55); }); });
    Loop(GLOWS, ({ i }: { i: N }) => { const l = glowsN.element(i); one(l.xyz, l.w.min(9).mul(0.42), tintsN.element(i).xyz, 0.4); });
    sum.mulAssign(broken.mul(gloss));
  });
  return sum;
});
