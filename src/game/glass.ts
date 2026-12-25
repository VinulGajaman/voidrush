import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector3, type Scene } from 'three/webgpu';
import type { Pane } from '../sim/types';
import { Surface, T3, f1, noise, shared, stillVelocity, type N } from './surface';
import { sky } from './weather';
const { abs, attribute, cos, exp, float, mix, normalView, normalize, positionGeometry, positionViewDirection, positionWorld, saturate, sin, smoothstep, step, uniform, varying, vec2, vec3 } = T3;

type P = [number, number];
/** Distances from the point of impact at which cracks run round it. */
const RINGS = [0.05, 0.13, 0.23, 0.36, 0.53, 0.76, 1.05, 1.45, 2, 2.75, 3.8, 5.3, 7.6, 13], SPOKES = 13, THICK = 0.006, GRAVITY = 18;
const MOST = 30000;
/** The crumbs of a pane of safety glass: how many are drawn, how far one bounces, and how long they are worth looking at. */
const CRUMBS = 9000, HOP = 0.24, SEEN = 7;

const area = (c: readonly P[]) => { let a = 0; for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
/** Cuts off what lies beyond a straight line: keeps points with `side * p[axis] <= side * limit`. */
function cut(cell: P[], axis: 0 | 1, limit: number, side: 1 | -1): P[] {
  const out: P[] = [];
  cell.forEach((p, i) => {
    const q = cell[(i + 1) % cell.length], a = side * (limit - p[axis]), b = side * (limit - q[axis]);
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) { const k = a / (a - b); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
  });
  return out;
}

/**
 * Breaks a pane the way window glass breaks: long cracks run out from the impact, shorter ones run round it. The pieces fill the
 * whole pane without a gap. Sizes are seen from the impact, `edge` tells which pieces touch the frame.
 */
export function shatter(x0: number, x1: number, y0: number, y1: number, random: () => number = Math.random) {
  const spokes = Array.from({ length: SPOKES * 2 }, (_, i) => ((i + (i % 2 ? 0.5 : 0) + 0.75 * (random() - 0.5)) / (SPOKES * 2)) * 2 * Math.PI);
  const ring = RINGS.map((r) => spokes.map((a) => { const w = a + 0.07 * (random() - 0.5), d = r * (0.84 + 0.32 * random()); return [Math.cos(w) * d, Math.sin(w) * d] as P; }));
  const cells: P[][] = [], n = SPOKES * 2, fine = 5;
  cells.push(Array.from({ length: SPOKES }, (_, i) => ring[0][i * 2]));
  for (let k = 0; k + 1 < RINGS.length; k++) {
    if (k < fine) for (let i = 0; i < n; i += 2) {
      const cell = [ring[k][i], ring[k + 1][i], ring[k + 1][(i + 2) % n], ring[k][(i + 2) % n]];
      if (k + 1 === fine) cell.splice(2, 0, ring[k + 1][i + 1]);
      if (random() < 0.45) cells.push([cell[0], cell[1], cell[2]], [cell[0], ...cell.slice(2)]); else cells.push(cell);
    } else for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = ring[k][i], b = ring[k + 1][i], c = ring[k + 1][j], d = ring[k][j];
      if (random() < 0.4) cells.push([a, b, c], [a, c, d]); else if (random() < 0.4) cells.push([a, b, d], [b, c, d]); else cells.push([a, b, c, d]);
    }
  }
  const pieces: { shape: P[]; edge: boolean }[] = [];
  for (const cell of cells) {
    let c = cell;
    const before = c.length, inside = c.every((p) => p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1);
    if (!inside) { c = cut(c, 0, x1, 1); c = cut(c, 0, x0, -1); c = cut(c, 1, y1, 1); c = cut(c, 1, y0, -1); }
    if (c.length < 3) continue;
    const size = area(c);
    if (abs2(size) < 2e-5) continue;
    pieces.push({ shape: size < 0 ? [...c].reverse() : c, edge: !inside && before > 0 });
  }
  return pieces;
}
const abs2 = Math.abs;
/** One chip of glass, a crooked wedge with six sides, one unit big. */
function splinter() {
  const front = [[-0.5, -0.34], [0.22, -0.5], [0.5, 0.18], [-0.12, 0.5]], back = front.map(([x, y], i) => [x * (i % 2 ? 0.7 : 0.95), y * (i % 2 ? 0.95 : 0.72)]), at: number[] = [], tri = (...p: number[][]) => p.forEach((q) => at.push(...q));
  const f = front.map(([x, y]) => [x, y, 0.5]), b = back.map(([x, y]) => [x, y, -0.5]); tri(f[0], f[1], f[2], f[0], f[2], f[3], b[0], b[2], b[1], b[0], b[3], b[2]);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(f[i], b[i], b[j], f[i], b[j], f[j]); }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3)); g.computeVertexNormals(); return g;
}

/** Clear glass: almost nothing seen straight through, a mirror at a slant. */
export function clearGlass(m: Surface, dirt: N) {
  const slant = float(1).sub(saturate(abs(normalView.dot(positionViewDirection)))), shine = slant.pow(3.2).mul(0.85).add(0.1);
  m.colorNode = vec3(0.78, 0.9, 0.92); m.roughnessNode = f1(0.03); m.metalnessNode = f1(1);
  m.opacityNode = saturate(shine.add(dirt));
  m.mrtNode = stillVelocity();
  return shine;
}

/** The pieces of the pane that was broken last. */
export class Glass {
  private mesh: Mesh; private data: Record<'position' | 'normal' | 'home' | 'speed' | 'turn', BufferAttribute>;
  private at = uniform(new Vector3(0, -1e4, 0)); private from = uniform(0);
  private crumbs: Mesh; private bits: Record<'home' | 'speed' | 'turn', InstancedBufferAttribute>;

  constructor(scene: Scene) {
    const g = new BufferGeometry(), make = (name: string, size: number) => { const a = new BufferAttribute(new Float32Array(MOST * size), size); a.setUsage(DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.data = { position: make('position', 3), normal: make('normal', 3), home: make('home', 4), speed: make('speed', 4), turn: make('turn', 4) };
    const home = attribute('home', 'vec4'), v = attribute('speed', 'vec4'), spin = attribute('turn', 'vec4');
    // `home.w` is when the crack arrives, `speed.w` how long the piece falls. It turns so that it comes down flat.
    const age = shared.time.sub(this.from).sub(home.w).max(0), fall = age.min(v.w), after = age.sub(v.w).max(0);
    const a = spin.x.mul(fall), b = spin.y.mul(fall.add(float(1).sub(exp(after.mul(-7))).mul(0.06))), ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
    const round = (p: N) => { const y = p.y.mul(ca).sub(p.z.mul(sa)), z = p.y.mul(sa).add(p.z.mul(ca)); return vec3(p.x.mul(cb).add(z.mul(sb)), y, z.mul(cb).sub(p.x.mul(sb))); };
    const slide = float(1).sub(exp(after.mul(-7))).mul(0.11);
    const m = new Surface({ transparent: true, side: DoubleSide, depthWrite: false });
    m.positionNode = this.at.add(home.xyz).add(vec3(v.x, 0, v.z).mul(fall.add(slide))).add(vec3(0, v.y.mul(fall).sub(fall.mul(fall).mul(GRAVITY / 2)), 0)).add(round(positionGeometry));
    const facing = varying(normalize(round(attribute('normal', 'vec3'))));
    m.normalNode = normalize(T3.cameraViewMatrix.mul(T3.vec4(facing, 0)).xyz);
    // Window glass is clear. One sees a shard by what it does with the light: it shifts what lies behind it, mirrors the sky at a slant,
    // flashes for a moment as it tumbles, and its broken edge shows the green of the glass. Only where the body went through it is powder.
    const view = m.normalNode as N, slant = float(1).sub(saturate(abs(view.dot(positionViewDirection)))), rim = varying(spin.z), chance = varying(spin.w), place = varying(home.xy.add(positionGeometry.xy)), hit = place.length();
    const grain = noise(place.mul(3.1)), fine = noise(place.mul(11)), powder = saturate(smoothstep(0.34, 0.02, hit.add(grain.x.sub(0.5).mul(0.22))).mul(fine.w.mul(0.9).add(0.2))).mul(0.45).mul(rim.oneMinus()).toVar();
    const light = sky.air.max(0.12).add(shared.lamp.mul(0.5)), seen = T3.viewportSharedTexture(T3.screenUV.add(view.xy.mul(vec2(0.022, -0.034))).clamp(0.002, 0.998)).rgb;
    // The faces throw the light of the sky and the lamps into the eyes only when they stand just right.
    const glance = (x: number, y: number, z: number, sharp: number) => abs(facing.dot(normalize(vec3(x, y, z)))).pow(sharp), flash = glance(0.55, 0.45, 0.7, 70).add(glance(-0.35, 0.86, 0.37, 110)).mul(chance.mul(1.2).add(0.2));
    // The edge is broken like a shell: bright in one place, dark in the next.
    const shell = noise(place.mul(vec2(1.7, 2.1)).add(chance.mul(5))), edge = vec3(0.16, 0.34, 0.29).mul(shell.y.mul(1.1).add(0.12)).add(vec3(0.75, 0.92, 0.88).mul(smoothstep(0.45, 0.85, shell.w)).mul(0.34));
    m.colorNode = mix(vec3(0.015), vec3(0.6, 0.63, 0.64), powder); m.roughnessNode = mix(mix(0.04, 0.2, rim), 0.85, powder); m.metalnessNode = f1(0);
    m.emissiveNode = mix(seen.mul(vec3(0.93, 0.985, 0.965)).mul(slant.pow(3).mul(-0.5).add(1)), seen.mul(0.35).add(edge.mul(light)), rim).mul(powder.oneMinus())
      .add(vec3(0.62, 0.74, 0.82).mul(light).mul(slant.pow(4).mul(0.5))).add(vec3(1, 0.95, 0.86).mul(light).mul(flash).mul(1.5)).add(vec3(0.5, 0.54, 0.56).mul(light).mul(powder).mul(0.3));
    // Right before the eyes a shard would cover the whole picture.
    m.opacityNode = smoothstep(0.14, 0.5, varying(this.at.add(home.xyz).add(vec3(v.x, 0, v.z).mul(fall.add(slide))).add(vec3(0, v.y.mul(fall).sub(fall.mul(fall).mul(GRAVITY / 2)), 0)).sub(T3.cameraPosition).length()));
    m.mrtNode = stillVelocity();
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 17; this.mesh.visible = false;
    g.setDrawRange(0, 3);
    scene.add(this.mesh);

    // The crumbs: little sharp chips. Each one flies, lands, hops once and slides to rest; the graphics card works out where it is.
    const chip = splinter(), d = new InstancedBufferGeometry(), own = (name: string) => { const a = new InstancedBufferAttribute(new Float32Array(CRUMBS * 4), 4); a.setUsage(DynamicDrawUsage); d.setAttribute(name, a); return a; };
    d.setAttribute('position', chip.getAttribute('position')); d.setAttribute('normal', chip.getAttribute('normal')); this.bits = { home: own('home'), speed: own('speed'), turn: own('turn') }; d.instanceCount = CRUMBS;
    {
      // home: where in the pane, how big, when it comes loose. speed: its way, and the time until it lands. turn: two spins, a chance of its own, how hard it lands.
      const age = shared.time.sub(this.from).sub(home.w), loose = age.max(0), t = loose.min(v.w), rest = loose.sub(v.w).max(0), hard = spin.w.mul(HOP), hop = rest.mul(hard).sub(rest.mul(rest).mul(GRAVITY / 2)).max(0), roll = float(1).sub(exp(rest.mul(-4.5))).div(4.5);
      const way = t.add(roll.mul(0.62)), p = spin.x.mul(t.add(roll)), q = spin.y.mul(t.add(roll)), cp = cos(p), sp = sin(p), cq = cos(q), sq = sin(q);
      const twist = (o: N) => { const y = o.y.mul(cp).sub(o.z.mul(sp)), z = o.y.mul(sp).add(o.z.mul(cp)); return vec3(o.x.mul(cq).add(z.mul(sq)), y, z.mul(cq).sub(o.x.mul(sq))); };
      const c = new Surface(), size = vec3(home.z, home.z.mul(spin.z.mul(1.5).add(0.45)), home.z.min(0.007)).mul(smoothstep(-0.001, 0, age));
      // Right before the eyes a crumb would be a box as big as a hand: there it is a blink of light only.
      const middle = this.at.add(vec3(home.x, home.y, 0)).add(vec3(v.x.mul(way), v.y.mul(t).sub(t.mul(t).mul(GRAVITY / 2)).add(hop), v.z.mul(way))), clear = smoothstep(0.1, 0.8, middle.sub(T3.cameraPosition).length()).mul(0.85).add(0.15);
      c.positionNode = middle.add(twist(positionGeometry.mul(size).mul(clear)));
      const n = varying(normalize(twist(attribute('normal', 'vec3')))), view = normalize(T3.cameraViewMatrix.mul(T3.vec4(n, 0)).xyz), chance = varying(spin.z);
      c.normalNode = view;
      // It bends what lies behind it, has a pale green body, and flashes when a face throws the light into the eyes.
      const slant = float(1).sub(saturate(abs(view.dot(positionViewDirection)))), seen = T3.viewportSharedTexture(T3.screenUV.add(view.xy.mul(vec2(0.05, -0.08))).clamp(0.002, 0.998)).rgb, light = sky.air.max(0.12).add(shared.lamp.mul(0.55));
      const flash = abs(n.dot(vec3(0.42, 0.74, 0.52))).pow(26).add(abs(n.dot(vec3(-0.58, 0.61, 0.54))).pow(26)).mul(chance.pow(4).mul(1.5).add(0.04));
      c.transparent = true; c.depthWrite = true; c.colorNode = vec3(0.02); c.roughnessNode = f1(0.16); c.metalnessNode = f1(0);
      c.emissiveNode = seen.mul(vec3(0.80, 0.94, 0.91)).mul(slant.mul(-0.35).add(0.95)).add(vec3(0.58, 0.74, 0.73).mul(light).mul(slant.pow(2).mul(0.30).add(chance.mul(0.10)).add(0.035))).add(vec3(1, 0.96, 0.88).mul(light).mul(flash).mul(1.7));
      c.mrtNode = stillVelocity();
      this.crumbs = new Mesh(d, c); this.crumbs.frustumCulled = false; this.crumbs.renderOrder = 18; this.crumbs.visible = false; scene.add(this.crumbs);
    }
  }

  /** `x`, `y`: where the body hits it; `z`: where the pane stands; `speed`: how fast. */
  break(p: Pane, x: number, y: number, z: number, speed: number) {
    const { position, normal, home, speed: fly, turn } = this.data, rnd = Math.random;
    let n = 0;
    const floor = p.y0 - y;
    for (const { shape, edge } of shatter(p.x0 - x, p.x1 - x, floor, p.y1 - y)) {
      const size = Math.sqrt(abs2(area(shape))), k = shape.length;
      if (n + (k - 2) * 6 + k * 6 > MOST) break;
      let cx = 0, cy = 0;
      for (const q of shape) { cx += q[0] / k; cy += q[1] / k; }
      const d = Math.hypot(cx, cy), near = Math.exp(-d / 0.8), out = 3 * near * (0.4 + rnd()) / Math.max(d, 0.15);
      // Some pieces stay in the frame like teeth, never where the body goes through.
      const stays = edge && d > 1.9 && size < 0.5 && rnd() < 0.3;
      const vx = cx * out + 0.5 * (rnd() - 0.5), vy = Math.max(-1, cy * out + 1.6 * near * rnd() - 0.3 * rnd()), vz = -speed * near * (0.35 + 0.75 * rnd()) - (0.25 + 0.7 * rnd());
      const high = Math.max(0.01, cy - floor - 0.006), time = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * high)) / GRAVITY;
      const turns = Math.round((time * (2 + 9 * near + 0.7 / (size + 0.12)) * rnd()) / Math.PI), way = rnd() < 0.7 ? -1 : 1, rx = (way * (Math.PI / 2 + turns * Math.PI)) / Math.max(time, 0.08), ry = (rnd() - 0.5) * (2 + 9 * near);
      const delay = stays ? 1e6 : 0.006 + d / 34 + 0.05 * rnd() * Math.min(1.5, d);
      const frost = 0.78 + 0.22 * rnd();
      const put = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, rim: number) => {
        position.setXYZ(n, px, py, pz); normal.setXYZ(n, nx, ny, nz); home.setXYZW(n, cx, cy, 0, delay); fly.setXYZW(n, vx, vy, vz, time); turn.setXYZW(n, rx, ry, rim, frost); n++;
      };
      // A hair's breadth smaller than its place, so that the cracks show.
      const c = shape.map(([a, b]) => { const u = a - cx, w = b - cy, l = Math.hypot(u, w), s = Math.max(0.5, 1 - 0.0016 / l); return [u * s, w * s] as P; }), t = THICK / 2;
      for (let i = 1; i + 1 < k; i++) for (const side of [1, -1]) for (const q of side > 0 ? [c[0], c[i], c[i + 1]] : [c[0], c[i + 1], c[i]]) put(q[0], q[1], side * t, 0, 0, side, 0);
      for (let i = 0; i < k; i++) {
        const a = c[i], b = c[(i + 1) % k], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
        for (const [q, s] of [[a, -t], [b, -t], [b, t], [a, -t], [b, t], [a, t]] as const) put(q[0], q[1], s, nx, ny, 0, 1);
      }
    }
    for (const a of Object.values(this.data)) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
    this.mesh.geometry.setDrawRange(0, n);
    // Two of three crumbs come from around the body and are carried along with it; the rest rains down from the whole pane.
    const { home: h, speed: f, turn: w } = this.bits;
    for (let i = 0; i < CRUMBS; i++) {
      const close = i < CRUMBS * 0.62, a = rnd() * 6.2832, d = close ? 1.25 * Math.sqrt(rnd()) : 0; let cx = Math.cos(a) * d, cy = Math.sin(a) * d * 1.1; if (!close) { cx = p.x0 - x + rnd() * (p.x1 - p.x0); cy = floor + rnd() * (p.y1 - p.y0); }
      cx = Math.min(p.x1 - x, Math.max(p.x0 - x, cx)); cy = Math.min(p.y1 - y, Math.max(floor + 0.02, cy)); const far = Math.hypot(cx, cy), near = Math.exp(-((far / 0.95) ** 2)), size = 0.004 + 0.017 * rnd() ** 4;
      const vx = cx * 1.9 * near * rnd() + (rnd() - 0.5) * (0.5 + 2.6 * near), vy = near * (rnd() * 3.4 - 0.9 + cy * 1.2) - 0.5 * rnd(), vz = -speed * near * (0.25 + 1.0 * rnd()) - 0.9 * rnd() * rnd() * (0.4 + speed * 0.12), high = Math.max(0.004, cy - floor - size * 0.4), time = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * high)) / GRAVITY;
      h.setXYZW(i, cx, cy, size, far / 34 + (close ? 0.03 : 0.42) * rnd() * rnd()); f.setXYZW(i, vx, vy, vz, time); w.setXYZW(i, (rnd() - 0.5) * 46, (rnd() - 0.5) * 38, rnd(), GRAVITY * time - vy);
    }
    h.needsUpdate = f.needsUpdate = w.needsUpdate = true;
    this.at.value.set(x, y, z); this.from.value = shared.time.value;
    this.mesh.visible = this.crumbs.visible = true;
  }
  /** Long after, nobody is near enough to see it any more. */
  tick() { if (this.crumbs.visible && shared.time.value - this.from.value > SEEN) this.mesh.visible = this.crumbs.visible = false; }
  showAll() { this.mesh.visible = this.crumbs.visible = true; }
  reset() { this.mesh.visible = this.crumbs.visible = false; this.at.value.y = -1e4; }
  moved(shift: number) { this.at.value.z += shift; }
}

/** Streaks and dust on a pane that still stands; they let the eye find it. */
export const dust = (): N => noise(vec2(positionWorld.x.add(positionWorld.y), positionWorld.y).div(5)).w.mul(0.09).add(noise(positionWorld.xy.div(2.2)).z.mul(0.05)).mul(step(0, positionWorld.y.add(1e4)));
