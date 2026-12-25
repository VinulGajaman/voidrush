"""The car: art/source/car/hypercar.glb -> public/art/car.glb. Run: blender -b --python blender/car.py
Joins its 250 parts into the few that move by themselves. Every point carries the number of its material and its baked
shade, so that the whole car needs one material and one draw call for each part that moves. Forward is -Y in the source and -Z in the game."""
import bpy, sys, numpy as np, math
from mathutils import Matrix, Vector
OUT = 'D:/Vinul/Game/public/art/car.glb'; SRC = 'D:/Vinul/Game/art/source/car/hypercar.glb'
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=SRC)
KIND = dict(plain=0, paint=1, carbon=2, leather=3, cloth=4, white=5, red=6, screen=7, rubber=8, mirror=9, glass=10, lens=11, stitch=12, start=13)
def kind(m):
    n = m.lower()
    for key, k in (('stitch', 'stitch'), ('start_button', 'start'), ('paint', 'paint'), ('carbon_ceramic', 'plain'), ('carbon', 'carbon'), ('leather', 'leather'), ('alcantara', 'cloth'), ('carpet', 'cloth'), ('lining', 'cloth'), ('led_white', 'white'), ('led_red', 'red'), ('screen_graphics', 'screen'), ('rubber', 'rubber'), ('mirror', 'mirror'), ('glass_head', 'lens'), ('glass_tail', 'lens'), ('glass', 'glass')):
        if key in n: return KIND[k]
    return 0
def look(m):
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); i = b.inputs; c = list(i['Base Color'].default_value)[:3]
    return c, i['Roughness'].default_value, i['Metallic'].default_value
PIVOT = {}; PALETTE = []
def group(o):
    names = []; p = o
    while p: names.append(p.name); p = p.parent
    j = ' '.join(names)
    for k in ('FL', 'FR', 'RL', 'RR'):
        if f'Wheel_{k}_' in j: return 'wheel' + k
        if f'Brake_Caliper_{k}' in j or f'Brake_Shield_{k}' in j: return 'hub' + k
    if 'Side_Window_L' in j or 'Side_Window_R' in j: return 'glassL' if '_L_' in j else 'glassR'
    if 'Hinge_L' in j: return 'doorL'
    if 'Hinge_R' in j: return 'doorR'
    if 'Steering_Wheel' in j: return 'steer'
    if 'Wiper' in j: return 'wiper'
    if 'Windshield' in j: return 'glass'
    if any(k in j for k in ('Dashboard', 'Center_Console', 'Seat_', 'Side_Trim', 'Headliner', 'Floor_Pedals')): return 'cabin'
    if any(k in j for k in ('Engine_50', 'Gearbox', 'Exhaust_System', 'Front_Trunk', 'Front_Hood_Liner', 'Engine_Bay')): return None if any(k in j for k in ('Front_Trunk', 'Gearbox', 'Front_Hood_Liner', 'Engine_Bay', 'Exhaust_System')) else 'body'
    return 'body'
# How many triangles a part may keep, by its group and its size.
KEEP = dict(body=.3, cabin=.55, doorL=.5, doorR=.5, steer=.9, wiper=1, glass=.5, glassL=.6, glassR=.6)
parts = {}
for o in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    g = group(o); m = o.data.materials[0]; far = g and g[:3] in ('whe', 'hub')
    if g and far and g[-2:] not in ('FL', 'RL'): g = None if g[:3] == 'whe' else g
    if g is None: continue
    if g == 'doorL' or g == 'glassL' or g == 'doorR' or g == 'glassR': PIVOT[g] = o.matrix_world.translation.copy()
    if g == 'steer': PIVOT[g] = o.matrix_world.translation.copy(); 
    if far: PIVOT[g] = o.matrix_world.translation.copy()
    o.data = o.data.copy(); o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix(); o.data.materials.clear(); me = o.data
    me.attributes.active_color = None
    for a in list(me.color_attributes): me.color_attributes.remove(a)
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    bpy.context.view_layer.objects.active = o
    n = len(me.polygons); r = KEEP.get(g, .4)
    if 'Black_Matte' in m.name and g in ('body', 'doorL', 'doorR') and n > 9000: r = .12        # the inside of the shell
    if 'Tire_Rubber' in m.name: r = .16
    if 'Rim_Dark' in m.name: r = .3
    if 'Titanium' in m.name and n > 9000: r = .06
    if n < 700: r = 1
    if r < 1:
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = r; d.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
    c, rough, metal = look(m); k = kind(m.name); nl = len(me.loops)
    row = [m.name.split('.')[0], *[round(v, 4) for v in (*c, rough, metal)], k]
    if row not in PALETTE: PALETTE.append(row)
    b = me.uv_layers.new(name='kind'); b.data.foreach_set('uv', np.tile([PALETTE.index(row), 1], nl).astype(np.float32))
    parts.setdefault(g, []).append(o)
print('#', {g: sum(len(o.data.polygons) for o in l) for g, l in parts.items()}, flush=True)
objs = {}
for g, l in parts.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in l: o.select_set(True)
    bpy.context.view_layer.objects.active = l[0]; bpy.ops.object.join(); o = l[0]; o.name = o.data.name = g; objs[g] = o
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(34))
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH' or o.name not in objs: bpy.data.objects.remove(o)
# Soft shade from the car on itself, baked into the points: under the dashboard, between the seats, behind the wheels.
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
w = bpy.data.worlds.new('w'); sc.world = w
try: w.light_settings.distance = 0.55
except Exception as e: print(e)
mat = bpy.data.materials.new('m'); mat.use_nodes = True
for o in objs.values(): o.data.materials.append(mat)
for g, o in objs.items():
    if g.startswith('glass'): o.hide_render = True
for g, o in objs.items():
    if g.startswith('glass'): continue
    ao = o.data.color_attributes.new('ao', 'BYTE_COLOR', 'CORNER'); o.data.color_attributes.active_color = ao
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    v = np.empty(len(o.data.loops) * 4, np.float32); ao.data.foreach_get('color', v); v = v.reshape(-1, 4)[:, 0]
    # One value for a point, however many faces meet there.
    vi = np.empty(len(o.data.loops), np.int64); o.data.loops.foreach_get('vertex_index', vi); s = np.bincount(vi, v); c = np.bincount(vi); v = (s / np.maximum(c, 1))[vi]
    uv = o.data.uv_layers['kind']; q = np.empty(len(o.data.loops) * 2, np.float32); uv.data.foreach_get('uv', q); q[1::2] = v; uv.data.foreach_set('uv', q)
    o.data.color_attributes.remove(o.data.color_attributes['ao']); print('# shade', g, round(float(v.mean()), 3), flush=True)
# From here on forward is +Y, which is -Z in the game, and the driver sits on the left.
TURN = Matrix.Rotation(math.pi, 4, 'Z')
for o in objs.values(): o.data.transform(TURN)
PIVOT = {k: TURN @ v for k, v in PIVOT.items()}
# A plain copy for the other cars on the road.
f = objs['body'].copy(); f.data = f.data.copy(); f.name = f.data.name = 'far'; sc.collection.objects.link(f); bpy.context.view_layer.objects.active = f
d = f.modifiers.new('d', 'DECIMATE'); d.ratio = .085; bpy.ops.object.modifier_apply(modifier='d'); objs['far'] = f
for g, o in objs.items():
    if g in PIVOT: o.data.transform(Matrix.Translation(-PIVOT[g])); o.location = PIVOT[g]
    print('#', g, len(o.data.polygons), [round(v, 3) for v in o.location], [round(v, 2) for v in o.dimensions], flush=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_animations=False, export_materials='NONE', export_vertex_color='NONE', export_tangents=False)
import json; json.dump(PALETTE, open('D:/Vinul/Game/src/game/carpaint.json', 'w'), indent=0)
for i, r in enumerate(PALETTE): print('#', i, r)
import os; print('# file', os.path.getsize(OUT))
bpy.ops.wm.save_as_mainfile(filepath='D:/Vinul/Game/art/build/car.blend')
