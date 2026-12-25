import { Bone, BoxGeometry, BufferAttribute, DataTexture, Group, Matrix4, MeshStandardMaterial, Scene, Skeleton, SkinnedMesh, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { Art } from '../src/game/assets';
import { LEG, LEGS } from '../src/game/figure';
import { Guard } from '../src/game/guard';
import { bounce, contact, duty, hipHeight, leg, legAt, strideLength } from '../src/game/stride';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { Runner } from '../src/sim/runner';

// @ts-expect-error node is only there in tests
const { existsSync, readFileSync } = await import('node:fs');

/** The joints of the real model, without its pictures. */
function model() {
  const file = readFileSync(existsSync('public/art/guard.glb') ? 'public/art/guard.glb' : 'stored/art/guard.glb'), size = file.readUInt32LE(12), g = JSON.parse(file.subarray(20, 20 + size).toString()), bin = file.subarray(28 + size);
  const skin = g.skins[0], a = g.accessors[skin.inverseBindMatrices], v = g.bufferViews[a.bufferView], from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const inverse = skin.joints.map((_: number, i: number) => new Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => bin.readFloatLE(from + (i * 16 + k) * 4))));
  const bones = skin.joints.map((j: number) => { const b = new Bone(); b.name = g.nodes[j].name; return b; }), out = new Group();
  for (const name of ['guard_body', 'guard_kit']) {
    const t = () => new DataTexture(new Uint8Array(4), 1, 1), geo = new BoxGeometry(), n = geo.attributes.position.count;
    geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(n * 4), 4)); geo.setAttribute('skinWeight', new BufferAttribute(new Float32Array(n * 4).fill(0.25), 4));
    const mesh = new SkinnedMesh(geo, new MeshStandardMaterial({ map: t(), normalMap: t(), roughnessMap: t() })); mesh.material.name = name; mesh.skeleton = new Skeleton(bones, inverse); out.add(mesh);
  }
  return { guard: out } as unknown as Art;
}
const art = model();

/** Runs a course with the guard behind and hands over where his joints are, picture by picture. */
function chase(seed: number, seconds: number, each: (at: (bone: string) => Vector3, g: Guard, r: Runner, dt: number) => void, options: { only?: string[]; open?: boolean; looking?: number } = {}) {
  const course = new Course(seed, { plain: true, ...(options.only && { only: options.only }) }), r = new Runner(course), bot = new Bot(course), g = new Guard(new Scene(), art), dt = 1 / 60, looking = options.looking ?? 1;
  const bones = (g as unknown as { limb: { bones: Map<string, Bone> } }).limb.bones, origin = 0, at = (b: string) => new Vector3().setFromMatrixPosition(bones.get(b)!.matrixWorld);
  let wait = 0; if (options.open) { r.vs = 0; g.open(r, 5.6); wait = 2.15; }
  for (let t = 0; t < seconds && r.mode !== 'dead'; t += dt) {
    if (t >= wait) for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
    // As in the game, he stays behind when the runner drives away, and starts anew afterwards.
    if (r.mode === 'car') { r.events.length = 0; g.reset(); g.visible = false; each(at, g, r, dt); continue; }
    r.events.length = 0; g.update(r, { x: r.x, y: r.y, s: r.s, angle: r.angle }, origin, dt, looking); each(at, g, r, dt);
  }
  return r;
}

describe('the laws of running', () => {
  it('flies longer and stands shorter the faster it goes, as sprinters do', () => {
    for (const v of [4, 6, 8, 10, 13]) {
      const step = strideLength(v) / 2 / v, stand = contact(v).all / v;
      expect(1 / step).toBeGreaterThan(3.4); expect(1 / step).toBeLessThan(5);
      expect(duty(v)).toBeLessThan(0.5); expect(stand).toBeLessThan(0.2);
    }
    expect(contact(10).all / 10).toBeLessThan(0.1); expect(duty(13)).toBeLessThan(duty(6));
  });
  it('keeps the standing foot in one place, never bends a knee backward and lifts the heel to the seat', () => {
    for (const v of [4, 7, 10, 13]) {
      const n = 400, l = leg(); let most = 0;
      for (let i = 0; i < n; i++) {
        const p = i / n, hips = hipHeight(v) + bounce(v, (2 * p) % 1); legAt(l, v, p, hips); expect(l.knee).toBeGreaterThan(0.02); most = Math.max(most, l.knee);
        if (l.stands) expect(Math.abs(l.f - (contact(v).ahead - p * strideLength(v)))).toBeLessThan(0.002); else expect(l.h).toBeGreaterThan(-0.02);
      }
      expect(most * 57.3).toBeGreaterThan(92); expect(most * 57.3).toBeLessThan(130);
    }
  });
  it('has no jump anywhere in a double step', () => {
    for (const v of [4, 9, 13]) {
      const n = 600, a = leg(), at = (i: number) => { const p = i / n; legAt(a, v, p, hipHeight(v) + bounce(v, (2 * p) % 1)); return [a.thigh, a.knee, a.pitch]; };
      let before = at(-1), rate = 0; for (let i = 0; i <= n; i++) { const now = at(i); rate = Math.max(rate, ...now.map((q, k) => Math.abs(q - before[k]))); before = now; }
      // Sprinters' knees reach about 1200 to 1500 degrees a second at 10 m/s; he may be somewhat quicker, but never snaps.
      expect((rate * n * v) / strideLength(v) * 57.3).toBeLessThan(1200 + 130 * v);
    }
  });
});

describe('the guard', () => {
  it('stands, calls and runs off without a jump or a sliding foot', () => {
    let hips: Vector3 | null = null, last = 0; const feet: Record<string, Vector3> = {}, heard: string[] = [];
    chase(4, 5, (at, g, _r, dt) => {
      g.onSound = (w) => { if (w === 'hey' || w === 'stop') heard.push(w); };
      const h = at('pelvis'); if (hips) { const v = h.clone().sub(hips).divideScalar(dt); expect(v.length()).toBeLessThan(14); expect(Math.abs(v.y)).toBeLessThan(3); last = -v.z; }
      hips = h; for (const s of ['L', 'R']) feet[s] = at('toe' + s);
      expect(at('head').y).toBeGreaterThan(1.05);
    }, { open: true });
    expect(heard).toEqual(['hey', 'stop']); expect(last).toBeGreaterThan(6);
  });
  it('plants his feet: what stands does not slide', () => {
    const was: Record<string, Vector3> = {}; let steps = 0, slid = 0, worst = 0;
    chase(4, 20, (at, g, r) => {
      const holds = (g as unknown as { holds: { on: boolean }[] }).holds;
      for (const [i, s] of ['L', 'R'].entries()) { const p = at('toe' + s); if (g.state === 'run' && holds[i].on && was[s]) { const d = Math.hypot(p.x - was[s].x, p.z - was[s].z); steps++; if (d > 0.03) slid++; worst = Math.max(worst, d); } if (holds[i].on) was[s] = p; else delete was[s]; }
      expect(r.s - g.s).toBeGreaterThan(-0.5);
    }, { only: ['hurdles'] });
    expect(steps).toBeGreaterThan(60); expect(slid / steps).toBeLessThan(0.04);
  });
  it('runs along a wall with his feet on it and no part of him inside it', () => {
    let on = 0, stands = 0, presses = 0;
    chase(4, 40, (at, g) => {
      const wall = (g as unknown as { wall: number }).wall; if (g.state !== 'run' || Math.abs(wall) < 0.45) return; on++;
      // The wall stands half a body's width beside the middle of the trail.
      const side = Math.sign(wall), out = (b: string) => (at(b).x - g.x) * side;
      for (const b of ['head', 'handL', 'handR', 'foreL', 'foreR', 'shinL', 'shinR', 'footL', 'footR', 'upperL', 'upperR']) expect(out(b), b).toBeLessThan(0.36);
      expect(out('head')).toBeLessThan(-0.2); const p = (g as unknown as { now: Float32Array }).now; for (const [i, s] of ['L', 'R'].entries()) { expect(out('toe' + s)).toBeLessThan(0.31); if (p[LEGS + i * LEG + 10] > 0.5) { stands++; if (out('toe' + s) > 0.19) presses++; } }
    }, { only: ['wallrun'] });
    expect(on).toBeGreaterThan(20); expect(presses / stands).toBeGreaterThan(0.7);
  });
  it('follows over every kind of area, stays close, and never breaks a joint', () => {
    for (const seed of [4, 11]) {
      let seen = 0, near = 0, total = 0; const was = new Map<string, Vector3>();
      chase(seed, 90, (at, g, r, dt) => {
        if (r.mode !== 'car') total++; if (!g.visible) { was.clear(); return; } seen++;
        const gap = r.s - g.s; if (gap < 16) near++;
        // Left behind for good, he leaps in from the next roof, outside the picture.
        const h0 = was.get('pelvis'); if (h0 && at('pelvis').distanceTo(h0) > 20) { expect(Math.abs(g.x - r.x)).toBeGreaterThan(3); was.clear(); return; }
        for (const b of ['pelvis', 'head', 'handL', 'handR', 'footL', 'footR', 'shinL', 'shinR']) { const p = at(b); expect(Number.isFinite(p.x + p.y + p.z)).toBe(true); const w = was.get(b); if (w) expect(p.distanceTo(w) / dt, `${b} at ${r.s.toFixed(1)} ${g.state}`).toBeLessThan(b === 'pelvis' || b === 'head' ? 40 : 75); was.set(b, p); }
        for (const s of ['L', 'R']) {
          const hip = at('thigh' + s), knee = at('shin' + s), foot = at('foot' + s); expect(hip.distanceTo(knee)).toBeCloseTo(0.4155, 2); expect(knee.distanceTo(foot)).toBeCloseTo(0.416, 2);
          const shoulder = at('upper' + s), elbow = at('fore' + s), wrist = at('hand' + s), bend = elbow.clone().sub(shoulder).angleTo(wrist.sub(elbow)); expect(bend * 57.3).toBeLessThan(150);
        }
      });
      expect(seen / total).toBeGreaterThan(0.6); expect(near / total).toBeGreaterThan(0.5);
    }
  });
  it('carries gear that swings on its straps, but never far and never with a jerk', () => {
    const most = new Map<string, number>(), was = new Map<string, Vector3>(); let jerk = 0;
    chase(4, 40, (_at, g, _r, dt) => {
      const { gear } = g as unknown as { gear: { parts: { name: string; w: Vector3; most: number }[] } }; expect(gear.parts.length).toBe(18);
      for (const p of gear.parts) { const a = p.w.length(); expect(a).toBeLessThan(p.most * 1.02); most.set(p.name, Math.max(most.get(p.name) ?? 0, a)); const w = was.get(p.name); if (w && g.visible) jerk = Math.max(jerk, w.distanceTo(p.w) / dt); was.set(p.name, p.w.clone()); }
    });
    for (const [n, a] of most) expect(a, n).toBeGreaterThan(0.012);
    expect(jerk).toBeLessThan(14);
  });
  it('gets hold of a runner who stumbles too often, smoothly and with his hand on the shoulder', () => {
    let grabs = 0;
    for (const seed of [4, 9, 23]) {
      const course = new Course(seed, { only: ['hurdles'] }), r = new Runner(course), bot = new Bot(course), g = new Guard(new Scene(), art), dt = 1 / 60, bones = (g as unknown as { limb: { bones: Map<string, Bone> } }).limb.bones, at = (b: string) => new Vector3().setFromMatrixPosition(bones.get(b)!.matrixWorld);
      const was = new Map<string, Vector3>(), speed = new Map<string, Vector3>(); let after = 0, closest = 9;
      for (let t = 0; t < 40 && after < 2.3; t += dt) {
        for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); } r.events.length = 0;
        if (t > 6) g.threat = Math.max(g.threat, 1.1);
        g.shoulder.set(-0.19, 1.43, -0.05); g.eyes.set(-0.05, 1.55, -0.2);
        if (r.cause !== 'caught' && g.canGrab(r)) { r.caught(); g.grab(); grabs++; }
        g.update(r, { x: r.x, y: r.y, s: r.s, angle: 0 }, 0, dt, 1);
        if (r.cause !== 'caught') { was.clear(); speed.clear(); for (const b of bones.keys()) was.set(b, at(b)); continue; } after += dt;
        for (const b of ['pelvis', 'chest', 'head', 'handL', 'handR', 'foreL', 'foreR', 'footL', 'footR']) {
          const p = at(b), v = p.clone().sub(was.get(b)!).divideScalar(dt), v0 = speed.get(b); expect(v.length(), b).toBeLessThan(b.startsWith('foot') ? 28 : b.startsWith('hand') || b.startsWith('fore') ? 28 : 15);
          if (v0) expect(v.distanceTo(v0) / dt, `${b} ${after.toFixed(2)}`).toBeLessThan(b === 'pelvis' || b === 'chest' || b === 'head' ? 160 : 900); was.set(b, p); speed.set(b, v);
        }
        expect(r.s - g.s).toBeGreaterThan(0.3);
        // What counts is the palm, a little beyond the wrist.
        if (after > 0.7) closest = Math.min(closest, at('fingL').distanceTo(new Vector3(r.x - 0.19, r.y + 1.43, -(r.s - 0.05))));
        if (after > 0.9) for (const s of ['L', 'R']) { const a = at('fore' + s).sub(at('upper' + s)), f = at('hand' + s).sub(at('fore' + s)); expect(a.angleTo(f) * 57.3).toBeLessThan(150); }
      }
      if (after) { expect(r.cause).toBe('caught'); expect(r.vs).toBe(0); expect(closest).toBeLessThan(0.17); }
    }
    expect(grabs).toBeGreaterThan(1);
  });
  it('fetches a runner who has run into something, wherever there is floor to stand on', () => {
    let hits = 0, fetched = 0; const where: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const course = new Course(seed), r = new Runner(course), bot = new Bot(course), g = new Guard(new Scene(), art), dt = 1 / 60, bones = (g as unknown as { limb: { bones: Map<string, Bone> } }).limb.bones, at = (b: string) => new Vector3().setFromMatrixPosition(bones.get(b)!.matrixWorld);
      const idle = { steer: 0, jump: false, down: false, up: false }, was = new Map<string, Vector3>(); let after = 0, began = false, still = 0;
      for (let t = 0; t < 40 && after < 2.6 && still < 1.3; t += dt) {
        for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(t > 5 + seed * 0.31 ? idle : bot.play(r)); } r.events.length = 0;
        if (r.cause === 'hit' && !began) { began = true; hits++; g.corner(r); if (g.comes) fetched++; else where.push(`${seed}: ${r.s.toFixed(0)}`); }
        if (r.cause === 'fall') break;
        if (r.cause === 'hit') { still += g.comes ? 0 : dt; if (g.arrived) { r.caught(); g.seize(r); } }
        g.shoulder.set(-0.19, 1.43, -0.05); g.eyes.set(-0.05, 1.55, -0.2);
        g.update(r, { x: r.x, y: r.y, s: r.s, angle: 0 }, 0, dt, r.cause === 'caught' ? 1 : 0);
        if (r.cause !== 'caught') continue; after += dt;
        for (const b of ['pelvis', 'chest', 'head', 'handL', 'handR', 'footL', 'footR']) { const p = at(b), w = was.get(b); if (w) expect(p.distanceTo(w) / dt, `${b} ${seed} ${after.toFixed(2)}`).toBeLessThan(b.startsWith('foot') || b.startsWith('hand') ? 28 : 15); was.set(b, p); }
        expect(r.s - g.s).toBeGreaterThan(0.3); if (after > 0.9) expect(r.s - g.s).toBeLessThan(1.1);
      }
      if (after) expect(at('fingL').distanceTo(new Vector3(r.x - 0.19, r.y + 1.43, -(r.s - 0.05)))).toBeLessThan(0.2);
    }
    console.log('hits', hits, 'fetched', fetched, where.join(' ')); expect(hits).toBeGreaterThan(8); expect(fetched / hits).toBeGreaterThan(0.75);
  });
  it('never touches a runner who runs clean', () => {
    const g0 = { caught: 0 }; chase(7, 60, (_at, g, r) => { if (g.canGrab(r)) g0.caught++; }); expect(g0.caught).toBe(0);
  });
});
