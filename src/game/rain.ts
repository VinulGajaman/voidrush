import { quads } from './quads';
import { InstancedBufferAttribute, Mesh, MeshBasicNodeMaterial, Vector3, Vector4, type Scene } from 'three/webgpu';
import type { Course } from '../sim/course';
import { lampLight } from './lamps';
import { T3, shared, stillVelocity, type N } from './surface';
import { now, sky } from './weather';
import { covered } from '../car/light';
const { Fn, If, Loop, abs, attribute, cameraProjectionMatrix, cameraWorldMatrix, screenSize, screenUV, cross, float, floor, fract, mix, mod, normalize, positionGeometry, sin, smoothstep, step, uniform, uniformArray, uv, varying, vec2, vec3, vec4 } = T3;

const DROPS = 6500, SPLASHES = 520, FLOORS = 8, ROOMS = 4;
/** Box of falling drops round the eyes. Its depth divides the 240 m of an origin jump, so nothing ever jumps. */
const BOX = [22, 15, 24], FAR = 2.5;
/** Floors that rain falls on (near and far end, height, half width) and rooms it cannot reach (ends, floor, ceiling). */
const floors = Array.from({ length: FLOORS }, () => new Vector4(0, 0, -1e4, 0)), rooms = Array.from({ length: ROOMS }, () => new Vector4(1, 0, 0, 0));
const floorNodes: N = uniformArray(floors), roomNodes: N = uniformArray(rooms);
/** 1 under the open sky, 0 below a ceiling. */
const open: N = Fn(([p]: [N]) => {
  const k = float(1).toVar();
  Loop(ROOMS, ({ i }: { i: N }) => { const r = roomNodes.element(i); If(p.z.greaterThan(r.x).and(p.z.lessThan(r.y)).and(p.y.greaterThan(r.z)).and(p.y.lessThan(r.w)).and(abs(p.x).lessThan(9)), () => { k.assign(0); }); });
  return k;
});
const rnd = (v: N, k: number): N => fract(sin(v.mul(12.9898).add(k * 78.233)).mul(4375.5453));

/** Drops that fall past the eyes, and the small crowns they throw up where they land. Two draw calls, all of it worked out on the graphics card. */
export class Rain {
  private meshes: Mesh[] = [];
  /** How fast the eyes move: rain comes toward somebody who runs. */
  private pace = uniform(new Vector3());
  private last = new Vector3();
  /** 1 while the eyes are inside a car: no drop falls near them. */
  readonly cabin = uniform(0);

  constructor(scene: Scene) {
    const sprites = (count: number, m: MeshBasicNodeMaterial) => {
      const g = quads(), seed = new Float32Array(count * 4);
      let k = 17;
      for (let i = 0; i < seed.length; i++) { k = (k * 16807) % 2147483647; seed[i] = k / 2147483647; }
      g.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
      g.instanceCount = count;
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false; mesh.renderOrder = 22; mesh.visible = false;
      m.mrtNode = stillVelocity();
      scene.add(mesh); this.meshes.push(mesh);
    };
    const s = attribute('seed', 'vec4'), t = shared.time, eye = shared.eye, q = positionGeometry;
    const material = () => new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2 });

    // Two thirds fall close by, the others in a box two and a half times as big: together they give the rain depth.
    const wide = step(0.66, s.w), box = vec3(...BOX).mul(mix(1, FAR, wide)), middle = eye.add(vec3(0, 1, -5).mul(mix(1, FAR, wide)));
    const fall = vec3(shared.wind.x.mul(0.55), float(-8.6).sub(s.x.mul(1.6)), shared.wind.y.mul(0.55));
    const at = mod(s.xyz.mul(box).add(fall.mul(t)).sub(middle).add(box.mul(0.5)), box).sub(box.mul(0.5)).add(middle), d = at.distance(eye);
    // A drop is drawn as long as it moves past the eyes while the shutter is open.
    const seen = fall.sub(this.pace), way = normalize(seen), side = normalize(cross(way, eye.sub(at))), fine = d.mul(0.0014).max(0.0013),
      // Never thinner than a dot of the picture, or a streak falls apart into a row of dots; what it is wider it is paler.
      dot = d.mul(2.2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), width = fine.max(dot);
    const some = step(fract(s.w.mul(7.31)), sky.rain).mul(open(at)).mul(step(this.cabin.mul(3.4), d)).mul(covered.oneMinus());
    const drop = material();
    drop.positionNode = at.add(side.mul(q.x.mul(width).mul(some))).add(way.mul(q.y.mul(seen.length()).mul(mix(0.032, 0.042, wide)).mul(some)));
    // Where the way goes on the rain is thinner, so that one sees where to run.
    const ahead = screenUV.sub(vec2(0.5, 0.52)).mul(vec2(1.6, 1)).length(), clear = mix(0.5, 1, smoothstep(0.08, 0.4, ahead)), pale = varying(fine.div(width));
    const near = varying(d), glow = varying(lampLight(at, vec3(0), float(0.75)));
    drop.colorNode = sky.air.mul(vec3(1.7, 1.82, 1.95)).add(glow.mul(1.5)).add(vec3(0.9, 1, 1.2).mul(now.flash).mul(0.8));
    drop.opacityNode = smoothstep(0.5, 0.12, abs(uv().y.sub(0.5))).mul(smoothstep(0.5, 0.1, abs(uv().x.sub(0.5)))).mul(smoothstep(0.7, 1.8, near)).mul(smoothstep(34, 12, near)).mul(pale).mul(clear).mul(0.85);
    sprites(DROPS, drop);

    // Where a drop lands, a crown of finer drops stands up for a moment.
    const beat = t.div(0.26).add(s.x.mul(9)), turn = floor(beat), k = fract(beat), area = vec2(12, 16), centre = eye.xz.sub(vec2(0, 5.5));
    const spot = mod(vec2(rnd(s.y.add(turn.mod(97).mul(0.137)), 1), rnd(s.z.add(turn.mod(89).mul(0.173)), 2)).mul(area).sub(centre).add(area.mul(0.5)), area).sub(area.mul(0.5)).add(centre);
    const lies = Fn(() => {
      const y = float(-1e4).toVar();
      Loop(FLOORS, ({ i }: { i: N }) => { const f = floorNodes.element(i); If(spot.y.greaterThan(f.x).and(spot.y.lessThan(f.y)).and(abs(spot.x).lessThan(f.w)).and(f.z.lessThan(eye.y)), () => { y.assign(y.max(f.z)); }); });
      return y;
    })();
    const land = vec3(spot.x, lies, spot.y).toVar(), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
    const size = mix(0.02, 0.055, s.w).mul(k.mul(0.7).add(0.4)).mul(step(fract(s.w.mul(5.77)), sky.rain)).mul(open(land.add(vec3(0, 0.2, 0))));
    const crown = material(), u = uv().sub(vec2(0.5, 0)), far = varying(land.distance(eye)), age = varying(k), shine = varying(lampLight(land.add(vec3(0, 0.1, 0)), vec3(0, 1, 0), float(0.2)));
    crown.positionNode = land.add(right.mul(q.x.mul(size).mul(1.7))).add(vec3(0, q.y.add(0.5).mul(size), 0));
    const rim = smoothstep(0.16, 0.03, abs(u.length().sub(mix(0.12, 0.42, age)))), beads = smoothstep(0.1, 0.6, sin(u.x.mul(46)).mul(0.5).add(0.5));
    crown.colorNode = sky.air.mul(vec3(1.3, 1.4, 1.5)).add(shine.mul(0.8)).add(now.flash.mul(0.7));
    crown.opacityNode = rim.mul(beads.mul(0.6).add(0.4)).mul(float(1).sub(age).pow(0.8)).mul(smoothstep(12, 5, far)).mul(0.6);
    sprites(SPLASHES, crown);
  }

  showAll() { for (const m of this.meshes) m.visible = true; }

  /** Tells the drops where they land and where they cannot go. */
  place(course: Course, s: number, originS: number, more: readonly { s0: number; s1: number; y0: number; y1: number }[] = []) {
    let n = 0, r = 0;
    for (const b of more) if (b.s1 > s - 6 && b.s0 < s + 45 && r < ROOMS) rooms[r++].set(originS - b.s1, originS - b.s0, b.y0, b.y1);
    for (const b of course.boxes) {
      if (b.s1 < s - 6 || b.s0 > s + 45) continue;
      if (b.look === 'floor' && !b.room && !b.ramp && n < FLOORS) floors[n++].set(originS - b.s1, originS - b.s0, b.y1, b.x1 >= 5.5 ? 9 : Math.abs(b.x1));
      if (b.as === 'hollow' && b.look === 'beam' && r < ROOMS) rooms[r++].set(originS - b.s1, originS - b.s0, b.y0 - 3.4, b.y1 + 0.4);
      if ((b.as === 'cave' || b.pass) && b.look === 'ceiling' && r < ROOMS) rooms[r++].set(originS - b.s1, originS - b.s0, b.y0 - 4.6, b.y1 + 0.6);
      if (b.look === 'floor' && b.room && r < ROOMS) rooms[r++].set(originS - b.s1, originS - b.s0, b.y1 - 0.3, b.y1 + 4.9);
    }
    while (n < FLOORS) floors[n++].set(0, 0, -1e4, 0);
    while (r < ROOMS) rooms[r++].set(1, 0, 0, 0);
  }
  update(eye: Vector3, shift: number, dt: number) {
    const falls = sky.rain.value > 0.01;
    for (const m of this.meshes) m.visible = falls;
    if (dt <= 0) return;
    const v = this.last.sub(eye); v.z += shift; v.multiplyScalar(-1 / dt);
    // Not further than anybody can run or fall: a cut to another place is no movement.
    if (v.length() < 90) this.pace.value.lerp(v, 1 - Math.exp(-dt * 12));
    this.last.copy(eye);
  }
}
