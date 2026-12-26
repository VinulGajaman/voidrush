import {
  CylinderGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3,
  BufferAttribute, Group, type BufferGeometry, type Material, type PerspectiveCamera, type Scene, type WebGPURenderer,
} from 'three/webgpu';
import { Echo } from './echo';
import type { Course } from '../sim/course';
import type { Runner } from '../sim/runner';
import { topAt, type Box } from '../sim/types';
import { Areas } from './areas';
import { Stunts } from './stunts';
import { Show } from '../car/show';
import type { View } from './camera';
import { Air } from './air';
import { meshesOf, type Art } from './assets';
import { Boxes, packed } from './boxes';
import { City } from './city';
import { LAYER, layer } from './layers';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { INNER, OUT, dress, isRoof, openPart, rackOver } from './dressing';
import { inMirror } from './mirror';
import { inRear } from '../car/rear';
import { Water } from './water';
import { Wind, gustAt } from './wind';
import { HIGH, lampHere, lampsOf, placeLamps } from './lamps';
import { Rain } from './rain';
import { Weather, eyes, sky } from './weather';
import { Scenery } from '../wing/scenery';
import { Guide } from '../wing/guide';
import type { MapName } from '../sim/course';
import { W } from '../sim/pieces';
import type { Passage } from './passage';
import type { Forest } from '../forest/forest';
import type { ForestArt } from '../forest/art';
import { KIND, KIT, kitMaterial, markMaterial, roofMaterial, roofShape, thingMaterial } from './materials';
import { Surface, T3, bend, f1, noise, shared, stillVelocity, trackCamera } from './surface';
const { attribute, positionLocal, sin, texture, uv, vec2, vec3, mix, step, normalWorldGeometry } = T3;

/** Drawn by stunts.ts. */
const STUNTS = new Set<string>(['panel', 'plank', 'train', 'girder', 'gate', 'gantry', 'slab', 'bricks']);
const MAX_BARS = 90, MAX_EACH = 90;
const REACH: Record<string, number> = { water_tank: 260, stair_house: 260, flag_pole: 200, chimney: 180, duct: 110, pipes: 105, railing: 105, skylight: 130, antenna: 105, aircon: 85, aircon_old: 85, round_duct: 95 };
const painted = (from: BufferGeometry, [r, g, b, rough, metal, special]: readonly number[]) => {
  const g2 = from.clone(), n = g2.attributes.position.count, paint = new Float32Array(n * 4), kind = new Float32Array(n * 2);
  for (const name of Object.keys(g2.attributes)) if (name !== 'position' && name !== 'normal') g2.deleteAttribute(name);
  for (let i = 0; i < n; i++) { paint.set([r, g, b, rough], i * 4); kind.set([metal, special], i * 2); }
  g2.setAttribute('paint', new BufferAttribute(paint, 4));
  g2.setAttribute('kind', new BufferAttribute(kind, 2));
  return g2;
};
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Draws the course, what stands beside it, the city and the light. */
export class World {
  /** The s that sits at z = 0. Moves in big steps so numbers near the player stay small. */
  originS = 0;
  readonly air: Air;
  readonly city: City;
  readonly water: Water;
  readonly areas: Areas;
  readonly stunts: Stunts;
  readonly scenery: Scenery; readonly guide: Guide;
  /** The car, its road and everybody on it. */
  readonly show: Show;
  /** Goes on from run to run: a new run begins in the weather in which the last one ended. */
  readonly weather = new Weather();
  readonly rain: Rain;
  private roofs: Boxes; private things: Boxes; private marks: Boxes;
  private bars: InstancedMesh; private flags: InstancedMesh;
  private props = new Map<string, InstancedMesh[]>();
  private shown: Box[] | null = null;
  private clock = 0;
  private placed = NaN;
  private m = new Matrix4(); private p = new Vector3(); private k = new Vector3(); private q = new Quaternion();
  private up = new Vector3(0, 1, 0);
  private sideways = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);

  /** Which of the worlds is shown, and what only one of them has. */
  map: MapName = 'city'; forest: Forest | null = null; passage: Passage | null = null; private town = new Group();
  private wood: Promise<[typeof import('../forest/forest'), typeof import('./passage'), ForestArt]> | null = null; private part = 0; private heard: (part: number) => void = () => {};
  /** Fetches what only the forest needs, while the player still looks at something else. What did not arrive is asked for again the next time. */
  ahead() {
    return this.wood ??= Promise.all([import('../forest/forest'), import('./passage'), import('../forest/art').then((m) => m.loadForest((part) => { this.part = part; this.heard(part); }))]).catch((e: unknown) => { this.wood = null; this.part = 0; throw e; });
  }
  /** Goes to a world; the forest is fetched when somebody goes there for the first time. */
  async enter(map: MapName, progress: (part: number) => void) {
    if (map === 'forest' && !this.forest) { this.heard = progress; progress(this.part); const [{ Forest }, { Passage }, wood] = await this.ahead(); this.forest = new Forest(this.scene, wood, this.stunts, this.areas); this.passage = new Passage(this.scene, this.art, wood); }
    this.map = map; this.weather.wild = map === 'forest'; this.reveal();
  }

  /** Makes the world ready that the run goes on in, while the other one is still shown. */
  prepare(course: Course, s: number) { if (course.map === 'forest') this.forest?.prepare(course, s); }
  /** The run goes over into the other world inside the passage, where neither of them is seen; places keep their numbers. */
  cross(map: MapName, y: number) {
    this.map = map; this.reveal(); this.areas.reset(); this.stunts.reset(); this.show.reset(); this.scenery.reset(); this.guide.reset(); this.placed = NaN; if (map === 'city') this.city.reset(y - 62); else this.forest?.arrive();
  }
  private reveal() { const wild = this.map === 'forest'; Echo.wanted = wild; this.town.visible = !wild; if (this.forest) this.forest.group.visible = wild; this.areas.wild = this.stunts.wild = wild; this.forest?.wake(wild); this.shown = null; }

  constructor(private scene: Scene, private art: Art, renderer: WebGPURenderer) {
    this.air = new Air(scene, art, renderer); scene.add(this.town); const town = this.town as unknown as Scene;
    this.city = new City(town, art);
    this.roofs = new Boxes(60, roofMaterial(art), 0.03);
    this.things = new Boxes(1300, thingMaterial(art), 0.018);
    this.marks = new Boxes(600, markMaterial(), 0.004);
    this.marks.mesh.castShadow = false;
    layer(this.roofs.mesh, 'large');
    layer(this.things.mesh, 'large');
    town.add(this.roofs.mesh, this.things.mesh, this.marks.mesh);
    const shape = new Mesh(this.roofs.mesh.geometry, roofShape(art, this.roofs.place));
    shape.frustumCulled = false; shape.layers.set(LAYER.mirrorAt);
    town.add(shape);
    this.bars = this.many(new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 18), markMaterial(), MAX_BARS));
    this.flags = this.many(new InstancedMesh(new PlaneGeometry(1.7, 1.05, 24, 12).translate(0.88, 0, 0), flagMaterial(), 24));
    town.add(this.bars, this.flags);
    inMirror(this.things.mesh, this.bars, this.flags); inRear(this.roofs.mesh, this.things.mesh);
    this.loadProps(town, art);
    new Wind(town);
    this.water = new Water(scene);
    this.rain = new Rain(scene);
    this.areas = new Areas(scene, art);
    this.stunts = new Stunts(scene, art);
    this.show = new Show(town, art);
    this.scenery = new Scenery(town); this.guide = new Guide(scene);
  }

  private many(m: InstancedMesh) {

    m.castShadow = m.receiveShadow = true;
    m.count = 0;
    layer(m, 'small');
    m.frustumCulled = false;
    return m;
  }

  private loadProps(scene: Scene, art: Art) {
    const kit = kitMaterial(art), made = new Map<string, Material>();
    const convert = (from: MeshStandardMaterial): Material => {
      let m = made.get(from.name) as Surface | undefined;
      if (m) return m;
      m = new Surface();
      const { map, normalMap, roughnessMap, metalnessMap } = from, leaves = from.name.includes('leaves');
      m.alphaTest = from.transparent ? 0.4 : 0;
      Object.assign(m, { map, normalMap, roughnessMap, metalnessMap, roughness: from.roughness, metalness: from.metalness, side: leaves ? DoubleSide : from.side });
      if (leaves) {
        // Leaves let light through and move in the wind.
        m.alphaTest = 0.5;
        const t = shared.time, h = positionLocal.y.sub(0.3).max(0);
        const push = sin(t.mul(5.3).add(positionLocal.x.mul(9)).add(positionLocal.z.mul(7))).mul(0.02).add(sin(t.mul(1.9).add(positionLocal.z)).mul(0.035));
        m.positionNode = positionLocal.add(vec3(push, push.mul(0.3), push.mul(0.7)).mul(h.min(1)).mul(shared.gust.mul(1.4)));
        if (map) m.emissiveNode = texture(map, uv()).rgb.mul(sky.air.mul(0.16).add(lampHere()));
      }
      else if (map) m.emissiveNode = texture(map, uv()).rgb.mul(lampHere());
      m.mrtNode = stillVelocity();
      made.set(from.name, m);
      return m;
    };
    for (const [name, o] of art.props) {
      const parts = meshesOf(o), plain = parts.filter((p) => (p.material as Material).name.startsWith('kit_'));
      // All plainly painted parts of an object become one piece; their paint is stored in the corners.
      const draw: [BufferGeometry, Material][] = parts.filter((p) => !plain.includes(p)).map((p) => [p.geometry, convert(p.material as MeshStandardMaterial)]);
      if (plain.length) draw.push([mergeGeometries(plain.map((p) => painted(p.geometry, KIT[(p.material as Material).name.slice(4)])))!, kit]);
      const list = draw.map(([geometry, material]) => {
        const i = this.many(new InstancedMesh(geometry, material, name === 'railing' ? 260 : MAX_EACH));
        i.name = name;
        if ((REACH[name] ?? 0) >= 130) { inMirror(i); inRear(i); }
        scene.add(i);
        return i;
      });
      this.props.set(name, list);
    }
  }

  /** Shows one speck of every kind of thing, so that the graphics card has prepared them all before the run starts. */
  showAll(scene: Scene) {
    this.areas.showAll(); this.stunts.showAll(); this.show.showAll(); this.rain.showAll(); this.forest?.showAll(); this.passage?.showAll(); this.scenery.showAll();
    const speck = new Matrix4().makeScale(0, 0, 0);
    scene.traverse((o) => {
      if (!(o instanceof InstancedMesh) || o.count > 0) return;
      o.setMatrixAt(0, speck);
      o.instanceMatrix.needsUpdate = true;
      o.count = 1; o.visible = true;
    });
  }

  /** For checks: how full the lists of blocks are. */
  get counts() { return this.map === 'forest' ? this.forest!.counts : [this.roofs, this.things, this.marks].map((b) => `${b.count}/${b.max}`).join(' '); }

  reset() { this.water.reset(); this.areas.reset(); this.stunts.reset(); this.show.reset(); this.scenery.reset(); this.guide.reset(); eyes.gain = 1; this.shown = null; this.originS = 0; this.city.reset(); this.forest?.reset(); }

  /** Somebody looks back, so things behind are drawn as far as those ahead. */
  back = false; private wasBack = false;
  /** Which way the eyes look over the ground. */
  private facing = { x: 0, s: 1 };

  update(course: Course, s: number, y: number, dt: number) {
    this.clock += dt;
    shared.time.value = this.clock;
    this.weather.update(dt);
    shared.gust.value = gustAt(this.clock) * (0.5 + 0.5 * sky.wind.value);
    const origin = Math.floor(s / 240) * 240, moved = origin !== this.originS;
    if (moved) { this.water.moved(origin - this.originS); this.areas.moved(origin - this.originS); this.stunts.moved(origin - this.originS); this.show.moved(origin - this.originS); this.forest?.moved(origin - this.originS); this.originS = origin; this.shown = null; }
    shared.origin.value = origin % 48000;
    if (this.passage) { this.passage.update(course, s, origin); this.weather.wood = this.passage.blend; }
    const near = Math.floor(s / 10);
    if (this.map === 'forest') {
      if (this.shown !== course.boxes) { this.shown = course.boxes; this.areas.draw(course, origin); this.stunts.draw(course, origin, this.things, this.marks); this.placed = NaN; }
      if (this.placed !== near) { this.placed = near; this.rain.place(course, s, origin, course.soars.flatMap((f) => f.route.solids.filter((b) => b.kind === 'roof' && b.y1 - b.y0 > 5).map((b) => ({ s0: f.s0 + b.s0, s1: f.s0 + b.s1, y0: f.y0 + b.y0 - 30, y1: f.y0 + b.y0 + 0.6 })))); }
      if (sky.lights.value > 0.2) placeLamps(course, s, origin);
      this.forest!.update(course, s, 0, origin, this.facing); return;
    }
    if (this.shown !== course.boxes) { this.shown = course.boxes; this.drawCourse(course); this.placed = NaN; }
    if (this.placed !== near || this.back !== this.wasBack) { this.placed = near; this.wasBack = this.back; this.placeProps(course, s); this.rain.place(course, s, this.originS); }
    if (sky.lights.value > 0.2) placeLamps(course, s, this.originS);
    if (this.scenery.update(course, s, this.originS)) this.city.deep(this.scenery.gone!);
    this.city.update(course, s, y, this.originS, moved, dt);
  }

  /** What the feet are on. */
  ground: 'roof' | 'metal' | 'room' | 'wood' | 'soil' = 'roof';
  /** What the runner touches or sets moving. */
  play(course: Course, r: Runner, view: View, dt: number) {
    const under = course.boxes.find((b) => b.look === 'floor' && r.s > b.s0 && r.s < b.s1 && r.y > b.y0);
    const on = r.on?.look;
    this.ground = on === 'plank' ? 'wood' : on === 'panel' || on === 'train' || on === 'girder' ? 'metal' : under?.room ? 'room' : under?.ramp ? 'metal' : 'roof';
    if (this.map === 'forest') { const as = r.on?.as; this.ground = as === 'log' || as === 'hollow' || as === 'roots' || on === 'plank' || on === 'panel' || on === 'girder' || on === 'beam' ? 'wood' : r.on && on !== 'floor' ? 'roof' : 'soil'; }
    this.water.dry = this.ground !== 'roof' || on === 'slab'; if (this.map === 'forest') this.water.dry = this.ground !== 'soil'; this.water.wild = this.map === 'forest' ? (x, z) => this.forest!.puddle(x, this.originS - z) : null;
    const soil = this.passage ? this.passage.soil(course, r.s) : -1; if (soil >= 0) { this.ground = soil > 0.5 ? 'soil' : 'room'; this.water.dry = true; }
    // Under the ceiling lamps, which hang every four metres.
    const inside = soil >= 0 ? this.passage!.lamp(course, view.s) : course.boxes.some((b) => b.look === 'ceiling' && view.s > b.s0 && view.s < b.s1 && view.y < b.y0) ? 0.42 + 0.3 * Math.cos((view.s - this.originS + 2) * Math.PI / 2) : 0;
    // Deep between the houses only the sky above gives light: the eyes open, and arms and cloth catch some of it.
    const f = r.mode === 'fly' ? r.flight : r.smashed, deep = f && !f.route.wild ? Math.min(1, Math.max(0, (f.route.ground(f.s) - f.y - 25) / 70)) * Math.min(1, Math.max(0, (f.s - 90) / 90)) * (sky.lights.value > 0.6 ? 0.35 : 1) : 0;
    const hall = this.passage ? this.passage.inside(course, view.s) : 0;
    // Inside a house or a cave they open too.
    const cave = this.map === 'forest' ? this.forest?.heard.cave ?? 0 : 0;
    eyes.gain += (1 + 1.25 * deep + 0.45 * hall + 0.55 * cave + (inside && !hall ? 0.45 : 0) + 0.4 * (shared.cab.value as number) * (sky.lights.value as number) - eyes.gain) * (1 - Math.exp(-1.6 * dt));
    shared.lamp.value += (Math.max(inside, 0.2 * deep) - shared.lamp.value) * (1 - Math.exp(-14 * dt));
    this.air.flying = this.map === 'forest' && course.soars.some((f) => r.s > f.s0 && r.s < f.s0 + f.route.roof - 25);
    this.water.sheltered = course.boxes.some((b) => (b.look === 'ceiling' || (b.as === 'hollow' && b.look === 'beam')) && view.s > b.s0 && view.s < b.s1 && view.y < b.y0);
    this.areas.update(course, r, view, this.originS, dt); if (this.map === 'forest') this.forest!.play(course, r, view, this.originS, dt);
    this.stunts.update(r, view, this.originS, dt); this.guide.update(r, this.originS, dt);
  }

  /** After the camera has moved. `shift` is how far the origin has just jumped. */
  look(camera: PerspectiveCamera, shift: number, cut = false, dt = 0) {
    trackCamera(camera, shift, cut); const e = camera.matrixWorld.elements; this.facing.x = -e[8]; this.facing.s = e[10];
    this.rain.update(camera.position, shift, cut ? 0 : dt);
    this.air.update(camera, cut || shift !== 0);
  }

  private drawCourse(course: Course) {
    const { roofs, things, marks } = this, o = this.originS;
    roofs.count = things.count = marks.count = 0;
    this.areas.draw(course, o);
    this.stunts.draw(course, o, things, marks); this.scenery.draw(course, o, roofs, things, marks);
    const mark = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number) => marks.add(x0, x1, y0, y1, o - s1, o - s0);
    const floors = course.boxes.filter((b) => b.look === 'floor');
    for (const b of course.boxes) {
      const seed = hash(Math.round(b.s0 * 3 + b.x0)) * 50 + 1;
      if (b.room) { this.inside(b, seed); continue; }
      if (b.pass) { this.mouth(b, seed, floors); continue; }
      if (b.ramp || (b.look && STUNTS.has(b.look))) continue;
      if (b.look === 'floor') {
        const wide = isRoof(b), x0 = wide ? -OUT : b.x0, x1 = wide ? OUT : b.x1;
        roofs.add(x0, x1, b.y0, b.y1, o - b.s1, o - b.s0, seed, 0, 0, packed(seed));
        if (wide) this.edges(b, floors, seed);
        const joins = (s: number) => floors.some((f) => f !== b && Math.abs(topAt(f, s) - b.y1) < 0.01 && (Math.abs(f.s0 - s) < 0.01 || Math.abs(f.s1 - s) < 0.01));
        const buried = floors.some((f) => f !== b && f.s0 < b.s0 && f.s1 > b.s0 + 0.01 && f.y1 > b.y1 && !f.ramp);
        const walled = floors.some((f) => f !== b && f.y1 > b.y1 && f.s0 < b.s1 + 0.01 && f.s1 > b.s1 + 0.01 && !f.ramp);
        if (!joins(b.s1) && !walled) mark(b.x0, b.x1, b.y1 - 0.02, b.y1 + 0.006, b.s1 - 0.32, b.s1 + 0.006);
        if (!joins(b.s0) && !buried) mark(b.x0, b.x1, b.y1 - 0.16, b.y1 + 0.006, b.s0 - 0.006, b.s0 + 0.14);
        continue;
      }
      const ground = this.floorBefore(course, b), low = b.y1 - b.y0 <= 1.3;
      const kind = b.look === 'beam' ? KIND.beam : b.look === 'wall' || b.run ? KIND.wall : low ? KIND.box : KIND.tower;
      if (b.look === 'beam') this.beam(b, ground, seed);
      else things.add(b.x0, b.x1, b.y0, b.y1, o - b.s1, o - b.s0, seed, kind, Math.max(ground, b.y0));
      if (b.run) {
        const face = b.x0 > 0 ? b.x0 : b.x1, foot = Math.max(b.y0, ground);
        mark(face - 0.004, face + 0.004, foot + 1.25, foot + 1.5, b.s0 + 0.03, b.s1 - 0.03);
      } else if (b.look === 'beam') {
        mark(b.x0, b.x1, b.y0 - 0.006, b.y0 + 0.14, b.s0 - 0.008, b.s0 + 0.05);
      } else if (b.look === 'prop' && (b.climb || b.y1 - b.y0 <= 1.2)) {
        mark(b.x0, b.x1, b.y1 - 0.12, b.y1 + 0.006, b.s0 - 0.006, b.s0 + 0.08);
      }
    }
    for (const d of course.dives) {
      mark(d.x0, d.x1, d.y0 - 0.12, d.y0 + 0.006, d.s0 - 0.006, d.s0 + 0.05);
      mark(d.x0, d.x1, d.y1 - 0.006, d.y1 + 0.12, d.s0 - 0.006, d.s0 + 0.05);
    }
    // Lamps beside the way: a post, an arm and a head that shines after dark.
    for (const l of lampsOf(course)) {
      const x = l.side * (INNER + 0.45), z = o - l.s, tip = l.side * (INNER - 0.95), top = l.y + HIGH;
      things.add(x - 0.045, x + 0.045, l.y, top + 0.06, z - 0.045, z + 0.045, 1, KIND.beam, l.y);
      things.add(x - 0.11, x + 0.11, l.y, l.y + 0.05, z - 0.11, z + 0.11, 1, KIND.beam, l.y);
      things.add(Math.min(x, tip), Math.max(x, tip), top, top + 0.05, z - 0.03, z + 0.03, 1, KIND.beam, l.y);
      things.add(Math.min(tip, tip + l.side * 0.55), Math.max(tip, tip + l.side * 0.55), top - 0.05, top + 0.001, z - 0.09, z + 0.09, 1, KIND.lamp, l.y);
      things.add(Math.min(tip, tip + l.side * 0.6) - 0.02, Math.max(tip, tip + l.side * 0.6) + 0.02, top - 0.03, top + 0.04, z - 0.12, z + 0.12, 1, KIND.beam, l.y);
    }
    for (const b of floors) if (isRoof(b)) this.racks(course, b, floors);
    let bars = 0;
    for (const zip of course.zips) if (!zip.heli) for (const [s, y] of [[zip.s0, zip.y0], [zip.s1, zip.y1]]) {
      // The cable hangs between two frames.
      const foot = floors.find((f) => s >= f.s0 && s <= f.s1)?.y1 ?? y - 4, z = o - s;
      for (const x of [zip.x - 1.5, zip.x + 1.4]) things.add(x, x + 0.1, foot, y + 0.25, z - 0.05, z + 0.05, 1, KIND.beam, foot);
      things.add(zip.x - 1.6, zip.x + 1.6, y + 0.02, y + 0.16, z - 0.07, z + 0.07, 1, KIND.beam, foot);
      mark(zip.x - 0.3, zip.x + 0.3, y + 0.01, y + 0.17, s - 0.08, s + 0.08);
    }
    for (const b of course.bars) {
      const z = o - b.s;
      if (b.rope) {
        // A building crane reaches over the gap and holds the rope.
        const side = hash(b.s) < 0.5 ? -1 : 1, box = (p: number, q: number, y0: number, y1: number, w: number) => things.add(Math.min(p, q), Math.max(p, q), y0, y1, z - w, z + w, 1, KIND.beam, y0 - 9);
        box(side * 7.4, side * 8.1, b.y - 78, b.y + 3, 0.35);
        box(-side * 1.2, side * 8.1, b.y + 0.35, b.y + 0.5, 0.28); box(-side * 1.2, side * 8.1, b.y + 1.15, b.y + 1.25, 0.05);
        for (let k = 0; k < 9; k++) box(side * (k - 1), side * (k - 0.92), b.y + 0.4, b.y + 1.2, 0.05);
        box(-0.12, 0.12, b.y - 0.1, b.y + 0.4, 0.12);
        continue;
      }
      if (bars < MAX_BARS) this.bars.setMatrixAt(bars++, this.m.compose(this.p.set((b.x0 + b.x1) / 2, b.y, z), this.sideways, this.k.set(0.056, b.x1 - b.x0 + 0.3, 0.056)));
      // Posts stand on the roof if there is one, else the bar hangs from a frame between the houses.
      const roof = floors.find((f) => b.s > f.s0 && b.s < f.s1 && f.y1 < b.y);
      for (const [x, side] of [[b.x0 - 0.12, -1], [b.x1 + 0.12, 1]] as const) {
        if (roof) things.add(x - 0.05, x + 0.05, roof.y1, b.y + 0.12, z - 0.05, z + 0.05, 1, KIND.beam, roof.y1);
        else {
          things.add(x - 0.09, x + 0.09, b.y - 0.25, b.y + 0.25, z - 9, z + 9, 1, KIND.beam, b.y - 60);
          things.add(x + side * 0.6 - 0.12, x + side * 0.6 + 0.12, b.y - 70, b.y + 0.4, z - 0.12, z + 0.12, 1, KIND.beam, b.y - 60);
          things.add(Math.min(x, x + side * 0.6), Math.max(x, x + side * 0.6), b.y - 0.1, b.y + 0.1, z - 0.1, z + 0.1, 1, KIND.beam, b.y - 60);
        }
      }
    }
    this.bars.count = bars;
    this.bars.instanceMatrix.needsUpdate = true;
    roofs.done(); things.done(); marks.done();
  }

  /** Pipes and cables that cross the way close overhead: frames rush past and their shadows run over the hands. */
  private racks(course: Course, b: Box, floors: Box[]) {
    const rack = rackOver(course, b, floors), y = b.y1, o = this.originS;
    if (!rack) return;
    const { from, to, top, seed } = rack, long = to - from;
    const add = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number, kind: number = KIND.beam) => this.things.add(x0, x1, y0, y1, o - s1, o - s0, 1, kind, y), n = Math.round(long / 4.4), wide = INNER + 0.2;
    for (let k = 0; k <= n; k++) {
      const s = from + (long * k) / n;
      for (const x of [-wide - 0.14, wide]) { add(x, x + 0.14, y, top + 0.5, s - 0.07, s + 0.07); add(x - 0.1, x + 0.24, y, y + 0.04, s - 0.17, s + 0.17); }
      add(-wide - 0.25, wide + 0.25, top - 0.16, top, s - 0.06, s + 0.06); add(-wide, wide, top + 0.42, top + 0.5, s - 0.04, s + 0.04);
    }
    // Pipes of different width lie on the frames, some in the middle, more of them at the sides.
    let x = -wide + 0.3;
    for (let k = 0; x < wide - 0.5; k++) { const w = 0.07 + 0.3 * hash(seed * 31 + k) ** 2; if (hash(seed * 17 + k) < 0.7) add(x, x + w, top, top + w, from - 0.5 - 1.5 * hash(k + seed), to + 0.5 + 1.5 * hash(k * 3 + seed), w > 0.24 ? KIND.box : KIND.beam); x += w + 0.12 + 1.1 * hash(seed * 7 + k * 1.3); }
  }

  /** The inside of a house, and its fronts above, below and beside the window. */
  /** The house that leads into the passage, and the roof under its far end. The passage itself is drawn by itself. */
  private mouth(b: Box, seed: number, floors: Box[]) {
    const { roofs } = this, o = this.originS, z0 = o - b.s1, z1 = o - b.s0;
    if (b.look === 'floor') { roofs.add(-OUT, OUT, b.y0, b.y1 - 0.25, z0, z1, seed, 0, 0, packed(seed)); if (b.pass === 'out') this.edges(b, floors, seed); return; }
    if (b.pass === 'out' || (b.x0 > -W && b.x1 < W)) return;
    if (b.look === 'ceiling') roofs.add(-OUT, OUT, b.y0 + 0.35, b.y0 + 22, z0, z1, seed, 0, 0, packed(seed));
    else roofs.add(b.x0 < 0 ? -OUT : b.x0 + 0.5, b.x0 < 0 ? b.x1 - 0.5 : OUT, b.y0 - 0.6, b.y1 + 0.35, z0, z1, seed, 0, 0, packed(seed));
  }

  private inside(b: Box, seed: number) {
    const { roofs, things } = this, o = this.originS, z0 = o - b.s1, z1 = o - b.s0, y = b.y1;
    const add = (x0: number, x1: number, y0: number, y1: number, a: number, c: number, kind: number) => things.add(x0, x1, y0, y1, a, c, seed, kind, y0 - 9);
    if (b.look === 'floor') {
      roofs.add(-OUT, OUT, b.y0, y - 0.02, z0, z1, seed, 0, 0, packed(seed));
      add(-INNER, INNER, y - 0.05, y + 0.004, z0 + 0.05, z1 - 0.05, KIND.carpet);
      for (const side of [-1, 1]) {
        const at = (p: number, q: number): [number, number] => (side > 0 ? [p, q] : [-q, -p]);
        roofs.add(...at(INNER + 0.05, OUT), y - 0.6, y + 4.8, z0, z1, seed + side, 0, 0, packed(seed));
        add(...at(INNER, INNER + 0.06), y - 0.6, y + 4.8, z0 + 0.02, z1 - 0.02, KIND.inner);
        // Pillars, shelves and pictures along the walls.
        for (let k = 0; k < 6; k++) add(...at(INNER - 0.35, INNER), y, y + 4.8, z1 - 3.4 - k * 6.4, z1 - 3 - k * 6.4, KIND.inner);
        for (let k = 0; k < 5; k++) if (hash(seed + k * 3 + side) < 0.6) { const c = z1 - 6.6 - k * 6.4; add(...at(INNER - 0.38, INNER), y, y + 2, c - 1.2, c + 1.2, KIND.wood); add(...at(INNER - 0.4, INNER - 0.36), y + 0.1, y + 1.9, c - 1.1, c + 1.1, KIND.beam); }
        for (const z of [z0 + 0.12, z1 - 0.12]) { add(...at(1.95, 2.05), y, y + 4.8, z - 0.06, z + 0.06, KIND.beam); add(...at(INNER - 0.12, INNER), y, y + 4.8, z - 0.06, z + 0.06, KIND.beam); }
      }
      for (const z of [z0 + 0.12, z1 - 0.12]) add(-INNER, INNER, y, y + 0.07, z - 0.06, z + 0.06, KIND.beam);
    } else if (b.look === 'ceiling') {
      roofs.add(-OUT, OUT, b.y0 + 0.03, y, z0, z1, seed, 0, 0, packed(seed));
      add(-INNER, INNER, b.y0, b.y0 + 0.06, z0 + 0.04, z1 - 0.04, KIND.ceiling);
      for (let k = 0; k < 2; k++) this.things.add(k ? 2.4 : -3.1, k ? 3.1 : -2.4, b.y0 - 0.75, b.y0 - 0.15, z0 + 0.5, z1 - 0.5, seed, KIND.box, -99);
    } else if (b.look === 'table') {
      add(b.x0, b.x1, y - 0.045, y, z0, z1, KIND.wood);
      for (const x of [b.x0 + 0.06, b.x1 - 0.12]) for (const z of [z0 + 0.06, z1 - 0.12]) add(x, x + 0.06, b.y0, y - 0.04, z, z + 0.06, KIND.beam);
      // Screens and chairs, except on the desk that has to be crossed.
      if (b.x1 - b.x0 < 6) for (const x of [b.x0 + 0.65, b.x1 - 0.75]) {
        const z = (z0 + z1) / 2;
        add(x - 0.3, x + 0.3, y + 0.12, y + 0.5, z - 0.03, z + 0.01, KIND.beam); add(x - 0.03, x + 0.03, y, y + 0.14, z - 0.04, z, KIND.beam); add(x - 0.12, x + 0.12, y, y + 0.015, z - 0.1, z + 0.06, KIND.beam);
        add(x - 0.24, x + 0.24, b.y0 + 0.42, b.y0 + 0.5, z1 + 0.25, z1 + 0.72, KIND.beam); add(x - 0.23, x + 0.23, b.y0 + 0.55, b.y0 + 1.0, z1 + 0.7, z1 + 0.76, KIND.beam); add(x - 0.03, x + 0.03, b.y0, b.y0 + 0.44, z1 + 0.45, z1 + 0.51, KIND.beam);
      }
    } else {
      // A duct that hangs so low that one has to slide.
      things.add(b.x0, b.x1, b.y0, b.y0 + 0.7, z0, z1, seed, KIND.box, -99); add(b.x0, b.x1, b.y0 + 0.7, b.y1, z0 + 0.1, z1 - 0.1, KIND.inner);
      this.marks.add(b.x0, b.x1, b.y0 - 0.006, b.y0 + 0.12, z1 - 0.05, z1 + 0.008);
    }
  }

  /** Low walls round the outside of a roof, and the pipes and kerbs that finish it. */
  private edges(b: Box, floors: Box[], seed: number) {
    const o = this.originS, y = b.y1, [a, e] = openPart(b, floors), add = (x0: number, x1: number, y0: number, y1: number, s0: number, s1: number) =>
      this.things.add(x0, x1, y0, y1, o - s1, o - s0, 3, KIND.wall, y - 0.3);
    if (e - a < 1) return;
    for (const side of [-1, 1]) {
      const at = (p: number, q: number): [number, number] => (side > 0 ? [p, q] : [-q, -p]);
      add(...at(OUT - 0.3, OUT), y - 0.1, y + 0.95, a, e);
      add(...at(OUT - 0.36, OUT + 0.06), y + 0.95, y + 1.03, a, e);
      add(...at(INNER + 0.26, OUT - 0.3), y - 0.1, y + 0.5, e - 0.25, e);
      if (hash(seed + side) < 0.6) add(...at(INNER, INNER + 0.26), y - 0.05, y + 0.14, a, e);
    }
  }

  /** A duct or girder across the way, with something to hold it up. */
  private beam(b: Box, ground: number, seed: number) {
    const o = this.originS, z0 = o - b.s1, z1 = o - b.s0;
    this.things.add(b.x0 - 0.5, b.x1 + 0.5, b.y0, b.y1, z0, z1, seed, KIND.box, ground);
    for (const x of [b.x0 - 0.35, b.x1 + 0.35]) this.things.add(x - 0.08, x + 0.08, ground, b.y1 + 0.05, (z0 + z1) / 2 - 0.08, (z0 + z1) / 2 + 0.08, 1, KIND.beam, ground);
  }

  /** Small things are only drawn while they are near enough to be seen. */
  private placeProps(course: Course, s: number) {
    const count = new Map<string, number>(), list = dress(course);
    let flags = 0;
    for (const d of list) {
      if (d.s < s - (this.back ? 60 : 14) || d.s > s + (REACH[d.prop] ?? 80)) continue;
      const n = count.get(d.prop) ?? 0, meshes = this.props.get(d.prop);
      if (!meshes || n >= meshes[0].instanceMatrix.count) continue;
      this.m.compose(this.p.set(d.x, d.y, this.originS - d.s), this.q.setFromAxisAngle(this.up, d.turn), this.k.setScalar(d.scale));
      for (const mesh of meshes) mesh.setMatrixAt(n, this.m);
      count.set(d.prop, n + 1);
      if (d.prop === 'flag_pole' && flags < 24) {
        this.m.compose(this.p.set(d.x, d.y + 3.75, this.originS - d.s), this.q.setFromAxisAngle(this.up, -0.5), this.k.setScalar(1));
        this.flags.setMatrixAt(flags++, this.m);
      }
    }
    this.flags.count = flags;
    this.flags.instanceMatrix.needsUpdate = true;
    for (const [name, meshes] of this.props) for (const mesh of meshes) { mesh.count = count.get(name) ?? 0; mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = true; }
  }

  private floorBefore(course: Course, b: Box) {
    const under = course.boxes.filter((f) => f.look === 'floor' && f.s0 <= b.s0 + 0.01 && f.s1 > b.s0 && f.y1 <= b.y0 + 0.01);
    return under.length ? Math.max(...under.map((f) => f.y1)) : course.placed.find((p) => b.s0 >= p.s0 && b.s0 < p.s1)?.y0 ?? 0;
  }
}

function flagMaterial() {
  const m = new Surface({ side: DoubleSide }), t = shared.time, at = attribute('uv', 'vec2'), k = at.x;
  const wave = sin(k.mul(9).sub(t.mul(9)).add(at.y.mul(1.5))).mul(0.11).add(sin(k.mul(17).sub(t.mul(14.3))).mul(0.03)).mul(k.pow(0.8));
  m.positionNode = positionLocal.add(vec3(wave.mul(0.45), k.mul(k).mul(-0.16), wave));
  const band = step(0.5, at.y);
  m.colorNode = mix(vec3(0.7, 0.71, 0.72), vec3(0.6, 0.12, 0.04), band).mul(noise(at.mul(0.6)).x.mul(0.2).add(0.85));
  m.roughnessNode = f1(0.85);
  m.emissiveNode = mix(vec3(0.7), vec3(0.6, 0.12, 0.04), band).mul(sky.air.mul(0.12).add(lampHere()));
  m.normalNode = bend(vec2(wave.mul(1.6), 0), { t: vec3(1, 0, 0), b: vec3(0, 1, 0) }, normalWorldGeometry);
  m.mrtNode = stillVelocity();
  return m;
}
export { Mesh };
