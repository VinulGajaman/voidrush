import { quads } from '../game/quads';
import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import type { Course } from '../sim/course';
import type { View } from '../game/camera';
import { Surface, T3, noise, shared, stillVelocity, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import { chance } from './shape';
const { abs, attribute, cameraWorldMatrix, cross, dot, float, floor, mix, mod, normalize, positionGeometry, positionWorld, pow, saturate, sin, smoothstep, step, uniform, uv, varying, vec2, vec3, vec4 } = T3;

const BIRDS = 26, CIRCLING = 7;
interface Bird { p: Vector3; v: Vector3; rest: number; size: number; turn: number }

/** What lives and drifts in the forest: birds, falling leaves, dust in the light, fireflies at night, and beams of light between the trees. */
export class Life {
  readonly group = new Group();
  private birds: InstancedMesh; private flap: InstancedBufferAttribute; private all: Bird[] = []; private low = uniform(0);
  private m = new Matrix4(); private q = new Quaternion(); private k = new Vector3(); private ahead = new Vector3(0, 0, -1); private to = new Vector3(); private n = 0; private side = new Vector3(); private up = new Vector3();
  /** Called with side and nearness when a bird calls. */
  onCall: (pan: number, near: number) => void = () => {};

  constructor(parent: Group) {
    const g = bird(); this.flap = new InstancedBufferAttribute(new Float32Array(BIRDS * 2), 2); this.flap.setUsage(DynamicDrawUsage); g.setAttribute('flap', this.flap);
    const m = new Surface({ side: DoubleSide }), wing = attribute('wing', 'float'), beat = attribute('flap', 'vec2'), p = positionGeometry, lift = sin(beat.x.sub(abs(wing).mul(0.9))).mul(0.85).mul(beat.y).add(0.12).mul(abs(wing));
    m.positionNode = vec3(p.x.mul(abs(lift).mul(0.25).oneMinus()), p.y.add(lift.mul(0.55)), p.z); m.colorNode = mix(vec3(0.028, 0.026, 0.026), vec3(0.2, 0.17, 0.14), smoothstep(0.02, -0.06, p.y)); m.roughnessNode = float(0.8); m.metalnessNode = float(0); m.mrtNode = stillVelocity();
    this.birds = new InstancedMesh(g, m, BIRDS); this.birds.frustumCulled = false; this.birds.castShadow = false; this.birds.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < BIRDS; i++) this.all.push({ p: new Vector3(0, -1e4, 0), v: new Vector3(1, 0, 0), rest: i < CIRCLING ? -1 : 0.6 * i, size: i < CIRCLING ? 1.25 : 0.3 + 0.16 * chance(i, 2), turn: 0 });
    this.group.add(this.birds, falling(), floating(), beams(this.low)); this.group.name = 'life'; parent.add(this.group);
  }
  reset() { for (const [i, b] of this.all.entries()) { b.p.set(0, -1e4, 0); b.rest = i < CIRCLING ? -1 : 0.5 * i; } }
  shift(by: number) { for (const b of this.all) b.p.z += by; }

  update(course: Course, view: View, originS: number, t: number, dt: number) {
    const z = originS - view.s, ground = course.boxes.find((b) => b.look === 'floor' && b.s1 > view.s)?.y1 ?? 0, dark = sky.lights.value > 0.5, wet = sky.rain.value;
    this.low.value = Math.abs(ground - this.low.value) > 12 ? ground : this.low.value + (ground - this.low.value) * Math.min(1, dt * 1.2);
    for (const [i, b] of this.all.entries()) {
      const r = (k: number) => chance(this.n * 0.37 + i, k);
      if (i < CIRCLING) {
        // Ravens high above the trees, round and round, drifting along with the way.
        if (b.p.y < -1e3 || b.p.z > z + 90) { this.n++; b.p.set((r(1) - 0.5) * 60, ground + 27 + 16 * r(2), z - 60 - 170 * r(3)); b.v.set(7, 0, 0); b.turn = (0.24 + 0.2 * r(4)) * (r(5) < 0.5 ? 1 : -1); }
        b.v.applyAxisAngle(Y, b.turn * dt); b.v.y = 0.8 * Math.sin(t * 0.4 + i); b.p.addScaledVector(b.v, dt);
        const work = Math.max(0, Math.sin(t * 0.55 + i * 2.1)); this.flap.setXY(i, (this.flap.getX(i) + dt * 9) % (Math.PI * 200), 0.12 + 0.85 * work);
      } else if (b.rest > 0) {
        b.rest -= dt * (dark || wet > 0.5 ? 0.12 : 1); if (b.rest > 0) { b.p.y = -1e4; } else {
          // Small birds come out of the ferns or the branches beside the trail, often two or three together, and cross it.
          this.n++; const mate = this.all[i - 1], with2 = i % 3 !== 0 && i - 1 >= CIRCLING && mate.rest <= 0 && mate.p.z < z - 12, side = r(1) < 0.5 ? 1 : -1, high = r(2) < 0.45;
          if (with2) { b.p.copy(mate.p).add(this.to.set(r(3) - 0.5, r(4) - 0.3, r(5) + 0.6)); b.v.copy(mate.v); } else { b.p.set(side * (7 + 7 * r(3)), ground + (high ? 5 + 5 * r(4) : 0.5), z - 22 - 30 * r(5)); b.v.set(-side * (5 + 3 * r(6)), high ? 0.3 : 3.4, -(3 + 5 * r(7))); }
          b.turn = (r(8) - 0.5) * 0.5; if (Math.abs(b.p.z - z) < 60 && !dark) this.onCall(Math.max(-0.9, Math.min(0.9, b.p.x / 12)), 0.6 + 0.4 * r(9));
        }
      } else {
        // They beat their wings a few times, fold them and drop a little, again and again.
        const bout = fractional(t * 1.35 + i * 0.37) < 0.62; b.v.applyAxisAngle(Y, b.turn * dt); const wish = bout ? 1.9 : -1.6; b.v.y += (wish - b.v.y) * Math.min(1, dt * 3.4); b.p.addScaledVector(b.v, dt);
        this.flap.setXY(i, (this.flap.getX(i) + dt * 52) % (Math.PI * 200), bout ? 1 : 0.06);
        if (Math.abs(b.p.x) > 34 || b.p.z > z + 8 || b.p.y > ground + 26) b.rest = 2 + 9 * r(10);
      }
      this.to.copy(b.v).normalize(); const bank = b.turn * (i < CIRCLING ? 1.6 : 0.8);
      this.side.crossVectors(this.to, Y).normalize().applyAxisAngle(this.to, bank); this.up.crossVectors(this.side, this.to); this.m.makeBasis(this.side, this.up, this.ahead.copy(this.to).negate()); this.q.setFromRotationMatrix(this.m);
      this.birds.setMatrixAt(i, this.m.compose(b.p, this.q, this.k.setScalar(b.size)));
    }
    this.birds.instanceMatrix.needsUpdate = this.flap.needsUpdate = true;
  }
}
const Y = new Vector3(0, 1, 0), fractional = (x: number) => x - Math.floor(x);

/** A bird one metre wide that flies to -z. `wing` is 0 at the body and ±1 at the tips. */
export function bird() {
  const p: number[] = [], w: number[] = [], index: number[] = [], add = (x: number, y: number, z: number, k = 0) => { p.push(x, y, z); w.push(k); return w.length - 1; };
  const rings: [number, number, number][] = [[-0.36, 0.004, 0.02], [-0.3, 0.035, 0.022], [-0.22, 0.05, 0.02], [-0.06, 0.075, 0], [0.1, 0.055, -0.004], [0.24, 0.02, 0.006]], six = 6;
  for (const [z, r, y] of rings) for (let k = 0; k < six; k++) { const a = (k / six) * 6.2832; add(Math.cos(a) * r, y + Math.sin(a) * r * 0.9, z); }
  for (let r = 0; r + 1 < rings.length; r++) for (let k = 0; k < six; k++) { const a = r * six + k, b = r * six + ((k + 1) % six); index.push(a, a + six, b, b, a + six, b + six); }
  const t0 = add(-0.015, 0.008, 0.2), t1 = add(0.015, 0.008, 0.2), t2 = add(-0.075, 0.006, 0.42), t3 = add(0.075, 0.006, 0.42); index.push(t0, t2, t1, t1, t2, t3);
  for (const s of [-1, 1]) {
    const row: [number, number, number][] = [[0.03, -0.13, 0.09], [0.2, -0.18, 0.09], [0.36, -0.14, 0.08], [0.5, 0.0, 0.05]], ids = row.map(([x, a, b]) => [add(x * s, 0.03, a, (s * x) / 0.5), add(x * s, 0.026, b, (s * x) / 0.5)]);
    for (let k = 0; k < 3; k++) index.push(ids[k][0], ids[k][1], ids[k + 1][0], ids[k + 1][0], ids[k][1], ids[k + 1][1]);
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('wing', new BufferAttribute(new Float32Array(w), 1)); g.setIndex(index); g.computeVertexNormals(); return g;
}

const many = (count: number, from: number) => {
  const g = quads();
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => chance(i * 1.37 + from, 8)), 4)); g.setAttribute('dice', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => chance(i * 2.11 + from, 9)), 4)); g.instanceCount = count; return g;
};
/** A place in a box that always lies round the eyes; whatever leaves it on one side comes in on the other. The box fits into the jump of the origin. */
const around = (at: N, box: N, middle: N): N => mod(at.sub(middle).add(box.mul(0.5)), box).sub(box.mul(0.5)).add(middle);

/** Leaves that sail down now and then. */
function falling() {
  const s = attribute('seed', 'vec4'), d = attribute('dice', 'vec4'), t = shared.time, box = vec3(26, 13, 24), swing = t.mul(mix(1.1, 2.1, d.x)).add(d.y.mul(40));
  const at = around(s.xyz.mul(box).add(vec3(sin(swing).mul(0.5).add(shared.wind.x.mul(t).mul(0.12)), t.mul(mix(0.55, 1.05, d.z)).negate().add(sin(swing.mul(2)).mul(0.1)), sin(swing.mul(0.7).add(2)).mul(0.5))), box, shared.eye.add(vec3(0, 2.5, -8)));
  const a = swing.add(1.4), b = t.mul(mix(0.8, 2.4, d.w)).add(s.w.mul(20)), e1 = normalize(vec3(sin(b), sin(a).mul(0.7), sin(b.add(1.5708)))), e2 = normalize(cross(e1, vec3(0.2, 1, 0.1))), size = mix(0.028, 0.062, s.w), q = positionGeometry;
  const m = new Surface({ side: DoubleSide }), v = uv().sub(0.5); m.positionNode = at.add(e1.mul(q.x.mul(size).mul(1.6))).add(e2.mul(q.y.mul(size)).mul(1)).add(cross(e1, e2).mul(abs(q.x).mul(size).mul(0.7)));
  m.maskNode = abs(v.y).lessThan(mix(0.5, 0, pow(abs(v.x).mul(2), 1.7))).and(at.distance(shared.eye).greaterThan(0.9)); m.colorNode = mix(vec3(0.24, 0.13, 0.03), vec3(0.17, 0.2, 0.04), step(0.45, varying(d.x))).mul(mix(0.7, 1.2, varying(s.w))); m.roughnessNode = float(0.7); m.metalnessNode = float(0);
  m.emissiveNode = (m.colorNode as N).mul(sky.even).mul(0.25); m.mrtNode = stillVelocity(); const mesh = new Mesh(many(64, 0), m); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; return mesh;
}

/** Dust and tiny insects that light up against the sun; when it is dark and dry some of them are fireflies. */
function floating() {
  const s = attribute('seed', 'vec4'), d = attribute('dice', 'vec4'), t = shared.time, box = vec3(16, 6, 24), fly = step(s.w, 0.3), a = t.mul(mix(0.3, 0.8, d.x));
  const at = around(s.xyz.mul(box).add(vec3(sin(a.add(d.y.mul(30))), sin(a.mul(1.3).add(d.z.mul(30))).mul(0.5), sin(a.mul(0.9).add(d.w.mul(30)))).mul(mix(0.5, 1.3, fly))).add(vec3(shared.wind.x, 0, shared.wind.y).mul(t.mul(0.08))), box, shared.eye.add(vec3(0, 0.8, -9)));
  const way = at.sub(shared.eye), far = way.length(), night = smoothstep(0.35, 0.9, sky.lights).mul(smoothstep(0.3, 0, sky.rain)), glow = smoothstep(0.25, 0.9, sin(t.mul(mix(0.9, 1.7, d.z)).add(d.w.mul(40)))).mul(fly).mul(night), size = far.mul(0.0011).max(mix(0.003, 0.0055, d.x)).add(glow.mul(far.mul(0.005).max(0.03)));
  const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz, m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: AdditiveBlending }), k = uv().sub(0.5).length();
  m.positionNode = at.add(right.mul(positionGeometry.x.mul(size).mul(2))).add(up.mul(positionGeometry.y.mul(size).mul(2)));
  const against = pow(saturate(dot(normalize(way), now.sun)), 4), dust = sky.beam.mul(against.mul(0.07).add(0.003)).mul(smoothstep(0.35, 0.65, noise(at.xz.sub(vec2(0, shared.origin)).div(17)).x)).mul(sky.rain.oneMinus()), spot = smoothstep(0.5, 0.05, k), core = smoothstep(0.16, 0.02, k);
  m.colorNode = varying(dust.mul(step(0.3, s.w))).mul(spot).add(vec3(0.62, 1, 0.16).mul(varying(glow)).mul(spot.mul(spot).mul(0.35).add(core.mul(9)))).mul(varying(smoothstep(mix(12, 21, fly), mix(7, 15, fly), far).mul(smoothstep(0.25, 0.8, far)))); m.mrtNode = stillVelocity();
  const mesh = new Mesh(many(210, 50), m); mesh.frustumCulled = false; mesh.renderOrder = 19; return mesh;
}

/** Beams of sunlight that come down through holes in the roof of leaves. */
function beams(low: N) {
  const s = attribute('seed', 'vec4'), d = attribute('dice', 'vec4'), t = shared.time, reach = 80, count = 16, z = mod(s.x.add(floor(s.w.mul(97))).mul(reach).add(shared.origin).sub(shared.eye.z).add(reach * 0.86), reach).sub(reach * 0.86).add(shared.eye.z);
  const foot = vec3(mix(-7.5, 7.5, d.x), low, z), sun = now.sun, long = float(27), at = foot.add(sun.mul(long.mul(0.5).div(1))), side = normalize(cross(sun, shared.eye.sub(at))), wide = mix(1.2, 3.6, pow(d.y, 1.6)), q = positionGeometry;
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: AdditiveBlending, side: DoubleSide }); m.positionNode = at.add(side.mul(q.x.mul(wide))).add(sun.mul(q.y.mul(long)));
  const way = positionWorld.sub(shared.eye), against = pow(saturate(dot(normalize(way), sun)), 2.5), u = uv().x, v = uv().y, streak = noise(vec2(u.mul(0.11).add(varying(d.z)), t.mul(0.006).add(varying(d.w)))).x, edge = pow(u.mul(u.oneMinus()).mul(4), 1.6), ends = pow(sin(v.mul(3.1416)), 1.5);
  const breath = sin(t.mul(0.31).add(varying(d.w).mul(20))).mul(0.3).add(0.7);
  m.colorNode = sky.beam.mul(against.mul(0.0065).add(0.0016)).mul(edge).mul(ends).mul(smoothstep(0.3, 0.7, streak).add(0.25)).mul(breath).mul(smoothstep(2.5, 9, way.length())).mul(smoothstep(48, 22, way.length())).mul(smoothstep(0.02, 0.2, sun.y)).mul(pow(sky.rain.oneMinus().max(0), 4)); m.mrtNode = stillVelocity();
  const mesh = new Mesh(many(count, 90), m); mesh.frustumCulled = false; mesh.renderOrder = 16; return mesh;
}
