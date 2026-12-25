import { Vector3 } from 'three/webgpu';

const d1 = new Vector3(), d2 = new Vector3(), r = new Vector3(), way = new Vector3();
const unit = (v: number) => Math.min(1, Math.max(0, v));

/** The shortest way from the line a-b to the line c-d; writes it to `out` and returns where on c-d it ends, 0 to 1. */
export function between(out: Vector3, a: Vector3, b: Vector3, c: Vector3, d: Vector3) {
  d1.copy(b).sub(a); d2.copy(d).sub(c); r.copy(a).sub(c);
  const A = d1.lengthSq(), E = d2.lengthSq(), f = d2.dot(r), k = d1.dot(r), B = d1.dot(d2), den = A * E - B * B;
  let s = den > 1e-9 ? unit((B * f - k * E) / den) : 0, t = (B * s + f) / E;
  if (t < 0) { t = 0; s = unit(-k / A); } else if (t > 1) { t = 1; s = unit((B - k) / A); }
  out.copy(d2).multiplyScalar(t).add(c).sub(d1.multiplyScalar(s)).sub(a);
  return t;
}

/** An arm as others feel it: forearm and hand, each a line with a thickness. */
export interface Limbs { elbow: Vector3; wrist: Vector3; tip: Vector3 }
export const limbs = (): Limbs => ({ elbow: new Vector3(), wrist: new Vector3(), tip: new Vector3() });
/** Half the thickness of a sleeve, and of a hand together with its fingers. */
export const SLEEVE = 0.05, HAND = 0.045;

/**
 * How far the hand of `b` has to move so that the two arms only touch. `last` remembers the side it was on:
 * an arm that meets another is pushed back the way it came and never slips through to the other side.
 */
export function apart(out: Vector3, a: Limbs, b: Limbs, last: Vector3) {
  out.set(0, 0, 0);
  let deepest = 0;
  const a4: [Vector3, Vector3, number][] = [[a.elbow, a.wrist, SLEEVE], [a.wrist, a.tip, HAND]], b4: [Vector3, Vector3, number][] = [[b.elbow, b.wrist, SLEEVE], [b.wrist, b.tip, HAND]];
  for (const [p, q, thick] of a4) b4.forEach(([u, v, wide], part) => {
    const t = between(way, p, q, u, v), l = way.length(), room = thick + wide;
    if (l >= room) return;
    if (l > 1e-4) way.divideScalar(l); else way.copy(last);
    const through = last.lengthSq() > 0.5 && way.dot(last) < -0.2;
    if (through) way.negate();
    // Near the elbow the wrist has to move further than the point that touches.
    const deep = (through ? room + l : room - l) / (part ? 1 : Math.max(0.35, t));
    if (deep > deepest) { deepest = deep; out.copy(way).multiplyScalar(Math.min(0.22, deep)); }
  });
  if (deepest > 0) last.copy(out).normalize(); else last.multiplyScalar(0.8);
  return deepest;
}
