"""Takes pictures of the film: blender -b art/build/film.blend --python blender/shoot.py -- <folder> <size %> <samples> <a-b[:step] or a,b,c>"""
import bpy, sys, os, time
out, size, samples, what = sys.argv[sys.argv.index('--') + 1:][:4]; S = bpy.context.scene; S.render.resolution_percentage = int(size); S.cycles.samples = int(samples); os.makedirs(out, exist_ok=True)
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
if '-' in what: a, b = what.split('-'); b, st = (b.split(':') + ['1'])[:2]; frames = range(int(a), int(b) + 1, int(st))
else: frames = [int(v) for v in what.split(',')]
# Only what these pictures can see.
import json
I = json.load(open('D:/Vinul/Game/art/build/film.json')); W = I['wild']; F = I['fps']; last, first = max(frames), min(frames); G0, GONE = int(I['glass']['film'] * F) - 3, int((W['ahead'] + 1) * F)
for o in list(bpy.data.objects):
    if (last < G0 and o.name.startswith(('shards', 'dust', 'name', 'nlight', 'out_kit', 'out_ext', 'out_mod'))) or (first > GONE and (o.name.startswith(('air','beam','motes','shaft','siren','lab_Mat', 'lab_Stan', 'lab_Material', 'robA', 'robB', 'energy')) or o.name.startswith(('guard', 'body', 'kit')))) or (o.name.startswith('arc') and not (first < 620 and last > 520)): bpy.data.objects.remove(o)
for o in bpy.data.objects:
    if o.type == 'LIGHT': o.visible_camera = o.visible_transmission = False
for f in frames:
    path = f'{out}/{f:04d}.png'
    if os.path.exists(path) and os.path.getsize(path) > 1000: continue
    t = time.time(); S.frame_set(f); u = time.time(); S.render.filepath = path; bpy.ops.render.render(write_still=True); print('#', f, round(u - t, 1), round(time.time() - u, 1), flush=True)
