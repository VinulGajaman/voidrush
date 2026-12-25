import { quads } from '../game/quads';
import { DynamicDrawUsage, InstancedBufferAttribute, Mesh, MeshBasicNodeMaterial, AdditiveBlending, type Object3D, type Vector3 } from 'three/webgpu';
import { T3, noise, shared, stillVelocity, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import { roadLight } from './light';
const { attribute, cameraViewMatrix, cameraProjectionMatrix, cross, exp, float, mix, modelWorldMatrix, normalize, positionGeometry, positionWorld, saturate, smoothstep, step, uv, varying, vec2, vec3, vec4 } = T3;
void cameraViewMatrix; void cameraProjectionMatrix;

/** The wind across the road, metres a second. */
export const gale = T3.uniform(0);

/** Many small flying things of one kind. The graphics card moves them; here they only get their start. */
class Swarm {
  private from: InstancedBufferAttribute; private way: InstancedBufferAttribute; private more: InstancedBufferAttribute; private next = 0; readonly mesh: Mesh;
  constructor(parent: Object3D, private many: number, material: (from: N, way: N, more: N) => MeshBasicNodeMaterial, order: number) {
    const g = quads();
    const make = (name: string) => { const a = new InstancedBufferAttribute(new Float32Array(many * 4), 4); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.from = make('start'); this.way = make('speed'); this.more = make('kind'); for (let i = 0; i < many; i++) this.from.setW(i, -99);
    g.instanceCount = many; this.mesh = new Mesh(g, material(attribute('start', 'vec4'), attribute('speed', 'vec4'), attribute('kind', 'vec4'))); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; parent.add(this.mesh);
  }
  /** Place, speed, how long it lives, and three numbers of its own. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, a = 0, b = Math.random(), c = 0) {
    const i = this.next; this.next = (i + 1) % this.many;
    this.from.setXYZW(i, x, y, z, shared.time.value as number); this.way.setXYZW(i, vx, vy, vz, life); this.more.setXYZW(i, a, b, c, 0);
    this.from.needsUpdate = this.way.needsUpdate = this.more.needsUpdate = true;
  }
  clear() { for (let i = 0; i < this.many; i++) this.from.setW(i, -99); this.from.needsUpdate = true; }
}

/** Sparks of steel on concrete: bright white-orange lines that fall and cool. */
const sparks = (from: N, way: N, more: N) => {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2, blending: AdditiveBlending });
  const age = shared.time.sub(from.w), k = age.div(way.w), on = step(0, age).mul(step(k, 1)), slow = exp(age.mul(-0.9));
  const p = from.xyz.add(way.xyz.mul(age).mul(slow)).sub(vec3(0, age.mul(age).mul(4.9), 0)), v = way.xyz.mul(slow).sub(vec3(0, age.mul(9.8), 0));
  // `more.z`: how fast the eyes move along, for the length of the line on the picture.
  const seen = v.add(vec3(0, 0, more.z)), dir = normalize(seen.add(vec3(0, 1e-4, 0))), eye = shared.eye.sub(modelWorldMatrix.mul(vec4(p, 1)).xyz), side = normalize(cross(dir, eye)), wide = float(0.007).add(eye.length().mul(0.0009)).mul(on);
  m.positionNode = p.add(side.mul(positionGeometry.x.mul(wide))).add(dir.mul(positionGeometry.y.mul(seen.length().mul(0.018).add(0.02)).mul(on)));
  const hot = varying(float(1).sub(k)), q = uv().sub(0.5).mul(2);
  m.colorNode = mix(vec3(1, 0.22, 0.03), vec3(1, 0.78, 0.45), hot).mul(hot.pow(1.5)).mul(9).mul(smoothstep(1, 0.1, q.x.abs())).mul(smoothstep(1, 0.3, q.y.abs())); m.opacityNode = float(1);
  m.mrtNode = stillVelocity(); return m;
};
/** Clouds: 0 smoke of tyres, 1 water torn up from the road, 2 dust of concrete, 3 dark smoke of a broken engine. */
const clouds = (from: N, way: N, more: N) => {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2 });
  const age = shared.time.sub(from.w), k = age.div(way.w), on = step(0, age).mul(step(k, 1)), kind = more.x, water = step(kind.sub(1).abs(), 0.5), dust = step(kind.sub(2).abs(), 0.5), dark = step(2.5, kind);
  const drag = mix(2.2, 1.1, water), p = from.xyz.add(way.xyz.mul(float(1).sub(exp(age.mul(drag.negate()))).div(drag))).add(vec3(0, mix(age.mul(0.35).mul(dark.mul(3).add(1)), age.mul(age).mul(-1.6), water), 0)).add(vec3(shared.wind.x, 0, shared.wind.y).mul(age).mul(0.12)).add(vec3(gale.mul(float(1).sub(exp(age.mul(-2.4)))).mul(age), 0, 0)).add(vec3(T3.sin(age.mul(9).add(more.y.mul(40))), T3.cos(age.mul(11).add(more.y.mul(23))).mul(0.5), 0).mul(k.mul(0.32)).mul(dark.oneMinus()));
  const size = mix(0.4, mix(2.6, 1.9, water), k.sqrt()).mul(more.y.mul(0.6).add(0.7)).mul(on).mul(more.z.max(0.2)), at = modelWorldMatrix.mul(vec4(p, 1)).xyz, eye = normalize(shared.eye.sub(at)), right = normalize(cross(vec3(0, 1, 0), eye)), up = cross(eye, right);
  m.positionNode = p.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
  const shade = varying(k), own = varying(more.y), q = uv().sub(0.5).mul(2), soft = smoothstep(1, 0.5, q.length()), puff = noise(uv().mul(0.16).add(vec2(own, own.mul(7.3))).add(vec2(shade.mul(0.03), 0))), fine = noise(uv().mul(0.5).add(own.mul(3.1)));
  const body = saturate(float(1).sub(q.length().mul(mix(1, 1.35, step(2.5, varying(kind))))).add(puff.y.sub(0.5).mul(mix(1.1, 1.9, step(2.5, varying(kind))))).add(fine.y.sub(0.5).mul(0.8))).mul(soft), lit = varying(roadLight(at, vec3(0, 1, 0))), kv = varying(kind), w = step(kv.sub(1).abs(), 0.5), d = step(kv.sub(2).abs(), 0.5), b = step(2.5, kv); void dust;
  // Thick in the middle and lit from where the sun stands: a puff has a bright and a dark side, and it thins out where it meets the ground.
  const seen = cameraViewMatrix.transformDirection(now.sun).xy, bulge = q.add(vec2(puff.z, fine.z).sub(0.5).mul(1.2)), lee = saturate(bulge.dot(seen).mul(0.55).add(0.5)), floorAt = varying(modelWorldMatrix.mul(vec4(from.xyz, 1)).y), high = smoothstep(-0.12, 0.5, positionWorld.y.sub(floorAt).add(puff.y.mul(0.25)));
  const tone = mix(mix(mix(vec3(0.62, 0.62, 0.64), vec3(0.72, 0.78, 0.84), w), vec3(0.5, 0.46, 0.4), d), vec3(0.05), b);
  m.colorNode = tone.mul(sky.air.mul(0.34).add(sky.beam.mul(lee.mul(lee)).mul(0.055)).add(lit.min(vec3(2.2)).mul(0.13))).mul(puff.x.mul(0.5).add(0.7));
  m.opacityNode = smoothstep(0, mix(mix(0.85, 0.6, w), 1.15, b), body).mul(high).mul(smoothstep(1, 0.3, shade)).mul(smoothstep(0, 0.06, shade)).mul(mix(mix(0.26, 0.3, w), 0.34, b)); m.mrtNode = stillVelocity(); return m;
};
/** Drops that fly: water thrown up by the tyres, and glass crumbs (`more.x` 1). */
const drops = (from: N, way: N, more: N) => {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2 });
  const age = shared.time.sub(from.w), k = age.div(way.w), on = step(0, age).mul(step(k, 1)), slow = exp(age.mul(-0.7)), p = from.xyz.add(way.xyz.mul(age).mul(slow)).sub(vec3(0, age.mul(age).mul(4.9), 0)).add(vec3(gale.mul(age).mul(age).mul(0.9).mul(more.x.oneMinus()), 0, 0)), v = way.xyz.mul(slow).sub(vec3(0, age.mul(9.8), more.z.negate()));
  const dir = normalize(v), eye = shared.eye.sub(modelWorldMatrix.mul(vec4(p, 1)).xyz), side = normalize(cross(dir, eye)), wide = more.y.mul(0.008).add(more.x.mul(0.006)).add(0.003).add(eye.length().mul(0.0004)).mul(on);
  m.positionNode = p.add(side.mul(positionGeometry.x.mul(wide))).add(dir.mul(positionGeometry.y.mul(wide).mul(v.length().mul(0.07).add(1).min(more.x.mul(3).add(5))))); const q = uv().sub(0.5).mul(2), glass = varying(more.x);
  m.colorNode = mix(vec3(0.55, 0.62, 0.68), vec3(1.6, 1.6, 1.5), smoothstep(0.6, 0, q.sub(vec2(-0.2, 0.3)).length())).mul(sky.air.max(0.14)).mul(glass.mul(0.8).add(1)); m.opacityNode = smoothstep(1, 0.5, q.length()).mul(smoothstep(1, 0.6, varying(k))).mul(glass.mul(0.4).add(0.45)); m.mrtNode = stillVelocity(); return m;
};

export class Effects {
  readonly sparks: Swarm; readonly clouds: Swarm; readonly drops: Swarm;
  constructor(parent: Object3D) { this.clouds = new Swarm(parent, 640, clouds, 19); this.drops = new Swarm(parent, 900, drops, 20); this.sparks = new Swarm(parent, 420, sparks, 21); }
  clear() { this.sparks.clear(); this.clouds.clear(); this.drops.clear(); }
  /** `v` is how fast what makes the sparks goes along. */
  strike(p: Vector3 | { x: number; y: number; z: number }, v: Vector3, k: number, side: number) {
    const n = Math.round(5 + 34 * k), rnd = Math.random;
    for (let i = 0; i < n; i++) this.sparks.add(p.x + 0.1 * (rnd() - 0.5), p.y + 0.2 * (rnd() - 0.5), p.z + (rnd() - 0.5) * 0.6, v.x * 0.5 + side * (1 + 5 * rnd()) + 2 * (rnd() - 0.5), 0.6 + 4.6 * rnd() * (0.5 + k), v.z * (0.35 + 0.6 * rnd()), 0.25 + 0.7 * rnd(), 0, rnd(), -v.z);
  }
}
