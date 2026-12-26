import { Scene, type Mesh } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Heli } from '../src/game/heli';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';

/** Runs for some minutes under a free sky: how long the helicopter is seen, and how loud it gets. */
function sky(wild: boolean) {
  const scene = new Scene(), heli = new Heli(scene), r = new Runner(new Course(1)); let seen = 0, loud = 0;
  for (let t = 0; t < 180; t += 1 / 30) { heli.update([], r, { x: 0, y: 0, s: t * 8 } as never, 0, 1 / 30, true, wild); if ((scene.children as Mesh[]).some((m) => m.visible)) seen += 1 / 30; loud = Math.max(loud, heli.loud); }
  return { seen, loud };
}
describe('the helicopter that comes by', () => {
  it('is there in the city', () => { const c = sky(false); expect(c.seen).toBeGreaterThan(5); expect(c.loud).toBeGreaterThan(0.1); });
  it('is never seen or heard in the forest', () => expect(sky(true)).toEqual({ seen: 0, loud: 0 }));
  it('is gone at once when the city ends while it flies', () => {
    const scene = new Scene(), heli = new Heli(scene), r = new Runner(new Course(1)); let t = 0; const any = () => (scene.children as Mesh[]).some((m) => m.visible);
    for (; t < 60 && !any(); t += 1 / 30) heli.update([], r, { x: 0, y: 0, s: t * 8 } as never, 0, 1 / 30, true, false); expect(any()).toBe(true);
    heli.update([], r, { x: 0, y: 0, s: t * 8 } as never, 0, 1 / 30, true, true); expect(any()).toBe(false); expect(heli.loud).toBe(0);
  });
});
