import { setHeaven } from '../car/mirror';
import { BackSide, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicNodeMaterial, PMREMGenerator, SphereGeometry, Vector3, Quaternion, DataTexture, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, RepeatWrapping, type CubeRenderTarget, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import type { Art } from './assets';
import type { Builder } from './build';
import { LAYER } from './layers';
import { inMirror } from './mirror';
import { inRear } from '../car/rear';
import { power } from './power';
import { T3, noise, shared, type N, grain } from './surface';
import { SUN, now, sky as mood } from './weather';
const { Fn, If, abs, floor, fract, sin, asin, atan, dot, exp, max, mix, mrt, normalize, positionWorld, pow, saturate, smoothstep, step, texture, vec2, vec3, vec4, float } = T3;

const rad = Math.PI / 180;
/** The sun of the photo is turned to this side; `now.turn` moves it from there. */
const PHOTO_SIDE = 47 * rad;
export { SUN } from './weather';

/** Turns a round sky picture sideways by whole columns. */
function turn(t: DataTexture, by: number) {
  const { width, height, data } = t.image as { width: number; height: number; data: Uint16Array }, step = Math.round((((by % 1) + 1) % 1) * width) * 4, row = width * 4;
  const line = new Uint16Array(row);
  for (let y = 0; y < height; y++) {
    const at = y * row;
    line.set(data.subarray(at, at + row));
    data.set(line.subarray(step), at);
    data.set(line.subarray(0, step), at + row - step);
  }
  t.needsUpdate = true;
}

/** How wide the sun looks from the ground: a shadow's edge grows by this share of the way from what throws it. A little more than the real sun, as in films. */
const WIDE = 0.021;
/** Shadows as the sun really makes them: hard where a thing touches the floor, softer the further away it is. */
const softEdges = (most: number): N => Fn(({ depthTexture, shadowCoord, shadow }: { depthTexture: N; shadowCoord: N; shadow: N }) => {
  const part = (name: string) => T3.reference(name, 'float', shadow).setGroup(T3.renderGroup), size = part('mapSize.x'), across = part('camera.right').mul(2), deep = part('camera.far').sub(part('camera.near'));
  const spin = grain.mul(6.2832).toVar(), at = shadowCoord.xy.toVar();
  const spot = (i: number, n: number): N => { const r = Math.sqrt((i + 0.5) / n), a = spin.add(i * 2.39996); return vec2(T3.cos(a), T3.sin(a)).mul(r); };
  // How far away is what stands in the light here?
  const sum = float(0).toVar(), hits = float(0).toVar(), search = float(most).mul(0.55).div(across);
  // The middle is always asked too: a thin shadow that only some dots notice would become a pattern of dots.
  // A small computer asks fewer places: the dots turn from picture to picture, and many pictures in a row make it as smooth.
  const [ask, take] = power.level === 1 ? [3, 3] : [5, 6];
  for (let i = 0; i < ask; i++) {
    const d = T3.textureLoad(depthTexture, T3.ivec2(at.add(i < ask - 1 ? spot(i, ask - 1).mul(search) : vec2(0)).clamp(0, 0.9999).mul(size))).r, gap = shadowCoord.z.sub(d), in1 = step(0.00004, gap);
    sum.addAssign(gap.mul(in1)); hits.addAssign(in1);
  }
  const edge = max(sum.div(hits.max(1)).mul(deep).mul(WIDE).min(most).div(across), float(1.35).div(size)).toVar(), light = float(0).toVar();
  for (let i = 0; i < take; i++) light.addAssign(texture(depthTexture, at.add(spot(i, take).mul(edge))).compare(shadowCoord.z));
  return light.div(take);
});

/**
 * Which of the three shadow areas are drawn in a picture. The near one every time and the others in turns; on a small computer the near one
 * every other time and the others in the pictures between, so that every picture is about the same work.
 */
export const turnOf = (count: number, area: number, level: number) => level > 1 ? area === 0 || count % (3 * area) === area - 1 : area === 0 ? count % 2 === 0 : count % 6 === (area === 1 ? 1 : 3) || (area === 1 && count % 6 === 5);

/** Sky, sun, shadows and haze. */
/**
 * The light of the sky is worked out once from its photo. The programs for it take the graphics card's compiler some seconds, in which the
 * whole page stood still. Here they are built on an empty photo while the files are still on their way; afterwards they are only used.
 */
let light: { make: PMREMGenerator; into: CubeRenderTarget } | null = null;
export async function readySky(renderer: WebGPURenderer, builder: Builder) {
  const empty = new DataTexture(new Uint16Array(1024 * 512 * 4), 1024, 512); empty.type = HalfFloatType; empty.colorSpace = LinearSRGBColorSpace; empty.mapping = EquirectangularReflectionMapping;
  empty.wrapS = RepeatWrapping; empty.minFilter = LinearMipmapLinearFilter; empty.magFilter = LinearFilter; empty.generateMipmaps = true; empty.flipY = true; empty.needsUpdate = true;
  builder.start(); const make = new PMREMGenerator(renderer), into = make.fromEquirectangular(empty); await builder.stop(); empty.dispose(); light = { make, into };
}

// The turn of the sky's light is the same for all that stands below it.
(T3 as N).materialEnvRotation.setGroup(T3.renderGroup);
export class Air {
  readonly sun = new DirectionalLight();
  private dome: Mesh;
  /** Who flies has to see far: 1 on foot, less in the air where the mist is thick. */
  private readonly veil = T3.uniform(1).setGroup(T3.renderGroup); flying = false;
  private csm: CSMShadowNode;

  private readonly bounce = new HemisphereLight(0x55708f, 0xa98a6c, 0.6);
  private readonly above = new Color(0x55708f); private readonly below = new Color(0xa98a6c);

  constructor(private scene: Scene, art: Art, renderer: WebGPURenderer) {
    // The photo is turned so that its sun stands where the sunlight comes from.
    const here = Math.atan2(-Math.cos(PHOTO_SIDE), -Math.sin(PHOTO_SIDE)) / (2 * Math.PI) + 0.5, by = art.sun.x - here;
    turn(art.env, by);
    const { make, into } = light ?? { make: new PMREMGenerator(renderer), into: null }; light = null;
    // The photo gives the light of a clear sky its shape; under clouds the light comes evenly from everywhere.
    const upward: N = T3.normalWorld.y.mul(0.3).add(0.7);
    const heaven: N = T3.pmremTexture(make.fromEquirectangular(art.env, into).texture).mul(mood.dome).add(mood.even.mul(upward)).add(vec3(0.5, 0.56, 0.7).mul(now.flash));
    (scene as unknown as { environmentNode: N }).environmentNode = heaven; setHeaven(heaven); scene.environmentIntensity = 0.42;

    const round = (d: N) => vec2(atan(d.z, d.x).div(2 * Math.PI).add(0.5), asin(d.y.clamp(-1, 1)).div(Math.PI).add(0.5));
    const toSun: N = now.sun, turned = (v: N) => vec2(v.x.add(now.turn), v.y);
    /** The colour of the far air in a direction: the sky just above the horizon, blurred. */
    const haze = (d: N): N => {
      const gold = mix(mood.hazeCool, mood.hazeWarm, smoothstep(0.4, 1.0, dot(d, toSun)));
      const flat = normalize(vec3(d.x, max(d.y, 0.03).min(0.12), d.z));
      const clear = texture(art.env, turned(round(flat))).level(4.5).rgb.mul(gold).min(vec3(0.85));
      // Lamps shine up into the haze between the houses, and lightning fills it.
      const town = vec3(0.085, 0.051, 0.027).mul(mood.town).mul(smoothstep(0.35, 1, mood.lights)).mul(exp(abs(d.y).mul(-5.5)));
      return mix(clear, mood.hazeFlat.mul(d.y.clamp(-0.2, 0.4).mul(-0.5).add(1.05)), mood.flat).add(town).add(vec3(0.3, 0.34, 0.45).mul(now.flash));
    };
    const sky = Fn(() => {
      const d = normalize(positionWorld.sub(shared.eye)).toVar(), at = turned(round(d)), close = dot(d, toSun);
      const c = texture(art.sky, vec2(at.x.add(by), saturate(at.y.sub(0.5).mul(2)))).level(0).rgb.toVar();
      // The bright veil round the sun keeps its shape but does not drown everything beside it.
      c.divAssign(max(c.r, max(c.g, c.b)).mul(0.62).add(0.74));
      // Deeper blue than the photo, the more so away from the sun and higher up.
      const deep = smoothstep(0.02, 0.5, d.y).mul(smoothstep(1.0, 0.3, close));
      c.mulAssign(mix(vec3(0.92, 0.98, 1.08), vec3(0.52, 0.72, 0.96), deep));
      // Gold round the low sun, and a little less light in the whole sky so that it never outshines the city.
      c.mulAssign(mix(vec3(0.4, 0.45, 0.52), vec3(0.62, 0.49, 0.37), smoothstep(0.45, 1.0, close)));
      // Heavy clouds: the dark parts of the sky sink further than the bright ones.
      c.mulAssign(mix(0.5, 1.12, smoothstep(0.12, 0.62, dot(c, vec3(0.33)))));
      c.mulAssign(mood.photo);
      If(mood.stars.greaterThan(0.01), () => {
        // Stars: at most one in each small cell of the sky, and not all equally bright.
        const q = d.mul(95), cell = floor(q), id = fract(sin(cell.dot(vec3(12.9898, 78.233, 37.719))).mul(43758.5453)).toVar();
        const point = smoothstep(0.17, 0.03, fract(q).sub(0.5).length()).mul(step(0.965, id));
        c.addAssign(vec3(0.75, 0.86, 1.05).mul(point).mul(id.sub(0.965).mul(26).add(0.12)).mul(mood.stars).mul(0.42).mul(smoothstep(0.03, 0.3, d.y)));
      });
      // Torn low clouds drift under the high ones: dark where they are thick, shining at their edges in front of the sun.
      const over = d.xz.div(d.y.max(0).add(0.13)), wind = shared.wind.mul(shared.time).mul(0.0011);
      const big = noise(over.mul(vec2(0.045, 0.085)).add(wind)), torn = noise(over.mul(vec2(0.17, 0.3)).add(wind.mul(2.3)).add(big.xy.mul(0.12)));
      const thick = big.x.mul(0.62).add(torn.y.mul(0.26)).add(torn.w.mul(0.12)), cover = smoothstep(0.5, 0.76, thick.add(mood.cover)).mul(smoothstep(0.015, 0.13, d.y)).mul(mood.cover.max(0).mul(0.42).add(0.86));
      const lining = smoothstep(0.44, 0.55, thick).mul(smoothstep(0.7, 0.56, thick)).mul(pow(saturate(close), 9)).mul(smoothstep(0.02, 0.1, d.y));
      // Under a closed sky the thin places between the clouds let the light through.
      const closed = saturate(mood.cover.mul(3)), body = mix(mood.cloudDark, mood.cloudLit, mix(pow(saturate(close.mul(0.5).add(0.5)), 5), smoothstep(0.66, 0.2, big.x.mul(0.45).add(torn.y.mul(0.35)).add(torn.z.mul(0.2))), closed)).mul(mix(1.25, 0.72, smoothstep(0.56, 0.86, thick).mul(closed.oneMinus()))).toVar();
      body.addAssign(vec3(0.55, 0.62, 0.85).mul(now.flash).mul(smoothstep(0.75, 0.3, big.y)));
      c.assign(mix(c, body, cover).add(mood.lining.mul(lining).mul(0.5)));
      c.assign(mix(c, haze(d), smoothstep(0.1, 0.0, d.y)));
      If(mood.woods.greaterThan(0.01), () => {
        // Behind the last trees the land goes on: three wooded ridges, each paler than the one before it, the tips of the firs along their backs.
        const air = haze(d).toVar(), turn = atan(d.z, d.x).div(2 * Math.PI).toVar(), up = d.y.toVar();
        for (const [i, [high, tall, veil]] of ([[0.2, 0.013, 0.86], [0.135, 0.017, 0.7], [0.075, 0.022, 0.5]] as const).entries()) {
          const line = noise(vec2(turn.mul(2 + i), 0.13 + i * 0.31)).level(0), tips = noise(vec2(turn.mul(23 - i * 6), 0.4 + i * 0.17)).level(0), back = line.x.mul(0.75).add(line.y.mul(0.25)).mul(high).add(tips.w.mul(0.6).add(tips.z.mul(0.4)).mul(tall)), on = smoothstep(0.0012, -0.0012, up.sub(back)).mul(mood.woods);
          const tone = air.mul(vec3(0.34, 0.42, 0.4)).mul(tips.z.mul(0.5).add(0.75));
          // Mist lies in the valley before each ridge.
          c.assign(mix(c, mix(tone, air, smoothstep(back, back.sub(0.075), up).mul(1 - veil).add(veil).min(1)), on));
        }
      });
      // The sun is a white glare; the moon has a face.
      const through = cover.oneMinus().max(0.12), blaze = smoothstep(0.99995, 0.99999, close).mul(60).add(pow(saturate(close), 900).mul(1.4)).add(pow(saturate(close), 60).mul(0.3));
      const face = noise(d.xy.sub(toSun.xy).mul(9).add(0.3)), moon = smoothstep(0.99983, 0.99986, close).mul(smoothstep(0.25, 0.75, face.x.mul(0.6).add(face.y.mul(0.4))).mul(0.55).add(0.6)).mul(13).add(pow(saturate(close), 1500).mul(1.6)).add(pow(saturate(close), 90).mul(0.55));
      c.addAssign(mood.glare.mul(mix(blaze, moon, mood.moon)).mul(mix(1, through, mood.moon)));
      return vec4(c, 1);
    });
    const m = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false });
    m.colorNode = sky();
    m.mrtNode = mrt({ velocity: Fn(() => {
      const d = vec4(positionWorld.sub(shared.eye), 0), a = shared.now.mul(d), b = shared.before.mul(d);
      return vec3(a.xy.div(a.w).sub(b.xy.div(b.w)), 0);
    })() });
    this.dome = new Mesh(new SphereGeometry(3000, 32, 16), m);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 10;
    scene.add(this.dome);
    inMirror(this.dome, this.sun); inRear(this.dome, this.sun);

    // Haze grows with distance, is thicker low down and glows toward the sun.
    const ray = positionWorld.sub(shared.eye), far = ray.length(), d = ray.div(far.max(0.01));
    // Below trees it lies on the ground and the crowns stand clear above it.
    const height = positionWorld.y.sub(shared.eye.y), low = mix(exp(max(height.add(60), 0).mul(-0.012)).mul(0.9).add(0.55), exp(max(height.add(4), 0).mul(-0.06)).mul(0.8).add(0.45), mood.woods);
    // Mist hangs in banks between the houses and drifts with the wind.
    const still = vec2(positionWorld.x, positionWorld.z.sub(shared.origin)), bank = noise(still.add(shared.wind.mul(shared.time).mul(1.5)).div(800)).x;
    const deep = smoothstep(-8, -58, positionWorld.y.sub(shared.eye.y)).mul(bank.mul(1.5).add(0.25)).mul(1.5).mul(mood.mist);
    const amount = float(1).sub(exp(far.mul(-1 / 1250).mul(mood.thick).mul(this.veil).mul(low.mul(bank.mul(0.7).add(0.65)).add(deep.mul(this.veil.mul(0.6).add(0.4)))))).mul(smoothstep(mix(6, 14, mood.woods), mix(60, 105, mood.woods), far));
    const along = saturate(dot(normalize(d.xz.add(vec2(1e-4, 0))), normalize(toSun.xz))), path = pow(along, 7).mul(exp(abs(d.y).mul(-5)));
    scene.fogNode = T3.fog(haze(d).mul(this.veil.mul(0.3).add(0.7)).add(mood.hazeGlow.mul(pow(saturate(dot(d, toSun)), 14))).add(mood.ahead.mul(path).mul(this.veil)), amount);

    // The shadows of the clouds wander over the city.
    const under = positionWorld.xz.sub(toSun.xz.mul(positionWorld.y.div(toSun.y.max(0.15)))), field = vec2(under.x, under.y.sub(shared.origin)).add(shared.wind.mul(shared.time).mul(2.2));
    const shine = noise(field.div(600)).x.mul(0.8).add(noise(field.div(200)).y.mul(0.2));
    (this.sun as unknown as { colorNode: N }).colorNode = mood.beam.mul(smoothstep(0.24, 0.46, shine).mul(0.8).add(0.2));
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(power.shadow, power.shadow);
    s.camera.near = 1; s.camera.far = 900;
    s.bias = -0.00012; s.normalBias = 0.025; s.radius = 1.6;
    this.csm = new CSMShadowNode(this.sun, { cascades: 3, maxFar: 210, mode: 'custom', lightMargin: 260, customSplitsCallback: (_n: number, _near: number, _far: number, breaks: number[]) => { breaks.push(0.06, 0.25, 1); } });
    // Every shadow area gets a copy of these settings; the two near ones have soft edges, for the far one it would not show.
    const copy = s.clone.bind(s); let areas = 0;
    s.clone = () => { const c = copy(), i = areas++; if (i < 2) (c as unknown as { filterNode: N }).filterNode = softEdges(i ? 0.9 : 0.45); return c; };
    // One shadow area melts into the next, so shadows never end at a line on the floor.
    this.csm.fade = true;
    s.shadowNode = this.csm;
    // Sunlight comes back up from bright floors and warms whatever looks down.
    this.bounce.intensity = 1;
    inMirror(this.bounce); inRear(this.bounce);
    scene.add(this.sun, this.sun.target, this.bounce);
    this.sun.position.copy(SUN);
  }

  private count = 0;
  private seen = [new Quaternion(), new Quaternion(), new Quaternion()];
  /** Near shadows are drawn for every picture, the further ones in turns, unless the view turns fast. */
  update(camera: PerspectiveCamera, moved: boolean) {
    this.dome.position.copy(camera.position);
    const clear = this.flying ? Math.min(1, 3.4 / (mood.thick.value as number)) : 1; this.veil.value += (clear - (this.veil.value as number)) * 0.03;
    this.sun.position.copy(SUN);
    const fill = mood.bounce.value as Vector3, flash = now.flash.value as number;
    this.bounce.color.copy(this.above); this.bounce.groundColor.copy(this.below);
    for (const c of [this.bounce.color, this.bounce.groundColor]) c.setRGB(c.r * (fill.x + 1.5 * flash), c.g * (fill.y + 1.7 * flash), c.b * (fill.z + 2 * flash), 'srgb-linear');
    this.scene.environmentRotation.y = now.turn.value * 2 * Math.PI;
    // Left alone, the shadow areas follow whichever camera was drawn first, and that can be the one of the mirror.
    if (!this.fitted || !this.follows(camera)) this.fit(camera);
    this.count++;
    this.csm.lights.forEach((light, i) => {
      const shadow = light.shadow!;
      shadow.autoUpdate = false;
      // Shadows must touch what throws them: the offset is as small as the dots of each area allow.
      shadow.bias = [-0.000012, -0.00003, -0.00012][i]; shadow.normalBias = [0.012, 0.035, 0.12][i];
      shadow.camera.layers.mask = LAYER.shadows[i];
      if (!moved && !turnOf(this.count, i, power.level) && this.seen[i].angleTo(camera.quaternion) < (i ? 0.06 : 0.02)) return;
      shadow.needsUpdate = true;
      this.seen[i].copy(camera.quaternion);
    });
  }
  /** For checks: whether the shadow areas belong to this camera. */
  follows(camera: PerspectiveCamera) { return (this.csm as unknown as { camera: unknown }).camera === camera; }
  private fitted = false;
  /** Makes the shadow areas big enough for the widest view, the one at full speed: the view changes with speed, their size must not. */
  private fit(camera: PerspectiveCamera) {
    const csm = this.csm as unknown as { camera: PerspectiveCamera | null; mainFrustum: unknown };
    // Until the first picture there is nothing to fit yet.
    if (!csm.mainFrustum) return;
    csm.camera = camera;
    const now = camera.fov;
    camera.fov = (2 * Math.atan(Math.tan((113 * rad) / 2) * (9 / 16))) / rad;
    this.csm.updateFrustums();
    camera.fov = now;
    camera.updateProjectionMatrix();
    this.fitted = true;
  }
  /** The shadow areas depend on the shape of the view, so they follow a change of window shape. */
  viewChanged() { this.fitted = false; }
}
