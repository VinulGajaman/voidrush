# The guard who runs after the player: "Modern Soldier" by Blue-Spirit (CC BY), turned into futuristic security staff.
# Knife, shells and magazine go; every texture moves onto one sheet; armour plates are grown over the body by shooting rays
# at it, so they fit; then all of it hangs on a skeleton whose joints sit where the joints of the body are.
# Run: blender -b --python blender/guard.py        Axes here: x right, y forward, z up, feet at 0.
import bpy, bmesh, math, os, sys, numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SRC = os.path.join(ROOT, 'art', 'source', 'guard', 'modern_soldier.glb'); OUT = os.path.join(ROOT, 'public', 'art', 'guard.glb')
bpy.ops.wm.read_factory_settings(use_empty=True); C = bpy.context; bpy.ops.import_scene.gltf(filepath=SRC)
smooth = lambda a, b, v: (lambda k: k * k * (3 - 2 * k))(min(1, max(0, (v - a) / (b - a))))

# ---- the joints ----
J = {'pelvis': (0, 0, .95), 'belly': (0, -.005, 1.07), 'chest': (0, -.005, 1.24), 'neck': (0, -.035, 1.535), 'head': (0, -.005, 1.625)}
for s, S in ((1, 'R'), (-1, 'L')):
    J |= {'clav' + S: (.035 * s, -.02, 1.485), 'upper' + S: (.178 * s, -.032, 1.462), 'fore' + S: (.345 * s, -.008, 1.212), 'hand' + S: (.458 * s, .128, 1.083), 'fing' + S: (.489 * s, .168, 1.005), 'tips' + S: (.503 * s, .186, .965),
          'thigh' + S: (.098 * s, 0, .925), 'shin' + S: (.135 * s, .028, .512), 'foot' + S: (.156 * s, -.006, .098), 'toe' + S: (.17 * s, .118, .03)}
def broad(p):
    """He is built wider than the model: chest and shoulders grow, waist and head stay."""
    k = smooth(1.08, 1.36, p.z) * (1 - smooth(1.5, 1.585, p.z)); q = p.copy(); q.x *= 1 + .085 * k * (1 if abs(p.x) < .19 else .19 / abs(p.x)); q.y = -.02 + (p.y + .02) * (1 + .07 * k * (1 if abs(p.x) < .19 else 0)); return q
J = {k: broad(Vector(v)) for k, v in J.items()}; TIP = {S: Vector((.512 * s, .2, .915)) for s, S in ((1, 'R'), (-1, 'L'))}
PARENT = {'belly': 'pelvis', 'chest': 'belly', 'neck': 'chest', 'head': 'neck'}
for S in 'RL': PARENT |= {'clav' + S: 'chest', 'upper' + S: 'clav' + S, 'fore' + S: 'upper' + S, 'hand' + S: 'fore' + S, 'fing' + S: 'hand' + S, 'tips' + S: 'fing' + S, 'thigh' + S: 'pelvis', 'shin' + S: 'thigh' + S, 'foot' + S: 'shin' + S, 'toe' + S: 'foot' + S}
BONES = list(J); IX = {n: i for i, n in enumerate(BONES)}

# ---- the parts that stay, how finely they are drawn, and where their texture goes on the sheet of 2048 dots ----
KEEP = {'Uniform': .75, 'Shoes': .1, 'Vest': .8, 'Helmet': .42, 'Belt': .16, 'Gloves': .7, 'Belt_Lock': .3, 'Face': .16, 'Pouch': .3, 'Holster': .16, 'Eyes': .4, 'Glasses': 1}
CELL = {'Uniform': (0, 0, 1024), 'Shoes': (1024, 0, 512), 'Vest': (1536, 0, 512), 'Helmet': (1024, 512, 512), 'Belt': (1536, 512, 512), 'Gloves': (0, 1024, 512), 'Belt_Lock': (512, 1024, 512), 'Face': (1024, 1024, 512),
        'Pouch': (1536, 1024, 512), 'Holster': (0, 1536, 512), 'Eyes': (512, 1536, 256), 'Glasses': (768, 1536, 256)}
SIZE = 2048; sheet = {k: np.zeros((SIZE, SIZE, 3), np.float32) for k in ('color', 'normal', 'orm')}; sheet['normal'][...] = (.5, .5, 1)
def image(name, size):
    im = bpy.data.images.get(name + '.png') or bpy.data.images.get(name)
    if not im: return None
    im = im.copy(); im.scale(size, size); a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(size, size, 4)[..., :3]
for name, (x, y, n) in CELL.items():
    mat = bpy.data.materials[name]; bsdf = next(k for k in mat.node_tree.nodes if k.type == 'BSDF_PRINCIPLED'); at = (slice(SIZE - y - n, SIZE - y), slice(x, x + n))
    c, d, mr, e = (image(f'{name}_{k}', n) for k in ('baseColor', 'normal', 'metallicRoughness', 'emissive'))
    sheet['color'][at] = c if c is not None else np.array(bsdf.inputs['Base Color'].default_value[:3]) ** (1 / 2.2)
    if d is not None: sheet['normal'][at] = d
    if name == 'Shoes': sheet['color'][at] = np.minimum(sheet['color'][at] * .55, .3)
    if name in ('Vest', 'Gloves'): sheet['color'][at] = np.minimum(sheet['color'][at], .42)
    o = np.zeros((n, n, 3), np.float32); o[..., 1] = mr[..., 1] if mr is not None else bsdf.inputs['Roughness'].default_value; o[..., 2] = mr[..., 2] if mr is not None else 0
    if e is not None: o[..., 0] = e.max(-1)
    if name not in ('Glasses', 'Eyes'): o[..., 0] = 0
    sheet['orm'][at] = o; print('#sheet', name, 'colour', sheet['color'][at].mean((0, 1)).round(2), 'rough', o[..., 1].mean().round(2), 'metal', o[..., 2].mean().round(2), 'glow', o[..., 0].mean().round(3), 'has', [k is not None for k in (c, d, mr, e)])
def picture(name, a, srgb):
    im = bpy.data.images.new(name, SIZE, SIZE); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    im.pixels.foreach_set(np.concatenate([a, np.ones((SIZE, SIZE, 1), np.float32)], -1).ravel()); im.pack(); return im
IM = {k: picture('guard_' + k, a, k == 'color') for k, a in sheet.items()}

turn = Matrix.Rotation(math.pi, 4, 'Z'); parts = []
for o in [o for o in C.scene.objects if o.type == 'MESH']:
    name = o.data.materials[0].name if o.data.materials else ''
    if name not in KEEP or not len(o.data.polygons): continue
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = KEEP[name]
    me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); me.transform(turn @ o.matrix_world)
    # Muscle and thick cloth: arms, chest and thighs come out a little.
    if name == 'Uniform' and me.vertices[0].co is not None and min(v.co.z for v in me.vertices) < 1:
        me.update(); N = [v.normal.copy() for v in me.vertices]
        for v, q in zip(me.vertices, N): v.co += q * (.011 * smooth(1.1, 1.2, v.co.z) * (1 - smooth(1.5, 1.54, v.co.z)) * (1 - smooth(.4, .45, abs(v.co.x))) + .008 * smooth(.6, .7, v.co.z) * (1 - smooth(.9, .97, v.co.z)))
    for v in me.vertices: v.co = broad(v.co)
    x, y, n = CELL[name]; uv = me.uv_layers[0].data; a = np.empty(len(uv) * 2, np.float32); uv.foreach_get('uv', a); a = np.clip(a.reshape(-1, 2), .002, .998); a[:, 0] = (x + a[:, 0] * n) / SIZE; a[:, 1] = 1 - (y + (1 - a[:, 1]) * n) / SIZE; uv.foreach_set('uv', a.ravel())
    while len(me.uv_layers) > 1: me.uv_layers.remove(me.uv_layers[1])
    me.uv_layers[0].name = 'UVMap'; me.materials.clear(); p = bpy.data.objects.new(name, me); parts.append(p); print('#part', name, len(o.data.polygons), '->', len(me.polygons))
for o in list(C.scene.objects): bpy.data.objects.remove(o)
for p in parts: C.scene.collection.objects.link(p)

# ---- weights: how far a point is along the chain of joints it belongs to ----
def seg(p, a, b): d = b - a; L = d.length; d /= L; t = (p - a).dot(d); return t, (p - a - d * t).length, L
def add(w, n, k):
    if k > 1e-4: w[n] = w.get(n, 0) + k
def chain(w, share, names, ts):
    left = share
    for n, (a, b, t) in zip(names, ts): k = smooth(a, b, t); add(w, n, left * (1 - k)); left *= k
    add(w, names[-1], left)
def limb(p):
    w = {}; s = 1 if p.x > 0 else -1; S = 'R' if s > 0 else 'L'
    # The arm begins where the point is beyond a plane through the armpit.
    A, E, H = J['upper' + S], J['fore' + S], J['hand' + S]; t, r, L = seg(p, A, E); t2, r2, L2 = seg(p, E, H); hd = (TIP[S] - H).normalized(); t3 = (p - H).dot(hd)
    arm = smooth(.128, .2, p.x * s) * smooth(1.0 - .5 * (p.x * s - .2), 1.06 - .5 * (p.x * s - .2), p.z) if p.z > .9 and p.x * s > .12 else 0
    if p.x * s > .3 and p.z > .88: arm = 1
    if p.z < 1.27 and p.x * s < .215: arm = 0
    if arm:
        chain(w, arm, ['clav' + S, 'upper' + S, 'fore' + S, 'hand' + S], [(-.03, .075, t), (L - .05, L + .05, t if t < L + .02 else L + t2), (L2 - .03, L2 + .012, t2)])
        side = Vector((s, 0, 0)); fwd = hd.cross(side).normalized() * (1 if hd.cross(side).y > 0 else -1); h = w.pop('hand' + S, 0)
        q = (p - H).dot(fwd); thumb = q > .038 - .1 * max(0, t3 - .09) and t3 < .115
        if h: chain(w, h, ['hand' + S] if thumb else ['hand' + S, 'fing' + S, 'tips' + S], [] if thumb else [(.07, .1, t3), (.118, .14, t3)])
    rest = 1 - arm
    if rest:
        down = J['thighR'].z - p.z; leg = smooth(-.055, .06, down + .25 * (abs(p.x) - .1))
        chain(w, rest * (1 - leg), ['pelvis', 'belly', 'chest', 'neck', 'head'], [(1.0, 1.1, p.z), (1.13, 1.27, p.z), (1.505, 1.565, p.z), (1.585, 1.64, p.z)])
        if leg:
            both = smooth(-.016, .016, p.x)
            for T, k in (('R', both), ('L', 1 - both)):
                knee = J['shin' + T].z; ankle = J['foot' + T].z
                chain(w, rest * leg * k, ['thigh' + T, 'shin' + T, 'foot' + T, 'toe' + T], [(-.062, .062, knee - p.z), (-.03, .03, ankle + .015 - p.z), (-.028, .028, (p.y - J['toe' + T].y) if p.z < .11 else -1)])
    return w
RIGID = {'Helmet': 'head', 'Eyes': 'head', 'Glasses': 'head', 'Vest': 'chest'}
def islands(me):
    top = list(range(len(me.vertices)))
    def find(a):
        while top[a] != a: top[a] = top[top[a]]; a = top[a]
        return a
    for e in me.edges: top[find(e.vertices[0])] = find(e.vertices[1])
    out = {}
    for v in range(len(top)): out.setdefault(find(v), []).append(v)
    return out.values()
def weigh(o, how):
    me = o.data; W = [None] * len(me.vertices); ring = [[] for _ in me.vertices]
    for e in me.edges: a, b = e.vertices; ring[a].append(b); ring[b].append(a)
    if how in J: W = [{how: 1}] * len(W)
    elif how == 'pieces':
        # Hard things move as one piece, with the body in their middle.
        for vs in islands(me):
            c = sum((me.vertices[v].co for v in vs), Vector()) / len(vs); w = limb(c); top = max(w, key=w.get)
            for v in vs: W[v] = {top: 1}
    else:
        M = np.zeros((len(W), len(BONES)))
        for v in me.vertices:
            for n, k in limb(v.co).items(): M[v.index, IX[n]] = k
        for _ in range(3): M = np.array([.5 * M[i] + .5 * M[r].mean(0) if r else M[i] for i, r in enumerate(ring)])
        np.put_along_axis(M, np.argsort(-M, 1)[:, 4:], 0, 1); M /= M.sum(1, keepdims=True); W = [{BONES[j]: M[i, j] for j in np.nonzero(M[i] > .004)[0]} for i in range(len(M))]
    groups = {n: o.vertex_groups.new(name=n) for n in BONES}
    for i, w in enumerate(W):
        for n, k in w.items(): groups[n].add([i], float(k), 'REPLACE')
for o in parts: weigh(o, RIGID.get(o.name.split('.')[0]) or ('pieces' if o.name.split('.')[0] in ('Belt_Lock', 'Pouch', 'Holster') else 'skin'))

# ---- armour: rays from outside find the body, the plate lies a little above it ----
everything = bmesh.new()
for o in parts:
    if o.name.split('.')[0] in ('Uniform', 'Vest', 'Belt', 'Shoes'): everything.from_mesh(o.data)
solid = BVHTree.FromBMesh(everything); everything.free(); only = bmesh.new(); [only.from_mesh(o.data) for o in parts if o.name.startswith('Uniform')]; cloth = BVHTree.FromBMesh(only); only.free()
# red, green, blue, roughness | metal, glow: 0 none, 1 red strips, 2 white lamps, 3 lettering, 4 warning lamp left, 5 right
PLATE, DARK, STRIP, LAMP, WORD = (.17, .18, .195, .4, .45, 0), (.022, .024, .028, .5, .4, 0), (.6, .02, .015, .4, 0, 1), (.9, .9, .9, .3, 0, 2), (.75, .78, .8, .5, 0, 3)
kit = []
def finish(bm, bone, paint, name, marks=None):
    me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    a = me.attributes.new('Color', 'FLOAT_COLOR', 'POINT'); uv = me.uv_layers.new(name='UVMap')
    c = np.tile(np.array(paint[:4], np.float32), (len(me.vertices), 1))
    if marks: k = np.array(marks); c[k == -7] = (.012, .013, .015, .8); c[k == -5, :3] = c[k == -5, :3] * 1.9 + .06; c[k == -5, 3] = .3
    a.data.foreach_set('color', c.ravel()); uv.data.foreach_set('uv', np.tile(np.array(paint[4:6], np.float32) / np.array([1, 8]), len(me.loops)))
    o = bpy.data.objects.new(name, me); C.scene.collection.objects.link(o); weigh(o, bone); kit.append(o); return o
def shell(bone, spot, paint, lift=.012, thick=.009, n=14, m=14, corner=.32, tree=None, soft=6, bevel=.004, ridge=0, lines=()):
    """`spot(u, v)` with u, v from -1 to 1 gives a point far outside and the direction to the body. The outline is a rounded rectangle."""
    # Grid lines on both sides of every groove, so that it is narrow and sharp; `lines` holds ('u' or 'v', place).
    def grid(k, axis):
        g = [i / k * 2 - 1 for i in range(k + 1)]
        if corner: g += [-.965, .965]
        for a, at in lines:
            if a == axis: g = [x for x in g if abs(x - at) > .05] + [at - .03, at - .012, at + .012, at + .03]
        return sorted(g)
    GU, GV = grid(n, 'u'), grid(m, 'v'); n, m = len(GU) - 1, len(GV) - 1
    groove = lambda i, j: any(abs((GU[i] if a == 'u' else GV[j]) - at) < .02 for a, at in lines)
    P = [[None] * (m + 1) for _ in range(n + 1)]; D = [[None] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        for j in range(m + 1):
            u, v = GU[i], GV[j]
            if corner:  # The corners are cut off.
                k = min(1, (2 - corner * 1.6) / max(1e-6, abs(u) + abs(v))); u *= k; v *= k
            a, d = spot(u, v); hit = (tree or solid).ray_cast(a, d, .5); P[i][j] = hit[0]; D[i][j] = d
    known = [(i, j) for i in range(n + 1) for j in range(m + 1) if P[i][j]]
    for i in range(n + 1):
        for j in range(m + 1):
            if not P[i][j]:
                a, d = spot(GU[i], GV[j]); q = min(known, key=lambda q: (q[0] - i) ** 2 + (q[1] - j) ** 2); P[i][j] = a + d * (P[q[0]][q[1]] - a).dot(d)
    for _ in range(soft):  # Smooth, but never into the body: only outward.
        Q = [[sum((P[a][b] for a in (max(i - 1, 0), i, min(i + 1, n)) for b in (max(j - 1, 0), j, min(j + 1, m))), Vector()) / 9 for j in range(m + 1)] for i in range(n + 1)]
        for i in range(n + 1):
            for j in range(m + 1): P[i][j] = P[i][j] - D[i][j] * max(-.0015, (Q[i][j] - P[i][j]).dot(-D[i][j]))
    bm = bmesh.new(); V = [[], []]
    for k, h in enumerate((lift, lift + thick)):
        for i in range(n + 1): V[k].append([bm.verts.new(P[i][j] - D[i][j] * (h + (ridge * min(1, max(0, 1.75 - abs(GU[i]) * 2.4)) if k else 0) - (bevel if k and (i in (0, n) or j in (0, m)) else 0) - (.0045 if k and groove(i, j) else 0))) for j in range(m + 1)])
    for i in range(n):
        for j in range(m): bm.faces.new([V[1][i][j], V[1][i + 1][j], V[1][i + 1][j + 1], V[1][i][j + 1]]); bm.faces.new([V[0][i][j], V[0][i][j + 1], V[0][i + 1][j + 1], V[0][i + 1][j]])
    rim = [(i, 0) for i in range(n)] + [(n, j) for j in range(m)] + [(i, m) for i in range(n, 0, -1)] + [(0, j) for j in range(m, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]): bm.faces.new([V[0][a[0]][a[1]], V[0][b[0]][b[1]], V[1][b[0]][b[1]], V[1][a[0]][a[1]]])
    for f in bm.faces: f.smooth = True
    for e in bm.edges: e.smooth = e.calc_face_angle(0) < .45
    # Worn bright along the rim, dirty in the grooves.
    tone = {}
    if corner and paint[5] == 0:
        for i in range(n + 1):
            for j in range(m + 1): V[1][i][j].index = -7 if groove(i, j) else -5 if i in (0, n) or j in (0, m) else -1
    marks = [v.index for v in bm.verts]; return finish(bm, bone, paint, 'plate', marks)
def around(a, b, face, t0, t1, wide, out=.22):
    """Round a limb from a to b; `face` is the way the middle of the plate looks. u goes round, v along."""
    d = (b - a); L = d.length; d = d / L; f = (face - d * face.dot(d)).normalized(); g = d.cross(f)
    def spot(u, v): q = u * wide; o = f * math.cos(q) + g * math.sin(q); return a + d * (t0 + (t1 - t0) * (v + 1) / 2) * L + o * out, -o
    return spot
def front(y, x, z0, z1, taper=0, way=-1): return lambda u, v: (Vector((u * (x - taper * (v < 0) * v * v), y, z0 + (z1 - z0) * (v + 1) / 2)), Vector((0, way, 0)))
Y = Vector((0, 1, 0)); Z = Vector((0, 0, 1))
# Chest and back.
shell('chest', front(.5, .136, 1.3, 1.468, .012), PLATE, lift=.005, thick=.014, corner=.16, ridge=.006, soft=9, lines=[('v', .72), ('v', -.62), ('u', .8), ('u', -.8)])
for s in (1, -1): shell('chest', lambda u, v, s=s: (Vector((s * (.072 + u * .058), .5, 1.268 + v * .026)), Vector((0, -1, 0))), PLATE, lift=.004, thick=.012, corner=.2, soft=9, n=10, m=6, lines=[('u', .45)])
shell('chest', front(.5, .118, 1.172, 1.232, .022), DARK, lift=.006, thick=.012, corner=.2, soft=9, lines=[('v', 0), ('u', .35), ('u', -.35)])
shell('chest', front(.5, .1, 1.2355, 1.2395), STRIP, lift=.012, thick=.006, corner=0, bevel=.001, n=16, m=2, soft=9)
shell('chest', front(-.5, .125, 1.2, 1.465, .02, 1), PLATE, lift=.006, thick=.022, corner=.2, ridge=.01, soft=9, lines=[('v', .3), ('u', .6), ('u', -.6)])
for k in (0, 1, 2): shell('chest', front(-.5, .05 - .012 * k, 1.25 + .035 * k, 1.258 + .035 * k, 0, 1), STRIP, lift=.034, thick=.004, corner=0, bevel=.001, n=10, m=2, soft=9)
for s, S in ((1, 'R'), (-1, 'L')):
    A, E, H, T, K, F = (J[n + S] for n in ('upper', 'fore', 'hand', 'thigh', 'shin', 'foot')); outer = Vector((s, 0, .15))
    # Shoulder cap in two layers, forearm guard, plates on thigh and shin, knee cup.
    shell('upper' + S, around(A, E, Vector((s, 0, .5)), -.08, .34, 1.45), PLATE, lift=.012, thick=.012, corner=.2, ridge=.005, lines=[('v', .55), ('u', .55), ('u', -.55)])
    shell('upper' + S, around(A, E, Vector((s, 0, .5)), .3, .56, 1.2), DARK, lift=.006, thick=.01, corner=.18)
    shell('upper' + S, around(A, E, Vector((s, 0, .5)), .37, .395, .95), STRIP, lift=.014, thick=.005, corner=0, bevel=.001, m=2)
    back = (E - A).cross(Vector((0, 0, 1))).cross(E - A); side = Vector((s, .0, .75))
    shell('fore' + S, around(E, H, side, .16, .84, 1.35), PLATE, lift=.008, thick=.011, corner=.18, ridge=.005, lines=[('v', .62), ('u', .5), ('u', -.5)])
    shell('fore' + S, around(E, H, side, .3, .72, .1), STRIP, lift=.022, thick=.004, corner=0, bevel=.001, n=2, m=10)
    shell('thigh' + S, around(T, K, Vector((s * .75, 1, 0)), .3, .74, .95), PLATE, lift=.01, thick=.011, corner=.22, ridge=.006, tree=cloth, lines=[('v', .5), ('u', .5), ('u', -.5)])
    shell('shin' + S, around(K, F, Vector((s * .12, 1, 0)), .15, .84, 1.15), PLATE, lift=.008, thick=.012, corner=.18, ridge=.01, tree=cloth, lines=[('v', .6), ('v', -.66), ('u', .55), ('u', -.55)])
    shell('shin' + S, around(K, F, Vector((s * .12, 1, 0)), .3, .62, .06), STRIP, lift=.029, thick=.004, corner=0, bevel=.001, n=2, m=8, tree=cloth)
    shell('shin' + S, around(K, F, Y, -.13, .11, .95), DARK, lift=.012, thick=.016, corner=.28, ridge=.008, tree=cloth, lines=[('v', 0)])
    # The support that carries his weight when he runs: a bar beside each bone, joined by a wheel at hip, knee and ankle.
    def rod(bone, a, b, r, paint, flat=1.0):
        bm = bmesh.new(); d = b - a; q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4(); bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=r, radius2=r, depth=d.length, matrix=Matrix.Translation((a + b) / 2) @ q @ Matrix.Diagonal((1, flat, 1, 1)))
        for f in bm.faces: f.smooth = len(f.verts) == 4
        return finish(bm, bone, paint, 'rod')
    def wheel(bone, c, r, w, paint):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=r, radius2=r * .9, depth=w, matrix=Matrix.Translation(c) @ Matrix.Rotation(s * math.pi / 2, 4, 'Y')); return finish(bm, bone, paint, 'wheel')
    def beside(p, more=.0):
        hit = cloth.ray_cast(p + Vector((s * .4, 0, 0)), Vector((-s, 0, 0)), .5); return Vector(((hit[0].x if hit[0] else p.x) + s * more, p.y, p.z))
    hip, knee, ankle = beside(T + Vector((0, 0, .03)), .036), beside(K, .024), beside(F + Vector((0, 0, .06)), .02)
    rod('thigh' + S, hip, knee, .0125, DARK); rod('shin' + S, knee, ankle, .0115, DARK)
    for f in (.014, -.014): rod('thigh' + S, hip.lerp(knee, .56) + Y * f, knee + Y * f, .005, PLATE)
    for c, r, bone in ((hip, .036, 'thigh'), (knee, .031, 'thigh'), (ankle, .023, 'shin')): wheel(bone + S, c, r, .022, PLATE); wheel(bone + S, c + Vector((s * .011, 0, 0)), r * .55, .012, DARK)
    wheel('thigh' + S, knee + Vector((s * .018, 0, 0)), .009, .004, STRIP)
    # Lamps on the shoulders: they flash in turn. A white one on the chest plate.
    top = solid.ray_cast(Vector((.115 * s, -.03, 1.8)), Vector((0, 0, -1)), .6)[0]; bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(top + Vector((0, 0, .014))) @ Matrix.Diagonal((.045, .085, .024, 1))); bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.007, segments=2)
    finish(bm, 'clav' + S, DARK, 'lamp'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(top + Vector((0, .002, .026))) @ Matrix.Diagonal((.034, .072, .02, 1))); bmesh.ops.bevel(bm, geom=list(bm.edges), offset=.008, segments=2)
    finish(bm, 'clav' + S, (.7, .05, .03, .25, 0, 4 if s < 0 else 5), 'lamp')
    shell('chest', lambda u, v, s=s: (Vector((s * .092 + u * .02, .5, 1.4535 + v * .005)), Vector((0, -1, 0))), LAMP, lift=.0245, thick=.005, corner=.3, n=6, m=4, bevel=.002, soft=2)
# A lamp on the helmet and a glowing band above the goggles.
helmet = bmesh.new(); [helmet.from_mesh(o.data) for o in parts if o.name.startswith('Helmet')]; ht = BVHTree.FromBMesh(helmet); helmet.free()
shell('head', lambda u, v: (Vector((math.sin(u * .62) * .4, math.cos(u * .62) * .4, 1.79 + v * .003)), Vector((-math.sin(u * .62), -math.cos(u * .62), 0))), STRIP, lift=.004, thick=.005, corner=0, bevel=.001, n=22, m=2, tree=ht, soft=12)
# What he is, in letters on chest and back.
def word(text, size, x, z, way, tree):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = text; cu.size = size; cu.offset = size * .018; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 2; cu.space_character = 1.12; o = bpy.data.objects.new('t', cu); C.scene.collection.objects.link(o); C.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(C.evaluated_depsgraph_get())); bpy.data.objects.remove(o); bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .03], cuts=2)
    for v in bm.verts:
        p = Vector((x - v.co.x * way, .5 * way, z + v.co.y)); hit = tree.ray_cast(p, Vector((0, -way, 0)), .6); v.co = Vector((p.x, (hit[0].y if hit[0] else 0) + way * .0022, p.z))
    o = finish(bm, 'chest', WORD, 'word'); return o
pl = bmesh.new(); [pl.from_mesh(o.data) for o in kit if o.name.startswith('plate')]; pt = BVHTree.FromBMesh(pl); pl.free()
word('SECURITY', .047, 0, 1.388, 1, pt); word('SECURITY', .042, 0, 1.41, -1, pt)

# ---- put together ----
def join(objs, name, mat):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    C.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = C.view_layer.objects.active; o.name = o.data.name = name; o.data.materials.clear(); o.data.materials.append(mat); return o
def material(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; return m, next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
m1, b = material('guard_body'); nt = m1.node_tree
def tex(im): n = nt.nodes.new('ShaderNodeTexImage'); n.image = im; return n
nt.links.new(tex(IM['color']).outputs[0], b.inputs['Base Color']); sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tex(IM['orm']).outputs[0], sep.inputs[0]); nt.links.new(sep.outputs[1], b.inputs['Roughness']); nt.links.new(sep.outputs[2], b.inputs['Metallic'])
nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tex(IM['normal']).outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], b.inputs['Normal'])
m2, b2 = material('guard_kit'); vc = m2.node_tree.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'; m2.node_tree.links.new(vc.outputs[0], b2.inputs['Base Color']); b2.inputs['Roughness'].default_value = .4
body, gear = join(parts, 'body', m1), join(kit, 'kit', m2)
ad = bpy.data.armatures.new('bones'); ao = bpy.data.objects.new('bones', ad); C.scene.collection.objects.link(ao); C.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
for n in BONES: e = ad.edit_bones.new(n); e.head = J[n]; e.tail = J[n] + Vector((0, .02, 0)); e.roll = 0
for n, q in PARENT.items(): ad.edit_bones[n].parent = ad.edit_bones[q]
bpy.ops.object.mode_set(mode='OBJECT')
for o in (body, gear): o.parent = ao; m = o.modifiers.new('a', 'ARMATURE'); m.object = ao
print('#guard', 'body', len(body.data.polygons), 'kit', len(gear.data.polygons))
gear.data.color_attributes.render_color_index = gear.data.color_attributes.active_color_index = 0
bpy.ops.object.select_all(action='DESELECT')
for o in (ao, body, gear): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_yup=True, export_animations=False, export_skins=True, export_image_format='JPEG', export_image_quality=90, export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_tangents=False)
print('#file', round(os.path.getsize(OUT) / 1e6, 2), 'MB'); os.makedirs(os.path.join(ROOT, '.check', 'art'), exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, '.check', 'art', 'guard.blend'))
