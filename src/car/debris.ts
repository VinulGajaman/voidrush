import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type Object3D } from 'three/webgpu';
import { layer } from '../game/layers';
import { Surface, T3, noise, stillVelocity } from '../game/surface';
import { sky } from '../game/weather';
import { roadLight } from './light';
import { surrounded } from './mirror';
import { HALF, type Road } from './road';
const { attribute, float, mix, normalWorld, positionGeometry, positionWorld, smoothstep, step, uv, varying, vec2, vec3 } = T3;
const { abs, max, min, sin, random, hypot, sign, exp } = Math;

interface Part { on: boolean; kind: number; p: Vector3; v: Vector3; w: Vector3; q: Quaternion; size: Vector3; flat: number; still: number; sounds: number }
const MANY = [14, 6, 60];
const m = new Matrix4(), dq = new Quaternion(), up = new Vector3(), axis = new Vector3();

/** A torn piece of sheet metal: bent over and with a ragged edge. */
function sheet(nx: number, nz: number, bow: number, rag: number, seed: number) {
  const g = new PlaneGeometry(1, 1, nx, nz).rotateX(-Math.PI / 2), p = g.attributes.position; const r = (k: number) => { const v = sin(k * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v) - 0.5; };
  for (let i = 0; i < p.count; i++) {
    // A bumper is a hollow shell that wraps round the end of the car.
    const x = p.getX(i), z = p.getZ(i), edge = max(abs(x), abs(z)) > 0.49 ? 1 : 0, crease = abs(x * 0.8 + z * 0.6 - 0.08) * 0.9 + abs(z - x * 0.5 + 0.2) * 0.35;
    p.setXYZ(i, x * (1 + edge * rag * r(i)), bow * (0.25 - x * x) + crease * bow + (seed === 2 ? 0.9 * (0.25 - z * z) + 0.12 * r(i + 50) : 0), z * (1 + edge * rag * r(i + 99)));
  }
  const flat = g.toNonIndexed(); flat.computeVertexNormals(); return flat;
}

/** What breaks off a car in a crash: pieces of the body, bumpers, and plastic. They fly, hit the road, slide and come to rest. */
export class Debris {
  private meshes: InstancedMesh[]; private tints: InstancedBufferAttribute[]; private parts: Part[][]; private next = [0, 0, 0];
  constructor(parent: Object3D) {
    const paint = new Surface({ side: DoubleSide }), tint = varying(attribute('tint', 'vec4')), at = varying(positionGeometry), out = step(0, varying(attribute('normal', 'vec3')).y.mul(T3.faceDirection)), worn = noise(at.xz.mul(1.3).add(tint.w.mul(7))), fine = noise(at.xz.mul(vec2(0.5, 9)).add(tint.w.mul(5))), edge = smoothstep(0.4, 0.5, T3.abs(at.x).max(T3.abs(at.z)).add(worn.w.sub(0.5).mul(0.08))), scar = smoothstep(0.8, 0.9, fine.w).mul(smoothstep(0.5, 0.62, worn.y)).max(edge.mul(0.85));
    // Outside is lacquer with scratches down to the steel, inside is raw dark metal.
    const tone = mix(vec3(0.05, 0.05, 0.052), mix(tint.xyz.mul(worn.z.mul(0.35).add(0.7)), vec3(0.13, 0.13, 0.128), scar), out); paint.colorNode = tone; paint.roughnessNode = mix(float(0.7), mix(float(0.24), 0.5, scar), out); paint.metalnessNode = mix(float(0.4), scar.mul(0.7), out);
    paint.emissiveNode = tone.mul(roadLight(positionWorld, normalWorld).add(sky.air.mul(0.04))); (paint as any).envNode = surrounded();
    const shapes = [sheet(5, 4, 0.5, 0.16, 1), sheet(18, 6, 0.7, 0.05, 2), sheet(2, 2, 0.5, 0.7, 3)];
    this.meshes = shapes.map((g, i) => { const o = new InstancedMesh(g, paint, MANY[i]); o.instanceMatrix.setUsage(DynamicDrawUsage); g.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(MANY[i] * 4), 4)); o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.count = 0; layer(o, 'small'); parent.add(o); return o; });
    this.tints = shapes.map((g) => g.attributes.tint as InstancedBufferAttribute);
    this.parts = MANY.map((n, kind) => Array.from({ length: n }, () => ({ on: false, kind, p: new Vector3(), v: new Vector3(), w: new Vector3(), q: new Quaternion(), size: new Vector3(), flat: 0, still: 0, sounds: 0 })));
  }
  showAll() { for (const o of this.meshes) { o.count = 1; o.visible = true; o.setMatrixAt(0, m.identity()); } }
  clear() { for (const l of this.parts) for (const p of l) p.on = false; for (const o of this.meshes) { o.count = 0; o.visible = false; } }

  /** `kind` 0 is a piece of the body, 1 a bumper, 2 a bit of plastic. */
  throw(kind: 0 | 1 | 2, x: number, y: number, z: number, vx: number, vy: number, vz: number, tint: Color, black = false) {
    const i = this.next[kind]++ % MANY[kind], o = this.parts[kind][i], r = random; o.on = true; o.still = 0; o.p.set(x, y, z); o.v.set(vx, vy, vz); o.w.set((r() - 0.5) * (kind === 2 ? 26 : 10), (r() - 0.5) * 8, (r() - 0.5) * (kind === 2 ? 26 : 10)); o.q.set(r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    if (kind === 0) o.size.set(0.3 + 0.4 * r(), 0.22, 0.24 + 0.3 * r()); else if (kind === 1) o.size.set(1.1 + 0.4 * r(), 0.3, 0.3 + 0.1 * r()), o.w.multiplyScalar(0.45); else { const k = 0.03 + 0.08 * r() * r(); o.size.set(k * (0.6 + r()), k, k); }
    if (black) this.tints[kind].setXYZW(i, 0.012, 0.012, 0.013, r()); else this.tints[kind].setXYZW(i, tint.r, tint.g, tint.b, r()); this.tints[kind].needsUpdate = true;
  }

  step(dt: number, road: Road, near: number) {
    this.parts.forEach((list, kind) => {
      const o = this.meshes[kind]; let last = 0;
      list.forEach((p, i) => {
        if (p.on && -p.p.z < near - 60) p.on = false;
        if (!p.on) { o.setMatrixAt(i, m.makeScale(0, 0, 0)); return; } last = i + 1;
        if (p.still < 0.4 && dt > 0) {
          const s = -p.p.z, open = road.open(s) || abs(p.p.x - road.x(s)) > HALF + 0.6;
          // Light, flat things are held back by the air much more than a car.
          const v = p.v.length(), hold = exp(-(kind === 2 ? 0.55 : 0.35) * dt * (0.3 + v * 0.06)); p.v.multiplyScalar(hold); p.v.y -= 9.81 * dt; p.p.addScaledVector(p.v, dt);
          const spin = p.w.length(); if (spin > 1e-3) p.q.premultiply(dq.setFromAxisAngle(axis.copy(p.w).divideScalar(spin), spin * dt)).normalize();
          up.set(0, 1, 0).applyQuaternion(p.q); const rest = 0.02 + 0.5 * hypot(1 - up.y * up.y) ** 0.5 * min(p.size.x, p.size.z) + 0.04 * p.size.y, floor = open ? -Infinity : road.height(p.p.x, s) + rest;
          if (p.p.y < floor && p.p.y > floor - 2) {
            p.p.y = floor; const hit = -p.v.y; if (hit > 0.7) { p.v.y = hit * 0.28; p.w.x += (random() - 0.5) * hit * 5; p.w.z += (random() - 0.5) * hit * 5; p.w.y += (random() - 0.5) * hit * 3; } else p.v.y = 0;
            const flat = hypot(p.v.x, p.v.z), k = max(0, 1 - ((4.4 * dt) / max(flat, 1e-3)) * (hit > 0.7 ? 6 : 1)); p.v.x *= k; p.v.z *= k; p.w.multiplyScalar(exp(-5 * dt));
            // It falls over onto its flat side, because that is where it rests.
            axis.set(0, up.y < 0 ? -1 : 1, 0); axis.crossVectors(up, axis.clone()); p.w.addScaledVector(axis, 60 * dt);
            if (flat < 0.15 && spin < 0.4) p.still += dt;
          }
          const out = p.p.x - road.x(s); if (!open && abs(out) > HALF - 0.1 && p.p.y < floor + 0.95 && sign(out) === sign(p.v.x)) { p.p.x = road.x(s) + sign(out) * (HALF - 0.1); p.v.x *= -0.35; }
          if (p.p.y < road.y(s) - 40) p.on = false;
        }
        o.setMatrixAt(i, m.compose(p.p, p.q, p.size));
      });
      o.count = last; o.visible = last > 0; if (last) o.instanceMatrix.needsUpdate = true;
    });
  }
}

const SPOTS = 700;
/** Black lines that sliding tyres leave on the road. */
export class Marks {
  private mesh: Mesh; private at: BufferAttribute; private dark: BufferAttribute; private next = 0; private last = new Map<object, { x: number; z: number; d: number }>();
  constructor(parent: Object3D) {
    const g = new BufferGeometry(), index: number[] = [], side = new Float32Array(SPOTS * 8); this.at = new BufferAttribute(new Float32Array(SPOTS * 12), 3); this.dark = new BufferAttribute(new Float32Array(SPOTS * 4), 1); this.at.setUsage(DynamicDrawUsage); this.dark.setUsage(DynamicDrawUsage);
    for (let i = 0; i < SPOTS; i++) { const o = i * 4; index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); side.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); }
    g.setAttribute('position', this.at); g.setAttribute('dark', this.dark); g.setAttribute('uv', new BufferAttribute(side, 2)); g.setAttribute('normal', new BufferAttribute(new Float32Array(SPOTS * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(index);
    const mat = new Surface({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, side: DoubleSide }), x = uv().x, grain = noise(vec2(positionWorld.x.mul(2.1), positionWorld.z.mul(0.35)));
    mat.colorNode = vec3(0.006); mat.roughnessNode = float(0.75); mat.opacityNode = varying(attribute('dark', 'float')).mul(smoothstep(0, 0.18, x)).mul(smoothstep(1, 0.82, x)).mul(grain.w.mul(0.5).add(0.5)); mat.mrtNode = stillVelocity();
    this.mesh = new Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.receiveShadow = true; layer(this.mesh, 'small'); parent.add(this.mesh);
  }
  clear() { (this.dark.array as Float32Array).fill(0); this.dark.needsUpdate = true; this.last.clear(); }
  /** A wheel slides at this place. `k` is how much rubber it leaves. */
  draw(wheel: object, road: Road, x: number, z: number, k: number, wide = 0.24) {
    const was = this.last.get(wheel); if (k < 0.08) { this.last.delete(wheel); return; } if (!was) { this.last.set(wheel, { x, z, d: k }); return; }
    const dx = x - was.x, dz = z - was.z, l = hypot(dx, dz); if (l < 0.35) return; if (l > 4) { this.last.set(wheel, { x, z, d: k }); return; }
    // A tyre that slides sideways draws a broad line.
    const nx = (-dz / l) * wide * 0.5, nz = (dx / l) * wide * 0.5, i = this.next; this.next = (i + 1) % SPOTS; const put = (n: number, px: number, pz: number) => this.at.setXYZ(i * 4 + n, px, road.height(px, -pz) + 0.012, pz);
    put(0, was.x - nx, was.z - nz); put(1, was.x + nx, was.z + nz); put(2, x - nx, z - nz); put(3, x + nx, z + nz); for (let n = 0; n < 4; n++) this.dark.setX(i * 4 + n, n < 2 ? was.d : k); this.at.needsUpdate = this.dark.needsUpdate = true; was.x = x; was.z = z; was.d = k;
  }
}
