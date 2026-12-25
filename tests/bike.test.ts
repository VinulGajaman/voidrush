import { describe, expect, it } from 'vitest';
import { Moto, Rider, type BikeEvent } from '../src/bike/moto';
import { Track } from '../src/bike/track';
import type { Input } from '../src/sim/types';

const quiet: Input = { steer: 0, jump: false, down: false, up: false };
function ride(seed: number, play: (m: Moto, r: Rider) => Input, wet = false, only?: ConstructorParameters<typeof Track>[1]) {
  const t = new Track(seed, only), m = new Moto(t, wet), rider = new Rider(), events: BikeEvent[] = []; let lean = 0, nod = 0, jerk = 0, deep = 0;
  while (m.clock < 150 && m.phase !== 'done' && !(m.phase === 'spill' && m.time > 1.5)) {
    const p = m.pitch, y = m.y, flips = m.flips; m.step(play(m, rider)); events.push(...m.events); m.events.length = 0; if (m.phase === 'spill') continue;
    lean = Math.max(lean, Math.abs(m.lean)); if (!m.trick && m.flips === flips) { nod = Math.max(nod, Math.abs(m.pitch)); jerk = Math.max(jerk, Math.abs(m.pitch - p)); } deep = Math.max(deep, m.front, m.rear); expect(Math.abs(m.y - y)).toBeLessThan(0.35);
  }
  return { t, m, events, lean, nod, jerk, deep };
}
describe('the rally bike', () => {
  it('every track begins and ends in the middle and is smooth between', () => {
    for (let n = 1; n <= 120; n++) {
      const t = new Track(n); expect(t.mid(0)).toBe(0); expect(Math.abs(t.mid(t.length - 40))).toBeLessThan(1e-6); expect(t.top(0)).toBeCloseTo(0); expect(t.top(t.length)).toBeCloseTo(t.rise, 5); expect(t.length).toBeGreaterThan(600); expect(t.length).toBeLessThan(1180);
      for (let s = 0; s < t.length; s += 0.5) { expect(Math.abs(t.mid(s))).toBeLessThan(9.5); expect(Math.abs(t.curve(s))).toBeLessThan(0.042); const a = t.top(s), b = t.top(s + 0.5); if (a !== null && b !== null && !t.lips.some((l) => l >= s && l <= s + 0.5)) expect(Math.abs(a - b), `${n} at ${s}`).toBeLessThan(0.42); }
      for (const g of t.gaps) expect(Math.abs(t.mid(g.a - 5) - t.mid(g.b + 5))).toBeLessThan(0.01);
    }
  });
  for (const [name, more] of [['calm', {}], ['fast', { up: true }], ['slow', { down: true }]] as const) it(`can be ridden ${name}`, () => {
    let fell = 0, flips = 0, tricks = 0; const speeds: number[] = [];
    for (let n = 1; n <= 40; n++) { const r = ride(n, (m, rider) => Object.assign(rider.play(m), more), n % 2 === 0); if (r.m.phase !== 'done') { fell++; console.log(name, n, r.m.s.toFixed(0), r.t.scenes.find((q) => q.b > r.m.s)?.kind, r.events.slice(-4).map((e) => e.what + e.k.toFixed(2)).join()); } speeds.push(r.t.length / r.m.clock); flips += r.events.filter((e) => e.what === 'trick' && e.k === 1).length; tricks += r.events.filter((e) => e.what === 'trick').length; if (n < 4) console.log(name, r.t.length.toFixed(0), 'time', r.m.clock.toFixed(1), 'lean', r.lean.toFixed(2), 'nod', r.nod.toFixed(2), 'jerk', r.jerk.toFixed(3), 'deep', r.deep.toFixed(2), r.events.map((e) => e.what[0] + e.k.toFixed(1)).join(' ')); }
    console.log(name, 'fell', fell, 'tricks', tricks, 'flips', flips, 'mean speed', (speeds.reduce((a, b) => a + b) / speeds.length).toFixed(1)); expect(fell).toBeLessThanOrEqual(name === 'fast' ? 2 : 0);
  });
  it('goes aside at once, stops at once, and never the wrong way', () => {
    const t = new Track(3, ['bends']), m = new Moto(t); while (m.s < 47) m.step(quiet); const u = m.u; for (let k = 0; k < 18; k++) { m.step({ ...quiet, steer: -1 }); expect(m.vu).toBeLessThanOrEqual(0); } expect(u - m.u).toBeGreaterThan(0.3); for (let k = 0; k < 40; k++) m.step(quiet); expect(Math.abs(m.vu)).toBeLessThan(0.5);
  });
  it('who steers into a stone is thrown off, and lies still after a while', () => {
    const t = new Track(5, ['slalom']), stone = t.things.find((q) => q.kind === 'stone' && Math.abs(q.u) < 2)!, r = ride(5, (m) => ({ ...quiet, steer: Math.max(-1, Math.min(1, (stone.u - m.u) * 3)) }), false, ['slalom']); expect(r.m.phase).toBe('spill'); expect(r.events.some((e) => e.what === 'spill')).toBe(true); expect(r.m.body.blows).toBeGreaterThan(0);
  });
});
