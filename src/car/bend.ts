import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector4 } from 'three/webgpu';
import { T3, noise, noiseTexture, type N } from '../game/surface';
import { GX, GY, GZ, NODES, type Crush } from './crush';
const { Fn, If, abs, cross, float, floor, fract, int, ivec2, min, mix, normalGeometry, positionGeometry, saturate, sin, smoothstep, textureLoad, uniform, varyingProperty, vec2, vec3, vec4 } = T3;

/** One row for every car that can be bent: 0 is the runner's, the last one is for things that never bend. */
const WIDE = NODES + 2, ROWS = 24; export const WHOLE = ROWS - 1;
const data = new Float32Array(WIDE * ROWS * 4), map = new DataTexture(data, WIDE, ROWS, RGBAFormat, FloatType);
map.minFilter = map.magFilter = NearestFilter; map.generateMipmaps = false; map.needsUpdate = true;
const seen = new Array<number>(ROWS).fill(0), owner = new Array<Crush | null>(ROWS).fill(null);
/** Tells the graphics card how a car looks now. */
export function showCrush(row: number, c: Crush | null) {
  const version = c?.version ?? 0; if (owner[row] === c && seen[row] === version) return; if (!version && !seen[row]) { owner[row] = c; return; }
  owner[row] = c; seen[row] = version; const at = row * WIDE * 4;
  if (!c || !version) data.fill(0, at, at + WIDE * 4); else { data.set(c.grid, at); data.set([c.w, c.h, c.l, 1], at + NODES * 4); data.set(c.glass, at + (NODES + 1) * 4); }
  map.needsUpdate = true;
}

/** Of every mesh: where its zero is in the car, and which row of the map is its own. Kept in `userData.bend`. */
const NONE = new Vector4(0, 0, 0, WHOLE);
const mine = (): N => uniform(new Vector4()).onObjectUpdate(({ object }: { object: any }) => object.userData.bend ?? NONE);
const cell = (x: N, row: N): N => textureLoad(map, ivec2(x, row));

/**
 * Bends whatever is drawn with this material the way crashes have bent the car. `hub` (a point, and whether it counts) keeps wheels round.
 * Returns the bent normal in the view, how crumpled the metal is there, and how broken the four panes are.
 */
export function bend(m: any, from: N = positionGeometry, name = 'car', hub: [N, N] | null = null) {
  const own = mine(), n = varyingProperty('vec3', `v_bentN_${name}`), worn = varyingProperty('float', `v_worn_${name}`), glass = varyingProperty('vec4', `v_glass_${name}`), at = varyingProperty('vec3', `v_whole_${name}`);
  m.positionNode = Fn(() => {
    const p = vec3(from).toVar(), row = int(own.w.add(0.5)), size = cell(int(NODES), row).toVar(), way = normalGeometry.toVar(); worn.assign(0); glass.assign(vec4(0)); at.assign(vec3(0));
    If(size.w.greaterThan(0.5), () => {
      glass.assign(cell(int(NODES + 1), row));
      const whole = positionGeometry.add(own.xyz), look = hub ? mix(whole, hub[0], hub[1]) : whole, parts = vec3(GX - 1, GY - 1, GZ - 1);
      const g = saturate(look.div(size.xyz).add(vec3(0.5, 0, 0.5))).mul(parts).toVar(), i = min(floor(g), parts.sub(1)).toVar(), f = g.sub(i).toVar(), first = int(i.x.add(i.y.mul(GX)).add(i.z.mul(GX * GY)).add(0.5));
      const d = vec4(0).toVar(), dx = vec3(0).toVar(), dy = vec3(0).toVar(), dz = vec3(0).toVar();
      for (let k = 0; k < 8; k++) {
        const a = k & 1, b = (k >> 1) & 1, c = k >> 2, v = cell(first.add(a + GX * (b + GY * c)), row).toVar(), wx = a ? f.x : f.x.oneMinus(), wy = b ? f.y : f.y.oneMinus(), wz = c ? f.z : f.z.oneMinus();
        d.addAssign(v.mul(wx.mul(wy).mul(wz))); dx.addAssign(v.xyz.mul(wy.mul(wz).mul(a ? 1 : -1))); dy.addAssign(v.xyz.mul(wx.mul(wz).mul(b ? 1 : -1))); dz.addAssign(v.xyz.mul(wx.mul(wy).mul(c ? 1 : -1)));
      }
      const solid = hub ? hub[1].oneMinus() : float(1), k = parts.div(size.xyz);
      // Sheet metal does not shrink: it folds, in flat pieces with sharp edges between them, deeper the more it is pressed together.
      const push = much(d.w).mul(solid); p.addAssign(d.xyz.add(way.mul(folds(whole, 2).w.mul(push)))); at.assign(whole);
      const c0 = vec3(1, 0, 0).add(dx.mul(k.x)), c1 = vec3(0, 1, 0).add(dy.mul(k.y)), c2 = vec3(0, 0, 1).add(dz.mul(k.z)), t = cross(c1, c2).mul(way.x).add(cross(c2, c0).mul(way.y)).add(cross(c0, c1).mul(way.z));
      way.assign(mix(way, t.div(t.length().max(1e-4)), solid)); worn.assign(d.w.mul(solid));
    });
    n.assign(T3.transformNormalToView(way));
    // The blur of fast things needs to know where this point was a moment ago: bent, too, and not where the whole car had it.
    T3.positionPrevious.assign(p); return p;
  })();
  /** The skin with its folds, for the light, and how close a point is to the sharp edge of a fold. */
  const creased = () => { const f = folds(at, 4).toVar(), up = n.normalize(), g = T3.transformNormalToView(f.xyz).mul(much(worn)); return up.sub(g.sub(up.mul(g.dot(up)))).normalize(); };
  return { n: n.normalize(), worn, glass, own, creased, ridge: () => ridges(at) };
}

/** How far the folds have come up where metal is this much pressed together. */
const much = (worn: N): N => smoothstep(0.03, 0.6, worn);
/** The folds: which way each runs, how many there are in a metre, and how high they are. */
const FOLDS: [number, number, number, number, number][] = [[0.42, 0.3, 0.86, 1.35, 0.055], [-0.62, 0.42, 0.66, 2.2, 0.024], [0.75, -0.6, 0.28, 4.6, 0.006], [-0.2, 0.75, -0.63, 9, 0.0016]];
const wander = (p: N) => T3.texture(noiseTexture, vec2(p.x.add(p.y.mul(0.8)), p.z.sub(p.y.mul(0.5))).mul(0.13)).level(0).xyz.sub(0.5).mul(2.2);
/** Slope and height of the folded skin at a point of the car. */
function folds(p: N, many: number): N {
  const bends = wander(p).toVar(); let slope: N = vec3(0), high: N = float(0);
  FOLDS.slice(0, many).forEach(([x, y, z, f, a], i) => { const way = vec3(x, y, z), t = fract(p.dot(way).mul(f).add(i % 3 === 0 ? bends.x : i % 3 === 1 ? bends.y : bends.z)).sub(0.5), side = t.mul(14).clamp(-1, 1); high = high.add(abs(t).mul(4).sub(1).mul(a)); slope = slope.add(way.mul(side.mul(4 * a * f))); });
  // Some places give way and others stay flat, as panels do.
  const gives = smoothstep(-0.55, 0.45, bends.x.add(bends.y)).mul(0.8).add(0.2); return vec4(slope, high).mul(gives);
}
/** 1 on the sharp edges, where the lacquer cannot follow and splits. */
function ridges(p: N): N { const bends = wander(p).toVar(); let out: N = float(0); FOLDS.slice(0, 3).forEach(([x, y, z, f], i) => { const t = abs(fract(p.dot(vec3(x, y, z)).mul(f).add(i === 0 ? bends.x : i === 1 ? bends.y : bends.z)).sub(0.5)).div(f); out = out.max(smoothstep(0.0075, 0.002, t).mul(1 - i * 0.2)); }); return out; }
/** Cracks in glass, 0 to 1: pieces with bright edges, small where it was hit hard. */
export const cracks: N = Fn(([at, k]: [N, N]) => {
  const web = (p: N) => {
    const id = floor(p), f = fract(p), a = float(9).toVar(), b = float(9).toVar();
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const o = vec2(x, y), c = id.add(o), r = fract(sin(vec2(c.dot(vec2(127.1, 311.7)), c.dot(vec2(269.5, 183.3)))).mul(43758.5453)), v = o.add(r).sub(f), d = v.dot(v); b.assign(min(b, d.max(a))); a.assign(min(a, d)); }
    return b.sqrt().sub(a.sqrt());
  };
  const big = web(at.mul(8)), small = web(at.mul(34)), here = noise(at.mul(0.8)).x, crazed = smoothstep(0.25, 0.75, k.add(here.sub(0.5)));
  return saturate(smoothstep(0.07, 0.01, big).mul(smoothstep(0.02, 0.15, k)).mul(0.8).add(smoothstep(0.16, 0.03, small).mul(crazed)));
});
