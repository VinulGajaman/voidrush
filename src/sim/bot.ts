import { Chauffeur } from '../car/drive';
import { Pilot } from '../wing/flight';
import { Rider } from '../bike/moto';
import type { Course } from './course';
import type { Runner } from './runner';
import type { Input } from './types';

/** Plays by the cues in the pieces. Used by tests, benchmarks and the start screen. */
export class Bot {
  private done = -Infinity;
  private x = 0;
  private flip = 0;
  private hangX: number | null = null;
  private circle = false;
  private chauffeur = new Chauffeur(); private pilot = new Pilot(); private rider = new Rider();
  private readonly input: Input = { steer: 0, jump: false, down: false, up: false };

  /** Presses down in the middle of every jump, or flips first, like a person who plays about: the course never asks for it. */
  habit: '' | 'dive' | 'flip' = '';
  /** Never goes all the way round a bar. */
  plain = false;

  /** `showOff` adds a flip to every jump that has room for one.
   * `late` presses every key that many seconds late (or early, when negative), like a person would. */
  constructor(private course: Course, private late = 0, private showOff = false) {}

  play(r: Runner): Input {
    if (r.mode === 'car' && r.drive) { this.x = 0; return this.chauffeur.play(r.drive); }
    if (r.mode === 'fly' && r.flight) { this.x = 0; return this.pilot.play(r.flight); }
    if (r.mode === 'bike' && r.moto) { this.x = 0; this.done = Math.max(this.done, r.s); return this.rider.play(r.moto); }
    const i = this.input;
    i.jump = i.down = i.up = false;
    const s = r.s - this.late * Math.max(r.vs, 0);
    for (const p of this.course.placed) {
      if (p.s0 > s || p.s1 < this.done) continue;
      for (const c of p.cues) {
        if (c.s > s || c.s <= this.done) continue;
        if (c.x !== undefined) this.x = c.x;
        if (c.press) i[c.press] = true;
        if (c.flip) this.flip = c.flip;
        if (c.hangX !== undefined) this.hangX = c.hangX;
        if (c.circle && !this.plain) this.circle = true;
      }
    }
    this.done = Math.max(this.done, s);
    i.steer = Math.min(1, Math.max(-1, (this.x - r.x) * 2.5));

    if (r.mode === 'hang') {
      if (this.hangX !== null && Math.abs(this.hangX - r.x) > 0.1) i.steer = Math.sign(this.hangX - r.x);
      else if (r.modeTime > 0.15) { i.jump = true; this.hangX = null; }
    } else if (r.mode === 'swing') {
      const round = Math.abs(r.turned) > 1.5 * Math.PI;
      i.up = this.circle && !round;
      const angle = Math.atan2(Math.sin(r.angle), Math.cos(r.angle));
      if ((!this.circle || round) && r.spin > 0 && angle > (r.bar!.rope ? 0.5 : 0.7) && angle < 1.2) { i.jump = true; this.circle = false; }
    } else if (this.flip && r.mode === 'air' && r.modeTime > 0.2 && r.predictLanding().time <= this.flip) {
      i.jump = true;
      this.flip = 0;
    } else if (this.showOff && r.mode === 'air' && r.flip < 0 && r.modeTime > 0.13 && r.modeTime < 0.2) {
      i.jump = true;
      const kind = Math.floor(r.s) % 4;
      i.up = kind === 1;
      if (kind > 1) i.steer = kind === 2 ? -1 : 1;
    }
    if (this.habit === 'dive' && r.mode === 'air' && r.modeTime > 0.12 && r.modeTime < 0.14 && !r.graspIn() && r.glassIn() > 1) i.down = true;
    if (this.habit === 'flip' && r.mode === 'air' && r.flip < 0 && r.modeTime > 0.13 && r.modeTime < 0.16) i.jump = true;
    return i;
  }
}
