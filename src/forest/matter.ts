import { DoubleSide } from 'three/webgpu';
import { echoed } from '../game/echo';
import { lampHere } from '../game/lamps';
import { Foliage, Surface, T3, grey, noise, shared, stillVelocity, type N, grain } from '../game/surface';
import { rainSlope, ringSlope, slideWake } from '../game/water';
import { now, sky } from '../game/weather';
import { LAYERS, type ForestArt, type Stack } from './art';
const { abs, attribute, cameraViewMatrix, dot, float, mix, normalLocal, normalize, positionGeometry, positionLocal, positionWorld, pow, saturate, sin, smoothstep, step, texture, uv, varying, vec2, vec3 } = T3;

const get = (s: Stack, layer: number | N, at: N) => ({ color: texture(s.color, at).depth(layer).bias(shared.lod), detail: texture(s.detail, at).depth(layer).bias(shared.lod) });
/** A place in the forest that does not jump with the origin. */
const still = (): N => vec3(positionWorld.x, positionWorld.y, positionWorld.z.sub(shared.origin));
/** Turns a bump given along two directions into a direction for the light. */
const turn = (n: N, t: N, b: N, xy: N, k: number | N): N => cameraViewMatrix.transformDirection(normalize(n.add(t.mul(xy.x.mul(k))).add(b.mul(xy.y.mul(k)))));
const far: N = positionWorld.distance(shared.eye);
/** Parts of a thing vanish dot by dot between two distances, so that nothing ever pops in or out. */
export const until = (a: number, b: number): N => smoothstep(b, a, far).greaterThan(grain);
export const from = (a: number, b: number): N => smoothstep(b, a, far).lessThanEqual(grain);

/** How the wind moves a point: whole trees lean slowly, branches swing, leaves tremble. */
const blow = (sway: N, phase: N, flutter: number): N => {
  const p = positionLocal, t = shared.time, tree = noise(vec2(p.x, p.z.sub(shared.origin)).div(90)).xy, a = t.mul(0.9).add(tree.x.mul(12)), b = t.mul(mix(1.7, 2.6, phase)).add(phase.mul(17)).add(tree.y.mul(9));
  const g = shared.gust, lean = vec3(sin(a).mul(0.5).add(0.6), 0, sin(a.mul(0.83).add(1)).mul(0.5)).mul(sway.mul(0.3)), swing = vec3(sin(b), sin(b.mul(1.3)).mul(0.7), sin(b.mul(0.9).add(2))).mul(sway.mul(0.075));
  const shake = flutter ? vec3(sin(t.mul(7.1).add(phase.mul(40)).add(p.x.mul(5))), sin(t.mul(6.3).add(phase.mul(31)).add(p.z.mul(5))), 0).mul(sway.mul(0.012 * flutter)) : vec3(0);
  return p.add(lean.add(swing).mul(g)).add(shake.mul(g));
};
const wet = (rough: N, k: N): N => mix(rough, rough.mul(0.42), k);

/** Trail, forest floor and rock, melting into each other. */
export function groundMatter(art: ForestArt) {
  const m = new Surface(), g = art.ground, p = still(), look = attribute('mix', 'vec4'), n = varying(normalLocal).normalize(), flat = vec2(p.x, p.z);
  const wide = noise(flat.div(40)), mid = noise(flat.div(9)), fine = noise(flat.div(1.6));
  const floor = get(g, LAYERS.floor, flat.div(2.4)), moss = get(g, LAYERS.moss, flat.div(3)), mud = get(g, LAYERS.mud, flat.div(2).add(0.3));
  // The rock is seen from the side it faces most.
  const face = normalize(T3.cross(positionWorld.dFdx(), positionWorld.dFdy())), onX = abs(face.x).greaterThan(abs(face.z)), side = onX.select(vec2(p.z, p.y.negate()), vec2(p.x, p.y.negate())), up = abs(face.y).greaterThan(0.66), lie = up.select(flat, side), patch = noise(lie.div(11)), stone = get(g, LAYERS.rock, patch.x.greaterThan(grain.mul(0.16).add(0.42)).select(lie.div(2.7), lie.yx.div(4.3).add(0.37))), rt = up.select(vec3(1, 0, 0), onX.select(vec3(0, 0, 1), vec3(1, 0, 0))), rb = up.select(vec3(0, 0, -1), vec3(0, 1, 0));
  const blotch = smoothstep(0.36, 0.68, mid.x.mul(0.6).add(fine.y.mul(0.25)).add(moss.detail.b.mul(0.2)));
  const green = mix(floor.color.rgb.mul(vec3(0.42, 0.44, 0.34)), moss.color.rgb.mul(vec3(0.42, 0.62, 0.4)), blotch).mul(mix(0.62, 1.15, wide.y));
  const trail = saturate(look.x.mul(1.25).add(grey(mud.color.rgb).sub(0.12).mul(0.6)).sub(0.12)).mul(step(0.02, look.x));
  // Bare earth, trodden and dark, with the leaves that lie on it.
  const earth = mix(vec3(grey(mud.color.rgb)), mud.color.rgb, 0.72).mul(vec3(0.78, 0.7, 0.6)).mul(mix(0.65, 1.05, mid.z)), soilN = mix(mix(floor.detail.xy, moss.detail.xy, blotch), mud.detail.xy, trail).mul(2).sub(1);
  const track = saturate(look.z.negate()), rocky = smoothstep(0.8, 0.62, n.y.min(abs(face.y).add(0.12)).add(fine.x.sub(0.5).mul(0.22)).add(track.mul(0.25))).max(look.z);
  // Moss lies on every rock where it does not fall off, and runs down in the cracks.
  const soft = noise(lie.div(2.3)), cushion = smoothstep(0.1, 0.62, n.y.add(patch.y.sub(0.5).mul(1.1)).add(soft.z.sub(0.5).mul(0.7)).add(noise(lie.div(vec2(1.4, 7))).x.sub(0.5).mul(0.4)).sub(stone.detail.b.sub(0.8).mul(0.6))).mul(smoothstep(0.75, 0.25, look.y));
  const mossy = mix(vec3(0.05, 0.068, 0.014), vec3(0.125, 0.155, 0.03), soft.w.mul(0.6).add(patch.w.mul(0.4))), dark = mix(vec3(grey(stone.color.rgb)), stone.color.rgb, 0.55).mul(vec3(0.72, 0.75, 0.7)).mul(mix(0.5, 1.2, patch.y.mul(0.6).add(wide.z.mul(0.4)))).mul(mix(0.72, 1, smoothstep(0.34, 0.6, noise(vec2(lie.x.div(7.5).add(patch.w.mul(0.3)), lie.y.div(34))).z.mul(0.7).add(fine.y.mul(0.3)))));
  const damp = saturate(look.y.add(now.soak.mul(0.7)));
  // Where bikes ride, the earth is torn open: brown, crumbly, darker and smoother in the ruts.
  const dirt = mix(vec3(0.105, 0.066, 0.036), vec3(0.2, 0.135, 0.08), saturate(grey(mud.color.rgb).mul(2.6).add(fine.w.sub(0.5).mul(0.7)).add(wide.w.sub(0.5).mul(0.6)))).mul(mix(1, 0.62, saturate(look.y.mul(2.6))));
  // Mud: earth and water churned to a dark shining paste, drawn out in long furrows by the wheels that went through it.
  const mire = smoothstep(0.12, 0.62, look.z.negate().sub(1).add(fine.x.sub(0.5).mul(0.5)).add(mid.y.sub(0.5).mul(0.5))).mul(saturate(look.z.negate().sub(1).mul(5))), furrow = noise(vec2(p.x.div(1.15).add(mid.z.mul(0.12)), p.z.div(7.5))), clod = noise(flat.div(0.62)), slick = smoothstep(0.42, 0.66, furrow.x.mul(0.6).add(clod.y.mul(0.4)));
  const paste = mix(vec3(0.05, 0.031, 0.017), vec3(0.098, 0.062, 0.034), clod.x.mul(0.55).add(furrow.y.mul(0.45))).mul(mix(1, 0.6, slick));
  const rockColor = mix(dark, mossy, cushion.mul(0.92)), c = mix(mix(green, mix(mix(earth, dirt, track), paste, mire), trail), rockColor, rocky);
  // Rain stands in the hollows of the trail.
  const pool = smoothstep(0.7, 0.78, mid.x.mul(0.7).add(wide.x.mul(0.3)).add(now.soak.mul(0.1)).sub(mud.detail.b.sub(0.7).mul(0.12))).mul(trail).mul(now.soak).max(smoothstep(0.42, 0.55, saturate(look.x.sub(1)).add(noise(flat.div(4.1)).level(2).y.sub(0.5).mul(0.42)).add(fine.y.sub(0.5).mul(0.06)).sub(mud.detail.b.sub(0.7).mul(0.1)))).mul(rocky.oneMinus()), brink = smoothstep(0.2, 0.46, look.x.sub(1)).mul(rocky.oneMinus()), wave = slideWake(vec2(positionWorld.x, positionWorld.z));
  m.colorNode = mix(mix(c.mul(mix(1, 0.55, damp.max(brink).mul(mire.mul(0.7).oneMinus()))), mix(vec3(0.062, 0.049, 0.032), vec3(0.085, 0.055, 0.03), mire), pool.mul(0.72)), vec3(0.42, 0.39, 0.33), wave.z.mul(pool).mul(0.7));
  m.roughnessNode = mix(wet(mix(mix(0.93, mud.detail.a, trail), mix(stone.detail.a, f(0.97), cushion), rocky), damp.max(brink.mul(0.45))).mul(mix(1, mix(1.1, 0.5, slick), mire)), mix(mix(0.05, 0.16, mire).add(sky.rain.mul(0.2)), 0.6, wave.z), pool);
  m.metalnessNode = f(0);
  m.aoNode = look.w.mul(mix(mix(moss.detail.b, mud.detail.b, trail), stone.detail.b, rocky).mul(0.7).add(0.3));
  const ripple = ringSlope(vec2(positionWorld.x, positionWorld.z)).add(rainSlope(vec2(positionWorld.x, positionWorld.z))).add(wave.xy).mul(vec2(1, -1)).mul(0.3).add(noise(flat.div(3).add(vec2(shared.time.mul(0.02), 0))).zw.sub(0.5).mul(0.012));
  // The water shows the wood that stands around it, as the last picture had it. Where that did not reach, it shows the pale mist behind the trees.
  const seen = positionWorld.sub(shared.eye).normalize(), up2 = normalize(vec3(ripple.x.mul(0.55), 1, ripple.y.mul(-0.55))), back = T3.reflect(seen, up2), way = normalize(vec3(back.x, back.y.max(0.02), back.z)), wood = echoed(way), toward = pow(saturate(dot(normalize(seen.xz), normalize(now.sun.xz))), 7);
  const mirror = pow(saturate(dot(seen.negate(), up2)).oneMinus(), 4).mul(0.95).add(0.05).mul(pool).mul(wave.z.oneMinus()).mul(mire.mul(0.45).oneMinus());
  m.aoNode = mix((m.aoNode as N).mul(mix(1, mix(0.3, 0.5, clod.w), mire)), 0.42, pool);
  m.normalNode = rocky.greaterThan(0.5).select(turn(n, rt, rb, stone.detail.xy.mul(2).sub(1).mul(cushion.mul(0.55).oneMinus()).add(soft.zw.sub(0.5).mul(cushion).mul(0.9)), 1.25), turn(n, vec3(1, 0, 0), vec3(0, 0, -1), mix(soilN.mul(mix(1, 0.7, mire)).add(furrow.zw.sub(0.5).mul(vec2(2.2, 0.4)).add(clod.zw.sub(0.5).mul(1.3)).mul(mire)), ripple, pool), 1));
  m.emissiveNode = (m.colorNode as N).mul(lampHere()).add(mix(sky.hazeFlat.mul(sky.flat).add(sky.ahead.mul(toward)).mul(0.45), wood.rgb.max(sky.hazeFlat.mul(0.12)), wood.a).mul(mirror));
  m.mrtNode = stillVelocity();
  return m;
}
const f = (v: number): N => float(v);

/** Bark of standing and lying trees, with moss on whatever looks up. `alone`: a log and not a tree, so all of it can be overgrown. */
export function barkMatter(art: ForestArt, alone = false, keep: N = null) {
  const m = new Surface(), look = attribute('look', 'vec4'), p = still(), n = varying(T3.modelWorldMatrix.transformDirection(normalLocal)).normalize(), kind = varying(look.w), at = uv();
  const old = texture(art.ground.color, at.mul(vec2(1, -1))).depth(kind.greaterThan(0.5).select(LAYERS.mossBark, LAYERS.bark)).bias(shared.lod), d = texture(art.ground.detail, at.mul(vec2(1, -1))).depth(kind.greaterThan(0.5).select(LAYERS.mossBark, LAYERS.bark)).bias(shared.lod);
  const high = varying(alone ? f(0) : positionGeometry.y), patch = noise(vec2(p.x.add(p.z).div(5), p.y.div(3.3))), small = noise(vec2(p.x.sub(p.z).div(1.1), p.y.div(0.9)));
  // Moss climbs from the foot, sits on limbs, and covers the old maples almost wholly.
  const some = n.y.mul(1.05).add(patch.x.sub(0.5).mul(1.1)).add(small.y.sub(0.5).mul(0.55)).add(smoothstep(3.2, 0, high).mul(alone ? 0.15 : 0.5)).add(kind.mul(alone ? 0.1 : 0.45)).sub(d.b.oneMinus().mul(0.7)), moss = smoothstep(0.22, 0.6, some);
  const green = mix(vec3(0.05, 0.068, 0.014), vec3(0.125, 0.155, 0.03), small.w.mul(0.65).add(patch.z.mul(0.35))), damp = now.soak.mul(0.75);
  m.colorNode = mix(old.rgb.mul(kind.greaterThan(0.5).select(vec3(0.85, 0.82, 0.7), vec3(0.8, 0.7, 0.58))), green, moss.mul(0.94)).mul(mix(1, 0.6, damp)); m.roughnessNode = wet(mix(d.a, f(0.96), moss), damp.mul(moss.mul(0.6).oneMinus())); m.metalnessNode = f(0);
  m.aoNode = varying(look.x).mul(d.b.mul(0.6).add(0.4));
  const t = normalize(vec3(n.z, 0.0001, n.x.negate())), b = normalize(t.cross(n)); m.normalNode = turn(n, t, b, d.xy.mul(2).sub(1).mul(moss.mul(0.6).oneMinus()).add(small.zw.sub(0.5).mul(moss).mul(0.8)), 1.2);
  if (!alone) m.positionNode = blow(look.y, look.z, 0);
  if (keep) m.maskNode = keep;
  m.emissiveNode = (m.colorNode as N).mul(lampHere()); m.mrtNode = stillVelocity();
  return m;
}

/**
 * Leaves: thin, so the sun shines through them. Whatever of a leaf turns away from the light still gets half of it.
 * `keep` decides dot by dot whether this copy is drawn at this distance.
 */
function leafy(m: Surface, color: N, shape: N, detail: N, look: N, keep: N, plain: N, bump: number, thin: N = f(0.28)) {
  const n = varying(normalLocal).normalize(), t = normalize(vec3(n.z, 0.0001, n.x.negate())), b = normalize(t.cross(n)), bent = normalize(n.add(t.mul(detail.x.mul(2).sub(1).mul(bump))).add(b.mul(detail.y.mul(2).sub(1).mul(bump))));
  const s = dot(bent, now.sun), lit = normalize(bent.sub(now.sun.mul(s.min(0).mul(1.55)))), eye = normalize(positionWorld.sub(shared.eye)), against = pow(saturate(dot(eye, now.sun)), 4);
  m.side = DoubleSide; m.normalNode = cameraViewMatrix.transformDirection(lit);
  // Seen against the sun they glow yellow and green.
  m.colorNode = mix(vec3(grey(color)), color, now.soak.mul(0.2).add(1.32)).max(vec3(0.002)).mul(mix(vec3(1), vec3(1.3, 1.55, 0.6), against.mul(s.min(0).negate().mul(0.8).add(0.35))))
    // Less light comes through a leaf than falls on it, and that light is greener.
    .mul(mix(vec3(0.4, 0.52, 0.17), vec3(0.54, 0.67, 0.33), smoothstep(-0.25, 0.65, s))).mul(mix(1, 0.78, now.soak));
  // Small copies of a cut-out picture lose their thin parts; a lower limit gives them back.
  const small = far.mul(0.012).min(thin); m.maskNode = shape.greaterThan(float(0.46).sub(small)).and(keep);
  // For a shadow the pictures need not be finer than the shadow's own dots.
  m.maskShadowNode = plain.greaterThan(float(0.46).sub(small)).and(keep);
  m.roughnessNode = mix(f(0.8), f(0.55), now.soak.mul(0.8)); m.metalnessNode = f(0); m.aoNode = varying(look.x).mul(detail.b);
  // Light comes through from the other side, too, so a leaf in the shade is never black.
  m.emissiveNode = (m.colorNode as N).mul(sky.even.mul(varying(look.x)).mul(0.3).add(sky.air.mul(0.02)).add(lampHere())); m.mrtNode = stillVelocity();
  return m;
}
/** Needles, leaves and beards of moss of the trees. */
export function leafMatter(art: ForestArt, keep: N) {
  const m = new Foliage(), look = attribute('look', 'vec4'), at = uv(), c = texture(art.leaves.color, at).depth(0).bias(shared.lod), d = texture(art.leaves.detail, at).depth(0).bias(shared.lod), p = still(), some = varying(look.w), tone = noise(vec2(p.x, p.z).div(60)), shade = varying(look.x);
  const fir = step(at.y, 0.5), tint = mix(mix(vec3(0.92, 1.08, 0.74), vec3(1.3, 1.38, 0.74), some.mul(0.6).add(tone.z.mul(0.4))), mix(vec3(0.62, 0.8, 0.66), vec3(1.05, 1.15, 0.8), some.sub(0.5).mul(1.2).add(tone.x.mul(0.5))), fir);
  m.positionNode = blow(look.y, look.z, 1);
  // Between the leaves of a twig it is dark, and so one leaf stands out from the next. Their gaps stay open far away, where needles would get lost.
  const deep = mix(d.z.mul(d.z).mul(0.8).add(0.2), d.z.mul(0.55).add(0.45), fir);
  return leafy(m, c.rgb.mul(tint).mul(shade.mul(0.62).add(0.38)).mul(deep), c.a, vec3(d.x, d.y, d.z.mul(0.5).add(0.5)), look, keep, texture(art.leaves.color, at).depth(0).a, 0.55, mix(f(0.13), f(0.28), fir));
}
/** Ferns, shrubs and grass on the ground. */
export function plantMatter(art: ForestArt, keep: N) {
  const m = new Foliage(), look = attribute('look', 'vec4'), layer = varying(look.w.mul(255).add(0.5)).floor(), at = uv(), c = texture(art.things.color, at).depth(layer).bias(shared.lod), d = texture(art.things.detail, at).depth(layer).bias(shared.lod), p = still(), tone = noise(vec2(p.x, p.z).div(23));
  const tint = mix(vec3(1.05, 1.25, 0.9), vec3(1.75, 1.75, 1.1), tone.x.mul(0.6).add(tone.w.mul(0.4)));
  m.positionNode = blow(look.y.mul(0.5), look.z, 1);
  return leafy(m, c.rgb.mul(tint).mul(varying(look.x).mul(0.75).add(0.25)), c.a, vec3(d.x, d.y, d.z), look, keep, texture(art.things.color, at).depth(layer).a, 0.7);
}
/** Scanned rocks, stumps and roots, with the moss they have on their pictures and some more. */
export function thingMatter(art: ForestArt, keep: N, moves = false) {
  const m = new Surface(), look = attribute('look', 'vec4'), layer = varying(look.w.mul(255).add(0.5)).floor(), at = uv(), c = texture(art.things.color, at).depth(layer).bias(shared.lod), d = texture(art.things.detail, at).depth(layer).bias(shared.lod), p = moves ? varying(positionGeometry).mul(1.3) : still(), own = varying(normalLocal).normalize(), n = moves ? varying(T3.modelWorldMatrix.transformDirection(normalLocal)).normalize() : own;
  const spots = noise(vec2(p.x.add(p.y), p.z).div(2.3)), moss = smoothstep(0.35, 0.8, own.y.sub(moves ? 0.35 : 0).add(spots.x.sub(0.5).mul(1.1)).add(spots.w.sub(0.5).mul(0.5))), damp = now.soak.mul(0.7), t = normalize(vec3(n.z, 0.0001, n.x.negate())), b = normalize(t.cross(n));
  m.colorNode = mix(mix(vec3(grey(c.rgb)), c.rgb, 0.35).mul(vec3(0.7, 0.74, 0.66)), mix(vec3(0.05, 0.068, 0.014), vec3(0.125, 0.155, 0.03), spots.w), moss.mul(0.8)).mul(mix(1, 0.6, damp)); m.roughnessNode = wet(mix(d.a, f(0.96), moss), damp); m.metalnessNode = f(0); m.aoNode = varying(look.x).mul(d.b);
  m.normalNode = turn(n, t, b, d.xy.mul(2).sub(1).mul(moss.mul(0.5).oneMinus()), 0.9); m.maskNode = keep; m.emissiveNode = (m.colorNode as N).mul(lampHere()); m.mrtNode = stillVelocity();
  return m;
}
