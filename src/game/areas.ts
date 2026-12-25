import { quads } from './quads';
import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial,
  PlaneGeometry, TubeGeometry, Vector3, Vector4, type Scene,
} from 'three/webgpu';
import type { Course } from '../sim/course';
import { cableAt, type Runner } from '../sim/runner';
import { topAt, type Pane, type SimEvent } from '../sim/types';
import type { Art } from './assets';
import type { View } from './camera';
import { INNER, OUT } from './dressing';
import { Glass, clearGlass, dust } from './glass';
import { layer } from './layers';
import { Surface, T3, bend, f1, grey, noise, photo, plane, shared, stillVelocity, type N } from './surface';
import { sky } from './weather';
const { abs, attribute, cameraWorldMatrix, cos, cross, exp, float, floor, fract, mix, normalize, positionGeometry, sin, smoothstep, step, uniform, uv, varying, vec2, vec3, vec4 } = T3;

const SHARDS = 260, PIGEONS = 16, PUFFS = 28, PANES = 6;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** What only some parts of the course have: sloping roofs, cables, ropes, glass that breaks; and pigeons and steam. */
export class Areas {
  /** In the forest: slopes are earth, ropes are vines, and no steam rises. */
  get wild() { return this.vine.value > 0; }
  set wild(w: boolean) { this.vine.value = w ? 1 : 0; }
  private vine = uniform(0);
  private ramps: Mesh; private panes: Mesh[] = []; private list: Pane[] = []; private broken = new Set<string>();
  private glass: Glass;
  private from: InstancedBufferAttribute; private speed: InstancedBufferAttribute; private shard = 0;
  private cables: Mesh[] = []; private handle = new Group(); readonly rope: Mesh; private ropeTurn = 0; private ropeOff = 0; private ropeHeld = false;
  /** Length of the rope, where the hands are, and how far the loose end trails behind. */
  readonly ropeShape = uniform(new Vector3(6, 1, 0));
  /** Where pigeons wait on the roof; 0 when there are none. */
  get birds() { return this.flock.value.y > -1e3 && !this.flew ? this.flockS : 0; }
  onFlock: () => void = () => {};
  private flock = uniform(new Vector4(0, -1e4, 0, -99)); private flockS = 0; private flew = false;
  private vent = uniform(new Vector4(0, -1e4, 0, 1)); private ventS = 0;
  private metal: Surface;

  constructor(scene: Scene, art: Art) {
    this.ramps = new Mesh(new BufferGeometry(), sheetRoof(art));
    this.ramps.castShadow = this.ramps.receiveShadow = true; this.ramps.frustumCulled = false;
    layer(this.ramps, 'large');
    const glass = new Surface({ transparent: true, side: DoubleSide, depthWrite: false });
    clearGlass(glass, dust());
    for (let i = 0; i < PANES; i++) { const m = new Mesh(new PlaneGeometry(1, 1), glass); m.visible = false; m.frustumCulled = false; m.renderOrder = 15; this.panes.push(m); scene.add(m); }

    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.4, 0, 0.6, -0.3, 0, 0.05, 0.6, 0]), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    const make = (name: string) => { const a = new InstancedBufferAttribute(new Float32Array(SHARDS * 4), 4); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.from = make('start'); this.speed = make('speed');
    for (let i = 0; i < SHARDS; i++) this.from.setW(i, -99);
    g.instanceCount = SHARDS;
    const from = attribute('start', 'vec4'), v = attribute('speed', 'vec4'), age = shared.time.sub(from.w), rnd = fract(v.w), ground = floor(v.w).sub(500).div(10);
    const flight = from.xyz.add(v.xyz.mul(age).mul(exp(age.mul(-0.35)))).sub(vec3(0, age.mul(age).mul(9), 0)), lying = smoothstep(0.02, 0, flight.y.sub(ground));
    const at = vec3(flight.x, flight.y.max(ground.add(0.012)), flight.z);
    // Every splinter tumbles round its own axis until it lies on the floor.
    const axis = normalize(vec3(fract(rnd.mul(7.3)), fract(rnd.mul(13.7)), fract(rnd.mul(29.1))).sub(0.5)), a = age.mul(mix(5, 19, fract(rnd.mul(5.1)))).mul(lying.oneMinus()).add(rnd.mul(6)), c = cos(a), s = sin(a);
    const round = (p: N) => p.mul(c).add(cross(axis, p).mul(s)).add(axis.mul(axis.dot(p)).mul(c.oneMinus()));
    const size = mix(0.0025, 0.02, fract(rnd.mul(17.3)).pow(3.2)).mul(step(0, age)).mul(smoothstep(4, 3.4, age));
    const bits = new Surface({ transparent: true, side: DoubleSide, depthWrite: false });
    bits.positionNode = at.add(round(positionGeometry).mul(size));
    const facing = varying(normalize(round(vec3(0, 0, 1))));
    bits.normalNode = T3.cameraViewMatrix.transformDirection(facing);
    bits.colorNode = vec3(0.4, 0.55, 0.6); bits.roughnessNode = f1(0.06); bits.metalnessNode = f1(0.7);
    bits.opacityNode = f1(0.7);
    bits.emissiveNode = vec3(1, 0.86, 0.66).mul(abs(facing.dot(vec3(0.6, 0.5, 0.62))).pow(20).mul(6).add(0.12)).mul(sky.air.max(0.3));
    bits.mrtNode = stillVelocity();
    const cloud = new Mesh(g, bits);
    cloud.frustumCulled = false; cloud.renderOrder = 18;

    this.glass = new Glass(scene);

    // A handle on two wheels waits at the upper end of each cable.
    this.metal = new Surface();
    this.metal.colorNode = vec3(0.09, 0.095, 0.1); this.metal.roughnessNode = f1(0.42); this.metal.metalnessNode = f1(0.8); this.metal.mrtNode = stillVelocity();
    const grip = new Surface(); grip.colorNode = mix(vec3(0.78, 0.42, 0.03), vec3(0.16, 0.1, 0.055).mul(noise(uv().mul(vec2(0.4, 0.05))).x.add(0.5)), this.vine); grip.roughnessNode = f1(0.6); grip.mrtNode = stillVelocity();
    const bar = new Mesh(new CylinderGeometry(0.018, 0.018, 0.56, 12).rotateZ(Math.PI / 2), grip);
    const wheel = new Mesh(new CylinderGeometry(0.045, 0.045, 0.05, 16).rotateZ(Math.PI / 2).translate(0, 0.26, 0), this.metal);
    const stem = new Mesh(new CylinderGeometry(0.012, 0.012, 0.25, 8).translate(0, 0.125, 0), this.metal);
    this.handle.add(bar, wheel, stem);
    for (const m of [bar, wheel, stem]) { m.castShadow = true; m.frustumCulled = false; layer(m, 'small'); }

    for (let i = 0; i < 3; i++) {
      const m = new Mesh(tube([new Vector3(), new Vector3(0, 0, -20), new Vector3(0, 0, -40)]), this.metal);
      m.castShadow = true; m.frustumCulled = false; m.visible = false; layer(m, 'small');
      this.cables.push(m); scene.add(m);
    }

    // Three strands laid round each other, tight above the hands and trailing below them, with a knot and loose fibres at the end.
    const hemp = new Surface(), long = this.ropeShape.x, down = positionGeometry.y.negate().mul(long), turnBy = uv().x.sub(down.div(0.13)), strand = abs(cos(turnBy.mul(3 * Math.PI)));
    const knot = exp(down.sub(long.sub(0.16)).div(0.035).pow(2).negate()), fray = smoothstep(long.sub(0.11), long, down), loose = down.sub(this.ropeShape.y).max(0);
    const thick = strand.pow(0.6).mul(0.0065).add(0.0155).add(knot.mul(0.021)).add(fray.mul(sin(uv().x.mul(57)).mul(0.006).add(0.007)));
    hemp.positionNode = vec3(positionGeometry.x.mul(thick), positionGeometry.y, positionGeometry.z.mul(thick).add(loose.mul(loose).mul(this.ropeShape.z)));
    const twist = varying(strand), fibre = noise(vec2(turnBy.mul(1.7), down.mul(0.5)));
    // In the forest it is a vine: bark, twisted slowly, and moss on it.
    const twine = vec3(0.34, 0.255, 0.155).mul(smoothstep(0.05, 0.75, twist).mul(0.75).add(0.28)).mul(mix(0.72, 1.18, fibre.w)), old = noise(vec2(uv().x.mul(0.6), down.mul(0.9))), creeper = mix(vec3(0.12, 0.085, 0.055), vec3(0.09, 0.115, 0.03), smoothstep(0.42, 0.7, old.x.mul(0.6).add(old.w.mul(0.4)))).mul(mix(0.6, 1.3, fibre.w)).mul(twist.mul(0.35).add(0.65));
    hemp.colorNode = mix(twine, creeper, this.vine);
    hemp.roughnessNode = f1(0.95); hemp.mrtNode = stillVelocity();
    this.rope = new Mesh(new CylinderGeometry(1, 1, 1, 18, 240).translate(0, -0.5, 0), hemp);
    this.rope.castShadow = true; this.rope.frustumCulled = false; this.rope.visible = false;
    layer(this.rope, 'small');
    scene.add(this.ramps, cloud, this.handle, this.rope, this.pigeons(), this.steam());
  }

  /** Pigeons sit on a roof and fly up when someone comes running. */
  private pigeons() {
    const g = new InstancedBufferGeometry();
    // A body of two flat diamonds and two wings.
    const P = [0, 0.05, -0.17, 0.05, 0.03, 0.02, 0, 0.02, 0.2, 0, 0.05, -0.17, 0, 0.02, 0.2, -0.05, 0.03, 0.02, 0, 0.05, -0.17, 0, 0.11, 0, 0, 0.02, 0.2,
      0.03, 0.07, -0.09, 0.36, 0.07, 0.03, 0.03, 0.07, 0.1, -0.03, 0.07, -0.09, -0.03, 0.07, 0.1, -0.36, 0.07, 0.03];
    g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: PIGEONS * 4 }, (_, i) => hash(i * 3.7)), 4));
    g.instanceCount = PIGEONS;
    const s = attribute('seed', 'vec4'), home = this.flock, t = shared.time.sub(home.w).sub(s.x.mul(0.35)).max(0), p = positionGeometry, wing = step(0.15, abs(p.x)), up = smoothstep(0, 0.12, t);
    const way = mix(-1.9, 1.9, s.y), dir = vec2(sin(way), cos(way).negate()), beat = sin(shared.time.mul(mix(24, 30, s.z)).add(s.w.mul(20)));
    const folded = vec3(p.x.mul(mix(mix(1, 0.2, wing), 1, up)), p.y.add(abs(p.x).mul(beat).mul(up).mul(0.95)), p.z);
    const turn = mix(s.w.mul(6.28), way, up), c = cos(turn), n = sin(turn), out = vec3(folded.x.mul(c).sub(folded.z.mul(n)), folded.y, folded.x.mul(n).add(folded.z.mul(c)));
    const fly = vec3(dir.x.mul(5.5), mix(3.2, 5.2, s.z), dir.y.mul(5).sub(5)).mul(t).add(vec3(0, t.mul(t).mul(0.5), 0));
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.positionNode = home.xyz.add(vec3(s.x.sub(0.5).mul(6.5), 0.02, s.w.sub(0.5).mul(5))).add(fly).add(out.mul(smoothstep(5, 4, t)));
    m.colorNode = mix(vec3(0.075, 0.085, 0.1), vec3(0.2, 0.215, 0.235), wing.mul(0.6).add(s.z.mul(0.4))).mul(sky.air);
    m.mrtNode = stillVelocity();
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Warm air from a vent, white in the cold evening. */
  private steam() {
    const g = quads();
    g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: PUFFS * 4 }, (_, i) => hash(i * 5.3 + 1)), 4));
    g.instanceCount = PUFFS;
    const s = attribute('seed', 'vec4'), life = fract(shared.time.div(3.4).add(s.x)), age = life.mul(3.4), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    const at = this.vent.xyz.add(vec3(s.y.sub(0.5).mul(0.5), age.mul(1.5).mul(exp(age.mul(-0.2))), s.z.sub(0.5).mul(0.5))).add(vec3(shared.wind.x, 0, shared.wind.y).mul(age.mul(age)).mul(0.06));
    const size = mix(0.4, 2.3, life.pow(0.7)), m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    m.positionNode = at.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
    const seed = varying(s.w), k = varying(life), q = uv().sub(0.5), near = varying(at.distance(shared.eye));
    const wisp = noise(uv().mul(0.22).add(vec2(seed, seed.mul(7).sub(k.mul(0.12))))).z;
    m.colorNode = mix(vec3(0.42, 0.47, 0.54), vec3(0.95, 0.8, 0.62), smoothstep(0.2, -0.4, q.x.add(q.y.mul(-0.4)))).mul(sky.air).add(vec3(0.05, 0.032, 0.016).mul(sky.lights.mul(0.5)));
    m.opacityNode = smoothstep(0.5, 0.05, q.length()).mul(smoothstep(0.25, 0.8, wisp)).mul(smoothstep(0, 0.12, k)).mul(smoothstep(1, 0.4, k)).mul(0.34).mul(smoothstep(1.5, 5, near));
    m.mrtNode = stillVelocity();
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 19;
    return mesh;
  }

  reset() { this.glass.reset(); this.broken.clear(); this.flockS = this.ventS = 0; this.flock.value.set(0, -1e4, 0, -99); this.vent.value.set(0, -1e4, 0, 1); for (let i = 0; i < SHARDS; i++) this.from.setW(i, -99); this.from.needsUpdate = true; }
  moved(shift: number) {
    this.glass.moved(shift);
    for (let i = 0; i < SHARDS; i++) this.from.setZ(i, this.from.getZ(i) + shift);
    this.from.needsUpdate = true;
    this.flock.value.z += shift; this.vent.value.z += shift;
  }

  /** The course has changed: build what is new. */
  draw(course: Course, originS: number) {
    const place: number[] = [], normal: number[] = [], end: number[] = [], index: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], e: number[]) => {
      const n = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize(), i = place.length / 3;
      [a, b, c, d].forEach((p, k) => { place.push(...p); normal.push(n.x, n.y, n.z); end.push(e[k]); });
      index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    };
    for (const b of course.boxes) {
      if (!b.ramp || this.wild) continue;
      const near = originS - b.s0, far = originS - b.s1, y0 = topAt(b, b.s0), y1 = topAt(b, b.s1), long = b.s1 - b.s0;
      const slab = (x0: number, x1: number, more: number, low: number, marked: boolean) => {
        const m = marked && b.ramp! < 0 ? long : 99, to = marked && b.ramp! < 0 ? 0 : 99, up0 = y0 + more, up1 = y1 + more;
        quad([x0, up0, near], [x1, up0, near], [x1, up1, far], [x0, up1, far], [m, m, to, to]);
        quad([x0, low, far], [x0, low, near], [x0, up0, near], [x0, up1, far], [99, 99, 99, 99]);
        quad([x1, low, near], [x1, low, far], [x1, up1, far], [x1, up0, near], [99, 99, 99, 99]);
        quad([x0, low, near], [x1, low, near], [x1, up0, near], [x0, up0, near], [99, 99, 99, 99]);
        quad([x1, low, far], [x0, low, far], [x0, up1, far], [x1, up1, far], [99, 99, 99, 99]);
      };
      slab(-OUT, OUT, 0, b.y0, true);
      for (const side of [-1, 1]) { const p = side * INNER, q = side * (INNER + 0.28); slab(Math.min(p, q), Math.max(p, q), 0.55, Math.min(y0, y1) - 0.5, false); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(Float32Array.from(place.length ? place : Array(9).fill(0)), 3));
    g.setAttribute('normal', new BufferAttribute(Float32Array.from(normal.length ? normal : Array(9).fill(0)), 3));
    g.setAttribute('end', new BufferAttribute(Float32Array.from(end.length ? end : Array(3).fill(0)), 1));
    g.setIndex(index.length ? index : [0, 1, 2]);
    this.ramps.geometry.dispose(); this.ramps.geometry = g;

    this.list = course.panes.slice(0, PANES);
    this.panes.forEach((m, i) => {
      const p = this.list[i];
      m.visible = !!p && !this.broken.has(p.s.toFixed(2));
      if (p) { m.position.set((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, originS - p.s); m.scale.set(p.x1 - p.x0, p.y1 - p.y0, 1); }
    });
    // The same three cables again and again: a new one in the middle of a run would make the picture stop for a moment.
    const hung = course.zips.filter((z) => !z.heli);
    this.cables.forEach((m, i) => {
      const z = hung[i];
      m.visible = !!z;
      if (!z) return;
      const points = Array.from({ length: 13 }, (_, k) => { const s = z.s0 - 0.8 + ((z.s1 - z.s0 + 1.6) * k) / 12; return new Vector3(z.x, cableAt(z, s), originS - s); }), g = tube(points);
      for (const name of ['position', 'normal']) { (m.geometry.attributes[name] as BufferAttribute).copyArray(g.attributes[name].array as Float32Array); m.geometry.attributes[name].needsUpdate = true; }
      g.dispose();
    });
  }

  /** For the hidden pictures while loading: everything that is not always there. */
  showAll() { this.glass.showAll(); for (const m of [...this.cables, ...this.panes, this.rope, this.handle]) m.visible = true; }

  event(e: SimEvent, r: Runner, originS: number) {
    if (e.type !== 'glass') return;
    const pane = this.list.findIndex((p) => p.s === e.s), p = this.list[pane];
    if (!p) return;
    this.broken.add(p.s.toFixed(2));
    this.panes[pane].visible = false;
    const t = shared.time.value, z = originS - p.s, ground = Math.round((p.y0) * 10) + 500;
    this.glass.break(p, Math.min(p.x1 - 0.3, Math.max(p.x0 + 0.3, e.x)), e.y + 1.15, z, r.vs);
    // Crumbs and splinters fly between the big pieces.
    for (let n = 0; n < SHARDS; n++) {
      // Close to the body the splinters fly along with it; those further out just drop.
      const close = n < SHARDS * 0.62, a = Math.random() * 6.283, d = close ? 1.15 * Math.sqrt(Math.random()) : 1.2 + 3.6 * Math.random();
      const x = Math.min(p.x1, Math.max(p.x0, e.x + Math.cos(a) * d)), y = Math.min(p.y1, Math.max(p.y0 + 0.1, e.y + 1 + Math.sin(a) * d)), push = close ? 0.45 + 0.75 * Math.random() : 0.12 * Math.random(), i = this.shard;
      this.from.setXYZW(i, x, y, z, t);
      this.speed.setXYZW(i, Math.cos(a) * (close ? 2.6 : 0.5) * Math.random(), (close ? 2.2 : 0.2) * (Math.random() - 0.2), -r.vs * push, ground + Math.random() * 0.999);
      this.shard = (i + 1) % SHARDS;
    }
    this.from.needsUpdate = this.speed.needsUpdate = true;
  }

  update(course: Course, r: Runner, view: View, originS: number, dt: number) {
    this.glass.tick();
    // The handle runs with the hands, or waits at the next cable.
    const zip = r.zip?.heli ? undefined : r.zip ?? course.zips.find((z) => z.s1 > view.s && !z.heli);
    this.handle.visible = !!zip;
    if (zip) { const s = r.zip ? view.s + 0.45 : view.s > zip.s0 + 6 ? zip.s1 - 1 : zip.s0 + 1.7; this.handle.position.set(zip.x, cableAt(zip, s) - 0.27, originS - s); }
    const bar = r.bar?.rope ? r.bar : course.bars.find((b) => b.rope && b.s > view.s - 12);
    this.rope.visible = !!bar;
    if (bar) {
      // In the hands it goes exactly where they go; let go, it swings out by itself.
      const held = r.bar === bar, to = held ? view.angle : 0.07 * Math.sin(shared.time.value * 1.1);
      if (held !== this.ropeHeld) { this.ropeHeld = held; this.ropeOff = this.ropeTurn - to; }
      this.ropeOff *= Math.exp(-(held ? 24 : 1.6) * dt);
      const was = this.ropeTurn;
      this.ropeTurn = to + this.ropeOff;
      if (dt > 0) this.ropeShape.value.z += (Math.max(-0.09, Math.min(0.09, ((this.ropeTurn - was) / dt) * (held ? 0.045 : 0.02))) - this.ropeShape.value.z) * (1 - Math.exp(-6 * dt));
      this.ropeShape.value.x = bar.rope! + 0.7; this.ropeShape.value.y = held ? r.reach - 0.5 : 0.6;
      this.rope.position.set((bar.x0 + bar.x1) / 2, bar.y, originS - bar.s);
      this.rope.rotation.x = this.ropeTurn;
      this.rope.scale.y = bar.rope! + 0.7;
    }

    const t = shared.time.value, roof = (from: number) => course.boxes.find((b) => b.look === 'floor' && !b.room && !b.ramp && b.s0 > from && b.s1 - b.s0 > 14);
    if (this.flockS < view.s - 25 || this.flockS === 0) {
      const b = roof(view.s + 45);
      if (b) { this.flockS = b.s0 + 8; this.flew = false; this.flock.value.set(0, hash(b.s0) < 0.55 ? b.y1 : -1e4, originS - this.flockS, 1e6); }
    }
    if (!this.flew && view.s > this.flockS - 13) { this.flew = true; this.flock.value.w = t; if (this.flock.value.y > -1e3) this.onFlock(); }
    if (this.ventS < view.s - 8 || this.ventS === 0) {
      const b = roof(view.s + 25);
      if (b && !this.wild) { this.ventS = b.s0 + 6; this.vent.value.set((hash(b.s0 * 1.7) < 0.5 ? -1 : 1) * 7.2, b.y1 + 0.5, originS - this.ventS, 1); }
    }
  }
}

const tube = (points: Vector3[]) => new TubeGeometry(new CatmullRomCurve3(points), 40, 0.014, 6);

/** Zinc sheets with standing seams that run down the slope, and a yellow edge where it ends. */
function sheetRoof(art: Art) {
  const f = plane(), m = new Surface(), sheet = photo(art.maps.metal, f.uv, 3), spots = noise(f.uv.div(12)), runs = noise(vec2(f.uv.x.div(3), f.uv.y.div(40))), up = f.up.select(1, 0);
  const across = fract(f.uv.x.div(0.6)).sub(0.5).mul(0.6), seam = smoothstep(0.022, 0.014, abs(across)).mul(up), shade = smoothstep(0.07, 0.02, abs(across.sub(0.03))).mul(up);
  const end = varying(attribute('end', 'float')), mark = step(end, 0.34).mul(up), rust = smoothstep(0.72, 0.95, spots.x.mul(0.45).add(runs.w.mul(0.55)));
  const zinc = mix(vec3(0.15, 0.17, 0.19), vec3(0.215, 0.23, 0.24), spots.z).mul(mix(0.72, 1.05, runs.y)).mul(grey(sheet.color).add(0.75)).mul(float(1).sub(shade.mul(0.45)));
  m.colorNode = mix(mix(zinc, vec3(0.21, 0.12, 0.07), rust.mul(0.6)), vec3(0.93, 0.5, 0.03), mark);
  m.roughnessNode = mix(mix(0.42, 0.6, spots.y), 0.85, rust.mul(0.7)); m.metalnessNode = mix(f1(0.55), f1(0), mark.max(rust.mul(0.8)));
  m.normalNode = bend(vec2(across.div(0.022).clamp(-1, 1).mul(seam).mul(1.1).add(noise(f.uv.div(5)).x.sub(0.5).mul(0.05)), 0), f);
  m.mrtNode = stillVelocity();
  return m;
}
