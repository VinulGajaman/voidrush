import { FrontSide, MeshStandardMaterial, Quaternion, Vector3, type Scene } from 'three/webgpu';
import type { Runner } from '../sim/runner';
import type { Art } from './assets';
import type { View } from './camera';
import { LEGS, LEG, MID, Skeleton27, blend, gone, halt, sliding, matching, mirrorFits, recorded, running, stance, timeOf, type Clip, type Extra } from './figure';
import { Gear } from './gear';
import { Limb, ambient } from './limbs';
import { strideLength } from './stride';
import { Surface, T3, noise, shared, type N } from './surface';
import { now, sky } from './weather';
const { attribute, atan, bumpMap, float, floor, fract, mix, reflectVector, normalMap, normalView, positionGeometry, positionViewDirection, saturate, sin: wave, smoothstep, step, texture, uv, vec2, vec3 } = T3;

/** A soft light from where the eyes are, as film crews give their actors, so that he never becomes a black shape. */
const fill = (tone: N): N => tone.mul(saturate(normalView.dot(positionViewDirection)).mul(0.26).add(0.05)).mul(vec3(0.9, 0.95, 1.05)).mul(mix(0.75, 0.3, sky.lights));
/** Light from the sky behind draws his outline, as in films: only on what turns away from the eyes and looks up a little. */
const edge = (rough: N): N => { const k = saturate(normalView.dot(positionViewDirection)).oneMinus(), k2 = k.mul(k); return mix(sky.hazeCool, sky.hazeWarm, saturate(normalView.x.mul(0.5).add(0.5))).mul(k2.mul(k2)).mul(saturate(normalView.y.mul(0.6).add(0.55))).mul(rough.oneMinus().mul(0.7).add(0.35)).mul(mix(1.1, 2.6, sky.lights)); };
/** Finer than the pictures of the model go: weave and scratches, as a change of height. */
const relief = (height: N, much: number): N => bumpMap(height, float(much));
const { min, max, sin, exp, hypot, sqrt } = Math;
const clamp = (v: number, a: number, b: number) => min(b, max(a, v)), smooth = (k: number) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

/** What the runner did at one moment. `kind`: 0 on firm ground, 1 in the air, 2 along a wall, 3 with the hands, 4 on something that is gone afterwards. */
interface Mark { t: number; x: number; y: number; s: number; kind: number; vs: number; side: number; low: boolean; incline: number; mode: string }
/** A stretch without firm ground. `t1` is NaN until the runner has landed. */
interface Gap { t0: number; t1: number; s0: number; s1: number; y0: number; y1: number; worst: number; /** When he will probably land. */ guess: number }
const GONE = new Set<string>(['plank', 'train', 'slab', 'girder', 'panel']), HANDS = new Set<string>(['climb', 'hang', 'mantle', 'swing', 'zip', 'dead']);
const KEEP = 1600, G = 14, ANY = 1e9;

/** Glowing parts of the armour and the two lamps on the shoulders. */
function kit() {
  const m = new Surface(), paint = attribute('color', 'vec4'), more = uv(), metal = more.x, id = more.y.oneMinus().mul(8), is = (k: number) => step(id.sub(k).abs(), 0.5);
  const wear = noise(positionGeometry.xy.add(positionGeometry.zz).mul(2.1)), fine = noise(positionGeometry.zy.mul(7.3));
  // Dust in the lower parts, fine scratches, and rain that makes it shine.
  const dust = smoothstep(0.45, 0.95, wear.y.mul(0.7).add(smoothstep(0.9, 0.1, positionGeometry.y).mul(0.35))), tone = mix(paint.rgb.mul(mix(0.78, 1.08, wear.x)), vec3(0.16, 0.14, 0.12), dust.mul(0.4));
  // Paint worn through to bare metal in thin long scratches; dirt has gathered where two plates meet.
  const long = noise(positionGeometry.xy.mul(vec2(3.1, 21)).add(positionGeometry.z)), bare = smoothstep(0.80, 0.90, long.w.mul(0.65).add(wear.z.mul(0.42))).mul(is(0)), worn = mix(tone.mul(mix(0.62, 1.05, smoothstep(0.25, 0.7, fine.x))), vec3(0.42, 0.44, 0.47), bare);
  m.colorNode = worn; const rough = mix(paint.a.mul(mix(0.7, 1.3, fine.z)), 0.82, dust.mul(0.6)).sub(bare.mul(0.25)).mul(mix(1, 0.42, now.soak)).clamp(0.08, 1);
  m.roughnessNode = rough; m.metalnessNode = mix(metal, 0.95, bare); m.normalNode = relief(fine.y.mul(0.35).sub(bare.mul(0.7)), 0.0011);
  const beat = fract(shared.time.mul(1.45)), flash = (at: number) => { const k = fract(beat.sub(at)); return step(k, 0.09).add(step(0.14, k).mul(step(k, 0.23))); };
  const red = vec3(1, 0.045, 0.02), glow = red.mul(is(1)).mul(mix(1.9, 3.4, sky.lights)).add(vec3(1, 0.95, 0.86).mul(is(2)).mul(5)).add(vec3(0.8, 0.86, 0.92).mul(is(3)).mul(mix(0.16, 0.75, sky.lights)))
    .add(red.mul(is(4)).mul(flash(0)).mul(16)).add(red.mul(is(5)).mul(flash(0.5)).mul(16));
  m.emissiveNode = ambient(worn).add(fill(worn)).add(edge(rough)).add(glow);
  return m;
}
function clothes(from: MeshStandardMaterial) {
  const m = new Surface({ side: FrontSide }), orm = texture(from.roughnessMap!, uv()), color = texture(from.map!, uv()).rgb;
  const wear = noise(positionGeometry.xy.mul(1.3).add(positionGeometry.zz)), tone = color.mul(mix(0.8, 1.12, wear.x)).mul(mix(1, 0.62, now.soak));
  m.colorNode = tone; m.normalNode = normalMap(texture(from.normalMap!, uv()), vec2(1.15, 1.15));
  // The visor is dark curved glass: it mirrors the sky, and behind it a red light burns, strongest low down in the middle, with fine lines of a display.
  const visor = smoothstep(0.08, 0.5, orm.r), rough = mix(orm.g.mul(mix(1, 0.6, now.soak)), 0.05, visor).clamp(0.05, 1);
  m.roughnessNode = rough; m.metalnessNode = orm.b.mul(0.8).mul(visor.oneMinus()); m.colorNode = mix(tone, vec3(0.012, 0.006, 0.007), visor);
  const face = saturate(normalView.dot(positionViewDirection)), lines = smoothstep(0.35, 0.65, fract(positionGeometry.y.mul(420))).mul(0.35).add(0.75), inside = face.mul(face).mul(smoothstep(1.735, 1.645, positionGeometry.y).mul(1.2).add(0.16)).mul(lines), k = face.oneMinus(),
    // What he looks at stands in the glass: the open sky, and dark houses of different heights before it.
    far = reflectVector, row = atan(far.x, far.z).mul(9), tops = fract(wave(floor(row).mul(12.9898)).mul(43758.5453)).mul(0.3).add(0.02), open = smoothstep(tops.sub(0.012), tops.add(0.012), far.y),
    above = mix(sky.hazeWarm, sky.hazeCool, smoothstep(0.05, 0.75, far.y)).mul(1.5), mirror = mix(above.mul(0.06), above, open).mul(k.mul(k).mul(k).mul(0.85).add(0.16));
  m.emissiveNode = mix(ambient(tone).add(fill(tone.add(0.012))).add(edge(rough)), vec3(1, 0.03, 0.012).mul(inside).mul(mix(0.55, 1.15, sky.lights)).add(mirror), visor);
  return m;
}

/** Being caught, in seconds since his hand closed: the other hand comes up to the eyes, it gets dark, it is over. */
export const CATCH = { hand: 1.6, dark: 2.12, over: 2.75 };
/** Lengths of his arm. */
const UPPER = 0.2975, FORE = 0.2152;

type Act = 'stride' | 'slide' | Clip;
/** What a foot has hold of: it stays there until it is lifted. */
interface Hold { on: boolean; x: number; y: number; s: number; dx: number; dy: number; ds: number }

/** The security guard who runs after the player. He goes where the player went, a moment later, and is only drawn while somebody looks back. */
export class Guard {
  /** Something to hear: a step, a shout, breath. `near` is 0 to 1. */
  onSound: (what: 'step' | 'land' | 'hey' | 'stop' | 'leap', near: number, side: number) => void = () => {};
  /** Where he is, in the course. */
  x = 0; y = 0; s = -99; v = 0;
  state: 'away' | 'run' | 'link' | 'stop' | 'open' | 'grab' = 'away';
  /** How close he is to getting hold of the runner: 0 far enough, 1 an arm's length. Stumbles and hard landings raise it, clean running lets it sink. */
  threat = 0;
  /** Seconds since his hand closed, and where the shoulder and the eyes are that he reaches for (course height and side, metres ahead of the runner). */
  held = 0; readonly shoulder = new Vector3(); readonly eyes = new Vector3();
  private limb: Limb; private bones: Skeleton27; private gear: Gear; private originWas = 0;
  private marks: Mark[] = []; private head = 0; private gaps: Gap[] = [];
  private cursor = 0; private rate = 1; private phase = 0; private drive = 0; private way = 0; private lean = 0;
  private now = stance(); private aim = stance(); private from = stance(); private fade = 1; private fadeTime = 0.2;
  private act: Act = 'stride'; private actAt = 0; private flipped = false;
  private holds: Hold[] = [0, 1].map(() => ({ on: false, x: 0, y: 0, s: 0, dx: 0, dy: 0, ds: 0 }));
  private dip = 0; private dipSpeed = 0; private wall = 0; private slope = 0; private pitchOver = 0; private rested = 0;
  private hop = { t: 0, time: 1, up: 0, x0: 0, y0: 0, s0: 0, x1: 0, y1: 0, s1: 0, cursor: 0 };
  private stopAt = ANY; private unseen = 0; private clock = 0; private called = 0; private jumps = 0;
  private extra: Extra = { look: new Vector3(0, 1.5, -8), follow: 1, grip: [0.9, 0.9], breath: 0, palm: 0 };
  private root = new Vector3(); private turn = new Quaternion(); private q = new Quaternion(); private a = new Vector3(); private back = new Quaternion();

  constructor(scene: Scene, art: Art) {
    this.limb = new Limb(scene, art.guard!, false, (m) => (m.name === 'guard_kit' ? kit() : clothes(m)));
    const { limb } = this;
    this.bones = new Skeleton27({ rest: (n) => limb.rest.get(n)!, set: (n, at, turn) => limb.set(n, at, turn) });
    this.gear = new Gear(limb); this.reset();
  }
  get visible() { return this.limb.meshes[0].visible; }
  set visible(v: boolean) { for (const m of this.limb.meshes) m.visible = v; }
  showAll() { this.visible = true; }

  reset() {
    this.cornered = -1; this.threat = this.held = this.reach = 0; this.calls = 9; this.marks.length = 0; this.head = 0; this.gaps.length = 0; this.state = 'away'; this.offX = this.offS = 0; this.v = 0; this.cursor = 0; this.rate = 1; this.phase = 0; this.act = 'stride'; this.fade = 1; this.visible = false; this.unseen = 9; this.s = -99; this.stopAt = ANY;
    this.dip = this.dipSpeed = this.wall = this.slope = this.lean = this.way = this.drive = this.pitchOver = this.clock = this.rested = this.jumps = 0; this.called = 0; this.bones.reset(); this.gear?.reset(); for (const h of this.holds) { h.on = false; h.dx = h.dy = h.ds = 0; }
  }

  // ---- the way ----

  private record(r: Runner) {
    const last = this.marks.at(-1); if (last && r.time <= last.t) return;
    const kind = HANDS.has(r.mode) ? 3 : r.on && GONE.has(r.on.look!) && r.mode !== 'air' ? 4 : r.mode === 'wall' ? 2 : r.mode === 'air' || r.mode === 'vault' ? 1 : 0;
    this.marks.push({ t: r.time, x: r.x, y: r.y, s: r.s, kind, vs: r.vs, side: r.side, low: r.mode === 'slide', incline: r.grounded ? r.incline : 0, mode: r.diving ? 'dive' : r.mode });
    if (this.marks.length > KEEP * 1.5) { const cut = this.marks.length - KEEP; this.marks.splice(0, cut); this.head = max(0, this.head - cut); }
    const open = this.gaps.at(-1);
    if (kind === 0) { if (open && open.t1 !== open.t1) { open.t1 = r.time; open.s1 = r.s; open.y1 = r.y; } }
    else if (!open || open.t1 === open.t1) { const fall = r.mode === 'air' ? r.predictLanding().time : 0.7; this.gaps.push({ guess: r.time + (fall < 9 ? fall : 1), t0: last?.t ?? r.time, t1: NaN, s0: last?.s ?? r.s, s1: r.s, y0: last?.y ?? r.y, y1: r.y, worst: kind }); }
    else open.worst = max(open.worst, kind);
    // Whoever jumps for a bar cannot be followed by just jumping after them: he sees it coming.
    if (kind === 1 && r.graspIn()) this.gaps.at(-1)!.worst = 3;
    if (this.gaps.length > 40) this.gaps.shift();
  }
  private spot: Mark = { t: 0, x: 0, y: 0, s: 0, kind: 0, vs: 8, side: 1, low: false, incline: 0, mode: 'run' };
  private at(t: number): Mark {
    const m = this.marks, o = this.spot; let i = min(this.head, m.length - 1);
    while (i > 0 && m[i].t > t) i--; while (i < m.length - 2 && m[i + 1].t <= t) i++;
    this.head = i; const a = m[i], b = m[min(i + 1, m.length - 1)], k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    o.t = t; o.x = a.x + (b.x - a.x) * k; o.y = a.y + (b.y - a.y) * k; o.s = a.s + (b.s - a.s) * k; o.vs = max(0.5, a.vs); o.kind = a.kind; o.side = a.side; o.low = a.low; o.incline = a.incline; o.mode = a.mode;
    return o;
  }

  /** Puts him on the way `gap` seconds behind the runner. */
  private join(t: number) { const p = this.at(t); this.offX = this.offS = 0; this.cursor = t; this.x = p.x; this.y = p.y; this.s = p.s; this.v = p.vs; this.state = 'run'; this.stopAt = ANY; this.act = 'stride'; this.fade = 1; this.phase = Math.random(); this.bones.reset(); this.gear?.reset(); for (const h of this.holds) { h.on = false; h.dx = h.dy = h.ds = 0; } }

  /** The opening: he stands `behind` metres back, calls, and breaks into a run. */
  open(r: Runner, behind: number, from = 0) {
    this.reset(); this.state = 'open'; this.x = 0.25; this.y = r.y; this.s = r.s - behind; this.visible = true; this.act = 'point'; this.actAt = min(0.9, from / timeOf('point')); this.clock = from; this.called = from > 0.5 ? 1 : 0;
    // The first metres of the way, which nobody has run yet.
    for (let k = 0; k <= 60; k++) { const s = this.s + (behind * k) / 60; this.marks.push({ t: r.time - 3 + (3 * k) / 61, x: 0.25 * (1 - k / 60) + r.x * (k / 60), y: r.y, s, kind: 0, vs: behind / 3, side: 1, low: false, incline: 0, mode: 'run' }); }
  }

  /** Goes on from the film: he is already running behind the runner, and calls. */
  follow(r: Runner) {
    this.reset(); this.calls = 0;
    for (let k = 0; k <= 60; k++) { const t = 1.6 * (1 - k / 60); this.marks.push({ t: r.time - t - 0.001, x: r.x, y: r.y, s: r.s - t * r.vs, kind: 0, vs: r.vs, side: 1, low: false, incline: 0, mode: 'run' }); }
    this.join(r.time - 0.72); this.clock = 0;
  }
  private calls = 9;

  private begin(act: Act, fade: number, mirror?: boolean) {
    this.from.set(this.now); this.fade = 0; this.fadeTime = fade;
    if (act === 'stride') this.phase = matching(this.now, max(3, this.v), this.drive); else { this.flipped = mirror ?? (act === 'slide' ? this.jumps++ % 2 > 0 : mirrorFits(this.now, act, 0.12)); this.actAt = 0; }
    this.act = act;
  }
  private leap(x1: number, y1: number, s1: number, cursor: number) {
    const h = this.hop, up0 = max(this.y, y1) + 0.55 - this.y, fall = this.y + up0 - y1, across = hypot(s1 - this.s, x1 - this.x), time = max(sqrt((2 * up0) / G) + sqrt((2 * fall) / G), across / 12.5);
    Object.assign(h, { t: 0, time, up: (y1 - this.y) / time + (G * time) / 2, x0: this.x, y0: this.y, s0: this.s, x1, y1, s1, cursor });
    this.state = 'link'; this.v = across / time; this.begin(this.jumps++ % 2 ? 'leapB' : 'leapA', 0.1); this.onSound('leap', this.near, this.side);
  }
  private near = 0; private side = 0; private reach = 0;

  /** Something went wrong for the runner, or well: he comes nearer or falls back. */
  press(k: number) { this.threat = clamp(this.threat + k, 0, 1.15); }
  /** Whether he is near enough, on his feet, with floor to stop on, to take hold now. */
  canGrab(r: Runner) {
    if (this.threat < 1 || this.state !== 'run' || this.act !== 'stride' || this.fade < 1 || this.wall || r.mode !== 'run' || r.modeTime < 0.25) return false;
    const gap = r.s - this.s; return gap > 0.62 && gap < 1.75 && Math.abs(r.y - this.y) < 0.15 && Math.abs(r.x - this.x) < 0.6 && r.freeAhead(6.5);
  }
  /** The runner has run into something and stands there: his steps come closer, until he is there. */
  corner(r: Runner) { this.cornered = r.freeBehind() ? 0 : -1; this.stepIn = 0.16; }
  private cornered = -1; private stepIn = 0;
  /** Whether he comes to fetch the runner, and whether he has arrived. */
  get comes() { return this.cornered >= 0; }
  get arrived() { return this.cornered >= 0.92; }
  /** From wherever he was he is now one step behind the runner. Nobody has looked round, so nobody sees him change his place. */
  seize(r: Runner) {
    const gap = r.s - this.s; this.cornered = -1;
    if (this.state !== 'run' || this.act !== 'stride' || gap < 0.62 || gap > 1.9 || Math.abs(r.y - this.y) > 0.1 || Math.abs(r.x - this.x) > 0.5) {
      this.record(r); this.join(r.time); this.offX = this.offS = 0; this.x = this.wasX = r.x - 0.12; this.y = r.y; this.s = r.s - 1.42; this.v = 3.4; this.way = this.slope = this.wall = this.pitchOver = 0; running(this.now, 3.4, this.phase, 0);
    }
    this.grab();
  }
  grab() { this.state = 'grab'; this.held = 0; this.stopAt = ANY; this.onSound('stop', 1, 0); }

  /** Every picture, also while nobody looks. `looking`: 0 to 1, how far the runner has turned round. `dt` is game time. */
  update(r: Runner, view: View, originS: number, dt: number, looking: number) {
    if (this.state !== 'open') this.record(r);
    else if (r.s > this.marks.at(-1)!.s + 0.02) this.record(r);
    if (this.cornered >= 0) {
      const k = min(1, (this.cornered += dt) / 0.92); this.stepIn -= dt;
      if (this.stepIn < 0 && k < 1) { this.stepIn = 0.25; this.onSound('step', 0.55 + 0.45 * k, 0.3 * (1 - k)); }
    }
    const seen = looking > 0.03; this.unseen = seen ? 0 : this.unseen + dt; this.clock += dt;
    const dx = this.x - view.x, ds = view.s - this.s, far = hypot(dx, ds, this.y - view.y); this.near = clamp(1.25 - far / 26, 0, 1); this.side = clamp(dx / 4, -0.7, 0.7);
    if (dt > 0) this.move(r, dt);
    if (this.calls < 2 && this.clock > (this.calls ? 1.15 : 0.45)) this.onSound(this.calls++ ? 'stop' : 'hey', 1, this.side);
    if (this.state === 'away') { this.visible = false; return; }
    this.visible = (seen || this.state === 'open' || this.state === 'grab') && far < 60;
    this.pose(view, originS, dt);
  }

  private move(r: Runner, dt: number) {
    const last = this.marks.at(-1); if (!last) return;
    if (this.state === 'grab') { this.holding(r, dt); return; }
    if (r.mode !== 'dead') this.threat = max(0, this.threat - dt * (this.threat > 1 ? 0.05 : 0.055));
    const close = smooth(min(1, this.threat)), behind = (clamp(5 / max(6, r.vs), 0.44, 0.72) + 0.05 * sin(this.clock * 0.7)) * (1 - close) + 0.1 * close, vBefore = this.v;
    if (this.state === 'away' || (this.state === 'stop' && last.t - this.cursor > 1.7)) {
      // He knows a shorter way: out of sight he comes back onto the trail, or he jumps in from the roof beside it.
      const free = last.kind === 0 && !this.gaps.some((g) => g.t1 !== g.t1 || g.t1 > last.t - behind - 0.55);
      if (r.mode !== 'dead' && free && last.t - this.marks[0].t > behind + 0.6) {
        if (this.unseen > 0.15 || (this.state === 'away' && this.clock < 6)) { this.join(last.t - behind - 0.45); return; }
        if (this.state === 'stop' && last.s - this.s > 38) { const c = last.t - behind, p = { ...this.at(c) }; this.s = p.s - 5; this.y = p.y + 2.6; this.x = this.jumps % 2 ? 6.4 : -6.4; this.bones.reset(); this.gear?.reset(); this.leap(p.x, p.y, p.s, c); return; }
      }
      if (this.state === 'away') return;
    }
    if (this.state === 'open') { this.opening(r, dt); return; }
    if (this.state === 'link') {
      const h = this.hop; h.t += dt; const k = min(1, h.t / h.time), t = k * h.time;
      this.x = h.x0 + (h.x1 - h.x0) * k; this.s = h.s0 + (h.s1 - h.s0) * k; this.y = h.y0 + h.up * t - (G * t * t) / 2;
      this.actAt = k; if (k >= 1) { this.y = h.y1; this.cursor = h.cursor; this.state = 'run'; const to = this.at(this.cursor); this.offX = this.x - to.x; this.offS = this.s - to.s; this.landed(h.up - G * h.time); }
      return;
    }

    // Is there something ahead that he cannot simply run over?
    let p = this.at(this.cursor); const gap = this.gaps.find((g) => g.t1 !== g.t1 || g.t1 > this.cursor + 0.001);
    this.stopAt = ANY;
    if (gap && gap.worst >= 3 && this.cursor < gap.t0 + 0.02) {
      const width = gap.s1 - gap.s0, known = gap.t1 === gap.t1, able = known && gap.worst === 3 && width < 10.5 && gap.y1 - gap.y0 < 4.6, edge = gap.s0 - 0.35;
      if (able && (gap.s0 - this.s < max(0.3, 2.6 - width) || this.cursor >= gap.t0 - 0.02)) { const to = this.at(gap.t1); this.leap(to.x, to.y, max(to.s, this.s + 2.4), gap.t1); return; }
      if (!able) this.stopAt = edge;
    }
    if (r.mode === 'dead') this.stopAt = min(this.stopAt, r.cause === 'hit' ? last.s - 2.2 : (this.gaps.at(-1)?.s0 ?? last.s) - 0.5);
    const air = p.kind === 1 || p.kind === 2;
    if (!air) {
      let want = p.vs * clamp(1 + (last.t - this.cursor - behind) * 0.42, 0.72, 1.24);
      if (this.stopAt < ANY) want = min(want, sqrt(max(0, 2 * 7.5 * (this.stopAt - this.s))));
      this.v += clamp(want - this.v, -11 * dt, 6.5 * dt); this.rate = this.v / p.vs;
    } else this.rate = clamp(this.rate, 0.92, 1.12);
    // Too late to stop, and nothing to hold on to: this chase is over for him, until he has found another way.
    if (p.kind === 3 && this.act !== 'point' && gap && this.cursor > gap.t0 + 0.02) { this.state = 'away'; this.v = 0; return; }
    this.cursor = min(last.t, this.cursor + dt * this.rate); const kindBefore = p.kind, yBefore = this.y, sBefore = this.s; p = this.at(this.cursor);
    // Where he came down beside the trail he runs back onto it; he is never simply put there.
    const back = exp(-3.2 * dt); this.offX *= back; this.offS *= back;
    this.x = p.x + this.offX; this.s = p.s + this.offS; this.y = p.y;
    if (air) this.v = max(1, p.vs * this.rate);
    this.drive += (clamp((this.v - vBefore) / dt / 6, -0.6, 1) - this.drive) * (1 - exp(-6 * dt));
    this.way += (clamp(Math.atan2(this.x - this.wasX, max(0.02, this.s - sBefore)), -0.5, 0.5) * (this.v > 1 ? 1 : 0) - this.way) * (1 - exp(-7 * dt)); this.wasX = this.x;

    // What he does there.
    const flying = p.kind === 1, wall = p.kind === 2;
    if (this.v < 0.25 && this.stopAt < ANY) { if (this.state !== 'stop') { this.state = 'stop'; this.rested = 0; this.begin('point', 0.35); this.actAt = 0.02; } }
    else if (this.state === 'stop') { this.state = 'run'; this.begin('stride', 0.3); }
    if (flying && kindBefore !== 1) {
      const g = this.gaps.find((q) => q.t0 <= this.cursor + 0.02 && (q.t1 !== q.t1 || q.t1 > this.cursor)), time = g ? (g.t1 === g.t1 ? g.t1 : max(g.guess, last.t + 0.1)) - this.cursor : 0.7;
      if (time > 0.3) { this.hop.t = 0; this.hop.time = time / this.rate; this.begin(this.jumps++ % 2 ? 'leapB' : 'leapA', 0.09); this.onSound('leap', this.near, this.side); }
    } else if (kindBefore === 1 && !flying && this.act.startsWith('leap')) { if (wall) this.begin('stride', 0.14); else this.landed((this.y - yBefore) / dt); }
    if (this.act.startsWith('leap')) { this.hop.t += dt; this.actAt = min(1, this.hop.t / this.hop.time); if (!flying) this.begin('stride', 0.16); }
    if (p.low && this.act === 'stride' && !flying) this.begin('slide', 0.24);
    if (this.act === 'slide') { this.actAt += dt; if (!p.low) this.begin('stride', 0.34); }
    // The feet push against the wall, the head leans away from it.
    const tilt = wall ? p.side * 0.5 : 0; this.wall += (tilt - this.wall) * (1 - exp(-11 * dt));
    this.slope += ((p.kind === 0 ? p.incline : 0) - this.slope) * (1 - exp(-9 * dt)); this.pitchOver += ((p.mode === 'dive' ? 1.15 : 0) - this.pitchOver) * (1 - exp(-9 * dt));
  }
  private wasX = 0; private offX = 0; private offS = 0;

  /** One hand on the shoulder: he slows down with the runner, plants his feet and holds on. */
  private holding(r: Runner, dt: number) {
    this.held += dt; const want = r.s - 0.8 - 0.06 * min(1, r.vs / 5), before = this.v;
    for (let left = dt; left > 0; left -= 0.008) { const h = min(left, 0.008); this.v += clamp((want - this.s) * 60 + (r.vs - this.v) * 17 - (r.vs > 0.2 ? 11 : 0), -34, 13) * h; this.v = max(0, this.v); this.s += this.v * h; }
    this.x += (r.x - 0.07 - this.x) * (1 - exp(-6 * dt)); this.wasX = this.x; this.y += (r.y - this.y) * (1 - exp(-14 * dt)); this.way *= exp(-7 * dt); this.slope *= exp(-9 * dt);
    this.drive += (clamp((this.v - before) / max(dt, 1e-3) / 9, -0.6, 0.5) - this.drive) * (1 - exp(-8 * dt));
    this.reach += (1 - this.reach) * (1 - exp(-(this.held < 0.12 ? 11 : 17) * dt));
    if (this.act === 'stride' && this.v < 1.3 && this.held > 0.25) { this.begin('point', 0.42, false); this.actAt = 0.05; }
  }

  /** Turns arm `s` of the stance so that its hand comes to a point, seen from the figure; `k` is how much of it. */
  private reachTo(s: number, to: Vector3, k: number) {
    const p = this.now, S = s ? 'R' : 'L', at = this.bones.where('upper' + S); if (!at || k <= 0.001) return;
    const way = to.clone().sub(at), far = clamp(way.length(), 0.24, UPPER + FORE - 0.02); way.normalize();
    // The elbow hangs below the line from shoulder to hand, a little outward.
    const along = (UPPER * UPPER - FORE * FORE + far * far) / (2 * far), out = sqrt(max(0, UPPER * UPPER - along * along)), pole = new Vector3((s ? 1 : -1) * 0.55, -1, 0.1); pole.addScaledVector(way, -pole.dot(way)).normalize();
    const elbow = way.clone().multiplyScalar(along).addScaledVector(pole, out), u = elbow.clone().normalize(), f = way.clone().multiplyScalar(far).sub(elbow).normalize(), h = f.clone().multiplyScalar(0.7).add(new Vector3(0, -0.25, -0.5)).normalize(), v = new Vector3();
    for (const [o, d] of [[0, u], [3, f], [6, h]] as const) { const i = s * 9 + o; v.set(p[i], p[i + 1], p[i + 2]).lerp(d, k); if (v.lengthSq() < 0.01) v.copy(d); v.normalize(); p[i] = v.x; p[i + 1] = v.y; p[i + 2] = v.z; }
  }

  /** The ground takes the fall: the knees give way and push up again. */
  private landed(vy: number) { this.dipSpeed += clamp(vy * 0.3, -3.4, 0); this.begin('stride', 0.16); this.onSound('land', this.near, this.side); }

  /** The opening is one recording after the other: he points, crouches and shoots off, as far each moment as the real person went. */
  private opening(r: Runner, dt: number) {
    const t0 = this.actAt;
    if (this.act === 'point') {
      this.actAt = min(1, t0 + dt / timeOf('point')); this.v = 0;
      if (this.called === 0 && this.clock > 0.34) { this.called = 1; this.onSound('hey', 1, this.side); }
      if (this.called === 1 && this.clock > 0.98) { this.called = 2; this.onSound('stop', 1, this.side); }
      if (this.clock > 1.38) { this.begin('start', 0.24, false); this.actAt = 0.3; }
    } else if (this.act === 'start') {
      this.actAt = t0 + dt / timeOf('start'); const step = gone('start', this.actAt) - gone('start', t0); this.s += step; this.v += (step / dt - this.v) * (1 - exp(-20 * dt)); this.drive = 1;
      if (this.actAt > 0.97) { this.v = max(3.6, this.v); this.begin('stride', 0.22); }
    }
    else {
      this.v = min(this.v + 6.5 * dt, max(5, r.vs + 0.6)); this.s += this.v * dt; this.drive += (0.85 - this.drive) * (1 - exp(-3 * dt));
      // From here on he follows the trail.
      if (this.s > this.marks[60].s) { const m = this.marks; let i = 0; while (i < m.length - 1 && m[i].s < this.s) i++; this.cursor = m[i].t; this.head = i; this.state = 'run'; }
    }
    const k = clamp((this.s - this.marks[0].s) / (this.marks[60].s - this.marks[0].s), 0, 1); this.x = this.wasX = 0.25 * (1 - k) + this.marks[60].x * k;
  }

  // ---- the body ----

  private pose(view: View, originS: number, dt: number) {
    const { aim, extra, holds } = this, striding = this.act === 'stride', air = this.act === 'leapA' || this.act === 'leapB';
    if (striding) { this.phase += (this.v * dt) / strideLength(max(this.v, 0.8)); running(aim, max(0.8, this.v), this.phase, this.drive); }
    else if (air) {
      // The part of the recording between the push and the landing.
      const [u0, u1] = this.act === 'leapA' ? [0.13, 0.84] : [0.14, 0.86], k = this.actAt; recorded(aim, this.act as Clip, u0 + (u1 - u0) * k, this.flipped);
      for (let s = 0; s < 2; s++) aim[LEGS + s * LEG + 10] = 0;
      aim[LEGS + 1] += 0.02; const low = min(aim[LEGS + 1], aim[LEGS + LEG + 1]) - 0.1, want = 0.05 * sin(Math.PI * k); for (const i of [MID + 1, LEGS + 1, LEGS + LEG + 1]) aim[i] += want - low;
    } else if (this.act === 'slide') sliding(aim, this.actAt, this.flipped); else recorded(aim, this.act as Clip, this.act === 'point' && this.state === 'stop' ? this.resting(dt) : this.actAt, this.flipped);
    const call = this.act === 'point' && this.state !== 'grab' ? smooth((this.clock - 0.12) / 0.3) * (1 - smooth((this.state === 'stop' ? this.rested - 1.7 : this.clock - 1.3) / 0.5)) : 0; if (this.act === 'point') halt(aim, call, this.clock);

    if (this.fade < 1) { this.fade = min(1, this.fade + dt / this.fadeTime); this.now.set(this.from); blend(this.now, aim, smooth(this.fade)); for (let s = 0; s < 2; s++) this.now[LEGS + s * LEG + 10] = aim[LEGS + s * LEG + 10]; } else this.now.set(aim);
    // While one move flows into another the running goes on underneath.
    const p = this.now; if (this.fade < 1) this.advance(dt);

    // Landings press him down on a spring.
    this.dipSpeed += (-this.dip * 210 - this.dipSpeed * 21) * dt; this.dip = clamp(this.dip + this.dipSpeed * dt, -0.32, 0.05);
    this.lean += (clamp(this.way * 0.5, -0.25, 0.25) - this.lean) * (1 - exp(-6 * dt));
    this.root.set(this.x, this.y, originS - this.s);
    this.turn.setFromAxisAngle(this.a.set(0, 1, 0), -this.way).multiply(this.q.setFromAxisAngle(this.a.set(0, 0, 1), this.wall - this.lean)); this.back.copy(this.turn).invert();
    if (this.wall) this.root.add(this.a.set(Math.sign(this.wall) * 0.24, 0.12, 0).multiplyScalar(min(1, Math.abs(this.wall) / 0.48)));
    if (this.pitchOver > 0.01) { this.turn.multiply(this.q.setFromAxisAngle(this.a.set(1, 0, 0), -this.pitchOver)); this.back.copy(this.turn).invert(); this.root.y += 0.5 * this.pitchOver; this.root.z += 0.8 * this.pitchOver; }

    // Feet: what stands, stands still. The rest of the body moves over it.
    for (let s = 0; s < 2; s++) {
      const o = LEGS + s * LEG, h = holds[s]; p[o + 1] += this.slope * -p[o + 2];
      const at = this.a.set(p[o] + p[o + 3] * 0.141, p[o + 1] + p[o + 4] * 0.141, p[o + 2] + p[o + 5] * 0.141).applyQuaternion(this.turn).add(this.root), wx = at.x, wy = at.y, ws = originS - at.z, stands = p[o + 10] > 0.5 && !air && !this.wall && this.act !== 'slide';
      if (stands) {
        if (!h.on) { h.on = true; h.x = wx + h.dx; h.s = ws + h.ds; h.y = min(wy + h.dy, this.y + 0.1); if (striding && this.v > 1) this.onSound('step', this.near, this.side); }
        h.dx = h.x - wx; h.ds = h.s - ws; h.dy = 0; if (hypot(h.dx, h.ds) > 0.28) h.on = false;
      } else if (this.wall && this.act !== 'slide' && !air) {
        // On a wall the standing foot presses against it, and the swinging one stays out of it.
        const side = Math.sign(this.wall), short = 0.25 - (wx - this.x) * side, full = min(1, Math.abs(this.wall) / 0.45), want = side * full * (p[o + 10] > 0.5 ? clamp(short, -0.3, 0.2) : min(0, short)); h.on = false;
        const k = 1 - exp(-28 * dt); h.dx += (want - h.dx) * k; h.dy -= h.dy * k; h.ds -= h.ds * k;
      } else { h.on = false; const k = exp(-9 * dt); h.dx *= k; h.dy *= k; h.ds *= k; }
      this.a.set(h.dx, h.dy, -h.ds).applyQuaternion(this.back); p[o] += this.a.x; p[o + 1] += this.a.y; p[o + 2] += this.a.z;
    }
    const shift = this.dip + (this.slope ? -Math.abs(this.slope) * 0.12 : 0); p[MID + 1] += shift;

    const holding = this.state === 'grab';
    if (holding) {
      // The left hand has the shoulder. When he has stopped, the right one comes up in front of the eyes.
      const to = new Vector3(view.x + this.shoulder.x, view.y + this.shoulder.y, originS - view.s - this.shoulder.z).sub(this.root).applyQuaternion(this.back); this.reachTo(0, to, this.reach);
      const k = smooth((this.held - CATCH.hand) / 0.55); to.set(view.x + this.eyes.x, view.y + this.eyes.y, originS - view.s - this.eyes.z).sub(this.root).applyQuaternion(this.back); this.reachTo(1, to, k);
      extra.grip[0] += (0.62 - extra.grip[0]) * (1 - exp(-16 * dt)); extra.grip[1] += ((k > 0.05 ? 0.12 : 0.6) - extra.grip[1]) * (1 - exp(-12 * dt));
    }
    extra.look.set(view.x, view.y + (holding ? this.eyes.y : 1.55), originS - view.s).sub(this.root).applyQuaternion(this.back); extra.follow = air ? 0.7 : 1;
    // Fists are only half closed in running; when he points, the hand is open.
    const points = this.act === 'point' ? smooth(this.fade) : 0;
    if (!holding) for (let s = 0; s < 2; s++) { const want = air ? 0.35 : points ? (s === 0 ? 0.55 - 0.55 * call : 0.6) : 0.82; extra.grip[s] += (want - extra.grip[s]) * (1 - exp(-10 * dt)); }
    extra.palm += (call - extra.palm) * (1 - exp(-14 * dt));
    extra.breath = sin(this.clock * (this.act === 'point' ? 7 : 11)) * (this.act === 'point' ? 1.3 : 0.5);
    this.bones.solve(p, extra, this.root, this.turn, dt); this.gear.update(dt, originS - this.originWas); this.originWas = originS;
  }
  private resting(dt: number) { this.rested += dt; const t = this.rested; return t < 1 ? 0.05 + t * 0.55 : 0.6 + 0.05 * sin(t * 1.3); }
  private advance(_dt: number) { /* The stride's own clock has already gone on. */ }
}
