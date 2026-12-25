import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three/webgpu';
import { Hold, rimOf, fieldOf } from '../src/car/hold';
import { strain, wristOf, type Wrist } from '../src/game/anatomy';
import { clear, wristAt } from '../src/game/grasp';

// @ts-expect-error node is only there in tests
const { readFileSync } = await import('node:fs');
const b = readFileSync('public/art/wheel.bin'), data: ArrayBuffer = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), DEG = Math.PI / 180;
const make = () => { const list = [-1, 1].map((side) => { const f = fieldOf(data); return new Hold(side as -1 | 1, f, rimOf(f)); }); return list; };
/** The arm of a driver: shoulder where the seat puts it, elbow low and outside. */
const arm = (side: number) => ({ shoulder: new Vector3(-0.324 + 0.19 * side, 0.55, -0.05), elbow: new Vector3(-0.324 + 0.24 * side, 0.34, -0.27) });
const turnOf = (h: Hold) => { const z = h.fingers.clone().negate(), y = h.palm.clone().negate(), x = new Vector3().crossVectors(y, z); const m = [x, y, z]; const t = x.x + y.y + z.z, s = Math.sqrt(Math.max(1e-9, t + 1)) * 2; return t > -0.99 ? new Quaternion((m[1].z - m[2].y) / s, (m[2].x - m[0].z) / s, (m[0].y - m[1].x) / s, s / 4) : new Quaternion(); };

describe('hands on the steering wheel', () => {
  it('finds the rim on the real shape', () => {
    const f = fieldOf(data), rim = rimOf(f); expect(rim.length).toBeGreaterThan(40);
    for (const [x, y] of rim) expect(clear(f, new Vector3(x, y, 0.003))).toBeLessThan(-0.003);
  });
  it('keeps both wrists at ease straight ahead, with the rim slantwise in the palm', () => {
    const hands = make(); for (let i = 0; i < 240; i++) for (const h of hands) { const a = arm(h.side); h.update(a.shoulder, a.elbow, 0, 1 / 60, hands[h.side < 0 ? 1 : 0]); }
    for (const h of hands) {
      const a = arm(h.side), q = turnOf(h), w: Wrist = { flex: 0, thumb: 0, turn: 0 }, wrist = wristAt(new Vector3(), h.field.at, h.field.r, q); wristOf(w, a.shoulder, a.elbow, wrist, q, h.side);
      expect(strain(w)).toBeLessThan(0.75); expect(h.slope / DEG).toBeGreaterThan(20); expect(h.field.r).toBeGreaterThan(0.011); expect(h.field.r).toBeLessThan(0.026);
    }
    expect(hands[0].field.at.x).toBeLessThan(-0.45); expect(hands[1].field.at.x).toBeGreaterThan(-0.21);
  });
  it('glides through every turn of the wheel, and never lets go with both hands', () => {
    const hands = make(), was = [new Vector3(), new Vector3()], turned = [new Vector3(), new Vector3()]; let slid = 0, wheel = 0;
    for (let i = 0; i < 1800; i++) {
      const dt = 1 / 60; wheel = 1.25 * Math.sin(i * dt * 1.4);
      hands.forEach((h, n) => {
        const a = arm(h.side); h.update(a.shoulder, a.elbow, wheel, dt, hands[1 - n]);
        if (i > 30) { expect(h.field.at.distanceTo(was[n])).toBeLessThan(0.02); expect(h.palm.angleTo(turned[n])).toBeLessThan(0.16); }
        was[n].copy(h.field.at); turned[n].copy(h.palm); expect(Number.isFinite(h.field.r)).toBe(true);
      });
      if (hands[0].sliding || hands[1].sliding) slid++; expect(hands[0].sliding && hands[1].sliding).toBe(false);
    }
    expect(slid).toBeGreaterThan(5);
    for (let i = 0; i < 180; i++) hands.forEach((h, n) => { const a = arm(h.side); h.update(a.shoulder, a.elbow, 0, 1 / 60, hands[1 - n]); });
    for (const h of hands) expect(Math.abs(h.place - 0.3)).toBeLessThan(0.45);
  });
});
