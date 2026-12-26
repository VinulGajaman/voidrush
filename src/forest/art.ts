import {
  BufferAttribute, BufferGeometry, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture,
} from 'three/webgpu';
import { bytes } from '../game/files';
import { power } from '../game/power';
import { layers } from './layers';

/** Many pictures of one size in one: colour with shape, and direction, occlusion and roughness. */
export interface Stack { color: Texture; detail: Texture }
export interface ForestArt { ground: Stack; things: Stack; leaves: Stack; shapes: Map<string, BufferGeometry>; bike: ArrayBuffer }
/** Which picture is which in the stack of the ground. */
export const LAYERS = { floor: 0, mud: 1, moss: 2, mossBark: 3, bark: 4, rock: 5, lichen: 6, stones: 7 } as const;

type Two = { color: Uint8Array<ArrayBuffer>; detail: Uint8Array<ArrayBuffer> };
/** The pictures are unpacked beside the game, so that nothing stands still meanwhile; where that is not possible, in it. */
function unpack(letter: string, count: number, size: number, done: () => void): Promise<Two> {
  return new Promise<Two>((ok, no) => {
    const w = new Worker(new URL('./unpack.ts', import.meta.url), { type: 'module' }), here = document.baseURI;
    w.onmessage = (e: MessageEvent<Two | 'one' | { missing: string }>) => { if (e.data === 'one') { done(); return; } w.terminate(); if ('missing' in e.data) no(new Error(e.data.missing)); else ok(e.data); };
    w.onerror = (e) => { e.preventDefault(); w.terminate(); layers(letter, count, size, here, () => {}).then(ok, no); }; w.postMessage([letter, count, size, here]);
  });
}
async function stack(letter: string, count: number, size: number, done: () => void): Promise<Stack> {
  const { color, detail } = await unpack(letter, count, size, done);
  const make = (data: Uint8Array<ArrayBuffer>, space: typeof SRGBColorSpace | typeof NoColorSpace) => { const t = new DataArrayTexture(data, size, size, count); t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = power.grip; t.colorSpace = space; t.needsUpdate = true; return t; };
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
/** Loads everything only the forest needs. */
export async function loadForest(progress: (part: number) => void): Promise<ForestArt> {
  let done = 0; const step = () => progress(++done / 25), map = new Map<string, BufferGeometry>();
  const light = power.light ? new Map<string, BufferGeometry>() : null, less = light ? shapes('light.bin', light) : null;
  const [ground, things, leaves, , , bike] = await Promise.all([stack('g', 8, 1024, step), stack('m', 13, 1024, step), stack('l', 1, 2048, step), shapes('trees.bin', map).then(step), shapes('things.bin', map).then(step), bytes('forest/bike.bin').then((b) => { step(); return b; })]); await less;
  // On a small computer the light copies take the place of the full shapes.
  if (light) for (const [name, g] of light) map.set(name, g);
  return { ground, things, leaves, shapes: map, bike };
}
