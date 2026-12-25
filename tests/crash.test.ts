import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Chauffeur, Drive } from '../src/car/drive';
import { touch } from '../src/car/rigid';
import { Vector3 } from 'three/webgpu';
import { Road } from '../src/car/road';

const n = new Vector3(), p = new Vector3();
// The same chances in every run: a test must not pass today and fail tomorrow.
beforeEach(() => { let q = 7919; vi.spyOn(Math, 'random').mockImplementation(() => { q = (q * 1664525 + 1013904223) >>> 0; return q / 4294967296; }); });
afterEach(() => { vi.restoreAllMocks(); });
/** 60 crashes at full speed: into whatever stands beside the lane, on both sides and straight on. */
it('crashes fold metal, keep everything on the road and come to rest', () => {
  let wrecks = 0, rolled = 0, folded = 0;
  for (let seed = 1; seed <= 20; seed++) for (const steer of [-1, 1, 0]) {
    const road = new Road(seed), d = new Drive(road, seed % 2 === 0), who = new Chauffeur(), at = 90 + seed * 7; let over = 0, slowest = 99;
    for (let t = 0; t < 45 && d.wreck < 6; t += 1 / 120) {
      const speed = d.car.v.length(); d.step(d.s > at ? { steer, jump: false, down: false, up: false } : who.play(d)); d.events.length = 0; if (d.wreck < 0) continue;
      if (d.car.upright < 0) over = 1; slowest = Math.min(slowest, d.car.v.length());
      // A crash only ever takes speed away; a hit from behind may add a little.
      expect(d.car.v.length()).toBeLessThan(speed + 9); expect(speed - d.car.v.length()).toBeLessThan(12); expect(d.car.w.length()).toBeLessThan(9);
      if (d.wreck > 5.9) for (const o of d.others) if (o.shown) expect(touch(d.car, o.car, n, p)).toBeLessThan(0.12);
      for (const c of [d.car, ...d.others.filter((o) => o.shown && o.free).map((o) => o.car)]) { const s = -c.p.z; if (road.open(s) || s < 6 || Math.abs(c.p.x - road.x(s)) > 5) continue; const y = c.p.y - road.height(c.p.x, s); if (y > -3) expect(y).toBeGreaterThan(0.1); }
    }
    if (d.wreck < 0) continue; wrecks++; rolled += over; if (Math.max(...Object.values(d.car.crush.into)) > 0.2) folded++;
    if (d.car.p.y > road.y(d.s) - 3) expect(slowest).toBeLessThan(1);
  }
  expect(wrecks).toBeGreaterThan(50); expect(folded).toBeGreaterThan(wrecks * 0.85); expect(rolled).toBeGreaterThan(2); expect(rolled).toBeLessThan(wrecks * 0.5);
}, 60000);
