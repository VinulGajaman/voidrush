import { PerspectiveCamera, Quaternion } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Head } from '../src/game/camera';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import type { Input } from '../src/sim/types';

/** Plays a course at 60 pictures a second and returns the fastest turn of the view between two pictures, in degrees. */
function fastest(seed: number, meddle: (r: Runner, i: Input) => void) {
  const course = new Course(seed), r = new Runner(course), bot = new Bot(course), head = new Head(), camera = new PerspectiveCamera(), last = new Quaternion();
  let most = 0, where = '';
  for (let n = 0; n < 60 * 45 && r.mode !== 'dead'; n++) {
    for (let k = 0; k < 2; k++) { course.update(r.s, r.time); const i = bot.play(r); meddle(r, i); r.step(i); }
    const events = r.events.splice(0);
    for (const e of events) head.event(e);
    head.update(camera, r, { x: r.x, y: r.y, s: r.s, angle: r.angle }, 0, 1 / 60, 1 / 60, 0, 0);
    expect(Number.isFinite(head.look.x + head.eye.y)).toBe(true);
    const turn = (last.angleTo(head.look) * 180) / Math.PI;
    if (n > 5 && turn > most) { most = turn; where = `${r.mode} at ${r.s.toFixed(0)}, ${events.map((e) => e.type).join()}`; }
    last.copy(head.look);
  }
  return { most, where };
}

describe('the view', () => {
  it.each([4, 7, 11, 21])('never cuts or whips round, seed %i', (seed) => {
    const calm = fastest(seed, () => {}), wild = fastest(seed, (r, i) => { if (r.mode === 'roll' && r.modeTime > 0.15) i.jump = true; });
    expect(calm.most, calm.where).toBeLessThan(20);
    expect(wild.most, wild.where).toBeLessThan(20);
  });
});
