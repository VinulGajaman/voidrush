import { describe, expect, it } from 'vitest';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import type { Input } from '../src/sim/types';
import { Flight, Pilot } from '../src/wing/flight';
import { CANYON, DROP, EDGE, Route } from '../src/wing/route';

/** Flies one whole route; the hands decide what is pressed. */
function fly(seed: number, hands: (f: Flight, r: Route) => Input, wild = false) {
  const r = new Route(seed, undefined, wild), f = new Flight(r, 0, 11), seen = { top: 0, wide: 0, load: 0 };
  while (f.time < 60 && f.phase !== 'down' && f.phase !== 'hit') { f.step(hands(f, r)); seen.top = Math.max(seen.top, f.speed); seen.wide = Math.max(seen.wide, Math.abs(f.x)); seen.load = Math.max(seen.load, f.load); }
  return { f, r, ...seen };
}
const none: Input = { steer: 0, jump: false, down: false, up: false };
const seeds = Array.from({ length: 60 }, (_, i) => i + 1);

describe.each([['city', false], ['forest', true]] as const)('the wingsuit in the %s', (map, wild) => {
  it('brings a good pilot down on the roof every time, at speeds and loads a person knows', () => {
    for (const seed of seeds) {
      const p = new Pilot(), { f, top, wide, load } = fly(seed, (q) => p.play(q), wild);
      expect(f.phase, `seed ${seed} at ${f.s.toFixed(0)}`).toBe('down');
      expect(top).toBeGreaterThan(38); expect(top).toBeLessThan(62); expect(load).toBeLessThan(4.5); expect(wide).toBeLessThan(CANYON);
      expect(f.speed).toBeLessThan(25); expect(-f.vy).toBeLessThan(8); expect(f.time).toBeGreaterThan(20); expect(f.time).toBeLessThan(35);
    }
  });
  it('is easy: whoever holds a key toward the opening and reacts late gets through nearly always', () => {
    let ok = 0;
    for (const seed of seeds) {
      const late: number[] = [];
      const { f } = fly(seed, (q, r) => { const g = r.gates.find((k) => k.s > q.s - 1), m = g && g.s - q.s < 130 ? g.x - q.x - q.vx * 0.35 : 0; late.push(Math.abs(m) > 2 ? Math.sign(m) : 0); return { ...none, steer: late.length > 24 ? late.shift()! : 0 }; }, wild);
      if (f.phase === 'down') ok++;
    }
    expect(ok).toBeGreaterThan(54);
  });
  it('is no film: with the hands in the lap most flights end at a wall', () => {
    expect(seeds.filter((seed) => fly(seed, () => none, wild).f.phase === 'down').length).toBeLessThan(30);
  });
  it('goes where the keys say and stops when they are let go', () => {
    const r = new Route(3, ['open'], wild), f = new Flight(r, 0, 11); while (f.phase === 'dive') f.step(none);
    for (let i = 0; i < 90; i++) f.step({ ...none, steer: 1 }); expect(f.vx).toBeGreaterThan(8); expect(f.bank).toBeGreaterThan(0.2);
    for (let i = 0; i < 48; i++) f.step(none); expect(Math.abs(f.vx)).toBeLessThan(3);
    const y = f.y - r.y(f.s); for (let i = 0; i < 90; i++) f.step({ ...none, up: true }); expect(f.y - r.y(f.s)).toBeGreaterThan(y + 2);
  });
  it('rises and sinks at once, by the same amount, and stays on the height where the key is let go', () => {
    for (const up of [true, false]) {
      const r = new Route(3, ['open'], wild), f = new Flight(r, 0, 11); while (f.phase === 'dive') f.step(none); for (let i = 0; i < 120; i++) f.step(none);
      const y = () => (f.y - r.y(f.s)) * (up ? 1 : -1), from = y(), at: number[] = []; for (let i = 0; i < 300; i++) { f.step({ ...none, up: up && i < 60, down: !up && i < 60 }); at.push(y() - from); }
      expect(at[35]).toBeGreaterThan(0.8); expect(at[60]).toBeGreaterThan(2.5); expect(Math.max(...at) - at[299]).toBeLessThan(1); expect(at[299]).toBeGreaterThan(3); expect(at[299]).toBeLessThan(8);
    }
  });
  it('has a line of arrows that leads through every opening, clearly under or over what hangs there', () => {
    for (const seed of seeds) { const r = new Route(seed, undefined, wild), o = { x: 0, y: 0 }; for (let s = EDGE + 30; s < r.roof - 5; s += 0.5) { r.line(s, o); for (const b of r.solids) if (s > b.s0 - 0.8 && s < b.s1 + 0.8) expect(o.x > b.x0 - 1.2 && o.x < b.x1 + 1.2 && o.y > b.y0 - 1.2 && o.y < b.y1 + 1.2, `seed ${seed} at ${s}: ${b.kind}`).toBe(false); } }
  });
  it('is part of the run: dead end, window, flight, roll, and on it goes', () => {
    for (const seed of [2, 5, 9, 14]) {
      const c = new Course(seed, { fly: 6, map }), r = new Runner(c), b = new Bot(c), what: string[] = []; let panes = 0, after = 0, rolled: boolean | null = null;
      for (let i = 0; i < 120 * 75 && r.mode !== 'dead' && after < 120 * 8; i++) {
        c.update(r.s, r.time); r.step(b.play(r));
        for (const e of r.events) { if (e.type === 'wing') what.push(e.what); if (e.type === 'glass' && r.mode === 'fly') panes++; if (e.type === 'land' && what.at(-1) === 'down') rolled ??= e.roll; }
        r.events.length = 0; if (what.at(-1) === 'down') after++;
      }
      expect(r.mode, `seed ${seed}, ${what}`).not.toBe('dead'); expect(what[0]).toBe('off'); expect(what.at(-1)).toBe('down'); expect(what).toContain('chute'); if (!wild) expect(panes).toBeGreaterThan(0); expect(rolled).toBe(true);
      expect(r.y).toBeLessThan(-DROP + 25);
      const s = r.soar!; expect(c.levelAt(s.s0 + EDGE + 400, null)).toBeLessThanOrEqual(s.y0);
    }
  });
});
