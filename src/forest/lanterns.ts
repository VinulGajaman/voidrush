import { CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, LatheGeometry, Matrix4, MeshBasicNodeMaterial, Quaternion, Vector2, Vector3 } from 'three/webgpu';
import type { Course } from '../sim/course';
import { WARM, lamps, lampsOf, type Lamp } from '../game/lamps';
import { layer } from '../game/layers';
import { Surface, T3, noise, shared } from '../game/surface';
import { sky } from '../game/weather';
import type { ForestArt } from './art';
import { trunk } from './grow';
import { barkMatter } from './matter';
import { chance, type Shape } from './shape';

const MAX = 12, ALONG = new Vector3(1, 0, 0), HANG = 2.72;

/** Old lanterns on leaning wooden posts beside the trail. They burn when it gets dark. */
export class Lanterns {
  private wood: InstancedMesh; private iron: InstancedMesh; private glass: InstancedMesh; private known = new WeakMap<object, Lamp[]>();
  private m = new Matrix4(); private p = new Vector3(); private q = new Quaternion(); private k = new Vector3();

  constructor(parent: Group, art: ForestArt, private shape: () => Shape | undefined) {
    const bark = barkMatter(art, true); bark.side = 2; const metal = new Surface(), hot = new MeshBasicNodeMaterial(), { float, vec3, uv, smoothstep, abs, sin, varying, positionWorld } = T3;
    metal.colorNode = vec3(0.03, 0.024, 0.02).mul(noise(uv().mul(0.7)).x.add(0.5)); metal.roughnessNode = float(0.55); metal.metalnessNode = float(0.7);
    // A flame behind milky glass: brightest low in the middle, never quite still.
    const flicker = varying(sin(shared.time.mul(9).add(positionWorld.x.mul(7))).mul(0.05).add(sin(shared.time.mul(5.3).add(positionWorld.x.mul(3))).mul(0.06)).add(1)), v = uv().y, flame = smoothstep(0.75, 0.1, abs(v.sub(0.36)).mul(1.5));
    hot.colorNode = T3.mix(vec3(0.05, 0.052, 0.05).mul(sky.even).mul(0.3), vec3(...WARM).mul(flame.mul(7).add(1.4)).mul(flicker), smoothstep(0.2, 0.8, sky.lights));
    const lathe = (at: [number, number][]) => new LatheGeometry(at.map(([x, y]) => new Vector2(x, y)), 8);
    const make = (g: InstancedMesh['geometry'], m: InstancedMesh['material'], n: number, name: string) => { const mesh = new InstancedMesh(g, m, n); mesh.instanceMatrix.setUsage(DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = m !== hot; mesh.receiveShadow = m !== hot; mesh.name = name; layer(mesh, 'body'); parent.add(mesh); return mesh; };
    this.wood = make(trunk(8, 6, 0.12), bark, MAX * 3, 'posts');
    this.iron = make(lathe([[0.006, 0.34], [0.012, 0.26], [0.05, 0.235], [0.125, 0.17], [0.13, 0.155], [0.085, 0.15], [0.085, 0.145], [0.001, 0.145], [0.001, -0.125], [0.085, -0.125], [0.1, -0.135], [0.1, -0.165], [0.03, -0.18], [0.001, -0.18]]), metal, MAX, 'lanterns');
    this.glass = make(new CylinderGeometry(0.075, 0.082, 0.275, 10, 1, true).translate(0, 0.01, 0), hot, MAX, 'flames');
  }

  wake(on: boolean) { lamps.of = on ? (course) => this.of(course) : lampsOf; }
  private of(course: Course): Lamp[] {
    let list = this.known.get(course.boxes); if (list) return list; const shape = this.shape(); if (!shape) return []; this.known.set(course.boxes, (list = []));
    const first = course.boxes[0]?.s0 ?? 0, last = Math.max(...course.boxes.map((b) => b.s1));
    for (let n = Math.ceil(first / 17); n * 17 < last; n++) for (const shift of [0, 2.5, 5, 7.5, 10]) {
      const s = n * 17 + shift, side = n % 2 ? 1 : -1, y = shape.top(s), x = side * 4.72;
      if (y === null || shape.top(s - 1.5) !== y || shape.top(s + 1.5) !== y || shape.caves.some((c) => s > c.a - 2 && s < c.b + 2)) continue;
      if (course.boxes.some((b) => b.look !== 'floor' && b.s0 < s + 0.8 && b.s1 > s - 0.8 && b.y1 > y + 0.1 && b.y0 < y + 3.6 && Math.max(b.x0 * side, b.x1 * side) > 4)) continue;
      list.push({ side, s, y, x, h: HANG - 0.05, k: 0.5 }); break;
    }
    return list;
  }

  update(course: Course, s: number, originS: number, dt: number) {
    void dt; const near = this.of(course).filter((l) => l.s > s - 8 && l.s < s + 150).slice(0, MAX), t = shared.time.value as number; let n = 0;
    const log = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) => { const way = this.k.set(bx - ax, by - ay, bz - az), l = way.length(); this.q.setFromUnitVectors(ALONG, way.divideScalar(l)); this.wood.setMatrixAt(n++, this.m.compose(this.p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), this.q, this.k.set(l, r, r))); };
    for (const [i, l] of near.entries()) {
      const z = originS - l.s, x = l.x!, foot = x + l.side * 1.25, r = chance(l.s, 3) - 0.5, tip = l.y + 3.2;
      log(foot, l.y - 0.4, z + 0.05, foot - l.side * 0.05, tip + 0.25, z + 0.12 * r, 0.16); log(foot + l.side * 0.18, tip - 0.06, z, x - l.side * 0.14, tip + 0.06, z, 0.1); log(foot, tip - 0.85, z, x + l.side * 0.55, tip, z, 0.07);
      // It hangs on its hook and swings a little in the wind.
      this.q.setFromAxisAngle(this.k.set(0, 0, 1), 0.05 * Math.sin(t * 1.7 + l.s) + 0.03 * Math.sin(t * 2.9)); this.m.compose(this.p.set(x, l.y + HANG, z), this.q, this.k.set(1, 1.1, 1)); this.iron.setMatrixAt(i, this.m); this.glass.setMatrixAt(i, this.m);
    }
    this.wood.count = n; this.iron.count = this.glass.count = near.length; for (const m of [this.wood, this.iron, this.glass]) { m.instanceMatrix.needsUpdate = true; m.visible = near.length > 0; }
  }
  showAll() { for (const m of [this.wood, this.iron, this.glass]) { m.count = Math.max(1, m.count); m.visible = true; } }
}
