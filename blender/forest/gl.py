"""Reads the plain arrays out of a .gltf file."""
import json, os, numpy as np
KIND = {5120: 'i1', 5121: 'u1', 5122: 'i2', 5123: 'u2', 5125: 'u4', 5126: 'f4'}; SIZE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
class Gltf:
    def __init__(self, path):
        self.g = json.load(open(path)); here = os.path.dirname(path)
        self.bins = [np.memmap(os.path.join(here, b['uri']), 'u1', 'r') for b in self.g['buffers']]
    def read(self, i):
        a = self.g['accessors'][i]; v = self.g['bufferViews'][a['bufferView']]; t = np.dtype(KIND[a['componentType']]); n = SIZE[a['type']]; at = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        assert v.get('byteStride', t.itemsize * n) == t.itemsize * n
        out = np.frombuffer(self.bins[v['buffer']][at:at + a['count'] * n * t.itemsize].tobytes(), t); return out.reshape(-1, n) if n > 1 else out
    def parts(self):
        for node in self.g['nodes']:
            if 'mesh' not in node: continue
            for p in self.g['meshes'][node['mesh']]['primitives']:
                at = p['attributes']; yield node, self.g['materials'][p['material']]['name'], dict(p=self.read(at['POSITION']), n=self.read(at['NORMAL']), uv=self.read(at[sorted(k for k in at if k.startswith('TEXCOORD'))[0]]) if any(k.startswith('TEXCOORD') for k in at) else None, i=self.read(p['indices']).reshape(-1, 3))

def repeats(uv, least=200):
    """The runs of equal pieces in a part that was put together out of copies: (first corner, corners in a piece, how many)."""
    key = np.round(uv * 4096).astype(np.int64); h = (key[:, 0] * 100003 + key[:, 1]) % 1000003; n = len(h); out = []; at = 0; W = 40
    order = np.argsort(h, kind='stable'); sorted_h = h[order]
    while at < n - W:
        a, b = np.searchsorted(sorted_h, h[at], 'left'), np.searchsorted(sorted_h, h[at], 'right'); found = 0
        for c in np.sort(order[a:b]):
            d = c - at
            if d >= least and c + W <= n and (h[at:at + W] == h[c:c + W]).mean() > 0.95: found = d; break
        if not found: out.append((at, n - at, 1)); break
        k = 1
        while at + (k + 1) * found <= n and (h[at:at + found:max(1, found // 60)] == h[at + k * found:at + (k + 1) * found:max(1, found // 60)]).mean() > 0.9: k += 1
        out.append((at, int(found), k)); at += k * found
    return out
