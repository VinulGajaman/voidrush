/**
 * How a running person's legs work, from slow running to a full sprint. Numbers after studies of sprinters: the foot is on the ground
 * for less than a tenth of a second at full speed, the body flies freely in between, the heel comes up to the seat, the thigh swings up
 * to the height of the hip, and the foot lands under the body with its ball first. All angles in radians, lengths in metres.
 * Seen from the side: `f` is forward, `h` is up, measured from the point on the ground under the hips.
 */
export const THIGH = 0.4155, SHIN = 0.416;
/** From the ball of the foot to the ankle when the foot stands flat, and the sole under the ball. */
export const FOOT = { back: 0.124, up: 0.068, sole: 0.03 };
const { sin, cos, sqrt, min, max, PI, acos, atan2 } = Math, RAD = PI / 180, G = 9.81;
const clamp = (v: number, a: number, b: number) => min(b, max(a, v)), smooth = (k: number) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

/** Length of a double step at `v` metres per second. Sprinters take quick steps from the start, and longer ones as they get faster. */
export const strideLength = (v: number) => (2 * max(v, 0.6)) / (3.35 + 0.115 * v);
/** How far the body travels over one foot, and how far in front of the hips it lands. Who speeds up pushes further behind. */
export const contact = (v: number, drive = 0) => { const all = min(clamp(0.7 + 0.005 * v, 0.7, 0.745), 0.46 * strideLength(v)); return { all, ahead: all * (0.49 - 0.2 * drive) }; };
/** The part of a double step in which one foot stands. */
export const duty = (v: number, drive = 0) => contact(v, drive).all / strideLength(v);

/** From the ball to the ankle when the heel is lifted by `pitch`. */
export const ankleOver = (pitch: number) => ({ f: -FOOT.back * cos(pitch) + FOOT.up * sin(pitch), h: FOOT.back * sin(pitch) + FOOT.up * cos(pitch) });
/** The lift of the heel while the foot stands, `q` from landing (0) to pushing off (1). */
export function heel(v: number, q: number) {
  const land = clamp((v - 5) * 2.4, -9, 9) * RAD;
  return land * max(0, 1 - q / 0.3) + 2 * RAD * smooth(q / 0.3) + 64 * RAD * smooth((q - 0.42) / 0.66) ** 1.2 / smooth(0.58 / 0.66) ** 1.2;
}
/** Thigh (forward is positive) and bend of the knee that bring the ankle to a place seen from the hip; `h` is negative below it. */
export function fold(f: number, h: number) {
  const far = clamp(sqrt(f * f + h * h), 0.2, THIGH + SHIN - 0.002), knee = PI - acos(clamp((THIGH * THIGH + SHIN * SHIN - far * far) / (2 * THIGH * SHIN), -1, 1));
  return { thigh: atan2(f, -h) + acos(clamp((THIGH * THIGH + far * far - SHIN * SHIN) / (2 * THIGH * far), -1, 1)), knee };
}

/** How high the hips are carried: just so low that the knee is still bent by 25 degrees when the foot lands or leaves. Sprinters never push it straight, and a straight leg would have to snap. */
export function hipHeight(v: number, drive = 0) {
  const c = contact(v, drive), reach = sqrt(THIGH ** 2 + SHIN ** 2 + 2 * THIGH * SHIN * cos(25 * RAD));
  const over = (ball: number, pitch: number) => { const a = ankleOver(pitch), f = ball + a.f; return sqrt(max(0.01, reach * reach - f * f)) + a.h + FOOT.sole; };
  return min(over(c.ahead, heel(v, 0)), over(c.ahead - c.all, heel(v, 1)));
}
/** The hips fly in a true throw while no foot stands and sink into the standing leg in between. `u` runs from 0 to 1 over one step, 0 when a foot lands. */
export function bounce(v: number, u: number, drive = 0) {
  const step = strideLength(v) / 2 / max(v, 0.5), stand = min(step * 0.98, contact(v, drive).all / max(v, 0.5)), fly = step - stand, speed = (G * fly) / 2, t = u * step;
  if (t < stand) return -(speed * stand / PI) * sin((PI * t) / stand);
  const s = t - stand; return speed * s - (G * s * s) / 2;
}

export interface Leg { thigh: number; knee: number; pitch: number; stands: boolean; /** Ball of the foot. */ f: number; h: number; toe: number }
export const leg = (): Leg => ({ thigh: 0, knee: 0, pitch: 0, stands: false, f: 0, h: 0, toe: 0 });
const KEYS = [0, 0.09, 0.24, 0.45, 0.68, 0.86, 1], table = new Float64Array(7), slopes = new Float64Array(7);
/** A curve through seven values without overshooting. */
function through(q: number, list: ArrayLike<number>, from: number, to: number) {
  for (let i = 0; i < 7; i++) table[i] = list[i];
  const d = (i: number) => (table[i + 1] - table[i]) / (KEYS[i + 1] - KEYS[i]);
  slopes[0] = from; slopes[6] = to;
  for (let i = 1; i < 6; i++) { const a = d(i - 1), b = d(i); slopes[i] = a * b <= 0 ? 0 : (2 * a * b) / (a + b) * 1.08; }
  let i = 0; while (i < 5 && q > KEYS[i + 1]) i++;
  const w = KEYS[i + 1] - KEYS[i], t = (q - KEYS[i]) / w, t2 = t * t, t3 = t2 * t;
  return table[i] * (2 * t3 - 3 * t2 + 1) + slopes[i] * w * (t3 - 2 * t2 + t) + table[i + 1] * (3 * t2 - 2 * t3) + slopes[i + 1] * w * (t3 - t2);
}

/** The leg at `p`, 0 to 1 over a double step, 0 when this foot lands. `hips` is the height of the hips over the ground now. */
export function legAt(out: Leg, v: number, p: number, hips: number, drive = 0): Leg {
  p -= Math.floor(p);
  const c = contact(v, drive), d = c.all / strideLength(v);
  const standing = (q: number, h: number) => { const pitch = heel(v, q), a = ankleOver(pitch), f = c.ahead - c.all * q, k = fold(f + a.f, FOOT.sole + a.h - h); return { ...k, pitch, f }; };
  if (p <= d) {
    const q = p / d, k = standing(q, hips);
    out.thigh = k.thigh; out.knee = k.knee; out.pitch = k.pitch; out.f = k.f; out.h = FOOT.sole; out.stands = true;
    out.toe = min(k.pitch, 0);
    return out;
  }
  const q = (p - d) / (1 - d), base = hipHeight(v, drive), e = 0.02;
  // The swing begins and ends exactly as the standing leg does, in place and in speed.
  const o = standing(1, base), o0 = standing(1 - e, base), l = standing(0, base), l1 = standing(e, base), k = (d / (1 - d)) / 1;
  const speed = (a: number, b: number) => clamp((b - a) / (e * k), -9, 9);
  const top = clamp(38 + 3.6 * v + 6 * drive, 42, 80) * RAD, bend = clamp(88 + 4.4 * v, 94, 127) * RAD;
  out.thigh = through(q, [o.thigh, o.thigh - 0.035, -7 * RAD, 0.52 * top, top, 0.5 * (top + l.thigh) + 0.06, l.thigh], speed(o0.thigh, o.thigh), speed(l.thigh, l1.thigh));
  out.knee = through(q, [o.knee, o.knee + 0.32, 0.75 * bend, bend, 0.7 * bend, 0.42 * bend * 0.6 + 0.3 * l.knee, l.knee], speed(o0.knee, o.knee), speed(l.knee, l1.knee));
  // The foot hangs loosely behind, then the toes come up, and it lands almost flat.
  const sole = (w: { thigh: number; knee: number; pitch: number }) => w.pitch + (w.thigh - w.knee), flex = through(q, [sole(o), sole(o) + 0.05, 14 * RAD, 5 * RAD, 4 * RAD, 0.6 * sole(l), sole(l)], 0, 0);
  const shin = out.thigh - out.knee;
  out.pitch = -shin + flex; out.stands = false; out.toe = out.pitch - 0.12;
  const a = ankleOver(out.pitch);
  out.f = THIGH * sin(out.thigh) + SHIN * sin(shin) - a.f; out.h = hips - THIGH * cos(out.thigh) - SHIN * cos(shin) - a.h;
  return out;
}
