"""Gives every loose piece of the guard's equipment a joint of its own: plates, pads, pouches, pack. Works on the finished guard.glb without touching its surface.
Run with plain Python after guard.py. The joints and how they swing are used by src/game/gear.ts."""
import json, struct, sys
import numpy as np
F = 'public/art/guard.glb'
# name, joint it hangs on, where it hangs, and the boxes (x0 y0 z0 x1 y1 z1; x right, y forward, z up) its pieces lie in. `S` stands for both sides, given for the right one.
PARTS = [
    ('gFront', 'chest', (0, .165, 1.47), [(-.16, .145, 1.14, .16, .24, 1.49)]),
    ('gBack', 'chest', (0, -.10, 1.47), [(-.16, -.22, 1.11, .16, -.075, 1.50)]),
    ('gPadS', 'upperS', (.205, -.03, 1.525), [(.19, -.14, 1.33, .35, .07, 1.54)]),
    ('gForeS', 'foreS', (.38, .0, 1.24), [(.36, -.04, 1.09, .50, .15, 1.26)]),
    ('gThighS', 'thighS', (.15, .10, .82), [(.06, .0, .62, .235, .17, .83)]),
    ('gKneeS', 'shinS', (.14, .09, .555), [(.06, .06, .45, .22, .14, .57)]),
    ('gShinS', 'shinS', (.15, .06, .45), [(.08, .01, .15, .22, .11, .455)]),
    ('gBag1R', 'thighR', (.225, .13, .93), [(.195, .105, .77, .255, .16, .94)]),
    ('gBag2R', 'thighR', (.24, .06, .93), [(.195, -.02, .74, .265, .125, .94)]),
    ('gBag1L', 'thighL', (-.21, .09, .93), [(-.245, .055, .77, -.175, .13, .94)]),
    ('gBag2L', 'thighL', (-.22, .025, .94), [(-.245, -.01, .78, -.195, .055, .95)]),
    ('gBag3L', 'thighL', (-.205, -.03, .93), [(-.235, -.065, .77, -.175, .005, .94)]),
    ('gHipR', 'pelvis', (.225, .075, 1.04), [(.195, .055, .925, .255, .095, 1.045)]),
]
rules = []
for n, j, p, boxes in PARTS:
    if 'S' in n[1:] and n.endswith('S'):
        for s, k in (('R', 1), ('L', -1)):
            rules.append((n[:-1] + s, j[:-1] + s, (p[0] * k, *p[1:]), [b if k > 0 else (-b[3], b[1], b[2], -b[0], b[4], b[5]) for b in boxes]))
    else: rules.append((n, j, p, boxes))

b = open(F, 'rb').read(); L = struct.unpack('<I', b[12:16])[0]; g = json.loads(b[20:20 + L]); bin_ = bytearray(b[28 + L:])
data = np.frombuffer(bytes(bin_), np.uint8).copy()
if any(n.get('name', '').startswith('gFront') for n in g['nodes']): sys.exit('already done')
TYPE = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NUM = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def view(i):
    a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; t = TYPE[a['componentType']]; n = NUM[a['type']]; at = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    assert not v.get('byteStride') or v['byteStride'] == n * t().itemsize
    return np.frombuffer(data, t, a['count'] * n, at).reshape(a['count'], n)
skin = g['skins'][0]; names = [g['nodes'][j]['name'] for j in skin['joints']]; first = len(names); rigid = {}
for m in g['meshes']:
    for p in m['primitives']:
        P, J, W, I = view(p['attributes']['POSITION']), view(p['attributes']['JOINTS_0']), view(p['attributes']['WEIGHTS_0']), view(p['indices'])[:, 0]
        X = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1); _, same = np.unique(np.round(X, 4), axis=0, return_inverse=True); same = same.ravel()
        from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
        T = same[I].reshape(-1, 3); e = np.concatenate([T[:, :2], T[:, 1:]]); k = same.max() + 1
        _, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (k, k)), False); lab = lab[same]
        for i in range(lab.max() + 1):
            vs = np.flatnonzero(lab == i); lo, hi = X[vs].min(0), X[vs].max(0)
            for r, (n, j, _p, boxes) in enumerate(rules):
                if any((lo >= b_[:3]).all() and (hi <= b_[3:]).all() for b_ in boxes):
                    # Straps that also hang on another joint stay as they are, or they would tear.
                    share = np.where(np.array(names)[J[vs]] == j, W[vs], 0).sum() / W[vs].sum()
                    if share < .95 * 1.0: break
                    if W.dtype == np.float32: one = 1
                    else: one = np.iinfo(W.dtype).max
                    J[vs] = [first + r, 0, 0, 0]; W[vs] = [one, 0, 0, 0]; rigid[n] = rigid.get(n, 0) + len(vs); break
for n, *_ in rules: print(n, rigid.get(n, 0))
old = view(skin['inverseBindMatrices']).copy(); extra = []
for n, j, p, _ in rules:
    at = (p[0], p[2], -p[1]); extra.append([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -at[0], -at[1], -at[2], 1])
    parent = skin['joints'][names.index(j)]; base = np.linalg.inv(old[names.index(j)].reshape(4, 4).T); here = np.linalg.inv(base) @ np.array([*at, 1])
    turn = np.eye(4); turn[:3, :3] = np.linalg.inv(base[:3, :3]); turn[:3, 3] = here[:3]
    g['nodes'].append({'name': n, 'matrix': [float(v) for v in turn.T.ravel()]}); g['nodes'][parent].setdefault('children', []).append(len(g['nodes']) - 1); skin['joints'].append(len(g['nodes']) - 1)
all_ = np.concatenate([old, np.array(extra, np.float32)]).astype('<f4').tobytes()
bin_ = bytearray(data.tobytes())
while len(bin_) % 4: bin_.append(0)
g['bufferViews'].append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(all_)}); g['accessors'].append({'bufferView': len(g['bufferViews']) - 1, 'componentType': 5126, 'count': len(old) + len(extra), 'type': 'MAT4'})
skin['inverseBindMatrices'] = len(g['accessors']) - 1; bin_ += all_; g['buffers'][0]['byteLength'] = len(bin_)
t = json.dumps(g, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4)
open(F, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(bin_)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))
