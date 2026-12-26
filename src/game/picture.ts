import { EqualDepth, type Material, type RenderTarget, NoToneMapping, RedFormat, RenderPipeline, UnsignedByteType, Vector2, Vector3, type PerspectiveCamera, type Scene, type WebGPURenderer, AgXToneMapping, SRGBColorSpace } from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { stir } from './calm';
import { Echo } from './echo';
import { Lens } from './lens';
import { settings } from './settings';
import { SUN, sky, eyes } from './weather';
import { T3, noise, shared, type N } from './surface';
const { Fn, If, builtinAOContext, float, fract, int, length, min, mix, mrt, normalViewGeometry, packNormalToOctahedral, pass, positionWorld, renderOutput, rtt, sample, screenUV, sin, smoothstep, step, uniform, unpackOctahedralToNormal, velocity, velocityViewZ, vec2, vec3, vec4, dot, saturate, Loop, screenSize, screenCoordinate, uv } = T3;

/**
 * Makes the final picture: a first pass with depth, plain direction and motion; soft shading in corners made
 * from it at half size; the lit picture; then many pictures in a row are combined into one sharp one at full size.
 */
export class Picture {
  private renderer!: WebGPURenderer;
  private line: RenderPipeline;
  private first: N; private lit: N;
  /** 0 to 1: how much of the picture's movement is smeared. */
  readonly blur = uniform(0.45);
  readonly lens = new Lens();
  private readonly fast = uniform(0);
  /** 0 to 1: how much time stands still. Then the picture turns into a scene of a film. */
  readonly still = uniform(0);
  /** 0 to 1: how far the black bars of a wide film have come in. */
  readonly bars = uniform(0);
  /** 0 to 1: how much of the picture has blown away like ash, after a fall and before a new run. */
  readonly gone = uniform(0);
  readonly glow: N;
  private readonly echoes = new Echo(); private plain: N;
  /** Where the sun stands on the picture, and how much of its light shines into the lens. */
  private readonly sunAt = uniform(new Vector2()); private readonly sunSeen = uniform(0);
  private toward = new Vector3();

  constructor(renderer: WebGPURenderer, scene: Scene, private camera: PerspectiveCamera, without = new Set<string>()) {
    this.renderer = renderer;
    renderer.toneMapping = NoToneMapping;
    const first = (this.first = pass(scene, camera)), lit = (this.lit = pass(scene, camera));
    // The second pass starts with the depth of the first, so what is hidden is never shaded. For that both must place every corner exactly alike.
    const reuse = !without.has('reuse'), alike = { invariant: true };
    if (reuse) { lit.renderTarget.depthTexture = first.renderTarget.depthTexture; lit._textures.depth = first._textures.depth; lit.autoClearDepth = false; first.contextNode = T3.context(alike); lit.contextNode = T3.context(alike); }
    if (reuse) {
      // A new size counts as a new, empty picture, and Three.js would wipe the depth the first pass has just drawn: the whole world would be gone for one picture.
      const size = lit.setSize.bind(lit), known = (renderer as unknown as { _textures: { get(t: RenderTarget): { depthInitialized?: boolean } } })._textures;
      lit.setSize = (w: number, h: number) => { size(w, h); known.get(lit.renderTarget).depthInitialized = true; };
    }
    first.name = 'First'; lit.name = 'Lit'; if (reuse && !without.has('exact')) exact(renderer, lit.renderTarget);
    first.transparent = false;
    // The fine bumps of the surfaces are left to the lit pass: soft corners do not need them, and working them out twice cost a tenth of every picture.
    first.setMRT(mrt({ output: without.has('ao') ? vec4(0) : vec4(packNormalToOctahedral(normalViewGeometry), 1, 1), velocity: vec3(velocity, velocityViewZ) }));
    const data = first.getTextureNode(), depth = first.getTextureNode('depth'), motion = first.getTextureNode('velocity');
    // Directions are only asked for by the shading of corners; without it that picture is as small as it can be. Only now: the picture of the movement was made after its likeness and needs all its parts.
    if (without.has('ao')) { first.renderTarget.texture.format = RedFormat; first.renderTarget.texture.type = UnsignedByteType; }
    const direction = sample((uv: N) => unpackOctahedralToNormal(data.sample(uv).xy));

    const corners: N = ao(depth, direction, camera);
    corners.resolutionScale = 0.5;
    corners.samples.value = 8; corners.radius.value = 1.25; corners.scale.value = 2.5; corners.thickness.value = 1;
    corners.useTemporalFiltering = true;

    // Corners of a metre mean nothing a kilometre away, and the sea seen edge-on at the horizon would count as completely hidden: they fade out.
    if (!without.has('ao')) lit.contextNode = (reuse ? T3.context(alike) : T3.context({})).context(builtinAOContext(mix(corners.getTextureNode().sample(screenUV).r, 1, smoothstep(500, 1400, positionWorld.distance(shared.eye))).mul(mix(0.3, 1, smoothstep(-62, -9, positionWorld.y.sub(shared.eye.y)).max(smoothstep(1400, 2600, positionWorld.distance(shared.eye)))))).getFlowContextData());

    let c: N = lit.getTextureNode();
    if (!without.has('taa')) {
      const smooth: N = taau(c, depth, motion, camera);
      smooth.currentFrameWeight = 0.06; keen(smooth._historyTextureNode, smooth.beautyNode, without.has('steps'));
      // As it comes, the smoothing takes the whole world for standing still. Whatever travels with the eyes, the own hands, the cabin, the car,
      // then counts as new in every picture and is never smoothed. Every dot knows how far it came nearer, so that is what is compared.
      const old: N = smooth._reprojection, find = old.getHistoryUV.bind(old); let texel: N = null;
      old.getHistoryUV = (at: N, where: N) => { texel = where; return find(at, where); };
      old.getPreviousDepth = (at: N, range: N) => { const was = T3.perspectiveDepthToViewZ(old.previousDepthNode.sample(at).r, range.x, range.y); return T3.viewZToPerspectiveDepth(was.add(motion.load(texel).z), range.x, range.y); };
      c = smooth.getTextureNode();
    }
    this.plain = c;
    // On a small computer the smear, the sharpening and the colours are one step instead of four over the whole screen, and look the same.
    const lean = without.has('steps'); let moving: N = float(0), smeared: ((at: N) => N) | null = null;
    if (!without.has('blur')) {
      // Eyes hold on to the point they run toward, so that stays clear; everything that rushes past it is drawn out.
      const rimward = smoothstep(0.05, 0.42, length(screenUV.sub(0.5).mul(vec2(1.2, 1))));
      const sharp = c, away = T3.perspectiveDepthToViewZ(depth.sample(uv()).level(0).r, float(camera.near), float(camera.far)).negate(),
        // What is far away stays clear even while the head is thrown about: only what rushes past close by is drawn out.
        way = motion.xy.mul(vec2(0.5, -0.5)).mul(mix(1, 0.15, smoothstep(5, 26, away))).mul(this.blur).mul(mix(1, rimward.mul(0.78).add(0.22), this.fast)), much = length(way), limited = way.mul(min(1, float(0.075).div(much.max(1e-5))));
      moving = saturate(length(limited.mul(screenSize)).sub(0.5).div(2));
      // As many samples as the movement is long, each dot starting at its own offset: smooth streaks, never a row of copies.
      const smear = (uv: () => N): N => {
        const step1 = limited.toVar(), dots = length(step1.mul(screenSize)), n = dots.div(4.5).clamp(3, 30).ceil().toVar();
        const shake = fract(fract(dot(screenCoordinate.xy.add(fract(shared.time.mul(3.7)).mul(64).floor()), vec2(0.06711056, 0.00583715))).mul(52.9829189)).sub(0.5).mul(0.95);
        const sum = vec3(0).toVar(), all = float(0).toVar(), own = length(motion.sample(uv()).level(0).xy).max(1e-5).toVar();
        Loop({ start: int(0), end: int(n), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
          const at = uv().add(step1.mul(float(i).add(0.5).add(shake).div(n).sub(0.5))).toVar();
          // What moves along with the eyes, like the own hands, leaves no trail on what rushes past behind them.
          const share = saturate(length(motion.sample(at).level(0).xy).div(own).mul(1.6).sub(0.25)).add(0.03).toVar();
          sum.addAssign(sharp.sample(at).level(0).rgb.mul(share)); all.addAssign(share);
        });
        return vec4(sum.div(all), 1);
      };
      if (lean) smeared = (at) => smear(() => at).rgb; else c = rtt(Fn(() => smear(uv))());
    }
    // Sunlight that streams past houses and rails: how much open sky lies between each point and the sun.
    const rays: N = without.has('rays') ? null : rtt(Fn(() => {
      const way = this.sunAt.sub(uv()).toVar(), reach = way.mul(min(1, float(0.55).div(length(way).max(1e-4)))), sum = float(0).toVar();
      const shake = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189));
      Loop({ start: int(0), end: int(20), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const k = float(i).add(shake).div(20), at = uv().add(reach.mul(k));
        sum.addAssign(step(0.99999, depth.sample(at).level(0).r).mul(float(1).sub(k.mul(0.6))));
      });
      const near = smoothstep(1.0, 0.05, length(way.mul(vec2(1.6, 1))));
      return vec4(vec3(sum.div(14).mul(near.mul(near)).mul(this.sunSeen)), 1);
    })(), 480, 270);
    this.glow = bloom(c, 0.075, 0.55, 1.7);
    const seen: N = without.has('blur') && !lean ? rtt(c) : c, bright = this.glow;
    // At speed the rim of the lens pulls the colours a little apart.
    const rim = screenUV.sub(0.5), smear = rim.mul(dot(rim, rim)).mul(this.fast.mul(this.fast)).mul(0.011);
    const dot1 = vec2(1).div(screenSize), show = (at: N): N => {
      if (!lean) return seen.sample(at).rgb;
      const now = vec3(0).toVar(), much = moving.toVar();
      If(much.lessThan(0.99), () => { now.assign(crisp1(at)); });
      if (smeared) If(much.greaterThan(0.01), () => { now.assign(mix(now, smeared!(at), much)); });
      return now;
    }, crisp1 = (at: N): N => {
      const mid = seen.sample(at).level(0).rgb.toVar(), l = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y]) => seen.sample(at.add(dot1.mul(vec2(x, y)))).level(0).rgb.toVar()), low = l.reduce((a, b) => a.min(b), mid), top = l.reduce((a, b) => a.max(b), mid);
      return mid.add(mid.mul(4).sub(l[0]).sub(l[1]).sub(l[2]).sub(l[3]).mul(0.3)).clamp(low.mul(0.92), top.mul(1.08));
    };
    const light: N = Lens.see((at: N) => { const c = show(at), split = lean ? c : vec3(seen.sample(at.add(smear)).r, c.g, seen.sample(at.sub(smear)).b); const lit2 = without.has('bloom') ? split : split.add(bright.rgb.mul(vec3(1.22, 0.98, 0.8)).mul(this.still.mul(0.9).add(1))); return rays ? lit2.add(rays.sample(at).r.mul(sky.rays)) : lit2; }, screenUV);
    const out: N = Fn(() => {
      // A lens darkens a little toward the corners.
      const p = screenUV.sub(0.5), shade = float(1).sub(dot(p, p).mul(this.still.mul(0.75).add(1.0)));
      const lens = renderOutput(vec4(light.rgb.mul(shade), 1), AgXToneMapping, SRGBColorSpace).toVar();
      // AgX is soft; a little contrast and colour bring the picture back to life.
      const rgb = lens.rgb.toVar(), g = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      // Muted like a dark comic film: cool colours lose the most, while fire, rust and skin keep theirs.
      const warm = saturate(rgb.r.sub(rgb.b).mul(3.2));
      rgb.assign(mix(vec3(g), rgb, mix(sky.colour.mul(0.88), 0.97, warm)));
      // Like film: deep but never empty shadows, and bright parts that keep their drawing.
      const s = saturate(rgb), film = s.mul(s).mul(s.mul(-1.55).add(2.55));
      rgb.assign(mix(rgb, film, 0.88));
      // The dark half sinks a little, as in a film at evening, but whatever is in it can still be seen.
      const low = dot(rgb, vec3(0.2126, 0.7152, 0.0722)); rgb.mulAssign(mix(0.92, 1.03, smoothstep(0.0, 0.42, low)));
      // Cool shadows, warm light.
      rgb.mulAssign(mix(sky.shadows, sky.brights, smoothstep(0.08, 0.72, g)));
      // While time stands still: deep blue-green shadows against amber light (where the sun or a town gives any), a little more colour and a little more depth.
      const g2 = saturate(dot(rgb, vec3(0.2126, 0.7152, 0.0722))), film2 = mix(vec3(g2), rgb, 1.22).mul(mix(vec3(0.74, 1.0, 1.2), mix(vec3(0.99, 1.02, 1.04), vec3(1.15, 1.0, 0.8), smoothstep(0, 2.5, sky.beam.x.sub(sky.beam.z)).max(sky.town)), smoothstep(0.05, 0.62, g2))), deep = film2.mul(mix(0.86, 1.1, smoothstep(0.03, 0.4, g2)));
      rgb.assign(mix(rgb, deep, this.still.mul(0.85)));
      rgb.addAssign(vec3(0.004, 0.009, 0.015));
      return vec4(rgb, 1);
    })();
    // Sharp only where nothing moves: sharpening a blur turns it into a pattern of dots.
    const edges: N = lean || without.has('sharpen') ? null : sharpen(out, 0.8), crisp: N = edges ? mix(edges, edges.textureNode.sample(screenUV), moving) : out;
    // Film grain goes on last, so that sharpening does not make it coarse.
    if (without.has('all')) { this.line = new RenderPipeline(renderer, renderOutput(vec4(motion.x.abs().mul(12), motion.y.abs().mul(12), motion.z.abs().mul(2), 1), 0, '')); return; }
    this.line = new RenderPipeline(renderer, Fn(() => {
      const grain = fract(sin(dot(screenUV.add(fract(shared.time.mul(7.13))), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      const kept = crisp.rgb.toVar();
      // Only while it blows away.
      If(this.gone.greaterThan(0), () => {
      const at = screenUV.mul(vec2(1.78, 1)), drift = vec2(0.1, 0.16).mul(this.gone);
      const flakes = noise(at.mul(0.42).add(drift)).level(0).z.mul(0.5).add(noise(at.mul(1.7).add(drift.mul(1.6))).level(0).w.mul(0.3)).add(length(screenUV.sub(0.5)).oneMinus().mul(0.35)).sub(0.1);
      const line = this.gone.mul(1.25).sub(0.12), left = smoothstep(line, line.add(0.02), flakes), ember = smoothstep(line.add(0.09), line.add(0.01), flakes).mul(left).mul(smoothstep(0, 0.06, this.gone));
      kept.assign(mix(vec3(0.016, 0.022, 0.03), kept, left).add(vec3(1, 0.5, 0.2).mul(ember.mul(ember)).mul(0.9)));
      });
      const edge = this.bars.mul(0.118), open = smoothstep(edge.sub(0.0008), edge, min(screenUV.y, screenUV.y.oneMinus())).max(step(this.bars, 0.001));
      return vec4(kept.add(grain.mul(0.024)).mul(open), 1);
    })());
    this.line.outputColorTransform = false;
  }

  setScale(scale: number) { stir(); shared.lod.value = Math.log2(scale) - 0.25; this.first.setResolutionScale(scale); this.lit.setResolutionScale(scale); }
  /** The faster it goes, the longer the shutter stays open. `dt` is the real time since the last picture, so the look does not depend on the frame rate. */
  render(dt = 1 / 60, rush = 0, jumped = false, slow = 0, wide = false) {
    const near = (u: { value: number }, to: number, k: number) => { u.value += (to - u.value) * (1 - Math.exp(-k * dt)); if (Math.abs(to - u.value) < 0.002) u.value = to; };
    near(this.still, Math.max(0, Math.min(1, slow)), 6); near(this.bars, wide ? 1 : 0, wide ? 7 : 9);
    this.fast.value = rush;
    this.renderer.toneMappingExposure = sky.exposure.value * eyes.gain * settings.light;
    this.blur.value = jumped ? 0 : Math.min(4.5, (0.004 + 0.009 * rush * rush) / Math.max(dt, 1 / 400));
    const { camera } = this, p = this.toward.copy(SUN).multiplyScalar(1000).add(camera.position), front = p.clone().sub(camera.position).normalize().dot(camera.getWorldDirection(new Vector3()));
    p.project(camera);
    this.sunAt.value.set(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
    this.sunSeen.value = Math.max(0, Math.min(1, (front - 0.2) * 2.2));
    this.lens.draw(this.renderer);
    this.line.render();
    this.echoes.keep(this.renderer, this.plain.value);
  }
}

/**
 * The smoothing reads its last picture anew in every picture, a little shifted. Read the simple way, each time takes some of the drawing
 * away, and after ten pictures in motion a wood is a painting. This curve through sixteen dots, in five reads, keeps it.
 * What is remembered must also still be possible: a drop that flew past the eyes would otherwise stay behind for some pictures as a stain of dots.
 */
function keen(last: N, seen: N, lean = false) {
  const plain = last.sample.bind(last);
  last.sample = (at: N) => {
    const size = vec2(last.size()), p = at.mul(size), mid = p.sub(0.5).floor().add(0.5).toVar(), f = p.sub(mid).toVar();
    const w0 = f.mul(f.mul(f.mul(-0.5).add(1)).sub(0.5)), w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1), w2 = f.mul(f.mul(f.mul(-1.5).add(2)).add(0.5)), w3 = f.mul(f).mul(f.mul(0.5).sub(0.5));
    const w = w1.add(w2).toVar(), a = mid.sub(1).div(size).toVar(), b = mid.add(w2.div(w)).div(size).toVar(), e = mid.add(2).div(size).toVar();
    const taps = ([[b.x, a.y, w.x.mul(w0.y)], [a.x, b.y, w0.x.mul(w.y)], [b.x, b.y, w.x.mul(w.y)], [e.x, b.y, w3.x.mul(w.y)], [b.x, e.y, w.x.mul(w3.y)]] as N[][]).map(([x, y, k]) => ({ c: plain(vec2(x, y)).level(0).toVar(), k: k.toVar() }));
    let sum: N = vec4(0), all: N = float(0), least: N = taps[0].c, most: N = taps[0].c;
    for (const { c, k } of taps) { sum = sum.add(c.mul(k)); all = all.add(k); least = least.min(c); most = most.max(c); }
    // Never brighter or darker than what it was made from, or edges would grow a rim that feeds itself.
    // A quarter of the soft reading stays in: falling water and spray, which nothing can follow, would otherwise turn to grain.
    const was = mix(sum.div(all).clamp(least, most), plain(at).level(0), 0.25), whole = T3.ivec2(seen.size()), dot0 = T3.ivec2(uv().mul(vec2(whole)));
    let dark: N = null, light: N = null;
    for (const [x, y] of [[0, 0], [0, -1], [-1, 0], [1, 0], [0, 1], ...(lean ? [] : [[-1, -1], [1, -1], [-1, 1], [1, 1]])]) { const c = seen.load(dot0.add(T3.ivec2(x, y)).clamp(T3.ivec2(0), whole.sub(1))).toVar(); dark = dark ? dark.min(c) : c; light = light ? light.max(c) : c; }
    return was.clamp(dark.mul(0.55), light.mul(1.5).add(0.01));
  };
}

/**
 * After the first pass it is known for every dot what is seen there. So the lit pass shades exactly that, and none of the thousand
 * leaves in front whose cut-out edges only turn out to be empty after all the work.
 */
function exact(renderer: WebGPURenderer, lit: RenderTarget) {
  interface Drawn { context: { renderTarget: RenderTarget | null }; material: Material }
  const back = renderer.backend as unknown as { getRenderCacheKey(o: Drawn): string; pipelineUtils: { createRenderPipeline(o: Drawn, promises: unknown): void } }, tools = back.pipelineUtils, make = tools.createRenderPipeline, key = back.getRenderCacheKey;
  const known = ({ context, material: m }: Drawn) => context.renderTarget === lit && !m.transparent && m.depthWrite && m.depthTest;
  // Such a program is only for this pass: a mirror, which has no first pass, must never be given it.
  back.getRenderCacheKey = function (o) { return key.call(this, o) + (known(o) ? ',exact' : ''); };
  tools.createRenderPipeline = function (o, promises) {
    if (!known(o)) { make.call(this, o, promises); return; }
    const m = o.material, was = m.depthFunc; m.depthFunc = EqualDepth; m.depthWrite = false;
    try { make.call(this, o, promises); } finally { m.depthFunc = was; m.depthWrite = true; }
  };
}
