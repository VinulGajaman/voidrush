import { describe, expect, it } from 'vitest';
import { Runner } from '../src/sim/runner';
import { STEP, T, cruiseAt } from '../src/sim/tuning';
import type { Box, Input, SimEvent, Solids } from '../src/sim/types';

const floor = (s0 = -5, s1 = 500, y1 = 0): Box => ({ x0: -5, x1: 5, y0: y1 - 60, y1, s0, s1 });
const world = (boxes: Box[], more: Partial<Solids> = {}): Solids => ({ boxes, bars: [], leaps: [], dives: [], ...more });

/** Runs a world; `play` is called before every step and may press keys. */
function run(w: Solids, seconds: number, play: (r: Runner, i: Input) => void = () => {}, speed = 10, at = {}) {
  const r = new Runner(w);
  r.fixedCruise = r.vs = speed;
  Object.assign(r, at);
  const events: SimEvent[] = [];
  let maxY = -Infinity;
  for (let t = 0; t < seconds; t += STEP) {
    const i: Input = { steer: 0, jump: false, down: false, up: false };
    play(r, i);
    r.step(i);
    events.push(...r.events.splice(0));
    maxY = Math.max(maxY, r.y);
  }
  return { r, events, maxY, has: (type: string) => events.some((e) => e.type === type) };
}
/** Presses a key once, the first time a condition holds. */
function once(when: (r: Runner) => boolean, key: 'jump' | 'down') {
  let done = false;
  return (r: Runner, i: Input) => { if (!done && when(r)) { done = true; i[key] = true; } };
}
const both = (...p: ((r: Runner, i: Input) => void)[]) => (r: Runner, i: Input) => p.forEach((f) => f(r, i));

describe('ground', () => {
  it('jumps 1.3 m high', () => {
    const { maxY } = run(world([floor()]), 1, once(() => true, 'jump'));
    expect(maxY).toBeGreaterThan(1.24);
    expect(maxY).toBeLessThan(1.32);
  });
  it.each([[0.1, 2], [0.15, 1]])('a jump pressed %d s before landing gives %d jumps', (early, jumps) => {
    const { events } = run(world([floor()]), 1.2, both(
      once(() => true, 'jump'),
      once((r) => r.mode === 'air' && r.vy < 0 && r.predictLanding().time <= early, 'jump')));
    expect(events.filter((e) => e.type === 'jump')).toHaveLength(jumps);
  });
  it.each([[0.08, true], [0.13, false]])('a jump %d s after the edge works: %s', (late, works) => {
    let left = 0;
    const { has } = run(world([floor(-5, 5)]), 1, (r, i) => {
      if (r.mode === 'air') { left += STEP; if (left >= late && left < late + STEP) i.jump = true; }
    });
    expect(has('jump')).toBe(works);
  });
  it('slides under a 0.9 m ceiling and stays down until it is clear', () => {
    const low: Box = { x0: -5, x1: 5, y0: 0.9, y1: 3, s0: 10, s1: 26 };
    let stood = false;
    const { r } = run(world([floor(), low]), 3, both(once((q) => q.s > 8, 'down'),
      (q) => { if (q.s > 9.8 && q.s < 25.6 && q.mode === 'run') stood = true; }));
    expect(stood).toBe(false);
    expect(r.mode).toBe('run');
    expect(r.s).toBeGreaterThan(27);
  });
  it('vaults a low box without losing speed when jump is pressed', () => {
    const { r, has } = run(world([floor(), { x0: -5, x1: 5, y0: 0, y1: 1.1, s0: 10, s1: 11 }]), 2, once((q) => q.s > 9.4, 'jump'));
    expect(has('vault')).toBe(true);
    expect(has('stumble')).toBe(false);
    expect(r.vs).toBeCloseTo(10, 1);
  });
  it('stumbles over a low box when nothing is pressed', () => {
    let slowest = 99;
    const { has, r } = run(world([floor(), { x0: -5, x1: 5, y0: 0, y1: 1.1, s0: 10, s1: 11 }]), 2, (q) => { slowest = Math.min(slowest, q.vs); });
    expect(has('stumble')).toBe(true);
    expect(slowest).toBeCloseTo(6.5, 1);
    expect(r.mode).not.toBe('dead');
  });
  it('dies on a high wall, but only stumbles on its corner', () => {
    const wall = (x0: number): Box => ({ x0, x1: 5, y0: 0, y1: 4, s0: 10, s1: 11 });
    expect(run(world([floor(), wall(-5)]), 2).r.cause).toBe('hit');
    const clip = run(world([floor(), wall(0.15)]), 2);
    expect(clip.has('stumble')).toBe(true);
    expect(clip.r.mode).toBe('run');
  });
  it('never falls into a box when it lands on the edge', () => {
    for (let from = 4; from < 9.7; from += 0.1) {
      const { r } = run(world([floor(), { x0: -5, x1: 5, y0: 0, y1: 1, s0: 10, s1: 30 }]), 1.6, once((q) => q.s > from, 'jump'));
      if (r.mode !== 'dead') expect(r.y, `jump from ${from}`).toBeGreaterThanOrEqual(1);
    }
  });
  it('dies when it falls', () => {
    expect(run(world([floor(-5, 5)]), 3).r.cause).toBe('fall');
  });
  it('gets faster over three minutes, and then a little more for as long as it lasts', () => {
    const r = new Runner(world([floor(-5, 1e5)]));
    for (let t = 0; t < 185; t += STEP) r.step({ steer: 0, jump: false, down: false, up: false });
    expect(r.vs).toBeGreaterThan(T.speedTop - 0.1); expect(r.vs).toBeLessThan(T.speedTop + 0.6);
    for (let t = 1, was = 0; t < 3600; t += 5) { const v = cruiseAt(t); expect(v).toBeGreaterThanOrEqual(was); expect(v).toBeLessThan(T.speedTop + T.speedMore + 0.001); was = v; }
  });
});

describe('walls and ledges', () => {
  const wall: Box = { x0: 1, x1: 2, y0: -3, y1: 6, s0: 4, s1: 100, run: true };
  const onto = () => both(once((r) => r.s > 4.5, 'jump'), (r, i) => { i.steer = r.s > 4.5 ? 1 : 0; });
  it('runs on a wall for at most 1.6 s', () => {
    let time = 0;
    const { has } = run(world([floor(-5, 5), wall]), 3, both(onto(), (r) => { if (r.mode === 'wall') time += STEP; }));
    expect(has('wall')).toBe(true);
    expect(time).toBeGreaterThan(1.2);
    expect(time).toBeLessThan(1.65);
  });
  it('kicks off sideways', () => {
    const { r, events } = run(world([floor(-5, 5), wall]), 1.5, both(onto(), once((q) => q.mode === 'wall' && q.modeTime > 0.5, 'jump')));
    expect(events.some((e) => e.type === 'jump' && e.kind === 'wall')).toBe(true);
    expect(r.x).toBeLessThan(0);
  });
  const block = (y1: number): Box => ({ x0: -5, x1: 5, y0: 0, y1, s0: 10, s1: 60, climb: true });
  const jumpAt = (s: number) => once((r) => r.s > s, 'jump');
  it('climbs a 3.4 m wall and pulls up', () => {
    const { r, has } = run(world([floor(), block(3.4)]), 3, both(jumpAt(8.5), once((q) => q.mode === 'hang', 'jump')));
    expect(has('climb')).toBe(true);
    expect(r.y).toBeCloseTo(3.4, 3);
    expect(r.mode).toBe('run');
  });
  it('cannot climb a wall that is too high', () => {
    expect(run(world([floor(), block(8)]), 4, jumpAt(7)).has('grab')).toBe(false);
  });
  it('hangs for 3 s, moves along the ledge, then drops', () => {
    let hung = 0;
    const { r, has } = run(world([floor(), block(3.4)]), 4.5, both(jumpAt(6), (q, i) => { if (q.mode === 'hang') { hung += STEP; i.steer = 1; } }));
    expect(hung).toBeCloseTo(3, 1);
    expect(r.x).toBeGreaterThan(3);
    expect(has('slip')).toBe(true);
  });
  it('cannot hang forever over a gap by catching the same ledge again', () => {
    const { r, events } = run(world([floor(-5, 10), { ...floor(14.3, 60), climb: true }]), 8);
    expect(events.filter((e) => e.type === 'grab')).toHaveLength(1);
    expect(r.cause).toBe('fall');
  });
  it('will not pull up into something', () => {
    const rail: Box = { x0: -5, x1: 1, y0: 3.4, y1: 5, s0: 10.15, s1: 10.6 };
    const { r } = run(world([floor(), block(3.4), rail]), 3, both(jumpAt(6), once((q) => q.mode === 'hang' && q.modeTime > 0.2, 'jump')));
    expect(r.mode).toBe('hang');
  });
});

describe('bars', () => {
  const bar = { x0: -3, x1: 3, y: 3.1, s: 9 };
  const w = world([floor(-5, 6)], { bars: [bar] });
  const start = () => once((r) => r.s > 5.6, 'jump');
  it('keeps its energy and does not go round by itself', () => {
    let lo = Infinity, hi = -Infinity, far = 0;
    run(w, 3, both(start(), (r) => {
      if (r.mode !== 'swing') return;
      lo = Math.min(lo, r.energy()); hi = Math.max(hi, r.energy()); far = Math.max(far, Math.abs(r.angle));
    }));
    expect(far).toBeGreaterThan(1);
    expect(hi - lo).toBeLessThan(0.02 * 2 * (T.gravity / T.barLength));
    expect(far).toBeLessThan(Math.PI * 0.7);
  });
  it('goes round with W and slips after 3 turns', () => {
    const { events } = run(w, 6, both(start(), (r, i) => { i.up = r.mode === 'swing'; }));
    expect(events.filter((e) => e.type === 'circle')).toHaveLength(3);
    expect(events.some((e) => e.type === 'slip')).toBe(true);
  });
  it('throws the player forward', () => {
    const { r } = run(world([floor(-5, 6), floor(13, 60)], { bars: [bar] }), 2.5, both(start(), once((q) => q.mode === 'swing' && q.angle > 0.7, 'jump')));
    expect(r.mode).toBe('run');
    expect(r.s).toBeGreaterThan(13);
  });
});

describe('stunts', () => {
  const drop = world([floor(-5, 10), floor(5, 200, -6)]);
  const flipAt = (time: number) => once((r) => r.mode === 'air' && r.modeTime > 0.15 && r.predictLanding().time <= time, 'jump');
  it('flips and rolls without losing speed inside the window', () => {
    const { events, r } = run(world([floor(-5, 10), floor(5, 200, -8)]), 2.4, flipAt(0.6));
    expect(events.some((e) => e.type === 'flip')).toBe(true);
    expect(events.some((e) => e.type === 'land' && e.roll && !e.heavy)).toBe(true);
    expect(r.vs).toBeCloseTo(10, 1);
  });
  it('stumbles when the flip is late, saves a high landing with a roll over the hands when there is no flip', () => {
    expect(run(drop, 2, flipAt(0.25)).has('stumble')).toBe(true);
    const none = run(drop, 2);
    expect(none.events.some((e) => e.type === 'land' && e.roll && !e.heavy)).toBe(true);
    expect(none.has('stumble')).toBe(false);
    expect(run(world([floor(-5, 10), floor(5, 200, -3)]), 2).events.some((e) => e.type === 'land' && e.roll)).toBe(false);
  });
  it('dives through a gap', () => {
    const press = () => both(once((r) => r.s > 5, 'jump'), once((r) => r.mode === 'air' && r.vy < 2, 'down'));
    const hole: Box[] = [{ x0: -5, x1: 5, y0: 0, y1: 1, s0: 10, s1: 10.4 }, { x0: -5, x1: 5, y0: 2.2, y1: 5, s0: 10, s1: 10.4 }];
    const through = run(world([floor(), ...hole], { dives: [{ x0: -5, x1: 5, y0: 1, y1: 2.2, s0: 10, s1: 10.4 }] }), 2.4, press());
    expect(through.events.some((e) => e.type === 'jump' && e.kind === 'dive')).toBe(true);
    expect(through.r.mode).toBe('run');
  });
  it('dives and rolls anywhere, but slides when S is pressed just before landing', () => {
    const at = (time: number) => run(world([floor()]), 1.6, both(once(() => true, 'jump'), once((r) => r.mode === 'air' && r.vy < 2 && r.predictLanding().time <= time, 'down')));
    const dive = at(0.4), slide = at(0.1);
    expect(dive.events.some((e) => e.type === 'land' && e.roll)).toBe(true);
    expect(dive.r.vs).toBeCloseTo(10, 1);
    expect(slide.events.some((e) => e.type === 'land' && e.roll)).toBe(false);
    expect(slide.has('slide')).toBe(true);
  });
  it.each([[0, false, 'front'], [0, true, 'back'], [-1, false, 'left'], [1, false, 'right']])('steer %d, up %s in any jump gives a %s flip', (steer, up, kind) => {
    const { r, events } = run(world([floor()]), 1.2, both(once(() => true, 'jump'), once((q) => q.mode === 'air' && q.modeTime > 0.14, 'jump'),
      (q, i) => { if (q.mode === 'air') { i.steer = steer; i.up = up; } }));
    expect(events.filter((e) => e.type === 'flip').map((e) => 'kind' in e && e.kind)).toEqual([kind]);
    expect(events.some((e) => e.type === 'stumble')).toBe(false);
    expect(r.vs).toBeCloseTo(10, 1);
  });
  it('a press late in an ordinary jump is never punished', () => {
    for (let time = 0.05; time < 0.45; time += 0.02) {
      expect(run(world([floor()]), 1.5, both(once(() => true, 'jump'), once((r) => r.mode === 'air' && r.vy < 0 && r.predictLanding().time <= time, 'jump'))).has('stumble')).toBe(false);
    }
  });
  it('runs on and climbs walls that are not marked', () => {
    const side: Box = { x0: 1, x1: 2, y0: 0, y1: 4, s0: 4, s1: 40 };
    expect(run(world([floor(), side]), 2, both(once((r) => r.s > 4.5, 'jump'), (r, i) => { i.steer = r.s > 4.5 ? 1 : 0; })).has('wall')).toBe(true);
    const front = run(world([floor(), { x0: -5, x1: 5, y0: 0, y1: 3, s0: 10, s1: 60 }]), 3, both(once((r) => r.s > 7, 'jump'), once((r) => r.mode === 'hang', 'jump')));
    expect(front.r.y).toBeCloseTo(3, 3);
  });
  it('a slide jump goes further and lower than a running jump', () => {
    const measure = (slide: boolean) => {
      let from = 0, to = 0;
      const { maxY } = run(world([floor()]), 2, both(slide ? once(() => true, 'down') : () => {}, once((r) => r.s > 3, 'jump'),
        (r) => { if (r.mode === 'air') { from ||= r.s; to = r.s; } }));
      return { far: to - from, maxY };
    };
    const a = measure(false), b = measure(true);
    expect(b.far).toBeGreaterThan(a.far * 1.05);
    expect(b.maxY).toBeLessThan(a.maxY - 0.3);
  });
  it('a leap from the very edge beats an early one', () => {
    const w = world([floor(-5, 20), floor(32, 200, -6)], { leaps: [{ x0: -5, x1: 5, y: 0, s: 20 }] });
    const good = run(w, 3.5, once((r) => r.s > 19.7, 'jump'), 10.5);
    expect(good.events.some((e) => e.type === 'land' && e.roll)).toBe(true);
    const early = run(w, 3.5, once((r) => r.s > 17, 'jump'), 10.5);
    expect(early.events.some((e) => e.type === 'land' && e.roll)).toBe(false);
  });
});

describe('letting go of a bar', () => {
  const bar = { x0: -3, x1: 3, y: 3.1, s: 9 };
  const w = world([floor(-5, 6), floor(13, 60)], { bars: [bar] });
  it.each([0.02, 0.15, 0.3, 0.5, 0.7, 0.9, 1.2, 1.6, 2])('always throws the runner forward, also when Space is pressed %d s after the grab', (after) => {
    let grabbed = NaN, back = false;
    const { r } = run(w, 6, both(once((q) => q.s > 5.6, 'jump'), (q, i) => {
      if (q.mode === 'swing' && grabbed !== grabbed) grabbed = q.time;
      if (q.time - grabbed >= after && !back) { back = true; i.jump = true; }
    }));
    expect(r.mode).toBe('run');
    expect(r.s).toBeGreaterThan(13);
  });
  it('W never drives the swing round backwards', () => {
    let least = 0;
    run(w, 5, both(once((q) => q.s > 5.6, 'jump'), (q, i) => { if (q.mode === 'swing') { i.up = q.modeTime > 0.5; least = Math.min(least, q.turned); } }));
    expect(least).toBeGreaterThan(-Math.PI);
  });
});
