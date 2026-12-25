import {
  BufferAttribute, BufferGeometry, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture,
} from 'three/webgpu';
import { bytes, file, picture, pixels } from '../game/files';

/** Many pictures of one size in one: colour with shape, and direction, occlusion and roughness. */
export interface Stack { color: Texture; detail: Texture }
export interface ForestArt { ground: Stack; things: Stack; leaves: Stack; shapes: Map<string, BufferGeometry>; bike: ArrayBuffer }
/** Which picture is which in the stack of the ground. */
export const LAYERS = { floor: 0, mud: 1, moss: 2, mossBark: 3, bark: 4, rock: 5, lichen: 6, stones: 7 } as const;

async function stack(letter: string, count: number, size: number, done: () => void): Promise<Stack> {
  const one = size * size * 4, color = new Uint8Array(one * count), detail = new Uint8Array(one * count);
  for (let k = 0; k < count; k++) {
    const [c, n, a] = (await Promise.all([picture(`forest/${letter}${k}_color.jpg`), picture(`forest/${letter}${k}_normal.jpg`), picture(`forest/${letter}${k}_arm.jpg`)])).map(pixels), at = k * one;
    for (let i = 0; i < one; i += 4) { color[at + i] = c[i]; color[at + i + 1] = c[i + 1]; color[at + i + 2] = c[i + 2]; color[at + i + 3] = a[i + 2]; detail[at + i] = n[i]; detail[at + i + 1] = n[i + 1]; detail[at + i + 2] = a[i]; detail[at + i + 3] = a[i + 1]; }
    done();
  }
  const make = (data: Uint8Array<ArrayBuffer>, space: typeof SRGBColorSpace | typeof NoColorSpace) => { const t = new DataArrayTexture(data, size, size, count); t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = space; t.needsUpdate = true; return t; };
  return { color: make(color, SRGBColorSpace), detail: make(detail, NoColorSpace) };
}
/** Shapes as the Blender scripts write them: a list of contents, then plain numbers. */
async function shapes(name: string, into: Map<string, BufferGeometry>) {
  const b = await bytes(`forest/${name}`), long = new Uint32Array(b, 0, 1)[0], list = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, long))) as Record<string, { n: number; i: number; at: number }>;
  for (const [key, { n, i, at }] of Object.entries(list)) {
    let p = 4 + long + at; const g = new BufferGeometry(), take = (bytes: number) => { const from = p; p += bytes + ((4 - (bytes % 4)) % 4); return from; };
    g.setAttribute('position', new BufferAttribute(new Float32Array(b, take(n * 12), n * 3), 3)); g.setAttribute('normal', new BufferAttribute(new Int8Array(b, take(n * 4), n * 4), 4, true));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(b, take(n * 8), n * 2), 2)); g.setAttribute('look', new BufferAttribute(new Uint8Array(b, take(n * 4), n * 4), 4, true)); g.setIndex(new BufferAttribute(new Uint16Array(b, take(i * 2), i), 1)); into.set(key, g);
  }
}
const STACKS: [string, number][] = [['g', 8], ['m', 13], ['l', 1]], SHAPES = ['trees.bin', 'things.bin', 'bike.bin'];
/** Fetches all files one after the other and lets the browser keep them, so that the way into the forest is short later. */
export async function fetchAhead() {
  const all = [...SHAPES, ...STACKS.flatMap(([l, n]) => Array.from({ length: n * 3 }, (_, i) => `${l}${Math.floor(i / 3)}_${['color', 'normal', 'arm'][i % 3]}.jpg`))];
  try { for (const name of all) await (await file(`forest/${name}`)).arrayBuffer(); } catch { /* It is asked for again when it is needed. */ }
}
/** Loads everything only the forest needs. */
export async function loadForest(progress: (part: number) => void): Promise<ForestArt> {
  let done = 0; const step = () => progress(++done / 24), map = new Map<string, BufferGeometry>();
  const [ground, things, leaves] = await Promise.all([stack('g', 8, 1024, step), stack('m', 13, 1024, step), stack('l', 1, 2048, step), shapes('trees.bin', map).then(step), shapes('things.bin', map).then(step)]);
  return { ground, things, leaves, shapes: map, bike: await bytes('forest/bike.bin') };
}
