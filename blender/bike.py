# Makes public/art/forest/bike.bin from "NXR 125 / CRF 230 F" by luisjaime0235 (CC BY): parts that move by themselves, fewer triangles,
# own colours, no brand names, and the things a rally bike has: hand guards, a navigation screen and a bright lamp.
import bpy, bmesh, json, math, mathutils, numpy as np, struct
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load('D:/Vinul/Game/art/bike/source.blend') as (a, b): b.objects = a.objects
sc = bpy.context.scene
for o in b.objects: sc.collection.objects.link(o)
bpy.context.view_layer.update()
GROUP = dict(handle='steer', front_fork_up='steer', head='steer', front_mudguard='steer', front_fork_low='slide', front_rim='front', front_tire_dirt='front', front_brake_disc='front', front_axle='front',
             rear_rim='rear', rear_tire_dirt='rear', rear_brake_disc='rear', rear_sproke='rear', rear_axle='rear', rear_fork='swing', chain='swing')
KEEP = {'chain': .085, 'front_rim': .3, 'rear_rim': .22, 'front_fork_low': .16, 'front_fork_up': .5, 'rear_fork': .08, 'rear_spring': .3, 'rear_ammo_up': .3, 'rear_ammo_low': .3, 'engine': .55, 'frame': .5, 'exhaust': .8, 'rear_sproke': .4}
# colour (linear), roughness, metal, kind (0 plain, 1 lamp, 2 screen, 3 tyre, 4 rubber)
LOOK = {'white': ((.045, .048, .052), .42, 0, 0), 'material': ((.78, .13, .012), .36, 0, 0), 'black': ((.012, .012, .013), .62, 0, 4), 'frame': ((.03, .031, .034), .38, .6, 0), 'metal': ((.36, .36, .37), .42, 1, 0), 'steel': ((.22, .215, .2), .38, 1, 0),
        'alumminum': ((.52, .52, .53), .36, 1, 0), 'polished': ((.62, .6, .56), .2, 1, 0), 'brake': ((.5, .5, .5), .28, 1, 0), 'tires': ((.016, .015, .014), .88, 0, 3)}
parts = {}
MID = (.65 - .785) / 2
def conv(v): return (-v[0], v[2], v[1] - MID)
def take(group, co, tris, look, smooth=35):
    parts.setdefault(group, []).append((np.array(co, np.float32), np.array(tris, np.int64), look, smooth))
for o in b.objects:
    if o.type != 'MESH' or not len(o.data.polygons): continue
    p = o.parent.name.split('.')[0]; mat = o.data.materials[0].name.split('.')[0]
    if 'street' in p or (p, mat) in (('seat', 'white'), ('head', 'black')): continue
    bm = bmesh.new(); bm.from_mesh(o.data); bm.transform(o.matrix_world); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0002)
    m = bpy.data.meshes.new('t'); bm.to_mesh(m); bm.free(); q = bpy.data.objects.new('t', m); sc.collection.objects.link(q)
    k = KEEP.get(p, 1)
    if k < 1 and len(m.polygons) > 300: d = q.modifiers.new('d', 'DECIMATE'); d.ratio = k
    e = q.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); e.calc_loop_triangles()
    look = LOOK[mat]
    if p == 'front_rim' or p == 'rear_rim': look = ((.03, .03, .032), .4, .8, 0) if mat == 'polished' else look
    if p == 'handle' and mat == 'frame': look = ((.5, .1, .012), .32, .9, 0)
    if p == 'seat': look = ((.014, .014, .015), .8, 0, 4)
    take(GROUP.get(p, 'body'), [conv(v.co) for v in e.vertices], [tuple(t.vertices) for t in e.loop_triangles], look)
    bpy.data.objects.remove(q)
# --- own parts, in game coordinates (x right, y up, -z ahead) ---
def shell(group, rows, look, thick=.004):
    """A curved plate through rows of points."""
    n, w = len(rows), len(rows[0]); P = np.array(rows, float); N = np.zeros_like(P)
    du = np.gradient(P, axis=0); dv = np.gradient(P, axis=1); N = np.cross(du, dv); N /= np.linalg.norm(N, axis=2, keepdims=True) + 1e-9
    top, bot = P + N * thick / 2, P - N * thick / 2; co = np.concatenate([top.reshape(-1, 3), bot.reshape(-1, 3)]); t = []; k = n * w; at = lambda i, j: i * w + j
    for i in range(n - 1):
        for j in range(w - 1): a, b, c, d = at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1); t += [(a, d, b), (a, c, d), (a + k, b + k, d + k), (a + k, d + k, c + k)]
    edge = [at(0, j) for j in range(w)] + [at(i, w - 1) for i in range(1, n)] + [at(n - 1, j) for j in range(w - 2, -1, -1)] + [at(i, 0) for i in range(n - 2, 0, -1)]
    for i, a in enumerate(edge): b = edge[(i + 1) % len(edge)]; t += [(a, b, b + k), (a, b + k, a + k)]
    take(group, co, t, look, 40)
def tube(group, pts, r, look, sides=10):
    P = np.array(pts, float); co, t = [], []
    for i, p in enumerate(P):
        d = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]; d /= np.linalg.norm(d); u = np.cross(d, [0, 1, .01]); u /= np.linalg.norm(u); v = np.cross(d, u)
        for j in range(sides): a = 2 * math.pi * j / sides; co.append(p + r * (math.cos(a) * u + math.sin(a) * v))
    for i in range(len(P) - 1):
        for j in range(sides): a, b = i * sides + j, i * sides + (j + 1) % sides; t += [(a, b, b + sides), (a, b + sides, a + sides)]
    take(group, co, t, look, 60)
def box(group, mid, size, look, tilt=0, bevel=.004):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts); bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect='EDGES'); bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.transform(Matrix.Translation(mid) @ Matrix.Rotation(tilt, 4, 'X')); bm.verts.ensure_lookup_table(); take(group, [tuple(v.co) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces], look, 40); bm.free()
plastic, dark, alu = ((.045, .048, .052), .42, 0, 0), ((.014, .014, .015), .55, 0, 0), ((.5, .5, .51), .34, 1, 0)
z = lambda by: by - MID
for s in (-1, 1):
    # Hand guard: an aluminium bow round the grip and a plastic shield before the fingers.
    end, inn = np.array([s * .388, 1.205, z(-.235)]), np.array([s * .175, 1.2, z(-.325)]); bow = []
    for k in np.linspace(0, 1, 13): a = k * math.pi; mid = end + (inn - end) * (1 - math.cos(a)) / 2; bow.append(mid + np.array([s * .018 * math.sin(a), 0, -.082 * math.sin(a) ** .8]))
    tube('steer', bow, .0062, alu)
    rows = []
    for i in range(9):
        k = i / 8; y = -.06 + .125 * k; row = []
        for j in range(11): u = j / 10; c = np.array([s * (.368 - .185 * u), 1.205 + y * (1 - .25 * abs(2 * u - 1) ** 3), z(-.300 - .030 * math.sin(math.pi * u * .9 + .15)) - .018 * math.sin(math.pi * k) + .02 * (1 - k)]); row.append(c)
        rows.append(row if s > 0 else row[::-1])
    shell('steer', rows, plastic); strip = [r[1:-1] for r in rows[6:8]]; shell('steer', [[p + np.array([0, 0, -.0045]) for p in r] for r in strip], ((.78, .13, .012), .36, 0, 0), .003)
# Navigation tower: two carbon arms, a screen, and two small knobs.
box('steer', (0, 1.285, z(-.43)), (.152, .1, .018), dark, -.42, .006); box('steer', (0, 1.2865, z(-.42)), (.134, .082, .004), ((.02, .02, .02), .12, 0, 2), -.42, .001)
for s in (-1, 1): tube('steer', [(s * .045, 1.13, z(-.47)), (s * .05, 1.2, z(-.465)), (s * .05, 1.275, z(-.44))], .006, dark, 8)
for s in (-1, 1): tube('steer', [(s * .066, 1.232, z(-.416)), (s * .066, 1.236, z(-.404))], .007, alu, 10)
# The lamp in the front plate: a frame with four bright cells.
box('steer', (0, 1.06, z(-.503)), (.13, .078, .02), dark, .28, .006)
for x in (-.043, -.0145, .0145, .043): box('steer', (x, 1.06, z(-.515)), (.023, .058, .006), ((.9, .92, 1), .1, 0, 1), .28, .002)

# --- normals, shade, and writing ---
every = []; off = 0; tris = []
for g, l in parts.items():
    for co, t, look, sm in l: every.append(co); tris.append(t + off); off += len(co)
bvh = BVHTree.FromPolygons([Vector(v) for v in np.concatenate(every).tolist()], np.concatenate(tris).tolist())
rnd = np.random.default_rng(3); rays = rnd.normal(size=(20, 3)); rays /= np.linalg.norm(rays, axis=1, keepdims=True)
out, head = [], {}
for g, l in parts.items():
    V, N, C, M, I = [], [], [], [], []; base = 0
    for co, t, look, sm in l:
        fn = np.cross(co[t[:, 1]] - co[t[:, 0]], co[t[:, 2]] - co[t[:, 0]]); ln = np.linalg.norm(fn, axis=1); ok = ln > 1e-12; t, fn = t[ok], fn[ok] / ln[ok][:, None]; area = ln[ok]
        # A corner is split where its faces meet at more than `sm` degrees.
        at = {}; near = [[] for _ in range(len(co))]
        for f, tri in enumerate(t):
            for v in tri: near[v].append(f)
        lim = math.cos(math.radians(sm)); idx = np.zeros_like(t); vs, ns = [], []
        for v, fs in enumerate(near):
            left = list(fs)
            while left:
                seed = left[0]; same = [f for f in left if fn[f] @ fn[seed] > lim]; left = [f for f in left if f not in same]; n = (fn[same] * area[same][:, None]).sum(0); n /= np.linalg.norm(n) + 1e-12
                for f in same: idx[f][t[f] == v] = len(vs)
                vs.append(co[v]); ns.append(n)
        vs, ns = np.array(vs), np.array(ns); ao = []
        for p, n in zip(vs, ns):
            q = Vector(p + n * .004); hit = tot = 0
            for r in rays:
                d = r @ n
                if d < 0: r = -r; d = -d
                tot += d; h = bvh.ray_cast(q, Vector(r), .35); hit += d * (1 - (h[3] / .35) ** .7) if h[0] is not None else 0
            ao.append(1 - hit / tot)
        V.append(vs); N.append(ns); c = np.array(look[0]) ** (1 / 2.2); C.append(np.column_stack([np.tile(c, (len(vs), 1)), ao])); M.append(np.tile([look[1], look[2], look[3] / 4, 0], (len(vs), 1))); I.append(idx + base); base += len(vs)
    V, N, C, M, I = map(np.concatenate, (V, N, C, M, I)); head[g] = [len(V), I.size]
    assert len(V) < 65536, g
    out.append(V.astype('<f4').tobytes() + (np.column_stack([N, np.zeros(len(N))]) * 127).round().astype('i1').tobytes() + (C.clip(0, 1) * 255).round().astype('u1').tobytes() + (M.clip(0, 1) * 255).round().astype('u1').tobytes() + I.astype('<u2').tobytes() + b'\0' * (I.size * 2 % 4))
h = json.dumps(head).encode(); h += b' ' * (-len(h) % 4)
open('D:/Vinul/Game/public/art/forest/bike.bin', 'wb').write(struct.pack('<I', len(h)) + h + b''.join(out)); print('BIKE', head, sum(v[1] for v in head.values()) // 3)
