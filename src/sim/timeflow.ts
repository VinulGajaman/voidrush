import { STEP } from './tuning';

const SLOW = 0.3, GLASS = 0.15;
const LONGEST = 1.2;
const EASE_IN = 0.12;
const EASE_OUT = 0.3;
const NEAR_EVERY = 10;
/** Seconds between two slow scenes at least, and after how long the next stunt gets one for certain. */
const SCENE_EVERY = 4, SCENE_LATEST = 13;
/** How likely each stunt is to be shown slowly. */
const CHANCE = { blend: 1, leap: 0.65, bigFlip: 0.6, flip: 0.35, roll: 0.35, dive: 0.35, swing: 0.25, wall: 0.2, vault: 0.18, slide: 0.12, glass: 1, water: 1, timber: 1, boulder: 1, bats: 0.8, zip: 0.4, rope: 0.4 };
export type Scene = keyof typeof CHANCE;

/**
 * Turns real time into simulation steps. Slow motion only makes the steps come slower,
 * so it can never change where a jump lands.
 */
export class TimeFlow {
  enabled = true;
  scale = 1;
  /** How far between the last two steps the picture is, 0 to 1. */
  blend = 0;
  private rest = 0;
  private clock = 0;
  private slowFrom = -99;
  private slowTo = -99;
  private nearAt = -99;
  private depth = SLOW;
  private sceneAt = 0;

  /** Returns how many steps to run now. `pace` slows everything down on top, whether slow motion is wanted or not. */
  advance(realSeconds: number, pace = 1): number {
    // After a freeze, carry on from here instead of jumping ahead.
    const dt = Math.min(Math.max(realSeconds, 0), 0.1);
    this.clock += dt;
    const into = Math.min(1, (this.clock - this.slowFrom) / EASE_IN);
    const out = Math.min(1, Math.max(0, (this.slowTo - this.clock) / EASE_OUT));
    const slow = Math.min(into, out);
    this.scale = (1 - (1 - this.depth) * slow * slow * (3 - 2 * slow)) * pace;
    this.rest += dt * this.scale;
    const steps = Math.floor(this.rest / STEP + 1e-9);
    this.rest = Math.max(0, this.rest - steps * STEP);
    this.blend = this.rest / STEP;
    return steps;
  }

  /** The next step has to wait: the picture stays exactly where the last one ended. */
  hold() { this.rest = STEP; this.blend = 1; }

  /** A slow scene, by chance: sometimes short, sometimes long and very slow, never two close together. */
  scene(what: Scene, seconds: number, random: () => number = Math.random) {
    const since = this.clock - this.sceneAt, glass = what === 'glass';
    // Breaking through a window is always worth it, and the slowest of all: that is what lets the eye follow the cracks.
    if (!this.enabled || (!glass && since < SCENE_EVERY) || (since < SCENE_LATEST && random() > CHANCE[what])) return false;
    this.sceneAt = this.clock;
    if (glass) this.slowTo = this.clock;
    this.slowDown('stunt', glass ? seconds : seconds * (0.75 + 0.5 * random()), glass ? GLASS : SLOW + 0.22 * random() ** 1.5);
    return true;
  }

  slowDown(why: 'stunt' | 'near' = 'stunt', seconds = LONGEST, depth = SLOW) {
    if (!this.enabled || this.clock < this.slowTo) return;
    if (why === 'near') {
      if (this.clock - this.nearAt < NEAR_EVERY) return;
      this.nearAt = this.clock;
    }
    this.depth = depth;
    this.slowFrom = this.clock;
    this.slowTo = this.clock + Math.min(seconds, LONGEST);
  }

  /** What the car does: long over a gap, slowest through glass and in a crash, a blink when it just gets past somebody. */
  drive(what: 'air' | 'glass' | 'wreck' | 'hit' | 'near') {
    if (!this.enabled) return; const [depth, seconds] = { air: [0.3, 2.3], glass: [0.14, 1.25], wreck: [0.2, 1.7], hit: [0.4, 0.45], near: [0.42, 0.45] }[what];
    if (what === 'near' || what === 'hit') { if (this.clock < this.slowTo || this.clock - this.nearAt < 7) return; this.nearAt = this.clock; }
    if (this.clock > this.slowTo) this.slowFrom = this.clock; this.depth = depth; this.slowTo = this.clock + seconds; this.sceneAt = this.clock;
  }

  /** Ease back to full speed now. */
  release() { this.slowTo = Math.min(this.slowTo, this.clock + EASE_OUT); }

  reset() { this.slowFrom = this.slowTo = this.nearAt = -99; this.sceneAt = this.clock; this.rest = 0; this.scale = 1; }
}
