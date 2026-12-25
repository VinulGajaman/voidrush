// The wrecking ball: a real pendulum. It is let go, swings through its lowest point where the wall stands, loses speed there and swings on.

/** Length of its cable, how far back it is pulled, and the direction it swings in, seen from above. */
export const CABLE = 12, PULLED = 0.92, ACROSS = 0.7;
/** Swing speed for small angles, and how much of it is left behind the wall. */
const OMEGA = Math.sqrt(9.81 / CABLE), LEFT = 0.52;
/** Big swings are a little slower than small ones. */
const WIDE = 1 + PULLED ** 2 / 16;
/** Seconds from letting go to the wall. */
export const TO_WALL = (Math.PI / 2 / OMEGA) * WIDE;
/** The wall breaks this long before the runner is there. */
export const LEAD = 1.2;

/** Angle of the cable `t` seconds after letting go; negative before the wall. */
export function ballAngle(t: number) {
  if (t <= 0) return -PULLED;
  if (t < TO_WALL) return -PULLED * Math.cos((OMEGA / WIDE) * t);
  const after = t - TO_WALL;
  return PULLED * LEFT * Math.sin(OMEGA * after) * Math.exp(-0.05 * after);
}
/** Where the ball is, measured from its lowest point: across, up and along the course. `side` is where it comes from. */
export function ballAt(t: number, side: number) {
  const a = ballAngle(t), out = Math.sin(a) * CABLE;
  return { x: -side * Math.sin(ACROSS) * out, y: CABLE * (1 - Math.cos(a)), s: Math.cos(ACROSS) * out };
}
