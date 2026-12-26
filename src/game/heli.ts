import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicNodeMaterial, Quaternion, TubeGeometry, Vector3, type Scene,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cableAt, type Runner } from '../sim/runner';
import type { Zip } from '../sim/types';
import type { View } from './camera';
import { layer } from './layers';
import { moverVelocity } from './metal';
import { Surface, T3, noise, shared, type N } from './surface';
import { sky } from './weather';
const { abs, atan, attribute, float, fract, max, mix, normalGeometry, positionGeometry, sin, smoothstep, step, uniform, uv, varying, vec2, vec3 } = T3;

/** Length of the ropes to the handle. The helicopter's own zero is the hook under its belly; its nose points to -z. */
const ROPE = 6.4;
type Ring = [z: number, y: number, wide: number, high: number];

/** A smooth body through a row of rounded cross-sections. */
function loft(rings: Ring[], round = 2.5, around = 32, steps = 5) {
  const place: number[] = [], index: number[] = [], list: Ring[] = [];
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < steps; k++) {
    const p = [rings[Math.max(0, i - 1)], rings[i], rings[i + 1], rings[Math.min(rings.length - 1, i + 2)]], t = k / steps;
    list.push([0, 1, 2, 3].map((n) => 0.5 * (2 * p[1][n] + (p[2][n] - p[0][n]) * t + (2 * p[0][n] - 5 * p[1][n] + 4 * p[2][n] - p[3][n]) * t * t + (3 * p[1][n] - p[0][n] - 3 * p[2][n] + p[3][n]) * t ** 3)) as Ring);
  }
  list.push(rings.at(-1)!);
  const bulge = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / round);
  for (const [z, y, w, h] of list) for (let k = 0; k < around; k++) { const a = (k / around) * 2 * Math.PI; place.push(bulge(Math.cos(a)) * Math.max(w, 0.005), y + bulge(Math.sin(a)) * Math.max(h, 0.005), z); }
  for (let i = 0; i < list.length - 1; i++) for (let k = 0; k < around; k++) { const a = i * around + k, b = i * around + ((k + 1) % around), c = a + around, d = b + around; index.push(a, c, b, b, c, d); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(place, 3)); g.setIndex(index); g.computeVertexNormals();
  return g;
}
/** `kind`: 0 painted body, 1 dark metal, 2 rope, 3 red lamp, 4 white lamp. */
function piece(from: BufferGeometry, kind: number) {
  const g = new BufferGeometry(), n = from.attributes.position.count;
  g.setAttribute('position', from.attributes.position); g.setAttribute('normal', from.attributes.normal); g.setIndex(from.index);
  g.setAttribute('kind', new BufferAttribute(new Float32Array(n).fill(kind), 1));
  return g;
}
const pipe = (r: number, ...p: [number, number, number][]) => new TubeGeometry(new CatmullRomCurve3(p.map((q) => new Vector3(...q))), 24, r, 8);

function airframe() {
  const out = [
    piece(loft([[-3.95, 0.62, 0, 0], [-3.86, 0.63, 0.3, 0.2], [-3.5, 0.68, 0.62, 0.45], [-2.9, 0.82, 0.84, 0.68], [-2.1, 0.98, 0.99, 0.9], [-1.2, 1.04, 1.05, 1], [-0.2, 1.05, 1.06, 1.02], [0.8, 1.08, 1, 0.98], [1.6, 1.2, 0.82, 0.8], [2.4, 1.42, 0.5, 0.5], [3.1, 1.55, 0.31, 0.32], [4.6, 1.64, 0.23, 0.23], [6.7, 1.76, 0.16, 0.16], [7, 1.77, 0, 0]]), 0),
    // The engine on the roof, with its air intakes and exhaust.
    piece(loft([[-1.3, 2.02, 0, 0], [-1.15, 2.05, 0.3, 0.16], [-0.6, 2.14, 0.5, 0.3], [0.4, 2.2, 0.56, 0.36], [1.5, 2.1, 0.46, 0.36], [2.3, 1.9, 0.26, 0.22], [2.6, 1.84, 0, 0]], 3), 0),
    piece(new CylinderGeometry(0.15, 0.19, 0.7, 16).rotateX(1.15).translate(0, 2.32, 2.05), 1),
    piece(new CylinderGeometry(0.085, 0.12, 0.72, 14).translate(0, 2.8, 0), 1), piece(new CylinderGeometry(0.26, 0.2, 0.16, 18).translate(0, 3.1, 0), 1),
    // Fin, tailplane and the housing of the tail rotor.
    piece(loft([[0, 0, 0, 0], [0.03, 0, 0.05, 0.42], [0.5, 0.18, 0.045, 0.36], [1.15, 0.45, 0.035, 0.26], [1.2, 0.46, 0, 0]], 2.2).rotateX(-Math.PI / 2).translate(0, 1.7, 6.5), 0),
    piece(loft([[0, 0, 0, 0], [0.03, 0, 0.05, 0.36], [0.75, 0.24, 0.035, 0.2], [0.8, 0.25, 0, 0]], 2.2).scale(1, 1, -1).rotateX(-Math.PI / 2).translate(0, 1.72, 6.45), 0),
    piece(new BoxGeometry(2.5, 0.05, 0.42).translate(0, 1.68, 5.1), 0),
    piece(new CylinderGeometry(0.06, 0.06, 0.3, 12).rotateZ(Math.PI / 2).translate(0.24, 1.8, 6.75), 1),
    // Hook, aerials and lamps.
    piece(new BoxGeometry(0.9, 0.1, 0.34).translate(0, 0, 0), 1), piece(new CylinderGeometry(0.1, 0.13, 0.12, 16).translate(0, -0.02, -1.6), 3), piece(new CylinderGeometry(0.16, 0.13, 0.1, 18).translate(0, 0.14, -2.6), 4),
    piece(pipe(0.012, [0, 0.05, 1.1], [0, -0.25, 1.5], [0, -0.3, 2.1]), 1),
  ];
  for (const s of [-1, 1]) {
    out.push(piece(pipe(0.048, [s * 1.12, -0.28, -3], [s * 1.12, -0.5, -2.65], [s * 1.12, -0.6, -2.1], [s * 1.12, -0.6, -0.4], [s * 1.12, -0.6, 1.5]), 1));
    for (const z of [-1.5, 0.75]) out.push(piece(pipe(0.045, [s * 1.12, -0.6, z], [s * 1.02, -0.34, z], [s * 0.72, -0.05, z], [0, 0.03, z]), 1));
    out.push(piece(new BoxGeometry(0.2, 0.03, 1.5).translate(s * 1.13, -0.34, -0.4), 1));
  }
  const g = mergeGeometries(out)!;
  for (const o of out) o.dispose();
  return g;
}

/** Red and white paint, dark glass, and the lines between the metal sheets. */
function skin(was: N) {
  const m = new Surface(), p = positionGeometry, kind = varying(attribute('kind', 'float')), is = (k: number) => step(abs(kind.sub(k)), 0.5), side = abs(p.x);
  /** 1 inside a window with round corners, on the side of the body. */
  const pane = (z0: N | number, z1: number, y0: number, y1: number) => { const q = max(abs(p.z.sub(float(z0).add(z1).div(2))).sub(float(z1).sub(z0).div(2).sub(0.12)), abs(p.y.sub((y0 + y1) / 2)).sub((y1 - y0) / 2 - 0.12)); const a = abs(p.z.sub(float(z0).add(z1).div(2))).sub(float(z1).sub(z0).div(2).sub(0.12)).max(0), b = abs(p.y.sub((y0 + y1) / 2)).sub((y1 - y0) / 2 - 0.12).max(0); return smoothstep(0.012, -0.006, vec2(a, b).length().sub(0.12).max(q.sub(0.12))); };
  const flank = smoothstep(0.45, 0.55, side), front = smoothstep(0.02, -0.01, p.z.add(2.02).sub(p.y.sub(1).mul(0.35))).mul(smoothstep(0, 0.02, p.y.sub(0.74).sub(p.z.add(3.3).max(0).mul(0.08)))).mul(smoothstep(0.035, 0.05, side)).mul(step(p.y, 1.72));
  const feet = smoothstep(0, 0.02, p.z.negate().sub(3.1)).mul(smoothstep(0.02, 0, p.y.sub(0.58))).mul(smoothstep(0.14, 0.16, side)).mul(smoothstep(0.3, 0.32, p.y));
  const glass = max(max(front, feet), max(max(pane(-1.86, -0.98, 0.95, 1.72), pane(-0.84, 0.16, 0.95, 1.72)), pane(0.3, 1.05, 1.05, 1.66)).mul(flank)).mul(is(0));
  const line = (v: N) => smoothstep(0.012, 0.004, abs(v)), doors = max(max(line(p.z.add(1.94)), line(p.z.add(0.91))), max(line(p.z.sub(0.23)), line(p.z.sub(1.9)))).mul(flank).mul(step(0.25, p.y)).add(line(p.y.sub(0.3)).mul(step(p.z, 1.4))).add(line(p.z.sub(3.4))).add(line(p.z.sub(5.9))).clamp(0, 1);
  // A white band sweeps up from the nose into the tail.
  const sweep = p.y.sub(mix(0.62, 1.62, smoothstep(-3.6, 4.6, p.z))), band = smoothstep(0.17, 0.155, abs(sweep)), under = smoothstep(-0.155, -0.17, sweep);
  const dirt = noise(vec2(p.z.div(6), p.y.div(3).add(p.x.div(4)))), soot = smoothstep(1.4, 4.5, p.z).mul(smoothstep(1.3, 1.9, p.y)).mul(0.5);
  const paint = mix(mix(vec3(0.42, 0.022, 0.016), vec3(0.74, 0.73, 0.7), band), vec3(0.035, 0.04, 0.05), under).mul(mix(0.82, 1.05, dirt.x)).mul(float(1).sub(soot)).mul(float(1).sub(doors.mul(0.75)));
  m.colorNode = mix(mix(mix(paint, vec3(0.012, 0.016, 0.02), glass), vec3(0.055, 0.058, 0.062), is(1)), vec3(0.5, 0.03, 0.02), is(3)).add(is(4).mul(0.6));
  m.roughnessNode = mix(mix(mix(0.24, 0.42, dirt.y), 0.05, glass), 0.48, is(1)); m.metalnessNode = is(1).mul(0.6);
  m.emissiveNode = vec3(9, 0.5, 0.3).mul(is(3)).mul(step(0.86, fract(shared.time.mul(1.1)))).add(vec3(3.4, 3.1, 2.6).mul(is(4)));
  m.mrtNode = moverVelocity(was);
  return m;
}
/** Blades that turn faster than the eye: a pale disc with the smear of each blade in it. */
function disc(radius: number, blades: number, turns: number, was: N) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), p = uv().sub(0.5).mul(2), r = p.length(), at = atan(p.y, p.x).div(2 * Math.PI);
  const k = abs(fract(at.sub(shared.time.mul(turns)).mul(blades)).sub(0.5)).mul(2), smear = smoothstep(0.72, 1, k).mul(0.62).add(0.1);
  m.colorNode = mix(vec3(0.03, 0.032, 0.036), vec3(0.85, 0.62, 0.2), smoothstep(0.955, 0.965, r)).mul(sky.air);
  m.opacityNode = smear.mul(smoothstep(0.05, 0.09, r)).mul(smoothstep(1, 0.985, r));
  m.mrtNode = moverVelocity(was);
  const mesh = new Mesh(new CircleGeometry(radius, 72), m);
  mesh.renderOrder = 18;
  return mesh;
}

/** The rescue helicopter: waits over the edge of a roof with a handle on two ropes, carries the runner across and flies off. */
export class Heli {
  /** How near it is to the runner, 0 to 1. */
  loud = 0;
  private body: Mesh; private rotor: Mesh; private tail: Mesh; private ropes: Mesh;
  private now = new Matrix4(); private was = uniform(new Matrix4()); private ropeNow = new Matrix4(); private ropeWas = uniform(new Matrix4());
  private zip: Zip | null = null; private used = false; private free = false;
  /** Where the handle is, how the ropes lean back, and the speed when nobody hangs there any more. */
  readonly handle = new Vector3(); private lean = 0; private speed = new Vector3(); private bank = 0; private nose = 0; private fresh = true;
  private q = new Quaternion(); private e = new Vector3(); private one = new Vector3(1, 1, 1); private m = new Matrix4();

  constructor(scene: Scene) {
    this.body = new Mesh(airframe(), skin(this.was));
    this.rotor = disc(5.3, 3, 6.4, this.was); this.rotor.geometry.rotateX(-Math.PI / 2).translate(0, 3.16, 0);
    this.tail = disc(0.92, 2, 21, this.was); this.tail.geometry.rotateY(Math.PI / 2).translate(0.42, 1.8, 6.75);
    const rope = new Surface(), twist = sin(positionGeometry.y.mul(330).add(atan(normalGeometry.z, normalGeometry.x)));
    const steel = step(positionGeometry.y, 0.03);
    rope.colorNode = mix(vec3(0.62, 0.52, 0.34).mul(twist.mul(0.2).add(0.7)), vec3(0.3, 0.31, 0.32), steel); rope.roughnessNode = mix(0.9, 0.55, steel); rope.metalnessNode = steel.mul(0.8); rope.mrtNode = moverVelocity(this.ropeWas);
    // Two ropes and the bar between them; what lies along x is steel.
    this.ropes = new Mesh(mergeGeometries([
      ...[-1, 1].map((s) => new CylinderGeometry(0.013, 0.013, ROPE, 8).translate(0, ROPE / 2, 0).rotateZ(-s * 0.006).translate(s * 0.37, 0, 0)), new CylinderGeometry(0.018, 0.018, 0.84, 16).rotateZ(Math.PI / 2),
      ...[-1, 1].map((s) => new CylinderGeometry(0.028, 0.028, 0.05, 16).rotateZ(Math.PI / 2).translate(s * 0.37, 0, 0)),
    ])!, rope);
    for (const o of [this.body, this.rotor, this.tail, this.ropes]) { o.frustumCulled = false; o.visible = false; o.matrixAutoUpdate = false; scene.add(o); }
    for (const o of [this.body, this.ropes]) { o.castShadow = o.receiveShadow = true; layer(o, 'large'); }
  }
  /** Now and then it comes from behind, low over the runner's head, and is gone between the houses. */
  private pass = -1; private wait = 14; private side = 1; private from = 0; private high = 0;
  reset() { this.zip = null; this.fresh = true; this.pass = -1; this.wait = 12 + 14 * Math.random(); }
  moved(shift: number) { this.handle.z += shift; for (const m of [this.now, this.ropeNow]) m.elements[14] += shift; }
  showAll() { for (const o of [this.body, this.rotor, this.tail, this.ropes]) o.visible = true; }

  /** `dt` is game time. `wild`: over the forest there is none. */
  update(zips: readonly Zip[], r: Runner, view: View, o: number, dt: number, clear = false, wild = false) {
    if (wild) { this.loud = 0; this.pass = -1; for (const m of [this.body, this.rotor, this.tail, this.ropes]) m.visible = false; return; }
    const next = zips.find((z) => z.heli && z.s1 > view.s - 70 && (z !== this.zip || !this.free || this.loud > 0.02));
    if (next !== this.zip && next && !(this.zip && this.free && this.loud > 0.02)) { this.zip = next; this.used = this.free = false; this.lean = this.bank = this.nose = 0; this.fresh = true; }
    const z = this.zip, seen = !!z && z.s0 < view.s + 190;
    for (const m of [this.body, this.rotor, this.tail, this.ropes]) m.visible = seen && (this.loud > 0.02 || !this.free);
    if (!z || !seen) { this.flyBy(view, r, o, dt, clear); return; }
    if (this.pass >= 0) { this.pass = -1; this.fresh = true; }
    const t = shared.time.value, held = r.zip === z;
    if (held) {
      const s = view.s + 0.45, z0 = this.handle.z;
      this.used = true; this.handle.set(z.x, cableAt(z, s) - 0.27, o - s);
      if (dt > 0) this.speed.set(0, 0, Math.max(-20, Math.min(-4, (this.handle.z - z0) / dt)));
      // It pulls away first and then only has to fight the wind.
      const go = Math.min(1, r.modeTime / 0.9), late = Math.max(0, Math.min(1, (r.modeTime - 1.6) / 1.5));
      this.lean += (0.5 * go - 0.2 * late - this.lean) * (1 - Math.exp(-4 * dt)); this.nose += (0.3 * go - 0.16 * late - this.nose) * (1 - Math.exp(-4 * dt));
    } else if (this.used) {
      // Without the weight it climbs away and turns off to one side.
      this.free = true;
      this.speed.y += 1.8 * dt; this.speed.x += 2.4 * dt; this.speed.z -= 9 * dt; this.handle.addScaledVector(this.speed, dt);
      this.lean += (0.28 + 0.1 * Math.sin(t * 2.2) - this.lean) * (1 - Math.exp(-1.6 * dt)); this.bank += (-0.42 - this.bank) * (1 - Math.exp(-1.1 * dt)); this.nose += (0.26 - this.nose) * (1 - Math.exp(-2 * dt));
    } else {
      const s = z.s0 + 1.7; this.handle.set(z.x, cableAt(z, s) - 0.27, o - s);
      this.lean = 0.02 * Math.sin(t * 1.3); this.nose = 0.03 + 0.015 * Math.sin(t * 0.9); this.bank = 0.02 * Math.sin(t * 1.1 + 1);
    }
    if (!this.fresh) { this.was.value.copy(this.now); this.ropeWas.value.copy(this.ropeNow); }
    this.q.setFromAxisAngle(this.e.set(1, 0, 0), -this.lean); this.ropeNow.compose(this.handle, this.q, this.one);
    this.e.set(0, ROPE, 0).applyQuaternion(this.q).add(this.handle);
    this.now.makeTranslation(this.e).multiply(this.m.makeRotationZ(this.bank)).multiply(this.m.makeRotationX(-this.nose));
    if (this.fresh) { this.was.value.copy(this.now); this.ropeWas.value.copy(this.ropeNow); this.fresh = false; }
    for (const m of [this.body, this.rotor, this.tail]) m.matrix.copy(this.now);
    this.ropes.matrix.copy(this.ropeNow);
    const far = Math.hypot(this.e.x - view.x, this.e.y - view.y, this.e.z - (o - view.s));
    this.loud = Math.max(0, 1 - far / 75);
    if (!this.free && !held) this.loud = Math.max(this.loud, 0.021);
  }

  /** `clear`: nothing tall stands in its way. */
  private flyBy(view: View, r: Runner, o: number, dt: number, clear: boolean) {
    this.loud = 0;
    if (this.pass < 0) {
      this.wait -= dt;
      if (this.wait > 0 || !clear || r.mode === 'car' || r.mode === 'dead') return;
      this.pass = 0; this.fresh = true; this.side = Math.random() < 0.5 ? -1 : 1; this.from = view.s - 62; this.high = view.y + 7.2 + 2 * Math.random();
    }
    this.pass += dt;
    const t = this.pass, fast = Math.max(9, r.vs) + 25, on = (p: number) => ({ x: this.side * (15 - 9.5 * p - 0.9 * p * p), y: this.high + 0.55 * (p - 2.4) ** 2, s: this.from + fast * p });
    if (t > 8) { this.pass = -1; this.wait = 32 + 40 * Math.random(); return; }
    const a = on(t), b = on(t + 0.05);
    if (!this.fresh) this.was.value.copy(this.now);
    this.now.makeTranslation(a.x, a.y, o - a.s).multiply(this.m.makeRotationY(-Math.atan2(b.x - a.x, b.s - a.s))).multiply(this.m.makeRotationZ(this.side * (0.3 + 0.05 * Math.sin(t * 2)))).multiply(this.m.makeRotationX(-0.2));
    if (this.fresh) { this.was.value.copy(this.now); this.fresh = false; }
    for (const m of [this.body, this.rotor, this.tail]) { m.visible = true; m.matrix.copy(this.now); }
    this.loud = Math.max(0, 1 - Math.hypot(a.x - view.x, a.y - view.y, a.s - view.s) / 75) * 0.85;
  }
}
