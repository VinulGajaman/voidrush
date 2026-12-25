import { BoxGeometry, Float32BufferAttribute, type BufferGeometry } from 'three/webgpu';
import type { Art } from './assets';
import { lampHere } from './lamps';
import { Surface, T3, grey, noise, photo, plane, shared, type N } from './surface';
import { now } from './weather';
const { Fn, attribute, fract, mix, mrt, normalGeometry, positionGeometry, positionLocal, positionWorld, smoothstep, step, varying, vec2, vec3, vec4 } = T3;

export type Paint = [r: number, g: number, b: number, rough: number, metal: number, glow: number];
export const STEEL: Paint = [0.2, 0.21, 0.22, 0.5, 0.55, 0], DARK: Paint = [0.03, 0.032, 0.036, 0.75, 0.1, 0], YELLOW: Paint = [0.93, 0.5, 0.03, 0.5, 0, 0.16];
/** One painted block of a model. */
export function part(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, [r, g, b, rough, metal, glow]: Paint) {
  const geo = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), n = geo.attributes.position.count;
  geo.setAttribute('paint', new Float32BufferAttribute(Array.from({ length: n }, () => [r, g, b, rough]).flat(), 4));
  geo.setAttribute('extra', new Float32BufferAttribute(Array.from({ length: n }, () => [metal, glow]).flat(), 2));
  return geo as BufferGeometry;
}

/** How far a point has moved on the picture that belongs to a thing which itself was at `was` one picture ago. */
export const moverVelocity = (was: N) => mrt({ velocity: Fn(() => {
  const p = vec4(positionWorld, 1), q = was.mul(vec4(positionLocal, 1)), a = shared.now.mul(p), b = shared.before.mul(q);
  return vec3(a.xy.div(a.w).sub(b.xy.div(b.w)), shared.viewNow.mul(p).z.sub(shared.viewBefore.mul(q).z));
})() });

/** Painted metal whose scratches and dirt travel with the thing they are on. */
export function paintwork(art: Art, was: N) {
  const m = new Surface(), f = plane(positionGeometry, normalGeometry), paint = varying(attribute('paint', 'vec4')), extra = varying(attribute('extra', 'vec2'));
  const sheet = photo(art.maps.metal, f.uv, 2.4), spots = noise(f.uv.div(7)), runs = noise(vec2(f.uv.x.div(3), f.uv.y.div(30))), dirt = smoothstep(0.55, 0.95, spots.x.mul(0.5).add(runs.y.mul(0.5)));
  m.colorNode = mix(paint.rgb.mul(grey(sheet.color).mul(1.5).add(0.5)).mul(mix(0.75, 1.08, spots.z)), vec3(0.1, 0.065, 0.04), dirt.mul(0.55));
  m.roughnessNode = mix(paint.a, 0.9, dirt.mul(0.7)).mul(mix(1, 0.5, now.soak)); m.metalnessNode = extra.x.mul(dirt.oneMinus());
  // The warning lamps blink.
  m.emissiveNode = (m.colorNode as N).mul(lampHere()).add(paint.rgb.mul(extra.y).mul(mix(1, step(0.5, fract(shared.time.mul(1.6))).mul(1.6).add(0.1), step(1, extra.y))));
  m.mrtNode = moverVelocity(was);
  return m;
}
