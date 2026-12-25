# Builds the runner's right hand and forearm (the game mirrors it) from the sculpted CC0 body by Blender Studio, and writes public/art/arms.glb.
# Bones sit where human bones do: lengths after Buryanov & Kotiuk (2010), scaled to this hand. The hand keeps its relaxed rest;
# joints have no turn of their own. Next to every finger joint lies a second one that turns by half (see limbs.ts), so that knuckles
# stay round and the inside folds. Frame in here: wrist = origin, fingers +y, back of the hand +z, thumb -x.
import bpy, bmesh, math, heapq, json, os, sys
import numpy as np
from mathutils import Vector, Matrix, kdtree
from mathutils.bvhtree import BVHTree
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); TMP = os.path.join(ROOT, '.check', 'art')
bpy.ops.wm.read_factory_settings(use_empty=True)
# HAND_FILM=1: the bare hand for the rendered film, finer and without the glove, in art/build/film_arms.glb.
# HAND_GLOVE=full: the thin glove over the whole hand that the runner wears; HAND_GLOVE=1: a climbing glove without finger ends; otherwise bare.
FILM = bool(os.environ.get('HAND_FILM')); BARE = FILM or not os.environ.get('HAND_GLOVE'); FULL = not FILM and os.environ.get('HAND_GLOVE') == 'full'; SHARP = 'film_hand' if FILM else 'hand'
S = bpy.context.scene
with bpy.data.libraries.load(os.path.join(ROOT, 'art', 'source', 'human_base', 'human_base_meshes_bundle.blend')) as (a, b): b.objects = ['GEO-body_male_realistic']
body = b.objects[0]; S.collection.objects.link(body); body.location = (0, 0, 0)
def level(n):
    body.modifiers[0].levels = n; bpy.context.view_layer.update(); return body.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
SIZE = 1.12

def cut(me):
    P = np.array([v.co for v in me.vertices]); ok = (P[:, 0] < -.2) & (P[:, 2] < 1.16) & (P[:, 2] > .6)
    # Only the arm: the legs end nearer to the middle.
    mp = np.cumsum(ok) - 1; faces, uvs = [], []; uv = me.uv_layers[0].data
    for p in me.polygons:
        if all(ok[i] for i in p.vertices): faces.append([int(mp[i]) for i in p.vertices]); uvs.append([tuple(uv[l].uv) for l in p.loop_indices])
    return P[ok], faces, uvs
Pm, Fm, Um = cut(level(2)); Ph, Fh, Uh = cut(level(3))

def graph(P, F):
    adj = [set() for _ in P]
    for f in F:
        for i, j in zip(f, f[1:] + f[:1]): adj[i].add(j); adj[j].add(i)
    return [[(j, float(np.linalg.norm(P[i] - P[j]))) for j in s] for i, s in enumerate(adj)]
def walk(adj, src):
    D = np.full(len(adj), 1e9); h = [(0., s) for s in src]
    for s in src: D[s] = 0
    while h:
        d, i = heapq.heappop(h)
        if d > D[i]: continue
        for j, w in adj[i]:
            if d + w < D[j]: D[j] = d + w; heapq.heappush(h, (d + w, j))
    return D
A = graph(Pm, Fm)
# thumb, index, middle, ring, little finger
TIPS = [min(range(len(Pm)), key=lambda i: np.linalg.norm(Pm[i] - np.array(t))) for t in ((-.367, -.178, .805), (-.415, -.172, .747), (-.426, -.147, .723), (-.424, -.118, .717), (-.422, -.060, .723))]
G = np.array([walk(A, [t]) for t in TIPS])
def middle(f, d):
    s = Pm[(G[f] > d - .0022) & (G[f] < d + .0022)]; return Vector(s.mean(0))
tree = BVHTree.FromPolygons([Vector(p) for p in Pm], Fm)
# Places picked on a picture of the back of the hand (blue bands picture): the wrist, the thumb's saddle joint, the knuckles.
fw, ac, up = Vector((-0.3067, -0.3489, -0.8856)), Vector((0.1052, -0.9371, 0.3327)), Vector((0.9460, -0.0089, -0.3241))
mid = Vector((-.372, -.085, .88)).lerp(Vector((-.426, -.147, .723)), .5)
def pick(x, y, depth):
    z = -up; X = fw.cross(z).normalized(); Y = z.cross(X); at = mid + X * ((x / .644 - 500) * .23 / 1300) + Y * ((650 - y / .644) * .23 / 1300)
    a_ = tree.ray_cast(at + z * .3, -z)[0]; b_ = tree.ray_cast(at - z * .3, z)[0]; return a_.lerp(b_, depth)
wrist = pick(401, 705, .5); cmc = pick(300, 660, .62)
knuckles = [pick(272, 440, .42), pick(346, 434, .40), pick(436, 446, .42), pick(519, 474, .45)]
BONE = [(46.2, 31.6, 21.7 + 3.7), (39.8, 22.4, 15.8 + 3.8), (44.6, 26.3, 17.4 + 3.9), (41.4, 25.7, 17.3 + 4), (32.7, 18.1, 16 + 3.7)]
# The joints of ring and little finger lie a little further out than the picked places.
for i, more in ((1, .0025), (2, .0035), (3, .0055)):
    k_ = knuckles[i]; knuckles[i] = k_ + (middle(i + 1, .055) - k_).normalized() * more
chains = []
for f in range(5):
    k = 1.08 / 1000; d1 = BONE[f][2] * k + (.004 if f == 0 else .0095); d2 = (BONE[f][2] + BONE[f][1]) * k + .004
    dip, pip = middle(f, d1), middle(f, d2)
    out = (middle(f, .016) - middle(f, d1 + .008)).normalized()
    chains.append([cmc if f == 0 else knuckles[f - 1], pip, dip, dip + out * (BONE[f][2] * k + (0 if f == 0 else .003))])
# The frame of the hand: forward along the middle metacarpal, back of the hand up.
fwd = (chains[2][0] - wrist).normalized(); side = (chains[4][0] - chains[1][0]); side = (side - fwd * side.dot(fwd)).normalized(); top = side.cross(fwd)
if top.dot(-up) < 0: top = -top
R = Matrix((side, fwd, top)); T = lambda p: R @ (Vector(p) - wrist) * SIZE
print('#right handed', round(R.determinant(), 3))
Pm = np.array([T(p) for p in Pm]); Ph = np.array([T(p) for p in Ph]); chains = [[T(p) for p in c] for c in chains]; G *= SIZE
for f, c in enumerate(chains):
    a_ = [(c[i + 1] - c[i]).normalized() for i in range(3)]
    print('#', f, [[round(x * 1000, 1) for x in p] for p in c], 'lengths', [round((c[i + 1] - c[i]).length * 1000, 1) for i in range(3)], 'bends', [round(math.degrees(a_[i].angle(a_[i + 1])), 1) for i in range(2)])

# The forearm of the model leans; here it lies straight behind the hand, so that a straight wrist is really straight.
def lean():
    s = Pm[(Pm[:, 1] < -.10) & (Pm[:, 1] > -.16)]; return Vector(s.mean(0))
q = lean().rotation_difference(Vector((0, -1, 0)))
step = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1)     # a may be the larger one
soft = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(step(a, b, x))
def straight(P):
    k = 1 - soft(-.035, .02, P[:, 1]); M = np.array(q.to_matrix()); far = P @ M.T
    ang = q.angle; ax = Vector(q.axis); out = np.empty_like(P)
    for i in range(len(P)): out[i] = P[i] if k[i] == 0 else far[i] if k[i] == 1 else np.array(Matrix.Rotation(ang * k[i], 3, ax) @ Vector(P[i]))
    return out
Pm, Ph = straight(Pm), straight(Ph)
# A runner's forearm, slimmer than this strong man's, so that it fits into the sleeve.
def slim(P): Q = P.copy(); Q[:, [0, 2]] *= (1 - .21 * soft(-.045, -.12, P[:, 1]) - .09 * soft(-.12, -.17, P[:, 1]))[:, None]; return Q
Pm, Ph = slim(Pm), slim(Ph)
KEEP = -.165
def crop(P, F, U):
    ok = P[:, 1] > KEEP; mp = np.cumsum(ok) - 1; k = [i for i, f in enumerate(F) if all(ok[j] for j in f)]; return P[ok], [[int(mp[j]) for j in F[i]] for i in k], [U[i] for i in k], ok
Pm, Fm, Um, ok_ = crop(Pm, Fm, Um); G = G[:, ok_]; Ph, Fh, Uh, _ = crop(Ph, Fh, Uh)

# Skin weights.
C = [[np.array(x) for x in c] for c in chains]; unit = lambda v: v / np.linalg.norm(v)
NAIL = [unit(np.array(v)) for v in ((-.88, .1, .42), (-.12, 0, 1), (0, 0, 1), (.12, 0, 1), (.2, 0, 1))]     # which way the back of each finger faces
NAMES = ['fore', 'foreT', 'wrist', 'hand', 'p3', 'p4'] + [f'f{f}{j}{h}' for f in range(5) for j in range(3) for h in ('h', '')]
def weights(P, G):
    n = len(P); W = {k: np.zeros(n) for k in NAMES}
    # Whose skin it is: the finger whose tip is nearest over the skin, softly shared in the webs between them.
    near = np.sort(G, 0)
    share = []
    for f in range(5):
        rest = np.min(np.delete(G, f, 0), 0); wide = .030 if f == 0 else .011
        if f == 1: d = np.minimum((G[0] - G[1]) / .030, (np.min(G[2:], 0) - G[1]) / .016)
        elif f == 0: d = (rest - G[0]) / .030
        else: d = np.minimum((np.min(np.delete(G, [0, f], 0), 0) - G[f]) / .016, (G[0] - G[f]) / .030)
        share.append(soft(-1, 1, d))
    share = np.array(share); share /= np.maximum(share.sum(0), 1e-6)
    palm = 1 - np.zeros(n)
    for f in range(5):
        c = C[f]; left = share[f].copy(); part = []
        for j in range(3):
            a = unit(c[j + 1] - c[j]); before = a if j == 0 else unit(c[j] - c[j - 1]); d = unit(a + before); s = (P - c[j]) @ d
            back = NAIL[f] - d * (NAIL[f] @ d); back = unit(back); h = step(-1, 1, ((P - c[j]) @ back) / .009)   # 0 inside of the finger, 1 on its back
            if j == 0 and f == 0: lo, hi = -.016, .028
            elif j == 0: lo, hi = -.017 * h - .008 * (1 - h), .015 * h + .026 * (1 - h)
            else: r = .0105 if j == 1 else .0085; lo, hi = -r * (.55 + .45 * h), r * (.55 + .45 * h)
            u = np.clip((s - lo) / (hi - lo), 0, 1); u = u * u * (3 - 2 * u); part.append(u)
        for j in range(3):
            u = part[j]; child = np.clip(2 * u - 1, 0, 1); half = 1 - np.abs(2 * u - 1)
            on = left * 1.0; 
            W[f'f{f}{j}h'] += on * half * 1.0; 
            left = on * child
            if j < 2:
                nxt = part[j + 1]; own = 1 - np.clip(2 * nxt, 0, 1); W[f'f{f}{j}'] += left * own; left = left * (1 - own)
                # the next joint shares what is left between its half and its child
                k = nxt; c2 = np.clip(2 * k - 1, 0, 1) / np.maximum(1 - own, 1e-6); part[j + 1] = np.where(1 - own > 1e-6, .5 + .5 * c2, 0)
            else: W[f'f{f}{j}'] += left
        palm -= share[f] * np.clip(2 * soft(0, 1, step(0, 1, np.zeros(n))) , 0, 0)
    total = sum(W[k] for k in NAMES if k[0] == 'f' and k[1] in '01234'); left = np.clip(1 - total, 0, 1)
    # The wrist: forearm, half way, hand.
    u = soft(-.026, .020, P[:, 1]); fore = 1 - np.clip(2 * u, 0, 1); half = 1 - np.abs(2 * u - 1); hand = np.clip(2 * u - 1, 0, 1)
    tw = soft(-.20, -.045, P[:, 1]); W['fore'] += left * fore * (1 - tw); W['foreT'] += left * fore * tw; W['wrist'] += left * half
    # The two outer bones of the palm give way when the hand closes.
    up_ = soft(.012, .050, P[:, 1]); x = P[:, 0] - (P[:, 1] - .07) * .25; k3, k4 = soft(.010, .026, x), soft(.031, .049, x)
    W['p4'] += left * hand * up_ * k4; W['p3'] += left * hand * up_ * k3 * (1 - k4); W['hand'] += left * hand * (1 - up_ * np.maximum(k3, k4) - 0 * k4)
    M = np.array([W[k] for k in NAMES]); return M / M.sum(0)
W = weights(Pm, G)
nb = graph(Pm, Fm)
# Around the knuckles and webs the skin is loose and shares every pull; along the fingers it sits tight.
loose = np.max([1 - soft(.014, .032, np.linalg.norm(Pm - (C[f][0] + unit(C[f][1] - C[f][0]) * .014), axis=1)) for f in range(5)], 0)
for t_ in range(12):
    k_ = np.full(len(Pm), .5) if t_ < 3 else .6 * loose
    W = np.array([((1 - k_[i]) * W[:, i] + k_[i] * W[:, [j for j, _ in nb[i]]].mean(1)) if k_[i] > 0 else W[:, i] for i in range(len(Pm))]).T
order = np.argsort(-W, 0)[:4]; keep = np.zeros_like(W); np.put_along_axis(keep, order, np.take_along_axis(W, order, 0), 0); print('#lost weight', round(float((1 - keep.sum(0)).max()), 3)); W = keep / keep.sum(0)

# Joint turns as in limbs.ts. Angles in degrees: per finger spread, then the bends of its three joints beyond the rest of the model.
def rot(axis, deg): return np.array(Matrix.Rotation(math.radians(deg), 3, Vector(axis)))
def halfway(A, B):
    a, b = Matrix(A.tolist()).to_quaternion(), Matrix(B.tolist()).to_quaternion(); return np.array(a.slerp(b, .5).to_matrix())
REST = {'fore': (0, -.262, 0), 'foreT': (0, -.12, 0), 'wrist': (0, 0, 0), 'hand': (0, 0, 0), 'p3': (.012, .012, -.002), 'p4': (.020, .010, -.004)}
for f in range(5):
    for j in range(3): REST[f'f{f}{j}'] = REST[f'f{f}{j}h'] = tuple(C[f][j])
    REST[f'f{f}t'] = tuple(C[f][3])
def axes(f):
    out = []
    for j in range(3): a = unit(C[f][j + 1] - C[f][j]); out.append(unit(np.cross(NAIL[f] - a * (NAIL[f] @ a), a)))
    return out
def pose(P, spreads, bends, cup=0, wrist=(0, 0)):
    B = {k: (np.eye(3), np.array(REST[k])) for k in NAMES}
    H = rot((1, 0, 0), wrist[0]) @ rot((0, 0, 1), wrist[1]); inv = H.T
    # the hand stays, the forearm moves
    B['fore'] = B['foreT'] = (inv, None); B['wrist'] = (halfway(np.eye(3), inv), np.zeros(3))
    B['foreT'] = (inv, inv @ np.array(REST['foreT'])); B['fore'] = (inv, inv @ np.array(REST['fore']))
    for name, a in (('p3', 10), ('p4', 20)): B[name] = (rot((1, -.25, 0), -a * cup), np.array(REST[name]))
    for f in range(5):
        base = B[{3: 'p3', 4: 'p4'}.get(f, 'hand')]; key = {3: 'p3', 4: 'p4'}.get(f, 'hand')
        Q = base[0]; at = base[1] + Q @ (C[f][0] - np.array(REST[key])); ax = axes(f)
        s = spreads[f]; Q0 = Q; Q = Q @ (rot((0, 0, 1), s) if f else rot(unit(np.array(s[0])), s[1]))
        for j in range(3):
            N = Q @ rot(ax[j], bends[f][j]); B[f'f{f}{j}h'] = (halfway(Q0 if j == 0 else Q, N), at); B[f'f{f}{j}'] = (N, at)
            at = at + N @ (C[f][j + 1] - C[f][j]); Q = N; Q0 = N
    out = np.zeros_like(P)
    for i, k in enumerate(NAMES): M, t = B[k]; out += W[i][:, None] * ((P - np.array(REST[k])) @ M.T + t)
    return out

#--- picture
def srgb(r, g, b): return np.array([((c / 255 + .055) / 1.055) ** 2.4 for c in (r, g, b)])
def normals(P, F):
    N = np.zeros_like(P); Fa = np.array(F); d1, d2 = P[Fa[:, 2]] - P[Fa[:, 0]], P[Fa[:, 3]] - P[Fa[:, 1]]; c = np.cross(d1, d2)
    for k in range(4): np.add.at(N, Fa[:, k], c)
    return N / np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
def lap(P, F, V, times=1):
    Fa = np.array(F); e = np.concatenate([Fa[:, [i, (i + 1) % 4]] for i in range(4)]); cnt = np.zeros(len(P)); np.add.at(cnt, e[:, 0], 1); np.add.at(cnt, e[:, 1], 1)
    for _ in range(times):
        s = np.zeros_like(V); np.add.at(s, e[:, 0], V[e[:, 1]]); np.add.at(s, e[:, 1], V[e[:, 0]]); V = s / (cnt if V.ndim == 1 else cnt[:, None])
    return V
def wave(P, size, seed):
    # soft noise between 0 and 1
    return np.array([noise.noise(Vector(p) / size + Vector((seed, seed * 1.7, seed * .3))) for p in P]) * .5 + .5
from mathutils import noise
N = normals(Ph, Fh); kd = kdtree.KDTree(len(Pm)); [kd.insert(Vector(p), i) for i, p in enumerate(Pm)]; kd.balance()
close_ = np.array([kd.find(Vector(p))[1] for p in Ph]); Gh = G[:, close_]; whose = np.argmin(Gh, 0); far = np.min(Gh, 0)
back = N[:, 2].copy(); fine = np.zeros(len(Ph)); lines = np.zeros(len(Ph)); red = np.zeros(len(Ph)); nail = np.zeros(len(Ph)); moon = np.zeros(len(Ph)); edge = np.zeros(len(Ph)); tipred = np.zeros(len(Ph))
PLATE = [(-8.3, 5.2, -20.5, -6), (-6.1, 4.1, -10.2, -.5), (-5.7, 5.9, -12.9, -1), (-6.2, 4.3, -10.7, -.4), (-4.1, 4.2, -9.1, -.3)]
for f in range(5):
    on = (whose == f) & (far < (.075 if f else .085)); c = C[f]
    for j in ((1, 2) if f else (1, 2)):
        a = unit(unit(c[j + 1] - c[j]) + unit(c[j] - c[j - 1])); b = unit(NAIL[f] - a * (NAIL[f] @ a)); d = Ph - c[j]; s = d @ a; h = N @ b
        back = np.where(on & (np.abs(s) < .02), h, back); m = np.exp(-(s / (.0065 if j == 1 else .0042)) ** 2) * soft(.15, .75, h) * on
        lines += m * (1 if j == 1 else .6); fine = np.where(m > .02, s, fine); red = np.maximum(red, m * (.8 if j == 1 else .55))
    a = unit(c[3] - c[2]); b = unit(NAIL[f] - a * (NAIL[f] @ a)); l = np.cross(a, b); d = (Ph - c[3]) * 1000; x, y, z = d @ l, d @ a, d @ b
    x0, x1, y0, y1 = PLATE[f]; u, v = (x - (x0 + x1) / 2) / ((x1 - x0) / 2), (y - (y0 + y1) / 2) / ((y1 - y0) / 2)
    e = 1 - (np.abs(u) ** 3.2 + np.abs(v) ** 3.2) ** (1 / 3.2); in_ = on & (z > -1.5) & (far < .035)
    nail = np.where(in_, np.maximum(nail, soft(-.03, .05, e)), nail); moon = np.where(in_, soft(.12, -.05, u * u * .35 + (v + .72)), moon) * 1.0 if False else np.where(in_, 1 - soft(-.05, .12, v + .70 + u * u * .4), moon)
    edge = np.where(in_, soft(.80, .90, v), edge); back = np.where(on & (far < .03), N @ b, back)
    tipred = np.maximum(tipred, on * (1 - soft(.006, .024, far)) * (1 - soft(-.3, .5, N @ b)))
for f in range(1, 5): d = np.linalg.norm((Ph - C[f][0] - np.array((0, .002, .010))) * np.array((1, .9, .5)), axis=1); red = np.maximum(red, .75 * np.exp(-(d / .011) ** 2) * soft(0, .5, N[:, 2]))
# Veins: the net every hand has on its back, a little different on everybody.
VEINS = [[(-9, -235), (-7, -120), (-4, -60), (-3, -14), (-12, 28), (-13, 58), (-11, 84)], [(-3, -14), (10, 22), (15, 52), (13, 80)], [(10, 22), (27, 44), (38, 66)], [(18, -235), (15, -130), (3, -78), (-4, -60)], [(-12, 28), (3, 47), (15, 52)], [(27, 44), (24, 62), (13, 76)]]
vein = np.zeros(len(Ph))
for line in VEINS:
    pts = []
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        for k in np.linspace(0, 1, 14): pts.append((x0 + (x1 - x0) * k + 2.2 * math.sin((y0 + (y1 - y0) * k) * .21 + len(line)), y0 + (y1 - y0) * k))
    pts = np.array(pts) / 1000; d = np.min(np.linalg.norm(Ph[:, None, :2] - pts[None], axis=2), 1); vein = np.maximum(vein, np.exp(-(d / .0019) ** 2) * soft(.35, .8, N[:, 2]))
vein *= .55 + .45 * wave(Ph, .03, 3)
cav = np.einsum('ij,ij->i', lap(Ph, Fh, Ph, 1) - Ph, N) * 1000; cav = lap(Ph, Fh, cav, 1); cav -= .8 * np.clip(lap(Ph, Fh, cav, 30), 0, None); crease = np.clip(cav / .05, 0, 1); ridge = np.clip(-cav / .05, 0, 1)
palm = 1 - soft(-.35, .35, lap(Ph, Fh, back, 6))
big, mid_, small = wave(Ph, .035, 1), wave(Ph, .011, 5), wave(Ph, .0035, 9)
col = np.tile(srgb(200, 145, 114), (len(Ph), 1)); mixin = lambda col, to, k: col + (to - col) * np.clip(k, 0, 1)[:, None]
col = mixin(col, srgb(216, 160, 136), palm * .85)
col = mixin(col, srgb(184, 126, 96), (big - .35) * .7 * (1 - palm)); col = mixin(col, srgb(212, 142, 118), (mid_ - .45) * .7)
col = mixin(col, srgb(168, 98, 80), red * .75); col = mixin(col, srgb(204, 124, 108), tipred * .6 + palm * np.clip(mid_ - .5, 0, 1) * .7)
col = mixin(col, srgb(146, 128, 118), vein * .30); col = mixin(col, srgb(120, 66, 52), crease * .34); col = mixin(col, srgb(208, 164, 142), ridge * .22)
col = mixin(col, srgb(92, 66, 52), np.clip(crease * .3 + red * .25 + .12 * tipred, 0, 1) * np.clip(small * 1.6 - .5, 0, 1) * .22)     # dust and dirt in the folds of somebody who climbs walls
col *= (.93 + .14 * small)[:, None]
rim = np.clip(nail * (1 - nail) * 4, 0, 1)
col = mixin(col, srgb(206, 154, 140), nail); col = mixin(col, srgb(222, 190, 178), nail * moon * .7); col = mixin(col, srgb(214, 200, 184), nail * edge); col = mixin(col, srgb(120, 74, 62), rim * .55)
rough = .52 + .10 * red + .05 * palm + .10 * (small - .5) + .08 * crease; rough = rough * (1 - nail) + (.27 + .1 * small) * nail
# A glove without finger ends, as climbers and soldiers wear it: knit on the back, suede in the palm, pads over the knuckles, a strap at the wrist.
CUTS = [(C[f][1] - unit(C[f][1] - C[f][0]) * .006, unit(C[f][1] - C[f][0])) if f else (C[0][1] + (C[0][2] - C[0][1]) * .62, unit(C[0][2] - C[0][1])) for f in range(5)]; CUFF = -.150 if FULL else -.040; THICKNESS = .0011 if FULL else .0015
def inside(P, whose_):
    d = P[:, 1] - CUFF
    if FULL: return d
    for f, (at, a) in enumerate(CUTS): d = np.where(whose_ == f, np.minimum(d, -((P - at) @ a)), d)
    return d
def pads(P, N):
    out = np.zeros(len(P))
    for f in range(1, 5):
        a = unit(C[f][1] - C[f][0]); b = unit(NAIL[f] - a * (NAIL[f] @ a)); l = np.cross(a, b); d = P - C[f][0]
        e = (np.abs(d @ l / .0100) ** 3 + np.abs((d @ a + .001) / .0135) ** 3) ** (1 / 3); out = np.maximum(out, soft(1.06, .74, e) * soft(.1, .5, N @ b))
    return out
# Cloth goes straight over nails, veins and small folds of the skin.
def smooth_under(P, F):
    Q = lap(P, F, P, 7); return Q + normals(Q, F) * np.clip(np.einsum('ij,ij->i', P - Q, normals(Q, F)), 0, .0006).mean()
if FULL:
    SM = smooth_under(Ph, Fh); lift = SM - Ph; Ph = SM; N = normals(Ph, Fh); vein *= 0; rim_off = True
gd = inside(Ph, whose); pad = pads(Ph, N)
if BARE: gd, pad = np.full(len(Ph), -1.0), np.zeros(len(Ph))
smooth_back = lap(Ph, Fh, back, 5)
Fa_ = np.array(Fh); Ed = np.concatenate([Fa_[:, [i, (i + 1) % 4]] for i in range(4)]); grad = np.zeros(len(Ph)); g_ = np.abs(smooth_back[Ed[:, 0]] - smooth_back[Ed[:, 1]]) / np.maximum(np.linalg.norm(Ph[Ed[:, 0]] - Ph[Ed[:, 1]], axis=1), 1e-6)
np.maximum.at(grad, Ed[:, 0], g_); np.maximum.at(grad, Ed[:, 1], g_); grad = lap(Ph, Fh, grad, 6); seam = (smooth_back + .02) / np.maximum(grad, 25)
arc = np.arctan2(Ph[:, 0], Ph[:, 2]) * .028
for f in range(5):
    c = C[f]; a = CUTS[f][1]; b = unit(NAIL[f] - a * (NAIL[f] @ a)); l = np.cross(a, b); d = Ph - CUTS[f][0]; arc = np.where((whose == f) & (np.abs(d @ a) < .02), np.arctan2(d @ l, d @ b) * .0095, arc)
isback = soft(-.0004, .0004, seam)
if FULL:
    # Thumb, index and middle finger have a smooth leather pad at the end, to feel and to touch screens.
    tippad = np.zeros(len(Ph))
    for f in range(5):
        a = unit(C[f][3] - C[f][2]); b = unit(NAIL[f] - a * (NAIL[f] @ a)); d = Ph - C[f][3]; tippad = np.maximum(tippad, (whose == f) * soft(-.0225, -.0195, d @ a) * soft(.25, -.05, N @ b))
gcol = mixin(np.tile(srgb(47, 46, 46), (len(Ph), 1)), srgb(74, 79, 86), isback); gcol = mixin(gcol, srgb(33, 34, 37), pad)
gcol = mixin(gcol, srgb(112, 104, 94), np.clip(mid_ - .45, 0, 1) * np.clip(small * 1.5 - .4, 0, 1) * .55 + ridge * .10); gcol *= (.86 + .28 * big)[:, None]
if FULL:
    # Grey cloth on the back, worn brown leather inside, round the fingers and over the knuckles; under the glove a thin sleeve of its own.
    hide = np.clip(1 - isback + soft(.055, .075, far) * 0 + soft(.052, .044, far) * (whose > 0) + (whose == 0) * soft(.075, .065, far), 0, 1); arm_ = soft(-.046, -.0475, Ph[:, 1]); rubbed = np.clip(mid_ - .42, 0, 1) * np.clip(small * 1.6 - .4, 0, 1)
    gcol = mixin(np.tile(srgb(92, 95, 99), (len(Ph), 1)), srgb(118, 82, 56), hide); gcol = mixin(gcol, srgb(66, 47, 35), pad * .9); gcol = mixin(gcol, srgb(72, 50, 36), tippad * .8)
    gcol = mixin(gcol, srgb(168, 128, 94), (rubbed * 1.1 + ridge * .22 + pad * soft(.45, .8, mid_) * .5) * np.maximum(hide, pad)); gcol = mixin(gcol, srgb(58, 42, 32), crease * .45 * hide); gcol = mixin(gcol, srgb(52, 54, 57), rubbed * .5 * (1 - hide))
    gcol = mixin(gcol, srgb(58, 63, 71) * (.75 + .5 * (np.sin(Ph[:, 1] * 6.28318 / .0052) * .5 + .5))[:, None], arm_); gcol *= (.84 + .32 * big)[:, None]
grough = .86 * isback + .70 * (1 - isback); grough = grough * (1 - pad) + .46 * pad + .12 * (mid_ - .5)
if FULL: grough = .86 * (1 - hide) + .58 * hide; grough = grough * (1 - pad) + .50 * pad + .22 * (mid_ - .5) + .1 * (small - .5); grough = grough * (1 - arm_) + .9 * arm_
wrinkle = (wave(Ph * np.array((1, 2.6, 1)), .022, 12) - .5) * (.35 + .65 * np.exp(-((Ph[:, 1] + .004) / .022) ** 2))
if FULL: wrinkle = wrinkle * (1 - arm_) + (wave(Ph * np.array((1, 3.4, 1)), .03, 4) - .5) * 1.5 * arm_ - .75 * arm_
Pv = Ph + N * ((.00055 * vein - .00012 * rim) * (gd < 0) + soft(-.0001, .0003, gd) * (THICKNESS + .0012 * pad + .0011 * wrinkle))[:, None]
hi = bpy.data.meshes.new('hi'); hi.from_pydata([Vector(p) for p in Pv], [], Fh); hi.shade_smooth(); hio = bpy.data.objects.new('hi', hi); S.collection.objects.link(hio)
def put(name, v, kind='FLOAT'):
    a_ = hi.attributes.new(name, kind, 'POINT'); (a_.data.foreach_set('value', np.asarray(v, 'f')) if kind == 'FLOAT' else a_.data.foreach_set('color', np.concatenate([v, np.ones((len(v), 1))], 1).astype('f').ravel()))
put('col', np.clip(col, 0, 1), 'FLOAT_COLOR'); put('rough', rough); put('lines', np.clip(lines, 0, 1)); put('along', fine); put('skin', (1 - nail) * (1 - .4 * palm)); put('nail', nail)
put('gcol', np.clip(gcol, 0, 1), 'FLOAT_COLOR'); put('grough', grough); put('gd', gd * 1000); put('seam', np.clip(seam * 1000, -20, 20)); put('pad', pad); put('arc', arc * 1000); put('isback', isback)
mt = bpy.data.materials.new('hi'); mt.use_nodes = True; nt = mt.node_tree; nt.nodes.clear(); L = nt.links.new
def node(kind, **k):
    n = nt.nodes.new(kind); [setattr(n, a, b) for a, b in k.items()]; return n
def attr(name): return node('ShaderNodeAttribute', attribute_name=name)
def calc(op, a, b=None, c=None):
    n = node('ShaderNodeMath', operation=op)
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: L(v, n.inputs[i])
    return n.outputs[0]
geo_ = node('ShaderNodeNewGeometry').outputs['Position']
cell = node('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'); cell.inputs['Scale'].default_value = 950; L(geo_, cell.inputs['Vector'])
cell2 = node('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'); cell2.inputs['Scale'].default_value = 430; L(geo_, cell2.inputs['Vector'])
wob = node('ShaderNodeTexNoise'); wob.inputs['Scale'].default_value = 260; L(geo_, wob.inputs['Vector'])
bent = calc('SINE', calc('ADD', calc('MULTIPLY', attr('along').outputs['Fac'], 4300), calc('MULTIPLY', wob.outputs[0], 9))); groove = calc('POWER', calc('ADD', calc('MULTIPLY', bent, .5), .5), .45)
sk = attr('skin').outputs['Fac']; height = calc('MULTIPLY', calc('ADD', calc('MULTIPLY', calc('MINIMUM', calc('MULTIPLY', cell.outputs['Distance'], 5), 1), .000026), calc('MULTIPLY', calc('MINIMUM', calc('MULTIPLY', cell2.outputs['Distance'], 5), 1), .000034)), sk)
height = calc('ADD', height, calc('MULTIPLY', calc('MULTIPLY', groove, attr('lines').outputs['Fac']), .00034))
# The glove, in millimetres.
fac = lambda n: attr(n).outputs['Fac']
def band(v, at, wide): return calc('MAXIMUM', calc('SUBTRACT', 1, calc('DIVIDE', calc('ABSOLUTE', calc('SUBTRACT', v, at)), wide)), 0)
def over(v, at, soft_=.12): return calc('MINIMUM', calc('MAXIMUM', calc('DIVIDE', calc('SUBTRACT', v, at), soft_), 0), 1)
xyz = node('ShaderNodeSeparateXYZ'); L(geo_, xyz.inputs[0]); mm = [calc('MULTIPLY', xyz.outputs[i], 1000) for i in range(3)]
gdn, seamn, padn, arcn = fac('gd'), fac('seam'), fac('pad'), fac('arc'); on_glove = over(gdn, 0, .1)
wave_ = lambda v, period: calc('SINE', calc('MULTIPLY', v, 6.28318 / period))
strap = calc('MULTIPLY', over(mm[1], -34), calc('SUBTRACT', 1, over(mm[1], -13)))
tab = calc('MULTIPLY', strap, calc('MULTIPLY', calc('MULTIPLY', over(mm[0], -7), calc('SUBTRACT', 1, over(mm[0], 7))), over(mm[2], 0)))
plain = calc('SUBTRACT', 1, strap)
knit = calc('MULTIPLY', calc('MULTIPLY', wave_(calc('ADD', mm[0], calc('MULTIPLY', mm[1], .5)), 1.5), wave_(calc('SUBTRACT', mm[1], calc('MULTIPLY', mm[0], .5)), 1.5)), .00007)
suede = calc('MULTIPLY', calc('MINIMUM', calc('MULTIPLY', cell2.outputs['Distance'], 4), 1), .00012)
body_h = calc('ADD', calc('MULTIPLY', knit, calc('MULTIPLY', fac('isback'), calc('SUBTRACT', 1, padn))), calc('MULTIPLY', suede, calc('SUBTRACT', 1, fac('isback'))))
near_end = calc('MULTIPLY', calc('SUBTRACT', 1, over(gdn, 12)), plain)
hem = calc('MULTIPLY', calc('SUBTRACT', 1, over(gdn, 4.2, .35)), .00045)
dash_a = over(wave_(arcn, 2.6), -.25, .35); dash_y = over(wave_(mm[1], 2.8), -.25, .35)
thread = calc('MAXIMUM', calc('MULTIPLY', band(gdn, 3.1, .55), dash_a), calc('MULTIPLY', calc('MULTIPLY', band(calc('ABSOLUTE', seamn), 1.9, .5), dash_y), over(gdn, 5)))
groove_g = calc('MULTIPLY', calc('MULTIPLY', band(seamn, 0, .7), over(gdn, 4.4)), .0006)
edge_pad = calc('MULTIPLY', band(padn, .3, .28), .0004)
webbing = calc('ADD', .0011, calc('MULTIPLY', wave_(mm[1], 1.7), .00013))
glove_h = calc('SUBTRACT', calc('ADD', calc('ADD', body_h, hem), calc('MULTIPLY', thread, .00035)), calc('ADD', groove_g, edge_pad))
glove_h = calc('ADD', calc('MULTIPLY', glove_h, plain), calc('MULTIPLY', webbing, strap)); glove_h = calc('ADD', glove_h, calc('MULTIPLY', tab, .0007))
height = calc('ADD', calc('MULTIPLY', height, calc('SUBTRACT', 1, on_glove)), calc('MULTIPLY', glove_h, on_glove))
bump = node('ShaderNodeBump'); bump.inputs['Strength'].default_value = 1; bump.inputs['Distance'].default_value = 1; L(height, bump.inputs['Height'])
bs = node('ShaderNodeBsdfDiffuse'); L(bump.outputs[0], bs.inputs['Normal']); em = node('ShaderNodeEmission'); out_ = node('ShaderNodeOutputMaterial')
dark = node('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); L(attr('col').outputs['Color'], dark.inputs[6]); L(calc('ADD', 1, calc('MULTIPLY', calc('MULTIPLY', calc('SUBTRACT', groove, 1), attr('lines').outputs['Fac']), .42)), dark.inputs[7]); dark.inputs[0].default_value = 1
def blend(a, b, k, mode='MIX'):
    n = node('ShaderNodeMix', data_type='RGBA', blend_type=mode)
    for i, v in ((6, a), (7, b)):
        if isinstance(v, np.ndarray): n.inputs[i].default_value = (*v, 1)
        else: L(v, n.inputs[i])
    if isinstance(k, (int, float)): n.inputs[0].default_value = k
    else: L(k, n.inputs[0])
    return n.outputs[2]
cloth = blend(attr('gcol').outputs['Color'], srgb(20, 20, 22), calc('MULTIPLY', calc('MAXIMUM', calc('MULTIPLY', band(seamn, 0, .9), over(gdn, 4.4)), band(padn, .3, .3)), .7))
cloth = blend(cloth, srgb(30, 31, 34), calc('MULTIPLY', calc('SUBTRACT', 1, over(gdn, 4.2, .35)), .55)); cloth = blend(cloth, srgb(70, 71, 76) if FULL else srgb(150, 58, 40), calc('MULTIPLY', thread, .85))
cloth = blend(cloth, srgb(27, 28, 31), strap); cloth = blend(cloth, srgb(92, 20, 15) if FULL else srgb(168, 34, 20), tab)
cloth = blend(cloth, srgb(10, 10, 11), calc('MULTIPLY', calc('MAXIMUM', band(mm[1], -34, .8), band(mm[1], -13, .8)), .7))
final = blend(dark.outputs[2], cloth, on_glove)
shine = calc('ADD', calc('MULTIPLY', attr('rough').outputs['Fac'], calc('SUBTRACT', 1, on_glove)), calc('MULTIPLY', calc('ADD', calc('MULTIPLY', fac('grough'), calc('SUBTRACT', 1, tab)), calc('MULTIPLY', tab, .5)), on_glove))
# Blue tells the game what is living skin and what is glove.
packed = node('ShaderNodeCombineColor'); L(shine, packed.inputs[1]); L(calc('SUBTRACT', 1, on_glove), packed.inputs[2])
hi.materials.append(mt)

# The mesh for the game, with its own texture layout.
if FILM:
    # The film shows every fold: the finest mesh, with the weights of the coarse one spread over it.
    W2 = np.zeros((len(NAMES), len(Ph)))
    for i, p_ in enumerate(Ph):
        got = kd.find_n(Vector(p_), 4); k_ = np.array([1 / (g_[2] + 1e-5) ** 2 for g_ in got]); W2[:, i] = (W[:, [g_[1] for g_ in got]] * k_).sum(1) / k_.sum()
    W2 = np.array([lap(Ph, Fh, w_, 2) for w_ in W2]); W2[W2 < .004] = 0; W = W2 / W2.sum(0); Pm, Fm, Um = Ph, Fh, Uh
lo = bpy.data.meshes.new('arm'); lo.from_pydata([Vector(p) for p in Pm], [], Fm); lo.shade_smooth(); arm = bpy.data.objects.new('arm', lo); S.collection.objects.link(arm)
# (the glove for the whole hand keeps the way the skin is laid out)
uvl = lo.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', np.array([q for f in Um for q in f], 'f').ravel())
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.008, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
for i, k in enumerate(NAMES):
    g_ = arm.vertex_groups.new(name=k)
    for v in np.nonzero(W[i] > 1e-4)[0]: g_.add([int(v)], float(W[i][v]), 'REPLACE')
if FULL:
    kq = kdtree.KDTree(len(Ph)); [kq.insert(Vector(p - l_), i) for i, (p, l_) in enumerate(zip(Ph, lift))]; kq.balance()
    near_ = np.array([kq.find(Vector(p))[1] for p in Pm]); out_m = Pm + lift[near_] + N[near_] * (THICKNESS + .0012 * pad[near_])[:, None]
    for v, p in zip(lo.vertices, out_m): v.co = Vector(p)
# The glove is cloth of its own over the hand: cut out along clean lines, lifted off the skin, with a hem that turns back down to it.
if not BARE and not FULL:
    bm = bmesh.new(); bm.from_mesh(lo); uvb = bm.loops.layers.uv.active
    def owner(p): return int(np.argmin(Gh[:, kdh.find(p)[1]]))
    kdh = kdtree.KDTree(len(Ph)); [kdh.insert(Vector(p), i) for i, p in enumerate(Ph)]; kdh.balance()
    own = {v: owner(v.co) for v in bm.verts}
    for f, (at, a) in enumerate(CUTS):
        fs = [q_ for q_ in bm.faces if all(own.get(v, -1) == f and (v.co - Vector(at)).length < .03 and abs((v.co - Vector(at)).dot(Vector(a))) < .012 for v in q_.verts)]
        r_ = bmesh.ops.bisect_plane(bm, geom=fs + list({e for q_ in fs for e in q_.edges}) + list({v for q_ in fs for v in q_.verts}), plane_co=Vector(at), plane_no=Vector(a), dist=1e-5)
        for v in bm.verts:
            if v not in own: own[v] = f
    bmesh.ops.bisect_plane(bm, geom=bm.faces[:] + bm.edges[:] + bm.verts[:], plane_co=(0, CUFF, 0), plane_no=(0, 1, 0), dist=1e-5)
    bm.normal_update(); cen = np.array([q_.calc_center_median() for q_ in bm.faces]); isg = inside(cen, np.array([owner(q_.calc_center_median()) for q_ in bm.faces])) > 0
    old_n = {v: v.normal.copy() for v in bm.verts}; faces_ = [q_ for q_, k in zip(bm.faces, isg) if k]
    gone = bmesh.ops.split(bm, geom=faces_ + list({e for q_ in faces_ for e in q_.edges}) + list({v for q_ in faces_ for v in q_.verts}))
    gf = [x for x in gone['geom'] if isinstance(x, bmesh.types.BMFace)]; gv = list({v for q_ in gf for v in q_.verts}); at_ = np.array([v.co for v in gv]); nk = [N[kdh.find(v.co)[1]] for v in gv]; up_n = np.array(nk)
    border = [e for e in {e for q_ in gf for e in q_.edges} if len([q_ for q_ in e.link_faces]) == 1]; skin_at = {v: v.co.copy() for v in gv}
    border = [e for e in border if e.verts[0].co.y > KEEP + .01]
    off = THICKNESS + .0012 * pads(at_, up_n)
    for v, n_, o_ in zip(gv, nk, off): v.co += Vector(n_) * float(o_)
    uv_of = {}
    for q_ in gf:
        for l_ in q_.loops: uv_of.setdefault(l_.vert, l_[uvb].uv.copy())
    pairs = {v: None for e in border for v in e.verts}; ex = bmesh.ops.extrude_edge_only(bm, edges=border)['geom']; nv = [x for x in ex if isinstance(x, bmesh.types.BMVert)]
    src = list(pairs); ks = kdtree.KDTree(len(src)); [ks.insert(v.co, i) for i, v in enumerate(src)]; ks.balance(); under = {}
    for v in nv: o_ = src[ks.find(v.co)[1]]; under[v] = o_
    for v, o_ in under.items(): v.co = skin_at[o_] - (o_.co - skin_at[o_]) * .3; uv_of[v] = uv_of[o_]
    for q_ in {q_ for v in nv for q_ in v.link_faces}:
        q_.smooth = True
        for l_ in q_.loops: l_[uvb].uv = uv_of[l_.vert]
    print('#glove', len(gf), 'faces, hem', len(border)); bm.to_mesh(lo); bm.free()
SIDE = int(os.environ.get('HAND_SIDE', 2048)); gm = bpy.data.materials.new('skin'); gm.use_nodes = True; gn = gm.node_tree; lo.materials.append(gm)
bsdf = next(n for n in gn.nodes if n.type == 'BSDF_PRINCIPLED')
def image(name, data): im = bpy.data.images.new(name, SIDE, SIDE, alpha=False, float_buffer=False); im.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; t = gn.nodes.new('ShaderNodeTexImage'); t.image = im; return im, t
ims = {k: image(k, k != 'color') for k in ('color', 'normal', 'rough')}
S.render.engine = 'CYCLES'; S.cycles.samples = 8; S.cycles.device = 'CPU'; S.render.bake.use_selected_to_active = True; S.render.bake.cage_extrusion = .0025; S.render.bake.max_ray_distance = .006; S.render.bake.margin = 12
hio.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm; body.hide_render = True
def bake(name, kind, source=None):
    for l_ in list(out_.inputs['Surface'].links): nt.links.remove(l_)
    if source is not None:
        for l_ in list(em.inputs[0].links): nt.links.remove(l_)
        L(source, em.inputs[0]); L(em.outputs[0], out_.inputs['Surface'])
    else: L(bs.outputs[0], out_.inputs['Surface'])
    gn.nodes.active = ims[name][1]; bpy.ops.object.bake(type=kind); ims[name][0].pack()
    ims[name][0].filepath_raw = os.path.join(TMP, f'{SHARP}_{name}.png'); ims[name][0].file_format = 'PNG'; ims[name][0].save()
bake('color', 'EMIT', final); bake('rough', 'EMIT', packed.outputs[0]); bake('normal', 'NORMAL')
gn.links.new(ims['color'][1].outputs[0], bsdf.inputs['Base Color'])
nm = gn.nodes.new('ShaderNodeNormalMap'); gn.links.new(ims['normal'][1].outputs[0], nm.inputs['Color']); gn.links.new(nm.outputs[0], bsdf.inputs['Normal'])
sep = gn.nodes.new('ShaderNodeSeparateColor'); gn.links.new(ims['rough'][1].outputs[0], sep.inputs[0]); gn.links.new(sep.outputs['Green'], bsdf.inputs['Roughness']); gn.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

# Skeleton without turns, weights, and out.
ad = bpy.data.armatures.new('skeleton'); ao = bpy.data.objects.new('skeleton', ad); S.collection.objects.link(ao); bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
REST['upper'] = (0, -.593, 0)
for n_ in ['upper'] + NAMES + [f'f{f}t' for f in range(5)]: e_ = ad.edit_bones.new(n_); e_.head = Vector(REST[n_]); e_.tail = e_.head + Vector((0, .02, 0)); e_.roll = 0
bpy.ops.object.mode_set(mode='OBJECT')
arm.parent = ao; md = arm.modifiers.new('a', 'ARMATURE'); md.object = ao
bpy.ops.object.select_all(action='DESELECT'); ao.select_set(True); arm.select_set(True)
OUT = os.environ.get('HAND_OUT') or os.path.join(ROOT, 'art', 'build', 'film_arms.glb') if FILM or os.environ.get('HAND_OUT') else os.path.join(ROOT, 'public', 'art', 'arms.glb')
extra = {'back': [[float(x) for x in n_] for n_ in NAIL]}
ao['back'] = json.dumps(extra['back'])
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_image_format='JPEG', export_image_quality=97 if FILM else 93, export_yup=True, export_animations=False, export_skins=True, export_tangents=False)
print('#arms.glb', round(os.path.getsize(OUT) / 1e6, 2), 'MB', len(lo.vertices), 'verts')
r = lambda y: np.linalg.norm(Pm[np.abs(Pm[:, 1] - y) < .004][:, [0, 2]] - Pm[np.abs(Pm[:, 1] - y) < .004][:, [0, 2]].mean(0), axis=1).max()
print('#forearm half width', {y: round(float(r(y)) * 1000, 1) for y in (-.03, -.06, -.09, -.12, -.15)})
# How thick everything is, for the fingers that close round things (THICK, PALM in grasp.ts).
for f in range(5):
    row = []
    for j in range(3):
        a = unit(C[f][j + 1] - C[f][j]); b_ = unit(NAIL[f] - a * (NAIL[f] @ a)); on = Gh[f] == np.min(Gh, 0); d = Ph - C[f][j]; t = d @ a / np.linalg.norm(C[f][j + 1] - C[f][j]); m = on & (t > .55) & (t < .95) & (N @ b_ < -.8); row.append(round(float(np.percentile(-(d @ b_)[m], 60)), 4) if m.any() else None)
    print('#thick', f, row)
print('#palm', {y: round(float(np.median(-Ph[(np.abs(Ph[:, 1] - y) < .003) & (np.abs(Ph[:, 0] - .012) < .018) & (N[:, 2] < -.6)][:, 2])) * 1000, 1) for y in (.05, .06, .07, .078, .085, .092, .10)})
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(TMP, SHARP + '.blend'))
