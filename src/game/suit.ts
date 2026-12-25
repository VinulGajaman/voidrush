import { Vector2, Color, FrontSide, Quaternion, Vector3, type Scene } from 'three/webgpu';
import type { Art } from './assets';
import { now } from './weather';
import { Limb, aim, ambient, soiled, SOIL, stand } from './limbs';
import { Surface, T3, grey, noise, noiseTexture, photo, shared, type N } from './surface';
const { Fn, abs, attribute, dot, exp, float, fract, mix, normalize, normalLocal, select, normalView, positionGeometry, positionLocal, positionViewDirection, saturate, sin, smoothstep, uniform, uv, vec2, vec3, vec4, bumpMap, texture, varyingProperty, transformNormalToView, cameraViewMatrix } = T3;
const plainNormal: N = varyingProperty('vec3', 'plainNormal');

/** How fast the air rushes past; loose cloth flutters with it. */
export const rush = uniform(0);
/** Loose cloth has a weight too: with every step it falls and is thrown up again. `x` is where it is now, `y` how strongly it shakes. */
export const slack = uniform(new Vector2());
let slackSpeed = 0, paceWas = 0;
/** `vy` is how fast the body goes up or down, `knock` what a step or a landing adds. */
export function sway(vy: number, knock: number, dt: number) {
  if (dt <= 0) return;
  const pull = Math.max(-60, Math.min(60, (vy - paceWas) / Math.max(dt, 1 / 120))); paceWas = vy;
  for (let left = dt; left > 0; left -= 0.005) { const h = Math.min(left, 0.005); slackSpeed += (-pull * 0.9 - knock * 26 - slack.value.x * 520 - slackSpeed * 11) * h; slack.value.x += slackSpeed * h; }
  slack.value.x = Math.max(-1, Math.min(1, slack.value.x)); slack.value.y += (Math.min(1, Math.abs(slackSpeed) / 9) - slack.value.y) * (1 - Math.exp(-14 * dt));
}

/** How far a joint is bent, which side of it is the inner one and the way both bones point. Cloth folds after these. */
const flexOf = () => ({ bend: uniform(0), inner: uniform(new Vector3(0, 0, 1)), first: uniform(new Vector3(0, -1, 0)), second: uniform(new Vector3(0, -1, 0)), raised: uniform(0) });
export const flex = { armL: flexOf(), armR: flexOf(), legL: flexOf(), legR: flexOf() };

/**
 * What a bent joint does to sleeve and trouser leg. The inside is pressed together and throws folds across the limb, the bone stands
 * out on the outside and pulls the cloth flat, and the muscle above the joint gets short and thick. Changes the skinned position and normal.
 */
function folded(): N {
  const p = positionGeometry, right = p.x.greaterThan(0), side = select(right, 1, -1);
  const of = (a: ReturnType<typeof flexOf>, b: ReturnType<typeof flexOf>, k: 'bend' | 'inner' | 'first' | 'second' | 'raised'): N => select(right, b[k] as N, a[k] as N);
  const way = vec3(side.mul(ARM.x), ARM.y, ARM.z), from = p.sub(vec3(side.mul(SHOULDER.x), SHOULDER.y, SHOULDER.z)), t = dot(from, way).toVar(), off = from.sub(way.mul(t)).toVar();
  const sleeve = smoothstep(0.0, 0.05, t).mul(smoothstep(0.13, 0.1, off.length())).mul(smoothstep(0.17, 0.21, abs(p.x))).toVar();
  const down = p.y.negate().sub(0.76).toVar(), leg = smoothstep(0.12, 0.2, down).mul(sleeve.oneMinus()).toVar();
  const around = normalize(select(leg.greaterThan(0.5), vec3(p.x.sub(side.mul(HIP.x)), 0, p.z.sub(HIP.z)), off).add(1e-5)).toVar();
  const crook = noise(vec2(p.x.add(p.z).mul(1.9), p.y.mul(1.7)));
  const height = (u: N, long: N, bend: N, inner: N, big: number) => {
    const c = dot(around, inner), k = smoothstep(0.35, 1.8, bend), inside = smoothstep(-0.15, 0.85, c), outside = smoothstep(0.25, 1, c.negate());
    const ridge = float(1).sub(abs(sin(u.div(0.0085 * big).add(crook.x.mul(4)).add(c.mul(0.8))))).pow(1.4).sub(0.34);
    return ridge.mul(0.0065 * big).mul(k).mul(inside).mul(exp(u.div(0.058 * big).pow(2).negate()))
      .add(exp(u.div(0.045 * big).pow(2).negate()).mul(outside).mul(k).mul(0.008 * big))
      .sub(exp(u.div(0.05 * big).pow(2).negate()).mul(abs(c).oneMinus()).mul(k).mul(0.006))
      .add(exp(long.div(0.075 * big).pow(2).negate()).mul(inside).mul(k).mul(0.012));
  };
  const elbow = 0.331, knee = 0.44;
  // The shoulder: with the arm up, the cloth on top of it is pushed into folds toward the neck.
  const top = smoothstep(0.1, 0.9, around.y), lifted = smoothstep(0.7, 2, of(flex.armL, flex.armR, 'raised'));
  const gather = (u: N) => float(1).sub(abs(sin(u.div(0.0095).add(crook.y.mul(3))))).pow(1.4).sub(0.34).mul(0.008).mul(top).mul(lifted).mul(exp(u.sub(0.03).div(0.045).pow(2).negate()));
  const arm = (d: number) => height(t.add(d).sub(elbow), t.add(d).sub(0.2), of(flex.armL, flex.armR, 'bend'), of(flex.armL, flex.armR, 'inner'), 1).mul(sleeve).add(gather(t.add(d)).mul(smoothstep(0.1, 0.085, off.length())));
  const shin = (d: number) => height(down.add(d).sub(knee), down.add(d).sub(0.62), of(flex.legL, flex.legR, 'bend'), of(flex.legL, flex.legR, 'inner'), 1.35).mul(leg);
  const h = (d: number) => arm(d).add(shin(d)), rise = h(0.002).sub(h(-0.002)).div(0.004).clamp(-0.85, 0.85);
  const axis = mix(mix(of(flex.armL, flex.armR, 'first'), of(flex.armL, flex.armR, 'second'), smoothstep(-0.09, 0.09, t.sub(elbow))), mix(of(flex.legL, flex.legR, 'first'), of(flex.legL, flex.legR, 'second'), smoothstep(-0.06, 0.06, down.sub(knee))), leg);
  const n = normalLocal.toVar();
  // The cloth without its folds, for the side that the sun reaches.
  plainNormal.assign(transformNormalToView(n));
  const moved = positionLocal.add(n.mul(h(0))).toVar();
  normalLocal.assign(normalize(n.sub(axis.mul(rise))));
  return moved;
}

/** Jacket and trousers: woven cloth with seams and a zip. The colour channels of the model say which part is which. */
function cloth(art: Art) {
  const m = new Surface({ side: FrontSide }), at = uv(), part = attribute('color', 'vec4'), legs = smoothstep(0.35, 0.65, part.x), seam = saturate(part.y), shirt = part.z;
  const weave = photo({ ...art.maps.plaster }, at, 1.1), wear = noise(at.div(3)), big = noise(positionGeometry.xy.mul(1.7).add(positionGeometry.zz.mul(0.9)));
  const c = (hex: number) => { const k = new Color(hex); return vec3(k.r, k.g, k.b); };
  // The jacket is a light technical cloth, the trousers a heavier twill with its slanting threads.
  const twill = sin(at.x.mul(330).add(at.y.mul(190))).mul(0.5).add(0.5), plain = sin(at.x.mul(820)).mul(sin(at.y.mul(560))).mul(0.5).add(0.5);
  let tone = mix(mix(c(0x2b3238), c(0x1d2024), legs), c(0x101113), shirt);
  tone = tone.mul(mix(0.8, 1.16, wear.y)).mul(mix(0.88, 1.08, big.w)).mul(mix(mix(0.93, 1.05, plain), mix(0.84, 1.1, twill), legs)).mul(grey(weave.color).mul(0.5).add(0.78));
  // Seams are sewn: a dark groove with stitches beside it.
  tone = tone.mul(mix(1, 0.42, smoothstep(0.35, 0.95, seam))).mul(mix(1, 1.35, smoothstep(0.05, 0.2, seam).mul(smoothstep(0.42, 0.24, seam)).mul(smoothstep(0.3, 0.5, fract(at.y.mul(26).add(at.x.mul(26)))))));
  const { drops, mud } = soiled(at);
  m.colorNode = mix(tone.mul(mix(1, 0.5, drops)), SOIL, mud);
  // Loose fibres catch a little light at the edges.
  const side = float(1).sub(saturate(normalView.dot(positionViewDirection)));
  m.emissiveNode = tone.mul(side.pow(4)).mul(0.06).add(ambient(tone));
  m.roughnessNode = mix(mix(mix(0.9, 0.96, legs), 0.74, drops), 0.9, mud);
  // Small creases break the light up. Without them cloth looks like rubber.
  m.normalNode = bumpMap(texture(noiseTexture, at.div(3.3)), 0.7);
  const t = shared.time, p = positionGeometry, wave = sin(p.y.mul(34).add(t.mul(31)).add(p.x.mul(9))).mul(sin(p.z.mul(21).sub(t.mul(43)))).add(sin(p.y.mul(57).add(t.mul(57)).add(p.z.mul(17))).mul(0.4));
  // Broad folds between the seams that swing up and down, strongest where the cloth is loose: below the knee, at the belly and under the arms.
  const broad = sin(p.y.mul(15).add(p.x.mul(6)).add(slack.x.mul(2.2))).mul(sin(p.z.mul(17).add(p.y.mul(5)).add(1.3))), hang = broad.mul(slack.x).mul(0.0075).add(sin(p.y.mul(41).sub(t.mul(38)).add(p.z.mul(23))).mul(slack.y).mul(0.0016)).mul(seam.oneMinus());
  // The side turned away from the sun gets none of it, even where the map of the shadows is too coarse to know.
  m.receivedShadowNode = Fn(([shadow]: N[]) => shadow.mul(smoothstep(0, 0.3, normalize(plainNormal).dot(cameraViewMatrix.mul(vec4(now.sun, 0)).xyz))));
  m.positionNode = Fn(() => folded().add(normalLocal.mul(wave.mul(rush).mul(0.0019).add(hang))))();
  return m;
}

export interface Trunk { neck: Vector3; chest: Quaternion; waist: Vector3; belly: Quaternion; seat: Vector3; hips: Quaternion }
export const NECK = new Vector3(0, -0.2, 0.07), WAIST = new Vector3(0, -0.56, 0.1), SEAT = new Vector3(0, -0.76, 0.12), SHOULDER = new Vector3(0.19, -0.23, 0.06), HIP = new Vector3(0.1, -0.76, 0.12);
/** The same direction as ARM in blender/suit.py: where the right arm points in the suit's rest pose. */
const ARM = new Vector3(0.8, -0.49, -0.35).normalize(), DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0);
const armOf = (side: number) => new Vector3(ARM.x * side, ARM.y, ARM.z);

/** Jacket and trousers in one piece from collar to ankles, so nothing the body does can open a gap. */
export class Suit {
  private limb: Limb;
  private rest: Record<string, Quaternion> = {};
  private a = new Vector3(); private b = new Vector3(); private s = new Quaternion(); private q = new Quaternion(); private r = new Quaternion(); private half = new Quaternion(); private u = new Quaternion(); private v = new Vector3();
  constructor(scene: Scene, art: Art) {
    for (const side of [-1, 1]) this.rest[side > 0 ? 'R' : 'L'] = aim(new Quaternion(), new Vector3(), armOf(side), UP);
    this.limb = new Limb(scene, art.suit, false, () => cloth(art), (name) => (/^(cap|arm|upper|fore)/.test(name) ? this.rest[name.slice(-1)] : undefined));
  }
  trunk(t: Trunk) { this.limb.set('chest', t.neck, t.chest); this.limb.set('belly', t.waist, t.belly); this.limb.set('pelvis', t.seat, t.hips); }

  /** Turns `q` toward `goal`, but no further than cloth and skin allow. */
  private toward(q: Quaternion, goal: Quaternion, share: number, most: number) { const angle = q.angleTo(goal); return q.slerp(goal, angle < 1e-4 ? 0 : Math.min(share, most / angle)); }
  /** Swings `rest`, a direction in the frame `base`, to `to` without twisting: `s` is the swing, `half` half of it. */
  private swing(base: Quaternion, rest: Vector3, from: Vector3, to: Vector3) {
    this.a.copy(to).sub(from).normalize().applyQuaternion(this.r.copy(base).invert());
    this.s.setFromUnitVectors(rest, this.a);
    this.half.identity().slerp(this.s, 0.5);
  }
  arm(side: number, chest: Quaternion, shoulder: Vector3, elbow: Vector3, wrist: Vector3, bend: Vector3, hand: Quaternion) {
    const S = side > 0 ? 'R' : 'L', rest = this.rest[S], { limb, q } = this;
    this.swing(chest, armOf(side), shoulder, elbow);
    limb.set('cap' + S, shoulder, q.copy(chest).multiply(this.half).multiply(rest));
    limb.set('arm' + S, shoulder, q.copy(chest).multiply(this.s).multiply(rest));
    this.toward(q, aim(this.r, shoulder, elbow, this.b.copy(bend).negate()), 1, 1.1);
    limb.set('upper' + S, shoulder, q); this.u.copy(q);
    // The forearm bends out of the upper arm and follows part of the hand's turn.
    this.a.copy(elbow).sub(shoulder).normalize(); this.b.copy(wrist).sub(elbow).normalize();
    q.premultiply(this.s.setFromUnitVectors(this.a, this.b));
    const f = side > 0 ? flex.armR : flex.armL;
    f.bend.value = this.a.angleTo(this.b); f.first.value.copy(this.a); f.second.value.copy(this.b); f.raised.value = this.v.copy(DOWN).applyQuaternion(chest).angleTo(this.a);
    f.inner.value.copy(bend).negate().applyQuaternion(this.half.copy(rest).multiply(this.r.copy(this.u).invert()));
    this.toward(q, aim(this.r, elbow, wrist, this.b.copy(UP).applyQuaternion(hand)), 0.55, 1.1);
    limb.set('fore' + S, elbow, q);
  }
  leg(side: number, hips: Quaternion, hip: Vector3, knee: Vector3, ankle: Vector3, bend: Vector3, foot: Quaternion) {
    const S = side > 0 ? 'R' : 'L', { limb, q } = this;
    this.swing(hips, DOWN, hip, knee);
    limb.set('hip' + S, hip, q.copy(hips).multiply(this.half));
    q.copy(hips).multiply(this.s);
    this.toward(q, stand(this.r, hip, knee, bend), 1, 0.9);
    limb.set('thigh' + S, hip, q); this.u.copy(q);
    this.a.copy(knee).sub(hip).normalize(); this.b.copy(ankle).sub(knee).normalize();
    q.premultiply(this.s.setFromUnitVectors(this.a, this.b));
    const f = side > 0 ? flex.legR : flex.legL;
    f.bend.value = this.a.angleTo(this.b); f.first.value.copy(this.a); f.second.value.copy(this.b);
    f.inner.value.copy(bend).negate().applyQuaternion(this.r.copy(this.u).invert());
    limb.set('shin' + S, knee, this.toward(q, stand(this.r, knee, ankle, this.b.set(0, 0, -1).applyQuaternion(foot)), 0.5, 0.6));
    limb.set('foot' + S, ankle, foot);
  }
}
