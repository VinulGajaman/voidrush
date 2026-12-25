# Makes public/art/legs.glb: one right leg, standing straight. Ankle at the origin, toes toward +Y, knee and hip above it.
# Joints: thigh, shin, foot. Trousers are a real cloth simulation, the shoe is built from cross-sections.
import bpy, bmesh, math, os
from mathutils import Vector, noise
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
bpy.ops.wm.read_factory_settings(use_empty=True)
C = bpy.context; scene = C.scene
KNEE, HIP = .44, .88
def link(name, bm, mats, smooth=True):
    me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(bpy.data.materials.get(m) or bpy.data.materials.new(m))
    if smooth: me.shade_smooth()
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o); return o
def curve(points, x):
    for (a, va), (b, vb) in zip(points, points[1:]):
        if x <= b:
            k = max(0, (x - a) / (b - a)); k = k * k * (3 - 2 * k); return va + (vb - va) * k
    return points[-1][1]
LEG = [(0, .04), (.1, .045), (.26, .062), (.38, .054), (.45, .06), (.62, .078), (.88, .092)]
BACK = [(0, -.006), (.12, -.012), (.27, -.028), (.42, -.004), (.7, 0), (.88, 0)]

# The leg inside, only there for the cloth to rest on.
def tube(z0, z1, rings, sides, radius, wobble=0.0):
    bm = bmesh.new(); rows = []
    for i in range(rings + 1):
        z = z0 + (z1 - z0) * i / rings; row = []
        for q in range(sides):
            t = q / sides * math.tau; r = radius(z) + (noise.noise(Vector((math.cos(t) * 2, z * 26, math.sin(t) * 2))) * wobble if wobble else 0)
            row.append(bm.verts.new((math.cos(t) * r, curve(BACK, z) + math.sin(t) * r, z)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for q in range(sides): bm.faces.new((a[q], a[(q + 1) % sides], b[(q + 1) % sides], b[q]))
    return bm
leg = link('body', tube(-.02, .9, 50, 40, lambda z: curve(LEG, z)), ['x'])
leg.modifiers.new('hit', 'COLLISION'); leg.collision.thickness_outer = .004; leg.collision.cloth_friction = 10
SIDES, RINGS, EXTRA = 60, 110, 1.1
scene.gravity = (0, 0, -1.2)  # Low, so that the folds spread along the leg
bottom = .012
cloth = link('cloth', tube(bottom, .88, RINGS, SIDES, lambda z: curve(LEG, z) + curve([(0, .012), (.1, .022), (.45, .021), (.88, .012)], z), .0014), ['x'])
rest = [v.co.copy() for v in cloth.data.vertices]
for v in cloth.data.vertices: v.co.z = .88 - (.88 - v.co.z) * EXTRA
cloth.shape_key_add(name='Basis'); push = cloth.shape_key_add(name='push')
for i, p in enumerate(rest): push.data[i].co = p
pin = cloth.vertex_groups.new(name='pin'); pin.add(list(range(SIDES * 2)) + list(range(SIDES * (RINGS - 2), SIDES * (RINGS + 1))), 1, 'REPLACE')
scene.frame_start, scene.frame_end = 1, 64
push.value = 0; push.keyframe_insert('value', frame=1); push.value = 1; push.keyframe_insert('value', frame=42)
cl = cloth.modifiers.new('cloth', 'CLOTH'); st = cl.settings
st.vertex_group_mass = 'pin'; st.quality = 6; st.mass = .18; st.tension_stiffness = st.compression_stiffness = 24; st.shear_stiffness = 9; st.bending_stiffness = .6; st.air_damping = 3
cl.collision_settings.distance_min = .003; cl.collision_settings.use_self_collision = True; cl.collision_settings.self_distance_min = .002
cl.point_cache.frame_start, cl.point_cache.frame_end = 1, 64
for f in range(1, 65): scene.frame_set(f)
pts = [v.co.copy() for v in cloth.evaluated_get(C.evaluated_depsgraph_get()).to_mesh().vertices]
bpy.data.objects.remove(cloth); bpy.data.objects.remove(leg)
rows = [[pts[i * SIDES + q] for q in range(SIDES)] for i in range(RINGS + 1)]
# A smooth ribbed cuff closes the leg off.
def cuffed(p, i):
    z = bottom + i * .0045; t = math.atan2(p.y - curve(BACK, .02), p.x); r = .052 + .0012 * math.cos(t * 30); return Vector((math.cos(t) * r, curve(BACK, .02) + math.sin(t) * r, z))
keep = next(i for i, r in enumerate(rows) if min(p.z for p in r) > .062)
rows = [[cuffed(p, i) for p in rows[0]] for i in range(9)] + [[(cuffed(p, 9) * (1 - k) + p * k) for p in rows[keep]] for k in (.0, .25, .6)] + rows[keep:]
RINGS = len(rows) - 1
first, mid = rows[0], sum(rows[0], Vector()) / SIDES
hem = lambda out, dz: [Vector((mid.x + (p.x - mid.x) * out, mid.y + (p.y - mid.y) * out, p.z + dz)) for p in first]
rows = [hem(.9, .016), hem(.95, -.001), hem(1.0, -.003)] + rows
bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); vr = [[bm.verts.new(p) for p in r] for r in rows]
for i in range(len(vr) - 1):
    for q in range(SIDES):
        f = bm.faces.new((vr[i][q], vr[i][(q + 1) % SIDES], vr[i + 1][(q + 1) % SIDES], vr[i + 1][q]))
        for l, (u, v) in zip(f.loops, ((q, i), (q + 1, i), (q + 1, i + 1), (q, i + 1))): l[uvl].uv = (u / SIDES * 4, v / RINGS * 8)
trousers = link('trousers', bm, ['kit_cloth'])
print('#trousers', len(trousers.data.vertices), 'widest', max(math.hypot(p.x, p.y) for r in rows for p in r))

# The shoe. All heights are measured from the ankle; the ground is at GROUND.
GROUND = -.088
LONG = [(-.078, .0), (-.07, .021), (-.05, .033), (0, .036), (.05, .037), (.11, .047), (.15, .046), (.185, .034), (.2, .018), (.207, 0)]
SHIFT = [(-.08, 0), (.02, 0), (.12, -.004), (.2, -.012)]
SOLE = [(-.08, .036), (0, .031), (.09, .024), (.16, .024), (.207, .034)]
TOP = [(-.08, .078), (-.03, .083), (.02, .088), (.05, .078), (.1, .052), (.15, .034), (.19, .02), (.207, .004)]
ys = [-.0779, -.076, -.073, -.068, -.06, -.05, -.035, -.02, 0, .02, .04, .06, .08, .1, .12, .14, .16, .175, .187, .196, .202, .2055, .2069]
def upper():
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); rows = []; N = 18
    for y in ys:
        w, base, top, sx = curve(LONG, y), GROUND + curve(SOLE, y) - .004, curve(TOP, y), curve(SHIFT, y); row = []
        for q in range(N + 1):
            t = math.pi * q / N; c, s = math.cos(t), math.sin(t)
            e = .62 if y > .06 else .5
            row.append(bm.verts.new((sx + math.copysign(abs(c) ** e, c) * w * (1 - .3 * s * (1 if y < .05 else .6)), y, base + s ** .8 * top)))
        rows.append(row)
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        for q in range(N):
            f = bm.faces.new((a[q], a[q + 1], b[q + 1], b[q])); f.material_index = 1 if (ys[i] >= .155 or ys[i] < -.06) else 0
            for l, (u, v) in zip(f.loops, ((q, i), (q + 1, i), (q + 1, i + 1), (q, i + 1))): l[uvl].uv = (u / N * 2, v / len(ys) * 3)
    return link('upper', bm, ['kit_upper', 'kit_trim'])
def sole():
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); ring = []
    for y in ys: ring.append((curve(SHIFT, y) + curve(LONG, y), y))
    for y in reversed(ys): ring.append((curve(SHIFT, y) - curve(LONG, y), y))
    rows = []
    # Out from the foot, a groove, the rubber, then in under the shoe.
    for out, k, dz in ((.997, 1, 0), (1.05, 1, -.002), (1.085, .72, 0), (1.07, .5, 0), (1.09, .42, 0), (1.085, .16, 0), (1.05, .14, 0), (1.05, .02, 0), (.98, 0, 0), (.7, 0, .0)):
        rows.append([bm.verts.new((x * out, .06 + (y - .06) * (1 + (out - 1) * .55), GROUND + curve(SOLE, y) * k + dz)) for x, y in ring])
    n = len(ring)
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        for q in range(n):
            if (a[q].co - a[(q + 1) % n].co).length < 1e-6 and (b[q].co - b[(q + 1) % n].co).length < 1e-6: continue
            f = bm.faces.new((a[q], a[(q + 1) % n], b[(q + 1) % n], b[q])); f.material_index = 0 if i < 5 else 1
            for l, (u, v) in zip(f.loops, ((q, i), (q + 1, i), (q + 1, i + 1), (q, i + 1))): l[uvl].uv = (u / 12, v / 3)
    f = bm.faces.new(rows[-1]); f.material_index = 1
    bmesh.ops.triangulate(bm, faces=[f])
    return link('sole', bm, ['kit_sole', 'kit_rubber'])
def surface(x, y):
    """Height of the upper at a point across it."""
    w, base, top = curve(LONG, y), GROUND + curve(SOLE, y) - .004, curve(TOP, y); s = math.sqrt(max(0, 1 - min(1, abs(x) / w) ** 2)); return base + s ** .8 * top
def tubes(name, paths, r, mat):
    bm = bmesh.new()
    for path in paths:
        rows = []
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); a = d.cross(Vector((0, 0, 1))).normalized(); b = a.cross(d)
            rows.append([bm.verts.new(p + a * math.cos(t) * r * 1.7 + b * math.sin(t) * r) for t in (k / 8 * math.tau for k in range(8))])
        for a, b in zip(rows, rows[1:]):
            for q in range(8): bm.faces.new((a[q], a[(q + 1) % 8], b[(q + 1) % 8], b[q]))
    return link(name, bm, [mat])
laces = []
for i in range(5):
    y = .047 + i * .0145; w = .021 - i * .0012
    for s in (-1, 1): laces.append([Vector((s * x, y + (x / w) * .0065, surface(x, y) + .0035 + .0015 * (s > 0))) for x in [w * (k / 6 * 2 - 1) for k in range(7)]])
loop = lambda s: [Vector((s * (.006 + .03 * math.sin(t)), .043 - .012 * math.sin(t) + .02 * (1 - math.cos(t)) * .5, surface(.0, .045) + .005 - .012 * math.sin(t * .8))) for t in (k / 10 * math.pi for k in range(11))]
laces += [loop(-1), loop(1)]
# Padded edges beside the laces.
edges = [[Vector((s * (.026 - k * .0011), .036 + k * .0085, surface(.026 - k * .0011, .036 + k * .0085) + .001)) for k in range(10)] for s in (-1, 1)]
parts = [upper(), sole(), tubes('laces', laces, .0017, 'kit_lace'), tubes('edges', edges, .0022, 'kit_trim')]
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
C.view_layer.objects.active = parts[0]; bpy.ops.object.join(); shoe = C.view_layer.objects.active; shoe.name = 'shoe'

ad = bpy.data.armatures.new('skeleton'); ao = bpy.data.objects.new('skeleton', ad); scene.collection.objects.link(ao)
C.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
for n, z, p in (('thigh', HIP, None), ('shin', KNEE, 'thigh'), ('foot', 0, 'shin')):
    e = ad.edit_bones.new(n); e.head = (0, 0, z); e.tail = (0, .02, z); e.roll = 0
    if p: e.parent = ad.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')
ease = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(min(1, max(0, (x - a) / (b - a))))
for o in (trousers, shoe):
    g = {n: o.vertex_groups.new(name=n) for n in ('thigh', 'shin', 'foot')}
    for v in o.data.vertices:
        if o is shoe: g['foot'].add([v.index], 1, 'REPLACE'); continue
        k = ease(KNEE - .08, KNEE + .08, v.co.z); f = .5 * (1 - ease(.0, .06, v.co.z))
        for n, w in (('thigh', k), ('shin', (1 - k) * (1 - f)), ('foot', (1 - k) * f)):
            if w > .001: g[n].add([v.index], w, 'REPLACE')
    o.parent = ao; m = o.modifiers.new('a', 'ARMATURE'); m.object = ao
bpy.ops.object.select_all(action='DESELECT')
for o in (ao, trousers, shoe): o.select_set(True)
out = os.path.join(ROOT, 'art', 'build', 'legs_full.glb')
bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_format='GLB', export_yup=True, export_animations=False, export_skins=True)
print('#legs.glb', os.path.getsize(out) / 1e6, 'shoe', len(shoe.data.polygons))
