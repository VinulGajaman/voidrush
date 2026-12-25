import { DataUtils } from 'three/webgpu';

/** Undoes scripts/pack.py: the web version loads a much smaller copy of the same data. */
interface Plan { n: number; c: number; bits: 8 | 16 | 32; lo?: number[]; step?: number[] }

const text = new TextDecoder();
const head = (b: ArrayBuffer) => { const n = new DataView(b).getUint32(0, true); return { json: JSON.parse(text.decode(new Uint8Array(b, 4, n))), end: 4 + n }; };

/** Turns a packed model back into an ordinary .glb file. */
export function rebuild(packed: ArrayBuffer): ArrayBuffer {
  const { json, end } = head(packed), { gltf, plans, sizes } = json as { gltf: { bufferViews: { byteOffset: number; byteLength: number; buffer: number }[]; buffers: { byteLength: number }[] }; plans: (Plan | null)[]; sizes: number[] };
  const parts: Uint8Array[] = [];
  let at = end, total = 0;
  plans.forEach((p, v) => {
    const raw = new Uint8Array(packed, at, sizes[v]);
    at += sizes[v];
    const part = p ? values(raw, p) : raw, view = gltf.bufferViews[v];
    view.byteOffset = total; view.byteLength = part.length;
    parts.push(part);
    total += (part.length + 3) & ~3;
  });
  gltf.buffers = [{ byteLength: total }];
  let j = new TextEncoder().encode(JSON.stringify(gltf));
  const room = (j.length + 3) & ~3, out = new Uint8Array(28 + room + total), d = new DataView(out.buffer);
  out.fill(32, 20, 20 + room);
  [0x46546c67, 2, out.length, room, 0x4e4f534a].forEach((n, i) => d.setUint32(i * 4, n, true));
  out.set(j, 20);
  d.setUint32(20 + room, total, true); d.setUint32(24 + room, 0x004e4942, true);
  parts.forEach((p, v) => out.set(p, 28 + room + gltf.bufferViews[v].byteOffset));
  return out.buffer;
}

function values(raw: Uint8Array, { n, c, bits, lo, step }: Plan): Uint8Array {
  const all = n * c, bytes = bits / 8, whole = lo ? new Float32Array(all) : bits === 8 ? new Uint8Array(all) : bits === 16 ? new Uint16Array(all) : new Uint32Array(all);
  for (let k = 0; k < c; k++) {
    let q = 0;
    for (let i = 0; i < n; i++) {
      const p = k * n + i;
      let z = 0;
      for (let b = 0; b < bytes; b++) z += raw[b * all + p] * 2 ** (8 * b);
      q += z % 2 ? -(z + 1) / 2 : z / 2;
      // Differences go round in a circle: past the end it begins again.
      if (q < 0) q += 2 ** bits; else if (q >= 2 ** bits) q -= 2 ** bits;
      whole[i * c + k] = lo ? lo[k] + q * step![k] : q;
    }
  }
  return new Uint8Array(whole.buffer);
}


/** A packed sky: the soft picture made large again, times the photo of its details. */
export async function brightSky(packed: ArrayBuffer, pixels: (b: ImageBitmap) => Uint8ClampedArray) {
  const { json, end } = head(packed), { w, h, sw, sh, lo, hi } = json as { w: number; h: number; sw: number; sh: number; lo: number[]; hi: number[] };
  const small = new Float32Array(packed.slice(end, end + sw * sh * 12));
  const image = await createImageBitmap(new Blob([new Uint8Array(packed, end + sw * sh * 12)], { type: 'image/avif' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const detail = pixels(image), out = new Uint16Array(w * h * 4), one = DataUtils.toHalfFloat(1);
  image.close();
  // Every brightness between 2^-12 and 2^12 is looked up instead of worked out: twelve million times is a lot.
  const FINE = 2048, table = Uint16Array.from({ length: 24 * FINE }, (_, i) => DataUtils.toHalfFloat(Math.max(0, 2 ** ((i + 0.5) / FINE - 12) - 1e-3)));
  const step = lo.map((l, k) => (hi[k] - l) / 255), row = new Float32Array(sw * 3);
  for (let y = 0; y < h; y++) {
    const v = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / h - 0.5)), y0 = Math.min(sh - 2, Math.floor(v)), fy = v - y0;
    for (let i = 0; i < sw * 3; i++) { const a = small[y0 * sw * 3 + i]; row[i] = a + (small[(y0 + 1) * sw * 3 + i] - a) * fy; }
    for (let x = 0; x < w; x++) {
      const u = ((x + 0.5) * sw) / w - 0.5, x0 = Math.floor(u), fx = u - x0, a = ((x0 + sw) % sw) * 3, b = ((x0 + 1) % sw) * 3, i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) out[i + k] = table[((row[a + k] + (row[b + k] - row[a + k]) * fx + detail[i + k] * step[k] + lo[k] + 12) * FINE) | 0];
      out[i + 3] = one;
    }
  }
  return { data: out, width: w, height: h };
}
