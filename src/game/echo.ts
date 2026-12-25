import { HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RenderTarget, type Texture, type WebGPURenderer } from 'three/webgpu';
import { T3, shared, type N } from './surface';
const { min, positionWorld, smoothstep, step, texture, uniform, vec4 } = T3;

/** A small copy of the last picture. Water in the forest shows it upside down, which costs one look per dot and no second drawing of the wood. */
const small = new RenderTarget(640, 360, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
small.texture.name = 'Echo';
const there = uniform(0);
/** So far away stands what is mirrored: trunks and crowns beside the trail. */
const FAR = 24;

/** What lies in the direction `way` from here, as the last picture showed it, and how sure that is: nothing is known beyond its borders. */
export function echoed(way: N): N {
  const q = shared.before.mul(vec4(positionWorld.add(way.mul(FAR)), 1)), at = q.xy.div(q.w.max(1e-3)).mul(T3.vec2(0.5, -0.5)).add(0.5).toVar(), inside = min(min(at.x, at.x.oneMinus()), min(at.y, at.y.oneMinus()));
  // A little sun in the water glitters; a whole sun would shine as bright as the real one.
  return vec4(texture(small.texture, at.clamp(0.002, 0.998)).level(0).rgb.min(6), smoothstep(0, 0.09, inside).mul(step(0.1, q.w)).mul(there));
}

/** Keeps the picture that has just been drawn, as long as there is a forest. */
export class Echo {
  static wanted = false;
  private from: N = null; private quad: QuadMesh | null = null;
  keep(renderer: WebGPURenderer, picture: Texture) {
    there.value = Echo.wanted ? 1 : 0; if (!Echo.wanted) return;
    if (!this.quad) { this.from = texture(picture); const m = new NodeMaterial(); m.fragmentNode = vec4(this.from.sample(T3.uv()).level(0).rgb.max(0), 1); m.name = 'Echo'; this.quad = new QuadMesh(m); }
    this.from.value = picture; const old = renderer.getRenderTarget(); renderer.setRenderTarget(small); this.quad.render(renderer); renderer.setRenderTarget(old);
  }
}
