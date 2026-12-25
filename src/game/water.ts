import { quads } from './quads';
import type { Moto } from '../bike/moto';
import { InstancedBufferAttribute, Mesh, MeshBasicNodeMaterial, Vector4, type Scene } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import type { SimEvent } from '../sim/types';
import { T3, noise, noiseTexture, shared, type N } from './surface';
import { now, sky } from './weather';
const { Fn, If, Loop, uniform, renderGroup, vec4, abs, attribute, dot, floor, fract, step, cross, exp, float, mix, normalize, positionGeometry, saturate, sin, smoothstep, uniformArray, uv, varying, vec2, vec3 } = T3;

const RINGS = 14, DROPS = 2600;
/** x, z, when it began, how strong. Newest over oldest. */
const rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -99, 0));
const ringNodes: N = uniformArray(rings);
const SPEED = 1.5, LIFE = 2.2;

/** Slope of the rings that run outward over standing water from every step. */
export const ringSlope: N = Fn(([at]: [N]) => {
  const sum = vec2(0).toVar();
  Loop(RINGS, ({ i }: { i: N }) => {
    const r = ringNodes.element(i), age = shared.time.sub(r.z), way = at.sub(r.xy), d = way.length().max(0.01), front = age.mul(SPEED);
    // A few waves behind the front, flatter as they spread out.
    const band = smoothstep(0.85, 0.0, front.sub(d)).mul(smoothstep(-0.05, 0.05, front.sub(d)));
    const fade = saturate(float(1).sub(age.div(LIFE))).pow(1.5).div(d.mul(0.8).add(0.6));
    sum.addAssign(way.div(d).mul(sin(front.sub(d).mul(27))).mul(band).mul(fade).mul(r.w));
  });
  return sum;
});

/** The way of a slide: `line` holds x and z where it began and where the body is now; `run` how fast it goes, how long ago it ended and how strong it is. */
const wake = { line: uniform(new Vector4()), run: uniform(new Vector4(8, 99, 0, 0)) };
for (const u of Object.values(wake)) (u as any).setGroup(renderGroup);
/**
 * A sliding body pushes water aside like a boat: a wave runs out to both sides, widest where the body passed first, with white water
 * behind it. Gives the slope of the water, how much foam lies on it and how much of the floor is swept bare.
 */
export const slideWake: N = Fn(([at]: [N]) => {
  const out = vec4(0).toVar(), { line, run } = wake, gone = line.y.sub(at.y), long = line.y.sub(line.w);
  If(run.z.greaterThan(0.01).and(gone.greaterThan(-0.6)).and(gone.lessThan(long.add(0.5))).and(abs(at.x.sub(line.z)).lessThan(4.5)), () => {
    const x = at.x.sub(mix(line.x, line.z, saturate(gone.div(long.max(0.1))))), d = abs(x), age = long.sub(gone).div(run.x).max(0).add(run.y);
    const uneven = noise(at.div(3.1)), fine = noise(at.div(0.83).add(vec2(0, shared.time.mul(0.03))));
    // The wave starts fast and slows down; water does not run on forever.
    const front = float(0.34).add(float(1).sub(exp(age.mul(-2.6))).mul(2.3)).add(uneven.x.sub(0.5).mul(0.5).mul(saturate(age.mul(2)))), back = front.sub(d);
    const live = run.z.mul(smoothstep(-0.6, 0.1, gone)).mul(smoothstep(0.5, 0, gone.sub(long)));
    const crest = smoothstep(-0.05, 0.03, back).mul(smoothstep(0.55, 0, back)), calm = exp(age.mul(-1.15));
    const lace = smoothstep(0.42, 0.72, fine.x.mul(0.55).add(uneven.w.mul(0.3)).add(fine.w.mul(0.3)));
    const rim = smoothstep(-0.04, 0.02, back).mul(smoothstep(0.2, 0.03, back)).mul(exp(age.mul(-1.7)));
    const churn = smoothstep(-0.02, 0.1, back).mul(lace).mul(exp(age.mul(-2.1))).mul(0.8);
    const lean = sin(back.mul(19)).mul(crest).mul(calm).mul(1.5);
    out.xy.assign(vec2(T3.sign(x), 0.35).mul(lean).add(fine.yz.sub(0.5).mul(crest.add(churn)).mul(calm).mul(1.6)).mul(live));
    out.z.assign(saturate(rim.mul(mix(0.45, 1, lace)).add(churn)).mul(live));
    out.w.assign(smoothstep(0.34, 0.12, d).mul(exp(age.mul(-1.6))).mul(live));
  });
  return out;
});

const pixels = noiseTexture.image.data as Uint8Array, SIZE = noiseTexture.image.width as number;
/** One channel of the noise as the picture card's smaller copy `level` has it, read in between its dots. */
function averaged(channel: number, level: number) {
  const n = SIZE >> level, out = new Float32Array(n * n);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) out[(y >> level) * n + (x >> level)] += pixels[(y * SIZE + x) * 4 + channel] / 255 / 4 ** level;
  const g = (a: number, b: number) => out[((b + n) % n) * n + ((a + n) % n)];
  return (u: number, v: number) => {
    const x = (((u % 1) + 1) % 1) * n - 0.5, y = (((v % 1) + 1) % 1) * n - 0.5, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    return (g(ix, iy) * (1 - fx) + g(ix + 1, iy) * fx) * (1 - fy) + (g(ix, iy + 1) * (1 - fx) + g(ix + 1, iy + 1) * fx) * fy;
  };
}
/** Where water stands: broad, smooth pools, because water levels itself. The smaller copies of the noise leave out its ragged detail. */
export const lowPlaces = (flat: N): N => noise(flat.div(40)).level(2).x.mul(0.74).add(noise(flat.div(12)).level(3).x.mul(0.26));
/** At this height about a fifth of a roof is under water; much lower and the pools join into one lake with thin arms that look like holes. */
export const WET = { damp: 0.73, full: 0.84 };
/** How much lower water stands after long rain: the pools grow and more of them appear. */
export const RISE = 0.17;
const pools = averaged(0, 2), bays = averaged(0, 3);
export const lowAt = (x: number, z: number, bay = 0.26) => pools(x / 40, -z / 40) * (1 - bay) + bays(x / 12, -z / 12) * bay;
/** 0 dry, 1 standing water. */
export function wetness(x: number, z: number) {
  const low = lowAt(x, z) + RISE * now.soak.value;
  return Math.min(1, Math.max(0, (low - WET.damp - 0.03) / (WET.full - WET.damp - 0.03)));
}

const hollows = averaged(0, 2);
/** How far rain stands over the forest trail at `s`, 0 to 1: the same hollows that `groundMatter` paints. */
export function rainPool(x: number, s: number) { const k = (hollows(x / 9, -s / 9) * 0.7 + hollows(x / 40, -s / 40) * 0.3 + 0.1 * now.soak.value - 0.721) / 0.07; return Math.min(1, Math.max(0, k)) * now.soak.value; }

/** Rings of raindrops: each small square of the water is hit again and again, every time in another place. */
export const rainSlope: N = Fn(([at]: [N]) => {
  const sum = vec2(0).toVar();
  If(sky.rain.greaterThan(0.02).and(at.distance(shared.eye.xz).lessThan(16)), () => {
    for (const [size, k] of [[0.31, 0], [0.47, 7]]) {
      const p = at.div(size).add(k * 0.37), cell = floor(p), id = fract(sin(dot(cell.mod(512), vec2(12.9898, 78.233))).mul(43758.5453)), beat = shared.time.mul(1.7).add(id.mul(11)), turn = floor(beat).mod(64), age = fract(beat);
      const hit = fract(sin(vec2(id.mul(91.7).add(turn.mul(3.1)), id.mul(47.3).add(turn.mul(5.7)))).mul(4375.85)).sub(0.5).mul(0.5), way = fract(p).sub(0.5).sub(hit), d = way.length().max(0.001), front = age.mul(0.42);
      sum.addAssign(way.div(d).mul(sin(d.sub(front).mul(62))).mul(smoothstep(0.1, 0, abs(d.sub(front)))).mul(float(1).sub(age).pow(1.6)).mul(step(fract(id.mul(17.3)), sky.rain.mul(0.9))));
    }
    sum.mulAssign(smoothstep(16, 7, at.distance(shared.eye.xz)).mul(0.3));
  });
  return sum;
});

/** Above this the second noise size is mud. */
export const MUD = 0.9;
const soft = averaged(1, 3);
/** 0 clean, 1 deep mud. */
export const mudness = (x: number, z: number) => Math.min(1, Math.max(0, (soft(x / 40, -z / 40) - MUD) * 10 + 0.5));

/** Rings and drops wherever the runner touches water. */
export class Water {
  /** How long the last picture lasted. */
  private beat = T3.uniform(0.016); /** How fast the one who looks rides along: drops are only drawn as long as they fly past the eyes. */ private riding = T3.uniform(0); private next = 0; private drop = 0; private told = 0;
  private from: InstancedBufferAttribute; private speed: InstancedBufferAttribute;
  private slideTime = 0; private sliding = false;
  /** Called with how wet it is when a foot or the body meets water. */
  /** Nothing is wet inside houses and on steep roofs. */
  dry = false;
  /** No rain falls here. */
  sheltered = false;
  /** In the forest the water lies elsewhere: how deep a place lies in a puddle, and everything else is loose earth. */
  wild: ((x: number, z: number) => number) | null = null;
  onSplash: (strength: number, mud: boolean) => void = () => {};

  constructor(scene: Scene) {
    const g = quads();
    const make = (name: string) => { const a = new InstancedBufferAttribute(new Float32Array(DROPS * 4), 4); g.setAttribute(name, a); return a; };
    this.from = make('start'); this.speed = make('speed');
    for (let i = 0; i < DROPS; i++) this.from.setW(i, -99);
    g.instanceCount = DROPS;
    const from = attribute('start', 'vec4'), v = attribute('speed', 'vec4'), age = shared.time.sub(from.w), rnd = v.w.fract(), kind = v.w.floor(), earth = kind.equal(1).or(kind.equal(3)).or(kind.equal(4)), white = kind.equal(5).select(float(1), float(0)), foamy = varying(white), mud = varying(earth.select(float(1), float(0))), sheet = kind.equal(2).or(kind.equal(3)).or(kind.equal(5)).select(float(1), float(0)), torn = varying(sheet), life = age.div(mix(mix(0.35, 0.75, rnd.mul(9).fract()), mix(0.42, 0.66, white), sheet));
    const path = (t: N): N => from.xyz.add(v.xyz.mul(t).mul(exp(t.mul(-0.9)))).sub(vec3(0, t.mul(t).mul(4.9), 0)), at = path(age), gone = varying(at.sub(path(age.sub(this.beat))));
    const now = v.xyz.sub(vec3(0, age.mul(9.8), 0)).sub(vec3(0, 0, this.riding.negate())), toEye = normalize(shared.eye.sub(at)), way = normalize(now), side = normalize(cross(way, toEye));
    const alive = smoothstep(1, 0.98, life).mul(smoothstep(-0.001, 0, age)).mul(mix(1, smoothstep(1.3, 2.4, shared.eye.sub(at).length()), white)), size = mix(mix(0.004, 0.013, rnd).mul(kind.equal(1).select(float(1.7), kind.equal(4).select(float(4.2), float(1)))), mix(0.13, 0.24, rnd).mul(life.mul(1.9).add(0.45)).mul(mix(1, 2.1, white)), sheet).mul(alive);
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: 2 });
    // Drops are drawn a little long in the direction they fly.
    m.positionNode = at.add(side.mul(positionGeometry.x.mul(size))).add(way.mul(positionGeometry.y.mul(size).mul(mix(now.length().mul(0.32).add(1), 1.5, sheet))));
    const own = varying(vec2(rnd.mul(37), rnd.mul(91).fract())), tear = noise(uv().mul(0.95).add(own)), fine = noise(uv().mul(2.6).add(own.yx)), glint = smoothstep(0.66, 0.86, fine.w).mul(0.75);
    const p = uv().sub(0.5).mul(2), round = p.length(), shade = varying(life);
    m.colorNode = mix(mix(mix(vec3(0.34, 0.4, 0.46), vec3(0.3, 0.42, 0.47), foamy), mix(vec3(1.5, 1.42, 1.3), vec3(1.1, 1.4, 1.5), foamy), smoothstep(0.42, 0, p.sub(vec2(-0.25, 0.3)).length()).mul(torn.oneMinus()).add(torn.mul(glint)).mul(foamy.oneMinus()).max(foamy.mul(mix(0.1, 0.34, fine.y)))), mix(vec3(0.088, 0.068, 0.05), vec3(0.4, 0.38, 0.35), smoothstep(0.4, 0, p.sub(vec2(-0.25, 0.3)).length()).mul(0.55).mul(torn.oneMinus())), mud).mul(sky.air.max(0.12));
    // A sheet of water tears into threads and beads while it flies.
    // Water is clear: of the sheet one sees the torn edges and the points where it glitters.
    const loose = foamy.mul(0.13), rags = smoothstep(shade.mul(0.3).add(0.44).sub(loose), shade.mul(0.3).add(0.56).add(loose), tear.x.mul(0.5).add(tear.w.mul(0.3)).add(fine.w.mul(0.25)));
    m.opacityNode = mix(smoothstep(1, 0.55, round).mul(smoothstep(1, 0.6, shade)).mul(mix(0.8, 1, mud)), smoothstep(1, 0.3, round).mul(rags).mul(smoothstep(1, 0.45, shade)).mul(smoothstep(0, 0.06, shade)).mul(mix(mix(glint.mul(0.6).add(0.2), mix(0.16, 0.62, tear.y), foamy), 0.92, mud)), torn).mul(smoothstep(0.45, 1.1, T3.positionWorld.distance(shared.eye)));
    // Drops have a speed of their own: without it the blur of the ride would wipe them away.
    m.mrtNode = T3.mrt({ velocity: Fn(() => { const p = T3.vec4(T3.positionWorld, 1), q = T3.vec4(T3.positionWorld.sub(gone), 1), a = shared.now.mul(p), b = shared.before.mul(q); return vec3(a.xy.div(a.w).sub(b.xy.div(b.w)), shared.viewNow.mul(p).z.sub(shared.viewBefore.mul(q).z)); })() });
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 21;
    scene.add(mesh);
  }

  /** The origin has jumped: carry everything along. */
  moved(shift: number) {
    for (const r of rings) r.y += shift;
    wake.line.value.y += shift; wake.line.value.w += shift;
    for (let i = 0; i < DROPS; i++) this.from.setZ(i, this.from.getZ(i) + shift);
    this.from.needsUpdate = true;
  }
  reset() { wake.run.value.set(8, 99, 0, 0); shared.soil.value = shared.wet.value = 0; for (const r of rings) r.set(0, 0, -99, 0); for (let i = 0; i < DROPS; i++) this.from.setW(i, -99); this.from.needsUpdate = true; }

  private ring(x: number, z: number, strength: number) {
    rings[this.next].set(x, z, shared.time.value, strength);
    this.next = (this.next + 1) % RINGS;
  }
  /** `ahead` is the speed of the foot, which carries the water along. */
  private spray(x: number, y: number, z: number, count: number, out: number, up: number, ahead: number, kind = 0) {
    const t = shared.time.value;
    for (let n = 0; n < count; n++) {
      const a = Math.random() * 6.283, k = 0.35 + 0.65 * Math.random(), i = this.drop;
      this.from.setXYZW(i, x + Math.cos(a) * 0.07, y + 0.015, z + Math.sin(a) * 0.1, t + Math.random() * 0.03);
      this.speed.setXYZW(i, Math.cos(a) * out * k, up * (0.3 + 0.7 * Math.random()), Math.sin(a) * out * k - ahead * (0.35 + 0.5 * Math.random()), Math.random() * 0.99 + kind);
      this.drop = (i + 1) % DROPS;
    }
    this.from.needsUpdate = this.speed.needsUpdate = true;
  }

  /** Pools, and the film that rain leaves on the whole roof. */
  private wetAt(x: number, z: number) { if (this.wild) return Math.min(1, Math.max(0, (this.wild(x, z) - 0.36) * 6)); return Math.max(wetness(x, z), this.sheltered ? 0 : 0.6 * now.soak.value); }
  private hit(x: number, y: number, z: number, force: number, ahead: number, out: number, up: number, count: number, tell = true) {
    const wet = this.wetAt(x, z), mud = this.wild ? 0 : mudness(x, z);
    // Dry earth: crumbs and needles fly, nothing splashes.
    if (this.wild && wet <= 0.25) { this.spray(x, y, z, Math.round(count * 0.4), out * 0.7, up * 0.6, ahead * 0.7, 1); return; }
    if (mud > 0.4) {
      this.spray(x, y, z, Math.round(count * 0.8 * mud), out * 0.8, up * 0.85, ahead, 1);
      shared.soil.value = Math.min(0.75, shared.soil.value + 0.16 * mud);
      if (tell) this.onSplash(mud * force, true);
    } else if (wet > 0.25) {
      this.ring(x, z, wet * (0.3 + force));
      this.spray(x, y, z, Math.round(count * wet), out, up, ahead);
      // Water washes the shoes again.
      shared.soil.value = Math.max(0, shared.soil.value - 0.05);
      shared.wet.value = Math.min(1, shared.wet.value + wet * force * 0.5);
      if (tell) this.onSplash(wet * force, false);
    }
  }

  private wheels = 0; /** The bike cuts through water, and for how long that still counts after a hop. */ private cuts = false; private plough = 0; /** The first blow into the water throws the most up. */ private entry = 0;
  /** The wheels of the rally bike: earth, mud or water leaves them to both sides and flies along for a while. */
  bike(m: Moto, y0: number, s0: number, originS: number, dt: number) {
    this.wheels += dt; if (m.phase === 'spill') return this.crash(m, y0, s0, originS); if (this.wheels < 0.022 || !m.down || m.v < 3) return; this.wheels = 0; const { track } = m, s = m.s + 0.72, k = Math.min(1.25, m.v / 20), mud = Math.min(1, track.mud(s)), z = originS - s0 - s, x = track.mid(s) + m.u, deep = track.water(s), wet = Math.max(Math.min(1, deep * 5), mud > 0.3 ? 0 : 0.75 * this.wetAt(x, z)), y = y0 + track.ground(m.u, s) + deep, way = track.dmid(s) * m.v;
    const throwUp = (side: number, count: number, out: number, up: number, kind: number, carry: number) => { const first = this.drop; this.spray(x + side * 0.07, y, z, count, 0.35, up * k, m.v * carry, kind); for (let i = first; i !== this.drop; i = (i + 1) % DROPS) { this.speed.setX(i, way + side * (0.5 + out * Math.random() ** 1.3) * k); this.speed.setZ(i, -m.v * carry * (0.82 + 0.5 * Math.random())); } };
    for (const side of [-1, 1]) {
      // The tyre cuts the water open: a white fan stands up on either side and leans outward, beads tear off its edge, and a low wave is pushed ahead.
      if (wet > 0.2) { const wall = 0.62 + 0.55 * Math.min(1, deep * 4) + 0.5 * this.entry; throwUp(side, Math.round(15 * wet), 6.4 * wall, 9 * wall, 0, 1.6); throwUp(side, Math.round(6 * wet), 5.6 * wall, 8 * wall, 5, 1.55); throwUp(side, Math.round(2.4 * wet), 7.5 * wall, 2.6, 5, 1.35); throwUp(side, 1, 4.8 * wall, 7.4 * wall, 2, 1.55); }
      else if (mud > 0.3) { throwUp(side, Math.round(15 * mud), 4.6, 9, 1, 1.6); throwUp(side, Math.round(5 * mud), 3.8, 8.4, 4, 1.5); throwUp(side, Math.round(1.6 * mud), 3.2, 6, 3, 1.5); }
      else if (Math.random() < 0.22 + 1.2 * Math.max(0, Math.abs(m.lean) - 0.2)) throwUp(side, 1, 2.2, 1.9, Math.random() < 0.35 ? 4 : 1, 1.35);
    }
    this.entry = Math.max(0, this.entry - 0.05); this.plough = wet > 0.2 ? 0.12 : this.plough; if (wet > 0.2) { this.told = (this.told + 1) % 18; if (this.told === 0) this.onSplash(0.16 * wet, false); if (!this.cuts) { wake.line.value.set(x, z, x, z); this.cuts = true; this.entry = 1; } wake.line.value.z = x; wake.line.value.w = z - 0.5; wake.run.value.set(Math.max(6, m.v), 0, 1.25, 0); }
    if (mud > 0.3) shared.soil.value = Math.min(0.85, shared.soil.value + 0.02 * mud); if (wet > 0.2) shared.wet.value = Math.min(1, shared.wet.value + 0.05);
  }
  /** Bodies that plough through the earth push it up before them. */
  private crash(m: Moto, y0: number, s0: number, originS: number) {
    if (this.wheels < 0.03) return; this.wheels = 0; const { body: b, track } = m, w = m.wreck!.bike, one = (x: number, s: number, vx: number, v: number, k: number) => { const y = y0 + track.ground(Math.max(-5, Math.min(5, x - track.mid(s))), s), first = this.drop; this.spray(x, y, originS - s0 - s, Math.round(5 * k), 1.5, 2.2 * k, v * 1.1, 1); if (Math.random() < k) this.spray(x, y, originS - s0 - s, 1, 1.3, 2 * k, v * 1.1, 4); for (let i = first; i !== this.drop; i = (i + 1) % DROPS) this.speed.setX(i, this.speed.getX(i) + vx); };
    if (b.slides > 2) one(b.x, b.s + 0.35, b.vx, b.vs, Math.min(1, b.slides / 9)); const v = w.v.length(); if (v > 2 && w.p.y < track.ground(0, -w.p.z) + 0.75) one(w.p.x, -w.p.z, w.v.x, -w.v.z, Math.min(1.2, v / 7)); if (b.slides > 1) shared.soil.value = Math.min(0.85, shared.soil.value + 0.03);
  }
  /** A heavy landing throws earth out all round the wheels. */
  burst(x: number, y: number, z: number, hard: number, ahead: number) { this.spray(x, y, z, Math.round(26 * hard), 2.8, 2.6 * hard + 0.6, ahead * 1.3, 1); this.spray(x, y, z, Math.round(8 * hard), 2.4, 2.4 * hard + 0.5, ahead * 1.3, 4); }

  event(e: SimEvent, r: Runner, originS: number) {
    if (this.dry) return;
    const z = -(r.s - originS);
    if (e.type === 'step' && r.mode === 'run') this.hit(r.x + (e.foot ? 0.1 : -0.1), r.y, z - 0.35, 0.22, r.vs * 0.5, 1.1, 1.3, 8);
    else if (e.type === 'land') {
      const hard = Math.min(1, 0.45 + e.drop / 7);
      this.hit(r.x, r.y, z - 0.25, 0.45 + 0.55 * hard, r.vs * 0.55, 2.6, 2.9 * hard + 0.8, Math.round(46 * hard));
    }
  }

  /** A slide pushes a bow wave and throws water up on both sides. */
  update(r: Runner, originS: number, dt: number) {
    this.beat.value = dt; this.riding.value = r.mode === 'bike' ? r.vs * 0.85 : 0;
    // Rain wets whoever is out in it; under a roof they dry again.
    const rain = this.sheltered ? 0 : sky.rain.value * 0.85;
    shared.wet.value = shared.wet.value < rain ? Math.min(rain, shared.wet.value + dt * 0.25) : Math.max(rain, shared.wet.value - dt * 0.05);
    shared.soil.value = Math.max(0, shared.soil.value - rain * dt * 0.06);
    const { line, run } = wake, slides = r.mode === 'slide' && !this.dry, z = -(r.s - originS) - 1.15;
    if (slides) {
      if (!this.sliding) { line.value.set(r.x, z, r.x, z); run.value.set(8, 0, 1, 0); }
      line.value.z = r.x; line.value.w = z; run.value.x = Math.max(3, r.vs); run.value.y = 0;
    } else { if (this.cuts && (this.plough -= dt) <= 0) this.cuts = false; run.value.y += dt; if (run.value.y > 4) run.value.z = 0; }
    this.sliding = slides;
    if (!slides) { this.slideTime = 0; return; }
    this.slideTime -= dt;
    if (this.slideTime > 0) return;
    this.slideTime = 0.03;
    this.told = (this.told + 1) % 8;
    for (const side of [-1, 1]) {
      const first = this.drop, x = r.x + side * 0.2, wet = !this.wild && mudness(x, z) > 0.4 ? 0 : this.wetAt(x, z), hard = Math.min(1.15, r.vs / 9);
      if (wet > 0.25) {
        // Water leaves the body in a low fan to both sides; the drops tear off its edge.
        this.spray(x, r.y, z, Math.round(13 * wet), 0.5, 2.2 * hard, r.vs * 1.62);
        this.spray(x, r.y, z, 1 + Math.round(2.4 * wet), 0.3, 2 * hard, r.vs * 1.62, 1.1);
        shared.soil.value = Math.max(0, shared.soil.value - 0.03); shared.wet.value = Math.min(1, shared.wet.value + wet * 0.1);
        if (side < 0 && this.told === 0) this.onSplash(wet * 0.5, false);
      } else if (this.told % 2 === 0) this.hit(x, r.y, z, 0.32, r.vs * 0.8, 0.9, 1.6, 11, side < 0 && this.told === 0);
      for (let i = first; i !== this.drop; i = (i + 1) % DROPS) this.speed.setX(i, side * (0.8 + 4.6 * Math.random() ** 1.4 * hard));
    }
  }
}
