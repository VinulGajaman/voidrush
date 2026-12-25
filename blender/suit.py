# One suit of clothes in one piece: chest, shoulders and hips are built here and welded to the simulated sleeves and
# trouser legs, so that no movement can ever open a gap. Run arms.py and legs.py first; they leave their parts in art/build.
# Writes public/art/suit.glb (clothes) and legs.glb (shoes). Run cuffs.py after it; the hands (arms.glb) come from hand.py.
# Rest pose: the eyes are the origin, x right, y forward, z up. The arms point along ARM, halfway between hanging and reaching.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Matrix, noise
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FULL = lambda n: os.path.join(ROOT, 'art', 'build', n + '_full.glb'); OUT = lambda n: os.path.join(ROOT, 'public', 'art', n + '.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
C = bpy.context
SHOULDER, HIP, ARM = Vector((.19, -.06, -.23)), Vector((.10, -.12, -.76)), Vector((.80, .35, -.49)).normalized()
UPPER, FORE = .593 - .262, .262
smooth = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(min(1, max(0, (x - a) / (b - a))))
def curve(points, x):
    for (a, *va), (b, *vb) in zip(points, points[1:]):
        if x <= b: k = smooth(a, b, x) if a != b else 1; return [p + (q - p) * k for p, q in zip(va, vb)]
    return list(points[-1][1:])

def bring(name):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=FULL(name)); return [o for o in bpy.data.objects if o not in before]
arms, legs = bring('arms'), bring('legs')
for parts in (arms, legs):
    for o in [o for o in parts if o.name.startswith('Icosphere')]: parts.remove(o); bpy.data.objects.remove(o)
pick = lambda parts, n: next(o for o in parts if o.type == 'MESH' and o.name.startswith(n))
sleeve, trousers = pick(arms, 'sleeve'), pick(legs, 'trousers')

# How the sleeve, which lies forward along +y with its top at y = -.593, is turned into the rest pose of the suit.
def arm_turn(side):
    d = Vector((ARM.x * side, ARM.y, ARM.z)); z = (Vector((0, 0, 1)) - d * d.z).normalized(); return Matrix((d.cross(z), d, z)).transposed()
def piece(src, place, flip, cut, gap=0):
    bm = bmesh.new(); bm.from_mesh(src.data)
    for old in list(bm.verts.layers.deform): bm.verts.layers.deform.remove(old)  # the joints of the loose sleeve mean nothing here
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if cut(v.co)], context='VERTS')
    for v in bm.verts:
        p = v.co.copy()
        if flip: p.x = -p.x
        v.co = place(p)
        if gap: v.co.x = gap * max(v.co.x * gap, .011 * (1 - smooth(.90, .99, -v.co.z)))  # the thighs may not touch, or they would grow together
    if flip: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm
JOIN_ARM, JOIN_LEG = .07, .115
def on_arm(side): R = arm_turn(side); S = Vector((SHOULDER.x * side, SHOULDER.y, SHOULDER.z)); return lambda p: S + R @ (p + Vector((0, .593, 0)))
def on_leg(side): return lambda p: Vector((p.x + HIP.x * side, p.y + HIP.y, p.z - .88 + HIP.z))
# The simulated sleeve lies crooked round the arm: at the elbow it stands out 9 cm on one side and 2 on the other, and one of its folds is a shelf.
# Its wrinkles are good, its shape is not. So every ring of it is brought back to a round sleeve of a jacket that fits, with small folds on it.
FIT = [(.0, .055), (.12, .054), (.24, .050), (.331, .0475), (.42, .0455), (.60, .0455)]
def tailor(o):
    P = np.array([v.co for v in o.data.vertices]); t = P[:, 1] + .593; steps = np.linspace(0, .60, 61)
    mid = np.array([(P[abs(t - s) < .022][:, [0, 2]].max(0) + P[abs(t - s) < .022][:, [0, 2]].min(0)) / 2 if (abs(t - s) < .022).any() else [np.nan] * 2 for s in steps])
    for c in (0, 1): ok = ~np.isnan(mid[:, c]); mid[:, c] = np.interp(steps, steps[ok], mid[ok, c]); mid[:, c] = np.convolve(np.pad(mid[:, c], 6, 'edge'), np.ones(13) / 13, 'valid')
    print('#sleeve lay off the arm by', np.hypot(*mid.T).max().round(3))
    # The arm inside runs straight; where the cuff begins, the sleeve keeps the place it has.
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    for turn in range(3):
        P = np.array([v.co for v in bm.verts]); t = P[:, 1] + .593; k = np.array([1 - smooth(.43, .47, x) for x in t]); off = P[:, [0, 2]] - (np.stack([np.interp(t, steps, mid[:, c]) for c in (0, 1)], 1) if turn == 0 else 0); r = np.hypot(*off.T); mean = np.interp(t, steps, [r[abs(t - s) < .02].mean() if (abs(t - s) < .02).any() else .05 for s in steps])
        want = np.interp(t, *np.array(FIT).T) + np.clip((r - mean) * (.5 if turn == 0 else 1), -.006, .0075); new = off * (want / np.maximum(r, 1e-5))[:, None]
        for i, v in enumerate(bm.verts): v.co.x += (new[i, 0] - P[i, 0]) * k[i]; v.co.z += (new[i, 1] - P[i, 2]) * k[i]
        if turn < 2:
            soft = [v for i, v in enumerate(bm.verts) if k[i] > .5 and not v.is_boundary]
            for _ in range(2): bmesh.ops.smooth_vert(bm, verts=soft, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(o.data); bm.free()
tailor(sleeve)
pieces = [(piece(sleeve, on_arm(s), s < 0, lambda p: p.y < -.593 + JOIN_ARM), 'arm', s) for s in (1, -1)] + [(piece(trousers, on_leg(s), s < 0, lambda p: p.z > .88 - JOIN_LEG, s), 'leg', s) for s in (1, -1)]
def ends(bm): return [e for e in bm.edges if e.is_boundary]
def top_loop(bm, kind, s):
    e = ends(bm)
    if kind == 'arm': S = on_arm(s)(Vector((0, -.593, 0))); d = arm_turn(s) @ Vector((0, 1, 0)); return [x for x in e if (x.verts[0].co - S).dot(d) < .15]
    return [x for x in e if x.verts[0].co.z > HIP.z - .25]

def loops_of(edges):
    left = set(edges); out = []
    while left:
        e = left.pop(); loop = [e]; stack = list(e.verts)
        while stack:
            for x in stack.pop().link_edges:
                if x in left: left.remove(x); loop.append(x); stack += x.verts
        out.append(loop)
    return out
# The trunk: outline at each height (half width, half depth, middle), then shoulders and thighs grow out of it.
TRUNK = [(-.852, .02, .02, -.12), (-.85, .12, .07, -.12), (-.835, .162, .100, -.118), (-.812, .178, .113, -.112), (-.806, .192, .127, -.110), (-.77, .192, .128, -.106), (-.70, .176, .120, -.096), (-.60, .160, .112, -.084),
         (-.50, .167, .118, -.074), (-.38, .182, .128, -.066), (-.30, .184, .119, -.066), (-.262, .172, .096, -.070), (-.236, .138, .078, -.076), (-.220, .090, .058, -.082), (-.212, .05, .034, -.084), (-.209, .01, .01, -.084)]  # ends below the neck: the eyes are right above and must never see a stump
def loft(bm, rows, gap=0):
    if gap: rows = [[Vector((gap * max(p.x * gap, .011), p.y, p.z)) for p in r] for r in rows]
    vr = [[bm.verts.new(p) for p in r] for r in rows]; n = len(rows[0])
    for a, b in zip(vr, vr[1:]):
        for q in range(n): bm.faces.new((a[q], a[(q + 1) % n], b[(q + 1) % n], b[q]))
    bm.faces.new(list(reversed(vr[0]))); bm.faces.new(vr[-1])
solid = bmesh.new(); N = 72; rows = []
for z in np.linspace(TRUNK[0][0], TRUNK[-1][0], 190):
    w, d, m = curve(TRUNK, z); row = []
    for q in range(N):
        t = q / N * math.tau; c, s = math.cos(t), math.sin(t); e = .84
        row.append(Vector((math.copysign(abs(c) ** e, c) * w, m + math.copysign(abs(s) ** e, s) * d * (1 if s > 0 else .94), z)))
    rows.append(row)
loft(solid, rows)
def ball(at, r): bmesh.ops.create_icosphere(solid, subdivisions=3, radius=r, matrix=Matrix.Translation(at))
def tube(a, b, ra, rb, n=36, gap=0):
    d = (b - a).normalized(); x = d.orthogonal().normalized(); y = d.cross(x); loft(solid, [[a + (b - a) * k + (x * math.cos(q / n * math.tau) + y * math.sin(q / n * math.tau)) * (ra + (rb - ra) * k) for q in range(n)] for k in np.linspace(0, 1, 12)], gap)
for bm, kind, s in pieces:
    ring = list({v for e in top_loop(bm, kind, s) for v in e.verts}); mid = sum((v.co for v in ring), Vector()) / len(ring); r = sum((v.co - mid).length for v in ring) / len(ring); print('#ring', kind, s, len(ring), round(r, 4))
    if kind == 'arm':
        d = arm_turn(s) @ Vector((0, 1, 0)); S = on_arm(s)(Vector((0, -.593, 0))); ball(S + Vector((-.012 * s, 0, -.014)), .060); tube(S - d * .05, mid + d * .03, .062, r)
    else: tube(mid + Vector((0, 0, .11)), mid - Vector((0, 0, .03)), .108, r, 60, s)
bmesh.ops.recalc_face_normals(solid, faces=solid.faces); me = bpy.data.meshes.new('trunk'); solid.to_mesh(me); solid.free(); trunk = bpy.data.objects.new('trunk', me); C.scene.collection.objects.link(trunk)
m = trunk.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .0085; m.adaptivity = 0
m = trunk.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 5
me = bpy.data.meshes.new_from_object(trunk.evaluated_get(C.evaluated_depsgraph_get())); bpy.data.objects.remove(trunk)
suit = bmesh.new(); suit.from_mesh(me)
round_ = [v for v in suit.verts if min((v.co - Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z))).length for s in (1, -1)) < .125]
for _ in range(14): bmesh.ops.smooth_vert(suit, verts=round_, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
def dist_axis(p, S, d): v = p - S; return (v - d * v.dot(d)).length, v.dot(d)
# Folds: cloth bunches above the hem, pulls from the armpits and gathers in the lap.
def folds(p):
    n = lambda a, b, c, k: noise.noise(Vector((p.x * a + k, p.y * b, p.z * c)))
    out = 0; warp = n(7, 7, 7, 3) * 2.6
    ridge = lambda x: (1 - abs(math.sin(x))) ** 1.6 - .36
    if p.z > -.80:
        w = smooth(-.80, -.76, p.z) * (1 - smooth(-.60, -.48, p.z)); out += .0085 * w * ridge(p.z * 62 + warp * 1.5 + math.atan2(p.y + .09, p.x) * 1.3) * (.55 + n(9, 9, 5, 1))
        w = smooth(-.62, -.45, p.z) * (1 - smooth(-.26, -.21, p.z)); out += .0065 * w * ridge(p.x * 23 * (1 if p.x > 0 else -1) + p.z * 34 + warp * 1.7) * (.5 + n(6, 6, 6, 9))
        for s in (1, -1):
            v = p - Vector((.165 * s, -.05, -.335)); r = v.length; out += .010 * math.exp(-(r / .085) ** 2) * ridge(math.atan2(v.z, v.y) * 3.4 + warp)
    else:
        for s in (1, -1):
            v = p - Vector((.055 * s, 0, -.86)); r = v.length; out += .009 * math.exp(-(r / .10) ** 2) * ridge(math.atan2(v.z, v.x * s) * 3 + warp * .8)
    return out + .0016 * n(26, 26, 26, 5) + .003 * n(9, 9, 9, 7)
suit.normal_update(); shift = {}
for v in suit.verts:
    edge = min(1 - smooth(-.07, .055, dist_axis(v.co, Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z)), arm_turn(s) @ Vector((0, 1, 0)))[1]) if v.co.x * s > .2 else 1 for s in (1, -1))
    shift[v] = v.normal * (folds(v.co) * edge * (1 - smooth(-.23, -.20, v.co.z)) * smooth(HIP.z - JOIN_LEG, HIP.z - JOIN_LEG + .05, v.co.z))
for v, d in shift.items(): v.co += d
# Open the trunk where sleeves and legs begin, then weld them on.
part = suit.faces.layers.int.new('part')
def near_arm(f, s): r, t = dist_axis(f.calc_center_median(), Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z)), arm_turn(s) @ Vector((0, 1, 0))); return r < .088 and t > .03 and f.calc_center_median().x * s > .15
for s in (1, -1):
    d = arm_turn(s) @ Vector((0, 1, 0)); at = Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z)) + d * (JOIN_ARM - .012); fs = [f for f in suit.faces if near_arm(f, s)]
    g = list({x for f in fs for x in (*f.verts, *f.edges)}) + fs; bmesh.ops.bisect_plane(suit, geom=g, plane_co=at, plane_no=d); kill = [f for f in suit.faces if near_arm(f, s) and (f.calc_center_median() - at).dot(d) > 0]; bmesh.ops.delete(suit, geom=kill, context='FACES')
bmesh.ops.bisect_plane(suit, geom=list(suit.verts) + list(suit.edges) + list(suit.faces), plane_co=Vector((0, 0, HIP.z - JOIN_LEG + .012)), plane_no=Vector((0, 0, -1)), clear_outer=True)
bmesh.ops.delete(suit, geom=[v for v in suit.verts if not v.link_faces], context='VERTS')
print('#open edges of the trunk', len(ends(suit)), [len(L) for L in loops_of(ends(suit))])
uvl = suit.loops.layers.uv.new('UVMap')
for f in suit.faces:
    for l in f.loops:
        p = l.vert.co; a = math.atan2(p.x, p.y + .09) / math.tau; b = math.atan2(f.calc_center_median().x, f.calc_center_median().y + .09) / math.tau
        if a - b > .5: a -= 1
        elif b - a > .5: a += 1
        l[uvl].uv = (a * 6.5, p.z * 11)
origin = suit.verts.layers.int.new('origin')
for i, (bm, kind, s) in enumerate(pieces):
    o = bm.verts.layers.int.new('origin')
    for v in bm.verts: v[o] = i + 1
    tmp = bpy.data.meshes.new('t'); bm.to_mesh(tmp); bm.free(); suit.from_mesh(tmp)
rims = loops_of(ends(suit)); mid = lambda L: sum((v.co for e in L for v in e.verts), Vector()) / (2 * len(L)); joints = []
for i, (_, kind, s) in enumerate(pieces):
    want = (Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z)) + (arm_turn(s) @ Vector((0, 1, 0))) * JOIN_ARM) if kind == 'arm' else Vector((HIP.x * s, HIP.y, HIP.z - JOIN_LEG))
    two = sorted(rims, key=lambda L: (mid(L) - want).length)[:2]; print('#weld', kind, s, [len(L) for L in two], [round((mid(L) - want).length, 3) for L in two])
    res = bmesh.ops.bridge_loops(suit, edges=two[0] + two[1]); joints += [v for f in res['faces'] for v in f.verts]
    for f in res['faces']:
        for l in f.loops: p = l.vert.co; l[uvl].uv = (math.atan2(p.x, p.y + .09) / math.tau * 6.5, p.z * 11)
region = set(joints)
for _ in range(4): region |= {e.other_vert(v) for v in list(region) for e in v.link_edges}
for _ in range(8): bmesh.ops.smooth_vert(suit, verts=list(region), factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
bmesh.ops.recalc_face_normals(suit, faces=suit.faces); bmesh.ops.triangulate(suit, faces=[f for f in suit.faces if len(f.verts) > 4])
left_open = loops_of(ends(suit)); print('#suit', len(suit.verts), 'verts', len(suit.faces), 'faces; openings (must be 2 cuffs and 2 ankles):', len(left_open))

# Which joint moves what. Each limb hangs on two helpers that turn half and all of the way without twisting.
SIDE = {1: 'R', -1: 'L'}; BONES = ['pelvis', 'belly', 'chest'] + [n + s for s in 'LR' for n in ('cap', 'arm', 'upper', 'fore', 'hip', 'thigh', 'shin', 'foot')]
def ramp(names, stops, t):
    w = {}; left = 1
    for name, (a, b) in zip(names, stops): k = smooth(a, b, t); w[name] = left * (1 - k); left *= k
    w[names[-1]] = left; return w
suit.verts.ensure_lookup_table(); suit.verts.index_update(); W = np.zeros((len(suit.verts), len(BONES))); paint = np.zeros((len(suit.verts), 4))
for v in suit.verts:
    p = v.co; k = v[origin]; w = {}
    kind, s = (pieces[k - 1][1], pieces[k - 1][2]) if k else ('trunk', 1 if p.x > 0 else -1)
    r, t = dist_axis(p, Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z)), arm_turn(s) @ Vector((0, 1, 0))); S = SIDE[s]
    spine = ramp(['pelvis', 'belly', 'chest'], [(-.70, -.56), (-.53, -.38)], p.z)
    reach = ramp(['chest', 'cap' + S, 'arm' + S, 'upper' + S, 'fore' + S], [(-.12, .0), (.0, .10), (.09, .25), (UPPER - .10, UPPER + .10)], t)
    share = 1 if kind == 'arm' else 0 if kind == 'leg' else (1 - smooth(.095, .15, r)) * smooth(.07, .15, p.x * s)
    down = HIP.z - p.z
    def leg(S): return ramp(['pelvis', 'hip' + S, 'thigh' + S, 'shin' + S, 'foot' + S], [(-.09, .03), (.01, .14), (.36, .52), (.82, .90)], down)
    if kind == 'arm': w = reach
    elif kind == 'leg': w = leg(S); w = {n: x * (.5 if n[:4] == 'foot' else 1) for n, x in w.items()}; w['shin' + S] = w.get('shin' + S, 0) + 1 - sum(w.values())
    else:
        side = smooth(-.03, .03, p.x); low = {}
        for S2, q in (('R', side), ('L', 1 - side)):
            for n, x in leg(S2).items(): low[n] = low.get(n, 0) + x * q
        base = {n: x * (1 - smooth(-.09, .0, down)) for n, x in spine.items()}
        for n, x in low.items(): base[n] = base.get(n, 0) + x * smooth(-.09, .0, down)
        w = {n: x * (1 - share) for n, x in base.items()}
        for n, x in reach.items(): w[n] = w.get(n, 0) + x * share
    for n, x in w.items(): W[v.index, BONES.index(n)] += x
    # Colour channels: trousers, seam, shirt.
    seam = 0
    if kind != 'leg':
        seam = max(seam, math.exp(-((t - .045) / .0045) ** 2) if share > .5 else 0, math.exp(-((p.z + .795) / .004) ** 2) if kind == 'trunk' else 0)
        if kind == 'trunk' and p.y > -.05: seam = max(seam, math.exp(-(p.x / .0055) ** 2) * (p.z > -.80), .8 * math.exp(-((abs(p.x) - .105 - (p.z + .66) * .35) / .004) ** 2) * (-.72 < p.z < -.60))
    paint[v.index] = (1 if kind == 'leg' or (kind == 'trunk' and p.z < -.806) else 0, seam, 1 if kind == 'trunk' and p.z > -.172 and math.hypot(p.x, p.y + .078) < .072 else 0, 1)
ring = [[e.other_vert(v).index for e in v.link_edges] for v in suit.verts]; soft = {v.index for v in suit.verts if v[origin] == 0} | {v.index for v in region if v.is_valid}
print('#weights add up to', W.sum(1).min().round(3), W.sum(1).max().round(3))
for _ in range(5):
    X = W.copy()
    for i in soft: X[i] = .5 * W[i] + .5 * W[ring[i]].mean(0)
    W = X
top = np.argsort(-W, 1)[:, 4:]; np.put_along_axis(W, top, 0, 1); W /= W.sum(1, keepdims=True)

me = bpy.data.meshes.new('suit'); suit.to_mesh(me); suit.free(); me.shade_smooth()
me.materials.clear(); mat = bpy.data.materials.new('kit_suit'); mat.use_nodes = True; me.materials.append(mat)
for p in me.polygons: p.material_index = 0
c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); c.data.foreach_set('color', paint.astype(np.float32).ravel()); me.color_attributes.render_color_index = me.color_attributes.active_color_index = 0
suit = bpy.data.objects.new('suit', me); C.scene.collection.objects.link(suit)
for i, n in enumerate(BONES):
    g = suit.vertex_groups.new(name=n)
    for j in np.nonzero(W[:, i] > .002)[0]: g.add([int(j)], float(W[j, i]), 'REPLACE')
at = {'pelvis': Vector((0, -.12, -.76)), 'belly': Vector((0, -.10, -.56)), 'chest': Vector((0, -.07, -.20))}
for s in (1, -1):
    S = SIDE[s]; A = Vector((SHOULDER.x * s, SHOULDER.y, SHOULDER.z)); d = arm_turn(s) @ Vector((0, 1, 0)); H = Vector((HIP.x * s, HIP.y, HIP.z))
    at |= {'cap' + S: A, 'arm' + S: A, 'upper' + S: A, 'fore' + S: A + d * UPPER, 'hip' + S: H, 'thigh' + S: H, 'shin' + S: H - Vector((0, 0, .44)), 'foot' + S: H - Vector((0, 0, .88))}
ad = bpy.data.armatures.new('suitbones'); ao = bpy.data.objects.new('suitbones', ad); C.scene.collection.objects.link(ao); C.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
for n in BONES: e = ad.edit_bones.new(n); e.head = at[n]; e.tail = at[n] + Vector((0, .02, 0)); e.roll = 0
bpy.ops.object.mode_set(mode='OBJECT'); suit.parent = ao; m = suit.modifiers.new('a', 'ARMATURE'); m.object = ao
def export(name, objs, **more):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT(name), use_selection=True, export_format='GLB', export_yup=True, export_animations=False, export_skins=True, **more); print('#' + name, round(os.path.getsize(OUT(name)) / 1e6, 2), 'MB')
export('suit', [ao, suit], export_vertex_color='ACTIVE', export_all_vertex_colors=True)
# The hands come from hand.py, which is newer than the arms this jacket was fitted on: never write arms.glb here.
export('legs', [o for o in legs if o != trousers])
for o in list(bpy.data.objects):
    if o not in (ao, suit): bpy.data.objects.remove(o)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, '.check', 'art', 'suit.blend'))
