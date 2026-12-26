import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, NoColorSpace,
  RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2, Vector3, type PerspectiveCamera,
} from 'three/webgpu';
import * as tsl from 'three/tsl';
import type { Maps } from './assets';
import { power } from './power';

/** The shader language builds graphs at run time; its types do not follow that, so shader code is written untyped. */
export type N = any;
export const T3 = tsl as any;
const { uniform, vec2, vec3, vec4, float, texture, positionWorld, normalWorldGeometry, cameraViewMatrix, Fn, mrt, abs, sign } = T3;

/** Values shared by every shader. */
export const shared = {
  time: uniform(0),
  /** Wind direction in the ground plane times strength, metres per second. */
  wind: uniform(new Vector2(3, 1.5)),
  gust: uniform(1),
  /** How muddy the shoes are, 0 to 1. */
  soil: uniform(0),
  /** How wet hands, sleeves and shoes are, 0 to 1; dries again. */
  wet: uniform(0),
  /** Light of the ceiling lamps on the runner, 0 outside. */
  lamp: uniform(0),
  /** 1 while the eyes are inside the car: daylight then comes in softly through all its windows. */
  cab: uniform(0),
  /** Where the floating origin stands, so that patterns of any size run on when it jumps. */
  /** How much finer the pictures on the surfaces are read: a small picture is put together from several, and each may see more than its own size allows. */
  lod: uniform(-0.2),
  origin: uniform(0),
  now: uniform(new Matrix4()), before: uniform(new Matrix4()),
  viewNow: uniform(new Matrix4()), viewBefore: uniform(new Matrix4()),
  eye: uniform(new Vector3()),
};
// The same for everything in a picture, so it is sent once per picture and not once per object.
for (const u of Object.values(shared)) (u as N).setGroup(T3.renderGroup);

/**
 * How far a point that stands still in the world has moved on the picture. The game keeps the matrices itself, so the jump of
 * the floating origin and the reuse of instances never show up as movement.
 */
const stillMotion = Fn(() => {
  const p = vec4(positionWorld, 1), a = shared.now.mul(p), b = shared.before.mul(p);
  return vec3(a.xy.div(a.w).sub(b.xy.div(b.w)), shared.viewNow.mul(p).z.sub(shared.viewBefore.mul(p).z));
});
export const stillVelocity = () => mrt({ velocity: stillMotion() });

const vp = new Matrix4(), shiftM = new Matrix4();
/** Call once per picture after the camera has moved. `shift` is how far the origin has jumped along z since the last one. */
export function trackCamera(camera: PerspectiveCamera, shift: number, cut = false) {
  camera.updateMatrixWorld();
  shared.before.value.copy(shared.now.value);
  shared.viewBefore.value.copy(shared.viewNow.value);
  if (shift) {
    shiftM.makeTranslation(0, 0, -shift);
    shared.before.value.multiply(shiftM);
    shared.viewBefore.value.multiply(shiftM);
  }
  shared.now.value.copy(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  shared.viewNow.value.copy(camera.matrixWorldInverse);
  if (cut) { shared.before.value.copy(shared.now.value); shared.viewBefore.value.copy(shared.viewNow.value); }
  shared.eye.value.copy(camera.position);
}

const inFirstPass = (builder: N) => builder.renderer.getMRT() !== null;
/** A normal material that skips its lighting in the first pass, where only depth, direction, roughness and motion are kept. */
export class Surface extends MeshStandardNodeMaterial {
  setupLighting(builder: N): N { return inFirstPass(builder) ? vec3(0) : super.setupLighting(builder); }
}
/** Leaves, needles, ferns: a thousand small crooked faces, never one flat one. A low sun ahead must not turn them into white mirrors, as it would with a smooth surface. */
export class Foliage extends Surface {
  setupSpecular() { const { specularColor, specularColorBlended, specularF90 } = T3; specularColor.assign(vec3(0.028)); specularColorBlended.assign(vec3(0.028)); specularF90.assign(0.16); }
}
export class SkinSurface extends MeshPhysicalNodeMaterial {
  setupLighting(builder: N): N { return inFirstPass(builder) ? vec3(0) : super.setupLighting(builder); }
}

/** Repeating noise, four sizes in the four channels, 0 to 1 with an even spread. */
export const noiseTexture = (() => {
  const size = 256, data = new Uint8Array(size * size * 4);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  [4, 8, 16, 48].forEach((cells, channel) => {
    const out = new Float32Array(size * size);
    for (let o = 0, amp = 1, n = cells; o < 4 && n <= 128; o++, amp *= 0.5, n *= 2) {
      const grid = Float32Array.from({ length: n * n }, rnd);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * n, fy = (y / size) * n, ix = Math.floor(fx), iy = Math.floor(fy);
        const sx = (fx - ix) ** 2 * (3 - 2 * (fx - ix)), sy = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
        const g = (a: number, b: number) => grid[(b % n) * n + (a % n)];
        out[y * size + x] += amp * ((g(ix, iy) * (1 - sx) + g(ix + 1, iy) * sx) * (1 - sy) + (g(ix, iy + 1) * (1 - sx) + g(ix + 1, iy + 1) * sx) * sy);
      }
    }
    // An even spread makes "wet on 30 % of the roof" mean exactly that.
    const order = Array.from(out.keys()).sort((a, b) => out[a] - out[b]);
    order.forEach((i, rank) => { data[i * 4 + channel] = Math.round((rank / order.length) * 255); });
  });
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true;
  t.colorSpace = NoColorSpace; t.needsUpdate = true;
  return t;
})();
export const noise = (uv: N): N => texture(noiseTexture, uv);

/** Repeating small waves as a normal map. */
export const waveTexture = (() => {
  const size = 256, h = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let w = 0; w < 46; w++) {
    const k = 2 + Math.floor(rnd() ** 1.6 * 22), a = (rnd() - 0.5) * 2.4;
    const kx = Math.round(k * Math.cos(a)), ky = Math.round(k * Math.sin(a)), phase = rnd() * 6.28, amp = 1 / (k + 1);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const s = Math.sin(((x * kx + y * ky) / size) * 6.28318 + phase);
      h[y * size + x] += amp * (1 - Math.abs(s)) * 1.3;
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const g = (a: number, b: number) => h[((b + size) % size) * size + ((a + size) % size)];
    const nx = (g(x - 1, y) - g(x + 1, y)) * 9, ny = (g(x, y - 1) - g(x, y + 1)) * 9, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = 255; data[i + 3] = Math.min(255, h[y * size + x] * 70);
  }
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true;
  t.colorSpace = NoColorSpace; t.needsUpdate = true;
  return t;
})();

/** Flat coordinates in metres on the side of a box this point is on, with the directions they run along. */
export function plane(p: N = positionWorld, n: N = normalWorldGeometry) {
  const a = abs(n).toVar();
  const up = a.y.greaterThan(0.6), side = a.x.greaterThan(a.z);
  const sx = sign(n.x), sz = sign(n.z);
  const uv = up.select(vec2(p.x, p.z.negate()), side.select(vec2(p.z.mul(sx).negate(), p.y), vec2(p.x.mul(sz), p.y))).toVar();
  const t = up.select(vec3(1, 0, 0), side.select(vec3(0, 0, sx.negate()), vec3(sz, 0, 0))).toVar();
  const b = up.select(vec3(0, 0, -1), vec3(0, 1, 0)).toVar();
  return { uv, t, b, up, side };
}
/** Turns a normal given in those directions into the one the material needs. */
export const bend = (xy: N, f: { t: N; b: N }, n: N = normalWorldGeometry): N =>
  cameraViewMatrix.transformDirection(n.add(f.t.mul(xy.x)).add(f.b.mul(xy.y)).normalize());

/** One surface photo at a real size in metres. */
export function photo(maps: Maps, uv: N, metres: number) {
  // Picture rows start at the top, so upward in metres is downward in the picture.
  const at = uv.mul(vec2(1, -1)).div(metres).toVar();
  const read = (t: Maps['color']): N => (maps.layer < 0 ? texture(t, at) : texture(t, at).depth(maps.layer));
  const d = read(maps.detail);
  return { color: read(maps.color).rgb, normal: d.xy.mul(2).sub(1), ao: d.z, rough: d.w };
}
export const grey = (c: N): N => c.dot(vec3(0.2126, 0.7152, 0.0722));
export const f1 = (v: number): N => float(v);

/** A dot pattern that is new in every picture: what is half there is drawn as grain, and many pictures in a row make it smooth. */
export const grain: N = T3.fract(T3.fract(T3.dot(T3.screenCoordinate.xy.add(T3.fract(shared.time.mul(5.3)).mul(47).floor()), T3.vec2(0.06711056, 0.00583715))).mul(52.9829189));

/** Leans the direction `n` as if the surface were raised by `h` metres. */
export function raised(n: N, h: N): N {
  const p = T3.positionView, px = T3.dFdx(p), py = T3.dFdy(p), a = T3.cross(py, n), b = T3.cross(n, px), det = px.dot(a), grad = a.mul(T3.dFdx(h)).add(b.mul(T3.dFdy(h))).mul(det.sign());
  return det.abs().mul(n).sub(grad).normalize();
}
/** These two are made before anybody knows how strong the card is; they are told before they are first used. */
export const gripPatterns = () => { noiseTexture.anisotropy = Math.min(4, power.grip); waveTexture.anisotropy = power.grip; };
