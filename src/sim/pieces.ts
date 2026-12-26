import type { Bar, Box, Cue, DiveGap, Leap, Pane, Piece, Zip } from './types';

// The grey test pieces. Each is built for the speed the player will have on arrival, so every gap can be made.
// Every piece starts and ends with clear roof across the full width, centred on x = 0.

export const W = 5.5;
const DEEP = 70;

interface Parts { length?: number; rise?: number; boxes: Box[]; bars?: Bar[]; leaps?: Leap[]; dives?: DiveGap[]; zips?: Zip[]; panes?: Pane[]; cues: Cue[] }
/** Chance, as far as a piece needs it. Without any (`PLAIN`) every piece has its middle form. */
export interface Pick {
  plain: boolean;
  /** Any size from `lo` to `hi`; `base` is the middle form. */
  at(base: number, lo: number, hi: number): number;
  /** One of `n` forms, 0 to n - 1. */
  of(n: number): number;
  /** Happens with this probability. */
  is(chance: number): boolean;
}
export const PLAIN: Pick = { plain: true, at: (base) => base, of: () => 0, is: () => false };
export const pickBy = (random: () => number): Pick => ({ plain: false, at: (_, lo, hi) => lo + (hi - lo) * random(), of: (n) => Math.min(n - 1, Math.floor(random() * n)), is: (chance) => random() < chance });
export interface Recipe { name: string; difficulty: number; build(speed: number, pick?: Pick): Piece }

export const roof = (s0: number, s1: number, y = 0, more: Partial<Box> = {}): Box =>
  ({ x0: -W, x1: W, y0: y - DEEP, y1: y, s0, s1, climb: true, look: 'floor', ...more });
export const block = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number, more: Partial<Box> = {}): Box =>
  ({ x0, x1, y0, y1, s0, s1, look: 'prop', ...more });

export const recipe = (name: string, difficulty: number, length: (v: number) => number, rise: number, parts: (v: number, r: Pick) => Parts, tail = true): Recipe => ({
  name, difficulty,
  build(speed, pick = PLAIN) {
    const p = parts(speed, pick), up = p.rise ?? rise;
    let long = p.length ?? length(speed);
    // Often one more small thing stands in the way before the next piece begins, so that no two runs feel the same.
    if (tail && pick.is(0.5)) {
      const more = flow(speed, pick, long + pick.at(1, 0, 3), up, pick.is(0.25) ? 2 : 1), end = more.end + 10;
      p.boxes.push(roof(long, end, up, { climb: false }), ...more.boxes); p.cues.push(...more.cues); long = end;
    }
    return {
      name, difficulty, rise: up, length: long,
      boxes: p.boxes, bars: p.bars ?? [], leaps: p.leaps ?? [], dives: p.dives ?? [], zips: p.zips ?? [], panes: p.panes ?? [],
      cues: p.cues.sort((a, b) => a.s - b.s),
    };
  },
});

/** The same piece under another name. */
export const renamed = (r: Recipe, name: string): Recipe => ({ ...r, name, build: (v, pick) => ({ ...r.build(v, pick), name }) });

type Kind = 'vault' | 'duct' | 'door' | 'side';
const KINDS: Kind[] = ['vault', 'duct', 'door', 'side'];
/** `count` small obstacles by chance, one after the other: something to vault, to slide under, to run through or to steer round. */
export function flow(v: number, r: Pick, from: number, y: number, count: number, first?: Kind) {
  const boxes: Box[] = [], cues: Cue[] = [];
  let s = from, end = from, last: Kind | undefined;
  for (let i = 0; i < count; i++) {
    const left = KINDS.filter((k) => k !== last), kind = i === 0 && first ? first : left[r.of(left.length)], deep = r.at(0.8, 0.6, 0.9);
    last = kind; end = s + deep;
    if (kind === 'vault') { boxes.push(block(-W, W, y, y + r.at(0.9, 0.74, 0.94), s, end)); cues.push({ s: s - 0.3 - 0.12 * v, press: 'jump' }); }
    else if (kind === 'duct') { end = s + r.at(1.5, 1, 2.4); boxes.push(block(-W, W, y + 0.95, y + r.at(2.2, 1.9, 2.8), s, end, { look: 'beam' })); cues.push({ s: s - 0.3 - 0.25 * v, press: 'down' }); }
    else if (kind === 'door') { const h = r.at(2.6, 2.1, 3.4), w = r.at(1.5, 1.4, 1.9); end = s + r.at(1.6, 0.6, 3); boxes.push(block(-W, -w, y, y + h, s, end), block(w, W, y, y + r.at(2.4, 2.1, 3.4), s, end)); }
    else {
      const edge = r.at(-0.4, -0.8, 0.1), x = edge + 1.5; end = s + r.at(2, 1.2, 3.6);
      boxes.push(block(-W, edge, y, y + r.at(2.4, 2.1, 3.2), s, end)); if (r.is(0.7)) boxes.push(block(x + 1.4, W, y, y + 0.95, s + 0.4, s + 1.3));
      cues.push({ s: s - 12, x }, { s: end + 1, x: 0 });
    }
    s = end + 14 + r.at(0, 0, 3);
  }
  return { boxes, cues, end };
}

export const START: Recipe = recipe('start', 0, () => 34, 0, () => ({ boxes: [roof(-20, 34)], cues: [] }), false);

/** Low boxes to vault, a gap to jump, a tall unit to steer around. */
const hurdles = recipe('hurdles', 1, (v) => 58 + 0.5 * v, 0, (v, r) => {
  if (!r.plain) {
    const a = flow(v, r, 12, 0, 1 + r.of(2)), edge = a.end + 12, on = edge + r.at(0.5, 0.42, 0.52) * v, b = flow(v, r, on + 15, 0, 1 + r.of(2)), end = b.end + 13;
    return { length: end, boxes: [roof(0, edge), ...a.boxes, roof(on, end), ...b.boxes], cues: [...a.cues, { s: edge - 0.3, press: 'jump' }, ...b.cues] };
  }
  return {
  boxes: [
    roof(0, 24), block(-W, W, 0, 0.9, 12, 12.8),
    roof(24 + 0.5 * v, 58 + 0.5 * v),
    block(-W, -0.6, 0, 2.4, 40, 43), block(1.8, W, 0, 1, 41, 42),
  ],
  cues: [
    { s: 11.7 - 0.12 * v, press: 'jump' }, { s: 23.7, press: 'jump' },
    { s: 30, x: 0.6 }, { s: 44, x: 0 },
  ],
}; });

/** For the first run: once round to the right, once to the left. There is room for somebody who comes from the wrong side of the roof. */
const turn = recipe('turn', 0, () => 70, 0, () => ({ boxes: [roof(0, 70), block(-W, 0.9, 0, 2.4, 28, 30), block(-0.9, W, 0, 2.4, 54, 56)], cues: [{ s: 5, x: 3 }, { s: 31.5, x: -3 }, { s: 58, x: 0 }] }), false);
/** For the first run: something to vault, and then a gap. */
const hop = recipe('hop', 0, (v) => 58 + 0.5 * v, 0, (v) => ({ boxes: [roof(0, 36), block(-W, W, 0, 0.9, 16, 16.8), roof(36 + 0.5 * v, 58 + 0.5 * v)], cues: [{ s: 15.7 - 0.12 * v, press: 'jump' }, { s: 35.7, press: 'jump' }] }), false);
export const FIRST_STEPS: readonly Recipe[] = [turn, hop];

/** Slide under ducts, then use the last slide to jump further. */
const ducts = recipe('ducts', 2, (v) => 52.5 + 0.62 * v, 0, (v, r) => {
  if (!r.plain) {
    const f = flow(v, r, 14, 0, 1 + r.of(2), 'duct'), d = f.end + 14.5, long = r.at(6, 4, 6), edge = d + long + 2.5, on = edge + r.at(0.62, 0.5, 0.62) * v;
    return { length: on + 14, boxes: [roof(0, edge), ...f.boxes, block(-W, W, 0.95, r.at(2.1, 1.9, 2.7), d, d + long, { look: 'beam' }), roof(on, on + 14)], cues: [...f.cues, { s: d - 0.3 - 0.12 * v, press: 'down' }, { s: edge - 0.3, press: 'jump' }] };
  }
  return {
  boxes: [
    roof(0, 38.5), block(-W, W, 0.95, 2.6, 14, 15.5, { look: 'beam' }), block(-W, W, 0.95, 2.1, 30, 36, { look: 'beam' }),
    roof(38.5 + 0.62 * v, 52.5 + 0.62 * v),
  ],
  cues: [
    { s: 13.7 - 0.25 * v, press: 'down' }, { s: 29.7 - 0.12 * v, press: 'down' }, { s: 38.2, press: 'jump' },
  ],
}; });

/** A gap too wide to jump, with a wall to run along. */
const wallrun = recipe('wallrun', 3, (v) => 28 + 1.6 * v, 0, (v, r) => { const gap = r.at(1.6, 1.42, 1.6), x = r.at(3, 2.7, 3.1); return {
  length: 28 + gap * v,
  boxes: [
    roof(0, 14), roof(14 + gap * v, 28 + gap * v),
    block(x, x + 0.7, -DEEP, r.at(5.5, 4.8, 8), 12, 14 + 1.3 * v, { run: true, look: 'wall' }),
  ],
  cues: [
    { s: 2, x: x - 0.8 }, { s: 13.6, press: 'jump', x: x + 1 },
    { s: 14 + 1.05 * v, press: 'jump', x: 0 },
  ],
}; });

/** Climb to the next roof. */
const climb = recipe('climb', 3, () => 46, 4.2, (v, r) => { const h = r.at(4.2, 3.9, 4.2), top = r.plain ? null : flow(v, r, 31, h, 1 + r.of(2)); return {
  rise: h, length: top ? top.end + 13 : 46,
  boxes: [roof(0, 16), roof(16, top ? top.end + 13 : 46, h, { climb: true }), ...(top?.boxes ?? [block(-W, W, 4.2, 5, 30, 30.8)])],
  cues: [{ s: 15.7 - 0.28 * v, press: 'jump' }, ...(top?.cues ?? [{ s: 29.7 - 0.12 * v, press: 'jump' as const }])],
}; });

/** Swing across on a bar. */
const bars = recipe('bars', 4, (v) => 29.1 + 0.83 * v, 0, (v, r) => {
  const at = 14.3 + 0.33 * v;
  return {
    boxes: [roof(0, 14), roof(at + 0.8 + 0.5 * v, 29.1 + 0.83 * v)],
    bars: [{ x0: -W, x1: W, y: 3.1, s: at }],
    cues: [{ s: 13.6, press: 'jump', circle: !r.is(0.4) }],
  };
});

/** Hang from the ledge and move along it to the opening in the rail. */
/** A plain way up between two areas, for when the city has come down too far. */
export const RISE: Recipe = recipe('rise', 1, () => 30, 5, () => ({ boxes: [roof(0, 4), roof(4, 24, 5, { ramp: 5, climb: false }), roof(24, 30, 5)], cues: [] }), false);

const ledge = recipe('ledge', 3, () => 48, 3.6, (v, r) => { const x = r.at(2.6, 2, 3.2), top = r.plain ? null : flow(v, r, 35, 3.6, 1); return {
  length: top ? top.end + 13 : 48,
  boxes: [
    roof(0, 16), roof(16, top ? top.end + 13 : 48, 3.6),
    block(-W, x - 1.2, 3.6, r.at(5.4, 4.9, 6.2), 16.15, 16.6, { look: 'wall' }),
    ...(top?.boxes ?? [block(-W, W, 4.55, 6, 34, 35, { look: 'beam' })]),
  ],
  cues: [
    { s: 15.7 - 0.28 * v, press: 'jump', hangX: x }, { s: 18, x: 0 }, ...(top?.cues ?? [{ s: 33.7 - 0.25 * v, press: 'down' as const }]),
  ],
}; });

/** The big one: from building to building. */
const leap = recipe('leap', 5, (v) => 46 + 1.12 * v, -6, (v, r) => { const gap = r.at(1.12, 1, 1.12), y = r.at(-6, -6.6, -5.7); return {
  rise: y, length: 46 + gap * v,
  boxes: [roof(0, 22), roof(22 + gap * v, 46 + gap * v, y)],
  leaps: [{ x0: -W, x1: W, y: 0, s: 22 }],
  cues: [{ s: 21.7, press: 'jump', flip: 0.55 }],
}; });

/** Dive through a window, then jump on. */
const dive = recipe('dive', 4, (v) => 50 + 0.5 * v, 0, (v) => ({
  boxes: [
    roof(0, 36), roof(36 + 0.5 * v, 50 + 0.5 * v),
    block(-W, W, 0, 1, 20, 20.4, { look: 'wall' }), block(-W, W, 2.2, 4.5, 20, 20.4, { look: 'wall' }),
  ],
  dives: [{ x0: -W, x1: W, y0: 1, y1: 2.2, s0: 20, s1: 20.4 }],
  cues: [{ s: 19.7 - 0.5 * v, press: 'jump' }, { s: 19.7 - 0.22 * v, press: 'down' }, { s: 35.7, press: 'jump' }],
}));

/** Run off the edge; the landing is so hard that it needs a roll. */
const drop = recipe('drop', 2, () => 56, -6.5, (v, r) => { const y = r.at(-6.5, -7.1, -6), more = r.plain ? null : flow(v, r, 46, y, 1); return {
  rise: y, length: more ? more.end + 13 : 56,
  boxes: [roof(0, 18), roof(12, more ? more.end + 13 : 56, y, { climb: false }), ...(more?.boxes ?? [block(-W, 0.4, -6.5, -3.7, 40, 42)])],
  cues: more?.cues ?? [{ s: 30, x: 2.2 }, { s: 43, x: 0 }],
}; });

/** A steep metal roof: the feet slip, the runner slides down it and jumps off its end. */
const slant = recipe('slant', 3, (v) => 60 + 0.6 * v, -7.6, (v, r) => { const long = r.at(14, 12.5, 18), low = -long * r.at(6.4 / 14, 0.44, 0.47), e = 16 + long, on = e + r.at(0.6, 0.45, 0.6) * v; return {
  rise: low - 1.2, length: on + 30,
  boxes: [roof(0, 16), roof(16, e, 0, { ramp: low, climb: false }), roof(on, on + 30, low - 1.2)],
  cues: [{ s: e - 0.6, press: 'jump' }],
}; });

/** Up a long sloping roof and over the gap behind its top. */
const incline = recipe('incline', 2, (v) => 60 + 0.5 * v, 4.6, (v, r) => { const h = r.at(4.6, 3.4, 5.4), top = 12 + h * r.at(19 / 4.6, 4, 4.8), e = top + r.at(11, 10, 15), on = e + r.at(0.5, 0.42, 0.52) * v; return {
  rise: h, length: on + 18,
  boxes: [roof(0, 12), roof(12, top, h, { ramp: h, climb: false }), roof(top, e, h), roof(on, on + 18, h)],
  cues: [{ s: e - 0.3, press: 'jump' }],
}; });

/** A cable across a whole street. */
const zipline = recipe('zipline', 4, () => 78, -7, (_, r) => { const long = r.at(43, 34, 60), y = 3.3 - (7.2 / 43) * long; return {
  rise: y - 3.1, length: 35 + long,
  boxes: [roof(0, 14), roof(9 + long, 35 + long, y - 3.1)],
  zips: [{ x: 0, s0: 12, y0: 3.3, s1: 12 + long, y1: y }],
  cues: [{ s: 13.5, press: 'jump' }],
}; });

/** A rope that hangs from a crane, in the middle of a wide gap. */
const rope = recipe('rope', 4, (v) => 33 + 1.08 * v, 0, (v) => {
  const at = 13.95 + 0.36 * v;
  return {
    boxes: [roof(0, 14), roof(at + 1 + 0.72 * v, 33 + 1.08 * v)],
    bars: [{ x0: -1.9, x1: 1.9, y: 8.2, s: at, rope: 5.8 }],
    cues: [{ s: 13.6, press: 'jump' }],
  };
});

/** Desks to the left and right of the way, as somebody has pushed them there. */
const desks = (r: Pick, desk: (x0: number, x1: number, s: number) => Box, at: number[]) => at.flatMap((s) => [-1, 1].flatMap((side) => { const x = r.at(3.3, 3.15, 3.6), w = r.at(1.25, 1.1, 1.4); return r.is(0.62) ? [desk(side * x - w, side * x + w, s + r.at(0, -0.6, 0.6))] : []; }));

/** Through the window of the house on the other side, across the desks of an office, and out through the far window. */
const office = recipe('office', 5, (v) => 75 + 1.07 * v, -1.8, (v, r) => {
  const turned = r.is(0.5), low = turned ? 15.5 : 28, a = 20 + 0.62 * v, b = a + 39, y = -1.8, desk = (x0: number, x1: number, s: number) => block(x0, x1, y, y + 0.76, s, s + 0.85, { look: 'table', room: true });
  return {
    boxes: [
      roof(0, 20), roof(a, b, y, { room: true }), block(-W, W, 3, 8.6, a, b, { look: 'ceiling', room: true }),
      ...(r.plain ? [desk(-4.6, -2, a + 8), desk(1.9, 4.5, a + 10.5), desk(2.2, 4.8, a + 31), desk(-4.7, -2.1, a + 4.5)] : desks(r, desk, [4.5, 8, 11, 21.5, 24.5, 31.5, 34.5].map((s) => a + s))),
      desk(-W, W, a + (turned ? 27.5 : 16.5)),
      block(-W, W, y + 0.95, 3, a + low, a + low + 0.5, { look: 'beam', room: true }),
      roof(b + 0.45 * v, 75 + 1.07 * v, -1.8),
    ],
    panes: [{ x0: -W, x1: W, y0: y, y1: 3, s: a + 0.12 }, { x0: -W, x1: W, y0: y, y1: 3, s: b - 0.12 }],
    cues: [{ s: 19.7, press: 'jump' }, { s: a + (turned ? 27.2 : 16.2) - 0.12 * v, press: 'jump' }, { s: a + low - 0.3 - 0.2 * v, press: 'down' }, { s: b - 0.35, press: 'jump' }],
  };
});

/** Down a cable, straight through the window of a lower house, and out on its other side. */
const breach = recipe('breach', 4, (v) => 98 + 0.45 * v, -7, (v, r) => {
  const y = -7, i = r.at(50, 45, 57), e = i + 27, on = e + r.at(0.45, 0.4, 0.45) * v, desk = (x0: number, x1: number, s: number) => block(x0, x1, y, y + 0.76, s, s + 0.85, { look: 'table', room: true });
  return {
    length: on + 21,
    boxes: [
      roof(0, 14), roof(i, e, y, { room: true }), block(-W, W, -2.2, 3.4, i, e, { look: 'ceiling', room: true }),
      ...(r.plain ? [desk(-4.8, -2.3, 60), desk(2.3, 4.8, 63.5), desk(-4.6, -2.1, 69)] : desks(r, desk, [10, 13.5, 17, 21].map((s) => i + s))), roof(on, on + 21, -7),
    ],
    zips: [{ x: 0, s0: 12, y0: 3.3, s1: i + 7, y1: -3.9 }],
    panes: [{ x0: -W, x1: W, y0: y, y1: -2.2, s: i + 0.12 }, { x0: -W, x1: W, y0: y, y1: -2.2, s: e - 0.12 }],
    cues: [{ s: 13.5, press: 'jump' }, { s: e - 0.35, press: 'jump' }],
  };
});

/** A gap nobody can jump. A billboard on the edge tips over, crashes down across it, and becomes the bridge. */
const billboard = recipe('billboard', 2, () => 56, 0, (_, r) => ({
  boxes: [roof(0, 16), roof(r.at(31, 28, 31), 56), block(-1.7, 1.7, -0.2, 0.12, 15.5, 31.7, { look: 'panel' })],
  cues: [{ s: 1, x: 0 }],
}));

/** An old bridge of planks: its far end breaks away as soon as someone steps on it. */
const planks = recipe('planks', 3, (v) => 52 + 0.5 * v, 0, (v, r) => { const e = r.at(28, 24, 32), on = e + r.at(0.5, 0.42, 0.52) * v; return {
  length: on + 24,
  boxes: [roof(0, 15), block(-1.2, 1.2, -0.25, 0.02, 14.9, e, { look: 'plank' }), roof(on, on + 24)],
  cues: [{ s: 1, x: 0 }, { s: e - 0.3, press: 'jump' }],
}; });

/** How fast the train goes. */
export const TRAIN = 7;
/** Down onto the roof of a moving train, under a signal bridge, and up onto the house it drives into. */
const train = recipe('train', 5, () => 108, -1.65, (v, r) => {
  const y = -2.6, fast = v + TRAIN, e = r.at(84, 78, 98), g = r.at(56, 44, e - 26);
  return {
    length: e + 24,
    boxes: [
      roof(0, 16), block(-1.6, 1.6, y - 3.5, y, 16, e, { look: 'train', moves: TRAIN }),
      block(-W, W, y + 0.95, y + 2.3, g, g + 0.6, { look: 'gantry' }), roof(e, e + 24, -1.65),
    ],
    cues: [{ s: 1, x: 0 }, { s: g - 0.3 - 0.2 * fast, press: 'down' }, { s: e - 0.3 - 0.12 * fast, press: 'jump' }],
  };
});

/** Two steel girders on the ropes of a crane, as wide as a foot is long, with a gap between them. */
const girder = recipe('girder', 3, (v) => 58 + 0.36 * v, 0, (v, r) => {
  const a = r.at(27, 23, 30), b = a + 0.36 * v, c = r.at(9, 7.5, 13);
  return {
    length: b + c + 22,
    boxes: [roof(0, 15), block(-0.3, 0.3, -0.36, 0.02, 14.8, a, { look: 'girder', thin: true }), block(-0.3, 0.3, -0.36, 0.02, b, b + c + 0.2, { look: 'girder', thin: true }), roof(b + c, b + c + 22)],
    cues: [{ s: 1, x: 0 }, { s: a - 0.25, press: 'jump' }],
  };
});

/** Two gates that close while the runner comes nearer. Only a slide still gets through. */
const gates = recipe('gates', 2, () => 60, 0, (v, r) => {
  const x1 = r.at(0, -2, 0.4), x2 = r.at(2.2, 0.2, 2.2), gate = (x: number, s: number) => [
    block(-W, x - 1.7, 0, 3.6, s, s + 0.4, { look: 'wall' }), block(x + 1.7, W, 0, 3.6, s, s + 0.4, { look: 'wall' }),
    block(x - 1.7, x + 1.7, 3, 3.6, s, s + 0.4, { look: 'wall' }), block(x - 1.7, x + 1.7, 0.95, 3, s + 0.14, s + 0.26, { look: 'gate' }),
  ];
  return {
    boxes: [roof(0, 60), ...gate(x1, 18), ...gate(x2, 42)],
    cues: [{ s: 1, x: x1 }, { s: 17.7 - 0.25 * v, press: 'down' }, { s: 21, x: x2 }, { s: 41.7 - 0.25 * v, press: 'down' }, { s: 45, x: 0 }],
  };
});

/** Hanging under a helicopter: down into the street, along between the houses and up again to the next roof. */
const heli = recipe('heli', 4, () => 84, 0, (_, r) => { const e = r.at(64, 60, 84); return {
  length: e + 20,
  boxes: [roof(0, 14), roof(e - 7, e + 20)],
  zips: [{ x: 0, s0: 12, y0: 3.3, s1: e, y1: 4.5, sag: r.at(1.7, 1.4, 2.4), heli: true }],
  cues: [{ s: 13.5, press: 'jump' }],
}; });

/** A wrecking ball swings through a brick wall and opens the only way through it. */
const wreck = recipe('wreck', 3, (v) => 74 + 0.5 * v, 0, (v) => ({
  boxes: [
    roof(0, 52), block(-W, -1.45, 0, 3.2, 36, 36.3, { look: 'bricks' }), block(1.45, W, 0, 3.2, 36, 36.3, { look: 'bricks' }),
    roof(52 + 0.5 * v, 74 + 0.5 * v),
  ],
  cues: [{ s: 1, x: 0 }, { s: 51.7, press: 'jump' }],
}));

/** The roof breaks up and falls into the house. Only a strip in the middle holds, and it has a hole. */
const collapse = recipe('collapse', 4, (v) => 52 + 0.4 * v, 0, (v, r) => {
  const a = r.at(32, 28, 33), b = a + 0.4 * v;
  return {
    length: b + 20,
    boxes: [roof(0, 16), block(-1.3, 1.3, -0.24, 0, 15.9, a, { look: 'slab' }), block(-1.3, 1.3, -0.24, 0, b, b + 6.1, { look: 'slab' }), roof(b + 6, b + 20)],
    cues: [{ s: 1, x: 0 }, { s: a - 0.3, press: 'jump' }],
  };
});

export const RECIPES: readonly Recipe[] = [hurdles, ducts, incline, drop, wallrun, slant, climb, ledge, bars, rope, zipline, breach, dive, office, billboard, planks, train, girder, gates, heli, wreck, collapse, leap];
