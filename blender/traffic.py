"""The other cars on the road: art/source/traffic/*.glb -> public/art/traffic.glb and traffic.jpg.
Run: blender -b --python blender/traffic.py
Every car becomes one mesh with one picture. The second pair of numbers at each point: what it is made of, and the place of its wheel."""
import bpy, math, numpy as np
from mathutils import Matrix, Vector
S = 'D:/Vinul/Game/art/source/traffic/'; OUT = 'D:/Vinul/Game/public/art/'
LONG = dict(sedan=4.55, suv=4.4, compact=2.75, truck=6.4, security=4.6)
W, H = 2048, 2048
# where each picture goes: x, y, size
SLOT = {}; atlas = np.zeros((H, W, 3), np.float32)
free = [(0, 0, 1024)] + [(x, y, 512) for y in (1024, 1536) for x in (0, 512, 1024, 1536)] + [(1024, 0, 512), (1536, 0, 512)]
atlas[600:1000, 1100:2000] = .8  # plain paint, coloured by the game
KIND = dict(paint=0, dark=1, glass=2, tyre=3, white=4, red=5, amber=6, blue=7)
def pixels(img, size):
    c = img.copy(); c.scale(size, size); a = np.empty(size * size * 4, np.float32); c.pixels.foreach_get(a); bpy.data.images.remove(c); return a.reshape(size, size, 4)[..., :3]
def slot(name, img):
    name = name.replace('_Transperent', '')
    if name in SLOT: return SLOT[name]
    want = 1024 if 'Lights' in name else 512; i = next(i for i, f in enumerate(free) if f[2] == want); x, y, n = free.pop(i); p = pixels(img, n)
    atlas[y:y + n, x:x + n] = p; SLOT[name] = (x, y, n); return SLOT[name]
bpy.ops.wm.read_factory_settings(use_empty=True); done = {}
for car in ('sedan', 'suv', 'compact', 'truck', 'security'):
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=S + car + '.glb'); new = [o for o in bpy.data.objects if o not in before]; keep = []
    for o in [o for o in new if o.type == 'MESH']:
        n = o.name; m = o.data.materials[0]; mn = m.name.split('.')[0]
        if any(k in n for k in ('nterior', 'Steering', 'Suspension', 'Badges', 'Caliper', 'Inner')) or 'badges' in mn: continue
        paint = 'odymat' in mn; k = 'paint' if paint else 'dark'
        if 'Transperent' in mn: k = 'glass'
        if 'eadlight' in n and 'lass' in n: k = 'white'
        if 'aillight' in n: k = 'red'
        if 'linkers' in n: k = 'amber'
        if 'rakelights' in n: k = 'red'
        if 'Reverse' in n or 'eadlights_UCB' in n: k = 'white'
        if 'Lightbar' in n: k = 'blue'
        if 'Tire' in mn: k = 'tyre'
        b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); l = b.inputs['Base Color'].links; img = None; todo = [l[0].from_node] if l else []
        while todo and img is None:
            x = todo.pop()
            if x.type == 'TEX_IMAGE': img = x.image
            else: todo += [k2.from_node for i in x.inputs for k2 in i.links]
        if paint: img = None
        sx, sy, sn = slot(mn, img) if img else (None,) * 3
        o.data = o.data.copy(); me = o.data; me.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix()
        nl = len(me.loops); uv = np.empty(nl * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
        if uv.min() < -.01 or uv.max() > 1.01: print('# tiles', n, uv.min(0), uv.max(0)); uv = uv % 1
        if img: uv = np.stack([(sx + 2 + np.clip(uv[:, 0], 0, 1) * (sn - 4)) / W, (sy + 2 + np.clip(uv[:, 1], 0, 1) * (sn - 4)) / H], 1)
        else: uv = np.tile(np.float32([[1500 / W, 800 / H]]), (nl, 1)); print('# plain', n) if not paint else None
        while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
        a = me.uv_layers.new(name='picture'); a.data.foreach_set('uv', uv.astype(np.float32).ravel()); o['kind'] = KIND[k]; keep.append(o); me.materials.clear()
    lo = np.min([[min(v.co[i] for v in o.data.vertices) for i in range(3)] for o in keep], 0); hi = np.max([[max(v.co[i] for v in o.data.vertices) for i in range(3)] for o in keep], 0)
    k = LONG[car] / (hi[0] - lo[0]); heads = [o for o in keep if o['kind'] == KIND['white'] and 'eadlight' in o.name]; front = np.mean([v.co[0] for o in heads for v in o.data.vertices]) - (lo[0] + hi[0]) / 2
    # Forward becomes +Y, the middle of the floor becomes the origin.
    M = Matrix.Rotation(math.pi / 2 if front > 0 else -math.pi / 2, 4, 'Z') @ Matrix.Scale(k, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    for o in keep:
        me = o.data; me.transform(M); nl = len(me.loops); wheel = o['kind'] == KIND['tyre']; c = np.mean([v.co for v in me.vertices], 0) if wheel else (0, 0, 0)
        ys = [v.co[1] for v in me.vertices]; zs = [v.co[2] for v in me.vertices]
        if wheel: c = (0, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2)
        b = me.uv_layers.new(name='kind'); b.data.foreach_set('uv', np.tile([o['kind'], 1], nl).astype(np.float32)); b = me.uv_layers.new(name='wheel'); b.data.foreach_set('uv', np.tile([c[1], 1 - c[2]], nl).astype(np.float32))
        if wheel: print('#', car, 'wheel', [round(float(x), 2) for x in (np.mean([v.co[0] for v in me.vertices]), c[1], c[2])])
    bpy.ops.object.select_all(action='DESELECT')
    for o in keep: o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]; bpy.ops.object.join(); o = keep[0]; o.name = o.data.name = car; done[car] = o
    for x in new:
        try:
            if x != o and x.name in bpy.data.objects: bpy.data.objects.remove(x)
        except ReferenceError: pass
    print('#', car, len(o.data.polygons), [round(v, 2) for v in o.dimensions], flush=True)
print('#', SLOT)
im = bpy.data.images.new('traffic', W, H); im.pixels.foreach_set(np.concatenate([atlas, np.ones((H, W, 1), np.float32)], 2).ravel()); im.file_format = 'JPEG'; im.filepath_raw = OUT + 'traffic.jpg'; im.save(quality=88)
bpy.ops.object.select_all(action='DESELECT')
for o in done.values(): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT + 'traffic.glb', export_format='GLB', use_selection=True, export_animations=False, export_materials='NONE', export_vertex_color='NONE')
import os; print('# file', os.path.getsize(OUT + 'traffic.glb'), os.path.getsize(OUT + 'traffic.jpg'))
# A picture to judge it.
sc = bpy.context.scene; m = bpy.data.materials.new('v'); m.use_nodes = True; t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = im; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); m.node_tree.links.new(t.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .35
for i, o in enumerate(done.values()): o.data.materials.append(m); o.location.x = i * 3.2
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (.7, .8, .9, 1)
L = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); L.data.energy = 3; L.rotation_euler = (.7, .3, .4); sc.collection.objects.link(L)
c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(c); sc.camera = c; c.data.angle = math.radians(50)
sc.render.resolution_x = 1400; sc.render.resolution_y = 600
for n, at in (('a', (-5, 13, 4)), ('b', (18, -13, 4))): c.location = at; c.rotation_euler = (Vector((6.4, 0, .8)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'D:/Vinul/Game/.check/traffic_{n}.png'; bpy.ops.render.render(write_still=True)
