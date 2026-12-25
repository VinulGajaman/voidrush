import { describe, expect, test } from 'vitest';
import { Chauffeur, Drive } from '../src/car/drive';
import { Road } from '../src/car/road';

const run = (seed: number, wet = false) => {
  const road = new Road(seed), d = new Drive(road, wet), who = new Chauffeur(), seen = new Set<string>(); let top = 0, air = 0, bad = false;
  for (let t = 0; t < 90 && d.phase !== 'done' && d.wreck < 1; t += 1 / 120) { d.step(who.play(d)); for (const e of d.events) seen.add(e.what); d.events.length = 0; top = Math.max(top, d.speed); air = Math.max(air, d.car.flying); bad ||= !Number.isFinite(d.car.p.x + d.car.p.y + d.car.p.z + d.car.q.w); }
  return { d, seen, top, air, bad };
};
describe('driving', () => {
  test('the self-driver reaches the end of nearly every road, with everything that belongs to it', () => {
    let done = 0; const n = 40;
    for (let seed = 1; seed <= n; seed++) {
      const r = run(seed, seed % 2 === 0); expect(r.bad).toBe(false); if (r.d.phase !== 'done') continue; done++;
      for (const e of ['open', 'sit', 'shut', 'start', 'go', 'air', 'land', 'glass', 'stop', 'out']) expect(r.seen.has(e), `${seed} ${e}`).toBe(true);
      expect(r.top * 3.6).toBeGreaterThan(180); expect(r.air).toBeGreaterThan(0.5); expect(r.d.car.v.length()).toBeLessThan(1);
    }
    expect(done).toBeGreaterThanOrEqual(n * 0.85);
  }, 60000);
  test('a tap changes the lane and the car stays there, at every speed', () => {
    for (const wet of [false, true]) for (const fast of [false, true]) {
      const road = new Road(3, ['jump']), d = new Drive(road, wet), who = new Chauffeur(); d.others.length = 0; (d as unknown as { blow(): void }).blow = () => {};
      let t0 = -1, most = 0, from = 0, off = 0; const x = () => d.car.p.x - road.x(d.s);
      for (let t = 0; t < 40; t += 1 / 120) { const i = { ...who.play(d), up: fast }; if (fast) d.nitro = 1; if (d.s > 230 && t0 < 0) { t0 = t; from = x(); } if (t0 >= 0) i.steer = t - t0 < 0.5 ? 1 : 0; d.step(i); d.events.length = 0; if (t0 >= 0) { off = x() - from; most = Math.max(most, off); if (t - t0 > 2) break; } }
      expect(off).toBeGreaterThan(1.8); expect(off).toBeLessThan(3.8); expect(most - off).toBeLessThan(0.35);
    }
  });
  test('driving into the others wrecks the car', () => {
    const road = new Road(1), d = new Drive(road), who = new Chauffeur();
    for (let t = 0; t < 30 && d.wreck < 0.5; t += 1 / 120) { d.step(d.s > 70 ? { steer: 1, jump: false, down: false, up: false } : who.play(d)); d.events.length = 0; }
    expect(d.wreck).toBeGreaterThan(0);
  });
  test('the car answers a key at once, stays where the key was let go, and takes the next tap just as well', () => {
    const run = (keys: [number, number, number][], wet: boolean, long: number) => {
      const road = new Road(3, ['bends', 'bends']); road.spawns.length = 0; const d = new Drive(road, wet), i = { steer: 0, jump: false, down: false, up: false };
      while (d.s < 190 || d.speed < 50) d.step(i); const x = () => d.car.p.x - road.x(d.s), from = x(), rows: number[] = [];
      for (let n = 0; n < long * 120; n++) { i.steer = keys.find(([a, b]) => n / 120 >= a && n / 120 < b)?.[2] ?? 0; d.step(i); rows.push(x() - from); } return rows;
    };
    for (const wet of [false, true]) {
      const held = run([[0, 0.5, 1]], wet, 2.5), tapped = run([[0, 0.15, 1], [0.35, 0.5, 1]], wet, 2.5), once = run([[0, 0.15, 1]], wet, 2.5), back = run([[0, 0.25, 1], [0.25, 0.5, -1]], wet, 2.5);
      expect(held[24]).toBeGreaterThan(0.25); expect(held[60]).toBeGreaterThan(1.7); expect(held[299]).toBeGreaterThan(2); expect(Math.max(...held) - held[299]).toBeLessThan(0.25);
      expect(once[299]).toBeGreaterThan(0.35); expect(tapped[299]).toBeGreaterThan(1.7 * once[299]); expect(back.indexOf(Math.max(...back)) / 120 - 0.25).toBeLessThan(0.12); expect(Math.abs(back[299])).toBeLessThan(0.5);
    }
  });
  test('it never goes on to the wrong side for longer than the eye notices, never swings back, and never lifts its wheels', () => {
    for (const wet of [false, true]) for (const side of [-1, 1]) {
      const road = new Road(3, ['bends', 'bends']); road.spawns.length = 0; const d = new Drive(road, wet), i = { steer: 0, jump: false, down: false, up: false }; while (d.s < 190 || d.speed < 50) d.step(i);
      const x = () => (d.car.p.x - road.x(d.s)) * side; let roll = 0; const go = (steer: number, time: number) => { const row: number[] = []; for (let n = 0; n < time * 120; n++) { i.steer = steer * side; d.step(i); row.push(x()); roll = Math.max(roll, Math.abs(Math.asin(2 * (d.car.q.x * d.car.q.y + d.car.q.w * d.car.q.z)))); } return row; };
      while (x() > -1) go(-1, 0.02); go(0, 0.6);
      const a = x(), first = go(1, 0.1).at(-1)!; expect(first - a).toBeGreaterThan(0.28); go(1, 0.15); const b = x(), turned = go(-1, 0.35); expect(Math.max(...turned) - b).toBeLessThan(0.5); expect(turned.indexOf(Math.max(...turned))).toBeLessThan(13);
      go(1, 0.3); const rest = go(0, 1); expect(Math.max(...rest) - rest.at(-1)!).toBeLessThan(0.12); expect(roll).toBeLessThan(0.13);
    }
  });
  test('no car on the road ever vanishes, appears or jumps where it can be seen', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const road = new Road(seed), d = new Drive(road), who = new Chauffeur(), was = d.others.map(() => ({ shown: false, x: 0, z: 0 }));
      for (let t = 0; t < 80 && d.phase !== 'done' && d.wreck < 1; t += 1 / 120) {
        d.step(who.play(d)); d.events.length = 0;
        d.others.forEach((o, i) => { const w = was[i], { x, z } = o.car.p, far = -z - d.s; if (t > 1 && far > -60 && far < 400) { expect(o.shown, `${seed} ${far}`).toBe(w.shown); if (w.shown) expect(Math.hypot(x - w.x, z - w.z)).toBeLessThan(1); } if (o.shown) expect(road.open(-z) && !o.free).toBe(false); w.shown = o.shown; w.x = x; w.z = z; });
      }
    }
  }, 60000);
});
