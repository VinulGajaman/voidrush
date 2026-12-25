/** The build for the web has smaller files: see scripts/pack.py. */
export const PACKED = import.meta.env.MODE === 'web';

/** One file of the game, whatever it is called in this build. Fails with its name when it is missing. */
export async function file(name: string, base = ''): Promise<Response> {
  const at = `art/${PACKED ? name.replace(/\.jpg$/, '.avif') : name}`, r = await fetch(base ? new URL(at, base) : at).catch(() => null);
  if (!r?.ok) throw new Error(name); return r;
}
export const unzip = async (r: Response) => new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
/** Plain numbers from the Blender scripts. */
export const bytes = async (name: string) => { const r = await file(name); return PACKED ? unzip(r) : r.arrayBuffer(); };
/** A picture as it is, no colours changed. */
export const picture = async (name: string, base = '') => createImageBitmap(await (await file(name, base)).blob(), { colorSpaceConversion: 'none' });
/** The colours of a picture, one after the other. */
export const pixels = (image: ImageBitmap) => {
  const c = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!; c.drawImage(image, 0, 0); image.close();
  return c.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
};
