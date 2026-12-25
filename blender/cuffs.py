"""Centres the cuffs of public/art/suit.glb round the axis of the forearm and makes them wide enough that the arm can turn in them.
Run after blender/suit.py:  python blender/cuffs.py [look]      (`look` only measures)"""
import json, struct, sys, numpy as np
P = 'D:/Vinul/Game/public/art/suit.glb'; WIDE, LONG = .043, .085   # least inner radius at the cuff; how far up the sleeve it fades out
b = bytearray(open(P, 'rb').read()); n = struct.unpack('<I', b[12:16])[0]; J = json.loads(b[20:20 + n]); o = 20 + n + 8; pr = J['meshes'][0]['primitives'][0]['attributes']
def view(name, size, kind):
    a = J['accessors'][pr[name]]; v = J['bufferViews'][a['bufferView']]; assert 'byteStride' not in v or v['byteStride'] == size * np.dtype(kind).itemsize
    return np.frombuffer(b, kind, a['count'] * size, o + v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, size)
X = view('POSITION', 3, '<f4'); sk = J['skins'][0]; at = {J['nodes'][j]['name']: np.array(J['nodes'][j]['translation']) for j in sk['joints']}
for s in (1, -1):
    S = 'R' if s > 0 else 'L'; e = at['fore' + S]; d = np.array([.8 * s, -.49, -.35]); d /= np.linalg.norm(d); r = X - e; t = r @ d; q = r - t[:, None] * d; R = np.linalg.norm(q, axis=1); arm = (t > -.05) & (R < .14) & (X[:, 0] * s > .3); end = t[arm].max()
    u = np.cross(d, [0, 1, 0]); u /= np.linalg.norm(u); w = np.cross(d, u); A = np.stack([q @ u, q @ w], 1)
    def rings(tag):
        for k in np.arange(0, .12, .02):
            m = arm & (abs(t - (end - k)) < .006); rr = np.linalg.norm(A[m], axis=1); c = (A[m].max(0) + A[m].min(0)) / 2; print(tag, S, f'{k:.2f} from the cuff:', m.sum(), 'middle', c.round(3), 'radius', rr.min().round(3), rr.max().round(3))
    rings('was')
    if 'look' in sys.argv: continue
    k = np.clip(1 - (end - t) / LONG, 0, 1); k = k * k * (3 - 2 * k) * arm; m = arm & (end - t < .03); mid = (A[m].max(0) + A[m].min(0)) / 2
    A = A - mid * k[:, None]; rr = np.linalg.norm(A, axis=1); small = arm & (end - t < .03); least = np.percentile(rr[small], 2); grow = max(0, WIDE - least); A = A + A / np.maximum(rr, 1e-4)[:, None] * (grow * k)[:, None]
    rings('now'); N = e + t[:, None] * d + A[:, :1] * u + A[:, 1:] * w; X[arm] = N[arm].astype('<f4')
if 'look' not in sys.argv:
    a = J['accessors'][pr['POSITION']]; print('bounds', a['min'], X.min(0), a['max'], X.max(0)); assert (X.min(0) >= np.array(a['min']) - .02).all() and (X.max(0) <= np.array(a['max']) + .03).all(); open(P, 'wb').write(b)
