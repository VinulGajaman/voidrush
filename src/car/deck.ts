import { BufferAttribute, BufferGeometry, CanvasTexture, Group, Mesh, SRGBColorSpace, type Material } from 'three/webgpu';
import type { Art } from '../game/assets';
import { layer } from '../game/layers';
import { inRear } from './rear';
import { Surface, T3, grey, noise, photo, plane, bend, shared, stillVelocity, type N } from '../game/surface';
import { now, sky } from '../game/weather';
import { roadLight, streaks } from './light';
import { beside, follow, here } from './mirror';
import { LANE, LAST, ROOF, type Road } from './road';
const { Fn, If, cameraPosition, normalize, reflect, abs, attribute, float, floor, fract, fwidth, mix, normalWorldGeometry, positionWorld, saturate, sin, smoothstep, step, texture, uv, varying, vec2, vec3 } = T3;

/** What a part of the bridge is made of. */
const K = { concrete: 0, steel: 1, lamp: 2, tile: 3, strip: 4, front: 5, carpet: 6, ceiling: 7, sign: 8, back: 9, wood: 10, red: 11, amber: 12, inner: 13 } as const;
const LONG = 96;

class Heap {
  p: number[] = []; n: number[] = []; t: number[] = []; k: number[] = []; i: number[] = [];
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, k: number) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.t.push(u, v); this.k.push(k); return this.k.length - 1; }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  mesh(material: Material) {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(this.t), 2)); g.setAttribute('kind', new BufferAttribute(new Float32Array(this.k), 1)); g.setIndex(this.i); g.computeBoundingSphere();
    const m = new Mesh(g, material); m.castShadow = m.receiveShadow = true; layer(m, 'large'); inRear(m); return m;
  }
}

const SIGNS: [string, string, string][] = [['#0a4a2c', 'HARBOUR BRIDGE', '↑      ↑      ↗'], ['#0a4a2c', 'TUNNEL  300 m', '↑      ↑      ↑'], ['#b8480a', 'BRIDGE CLOSED', 'KEEP OUT'], ['#b8480a', 'ROAD WORKS', '←      ←      ←'], ['#0b3566', 'CITY CENTRE', '↖      ↑      ↑'], ['#0a4a2c', 'NORTH ROOFS', 'ALL LANES']];
const signs = () => {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256 * SIGNS.length; const g = c.getContext('2d')!;
  SIGNS.forEach(([back, a, b], i) => {
    const y = i * 256; g.fillStyle = back; g.fillRect(0, y, 1024, 256); g.strokeStyle = '#e8ebe8'; g.lineWidth = 7; g.strokeRect(14, y + 14, 996, 228);
    g.fillStyle = '#f2f4f1'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 92px "Bahnschrift", "Arial Narrow", Arial, sans-serif'; g.fillText(a, 512, y + 86, 940); g.font = '600 78px Arial, sans-serif'; g.fillText(b, 512, y + 184, 900);
  });
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.flipY = false; return t;
};

/** What a wet place on the road shows of everything that stands along it, less the sky it hides. */
const mirrored: N = Fn(([wet, wave, rough, at]: N[]) => {
  const out = vec3(0).toVar();
  If(wet.greaterThan(0.04), () => {
    const look = normalize(positionWorld.sub(cameraPosition)), n = vec3(wave.x, 1, wave.y.negate()).normalize(), d = reflect(look, n).toVar(); d.y.assign(d.y.abs().max(0.004)); const fresnel = float(1).sub(saturate(look.y.abs())).pow(5).mul(0.98).add(0.02);
    const hit = follow(positionWorld.add(vec3(0, 0.02, 0)), d, rough.mul(0.5), positionWorld.sub(vec3(at.x, 0, 0)), here.lean, float(1), float(0), float(0.004));
    out.assign(hit.rgb.sub(sky.air.mul(0.16)).mul(hit.a).mul(fresnel).mul(wet));
  });
  return out;
});

export interface DeckLook { road: Material; body: Material; puddle: Material }
export function deckMaterials(art: Art): DeckLook {
  const still = stillVelocity(), rain = now.soak;
  // The road: asphalt, worn wheel tracks, painted lines, steel joints, water.
  const road: any = new Surface(), at = uv(), u = at.x, s = at.y, cover = varying(attribute('kind', 'float'));
  const a = photo(art.maps.asphalt, at, 2.6), wide = noise(at.div(vec2(9, 31))), spot = noise(at.div(vec2(3.1, 5.3))), fine = noise(at.div(0.8));
  const lane = abs(fract(u.div(LANE).add(0.5)).sub(0.5).mul(LANE)), track = smoothstep(0.42, 0.1, abs(lane.sub(0.8))), oil = smoothstep(0.5, 0, lane).mul(0.35);
  let tone: N = a.color.mul(grey(a.color).mul(0.6).add(0.55)).mul(mix(0.62, 0.98, wide.y)).mul(track.mul(-0.2).add(1)).mul(oil.mul(-0.6).add(1));
  // Repairs: darker, smoother patches with a sealed edge.
  const slab = vec2(floor(u.div(LANE).add(0.5)), floor(s.div(17))), pick = fract(sin(slab.dot(vec2(12.98, 78.23))).mul(43758.5453)), patch = step(0.82, pick).mul(smoothstep(0, 0.05, lane.sub(LANE / 2).negate().sub(0.25))).mul(step(0.2, fract(s.div(17)))).mul(step(fract(s.div(17)), 0.75));
  tone = mix(tone, tone.mul(0.55), patch);
  // Old city asphalt is a dark grey, hardly brown at all.
  tone = mix(tone, vec3(0.97, 1, 1.03).mul(grey(tone)), 0.72).mul(0.74);
  // Cracks sealed with black tar: along the joints of the lanes, and now and then right across the road.
  const dice = (id: N, k: number) => fract(sin(id.mul(12.9898).add(k)).mul(43758.5453)), near = fwidth(u).add(fwidth(s)).mul(0.5).max(0.004), thread = (d: N, half: number) => smoothstep(near.add(half), float(half).sub(near.min(half)), abs(d)).mul(saturate(float(half * 2.4).div(near)));
  const piece = floor(s.div(37)), along = thread(abs(u).sub(LANE / 2).sub(0.17).add(noise(vec2(s.div(1.9), u.sign())).x.sub(0.5).mul(0.2)), 0.024).mul(step(0.42, dice(piece.add(u.sign().mul(31)), 1)));
  const row = floor(s.div(23)), sway = noise(vec2(u.div(1.3), row.mul(0.37))), across = thread(fract(s.div(23)).mul(23).sub(dice(row, 2).mul(15)).sub(4).add(sway.x.sub(0.5).mul(1.1)).add(sway.w.sub(0.5).mul(0.2)), 0.026).mul(step(0.38, dice(row, 3)));
  const tar = saturate(along.add(across)).mul(step(cover, 1.5));
  // Black lines where somebody braked too late.
  const spin = floor(s.div(67)), sk = fract(s.div(67)).mul(67).sub(6), run = dice(spin, 4).mul(20).add(12), mid = dice(spin, 5).sub(0.5).mul(7).add(sk.mul(sk).mul(dice(spin, 6).sub(0.5)).mul(0.006));
  const skid = thread(abs(u.sub(mid)).sub(0.76), 0.1).mul(smoothstep(0, 5, sk)).mul(smoothstep(run, run.sub(1.5), sk)).mul(step(0.45, dice(spin, 7))).mul(fine.w.mul(0.5).add(0.5)).mul(0.72);
  tone = mix(mix(tone, tone.mul(0.22), skid), vec3(0.011), tar.mul(0.92));
  const w = fwidth(u).max(0.004), line = (x: N, half: number) => smoothstep(float(half).add(w), float(half).sub(w), abs(x)), dash = smoothstep(0, 0.1, fract(s.div(9)).mul(9)).mul(smoothstep(3.1, 3, fract(s.div(9)).mul(9)));
  const paint = line(abs(u).sub(5.5), 0.075).add(line(abs(u).sub(LANE / 2), 0.07).mul(dash)).min(1).mul(smoothstep(0.12, 0.4, fine.w.mul(0.5).add(spot.w.mul(0.6)))).mul(step(cover, 1.5));
  tone = mix(tone, vec3(0.58, 0.58, 0.55).mul(fine.z.mul(0.25).add(0.8)), paint);
  const joint = smoothstep(0.17, 0.14, abs(fract(s.div(48)).sub(0.5).mul(48))); tone = mix(tone, vec3(0.045), joint);
  const dry = saturate(cover), soak = rain.mul(dry.oneMinus()), pool = smoothstep(0.56, 0.82, wide.z.mul(0.62).add(spot.x.mul(0.38)).add(oil.mul(0.12)).add(track.mul(0.12))).mul(soak), film = soak.mul(0.75).max(pool);
  road.colorNode = tone.mul(mix(1, 0.42, film)); road.metalnessNode = joint.mul(0.7).mul(film.oneMinus());
  const rough = mix(a.rough.mul(0.3).add(0.62).sub(track.mul(0.1)).sub(paint.mul(0.15)).sub(tar.mul(0.34)).sub(skid.mul(0.1)), mix(0.2, 0.05, pool), film); road.roughnessNode = rough; road.aoNode = a.ao;
  const f = plane(positionWorld, normalWorldGeometry), rings = noise(at.div(0.45).add(shared.time.mul(vec2(0.9, 1.3)))).zw.sub(0.5).mul(0.05).mul(pool).add(noise(at.div(1.7).add(shared.time.mul(0.12))).xy.sub(0.5).mul(0.03).mul(film));
  const slope = a.normal.mul(vec2(1, 1)).mul(mix(0.8, 0.12, film)).mul(pool.oneMinus()).add(rings); road.normalNode = bend(slope, f, normalWorldGeometry);
  const inside = varying(attribute('kind', 'float')).clamp(0, 1), flatN = normalWorldGeometry.add(vec3(slope.x, 0, slope.y.negate()).mul(0.6)).normalize();
  road.emissiveNode = road.colorNode.mul(roadLight(positionWorld, flatN).mul(beside(positionWorld)).add(sky.air.mul(0.02))).add(streaks(positionWorld, flatN, film.max(0.12).mul(rough.oneMinus())).mul(mix(0.11, 0.3, film)));
  const shade = beside(positionWorld); road.aoNode = a.ao.mul(inside.mul(-0.82).add(1)).mul(shade); road.mrtNode = still;
  // On the wet road the ray that the eye follows goes on: to the barriers, the houses and the other cars, broken by the water.
  road.emissiveNode = road.emissiveNode.add(mirrored(film.mul(mix(0.55, 1, pool)), rings, rough, at));

  // Everything else of the bridge, by what it is made of.
  const body: any = new Surface(), kind = varying(attribute('kind', 'float')), is = (k: number) => step(abs(kind.sub(k)), 0.5), p = photo(art.maps.plaster, f.uv, 3.2), steel = photo(art.maps.metal, f.uv, 2.2), n1 = noise(f.uv.div(vec2(1.3, 9))), n2 = noise(f.uv.div(6));
  const concrete = grey(p.color).mul(vec3(0.62, 0.6, 0.57)).mul(mix(0.55, 1.05, n2.y)).mul(smoothstep(0.35, 0.85, n1.z).mul(-0.42).add(1));
  // Moulds leave a seam every three metres.
  const seams = smoothstep(0.02, 0.008, abs(fract(f.uv.x.div(3)).sub(0.5).mul(3))).mul(0.35), t = uv();
  const tiles = t.mul(vec2(1 / 0.6, 1 / 0.3)), grout = smoothstep(0.47, 0.49, abs(fract(tiles.x).sub(0.5))).max(smoothstep(0.45, 0.48, abs(fract(tiles.y).sub(0.5))));
  const tile = mix(vec3(0.62, 0.64, 0.62), vec3(0.2), grout.mul(0.7)).mul(mix(0.35, 1, smoothstep(0, 1.6, t.y).mul(0.6).add(n2.x.mul(0.4)))).mul(step(3.3, t.y).mul(-0.75).add(1));
  // A curtain wall: panes with their own slight tilt, frames, and rooms with light behind some of them.
  const wall = t.div(vec2(1.5, 3.8)), cell = floor(wall), fr = fract(wall), h = fract(sin(cell.dot(vec2(41.3, 289.1))).mul(43758.5453)), frame = smoothstep(0.045, 0.03, fr.x.min(fr.x.oneMinus()).mul(1.5)).max(step(fr.y, 0.16)), litRoom = step(0.66, h).mul(frame.oneMinus());
  const cloth = noise(t.div(0.3)).w;
  // Tyres and bumpers have left long black scrapes on it, and rain has carried dirt down.
  const rub = noise(f.uv.div(vec2(8.5, 0.34))), scrape = smoothstep(0.6, 0.68, rub.w.mul(0.62).add(rub.y.mul(0.38))).mul(smoothstep(0.42, 0.62, n2.x)).mul(smoothstep(0.5, 0.2, abs(normalWorldGeometry.y)));
  let c: N = concrete.mul(seams.oneMinus()).mul(scrape.mul(-0.66).add(1));
  const put = (k: number, v: N) => { c = mix(c, v, is(k)); };
  put(K.steel, vec3(0.2, 0.21, 0.225).mul(grey(steel.color).mul(1.3).add(0.4)).mul(n1.x.mul(0.4).add(0.7))); put(K.lamp, vec3(0.8)); put(K.tile, tile); put(K.strip, vec3(0.8));
  put(K.front, mix(vec3(0.02, 0.026, 0.032), vec3(0.075, 0.08, 0.086), frame)); put(K.carpet, mix(vec3(0.05, 0.055, 0.065), vec3(0.075, 0.08, 0.09), step(0.5, fract(floor(t.x.mul(2)).add(floor(t.y.mul(2))).mul(0.5)))).mul(cloth.mul(0.5).add(0.7)));
  put(K.ceiling, vec3(0.5).mul(smoothstep(0.46, 0.485, abs(fract(t.x.div(1.2)).sub(0.5)).max(abs(fract(t.y.div(1.2)).sub(0.5)))).mul(-0.6).add(1))); const pic = texture(signTexture ??= signs(), t).rgb; put(K.sign, pic); put(K.back, vec3(0.13, 0.135, 0.14));
  put(K.wood, vec3(0.24, 0.14, 0.075).mul(noise(t.div(vec2(3, 0.25))).z.mul(0.5).add(0.6))); put(K.red, mix(vec3(0.62, 0.05, 0.03), vec3(0.7), step(0.5, fract(t.x.add(t.y).mul(1.6))))); put(K.amber, vec3(0.6, 0.3, 0.02)); put(K.inner, vec3(0.42, 0.42, 0.41).mul(n2.y.mul(0.15).add(0.88)));
  const shelter = is(K.tile).add(is(K.carpet)).add(is(K.ceiling)).add(is(K.inner)).add(is(K.wood)).add(is(K.strip)), wetTop = rain.mul(shelter.oneMinus()).mul(smoothstep(-0.2, 0.6, normalWorldGeometry.y).mul(0.6).add(0.4));
  body.colorNode = c.mul(mix(1, 0.55, wetTop.mul(is(K.concrete).add(is(K.steel)))));
  const glassy = is(K.front).mul(frame.oneMinus()); body.metalnessNode = is(K.steel).mul(0.7).add(glassy.mul(0.85));
  body.colorNode = mix(body.colorNode, vec3(0.32, 0.36, 0.4), glassy);
  body.roughnessNode = mix(mix(mix(0.86, 0.42, is(K.steel).add(is(K.sign)).add(is(K.wood))), mix(0.16, 0.6, grout), is(K.tile)), 0.05, glassy).sub(wetTop.mul(0.35).mul(glassy.oneMinus())).max(0.05);
  const tilt = vec2(h.sub(0.5), fract(h.mul(7.3)).sub(0.5)).mul(0.012).mul(glassy); body.normalNode = bend(p.normal.mul(is(K.concrete).mul(0.7)).add(steel.normal.mul(is(K.steel).mul(0.3))).add(tilt), f, normalWorldGeometry);
  body.aoNode = shelter.mul(-0.78).add(1);
  const warm = vec3(1, 0.74, 0.46), shine = is(K.lamp).mul(sky.lights).mul(warm.mul(13)).add(is(K.strip).mul(vec3(1, 0.86, 0.62)).mul(6.5)).add(is(K.amber).mul(vec3(1, 0.42, 0.03)).mul(step(0.5, fract(shared.time.mul(1.4))).mul(9).add(0.2)));
  // Rooms and tunnels have their own light, brightest right under the lamps.
  const beat = sin(t.x.mul(6.2832 / 8)).mul(0.5).add(0.5), indoor = is(K.tile).mul(beat.mul(0.5).add(0.32)).mul(vec3(1, 0.84, 0.6)).add(is(K.carpet).add(is(K.inner)).add(is(K.wood)).mul(vec3(0.4, 0.42, 0.44))).add(is(K.ceiling).mul(0.42).add(is(K.ceiling).mul(step(0.86, fract(sin(floor(t.div(1.2)).dot(vec2(3.1, 17.7))).mul(437.5)))).mul(4.5)));
  const lamps = litRoom.mul(is(K.front)).mul(sky.lights).mul(vec3(1, 0.76, 0.48)).mul(h.sub(0.6).mul(1.6)).mul(fr.y.mul(0.8).add(0.2)), board = is(K.sign).mul(pic).mul(sky.lights.mul(0.7).add(0.06));
  body.emissiveNode = body.colorNode.mul(roadLight(positionWorld, normalWorldGeometry).add(indoor).add(sky.air.mul(0.02))).add(shine).add(lamps).add(board); body.mrtNode = still;

  // Puddles that stay when the sun shines.
  const puddle: any = new Surface({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), from = uv().sub(0.5).mul(2), rag = noise(positionWorld.xz.sub(vec2(0, shared.origin)).div(4.2)), edge = float(1).sub(from.length()).add(rag.z.sub(0.5).mul(0.9)).add(rag.w.sub(0.5).mul(0.25)), much = smoothstep(0.12, 0.3, edge);
  const pn = noise(positionWorld.xz.div(1.4).add(shared.time.mul(0.05))).xy.sub(0.5).mul(0.012); puddle.normalNode = bend(pn, f, normalWorldGeometry);
  puddle.colorNode = vec3(0.022, 0.022, 0.021); puddle.roughnessNode = mix(0.4, 0.03, much); puddle.metalnessNode = float(0); puddle.opacityNode = smoothstep(0, 0.2, edge).mul(0.86); puddle.emissiveNode = streaks(positionWorld, vec3(pn.x, 1, pn.y).normalize(), much).mul(0.35).add(mirrored(much, pn, float(0.03), vec2(0, 0))); puddle.mrtNode = still;
  return { road, body, puddle };
}
let signTexture: CanvasTexture | undefined;
/** A crumb of every material of the road, drawn while the game loads, so that the first bridge does not make the picture stop. */
export function deckCrumbs(look: DeckLook) {
  const group = new Group();
  for (const [m, name] of [[look.road, 'road'], [look.body, 'bridge'], [look.puddle, 'puddles']] as const) { const h = new Heap(), id = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, z]) => h.vertex(x * 0.01, 0, -z * 0.01, 0, 1, 0, x, z, 0)); h.quad(id[0], id[1], id[2], id[3]); const mesh = h.mesh(m); mesh.name = name; mesh.frustumCulled = false; if (name === 'puddles') { mesh.castShadow = false; mesh.renderOrder = 1; } group.add(mesh); }
  return group;
}

export interface Post { s: number; x: number; y: number }

/** The road and everything built along it, made in pieces as the car comes near. */
export class Deck {
  readonly group = new Group();
  /** The lamps above the road, in the order of the way, and the puddles. */
  readonly lamps: Post[] = []; readonly puddles: { s: number; x: number; w: number; l: number }[] = [];
  /** The glass fronts of the towers, one drawing for each, gone when the car has been through. */
  readonly fronts: { s: number; y: number }[] = [];
  private made = 0; private readonly parts: number;

  constructor(readonly road: Road, private look: DeckLook, private under: number) {
    this.parts = Math.ceil((road.length - ROOF - LAST) / LONG);
    const hash = (n: number) => { const x = Math.sin(n * 91.7 + road.length) * 43758.5; return x - Math.floor(x); };
    for (let s = ROOF + 9, k = 0; s < road.length - LAST - 6; k++) {
      const inside = road.tunnels.some((t) => s > t.a - 4 && s < t.b + 4), tower = road.towers.some((t) => s > t.a - 3 && s < t.b + 3);
      if (inside) { this.lamps.push({ s, x: road.x(s), y: road.y(s) + 5.2 }); s += 16; continue; }
      if (!tower && !road.gaps.some((g) => s > g.a - 3 && s < g.b + 3)) { const side = k % 2 ? 1 : -1; this.lamps.push({ s, x: road.x(s) + side * 3.9, y: road.height(road.x(s) + side * 3.9, s) + 7.3 }); }
      s += 26;
    }
    for (let s = ROOF + 40, k = 0; s < road.end - 60; s += 48 + 60 * hash(k++)) if (!road.covered(s) && !road.gaps.some((g) => s > g.a - 9 && s < g.b + 9)) this.puddles.push({ s, x: Math.round(hash(k + 0.3) * 2 - 1) * LANE + hash(k + 0.7) - 0.5, w: 1.7 + 1.3 * hash(k + 0.1), l: 4 + 5 * hash(k + 0.9) });
    this.fronts = road.towers.flatMap((t) => [{ s: t.a, y: road.y(t.a) }, { s: t.b, y: road.y(t.b) }]);
  }
  /** Builds one more piece if the car will need it soon. Returns false when nothing is left to do. */
  grow(s: number, far = 520) {
    if (this.made >= this.parts || ROOF + this.made * LONG > s + far) return false;
    const a = ROOF + this.made * LONG, b = Math.min(this.road.length - LAST, a + LONG); this.made++; this.piece(a, b); return true;
  }
  dispose() { for (const m of this.group.children) (m as Mesh).geometry.dispose(); this.group.clear(); }

  private piece(a: number, b: number) {
    const { road } = this, top = new Heap(), body = new Heap(), pools = new Heap();
    const cuts = [a, b]; for (const g of road.gaps) for (const c of [g.a, g.b]) if (c > a && c < b) cuts.push(c);
    for (const t of [...road.tunnels, ...road.towers]) for (const c of [t.a, t.b]) if (c > a && c < b) cuts.push(c);
    cuts.sort((p, q) => p - q);
    for (let i = 0; i < cuts.length - 1; i++) {
      const p = cuts[i], q = cuts[i + 1], mid = (p + q) / 2; if (q - p < 0.01 || road.open(mid)) continue;
      const tower = road.towers.find((t) => mid > t.a && mid < t.b), tunnel = road.tunnels.find((t) => mid > t.a && mid < t.b);
      const across = [-6.02, -3, 0, 3, 6.02];
      this.along(top, p, q, tower ? [] : across.map((x) => [x, 0]), tunnel ? 1 : 0, true);
      if (tower) { this.tower(body, p, q, tower); continue; }
      if (tunnel) this.tunnel(body, p, q, tunnel); else this.sides(body, p, q);
      // The box that carries the road, closed where it ends in the air.
      const belly: [number, number][] = [[6.44, -0.55], [4.6, -0.95], [3.1, -2.1], [-3.1, -2.1], [-4.6, -0.95], [-6.44, -0.55]];
      this.along(body, p, q, belly, K.concrete);
      for (const [c, way] of [[p, 1], [q, -1]] as const) if (road.gaps.some((g) => Math.abs(g.a - c) < 0.01 || Math.abs(g.b - c) < 0.01)) this.cap(body, c, way);
    }
    this.things(body, a, b);
    for (const d of this.puddles) if (d.s >= a && d.s < b) { const x = road.x(d.s) + d.x, n = [0, 1, 2, 3].map((k) => { const u = k === 1 || k === 2 ? 1 : 0, v = k > 1 ? 1 : 0, s = d.s + (v - 0.5) * d.l, px = x + (u - 0.5) * d.w; return pools.vertex(px, road.height(px, s) + 0.006, -s, 0, 1, 0, u, v, 0); }); pools.quad(n[0], n[1], n[2], n[3]); }
    for (const [h, m, name] of [[top, this.look.road, 'road'], [body, this.look.body, 'bridge'], [pools, this.look.puddle, 'puddles']] as const) if (h.i.length) { const mesh = h.mesh(m); mesh.name = name; if (name === 'puddles') { mesh.castShadow = false; mesh.renderOrder = 1; } this.group.add(mesh); }
  }

  /** Pulls a line of points along the road. Points go so that the outside lies to the left of the way from one to the next. */
  private along(h: Heap, a: number, b: number, line: readonly (readonly [number, number])[], k: number, flat = false) {
    const { road } = this, n = Math.max(1, Math.ceil((b - a) / 3)); if (line.length < 2) return;
    let far = 0;
    for (let j = 0; j < line.length - 1; j++) {
      const [x0, y0] = line[j], [x1, y1] = line[j + 1], l = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / l, ny = (x1 - x0) / l; let was = -1;
      for (let i = 0; i <= n; i++) {
        const s = a + ((b - a) * i) / n, c = road.x(s), up = -road.dy(s), v0 = h.k.length;
        for (const [x, y, d] of [[x0, y0, far], [x1, y1, far + l]]) h.vertex(c + x, road.height(c + x, s) + y, -s, nx - ny * road.bank(s), ny, -ny * up + nx * road.dx(s), flat ? x : s, flat ? s : k === K.tile ? y : d, k);
        if (was >= 0) h.quad(was, was + 1, v0 + 1, v0);
        was = v0;
      }
      far += l;
    }
  }
  /** A block in the directions of the road at `s`. */
  private box(h: Heap, s0: number, s1: number, x0: number, x1: number, y0: number, y1: number, k: number, sign = -1) {
    const { road } = this, m = (s0 + s1) / 2, cx = road.x(m), at = (i: number, j: number, l: number) => { const s = l ? s1 : s0, x = cx + (s - m) * road.dx(m) + (i ? x1 : x0); return [x, road.height(cx + (i ? x1 : x0), m) + (s - m) * road.dy(m) + (j ? y1 : y0), -s] as const; };
    const face = (n: [number, number, number], c: [number, number, number][], w: number, t: number) => {
      const id = c.map((q, i) => { const p = at(...q), u = i === 1 || i === 2 ? 1 : 0, v = i > 1 ? 1 : 0; return h.vertex(p[0], p[1], p[2], ...n, sign >= 0 ? u : u * w, sign >= 0 ? (sign + 1 - v) / SIGNS.length : v * t, sign >= 0 && n[2] !== 1 ? K.back : k); }); h.quad(id[0], id[1], id[2], id[3]);
    };
    const w = x1 - x0, t = y1 - y0, l = s1 - s0;
    face([0, 0, 1], [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], w, t); face([0, 0, -1], [[1, 0, 1], [0, 0, 1], [0, 1, 1], [1, 1, 1]], w, t);
    face([1, 0, 0], [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]], l, t); face([-1, 0, 0], [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]], l, t);
    face([0, 1, 0], [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], w, l); face([0, -1, 0], [[0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0]], w, l);
  }
  /** The end of an unfinished bridge, with steel bars that stick out of the concrete. */
  private cap(h: Heap, s: number, way: 1 | -1) {
    const line: [number, number][] = [[-6.44, 0], [6.44, 0], [6.44, -0.55], [4.6, -0.95], [3.1, -2.1], [-3.1, -2.1], [-4.6, -0.95], [-6.44, -0.55]], { road } = this, c = road.x(s), id = line.map(([x, y]) => h.vertex(c + x, road.height(c + x, s) + y, -s, 0, 0, way, x, y, K.concrete));
    for (let i = 1; i < id.length - 1; i++) h.i.push(...(way > 0 ? [id[0], id[i + 1], id[i]] : [id[0], id[i], id[i + 1]]));
    for (let x = -6; x <= 6; x += 0.6) for (const y of [-0.16, -0.42]) { const l = 0.5 + 0.5 * Math.abs(Math.sin(x * 7.1 + y * 31)), s0 = way > 0 ? s - l : s; this.box(h, s0, s0 + l, x - 0.012, x + 0.012, y - 0.012, y + 0.012, K.steel); }
  }
  /** Concrete barriers with a steel rail on them. */
  private sides(h: Heap, a: number, b: number) {
    const right: [number, number][] = [[5.94, 0], [6.0, 0.08], [6.14, 0.33], [6.21, 0.86], [6.44, 0.86], [6.44, -0.55]], left = right.map(([x, y]) => [-x, y] as [number, number]).reverse();
    this.along(h, a, b, right, K.concrete); this.along(h, a, b, left, K.concrete);
    for (const side of [-1, 1]) {
      const m = side * 6.33, tube: [number, number][] = [[m - 0.045, 1.12], [m + 0.045, 1.12], [m + 0.045, 1.2], [m - 0.045, 1.2]].reverse() as [number, number][]; tube.push(tube[0]); this.along(h, a, b, tube, K.steel);
      for (let s = Math.ceil(a / 3) * 3; s < b - 0.1; s += 3) this.box(h, s - 0.03, s + 0.03, m - 0.03, m + 0.03, 0.84, 1.13, K.steel);
    }
  }
  private tunnel(h: Heap, a: number, b: number, t: { a: number; b: number }) {
    const wall: [number, number][] = [[-6.5, 0.0], [-6.5, 3.4], [-6.1, 4.7], [-4.6, 5.65], [-2, 6], [2, 6], [4.6, 5.65], [6.1, 4.7], [6.5, 3.4], [6.5, 0]];
    this.along(h, a, b, wall.slice().reverse(), K.tile);
    for (const side of [-1, 1]) { const kerb: [number, number][] = side > 0 ? [[5.94, 0], [5.94, 0.22], [6.5, 0.22]] : [[-6.5, 0.22], [-5.94, 0.22], [-5.94, 0]]; this.along(h, a, b, kerb, K.concrete); }
    this.along(h, a, b, [[-7.6, -0.55], [-7.6, 6.9], [7.6, 6.9], [7.6, -0.55]], K.concrete);
    for (let s = Math.ceil(a / 8) * 8; s < b; s += 8) { for (const x of [-2.5, 2.5]) { this.box(h, s, s + 3.2, x - 0.17, x + 0.17, 5.66, 5.74, K.strip); this.box(h, s - 0.1, s + 3.3, x - 0.22, x + 0.22, 5.74, 5.92, K.back); } if (s % 48 === 0) this.box(h, s, s + 1.2, -6.5, -6.42, 2.3, 2.75, K.strip); }
    for (const [s, way] of [[t.a, 1], [t.b, -1]] as const) if (s >= a - 0.01 && s <= b + 0.01) { const s0 = way > 0 ? s - 0.9 : s, s1 = s0 + 0.9; this.box(h, s0, s1, -8.4, -6.45, -0.6, 7.7, K.concrete); this.box(h, s0, s1, 6.45, 8.4, -0.6, 7.7, K.concrete); this.box(h, s0, s1, -6.45, 6.45, 6, 7.7, K.concrete); if (way > 0) this.box(h, s0 - 0.12, s0, -3.4, 3.4, 6.25, 7.45, K.amber); }
  }
  /** One floor of an office tower without its furniture in the way, and the rest of the house above and below. */
  private tower(h: Heap, a: number, b: number, t: { a: number; b: number }) {
    const W = 13.5, top = 4.7, first = Math.abs(a - t.a) < 0.01, last = Math.abs(b - t.b) < 0.01;
    this.box(h, a, b, -W, W, -0.5, 0, K.carpet); this.box(h, a, b, -W, W, top, top + 0.6, K.ceiling);
    this.box(h, a, b, -W, W, -this.under - 6, -0.5, K.front); this.box(h, a, b, -W, W, top + 0.6, 34, K.front);
    for (const side of [-1, 1]) { const at = (p: number, q: number): [number, number] => (side > 0 ? [p, q] : [-q, -p]); this.box(h, a, b, ...at(W - 0.2, W), 0, top, K.front); this.box(h, a, b, ...at(W - 0.5, W - 0.21), 0, top, K.inner); }
    for (let s = Math.ceil((a + 3) / 8) * 8; s < b - 2; s += 8) for (const x of [-7.4, 7.4]) {
      this.box(h, s - 0.35, s + 0.35, x - 0.35, x + 0.35, 0, top, K.inner);
      const o = Math.sign(x) * 9.6; this.box(h, s + 1, s + 3.2, o - 0.75, o + 0.75, 0.7, 0.75, K.wood); this.box(h, s + 1.1, s + 1.2, o - 0.7, o + 0.7, 0, 0.7, K.steel); this.box(h, s + 3, s + 3.1, o - 0.7, o + 0.7, 0, 0.7, K.steel); this.box(h, s + 1.8, s + 1.86, o - 0.3, o + 0.3, 0.85, 1.25, K.back);
      this.box(h, s + 5, s + 5.5, Math.sign(x) * 12.6 - 0.35, Math.sign(x) * 12.6 + 0.35, 0, 2.1, K.wood);
    }
    // The frame round each big window.
    for (const [s, there] of [[t.a, first], [t.b, last]] as const) if (there) for (const side of [-1, 1]) { const at = (p: number, q: number): [number, number] => (side > 0 ? [p, q] : [-q, -p]); this.box(h, s - 0.12, s + 0.12, ...at(6.2, 6.4), 0, top, K.steel); this.box(h, s - 0.1, s + 0.1, ...at(6.4, W), 0, top, K.front); }
  }

  private things(h: Heap, a: number, b: number) {
    const { road } = this, free = (s: number, r: number) => !road.gaps.some((g) => s > g.a - r && s < g.b + r) && !road.towers.some((t) => s > t.a - r && s < t.b + r);
    for (let s = Math.ceil(a / 40) * 40; s < b; s += 40) if (free(s, 5)) { this.box(h, s - 1.1, s + 1.1, -5.2, 5.2, -3.3, -2.05, K.concrete); this.box(h, s - 0.95, s + 0.95, -2.1, 2.1, -this.under - 8, -3.3, K.concrete); }
    for (const l of this.lamps) if (l.s >= a && l.s < b && !road.covered(l.s) && !road.tunnels.some((t) => l.s > t.a - 4 && l.s < t.b + 4)) {
      const side = Math.sign(l.x - road.x(l.s)) || 1, x = side * 6.33, at = (p: number, q: number): [number, number] => (side > 0 ? [p, q] : [-q, -p]);
      this.box(h, l.s - 0.08, l.s + 0.08, x - 0.08, x + 0.08, 0.84, 7.5, K.steel); this.box(h, l.s - 0.05, l.s + 0.05, ...at(3.9, 6.33), 7.42, 7.5, K.steel); this.box(h, l.s - 0.17, l.s + 0.17, ...at(3.4, 4.35), 7.36, 7.46, K.back); this.box(h, l.s - 0.13, l.s + 0.13, ...at(3.45, 4.2), 7.33, 7.361, K.lamp);
    }
    const gantry = (s: number, sign: number) => { if (s < a || s >= b) return; for (const x of [-6.75, 6.75]) { this.box(h, s - 0.16, s + 0.16, x - 0.16, x + 0.16, -0.5, 6.9, K.steel); } this.box(h, s - 0.12, s + 0.12, -6.75, 6.75, 6.5, 6.75, K.steel); this.box(h, s - 0.12, s + 0.12, -6.75, 6.75, 5.6, 5.72, K.steel); this.box(h, s - 0.3, s - 0.2, -4.6, 4.6, 5.1, 7.4, K.sign, sign); };
    for (const c of road.scenes) gantry(c.name === 'go' ? c.a + 74 : c.a + 12, { go: 4, bends: 0, jump: 2, tunnel: 1, tower: 5, works: 3, hunt: 0, end: 5 }[c.name]);
    // Boards that warn of the end of the road, already pushed aside.
    for (const g of road.gaps) if (!road.towers.some((t) => Math.abs(t.b - g.a) < 1)) for (const side of [-1, 1]) for (const k of [0, 1]) { const s = g.a - 3 - k * 7; if (s < a || s >= b) continue; const x = side * 5.2; this.box(h, s, s + 0.05, x - 0.65, x + 0.65, 0.75, 1.05, K.red); this.box(h, s, s + 0.05, x - 0.65, x + 0.65, 0.3, 0.55, K.red); for (const d of [-0.5, 0.5]) this.box(h, s, s + 0.06, x + d - 0.03, x + d + 0.03, 0, 1.1, K.steel); this.box(h, s - 0.02, s + 0.08, x - 0.09, x + 0.09, 1.1, 1.3, K.amber); }
  }
}
