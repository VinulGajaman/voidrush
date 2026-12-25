import { describe, expect, it } from 'vitest';
import { Rain } from '../src/car/rain';

const go = (rain: Rain, seconds: number, speed: number, falls = 0) => { for (let t = 0; t < seconds; t += 1 / 60) rain.step(1 / 60, falls, speed, null, t); };

describe('drops on the windshield', () => {
  it('small ones sit still while the car is slow, a heavy one runs down', () => {
    const rain = new Rain(); rain.add(0, 0.5, 1.5); rain.add(0.4, 0.5, 5.4); const [small, big] = [...rain.drops]; go(rain, 1, 5);
    expect(small.v).toBeCloseTo(0.5, 4); expect(big.v).toBeLessThan(0.49);
  });
  it('the wind at speed pushes them up and out to the sides', () => {
    const rain = new Rain(); rain.add(-0.4, 0.3, 2.4); rain.add(0.4, 0.3, 2.4); const [l, r] = [...rain.drops]; go(rain, 1, 50);
    expect(l.v).toBeGreaterThan(0.33); expect(r.v).toBeGreaterThan(0.33); expect(l.u).toBeLessThan(-0.4); expect(r.u).toBeGreaterThan(0.4);
  });
  it('two that touch become one with the water of both', () => {
    const rain = new Rain(); rain.add(0, 0.5, 1.5); rain.add(0.002, 0.5, 1.5); go(rain, 0.02, 0);
    expect(rain.drops.length).toBe(1); expect(rain.drops[0].r).toBeCloseTo(1.5 * Math.cbrt(2), 3);
  });
  it('the wiper takes away what it goes over and nothing else', () => {
    const rain = new Rain(); rain.add(0, 0.3, 1); rain.add(0, 0.95, 1); rain.step(0.01, 0, 0, { u: 0.28, v: 0, long: 0.62, from: 0, to: 1.75 }, 0);
    expect(rain.drops.map((d) => d.v)).toEqual([0.95]);
  });
  it('stay few and small in the heaviest rain, also without a wiper', () => {
    for (const speed of [0, 25, 55]) { const rain = new Rain(); go(rain, 20, speed, 1); expect(rain.drops.length, `${speed}`).toBeLessThanOrEqual(300); expect(rain.drops.length).toBeGreaterThan(30); const s = rain.drops.map((d) => d.r).sort((a, b) => a - b); expect(s[s.length >> 1]).toBeLessThan(2.6); }
  });
});
