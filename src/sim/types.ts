// The language shared by the course, the runner and the drawing code.
// Axes: x right, y up, s forward, all in metres.

import type { Road } from '../car/road';
import type { Route } from '../wing/route';
import type { Track } from '../bike/track';
import type { BikeSound } from '../bike/moto';

/** Things to run on that are a stunt of their own: a fallen billboard, a bridge that breaks, a train, a steel girder, what is left of a roof. */
export type Stunt = 'panel' | 'plank' | 'train' | 'girder' | 'slab';

/** A solid block. Its top can be stood on. */
export interface Box {
  x0: number; x1: number;
  y0: number; y1: number;
  s0: number; s1: number;
  /** Its left and right faces can be run along. */
  run?: boolean;
  /** Its front face can be climbed and its top front edge can be held. */
  climb?: boolean;
  /** The top is a slope: it rises by this much from the near to the far end, or falls when negative. `y1` is its highest point. */
  ramp?: number;
  /** Only a hint for drawing. */
  look?: 'floor' | 'wall' | 'prop' | 'beam' | 'ceiling' | 'table' | Stunt | 'gate' | 'gantry' | 'bricks';
  /** What it is in the forest, for drawing. */
  as?: 'log' | 'hollow' | 'roots' | 'cave' | 'stone' | 'timber' | 'boulder';
  /** It moves forward at this speed and takes whoever stands on it along: the roof of a train. */
  moves?: number;
  /** So narrow that the feet look for its middle by themselves. */
  thin?: boolean;
  /** Belongs to the inside of a building. */
  room?: boolean;
  /** Part of the passage between the worlds, which is drawn by itself: seen from the world one leaves or from the one one comes into. */
  pass?: 'in' | 'out';
}
/** Height of the top of a box at `s`. */
export function topAt(b: Box, s: number) {
  if (!b.ramp) return b.y1;
  const k = Math.min(1, Math.max(0, (s - b.s0) / (b.s1 - b.s0)));
  return b.ramp > 0 ? b.y1 - b.ramp * (1 - k) : b.y1 + b.ramp * k;
}

/** A horizontal bar to swing on, lying along x. With `rope` it is a rope of that length hanging from there instead. */
export interface Bar { x0: number; x1: number; y: number; s: number; rope?: number }
/** A cable to slide down, hanging by the hands. */
export interface Zip {
  x: number; s0: number; y0: number; s1: number; y1: number;
  /** How far it hangs down in the middle; 0.9 m if not given. */
  sag?: number;
  /** Not a cable but a handle under a helicopter that flies this way. */
  heli?: boolean;
}
/** A pane of glass that breaks when the runner goes through it. */
export interface Pane { x0: number; x1: number; y0: number; y1: number; s: number }

/** A roof edge at `s` where a jump becomes the big building leap. */
export interface Leap { x0: number; x1: number; y: number; s: number }

/** An opening that can be dived through. */
export interface DiveGap { x0: number; x1: number; y0: number; y1: number; s0: number; s1: number }

export interface Solids {
  readonly boxes: readonly Box[];
  readonly bars: readonly Bar[];
  readonly leaps: readonly Leap[];
  readonly dives: readonly DiveGap[];
  readonly zips?: readonly Zip[];
  readonly panes?: readonly Pane[];
  readonly rides?: readonly Ride[];
  readonly soars?: readonly Soar[];
  readonly tracks?: readonly Dirt[];
}

/** One line of the solution of a piece, followed by the automatic player. */
export interface Cue {
  s: number;
  /** Steer to this x from here on. */
  x?: number;
  press?: 'jump' | 'down';
  /** Press jump this long before landing, to flip. */
  flip?: number;
  /** Move to this x while hanging, before pulling up. */
  hangX?: number;
  /** Go all the way round the next bar. */
  circle?: boolean;
}

export interface Piece extends Solids {
  name: string;
  length: number;
  /** Height of the exit relative to the entry. */
  rise: number;
  difficulty: number;
  cues: readonly Cue[];
  /** A road to drive on, with this number to make it from. */
  road?: Road;
  /** A flight from a very high window down between the houses. */
  route?: Route;
  /** A dirt track for the rally bike. */
  track?: Track;
}

/** A road with a car waiting at its beginning. */
export interface Ride { road: Road; s0: number; y0: number; used: boolean }
/** A flight in the wingsuit and where it begins; `used` as soon as the feet have left the edge. */
export interface Soar { route: Route; s0: number; y0: number; used: boolean }
/** A dirt track with a bike standing at its beginning. */
export interface Dirt { track: Track; s0: number; y0: number; used: boolean }

export interface Input {
  /** -1 left to 1 right. */
  steer: number;
  /** True for the one step in which the key went down. */
  jump: boolean;
  down: boolean;
  /** True while held. */
  up: boolean;
}

export type Mode =
  | 'run' | 'air' | 'slide' | 'roll' | 'vault' | 'wall'
  | 'climb' | 'hang' | 'mantle' | 'swing' | 'zip' | 'car' | 'fly' | 'bike' | 'dead';

export type FlipKind = 'front' | 'back' | 'left' | 'right';
export type JumpKind = 'run' | 'slide' | 'dive' | 'wall' | 'bar' | 'leap';

export type SimEvent =
  | { type: 'jump'; kind: JumpKind; quality: number }
  /** `time` is how long the turn takes; `roll` means a landing roll finishes it. */
  | { type: 'flip'; kind: FlipKind; time: number; roll: boolean; big: boolean }
  | { type: 'land'; drop: number; heavy: boolean; roll: boolean }
  | { type: 'step'; foot: 0 | 1 }
  | { type: 'stumble' }
  | { type: 'slide' | 'vault' | 'climb' | 'grab' | 'mantle' | 'swing' | 'circle' | 'slip' | 'near' | 'zip' | 'rope' | 'heli' | 'wreck' }
  /** The pane at `s` broke where the runner went through it. */
  | { type: Stunt }
  | { type: 'glass'; x: number; y: number; s: number }
  | { type: 'wall'; side: -1 | 1 }
  /** Everything that happens with the car; the place counts from the beginning of the road, z backward. */
  | { type: 'car'; what: CarSound; k: number; x: number; y: number; z: number }
  /** Everything that happens in the wingsuit, at its place in the world. */
  | { type: 'wing'; what: WingSound; k: number; x: number; y: number; s: number }
  /** Everything that happens on the bike, at its place in the world. */
  | { type: 'bike'; what: BikeSound; k: number; x: number; y: number; s: number }
  | { type: 'dead'; cause: Death };

export type WingSound = 'off' | 'spread' | 'near' | 'glass' | 'lift' | 'hit' | 'flare' | 'chute' | 'down';
export type Death = 'hit' | 'fall' | 'caught' | 'crash' | 'spill';
export type CarSound = 'open' | 'sit' | 'shut' | 'start' | 'go' | 'nitro' | 'air' | 'near' | 'stop' | 'out' | 'over' | 'hit' | 'scrape' | 'land' | 'barrel' | 'glass' | 'wreck';
