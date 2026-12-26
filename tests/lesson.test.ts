import { describe, expect, it } from 'vitest';
import { Bot } from '../src/sim/bot';
import { Course, type CourseOptions, type MapName } from '../src/sim/course';
import { BASICS, Lesson, lessonsFor, TASKS, type Cap } from '../src/sim/lesson';
import { Runner } from '../src/sim/runner';
import { TimeFlow } from '../src/sim/timeflow';
import type { Input } from '../src/sim/types';

interface Pupil { map?: MapName; seed?: number; known?: string[]; course?: CourseOptions; seconds?: number; /** Seconds from seeing a key to pressing it. */ after?: number;
  /** Which keys are down now; what the pupil does without being asked. */ keys?: (l: Lesson, r: Runner, t: number, due: Set<Cap>) => Set<Cap>; until?: (l: Lesson, r: Runner) => boolean }
/** Plays like src/main.ts does it, 60 pictures a second, with somebody at the keys who does only what the screen says. */
function teach(o: Pupil = {}) {
  const map = o.map ?? 'city', known = o.known ?? [], school = lessonsFor(map, new Set(known));
  const course = new Course(o.seed ?? 1, { map, school, ...o.course }), r = new Runner(course), lesson = new Lesson(course, known), flow = new TimeFlow(); flow.enabled = false;
  const shown: string[] = [], learned: string[] = [], stood: Record<string, number> = {}, input: Input = { steer: 0, jump: false, down: false, up: false }; lesson.onLearned = (k) => learned.push(k);
  let seen = 0, before = new Set<Cap>(), last = '', t = 0, slowest = 1, jumped = 0, x = 0;
  for (; t < (o.seconds ?? 90) && r.mode !== 'dead' && !o.until?.(lesson, r); t += 1 / 60) {
    const now = lesson.task && lesson.done < 0 ? lesson.task : null; if (now && now.id !== last) { shown.push(now.id); seen = t; } last = now?.id ?? '';
    // Somebody who sees two keys next to each other takes the one toward the wall, or any.
    const toward = r.mode === 'air' ? 'D' : 'A', due = new Set<Cap>(now && t - seen > (o.after ?? 0.8) ? [now.caps.includes(toward) ? toward : now.caps[0]] : []), keys = o.keys?.(lesson, r, t, due) ?? due;
    const fresh = (c: Cap) => keys.has(c) && !before.has(c); input.jump ||= fresh('Space'); input.down ||= fresh('S'); input.up = keys.has('W'); input.steer = (keys.has('D') ? 1 : 0) - (keys.has('A') ? 1 : 0); before = new Set(keys);
    if (r.mode === 'car' || r.mode === 'bike' || r.mode === 'fly') input.down = keys.has('S');
    const pace = lesson.look(r, input, 1 / 60); slowest = Math.min(slowest, pace); if (pace < 0.02 && now) stood[now.id] = (stood[now.id] ?? 0) + 1 / 60;
    for (let n = flow.advance(1 / 60, pace); n > 0; n--) { course.update(r.s, r.time); const i = lesson.step(r, input); if (!i) { flow.hold(); break; } r.step(i); input.jump = input.down = false; }
    // What the eye sees never goes back and never leaps.
    const at = r.ps + (r.s - r.ps) * flow.blend; if (t > 0.1) jumped = Math.max(jumped, x - at, r.mode === 'run' ? at - x - 0.4 : 0); x = at;
  }
  return { r, lesson, shown, learned, stood, t, slowest, jumped, course };
}
const kinds = (r: Runner) => r.events.map((e) => e.type);

describe('the first run', () => {
  for (const map of ['city', 'forest'] as const) for (const seed of [1, 2, 3, 4, 5]) it(`teaches every move in the ${map}, and nobody falls who does what the screen says (${seed})`, () => {
    const g = teach({ map, seed, until: (l) => l.finished });
    expect(g.r.mode, `${g.r.cause} at ${g.r.s.toFixed(1)}, ${g.shown}`).not.toBe('dead'); expect(g.lesson.finished, g.shown.join()).toBe(true);
    expect(g.learned).toEqual(BASICS); for (const k of BASICS) expect(g.shown).toContain(k);
    expect(g.t).toBeLessThan(75); expect(g.jumped).toBeLessThan(0.02); expect(g.lesson.progress).toBe(BASICS.length);
    for (const e of ['wall', 'swing', 'flip', 'slide', 'vault']) expect(kinds(g.r), e).toContain(e); expect(kinds(g.r)).not.toContain('stumble');
  });
  it('shows one key after the other, in the order in which they are needed', () => {
    const g = teach({ known: BASICS.filter((k) => k !== 'dive' && k !== 'flip'), until: (l) => l.finished }); expect(g.shown).toEqual(['high', 'dive', 'jump', 'jump', 'flip']);
    // Pressed early, while time only begins to slow down: it counts, and is not asked for again.
    for (const after of [0.02, 0.1, 0.2, 0.3, 0.45]) { const q = teach({ after, until: (l) => l.finished }); expect(q.shown.join(), String(after)).toBe('right,left,vault,jump,slide,slide,jump,wall,along,kick,climb,pull,vault,swing,fly,high,dive,jump,jump,flip'); }
  });
  it('waits as long as it takes', () => {
    const g = teach({ after: 6, seconds: 200, until: (l) => l.finished });
    expect(g.learned).toEqual(BASICS); for (const k of ['jump', 'vault', 'slide', 'climb', 'dive']) expect(g.stood[k], k).toBeGreaterThan(3);
  });
  it('stands completely still, not only slowly, while nobody presses anything', () => {
    const g = teach({ keys: () => new Set(), seconds: 30 }), s = g.r.s; expect(g.lesson.task?.id).toBe('right'); expect(g.r.mode).toBe('run');
    expect(teach({ keys: () => new Set(), seconds: 60 }).r.s).toBeCloseTo(s, 6);
  });
  it('the wrong key does nothing', () => {
    const g = teach({ seconds: 25, keys: (l, _r, t, due) => (l.task?.id === 'vault' ? new Set<Cap>(Math.floor(t * 4) % 2 ? ['S'] : ['A', 'W']) : due) });
    expect(g.lesson.task?.id).toBe('vault'); expect(g.r.mode).toBe('run'); expect(kinds(g.r)).not.toContain('slide'); expect(g.learned).toEqual(['right', 'left']);
  });
  it('is quick for those who are quick', () => { expect(teach({ after: 0.15, until: (l) => l.finished }).t).toBeLessThan(56); });
  it('whoever hammers on the keys gets through as well', () => {
    for (const seed of [1, 2, 3]) for (const also of [['Space'], ['Space', 'S'], ['S', 'A'], ['D', 'W', 'Space'], ['A']] as Cap[][]) for (const map of ['city', 'forest'] as const) { const g = teach({ map, seed, seconds: 120, until: (l) => l.finished, keys: (_l, _r, t, due) => new Set<Cap>([...due, ...also.filter((c) => (c === 'A' || c === 'D' ? !due.has(c === 'A' ? 'D' : 'A') : Math.floor(t * 12) % 2))]) }); expect(g.lesson.finished, `${also} ${g.r.mode} ${g.r.cause} ${g.r.s.toFixed(0)} ${g.shown}`).toBe(true); }
  });
});

describe('after the first run', () => {
  it('nothing is slowed down any more and nothing is shown', () => {
    const g = teach({ known: Object.keys(TASKS), seconds: 20, keys: () => new Set() }); expect(g.slowest).toBe(1); expect(g.shown).toEqual([]); expect(lessonsFor('city', new Set(Object.keys(TASKS)))).toEqual([]);
  });
  it('whoever knows the first half goes on with the second', () => {
    const known = BASICS.slice(0, 5); expect(lessonsFor('city', new Set(known))).toEqual(['wallrun', 'climb', 'bars', 'dive', 'leap']);
    const g = teach({ known, until: (l) => l.finished }); expect(g.learned).toEqual(BASICS.slice(5));
  });
  it('whoever skips it is left alone at once', () => {
    let gone = false; const g = teach({ seconds: 14, keys: (l, _r, t) => { if (!gone && t > 8) { gone = true; expect(l.over).toBe(false); expect(l.task).not.toBeNull(); l.skip(); } return new Set<Cap>(); } });
    expect(g.lesson.over).toBe(true); expect(g.lesson.task).toBeNull(); expect(g.r.s).toBeGreaterThan(55); expect(g.learned.length).toBe(Object.keys(TASKS).length);
  });
  it('the rope and the cable are explained when they come, once each', () => {
    const g = teach({ known: BASICS, course: { school: undefined, only: ['rope', 'zipline'] }, seconds: 40, keys: (_l, r, _t, due) => (r.mode === 'swing' && Math.sin(r.angle) > 0.6 && r.spin > 0 ? new Set<Cap>(['Space']) : due), until: (l) => l.known.has('rope') && l.known.has('zip') });
    expect(g.shown).toEqual(['rope', 'zip']); expect(kinds(g.r)).toContain('rope');
  });
});

describe('car, bike and wings', () => {
  const rest = Object.keys(TASKS);
  const ride = (map: MapName, course: CourseOptions, skills: string[]) => {
    const g = teach({ map, known: rest.filter((k) => !skills.includes(k)), course: { school: undefined, ...course }, seconds: 60, until: (l) => skills.every((k) => l.known.has(k)) }); expect([...g.shown].sort(), `${g.r.mode} ${g.r.cause}`).toEqual([...skills].sort()); expect(g.r.mode).not.toBe('dead'); return g;
  };
  it('car', () => { ride('city', { only: ['drive'] }, ['wheel', 'nitro']); });
  it('car: the brake, with somebody at the wheel who can drive', () => {
    let bot: Bot | null = null; const g = teach({ known: rest.filter((k) => k !== 'brake'), course: { school: undefined, only: ['drive'] }, seconds: 40, until: (l) => l.known.has('brake'),
      keys: (l, r, _t, due) => { bot ??= new Bot((l as unknown as { course: Course }).course); const i = r.mode === 'car' ? bot.play(r) : null; return new Set<Cap>([...due, ...(i && i.steer > 0.3 ? ['D' as Cap] : i && i.steer < -0.3 ? ['A' as Cap] : [])]); } });
    expect(g.shown).toEqual(['brake']); expect(g.r.mode).toBe('car');
  });
  it('whoever steers without being told is not told', () => {
    const g = teach({ known: rest.filter((k) => k !== 'wheel'), course: { school: undefined, only: ['drive'] }, seconds: 40, until: (l) => l.known.has('wheel'), keys: (_l, r, t) => new Set<Cap>(r.mode === 'car' ? [Math.floor(t * 2) % 2 ? 'A' : 'D'] : []) }); expect(g.shown).toEqual([]); expect(g.learned).toEqual(['wheel']);
  });
  it('bike', () => { const g = ride('forest', { only: ['ride'], dirt: ['hops'] }, ['lean', 'gas', 'hop']); expect(g.r.moto).toBeTruthy(); });
  it('wings', () => { ride('city', { only: ['fly'] }, ['bank', 'rise', 'sink']); });
});
