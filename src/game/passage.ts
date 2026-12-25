import { BufferAttribute, BufferGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Euler, Vector3, type Material, type Scene } from 'three/webgpu';
import { TUNNEL, type Course } from '../sim/course';
import { LAYERS, type ForestArt } from '../forest/art';
import { hanging } from '../forest/grow';
import { barkMatter, leafMatter, plantMatter } from '../forest/matter';
import { chance } from '../forest/shape';
import type { Art } from './assets';
import { lampHere } from './lamps';
import { layer } from './layers';
import { Surface, T3, bend, grey, noise, photo, shared, stillVelocity, type N, grain } from './surface';
import { sky } from './weather';
const { abs, attribute, cameraViewMatrix, cos, exp, float, fract, max, min, mix, positionGeometry, positionLocal, positionWorld, smoothstep, step, texture, uniform, varying, vec2, vec3 } = T3;

/** Metres of the passage. All lengths in here count from its mouth. */
export const LONG = TUNNEL.b - TUNNEL.a;
const TURN = TUNNEL.turn - TUNNEL.a, HALF = TUNNEL.half + 0.06, HIGH = TUNNEL.high + 0.05;
/** The change begins so far ahead of the eyes, and takes so many metres of running. */
export const LEAD = 17, REACH = 13;
const ease = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** The passage one has come through, or the one that leads away from here. */
const near = (course: Course, s: number) => (course.entry && s < course.entry.s + TUNNEL.b + 75 ? course.entry : course.exit);
/** How much of a place is forest in the end, on the way into the forest or out of it. */
const goal = (u: number, toWild: boolean) => (toWild ? ease(2, 34, u) : 1 - ease(22, 54, u));
/** How far the change has come at `u` when the eyes are at `eye`, 0 to 1. It hangs on nothing but the way: who stops, stops it. */
export const came = (u: number, eye: number) => ease(0, REACH, eye + LEAD - u);
/** How much of the place at `u` is forest now. */
export const wildAt = (u: number, eye: number, toWild: boolean) => { const was = toWild ? 0 : 1; return was + (goal(u, toWild) - was) * came(u, eye); };

const floorY = uniform(0), front = uniform(-1e3), toWild = uniform(1), base = uniform(0), gone = uniform(0), shut = uniform(0);
const along = (): N => base.sub(positionWorld.z);
const cameN = (u: N): N => smoothstep(0, REACH, front.sub(u)), goalN = (u: N): N => mix(smoothstep(22, 54, u).oneMinus(), smoothstep(2, 34, u), toWild);
const stateN = (u: N): N => mix(toWild.oneMinus(), goalN(u), cameN(u));
/** How far it has opened to the sky. */
const openN = (u: N): N => mix(smoothstep(46, 72, u), smoothstep(26, 66, u), toWild).mul(cameN(u.add(1)));
/** Little light comes in: from both ends and from wherever it is open. */
const lightN = (u: N): N => float(0.95).add(exp(u.max(0).div(-7)).mul(0.8)).add(exp(float(LONG).sub(u).max(0).div(-9)).mul(0.9)).add(smoothstep(18, 58, u).mul(smoothstep(30, 56, front)).mul(0.9)).min(1);
/** The strip lights: they die where the forest comes, and come on again behind it. */
const lampN = (u: N): N => { const k = stateN(u), beat = noise(vec2(shared.time.mul(3.1), u.div(5.2).floor().mul(0.37))).x; return smoothstep(0.34, 0.03, k).mul(mix(float(1), step(0.42, beat), smoothstep(0, 0.05, k))).mul(openN(u).mul(mix(0.45, 1, toWild)).oneMinus()); };
const poolN = (u: N): N => lampN(u).mul(cos(u.div(5.2).sub(0.5).mul(Math.PI * 2)).mul(0.55).add(0.95));
/** A breath of light runs along with the change, where stone and leaf meet. */
const seamN = (u: N): N => { const c = cameN(u); return c.mul(c.oneMinus()).mul(4).mul(smoothstep(0, 0.12, abs(goalN(u).sub(toWild.oneMinus())))); };
/** The same light on everything near it. */
const glowN = (u: N): N => exp(abs(u.sub(front).add(6)).div(-6)).mul(smoothstep(LONG * 0.8, LONG * 0.55, u)).mul(smoothstep(-2, 8, front));
const SEAM = vec3(0.5, 1.0, 0.5), LIGHT = vec3(1, 0.96, 0.88);
/** Eyes that are used to the night see the same lamp brighter. */
const eyesN: N = float(1.05).div(sky.exposure.max(0.6)).min(1.8);

/** The inside of the passage once round from the left foot over the ceiling to the right one: cast concrete, or grown rock. */
const RING = 40;
function rect(k: number, out: Vector3) {
  const c = 0.4, legs = [HIGH - c, c * 1.4142, 2 * (HALF - c), c * 1.4142, HIGH - c], all = legs.reduce((a, b) => a + b); let d = k * all;
  const at = [[-HALF, 0], [-HALF, HIGH - c], [-HALF + c, HIGH], [HALF - c, HIGH], [HALF, HIGH - c], [HALF, 0]];
  for (let i = 0; i < 5; i++) { if (d <= legs[i] || i === 4) { const t = Math.min(1, d / legs[i]); return out.set(at[i][0] + (at[i + 1][0] - at[i][0]) * t, at[i][1] + (at[i + 1][1] - at[i][1]) * t, 0); } d -= legs[i]; }
  return out;
}
/** The grown shape: an arch. `more` metres outside of it. */
function arch(k: number, out: Vector3, more = 0) {
  const a = Math.PI * (1 - k), c = Math.cos(a), s = Math.sin(a), p = 2 / 2.9;
  return out.set((HALF + 0.12 + more) * Math.sign(c) * Math.abs(c) ** p, (HIGH + 0.1 + more) * Math.max(0, s) ** p, 0);
}

function geometry(p: number[], index: number[], more: Record<string, [number[], number]>) {
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  for (const [name, [list, size]] of Object.entries(more)) g.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
  g.setIndex(index); return g;
}

/** Walls and ceiling, with the frames of concrete that stand every few metres. `wild` is where a point goes when the forest has it. */
function shell() {
  const p: number[] = [], wild: number[] = [], n: number[] = [], lie: number[] = [], rib: number[] = [], index: number[] = [], a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), rows = Math.round(LONG / 0.32);
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= RING; j++) {
    const u = (i / rows) * LONG, k = j / RING, e = 0.004; rect(k, a); rect(Math.max(0, k - e), b); rect(Math.min(1, k + e), c).sub(b).normalize(); arch(k, d);
    const q = 0.24 * (0.5 + 0.5 * Math.sin(u * 0.9 + k * 9) * Math.sin(u * 0.37 + k * 21 + 2)) + 0.12 * chance(Math.round(u * 1.5), j); arch(k, b, q * Math.min(1, 6 * Math.min(k, 1 - k) + 0.3));
    if (!j || j === RING) a.y = b.y = -0.3;
    p.push(a.x, a.y, -u); wild.push(b.x, b.y, -u + 0.12 * (chance(i, j + 50) - 0.5)); n.push(c.y, -c.x, 0); lie.push(u, k * 12.6); rib.push(0);
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < RING; j++) { const o = i * (RING + 1) + j, s = o + RING + 1; index.push(o, s, o + 1, o + 1, s, s + 1); }
  // Frames and window sills: blocks that draw back into the wall when the forest comes, and push out of it when the town does.
  const box = (x0: number, x1: number, y0: number, y1: number, u0: number, u1: number, ox: number, oy: number) => {
    for (const [nx, ny, nz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const o = p.length / 3, r = nx ? [0, 1, 0] : [1, 0, 0], t = nz ? [0, 1, 0] : [0, 0, 1];
      for (const [f, g] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const w = [0, 1, 2].map((i) => [nx, ny, nz][i] + r[i] * f + t[i] * g), x = w[0] > 0 ? x1 : x0, y = w[1] > 0 ? y1 : y0, u = w[2] > 0 ? u0 : u1;
        p.push(x, y, -u); wild.push(x + ox * 2, y + oy * 2, -u); n.push(nx, ny, nz); lie.push(nx || ny ? u : x + 3, nx || nz ? y : x + 5); rib.push(1);
      }
      const flip = r[1] * t[2] - r[2] * t[1] ? r[1] * t[2] * nx : r[2] * t[0] - r[0] * t[2] ? -r[0] * t[2] * ny : r[0] * t[1] * nz;
      if (flip > 0) index.push(o, o + 1, o + 2, o, o + 2, o + 3); else index.push(o, o + 2, o + 1, o, o + 3, o + 2);
    }
  };
  for (let u = 2.6; u < LONG + 0.4; u += 5.2) {
    const h = Math.min(LONG, u);
    for (const s of [-1, 1]) box(s < 0 ? -HALF - 0.5 : HALF - 0.16, s < 0 ? -HALF + 0.16 : HALF + 0.5, 0, HIGH + 0.3, h - 0.24, h + 0.24, s * 0.75, 0);
    box(-HALF - 0.5, HALF + 0.5, HIGH - 0.3, HIGH + 0.35, h - 0.2, h + 0.2, 0, 0.8);
  }
  for (const s of [-1, 1]) for (const [y0, y1] of [[0.84, 0.98], [3.3, 3.46]]) box(s < 0 ? -HALF - 0.42 : HALF - 0.05, s < 0 ? -HALF + 0.05 : HALF + 0.42, y0, y1, 54.8, LONG, s * 0.6, 0);
  return geometry(p, index, { wild: [wild, 3], normal: [n, 3], lie: [lie, 2], rib: [rib, 1] });
}

/** Tubes along bent paths that grow from their foot to their tip: `core` is the middle of the tube, `grow` how far along it is, and when. */
function tubes(list: { path: Vector3[]; thick: number; when: number; sides: number; tip: number }[]) {
  const p: number[] = [], n: number[] = [], uv: number[] = [], look: number[] = [], core: number[] = [], grow: number[] = [], index: number[] = [];
  for (const { path, thick, when, sides, tip } of list) {
    const first = p.length / 3, last = path.length - 1; let side = new Vector3(0, 0, 1), long = 0;
    path.forEach((c, k) => {
      const t = k / last, way = path[Math.min(last, k + 1)].clone().sub(path[Math.max(0, k - 1)]).normalize(); if (k) long += c.distanceTo(path[k - 1]); side = side.addScaledVector(way, -side.dot(way)).normalize(); const out = new Vector3().crossVectors(way, side);
      const r0 = thick * (1 - (1 - tip) * t) * (1 + 0.7 * Math.exp(-t * 18));
      for (let j = 0; j <= sides; j++) { const a = (j / sides) * 6.2832, r = r0 * (1 + 0.12 * Math.sin(a * 2 + long * 2.3 + when * 9) + 0.08 * Math.sin(a * 3 + long * 5)), d = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(out, Math.sin(a)); p.push(c.x + d.x * r, c.y + d.y * r, c.z + d.z * r); n.push(d.x, d.y, d.z); uv.push((j / sides) * Math.max(1, Math.round(thick * 5)), long / 1.5); look.push(0.92, 0, 0, 1); core.push(c.x, c.y, c.z); grow.push(t, when); }
    });
    for (let k = 0; k < last; k++) for (let j = 0; j < sides; j++) { const a = first + k * (sides + 1) + j, b = a + 1, c = a + sides + 1, d = c + 1; index.push(a, b, d, a, d, c); }
  }
  return geometry(p, index, { normal: [n, 3], uv: [uv, 2], look: [look, 4], core: [core, 3], grow: [grow, 2] });
}
const bows: { u: number; at: (t: number) => Vector3 }[] = [];
function roots() {
  const list: Parameters<typeof tubes>[0] = [], rnd = (i: number, k: number) => chance(i * 1.37 + 3, k + 11);
  for (let i = 0; i < 84; i++) {
    const r = (k: number) => rnd(i, k), thick = 0.03 + 0.1 * r(1) ** 2, u = 3 + (LONG - 6) * ((i + r(2)) / 84), left = r(3) < 0.5, over = 0.22 + 0.72 * r(4), drift = (r(5) - 0.5) * 5, path: Vector3[] = [], steps = 12 + Math.round(16 * over);
    for (let k = 0; k <= steps; k++) { const t = k / steps, q = over * t, p = arch(left ? q : 1 - q, new Vector3(), 0.1 - thick * 0.6 - 0.12 * Math.sin(t * 3.1) * r(6)); p.z = -(u + drift * t + 0.28 * Math.sin(t * 9 + i) + 0.12 * Math.sin(t * 23 + i * 2)); p.y -= k ? 0 : 0.25; path.push(p); }
    list.push({ path, thick, when: r(7) * 0.55, sides: thick > 0.07 ? 8 : 6, tip: 0.2 });
  }
  // Young trees that bend over the way from both sides where the passage opens.
  let i = 0; for (let u = 48; u < LONG + 3; u += 2.7 + 0.8 * rnd(i, 60)) {
    const r = (k: number) => rnd(i + 200, k), s = i++ % 2 ? 1 : -1, wide = HALF + 0.55 + 0.5 * r(1), tall = 5 + 0.9 * r(2), lean = (r(3) - 0.5) * 2.4;
    const at = (t: number) => { const w = t * (1.95 + 0.4 * r(4)); return new Vector3(s * (wide * Math.cos(w) + 0.16 * Math.sin(t * 7 + i)), tall * Math.sin(Math.min(w, 1.75)) ** 0.8 - 0.3 + 0.14 * Math.sin(t * 11 + i), -(u + lean * t * t + 0.22 * Math.sin(t * 6 + i))); };
    list.push({ path: Array.from({ length: 27 }, (_, k) => at(k / 26)), thick: 0.17 + 0.09 * r(5), when: 0.25 * r(6), sides: 9, tip: 0.3 }); bows.push({ u, at });
  }
  return tubes(list);
}

/** What the passage between town and forest looks like: its concrete breaks open and the forest grows in, step by step with the runner; or the other way round. */
export class Passage {
  private group = new Group(); private gates: Mesh[] = [];
  /** 0 in the town, 1 in the forest, for light and sound. */
  blend = 0;

  constructor(scene: Scene, art: Art, wood: ForestArt) {
    this.group.name = 'passage'; this.group.visible = false; scene.add(this.group);
    const add = (g: BufferGeometry, m: Material, shadow: 'large' | 'small' | null) => { const o = new Mesh(g, m); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = !!shadow; if (shadow) layer(o, shadow); this.group.add(o); return o; };
    const body = shell(), wall = wallMatter(art, wood); add(body, wall, null);
    // Light would seep through a wall that throws its shadow on itself: a hull a little outside of it, which no eye sees, throws the shadow.
    const hull = new Surface({ side: DoubleSide }), out = attribute('normal', 'vec3').mul(-0.42); hull.positionNode = (wall.positionNode as N).add(out).sub(vec3(0, step(positionGeometry.y, -0.2).mul(0.2), 0)); hull.maskNode = (wall.maskNode as N).and(varying(attribute('rib', 'float')).lessThan(0.5)); hull.colorNode = vec3(0);
    const o = add(body, hull, 'large'); o.layers.disable(0); o.name = 'hull'; add(new PlaneGeometry(2 * HALF + 0.7, LONG - 0.4, 14, 260).rotateX(-Math.PI / 2).translate(0, 0, -LONG / 2 + 0.2), floorMatter(art, wood), null);
    const bark = barkMatter(wood, true), core = attribute('core', 'vec3'), grow = attribute('grow', 'vec2'), g = smoothstep(grow.y, grow.y.add(0.42), stateN(core.z.negate())).mul(1.2);
    bark.positionNode = core.add(positionLocal.sub(core).mul(smoothstep(grow.x.sub(0.01), grow.x.add(0.2), g))); shade(bark); add(roots(), bark, 'large');
    this.plants(wood); this.crumbs(art);
    // Bright mist hides where it leads until the other world is there, and then where it came from.
    for (const end of [0, 1]) { const m = new Surface(), k = end ? gone.oneMinus() : shut; m.colorNode = vec3(0); m.roughnessNode = float(1); m.emissiveNode = sky.air.mul(1.15).add(sky.hazeFlat.mul(sky.flat).mul(0.5)).add(sky.ahead.mul(0.5)).mul(end ? 1 : mix(0.5, 0.09, sky.lights).mul(mix(0.45, 1.15, smoothstep(0, HIGH, positionGeometry.y)))).mul(end ? 1 : noise(positionGeometry.xy.div(7).add(3)).x.mul(0.7).add(0.65)); m.maskNode = k.greaterThan(grain); m.side = DoubleSide; m.mrtNode = stillVelocity(); const o = add(new PlaneGeometry(2 * HALF + 0.8, HIGH + 0.8).translate(0, HIGH / 2, end ? -LONG + 0.4 : 0.25), m, null); this.gates.push(o); }
  }

  /** Leaves, ferns and hanging plants. Each grows out of its foot. */
  private plants(wood: ForestArt) {
    const m4 = new Matrix4(), q = new Quaternion(), e = new Euler(), k = new Vector3(), always = float(1).greaterThan(0);
    const many = (shape: BufferGeometry, m: Material & { positionNode: N }, list: { at: Vector3; turn: [number, number, number]; size: [number, number, number]; when: number }[], shadow: 'large' | 'small' | null) => {
      const g = shape.clone(), foot = new Float32Array(list.length * 4), o = new InstancedMesh(g, m, list.length);
      list.forEach((t, i) => { o.setMatrixAt(i, m4.compose(t.at, q.setFromEuler(e.set(...t.turn)), k.set(...t.size))); foot.set([t.at.x, t.at.y, t.at.z, t.when], i * 4); });
      g.setAttribute('foot', new InstancedBufferAttribute(foot, 4)); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = !!shadow; if (shadow) layer(o, shadow); this.group.add(o);
    };
    const growing = (m: Surface) => { const foot = attribute('foot', 'vec4'), s = smoothstep(foot.w, foot.w.add(0.34), stateN(foot.z.negate())); m.positionNode = foot.xyz.add((m.positionNode as N).sub(foot.xyz).mul(s)); shade(m); return m as Surface & { positionNode: N }; };
    const leaf = growing(leafMatter(wood, always)), fern = growing(plantMatter(wood, always)), r = (i: number, n: number) => chance(i * 1.71 + 9, n + 33);
    many(wood.shapes.get('bush0_leaf')!, leaf, Array.from({ length: 190 }, (_, i) => {
      const b = bows[i % bows.length], t = 0.36 + 0.62 * r(i, 1), at = b.at(t), big = 0.5 + 0.5 * r(i, 2); at.x += (r(i, 3) - 0.5) * 1.1; at.y += -0.35 + 0.8 * r(i, 4); at.z += (r(i, 5) - 0.5) * 2; if (at.y < 3.6) at.y = 3.6;
      return { at, turn: [(r(i, 6) - 0.5) * 0.9, r(i, 7) * 6.28, (r(i, 8) - 0.5) * 0.9], size: [big, big * 0.8, big], when: 0.3 + 0.3 * r(i, 9) };
    }), 'large');
    // Ivy sits flat on walls and ceiling.
    many(wood.shapes.get('bush1_leaf')!, leaf, Array.from({ length: 170 }, (_, i) => {
      const u = 5 + (LONG - 26) * ((i + r(i, 11)) / 170), w = 0.1 + 0.8 * r(i, 12), at = arch(w, new Vector3(), 0.05), big = 0.24 + 0.3 * r(i, 13) ** 2; at.z = -u; return { at, turn: [0, r(i, 14) * 1.2 - 0.6, Math.PI * (0.5 - w) + Math.PI + (r(i, 15) - 0.5) * 0.6], size: [big, big * 0.55, big], when: 0.25 + 0.4 * r(i, 16) };
    }), null);
    many(hanging(), leaf, Array.from({ length: 74 }, (_, i) => {
      const u = 8 + (LONG - 8) * ((i + r(i, 21)) / 74), x = (r(i, 22) - 0.5) * 4.6, mid = Math.abs(x) < 1, at = new Vector3(x, HIGH + (u > 60 ? 0.35 : 0) - 0.35 * (Math.abs(x) / 2.3) ** 3, -u); return { at, turn: [0, r(i, 23) * 6.28, 0], size: [0.8 + 0.5 * r(i, 24), mid ? 0.4 + 0.8 * r(i, 25) : 0.8 + 1.7 * r(i, 25), 1], when: 0.35 + 0.3 * r(i, 26) };
    }), 'small');
    for (const [name, n, from, size, seed] of [['fern0', 92, 1.95, 0.62, 40], ['fern2', 60, 1.7, 0.6, 60], ['grass0', 60, 1.6, 0.7, 80]] as const) many(wood.shapes.get(name)!, fern, Array.from({ length: n }, (_, i) => {
      const u = 4 + (LONG - 3) * ((i + r(i, seed)) / n), side = r(i, seed + 1) < 0.5 ? -1 : 1, big = size * (0.6 + 0.8 * r(i, seed + 2)); return { at: new Vector3(side * (from + (2.6 - from) * r(i, seed + 3)), 0, -u), turn: [0, r(i, seed + 4) * 6.28, 0], size: [big, big, big], when: 0.3 + 0.35 * r(i, seed + 5) };
    }), 'small');
  }

  /** Pieces of concrete that break out of the ceiling and fall, or rise from the floor and find their place again. */
  private crumbs(art: Art) {
    const n = 420, g = new IcosahedronGeometry(1, 0), foot = new Float32Array(n * 4), m = new Surface(), o = new InstancedMesh(g, m, n), m4 = new Matrix4(), q = new Quaternion(), e = new Euler(), k = new Vector3();
    for (let i = 0; i < n; i++) {
      const r = (j: number) => chance(i * 2.13, j + 90), w = 0.14 + 0.72 * r(1), at = arch(w, new Vector3(), -0.12), size = 0.016 + 0.075 * r(2) ** 4; at.z = -(4 + 78 * ((i + r(3)) / n));
      o.setMatrixAt(i, m4.compose(at, q.setFromEuler(e.set(r(4) * 6, r(5) * 6, r(6) * 6)), k.set(size * (1 + r(7)), size * 0.7, size * (0.7 + r(8) * 0.6)))); foot.set([at.x, at.y, at.z, r(9)], i * 4);
    }
    g.setAttribute('foot', new InstancedBufferAttribute(foot, 4));
    const f = attribute('foot', 'vec4'), u = f.z.negate(), c = cameN(u.add(f.w.mul(3))), t = mix(c.oneMinus(), c, toWild).mul(1.25).sub(f.w.mul(0.2)).max(0), y = f.y.sub(t.mul(t).mul(4.9)).max(0.03), stays = mix(smoothstep(0.98, 0.8, c), smoothstep(0.02, 0.1, c), toWild), out = f.x.sign().mul(f.y.sub(y)).mul(0.12);
    m.positionNode = positionLocal.sub(f.xyz).mul(stays).add(vec3(f.x.add(out).clamp(-2.6, 2.6), y, f.z));
    const lie = varying(positionGeometry); m.colorNode = photo(art.maps.plaster, lie.xy.add(varying(f.w).mul(3)), 1).color.mul(0.5); m.roughnessNode = float(0.95); m.metalnessNode = float(0); m.mrtNode = stillVelocity(); shade(m);
    o.frustumCulled = false; o.receiveShadow = true; this.group.add(o);
  }

  showAll() { this.group.visible = true; }
  /** `eye` is where the eyes are on the course. `crossed`: the world one comes into is already there. */
  update(course: Course, eye: number, originS: number) {
    const at = near(course, eye), begins = at ? at.s + TUNNEL.a : 0, u = eye - begins, here = !!at && u > -190 && u < LONG + 70; this.group.visible = here; if (!here) { this.blend = course.map === 'forest' ? 1 : 0; return; }
    const wild = (course.map === 'forest') === (at === course.entry), crossed = at === course.entry; this.group.position.set(0, at.y, originS - begins); this.group.updateMatrixWorld();
    base.value = originS - begins; floorY.value = at.y; toWild.value = wild ? 1 : 0; front.value = u + LEAD; gone.value = crossed ? ease(TURN, TURN + 9, u) : 0; shut.value = crossed ? 1 : ease(3, TURN - 1, u); this.gates[0].visible = crossed || u > 3; // closed behind the back before the worlds change
    this.gates[1].visible = !crossed || u < TURN + 9;
    const way = ease(TURN, 72, u); this.blend = wild ? way : 1 - way;
  }
  /** Metres behind its mouth, or -1 when nobody is in it. */
  way(course: Course, s: number) { const at = near(course, s), u = at ? s - at.s - TUNNEL.a : -1; return u > LONG ? -1 : u; }
  /** How deep in it the eyes are: 1 under its ceiling, 0 outside. */
  inside(course: Course, eye: number) { const at = near(course, eye); if (!at) return 0; const u = eye - at.s - TUNNEL.a; const wild = (course.map === 'forest') === (at === course.entry); return ease(-1, 4, u) * (1 - (wild ? ease(20, 44, u) : ease(76, 100, u))); }
  /** How much of the floor here is soil; -1 outside of the passage. */
  soil(course: Course, s: number) { const at = near(course, s); if (!at) return -1; const u = s - at.s - TUNNEL.a; return u < 0 || u > LONG ? -1 : wildAt(u, s, (course.map === 'forest') === (at === course.entry)); }
  /** The light of the strip lights on the runner. */
  lamp(course: Course, s: number) { const k = this.soil(course, s); return k < 0 || !this.inside(course, s) ? 0 : 0.22 * this.inside(course, s) + Math.max(0, 1 - k * 3) * (0.5 + 0.25 * Math.cos((s - near(course, s)!.s - TUNNEL.a) / 5.2 * 6.283 - 3.14)); }
}

/** Puts a material into the half dark of the passage, with the light that runs along. */
function shade(m: Surface) {
  const u = along(), dim = lightN(u); if (m.aoNode) m.aoNode = (m.aoNode as N).mul(dim); else m.aoNode = dim;
  const c = m.colorNode as N; m.emissiveNode = (m.emissiveNode ? (m.emissiveNode as N).mul(dim.mul(0.8).add(0.2)) : c.mul(lampHere())).add(c.mul(eyesN).mul(LIGHT.mul(poolN(u)).add(mix(SEAM, vec3(1, 0.95, 0.8), 0.45).mul(glowN(u)).mul(1.1)).add(SEAM.mul(seamN(u)).mul(0.35))));
}

function concrete(art: Art, lie: N, rib: N) {
  const s = photo(art.maps.plaster, lie, 2.4), spots = noise(lie.div(11)), runs = noise(vec2(lie.x.div(2.6), lie.y.div(30))), q = abs(fract(lie.div(vec2(2.6, 1.8))).sub(0.5)).mul(vec2(2.6, 1.8)), seam = smoothstep(0.022, 0.006, min(float(1.3).sub(q.x), float(0.9).sub(q.y))).mul(rib.oneMinus()), hole = smoothstep(0.024, 0.017, vec2(q.x.sub(0.8), q.y.sub(0.5)).length()).mul(rib.oneMinus());
  return { color: vec3(grey(s.color)).mul(vec3(0.5, 0.505, 0.5)).mul(mix(0.62, 1.08, spots.x.mul(0.5).add(runs.y.mul(0.5)))).mul(max(seam, hole).mul(0.6).oneMinus()), rough: s.rough, normal: s.normal.mul(0.8), ao: max(seam, hole).mul(0.5).oneMinus() };
}
/** Where the forest has got hold of a surface: it comes in patches that spread, with a sharp torn edge. */
const taken = (st: N, lie: N, edge: number): { k: N; rim: N } => { const n = noise(lie.div(4.7)).x.mul(0.5).add(noise(lie.div(1.3)).y.mul(0.32)).add(noise(lie.div(0.37)).z.mul(0.18)), d = st.mul(1.3).sub(0.15).sub(n); return { k: smoothstep(-edge, edge, d), rim: smoothstep(0.045, 0.0, abs(d.add(0.012))) }; };

function wallMatter(art: Art, wood: ForestArt) {
  const m = new Surface({ side: DoubleSide }), wild = attribute('wild', 'vec3'), rib = varying(attribute('rib', 'float')), lie = varying(attribute('lie', 'vec2')), n0 = varying(attribute('normal', 'vec3')).normalize(), at = positionGeometry.z.negate(), st = stateN(at), u = along(), k0 = smoothstep(0.12, 0.8, st);
  m.positionNode = mix(positionGeometry, wild, k0);
  const { k, rim } = taken(stateN(u), lie, 0.025), c = concrete(art, lie, rib), g = wood.ground;
  // Rock and earth, and moss that lies on them.
  const rock = { color: texture(g.color, lie.div(2.7)).depth(LAYERS.rock), detail: texture(g.detail, lie.div(2.7)).depth(LAYERS.rock) }, soft = noise(lie.div(2.1)), patch = noise(lie.div(9)), moss = smoothstep(0.34, 0.62, soft.x.mul(0.5).add(patch.y.mul(0.5)).add(rock.detail.b.sub(0.7).mul(0.4)));
  const pad = texture(g.color, lie.div(1.7)).depth(LAYERS.moss).rgb, green = mix(vec3(0.05, 0.068, 0.014), vec3(0.125, 0.155, 0.03), soft.w.mul(0.6).add(patch.w.mul(0.4))).mul(0.45).add(pad.mul(vec3(0.4, 0.56, 0.3)).mul(mix(0.35, 1, soft.y))), dark = mix(vec3(grey(rock.color.rgb)), rock.color.rgb, 0.55).mul(vec3(0.6, 0.6, 0.54)).mul(mix(0.55, 1.15, patch.x));
  const crack = rim.mul(k.oneMinus()).mul(0.7), color = mix(c.color.mul(crack.oneMinus()), mix(dark, green, moss.mul(0.85)), k); m.colorNode = color;
  m.roughnessNode = mix(c.rough, mix(rock.detail.a, float(0.96), moss), k); m.metalnessNode = float(0); m.aoNode = mix(c.ao, rock.detail.b.mul(0.7).add(0.3), k);
  const nw = n0, tu = vec3(nw.z.abs(), 0, nw.z.abs().sub(1)).normalize(), tv = vec3(nw.y.negate(), nw.x.add(1e-4), 0).normalize(), xy = mix(c.normal, rock.detail.xy.mul(2).sub(1).mul(moss.mul(0.5).oneMinus()).mul(1.3).add(soft.zw.sub(0.5).mul(moss)).add(patch.zw.sub(0.5).mul(0.7)), k), face = T3.faceDirection;
  m.normalNode = cameraViewMatrix.transformDirection(nw.add(tu.mul(xy.x)).add(tv.mul(xy.y)).normalize().mul(face));
  shade(m);
  // Strip lights in the ceiling.
  const strip = smoothstep(0.085, 0.07, abs(positionWorld.x)).mul(step(abs(fract(u.div(5.2)).sub(0.5)).mul(5.2), 1.05)).mul(step(4.1, positionWorld.y.sub(floorY))).mul(rib.oneMinus()).mul(k.oneMinus());
  m.emissiveNode = (m.emissiveNode as N).add(LIGHT.mul(strip).mul(lampN(u)).mul(5).add(SEAM.mul(rim).mul(seamN(u)).mul(0.85)).mul(eyesN));
  // It opens: into the forest hole by hole until nothing is left; into the town as rows of windows.
  const o = openN(u), hole = noise(lie.div(6.3)).y.mul(0.6).add(noise(lie.div(1.7)).x.mul(0.4)), win = max(abs(fract(u.div(5.2)).sub(0.5)).mul(5.2).div(2.36), abs(positionWorld.y.sub(floorY).sub(2.14)).div(1.17)), sky0 = max(abs(fract(u.div(5.2)).sub(0.5)).mul(5.2).div(1.9), abs(positionWorld.x).div(1.25)), high = step(3.6, positionWorld.y.sub(floorY));
  const town = mix(win, sky0, high).greaterThan(smoothstep(0.05, 0.6, o)), closed = toWild.greaterThan(0.5).select(hole.mul(0.98).add(0.01).greaterThan(o.mul(1.04)), town), whole = k0.lessThan(0.75).and(toWild.lessThan(0.5).or(o.lessThan(0.5)));
  m.maskNode = rib.greaterThan(0.5).select(whole, closed); m.mrtNode = stillVelocity(); return m;
}

function floorMatter(art: Art, wood: ForestArt) {
  const m = new Surface(), u = along(), lie = vec2(positionWorld.x, u), g = wood.ground, ax = abs(positionWorld.x), { k, rim } = taken(stateN(u).add(smoothstep(1, 2.7, ax).mul(0.12)), lie.add(17), 0.03);
  m.positionNode = positionLocal.add(vec3(0, noise(vec2(positionGeometry.x, positionGeometry.z).div(6)).x.mul(0.03).mul(stateN(positionGeometry.z.negate())).add(0.015).sub(smoothstep(2.6, 3.1, abs(positionGeometry.x)).mul(0.14).mul(stateN(positionGeometry.z.negate()))), 0));
  const get = (l: number, p: N) => ({ color: texture(g.color, p).depth(l), detail: texture(g.detail, p).depth(l) }), mud = get(LAYERS.mud, lie.div(2)), moss = get(LAYERS.moss, lie.div(3)), wide = noise(lie.div(13)), fine = noise(lie.div(1.6)), side = smoothstep(1.1, 2.3, ax.add(fine.x.sub(0.5).mul(1.1)));
  const earth = mix(vec3(grey(mud.color.rgb)), mud.color.rgb, 0.72).mul(vec3(0.78, 0.7, 0.6)).mul(mix(0.65, 1.05, wide.z)), soil = mix(earth, moss.color.rgb.mul(vec3(0.42, 0.62, 0.4)), side);
  const s = photo(art.maps.pavers, lie, 2.6), worn = noise(lie.div(7)), slab = vec3(grey(s.color)).mul(vec3(0.62, 0.62, 0.61)).mul(mix(0.6, 1, worn.x));
  m.colorNode = mix(slab.mul(rim.mul(k.oneMinus()).mul(0.75).oneMinus()), soil, k); m.roughnessNode = mix(mix(s.rough, float(0.42), smoothstep(0.6, 0.8, worn.y).mul(0.7)), mix(mud.detail.a, float(0.95), side), k); m.metalnessNode = float(0); m.aoNode = mix(s.ao, mix(mud.detail.b, moss.detail.b, side), k).mul(smoothstep(2.9, 1.9, ax).mul(0.45).add(0.55));
  m.normalNode = bend(mix(s.normal.mul(0.7), mix(mud.detail.xy, moss.detail.xy, side).mul(2).sub(1), k), { t: vec3(1, 0, 0), b: vec3(0, 0, -1) }, vec3(0, 1, 0)); shade(m); m.emissiveNode = (m.emissiveNode as N).add(SEAM.mul(rim).mul(seamN(u)).mul(0.4).mul(eyesN));
  // At its end it comes apart, and the ground of the other world lies under it.
  m.maskNode = noise(lie.div(2.6)).x.mul(0.6).add(noise(lie.div(0.7)).y.mul(0.4)).greaterThan(smoothstep(LONG - 10, LONG - 1.5, u).mul(cameN(u)).mul(1.02)); m.mrtNode = stillVelocity(); return m;
}
