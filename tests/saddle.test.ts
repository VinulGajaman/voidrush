import { expect, it } from 'vitest';
import { Euler, Group, PerspectiveCamera, Quaternion, Scene, Texture, Vector3 } from 'three/webgpu';
import type { Art } from '../src/game/assets';
import { Body } from '../src/game/body';
import { Head, type View } from '../src/game/camera';
import { wristOf } from '../src/game/anatomy';
import { Saddle } from '../src/bike/saddle';
import type { BikeShow } from '../src/bike/show';
import { HEART } from '../src/bike/wreck';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';
import { STEP } from '../src/sim/tuning';
import { bones, type Seen } from './play';

const D = 180 / Math.PI;
/** The bike without its surface: where it stands and where its bars are. See `pose` in src/bike/show.ts. */
class Stand {
  body = new Group(); start = { y: 0, z: 0 };
  spot(o: Vector3, x: number, y: number, z: number) { return this.way(o.set(x, y, z)).add(this.body.position); }
  way(o: Vector3) { return o.applyQuaternion(this.body.quaternion); }
  place(r: Runner) {
    const d = r.dirt, m = r.moto; if (!d || !m) return; this.start.y = d.y0; this.start.z = -d.s0; const { body } = this;
    body.position.set(m.x, d.y0 + m.y - 0.09, -d.s0 - m.s); body.quaternion.setFromEuler(new Euler(m.pitch, -m.yaw, -m.lean, 'YXZ'));
    if (m.phase === 'spill' && m.wreck) { const w = m.wreck.bike; body.quaternion.copy(w.q); body.position.copy(HEART).applyQuaternion(w.q).negate().add(w.p); body.position.y += d.y0; body.position.z -= d.s0; }
  }
}
/** Rides, and from `at` metres on steers off the way and falls. */
function crash(seed: number, at: number, way: number, see: (r: Runner, arms: Seen['arms'], legs: { limbs?: unknown }[]) => void) {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 }, art = { arms: bones('arms'), legs: bones('legs'), suit: bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const course = new Course(seed, { map: 'forest', only: ['ride'], dirt: ['slalom', 'slalom'] }), r = new Runner(course), bot = new Bot(course), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
  const stand = new Stand(), saddle = new Saddle(stand as unknown as BikeShow), body = new Body(new Scene(), art); body.saddle = saddle; head.saddle = saddle; let after = 0;
  const { arms } = body as unknown as Seen;
  for (let i = 0; i < 60 * 40 && after < 60 * 5; i++) {
    for (let k = 0; k < 2; k++) { course.update(r.s, r.time); const keys = bot.play(r); r.step(r.moto && r.moto.s > at && r.mode === 'bike' ? { ...keys, steer: way } : keys); }
    if (r.mode === 'dead') after++; stand.place(r); for (const e of r.events.splice(0)) head.event(e);
    Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle }); head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0); body.update(r, view, head, 0, 2 * STEP); if (i > 20) see(r, arms, []);
  }
  return r;
}
it.each([[5, 75, 1], [6, 82, -1], [7, 120, 1]])('riding and falling off is easy for the arms, seed %d', (seed, at, way) => {
  const w = { flex: 0, thumb: 0, turn: 0 }, a = new Vector3(), b = new Vector3(), was = [new Quaternion(), new Quaternion()], runs = [0, 0], bad: Record<string, string> = {}; let fell = 0;
  const r = crash(seed, at, way, (r, arms) => { if (r.mode === 'dead') fell++; if (r.mode !== 'bike' && r.mode !== 'dead') return; arms.forEach((arm, n) => {
    wristOf(w, arm.root, arm.limbs.elbow, arm.limbs.wrist, arm.now, arm.side); const [bend, thumb, turn] = [w.flex * D, w.thumb * D, w.turn * D], elbow = a.copy(arm.limbs.elbow).sub(arm.root).angleTo(b.copy(arm.limbs.wrist).sub(arm.limbs.elbow)) * D;
    const forced = bend > 40 || bend < -60 || thumb > 26 || thumb < -36 || elbow > 145 || (elbow > 32 && (turn > 88 || turn < -80)); runs[n] = forced ? runs[n] + 1 : 0;
    if (runs[n] > 3) bad[`${r.mode} ${r.moto?.phase} ${(r.moto?.time ?? 0).toFixed(1)} ${arm.side > 0 ? 'right' : 'left'}`] = `bent ${bend.toFixed(0)}, thumb ${thumb.toFixed(0)}, turned ${turn.toFixed(0)}, elbow ${elbow.toFixed(0)}`; was[n].copy(arm.now); }); });
  expect(r.cause).toBe('spill'); expect(fell).toBeGreaterThan(200); expect(Math.abs(r.moto!.body.x - r.dirt!.track.mid(r.moto!.body.s))).toBeLessThan(5.1); expect(bad).toEqual({});
}, 50000);
