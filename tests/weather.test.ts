import { expect, it } from 'vitest';
import { lampsOf } from '../src/game/lamps';
import { INNER } from '../src/game/dressing';
import { between, BLEND, MOODS, now, PROGRAM, sky, SUN, Weather, type MoodName } from '../src/game/weather';
import { WET, wetness } from '../src/game/water';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';

const bright = (v: readonly number[]) => v[0] + v[1] + v[2];
const names = Object.keys(MOODS) as MoodName[];

it('every mood comes up, and the light only changes its place in the sky while it is out', () => {
  expect(new Set(PROGRAM.map((p) => p[0]))).toEqual(new Set(names));
  const w = new Weather(), whole = PROGRAM.reduce((t, p) => t + p[1] + BLEND, 0), seen = new Set<string>();
  let before = SUN.clone(), beam = bright(w.mood.beam), most = 0;
  for (let t = 0; t < whole * 1.2; t += 1 / 30) {
    w.update(1 / 30);
    const moved = SUN.angleTo(before), light = bright(w.mood.beam);
    // Nobody may see a shadow jump: a big step is only allowed in the dark between two lights.
    if (moved > 0.01) expect(Math.max(light, beam)).toBeLessThan(0.2);
    else most = Math.max(most, moved * 30);
    before = SUN.clone(); beam = light;
    for (const n of names) if (MOODS[n] === w.mood) seen.add(n);
    for (const u of Object.values(sky)) { const v = u.value; for (const x of typeof v === 'number' ? [v] : v.toArray()) expect(Number.isFinite(x)).toBe(true); }
  }
  expect(seen).toEqual(new Set(names));
  expect(most).toBeLessThan(0.06);
});

it('floors get wet in the rain, stay wet after it, and dry again', () => {
  const w = new Weather();
  w.choose('evening', true);
  expect(now.soak.value).toBe(0);
  const wet = () => { let n = 0; for (let x = -5; x < 5; x += 0.5) for (let z = 0; z < 80; z += 0.5) if (wetness(x, z) > 0.25) n++; return n; };
  const dry = wet();
  w.choose('rain');
  for (let t = 0; t < 20; t += 0.1) w.update(0.1);
  expect(now.soak.value).toBe(1);
  // Pools grow, but the roof never turns into a lake.
  expect(wet()).toBeGreaterThan(dry * 1.4); expect(wet()).toBeLessThan(20 * 160 * 0.72);
  w.choose('evening');
  for (let t = 0; t < 10; t += 0.1) w.update(0.1);
  expect(now.soak.value).toBeGreaterThan(0.6);
  for (let t = 0; t < 60; t += 0.1) w.update(0.1);
  expect(now.soak.value).toBe(0);
  expect(WET.full).toBeLessThan(1);
});

it('lightning is never a flicker', () => {
  const w = new Weather();
  let rises = 0, was = 0, up = false, thunder = 0;
  w.onThunder = () => thunder++;
  w.choose('rain', true);
  for (let t = 0; t < 300; t += 1 / 60) { w.update(1 / 60); const f = now.flash.value; if (f > was + 1e-6) { if (!up) rises++; up = true; } else up = false; was = f; expect(f).toBeLessThanOrEqual(1.7); }
  expect(thunder).toBeGreaterThan(8);
  expect(rises).toBeLessThanOrEqual(thunder * 2);
});

it('a blend between two moods starts and ends exactly there', () => {
  for (const a of names) for (const b of names) { expect(between(MOODS[a], MOODS[b], 1).exposure).toBeCloseTo(MOODS[b].exposure); expect(between(MOODS[a], MOODS[b], 0).beam[0]).toBeCloseTo(MOODS[a].beam[0]); }
});

it('lamps light the way on every roof and never stand in it', () => {
  let lamps = 0, metres = 0;
  for (const seed of [1, 4, 7]) {
    const course = new Course(seed), r = new Runner(course), bot = new Bot(course), all = new Map<string, { side: number; s: number }>();
    while (r.s < 600 && r.mode !== 'dead') { course.update(r.s, r.time); r.step(bot.play(r)); r.events.length = 0; for (const l of lampsOf(course)) all.set(l.s.toFixed(1), l); }
    for (const l of all.values()) { lamps++; for (const b of course.boxes) if (b.look !== 'floor' && !b.ramp) expect(l.s > b.s0 && l.s < b.s1 && l.side * (INNER + 0.45) > b.x0 && l.side * (INNER + 0.45) < b.x1 && b.y0 < -1e3).toBe(false); }
    metres += r.s;
  }
  expect(metres / lamps).toBeLessThan(26);
});
