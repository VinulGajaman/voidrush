import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Object3D, PerspectiveCamera, Quaternion, RenderTarget, Vector3, type Scene, type WebGPURenderer } from 'three/webgpu';
import { LAYER } from '../game/layers';
import { power } from '../game/power';
import { T3, shared, type N } from '../game/surface';
import { sky } from '../game/weather';
const { mix, smoothstep, step, texture, uniform, vec2, vec3, vec4 } = T3;

/** Metres to what the mirrors show most of the time: there the three of them, which share one picture, agree. */
const FAR = 22;
/** How wide the picture is, in degrees, and how many times wider than high. All three mirrors look into it. */
export const WIDE = 66, SHAPE = 2.5;
/** Dots across for each level. */
const DOTS = [0, 416, 608, 832];
/** Where the mirrors hang, in the middle between them, in the car's own metres. */
export const HANG = new Vector3(0, 0.79, -0.55);

const target = new RenderTarget(DOTS[3], Math.round(DOTS[3] / SHAPE), { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, samples: 4 });
/** From a direction seen in a mirror to its place on the picture, where the mirrors hang now, and 1 once there is a picture. */
const onPicture = uniform(new Matrix4()), hang = uniform(new Vector3()), ready = uniform(0);

/** What a mirror at `p` shows in the direction `d`: the real way behind the car. */
export function rearView(p: N, d: N): N {
  // Counted from the mirrors, not from the world: so the picture may be one moment old without trembling.
  const seen = onPicture.mul(vec4(p.sub(hang).add(d.mul(FAR)), 1)), at = seen.xy.div(seen.w.max(1e-3)).mul(vec2(0.5, -0.5)).add(0.5), edge = at.sub(0.5).abs();
  const much = smoothstep(0.5, 0.485, edge.x.max(edge.y)).mul(step(0.01, seen.w)).mul(ready);
  // Beside the picture, where only a camera outside the car can look, there is the haze above the road.
  return mix(mix(sky.hazeCool, sky.hazeFlat, sky.flat).mul(vec3(0.7)), texture(target.texture, at.clamp(0.002, 0.998)).level(0).rgb.min(12), much);
}

/** Things the car's mirrors show. */
export const inRear = (...list: Object3D[]) => { for (const o of list) o.layers.enable(LAYER.rearAt); };

/** Sets a camera behind the mirrors so that it sees what lies behind the car, and says how its picture is looked up. */
export function lookBack(camera: PerspectiveCamera, at: Vector3, turn: Quaternion, lookup: Matrix4) {
  camera.position.copy(at); camera.quaternion.copy(turn).multiply(ROUND); camera.updateMatrixWorld();
  return lookup.copy(camera.matrixWorldInverse).setPosition(0, 0, 0).premultiply(camera.projectionMatrix);
}
/** Half a turn, and a touch up from the road. */
const ROUND = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.02));

/** One picture of the way behind the car for all of its mirrors. */
export class Rear {
  private camera = new PerspectiveCamera((2 * Math.atan(Math.tan((WIDE * Math.PI) / 360) / SHAPE) * 180) / Math.PI, SHAPE, 0.6, 3500);
  private turns = 0; private eye = new Vector3();
  constructor() { this.camera.layers.mask = LAYER.rear; }

  /** Nobody drives: what was seen last is old, and the next picture is drawn at once. */
  rest() { ready.value = 0; }
  /** `at` and `turn`: the mirrors and the car in the world of the picture. */
  draw(renderer: WebGPURenderer, scene: Scene, at: Vector3, turn: Quaternion, always = false) {
    hang.value.copy(at);
    // Every other picture is enough: nobody sees it in a thing so small, and it is drawn between two of the shadows.
    if (++this.turns % 2 && !always && ready.value) return;
    const w = DOTS[power.level], h = Math.round(w / SHAPE); if (target.width !== w) target.setSize(w, h);
    lookBack(this.camera, at, turn, onPicture.value); ready.value = 1;
    const before = renderer.getRenderTarget(); this.eye.copy(shared.eye.value); shared.eye.value.copy(at);
    renderer.setRenderTarget(target); renderer.render(scene, this.camera); renderer.setRenderTarget(before); shared.eye.value.copy(this.eye);
  }
}
