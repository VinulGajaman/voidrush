import { WOODS } from './woods';
import { FIRST_STEPS, PLAIN, RECIPES, RISE, START, W, pickBy, type Pick, type Recipe } from './pieces';
import { randomFrom } from './random';
import { LAST, ROOF, Road, type SceneName } from '../car/road';
import { cruiseAt, hardAt } from './tuning';
import { DROP, EDGE, HALL, Route, STAND } from '../wing/route';
import { Track, type SceneKind } from '../bike/track';
import type { Bar, Box, Cue, Dirt, DiveGap, Leap, Pane, Piece, Ride, Soar, Solids, Zip } from './types';

export { randomFrom };

/** A piece at its place in the world. */
export interface Placed extends Solids {
  id: number;
  name: string;
  s0: number;
  s1: number;
  y0: number;
  cues: readonly Cue[];
  /** Left and right are swapped. */
  mirrored: boolean;
  /** Part of the first stretch of the first run, where everything is taught. */
  school?: boolean;
  zips: readonly Zip[];
  panes: readonly Pane[];
  ride?: Ride;
  soar?: Soar;
  dirt?: Dirt;
}

/** The same piece seen in a mirror. */
function mirror(p: Piece): Piece {
  const flip = <T extends { x0: number; x1: number }>(list: readonly T[]) => list.map((b) => ({ ...b, x0: -b.x1, x1: -b.x0 }));
  return {
    ...p, boxes: flip(p.boxes), bars: flip(p.bars), leaps: flip(p.leaps), dives: flip(p.dives), panes: flip(p.panes!), zips: p.zips!.map((z) => ({ ...z, x: -z.x })),
    cues: p.cues.map((c) => ({ ...c, ...(c.x !== undefined && { x: -c.x }), ...(c.hangX !== undefined && { hangX: -c.hangX }) })),
  };
}

/**
 * The passage between the worlds: where it begins and ends, half its width, its height, and where in it the one world becomes the
 * other: just behind its mouth, so that all the way through one already sees where it leads. Both sides of it have the same walls.
 * From `open` on there is only sky above it.
 */
export const TUNNEL = { a: 16, b: 120, half: 2.7, high: 4.2, turn: 26, open: 80, end: 110 };
/** The way into it (`leaves`: there is nothing behind it) or out of it, over the roofs or through the wood. */
function tunnel(map: MapName, leaves: boolean): Recipe {
  const { a, b, half, high, open, end: free } = TUNNEL, wild = map === 'forest', end = leaves ? b : b + 26, pass = leaves ? 'in' as const : 'out' as const;
  const floor = (s0: number, s1: number, own = false): Box => ({ x0: -W, x1: W, y0: -60, y1: 0, s0, s1, look: 'floor', ...(own && { pass }) });
  const side = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number, look: 'wall' | 'ceiling'): Box => ({ x0, x1, y0, y1, s0, s1, look, pass, ...(wild && leaves && { as: 'cave' as const }) });
  const boxes = [floor(0, a), floor(a, leaves ? b : free, true), ...(leaves ? [] : [floor(free, end)]), side(-W, -half, 0, high, a, b, 'wall'), side(half, W, 0, high, a, b, 'wall'), side(-W, W, high, high + 5.3, a, leaves ? b : open, 'ceiling'), ...(leaves ? [side(-half, half, 0, high, b - 2, b, 'wall')] : [])];
  const name = leaves ? 'leave' : 'arrive', piece = { name, difficulty: 1, length: end, rise: 0, boxes, bars: [], leaps: [], dives: [], zips: [], panes: [], cues: [{ s: 0, x: 0 }] }; return { name, difficulty: 1, build: () => piece };
}

/** How hard the next piece should be: build up, peak, rest. */
const RHYTHM = [1, 2, 3, 4, 2, 3, 4, 3, 1, 2, 4, 3];
const AHEAD = 250;
const BEHIND = 40;
const NO_REPEAT = 4;
/** After this many pieces without it an area comes next in any case, so that every run shows all of them. */
const OVERDUE = 14;
/** Seconds until the first car stands in the way, and from one to the next. */
const DRIVE_AT = 34, DRIVE_EVERY = 150;
/** The same for the dead ends where only the wingsuit helps; up to half as long again, by chance. */
const FLY_AT = 78, FLY_EVERY = 120;

export type MapName = 'city' | 'forest';
export interface CourseOptions {
  /** Where it runs: over the roofs, or through the forest, where a rally bike stands instead of a car. */
  map?: MapName;
  /** Always build for this speed. */
  speed?: number;
  /** Use exactly these pieces, over and over. */
  only?: string[];
  /** The scenes of every road, for checks. */
  scenes?: SceneName[];
  /** The scenes of every dirt track, for checks. */
  dirt?: SceneKind[];
  /** Seconds until the first car. */
  drive?: number;
  /** Every piece in its middle form, with nothing added. */
  plain?: boolean;
  /** Seconds until the first flight. */
  fly?: number;
  /** The run comes out of a tunnel here, on its way from another world. */
  from?: { s: number; y: number; time: number };
  /** Only a visit: this many metres after the first ride, or flight, the way leads into a tunnel and ends there. */
  visit?: number;
  /** For checks: the visit ends after so many metres, ride or not. */
  stay?: number;
  /** These areas first, in their middle form and with nothing beside the way: for somebody who still has to learn it. */
  school?: string[];
  /** No cars and no flights at all. */
  walk?: boolean;
}

/** The endless course: adds pieces ahead, removes them behind. */
export class Course implements Solids {
  placed: Placed[] = [];
  boxes: Box[] = [];
  bars: Bar[] = [];
  leaps: Leap[] = [];
  dives: DiveGap[] = [];
  zips: Zip[] = [];
  panes: Pane[] = [];
  rides: Ride[] = [];
  soars: Soar[] = [];
  tracks: Dirt[] = [];
  private driveAt: number; private flyAt: number; private leaveAt = Infinity;
  /** The tunnel at the end of a visit, once it is there; nothing comes behind it. */
  exit: { s: number; y: number; turn: number } | null = null;
  /** The passage through which one has come here. */
  entry: { s: number; y: number } | null = null;
  /** The height round which the roofs lie: every flight ends much lower. */
  private base = 0;
  /** Names of all pieces so far, newest last. Only the recent ones are kept. */
  recent: string[] = [];

  private endS = 0;
  private endY = 0;
  private count = 0;
  private sinceLeap = 0;
  /** At which piece each area was used last. */
  private usedAt = new Map<string, number>();
  private random: () => number; private pick: Pick;
  readonly map: MapName; private recipes: readonly Recipe[];

  constructor(readonly seed: number, private options: CourseOptions = {}) {
    this.map = options.map ?? 'city'; this.recipes = this.map === 'forest' ? WOODS : RECIPES;
    this.random = randomFrom(seed); this.pick = options.plain ? PLAIN : pickBy(this.random); this.driveAt = options.drive ?? DRIVE_AT; this.flyAt = options.fly ?? FLY_AT * (1 + 0.5 * randomFrom(seed + 77)());
    if (options.stay) this.leaveAt = (options.from?.s ?? 0) + options.stay;
    const from = options.from; if (from) { this.entry = { s: from.s, y: from.y }; this.endS = from.s; this.endY = this.base = from.y; this.add(tunnel(this.map, false), 8); } else this.add(START, 8, !!options.school?.length);
    this.update(from ? from.s : 0, from ? from.time : 0);
  }

  update(s: number, time: number) {
    let changed = false;
    while (!this.exit && this.endS < s + (this.map === 'forest' ? AHEAD + 50 : AHEAD)) {
      const now = this.options.speed ?? cruiseAt(time);
      if (this.endS > this.leaveAt) { this.exit = { s: this.endS, y: this.endY, turn: this.endS + TUNNEL.turn }; this.add(tunnel(this.map, true), 8); changed = true; break; }
      const speed = this.options.speed ?? cruiseAt(time + (this.endS - s) / now);
      const then = time + (this.endS - s) / now, lesson = this.options.school?.[this.count - 1], free = !lesson && !this.options.only && !this.options.walk, hard = this.options.speed || this.options.plain ? 0 : hardAt(then), recipe = lesson ? [...FIRST_STEPS, ...this.recipes].find((r) => r.name === lesson)! : free && then > this.driveAt ? (this.map === 'forest' ? this.ride() : this.drive(hard)) : free && then > this.flyAt ? this.fly() : this.choose(hard);
      // Never one right after the other: there is always some running between them.
      if (recipe.name === 'drive' || recipe.name === 'ride') { this.driveAt = then + DRIVE_EVERY; this.flyAt = Math.max(this.flyAt, then + 45); }
      else if (recipe.name === 'fly') { this.flyAt = then + FLY_EVERY * (1 + 0.5 * this.random()); this.driveAt = Math.max(this.driveAt, then + 50); }
      this.add(recipe, speed, !!lesson);
      // After so much that is new there is some plain running first.
      if (lesson) { this.driveAt = Math.max(this.driveAt, then + 14); this.flyAt = Math.max(this.flyAt, then + 14); }
      if (this.options.visit !== undefined && this.leaveAt === Infinity && (recipe.name === 'drive' || recipe.name === 'ride' || recipe.name === 'fly')) { this.leaveAt = this.endS + this.options.visit; this.driveAt = this.flyAt = Infinity; }
      this.sinceLeap = recipe.name === 'leap' ? 0 : this.sinceLeap + (this.endS - this.placed.at(-1)!.s0) / speed;
      changed = true;
    }
    while (this.placed[0].s1 < s - BEHIND) { this.placed.shift(); changed = true; }
    if (changed) this.collect();
  }

  private choose(hard: number): Recipe {
    const { only } = this.options;
    if (only) { const name = only[(this.count - 1) % only.length]; return name === 'drive' ? this.drive(hard) : name === 'fly' ? this.fly() : name === 'ride' ? this.ride() : this.recipes.find((r) => r.name === name)!; }
    if (this.sinceLeap > 45) return this.recipes.find((r) => r.name === 'leap')!;
    if (this.endY - this.base < -14 && this.recent.at(-1) !== 'rise') return RISE;
    // The same ups and downs all the time, on a level that rises: even late in a run there is a place to breathe.
    const target = Math.min(4.3, RHYTHM[(this.count - 1) % RHYTHM.length] + 1.3 * hard);
    const late = this.recent.filter((n) => n !== 'rise').slice(-NO_REPEAT);
    const options = this.recipes.filter((r) => r.name !== 'leap' && !late.includes(r.name));
    const age = (r: Recipe) => this.count - (this.usedAt.get(r.name) ?? 0);
    const oldest = options.reduce((a, b) => (age(b) > age(a) ? b : a));
    if (age(oldest) >= OVERDUE) return oldest;
    const weights = options.map((r) => {
      const rise = r.build(10).rise;
      // Lean back toward the starting height, so the city never ends up far above or below.
      const height = Math.exp(((this.base - this.endY) * rise) / 40);
      return Math.exp(-Math.abs(r.difficulty - target)) * height * (age(r) / 8) ** 1.5 * (this.usedAt.has(r.name) ? 1 : 2.5); // what this run has not shown yet comes first
    });
    let pick = this.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < options.length; i++) if ((pick -= weights[i]) <= 0) return options[i];
    return options[options.length - 1];
  }

  /** A roof with a car on it, a road over the city, and a roof to stop on. */
  private drive(hard: number): Recipe {
    const road = new Road(Math.floor(this.random() * 1e6) + 1, this.options.scenes, hard), roof = (s0: number, s1: number): Box => ({ x0: -W, x1: W, y0: -60, y1: 0, s0, s1, look: 'floor' });
    return { name: 'drive', difficulty: 3, build: () => ({ name: 'drive', difficulty: 3, length: road.length, rise: 0, road, boxes: [roof(0, ROOF), roof(road.length - LAST, road.length)], bars: [], leaps: [], dives: [], zips: [], panes: [], cues: [{ s: 0, x: 0 }] }) };
  }

  /** A bike beside the trail, a dirt track through the wood, and trail again. */
  private ride(): Recipe {
    const track = new Track(Math.floor(this.random() * 1e6) + 1, this.options.dirt), floor = (s0: number, s1: number, y: number): Box => ({ x0: -W, x1: W, y0: y - 60, y1: y, s0, s1, look: 'floor' });
    return { name: 'ride', difficulty: 3, build: () => ({ name: 'ride', difficulty: 3, length: track.length, rise: track.rise, track, boxes: [floor(0, 46, 0), floor(track.end - 1, track.length, track.rise)], bars: [], leaps: [], dives: [], zips: [], panes: [], cues: [{ s: 0, x: 0 }] }) };
  }

  /** A dead end: a dark corridor in the highest house, a window, and behind it nothing but air. */
  private fly(): Recipe {
    const wild = this.map === 'forest', route = new Route(Math.floor(this.random() * 1e6) + 1, undefined, wild), deep = -DROP - 70;
    const roof = (s0: number, s1: number, y: number, more: Partial<Box> = {}): Box => ({ x0: -W, x1: W, y0: deep, y1: y, s0, s1, look: 'floor', ...more });
    // In the wood the dark corridor is a cave, and the edge lies behind the waterfall at its end.
    if (wild) { const rock = (x0: number, x1: number, y0: number, y1: number, look: 'wall' | 'ceiling'): Box => ({ x0, x1, y0, y1, s0: HALL.a, s1: HALL.b, look, as: 'cave' }); return { name: 'fly', difficulty: 4, build: () => ({ name: 'fly', difficulty: 4, length: route.length, rise: -DROP, route, boxes: [roof(0, HALL.b, 0), rock(-W, -2.6, 0, 4.2, 'wall'), rock(2.6, W, 0, 4.2, 'wall'), rock(-W, W, 4.2, 9.5, 'ceiling'), roof(route.roof, route.roof + STAND, -DROP)], bars: [], leaps: [], dives: [], zips: [], cues: [{ s: 0, x: 0 }], panes: [] }) }; }
    return { name: 'fly', difficulty: 4, build: () => ({ name: 'fly', difficulty: 4, length: route.length, rise: -DROP, route,
      boxes: [roof(0, HALL.a, 0), roof(HALL.a, HALL.b, 0, { room: true }), { x0: -W, x1: W, y0: 3.4, y1: 26, s0: HALL.a, s1: HALL.b, look: 'ceiling', room: true }, roof(route.roof, route.roof + STAND, -DROP)],
      bars: [], leaps: [], dives: [], zips: [], cues: [{ s: 0, x: 0 }],
      panes: [{ x0: -W, x1: W, y0: 0, y1: 3.4, s: EDGE - 0.12 }, ...route.sheets.map((p) => ({ x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1, s: p.s }))] }) };
  }

  /** The height of the roofs round here, for the houses beside the way. `gone` is the flight that has begun; one that is still ahead must not be seen yet. */
  levelAt(s: number, gone: Soar | null) {
    const p = this.placed.find((q) => s < q.s1) ?? this.placed[this.placed.length - 1];
    let y = p.y0; if (p.soar && p.soar === gone) y += p.soar.route.ground(s - p.s0);
    // Whatever comes after a flight nobody knows of yet stays on the level from before it.
    const next = this.soars.find((f) => f !== gone && !f.used && f.s0 < p.s0); return next ? next.y0 : y;
  }

  private add(recipe: Recipe, speed: number, school = false) {
    const mirrored = !school && this.count > 0 && this.random() < 0.5 && recipe.name !== 'drive' && recipe.name !== 'fly' && recipe.name !== 'ride', built = recipe.build(speed, school ? PLAIN : this.pick), p = mirrored ? mirror(built) : built;
    const s = this.endS, y = this.endY;
    const extra = school || p.road || p.route || p.track || p.name === 'leave' || p.name === 'arrive' ? { boxes: [], bars: [] } : this.extras(p.boxes);
    this.placed.push({
      id: this.count++, mirrored, ...(school && { school }), name: p.name, s0: s, s1: s + p.length, y0: y,
      boxes: [...p.boxes, ...extra.boxes].map((b) => ({ ...b, y0: b.y0 + y, y1: b.y1 + y, s0: b.s0 + s, s1: b.s1 + s })),
      bars: [...p.bars, ...extra.bars].map((b) => ({ ...b, y: b.y + y, s: b.s + s })),
      leaps: p.leaps.map((l) => ({ ...l, y: l.y + y, s: l.s + s })),
      zips: p.zips!.map((z) => ({ ...z, y0: z.y0 + y, y1: z.y1 + y, s0: z.s0 + s, s1: z.s1 + s })),
      panes: p.panes!.map((g) => ({ ...g, y0: g.y0 + y, y1: g.y1 + y, s: g.s + s })),
      dives: p.dives.map((d) => ({ ...d, y0: d.y0 + y, y1: d.y1 + y, s0: d.s0 + s, s1: d.s1 + s })),
      cues: p.cues.map((c) => ({ ...c, s: c.s + s })), ...(p.road && { ride: { road: p.road, s0: s, y0: y, used: false } }), ...(p.route && { soar: { route: p.route, s0: s, y0: y, used: false } }), ...(p.track && { dirt: { track: p.track, s0: s, y0: y, used: false } }),
    });
    this.recent.push(p.name);
    this.usedAt.set(p.name, this.count - 1);
    if (this.recent.length > 32) this.recent.shift();
    this.endS += p.length;
    this.endY += p.rise; if (p.route) this.base += p.rise;
  }

  /** Things at the sides that nobody has to use: walls to run on, boxes to vault or climb, bars to swing on. */
  private extras(boxes: readonly Box[]): { boxes: Box[]; bars: Bar[] } {
    const out: { boxes: Box[]; bars: Bar[] } = { boxes: [], bars: [] };
    const things = boxes.filter((b) => b.look !== 'floor');
    for (const roof of boxes) {
      if (roof.look !== 'floor' || roof.room || roof.ramp) continue;
      for (const side of [-1, 1]) {
        const y = roof.y1, across = (a: number, b: number) => (side > 0 ? { x0: a, x1: b } : { x0: -b, x1: -a });
        let s0 = Math.max(roof.s0, 0) + 6 + this.random() * 6;
        while (s0 < roof.s1 - 9) {
          const kind = this.random(), length = kind < 0.3 ? 5 + this.random() * 6 : kind < 0.62 ? 0.9 : kind < 0.76 ? 5.4 : 2 + this.random() * 3, s1 = s0 + length;
          if (s1 > roof.s1 - 6) break;
          // Leave clear space around everything that belongs to the piece.
          if (this.random() < 0.2 || [...things, ...boxes.filter((b) => b.y1 > y)].some((b) => b !== roof && b.s0 < s1 + 7 && b.s1 > s0 - 7)) { s0 += 5; continue; }
          if (kind < 0.3) out.boxes.push({ ...across(W - 0.4, W), y0: y, y1: y + 3.6, s0, s1, run: true, look: 'wall' });
          else if (kind < 0.62) out.boxes.push({ ...across(3.2 + 0.4 * this.random(), W - 0.2), y0: y, y1: y + 0.75 + 0.2 * this.random(), s0, s1, look: 'prop' });
          // Two rows of boxes to vault, or one of them and a high one behind it.
          else if (kind < 0.76) out.boxes.push({ ...across(3.3, W - 0.2), y0: y, y1: y + 0.9, s0, s1: s0 + 0.9, look: 'prop' }, { ...across(3.3, W - 0.2), y0: y, y1: y + (kind < 0.69 ? 0.9 : 2.5), s0: s1 - 1.2, s1, climb: kind >= 0.69, look: 'prop' });
          else if (kind < 0.88) out.boxes.push({ ...across(3.5, W), y0: y, y1: y + 2.6, s0, s1, climb: true, look: 'prop' });
          else out.bars.push({ ...across(3.3, W), y: y + 3.05, s: s0 });
          s0 = s1 + 8 + this.random() * 7;
        }
      }
    }
    return out;
  }

  private collect() {
    this.boxes = this.placed.flatMap((p) => p.boxes);
    this.bars = this.placed.flatMap((p) => p.bars);
    this.leaps = this.placed.flatMap((p) => p.leaps);
    this.zips = this.placed.flatMap((p) => p.zips);
    this.panes = this.placed.flatMap((p) => p.panes);
    this.dives = this.placed.flatMap((p) => p.dives);
    this.rides = this.placed.flatMap((p) => p.ride ?? []);
    this.soars = this.placed.flatMap((p) => p.soar ?? []);
    this.tracks = this.placed.flatMap((p) => p.dirt ?? []);
  }
}
