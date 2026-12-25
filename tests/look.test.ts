// @ts-expect-error The game itself never uses node, so its types are not installed.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Adapt, Beat, STEPS, budgetOf, CLEAR, slowestOf } from '../src/game/adapt';
import { INNER, OUT, dress } from '../src/game/dressing';
import places from '../src/game/sounds.json';
import { mudness, wetness } from '../src/game/water';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';

const nodeNames = (file: string) => {
  const b = readFileSync(`public/art/${file}`);
  expect(b.toString('ascii', 0, 4)).toBe('glTF');
  return (JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).nodes as { name: string }[]).map((n) => n.name);
};

describe('art', () => {
  it('has every file the game loads', () => {
    for (const s of ['roof', 'gravel', 'plaster', 'paint', 'metal']) for (const k of ['color', 'normal', 'arm']) expect(existsSync(`public/art/${s}_${k}.jpg`), `${s}_${k}`).toBe(true);
    for (const s of ['pavers', 'asphalt']) for (const k of ['color', 'normal', 'arm']) expect(existsSync(`public/art/${s}_${k}.jpg`), `${s}_${k}`).toBe(true);
    for (const f of ['sky.hdr', 'env.hdr', 'sun.json', 'breath.wav', 'props.glb', 'suit.glb', 'sounds.ogg', 'music.ogg']) expect(existsSync(`public/art/${f}`), f).toBe(true);
  });
  it('has arms with every finger joint and legs with every joint', () => {
    const arms = nodeNames('arms.glb'), legs = nodeNames('legs.glb');
    for (const n of ['upper', 'fore', 'hand']) expect(arms).toContain(n);
    for (let f = 0; f < 5; f++) for (const j of ['0', '1', '2', 't']) expect(arms).toContain(`f${f}${j}`);
    for (const n of ['thigh', 'shin', 'foot']) expect(legs).toContain(n);
  });
  it('credits everyone whose licence asks for it', () => {
    const ui = readFileSync('src/game/ui.ts', 'utf8');
    for (const name of ['bamenwo05, CC BY 4.0', 'mocap.cs.cmu.edu', 'swuing', 'ceberation', 'Eelke', 'EminYILDIRIM', 'CC BY 3.0']) expect(ui).toContain(name);
  });
  it('has sounds that lie one after the other inside the file', () => {
    let end = 0;
    for (const [name, list] of Object.entries(places)) for (const [at, long] of list) { expect(at, name).toBeGreaterThanOrEqual(end); expect(long, name).toBeGreaterThan(0.05); end = at + long; }
    expect(end).toBeLessThan(112);
  });
});

describe('things on the roofs', () => {
  it('stand clear of the line the runner takes', () => {
    for (const seed of [1, 4, 7]) {
      const course = new Course(seed), r = new Runner(course), bot = new Bot(course);
      let widest = 0;
      while (r.s < 600 && r.mode !== 'dead') {
        course.update(r.s, r.time); r.step(bot.play(r)); r.events.length = 0;
        // In the car the road leads far to the side, and nothing of the roofs lies there.
        if (r.mode !== 'car') widest = Math.max(widest, Math.abs(r.x));
      }
      expect(r.mode).not.toBe('dead');
      const things = dress(course);
      expect(things.length).toBeGreaterThan(20);
      for (const t of things) { expect(Math.abs(t.x)).toBeGreaterThan(widest + 0.6); expect(Math.abs(t.x)).toBeGreaterThan(INNER); expect(Math.abs(t.x)).toBeLessThan(OUT); }
    }
  });
});

describe('water and mud', () => {
  it('lie on part of the roof and stay put when the origin jumps', () => {
    let wet = 0, mud = 0, n = 0;
    for (let z = -240; z < 0; z += 1.7) for (let x = -5; x <= 5; x += 1.3) {
      const w = wetness(x, z), m = mudness(x, z);
      expect(wetness(x, z + 240)).toBeCloseTo(w, 6); expect(mudness(x, z + 240)).toBeCloseTo(m, 6);
      expect(w).toBeGreaterThanOrEqual(0); expect(w).toBeLessThanOrEqual(1);
      if (w > 0.95) wet++;
      if (m > 0.5) mud++;
      n++;
    }
    expect(wet / n).toBeGreaterThan(0.15); expect(wet / n).toBeLessThan(0.7);
    expect(mud / n).toBeGreaterThan(0.01); expect(mud / n).toBeLessThan(0.25);
  });
});

describe('sharpness that follows the speed of the PC', () => {
  const run = (a: Adapt, ms: () => number, seconds: number) => { let changes = 0; for (let t = 0; t < seconds; t += 1 / 60) if (a.update(ms(), 1 / 60)) changes++; return changes; };
  it('goes down when pictures take too long and settles', () => {
    const a = new Adapt();
    run(a, () => 18 * a.scale ** 1.7, 20);
    expect(a.scale).toBeLessThan(1);
    expect(18 * a.scale ** 1.7).toBeLessThan(13.2);
    expect(run(a, () => 18 * a.scale ** 1.7, 60)).toBe(0);
  });
  it('comes back when there is room, and never leaves its steps', () => {
    const a = new Adapt(0);
    run(a, () => 5, 60);
    expect(a.scale).toBe(1);
    run(a, () => 90, 60);
    expect(a.scale).toBe(STEPS[0]);
  });
  it('goes to the size that fits at once when far too slow, and begins where it ended last time', () => {
    const a = new Adapt(); expect(run(a, () => 30, 0.6)).toBe(1); expect(a.scale).toBe(STEPS[0]);
    const b = new Adapt(); expect(run(b, () => 14.2, 0.6)).toBe(1); expect(b.scale).toBe(0.85);
    expect(new Adapt(2).scale).toBe(STEPS[2]); expect(new Adapt(NaN).scale).toBe(STEPS[0]); expect(new Adapt(99).scale).toBe(1);
  });
  it('stays clear on a fast screen: it only becomes a blur when it would fall under 60 pictures a second', () => {
    const a = new Adapt(5, 11.15); run(a, () => 13, 60); expect(a.scale).toBe(STEPS[CLEAR]);
    const b = new Adapt(5, 11.15); run(b, () => 16, 60); expect(b.scale).toBe(STEPS[0]);
    run(b, () => 9, 60); expect(b.index).toBeGreaterThanOrEqual(CLEAR);
    // A card whose time really follows the size finds one step and stays there.
    for (const full of [8, 12, 16, 20, 25]) { const c = new Adapt(5, 11.15), ms = () => full * (0.45 + 0.55 * c.scale ** 2); run(c, ms, 60); expect(run(c, ms, 120), String(full)).toBe(0); }
  });
  it('learns what a dot costs on this card, and uses the room there is', () => {
    // A wood on the owner's card: most of the work does not follow the size.
    const wood = new Adapt(3, 11.15); run(wood, () => 10 * (0.71 + 0.29 * wood.scale ** 2), 60); expect(wood.scale).toBeGreaterThanOrEqual(0.85);
    // Every kind of card, with a restless view: it settles within a minute and does not swing.
    for (const share of [0.1, 0.3, 0.5, 0.7, 0.95]) for (const full of [7, 9, 11, 12, 13, 15, 18, 24, 40]) {
      let n = 0; const c = new Adapt(2, 11.15), ms = () => full * (1 - share + share * c.scale ** 2) * (1 + 0.04 * Math.sin(n++ / 47)); run(c, ms, 120);
      expect(run(c, ms, 300), `${share} ${full}`).toBeLessThanOrEqual(6);
      if (full < 9) expect(c.scale, `${share} ${full}`).toBe(1);
    }
  });
  it('forgets a disturbance: the picture is soon sharp again', () => {
    const wood = (a: Adapt) => 10 * (0.71 + 0.29 * a.scale ** 2);
    // Another program takes the card for a moment.
    const a = new Adapt(5, 11.15); run(a, () => wood(a), 10); run(a, () => wood(a) * 1.6, 0.5); run(a, () => wood(a), 60); expect(a.scale).toBe(1);
    // Many heavy spots in a row, then a quiet wood.
    const b = new Adapt(5, 11.15); for (let i = 0; i < 8; i++) { run(b, () => wood(b) * 1.6, 3); run(b, () => wood(b), 27); }
    run(b, () => wood(b), 150); expect(b.scale).toBe(1);
    // What was remembered from last time is no reason to stay there.
    const c = new Adapt(4, 11.15); run(c, () => wood(c), 30); expect(c.scale).toBe(1);
  });
  it('never lets a clear picture stumble: the limit fits the beat of every screen', () => {
    for (const hz of [60, 75, 90, 100, 120, 144, 165, 170, 240]) { const beat = 1000 / hz, most = Math.max(budgetOf(beat), slowestOf(beat)); expect(1000 / (Math.ceil(most / beat - 1e-9) * beat), String(hz)).toBeGreaterThanOrEqual(55 - 1e-6); }
    const a = new Adapt(5, budgetOf(10), slowestOf(10)); run(a, () => 12, 60); expect(a.scale).toBe(STEPS[0]);
  });
  it('gives every picture a whole number of beats of the screen, with a little room', () => {
    for (const hz of [60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240, 360]) {
      const beat = 1000 / hz, ms = budgetOf(beat), beats = Math.ceil(ms / beat - 1e-9);
      expect(ms, String(hz)).toBeLessThan(beats * beat * 0.97); expect(1000 / (beats * beat), String(hz)).toBeGreaterThanOrEqual(59.9); expect(1000 / (beats * beat), String(hz)).toBeLessThanOrEqual(101);
    }
    expect(budgetOf(1000 / 165)).toBeCloseTo(11.15, 1);
  });
  it('finds the beat of the screen, also when loading makes some pictures late', () => {
    for (const hz of [60, 75, 100, 120, 144, 165, 170, 240, 360]) { const one = 1000 / hz; expect(1000 / new Beat().find(Array.from({ length: 80 }, (_, i) => one * (i % 5 === 0 ? 2 + (i % 3) : 1) + Math.sin(i * 7) * 0.12)), String(hz)).toBeCloseTo(hz, 0); }
    expect(new Beat().find([])).toBeCloseTo(16.67, 1); expect(new Beat().find([3, 90, 41, 22, 8, 160])).toBeCloseTo(16.67, 1);
  });
});

describe('hands before a low block', () => {
  const low = { x0: -5, x1: 5, y0: 0, y1: 0.9, s0: 20, s1: 21, look: 'box' } as never;
  const world = { boxes: [{ x0: -9, x1: 9, y0: -5, y1: 0, s0: -10, s1: 200, look: 'floor' } as never, low], bars: [], leaps: [] } as never;
  it('reach out only just before it, never early or behind it', () => {
    const at = (s: number) => { const r = new Runner(world, 0, 0, s); r.vs = 8; return r.vaultAhead(); };
    expect(at(10)).toBeNull(); expect(at(18.5)).toBe(low); expect(at(22)).toBeNull();
  });
});

describe('water', () => {
  it('stays in a few pools instead of covering the roofs', () => {
    let wet = 0, all = 0;
    for (let s = 0; s < 240; s += 0.5) for (let x = -5; x <= 5; x += 0.5) { all++; if (wetness(x, -s) > 0.75) wet++; }
    expect(wet / all).toBeGreaterThan(0.08);
    expect(wet / all).toBeLessThan(0.25);
  });
});

describe('shadows', () => {
  it('follow the eyes and not the mirror', () => {
    // The shadow areas take whichever camera is drawn first unless they are told otherwise in every picture.
    expect(readFileSync('src/game/air.ts', 'utf8')).toMatch(/if \(!this\.fitted \|\| !this\.follows\(camera\)\) this\.fit\(camera\)/);
  });
});

describe('patterns', () => {
  it('fit into the 240 m after which the drawing starts again at zero', () => {
    for (const file of ['materials', 'city']) {
      const code = readFileSync(`src/game/${file}.ts`, 'utf8') as string;
      for (const [all, size] of code.matchAll(/(?:flat|uv|xz)\.div\(([\d.]+)\)/g)) {
        const times = 240 / Number(size);
        expect(Math.abs(times - Math.round(times)), `${file}: ${all}`).toBeLessThan(1e-6);
      }
    }
  });
});
