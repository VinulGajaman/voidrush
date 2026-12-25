import { quads } from '../game/quads';
import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, type Object3D } from 'three/webgpu';
import { echoed } from '../game/echo';
import { layer } from '../game/layers';
import { lampHere, lampLight } from '../game/lamps';
import { Surface, T3, noise, noiseTexture, shared, stillVelocity, type N, grain } from '../game/surface';
import { slideWake } from '../game/water';
import { now, sky } from '../game/weather';
import { LAYERS, type ForestArt } from './art';
import { chance, soft, type Shape } from './shape';
import { EDGE } from '../wing/route';
const { abs, attribute, cameraViewMatrix, cameraWorldMatrix, dot, exp, float, floor, fract, mix, normalLocal, normalize, positionGeometry, positionWorld, pow, saturate, sin, smoothstep, step, texture, uv, varying, vec2, vec3, vec4 } = T3;

const PUFFS = 330, DROPS = 1500, WISPS = 820;
/** Water falls a little slower than a stone, because the air holds it back. */
const G = 7.2;

/** Where water crosses the way: running through it wets eyes and face. */
export interface Curtain { s: number; x: number; wide: number; y: number }

/** Streams, waterfalls, their mist and their spray. */
export class Falls {
  curtains: Curtain[] = [];
  /** Middle of every waterfall beside the way, for the ears. */
  loud: { x: number; y: number; s: number; big: number }[] = [];
  private sheet: Mesh; private stream: Mesh; private mist: Mesh; private spray: Mesh; private wisp: Mesh; private base = 0; private key = '';

  constructor(parent: Object3D, art: ForestArt) {
    const flat = (m: Surface | MeshBasicNodeMaterial) => { const mesh = new Mesh(new BufferGeometry(), m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.visible = false; layer(mesh, 'large'); parent.add(mesh); return mesh; };
    this.sheet = flat(falling()); this.sheet.renderOrder = 15; this.stream = flat(flowing(art));
    this.mist = puffs(PUFFS); this.spray = drops(DROPS); this.wisp = wisps(WISPS); parent.add(this.mist, this.spray, this.wisp);
  }
  reset() { this.key = ''; }
  /** How deep the streams of the valleys are, worked out once for each. */
  private beds = new WeakMap<object, number[]>();
  showAll() { for (const m of [this.sheet, this.stream, this.mist, this.spray, this.wisp]) m.visible = true; }

  /** The making of new water: a little in every picture; until it is done the old one stays. */
  private job: Generator<void> | null = null;
  update(shape: Shape, atOnce: boolean) {
    const key = [...shape.gorges.map((g) => g.a), 'b', ...shape.brooks.map((c) => c.a), 'c', ...shape.caves.map((c) => c.a), 'd', ...shape.valleys.map((c) => c.a)].join(); if (key !== this.key) { this.key = key; this.job = this.build(shape); }
    if (atOnce) while (this.job) this.step(1000);
  }
  step(ms = 1.2) { if (!this.job) return; for (const end = performance.now() + ms; performance.now() < end;) if (this.job.next().done) { this.job = null; return; } }
  private *build(shape: Shape): Generator<void> {
const first = Math.min(...shape.gorges.map((g) => g.a), ...shape.brooks.map((c) => c.a), ...shape.caves.map((c) => c.a), ...shape.valleys.map((c) => c.a)), base = Number.isFinite(first) ? Math.floor(first) : 0, loud: Falls['loud'] = [], curtains: Curtain[] = [];
    let mx = 0; const p: number[] = [], n: number[] = [], look: number[] = [], index: number[] = [], sp: number[] = [], sl: number[] = [], si: number[] = [], fog: number[] = [], wet: number[] = [], veil: number[] = [], veilWay: number[] = [];
    /** One sheet of falling water. `at(k)` gives the middle of its rim, `out` the way it falls. */
    const sheet = (x: number, y: number, s: number, ox: number, os: number, wide: number, deep: number, push: number, seed: number, thin: number, back = 2.4) => {
      const rows = wide < 3 ? 20 : 26, cols = wide < 3 ? 4 : 10, long = Math.sqrt((2 * deep) / G), at = p.length / 3;
      for (let k = 0; k <= rows; k++) {
        const t = k < 4 ? -back / push * (1 - k / 4) : long * ((k - 4) / (rows - 4)), o = t * push, drop = t > 0 ? 0.5 * G * t * t : t * 0.05;
        for (let j = 0; j <= cols; j++) { const c = j / cols - 0.5, w = c * wide * (1 + 0.16 * Math.max(0, t)), round = (1 - (2 * c) ** 2) * 0.35 * Math.max(0, t); p.push(mx + x + ox * (o + round) + os * w, y - drop, base - (s + os * (o + round) - ox * w)); const l = Math.hypot(push, G * Math.max(0, t)); n.push(ox * G * Math.max(0, t) / l, push / l, -os * G * Math.max(0, t) / l); look.push(c * wide + seed * 13, t, 0.5 - Math.abs(c), thin + (t > 0 ? 0.12 * (t / long) : -0.3)); }
      }
      for (let k = 0; k < rows; k++) for (let j = 0; j < cols; j++) { const a = at + k * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1; index.push(a, b, d, a, d, c); }
      return { x: x + ox * long * push, s: s + os * long * push, long };
    };
    /** Water as it really comes over a rim: a thin film behind, and before it many strands of their own, each leaping as far as its notch in the rock lets it. */
    const fall = (x: number, y: number, s: number, ox: number, os: number, wide: number, deep: number, push: number, seed: number, back: number, much = 1, open = 0) => {
      sheet(x - ox * 0.12, y - 0.1, s - os * 0.12, ox, os, wide * 1.04, deep, push * 0.6, seed + 3, 0.57 + open * 0.4, back);
      const r = (k: number, i: number) => chance(k * 2.3 + seed * 17, i + 40), n = Math.max(3, Math.round((wide / 1.05) * much)), long = Math.sqrt((2 * deep) / G);
      for (let k = 0; k < n; k++) {
        const c = ((k + 0.25 + 0.5 * r(k, 1)) / n - 0.5) * wide, w = 0.7 + 1.5 * r(k, 2) ** 1.5, far = push * (0.7 + 0.75 * r(k, 3)), low = 0.32 * r(k, 4) * (Math.abs(c) / wide + 0.4);
        sheet(x + os * c, y - low, s - ox * c, ox, os, w, deep - low, far, seed + k * 0.77, 0.33 + 0.13 * r(k, 5) + open * Math.max(0, 1.1 - Math.abs(c) / 2.2), back);
        for (let j = 0; j < Math.round(2 + deep / 4); j++) { veil.push(mx + x + os * (c + (r(k, 6 + j) - 0.5) * w * 1.3), y - low, base - (s - ox * (c + (r(k, 6 + j) - 0.5) * w * 1.3)), long); veilWay.push(ox * far * (0.8 + 0.5 * r(k, 20 + j)), -os * far * (0.8 + 0.5 * r(k, 20 + j))); }
      }
      return { x: x + ox * long * push, s: s + os * long * push };
    };
    for (const g of shape.gorges) {
      yield;
      mx = shape.mid((g.a + g.b) / 2); const x = g.u * (g.foot + 0.1), s = shape.course(g, x), top = Math.max(g.ya, g.yb) + g.top - 1.15, deep = top - g.bed - 0.4, id = chance(g.a, 7);
      // It leaps to a ledge, bursts there, and falls on in broader and thinner strands.
      const l = shape.ledge(g), one = fall(x, top, s, -g.u, 0, g.wide * 0.78, top - l.y, 1.5, id, 2.4), foot = fall(l.x, l.y + 0.1, s, -g.u, 0, g.wide * 1.02, l.y - g.bed - 0.3, 1.15, id + 5, 0.7);
      for (let k = 0; k < 9; k++) { const r = (i: number) => chance(k * 4.1 + g.a, i + 9); fog.push(mx + one.x - g.u * (r(1) - 0.3), l.y + 0.2 + 0.7 * r(2), base - (s + (r(3) - 0.5) * g.wide), 1 + 1.3 * r(4)); }
      for (let k = 0; k < 90; k++) { const r = (i: number) => chance(k * 1.9 + g.a, i + 60); wet.push(mx + one.x + (r(1) - 0.5) * 0.9, l.y + 0.25, base - (s + (r(2) - 0.5) * g.wide * 0.8), 0.8); }
      loud.push({ x: mx + foot.x, y: (top + g.bed) / 2, s, big: Math.min(1, deep / 22) });
      for (let k = 0; k < 26; k++) { const r = (i: number) => chance(k * 3.1 + g.a, i), low = k < 18; fog.push(mx + foot.x - g.u * (low ? 3.4 * r(1) - 0.6 : 2 * r(1)), low ? g.bed + 0.6 + 1.6 * r(2) : g.bed + deep * r(2) * 0.7, base - (s + (r(3) - 0.5) * g.wide * 1.5), 1.6 + 2.6 * r(4) + (low ? 1.2 : 0)); }
      for (let k = 0; k < 190; k++) { const r = (i: number) => chance(k * 1.7 + g.a, i + 20); wet.push(mx + foot.x + (r(1) - 0.5) * 1.4, g.bed + 0.5, base - (s + (r(2) - 0.5) * g.wide), 1); }
      // The stream: as wide as the bed, and a little wider, so that its banks decide where it ends.
      const cols = 11, rows = 54, at = sp.length / 3;
      for (let k = 0; k <= rows; k++) { const d = (k / rows) ** 1.35 * 78, xx = g.u * (g.foot + 0.6 - d), mid = shape.course(g, xx), y = g.bed + 0.32 - Math.max(0, -xx * g.u - 12) * 0.12; for (let j = 0; j <= cols; j++) { const ss = mid + (j / cols - 0.5) * 13; sp.push(mx + xx, y, base - ss); sl.push(Math.max(-0.4, Math.min(2, y - shape.height(xx, ss))), d, g.u, id); } }
      for (let k = 0; k < rows; k++) for (let j = 0; j < cols; j++) { const a = at + k * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1; if (g.u > 0) si.push(a, d, b, a, c, d); else si.push(a, b, d, a, d, c); }
    }
    // Shallow streams over the dirt track, from one side of the wood to the other.
    mx = 0; for (const c of shape.brooks) {
      yield;
      const cols = 14, rows = 48, at = sp.length / 3, u = chance(c.a, 3) < 0.5 ? -1 : 1, id = chance(c.a, 7), m = shape.mid((c.a + c.b) / 2);
      for (let k = 0; k <= rows; k++) { const xx = u * (38 - (76 * k) / rows), bend = (soft(xx / 9 + c.a, 5.1) - 0.5) * Math.min(12, Math.max(0, Math.abs(xx) - 4)); for (let j = 0; j <= cols; j++) { const ss = c.a + bend - 5 + ((c.b - c.a + 10) * j) / cols; sp.push(m + xx, c.y, base - ss); sl.push(Math.max(-0.4, Math.min(2, c.y - shape.height(xx, ss))), 6 + (k / rows) * 40, u, id); } }
      for (let k = 0; k < rows; k++) for (let j = 0; j < cols; j++) { const a = at + k * (cols + 1) + j, b = a + 1, c2 = a + cols + 1, d = c2 + 1; if (u > 0) si.push(a, d, b, a, c2, d); else si.push(a, b, d, a, d, c2); }
      loud.push({ x: m, y: c.y, s: (c.a + c.b) / 2, big: 0.22 });
    }
    // The valleys of the flights: a white stream down their beds, falls at their sides, and those that hide the caves.
    mx = 0; for (const v of shape.valleys) {
      let known = this.beds.get(v.route); if (!known) this.beds.set(v.route, (known = []));
      const { route } = v, cols = 8, from = v.a + 5, rows = Math.floor((v.b - 24 - from) / 2.6), at = sp.length / 3;
      for (let k = 0; k <= rows; k++) { if (k % 8 === 0) yield; const s = from + k * 2.6, r = s - v.s0, y = v.y0 + route.bed(r) - 0.75, c = route.river(r); for (let j = 0; j <= cols; j++) { const xx = c + (j / cols - 0.5) * 11, i = k * (cols + 1) + j; sp.push(xx, y, base - s); sl.push((known[i] ??= Math.max(-0.4, Math.min(2, y - shape.height(xx, s)))), 4 + 5 * soft(s / 11, 3), 2, 0.4); } }
      for (let k = 0; k < rows; k++) for (let j = 0; j < cols; j++) { const a = at + k * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1; si.push(a, b, d, a, d, c); }
      for (const f of route.falls) {
        yield;
        const s = v.s0 + f.s, bed = v.y0 + route.bed(f.s), id = chance(f.s, 7), top = f.side ? bed + f.top : v.y0 + f.top, x = f.side ? f.side * 20.4 : f.x, deep = top - bed + 0.5;
        const foot = f.side ? fall(x, top, s, -f.side, 0, f.wide, deep, 1.3, id, 2.4) : fall(x, top, s, 0, f.way, f.wide, deep, 0.7, id, 2.2, 0.8, 0.12), low = f.side ? bed : v.y0 + route.y(f.s) - 4;
        if (!f.side) curtains.push({ s: s + f.way * 0.9, x, wide: f.wide / 2 + 0.5, y: top });
        for (let k = 0; k < 20; k++) { const r = (i: number) => chance(k * 3.1 + f.s, i); fog.push(foot.x + (r(1) - 0.5) * (f.side ? 5 : f.wide), (k < 12 ? bed + 1.5 : low) + 3 * r(2), base - (foot.s + (r(3) - 0.5) * (f.side ? f.wide * 1.5 : 3)), 2.6 + 2.8 * r(4)); }
        loud.push({ x, y: f.side ? bed + 10 : low + 4, s, big: 1 });
      }
      for (let r = EDGE + 60; r < route.roof - 40; r += 46) loud.push({ x: route.river(r), y: v.y0 + route.bed(r), s: v.s0 + r, big: 0.35 });
    }
    for (const c of shape.caves) for (const [s, way] of [[c.a - 0.75, -1], [c.b + 0.75, 1]] as const) {
      yield; if (way > 0 && c.shut) continue;
      const y = shape.smooth(s), top = shape.top(s) ?? y, rim = Math.max(6.5, Math.min(9.3, c.y - top - 0.3)); fall(0, top + rim, s - way * 0.35, 0, way, 8.6, (shape.valleyAt(s) ? 34 : 6.6) + rim - 6.5, 0.55, chance(s, 3), 0.6, shape.valleyAt(s) ? 0.5 : 0.8, 0.17);
      for (const side of [-1, 1]) fall(side * 3.4, top + rim - 0.3, s, 0, way, 2.2, rim - 0.2, 0.75, chance(s, 5 + side), 0.5, 0.9);
      curtains.push({ s: s + way * 0.4, x: 0, wide: 4.6, y: top });
      for (let k = 0; k < 34; k++) { const r = (i: number) => chance(k * 3.1 + s, i); fog.push(((k + r(1)) / 34 - 0.5) * 9, top + 0.15 + 0.5 * r(2) ** 2, base - (s + way * (0.5 + 1.3 * r(3))), 0.9 + 1.3 * r(4)); }
      for (let k = 0; k < 260; k++) { const r = (i: number) => chance(k * 1.7 + s, i + 20); wet.push((r(1) - 0.5) * 7.6, top + 0.03, base - (s + way * (0.35 + 0.4 * r(2))), 0.55); }
      loud.push({ x: 0, y: top + 2, s, big: 0.6 });
    }
    this.curtains = curtains; this.loud = loud; this.base = base;
    const fill = (mesh: Mesh, a: number[], b: number[] | null, c: number[], i: number[]) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(a.length ? a : [0, 0, 0, 0, 0, 0, 0, 0, 0]), 3)); g.setAttribute('normal', new BufferAttribute(b ? new Float32Array(b.length ? b : a.length ? b : [0, 1, 0, 0, 1, 0, 0, 1, 0]) : new Float32Array((a.length || 9)).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('flow', new BufferAttribute(new Float32Array(c.length ? c : Array<number>(12).fill(0)), 4)); g.setIndex(i.length ? i : [0, 1, 2]); mesh.geometry.dispose(); mesh.geometry = g; mesh.visible = a.length > 0; };
    fill(this.sheet, p, n, look, index); fill(this.stream, sp, null, sl, si);
    for (const [mesh, list, max] of [[this.mist, fog, PUFFS], [this.spray, wet, DROPS], [this.wisp, veil, WISPS]] as const) { const g = mesh.geometry as InstancedBufferGeometry, a = g.attributes.home as InstancedBufferAttribute, c = Math.min(max, list.length / 4); a.array.set(list.slice(0, c * 4)); a.needsUpdate = true; g.instanceCount = c; mesh.visible = c > 0; if (mesh === this.wisp) { const w = g.attributes.way as InstancedBufferAttribute; w.array.set(veilWay.slice(0, c * 2)); w.needsUpdate = true; } }
  }
  place(originS: number) { for (const m of [this.sheet, this.stream, this.mist, this.spray, this.wisp]) m.position.z = originS - this.base; }
}

/** Water shows only where its rocks and its bed stand already: the land grows to some 210 m ahead. It comes out of the mist dot by dot. */
const built = (): N => smoothstep(206, 176, positionWorld.sub(shared.eye).length()).greaterThan(grain.mul(0.98).add(0.01));

/** Falling water. What is seen moves by the time each part has been falling, so it gets faster and longer on its way down, as real water does. */
/** The noise without its ragged finest detail, however close one looks, and calm where it gets smaller than the dots of the picture. */
const mild = (at: N, least: number): N => { const p = at.mul(noiseTexture.image.width), dx = p.dFdx(), dy = p.dFdy(); return noise(at).level(T3.log2(T3.max(dot(dx, dx), dot(dy, dy)).max(1e-6)).mul(0.5).add(0.6).max(least)); };
function falling() {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }), f = varying(attribute('flow', 'vec4')), t = f.y.sub(shared.time.mul(0.92)), x = f.x, n = varying(normalLocal).normalize();
  const bunch = mild(vec2(x.div(5.2), t.mul(0.55)), 3), rope = mild(vec2(x.div(1.9).add(bunch.x.mul(0.2)), t.mul(0.9).add(0.3)), 2), thread = mild(vec2(x.div(0.9).add(rope.y.mul(0.16)), t.mul(0.4)), 1), froth = mild(vec2(x.div(1.1).add(thread.x.mul(0.05)), t.mul(1.5)), 2);
  // Bunches of water race down with a round head and leave a torn tail behind them.
  const race = fract(t.mul(1.25).add(rope.y.mul(1.7)).add(bunch.w.mul(1.3))), comet = race.mul(race).mul(smoothstep(1, 0.8, race)).mul(smoothstep(0.1, 0.7, f.y));
  const body = bunch.x.mul(0.24).add(rope.x.mul(0.22)).add(thread.z.mul(0.26)).add(froth.w.mul(0.17)).add(comet.mul(0.2)).sub(0.02), rim = smoothstep(0, 0.34, f.z.add(rope.z.sub(0.5).mul(0.42)).add(thread.y.sub(0.5).mul(0.2))), thick = body.mul(rim).add(rim.mul(0.16)).toVar();
  // Over the rim it slides as a smooth skin; the longer it falls, the more air gets into it, until it is a white veil.
  const old = smoothstep(0.05, 0.9, f.y), dense = saturate(thick.sub(f.w).mul(mix(4.2, 3, old)).add(0.16)).toVar(), air = saturate(dense.mul(0.55).add(old.mul(0.3)).add(froth.y.sub(0.5).mul(0.5)).add(thread.w.sub(0.5).mul(0.45)).add(comet.mul(0.25)));
  const near = positionWorld.distance(shared.eye), eye = normalize(positionWorld.sub(shared.eye)), against = pow(saturate(dot(eye, now.sun)), 4), side = saturate(dot(n, now.sun)).mul(0.6).add(0.4);
  m.opacityNode = dense.mul(dense.mul(-0.6).add(1.6)).mul(mix(0.62, 0.94, air)).mul(smoothstep(206, 176, near)).mul(smoothstep(0.3, 1.5, near)).mul(smoothstep(-0.32, 0.02, f.y.add(thread.x.sub(0.5).mul(0.12))));
  // Clear water is dark and blue-green, broken water white; light comes in from the sky and shines through from behind.
  const lit = mix(vec3(0.07, 0.11, 0.115), vec3(0.5, 0.56, 0.6), air).mul(mix(0.35, 1.25, smoothstep(0.25, 0.75, thread.w.mul(0.55).add(froth.z.mul(0.45)))));
  m.colorNode = lit.mul(sky.even.mul(0.42).add(sky.beam.mul(side.mul(0.013).add(against.mul(0.022)))).add(lampHere().mul(0.8))); m.mrtNode = stillVelocity();
  return m;
}

/** A clear stream over stones: dark where it is deep, white where it breaks, with the net of light on its bed. */
function flowing(art: ForestArt) {
  const m = new Surface({ side: DoubleSide }), f = varying(attribute('flow', 'vec4')), deep = f.x, down = f.y, p = vec2(positionWorld.x, positionWorld.z.sub(shared.origin)), turn = varying(attribute('flow', 'vec4').z), along = step(1.5, turn), dir = turn.negate().mul(along.oneMinus());
  m.maskNode = built();
  // Two copies of the waves run along and take turns, so that they never stretch.
  const speed = mix(3.4, 1.7, smoothstep(2, 26, down)), move = (k: number) => { const c = fract(shared.time.mul(0.55).add(k)); return { at: vec2(p.x.sub(dir.mul(speed).mul(c.sub(0.5)).mul(1.8)), p.y.add(along.mul(speed).mul(c.sub(0.5)).mul(3.2))).add(k * 3.7), w: abs(c.mul(2).sub(1)).oneMinus() }; }, a = move(0), b = move(0.5);
  // Down a steep valley the water is drawn out into long streaks, and rapids follow on quiet stretches.
  const drawn = mix(vec2(1, 1), vec2(0.62, 0.2), along), wild = noise(p.div(vec2(23, 71))).x.mul(0.6).add(noise(p.div(vec2(9.3, 19)).add(0.4)).y.mul(0.4)).sub(0.52).mul(1.5).mul(along), both = (g: (at: N) => N) => g(a.at.mul(drawn)).mul(a.w).add(g(b.at.mul(drawn)).mul(b.w)), bent = noise(p.div(vec2(19.7, 14.3))).zw.sub(0.5).mul(vec2(3.4, 2.6)).add(noise(p.div(6.1).add(0.3)).wz.sub(0.5).mul(0.9)), skew = (q: N) => { const o = q.add(bent); return vec2(o.x.mul(0.86).add(o.y.mul(0.51)), o.y.mul(0.86).sub(o.x.mul(0.51))); },
    // The pattern is small and comes back every few metres: bent and turned out of line with the stream nobody sees the squares.
    broad = both((q) => noise(skew(q).div(vec2(4.3, 2.9)))), fine = both((q) => noise(skew(q).yx.div(vec2(1.13, 0.83)))), calmer = noise(p.div(vec2(15.1, 9.7)).add(0.7)).x.sub(0.5).mul(0.55).mul(along.oneMinus());
  const near = smoothstep(11, 1.5, down), slope = broad.zy.sub(0.5).mul(0.75).add(fine.wz.sub(0.5).mul(0.85)).mul(mix(0.5, 1.5, near)), wave = slideWake(vec2(positionWorld.x, positionWorld.z)), n = normalize(vec3(slope.x.add(wave.x.mul(0.45)), 1, slope.y.add(wave.y.mul(0.45))));
  const eye = normalize(positionWorld.sub(shared.eye)), into = normalize(vec3(eye.x, eye.y.mul(1.33).min(-0.35), eye.z)), d = deep.max(0.02), floorAt = p.add(into.xz.div(into.y.negate()).mul(d)).add(slope.mul(d).mul(0.35));
  const bed = texture(art.ground.color, floorAt.div(1.9)).depth(LAYERS.stones).rgb;
  const web = (q: N, k: number) => { const w = noise(q.div(1.5).add(shared.time.mul(0.021 * k))).yz.sub(noise(q.div(1.1).sub(shared.time.mul(0.017 * k))).wy); return smoothstep(0.16, 0, abs(w.x)).add(smoothstep(0.13, 0, abs(w.y))); };
  const light = web(floorAt, 1).mul(web(floorAt.add(4.7), -1).add(0.35)).mul(0.9).add(0.55), clear = exp(vec3(1.25, 0.62, 0.72).mul(d.mul(1.6)).negate());
  const foam = smoothstep(0.5, 0.78, broad.x.mul(0.4).add(fine.x.mul(0.45)).add(near.mul(0.42)).add(smoothstep(0.1, 0.0, deep).mul(0.18)).add(fine.y.mul(0.1)).add(wild).add(calmer).sub(0.09)).mul(0.85).max(wave.z.mul(0.95));
  m.colorNode = mix(mix(vec3(0.016, 0.036, 0.03), bed.mul(light).mul(0.85), clear), vec3(0.46, 0.5, 0.5), foam);
  // It shows the wood above it, torn by its waves, and less of it the steeper one looks in.
  const gentle = normalize(vec3(n.x.mul(0.42), 1, n.z.mul(0.42))), back = T3.reflect(eye, gentle), way = normalize(vec3(back.x, back.y.max(0.03), back.z)), wood = echoed(way), mirror = pow(saturate(dot(eye.negate(), gentle)).oneMinus(), 4).mul(0.9).add(0.04).mul(foam.oneMinus());
  m.aoNode = mix(0.16, 0.85, foam);
  m.roughnessNode = mix(0.09, 0.65, foam); m.metalnessNode = float(0); m.normalNode = cameraViewMatrix.transformDirection(n);
  m.emissiveNode = (m.colorNode as N).mul(lampHere().add(sky.even.mul(0.3))).add(foam.mul(sky.even).mul(0.02)).add(mix(sky.hazeFlat.mul(sky.flat).mul(0.4), wood.rgb, wood.a).mul(mirror));
  m.mrtNode = stillVelocity();
  return m;
}

const lots = (count: number) => {
  const g = quads(), a = new InstancedBufferAttribute(new Float32Array(count * 4), 4); a.setUsage(DynamicDrawUsage); g.setAttribute('home', a);
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => chance(i * 1.31, 5)), 4)); g.instanceCount = 0; return g;
};
const place = (at: N): N => T3.modelWorldMatrix.mul(vec4(at, 1)).xyz;
/** Mist that stands and drifts where water lands. */
function puffs(count: number) {
  const h = attribute('home', 'vec4'), s = attribute('seed', 'vec4'), beat = shared.time.div(mix(3.2, 5.6, s.x)).add(s.y), life = fract(beat), right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const at = h.xyz.add(vec3(shared.wind.x.mul(0.35), mix(0.4, 1.4, s.z), shared.wind.y.mul(0.35)).mul(life.mul(1.6))), size = h.w.mul(mix(0.6, 1.5, life)), m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  m.positionNode = at.add(right.mul(positionGeometry.x.mul(size))).add(up.mul(positionGeometry.y.mul(size)));
  const near = varying(place(at).distance(shared.eye)), k = varying(life), seed = varying(s.w), q = uv().sub(0.5), wisp = noise(uv().mul(0.3).add(vec2(seed.mul(3), seed.mul(7).sub(k.mul(0.1))))), eye = normalize(positionWorld.sub(shared.eye)), against = pow(saturate(dot(eye, now.sun)), 5);
  m.colorNode = sky.even.mul(vec3(0.26, 0.29, 0.33)).add(sky.beam.mul(against.mul(0.012).add(0.004))).add(varying(lampLight(place(at), vec3(0), float(0.4)).mul(0.12).min(vec3(0.16)))); m.opacityNode = pow(smoothstep(0.5, 0, q.length().add(wisp.y.sub(0.5).mul(0.34))), 1.7).mul(smoothstep(0.3, 0.8, wisp.x.mul(0.6).add(wisp.z.mul(0.4)))).mul(smoothstep(0, 0.2, k)).mul(smoothstep(1, 0.55, k)).mul(0.5).mul(smoothstep(0.6, 3.2, near)); m.mrtNode = stillVelocity();
  const mesh = new Mesh(lots(count), m); mesh.frustumCulled = false; mesh.renderOrder = 17; return mesh;
}
/** Torn bits of water that have left the strands: they fall beside them, grow wide and thin, and drift off with the air. */
function wisps(count: number) {
  const h = attribute('home', 'vec4'), s = attribute('seed', 'vec4'), w = attribute('way', 'vec2'), long = h.w, beat = shared.time.div(long).add(s.y), life = fract(beat), turn = fract(sin(floor(beat).mod(53).add(s.x.mul(40)).mul(12.99)).mul(437.5)), t = life.mul(long);
  const drift = vec3(shared.wind.x, 0, shared.wind.y).mul(t.mul(t).mul(0.1)), v = vec3(w.x, t.mul(-G * 0.9), w.y), at = h.xyz.add(vec3(w.x, 0, w.y).mul(t.mul(mix(0.85, 1.35, turn)))).add(drift).sub(vec3(0, t.mul(t).mul(G * 0.45), 0)), eyeAt = place(at), side = normalize(T3.cross(normalize(v), shared.eye.sub(eyeAt)));
  const wide = mix(0.35, 1.15, s.z).mul(t.mul(0.75).add(0.45)), tall = wide.mul(1.1).add(v.length().mul(0.14)), m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
  m.positionNode = at.add(side.mul(positionGeometry.x.mul(wide))).sub(normalize(v).mul(positionGeometry.y.mul(tall)));
  const q = uv().sub(0.5), k = varying(life), a = varying(s.w).mul(9).add(varying(turn).mul(5)), tear = noise(vec2(uv().x.mul(0.22).add(a), uv().y.mul(0.2).add(a.mul(1.7)))), fine = noise(vec2(uv().x.mul(0.7).add(a), uv().y.mul(0.42).sub(a))), d = varying(eyeAt.distance(shared.eye)), eye = normalize(positionWorld.sub(shared.eye)), against = pow(saturate(dot(eye, now.sun)), 4);
  // Dense at its lower front, torn above.
  const shape = smoothstep(0.5, 0.05, length2(q)).mul(smoothstep(0.32, 0.72, tear.x.mul(0.6).add(fine.y.mul(0.4)).add(uv().y.oneMinus().mul(0.16))));
  m.colorNode = sky.even.mul(vec3(0.27, 0.3, 0.34)).add(sky.beam.mul(against.mul(0.014).add(0.004))).add(varying(lampLight(eyeAt, vec3(0), float(0.4)).mul(0.2).min(vec3(0.2)))); m.opacityNode = shape.mul(smoothstep(0, 0.12, k)).mul(smoothstep(1, 0.8, k)).mul(0.5).mul(smoothstep(0.8, 2.5, d)); m.mrtNode = stillVelocity();
  const g = lots(count), way = new InstancedBufferAttribute(new Float32Array(count * 2), 2); way.setUsage(DynamicDrawUsage); g.setAttribute('way', way); const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 16; return mesh;
}
const length2 = (q: N): N => q.length();
/** Single drops that jump up where water hits stone. */
function drops(count: number) {
  const h = attribute('home', 'vec4'), s = attribute('seed', 'vec4'), beat = shared.time.div(mix(0.5, 0.95, s.x)).add(s.y), life = fract(beat), turn = floor(beat).mod(61), r = fract(sin(vec3(s.w.add(turn.mul(0.13)), s.z.add(turn.mul(0.27)), s.x.add(turn.mul(0.41))).mul(vec3(91.7, 47.3, 73.1))).mul(4375.8));
  const t = life.mul(mix(0.5, 0.95, s.x)), v = vec3(r.x.sub(0.5).mul(4.4), r.y.mul(3.6).add(1.2), r.z.sub(0.5).mul(4.4)).mul(h.w), at = h.xyz.add(v.mul(t)).sub(vec3(0, t.mul(t).mul(4.9), 0)), way = v.sub(vec3(0, t.mul(9.8), 0)), eyeAt = place(at), side = normalize(T3.cross(way, shared.eye.sub(eyeAt))), d = eyeAt.distance(shared.eye), wide = d.mul(0.0013).max(0.005).mul(mix(0.7, 1.7, s.w));
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide }); m.positionNode = at.add(side.mul(positionGeometry.x.mul(wide))).add(way.mul(positionGeometry.y.mul(0.028)).add(normalize(way).mul(positionGeometry.y.mul(wide))));
  m.colorNode = sky.even.mul(0.36).add(sky.beam.mul(0.014)).add(varying(lampLight(eyeAt, vec3(0), float(0.6)))); m.opacityNode = smoothstep(0.5, 0.1, uv().sub(0.5).length()).mul(step(0.02, varying(life))).mul(smoothstep(60, 25, varying(d))).mul(smoothstep(0.4, 1.2, varying(d))).mul(0.75); m.mrtNode = stillVelocity();
  const mesh = new Mesh(lots(count), m); mesh.frustumCulled = false; mesh.renderOrder = 18; return mesh;
}
