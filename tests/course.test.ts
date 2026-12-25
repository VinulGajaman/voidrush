import { describe, expect, it } from 'vitest';
import { LEAD, TO_WALL, ballAt } from '../src/sim/ball';
import { Bot } from '../src/sim/bot';
import { Course, randomFrom } from '../src/sim/course';
import { RECIPES } from '../src/sim/pieces';
import { Runner } from '../src/sim/runner';
import { TimeFlow } from '../src/sim/timeflow';
import { STEP } from '../src/sim/tuning';
import type { SimEvent } from '../src/sim/types';

const names = RECIPES.map((r) => r.name);

function play(course: Course, until: (r: Runner) => boolean, speed: number | null = null, late = 0, showOff = false) {
  const r = new Runner(course), bot = new Bot(course, late, showOff);
  r.fixedCruise = speed;
  if (speed) r.vs = speed;
  let stumbles = 0;
  while (!until(r) && r.mode !== 'dead' && r.time < 4000) {
    course.update(r.s, r.time);
    r.step(bot.play(r));
    for (const e of r.events.splice(0)) if (e.type === 'stumble') stumbles++;
  }
  const at = course.placed.find((p) => r.s >= p.s0 && r.s < p.s1);
  return { r, stumbles, where: at ? `${at.name} at ${(r.s - at.s0).toFixed(1)} m, y ${(r.y - at.y0).toFixed(1)}, ${r.cause}` : 'nowhere' };
}

describe('course', () => {
  it('is the same for the same seed and different for another', () => {
    const list = (seed: number) => { const c = new Course(seed); for (let s = 0; s < 900; s += 50) c.update(s, s / 9); return c.recent.join(); };
    expect(list(7)).toBe(list(7));
    expect(list(7)).not.toBe(list(8));
  });
  it('stays flat in size, near its starting height, and never repeats within 4, for 30 km', () => {
    const c = new Course(3, { walk: true });
    let most = 0, seen = 0, leaps = 0;
    const last: string[] = [];
    for (let s = 0; s < 30000; s += 5) {
      c.update(s, s / 10);
      most = Math.max(most, c.boxes.length);
      expect(Math.abs(c.placed.at(-1)!.y0)).toBeLessThan(40);
      for (const p of c.placed) {
        if (p.id < seen) continue;
        seen = p.id + 1;
        if (p.name === 'rise') continue; // Only a way up between two areas.
        expect(last.slice(-4)).not.toContain(p.name);
        last.push(p.name);
        if (p.name === 'leap') leaps++;
      }
    }
    expect(most).toBeLessThan(170);
    expect(30000 / 13 / leaps).toBeGreaterThan(35);
    expect(30000 / 13 / leaps).toBeLessThan(65);
  });
});

describe('variety', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %d shows all 23 areas within four minutes and never lets one stay away long', (seed) => {
    const c = new Course(seed, { walk: true }), last = new Map(names.map((n) => [n, 0]));
    let seen = 0, first = 0;
    for (let s = 0; s < 12000; s += 5) {
      c.update(s, s / 10);
      for (const p of c.placed) {
        if (p.id < seen) continue;
        seen = p.id + 1;
        if (last.has(p.name)) { if (!last.get(p.name)) first = Math.max(first, p.s0); last.set(p.name, p.id); }
        for (const n of names) expect(p.id - last.get(n)!, n).toBeLessThanOrEqual(36);
      }
    }
    expect([...last.values()].every((v) => v > 0)).toBe(true);
    expect(first / 9.5).toBeLessThan(225);
  });
});

describe('every pair of pieces can be completed', () => {
  it.each([8, 10.5, 13])('at %d m/s', (speed) => {
    const failed: string[] = [];
    for (const a of names) for (const b of names) {
      if (a === b) continue;
      const c = new Course(1, { speed, only: [a, b] });
      const { r, where, stumbles } = play(c, (q) => c.placed.some((p) => p.id >= 3 && q.s > p.s0 + 5), speed);
      if (r.mode === 'dead' || stumbles) failed.push(`${a}+${b}: ${where}, ${stumbles} stumbles`);
    }
    expect(failed).toEqual([]);
  });
});

describe('every form of every piece can be completed', () => {
  // Sizes, places and what stands in between are chosen by chance, so each piece is tried in many forms.
  it.each([8, 10.5, 13, 15])('at %d m/s', (speed) => {
    const failed: string[] = [], forms = new Set<string>();
    for (const name of names) for (let seed = 1; seed <= 6; seed++) {
      const c = new Course(seed * 17 + 3, { speed, only: [name] }), id = c.placed[1].id;
      let end = 0; const at = c.placed.length;
      for (const p of c.placed.slice(1)) forms.add(`${p.name} ${(p.s1 - p.s0).toFixed(2)}`);
      expect(at).toBeGreaterThan(id); end = c.placed.at(-1)!.s0;
      const { r, where, stumbles } = play(c, (q) => q.s > end, speed);
      if (r.mode === 'dead' || stumbles) failed.push(`${name}, seed ${seed}: ${where}, ${stumbles} stumbles`);
    }
    expect(failed).toEqual([]);
    expect(forms.size).toBeGreaterThan(names.length * 8);
  });
});

describe('new areas', () => {
  /** Everything that happens in one such area at one speed. */
  const events = (name: string, speed: number, up = false) => {
    const c = new Course(1, { speed, only: [name], plain: true }), r = new Runner(c), bot = new Bot(c), seen: SimEvent[] = [], end = c.placed[2].s0;
    r.fixedCruise = r.vs = speed;
    let steepest = 0, fastest = 0;
    while (r.s < end && r.mode !== 'dead') { c.update(r.s, r.time); const i = bot.play(r); i.up ||= up; r.step(i); seen.push(...r.events.splice(0)); steepest = Math.max(steepest, Math.abs(r.incline)); fastest = Math.max(fastest, r.vs); }
    expect(r.mode).not.toBe('dead');
    return { types: seen.map((e) => e.type), seen, steepest, fastest, c };
  };
  it.each([8, 10.5, 13])('at %d m/s each uses its own move', (speed) => {
    expect(events('zipline', speed).types).toContain('zip');
    expect(events('rope', speed).types).toContain('rope');
    expect(events('rope', speed, true).types).toContain('rope');
    const steep = events('slant', speed), up = events('incline', speed), glass = events('office', speed), breach = events('breach', speed);
    expect(breach.types).toContain('zip'); expect(breach.types.filter((t) => t === 'glass')).toHaveLength(2);
    expect(steep.types).toContain('slide'); expect(steep.steepest).toBeGreaterThan(0.4); expect(steep.fastest).toBeGreaterThan(speed * 1.2);
    expect(up.steepest).toBeGreaterThan(0.2); expect(up.types).not.toContain('slide');
    expect(glass.types.filter((t) => t === 'glass')).toHaveLength(2);
    expect(glass.types).toContain('vault'); expect(glass.types).toContain('slide');
  });
  it.each([8, 10.5, 13])('at %d m/s the new stunts work: billboard, planks, train, girder, gates', (speed) => {
    expect(events('billboard', speed).types).toContain('panel');
    const planks = events('planks', speed); expect(planks.types).toContain('plank'); expect(planks.types).toContain('jump');
    const train = events('train', speed); expect(train.types).toContain('train'); expect(train.types).toContain('slide'); expect(train.types).toContain('vault'); expect(train.fastest).toBeGreaterThan(speed + 6);
    expect(events('girder', speed).types.filter((t) => t === 'girder').length).toBeGreaterThan(0);
    expect(events('gates', speed).types.filter((t) => t === 'slide')).toHaveLength(2);
  });
  it.each([8, 10.5, 13])('at %d m/s the big surprises work: helicopter, wrecking ball, falling roof', (speed) => {
    const heli = events('heli', speed); expect(heli.types).toContain('heli'); expect(heli.types).toContain('land');
    expect(events('wreck', speed).types).toContain('wreck');
    const roof = events('collapse', speed); expect(roof.types.filter((t) => t === 'slab').length).toBeGreaterThan(0); expect(roof.types).toContain('jump');
  });
  it.each([7, 8, 10.5, 13, 15])('at %d m/s the wrecking ball opens the wall in time and never touches the runner', (speed) => {
    for (const side of [-1, 1]) for (const x of [-1.2, 0, 1.2]) for (let t = 0; t < 12; t += 1 / 120) {
      const s = (t - TO_WALL - LEAD) * speed, b = ballAt(t, side);
      if (t > TO_WALL + LEAD - 0.05) expect(b.s).toBeGreaterThan(-6);
      expect(Math.hypot(b.x - x, b.s - s, b.y + 0.4), `side ${side}, x ${x}, t ${t}`).toBeGreaterThan(1.3);
    }
  });
  it('come left and right the same way round for the same seed', () => {
    const sides = (seed: number) => { const c = new Course(seed); for (let s = 0; s < 900; s += 50) c.update(s, s / 9); return c.placed.map((p) => p.mirrored).join(); };
    expect(sides(5)).toBe(sides(5));
    const c = new Course(9), all = new Set<boolean>();
    for (let s = 0; s < 3000; s += 50) { c.update(s, s / 9); for (const p of c.placed) all.add(p.mirrored); }
    expect(all.size).toBe(2);
  });
});

describe('whole runs', () => {
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))('seed %d lasts 3 minutes', (seed) => {
    const { r, where } = play(new Course(seed), (q) => q.time > 180);
    expect(r.mode === 'dead' ? where : 'alive').toBe('alive');
  });
  it.each([31, 32, 33, 34, 35, 36])('seed %d can be finished with a flip in every jump', (seed) => {
    const { r, where } = play(new Course(seed), (q) => q.time > 120, null, 0, true);
    expect(r.mode === 'dead' ? where : 'alive').toBe('alive');
  });
  it('forgives keys pressed 40 ms early or late', () => {
    const deaths: string[] = [];
    for (const late of [-0.04, 0.04]) for (let seed = 20; seed < 26; seed++) {
      const { r, where } = play(new Course(seed), (q) => q.time > 90, null, late);
      if (r.mode === 'dead') deaths.push(`${late}: ${where}`);
    }
    expect(deaths).toEqual([]);
  });
});

describe('time', () => {
  const finish = (hz: number, slow: boolean) => {
    const c = new Course(5), r = new Runner(c), bot = new Bot(c), flow = new TimeFlow();
    flow.enabled = slow;
    let left = 60 / STEP;
    while (left > 0) {
      for (let n = Math.min(left, flow.advance(1 / hz)); n > 0; n--, left--) { c.update(r.s, r.time); r.step(bot.play(r)); }
      for (const e of r.events.splice(0)) if (e.type === 'jump') flow.slowDown();
    }
    return [r.x, r.y, r.s];
  };
  it('gives the same run on any display, with slow motion on or off', () => {
    const base = finish(60, false);
    for (const hz of [30, 60, 165]) expect(finish(hz, true)).toEqual(base);
  });
  it('does not jump ahead after a 5 s freeze', () => {
    expect(new TimeFlow().advance(5) * STEP).toBeLessThanOrEqual(0.1 + 1e-9);
  });
  it('slows to 30 % for at most 1.2 s', () => {
    const f = new TimeFlow();
    f.slowDown();
    let slow = 0, least = 1;
    for (let t = 0; t < 3; t += 0.01) { f.advance(0.01); if (f.scale < 0.999) slow += 0.01; least = Math.min(least, f.scale); }
    expect(least).toBeCloseTo(0.3, 2);
    expect(slow).toBeLessThanOrEqual(1.21);
  });
});

describe('slow scenes', () => {
  it('come by chance, never close together, and never stay away for long', () => {
    const random = randomFrom(3), f = new TimeFlow(), at: number[] = [], depths = new Set<string>();
    let stunts = 0;
    for (let t = 0, n = 0; t < 600; t += 0.02, n++) {
      f.advance(0.02);
      // A stunt every three seconds.
      if (n % 150 === 149) { stunts++; if (f.scene(stunts % 2 ? 'vault' : 'roll', 0.8, random)) at.push(t); }
      if (f.scale < 0.6) depths.add(f.scale.toFixed(2));
    }
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...gaps)).toBeLessThan(17);
    expect(at.length).toBeLessThan(stunts * 0.6);
    expect(new Set(gaps.map((g) => g.toFixed(0))).size).toBeGreaterThan(1);
    expect(depths.size).toBeGreaterThan(5);
  });
  it('stay away when slow motion is switched off', () => {
    const f = new TimeFlow();
    f.enabled = false;
    for (let t = 0; t < 30; t += 0.02) { f.advance(0.02); expect(f.scene('leap', 1)).toBe(false); }
  });
});

describe('free play', () => {
  it('never gets stuck or breaks, whatever keys are pressed', () => {
    const stuck: string[] = [];
    let far = 0, extras = 0;
    for (let seed = 100; seed < 300; seed++) {
      const c = new Course(seed), r = new Runner(c), bot = new Bot(c), random = randomFrom(seed);
      let steer = 0, up = false, bestS = 0, since = 0;
      while (r.time < 60 && r.mode !== 'dead') {
        c.update(r.s, r.time);
        const i = bot.play(r);
        // Mostly sensible play, with bursts of random keys on top.
        if (random() < 0.01) { steer = random() < 0.5 ? 0 : random() * 2 - 1; up = random() < 0.4; }
        if (steer) i.steer = steer;
        i.up ||= up;
        i.jump ||= random() < 0.012;
        i.down ||= random() < 0.006;
        r.step(i);
        r.events.length = 0;
        if (r.s > bestS + 0.5) { bestS = r.s; since = r.time; }
        if (![r.x, r.y, r.s, r.vx, r.vy, r.vs].every(Number.isFinite) || r.time - since > 9) {
          const p = c.placed.find((q) => r.s >= q.s0 && r.s < q.s1);
          stuck.push(`seed ${seed}: ${r.mode} in ${p?.name} at ${(r.s - (p?.s0 ?? 0)).toFixed(1)}, x ${r.x.toFixed(1)}, y ${(r.y - (p?.y0 ?? 0)).toFixed(1)}`);
          break;
        }
      }
      far += r.s;
      extras += c.boxes.filter((b) => b.look !== 'floor' && Math.abs(b.x0 + b.x1) > 6.5).length;
    }
    expect(stuck).toEqual([]);
    expect(far / 200).toBeGreaterThan(60);
    expect(extras).toBeGreaterThan(200);
  });
});
