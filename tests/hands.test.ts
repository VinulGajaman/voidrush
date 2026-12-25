import { expect, it } from 'vitest';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Skeleton, SkinnedMesh, Texture, Vector3 } from 'three/webgpu';
import type { Art } from '../src/game/assets';
import { between, HAND, SLEEVE, type Limbs } from '../src/game/apart';
import { FINGER, strain, TURN, wristOf } from '../src/game/anatomy';
import { Body } from '../src/game/body';
import { Head, type View } from '../src/game/camera';
import type { Shape } from '../src/game/grasp';
import { Bot } from '../src/sim/bot';
import { Course } from '../src/sim/course';
import { RECIPES } from '../src/sim/pieces';
import { Runner } from '../src/sim/runner';
import { STEP } from '../src/sim/tuning';

/** The real joints of a model file, without its surface. */
async function bones(name: string) {
  // @ts-expect-error node is only there in tests
  const { readFileSync } = await import('node:fs');
  const b = readFileSync(`public/art/${name}.glb`), length = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + length)), start = 28 + length;
  const skin = j.skins[0], a = j.accessors[skin.inverseBindMatrices], v = j.bufferViews[a.bufferView], at = start + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const inverse = skin.joints.map((_: number, i: number) => new Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => b.readFloatLE(at + (i * 16 + k) * 4))));
  const g = new BufferGeometry();
  for (const n of ['position', 'normal']) g.setAttribute(n, new Float32BufferAttribute([0, 0, 0], 3));
  g.setIndex([0, 0, 0]);
  const m = new MeshStandardMaterial(); m.name = name === 'legs' ? 'kit_upper' : 'skin';
  const mesh = new SkinnedMesh(g, m);
  mesh.bind(new Skeleton(skin.joints.map((n: number) => Object.assign(new Bone(), { name: j.nodes[n].name })), inverse), new Matrix4());
  return new Group().add(mesh);
}

it('hands really hold what they hold: no finger goes inside, and most of them touch', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const deepest: Record<string, number> = {}, often: Record<string, number> = {}, touch: Record<string, number[]> = {}, away: Record<string, number> = {}, where: Record<string, string> = {};
  for (const name of ['rope', 'bars', 'zipline', 'heli', 'ledge', 'climb']) for (const speed of [9, 12]) {
    const course = new Course(1, { speed, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
    r.fixedCruise = r.vs = speed;
    const arms = (body as unknown as { arms: { side: number; touching: Shape | null; real: { gaps(s: Shape): number[][] } }[] }).arms;
    for (let i = 0; i < 25 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const e of r.events.splice(0)) head.event(e);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      for (const arm of arms) if (arm.touching) {
        const gaps = arm.real.gaps(arm.touching), key = `${name} ${r.mode} ${arm.touching.kind}`, near = gaps.slice(1).map((f) => Math.min(...f));
        if (Math.min(...gaps.flat()) < -0.004) often[key] = (often[key] ?? 0) + 1;
        gaps.forEach((f, k) => f.forEach((v, j) => { if (v < (deepest[key] ?? 0)) { deepest[key] = v; where[key] = `${arm.side > 0 ? 'right' : 'left'} finger ${k} part ${j}`; } }));
        (touch[key] ??= []).push(near.filter((n) => n < 0.006).length);
        away[key] = Math.max(away[key] ?? 0, Math.min(...near));
      }
    }
  }
  const report = Object.fromEntries(Object.keys(deepest).map((k) => [k, { inside: +(deepest[k] * 1000).toFixed(1), touching: +(touch[k].reduce((a, b) => a + b) / touch[k].length).toFixed(2), where: where[k], away: +(away[k] * 1000).toFixed(1), n: touch[k].length }]));
  for (const [k, v] of Object.entries(report)) {
    // Two pictures at a time, while the hand changes from the wall to the ledge, cannot be seen.
    if (often[k] > 8) expect(v.inside, JSON.stringify(report, null, 1)).toBeGreaterThan(-4);
    expect(v.inside, JSON.stringify(report, null, 1)).toBeGreaterThan(-8);
    if (k.endsWith('rod')) expect(v.touching, JSON.stringify(report, null, 1)).toBeGreaterThan(3);
  }
}, 30000);

it('one arm never goes inside the other, in any area', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const worst: Record<string, number> = {}, bad: Record<string, number> = {}, way = new Vector3();
  for (const { name } of RECIPES) for (const speed of [9, 12]) {
    const course = new Course(1, { speed, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
    r.fixedCruise = r.vs = speed;
    const [a, b] = (body as unknown as { arms: { limbs: Limbs }[] }).arms;
    for (let i = 0; i < 16 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const e of r.events.splice(0)) head.event(e);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      if (i < 5) continue;
      let least = 9;
      for (const [p, q, t] of [[a.limbs.elbow, a.limbs.wrist, SLEEVE], [a.limbs.wrist, a.limbs.tip, HAND]] as const) for (const [u, v, w] of [[b.limbs.elbow, b.limbs.wrist, SLEEVE], [b.limbs.wrist, b.limbs.tip, HAND]] as const) { between(way, p, q, u, v); least = Math.min(least, way.length() - t - w); }
      const key = `${name} ${r.mode}`;
      worst[key] = Math.min(worst[key] ?? 9, +(least * 1000).toFixed(0));
      if (least < -0.02) bad[key] = (bad[key] ?? 0) + 1;
    }
  }
  // A brush that lasts a single picture, while a hand takes hold of something, cannot be seen.
  const deep = Object.entries(worst).filter(([k, v]) => v < -20 && (bad[k] > 1 || v < -50)).map(([k, v]) => `${k}: ${v} mm, ${bad[k]} pictures`);
  expect(deep).toEqual([]);
}, 60000);

it('no wrist, forearm, elbow or finger ever does what a human one cannot, in any area', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const bad: Record<string, string> = {}, w = { flex: 0, thumb: 0, turn: 0 }, deg = (r: number) => Math.round((r * 180) / Math.PI), before = [new Vector3(), new Vector3()], at = new Vector3();
  for (const { name } of RECIPES) {
    const course = new Course(3, { speed: 11, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
    r.fixedCruise = r.vs = 11;
    const arms = (body as unknown as { arms: { side: number; root: Vector3; limbs: Limbs; now: Quaternion; grip: number; real: { joints(): number[][] } }[] }).arms, { trunk } = body as unknown as { trunk: { chest: Quaternion } }, back = new Quaternion();
    for (let i = 0; i < 16 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const e of r.events.splice(0)) head.event(e);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      if (i < 20) continue;
      arms.forEach((arm, n) => {
        wristOf(w, arm.root, arm.limbs.elbow, arm.limbs.wrist, arm.now, arm.side);
        const key = `${name} ${r.mode} ${arm.side > 0 ? 'right' : 'left'}`, e = strain(w, 1);
        if (e > 1.2) bad[`${key} wrist`] = `bent ${deg(w.flex)}, to the thumb ${deg(w.thumb)}`;
        if (w.turn > TURN.down + 0.15 || w.turn < -TURN.up - 0.15) bad[`${key} forearm`] = `turned ${deg(w.turn)}`;
        // In a full fist the knuckles of ring and little finger bend further than the first two, and the tips a little past what they do alone.
        arm.real.joints().forEach((f, k) => { if (k) f.slice(0, 3).forEach((v, j) => { if (v > (FINGER.other[j] + (j === 0 && k > 2 ? 5 : j === 2 ? 5 : 0) * (Math.PI / 180)) + 0.03 || v < -0.45) bad[`${key} finger ${k} joint ${j}`] = `${deg(v)}`; }); });
        // The elbow swings, it never flips: more than 18 cm in a sixtieth of a second would be a flip.
        at.copy(arm.limbs.elbow).sub(arm.root).applyQuaternion(back.copy(trunk.chest).invert());
        if (i > 21 && at.distanceTo(before[n]) > 0.18) bad[`${key} elbow`] = `jumped ${(at.distanceTo(before[n]) * 100).toFixed(0)} cm`;
        before[n].copy(at);
      });
    }
  }
  expect(bad).toEqual({});
}, 60000);

it('a hand that holds nothing is carried like a person does it, never hanging like a paw, whatever is pressed', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const w = { flex: 0, thumb: 0, turn: 0 }, deg = (r: number) => Math.round((r * 180) / Math.PI), bad: Record<string, string> = {};
  let seen = 0;
  for (const name of ['leap', 'hurdles', 'girder', 'planks', 'office', 'drop', 'dive', 'wreck']) for (const habit of ['', 'dive', 'flip'] as const) {
    const course = new Course(3, { speed: 11, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
    bot.habit = habit; r.fixedCruise = r.vs = 11;
    const arms = (body as unknown as { arms: { side: number; root: Vector3; limbs: Limbs; now: Quaternion; grip: number; ease: number }[] }).arms;
    for (let i = 0; i < 12 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const e of r.events.splice(0)) head.event(e);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      if (i > 20) for (const arm of arms) if (arm.grip === 0 && arm.ease > 0.97) {
        wristOf(w, arm.root, arm.limbs.elbow, arm.limbs.wrist, arm.now, arm.side); seen++;
        if (deg(w.flex) > 14 || deg(w.flex) < -50 || deg(w.turn) > 75 || deg(w.turn) < -40) bad[`${name} ${habit} ${r.mode}${r.diving ? ' diving' : ''}`] = `bent ${deg(w.flex)}, turned ${deg(w.turn)}`;
      }
    }
  }
  expect(seen).toBeGreaterThan(5000);
  expect(bad).toEqual({});
}, 60000);

it('elbows hang below the arms and never stand out to the sides like wings', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const worst: Record<string, number> = {}, up = new Vector3(), e = new Vector3(), w = new Vector3(), back = new Quaternion();
  for (const name of ['leap', 'hurdles', 'girder', 'planks', 'drop', 'dive', 'wreck', 'ledge', 'heli', 'zipline', 'bars', 'rope', 'breach']) for (const habit of ['', 'dive', 'flip'] as const) {
    const course = new Course(3, { speed: 11, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
    bot.habit = habit; r.fixedCruise = r.vs = 11;
    const arms = (body as unknown as { arms: { side: number; root: Vector3; limbs: Limbs; grip: number }[] }).arms;
    for (let i = 0; i < 12 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const ev of r.events.splice(0)) head.event(ev);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      if (i < 30) continue;
      camera.updateMatrixWorld(); back.copy(camera.quaternion).invert();
      for (const arm of arms) {
        // As the eyes see it: how far the elbow stands further out than both the shoulder and the hand.
        up.copy(arm.root).sub(camera.position).applyQuaternion(back); e.copy(arm.limbs.elbow).sub(camera.position).applyQuaternion(back); w.copy(arm.limbs.wrist).sub(camera.position).applyQuaternion(back);
        // Over the shoulder the arm makes a round hoop to roll on, elbow out: that is right there and nowhere else.
        if (w.z > -0.2 || (r.mode === 'roll' && head.turned > 0.02 && head.turned < 0.75)) continue;
        const key = `${r.mode}${r.diving && r.mode === 'air' ? ' diving' : r.mode === 'air' && r.rollIn() < 0.34 ? ' landing' : r.balancing ? ' balancing' : ''}${arm.grip > 0.5 ? ' holding' : ''}`;
        worst[key] = Math.max(worst[key] ?? -1, Math.round(100 * (arm.side * e.x - Math.max(arm.side * up.x, arm.side * w.x))));
      }
    }
  }
  expect(Object.entries(worst).filter(([, cm]) => cm > 9)).toEqual([]);
}, 60000);

it('whoever hangs has long arms: the weight pulls the elbows nearly straight', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  const bends: Record<string, number[]> = {}, a = new Vector3(), b = new Vector3();
  for (const name of ['heli', 'zipline', 'rope']) {
    const course = new Course(3, { speed: 11, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view: View = { x: 0, y: 0, s: 0, angle: 0 };
    r.fixedCruise = r.vs = 11;
    const arms = (body as unknown as { arms: { root: Vector3; limbs: Limbs; grip: number }[] }).arms;
    for (let i = 0; i < 14 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const ev of r.events.splice(0)) head.event(ev);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      // The first moment is the catch, where the arms give way like springs.
      if ((r.mode !== 'zip' && r.mode !== 'swing') || r.modeTime < 0.25) continue;
      for (const arm of arms) if (arm.grip === 1) { a.copy(arm.limbs.elbow).sub(arm.root); b.copy(arm.limbs.wrist).sub(arm.limbs.elbow); (bends[name] ??= []).push((a.angleTo(b) * 180) / Math.PI); }
    }
    expect(bends[name]?.length, name).toBeGreaterThan(5);
    expect(Math.max(...bends[name]), name).toBeLessThan(45);
  }
}, 60000);

it('in a roll each hand stays on its own side and out of the face', async () => {
  const maps = { color: new Texture(), detail: new Texture(), layer: -1 };
  const art = { arms: await bones('arms'), legs: await bones('legs'), suit: await bones('suit'), maps: { plaster: maps } } as unknown as Art;
  let apart = 9, where = '', rolls = 0;
  for (const name of ['drop', 'dive']) {
    const course = new Course(5, { speed: 10, only: [name] }), r = new Runner(course), bot = new Bot(course), body = new Body(new Scene(), art), head = new Head(), camera = new PerspectiveCamera(), view = { x: 0, y: 0, s: 0, angle: 0 } as View;
    r.fixedCruise = r.vs = 10;
    const arms = (body as unknown as { arms: { wrist: Vector3 }[] }).arms;
    let was = '';
    for (let i = 0; i < 25 * 60 && r.mode !== 'dead'; i++) {
      for (let k = 0; k < 2; k++) { course.update(r.s, r.time); r.step(bot.play(r)); }
      for (const e of r.events.splice(0)) head.event(e);
      Object.assign(view, { x: r.x, y: r.y, s: r.s, angle: r.angle });
      head.update(camera, r, view, 0, 2 * STEP, 2 * STEP, 0, 0);
      body.update(r, view, head, 0, 2 * STEP);
      if (r.mode === 'roll' && was !== 'roll') rolls++;
      was = r.mode;
      if (r.mode !== 'roll') continue;
      const back = camera.quaternion.clone().invert(), [a, b] = arms.map((arm) => arm.wrist.clone().sub(camera.position).applyQuaternion(back).x), gap = b - a;
      if (gap < apart) { apart = gap; where = `${name} ${head.turned.toFixed(2)}`; }
    }
  }
  expect(rolls).toBeGreaterThan(2);
  expect(apart, where).toBeGreaterThan(0.24);
}, 30000);
