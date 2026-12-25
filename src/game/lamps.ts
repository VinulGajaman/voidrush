import { Vector3, Vector4 } from 'three/webgpu';
import type { Course } from '../sim/course';
import { INNER, dress, isRoof, openPart } from './dressing';
import { T3, type N } from './surface';
import { sky } from './weather';
const { Fn, If, Loop, normalWorld, positionWorld, saturate, smoothstep, uniform, uniformArray, vec3 } = T3;

const NEAR = 6;
/** The nearest lamps: place, and how bright. */
const near = Array.from({ length: NEAR }, () => new Vector4(0, 0, 0, 0)), nodes: N = uniformArray(near).setGroup(T3.renderGroup);
export const WARM = [1, 0.74, 0.44] as const;
/** How high a lamp hangs above its roof. */
export const HIGH = 3.7;

/** One lamp on a roof: `s` along the way, the side it stands on, the height of the roof. */
export interface Lamp { side: number; s: number; y: number; x?: number; h?: number; k?: number }
/** Other places have other lamps: they say where. */
export const lamps: { of: (course: Course) => Lamp[] } = { of: (course) => lampsOf(course) };
const known = new WeakMap<object, Lamp[]>();
/** Lamps stand beside the way, in turns left and right, wherever nothing else stands. */
export function lampsOf(course: Course): Lamp[] {
  let list = known.get(course.boxes);
  if (list) return list;
  known.set(course.boxes, (list = []));
  const roofs = course.boxes.filter(isRoof), things = dress(course), blocks = course.boxes.filter((b) => b.look !== 'floor' && !b.ramp);
  for (const roof of roofs) {
    const [a, e] = openPart(roof, roofs);
    let side = Math.round(roof.s0) % 2 ? 1 : -1;
    for (let at = a + 2.2; at < e - 1; at += 11, side = -side) for (const shift of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const s = at + shift, x = side * (INNER + 0.45);
      if (s > e - 1 || things.some((t) => t.prop !== 'railing' && t.x * side > 0 && Math.abs(t.s - s) < 0.95)) continue;
      if (blocks.some((b) => b.x0 < Math.max(x, x - side * 1.3) + 0.2 && b.x1 > Math.min(x, x - side * 1.3) - 0.2 && b.s0 < s + 0.4 && b.s1 > s - 0.4 && b.y1 > roof.y1 && b.y0 < roof.y1 + HIGH + 0.3)) continue;
      list.push({ side, s, y: roof.y1 });
      break;
    }
  }
  return list;
}
/** Picks the lamps that matter from here. Each fades in before it is needed, so that no light ever jumps on. */
export function placeLamps(course: Course, s: number, originS: number) {
  const list = lamps.of(course).filter((l) => l.s > s - 9 && l.s < s + 46);
  for (let i = 0; i < NEAR; i++) {
    const l = list[i];
    if (!l) { near[i].w = 0; continue; }
    const ahead = l.s - s;
    near[i].set(l.x ?? l.side * (INNER - 0.7), l.y + (l.h ?? HIGH - 0.12), originS - l.s, (l.k ?? 1) * Math.min(1, (46 - ahead) / 12, (ahead + 9) / 3, Math.max(0, (list[NEAR]?.s ?? Infinity) - l.s) / 4));
  }
}

/** The lamp of the rally bike: where it is, which way it shines, how bright. */
export const headlamp = { at: uniform(new Vector3(0, -1e4, 0)), way: uniform(new Vector3(0, 0, -1)), power: uniform(0) };
for (const u of Object.values(headlamp)) (u as N).setGroup(T3.renderGroup);
/** Light of the lamps on a surface. Without a direction: on something small that floats in the air. */
export const lampLight: N = Fn(([p, n, some]: [N, N, N]) => {
  const sum = vec3(0).toVar();
  If(sky.lights.greaterThan(0.2), () => {
    Loop(NEAR, ({ i }: { i: N }) => {
      const l = nodes.element(i), way = l.xyz.sub(p), d2 = way.dot(way).add(0.6), to = way.div(d2.sqrt());
      // A shade keeps the light from going up.
      const cone = smoothstep(0.1, 0.72, to.y), facing = saturate(n.dot(to)).add(some);
      sum.addAssign(facing.mul(cone).mul(l.w).div(d2));
    });
    sum.assign(vec3(...WARM).mul(sum.x).mul(34).mul(smoothstep(0.2, 0.8, sky.lights)));
    If(headlamp.power.greaterThan(0.01), () => {
      const way = p.sub(headlamp.at).toVar(), d2 = way.dot(way), to = way.div(d2.sqrt()), ahead = to.dot(headlamp.way), cone = smoothstep(0.66, 0.94, ahead).mul(0.3).add(smoothstep(0.93, 0.995, ahead));
      sum.addAssign(vec3(1, 0.96, 0.88).mul(cone).mul(saturate(n.dot(to).negate()).mul(0.75).add(0.25)).mul(headlamp.power).mul(115).div(d2.add(38)));
    });
  });
  return sum;
});
export const lampHere = (): N => lampLight(positionWorld, normalWorld, T3.float(0));
