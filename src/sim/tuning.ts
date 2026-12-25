// Every number that decides how the movement feels. Metres, seconds, radians.
export const STEP = 1 / 120;

export const T = {
  gravity: 20,
  speedStart: 9.2,
  speedTop: 13,
  speedRampTime: 140,
  /** After that it creeps on: this much more in the end, most of it in the first minutes. */
  speedMore: 1.7, speedMoreTime: 260,
  accelerate: 6,
  brake: 5,
  stumbleKeeps: 0.65,

  steerSpeed: 5,
  steerGround: 45,
  steerAir: 16,

  standHeight: 1.8,
  lowHeight: 0.85,
  diveHeight: 0.6,
  halfWidth: 0.3,
  halfDepth: 0.3,
  footReach: 0.22,
  stepUp: 0.35,

  jumpHeight: 1.3,
  jumpEarly: 0.12,
  jumpLate: 0.1,

  slideTime: 1.2,
  slideJumpHeight: 0.85,
  slideJumpBoost: 1.35,
  rollTime: 0.78,

  vaultHeight: 1.2,
  clipWidth: 0.25,

  wallReach: 0.9,
  wallTime: 1.6,
  wallRise: 3.5,
  wallGravity: 5,
  wallKickUp: 6.6,
  wallKickSide: 5.5,

  climbHeight: 3.5,
  climbSpeed: 5.5,
  handReach: 2.0,
  hangTime: 3,
  hangSpeed: 1.3,
  mantleTime: 0.5,

  /** Down pressed closer to landing than this slides instead of diving. */
  diveNeeds: 0.22,

  barReach: 0.75,
  barLength: 1.15,
  barTurns: 3,
  barTime: 4,

  /** Steeper than this downhill the feet slip and the runner slides. */
  slipSlope: 0.38,
  slopeSpeed: 1.3,
  zipReach: 0.6,
  zipSpeed: 1.2,
  ropeTime: 6,

  /** Furthest from the middle the runner can get: the railings. */
  edge: 5.15,

  /** Least air time left for a flip, how long one takes at most, and the last safe moment on a high drop. */
  flipNeeds: 0.4,
  flipTime: 0.75,
  flipLatest: 0.35,
  flipDrop: 5,
  heavyDrop: 5,
  deadlyDrop: 15,

  leapZone: 5,
} as const;

export const jumpSpeed = (height: number) => Math.sqrt(2 * T.gravity * height);

/** The speed the runner settles at after `t` seconds of running. */
export const cruiseAt = (t: number) =>
  T.speedStart + (T.speedTop - T.speedStart) * Math.min(1, t / T.speedRampTime) + T.speedMore * (1 - Math.exp(-Math.max(0, t - T.speedRampTime) / T.speedMoreTime));

/** How hard the run has become after `t` seconds: 0 in the first minute, then slowly toward 1. */
export const hardAt = (t: number) => 1 - Math.exp(-Math.max(0, t - 60) / 240);
