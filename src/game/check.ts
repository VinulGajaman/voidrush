import { Clock } from './clock';
import { power } from './power';
import { Quaternion, Vector3, type WebGPURenderer } from 'three/webgpu';
import { wristAt } from './grasp';
import { RealArm, type Grip } from './limbs';
import type { Game } from '../main';
import { Bot } from '../sim/bot';
import type { Controls } from './input';
import type { Picture } from './picture';
import type { Ui } from './ui';

const picture = () => new Promise<number>((done) => requestAnimationFrame(done));

/** Automated checks, only reachable from the packaged window with GAME_CHECK set. */
export async function check(game: Game, renderer: WebGPURenderer, look: Picture, controls: Controls, ui: Ui, query: URLSearchParams) {
  ui.clear();
  // &only=<area>,<area>: just these areas, over and over.
  game.only = query.get('only')?.split(','); game.dirt = query.get('dirt')?.split(',') as typeof game.dirt;
  if (query.has('hear')) return hear(game, controls, Number(query.get('hear')), query);
  if (query.has('gone')) look.gone.value = Number(query.get('gone'));
  if (query.has('inside')) game.seat.shots = false; if (query.has('chase')) game.seat.outside = true;
  if (query.has('studio')) return studio(game, look, query);
  if (query.has('reel')) return (await import('./reel')).reel(game, renderer, look, controls, query, STATES);
  if (query.has('film')) return film(game, look, controls, query);
  if (query.has('cost')) return costs(game, renderer, look, controls, query);
  return query.has('bench') ? bench(game, renderer, look, controls, Number(query.get('bench')), query) : shots(game, look, controls, ui, query);
}

/** Plays in real time without the loudspeakers and hands back what would have been heard. */
async function hear(game: Game, controls: Controls, seconds: number, query: URLSearchParams) {
  game.sound.start(true);
  await new Promise((go) => setTimeout(go, 1200));
  const parts: Blob[] = [], tape = new MediaRecorder(game.sound.recorder!.stream, { audioBitsPerSecond: 192000 }), done = new Promise((go) => { tape.onstop = go; }), heard: string[] = [];
  tape.ondataavailable = (e) => parts.push(e.data);
  game.begin(Number(query.get('seed') ?? 4), true);
  if (query.has('open')) game.open(); if (query.has('mute')) game.guard.onSound = () => {};
  let from = 0;
  game.onEvent = (e) => heard.push(`${((performance.now() - from) / 1000).toFixed(2)} ${e.type}`);
  tape.start(); from = performance.now();
  for (let last = from; last - from < seconds * 1000;) { const now = await picture(); game.frame((now - last) / 1000 || 0, controls); last = Math.max(now, last + 0.01); if (game.runner.mode === 'dead') game.begin(5, true); }
  tape.stop(); await done;
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { heard, sound: btoa(text) };
}

/** Plays by itself for some seconds and measures every picture. */
/** &passes: how long the graphics card works on every single step of a picture. */
function stepTimes(device: GPUDevice) {
  const MOST = 128, set = device.createQuerySet({ type: 'timestamp', count: MOST * 2 }), raw = device.createBuffer({ size: MOST * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }), out = new Map<string, number[]>();
  const views = new WeakMap<object, string>(), look = GPUTexture.prototype.createView; GPUTexture.prototype.createView = function (this: GPUTexture, ...a) { const v = look.apply(this, a); views.set(v, `${this.width}x${this.height} ${this.format} ${this.label}${a[0]?.baseArrayLayer ? ` #${a[0].baseArrayLayer}` : ''}`); return v; };
  let names: string[] = []; const make = device.createCommandEncoder.bind(device), free: GPUBuffer[] = [];
  device.createCommandEncoder = (d?: GPUCommandEncoderDescriptor) => { const e = make(d), begin = e.beginRenderPass.bind(e); e.beginRenderPass = (r: GPURenderPassDescriptor) => {
    if (names.length >= MOST) return begin(r); const i = names.length, v = [...r.colorAttachments][0]?.view as unknown as { label?: string } | undefined; const what = `${views.get((v ?? r.depthStencilAttachment?.view) as object) ?? '?'}${r.depthStencilAttachment ? ' depth' : ''}`; names.push(`${what} #${names.filter((n) => n.startsWith(what)).length}`);
    return begin({ ...r, timestampWrites: { querySet: set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } }); }; return e; };
  const each: number[] = [];
  return { out, each, frame() {
    const was = names; names = []; if (!was.length) return; const to = free.pop() ?? device.createBuffer({ size: MOST * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), e = make();
    e.resolveQuerySet(set, 0, was.length * 2, raw, 0); e.copyBufferToBuffer(raw, 0, to, 0, was.length * 16); device.queue.submit([e.finish()]);
    void to.mapAsync(GPUMapMode.READ).then(() => { const t = new BigUint64Array(to.getMappedRange()), sum = new Map<string, number>(); was.forEach((n, i) => sum.set(n, (sum.get(n) ?? 0) + Number(t[i * 2 + 1] - t[i * 2]) / 1e6)); each.push([...sum.values()].reduce((a, b) => a + b, 0)); for (const [n, v] of sum) { let l = out.get(n); if (!l) out.set(n, (l = [])); l.push(v); } to.unmap(); free.push(to); }).catch(() => {});
  } };
}

/** &cost=<seconds>: plays so long, then stands still and takes one thing after the other away, to see what the graphics card needs for it. */
async function costs(game: Game, renderer: WebGPURenderer, look: Picture, controls: Controls, query: URLSearchParams) {
  renderer.setPixelRatio(1); renderer.setSize(Math.round(power.lines * 16 / 9), power.lines, false); if (query.has('inner')) look.setScale(Number(query.get('inner'))); game.camera.aspect = 16 / 9;
  const steps = stepTimes((renderer.backend as unknown as { device: GPUDevice }).device), draw = async (dt: number) => { await picture(); game.frame(dt, controls); look.lens.update(16 / 9); game.reflect(dt); look.render(1 / 60); steps.frame(); };
  game.begin(Number(query.get('seed') ?? 4), true); for (let t = 0; t < Number(query.get('cost')); t += 1 / 60) { game.frame(1 / 60, controls); if (Math.round(t * 60) % 12 === 0) { look.lens.update(16 / 9); look.render(1 / 60); await picture(); } }
  const things = new Map<string, { objects: { visible: boolean; layers: { mask: number } }[]; tris: number }>();
  game.scene.traverseVisible((o) => { const m = o as unknown as { isMesh?: boolean; isPoints?: boolean; isSprite?: boolean; count?: number; geometry?: { index: { count: number } | null; attributes: Record<string, { count: number }>; drawRange: { count: number } }; material?: { name: string; type: string } }; if (!m.geometry || !m.material) return;
    let name = o.name, up = o.parent; while (!name && up) { name = up.name; up = up.parent; } const key = `${name || '?'}/${m.material.name || m.material.type}${o.name ? '' : o.id}`, n = Math.min(m.geometry.drawRange.count, m.geometry.index?.count ?? m.geometry.attributes.position?.count ?? 0) / 3 * (m.count ?? 1);
    let e = things.get(key); if (!e) things.set(key, (e = { objects: [], tris: 0 })); e.objects.push(o); e.tris += n; });
  // &thin=<share>: only so many of the triangles of each thing, to see what fewer would bring.
  if (query.has('thin')) game.scene.traverse((o) => { const g = (o as unknown as { geometry?: { index: { count: number } | null; setDrawRange(a: number, b: number): void } }).geometry; if (g?.index && g.index.count > 60) g.setDrawRange(0, Math.floor(g.index.count * Number(query.get('thin')) / 3) * 3); });
  // &groups=<a,b>|<c>: these together; * is everything.
  if (query.has('groups')) { const each = [...things]; things.clear(); for (const g of query.get('groups')!.split('|')) { const e = { objects: [] as { visible: boolean; layers: { mask: number } }[], tris: 0 }; for (const [name, t] of each) if (g === '*' || g.split(',').some((w) => name.includes(w))) { e.objects.push(...t.objects); e.tris += t.tris; } things.set(g, e); } }
  let unit = 0; const N = Number(query.get('each') ?? 6), measure = async () => { for (let i = 0; i < 2; i++) await draw(0); await new Promise((go) => setTimeout(go, 60)); steps.out.clear(); for (let i = 0; i < N; i++) await draw(0); await new Promise((go) => setTimeout(go, 90)); const sum = (part: string) => [...steps.out].filter(([n]) => n.includes(part)).reduce((a, [, l]) => a + l.reduce((x, y) => x + y, 0) / N, 0); const same = sum('TAAU') + sum('Sharpen') + sum('Bloom'); unit ||= same; const k = unit / (same || unit); return [sum(''), sum('output depth #0'), sum('output depth #1'), sum('? depth')].map((v) => v * k); };
  await measure(); unit = 0; const all = await measure(); let base = all; const list: [string, number, number[]][] = [], late = performance.now() + Number(query.get('for') ?? 26) * 1000, least = Number(query.get('least') ?? 0);
  for (const [name, t] of [...things].sort((a, b) => b[1].tris - a[1].tris)) { if (performance.now() > late) { list.push([`… ${things.size - list.length} more`, 0, []]); break; } if (t.tris < least || (query.has('of') && !query.get('of')!.split(',').some((w) => name.includes(w)))) continue; const was = t.objects.map((o) => o.layers.mask); for (const o of t.objects) o.layers.mask = 0; const now = await measure(); t.objects.forEach((o, i) => { o.layers.mask = was[i]; }); const next = await measure(); list.push([name, Math.round(t.tris), now.map((v, i) => +((base[i] + next[i]) / 2 - v).toFixed(2))]); base = next; }
  return { at: game.runner.s, all: all.map((v) => +v.toFixed(2)), again: (await measure()).map((v) => +v.toFixed(2)), list: list.sort((a, b) => (b[2][0] ?? 0) - (a[2][0] ?? 0)) };
}

async function bench(game: Game, renderer: WebGPURenderer, look: Picture, controls: Controls, seconds: number, query: URLSearchParams) {
  // Exactly the size of the level, 1080p for the best, whatever the window got.
  renderer.setPixelRatio(1); renderer.setSize(Math.round(power.lines * 16 / 9), power.lines, false); if (query.has('inner')) look.setScale(Number(query.get('inner')));
  game.camera.aspect = 16 / 9;
  const timer = new Clock(renderer), steps = query.has('passes') ? stepTimes((renderer.backend as unknown as { device: GPUDevice }).device) : null;
  game.begin(Number(query.get('seed') ?? 4), true);
  // &when=<state>: goes there first, unmeasured. &steady: every picture is 1/60 s of play, so that two measurements see exactly the same.
  if (query.has('when')) { const w = query.get('when')!, there = Object.hasOwn(STATES, w) ? STATES[w] : (r: Game['runner']) => r.mode === w; for (let i = 0; i < 9000 && !there(game.runner) && game.runner.mode !== 'dead'; i++) { game.frame(1 / 60, controls); if (i % 25 === 0) { look.lens.update(16 / 9); game.reflect(1 / 60); look.render(1 / 60); await picture(); } } }
  (window as unknown as { __riding: boolean }).__riding = true;
  const steady = query.has('steady'), places: number[] = [], works: number[] = [], t1s: number[] = [];
  const gaps: number[] = [], cpu: number[] = [], gpu: number[] = [];
  let last = await picture(), most = 0, tris = 0;
  const from = last;
  let died: string | null = null;
  // Everything has to be prepared while loading: a program made during a run makes the picture stop.
  const caches = (renderer as unknown as { _pipelines: { caches: Map<string, unknown> } })._pipelines.caches, programs = () => caches.size, built: string[] = [];
  let ready = programs();
  const hitches: string[] = [], slow: string[] = [];
  while (steady ? gaps.length < seconds * 60 && last - from < 20000 : last - from < seconds * 1000) {
    const now = await picture();
    const t0 = performance.now();
    const list = game.world.counts;
    if (query.has('crash') && game.runner.s > Number(query.get('crash')) && game.bot) game.bot.play = () => ({ steer: Number(query.get('steer') ?? 0), jump: false, down: false, up: false });
    const dt = steady ? 1 / 60 : (now - last) / 1000; chase(game, controls, query); game.frame(dt, controls);
    const t1 = performance.now();
    outside(game, query); look.lens.update(16 / 9);
    if (!steps) timer.begin();
    game.reflect(dt);
    const t2 = performance.now();
    look.render(dt, game.head.rush, game.jumped, game.slow, game.seat.filmed);
    const t3 = performance.now(), made = programs();
    if (made !== ready) { built.push(`${game.runner.s.toFixed(0)} m: ${ready} → ${made} programs: ${[...caches.values()].slice(ready).map((p: any) => `${p.fragmentProgram?.name || '-'}/${p.vertexProgram?.name || '-'} ${(p.fragmentProgram?.code ?? '').length}`).join(', ')}`); ready = made; }
    if (t3 - t0 > 10 && slow.length < 60) slow.push(`${game.runner.s.toFixed(0)} m: move ${(t1 - t0).toFixed(1)}, mirror ${(t2 - t1).toFixed(1)}, draw ${(t3 - t2).toFixed(1)}${list === game.world.counts ? '' : ', new blocks'}`);
    steps?.frame(); if (!steps) void timer.end().then((ms) => { if (ms) gpu.push(ms); });
    cpu.push(performance.now() - t0); places.push(game.runner.s); works.push(t3 - t2); t1s.push(t1 - t0);
    gaps.push(now - last);
    if (now - last > 25) hitches.push(`${((now - from) / 1000).toFixed(2)} s: ${(now - last).toFixed(0)} ms, own work before it ${(cpu.at(-2) ?? 0).toFixed(1)} ms, at ${game.runner.s.toFixed(0)} m`);
    last = now;
    most = Math.max(most, renderer.info.render.drawCalls);
    tris = Math.max(tris, renderer.info.render.triangles);
    if (game.runner.mode === 'dead') { died = `${game.runner.cause} at ${game.runner.s.toFixed(0)}`; break; }
  }
  const sum = (list: number[]) => {
    const s = list.slice(10).sort((a, b) => a - b), at = (k: number) => +(s[Math.floor(s.length * k)] ?? NaN).toFixed(2);
    return { average: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2), half: at(0.5), p99: at(0.99), worst: at(0.9999), count: s.length };
  };
  return { along: steps && steps.each.map((ms, i) => [places[i], ms, cpu[i], t1s[i], works[i]].map((x) => +x.toFixed(2))), size: [renderer.domElement.width, renderer.domElement.height], gaps: sum(gaps), cpu: sum(cpu), gpu: sum(gpu), drawCalls: most, triangles: tris, hitches, built, slow, died, table: (game.world as unknown as { forest?: { growth?: { table: string } } }).forest?.growth?.table, steps: steps && [...steps.out].map(([n, l]) => [n, +(l.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2), l.length]).sort((a, b) => (b[1] as number) - (a[1] as number)), metres: Math.round(game.runner.s) };
}

/** &outside=<x>,<y>,<z>: looks at the runner from beside, to judge the whole body. */
function outside(game: Game, query: URLSearchParams) {
  // &hand=<-1 or 1>,<x>,<y>,<z>: looks at one hand from very near.
  if (query.has('hand')) {
    const [side, x, y, z] = query.get('hand')!.split(',').map(Number), { camera } = game, arm = (game.body as unknown as { arms: { side: number; wrist: { x: number; y: number; z: number } }[] }).arms.find((a) => a.side === side)!;
    camera.position.set(arm.wrist.x + x, arm.wrist.y + y, arm.wrist.z + z);
    camera.lookAt(arm.wrist.x, arm.wrist.y + (Math.abs(y) > 0.3 ? 0 : 0.05), arm.wrist.z);
    camera.fov = 34; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    return;
  }
  if (!query.has('outside')) return;
  const [x, y, z] = query.get('outside')!.split(',').map(Number), { camera, head, view } = game;
  camera.position.set(head.eye.x + x, view.y + y, head.eye.z + z);
  camera.lookAt(head.eye.x, view.y + 0.8, head.eye.z);
  camera.fov = 40; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}

/** &gaze=<degrees up>,<degrees left>: holds the mouse there the whole time, to see the own body from every side. */
function stare(game: Game, query: URLSearchParams) {
  if (!query.has('gaze')) return;
  const [up, left] = query.get('gaze')!.split(',').map(Number);
  Object.assign(game.head as unknown as { pitch: number; yaw: number; idle: number }, { pitch: (up * Math.PI) / 180, yaw: ((left || 0) * Math.PI) / 180, idle: 0 });
}

/** &back: holds the look back. &watch=<right>,<up>,<behind>: an eye beside the guard, looking at him. */
function chase(game: Game, controls: Controls, query: URLSearchParams) { if (query.has('back') && !controls.back && game.runner.s > Number(query.get('film')?.split(',')[0] ?? 0) - 9) (controls as unknown as { held: Set<string> }).held.add('KeyB'); if (query.has('watch')) game.head.over = Math.max(game.head.over, 0.05); }
function watch(game: Game, query: URLSearchParams) {
  if (!query.has('watch')) return;
  const [x, y, z] = query.get('watch')!.split(',').map(Number), { camera, guard } = game, at = game.world.originS - guard.s;
  camera.position.set(guard.x + x, guard.y + y, at + z); camera.lookAt(guard.x, guard.y + 0.95, at); camera.fov = Number(query.get('zoom') ?? 34); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}

/** &habit=dive|flip: the runner also does what the course does not ask for. */
function habit(game: Game, query: URLSearchParams) { if (query.has('habit') && game.bot) game.bot.habit = query.get('habit') as Bot['habit']; }

/** &when=<state>: the film waits past its metres until this begins. */
const STATES: Record<string, (r: Game['runner']) => boolean> = { nitro: (r) => !!r.drive && r.drive.burn > 0.1, pops: (r) => !!r.drive && r.drive.burn < 0.6 && r.drive.burn > 0.45 && r.drive.nitro < 0.5,
  flare: (r) => r.flight?.phase === 'flare', cave: (r) => !!r.flight && r.flight.route.solids.some((b) => b.kind === 'roof' && r.flight!.s > b.s0 - 22 && r.flight!.s < b.s1), logs: (r) => r.mode === 'fly' && r.flight!.route.part(r.flight!.s) === 'logs', trunks: (r) => r.mode === 'fly' && r.flight!.route.part(r.flight!.s) === 'trunks',
  wreck: (r) => (r.drive?.wreck ?? -1) >= 0,
  sits: (r) => r.mode === 'car' && r.drive!.clock > 1.25, enter: (r) => r.mode === 'car' && r.drive!.clock > 0, drive: (r) => r.mode === 'car' && r.drive!.phase === 'drive', leave: (r) => r.mode === 'car' && r.drive!.phase === 'leave',
  mount: (r) => r.mode === 'bike' && r.moto!.clock > 0, rides: (r) => r.mode === 'bike' && r.moto!.phase === 'ride', dismount: (r) => r.mode === 'bike' && r.moto!.phase === 'stop' && r.moto!.v < 6, leap: (r) => r.mode === 'bike' && !r.moto!.down && r.moto!.left > 0.9, backflip: (r) => r.moto?.trick === 'flip', whip: (r) => r.moto?.trick === 'whip', free: (r) => r.moto?.trick === 'free', giant: (r) => r.mode === 'bike' && r.moto!.track.giants.some((g) => r.moto!.s > g.s - 66 && r.moto!.s < g.s), rocks: (r) => r.mode === 'bike' && r.moto!.track.things.some((t) => !!t.rolls && r.moto!.s > t.s - 80 && r.moto!.s < t.s), gorge: (r) => r.mode === 'bike' && r.moto!.track.need(r.moto!.s + 20) > 0, mud: (r) => r.mode === 'bike' && r.moto!.track.mud(r.moto!.s) > 0.6, creek: (r) => r.mode === 'bike' && r.moto!.track.water(r.moto!.s + 12) > 0.05, stone: (r) => r.mode === 'bike' && r.moto!.track.things.some((t) => t.s > r.moto!.s && t.s < r.moto!.s + 14), spill: (r) => r.cause === 'spill',
  slide: (r) => r.mode === 'slide', wall: (r) => r.mode === 'wall', air: (r) => r.mode === 'air', swing: (r) => r.mode === 'swing', zip: (r) => r.mode === 'zip',
  dive: (r) => r.mode === 'air' && r.diving, roll: (r) => r.mode === 'roll', balance: (r) => r.balancing, glass: (r) => r.glassIn() < 0.4, broken: (r) => r.glassIn() < 0.02, flip: (r) => r.flip >= 0, fall: (r) => r.mode === 'air' && r.rollIn() < 0.5,
};

/** studio=<grip>,<grip>…: one arm alone in front of the sky, every grip from the back, the thumb's side, the palm and the finger tips. */
async function studio(game: Game, look: Picture, query: URLSearchParams) {
  const grips = query.get('studio')!.split(',') as Grip[], arm = new RealArm(game.scene, game.art, 1), own = new Set<unknown>((arm as unknown as { limb: { meshes: unknown[] } }).limb.meshes), { camera, scene } = game;
  for (const o of scene.children) if (!own.has(o) && !(o as { isLight?: boolean }).isLight && !(o as { isCamera?: boolean }).isCamera) o.visible = false;
  const at = camera.position.clone().add(new Vector3(0, 40, 0)), wrist = at.clone(), elbow = at.clone().add(new Vector3(0, 0, arm.fore)), shoulder = elbow.clone().add(new Vector3(0, arm.upper * 0.8, arm.upper * 0.6)), turn = new Quaternion(), pole = new Vector3(0, -1, 0);
  const rod = Number(query.get('rod') ?? 0.02), views: Record<string, [number, number, number]> = { back: [0.05, 0.42, 0.1], thumb: [-0.45, 0.04, -0.02], palm: [-0.06, -0.42, 0.05], tips: [-0.12, 0.05, -0.55] }, names = query.get('views')?.split(',') ?? Object.keys(views);
  for (const grip of grips) {
    turn.setFromAxisAngle(new Vector3(0, 1, 0), grip === 'bar' ? 0.24 : 0);
    const round = grip === 'bar' ? { kind: 'rod' as const, at: wrist.clone().sub(wristAt(new Vector3(), new Vector3(), rod, turn)), along: new Vector3(1, 0, 0), r: rod } : null;
    for (let i = 0; i < 90; i++) arm.place(shoulder, elbow, wrist, turn, pole, grip, 0.3, 1 / 60, round);
    for (const name of names) {
      const v = views[name]; camera.position.set(at.x + v[0], at.y + v[1], at.z + v[2] - 0.06); camera.up.set(0, name === 'back' || name === 'palm' ? 0 : 1, name === 'back' || name === 'palm' ? -1 : 0); camera.lookAt(at.x, at.y, at.z - 0.06); camera.fov = 34; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      for (let i = 0; i < 3; i++) { look.render(1 / 60, 0, true); await picture(); }
      await window.shell!.shot(`${grip}_${name}`);
    }
  }
  camera.up.set(0, 1, 0); return { grips };
}

/** film=<metres>,<pictures>,<game seconds between them>: a row of pictures of one moment, to judge movement and find flicker. */
async function film(game: Game, look: Picture, controls: Controls, query: URLSearchParams) {
  const [from, count, gap] = query.get('film')!.split(',').map(Number);
  game.begin(Number(query.get('seed') ?? 4), true); habit(game, query); if (query.has('open')) game.open(); if (query.has('follow')) game.follow();
  // &caught: from here on the guard is as close as he can be.
  if (query.has('caught')) game.catching = true;
  const state = query.get('when'), when = state ? (Object.hasOwn(STATES, state) ? STATES[state] : (r: Game['runner']) => r.mode === state) : undefined; let waits = !!when;
  let next = -1, n = 0, film_t = 0;
  const notes: string[] = [];
  // &wheel=<radians>: the steering wheel goes slowly from side to side, as far as this, whatever the car does.
  const sway = Number(query.get('wheel') ?? 0); let swings: unknown = null;
  while (n < count && (game.runner.mode !== 'dead' || game.runner.cause === 'caught' || query.has('crash')) && game.runner.time < 120) {
    if (query.has('caught') && game.runner.s > from - 25) game.guard.press(1); document.getElementById('dark')!.style.opacity = String(game.dark);
    // &crash=<metres>: from there on nobody presses anything, and the pictures begin when something is hit.
    if (query.has('crash') && game.runner.s > Number(query.get('crash')) && game.bot) game.bot.play = () => ({ steer: Number(query.get('steer') ?? 0), jump: false, down: false, up: false });
    const ride = game.runner.drive; if (sway && ride && ride.phase === 'drive' && swings !== ride) { swings = ride; const t0 = ride.clock; Object.defineProperty(ride, 'wheel', { get: () => sway * Math.sin((ride.clock - t0) * 1.9), set: () => {} }); }
    stare(game, query); chase(game, controls, query);
    game.frame(1 / 60, controls); watch(game, query);
    // film=NaN,…: waits for pigeons.
    if (from !== from) { const b = game.world.areas.birds; if (!b || game.runner.s < b - 17) { if (next < 0) continue; } else if (next < 0) next = film_t; } else if (game.runner.s < from - 3) continue;
    outside(game, query); look.lens.update(16 / 9);
    game.reflect(1 / 60);
    look.render(1 / 60, game.head.rush, game.jumped, game.slow, game.seat.filmed);
    await picture();
    film_t += 1 / 60;
    if (game.runner.s < from) continue;
    if (query.has('caught') && game.runner.cause !== 'caught') continue;
    if (query.has('crash') && !waits && game.runner.mode !== 'dead' && !(game.runner.drive && game.runner.drive.wreck >= 0)) continue;
    if (waits) { if (!when!(game.runner)) continue; waits = false; }
    if (next < 0) next = film_t;
    if (film_t < next) continue;
    next += gap;
    await picture();
    await window.shell!.shot(`f${String(n++).padStart(2, '0')}`);
    notes.push(`${game.world.air.follows(game.camera) ? '' : 'SHADOWS FOLLOW ANOTHER CAMERA '}${game.runner.s.toFixed(1)} m: ${game.world.counts}`);
  }
  return { notes, n, mode: game.runner.mode, s: game.runner.s };
}

/** Plays by itself without waiting for the clock and saves a picture of every kind of move. */
async function shots(game: Game, look: Picture, controls: Controls, ui: Ui, query: URLSearchParams) {
  const wanted = query.get('shots')!.split(',').filter(Boolean);
  const taken: string[] = [], want = new Map<string, number>();
  // Name of the picture, and how long after the event to take it, in game seconds.
  const plan: Record<string, [string, number][]> = {
    step: [['run', 0.05]], slide: [['slide', 0.35]], vault: [['vault', 0.05]], wall: [['wall', 0.45]], climb: [['climb', 0.12]],
    grab: [['hang', 0.12]], mantle: [['mantle', 0.25]], swing: [['swing', 0.12], ['swing2', 0.42]], circle: [['circle', 0.05]], 'flip:front': [['front', 0.2], ['front2', 0.45]], 'flip:back': [['back', 0.2]], 'flip:left': [['left', 0.2]], 'flip:right': [['right', 0.32]],
    'jump:run': [['jump', 0.25]], 'jump:leap': [['leap', 0.3], ['leap2', 0.8]], 'jump:dive': [['dive', 0.15]], 'jump:wall': [['kick', 0.2]], 'land:roll': [['roll', 0.22]], zip: [['zip', 0.7], ['zip2', 1.6]], heli: [['heli', 0.3], ['heli2', 1.2], ['heli3', 2.6]], wreck: [['wreck', 0]], slab: [['slab', 0.3], ['slab2', 1]], rope: [['rope', 0.3], ['rope2', 0.75]], glass: [['glass', 0.05], ['glass2', 0.3], ['desk', 1.1]],
  };
  game.onEvent = (e) => {
    const key = e.type === 'jump' || e.type === 'flip' ? `${e.type}:${e.kind}` : e.type === 'land' && e.roll ? 'land:roll' : e.type;
    for (const [name, after] of plan[key] ?? []) {
      if ((wanted.length === 0 || wanted.includes(name)) && !taken.includes(name) && !want.has(name) && game.runner.s > 45) want.set(name, game.runner.time + after);
    }
  };
  const all = wanted.length ? wanted.length : 28;
  for (let seed = 4; seed < 9 && taken.length < all; seed++) {
    game.begin(seed, true);
    if (query.has('tricks')) game.bot = new Bot(game.course, 0, true);
    ui.newRun();
    want.clear();
    while (game.runner.time < 90 && game.runner.mode !== 'dead' && taken.length < all) {
      stare(game, query);
      game.frame(1 / 60, controls);
      // The pictures just before count too, because each one is built on the last.
      for (const at of want.values()) if (at - game.runner.time < 0.22) { outside(game, query); look.lens.update(16 / 9); game.reflect(1 / 60); look.render(1 / 60, game.head.rush, game.jumped, game.slow, game.seat.filmed); await picture(); break; }
      ui.update(Math.floor(game.runner.s), game.score, game.course.placed.find((p) => game.runner.s < p.s1), 0, 1 / 60);
      for (const [name, at] of want) {
        if (game.runner.time < at) continue;
        want.delete(name);
        taken.push(name);
        await picture(); await picture();
        await window.shell!.shot(name);
      }
    }
  }
  return { taken };
}
