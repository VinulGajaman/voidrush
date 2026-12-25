# Turns the approved arms model into public/art/arms.glb: the right arm only (the game mirrors it), straight fingers, palm down,
# one clean joint per bone. Joints: upper, fore, hand, f<finger><joint> with finger 0 = thumb. Adds a jacket sleeve.
import bpy, bmesh, math, os, json
import numpy as np
from mathutils import Vector, Matrix, Quaternion, noise
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(os.path.join(ROOT, 'art', 'source', 'fps_arms', 'fps_arms.blend')) as (a, b): b.objects = a.objects
for o in b.objects: bpy.context.scene.collection.objects.link(o)
bpy.context.view_layer.update()
rig = bpy.data.objects['Object_4']; arm, glove = bpy.data.objects['Object_7'], bpy.data.objects['Object_8']
MW = rig.matrix_world.copy(); size = 1 / 1.0295

NAMES = {'Arm_1.R': 'upper', 'Arm_2.R': 'fore', 'Hand_1.R': 'hand', 'Hand_2.R': 'hand', 'Finger_1_1.R': 'f00', 'Finger_1_2.R': 'f00', 'Finger_1_3.R': 'f01', 'Finger_1_4.R': 'f02'}
for f, n in ((2, 1), (3, 2), (4, 3), (5, 4)):
    for j in (1, 2, 3): NAMES[f'Finger_{f}_{j}.R'] = f'f{n}{j - 1}'
bone = lambda n: next(pb for pb in rig.pose.bones if pb.name.startswith(n + '_') and '_end' not in pb.name)
tip = lambda n: next(pb for pb in rig.pose.bones if pb.name.startswith(n + '_end'))
head = lambda pb: MW @ pb.head

# Where each source bone should go: a straight arm along +Y (forward), palm down, +X to the right.
def frame(y, up):
    y = y.normalized(); z = (up - y * up.dot(y)).normalized(); return Matrix((y.cross(z), y, z)).transposed()
hand1 = bone('Hand_1.R'); knuckle = {f: head(bone(f'Finger_{f}_1.R')) for f in (2, 3, 4, 5)}
wrist = head(hand1)
fwd = ((knuckle[3] + knuckle[4]) / 2 - wrist).normalized()
across = (knuckle[2] - knuckle[5]).normalized()       # little finger to index
back = across.cross(fwd); thumb_tip = head(tip('Finger_1_4.R'))
curl = head(tip('Finger_3_3.R')) - knuckle[3]
if back.dot(curl) > 0: back = -back                    # fingers curl away from the back of the hand
F0 = frame(fwd, back)
moves, joints = {}, {}
def rotation_to(src, dst): return dst @ src.transposed()
hand_rot = rotation_to(F0, Matrix.Identity(3))
to_hand = lambda p: hand_rot @ (p - wrist) * size
joints['hand'] = Vector((0, 0, 0))
for n in ('Hand_1.R', 'Hand_2.R'): moves[n] = (hand_rot, wrist, Vector((0, 0, 0)))
for f in (2, 3, 4, 5):
    chain = [bone(f'Finger_{f}_{j}.R') for j in (1, 2, 3)]
    pts = [head(p) for p in chain] + [head(tip(f'Finger_{f}_3.R'))]
    at = to_hand(pts[0]); splay = {2: .06, 3: .015, 4: -.03, 5: -.09}[f]  # radians outward, thumb side positive
    side = 1 if to_hand(knuckle[2]).x > to_hand(knuckle[5]).x else -1
    direction = Vector((side * math.sin(splay), math.cos(splay), 0))
    # The bend axis of the finger is the normal of the plane its bent joints lie in.
    normal = (pts[1] - pts[0]).cross(pts[3] - pts[1]).normalized()
    if (hand_rot @ normal).x > 0: normal = -normal
    for j in range(3):
        d = (pts[j + 1] - pts[j]).normalized(); n = (normal - d * normal.dot(d)).normalized()
        src = Matrix((-n, d, (-n).cross(d))).transposed()
        x = Vector((direction.y, -direction.x, 0)); dst = Matrix((x, direction, x.cross(direction))).transposed()
        moves[f'Finger_{f}_{j + 1}.R'] = (rotation_to(src, dst), pts[j], at.copy()); joints[f'f{f - 1}{j}'] = at.copy()
        at = at + direction * (pts[j + 1] - pts[j]).length * size
    joints[f'f{f - 1}t'] = at
# The thumb keeps its natural rest, only its last joints straighten.
chain = [bone(f'Finger_1_{j}.R') for j in (1, 2, 3, 4)]; pts = [head(p) for p in chain] + [thumb_tip]
for j, n in ((0, 'Finger_1_1.R'), (1, 'Finger_1_2.R')): moves[n] = (hand_rot, wrist, Vector((0, 0, 0)))
joints['f00'] = to_hand(pts[0]); at = to_hand(pts[2]); base = (to_hand(pts[2]) - to_hand(pts[0])).normalized()
for j in (2, 3):
    d = (hand_rot @ (pts[j + 1] - pts[j])).normalized(); turn = d.rotation_difference((d * .35 + base * .65).normalized()).to_matrix()
    moves[f'Finger_1_{j + 1}.R'] = (turn @ hand_rot, pts[j], at.copy()); joints[f'f0{j - 1}'] = at.copy()
    at = at + turn @ (hand_rot @ (pts[j + 1] - pts[j])) * size
joints['f0t'] = at
elbow, shoulder = head(bone('Arm_2.R')), head(bone('Arm_1.R'))
for n, a_, b_, start in (('Arm_2.R', elbow, wrist, -(wrist - elbow).length * size), ('Arm_1.R', shoulder, elbow, -((wrist - elbow).length + (elbow - shoulder).length) * size)):
    d = (b_ - a_).normalized(); hinge = (elbow - shoulder).cross(wrist - elbow).normalized()
    up = hinge.cross(d) if n == 'Arm_1.R' else back
    moves[n] = (rotation_to(frame(d, up if n == 'Arm_2.R' else back), Matrix.Identity(3)), a_, Vector((0, start, 0)))
joints['fore'] = moves['Arm_2.R'][2]; joints['upper'] = moves['Arm_1.R'][2]
handed = 1 if joints['f10'].x < joints['f40'].x else -1    # right hand, palm down, fingers forward: thumb on the left (-X)
print('#thumb side ok', handed == 1, {k: [round(c, 4) for c in v] for k, v in joints.items()})

# Deform every vertex with those moves, using the model's own weights.
ORDER = ['upper', 'fore', 'hand'] + [f'f{f}{j}' for f in range(5) for j in range(3)]
def rebuild(o, name):
    dg = bpy.context.evaluated_depsgraph_get(); ev = o.evaluated_get(dg); me = ev.to_mesh()
    world = [ev.matrix_world @ v.co for v in me.vertices]; normals = [(ev.matrix_world.to_3x3() @ n.vector).normalized() for n in me.corner_normals]
    group = {g.index: next((k for k in moves if g.name.startswith(k + '_')), None) for g in o.vertex_groups}
    keep, pos, ws, rots = {}, [], [], []
    for v in o.data.vertices:
        w = {}
        for g in v.groups:
            if group[g.group] and g.weight > .001: w[group[g.group]] = w.get(group[g.group], 0) + g.weight
        total = sum(w.values())
        if total < .5: continue
        p = Vector(); r = np.zeros((3, 3)); ww = {}
        for k, x in w.items():
            rot, src, dst = moves[k]; p += (rot @ (world[v.index] - src) * size + dst) * (x / total)
            r += np.array(rot) * (x / total); ww[NAMES[k]] = ww.get(NAMES[k], 0) + x / total
        keep[v.index] = len(pos); pos.append(p); ws.append(ww); rots.append(Matrix(r.tolist()))
    faces = [p for p in me.polygons if all(i in keep for i in p.vertices)]
    m = bpy.data.meshes.new(name); m.from_pydata(pos, [], [[keep[i] for i in p.vertices] for p in faces])
    uv = m.uv_layers.new(name='UVMap'); src_uv = me.uv_layers[0]; ns = []
    li = 0
    for p in faces:
        for l in p.loop_indices:
            uv.data[li].uv = src_uv.data[l].uv; ns.append((rots[keep[me.loops[l].vertex_index]] @ normals[l]).normalized()); li += 1
    m.materials.append(o.data.materials[0]); m.shade_smooth(); m.normals_split_custom_set(ns)
    n = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(n)
    for b_ in ORDER: n.vertex_groups.new(name=b_)
    for i, w in enumerate(ws):
        for k, x in w.items(): n.vertex_groups[k].add([i], x, 'REPLACE')
    print('#mesh', name, len(pos), 'verts', len(faces), 'faces')
    return n
skin, hand = rebuild(arm, 'arm'), rebuild(glove, 'hand')

# Jacket sleeve: a tube of cloth longer than the arm, pushed together over it by the cloth simulation so that it wrinkles by itself.
fore_len = -joints['fore'].y; cuff = joints['fore'].y + fore_len * .52
ys = [v.co.y for v in skin.data.vertices]
def ring_at(y):
    near = [v.co for v in skin.data.vertices if abs(v.co.y - y) < .022]
    c = sum(near, Vector()) / len(near); return Vector((c.x, y, c.z)), max(math.hypot(p.x - c.x, p.z - c.z) for p in near)
SIDES, RINGS, EXTRA = 56, 120, 1.2
lo = min(ys) + .03; start = lo
table = [ring_at(lo + (cuff - lo) * i / 40) for i in range(41)]
def along(k):
    k = min(max(k, 0), 1) * 40; i = min(39, int(k)); f = k - i
    return table[i][0].lerp(table[i + 1][0], f), table[i][1] * (1 - f) + table[i + 1][1] * f
bm = bmesh.new(); rings = []
for i in range(RINGS + 1):
    k = i / RINGS; c, r = along(k * 1.0); y = cuff - (cuff - start) * EXTRA * (1 - k); ring = []
    r = r + .013 - .0065 * k
    for q in range(SIDES):
        t = q / SIDES * 2 * math.pi; j = .0012 * noise.noise(Vector((math.cos(t) * 2, k * 22, math.sin(t) * 2)))
        ring.append(bm.verts.new((c.x + math.cos(t) * (r + j), y, c.z + math.sin(t) * (r + j))))
    rings.append(ring)
for i in range(RINGS):
    for q in range(SIDES): bm.faces.new((rings[i][q], rings[i][(q + 1) % SIDES], rings[i + 1][(q + 1) % SIDES], rings[i + 1][q]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('sleeve'); bm.to_mesh(me); bm.free()
sleeve = bpy.data.objects.new('sleeve', me); bpy.context.scene.collection.objects.link(sleeve)
pin = sleeve.vertex_groups.new(name='pin'); pin.add(list(range(SIDES * 2)) + list(range(SIDES * (RINGS - 2), SIDES * (RINGS + 1))), 1, 'REPLACE')
sleeve.shape_key_add(name='Basis'); push = sleeve.shape_key_add(name='push')
for v in sleeve.data.vertices:
    k = (v.index // SIDES) / RINGS; push.data[v.index].co.y = start + (cuff - start) * k
scene = bpy.context.scene; scene.frame_start, scene.frame_end = 1, 70
push.value = 0; push.keyframe_insert('value', frame=1); push.value = 1; push.keyframe_insert('value', frame=46)
skin.modifiers.new('hit', 'COLLISION'); skin.collision.thickness_outer = .004; skin.collision.cloth_friction = 12
cl = sleeve.modifiers.new('cloth', 'CLOTH'); st = cl.settings
st.vertex_group_mass = 'pin'; st.quality = 7; st.mass = .12; st.tension_stiffness = st.compression_stiffness = 22; st.shear_stiffness = 8; st.bending_stiffness = .35; st.air_damping = 3
cl.collision_settings.distance_min = .003; cl.collision_settings.use_self_collision = True; cl.collision_settings.self_distance_min = .002
cl.point_cache.frame_start, cl.point_cache.frame_end = 1, 70
for f_ in range(1, 71): scene.frame_set(f_)
ev = sleeve.evaluated_get(bpy.context.evaluated_depsgraph_get()); pts = [v.co.copy() for v in ev.to_mesh().vertices]
bad = sum(1 for p in pts if p.length > 1.5)
skin.modifiers.remove(skin.modifiers['hit']); bpy.data.objects.remove(sleeve)
# Rebuild it with a folded cuff, texture coordinates and joints.
bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
rows = [[pts[i * SIDES + q] for q in range(SIDES)] for i in range(RINGS + 1)]
c, _ = along(1); last = rows[-1]
hem = lambda out, dy: [Vector((c.x + (p.x - c.x) * out, p.y + dy, c.z + (p.z - c.z) * out)) for p in last]
rows += [hem(1.03, .0015), hem(1.045, .005), hem(1.045, .019), hem(1.03, .0225), hem(.99, .0225), hem(.94, .018), hem(.93, .0)]
vr = [[bm.verts.new(p) for p in r] for r in rows]
for i in range(len(vr) - 1):
    for q in range(SIDES):
        f = bm.faces.new((vr[i][q], vr[i][(q + 1) % SIDES], vr[i + 1][(q + 1) % SIDES], vr[i + 1][q])); f.smooth = True
        for l, (u, v) in zip(f.loops, ((q, i), (q + 1, i), (q + 1, i + 1), (q, i + 1))): l[uvl].uv = (u / SIDES * 3, v / RINGS * 5.5)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('sleeve'); bm.to_mesh(me); bm.free()
sm = bpy.data.materials.new('kit_cloth'); sm.use_nodes = True; me.materials.append(sm)
sleeve = bpy.data.objects.new('sleeve', me); bpy.context.scene.collection.objects.link(sleeve)
for n in ORDER: sleeve.vertex_groups.new(name=n)
for v in me.vertices:
    k = min(1, max(0, (v.co.y - joints['fore'].y + .055) / .11)); k = k * k * (3 - 2 * k)
    if k > 0: sleeve.vertex_groups['fore'].add([v.index], k, 'REPLACE')
    if k < 1: sleeve.vertex_groups['upper'].add([v.index], 1 - k, 'REPLACE')
# Skin that is always covered is removed, so it can never poke through.
bm = bmesh.new(); bm.from_mesh(skin.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < cuff - .1], context='VERTS'); bm.to_mesh(skin.data); bm.free()
print('#sleeve', len(me.vertices), 'lost points', bad)

# A new skeleton whose joints have no turn of their own.
ad = bpy.data.armatures.new('skeleton'); ao = bpy.data.objects.new('skeleton', ad); bpy.context.scene.collection.objects.link(ao)
bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
parent = {'fore': 'upper', 'hand': 'fore', **{f'f{f}0': 'hand' for f in range(5)}, **{f'f{f}{j}': f'f{f}{j - 1}' for f in range(5) for j in (1, 2)}}
for n in ORDER + [f'f{f}t' for f in range(5)]:
    e = ad.edit_bones.new(n); e.head = joints[n]; e.tail = joints[n] + Vector((0, .02, 0)); e.roll = 0
    p_ = parent.get(n) or (n[:2] + '2' if n.endswith('t') else None)
    if p_: e.parent = ad.edit_bones[p_]
    if n.endswith('t'): e.use_deform = True
bpy.ops.object.mode_set(mode='OBJECT')
for o in (skin, hand, sleeve):
    o.parent = ao; md = o.modifiers.new('a', 'ARMATURE'); md.object = ao
bpy.ops.object.select_all(action='DESELECT')
for o in (ao, skin, hand, sleeve): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'art', 'build', 'arms_full.glb'), use_selection=True, export_format='GLB', export_image_format='JPEG', export_image_quality=92, export_yup=True, export_animations=False, export_skins=True)
print('#arms.glb', os.path.getsize(os.path.join(ROOT, 'art', 'build', 'arms_full.glb')) / 1e6)
for o in list(bpy.data.objects):
    if o not in (ao, skin, hand, sleeve): bpy.data.objects.remove(o)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, '.check', 'art', 'arms.blend'))
