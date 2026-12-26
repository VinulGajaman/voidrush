import { COLUMN, LOW } from './column';
import { Vector4, AdditiveBlending, Color, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, type Object3D, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Vector2, Vector3, type BufferGeometry, type Material, type Scene } from 'three/webgpu';
import { meshesOf, type Art } from '../game/assets';
import { clearGlass, dust, Glass } from '../game/glass';
import { layer } from '../game/layers';
import { inRear } from './rear';
import { Surface, T3, noise, shared, stillVelocity, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import type { Course } from '../sim/course';
import type { Runner } from '../sim/runner';
import type { Ride, SimEvent } from '../sim/types';
import { SIT, type Car } from './car';
import { showCrush, WHOLE } from './bend';
import { Debris, Marks } from './debris';
import { Deck, deckCrumbs, deckMaterials, type DeckLook } from './deck';
import { SHAPES, STARTS, SUPER, type Drive, type Other } from './drive';
import { Effects, gale } from './fx';
import { beam, clearGlows, covered, glow, lampCount, roadLight, setLamp } from './light';
import { addCar, clearCars, here as frame, start } from './mirror';
import { Rain } from './rain';
import { WIPER, car as look, carMaterial, mirrors, outside, trafficMaterial, windowMaterial, windshieldMaterial, dropsMaterial, type Looks } from './paint';
import { PARK, ROOF, type Kind, type Road } from './road';
const { float, mix, normalWorld, positionGeometry, positionWorld, saturate, smoothstep, step, uv, varying, vec2, vec3 } = T3;

const { min, max, exp, sin, abs, PI } = Math;
const X = new Vector3(1, 0, 0);
const TINTS = ['#8f969d', '#d8dad9', '#20242a', '#5c1410', '#16263f', '#b9b4a8', '#3b4043', '#6b5a2e'].map((c) => new Color(c));
interface Shown { mesh: Mesh; looks: Looks; kind: Kind }

/** Everything that is seen of a drive: the road over the city, the car with its inside, the others, and what flies about. */
export class Show {
  /** Stands so that its own coordinates are those of the drive. */
  readonly stage = new Group();
  readonly body = new Group();
  readonly fx: Effects;
  ride: Ride | null = null;
  private deck: Deck | null = null; private looks: DeckLook; private ending: Deck[] = [];
  private wheels: { spin: Group; turn: Group }[] = []; private homes: Vector3[] = []; private doorL = new Group(); private doorR = new Group(); private steer = new Group(); private wiper = new Group();
  private flames: Mesh[] = []; private pool: Shown[] = []; private taken = new Map<Other, Shown>();
  private barrels: InstancedMesh; private blocks: InstancedMesh; private panes: Mesh[] = []; private shards: Glass;
  private m = new Matrix4(); private p = new Vector3(); private q = new Quaternion(); private k = new Vector3(1, 1, 1); private v = new Vector3();
  private clock = 0; private wipeFor = 0; private smoke = 0; private swung = 0; private readonly rain = new Rain(); private wet!: Mesh;
  private debris: Debris; private marks: Marks; private burst = new Map<object, number[]>(); private steam = 0; private paint = new Color('#33373f');
  /** The camera stands outside. */
  out = false; /** On which side of the car it stands. */ eyeSide = 1;

  constructor(scene: Scene, art: Art) {
    scene.add(this.stage); this.stage.add(this.body); this.stage.visible = false; this.looks = deckMaterials(art); this.fx = new Effects(this.stage); this.shards = new Glass(scene); this.debris = new Debris(this.stage); this.marks = new Marks(this.stage);
    const parts = new Map(meshesOf(art.car).map((m) => [m.name, m] as const)), lacquer = carMaterial(false), inside = carMaterial(true), window = windowMaterial(), shield = windshieldMaterial(art.env);
    const use = (name: string, material: Material, to: Group, shadow = true) => { const from = parts.get(name)!, m = new Mesh(from.geometry as BufferGeometry, material); m.name = name; m.userData.bend = /^(hub|wheel|steer|wiper)/.test(name) ? new Vector4(0, 0, 0, WHOLE) : new Vector4(...(/^(door|glass[LR])/.test(name) ? to.position.toArray() : [0, 0, 0]) as [number, number, number], 0); layer(m, 'body'); m.castShadow = shadow; m.receiveShadow = true; to.add(m); return m; };
    const pivot = (name: string, g: Group) => { g.position.copy(parts.get(name)!.position); this.body.add(g); return g; };
    use('body', lacquer, this.body); use('cabin', inside, this.body, false);
    pivot('doorL', this.doorL); pivot('doorR', this.doorR); use('doorL', lacquer, this.doorL); use('doorR', lacquer, this.doorR);
    pivot('steer', this.steer).position.add(LOW); use('steer', inside, this.steer, false); pivot('wiper', this.wiper);
    // The wiper turns at its foot.
    const blade = use('wiper', inside, this.wiper, false); this.wiper.position.copy(WIPER.at); blade.position.copy(WIPER.at).negate();
    for (const [name, to] of [['glassL', this.doorL], ['glassR', this.doorR], ['glass', this.body]] as const) { const g = use(name, name === 'glass' ? shield : window, to, false); g.renderOrder = 23; g.receiveShadow = false; }
    this.wet = use('glass', dropsMaterial(this.rain.map), this.body, false); this.wet.renderOrder = 21; this.wet.receiveShadow = false;
    ['FL', 'FR', 'RL', 'RR'].forEach((n, i) => {
      const turn = pivot(`hub${n}`, new Group()), spin = new Group(); turn.add(spin); use(`hub${n}`, lacquer, turn, false);
      const w = use(i < 2 ? 'wheelFL' : 'wheelRL', lacquer, spin); if (i % 2) w.rotation.y = PI;
      this.wheels.push({ spin, turn }); this.homes.push(turn.position.clone());
    });
    // Fire of the nitro at both ends of the exhaust: a hot core with its shock rings inside a softer blue cloak.
    const line = (r: number[]) => new LatheGeometry(r.map((v, i) => new Vector2(v, i / (r.length - 1))), 18).rotateX(PI / 2), core = line([0.034, 0.04, 0.041, 0.04, 0.037, 0.034, 0.03, 0.025, 0.02, 0.015, 0.01, 0.005, 0.001]), cloak = line([0.04, 0.058, 0.07, 0.078, 0.083, 0.085, 0.084, 0.08, 0.073, 0.062, 0.046, 0.026, 0.002]), hot = flameMaterial(true), cool = flameMaterial(false);
    for (const x of [-0.1, 0.1]) for (const [g, m, l] of [[core, hot, 0.62], [cloak, cool, 1]] as const) { const f = new Mesh(g, m); f.position.set(x, 0.475, 2.2); f.userData.long = l; f.renderOrder = 22; f.frustumCulled = false; f.visible = false; this.body.add(f); this.flames.push(f); }
    const cars = new Map(meshesOf(art.traffic).map((m) => [m.name, m] as const)), paint = trafficMaterial(art.trafficMap, Object.fromEntries(Object.keys(SHAPES).map((k) => [k, [0, 0, 0]])));
    for (const [kind, n] of [['sedan', 5], ['suv', 4], ['compact', 4], ['truck', 4], ['security', 2]] as const) for (let i = 0; i < n; i++) {
      const mesh = new Mesh(cars.get(kind)!.geometry as BufferGeometry, paint), looks: Looks = { tint: TINTS[this.pool.length % TINTS.length], angle: 0, brake: 0, turn: 0, rush: 0, lamp: 0, mid: new Vector3(), lean: new Vector2() };
      if (kind === 'security') looks.tint = new Color('#0b0d10'); if (kind === 'truck') looks.tint = [new Color('#c9c8c2'), new Color('#7d2a18'), new Color('#2f4a5c'), new Color('#b8b29f')][i];
      mesh.name = kind; mesh.userData.looks = looks; mesh.userData.bend = new Vector4(0, 0, 0, 1 + this.pool.length); mesh.castShadow = mesh.receiveShadow = true; layer(mesh, 'small'); inRear(mesh); mesh.visible = false; this.stage.add(mesh); this.pool.push({ mesh, looks, kind });
    }
    const many = (g: BufferGeometry, m: Material, n: number) => { const i = new InstancedMesh(g, m, n); i.castShadow = i.receiveShadow = true; i.frustumCulled = false; i.count = 0; layer(i, 'small'); inRear(i); this.stage.add(i); return i; };
    const V2 = (l: number[][]) => l.map(([a, b]) => new Vector2(a, b));
    this.barrels = many(new LatheGeometry(V2([[0, -0.475], [0.3, -0.475], [0.3, -0.4], [0.26, -0.38], [0.245, -0.1], [0.255, -0.09], [0.24, 0.16], [0.25, 0.17], [0.225, 0.42], [0.2, 0.475], [0, 0.475]]), 18), barrelMaterial(), 48);
    const wall = new LatheGeometry(V2([[0, -0.475], [0.424, -0.475], [0.424, -0.38], [0.2, -0.1], [0.14, 0.475], [0, 0.475]]), 4).rotateY(PI / 4); this.blocks = many(wall.toNonIndexed(), blockMaterial(), 40); this.blocks.geometry.computeVertexNormals();
    const pane = new Surface({ transparent: true, side: 2, depthWrite: false }); clearGlass(pane, dust().mul(0.6));
    for (let i = 0; i < 2; i++) { const g = new Mesh(new PlaneGeometry(12.4, 4.7), pane); g.renderOrder = 15; g.visible = false; this.stage.add(g); this.panes.push(g); }
  }

  private crumbs: Group | null = null; private unculled: Object3D[] = [];
  showAll() { this.debris.showAll(); this.stage.visible = this.wet.visible = true; if (!this.crumbs) this.stage.add((this.crumbs = deckCrumbs(this.looks))); this.crumbs.visible = true; if (!this.unculled.length) this.stage.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; this.unculled.push(o); } }); for (const i of [this.barrels, this.blocks]) { i.count = 1; i.visible = true; i.setMatrixAt(0, this.m.identity()); } for (const s of this.pool) s.mesh.visible = true; for (const f of this.flames) f.visible = true; for (const p of this.panes) p.visible = true; this.shards.showAll(); }
  reset() { this.debris.clear(); this.marks.clear(); this.drop(); this.shards.reset(); this.fx.clear(); this.rain.clear(); look.splash.value = 0; this.stage.visible = false; }
  private drop() { if (this.deck) this.ending.push(this.deck); this.deck = null; this.ride = null; }
  moved(shift: number) { this.shards.moved(shift); }

  /** `blend` is how far the picture is between the last two steps. */
  update(course: Course, r: Runner, originS: number, blend: number, dt: number) {
    this.clock += dt; if (this.crumbs) this.crumbs.visible = false; for (const o of this.unculled) o.frustumCulled = true; this.unculled.length = 0;
    const live = r.drive && course.rides.find((d) => d.road === r.drive!.road), next = r.ride ?? (live && r.s < live.s0 + live.road.length + 25 ? live : course.rides.find((d) => !d.used)) ?? null;
    // Old bridges are thrown away one part at a time.
    const old = this.ending[0]; if (old) { old.dispose(); this.stage.remove(old.group); this.ending.shift(); }
    if (next !== this.ride) { this.drop(); this.ride = next; if (next) { this.deck = new Deck(next.road, this.looks, 62); this.stage.add(this.deck.group); this.fx.clear(); this.taken.clear(); this.debris.clear(); this.marks.clear(); this.burst.clear(); } }
    this.stage.visible = !!next; if (!next || !this.deck) { clearGlows(); beam.power.value = 0; covered.value = 0; return; }
    this.stage.position.set(0, next.y0, originS - next.s0); this.stage.updateMatrixWorld();
    const drive = r.drive && r.drive.road === next.road ? r.drive : null, here = drive ? drive.s : r.s - next.s0; this.deck.grow(max(0, here), 640);

    start.value = originS - next.s0; clearCars();
    this.place(drive, blend); { const b = this.body.position, s = -b.z, roof = s < ROOF || s > next.road.length - 60; this.lie(next, s, frame.mid.value, frame.lean.value); frame.bridge.value = roof ? 0 : 1; addCar(this.p.copy(b).add(this.stage.position), 2.02, 0.9, 4.5, 0.12, 0.125, 0.15, look.tail.value as number, look.brake.value as number); } this.show(drive, blend, dt, here); this.others(drive, blend); this.things(drive, next, blend);
    // Lamps near the car light the road and everything on it.
    const near = this.deck.lamps.filter((l) => l.s > here - 26 && l.s < here + 95), o = this.stage.position;
    for (let i = 0; i < lampCount; i++) { const l = near[i]; if (!l) setLamp(i, 0, -1e4, 0, 0); else setLamp(i, l.x, l.y + o.y, o.z - l.s, min(1, (95 - (l.s - here)) / 26, (l.s - here + 26) / 8)); }
    const under = drive ? drive.road.covered(here) : false; covered.value += ((under ? 1 : 0) - covered.value) * (1 - exp(-9 * dt));
  }

  /** Where the middle of the road is beside something `s` metres along it, in the world of the picture, and how the road leans there. */
  private lie(ride: Ride, s: number, mid: Vector3, lean: Vector2) { const { road } = ride, o = this.stage.position; mid.set(road.x(s) + o.x, road.y(s) + o.y, o.z - s); lean.set(road.dx(s), road.dy(s)); }

  private place(drive: Drive | null, blend: number) {
    const { body } = this;
    showCrush(0, drive?.car.crush ?? null);
    if (!drive) { this.wheels.forEach((w, i) => { w.turn.position.copy(this.homes[i]); w.turn.rotation.set(0, 0, 0); }); body.position.set(PARK.x, 0, -PARK.s); body.quaternion.identity(); this.doorL.quaternion.identity(); this.wheels.forEach((w) => w.spin.rotation.set(0, 0, 0)); this.steer.quaternion.identity(); return; }
    const c = drive.car; body.quaternion.copy(c.pq).slerp(c.q, blend); body.position.lerpVectors(c.pp, c.p, blend).add(this.v.set(0, -SIT, 0).applyQuaternion(body.quaternion));
    for (const [to, n] of MIRRORS) to.value.copy(n).applyQuaternion(body.quaternion); mirrors.mid.value = body.position.x + this.stage.position.x;
    this.wheels.forEach((w, i) => { const s = c.wheels[i]; const home = this.homes[i], o = c.crush.moved(this.v, home.x, home.y, home.z), bent = min(1, o.length() * 3); w.turn.position.set(home.x + o.x, SUPER.wheel + max(-0.07, min(0.08, s.press - 0.09)) + o.y * 0.5, home.z + o.z);
      // A wheel whose arms are bent leans in or out.
      w.turn.rotation.z = bent * (i % 2 ? -0.35 : 0.35) * (i < 2 ? 1 : 0.6); w.turn.rotation.y = -s.steer + bent * (i % 2 ? 0.3 : -0.45) * (i < 2 ? 1 : 0.3); w.spin.rotation.x = -(s.angle - (1 - blend) * (s.speed / s.r) / 120); });
    // The door swings up and a little out, quickly at first, and drops into its lock.
    const d = drive.door, k = d * d * (3 - 2 * d); this.doorL.quaternion.setFromAxisAngle(this.v.set(0, 0, 1), 0.42 * k).multiply(this.q.setFromAxisAngle(X, -1.12 * k));
    this.steer.quaternion.setFromAxisAngle(COLUMN, -1.3 * Math.tanh(drive.wheel / 1.3));
  }

  private show(drive: Drive | null, blend: number, dt: number, here: number) {
    void blend; const dark = max(sky.lights.value > 0.3 ? 1 : 0, covered.value), on = drive ? min(1, max(0, (drive.clock - STARTS) / 0.35)) : 0, v = drive?.speed ?? 0, rain = sky.rain.value as number;
    const ease = (u: N, to: number, k: number) => { u.value += (to - u.value) * (1 - exp(-k * dt)); };
    ease(look.head, on * (0.35 + 0.65 * dark), 9); ease(look.tail, 0.16 + on * (0.42 + 0.58 * dark), 9); ease(look.brake, drive && drive.car.brake > 0.05 ? 1 : 0, 22); look.screen.value = on * (0.6 + 0.4 * min(1, (drive?.clock ?? 0) * 0.3)); look.button.value = drive ? (on ? 1 : 0.55 + 0.45 * sin(this.clock * 6)) : 0.4; look.burn.value = drive?.burn ?? 0;
    look.speed.value = v; look.revs.value = drive?.revs ?? 0; look.nitro.value = drive?.nitro ?? 0; outside.value = this.out || !drive || (drive.phase === 'enter' && drive.time < 1.5) || (drive.phase === 'leave' && drive.time > 0.95) ? 1 : 0;
    ease(look.rain, rain * (1 - covered.value) * min(1, 0.45 + v / 60), covered.value > 0.5 ? 0.9 : 2.5); look.splash.value *= exp(-0.75 * dt);
    // The wiper goes while there is water to take away, and always ends where it rests.
    const wants = drive && drive.wreck < 0 && look.rain.value + look.splash.value > 0.14; look.wipes.value = rain > 0.3 ? 0.95 : 1.25;
    if (wants || this.wipeFor > 0) { this.wipeFor += dt / look.wipes.value; if (this.wipeFor >= 1) this.wipeFor = wants ? this.wipeFor - 1 : 0; } look.wipe.value = this.wipeFor * look.wipes.value;
    const swing = look.swing.value * 0.5 * (1 - Math.cos(this.wipeFor * 2 * PI)); this.wiper.quaternion.setFromAxisAngle(PANE, -swing);
    // Every drop on the windshield is worked out on its own: it hangs, runs, joins others and is wiped away.
    this.rain.step(min(dt, 0.05), look.rain.value, v, { u: WIPER.at.x, v: (WIPER.at.z + 1.32) * 1.035, long: WIPER.long, from: this.swung, to: swing }, this.clock); this.swung = swing; this.wet.visible = this.rain.drops.length > 0;
    this.gas(drive, dt);
    for (const f of this.flames) { const b = max(drive?.burn ?? 0, 0.75 * pop.value); f.visible = b > 0.03; const w = (0.75 + 0.35 * b) * (0.94 + 0.12 * Math.random()); f.scale.set(w, w, (f.userData.long as number) * (0.2 + 1.05 * b + 0.16 * Math.random() * b)); }

    clearGlows(); const o = this.stage.position, b = this.body, at = (x: number, y: number, z: number) => this.p.set(x, y, z).applyQuaternion(b.quaternion).add(b.position).add(o);
    beam.at.value.copy(at(0, 0.62, -2.1)); beam.way.value.set(0, -0.045, -1).applyQuaternion(b.quaternion).normalize(); beam.power.value = look.head.value * dark * (drive && drive.wreck > 0.4 ? 0.3 : 1) * min(1, 0.25 + sky.lights.value + covered.value);
    if (drive) { if (dark > 0.05) for (const x of [-0.75, 0.75]) glow(at(x, 0.6, 2.42), 0.5 * dark + 2.6 * look.brake.value, 1, 0.03, 0.02); if (drive.burn > 0.05) glow(at(0, 0.45, 3), 3.2 * drive.burn * (0.8 + 0.4 * Math.random()), 0.22, 0.42, 1); if (pop.value > 0.05) glow(at(0, 0.45, 3), 5 * pop.value, 1, 0.45, 0.12); }
    // Seen from outside, the car gets the light that a film crew would set up beside it: it draws the edge of the body against the dark.
    if (this.out && drive) { const k = (1.1 + 2.6 * (sky.air.value as Vector3).y) * (drive.wreck >= 0 ? 0.6 : 1), s = this.eyeSide; glow(at(4.2 * s, 2.7, -2.6), 7 * k, 1, 0.8, 0.58); glow(at(3.4 * s, 2.4, 3.2), 4.5 * k, 0.5, 0.72, 1); glow(at(1.5 * s, 1.5, 5.2), 4.2 * k, 0.8, 0.88, 1); }
    this.shards.tick(); gale.value = drive?.gale ?? 0; if (drive) { this.debris.step(dt, drive.road, drive.s); this.skid(drive.car, drive.road); this.shatter(drive.car, this.paint); this.steaming(drive, dt); for (const b of drive.broken.splice(0)) this.tear(b.car, b, b.k, this.tintOf(b.car)); }
    if (!drive || dt <= 0) return;
    const c = drive.car, wet = max(now.soak.value * (1 - covered.value), 0);
    // Tyres that slide make smoke on a dry road, and on a wet one they tear up water.
    this.smoke -= dt; const puff = this.smoke <= 0; if (puff) this.smoke = 0.028;
    if (puff && v > 3) c.wheels.forEach((w, i) => {
      if (!w.down) return; this.v.set(w.x, 0.08 - SIT, w.z + 0.2).applyQuaternion(c.q).add(c.p); const { x, y, z } = this.v, side = i % 2 ? 1 : -1, rnd = Math.random;
      if (w.slip > 4.5 && wet < 0.4 && rnd() < min(1, w.slip / 14)) this.fx.clouds.add(x, y + 0.1, z, c.v.x * 0.3 + side * rnd(), 0.5 + rnd(), c.v.z * 0.32, 0.9 + 0.8 * rnd(), 0, rnd(), 0.75);
      if (wet > 0.3 && v > 12) {
        if (i > 1) this.fx.clouds.add(x, y + 0.25, z + 0.3, c.v.x * 0.5 + side * 1.4 * rnd(), 1.2 + 1.5 * rnd(), c.v.z * 0.62, 0.55 + 0.35 * rnd(), 1, rnd(), 0.5 + 0.45 * min(1, v / 50));
        for (let n = 0; n < 2; n++) this.fx.drops.add(x, y, z, side * (0.8 + 3.4 * rnd()), 1 + 2.8 * rnd(), c.v.z * (0.45 + 0.3 * rnd()), 0.6, 0, rnd(), -c.v.z);
      }
      for (const d of this.deck!.puddles) if (abs(d.s + z) < d.l / 2 && abs(drive.road.x(d.s) + d.x - x) < d.w / 2) { this.throwUp(x, y, z, side, min(1.2, v / 45), c.v.z); if (i < 2 && v > 18) { look.splash.value = min(1.1, look.splash.value + 0.35); this.rain.splash(0.5); } }
    });
    if (puff && (drive.damage > 0.62 || drive.wreck >= 0) && Math.random() < 0.6) { at(0.2 * (Math.random() - 0.5), 0.75, -1.2).sub(o); this.fx.clouds.add(this.p.x, this.p.y, this.p.z, c.v.x * 0.6, 0.8 + Math.random(), c.v.z * 0.6, 1.3 + Math.random(), 3, Math.random(), 0.7); }
    void here;
  }
  private throwUp(x: number, y: number, z: number, side: number, k: number, along: number) { const rnd = Math.random; for (let n = 0; n < 16; n++) this.fx.drops.add(x, y, z, side * (1.5 + 7 * rnd() * k), 1 + 4.6 * rnd() * k, along * (0.35 + 0.45 * rnd()), 0.95, 0, rnd(), -along); for (let n = 0; n < 2; n++) this.fx.clouds.add(x, y + 0.2, z, side * (1 + 4 * rnd() * k), 1.5 + 2.4 * rnd() * k, along * 0.55, 0.8, 1, rnd(), 0.95 * k); }

  /** The others on the road: each gets one of the ready models. */
  private others(drive: Drive | null, blend: number) {
    const used = new Set<Shown>(), dark = max(sky.lights.value > 0.3 ? 1 : 0, 0), o = this.stage.position, list: [number, Other, Shown][] = [];
    for (const c of drive?.others ?? []) {
      if (!c.shown) { this.taken.delete(c); continue; }
      let s = this.taken.get(c); if (!s) { s = this.pool.find((p) => p.kind === c.spawn.kind && ![...this.taken.values()].includes(p)); if (!s) continue; this.taken.set(c, s); }
      used.add(s); const { mesh, looks } = s, b = c.car; showCrush((mesh.userData.bend as Vector4).w, b.crush); this.shatter(b, looks.tint); if (c.free) this.skid(b, drive!.road); mesh.quaternion.copy(b.pq).slerp(b.q, blend); mesh.position.lerpVectors(b.pp, b.p, blend).add(this.v.set(0, -b.sit, 0).applyQuaternion(mesh.quaternion));
      this.lie(this.ride!, -b.p.z, looks.mid, looks.lean); looks.angle = b.wheels[0].angle; looks.brake = c.brakes || (c.free && b.v.length() > 1) ? 1 : 0; looks.lamp = dark || covered.value > 0.5 ? 1 : 0.12; list.push([abs(b.p.z - drive!.car.p.z), c, s]);
    }
    for (const s of this.pool) s.mesh.visible = used.has(s);
    // On the wet road each of them drags a cloud of water behind it.
    const wet = now.soak.value * (1 - covered.value); if (wet > 0.3 && drive) for (const [d, c, s] of list) {
      const v = c.car.v; if (d > 110 || v.length() < 9 || Math.random() > 0.6) continue;
      const z = SHAPES[c.spawn.kind], side = Math.random() < 0.5 ? -1 : 1, big = min(1.7, 0.45 + z.h * 0.28); this.p.set(side * z.w * 0.4, 0.3, z.l / 2 + 0.2).applyQuaternion(s.mesh.quaternion).add(s.mesh.position);
      this.fx.clouds.add(this.p.x, this.p.y, this.p.z, v.x * 0.5 + side * Math.random(), 0.9 + 1.3 * Math.random(), v.z * 0.6, 0.6 + 0.5 * Math.random(), 1, Math.random(), big * wet);
    }
    list.sort((a, b) => a[0] - b[0]); for (const [d, c, s] of list.slice(0, 5)) if (d < 160) { const z = SHAPES[c.spawn.kind], t = s.looks.tint; addCar(this.p.copy(s.mesh.position).add(o), z.w, z.h, z.l, t.r * 0.8, t.g * 0.8, t.b * 0.8, s.looks.lamp, s.looks.brake); }
    // The nearest ones throw light on the road.
    if (dark || covered.value > 0.3) for (const [d, c, s] of list.slice(0, 4)) { if (d > 120) break; const l = SHAPES[c.spawn.kind].l / 2, put = (z: number) => this.p.set(0, 0.75, z).applyQuaternion(s.mesh.quaternion).add(s.mesh.position).add(o); glow(put(l + 0.3), 0.8 + 3 * s.looks.brake, 1, 0.03, 0.02); glow(put(-l - 0.9), 5, 1, 0.92, 0.8); if (c.spawn.kind === 'security') { const f = (this.clock * 3.2) % 1 < 0.5; glow(put(0).add(this.v.set(0, 1.4, 0)), 6, f ? 1 : 0.05, 0.08, f ? 0.05 : 1); } }
  }

  private things(drive: Drive | null, ride: Ride, blend: number) {
    let a = 0, b = 0; const one = this.k.set(1, 1, 1);
    for (const t of drive?.things ?? []) { this.p.lerpVectors(t.body.pp, t.body.p, blend); this.q.copy(t.body.pq).slerp(t.body.q, blend); if (t.block.light) { if (a < 48) this.barrels.setMatrixAt(a++, this.m.compose(this.p, this.q, one)); } else if (b < 40) this.blocks.setMatrixAt(b++, this.m.compose(this.p, this.q, new Vector3(1, 1, t.block.l / 0.6))); }
    if (!drive) for (const t of ride.road.blocks) { this.p.set(t.x, ride.road.height(t.x, t.s) + t.h / 2, -t.s); if (t.light) { if (a < 48) this.barrels.setMatrixAt(a++, this.m.compose(this.p, this.q.identity(), one)); } else if (b < 40) this.blocks.setMatrixAt(b++, this.m.compose(this.p, this.q.identity(), new Vector3(1, 1, t.l / 0.6))); }
    this.barrels.count = a; this.blocks.count = b; for (const i of [this.barrels, this.blocks]) { i.visible = i.count > 0; i.instanceMatrix.needsUpdate = true; }
    const { fronts } = this.deck!, whole = drive ? drive.panes : fronts.map((f) => f.s); this.panes.forEach((g, i) => { const f = fronts[i]; g.visible = !!f && whole.includes(f.s); if (f) g.position.set(ride.road.x(f.s), f.y + 2.35, -f.s); });
  }

  private tintOf(c: Car) { for (const [o, s] of this.taken) if (o.car === c) return s.looks.tint; return this.paint; }
  /** Sliding tyres draw on a dry road. */
  private skid(c: Car, road: Road) {
    const dry = 1 - min(1, 1.3 * max(now.soak.value * (1 - covered.value), 0));
    c.wheels.forEach((w, i) => { this.v.set(w.x, w.y, w.z).applyQuaternion(c.q).add(c.p); const v = c.v.length(), slides = w.down && !road.open(-this.v.z) ? min(1, max(0, w.slip - 3) / 7) * min(1, v / 5) * dry : 0; this.marks.draw(w, road, this.v.x, this.v.z, slides * 0.85, 0.2 + 0.12 * min(1, w.slip / 14)); void i; });
  }
  /** Panes that have just burst rain down as crumbs. */
  private shatter(c: Car, tint: Color) {
    if (!c.crush.hurt) return; void tint; const was = this.burst.get(c) ?? [0, 0, 0, 0], g = c.crush.glass, rnd = Math.random, { half } = c;
    for (let i = 0; i < 4; i++) if (g[i] > 0.42 && was[i] <= 0.42) {
      const side = i === 1 ? -1 : i === 2 ? 1 : 0, y = c.up + half.y * 0.55; for (let n = 0; n < (side ? 70 : 34); n++) { this.v.set(side ? side * half.x * 0.82 : (rnd() - 0.5) * half.x * 1.3, y + 0.3 * (rnd() - 0.5), side ? (rnd() - 0.45) * half.z * 0.8 : (i ? 0.55 : -0.42) * half.z).applyQuaternion(c.q).add(c.p); const { x, y: h, z } = this.v; this.fx.drops.add(x, h, z, c.v.x * 0.9 + side * 3 * rnd() + 3.4 * (rnd() - 0.5), c.v.y * 0.5 + 2.6 * rnd(), c.v.z * (0.75 + 0.35 * rnd()) + 2 * (rnd() - 0.5), 0.8 + 0.7 * rnd(), 1, rnd(), -c.v.z); }
    }
    this.burst.set(c, [...g]);
  }
  /** Pieces that break off where a car is hit. */
  private tear(c: Car, at: { x: number; y: number; z: number }, k: number, tint: Color) {
    const rnd = Math.random, hard = min(1, k / 16), go = (kind: 0 | 1 | 2, black: boolean) => this.debris.throw(kind, at.x + (rnd() - 0.5) * 0.9, at.y + 0.2 + 0.5 * rnd(), at.z + (rnd() - 0.5) * 0.5, c.v.x * 0.8 + (rnd() - 0.5) * (3 + (kind === 2 ? 7 : 3) * hard), c.v.y * 0.4 + 0.6 + (kind === 2 ? 2 + 4 * hard : 2.2) * rnd(), c.v.z * (0.75 + 0.4 * rnd()) + (rnd() - 0.5) * 6 * hard, tint, black);
    for (let i = 0; i < Math.round(5 + 18 * hard); i++) go(2, rnd() < 0.6); if (hard > 0.35) for (let i = 0; i < Math.round(0.6 + 1.6 * hard); i++) go(0, false); if (hard > 0.6) go(1, tint !== this.paint || rnd() < 0.5);
  }
  /** Water boils out of the broken radiator, white at first; later dark smoke comes with it. */
  private burnt = 0; private purge = 0; private pops: number[] = [];
  /** The nitro is part of the car. When its valve opens, cold gas shoots out white beside the exhaust; when it shuts, what is left burns off in a few orange bangs. */
  private gas(drive: Drive | null, dt: number) {
    const b = drive?.burn ?? 0, lit = b > this.burnt + 1e-4, rnd = Math.random;
    if (lit && this.burnt < 0.06 && b > 0) this.purge = 0.2;
    if (drive && !lit && this.burnt > 0.55 && b <= 0.55 && drive.wreck < 0) this.pops = [0.02, 0.13, 0.2 + 0.08 * rnd(), 0.42 + 0.1 * rnd()];
    this.burnt = b; pop.value *= exp(-26 * dt);
    for (let i = 0; i < this.pops.length; i++) this.pops[i] -= dt;
    while (this.pops.length && this.pops[0] <= 0) { this.pops.shift(); pop.value = 0.6 + 0.5 * rnd(); this.onPop?.(); }
    if (!drive || this.purge <= 0) return; this.purge -= dt; const c = drive.car;
    for (const side of [-1, 1]) { this.v.set(0.42 * side, 0.12, 2.1).applyQuaternion(c.q).add(c.p); this.fx.clouds.add(this.v.x, this.v.y, this.v.z, c.v.x + 3.4 * side + rnd() - 0.5, 1.2 + rnd(), c.v.z * 0.86, 0.45 + 0.25 * rnd(), 0, rnd(), 0.5 + 0.3 * rnd()); }
  }
  /** Tells the sound of every bang. */
  onPop: (() => void) | null = null;
  private steaming(drive: Drive, dt: number) {
    if (drive.wreck < 0.15) return; this.steam -= dt; if (this.steam > 0) return; this.steam = 0.03; const c = drive.car, rnd = Math.random, late = min(1, drive.wreck / 3);
    this.v.set(0.7 * (rnd() - 0.5), 0.35, -1.45 + 0.4 * rnd()).applyQuaternion(c.q).add(c.p); this.fx.clouds.add(this.v.x, this.v.y, this.v.z, c.v.x * 0.5 + 0.7 * (rnd() - 0.5), 1.5 + 1.2 * rnd(), c.v.z * 0.5, 1.1 + 0.9 * rnd(), rnd() < 0.2 + 0.4 * late ? 3 : 0, rnd(), 0.7 + 0.9 * rnd());
  }

  /** Something happened to the car. */
  event(e: SimEvent, r: Runner) {
    if (e.type !== 'car' || !r.drive) return; const { car, road } = r.drive, rnd = Math.random, side = Math.sign(car.p.x - e.x) || 1;
    if (e.what === 'scrape') this.fx.strike(e, car.v, 0.25 + 0.4 * e.k, side);
    else if (e.what === 'hit') { this.fx.strike(e, car.v, min(1.6, 0.3 + e.k / 9), side); if (e.k > 2.5) this.tear(car, e, e.k, this.paint); if (e.k > 4) { for (let i = 0; i < 26; i++) this.fx.drops.add(e.x, e.y + 0.3, e.z, 7 * (rnd() - 0.5) + car.v.x * 0.5, 3.5 * rnd(), car.v.z * (0.5 + 0.5 * rnd()), 0.9, 1, rnd(), -car.v.z); for (let i = 0; i < 4; i++) this.fx.clouds.add(e.x, e.y, e.z, 3 * (rnd() - 0.5), 1 + rnd(), car.v.z * 0.6, 1, 2, rnd(), 0.8); } }
    else if (e.what === 'land') { if (e.k > 0.3) this.fx.strike({ x: e.x, y: e.y - 0.35, z: e.z }, car.v, 1.3 * e.k, 0); for (let i = 0; i < 8; i++) this.fx.clouds.add(e.x + 1.6 * (rnd() - 0.5), e.y - 0.3, e.z + 1.6, 4 * (rnd() - 0.5), 0.8 * rnd(), car.v.z * 0.4, 1, 2, rnd(), 0.8); }
    else if (e.what === 'barrel') for (let i = 0; i < 3; i++) this.fx.clouds.add(e.x, e.y, e.z, 3 * (rnd() - 0.5), 1.5, car.v.z * 0.5, 0.7, 2, rnd(), 0.5);
    else if (e.what === 'glass') { const s = -e.z, x = road.x(s), y = this.stage.position.y + road.y(s), o = this.stage.position; this.shards.break({ x0: x - 6.2, x1: x + 6.2, y0: y, y1: y + 4.7, s }, e.x, y + 0.9, o.z - s, car.v.length() * 0.55); for (let i = 0; i < 60; i++) this.fx.drops.add(e.x + 3 * (rnd() - 0.5), e.y + 1.6 * (rnd() - 0.3), e.z, 6 * (rnd() - 0.5), 3 * rnd(), car.v.z * (0.4 + 0.8 * rnd()), 1.2, 1, rnd(), -car.v.z); }
    else if (e.what === 'wreck') { this.fx.strike(car.p, car.v, 1.6, 0); for (let i = 0; i < 14; i++) this.fx.clouds.add(car.p.x + rnd() - 0.5, car.p.y, car.p.z - 1.5 * rnd(), 3 * (rnd() - 0.5), 1.5 * rnd(), car.v.z * 0.5, 1.6, i % 2 ? 3 : 2, rnd(), 1); }
  }
  /** How far the driver's door has swung open. */
  get hinge() { return this.doorL.quaternion; }
  /** The same for a point of the driver's door, given where it is when the door is shut. */
  panel(out: Vector3, x: number, y: number, z: number) { return out.set(x, y, z).sub(this.doorL.position).applyQuaternion(this.doorL.quaternion).add(this.doorL.position).applyQuaternion(this.body.quaternion).add(this.body.position).add(this.stage.position); }
  /** For the camera and the hands: a point of the car in the world of the picture. */
  spot(out: Vector3, x: number, y: number, z: number) { return out.set(x, y, z).applyQuaternion(this.body.quaternion).add(this.body.position).add(this.stage.position); }
}
/** The way the steering column points, from the wheel to the driver, and the way the windshield looks. */
export { COLUMN };
/** How a driver sets a mirror at `c`: from the eyes it shows the way straight behind, a touch outward, with the end of the road in the middle. */
const set = (x: number, y: number, z: number, out: number) => new Vector3(-0.324 - x, 0.79 - y, -0.062 - z).normalize().add(new Vector3(out, 0.012, 1).normalize()).normalize();
export const MIRRORS = [[mirrors.inner, set(0, 0.842, -0.394, 0)], [mirrors.left, set(-0.96, 0.754, -0.683, -0.09)], [mirrors.right, set(0.96, 0.754, -0.683, 0.09)]] as const;
const PANE = new Vector3(0, 0.963, -0.268).normalize();
void ROOF;

/** How hot a bang in the exhaust still is. */
const pop = T3.uniform(0);
function flameMaterial(core: boolean) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2, blending: AdditiveBlending }), g = positionGeometry, k = varying(g.z), t = shared.time;
  // It flutters more the farther it is from the pipe.
  const beat = noise(vec2(g.z.mul(0.35).sub(t.mul(3.1)), T3.atan(g.y, g.x).mul(0.12))).xy.sub(0.5), wild = g.z.mul(g.z).mul(core ? 0.025 : 0.075); m.positionNode = g.add(vec3(beat.x.mul(wild), beat.y.mul(wild), 0));
  // Fire has no skin: it is brightest where the eye looks through most of it and is gone at its edge.
  const face = T3.abs(T3.normalView.dot(T3.positionViewDirection)), deep = smoothstep(0.02, core ? 0.75 : 0.95, face), tongue = noise(vec2(uv().x.mul(1.3), k.mul(0.42).sub(t.mul(4.2)))), torn = saturate(float(1.15).sub(k.mul(1.25)).add(tongue.y.sub(0.5).mul(k.mul(1.5).add(0.15))));
  const ring = smoothstep(0.42, 0, T3.fract(k.mul(5.5).add(0.25)).sub(0.5).abs()).mul(float(1).sub(k)).mul(smoothstep(0.03, 0.1, k));
  const tone = core ? mix(vec3(0.25, 0.5, 1), vec3(0.95, 0.97, 1), saturate(ring.add(float(0.5).sub(k)))).mul(ring.mul(9).add(3.2)) : mix(mix(vec3(0.1, 0.22, 1), vec3(0.35, 0.16, 0.8), smoothstep(0.35, 0.8, k)), vec3(1, 0.42, 0.12), smoothstep(0.7, 1, k).mul(0.8)).mul(1.5);
  const bang = vec3(1, 0.42, 0.09).mul(core ? 6 : 2.2); m.colorNode = mix(tone, bang, saturate(pop.mul(2))).mul(deep.mul(deep)).mul(smoothstep(0, 0.5, torn)); m.opacityNode = float(1); m.mrtNode = stillVelocity(); return m;
}
const base = (m: Surface, tone: N) => { m.colorNode = tone; m.emissiveNode = tone.mul(roadLight(positionWorld, normalWorld).add(sky.air.mul(0.03))); m.mrtNode = stillVelocity(); return m; };
function barrelMaterial() { const m = new Surface(), y = varying(positionGeometry.y), band = step(0.5, T3.fract(y.mul(3.1).add(0.18))), dirt = noise(uv().mul(vec2(1.2, 0.5))).z; m.roughnessNode = mix(float(0.62), 0.3, band); return base(m, mix(vec3(0.85, 0.17, 0.02), vec3(0.78), band).mul(dirt.mul(0.45).add(0.6)).mul(step(-0.4, y).mul(0.94).add(0.06))); }
function blockMaterial() { const m = new Surface(), p = varying(positionGeometry), stripes = step(0.5, T3.fract(p.z.mul(4).add(p.y.mul(1.2)))), n = noise(positionWorld.xy.add(positionWorld.zz).div(1.7)); m.roughnessNode = float(0.8); return base(m, mix(mix(vec3(0.36, 0.355, 0.34), vec3(0.24, 0.235, 0.225), n.z), mix(vec3(0.6, 0.06, 0.03), vec3(0.62), stripes), smoothstep(0.14, 0.15, p.y).mul(smoothstep(0.4, 0.39, p.y)).mul(0.9))); }
