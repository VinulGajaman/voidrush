"""The living picture behind the menu: the evening city and the name of splintered glass, one slow breath that begins where it ends.
blender -b art/build/film.blend --python blender/menu.py -- <folder> <size %> <samples> <a-b or a,b,c>"""
import bpy, sys, os, json, math, time
from mathutils import Vector
out, size, samples, what = sys.argv[sys.argv.index('--') + 1:][:4]; S = bpy.context.scene; os.makedirs(out, exist_ok=True); LONG = 288
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
frames = range(int(what.split('-')[0]), int(what.split('-')[1]) + 1) if '-' in what else [int(v) for v in what.split(',')]
I = json.load(open('D:/Vinul/Game/art/build/film.json')); W = I['wild']; F = I['fps']; STILL = int((W['again'] - .6) * F); S.frame_set(STILL)
seen = {o for o in bpy.data.objects if not o.hide_render and (o.type == 'LIGHT' or o.name.startswith(('out_', 'name', 'nlight', 'block', 'roof', 'sun')))}
for o in list(bpy.data.objects):
    if o.type == 'CAMERA': continue
    if o.name.startswith(('shards', 'dust', 'motes', 'hand', 'suit', 'kit', 'body', 'guard', 'arc', 'air', 'energy')) or (o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)): bpy.data.objects.remove(o); continue
    if o.type == 'LIGHT': o.visible_camera = o.visible_transmission = False
cam = S.camera; cam.animation_data_clear(); cam.data.animation_data_clear(); cam.rotation_mode = 'QUATERNION'; S.animation_data_clear()
hut = bpy.data.objects['out_kit_plaster']; hut.data.materials.clear(); hut.data.materials.append(bpy.data.materials['wall'])   # white plaster would steal the eye
import bmesh
for o in [bpy.data.objects[n] for n in ('out_gun', 'out_amber') if n in bpy.data.objects]:   # all lamp posts between the eye and the name, and right behind it
    bm = bmesh.new(); bm.from_mesh(o.data); M = o.matrix_world
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if abs((M @ v.co).x) < 7 and (M @ v.co).y < 47], context='VERTS'); bm.to_mesh(o.data); bm.free()
nm = bpy.data.objects['name']; g = next(m.node_group for m in nm.modifiers if m.type == 'NODES'); g.animation_data_clear(); nm.animation_data_clear(); nm.hide_render = False
for m in nm.data.materials: m.node_tree.animation_data_clear()
at = nm.matrix_world.translation.copy(); print('#name', at, nm.matrix_world.to_euler(), 'eye', cam.location); ROOF = I['roof']; K = 2.15; nm.scale = (K,) * 3; nm.location = Vector((-.6, 33.5, ROOF + 1.62)); bpy.context.view_layer.update(); at = nm.matrix_world.translation.copy(); S.view_settings.exposure = .55; lit = nm.data.materials[0].node_tree.nodes['light'].outputs[0]
sweep = bpy.data.lights.new('sweep', 'AREA'); sweep.size = .5; sweep.energy = 60; sweep.color = (.55, .80, 1); so = bpy.data.objects.new('sweep', sweep); S.collection.objects.link(so); so.visible_camera = so.visible_transmission = False
S.render.resolution_percentage = int(size); S.cycles.samples = int(samples); cam.data.dof.aperture_fstop = 2.8; cam.data.lens = 24
for f in frames:
    path = f'{out}/{f:04d}.png'
    if os.path.exists(path) and os.path.getsize(path) > 1000: continue
    a = 2 * math.pi * f / LONG; t0 = time.time()
    # A slow oval in the air; the name stands in the upper left, the menu lies on the dark roof below it.
    eye = at + Vector((2.2 + .42 * math.sin(a), -9.2 + .25 * math.cos(a), -.70 + .10 * math.sin(a + .8))); to = at + Vector((2.05 + .12 * math.sin(a), 0, -.12 + .04 * math.cos(a)))
    cam.location = eye; q = (to - eye).to_track_quat('-Z', 'Y'); q.rotate(Vector((0, 1, 0)).rotation_difference(Vector((0, 1, 0)))); cam.rotation_quaternion = q; cam.data.dof.focus_distance = (at - eye).length
    # The splinters breathe, and once in every round a light passes over them.
    g.nodes['A'].outputs[0].default_value = .0012 * (1 - math.cos(a)); g.nodes['B'].outputs[0].default_value = 0; lit.default_value = .62 + .10 * math.sin(2 * a)
    so.location = at + Vector((-4.5 + 9 * ((f / LONG + .15) % 1), -1.6, 1.5)); so.rotation_euler = (at + Vector((so.location.x - at.x, 0, 0)) * .9 - so.location).to_track_quat('-Z', 'Y').to_euler(); sweep.energy = 160 * math.sin(math.pi * ((f / LONG + .15) % 1)) ** 2
    S.render.filepath = path; bpy.ops.render.render(write_still=True); print('#', f, round(time.time() - t0, 1), flush=True)
