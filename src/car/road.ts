import { GUARD } from '../extras';
import { randomFrom } from '../sim/random';

/** A point the road goes through: `m` is how steeply it passes. */
interface Knot { s: number; v: number; m: number }
/** One of the other cars. The player meets it at `meet`; `pace` is its speed as a share of the player's, negative when it comes the other way. */
export interface Spawn { kind: Kind; lane: number; meet: number; pace: number; from: number }
export type Kind = 'sedan' | 'suv' | 'compact' | 'truck' | 'security';
export type SceneName = 'go' | 'bends' | 'jump' | 'tunnel' | 'tower' | 'works' | 'hunt' | 'end';
export interface Scene { name: SceneName; a: number; b: number }
/** A concrete block that closes a lane, or a light thing that flies away when it is hit. */
export interface Block { x: number; s: number; w: number; l: number; h: number; light: boolean }

/** Metres from the middle of the road to the barriers, and the middle of the outer lanes. */
export const HALF = 5.9, LANE = 3.65;
/** Where the car waits on the roof, and how long the roofs at both ends are. */
export const PARK = { s: 20, x: 1.55 }, ROOF = 34, LAST = 46;

const at = (list: readonly Knot[], s: number, slope: boolean) => {
  let i = 0;
  while (i < list.length - 2 && list[i + 1].s <= s) i++;
  const a = list[i], b = list[i + 1], d = b.s - a.s, t = Math.min(1, Math.max(0, (s - a.s) / d));
  if (slope) return ((6 * t * t - 6 * t) * (a.v - b.v)) / d + (3 * t * t - 4 * t + 1) * a.m + (3 * t * t - 2 * t) * b.m;
  return (2 * t ** 3 - 3 * t * t + 1) * a.v + (t ** 3 - 2 * t * t + t) * d * a.m + (3 * t * t - 2 * t ** 3) * b.v + (t ** 3 - t * t) * d * b.m;
};

/** A road high above the streets, from one roof to another. All lengths count from the beginning of the first roof. */
export class Road {
  readonly scenes: Scene[] = [];
  readonly gaps: { a: number; b: number }[] = [];
  readonly tunnels: { a: number; b: number }[] = [];
  /** Houses the road goes through: glass at both ends. */
  readonly towers: { a: number; b: number }[] = [];
  readonly spawns: Spawn[] = [];
  readonly blocks: Block[] = [];
  /** Where the car has to stand still, and where the whole piece ends. */
  readonly end: number; readonly length: number;
  private xs: Knot[] = [{ s: 0, v: 0, m: 0 }]; private ys: Knot[] = [{ s: 0, v: 0, m: 0 }];

  /** `hard`, 0 to 1: how likely each of the additional cars is. They come well apart from the others, so that a lane is always free. */
  constructor(seed: number, only?: readonly SceneName[], hard = 0) {
    const r = randomFrom(seed), pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
    let s = ROOF, y = 0;
    const X = (ds: number, v: number) => this.xs.push({ s: s + ds, v, m: 0 }), Y = (ds: number, v: number, m = 0) => { y = v; this.ys.push({ s: s + ds, v, m }); };
    const car = (meet: number, lane: number, pace = 0.42 + 0.1 * r(), kind: Kind = pick(['sedan', 'suv', 'compact', 'sedan', 'truck'])) => this.spawns.push({ kind, lane, meet: s + meet, pace, from: s + 8 });
    const extra = (meet: number, lane: number) => { if (hard > 0 && r() < hard) car(meet, lane, 0.44, pick(['sedan', 'compact', 'suv'])); };
    const other = (l: number) => pick([-1, 0, 1].filter((k) => k !== l));
    const make: Record<SceneName, () => number> = {
      go: () => { Y(4, 0); Y(120, -2.4); car(148, 1); car(168, -1); X(20, 0); X(170, -2); return 180; },
      // Long bends between the houses, with cars on all three lanes, some of them the wrong way round.
      bends: () => {
        const side = pick([-1, 1]);
        X(95, 5 * side); X(230, -5 * side); X(325, 0); Y(110, y + 1.6); Y(300, y - 1.2);
        let lane = other(0); car(45, lane); lane = other(lane); car(108, lane); car(170, -1, -0.5, 'sedan'); car(222, 1); car(282, 0); extra(76, other(lane)); extra(252, -1);
        return 325;
      },
      // The bridge is not finished: up the incline and over the gap.
      jump: () => {
        X(60, 0); Y(70, y); Y(128, y + 3.9, 0.125); const top = y; this.gaps.push({ a: s + 128, b: s + 170 }); Y(170, top - 1.4, -0.035); Y(300, top - 3.9);
        X(300, 0); car(56, other(0), 0.3); return 320;
      },
      tunnel: () => {
        const side = pick([-1, 1]);
        this.tunnels.push({ a: s + 30, b: s + 215 }); X(30, 0); X(125, 4.6 * side); X(215, 0); Y(120, y - 1.8); Y(240, y + 1);
        car(66, -1, 0.42, 'truck'); car(72, 1, 0.42, 'truck'); car(138, 0); car(200, pick([-1, 1]), 0.4, 'suv'); extra(105, pick([-1, 1]));
        return 240;
      },
      // A short flight through the window of an office tower and out of the other side.
      tower: () => {
        X(50, 0); Y(60, y); Y(110, y + 3.1, 0.12); const top = y; this.gaps.push({ a: s + 110, b: s + 132 }, { a: s + 186, b: s + 210 }); this.towers.push({ a: s + 132, b: s + 186 });
        Y(132, top - 0.4); Y(186, top - 0.4, 0.02); Y(210, top - 3.2, -0.03); Y(320, top - 4); X(320, 0); return 335;
      },
      // Road works: first one side is closed, then the other. Barrels and cones may be driven through.
      works: () => {
        const side = pick([-1, 1]); X(40, 0); X(110, 3 * side); X(330, 0); Y(330, y + 0.6);
        const wall = (a: number, b: number, k: number) => { for (let d = a; d < b; d += 4.2) this.blocks.push({ x: k * LANE * 1.02 + this.x(s + d), s: s + d, w: 0.6, l: 4, h: 0.95, light: false }); };
        const later = [() => wall(70, 108, side), () => wall(256, 292, -side)];
        this.after.push(() => { for (const f of later) f(); for (let k = 0; k < 7; k++) { this.barrel(s0 + 44 + k * 3.6, side * (1.3 + k * 0.42)); this.barrel(s0 + 230 + k * 3.6, -side * (1.3 + k * 0.42)); } for (let k = -4; k <= 4; k++) this.barrel(s0 + 322, k * 1.25); });
        const s0 = s; car(165, 0, 0.34, 'truck'); return 340;
      },
      // Close traffic to weave through. With the guard in the game two of his black cars get in the way.
      hunt: () => {
        const side = pick([-1, 1]); X(90, 4 * side); X(215, -4 * side); X(330, 0); Y(150, y + 2); Y(320, y - 0.6);
        car(40, -1, 0.45); car(105, 0, GUARD ? 0.8 : 0.48, GUARD ? 'security' : 'suv'); car(172, 1, 0.45); car(235, 1, GUARD ? 0.82 : 0.4, GUARD ? 'security' : 'truck'); car(300, 0, 0.42, 'truck'); extra(72, 1); extra(204, 0); extra(268, -1);
        return 335;
      },
      end: () => { X(30, 0); X(250, 0); Y(130, 0); Y(250, 0); car(34, pick([-1, 1]), 0.4); return 190; },
    };
    const mid = only ?? ((): SceneName[] => {
      const [p, q] = r() < 0.5 ? ['bends', 'hunt'] as const : ['hunt', 'bends'] as const;
      return r() < 0.5 ? [p, 'jump', pick(['tunnel', 'works'] as const), 'tower'] : ['works', 'tower', pick([q, 'tunnel'] as const), 'jump'];
    })();
    for (const name of ['go', ...mid, 'end'] as SceneName[]) { const a = s, l = make[name](); this.scenes.push({ name, a, b: a + l }); this.after.forEach((f) => f()); this.after.length = 0; s += l; }
    this.end = s + 16; this.length = s + LAST;
    this.xs.push({ s: this.length + 60, v: 0, m: 0 }); this.ys.push({ s: this.length + 60, v: 0, m: 0 });
    // Knots must go forward only.
    for (const list of [this.xs, this.ys]) { list.sort((a, b) => a.s - b.s); for (let i = list.length - 1; i > 0; i--) if (list[i].s - list[i - 1].s < 1) list.splice(i - (i === list.length - 1 ? 1 : 0), 1); }
  }
  private after: (() => void)[] = [];
  private barrel(s: number, x: number) { this.blocks.push({ x: x + this.x(s), s, w: 0.5, l: 0.5, h: 0.95, light: true }); }

  /** The middle of the road, its height, and how both change with every metre. */
  x(s: number) { return at(this.xs, s, false); }
  y(s: number) { return at(this.ys, s, false); }
  dx(s: number) { return at(this.xs, s, true); }
  dy(s: number) { return at(this.ys, s, true); }
  /** How much the road leans into its bends: metres up for every metre to the right. */
  bank(s: number) { const k = (this.dx(s + 4) - this.dx(s - 4)) / 8; return Math.max(-0.075, Math.min(0.075, -k * 26)); }
  /** Nothing to drive on here. */
  open(s: number) { return this.gaps.some((g) => s > g.a && s < g.b); }
  height(x: number, s: number) { return this.y(s) + this.bank(s) * (x - this.x(s)); }
  roof(s: number) { return s < ROOF || s > this.length - LAST; }
  scene(s: number) { return this.scenes.find((c) => s >= c.a && s < c.b); }
  /** Whether something of the road works stands about here. */
  stands(s: number) { return this.blocks.some((b) => !b.light && Math.abs(b.s - s) < 14); }
  covered(s: number) { return this.tunnels.some((t) => s > t.a && s < t.b) || this.towers.some((t) => s > t.a && s < t.b); }
}
