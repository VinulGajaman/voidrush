# Builds public/art/props.glb: one mesh per prop, standing on the origin. Photo-scanned parts come from art/source,
# the rest is modelled here. Parts without a photo texture carry a material name that the game replaces.
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'art', 'source')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
mats = {}
def mat(name):
    if name not in mats:
        m = bpy.data.materials.new('kit_' + name); m.use_nodes = True; mats[name] = m
    return mats[name]

def load(id):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, id, id + '.gltf'))
    return {o.name.split('.')[0] if o.name.endswith('.001') else o.name: o for o in bpy.data.objects if o not in before and o.type == 'MESH'}

def part(o, m=Matrix()):
    c = bpy.data.objects.new('p', o.data.copy()); c.data.transform(m @ o.matrix_world); scene.collection.objects.link(c); return c

def reduce(o, tris):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n <= tris: return
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n
    bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.ops.object.modifier_apply(modifier='d')

props = []
def finish(name, parts, tris=6000, ground=True):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name
    while len(o.data.uv_layers) > 1: o.data.uv_layers.remove(o.data.uv_layers[-1])
    reduce(o, tris)
    co = [v.co for v in o.data.vertices]
    lo = [min(c[i] for c in co) for i in range(3)]; hi = [max(c[i] for c in co) for i in range(3)]
    if ground: o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    o.matrix_world = Matrix(); props.append(o)
    print('#prop', name, sum(len(p.vertices) - 2 for p in o.data.polygons), [round(hi[i] - lo[i], 2) for i in range(3)], [m.name for m in o.data.materials])

R = lambda deg, axis: Matrix.Rotation(math.radians(deg), 4, axis)
T = lambda x, y, z: Matrix.Translation((x, y, z))

# ---- modelled parts ----
def new(bm, material, smooth=False, bevel=0):
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
    me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free()
    me.materials.append(mat(material)); me.uv_layers.new(name='UVMap')
    for p in me.polygons: p.use_smooth = smooth
    o = bpy.data.objects.new('p', me); scene.collection.objects.link(o); return o
def box(x0, x1, y0, y1, z0, z1, material, bevel=0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.transform(bm, matrix=T((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1)), verts=bm.verts)
    return new(bm, material, False, bevel)
def rod(a, b, r, material, sides=10, r2=None):
    a, b = Vector(a), Vector(b); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4(), verts=bm.verts)
    o = new(bm, material, True)
    o.data.set_sharp_from_angle(angle=math.radians(40)); return o
def lathe(points, material, sides=28, at=(0, 0, 0)):
    bm = bmesh.new(); rings = []
    for r, z in points: rings.append([bm.verts.new((at[0] + r * math.cos(i / sides * 2 * math.pi), at[1] + r * math.sin(i / sides * 2 * math.pi), at[2] + z)) for i in range(sides)])
    for q, w in zip(rings, rings[1:]):
        for i in range(sides): bm.faces.new((q[i], q[(i + 1) % sides], w[(i + 1) % sides], w[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = new(bm, material, True); o.data.set_sharp_from_angle(angle=math.radians(35)); return o
def cable(points, r, material, sides=6, steps=12):
    out = []; pts = [Vector(p) for p in points]
    for a, b in zip(pts, pts[1:]): out.append(rod(a, b, r, material, sides))
    return out

# ---- photo-scanned ----
ac = load('exterior_aircon_unit')
finish('aircon', [part(ac['exterior_aircon_unit'])], 3800)
finish('aircon_old', [part(ac['exterior_aircon_unit_rusted'])], 3800)
d = load('modular_airduct_rectangular_01'); g = lambda n: d['modular_airduct_rectangular_01_' + n]
def centred(o, m):  # brings a part to the origin first
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]; c = sum(bb, Vector()) / 8
    return part(o, m @ Matrix.Translation(-c))
legs = lambda ys, h, w=.36: [box(s * w - .02, s * w + .02, y - .02, y + .02, 0, h, 'steel') for y in ys for s in (-1, 1)] + [box(-w - .05, w + .05, y - .02, y + .02, h - .04, h, 'steel') for y in ys]
run = [centred(g('tripple_01'), T(0, y, .62)) for y in (-1.8, 0, 1.8)]
finish('duct', run + legs((-2.4, -.9, .9, 2.4), .36) + [centred(g('vent_01'), T(0, -2.72, .62)), centred(g('vent_02'), T(0, 2.72, .62) @ R(180, 'Z'))], 6000)
c = load('modular_airduct_circular_01'); h = lambda n: c['modular_airduct_circular_' + n]
finish('round_duct', [centred(h('triple'), T(0, 0, .95) @ R(90, 'X')), centred(h('fan'), T(0, 0, 1.72) @ R(90, 'X')), box(-.32, .32, -.32, .32, 0, .24, 'concrete', .02)], 5000)
p = load('modular_industrial_pipes_01'); q = lambda n: p['modular_industrial_pipes_01_' + n]
finish('pipes', [centred(q('pipe02'), T(x, y, .22) @ R(90, 'X')) for x in (-.13, .13) for y in (-1.95, 0, 1.95)] + [centred(q('pipe08'), T(.13, 2.95, .3) @ R(90, 'X'))]
       + [box(-.34, .34, y - .05, y + .05, 0, .13, 'concrete', .01) for y in (-2.4, -.8, .8, 2.4)], 6000)
for n in ('potted_plant_01', 'potted_plant_02'):
    o = load(n); parts = []
    for k, v in o.items():
        w = part(v); reduce(w, 3800 if 'leaves' in k else 500 if 'pebbles' in k or 'dirt' in k else 700); parts.append(w)
    finish('plant_' + n[-1], parts, 6000)

# ---- modelled here ----
tank = [lathe([(0, 1.62), (1.05, 1.62), (1.08, 1.66), (1.08, 2.1), (1.1, 2.12), (1.08, 2.14), (1.08, 2.95), (1.1, 2.97), (1.08, 2.99), (1.08, 3.5), (1.12, 3.52), (1.12, 3.58), (.6, 3.86), (.22, 3.95), (.22, 4.05), (0, 4.05)], 'white', 36)]
for x, y in ((-.78, -.78), (.78, -.78), (.78, .78), (-.78, .78)):
    tank += [rod((x, y, 0), (x, y, 1.64), .055, 'steel'), box(x - .14, x + .14, y - .14, y + .14, 0, .05, 'concrete')]
for (a, b) in (((-.78, -.78), (.78, -.78)), ((.78, -.78), (.78, .78)), ((.78, .78), (-.78, .78)), ((-.78, .78), (-.78, -.78))):
    tank += [rod((*a, .25), (*b, 1.4), .022, 'steel', 6), rod((*b, .25), (*a, 1.4), .022, 'steel', 6), rod((*a, 1.6), (*b, 1.6), .05, 'steel', 8)]
tank += [rod((x, -1.16, .3), (x, -1.16, 3.7), .018, 'steel', 6) for x in (-.2, .2)] + [rod((-.2, -1.16, z * .3 + .4), (.2, -1.16, z * .3 + .4), .014, 'steel', 6) for z in range(11)]
tank += [rod((.3, .5, 0), (.3, .5, 1.66), .05, 'steel')]
finish('water_tank', tank)

hut = [box(-1.5, 1.5, -1.9, 1.9, 0, 2.55, 'plaster'), box(-1.62, 1.62, -2.02, 2.02, 2.55, 2.72, 'concrete', .015),
       box(-.5, .5, -1.93, -1.9, .06, 2.12, 'door', .008), box(-.58, -.5, -1.95, -1.88, 0, 2.2, 'steel'), box(.5, .58, -1.95, -1.88, 0, 2.2, 'steel'), box(-.58, .58, -1.95, -1.88, 2.12, 2.2, 'steel'),
       rod((.38, -1.99, 1.0), (.38, -1.99, 1.18), .014, 'steel', 8), box(-.75, .75, -2.45, -1.9, 2.28, 2.33, 'steel'), box(-.12, .12, -2.0, -1.9, 2.36, 2.5, 'lamp', .01),
       box(1.5, 1.53, -.6, .6, 1.35, 2.05, 'steel')] + [box(1.53, 1.55, -.55, .55, 1.4 + i * .1, 1.45 + i * .1, 'dark') for i in range(6)]
finish('stair_house', hut)

rail = [rod((x, 0, 0), (x, 0, 1.08), .021, 'steel', 8) for x in (-1.5, 0, 1.5)] + [rod((-1.5, 0, z), (1.5, 0, z), .019, 'steel', 8) for z in (.4, .74, 1.08)]
rail += [box(x - .07, x + .07, -.06, .06, 0, .012, 'steel') for x in (-1.5, 0, 1.5)]
finish('railing', rail)

mast = [rod((0, 0, 0), (0, 0, 5.4), .035, 'steel', 8), rod((0, 0, 5.4), (0, 0, 6.6), .012, 'steel', 6), box(-.2, .2, -.2, .2, 0, .1, 'concrete', .01), rod((-.55, 0, 4.9), (.55, 0, 4.9), .012, 'steel', 6), rod((0, -.7, 4.2), (0, .7, 4.2), .014, 'steel', 6)]
mast += [rod((-.28 + .06 * i, -.65 + i * .16, 4.2), (.28 - .06 * i + .1, -.65 + i * .16, 4.2), .007, 'steel', 5) for i in range(9)]
for t in (0, 120, 240): mast += [rod((0, 0, 3.6), (1.6 * math.cos(math.radians(t)), 1.6 * math.sin(math.radians(t)), 0), .005, 'dark', 4)]
finish('antenna', mast)

prof = [(0, 0), (.12, .012), (.24, .05), (.36, .115), (.42, .16), (.425, .168), (.36, .125), (.24, .06), (0, .012)]
dish = lathe(prof, 'white', 28); dish.data.transform(T(0, -.1, .82) @ R(62, 'X'))
finish('dish', [dish, rod((0, .05, 0), (0, .05, .8), .03, 'steel', 8), rod((0, .05, .8), (0, -.1, .84), .025, 'steel', 8), box(-.17, .17, -.12, .22, 0, .06, 'concrete', .01), rod((0, -.12, .6), (0, -.55, .98), .009, 'steel', 6), box(-.03, .03, -.6, -.5, .95, 1.03, 'dark', .008)])

finish('vent', [rod((0, 0, 0), (0, 0, .55), .11, 'steel', 18), lathe([(.13, .5), (.22, .5), (.22, .56), (.12, .72), (0, .76)], 'steel', 22), lathe([(.2, 0), (.2, .02), (.12, .1), (.11, .1)], 'dark', 18)])
finish('chimney', [box(-.45, .45, -.3, .3, 0, 1.1, 'brick'), box(-.52, .52, -.37, .37, 1.1, 1.2, 'concrete', .015), lathe([(.13, 1.2), (.15, 1.22), (.12, 1.5), (.14, 1.52), (.14, 1.56), (.09, 1.56), (.09, 1.3)], 'terracotta', 18, (-.2, 0, 0)), lathe([(.13, 1.2), (.15, 1.22), (.12, 1.5), (.14, 1.52), (.14, 1.56), (.09, 1.56), (.09, 1.3)], 'terracotta', 18, (.2, 0, 0))])
sky = [box(-.9, .9, -1.3, 1.3, 0, .3, 'white', .01)]
bm = bmesh.new(); vs = [bm.verts.new(v) for v in ((-.84, -1.24, .3), (.84, -1.24, .3), (.84, 1.24, .3), (-.84, 1.24, .3), (-.84, -1.24, .34), (.84, -1.24, .34), (.84, 1.24, .62), (-.84, 1.24, .62))]
for f in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)): bm.faces.new([vs[i] for i in f])
sky += [new(bm, 'glass')] + [rod((x, -1.24, .345), (x, 1.24, .625), .016, 'white', 6) for x in (-.84, -.28, .28, .84)]
finish('skylight', sky)
random.seed(3)
bench = [box(-.8, .8, -.2, .2, .4, .45, 'wood', .008), box(-.7, -.62, -.18, .18, 0, .4, 'steel'), box(.62, .7, -.18, .18, 0, .4, 'steel')]
finish('bench', bench)
crate = [box(-.4, .4, -.3, .3, z, z + .1, 'wood', .006) for z in (.0, .14, .28, .42)] + [box(x - .03, x + .03, y - .03, y + .03, 0, .52, 'wood') for x in (-.36, .36) for y in (-.26, .26)]
finish('crate', crate)
tray = [box(-.16, .16, -1.5, 1.5, .1, .115, 'steel'), box(-.17, -.155, -1.5, 1.5, .1, .17, 'steel'), box(.155, .17, -1.5, 1.5, .1, .17, 'steel')] + [box(-.2, .2, y - .05, y + .05, 0, .1, 'concrete', .01) for y in (-1.1, 0, 1.1)]
tray += [rod((x, -1.5, .13), (x, 1.5, .13), r, 'dark', 6) for x, r in ((-.1, .016), (-.05, .02), (.01, .013), (.07, .022))]
finish('cable_tray', tray)
line = [rod((x, 0, 0), (x, 0, 2.1), .025, 'steel', 8) for x in (-1.6, 1.6)] + [rod((x, -.4, 2.05), (x, .4, 2.05), .02, 'steel', 6) for x in (-1.6, 1.6)] + [rod((-1.6, y, 2.06), (1.6, y, 2.06), .004, 'dark', 4) for y in (-.35, 0, .35)]
finish('clothes_line', line)
flag = [rod((0, 0, 0), (0, 0, 4.4), .03, 'steel', 10), lathe([(0, 4.4), (.05, 4.43), (.05, 4.47), (0, 4.5)], 'steel', 10), box(-.15, .15, -.15, .15, 0, .08, 'concrete', .01)]
finish('flag_pole', flag)

for im in bpy.data.images:
    if im.size[0] > 1024: im.scale(1024, 1024)
bpy.ops.object.select_all(action='DESELECT')
for o in props: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'public', 'art', 'props.glb'), use_selection=True, export_format='GLB', export_image_format='JPEG', export_image_quality=86,
    export_apply=True, export_yup=True, export_animations=False, export_tangents=False)
print('#props.glb', os.path.getsize(os.path.join(ROOT, 'public', 'art', 'props.glb')) / 1e6)
