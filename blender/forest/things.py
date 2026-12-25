"""Makes the scanned rocks, logs and plants light enough for a game. Run: blender -b --factory-startup -P blender/forest/things.py"""
import bpy, sys, os, json, numpy as np
sys.path.insert(0, 'blender/forest'); from gl import Gltf
SRC = 'art/source/forest'
# source, piece, name in the game, how many triangles, layer of its picture, is it a plant
LAYERS = ['rock_moss_set_01', 'rock_moss_set_02', 'boulder_01', 'dead_tree_trunk', 'tree_stump_01', 'pine_roots', 'dry_branches_medium_01', 'fern_02', 'shrub_02', 'nettle_plant', 'weed_plant_02', 'grass_medium_01', 'moss_01']
LIST = [('rock_moss_set_01', f'rock_moss_set_01_rock0{k}', f'rock{k}', 700) for k in (1, 2, 3, 4, 5, 6)] + [('rock_moss_set_02', f'rock_moss_set_02_rock{k}', f'stone{j}', 620) for j, k in enumerate(('07', '09', '10', '12'))] + [
    ('boulder_01', 'boulder_01', 'boulder', 1300), ('dead_tree_trunk', 'dead_tree_trunk', 'trunk', 1700), ('tree_stump_01', 'tree_stump_01', 'stump', 1300), ('pine_roots', 'pine_roots_a', 'roots', 1500),
    ('dry_branches_medium_01', 'dry_branches_medium_01_a', 'sticks0', 420), ('dry_branches_medium_01', 'dry_branches_medium_01_b', 'sticks1', 420),
    ('fern_02', 'fern_02_b', 'fern0', 1100), ('fern_02', 'fern_02_c', 'fern1', 1100), ('fern_02', 'fern_02_a', 'fern2', 500), ('shrub_02', 'shrub_02_b', 'shrub0', 1500), ('shrub_02', 'shrub_02_d', 'shrub1', 1500),
    ('nettle_plant', 'nettle_plant_medium_a_LOD0', 'nettle', 1300), ('weed_plant_02', 'weed_plant_02_a_LOD0', 'weed0', 700), ('weed_plant_02', 'weed_plant_02_c_LOD0', 'weed1', 600),
    ('grass_medium_01', 'grass_medium_01_mid_a_LOD0', 'grass0', 700), ('grass_medium_01', 'grass_medium_01_mid_b_LOD0', 'grass1', 700), ('moss_01', 'moss_01_c_LOD0', 'moss', 300)]
PLANTS = ('fern', 'shrub', 'nettle', 'weed', 'grass', 'moss'); cache = {}; out = {}; blob = b''; sc = bpy.context.scene
for src, piece, name, want in LIST:
    if src not in cache: cache[src] = list(Gltf(f'{SRC}/{src}/{src}.gltf').parts())
    got = [a for n, _, a in cache[src] if n['name'] == piece]
    if not got: print('MISSING', piece, [n['name'] for n, _, _ in cache[src]]); continue
    a = got[0]; plant = name.startswith(PLANTS); p = a['p'].astype('f8'); used, back = np.unique(a['i'], return_inverse=True); tri = back.reshape(-1, 3); p = p[used]; uv = a['uv'][used]
    # Points that were only split for the picture are joined again, else the surface tears while it gets simpler.
    me = bpy.data.meshes.new(name); me.from_pydata(p.tolist(), [], tri.tolist()); l = me.uv_layers.new(); l.data.foreach_set('uv', uv[tri.ravel()].astype('f4').ravel()); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); bpy.context.view_layer.objects.active = o
    w = o.modifiers.new('w', 'WELD'); w.merge_threshold = 1e-5; d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, want / len(tri)); d.use_collapse_triangulate = True
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = ev.to_mesh(); m.calc_loop_triangles(); nl = len(m.loops); vi = np.empty(nl, 'i4'); m.loops.foreach_get('vertex_index', vi); co = np.empty(len(m.vertices) * 3, 'f4'); m.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    no = np.empty(len(m.vertices) * 3, 'f4'); m.vertices.foreach_get('normal', no); no = no.reshape(-1, 3); u = np.empty(nl * 2, 'f4'); m.uv_layers[0].data.foreach_get('uv', u); u = u.reshape(-1, 2); lt = np.empty(len(m.loop_triangles) * 3, 'i4'); m.loop_triangles.foreach_get('loops', lt)
    key = np.concatenate([co[vi], u], 1).round(5); q, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); P, N, U = co[vi][first], no[vi][first], u[first]; I = inv.ravel()[lt]
    low, high = P.min(0), P.max(0); mid = (low + high) / 2; P = P - np.array([mid[0], low[1], mid[2]]); tall = high[1] - low[1]
    h = np.clip(P[:, 1] / tall, 0, 1); far = np.hypot(P[:, 0], P[:, 2]); far = far / max(far.max(), 1e-3); c = np.ones((len(P), 4)); c[:, 3] = LAYERS.index(src) / 255
    if plant: N = N * np.sign(N[:, 1:2] + 1e-6) * .45 + np.array([0, .8, 0]) + P * [1, 0, 1] / max(np.abs(P).max(), 1e-3) * .4; N /= np.linalg.norm(N, axis=1, keepdims=True); c[:, 0] = .35 + .65 * np.clip(h * .8 + far * .5, 0, 1); c[:, 1] = np.clip(h * .6 + far * .4, 0, 1); c[:, 2] = (np.arctan2(P[:, 2], P[:, 0]) / 6.283 + .5)
    else: c[:, 0] = .55 + .45 * np.clip(h * 3, 0, 1); c[:, 1] = 0; c[:, 2] = 0
    head = {'n': len(P), 'i': len(I), 'at': len(blob), 'low': P.min(0).round(3).tolist(), 'high': P.max(0).round(3).tolist()}; nq = np.zeros((len(P), 4), 'i1'); nq[:, :3] = np.round(N * 127)
    for v in (P.astype('<f4'), nq, U.astype('<f4'), np.round(c * 255).astype('u1'), I.astype('<u2')): b = v.tobytes(); blob += b + b'\0' * (-len(b) % 4)
    out[name] = head; print(name, len(tri), '->', len(I) // 3, 'points', len(P), 'size', (high - low).round(2), 'uv', u.min(0).round(2), u.max(0).round(2)); ev.to_mesh_clear(); bpy.data.objects.remove(o)
os.makedirs('public/art/forest', exist_ok=True); h = json.dumps(out).encode(); h += b' ' * (-len(h) % 4); open('public/art/forest/things.bin', 'wb').write(np.uint32(len(h)).tobytes() + h + blob); print('MB', round(len(blob) / 1e6, 2))
