import { randomFrom, type Course } from '../sim/course';
import { W } from '../sim/pieces';
import type { Box } from '../sim/types';

/** Half the width a roof is drawn with. The part outside the runner's strip only carries things to look at. */
export const OUT = 9;
/** Everything that is only for looks stays outside this distance from the middle. */
export const INNER = W + 0.02;

export interface Placement { prop: string; x: number; y: number; s: number; turn: number; scale: number }
interface Thing { prop: string; along: number; across: number; chance: number; turn?: number; row?: number; high?: boolean }

const THINGS: Thing[] = [
  { prop: 'duct', along: 5.5, across: 0.9, chance: 1.1 }, { prop: 'pipes', along: 6.1, across: 0.8, chance: 1 },
  { prop: 'aircon', along: 0.5, across: 0.9, chance: 1.2, row: 3 }, { prop: 'aircon_old', along: 0.5, across: 0.9, chance: 0.7, row: 2 },
  { prop: 'round_duct', along: 0.7, across: 0.7, chance: 0.8, row: 2 }, { prop: 'water_tank', along: 2.4, across: 2.4, chance: 0.75, high: true },
  { prop: 'stair_house', along: 4.5, across: 3.24, chance: 0.6, high: true }, { prop: 'antenna', along: 2.6, across: 2.6, chance: 0.5 },
  { prop: 'dish', along: 0.9, across: 0.9, chance: 0.7 }, { prop: 'vent', along: 0.5, across: 0.5, chance: 0.9, row: 2 },
  { prop: 'chimney', along: 0.8, across: 1.1, chance: 0.6 }, { prop: 'skylight', along: 2.7, across: 1.9, chance: 0.7 },
  { prop: 'bench', along: 1.7, across: 0.5, chance: 0.45, turn: Math.PI / 2 }, { prop: 'crate', along: 0.7, across: 0.9, chance: 0.4, row: 2 },
  { prop: 'cable_tray', along: 3, across: 0.4, chance: 0.6, row: 2 }, { prop: 'clothes_line', along: 3.3, across: 0.9, chance: 0.5, turn: Math.PI / 2 },
  { prop: 'plant_1', along: 0.7, across: 0.7, chance: 0.75, row: 2 }, { prop: 'plant_2', along: 0.8, across: 0.8, chance: 0.75, row: 3 }, { prop: 'flag_pole', along: 0.4, across: 0.4, chance: 0.55 },
];
const TOTAL = THINGS.reduce((n, t) => n + t.chance, 0);

export const isRoof = (b: Box) => b.look === 'floor' && !b.room && !b.ramp && b.x0 <= -W && b.x1 >= W;

/** The part of a roof that no higher roof covers. */
export function openPart(roof: Box, roofs: readonly Box[]): [number, number] {
  let { s0, s1 } = roof;
  for (const o of roofs) {
    if (o === roof || o.y1 <= roof.y1 || o.s1 <= s0 || o.s0 >= s1) continue;
    if (o.s0 <= s0 + 0.01) s0 = o.s1; else s1 = o.s0;
  }
  return [s0, s1];
}

const done = new WeakMap<Box, Placement[]>();
/** Things beside the runner's strip of one roof. The same roof always gets the same things. */
export function dressRoof(roof: Box, roofs: readonly Box[], seed: number): Placement[] {
  const known = done.get(roof);
  if (known) return known;
  const out: Placement[] = [], random = randomFrom((seed * 7919 + Math.round(roof.s0 * 64)) | 0);
  const [a, b] = openPart(roof, roofs), y = roof.y1;
  for (const side of [-1, 1]) {
    const railed = random() < 0.72;
    if (railed) {
      const n = Math.floor((b - a - 0.6) / 3);
      for (let i = 0; i < n; i++) out.push({ prop: 'railing', x: side * (INNER + 0.13), y, s: a + 0.3 + 1.5 + i * ((b - a - 0.6 - 3) / Math.max(1, n - 1)), turn: Math.PI / 2, scale: 1 });
    }
    let at = a + 0.8 + random() * 1.5, tall = -20;
    while (at < b - 1) {
      let pick = random() * TOTAL, k = 0;
      while ((pick -= THINGS[k].chance) > 0 && k < THINGS.length - 1) k++;
      const t = THINGS[k];
      if (t.high && at - tall < 14) continue;
      const row = t.row ? 1 + Math.floor(random() * t.row) : 1, room = OUT - 0.45 - INNER - 0.35 - t.across;
      const x = side * (INNER + 0.35 + t.across / 2 + random() * Math.max(0, room));
      for (let i = 0; i < row && at + t.along < b - 0.5; i++) {
        const loose = t.prop.startsWith('plant') || t.prop === 'crate';
        out.push({ prop: t.prop, x, y, s: at + t.along / 2, turn: loose ? random() * 6.28 : (t.turn ?? 0) + (t.prop.startsWith('aircon') ? side * Math.PI / 2 : 0), scale: loose ? 0.85 + 0.35 * random() : 1 });
        at += t.along + (row > 1 ? 0.35 : 0);
        if (t.high) tall = at;
      }
      at += 0.5 + random() * 2.4;
    }
  }
  done.set(roof, out);
  return out;
}

export function dress(course: Course): Placement[] {
  const roofs = course.boxes.filter(isRoof);
  return roofs.flatMap((r) => dressRoof(r, roofs, course.seed));
}

const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** Where frames with pipes stand over a roof, if it has any: never where somebody climbs, swings, or comes down from above. */
export function rackOver(course: Course, b: Box, roofs: readonly Box[]): { from: number; to: number; top: number; seed: number } | null {
  const seed = hash(Math.round(b.s0 * 8) * 0.37 + (course.seed % 97) * 1.7 + 4), y = b.y1, [a, e] = openPart(b, roofs);
  if (seed > 0.8 || e - a < 24) return null;
  const long = Math.min(e - a - 12, 9 + 13 * hash(seed * 9)), from = a + 8 + (e - a - long - 10) * hash(seed * 5), to = from + long;
  const clear = (s0: number, s1: number, before = 5) => s1 < from - before || s0 > to + 5;
  // Whoever drops onto this roof from above needs the air over its first part.
  const high = course.boxes.some((q) => q.look === 'floor' && q.y1 > y + 1.5 && q.s1 < from && q.s1 > from - 24);
  if (high || !course.boxes.every((q) => q === b || q.look === 'floor' && q.y1 < y + 0.1 || clear(q.s0, q.s1) || (q.y1 < y + 3.7 && q.look !== 'bricks'))) return null;
  if (!(course.zips ?? []).every((q) => clear(q.s0, q.s1, 12)) || !course.bars.every((q) => clear(q.s, q.s, 3)) || !course.leaps.every((q) => clear(q.s, q.s + 16))) return null;
  return { from, to, top: y + 4.75 + 0.7 * hash(seed * 3), seed };
}
