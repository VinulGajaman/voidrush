import { Color, DoubleSide, MeshPhysicalNodeMaterial, Vector2, Vector3, Vector4, type Texture } from 'three/webgpu';
import palette from '../game/carpaint.json';
import { Surface, T3, noise, shared, type N, raised } from '../game/surface';
import { now, sky } from '../game/weather';
import { bend as bent, cracks } from './bend';
import { covered, roadLight } from './light';
import { follow, here, surrounded } from './mirror';
import { SHEET } from './rain';
const { Fn, If, abs, attribute, cos, float, floor, fract, fwidth, mix, normalGeometry, normalWorld, positionGeometry, positionView, positionViewDirection, positionWorld, saturate, select, sin, smoothstep, step, texture, uniform, uniformArray, varying, vec2, vec3 } = T3;

/** Lacquer: a clear hard layer over the colour, which mirrors on its own. */
class Lacquer extends MeshPhysicalNodeMaterial {
  setupLighting(builder: N): N { return builder.renderer.getMRT() !== null ? vec3(0) : super.setupLighting(builder); }
}

/** What the car shows: lights, brakes, screens, the start button, and heat at the exhaust. */
export const car = {
  head: uniform(0), tail: uniform(0.25), brake: uniform(0), screen: uniform(0), button: uniform(0), burn: uniform(0),
  revs: uniform(0), speed: uniform(0), nitro: uniform(0),
  /** How hard it rains on the windshield and how much water was thrown at it. */
  rain: uniform(0), splash: uniform(0),
  /** The wiper: seconds into its way there and back, how long that takes, and how wide it swings. */
  wipe: uniform(0), wipes: uniform(1.1), swing: uniform(1.75),
};
/** Where the wiper turns, in the car, and how long it is. */
export const WIPER = { at: new Vector3(0.285, 0.632, -1.33), long: 0.62 };

const colours = palette.map((p) => new Vector4(p[1] as number, p[2] as number, p[3] as number, p[4] as number)), kinds = palette.map((p) => new Vector4(p[5] as number, p[6] as number, 0, 0));

/** Flat coordinates in metres on a part of the car, seen from the side its surface looks to. */
const flatOn = () => { const n = abs(normalGeometry), p = positionGeometry; return select(n.y.greaterThan(n.x.max(n.z)), p.xz, select(n.x.greaterThan(n.z), p.zy, p.xy)); };
const is = (kind: N, k: number) => step(abs(kind.sub(k)), 0.5);

/** What the mirrors show: the way behind the car, followed ray by ray. */
/** The way the three mirrors look in the world (inside, left, right), turned as the driver has set them, and x of the middle of the car. */
export const mirrors = { inner: uniform(new Vector3(0, 0, 1)), left: uniform(new Vector3(0, 0, 1)), right: uniform(new Vector3(0, 0, 1)), mid: uniform(0) };
const behind: N = Fn(([mirror, inner]: [N, N]) => {
  const out = vec3(0).toVar();
  If(mirror.greaterThan(0.5), () => {
    const d = T3.reflect(positionWorld.sub(T3.cameraPosition).normalize(), mix(select(positionWorld.x.lessThan(mirrors.mid), mirrors.left, mirrors.right), mirrors.inner, inner)), hit = follow(positionWorld, d, float(0.02), here.mid, here.lean, here.bridge, float(1), float(0.003)), up = saturate(d.y.mul(2.2));
    const veil = noise(vec2(T3.atan(d.x, d.z).mul(0.5), d.y.mul(1.7))), open = mix(mix(sky.hazeCool, sky.hazeFlat, sky.flat), mix(sky.cloudDark, sky.cloudLit, veil.y), up.sqrt());
    out.assign(mix(open, hit.rgb, hit.a).mul(vec3(0.8, 0.84, 0.86)));
  });
  return out;
});
/** 1 when the camera is outside the car. */
export const outside = uniform(0);

/** The whole car is one drawing: every part of it knows its colour and what it is made of. */
export function carMaterial(inside: boolean) {
  const m: any = inside ? new Surface() : new Lacquer(), B = bent(m, positionGeometry, inside ? 'cabin' : 'body'), skin = (inside ? B.n : B.creased().toVar()) as N, worn = B.worn;
  const at = T3.uv(), row = floor(at.x.add(0.5)).clamp(0, palette.length - 1).toInt();
  const paint = varying(uniformArray(colours).element(row)), more = varying(uniformArray(kinds).element(row).xy), shade = varying(at.y.oneMinus()), kind = more.y;
  const place = varying(flatOn()), rain = now.soak.mul(covered.oneMinus()), dust = noise(place.mul(0.7)), fine = noise(place.mul(9));
  // Carbon: threads two over, two under, each a little round. Far away only its tone is left.
  const c = place.div(0.0032), cell = floor(c), f = fract(c).sub(0.5), over = step(fract(cell.x.add(cell.y).div(4)), 0.49), seen = saturate(float(1.3).sub(fwidth(c.x).add(fwidth(c.y)).mul(1.1))).mul(inside ? float(1) : smoothstep(5.5, 2.4, positionView.length())), carbon = is(kind, 2);
  const thread = mix(f.x, f.y, over), sheen = abs(skin.x.mul(over.mul(2).sub(1)).add(positionViewDirection.x)).mul(0.05), weave = mix(0.034, float(0.018).add(sheen).add(over.mul(0.02)).mul(float(1).sub(thread.mul(thread).mul(2.4))), seen);
  const leather = is(kind, 3), cloth = is(kind, 4), coat = is(kind, 1).max(carbon.mul(step(row, 1)));
  let tone: N = mix(paint.rgb, vec3(weave), carbon);
  tone = tone.mul(mix(float(1), fine.w.mul(0.5).add(0.72), cloth)).mul(mix(float(1), dust.z.mul(0.3).add(0.84), leather));
  const look = saturate(skin.dot(positionViewDirection));
  // Metal flakes turn the colour a little cooler and darker toward the edge.
  tone = mix(tone, tone.mul(mix(vec3(0.6, 0.74, 1.05), vec3(1.12, 1.06, 0.98), look.pow(1.5))), is(kind, 1));
  // Shut lines: where one panel of the body ends and the next begins, a dark gap a few millimetres wide.
  const seam = inside ? float(0) : Fn(() => {
    const q = varying(positionGeometry), top = smoothstep(0.25, 0.45, varying(normalGeometry.y)), px = fwidth(q.x).add(fwidth(q.z)).mul(0.5).max(1e-5);
    const plate = (x: N, z: number, w: number, l: number, r: number) => { const d = abs(vec2(q.x.sub(x), q.z.sub(z))).sub(vec2(w - r, l - r)); return abs(vec2(d.x.max(0), d.y.max(0)).length().add(d.x.max(d.y).min(0)).sub(r)); };
    const engine = plate(float(0), 1.36, 0.6, 0.62, 0.14), bonnet = plate(float(0), -1.8, 0.56, 0.3, 0.12), flap = abs(vec2(q.x.add(0.74), q.z.sub(0.98)).length().sub(0.072)), tail = abs(q.z.sub(2.0));
    const d = select(top.greaterThan(0.01), engine.min(bonnet).min(flap), float(1)).min(tail), wide = px.max(0.0026);
    return smoothstep(wide.mul(1.6), wide.mul(0.5), d).mul(saturate(float(0.0045).div(px))).mul(is(row, 3));
  })().toVar();
  // Metal flakes: seen near, a few of them flash in the sun.
  // Road dirt gathers low on the body.
  const low = inside ? float(0) : smoothstep(0.34, 0.08, varying(positionGeometry.y)).mul(dust.y.mul(0.7).add(0.2)).mul(0.5);
  tone = mix(tone, vec3(0.05, 0.044, 0.038), low).mul(inside ? 1 : shade.sqrt().mul(0.5).add(0.5));
  // The eyes get used to the dark inside, so its black leather is never quite black.
  if (inside) tone = tone.mul(1.35).add(vec3(0.011, 0.0112, 0.0118));
  // Where a fold is sharp the lacquer splits and bright steel shows. Where something hard has scraped along, it leaves long scratches.
  const ridge = inside ? float(0) : B.ridge(), torn = inside ? float(0) : saturate(ridge.mul(smoothstep(0.25, 0.6, noise(place.mul(2.1)).x.add(worn.mul(0.35)).sub(0.15))).mul(smoothstep(0.12, 0.45, worn))), scratch = inside ? float(0) : smoothstep(0.86, 0.93, noise(place.mul(vec2(0.3, 7))).w.add(worn.mul(0.02))).mul(smoothstep(0.56, 0.7, noise(place.mul(0.8)).y)).mul(smoothstep(0.1, 0.5, worn)).mul(0.7), bare = torn.max(scratch.mul(0.8));
  tone = mix(tone, mix(vec3(0.42, 0.42, 0.41), vec3(0.16, 0.15, 0.14), noise(place.mul(3)).w), bare);
  tone = tone.mul(seam.mul(-0.93).add(1));
  m.colorNode = tone;
  const grain = noise(place.div(0.034)), bumps = grain.w.mul(0.6).add(noise(place.div(0.017)).w.mul(0.4));
  m.roughnessNode = mix(paint.a.add(fine.z.sub(0.5).mul(0.05)), 0.75, low).add(bare.mul(0.22)).add(leather.mul(bumps.sub(0.5)).mul(0.12)).clamp(0.02, 1);
  m.metalnessNode = more.x.mul(low.oneMinus()).max(bare.mul(0.9)).mul(seam.oneMinus());
  m.aoNode = inside ? saturate(shade.mul(1.1)) : shade.pow(0.7);
  // From a few metres away the threads and grains are finer than the dots of the picture and would only glitter.
  const close = inside ? float(1) : smoothstep(5.5, 2.4, positionView.length());
  let n: N = raised(skin, bumps.mul(leather).mul(0.00022).mul(saturate(float(1.2).sub(fwidth(place.x).mul(260)))).add(fine.w.mul(cloth).mul(0.0003)).add(float(0.25).sub(thread.mul(thread)).mul(carbon).mul(seen).mul(0.0007)));
  n = mix(skin, n, close).normalize();
  if (!inside) {
    // Standing rain drops on everything that looks up.
    const g = place.div(0.011), id = floor(g), r = fract(sin(vec2(id.dot(vec2(127.1, 311.7)), id.dot(vec2(269.5, 183.3)))).mul(43758.5453)), d = fract(g).sub(r.mul(0.5).add(0.25)), size = r.x.mul(0.2).add(0.07), drop = saturate(float(1).sub(d.dot(d).div(size.mul(size)))).sqrt().mul(step(0.35, r.y)).mul(rain).mul(smoothstep(0.1, 0.5, normalWorld.y)).mul(saturate(float(1.5).sub(fwidth(g.x).mul(2))));
    n = mix(n, raised(n, drop.mul(0.0011)), close).normalize(); m.clearcoatNode = coat.mul(bare.oneMinus()).mul(seam.oneMinus()).max(drop); m.clearcoatRoughnessNode = mix(float(0.03), 0.4, low); m.clearcoatNormalNode = n;
  }
  m.normalNode = n;
  // Lamps that are pushed in go out.
  const alive = smoothstep(0.32, 0.12, worn), lights = is(kind, 5).mul(vec3(1, 0.97, 0.9)).mul(car.head).mul(9).add(is(kind, 6).mul(vec3(1, 0.012, 0.006)).mul(car.tail.mul(1.4).add(car.brake.mul(9)))).add(is(kind, 7).mul(paint.rgb).mul(car.screen).mul(1.5));
  const blink = is(kind, 13).mul(vec3(1, 0.06, 0.02)).mul(car.button).mul(1.6);
  const pale = is(kind, 11).mul(car.head).mul(vec3(0.9, 0.95, 1)).mul(paint.g.greaterThan(0.5).select(0.35, 0));
  // Inside, the screens light the leather around them, and a soft rest of daylight comes in through all windows.
  // Dark places get their share too, as eyes that are used to the dark see them.
  const room = sky.air.add(sky.beam.mul(0.035)).mul(covered.oneMinus().mul(0.8).add(0.2)).mul(shade.add(0.004).pow(0.58)).mul(5.6), within = outside.oneMinus().mul(smoothstep(1.75, 1.35, positionView.length())).mul(smoothstep(0.34, 0.16, shade));
  const mirror = is(kind, 9);
  // Where hardly any light of the sky arrives, no sun arrives either: its shadow is too coarse for the thin seams of the roof.
  m.receivedShadowNode = Fn(([s]: N[]) => s.mul(inside ? smoothstep(0.012, 0.05, shade) : within.oneMinus()));
  // The road throws the light of sun and sky back up at everything that looks sideways or down.
  const thrown = sky.air.mul(0.34).add(sky.beam.mul(0.02)).mul(covered.oneMinus()).mul(normalWorld.y.mul(-0.5).add(0.5)).mul(smoothstep(0.02, 0.4, shade).mul(0.8).add(0.2));
  const own = inside ? vec3(0.42, 0.6, 0.9).mul(car.screen).mul(0.05).add(room) : mix(sky.air.mul(0.05).add(thrown), room, within);
  if (!inside) m.envNode = surrounded();
  m.emissiveNode = tone.mul(more.x.mul(-0.6).add(1)).mul(roadLight(positionWorld, normalWorld).mul(inside ? 0.24 : 1).add(own)).mul(mirror.oneMinus()).add(lights.mul(alive)).add(blink).add(pale).add(behind(mirror, float(inside ? 1 : 0)));
  m.metalnessNode = m.metalnessNode.mul(mirror.oneMinus()); m.colorNode = m.colorNode.mul(mirror.mul(-0.97).add(1));
  return m;
}

/** Side windows and everything else that is dark glass seen from outside and clear from inside. */
export function windowMaterial() {
  const m: any = new Surface({ transparent: true, side: DoubleSide, depthWrite: false }), B = bent(m, positionGeometry, 'window'), slant = float(1).sub(abs(B.n.dot(positionViewDirection))), inside = step(0.5, outside.oneMinus());
  m.envNode = surrounded();
  m.colorNode = mix(vec3(0.75), vec3(0.8, 0.88, 0.9), inside); m.metalnessNode = float(1); m.roughnessNode = float(0.03);
  m.opacityNode = mix(slant.pow(3).mul(0.6).add(0.72), slant.pow(4).mul(0.4).add(0.05), inside);
  // Side windows are tempered: once they break they fall out in crumbs, and only teeth stay in the frame.
  const at = varying(positionGeometry).zy, broken = select(varying(B.own.x).lessThan(0), B.glass.y, B.glass.z), gone = smoothstep(0.42, 0.5, broken), web = cracks(at, broken.mul(1.6)).mul(step(0.02, broken)), edge = noise(at.mul(1.7)).y.mul(0.5).add(noise(at.mul(6)).x.mul(0.2)), stays = step(varying(positionGeometry.y).add(edge), broken.oneMinus().mul(2).sub(0.6));
  m.emissiveNode = sky.air.mul(0.5).mul(web); m.opacityNode = m.opacityNode.max(web.mul(0.85)).mul(mix(float(1), stays.mul(0.6), gone));
  return m;
}

/**
 * The water on the windshield. The drops themselves are worked out one by one in rain.ts and lie in the cells of `map`;
 * here each becomes a small dome of water, drawn out into a tail when it runs. Gives the slope across and up the glass, and the height.
 */
const water = (map: Texture) => Fn(([p]: [N]) => {
  // Across, and up along the glass, in metres.
  const u = p.x, v = p.z.add(1.32).mul(1.035), here = vec2(u.sub(SHEET.u), v.sub(SHEET.v)).toVar(), cell = floor(here.div(SHEET.cell)).toVar(), sum = vec3(0).toVar();
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const c = cell.add(vec2(i, j)).clamp(vec2(0), vec2(SHEET.wide - 1, SHEET.high - 1)), one = T3.textureLoad(map, T3.ivec2(c)).toVar();
    If(one.z.greaterThan(0), () => {
      const turn = T3.mod(one.w, 10).sub(Math.PI), long = floor(one.w.div(10)).div(9), dir = vec2(cos(turn), sin(turn)), d = here.sub(one.xy).mul(vec2(1, 0.52)).toVar();
      // The glass lies so flat that only the height of a drop is seen well: it is drawn longer up the glass, as its dome looks from the seat.
      // Round while it hangs, never a perfect circle; when it runs the head stays round and the back is drawn out thin.
      const seed = fract(sin(one.z.mul(91234.5)).mul(437.5)).mul(6.28), edge = sin(T3.atan(d.y, d.x).mul(2).add(seed)).mul(0.05).add(sin(T3.atan(d.y, d.x).mul(3).add(seed.mul(2))).mul(0.03)).mul(long.oneMinus());
      const a = d.dot(dir), b = d.x.mul(dir.y).sub(d.y.mul(dir.x)), back = step(a, 0), sa = back.mul(long).mul(1.5).add(1), r = one.z.mul(edge.add(1)), thin = back.mul(long).mul(saturate(a.negate().div(r.mul(sa)))).mul(-0.55).add(1);
      const x = a.div(r.mul(sa)), y = b.div(r.mul(thin)), q = x.mul(x).add(y.mul(y)), dome = saturate(q.oneMinus());
      If(q.lessThan(1), () => {
        // Water stands steeper at its edge than on top.
        const h = r.mul(0.5).mul(dome.pow(0.7)), k = dome.max(0.06).pow(-0.3).mul(-0.7), ga = k.mul(x).div(sa), gb = k.mul(y).div(thin);
        If(h.greaterThan(sum.z), () => { sum.assign(vec3(dir.x.mul(ga).add(dir.y.mul(gb)), dir.y.mul(ga).sub(dir.x.mul(gb)), h)); });
      });
    });
  }
  return sum;
});
/** What the wiper leaves behind for a moment: a thin veil. */
const film = (p: N): N => {
  const way = vec2(p.x.sub(WIPER.at.x).negate(), p.z.sub(WIPER.at.z).mul(1.035)), far = way.length(), angle = T3.atan(way.y, way.x);
  const half = T3.acos(float(1).sub(angle.div(car.swing).clamp(0, 1).mul(2))).div(6.2832).mul(car.wipes), t = car.wipe, since = T3.mod(t.sub(half).add(car.wipes), car.wipes).min(T3.mod(t.add(half), car.wipes));
  const swept = smoothstep(WIPER.long + 0.012, WIPER.long - 0.004, far).mul(step(angle, car.swing)).mul(step(0, angle)).mul(step(0.001, t));
  return swept.mul(smoothstep(0.16, 0, since)).mul(car.rain.add(car.splash).min(1)).mul(noise(vec2(far.mul(9), angle.mul(0.4))).w.mul(0.6).add(0.2));
};
/**
 * The drops, as a layer of their own on the glass. It is solid, with nothing between the drops: only so does the smoothing of the picture
 * know that they move with the car and not with the road behind them; else it takes them for old pictures and wipes them away.
 */
export function dropsMaterial(rain: Texture) {
  const m: any = new Surface({ side: DoubleSide }), B = bent(m, positionGeometry, 'shield'), nv = B.n, w = water(rain)(varying(positionGeometry)).toVar();
  const g = T3.transformNormalToView(vec3(w.x, w.y.mul(0.27), w.y.mul(0.963))), side = step(0, nv.dot(T3.transformNormalToView(vec3(0, 0.963, -0.27)))).mul(2).sub(1), n = nv.sub(g.sub(nv.mul(g.dot(nv))).mul(side)).normalize(), bend = n.sub(nv);
  m.maskNode = w.z.greaterThan(0.00002);
  // Every drop is a strong small lens: the whole view stands on its head in it. So its lower half is bright with sky and its upper half dark with road,
  // the edge is a dark line, and one small point throws back the light above.
  const rim = smoothstep(0.55, 0.85, bend.length()), behind = T3.viewportSharedTexture(T3.screenUV.add(vec2(bend.x.negate(), bend.y).mul(vec2(0.018, 0.028))).clamp(0.002, 0.998)).rgb;
  const glint = smoothstep(0.2, 0.08, bend.sub(vec3(-0.16, 0.36, 0)).xy.length()), turned = mix(behind.mul(1.6).add(sky.air.mul(0.3)), behind.mul(0.6).add(sky.air.mul(0.08)), smoothstep(-0.4, 0.45, bend.y));
  m.colorNode = vec3(0); m.metalnessNode = float(0); m.roughnessNode = float(0.6); m.normalNode = nv; m.aoNode = float(1);
  m.emissiveNode = mix(behind.mul(1.05), turned, 0.8).mul(rim.mul(-0.4).add(1)).add(sky.air.mul(glint).mul(0.45));
  return m;
}
export function windshieldMaterial(env: Texture) {
  const m: any = new Surface({ transparent: true, depthWrite: false, side: DoubleSide }), B = bent(m, positionGeometry, 'shield'), nv = B.n, slant = float(1).sub(abs(nv.dot(positionViewDirection)));
  const at = varying(positionGeometry), wet = film(at);
  void env; m.envNode = surrounded(); m.normalNode = nv; m.metalnessNode = float(1); m.roughnessNode = mix(float(0.03), 0.3, wet); m.colorNode = vec3(0.9, 0.95, 0.97); m.emissiveNode = sky.air.mul(0.2).mul(wet);
  m.opacityNode = mix(slant.pow(4).mul(0.35).add(0.035), slant.pow(2).mul(0.6).add(0.5), outside).max(noise(at.xz.mul(3)).w.pow(8).mul(0.03)).max(wet.mul(0.3));
  // Laminated glass does not fall out: it stays in one piece, white with cracks, and sags.
  const web = cracks(at.xz.add(vec2(0, at.y)), B.glass.x).mul(step(0.02, B.glass.x)), milky = smoothstep(0.35, 1, B.glass.x).mul(0.3);
  m.emissiveNode = m.emissiveNode.add(sky.air.mul(0.55).add(sky.beam.mul(0.03)).add(0.004).mul(web)); m.opacityNode = m.opacityNode.max(web.mul(0.9)).max(milky); m.roughnessNode = m.roughnessNode.max(web.mul(0.5));
  return m;
}

/** The other cars. Lacquer colour, turning of the wheels and brake lights belong to each one. */
export interface Looks { tint: Color; angle: number; brake: number; turn: number; rush: number; lamp: number; /** Where it is on the road, for what it mirrors. */ mid: Vector3; lean: Vector2 }
export function trafficMaterial(map: Texture, axles: Record<string, [number, number, number]>) {
  const m: any = new Lacquer(), own = <T>(start: T, get: (l: Looks, name: string) => T): N => uniform(start as any).onObjectUpdate(({ object }: { object: any }) => get(object.userData.looks, object.name));
  const mid = own(new Vector3(), (l) => l.mid), lean = own(new Vector2(), (l) => l.lean), tint = own(new Color(), (l) => l.tint), angle = own(0, (l) => l.angle), brake = own(0, (l) => l.brake), lamp = own(0, (l) => l.lamp), axle = own(new Vector3(), (_, name) => ax[name]);
  const ax = Object.fromEntries(Object.entries(axles).map(([k, v]) => [k, new Vector3(...v)]));
  const kind = varying(attribute('uv1', 'vec2').x.add(0.5)), at = T3.uv(), hub = attribute('uv2', 'vec2'), turns = step(0.02, hub.y);
  // The wheels roll: every point of them turns round its own axle.
  const p = positionGeometry, z = p.z.add(hub.x), y = p.y.sub(hub.y), ca = cos(angle), sa = sin(angle);
  const rolled = mix(p, vec3(p.x, y.mul(ca).add(z.mul(sa)).add(hub.y), z.mul(ca).sub(y.mul(sa)).sub(hub.x)), turns).add(axle.mul(0)), B = bent(m, rolled, 'traffic', [vec3(p.x.sign().mul(0.8), hub.y, hub.x.negate()), turns]);
  const is8 = (k: number) => step(abs(kind.sub(k + 0.5)), 0.5), pic = texture(map, at).rgb, coat = is8(0), glass = is8(2), place = varying(positionGeometry), dirt = noise(place.zy.mul(0.6)), low = smoothstep(0.62, 0.15, place.y).mul(dirt.z.mul(0.6).add(0.4)).mul(0.55);
  const plain = mix(pic, pic.mul(tint).mul(1.5), coat);
  let tone: N = mix(mix(plain, vec3(0.012, 0.014, 0.016), glass), vec3(0.075, 0.066, 0.057), low);
  // Folded metal loses its lacquer; the panes craze, and those at the sides fall out and leave a dark hole.
  const worn = B.worn, flat = varying(flatOn()), ridge = B.ridge(), torn = saturate(ridge.mul(smoothstep(0.25, 0.6, noise(flat.mul(2.1)).x.add(worn.mul(0.35)).sub(0.15))).mul(smoothstep(0.12, 0.45, worn))), scratch = smoothstep(0.86, 0.93, noise(flat.mul(vec2(0.3, 7))).w.add(worn.mul(0.02))).mul(smoothstep(0.56, 0.7, noise(flat.mul(0.8)).y)).mul(smoothstep(0.1, 0.5, worn)).mul(0.7), bare = torn.max(scratch.mul(0.8)).mul(glass.oneMinus());
  const wide = varying(abs(normalGeometry.x)), broken = select(wide.greaterThan(0.6), select(place.x.lessThan(0), B.glass.y, B.glass.z), select(varying(normalGeometry.z).lessThan(0), B.glass.x, B.glass.w)), gone = smoothstep(0.42, 0.5, broken).mul(step(0.6, wide)).mul(glass), web = cracks(flat, broken).mul(step(0.02, broken)).mul(glass).mul(gone.oneMinus());
  tone = mix(tone, mix(vec3(0.42, 0.42, 0.41), vec3(0.16, 0.15, 0.14), noise(flat.mul(3)).w), bare); tone = mix(mix(tone, vec3(0.5, 0.54, 0.56), web.mul(0.8)), vec3(0.006), gone);
  m.normalNode = mix(B.creased(), B.n, glass.mul(0.8).max(mix(0.72, 0.3, smoothstep(0.35, 0.9, worn)))).normalize();
  m.colorNode = tone; m.metalnessNode = is8(1).mul(0.2).add(coat.mul(0.35)).mul(low.oneMinus()).max(bare.mul(0.9)); m.roughnessNode = mix(mix(mix(mix(0.55, 0.36, coat), 0.04, glass), 0.85, low.max(is8(3))), 0.42, bare.max(web.mul(0.6)).max(gone));
  m.clearcoatNode = coat.mul(low.oneMinus()).mul(bare.oneMinus()); m.clearcoatRoughnessNode = float(0.06);
  m.envNode = surrounded({ mid, lean, bridge: float(1) });
  const lights = is8(4).mul(vec3(1, 0.93, 0.8)).mul(lamp).mul(7).add(is8(5).mul(vec3(1, 0.015, 0.008)).mul(lamp.mul(0.9).add(0.03).add(brake.mul(8))));
  const flash = is8(7).mul(mix(vec3(0.05, 0.16, 1), vec3(1, 0.02, 0.02), step(0, place.x))).mul(step(0.5, fract(shared.time.mul(3.2).add(step(0, place.x).mul(0.5))))).mul(14);
  m.emissiveNode = tone.mul(roadLight(positionWorld, normalWorld).add(sky.air.mul(0.05))).add(lights.mul(smoothstep(0.32, 0.12, worn))).add(flash);
  return m;
}
