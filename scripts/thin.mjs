// Makes the light copies of the fine shapes for small computers: node scripts/thin.mjs
// Reads public/art (the masters stay as they are) and writes public/art/thin.bin and public/art/forest/light.bin.
// On a picture of 640 by 360 dots most triangles of the full shapes are smaller than a dot: nobody sees them, but each one costs time.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;
const ART = new URL('../public/art/', import.meta.url), pad = (n) => (4 - (n % 4)) % 4;

/** Fewer triangles over the same corners. `loose` parts may go when they are tiny. */
function simple(index, position, normal, uv, share, error, loose = false) {
  const n = position.length / 3, extra = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) { extra.set(normal.subarray(i * 3, i * 3 + 3), i * 5); extra.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3); }
  const [out, off] = MeshoptSimplifier.simplifyWithAttributes(index, position, 3, extra, 5, [0.4, 0.4, 0.4, 0.5, 0.5], null, Math.floor((index.length * share) / 3) * 3, error, loose ? ['Prune'] : []);
  return { out, off };
}
/** A list of contents, then plain numbers: the same form as trees.bin. */
function store(name, list, parts) { const head = Buffer.from(JSON.stringify(list)), room = pad(4 + head.length), text = Buffer.concat([head, Buffer.alloc(room, 32)]), long = Buffer.alloc(4); long.writeUInt32LE(text.length); const all = Buffer.concat([long, text, ...parts]); writeFileSync(new URL(name, ART), all); console.log(name, Math.round(all.length / 1024), 'KB'); }
const bytes = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); return Buffer.concat([b, Buffer.alloc(pad(b.length))]); };

// ---- The body and the vehicles: only new lists of triangles, the corners stay the ones of the model.
const MODELS = { suit: { suit: 0.26 }, arms: { arm: 0.34 }, car: { body: 0.3, cabin: 0.32, doorL: 0.3, doorR: 0.3, wheelFL: 0.3, wheelRL: 0.3, steer: 0.45, hubFL: 0.4, hubFR: 0.4, hubRL: 0.4, hubRR: 0.4 }, traffic: { security: 0.3, truck: 0.3, suv: 0.3, compact: 0.3, sedan: 0.35 } };
{
  const list = {}, parts = []; let at = 0;
  for (const [file, shapes] of Object.entries(MODELS)) {
    const b = readFileSync(new URL(`${file}.glb`, ART)), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), data = 28 + n;
    const read = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], from = data + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), c = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]; if (!T || v.byteStride) throw new Error('a form this script does not know'); return new T(b.buffer.slice(b.byteOffset + from, b.byteOffset + from + a.count * c * T.BYTES_PER_ELEMENT)); };
    for (const m of j.meshes) {
      const share = shapes[m.name]; if (!share) continue; if (m.primitives.length > 1) throw new Error(`${m.name} has parts`);
      const p = m.primitives[0], index = new Uint32Array(read(p.indices)), { out, off } = simple(index, read(p.attributes.POSITION), read(p.attributes.NORMAL), read(p.attributes.TEXCOORD_0), share, 0.012, file !== 'arms');
      const corners = j.accessors[p.attributes.POSITION].count, big = corners > 65535; list[`${file}/${m.name}`] = { n: out.length, at, big, was: index.length, corners }; const part = bytes(big ? new Uint32Array(out) : Uint16Array.from(out)); parts.push(part); at += part.length; console.log(`${file}/${m.name}`.padEnd(18), index.length / 3, '->', out.length / 3, 'off by', off.toFixed(4));
    }
  }
  store('thin.bin', list, parts);
}

// ---- The forest: whole new shapes in the form of trees.bin.
const SHARE = [[/_far_wood$/, 0], [/^maple._far_leaf|^bush._far_leaf|^snag_far|^fern._far|^moss/, 0], [/_wood$/, 0.42], [/_leaf$/, 0.42], [/^rock|^boulder|^trunk|^stump/, 0.34], [/^stone|^roots|^sticks/, 0.32], [/^fern/, 0.4], [/^shrub|^nettle|^weed/, 0.4], [/^grass/, 0.5]];
{
  const list = {}, parts = []; let at = 0;
  for (const file of ['trees', 'things']) {
    const b = readFileSync(new URL(`forest/${file}.bin`, ART)), long = b.readUInt32LE(0), own = JSON.parse(b.subarray(4, 4 + long));
    for (const [name, { n, i, at: from }] of Object.entries(own)) {
      let p = 4 + long + from; const take = (T, count) => { const a = new T(b.buffer.slice(b.byteOffset + p, b.byteOffset + p + count * T.BYTES_PER_ELEMENT)); p += a.byteLength + pad(a.byteLength); return a; };
      const position = take(Float32Array, n * 3), normal = take(Int8Array, n * 4), uv = take(Float32Array, n * 2), look = take(Uint8Array, n * 4), index = take(Uint16Array, i); let out, off = 0;
      if (/^(giant|fir|young)._far_leaf$/.test(name)) {
        // Each spray is a bent card of three by three corners. From 20 m on the four outer ones draw the same picture.
        if (n % 9 || i !== (n / 9) * 24) throw new Error(`${name} is not made of cards`); out = [];
        for (let k = 0; k < n; k += 9) { const used = new Map(); for (let t = (k / 9) * 24; t < (k / 9) * 24 + 24; t++) { const c = index[t]; if (c < k || c >= k + 9) throw new Error(`${name}: cards in another order`); used.set(c, (used.get(c) ?? 0) + 1); }
          const facing = (a, c, d) => { const e = [0, 1, 2].map((x) => position[c * 3 + x] - position[a * 3 + x]), f = [0, 1, 2].map((x) => position[d * 3 + x] - position[a * 3 + x]); return [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; }, dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
          const [a, c, d, e] = [k, k + 2, k + 6, k + 8], first = (k / 9) * 24, way = facing(index[first], index[first + 1], index[first + 2]); out.push(...(dot(facing(a, c, d), way) > 0 ? [a, c, d, c, e, d] : [a, d, c, c, d, e])); }
        out = Uint32Array.from(out);
      } else { const share = SHARE.find(([r]) => r.test(name))?.[1]; if (share === undefined) throw new Error(`nothing said about ${name}`); if (!share) continue; const flat = new Float32Array(n * 3); for (let k = 0; k < n; k++) for (let x = 0; x < 3; x++) flat[k * 3 + x] = normal[k * 4 + x] / 127; ({ out, off } = simple(Uint32Array.from(index), position, flat, uv, share, 0.045)); }
      // Only the corners that are still used.
      const to = new Map(), order = []; const short = Uint16Array.from(out, (c) => { let q = to.get(c); if (q === undefined) { to.set(c, (q = order.length)); order.push(c); } return q; }), pick = (a, c) => { const T = a.constructor, r = new T(order.length * c); order.forEach((from, q) => { for (let x = 0; x < c; x++) r[q * c + x] = a[from * c + x]; }); return r; };
      const part = Buffer.concat([pick(position, 3), pick(normal, 4), pick(uv, 2), pick(look, 4), short].map(bytes)); list[name] = { n: order.length, i: short.length, at }; parts.push(part); at += part.length; console.log(name.padEnd(18), i / 3, '->', short.length / 3, 'corners', n, '->', order.length, 'off by', off.toFixed(4));
    }
  }
  store('forest/light.bin', list, parts);
}
