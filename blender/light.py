"""blender --background art/build/car.blend --python blender/light.py
Lets light fall into the car and bounce around in it, and writes what arrives at every point into the model: true light of a cabin,
followed ray by ray, instead of a guess. 1 is as bright as under the open sky."""
import bpy, json, numpy as np, os, sys
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'D:/Vinul/Game/public/art/car.glb'
P = json.load(open('D:/Vinul/Game/src/game/carpaint.json')); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 96
sc.cycles.max_bounces = 7; sc.cycles.diffuse_bounces = 7; sc.render.threads_mode = 'FIXED'; sc.render.threads = 6
w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (1, 1, 1, 1); bg.inputs[1].default_value = 1
# Every point has its own colour, so that light comes back brown from the leather and dark from the carbon.
m = bpy.data.materials.new('real'); m.use_nodes = True; t = m.node_tree; b = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); a = t.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'tone'; t.links.new(a.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .7
rows = np.array([[max(.045, p[1] if p[6] != 2 else .04), max(.045, p[2] if p[6] != 2 else .04), max(.047, p[3] if p[6] != 2 else .045)] for p in P], np.float32)
objs = [o for o in sc.objects if o.type == 'MESH' and o.name != 'far']
far = sc.objects.get('far'); far.hide_render = True
for o in objs:
    me = o.data; nl = len(me.loops); q = np.empty(nl * 2, np.float32); me.uv_layers['kind'].data.foreach_get('uv', q); k = np.clip(np.round(q[0::2]), 0, len(P) - 1).astype(int)
    c = me.color_attributes.new('tone', 'FLOAT_COLOR', 'CORNER'); c.data.foreach_set('color', np.c_[rows[k], np.ones(nl)].astype(np.float32).ravel()); me.materials.clear(); me.materials.append(m)
    if o.name.startswith('glass'): o.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=60); g = bpy.context.object; gm = bpy.data.materials.new('g'); gm.use_nodes = True; next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (.12, .12, .12, 1); g.data.materials.append(gm)
bk = sc.render.bake; bk.use_pass_direct = bk.use_pass_indirect = True; bk.use_pass_color = False
for o in objs:
    if o.name.startswith('glass'): continue
    me = o.data; nl = len(me.loops); c = me.color_attributes.new('gi', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = c
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='DIFFUSE', target='VERTEX_COLORS')
    v = np.empty(nl * 4, np.float32); c.data.foreach_get('color', v); v = v.reshape(-1, 4)[:, :3].mean(1); vi = np.empty(nl, np.int64); me.loops.foreach_get('vertex_index', vi); s = np.bincount(vi, v); v = (s / np.maximum(np.bincount(vi), 1))[vi]
    uv = me.uv_layers['kind']; q = np.empty(nl * 2, np.float32); uv.data.foreach_get('uv', q); old = q[1::2].copy(); q[1::2] = np.clip(v, 0, 1); uv.data.foreach_set('uv', q); print('# light', o.name, 'before', round(float(old.mean()), 3), 'now', round(float(v.mean()), 3), 'max', round(float(v.max()), 2), flush=True)
bpy.data.objects.remove(g)
for o in objs:
    for n in ('tone', 'gi'):
        if n in o.data.color_attributes: o.data.color_attributes.remove(o.data.color_attributes[n])
    o.hide_render = False; o.data.materials.clear()
far.data.materials.clear(); far.hide_render = False
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_animations=False, export_materials='NONE', export_vertex_color='NONE', export_tangents=False)
print('# file', os.path.getsize(OUT))
