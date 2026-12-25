import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Object3D, PerspectiveCamera, Plane, RenderTarget, Vector2, Vector3, Vector4, type Scene, type WebGPURenderer } from 'three/webgpu';
import type { Course } from '../sim/course';
import { W } from '../sim/pieces';
import { LAYER } from './layers';
import { T3, shared, type N } from './surface';
import { wetness } from './water';
const { abs, builtinIndirectSpecularContext, float, normalWorldGeometry, positionWorld, smoothstep, step, texture, uniform, vec2, vec4 } = T3;

const target = new RenderTarget(960, 540, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, samples: 0 });
const height = uniform(-1e5), strength = uniform(0);
/** From a place in the world to its place on the mirror picture, as it was when that picture was drawn. */
const onPicture = uniform(new Matrix4());

/** Lets a floor show the mirrored world where it is wet. `slope` is how far its water leans, `rough` how dull it is. */
export function mirrored(slope: N, rough: N): N {
  // Looked up by the place on the floor, so the picture stays right although it is drawn only every other time.
  const seen = onPicture.mul(vec4(positionWorld, 1)), at = seen.xy.div(seen.w.max(1e-4)).mul(vec2(0.5, -0.5)).add(0.5).add(slope.mul(vec2(-0.7, 1.3)));
  const much = smoothstep(0.06, 0.02, abs(positionWorld.y.sub(height))).mul(step(0.7, normalWorldGeometry.y)).mul(smoothstep(0.3, 0.1, rough)).mul(strength);
  // The picture is looked up a little blurred: water is never a perfect mirror.
  return builtinIndirectSpecularContext(vec4(texture(target.texture, at.clamp(0.002, 0.998)).level(float(0.6).add(rough.mul(7))).rgb.min(6).mul(much), much));
}

/** One steady mirror picture of the world above the roof the runner is on. Drawn only while water is in sight. */
export class Mirror {
  private camera = new PerspectiveCamera();
  private size = new Vector2(); private eye = new Vector3(); private turn = new Matrix4(); private look = new Vector3();
  private plane = new Plane(); private clip = new Vector4(); private q = new Vector4();
  private place = NaN; private wet = false; private turns = 0; private origin = NaN;

  constructor() { this.camera.layers.mask = LAYER.mirror; this.camera.matrixAutoUpdate = true; }

  /** Is there standing water on the roof at `y` in the stretch ahead? */
  private water(course: Course, s: number, y: number, originS: number) {
    for (const b of course.boxes) {
      if (b.look !== 'floor' || b.room || b.ramp || abs2(b.y1 - y) > 0.05 || b.s1 < s - 2 || b.s0 > s + 60) continue;
      for (let at = Math.max(b.s0, s - 2) + 0.5; at < Math.min(b.s1, s + 60); at += 1.5) for (let x = -W; x <= W; x += 1.2) if (wetness(x, originS - at) > 0.25) return true;
    }
    return false;
  }

  draw(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, course: Course, s: number, y: number, originS: number, dt: number, always = false) {
    // The mirror lies on the highest roof below the runner; while it changes roofs it fades out and in again.
    let floor = -1e5, ahead = Infinity;
    for (const b of course.boxes) if (b.look === 'floor' && !b.room && !b.ramp && b.s1 > s - 0.5 && b.y1 < y + 0.6 && b.s0 < s + 25 && (b.s0 <= s ? 0 : b.s0 - s) <= ahead) {
      const gap = b.s0 <= s ? 0 : b.s0 - s;
      if (gap < ahead || b.y1 > floor) { ahead = gap; floor = b.y1; }
    }
    const cell = Math.floor(s / 3) + floor * 1000 + originS;
    if (cell !== this.place) { this.place = cell; this.wet = floor > -1e4 && this.water(course, s, floor, originS); }
    const right = Math.abs(floor - height.value) < 0.01, aim = right && this.wet ? 1 : 0;
    strength.value += Math.max(-dt * 6, Math.min(dt * 4, aim - strength.value));
    if (!right && strength.value <= 0.001) height.value = floor;
    if (always) { height.value = floor; strength.value = 1; }
    if (strength.value <= 0.001 || camera.position.y < height.value + 0.05) { this.origin = NaN; return; }

    // Every other time is enough; the middle shadow area is drawn in the pictures between.
    if (++this.turns % 2 && !always && this.origin === originS) return;
    this.origin = originS;

    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(16, this.size.x >> 1), h = Math.max(16, this.size.y >> 1);
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    const c = this.camera, y0 = height.value;
    this.eye.copy(camera.position); this.eye.y = 2 * y0 - this.eye.y;
    this.turn.extractRotation(camera.matrixWorld);
    this.look.set(0, 0, -1).applyMatrix4(this.turn); this.look.y *= -1; this.look.add(this.eye);
    c.position.copy(this.eye);
    c.up.set(0, 1, 0).applyMatrix4(this.turn); c.up.y *= -1;
    c.lookAt(this.look);
    c.near = camera.near; c.far = camera.far;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(camera.projectionMatrix);
    const m = c.projectionMatrix.elements;
    // The near end of the view is laid onto the floor, so that nothing below it is drawn.
    m[8] *= -1; m[12] *= -1;
    this.plane.set(UP, -(y0 + 0.015)).applyMatrix4(c.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    this.q.set((Math.sign(this.clip.x) + m[8]) / m[0], (Math.sign(this.clip.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
    this.clip.multiplyScalar(1 / this.clip.dot(this.q));
    m[2] = this.clip.x; m[6] = this.clip.y; m[10] = this.clip.z; m[14] = this.clip.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    onPicture.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);

    const eye = shared.eye.value.clone(), before = renderer.getRenderTarget();
    shared.eye.value.copy(this.eye);
    renderer.setRenderTarget(target);
    renderer.render(scene, c);
    renderer.setRenderTarget(before);
    shared.eye.value.copy(eye);
  }
}
const UP = new Vector3(0, 1, 0), abs2 = Math.abs;
/** Things that water shows. */
export const inMirror = (...list: Object3D[]) => { for (const o of list) o.layers.enable(LAYER.mirrorAt); };
