import {
  BufferAttribute, DataArrayTexture, DataTexture, DataUtils, EquirectangularReflectionMapping, HalfFloatType, LinearFilter, LinearSRGBColorSpace, LinearMipmapLinearFilter, Mesh, NoColorSpace, RepeatWrapping,
  SRGBColorSpace, Texture, type Object3D,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GUARD } from '../extras';
import { power } from './power';
import { PACKED, bytes, file, picture, pixels } from './files';
import { brightSky, rebuild } from './unpack';

export type SurfaceName = 'roof' | 'gravel' | 'plaster' | 'paint' | 'metal' | 'pavers' | 'asphalt';
/** Colour, and one picture holding the direction (x, y), occlusion and roughness. `layer` is its place in a stack, or -1. */
export interface Maps { color: Texture; detail: Texture; layer: number }
export interface Art {
  sky: DataTexture; env: DataTexture;
  sun: { x: number; elevation: number; light: number[]; haze: number[] };
  maps: Record<SurfaceName, Maps>;
  props: Map<string, Object3D>;
  arms: Object3D; legs: Object3D; suit: Object3D; guard: Object3D | null;
  /** The shapes of the steering wheel and the driver's door, for the hands. */
  wheel: ArrayBuffer; door: ArrayBuffer; car: Object3D; traffic: Object3D; trafficMap: Texture;
}

/** Puts surfaces of one size into two stacked pictures, because a surface may only read 16 pictures at once. */
function stack(list: ImageBitmap[][]): Maps[] {
  const size = list[0][0].width, one = size * size * 4;
  const color = new Uint8Array(one * list.length), detail = new Uint8Array(one * list.length);
  list.forEach(([c, n, a], layer) => {
    if (c.width !== size || n.width !== size || a.width !== size) throw new Error('surface pictures of different sizes');
    color.set(pixels(c), layer * one);
    const from = pixels(n), arm = pixels(a), at = layer * one;
    for (let i = 0; i < one; i += 4) { detail[at + i] = from[i]; detail[at + i + 1] = from[i + 1]; detail[at + i + 2] = arm[i]; detail[at + i + 3] = arm[i + 1]; }
    for (const b of [c, n, a]) b.close();
  });
  const make = (data: Uint8Array<ArrayBuffer>, space: typeof SRGBColorSpace | typeof NoColorSpace) => {
    const t: Texture = list.length > 1 ? new DataArrayTexture(data, size, size, list.length) : new DataTexture(data, size, size);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true;
    t.anisotropy = power.grip; t.colorSpace = space; t.needsUpdate = true;
    return t;
  };
  const c = make(color, SRGBColorSpace), d = make(detail, NoColorSpace);
  return list.map((_, layer) => ({ color: c, detail: d, layer: list.length > 1 ? layer : -1 }));
}

/** The light copies made by scripts/thin.mjs: the same corners, joined by fewer triangles. */
function thin(b: ArrayBuffer, models: Record<string, Object3D>) {
  const long = new Uint32Array(b, 0, 1)[0], list = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, long))) as Record<string, { n: number; at: number; big: boolean; was: number; corners: number }>;
  for (const [key, { n, at, big, was, corners }] of Object.entries(list)) {
    const [file, name] = key.split('/'), mesh = meshesOf(models[file]).find((m) => m.name === name), from = 4 + long + at, g = mesh?.geometry;
    // Made for another version of the model: then the full shape stays.
    if (!g || g.index?.count !== was || g.attributes.position.count !== corners) { console.warn(`no light copy for ${key}`); continue; }
    g.setIndex(new BufferAttribute(big ? new Uint32Array(b, from, n) : new Uint16Array(b, from, n), 1));
  }
}

/** Loads everything the game draws. Rejects with the name of the file that is missing or damaged. */
export async function loadArt(progress: (part: number) => void): Promise<Art> {
  let done = 0, total = 0;
  const track = <T,>(name: string, job: Promise<T>): Promise<T> => {
    total++;
    return job.then((v) => { progress(++done / total); return v; }, () => { throw new Error(name); });
  };
  const hdr = new HDRLoader(), models = new GLTFLoader(), numbers = (name: string) => track(name, bytes(name)), photo = (name: string) => track(name, picture(name));
  const photos = (name: string) => Promise.all([photo(`${name}_color.jpg`), photo(`${name}_normal.jpg`), photo(`${name}_arm.jpg`)]);
  const model = (name: string) => track(name, PACKED ? bytes(`${name}.bin`).then((b) => models.parseAsync(rebuild(b), '')) : models.loadAsync(`art/${name}.glb`));
  const bright = (name: string): Promise<DataTexture> => track(name, !PACKED ? hdr.loadAsync(`art/${name}.hdr`) : file(`${name}.bin`).then((r) => r.arrayBuffer()).then((b) => brightSky(b, pixels)).then(({ data, width, height }) => {
    const t = new DataTexture(data, width, height);
    t.type = HalfFloatType; t.colorSpace = LinearSRGBColorSpace; t.flipY = true;
    return t;
  }));
  const [sky, env, sun, roof, gravel, plaster, paint, metal, pavers, asphalt, props, arms, legs, suit, guard, car, traffic, trafficImage, wheel, door, less] = await Promise.all([
    bright('sky'), bright('env'),
    track('sun.json', file('sun.json').then((r) => r.json() as Promise<Art['sun']>)),
    photos('roof'), photos('gravel'), photos('plaster'), photos('paint'), photos('metal'), photos('pavers'), photos('asphalt'),
    model('props'), model('arms'), model('legs'), model('suit'), GUARD ? model('guard') : null, model('car'), model('traffic'), photo('traffic.jpg'), numbers('wheel.bin'), numbers('door.bin'), power.light ? numbers('thin.bin') : null,
  ]);
  if (less) thin(less, { arms: arms.scene, suit: suit.scene, car: car.scene, traffic: traffic.scene });
  sky.wrapS = env.wrapS = RepeatWrapping;
  sky.minFilter = sky.magFilter = LinearFilter;
  sky.generateMipmaps = false;
  env.minFilter = LinearMipmapLinearFilter;
  env.magFilter = LinearFilter;
  env.generateMipmaps = true;
  // The glow round the sun would turn every puddle on that side white; the sun itself is a light of its own.
  const px = env.image.data as Uint16Array | Float32Array, half = px instanceof Uint16Array, one = half ? DataUtils.fromHalfFloat : (v: number) => v, back = half ? DataUtils.toHalfFloat : (v: number) => v;
  for (let i = 0; i < px.length; i += 4) {
    const r = one(px[i]), g = one(px[i + 1]), b = one(px[i + 2]), top = Math.max(r, g, b);
    if (top <= 1) continue;
    const k = (1 + 1.1 * (1 - Math.exp(-(top - 1) / 1.6))) / top;
    px[i] = back(r * k); px[i + 1] = back(g * k); px[i + 2] = back(b * k);
  }
  env.mapping = EquirectangularReflectionMapping;
  sky.needsUpdate = env.needsUpdate = true;
  const trafficMap = new Texture(trafficImage); Object.assign(trafficMap, { flipY: false, colorSpace: SRGBColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true });
  const named = new Map<string, Object3D>();
  for (const o of props.scene.children) named.set(o.name, o);
  return { wheel, door, sky: sky as DataTexture, env: env as DataTexture, sun, maps: { roof: stack([roof])[0], ...Object.fromEntries(stack([gravel, plaster, paint, metal, pavers, asphalt]).map((m, i) => [['gravel', 'plaster', 'paint', 'metal', 'pavers', 'asphalt'][i], m])) } as Art['maps'], props: named, arms: arms.scene, legs: legs.scene, suit: suit.scene, guard: guard?.scene ?? null, car: car.scene, traffic: traffic.scene, trafficMap };
}

export const meshesOf = (o: Object3D): Mesh[] => { const list: Mesh[] = []; o.traverse((c) => { if ((c as Mesh).isMesh) list.push(c as Mesh); }); return list; };
