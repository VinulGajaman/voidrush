"""Photographs real twigs from the scanned trees as flat pictures: colour, direction, shade. Run: blender -b -P blender/forest/cards.py"""
import bpy, sys, os, json, math, numpy as np
ROOT = os.path.abspath('.'); sys.path.insert(0, os.path.join(ROOT, 'blender/forest'))
from gl import Gltf, repeats
SRC, OUT = 'art/source/forest', 'art/forest/cards'; os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(3)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.transparent_max_bounces = 64; sc.render.film_transparent = True; sc.view_settings.view_transform = 'Raw'
try:
    pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices(); [setattr(d, 'use', True) for d in pr.devices]; sc.cycles.device = 'GPU'
except Exception as e: print('cpu', e)
vl = sc.view_layers[0]; vl.use_pass_normal = vl.use_pass_diffuse_color = vl.use_pass_ambient_occlusion = True
w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = 0.35
im = sc.render.image_settings; im.media_type = 'MULTI_LAYER_IMAGE' if 'media_type' in im.bl_rna.properties else None; im.file_format = 'OPEN_EXR_MULTILAYER'; im.color_depth = '16'
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); cam.data.type = 'ORTHO'; cam.location = (0, 0, 20); cam.data.clip_end = 60; sc.collection.objects.link(cam); sc.camera = cam

def paint(name, tex):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(ROOT, tex)); nt.links.new(t.outputs['Color'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 1
    shape = os.path.join(ROOT, os.path.dirname(os.path.dirname(tex)), 'shape.png')
    if os.path.exists(shape) and 'branch' not in tex: a = nt.nodes.new('ShaderNodeTexImage'); a.image = bpy.data.images.load(shape); a.image.colorspace_settings.name = 'Non-Color'; nt.links.new(a.outputs['Color'], b.inputs['Alpha'])
    return m
def mesh(p, uv, i, mat):
    used, back = np.unique(i, return_inverse=True); i = back.reshape(-1, 3); me = bpy.data.meshes.new('m'); me.from_pydata(p[used].tolist(), [], i.tolist()); l = me.uv_layers.new()
    c = uv[used][i.ravel()].copy(); c[:, 1] = 1 - c[:, 1]; l.data.foreach_set('uv', c.ravel().astype('f4')); me.materials.append(mat); me.shade_smooth(); o = bpy.data.objects.new('o', me); sc.collection.objects.link(o); return o
def shoot(name, things, wide, tall, size):
    """`things` lie in the plane of the picture: x right, y up, z to the eye."""
    os_ = [mesh(*t) for t in things]; sc.render.resolution_x, sc.render.resolution_y = size; sc.render.resolution_percentage = 100
    cam.data.ortho_scale = max(wide, tall) ; sc.render.filepath = os.path.join(ROOT, OUT, name + '.exr'); bpy.ops.render.render(write_still=True)
    for o in os_: bpy.data.objects.remove(o)
info = {}
# --- sprays of the fir
G = Gltf(f'{SRC}/fir_tree_01/fir_tree_01.gltf'); parts = {(n['name'], m): a for n, m, a in G.parts()}
twig = paint('fir', f'{SRC}/fir_tree_01/textures/fir_tree_01_twig_diff_2k.jpg')
# One little twig stands on the real tree 572 times. Put along a stem as firs grow them, many of them make one full, flat branch.
from mathutils.kdtree import KDTree
class cKDTree:
    def __init__(self, p):
        self.t = KDTree(len(p)); [self.t.insert(v, i) for i, v in enumerate(p.tolist())]; self.t.balance()
    def query(self, q): d = np.array([self.t.find(v)[2] for v in q.tolist()]); return d, None
a = parts[('fir_tree_01_a_LOD0', 'fir_tree_01_twig')]; bark = cKDTree(parts[('fir_tree_01_a_LOD0', 'fir_tree_01_bark')]['p']); N = 2583; tri = a['i']; tri = tri[tri[:, 0] < N]; forms = []
for k in range(0, 572, 7):
    q = a['p'][k * N:(k + 1) * N]; d, _ = bark.query(q[::5]); j = int(np.argmin(d)) * 5
    if d.min() > 0.02: continue
    root = q[j]; y = q.mean(0) - root; y /= np.linalg.norm(y); e = q - root; e = e - np.outer(e @ y, y); val, v = np.linalg.eigh(e.T @ e); z = v[:, np.argsort(val)[1]]; z = z - (z @ y) * y; z /= np.linalg.norm(z); x = np.cross(y, z); forms.append(np.stack([(q - root) @ x, (q - root) @ y, (q - root) @ z], 1))
print('twigs', len(forms), np.ptp(forms[0], axis=0))
for j in range(4):
    r = np.random.default_rng(20 + j); L, W = 2.4, 1.2; things = []; P_, U_, I_ = [], [], []; count = 0
    def twist(q, turn, roll, k, at):
        global count
        c, s_ = math.cos(roll), math.sin(roll); q = np.stack([q[:, 0] * c + q[:, 2] * s_, q[:, 1], -q[:, 0] * s_ + q[:, 2] * c], 1) * k; c, s_ = math.cos(turn), math.sin(turn); q = np.stack([q[:, 0] * c + q[:, 1] * s_, -q[:, 0] * s_ + q[:, 1] * c, q[:, 2]], 1) + at
        P_.append(q); U_.append(a['uv'][:N]); I_.append(tri + count * N); count += 1
    bow = r.uniform(-0.05, 0.05); mid = lambda t: np.array([bow * math.sin(t * 3), -L / 2 + 0.03 + t * (L - 0.45), 0.0])
    n = 11
    for k in range(n):
        t = 0.07 + 0.86 * k / (n - 1)
        for side in (-1, 1):
            wide = 0.36 + 0.42 * math.sin(math.pi * min(1, t * 1.05 + 0.16)) ** 0.8 + r.uniform(-0.05, 0.05); g = forms[r.integers(len(forms))]
            twist(g, side * (0.98 - 0.25 * t + r.uniform(-0.12, 0.12)), r.uniform(-0.5, 0.5), wide / np.ptp(g[:, 1]) * 0.94, mid(t + side * 0.02) + [0, 0, r.uniform(-0.02, 0.03)])
    g = forms[r.integers(len(forms))]; twist(g, 0.05, 0, 0.5 / np.ptp(g[:, 1]), mid(0.98))
    ts = np.linspace(0, 1, 24); ring = [(mid(t) + [math.cos(b_) * 0.011 * (1.2 - t), 0, math.sin(b_) * 0.011 * (1.2 - t)]) for t in ts for b_ in np.arange(6) / 6 * 6.283]; ir = [(k * 6 + m, k * 6 + (m + 1) % 6, (k + 1) * 6 + (m + 1) % 6) for k in range(23) for m in range(6)] + [(k * 6 + m, (k + 1) * 6 + (m + 1) % 6, (k + 1) * 6 + m) for k in range(23) for m in range(6)]
    stem = bpy.data.materials.new('stem'); stem.use_nodes = True; next(n_ for n_ in stem.node_tree.nodes if n_.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.075, 0.05, 0.03, 1)
    p_ = np.concatenate(P_); shoot(f'fir{j}', [(p_, np.concatenate(U_), np.concatenate(I_), twig), (np.array(ring), np.zeros((len(ring), 2)), np.array(ir), stem)], W, L, (512, 1024)); info[f'fir{j}'] = [W, L]; print('fir', j, np.ptp(p_, axis=0))
# --- clusters of leaves with their twigs
for f, lm, bm, radius, name in [('tree_small_02', 'tree_small_02_leaves', 'tree_small_02_branches', 0.62, 'small'), ('island_tree_01', 'island_tree_01_leaves', 'island_tree_01_branches', 0.55, 'island')]:
    P = {m: a for n, m, a in Gltf(f'{SRC}/{f}/{f}.gltf').parts()}; tex = f'{SRC}/{f}/textures/'; files = os.listdir(tex)
    ml = paint(f + 'l', tex + next(x for x in files if 'leaves_diff' in x)); mb = paint(f + 'b', tex + next(x for x in files if 'branch' in x and 'diff' in x))
    L, B = P[lm], P[bm]; cl = L['p'][L['i'][:, 0]]; cb = B['p'][B['i'][:, 0]]; thin = cl[::25]; sub = cl[rng.integers(0, len(cl), 150)]; best = []
    for c in sub:
        d = np.linalg.norm(thin - c, axis=1) < radius; k = d.sum(); best.append((k, c))
    best.sort(key=lambda t: -t[0]); used = []
    for k, c in best:
        if len(used) == 2: break
        if any(np.linalg.norm(c - u) < radius * 2 for u in used): continue
        used.append(c); j = len(used) - 1; out = c - np.array([0, c[1] * 0.85, 0]); out /= np.linalg.norm(out) + 1e-6; z = out * 0.75 + np.array([0, 0.66, 0]); z /= np.linalg.norm(z); x = np.cross([0, 1, 0], z); x /= np.linalg.norm(x); y = np.cross(z, x); R = np.stack([x, y, z], 1); things = []
        for a, cc, m in ((L, cl, ml), (B, cb, mb)):
            # An uneven border, so that the picture is a branch and no ball.
            q = (cc - c) @ R; ang = np.arctan2(q[:, 1], q[:, 0]); lim = radius * (0.8 + 0.1 * np.sin(ang * 2 + j * 2) + 0.08 * np.sin(ang * 7 + 1 + j) + 0.08 * np.sin(ang * 17 + 2)); i = a['i'][(np.hypot(q[:, 0], q[:, 1]) < lim) & (np.abs(q[:, 2]) < radius * 0.8)]
            if len(i): things.append(((a['p'] - c) @ R, a['uv'], i, m))
        size = radius * 2.12; shoot(f'{name}{j}', things, size, size, (512, 512)); info[f'{name}{j}'] = [round(size, 3)] * 2; print(name, j, k)
# --- whole small plants, from the side: for places further away
def plant(name, f, want, size):
    things = []; tex = f'{SRC}/{f}/textures/'; m = paint(name, tex + next(x for x in os.listdir(tex) if 'diff' in x)); lo, hi = np.full(3, 9.), np.full(3, -9.); got = []
    for n, _, a in Gltf(f'{SRC}/{f}/{f}.gltf').parts():
        if want and not n['name'].startswith(want): continue
        got.append(a); q = a['p']; lo = np.minimum(lo, q.min(0)); hi = np.maximum(hi, q.max(0))
    c = (lo + hi) / 2; tall = max(hi[1] - lo[1], (hi[0] - lo[0]) * size[1] / size[0]) * 1.02
    for a in got: q = a['p'] - np.array([c[0], lo[1] + tall / 2 - 0.004, c[2]]); things.append((q, a['uv'], a['i'], m))
    shoot(name, things, tall * size[0] / size[1], tall, size); info[name] = [round(float(tall * size[0] / size[1]), 3), round(float(tall), 3)]
plant('fernb', 'fern_02', 'fern_02_b', (512, 512)); plant('fernc', 'fern_02', 'fern_02_c', (512, 512))
plant('vinea', 'nettle_plant', 'nettle_plant_tall_a', (256, 512)); plant('vineb', 'nettle_plant', 'nettle_plant_tall_b', (256, 512))
json.dump(info, open(f'{OUT}/cards.json', 'w')); print(info)
