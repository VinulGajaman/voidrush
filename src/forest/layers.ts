import { picture, pixels } from '../game/files';

/** Lays the pictures of one kind on top of each other: colour with shape, and direction, occlusion and roughness. Three layers are on their way at the same time. */
export async function layers(letter: string, count: number, size: number, base: string, done: () => void) {
  const one = size * size * 4, color = new Uint8Array(one * count), detail = new Uint8Array(one * count); let next = 0;
  const work = async () => {
    while (next < count) {
      const k = next++, at = k * one, [c, n, a] = (await Promise.all(['color', 'normal', 'arm'].map((what) => picture(`forest/${letter}${k}_${what}.jpg`, base)))).map(pixels);
      for (let i = 0; i < one; i += 4) { color[at + i] = c[i]; color[at + i + 1] = c[i + 1]; color[at + i + 2] = c[i + 2]; color[at + i + 3] = a[i + 2]; detail[at + i] = n[i]; detail[at + i + 1] = n[i + 1]; detail[at + i + 2] = a[i]; detail[at + i + 3] = a[i + 1]; }
      done();
    }
  };
  await Promise.all([work(), work(), work()]); return { color, detail };
}
