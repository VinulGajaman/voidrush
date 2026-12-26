import { Bot } from './bot';
import type { Course, MapName, Placed } from './course';
import type { Runner } from './runner';
import { STEP } from './tuning';
import type { Cue, Input } from './types';

/** The keys of the little keyboard on the screen. */
export type Cap = 'W' | 'A' | 'S' | 'D' | 'Space';
export interface Task {
  id: string;
  /** Any of these keys will do. */
  caps: Cap[];
  title: string; text: string;
  /** The key has to be held for a moment, not only pressed. */
  hold?: boolean;
}

const press = (id: string, cap: Cap, title: string, text: string): Task => ({ id, caps: [cap], title, text });
const held = (id: string, caps: Cap[], title: string, text: string): Task => ({ id, caps, title, text, hold: true });
/** Everything there is to learn. Each of them is shown until the player has done it once. */
export const TASKS = {
  right: held('right', ['D'], 'Run right', 'Hold it until the way is free'),
  left: held('left', ['A'], 'Run left', 'Hold it until the way is free'),
  jump: press('jump', 'Space', 'Jump', 'At the very edge'),
  vault: press('vault', 'Space', 'Vault', 'Over everything that is low'),
  slide: press('slide', 'S', 'Slide', 'Under everything that hangs low'),
  wall: press('wall', 'Space', 'Jump at the wall', 'The gap is too wide to jump'),
  along: held('along', ['A', 'D'], 'Run along the wall', 'Hold it, toward the wall'),
  kick: press('kick', 'Space', 'Kick off the wall', 'Before it ends'),
  climb: press('climb', 'Space', 'Climb', 'Right in front of the wall'),
  pull: press('pull', 'Space', 'Pull yourself up', 'When you hang by your hands'),
  swing: press('swing', 'Space', 'Reach the bar', 'You catch it by yourself'),
  rope: press('rope', 'Space', 'Reach the rope', 'You catch it by yourself'),
  zip: press('zip', 'Space', 'Reach the cable', 'You catch it by yourself'),
  fly: press('fly', 'Space', 'Let go', 'When you swing forward and up'),
  high: press('high', 'Space', 'Jump', 'S comes next, in the air'),
  dive: press('dive', 'S', 'Dive', 'In the air, head first through the gap'),
  flip: press('flip', 'Space', 'Flip', 'Space once more in the air'),
  wheel: held('wheel', ['A', 'D'], 'Steer', 'Left and right, round the traffic'),
  nitro: held('nitro', ['W'], 'Nitro', 'Hold it. Jumps and close passes fill it up'),
  brake: held('brake', ['S'], 'Brake', 'While you steer, the tail slides'),
  lean: held('lean', ['A', 'D'], 'Steer the bike', 'Look for the clean line'),
  gas: held('gas', ['W'], 'Full throttle', 'Hold it'),
  hop: press('hop', 'Space', 'Hop', 'Over logs. In the air it does a trick'),
  bank: held('bank', ['A', 'D'], 'Fly left and right', 'Follow the arrows of light'),
  rise: held('rise', ['W'], 'Fly higher', 'Over what stands in the way'),
  sink: held('sink', ['S'], 'Fly lower', 'Under it, and faster'),
} satisfies Record<string, Task>;
export type Skill = keyof typeof TASKS;

/** The first stretch of the first run: which area teaches what. They come in this order. */
const SCHOOL: [Record<MapName, string>, Skill[]][] = [
  [{ city: 'turn', forest: 'turn' }, ['right', 'left']],
  [{ city: 'hop', forest: 'hop' }, ['vault', 'jump']],
  [{ city: 'ducts', forest: 'under' }, ['slide']],
  [{ city: 'wallrun', forest: 'rockwall' }, ['wall', 'along', 'kick']],
  [{ city: 'climb', forest: 'ledges' }, ['climb', 'pull']],
  [{ city: 'bars', forest: 'branch' }, ['swing', 'fly']],
  [{ city: 'dive', forest: 'gapdive' }, ['high', 'dive']],
  [{ city: 'leap', forest: 'leap' }, ['flip']],
];
export const BASICS = SCHOOL.flatMap(([, skills]) => skills);
/** The areas somebody still needs who knows only this much. */
export const lessonsFor = (map: MapName, known: ReadonlySet<string>) => SCHOOL.filter(([, skills]) => skills.some((k) => !known.has(k))).map(([name]) => name[map]);

/** What the first jump in an area is good for, where it is not a plain one. */
const FIRST: Record<string, Skill> = { hop: 'vault', hurdles: 'vault', logs: 'vault', wallrun: 'wall', rockwall: 'wall', climb: 'climb', ledges: 'climb', ledge: 'climb', overhang: 'climb', bars: 'swing', branch: 'swing', rope: 'rope', vine: 'rope', zipline: 'zip', breach: 'zip', cable: 'zip', dive: 'high', gapdive: 'high' };
export function skillOf(p: Pick<Placed, 'name' | 'cues'>, c: Cue): Skill {
  const keys = p.cues.filter((q) => q.press), i = keys.indexOf(c);
  if (c.press === 'down') return i > 0 && keys[i - 1].press === 'jump' && c.s - keys[i - 1].s < 6 ? 'dive' : 'slide';
  if (i === 0) return FIRST[p.name] ?? 'jump';
  return FIRST[p.name] === 'wall' && i === 1 ? 'kick' : p.name === 'climb' || p.name === 'ledges' ? 'vault' : 'jump';
}

/** What there is to learn at the wheel, on the bike and in the air, in this order. */
const RIDES: Record<'car' | 'bike' | 'wings', Skill[]> = { car: ['wheel', 'nitro', 'brake'], bike: ['lean', 'gas'], wings: ['bank', 'rise', 'sink'] };

/** Seconds of game time before the moment: from when on it gets slow, from when on the key counts, and from when on it is shown. */
const SLOWS = 0.62, COUNTS = 0.75, SHOWS = 0.5;
/** Seconds that have to be free ahead before the teacher lets go after skipping. */
const LEADS = 1.1;
/** So long a key that has to be held is held, in real seconds. */
const HOLDS = 0.3;
/** After so long a key counts that was already down. */
const STALE = 0.6;
/** And so long a key needs to break. */
const BREAKS = 0.32;

/**
 * Teaches whoever plays for the first time. An automatic player runs along unseen and knows for every key the right moment. Shortly before
 * it time slows down until it nearly stands, and it stands until the key is pressed: then the move begins exactly where it has to.
 * It only looks at the simulation, so it can be tested without a picture.
 */
export class Lesson {
  /** What is on the screen now. */
  task: Task | null = null;
  /** The key has just been pressed: seconds since then. */
  done = -1;
  /** How far a key is held, 0 to 1. */
  held = 0;
  /** Counts up with everything new on the screen. */
  version = 0;
  /** The first stretch has just been finished. */
  finished = false;
  onLearned: (skill: string) => void = () => {};
  readonly known: Set<string>;

  private bot: Bot; private due: { task: Task; input: Input; skill: Skill; /** Where to run to, and how far that was. */ x?: number; far?: number } | null = null; private armed: Skill | null = null;
  private pace = 1; private leaning = 0; private solved = false;
  private readonly out: Input = { steer: 0, jump: false, down: false, up: false };
  private schooling = false; private rode = 0; private own = 0; /** Up to here the teacher has pressed every key. */ private passed = -Infinity; private taught = 0; private off = false; private leads = false; /** On the way to a rope or a cable: nobody runs or flies past it. */ private roping = false; private stale = 0;

  constructor(private course: Course, known: Iterable<string>) { this.known = new Set(known); this.bot = new Bot(course); this.bot.plain = true; }
  /** The run has gone over into the other world. */
  enter(course: Course) { this.course = course; this.bot = new Bot(course); this.bot.plain = true; this.due = null; this.armed = null; }
  /** Whoever has had enough knows it all. The teacher still finishes the move that has begun, so that nobody falls because of it. */
  skip() { if (this.off) return; this.off = this.leads = true; if (this.due) this.solved = true; this.armed = null; for (const k of Object.keys(TASKS)) this.learn(k as Skill, false); this.show(null); }
  /** After skipping, while the move that has begun is still being finished. */
  get busy() { return this.leads || !!this.due || this.pace < 0.98; }
  get over() { return this.off || Object.keys(TASKS).every((k) => this.known.has(k)); }
  /** Nothing more will come from here. */
  get gone() { return this.over && !this.task && !this.school && !this.busy; }
  /** How many of the first moves are known, for the dots. */
  get progress() { return BASICS.filter((k) => this.known.has(k)).length; }
  /** Whether something in this area is going to be explained here, so that nothing else has to say it. */
  explains(p: Placed) { return !this.off && (!!p.school || p.cues.some((c) => c.press && !this.known.has(skillOf(p, c))) || (p.ride ? RIDES.car : p.dirt ? RIDES.bike : p.soar ? RIDES.wings : []).some((k) => !this.known.has(k))); }
  /** On the first stretch, where nothing can go wrong. */
  get school() { return this.schooling && !this.off; }

  private learn(skill: Skill, tell = true) { if (this.known.has(skill)) return; this.known.add(skill); if (tell) this.taught++; this.onLearned(skill); }
  private show(task: Task | null) { if (this.task === task && this.done < 0) return; this.task = task; this.done = -1; this.held = 0; this.version++; }
  private at(s: number) { return this.course.placed.find((p) => s >= p.s0 && s < p.s1); }
  /** Whether this has to be waited for: new things always, and on the first stretch everything. */
  private waits(skill: Skill, p?: Placed) { return !this.off && (!this.known.has(skill) || !!p?.school); }

  /** The next key of the course that is worth waiting for, and how many seconds are left until its moment. */
  private next(r: Runner): { skill: Skill; left: number } | null {
    if (r.mode === 'air') {
      if (this.leaning) return null;
      const p = this.at(r.s); if (p && this.flips(p) && r.flip < 0 && r.vy < 4 && this.waits('flip', p)) return { skill: 'flip', left: Math.max(0, r.predictLanding().time - 0.55) };
    }
    if (r.mode === 'swing' && r.spin > 0) { const a = Math.atan2(Math.sin(r.angle), Math.cos(r.angle)); if (a > -0.6 && a < 0.8 && this.waits('fly', this.at(r.s))) return { skill: 'fly', left: Math.max(0, (0.7 - a) / Math.max(0.5, r.spin)) }; return null; }
    if (r.mode === 'hang' || r.mode === 'climb' || r.mode === 'mantle' || r.mode === 'swing' || r.mode === 'zip') return null;
    for (const p of this.course.placed) {
      if (p.s1 < r.s) continue;
      for (const c of p.cues) if (c.press && c.s > this.passed) { const skill = skillOf(p, c); return this.waits(skill, p) ? { skill, left: Math.max(0, c.s - r.s) / Math.max(4, r.vs) } : null; }
    }
    return null;
  }
  private flips(p: Placed) { return p.cues.some((c) => c.flip); }

  /** Once for every picture, with the real seconds since the last one. Returns how fast time may run, 0 to 1. */
  look(r: Runner, input: Input, dt: number, keys?: { jumping: boolean; sinking: boolean }): number {
    // One key breaks before the next one is shown, even where they follow close on each other.
    if (this.done >= 0) { this.done += dt; const next = this.due && !this.solved ? this.due.task : null; if (this.done > (next ? BREAKS : 0.55)) this.show(next); }
    const p = this.at(r.s), was = this.schooling; this.schooling = !!p?.school && r.mode !== 'dead';
    if (was && !this.schooling && r.mode !== 'dead' && !this.off && !this.course.placed.some((q) => q.school && q.s0 > r.s)) this.finished = true;
    if (r.mode === 'dead') { this.show(null); this.due = null; this.armed = null; this.roping = false; this.pace = 1; return 1; }
    let goal = 1; const due = this.off ? null : this.due; if (!due) this.stale = 0;
    if (due) {
      goal = 0;
      if (due.task.hold) {
        const right = due.input.steer ? Math.sign(input.steer) === Math.sign(due.input.steer) : due.task.caps[0] === 'W' ? input.up : due.task.caps[0] === 'S' ? input.down : input.steer !== 0;
        // The world already answers while the key is held, so that one sees what it does; and it stands again when it is let go.
        if (due.x !== undefined) { this.held = Math.max(0, Math.min(1, 1 - (Math.abs(due.x - r.x) - 0.45) / due.far!)); if (right) goal = 0.6; }
        else { this.held = Math.max(0, Math.min(1, this.held + (right ? dt / HOLDS : -dt / 0.5))); if (right) goal = 0.35; }
        if (this.held >= 1) this.solve(due.skill);
      } else {
        // A key that is still down from before says nothing new by itself; after a moment it counts as well.
        this.stale = (due.input.jump ? keys?.jumping : keys?.sinking) ? this.stale + dt : 0;
        if ((due.input.jump ? input.jump : input.down) || this.stale > STALE) this.solve(due.skill);
      }
      // Whatever else was pressed meanwhile is forgotten. At the wheel and in the air S is a key that is held.
      input.jump = false; if (r.mode !== 'car' && r.mode !== 'bike' && r.mode !== 'fly') input.down = false;
    } else if (!this.off) {
      const n = this.next(r);
      if (n && this.armed && this.armed !== n.skill) this.armed = null;
      if (n && !this.armed && n.left < COUNTS) {
        const down = TASKS[n.skill].caps[0] === 'S';
        // Whoever presses by himself in time needs no lesson: it counts, and happens where it has to.
        if (down ? input.down : input.jump) { this.armed = n.skill; if (this.task && this.done < 0) { this.done = 0; this.version++; } }
        // The wrong key does nothing here.
        input.jump = input.down = false;
        if (!this.armed) {
          const fresh = !this.known.has(n.skill), from = fresh ? SLOWS : 0.24;
          if (n.left < from) goal = 0.06 + 0.94 * (n.left / from) ** 1.5;
          if (n.left < (fresh ? SHOWS : 0.12) && (this.done < 0 ? this.task?.id !== n.skill : this.done > BREAKS)) this.show(TASKS[n.skill]);
        }
      } else if (this.schooling && (p?.name === 'turn' || !(r.mode === 'run' && (!n || n.left > 1.6)))) {
        // On the first stretch a key pressed far too early must not spoil what comes next.
        input.jump = input.down = false;
      }
    }
    // Down softly, up quickly: after the key nothing may feel late.
    this.pace += (goal - this.pace) * (1 - Math.exp(-dt * (goal < this.pace ? 14 : 20))); if (goal === 0 && this.pace < 0.01) this.pace = 0;
    return this.pace;
  }

  private solve(skill: Skill) {
    this.learn(skill); this.solved = true; if (this.due && this.task?.id !== skill) this.task = this.due.task; this.held = this.due?.task.hold ? 1 : 0; this.done = 0; this.version++;
    if (skill === 'along') this.leaning = Math.sign(this.due!.input.steer);
  }
  /** Time stands until the key comes. */
  private wait(skill: Skill, input: Input): null {
    let task: Task = TASKS[skill]; if (skill === 'along') task = { ...task, caps: [input.steer > 0 ? 'D' : 'A'] };
    this.due = { task, skill, input: { ...input } }; if (this.task?.id !== skill && this.done < 0) this.show(task); return null;
  }

  /** One step of the simulation: what the runner is told to do, or null while everything has to wait. */
  step(r: Runner, input: Input): Input | null {
    const out = this.out; out.steer = input.steer; out.jump = input.jump; out.down = input.down; out.up = input.up;
    if (this.due) {
      const { due } = this; if (!this.solved) {
        // A key that is held is already felt; a pressed one is waited for.
        if (due.x !== undefined ? Math.sign(out.steer) === due.input.steer : due.task.hold && this.held > 0 && (r.mode === 'car' || r.mode === 'bike' || r.mode === 'fly')) return out;
        return null;
      }
      this.due = null; this.solved = false; if (due.input.jump) out.jump = true; if (due.input.down) out.down = true; if (due.input.steer) out.steer = due.input.steer; else if (this.roping && Math.sign(out.steer) === Math.sign(r.x)) out.steer = 0; return out;
    }
    if (this.off && !this.leads) return out;
    if (r.mode === 'car' || r.mode === 'bike' || r.mode === 'fly') return this.ride(r, out);
    this.rode = 0;
    const p = this.at(r.s), b = this.bot.play(r); this.passed = r.s;
    if (this.leads) {
      if (b.jump || b.down || r.mode !== 'run' || r.modeTime < 0.15 || Math.abs(b.steer) > 0.3 || this.course.placed.some((q) => q.cues.some((c) => c.press && c.s > r.s && c.s < r.s + LEADS * r.vs))) { out.steer = b.steer; out.jump = b.jump; out.down = b.down; out.up = b.up; return out; }
      this.leads = false; return out;
    }
    // Rope and cable hang in the middle, and whoever sees them for the first time does not know how far the hands reach.
    if (r.mode !== 'run' && r.mode !== 'air') this.roping = false;
    if (p && !p.school && r.mode === 'run') { const c = p.cues.find((q) => q.press && q.s > r.s), skill = c && skillOf(p, c); if (c && (skill === 'rope' || skill === 'zip') && !this.known.has(skill) && c.s < r.s + 1.8 * r.vs) { this.roping = true; if (Math.abs(r.x) > 1.1) out.steer = -Math.sign(r.x); } }
    if (this.roping && Math.sign(out.steer) === Math.sign(r.x)) out.steer = 0;
    // At a wall the hands of the teacher lead the way there and along it; everywhere else on the first stretch only whoever does not steer is led.
    if (r.mode !== 'air' && r.mode !== 'wall') this.leaning = 0;
    if (p?.school) { const led = FIRST[p.name] === 'wall'; if (led ? r.mode !== 'air' || this.leaning : !out.steer && (p.name !== 'turn' || r.s > p.s0 + 59)) out.steer = b.steer; else if (led) out.steer = 0; }
    if (p?.name === 'turn' && r.s > p.s0 + 58) { this.learn('right'); this.learn('left'); }
    if (p?.school) for (const c of p.cues) if (c.x && FIRST[p.name] !== 'wall' && (r.mode === 'run' || r.mode === 'slide') && r.s > c.s + 4) {
      const last = p.cues.filter((q) => q.x !== undefined && q.s <= r.s).at(-1); if (last !== c) continue;
      const off = c.x - r.x; if (Math.abs(off) > 1.2 && Math.sign(out.steer) !== Math.sign(off)) { this.wait(off > 0 ? 'right' : 'left', { steer: Math.sign(off), jump: false, down: false, up: false }); this.due!.x = c.x; this.due!.far = Math.abs(off) - 0.45; return null; }
      // Nobody runs back into it while it is right beside him.
      if (Math.abs(off) > 0.3 && Math.sign(out.steer) === -Math.sign(off)) out.steer = 0;
    }
    // In the air beside the wall: now the key toward it has to be held.
    if (p && FIRST[p.name] === 'wall' && r.mode === 'air' && r.modeTime > 0.12 && Math.abs(b.steer) > 0.5 && !this.leaning && this.known.has('wall') && r.s < p.s0 + 24 && this.waits('along', p) && r.lastJump === 'run') return this.wait('along', { ...b, steer: Math.sign(b.steer), jump: false, down: false });
    if (!b.jump && !b.down) return out;
    let skill: Skill | null = null;
    if (r.mode === 'hang') skill = 'pull'; else if (r.mode === 'swing') skill = 'fly';
    else if (r.mode === 'air' && b.jump) skill = p && this.flips(p) ? 'flip' : null;
    else if (r.mode !== 'air' || b.down) {
      for (const q of this.course.placed) for (const c of q.cues) if (c.press && c.s <= r.s && c.s > r.s - 0.6) skill = skillOf(q, c);
      if (skill === 'dive' && r.mode !== 'air') skill = null;
    }
    if (!skill || !this.waits(skill, p)) return out;
    if (this.armed === skill || (b.jump ? out.jump : out.down)) { this.armed = null; this.learn(skill); if (b.jump) out.jump = true; if (b.down) out.down = true; return out; }
    return this.wait(skill, { steer: 0, jump: b.jump, down: b.down, up: false });
  }

  /** In the car, on the bike and in the air one thing comes after the other, each where there is room for it. */
  private ride(r: Runner, out: Input): Input | null {
    const d = r.mode === 'car' ? r.drive : null, m = r.mode === 'bike' ? r.moto : null, f = r.mode === 'fly' ? r.flight : null; let list: Skill[] = [], free = false;
    if (d) { list = RIDES.car; free = d.phase === 'drive' && d.wreck < 0 && !d.stops && !d.road.gaps.some((g) => g.a > d.s - 30 && g.a < d.s + 45)
      && !d.others.some((o) => o.shown && -o.car.p.z > d.s - 6 && -o.car.p.z < d.s + 40 && Math.abs(o.car.p.x - d.car.p.x) < 2.6); }
    if (m) {
      list = RIDES.bike; const log = m.track.things.find((t) => t.kind === 'log' && t.s > m.s), left = log ? (log.s - m.s) / Math.max(5, m.v) : 9; free = m.phase === 'ride' && m.down && left > 1;
      if (m.phase === 'ride' && m.down && left < 0.19 && left > 0.05 && this.waits('hop')) { if (out.jump) { this.learn('hop'); return out; } return this.wait('hop', { steer: 0, jump: true, down: false, up: false }); }
    }
    if (f) { list = RIDES.wings; free = f.phase === 'glide'; }
    this.rode = free ? this.rode + STEP : Math.min(this.rode, 0.6); const skill = list.find((k) => !this.known.has(k));
    // Who already does it by himself knows it.
    if (skill && free) { const c = TASKS[skill].caps[0]; if (c === 'W' ? out.up : c === 'S' ? out.down : out.steer) { if ((this.own += STEP) > 0.5) { this.learn(skill); this.own = 0; } this.rode = Math.min(this.rode, 0); return out; } }
    // The car drives off in a film of its own first.
    if (!skill || this.rode < (skill === 'wheel' ? 2.8 : 1)) return out;
    this.rode = -1.2; return this.wait(skill, { steer: 0, jump: false, down: false, up: false });
  }
  /** How often something was learned in this run. */
  get count() { return this.taught; }
}
