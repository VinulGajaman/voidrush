import { Color, type Material } from 'three/webgpu';
import type { Art } from './assets';
import { boxHalf, boxLook, boxPlace } from './boxes';
import { lampLight } from './lamps';
import { MUD, RISE, WET, lowPlaces, rainSlope, ringSlope, slideWake } from './water';
import { now, sky } from './weather';
import { mirrored } from './mirror';
import { Surface, T3, bend, f1, grey, noise, photo, plane, shared, stillVelocity, waveTexture, type N } from './surface';

const { abs, attribute, color, cos, dot, exp, float, floor, fract, fwidth, mix, normalWorldGeometry, normalize, positionWorld, saturate, select, sin, varying,
  smoothstep, step, texture, vec2, vec3, max, min, sign } = T3;

const rnd = (v: N): N => fract(sin(dot(v, vec2(12.9898, 78.233))).mul(43758.5453));
const rnd1 = (v: N, k: number): N => fract(sin(v.mul(91.7).add(k * 37.3)).mul(4375.85));

/** Old stone and concrete with a rare strong colour. */
const PALETTE = [0x9b9890, 0xa39a88, 0xb4b2ac, 0x85888a, 0x9c8a72, 0x757c82, 0xada697, 0x8a4d3a, 0xc2beb4, 0x4d646d];
const pick = (k: N): N => {
  let c: N = color(new Color(PALETTE[0]));
  for (let i = 1; i < PALETTE.length; i++) c = select(k.greaterThan(i / PALETTE.length), color(new Color(PALETTE[i])), c);
  return c;
};

/** Colour of the stone parts of a house. */
export const wallTint = (): N => { const part = (k: number) => floor(boxLook.w.add(0.5).div(32 ** k)).mod(32).add(0.5).div(32); return mix(pick(part(3)), vec3(0.4, 0.385, 0.35), step(part(2), 0.4)).mul(0.9); };

export interface Look { color: N; rough: N; metal: N; normal: N; glow: N }

/** A house front: plaster, windows set back into the wall with rooms behind them, and dirt that runs down from the sills. */
/** `simple` leaves out what cannot be seen from half a kilometre away. */
function facade(art: Art, seed: N, simple = false): Look {
  const n = normalWorldGeometry, onX = abs(n.x).greaterThan(abs(n.z));
  const u = onX.select(boxPlace.z.mul(sign(n.x)).negate(), boxPlace.x.mul(sign(n.z))), width = onX.select(boxHalf.z, boxHalf.x);
  const v = boxHalf.y.sub(boxPlace.y);
  const part = (k: number) => floor(boxLook.w.add(0.5).div(32 ** k)).mod(32).add(0.5).div(32), h1 = part(0), h2 = part(1), h3 = part(2), h4 = part(3);
  const glassy = step(0.8, h3), ribbon = step(0.66, h3).mul(float(1).sub(glassy)), bricky = step(h3, 0.4), punched = float(1).sub(max(glassy, ribbon));
  const wanted = mix(2.3, 3.9, h1), bays = max(floor(width.mul(2).div(wanted)), 1), bay = width.mul(2).div(bays), storey = 3.3;
  const cu = u.add(width).div(bay), cv = v.sub(1.5).div(storey), cell = vec2(floor(cu), floor(cv));
  const q = vec2(fract(cu).sub(0.5).mul(bay), fract(cv).sub(0.5).mul(storey));
  const w = vec2(mix(mix(0.24, 0.36, h2).mul(bay), bay.mul(0.5), max(glassy, ribbon)).sub(glassy.mul(0.03)), mix(mix(0.72, 0.95, h4), storey * 0.5 - 0.03, glassy));
  const across = onX.select(vec3(0, 0, sign(n.x).negate()), vec3(sign(n.z), 0, 0));
  const eyeRay = normalize(positionWorld.sub(shared.eye));
  const ray = vec3(dot(eyeRay, across), eyeRay.y.negate(), max(dot(eyeRay, n).negate(), 0.04));
  const deep = mix(0.24, 0.05, glassy), q2 = q.add(ray.xy.div(ray.z).mul(deep));
  const roomy = step(0, cv).mul(step(0.4, boxHalf.y));
  const within = (p: N, by: N) => step(abs(p.x), w.x.sub(by)).mul(step(abs(p.y), w.y.sub(by)));
  // Far away the windows are smaller than a dot; there the front becomes its average.
  const fine = float(1).sub(smoothstep(0.3, 0.8, max(fwidth(cu), fwidth(cv))));
  const share = w.x.mul(w.y).mul(4).div(bay.mul(storey)).mul(roomy);
  const hole = within(q, 0).mul(roomy), pane = hole.mul(within(q2, 0.05)).mul(step(0.022, abs(q2.x.sub(w.x.mul(h2.sub(0.5))))));
  const frame = hole.mul(within(q2, 0)).sub(pane).max(0);

  // More and more rooms are lit as it gets dark.
  const litShare = mix(0.05, 0.38, sky.lights);
  if (simple) {
    const tone = noise(vec2(u.div(17).add(seed), v.div(60))), h = select(h2.greaterThan(0.7), vec3(0.4, 0.29, 0.17), select(h2.greaterThan(0.42), vec3(0.17, 0.115, 0.085), select(h2.greaterThan(0.18), vec3(0.29, 0.105, 0.065), vec3(0.2, 0.19, 0.185))));
    const plain = mix(pick(h4), color(0x8f9496), glassy.mul(0.7)).mul(0.62), glass = mix(share, hole, fine), canyon = mix(1, 0.42, smoothstep(4, 55, v));
    return {
      color: mix(mix(plain, h.mul(0.95), bricky).mul(mix(0.7, 1.05, tone.x)), mix(vec3(0.12, 0.15, 0.17), vec3(0.3, 0.37, 0.41), h1), glass).mul(canyon),
      rough: mix(0.86, 0.08, glass), metal: glass, normal: n, // Where a window is smaller than a dot, whole floors shine a little instead of single rooms.
      glow: mix(vec3(1.0, 0.62, 0.3), vec3(0.75, 0.86, 1), step(0.75, rnd(cell.add(seed.mul(3))))).mul(mix(litShare.mul(share).mul(tone.y.mul(1.1).add(0.05)).mul(0.6), step(litShare.oneMinus(), rnd(cell.add(seed.mul(13)))).mul(hole), fine)).mul(mix(0.7, 0.3, max(glassy, ribbon))).add(vec3(0.03, 0.026, 0.02).mul(glass).mul(sky.air)),
    };
  }

  // The room: where the look through the window ends.
  const id = rnd(cell.add(seed.mul(13)).add(onX.select(3, 0))), id2 = rnd(cell.add(seed.mul(7)).add(5.3));
  const room = vec3(bay.mul(0.5), 1.62, mix(3, 6, id2));
  const tx = sign(ray.x).mul(room.x).sub(q2.x).div(ray.x.add(sign(ray.x).mul(1e-4)).add(1e-5)), ty = sign(ray.y).mul(room.y).sub(q2.y).div(ray.y.add(sign(ray.y).mul(1e-4)).add(1e-5)), tz = room.z.div(ray.z);
  const t = min(min(tx, ty), tz), depth = t.mul(ray.z);
  const shade = select(t.equal(tz), 0.62, select(t.equal(ty), select(ray.y.greaterThan(0), 0.24, 0.85), 0.5));
  const lamp = step(litShare.oneMinus(), id), walls = mix(vec3(0.62, 0.56, 0.47), vec3(0.5, 0.55, 0.58), id2);
  // A lit room is brightest round its lamp and never lit like a sheet of paper.
  const lampAt = vec2(id2.sub(0.5).mul(1.4), -1.05), glowRound = exp(q2.sub(lampAt).mul(vec2(0.8, 0.95)).length().pow(2).negate()).mul(1.25).add(0.12).mul(mix(0.2, 1.05, rnd1(id, 3)));
  let inside: N = walls.mul(shade).mul(mix(exp(depth.mul(-0.42)).mul(sky.air).mul(0.16), glowRound.mul(0.9), lamp)).mul(mix(vec3(1), mix(mix(vec3(1.35, 0.78, 0.36), vec3(1.2, 0.92, 0.6), rnd1(id, 7)), vec3(0.88, 1, 1.08), step(0.76, id2)), lamp));
  const cloth = step(w.x.mul(0.62), abs(q2.x)).mul(step(0.55, id2)).mul(step(id2, 0.8)).mul(punched);
  const blind = step(q2.y, w.y.mul(mix(-1.05, 0.9, rnd(cell.add(seed.mul(3)))).min(0.6)).mul(step(0.35, id2)).sub(w.y.mul(step(id2, 0.35)).mul(1.2)));
  inside = mix(inside, vec3(0.115, 0.11, 0.1).mul(mix(sky.air, vec3(1.6, 1.1, 0.7), lamp)).mul(float(0.72).add(sin(q2.y.mul(95)).mul(0.12))), blind.mul(mix(0.92, 0.25, glassy)));
  inside = mix(inside, vec3(0.13, 0.12, 0.105).mul(mix(sky.air, vec3(1.9, 1.25, 0.75), lamp)).mul(sin(q2.x.mul(70)).mul(0.25).add(0.75)), cloth);

  const wall = photo(art.maps.plaster, vec2(u, v), 3), stain = noise(vec2(u.div(9).add(seed), v.div(70))).x, spot = noise(vec2(u, v).div(17).add(seed)).y;
  const under = smoothstep(0, 1.2, q.y.sub(w.y)).oneMinus().mul(step(w.y, q.y)).mul(step(abs(q.x), w.x)).mul(roomy);
  const tint = mix(pick(h4), color(0x8f9496), glassy.mul(0.7));
  let plasterColor: N = tint.mul(grey(wall.color).mul(1.55).add(0.18)).mul(mix(0.74, 1.04, smoothstep(0.1, 0.75, stain))).mul(mix(0.9, 1.04, spot));
  plasterColor = plasterColor.mul(float(1).sub(under.mul(0.16)).mul(fine).add(fine.oneMinus()));
  // Brick: every stone its own shade, with mortar between; far away only the average is left.
  const course = floor(v.div(0.085)), along = u.div(0.27).add(course.mod(2).mul(0.5)), bq = vec2(fract(along), fract(v.div(0.085)));
  const seam = min(min(bq.x, bq.x.oneMinus()).mul(0.27), min(bq.y, bq.y.oneMinus()).mul(0.085)), close = float(1).sub(smoothstep(0.014, 0.04, fwidth(v)));
  const stone = select(h2.greaterThan(0.7), vec3(0.4, 0.29, 0.17), select(h2.greaterThan(0.42), vec3(0.17, 0.115, 0.085), select(h2.greaterThan(0.18), vec3(0.29, 0.105, 0.065), vec3(0.2, 0.19, 0.185))));
  const laid = mix(1, mix(0.62, 1.4, rnd(vec2(floor(along), course))), close).mul(mix(0.8, 1.12, spot)).mul(mix(0.68, 1.06, smoothstep(0.1, 0.8, stain)));
  const brick = mix(vec3(0.33, 0.31, 0.28), stone.mul(laid), max(smoothstep(0.003, 0.007, seam), close.oneMinus().mul(0.88)));
  plasterColor = mix(plasterColor, brick, bricky);
  // Rain leaves dark streaks that begin at the sills and at the top.
  const streak = noise(vec2(u.mul(0.35), v.div(26).add(seed))).w, runsDown = smoothstep(0.45, 0.95, streak).mul(mix(0.5, 1, noise(vec2(u.div(13), v.div(40).add(seed))).y));
  plasterColor = plasterColor.mul(float(1).sub(runsDown.mul(0.42)));
  // Stone above and below each window, a band at some floors, and the shade they throw.
  const inX = (more: number) => step(abs(q.x), w.x.add(more)), below = q.y.sub(w.y), above = q.y.add(w.y).negate();
  const lintel = inX(0.13).mul(step(0, above)).mul(step(above, 0.24)).mul(bricky), sill = inX(0.1).mul(step(0, below)).mul(step(below, 0.11)).mul(punched);
  const band = step(storey / 2 - 0.13, abs(q.y)).mul(max(bricky.oneMinus(), step(0.72, fract(floor(cv.add(0.5)).div(4))))).mul(punched).mul(roomy);
  const shadeUnder = inX(0.12).mul(smoothstep(0.34, 0.11, below)).mul(step(0.11, below)).mul(punched);
  const trim = max(max(lintel, sill), band).mul(roomy).mul(fine);
  plasterColor = mix(plasterColor.mul(float(1).sub(shadeUnder.mul(0.5).mul(roomy).mul(fine))), vec3(0.43, 0.41, 0.375).mul(mix(0.75, 1.05, spot)).mul(float(1).sub(runsDown.mul(0.3))), trim.mul(0.9));
  // Cooling boxes hang under some windows, and drainpipes run down between them.
  const some = step(rnd(cell.add(seed.mul(5)).add(2.7)), 0.17).mul(punched).mul(roomy).mul(fine), ac = q.sub(vec2(w.x.mul(0.25), w.y.add(0.4)));
  const acBox = step(abs(ac.x), 0.42).mul(step(abs(ac.y), 0.28)).mul(some), acShade = step(abs(ac.x.sub(0.1)), 0.46).mul(step(abs(ac.y.sub(0.16)), 0.32)).mul(some).mul(acBox.oneMinus());
  const fan = smoothstep(0.23, 0.215, vec2(ac.x.add(0.12), ac.y).length());
  plasterColor = mix(plasterColor.mul(float(1).sub(acShade.mul(0.55))), mix(vec3(0.46, 0.46, 0.44), vec3(0.06), fan.mul(sin(ac.y.mul(130)).mul(0.2).add(0.8))).mul(float(1).sub(runsDown.mul(0.4))), acBox);
  const pipeAt = q.x.sub(sign(q.x).mul(bay.mul(0.5))), piped = step(0.62, rnd(vec2(floor(cu.add(0.5)), seed))).mul(punched).mul(fine);
  const pipe = step(abs(pipeAt), 0.065).mul(piped), pipeShade = smoothstep(0.24, 0.06, abs(pipeAt.sub(0.08))).mul(piped);
  plasterColor = mix(plasterColor.mul(float(1).sub(pipeShade.mul(0.35))), vec3(0.14, 0.14, 0.135).mul(mix(1, 0.6, step(0.94, fract(v.div(2.2))))), pipe);
  const line = smoothstep(0.05, 0.02, abs(v.sub(1.18))).add(smoothstep(0.03, 0.01, abs(v.sub(0.42))));
  plasterColor = plasterColor.mul(float(1).sub(saturate(line).mul(0.35).mul(fine)));
  const reveal = plasterColor.mul(mix(0.5, 0.78, step(q2.y, w.y.negate())));
  const wallNow = mix(mix(plasterColor, reveal, hole), mix(vec3(0.75), vec3(0.09), step(0.5, h2)), frame);
  const glassColor = mix(vec3(0.12, 0.15, 0.17), vec3(0.3, 0.37, 0.41), h1);
  const glass = mix(share, pane, fine);
  const wobble = vec2(id.sub(0.5), id2.sub(0.5)).mul(0.035).add(noise(vec2(u, v).div(6)).xy.sub(0.5).mul(0.02));
  const f = { t: across, b: vec3(0, 1, 0) };
  // Little daylight reaches down between the houses.
  const canyon = mix(1, 0.42, smoothstep(4, 55, v));
  // At night the lamps of the streets shine up the houses, warm and strongest near the ground.
  const street = plasterColor.mul(glass.oneMinus()).mul(vec3(1, 0.66, 0.38)).mul(smoothstep(6, 60, v).mul(0.2).add(0.022)).mul(smoothstep(0.3, 1, sky.lights));
  return {
    color: mix(mix(plasterColor, wallNow, fine).mul(canyon), glassColor.mul(canyon), glass),
    rough: mix(mix(0.86, wall.rough, 0.5), 0.05, glass), metal: glass,
    normal: bend(mix(wall.normal.mul(mix(0.8, 0.35, bricky)).add(vec2(pipeAt.div(0.075).mul(pipe), step(below, 0.02).mul(sill).add(step(0.2, above).mul(lintel)).mul(0.6).mul(fine))), wobble, glass), f), glow: mix(vec3(0.05).mul(sky.air).add(vec3(0.5, 0.32, 0.17).mul(litShare).mul(smoothstep(0.2, 0.8, sky.lights))), inside, fine).mul(glass).mul(mix(0.6, mix(1.5, 0.7, max(glassy, ribbon)), lamp)).add(street),
  };
}

/** Four kinds of roof: cast concrete, laid slabs, bitumen sheets and an old painted coat; all with water standing in the low places. */
function rooftop(art: Art, clean: N, seed: N): Look & { water: N; slope: N } {
  const p = positionWorld, flat = vec2(p.x, p.z.negate()), f = { t: vec3(1, 0, 0), b: vec3(0, 0, -1) };
  const a = photo(art.maps.roof, flat, 5), b = photo(art.maps.gravel, flat, 3), big = noise(flat.div(40)), mid = noise(flat.div(12));
  const patch = smoothstep(0.55, 0.7, big.y), lumps = noise(flat.div(1.6)), turned = noise(vec2(flat.x.add(flat.y), flat.x.sub(flat.y)).div(2.4));
  // Broad patches with a lumpy rim; the game's copy of the rule is in water.ts.
  const mud = smoothstep(0.38, 0.62, noise(flat.div(40)).level(3).y.sub(MUD).mul(10).add(0.5).add(lumps.z.add(turned.z).add(turned.w.mul(0.5)).sub(1.25).mul(0.2).mul(smoothstep(0.09, 0.02, fwidth(flat.y))))).mul(clean);
  let c: N = mix(a.color.mul(1.75), b.color.mul(1.1), patch), rough: N = mix(a.rough, b.rough, patch);
  c = mix(vec3(grey(c)), c, 0.55).mul(vec3(0.98, 1, 1.03)).mul(mix(0.93, 1.06, mid.x));
  const pick = fract(seed.mul(0.618)), laid = step(0.3, pick).mul(step(pick, 0.58)), tar = step(0.58, pick).mul(step(pick, 0.84)), painted = step(0.84, pick), cast = float(1).sub(laid).sub(tar).sub(painted);
  const pv = photo(art.maps.pavers, flat, 2.4), as = photo(art.maps.asphalt, flat, 2.4), tone = rnd(floor(flat.div(vec2(8, 1)).add(vec2(floor(flat.y).mul(0.5).fract(), 0))));
  // Bitumen comes in rolls one metre wide; each overlaps the next with a shiny melted edge.
  const roll = fract(flat.y).sub(0.5), lap = smoothstep(0.05, 0.02, abs(roll)), melt = lap.mul(smoothstep(0.35, 0.7, noise(flat.div(2)).w));
  const sheet = vec3(0.2, 0.2, 0.205).mul(grey(as.color).mul(2.6).add(0.35)).mul(mix(0.94, 1.05, tone)).mul(mix(1, 0.5, melt));
  const flaked = smoothstep(0.47, 0.62, mid.y.mul(0.5).add(noise(flat.div(4)).w.mul(0.3)).add(grey(a.color).mul(0.5))), coat = mix(vec3(0.31, 0.36, 0.37).mul(grey(b.color).mul(0.9).add(0.55)), c.mul(1.2).add(vec3(0.05, 0.055, 0.055)), flaked);
  c = c.mul(cast).add(pv.color.mul(1.35).mul(mix(0.85, 1.05, mid.x)).mul(laid)).add(sheet.mul(tar)).add(coat.mul(painted));
  rough = rough.mul(cast).add(pv.rough.mul(laid)).add(mix(as.rough, 0.38, melt).mul(tar)).add(mix(0.55, rough, flaked).mul(painted));
  // Joints between the slabs give the eye something to measure speed with.
  const slab = abs(fract(flat.div(vec2(4, 5))).sub(0.5)).mul(vec2(4, 5)), gap = min(slab.x, slab.y), width = max(fwidth(gap), 0.004);
  const joint = float(1).sub(smoothstep(0.004, width.mul(1.2).add(0.007), gap)).mul(float(1).sub(smoothstep(0.03, 0.2, width)).mul(0.8).add(0.2));
  c = c.mul(float(1).sub(joint.mul(0.3).mul(cast.add(painted))));
  const edge = min(boxHalf.x.sub(abs(boxPlace.x)), boxHalf.z.sub(abs(boxPlace.z)));
  // The game's own copy of this rule decides where steps splash, so the photo may only roughen the edge a very little.
  const low = lowPlaces(flat).sub(grey(a.color).sub(0.2).mul(0.025)).add(lumps.z.sub(0.5).mul(0.02)).add(now.soak.mul(RISE));
  const inner = smoothstep(0.5, 1.6, edge).mul(clean);
  const damp = smoothstep(WET.full - 0.075, WET.full - 0.025, low).mul(mix(0.35, 1, inner)), water = smoothstep(WET.full - 0.03, WET.full + 0.008, low).mul(inner);
  // Only a narrow wet rim round each pool: broad dark stains look like shadows of nothing.
  c = mix(c, vec3(0.2, 0.19, 0.175), damp.mul(0.1).add(water.mul(0.1)));
  c = c.mul(mix(1, 0.84, damp)).mul(mix(1, 0.8, water));
  // Rain darkens the whole floor and lays a thin shining film over it, thicker in the hollows.
  const film = now.soak.mul(clean), sheen = mix(0.29, 0.12, smoothstep(0.25, 0.75, mid.x.mul(0.6).add(lumps.w.mul(0.4))));
  c = c.mul(mix(1, 0.56, film));
  // The wet rim stays dull, or the low sun draws a glowing line round every pool.
  rough = mix(mix(mix(rough.mul(0.95).add(0.05), rough.mul(0.8), damp), sheen, film.mul(0.92)), 0.03, smoothstep(0.35, 0.75, water));
  // What a slide leaves behind: white water, and for a moment a strip swept nearly dry.
  const wake = slideWake(vec2(p.x, p.z)), held = max(water, film.mul(0.75)), foam = wake.z.mul(held);
  c = mix(c.mul(mix(1, 1.25, wake.w.mul(held))), vec3(0.62, 0.66, 0.69), foam.mul(0.85));
  rough = mix(mix(rough, 0.4, wake.w.mul(held).mul(0.6)), 0.6, foam);
  // Wind makes the water shiver.
  const time = shared.time, drift = shared.wind.mul(time).mul(0.012);
  const ripple = texture(waveTexture, flat.div(1.6).sub(drift)).xy.add(texture(waveTexture, flat.yx.div(1.2).add(drift.mul(1.4))).xy).sub(1);
  const gust = noise(flat.div(30).sub(shared.wind.mul(time).div(60))).x;
  const slope = ripple.mul(gust.mul(0.022).mul(sky.wind).add(0.003)).add(ringSlope(vec2(p.x, p.z)).add(rainSlope(vec2(p.x, p.z))).add(wake.xy).mul(vec2(1, -1)).mul(0.3));
  const ground = mix(a.normal, b.normal, patch).mul(cast.add(painted.mul(flaked))).add(pv.normal.mul(1.1).mul(laid)).add(as.normal.add(vec2(0, roll.mul(lap).mul(6))).mul(tar));
  const normal = mix(ground.mul(mix(0.9, 0.5, damp)).mul(mix(1, 0.28, film)).add(slope.mul(film).mul(0.4)), slope, water);
  // Mud: thick, dark, with wet tops and prints pressed into it.
  const thick = noise(flat.div(4)), wetMud = smoothstep(0.35, 0.75, thick.z);
  const soil = mix(vec3(0.052, 0.032, 0.018), vec3(0.115, 0.075, 0.043), lumps.w.mul(0.6).add(b.rough.mul(0.4)));
  const clods = b.normal.mul(1.5).add(lumps.xy.sub(0.5).mul(0.5));
  return {
    color: mix(c, soil.mul(mix(1, 0.6, wetMud)), mud), rough: mix(rough, mix(0.8, 0.34, wetMud), mud), metal: f1(0),
    normal: bend(mix(normal, clods.mul(mix(1, 0.4, wetMud)), mud), f), glow: vec3(0), water, slope: slope.mul(max(water, film.mul(0.6))),
  };
}

/** Rain makes stone dark and everything smooth, most of all what lies flat. */
function soaked(look: Look, much: N = 1): Look {
  const k = now.soak.mul(mix(0.3, 1, smoothstep(0.2, 0.8, normalWorldGeometry.y))).mul(much), pores = smoothstep(0.25, 0.8, look.rough).mul(look.metal.oneMinus());
  return { ...look, color: look.color.mul(mix(1, 0.6, k.mul(pores))), rough: mix(look.rough, look.rough.mul(0.38).add(0.05), k) };
}
/** Adds the light of the roof lamps. */
const lamped = (look: Look, much: N = 1): Look => ({ ...look, glow: look.glow.add(look.color.mul(look.metal.mul(0.6).oneMinus()).mul(lampLight(positionWorld, normalWorldGeometry, float(0.03))).mul(much)) });
function apply(m: Surface, look: Look) {
  m.colorNode = look.color; m.roughnessNode = look.rough.clamp(0.025, 1); m.metalnessNode = look.metal; m.normalNode = look.normal; m.emissiveNode = look.glow;
  m.mrtNode = stillVelocity();
  return m;
}
const choose = (k: N, a: Look, b: Look): Look => ({ color: mix(b.color, a.color, k), rough: mix(b.rough, a.rough, k), metal: mix(b.metal, a.metal, k), normal: mix(b.normal, a.normal, k).normalize(), glow: mix(b.glow, a.glow, k) });

/** Roofs of the course and the fronts below them. look.x: seed. */
export function roofMaterial(art: Art) {
  const top = step(0.7, normalWorldGeometry.y), floor = rooftop(art, f1(1), boxLook.x);
  const m = apply(new Surface(), lamped(choose(top, floor, soaked(facade(art, boxLook.x)))));
  m.contextNode = mirrored(floor.slope, floor.rough);
  return m;
}
/** What water shows of the roofs: only their fronts, because a mirror cannot look at itself. */
export const roofShape = (art: Art, place: N) => { const m = apply(new Surface(), facade(art, boxLook.x, true)); m.positionNode = place; return m; };

/** The city. look.x: seed, look.y: 1 for boxes without windows, look.z: brightness. */
export function cityMaterial(art: Art, simple = false) {
  const top = step(0.7, normalWorldGeometry.y), flat = plane(), front = facade(art, boxLook.x, simple);
  const g = photo(art.maps.gravel, flat.uv, 4), spots = noise(flat.uv.div(24));
  const plain: Look = {
    color: pick(rnd1(boxLook.x, 6)).mul(grey(g.color).mul(1.3).add(0.3)).mul(mix(0.6, 1, spots.x)).mul(mix(1, 0.62, top)), rough: mix(0.95, 0.62, smoothstep(0.62, 0.92, spots.y).mul(top)),
    metal: f1(0), normal: bend(g.normal.mul(0.6), flat), glow: vec3(0),
  };
  const look = choose(max(top, boxLook.y), plain, front);
  look.color = look.color.mul(boxLook.z);
  // A red light blinks on every mast.
  look.glow = look.glow.add(vec3(26, 1.2, 0.5).mul(step(boxHalf.x, 0.8)).mul(boxLook.y).mul(step(boxHalf.y.sub(1.3), boxPlace.y)).mul(step(2, boxHalf.y)).mul(smoothstep(0.3, 0.8, sky.lights)).mul(smoothstep(0.55, 0.75, sin(shared.time.mul(2.4).add(boxLook.x)))));
  return apply(new Surface(), soaked(look));
}

export const KIND = { wall: 0, box: 1, tower: 2, beam: 3, carpet: 4, ceiling: 5, wood: 6, inner: 7, lamp: 8 } as const;
/** Things on the course. look.x: seed, look.y: kind, look.z: height of the ground at its foot. */
export function thingMaterial(art: Art) {
  const f = plane(), seed = boxLook.x, kind = boxLook.y, ground = positionWorld.y.sub(boxLook.z);
  const is = (k: number) => step(abs(kind.sub(k)), 0.5), spots = noise(f.uv.div(12).add(seed)), runs = noise(vec2(f.uv.x.div(5), f.uv.y.div(40)).add(seed));
  const foot = smoothstep(0.9, 0, ground.add(spots.z.mul(0.5))).mul(f.up.select(0, 1));
  const wall = photo(art.maps.paint, f.uv, 3), sheet = photo(art.maps.metal, f.uv, 3), plaster = photo(art.maps.plaster, f.uv, 2.5);
  const h = rnd1(seed, 5);
  // Painted wall with worn places where the plaster shows.
  const tatter = noise(f.uv.div(2.4)), worn = smoothstep(0.8, 0.83, spots.y.mul(0.62).add(tatter.z.mul(0.2)).add(tatter.w.mul(0.1)).add(grey(wall.color).oneMinus().mul(0.12)));
  const paint = select(h.greaterThan(0.72), vec3(0.3, 0.065, 0.025), select(h.greaterThan(0.45), vec3(0.76, 0.77, 0.77), select(h.greaterThan(0.25), vec3(0.05, 0.15, 0.21), vec3(0.6, 0.57, 0.51))));
  // Cast concrete panels with seams, and the holes left by the moulds.
  const pq = abs(fract(f.uv.div(vec2(2.4, 1.6))).sub(0.5)).mul(vec2(2.4, 1.6)), seamAt = max(pq.x.sub(1.2), pq.y.sub(0.8)).negate(), seams = smoothstep(0.018, 0.006, seamAt);
  const bolts = smoothstep(0.022, 0.016, vec2(pq.x.sub(0.75), pq.y.sub(0.45)).length()), cast = float(1).sub(max(seams.mul(0.55), bolts.mul(0.6)).mul(smoothstep(0.02, 0.008, fwidth(f.uv.y))));
  const wallColor = cast.mul(mix(paint.mul(grey(wall.color).mul(1.7).add(0.2)), plaster.color.mul(0.8), worn).mul(mix(0.72, 1.05, runs.x)));
  // Sheet metal: containers and housings.
  const coat = select(h.greaterThan(0.66), vec3(0.62, 0.2, 0.08), select(h.greaterThan(0.33), vec3(0.68, 0.7, 0.7), vec3(0.1, 0.27, 0.36)));
  const rust = smoothstep(0.8, 0.95, spots.x.mul(0.5).add(runs.y.mul(0.5)));
  const sheetColor = mix(coat.mul(grey(sheet.color).mul(2.6).add(0.12)), vec3(0.2, 0.09, 0.04), rust.mul(0.8));
  // Ducts: panels with folded seams.
  const seam = abs(fract(f.uv.x.div(1.2)).sub(0.5)).mul(1.2), fold = smoothstep(0.03, 0.012, abs(seam.sub(0.57))), cross = abs(fract(f.uv.x.div(1.2)).sub(0.5));
  const zinc = vec3(0.62, 0.64, 0.66).mul(mix(0.78, 1.05, spots.z)).mul(float(1).sub(fold.mul(0.4)));
  const beam = vec3(0.17, 0.18, 0.19).mul(mix(0.8, 1.1, spots.x));
  // Inside a house: carpet tiles, ceiling panels with strip lights, desks, plain walls.
  const tile = floor(f.uv.div(0.6)), carpet = vec3(0.075, 0.085, 0.1).mul(mix(0.75, 1.25, rnd(tile))).mul(mix(0.8, 1.2, noise(f.uv.div(0.4)).w));
  const panel = abs(fract(f.uv.div(1.2)).sub(0.5)), gridLine = smoothstep(0.485, 0.495, max(panel.x, panel.y)), strip = abs(fract(f.uv.div(vec2(2.4, 4))).sub(0.5)).mul(vec2(2.4, 4));
  const lit = step(strip.x, 0.09).mul(step(strip.y, 1.1)).mul(f.up.select(1, 0)), panels = vec3(0.5, 0.51, 0.52).mul(float(1).sub(gridLine.mul(0.5)));
  const grain = noise(vec2(f.uv.x.div(0.6), f.uv.y.div(4))), oak = mix(vec3(0.24, 0.14, 0.075), vec3(0.36, 0.23, 0.13), grain.w.mul(0.6).add(grain.z.mul(0.4)));
  const [a, b, c, d, e4, e5, e6, e7] = [is(0), is(1), is(2), is(3), is(4), is(5), is(6), is(7)], indoor = e4.add(e5).add(e6).add(e7), bulb = is(8);
  const roomColor = carpet.mul(e4).add(panels.mul(e5)).add(oak.mul(e6)).add(vec3(0.46, 0.46, 0.45).mul(mix(0.85, 1.05, spots.x)).mul(e7));
  // The strip lights brighten the floor and the desks below them, draw soft arcs on the walls, and leave the corners dark.
  const beat = cos(positionWorld.z.sub(2).mul(Math.PI / 2)).mul(0.5).add(0.5), high = saturate(ground.sub(9.6).div(4.8)), side = smoothstep(5.6, 3.4, abs(positionWorld.x));
  const pool = cos(positionWorld.x.sub(1.2).mul(Math.PI / 1.2)).mul(0.5).add(0.5).mul(beat).mul(0.35).add(0.75).mul(side.mul(0.65).add(0.35));
  const arc = smoothstep(0, 0.75, high).mul(beat.mul(0.6).add(0.55)).mul(smoothstep(1, 0.86, high)).add(0.16), strips = pool.mul(e4.add(e6)).add(arc.mul(e7)).add(e5.mul(0.55));
  const col = wallColor.mul(a).add(zinc.mul(b)).add(sheetColor.mul(c)).add(beam.mul(d)).mul(float(1).sub(foot.mul(0.38))).add(roomColor.mul(0.7));
  const rough = wall.rough.mul(a).add(mix(0.3, 0.5, spots.y).mul(b)).add(mix(0.42, 0.85, rust).mul(c)).add(f1(0.5).mul(d)).add(e4.mul(0.95)).add(e5.mul(0.9)).add(e6.mul(0.36)).add(e7.mul(0.85));
  const metal = f1(0.85).mul(b).add(rust.oneMinus().mul(0.25).mul(c)).add(f1(0.4).mul(d));
  const bump = wall.normal.mul(a).add(vec2(cross.sub(0.25).mul(0.07), 0).mul(b)).add(sheet.normal.mul(1.2).mul(c).mul(f.up.select(0.2, 1)));
  const look: Look = { color: col.add(bulb.mul(0.5)), rough, metal, normal: bend(bump, f), glow: vec3(2.3, 2.5, 2.7).mul(lit).mul(e5).add(roomColor.mul(vec3(0.3, 0.32, 0.335)).mul(indoor).mul(strips)).add(vec3(1, 0.74, 0.44).mul(bulb).mul(smoothstep(0.2, 0.8, sky.lights)).mul(9)) };
  return apply(new Surface(), lamped(soaked(look, indoor.oneMinus()), indoor.oneMinus()));
}

/** The yellow that marks the way: real paint, worn, but still easy to see from afar. */
export function markMaterial() {
  const f = plane(), a = noise(f.uv.div(1.6)), b = noise(f.uv.div(6)), away = saturate(positionWorld.distance(shared.eye).div(30));
  const chips = smoothstep(0.8, 0.88, a.w.mul(0.55).add(b.z.mul(0.45))).mul(away.oneMinus());
  const yellow = vec3(0.93, 0.5, 0.03);
  // After dark the paint throws back what light there is, so the way stays easy to read.
  return apply(new Surface(), lamped(soaked({ color: mix(yellow, vec3(0.3, 0.29, 0.27), chips), rough: mix(0.42, 0.85, chips), metal: f1(0), normal: bend(vec2(0), f), glow: yellow.mul(chips.oneMinus()).mul(sky.air.x.max(0.42)).mul(0.2) })));
}

/** Paint of the modelled parts by the name they carry in Blender: colour, roughness, metal, and 1 brick, 2 lamp, 3 glass. */
export const KIT: Record<string, readonly number[]> = {
  steel: [0.5, 0.52, 0.53, 0.42, 0.75, 0], white: [0.72, 0.73, 0.72, 0.38, 0.1, 0], concrete: [0.42, 0.42, 0.4, 0.9, 0, 0], dark: [0.035, 0.036, 0.04, 0.6, 0, 0],
  door: [0.1, 0.28, 0.34, 0.4, 0.1, 0], terracotta: [0.5, 0.2, 0.11, 0.85, 0, 0], wood: [0.36, 0.23, 0.13, 0.75, 0, 0], plaster: [0.74, 0.72, 0.68, 0.88, 0, 0],
  brick: [0.4, 0.16, 0.1, 0.9, 0, 1], lamp: [0.8, 0.8, 0.8, 0.4, 0, 2], glass: [0.3, 0.37, 0.4, 0.06, 0.4, 3],
};
export function kitMaterial(art: Art): Material {
  const f = plane(), spots = noise(f.uv.div(6)), fine = noise(f.uv.div(1.5)), s = photo(art.maps.plaster, f.uv, 1.6);
  const paint = varying(attribute('paint', 'vec4'), 'vPaint'), kind = varying(attribute('kind', 'vec2'), 'vKind').setInterpolation('flat'), is = (k: number) => step(abs(kind.y.sub(k)), 0.5);
  const at = vec2(f.uv.x.div(0.24).add(floor(f.uv.y.div(0.08)).mod(2).mul(0.5)), f.uv.y.div(0.08)), q = abs(fract(at).sub(0.5));
  const mortar = max(smoothstep(0.45, 0.48, q.x), smoothstep(0.4, 0.46, q.y)), one = rnd(vec2(floor(at.x).mod(1000), floor(at.y)));
  const brick = mix(paint.rgb.mul(mix(0.75, 1.25, one)), vec3(0.42, 0.4, 0.36), mortar);
  return apply(new Surface(), lamped(soaked({
    color: mix(paint.rgb, brick, is(1)).mul(grey(s.color).mul(0.9).add(0.6)).mul(mix(0.7, 1.05, spots.x)), rough: paint.a.mul(mix(0.8, 1.15, fine.y)), metal: kind.x,
    normal: bend(s.normal.mul(0.4).mul(is(3).oneMinus()), f), glow: vec3(3, 2.1, 1.1).mul(is(2)).add(vec3(0.02, 0.025, 0.03).mul(sky.air).mul(is(3))),
  })));
}
