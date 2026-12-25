import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { TURN, WRIST, settle, strain, swivel, wristOf, type Wrist } from '../src/game/anatomy';

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** A hand with its fingers along `fingers` and the palm to `palm`. */
const hand = (fingers: Vector3, palm: Vector3) => {
  const z = fingers.clone().normalize().negate(), y = palm.clone().negate().addScaledVector(z, palm.dot(z)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z));
};
const w = (): Wrist => ({ flex: 0, thumb: 0, turn: 0 }), deg = (r: number) => (r * 180) / Math.PI;
// Upper arm down, forearm straight ahead: the arm of a runner.
const S = V(0.2, 0, 0), E = V(0.2, -0.33, 0), W = V(0.2, -0.33, -0.25), L = [S, E, W].map((p) => V(-p.x, p.y, p.z));

describe('the arm as doctors measure it', () => {
  it('knows the handshake as the middle, palm down and palm up as its two sides, for both arms', () => {
    for (const [side, [s, e, wr]] of [[1, [S, E, W]], [-1, L]] as const) {
      expect(deg(wristOf(w(), s, e, wr, hand(V(0, 0, -1), V(-side, 0, 0)), side).turn)).toBeCloseTo(0);
      expect(deg(wristOf(w(), s, e, wr, hand(V(0, 0, -1), V(0, -1, 0)), side).turn)).toBeCloseTo(90);
      expect(deg(wristOf(w(), s, e, wr, hand(V(0, 0, -1), V(0, 1, 0)), side).turn)).toBeCloseTo(-90);
    }
  });
  it('tells bending, pushing back and leaning to the thumb apart', () => {
    const palmDown = V(0, -1, 0);
    expect(deg(wristOf(w(), S, E, W, hand(V(0, -1, -1), V(0, -1, 1)), 1).flex)).toBeCloseTo(45);
    expect(deg(wristOf(w(), S, E, W, hand(V(0, 1, -1), V(0, -1, -1)), 1).flex)).toBeCloseTo(-45);
    // The right thumb is on the left when the palm looks down.
    expect(deg(wristOf(w(), S, E, W, hand(V(-1, 0, -1), palmDown), 1).thumb)).toBeCloseTo(45);
    expect(deg(wristOf(w(), ...(L as [Vector3, Vector3, Vector3]), hand(V(1, 0, -1), palmDown), -1).thumb)).toBeCloseTo(45);
  });
  it('brings any hand back into what a wrist and a forearm can do, and leaves a natural one alone', () => {
    let seed = 1; const dice = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    for (let i = 0; i < 400; i++) {
      const side = i % 2 ? 1 : -1, [s, e, wr] = side > 0 ? [S, E, W] : L, h = hand(V(dice(), dice(), dice()), V(dice(), dice(), dice())), out = w();
      settle(h, s, e, wr, side);
      wristOf(out, s, e, wr, h, side);
      expect(strain(out)).toBeLessThan(1.02);
      expect(out.turn).toBeLessThan(TURN.down + 0.02); expect(out.turn).toBeGreaterThan(-TURN.up - 0.02);
      expect(out.thumb).toBeLessThan(WRIST.thumb + 0.26); expect(-out.thumb).toBeLessThan(WRIST.little + 0.26);
    }
    const good = hand(V(0, 0.1, -1), V(-1, -0.4, 0)), before = good.clone();
    expect(settle(good, S, E, W, 1)).toBe(0); expect(good.angleTo(before)).toBeLessThan(1e-6);
  });
  it('moves the elbow out when the hand is turned in, and never lifts it for nothing', () => {
    const wrist = V(0.12, -0.25, -0.42), chest = new Quaternion(), pole = V(0.35, -1, 0.3).normalize();
    const relaxed = swivel(S, wrist, hand(V(-0.1, 0.1, -1), V(-1, -0.5, 0)), pole, 1, chest, 0.33, 0.25, 0);
    expect(Math.abs(relaxed)).toBeLessThan(0.45);
    const turnedIn = swivel(S, wrist, hand(V(-1, 0, -0.35), V(0, -1, 0)), pole, 1, chest, 0.33, 0.25, 0);
    // Out to the right: against the clock around the line from shoulder to hand would be up over the body.
    const line = wrist.clone().sub(S).normalize(), out = pole.clone().applyAxisAngle(line, turnedIn);
    expect(out.x).toBeGreaterThan(pole.x + 0.2);
  });
});
