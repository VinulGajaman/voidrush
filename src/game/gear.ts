import { Quaternion, Vector3 } from 'three/webgpu';
import type { Limb } from './limbs';

/**
 * Everything that hangs on the guard has a weight of its own: plates, pads, pouches and the pack come late when he starts, bounce when a
 * foot hits the ground and swing on when he stops. Each hangs on one joint by a stiff strap. The joints are made by blender/gear.py.
 */
interface Part {
  name: string; on: string;
  /** From where it hangs to its middle. */
  lever: Vector3;
  /** How tight the strap is (turns a second, times 2 pi), how quickly it comes to rest, and how far it can turn, in radians. */
  tight: number; damp: number; most: number;
  /** The way that is free for it, away from the body. */
  away: Vector3;
  w: Vector3; dw: Vector3; at: Vector3; v: Vector3; a: Vector3; fresh: boolean;
}
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), { min, max, exp } = Math;
type Kind = [on: string, lever: [number, number, number], tight: number, damp: number, most: number, away: [number, number, number]];
/** x right, y up, z back; given for the right side. */
const KINDS: Record<string, Kind> = {
  gFront: ['chest', [0, -0.2, -0.03], 24, 0.32, 0.075, [0, 0, -1]], gBack: ['chest', [0, -0.18, 0.05], 19, 0.26, 0.11, [0, 0, 1]],
  gPadR: ['upperR', [0.06, -0.09, 0], 27, 0.3, 0.14, [1, 0, 0]], gForeR: ['foreR', [0.05, -0.06, -0.04], 36, 0.4, 0.05, [1, 0, 0]],
  gThighR: ['thighR', [0.01, -0.1, -0.03], 27, 0.3, 0.09, [0, 0, -1]], gKneeR: ['shinR', [0, -0.05, -0.02], 34, 0.36, 0.08, [0, 0, -1]], gShinR: ['shinR', [0, -0.15, -0.01], 34, 0.36, 0.045, [0, 0, -1]],
  gBag1R: ['thighR', [0.01, -0.09, 0], 17, 0.17, 0.34, [0.6, 0, -0.8]], gBag2R: ['thighR', [0.02, -0.1, 0], 15, 0.16, 0.36, [1, 0, 0]], gHipR: ['pelvis', [0.02, -0.07, 0], 18, 0.18, 0.32, [1, 0, 0]],
  gBag1L: ['thighL', [-0.01, -0.09, 0], 17, 0.17, 0.34, [-0.7, 0, -0.7]], gBag2L: ['thighL', [-0.01, -0.09, 0], 16, 0.16, 0.34, [-1, 0, 0]], gBag3L: ['thighL', [-0.01, -0.09, 0], 18, 0.17, 0.34, [-1, 0, 0.3]],
};
for (const [n, k] of Object.entries(KINDS)) if (/^g(Pad|Fore|Thigh|Knee|Shin)R$/.test(n)) KINDS[n.slice(0, -1) + 'L'] = [k[0].slice(0, -1) + 'L', [-k[1][0], k[1][1], k[1][2]], k[2] * 1.07, k[3], k[4], [-k[5][0], k[5][1], k[5][2]]];

export class Gear {
  readonly parts: Part[] = [];
  private q = new Quaternion(); private r = new Quaternion(); private p = V(); private b = V(); private c = V(); private s = V(); private back = new Quaternion();
  constructor(private limb: Limb) {
    for (const [name, [on, lever, tight, damp, most, away]] of Object.entries(KINDS)) if (limb.bones.has(name))
      this.parts.push({ name, on, lever: V(...lever), tight, damp, most, away: V(...away).normalize(), w: V(), dw: V(), at: V(), v: V(), a: V(), fresh: true });
  }
  /** After he was put somewhere else. */
  reset() { for (const p of this.parts) { p.fresh = true; p.w.set(0, 0, 0); p.dw.set(0, 0, 0); } }
  /** `shift` is how far the whole world was moved since last time, along z. */
  update(dt: number, shift = 0) {
    const { limb, q, r, b, c, s, back } = this;
    for (const o of this.parts) {
      const joint = limb.bones.get(o.on)!.matrixWorld; joint.decompose(this.p, q, s); back.copy(q).invert();
      b.copy(limb.rest.get(o.name)!).sub(limb.rest.get(o.on)!).applyQuaternion(q).add(this.p);
      if (o.fresh || dt <= 0) { if (o.fresh) { o.at.copy(b); o.v.set(0, 0, 0); o.a.set(0, 0, 0); if (dt > 0) o.fresh = false; } }
      else {
        o.at.z += shift; c.copy(b).sub(o.at).divideScalar(dt); if (c.length() > 45) c.copy(o.v);
        // How hard the strap is pulled. A joint that stops dead does so within a few hundredths of a second.
        s.copy(c).sub(o.v).divideScalar(max(dt, 1 / 120)); if (s.length() > 55) s.setLength(55); o.a.lerp(s, 1 - exp(-45 * dt)); o.v.copy(c); o.at.copy(b);
        // What it feels: its own weight and the pull, both seen from the body.
        c.copy(o.a).negate().setY(-o.a.y - 9.81).applyQuaternion(back); const l2 = o.lever.lengthSq(), torque = s.crossVectors(o.lever, c).multiplyScalar(0.55 / l2);
        const n = max(1, Math.ceil(dt * 240)), h = dt / n, k = o.tight * o.tight, d = 2 * o.damp * o.tight;
        for (let i = 0; i < n; i++) { o.dw.addScaledVector(torque, h).addScaledVector(o.w, -k * h).multiplyScalar(exp(-d * h)); o.w.addScaledVector(o.dw, h); }
        const far = o.w.length(); if (far > o.most) { o.w.multiplyScalar(o.most / far); const out = o.dw.dot(o.w) / (o.most * o.most); if (out > 0) o.dw.addScaledVector(o.w, -1.3 * out); }
        // Inward the body is in the way: it lies against it.
        c.crossVectors(o.w, o.lever); const inward = -c.dot(o.away); if (inward > 0) { const hinge = s.crossVectors(o.lever, o.away); const lies = o.w.dot(hinge) / hinge.lengthSq(); if (lies < 0) { o.w.addScaledVector(hinge, -lies * 0.85); const v = o.dw.dot(hinge) / hinge.lengthSq(); if (v < 0) o.dw.addScaledVector(hinge, -1.35 * v); } }
      }
      const a = o.w.length(); r.identity(); if (a > 1e-5) r.setFromAxisAngle(c.copy(o.w).divideScalar(a), min(a, o.most));
      limb.set(o.name, b, q.multiply(r));
    }
  }
}
