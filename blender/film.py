"""Builds the set of the intro film, plays the acting of film/act.ts in it and saves art/build/film.blend.
Axes here: x right, y ahead, z up. Run: blender -b --python blender/film.py"""
import bpy, bmesh, json, math, random, os
import numpy as np
from mathutils import Vector, Matrix, Quaternion
R = 'D:/Vinul/Game/'; random.seed(3); rng = np.random.default_rng(5)
I = json.load(open(R + 'art/build/film.json')); L = json.load(open(R + 'art/build/logo.json')); N = I['frames']; FPS = I['fps']; T = I['marks']; GLASS = I['glass']['at']; GX = I['glass']['x']; ROOF = I['roof']
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; COL = S.collection
S.render.fps = FPS; S.frame_start = 0; S.frame_end = N - 1
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))   # from the game's axes to these
fr = lambda t: t * FPS

# ---------- helpers ----------
def link(o, parent=None):
    COL.objects.link(o); o.parent = parent; return o
def curve(ob, path, index=0):
    if not ob.animation_data: ob.animation_data_create()
    ad = ob.animation_data
    if not ad.action: ad.action = bpy.data.actions.new(ob.name)
    return ad.action.fcurve_ensure_for_datablock(ob, path, index=index)
def animate(ob, path, index, values, frames=None, kind='LINEAR'):
    f = curve(ob, path, index); v = np.asarray(values, float); fs = np.arange(len(v)) if frames is None else np.asarray(frames, float)
    f.keyframe_points.add(len(v)); co = np.empty(len(v) * 2); co[0::2] = fs; co[1::2] = v; f.keyframe_points.foreach_set('co', co)
    code = {'LINEAR': 1, 'CONSTANT': 0, 'BEZIER': 2}[kind]; f.keyframe_points.foreach_set('interpolation', np.full(len(v), code, np.int32)); f.update(); return f
class Mat:
    """A material written like a sum: m.p is the surface, node() makes nodes, w() wires them."""
    def __init__(s, name, **k):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True; s.t = s.m.node_tree; s.p = next(n for n in s.t.nodes if n.type == 'BSDF_PRINCIPLED'); s.o = next(n for n in s.t.nodes if n.type == 'OUTPUT_MATERIAL'); s.set(s.p, **k)
    def set(s, n, **k):
        for a, v in k.items():
            i = n.inputs[a.replace('_', ' ')] if a.replace('_', ' ') in n.inputs else n.inputs[a]
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, i)
            else: i.default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 and i.type == 'RGBA' else v
        return n
    def n(s, kind, attrs=None, **k):
        x = s.t.nodes.new(kind)
        for a, v in (attrs or {}).items(): setattr(x, a, v)
        return s.set(x, **k)
    def math(s, op, a, b=0.0, c=0.0, clamp=False):
        x = s.t.nodes.new('ShaderNodeMath'); x.operation = op; x.use_clamp = clamp
        for i, v in enumerate((a, b, c)):
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, x.inputs[i])
            else: x.inputs[i].default_value = v
        return x.outputs[0]
    def mix(s, f, a, b, mode='MIX'):
        x = s.t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = mode; x.clamp_result = False
        for i, v in ((0, f), (6, a), (7, b)):
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, x.inputs[i])
            else: x.inputs[i].default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 else v
        return x.outputs[2]
    def snap(s, v, step): x = s.n('ShaderNodeVectorMath', {'operation': 'SNAP'}); s.t.links.new(v, x.inputs[0]); x.inputs[1].default_value = step; return x.outputs[0]
    def shift(s, v, by): x = s.n('ShaderNodeVectorMath', {'operation': 'ADD'}); s.t.links.new(v, x.inputs[0]); x.inputs[1].default_value = (by, by * .7, -by); return x.outputs[0]
    def ramp(s, f, a, b, lo=0.0, hi=1.0): return s.n('ShaderNodeMapRange', {'interpolation_type': 'SMOOTHSTEP'}, Value=f, **{'From Min': a, 'From Max': b, 'To Min': lo, 'To Max': hi}).outputs[0]
    def noise(s, scale, detail=4.0, vec=None, rough=.55):
        x = s.n('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough)
        if vec: s.t.links.new(vec, x.inputs['Vector'])
        return x.outputs[0]
    def bump(s, h, k, dist=.01, normal=None):
        x = s.n('ShaderNodeBump', Height=h, Strength=k, Distance=dist)
        if normal: s.t.links.new(normal, x.inputs['Normal'])
        return x.outputs[0]
    def image(s, path, vec=None, raw=False, projection='FLAT'):
        x = s.t.nodes.new('ShaderNodeTexImage'); x.image = bpy.data.images.load(path, check_existing=True); x.projection = projection; x.projection_blend = .2
        if raw: x.image.colorspace_settings.name = 'Non-Color'
        if vec: s.t.links.new(vec, x.inputs[0])
        return x.outputs[0]
    def at(s, kind='Object'): return s.n('ShaderNodeTexCoord').outputs[kind]
def glow(name, color, power): return Mat(name, Base_Color=(0, 0, 0), Emission_Color=color, Emission_Strength=power)
def mesh(name, verts, faces, mat=None, uv=None, parent=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    if uv is not None: u = me.uv_layers.new(name='UVMap'); u.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    if mat: me.materials.append(mat.m if isinstance(mat, Mat) else mat)
    return link(bpy.data.objects.new(name, me), parent)
def block(name, lo, hi, mat, bevel=0.0, parent=None):
    (a, b, c), (d, e, f) = lo, hi; v = [(a, b, c), (d, b, c), (d, e, c), (a, e, c), (a, b, f), (d, b, f), (d, e, f), (a, e, f)]
    o = mesh(name, v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat, parent=parent)
    if bevel: m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = 2; m.limit_method = 'ANGLE'
    return o
def pipe(name, points, r, mat, parent=None):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 4; s = c.splines.new('NURBS' if len(points) > 3 else 'POLY'); s.points.add(len(points) - 1)
    for p, q in zip(s.points, points): p.co = (*q, 1)
    s.use_endpoint_u = True; c.materials.append(mat.m); return link(bpy.data.objects.new(name, c), parent)
def area(name, at, to, size, power, color, parent=None, shape='RECTANGLE', spread=math.pi):
    l = bpy.data.lights.new(name, 'AREA'); l.shape = shape; l.size, l.size_y = size; l.energy = power; l.color = color; l.spread = spread; o = link(bpy.data.objects.new(name, l), parent); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); return o
def load(path):
    was = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path); new = [o for o in bpy.data.objects if o not in was]
    for o in list(new):
        if o.name.startswith('Icosphere'): new.remove(o); bpy.data.objects.remove(o)
    bpy.context.view_layer.update(); return new

# ---------- surfaces ----------
film = R + 'art/source/film/'
def concrete(name, kind, scale, tint, rough=(.0, 1.0), wet=0.0, box=True):
    m = Mat(name); v = m.n('ShaderNodeMapping', Vector=m.at('Object'), Scale=(scale,) * 3).outputs[0]; pr = 'BOX' if box else 'FLAT'
    c = m.image(film + kind + '_Diffuse.jpg', v, projection=pr); r = m.image(film + kind + '_Rough.jpg', v, True, pr); n = m.image(film + kind + '_nor_gl.jpg', v, True, pr); big = m.noise(.35, 5)
    m.set(m.p, Base_Color=m.mix(1.0, m.mix(m.ramp(big, .35, .7), c, m.mix(1.0, c, (.62, .64, .68), 'MULTIPLY')), tint, 'MULTIPLY')); rr = m.math('ADD', m.math('MULTIPLY', r, rough[1]), rough[0])
    nn = m.n('ShaderNodeNormalMap', Color=n, Strength=.7).outputs[0]
    if wet:
        gx_ = m.n('ShaderNodeTexBrick', {'offset': 0.0}, Vector=m.at('Object'), Scale=1.0, **{'Mortar Size': .012, 'Brick Width': 3.0, 'Row Height': 3.0}).outputs[1]; bc = m.p.inputs['Base Color'].links[0].from_socket; st_ = m.ramp(m.noise(1.7, 6), .35, .7); bc = m.mix(1.0, bc, m.mix(st_, (.45, .46, .50), (1.25, 1.2, 1.15)), 'MULTIPLY'); m.set(m.p, Base_Color=m.mix(gx_, bc, (.01, .01, .012))); pool = m.ramp(m.noise(.42, 5, m.at('Object')), .555, .60); rr = m.mix(pool, rr, (.03, .03, .03)); nn2 = m.n('ShaderNodeMix', {'data_type': 'VECTOR'}); m.t.links.new(pool, nn2.inputs[0]); m.t.links.new(nn, nn2.inputs[4]); m.t.links.new(m.n('ShaderNodeNewGeometry').outputs['Normal'], nn2.inputs[5]); nn = nn2.outputs[1]
    m.set(m.p, Roughness=rr, Normal=nn); return m
def paint(name, color, rough=.45, metal=0.0, wear=.25, coat=0.0):
    m = Mat(name, Metallic=metal, Coat_Weight=coat, Coat_Roughness=.12); n, f = m.noise(6, 6), m.noise(60, 3); m.set(m.p, Base_Color=m.mix(m.ramp(n, .3, .75, 0, wear), color, tuple(c * .45 for c in color)), Roughness=m.math('ADD', rough - .1, m.math('MULTIPLY', n, .25)), Normal=m.bump(f, .06, .002)); return m
FLOOR = concrete('floor', 'concrete_floor_worn_001', .30, (.34, .37, .41), (.03, .42)); WALL = concrete('wall', 'concrete_wall_008', .28, (.30, .37, .47), (.15, .85)); DECK = concrete('deck', 'concrete_floor_worn_001', .45, (.42, .43, .45), (.18, .9), 1)
STEEL = paint('steel', (.22, .235, .25), .3, 1); DARK = paint('dark', (.018, .02, .023), .42); WHITE = paint('white', (.42, .44, .46), .32, 0, .3, .4); GUN = paint('gun', (.05, .055, .062), .35, .85); RUBBER = paint('rubber', (.012, .012, .013), .7)
COOL, WARM, REDC, ICE = (.72, .87, 1), (1, .62, .32), (1, .03, .015), (.16, .62, 1)
STRIP = glow('strip', COOL, 7); LED = glow('led', ICE, 14); REDLED = glow('redled', REDC, 14); AMBER = glow('amber', (1, .4, .06), 10)
PANE = Mat('pane', Base_Color=(.86, .95, .94), Roughness=.0, Transmission_Weight=1.0, IOR=1.45)
def thin():   # window glass that lets light through without counting as a shadow
    m = Mat('window'); g = m.n('ShaderNodeBsdfGlossy', Color=(1, 1, 1), Roughness=.02); t = m.n('ShaderNodeBsdfTransparent', Color=(.84, .90, .90)); f = m.n('ShaderNodeFresnel', IOR=1.5); lp = m.n('ShaderNodeLightPath'); k = m.math('MULTIPLY', f.outputs[0], m.math('SUBTRACT', 1, lp.outputs['Is Shadow Ray'])); x = m.n('ShaderNodeMixShader', Fac=k); m.t.links.new(t.outputs[0], x.inputs[1]); m.t.links.new(g.outputs[0], x.inputs[2]); m.t.links.new(x.outputs[0], m.o.inputs[0]); return m
WINDOW = thin()

# ---------- the laboratory ----------
X0, X1, Y0, H = -4.5, 4.5, -5.5, 4.0; DX, DY = I['door']['x'], -I['door']['z']; G = GLASS
block('floor', (X0, Y0, -.3), (X1, G + .22, 0), FLOOR); block('wallL', (X0 - .3, Y0, 0), (X0, G, H), WALL); block('wallB', (X0, Y0 - .3, 0), (X1, Y0, H), WALL)
dw = .75; block('wallR1', (X1, Y0, 0), (X1 + .3, DY - dw, H), WALL); block('wallR2', (X1, DY + dw, 0), (X1 + .3, G, H), WALL); block('wallR3', (X1, DY - dw, 2.35), (X1 + .3, DY + dw, H), WALL)
for a, b in ((DY - dw - .09, DY - dw), (DY + dw, DY + dw + .09)): block('jamb', (X1 - .05, a, 0), (X1 + .33, b, 2.44), GUN, .01)
block('lintel', (X1 - .05, DY - dw, 2.35), (X1 + .33, DY + dw, 2.44), GUN, .01); block('sign', (X1 - .07, DY - .28, 2.50), (X1 - .02, DY + .28, 2.60), REDLED, .005)
# Corridor behind the door: bright, so that he stands against the light.
block('cfloor', (X1 + .3, DY - 2.2, -.3), (X1 + 5, DY + 2.2, 0), FLOOR); block('cback', (X1 + 5, DY - 2.2, 0), (X1 + 5.2, DY + 2.2, 3), WALL); block('cside', (X1 + .3, DY - 2.4, 0), (X1 + 5, DY - 2.2, 3), WALL); block('cside2', (X1 + .3, DY + 2.2, 0), (X1 + 5, DY + 2.4, 3), WALL); block('ctop', (X1 + .3, DY - 2.4, 3), (X1 + 5, DY + 2.4, 3.2), DARK)
block('cstrip', (X1 + .8, DY - .12, 2.94), (X1 + 4.6, DY + .12, 2.98), glow('cstrip', COOL, 16)); area('clight', (X1 + 4.4, DY, 2.5), (X1 - 1, DY, .9), (2.6, 2.2), 900, COOL); area('gfront', (1.2, DY + 1.4, 2.6), (X1, DY, 1.3), (.8, .8), 70, (.6, .82, 1)); area('gkick', (X1 + .9, DY + .9, 2.7), (X1 + .2, DY, 1.5), (.4, .4), 60, (1, .12, .06))
block('ceiling', (X0, Y0, H), (X1, G, H + .3), DARK)
for y in np.arange(Y0 + 1, G, 2.4):
    block('beam', (X0, y - .11, H - .28), (X1, y + .11, H), GUN, .012)
    for x in (-3.1, 3.1): block('strip', (x - .05, y + .35, H - .13), (x + .05, y + 2.05, H - .10), STRIP); block('box', (x - .11, y + .28, H - .10), (x + .11, y + 2.12, H - .03), DARK, .01)
for x in (-1.9, -1.55, 2.0): pipe('duct', [(x, Y0, H - .42), (x, G - .4, H - .42)], .09 if x > -1.7 else .14, STEEL)
for k in range(9): x = 2.3 + .05 * k; pipe('cable', [(x, Y0, H - .36), (x + .03, 2, H - .40), (x - .02, 7, H - .35), (x, 12, H - .41), (x, G - .5, H - .36)], .014, RUBBER)
for sx in (-1, 1):   # wall panels with grooves and light lines
    for y in np.arange(Y0 + .2, G - 1, 1.8):
        if sx > 0 and DY - dw - 1.9 < y < DY + dw + .1: continue
        x = X1 if sx > 0 else X0; block('panel', (min(x, x - sx * .06), y, .35), (max(x, x - sx * .06), y + 1.68, 2.55), GUN if int(y * 10) % 3 else WHITE, .015)
    x = sx * 4.46; block('line', (x - .02, Y0, .26), (x + .02, DY - 1.0 if sx > 0 else G - .5, .29), LED); 
    if sx > 0: block('line', (x - .02, DY + 1.0, .26), (x + .02, G - .5, .29), LED)
# Tanks with something glowing inside, along the way to the glass.
LIQ = Mat('liquid'); v = LIQ.at('Object'); z = LIQ.n('ShaderNodeSeparateXYZ', Vector=v).outputs[2]; e = LIQ.math('MULTIPLY', LIQ.ramp(LIQ.noise(2.2, 4), .3, .8, .25, 1), LIQ.ramp(z, .4, 2.4, .95, .16)); LIQ.set(LIQ.p, Base_Color=(.01, .05, .07), Roughness=.05, Emission_Color=(.045, .20, .27), Emission_Strength=e, Coat_Weight=1)
def ring(r, z0, z1, mat, at, seg=40):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=z1 - z0); me = bpy.data.meshes.new('ring'); bm.to_mesh(me); bm.free(); me.materials.append(mat.m); me.shade_smooth(); o = link(bpy.data.objects.new('ring', me)); o.location = (*at, (z0 + z1) / 2); mo = o.modifiers.new('b', 'BEVEL'); mo.width = .015; mo.segments = 2; mo.limit_method = 'ANGLE'; return o
for i, y in enumerate((6.2, 8.4, 10.6, 12.8, 15.0)):
    for sx in (-1, 1):
        at = (sx * 3.45, y); ring(.50, 0, .38, GUN, at); ring(.44, .38, 2.45, LIQ, at); ring(.50, 2.45, 2.85, GUN, at); ring(.515, .36, .40, LED, at); pipe('hose', [(at[0], y, 2.8), (at[0], y, 3.3), (at[0] - sx * .2, y + .2, 3.5), (at[0] - sx * .3, y + .4, H)], .05, RUBBER)
        l = bpy.data.lights.new('tank', 'POINT'); l.energy = 5; l.color = (.30, .72, 1); l.shadow_soft_size = .35; o = link(bpy.data.objects.new('tank', l)); o.location = (at[0] - sx * .75, y, 1.3)
# Racks full of electronics behind and beside the bed.
for i, (x, y, r) in enumerate([(-4.0, -3.9, 0), (-4.0, -2.9, 0), (-4.0, -1.9, 0), (-4.0, 3.3, 0), (-4.0, 4.3, 0), (4.0, 4.3, 0), (4.0, -3.6, 0), (4.0, -2.6, 0)]):
    sx = 1 if x > 0 else -1; block('rack', (x - .4, y - .45, 0), (x + .4, y + .45, 2.25), DARK, .015); f = x - sx * .41
    for k in range(14):
        z = .18 + k * .145; block('unit', (min(f, f - sx * .015), y - .41, z), (max(f, f - sx * .015), y + .41, z + .125), GUN, .004)
        for q in range(random.randint(1, 5)): yy = y - .36 + q * .035 + random.random() * .3; block('dot', (min(f, f - sx * .02), yy, z + .05), (max(f, f - sx * .02), yy + .012, z + .062), random.choice((LED, LED, AMBER, REDLED)))
# The glass front. The middle pane breaks.
def bar(a, b): block('mullion', a, b, GUN, .008)
for x in (X0, GX - 2.05, GX + 2.05, X1): bar((x - .05, G - .06, 0), (x + .05, G + .12, H))
bar((X0, G - .06, 3.4), (X1, G + .12, 3.5)); bar((X0, G - .06, -.02), (X1, G + .12, .04))
for a, b, z0, z1 in ((X0, GX - 2.05, .04, 3.4), (GX + 2.05, X1, .04, 3.4), (X0, X1, 3.5, H)): mesh('pane', [(a, G, z0), (b, G, z0), (b, G, z1), (a, G, z1)], [(0, 1, 2, 3)], WINDOW)
broken = fr(I['glass']['film']) - .5
whole = mesh('whole', [(GX - 2, G, .04), (GX + 2, G, .04), (GX + 2, G, 3.4), (GX - 2, G, 3.4)], [(0, 1, 2, 3)], WINDOW); animate(whole, 'hide_render', 0, [0, 1], [0, broken], 'CONSTANT')

# ---------- the operating table, lamps and cabinets ----------
def dim(m, k, tint=(1, 1, 1), rough=None):
    p = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not p: return
    i = p.inputs['Base Color']; t = m.node_tree; x = t.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; x.inputs[7].default_value = (*(k * c for c in tint), 1)
    if i.links: t.links.new(i.links[0].from_socket, x.inputs[6])
    else: x.inputs[6].default_value = i.default_value
    t.links.new(x.outputs[2], i)
    if rough is not None and not p.inputs['Roughness'].links: p.inputs['Roughness'].default_value = rough
new = load(R + 'art/source/lab/room.glb'); keep = {'bed': [], 'lamps': [], 'cab': [], 'tray': [], 'iv': []}; done = set()
CLOTH = Mat('drape', Roughness=.85, Sheen_Weight=.4); f = CLOTH.noise(3.5, 6, CLOTH.at('Object')); w1 = CLOTH.n('ShaderNodeTexWave', Scale=260.0).outputs[1]; CLOTH.set(CLOTH.p, Base_Color=CLOTH.mix(CLOTH.ramp(f, .3, .7), (.035, .055, .07), (.06, .085, .10)), Normal=CLOTH.bump(CLOTH.math('ADD', CLOTH.math('MULTIPLY', f, 6), CLOTH.math('MULTIPLY', w1, .05)), .5, .01))
for o in new:
    if o.type != 'MESH': continue
    b = np.array([o.matrix_world @ Vector(c) for c in o.bound_box]); lo, hi = b.min(0), b.max(0); m = o.matrix_world.copy(); o.parent = None; o.matrix_world = m; mid = (lo + hi) / 2
    g = None if max(hi[0] - lo[0], hi[1] - lo[1]) > 2.5 else 'cab' if mid[0] < -1.5 and mid[1] > .6 else 'tray' if hi[1] < -1.25 and hi[2] < 1.05 and .3 < mid[0] < 1.2 else 'bed' if lo[0] > .2 and hi[0] < 2.2 and lo[1] > -.52 and hi[1] < .26 and hi[2] < 1.0 else 'lamps' if mid[2] > 1.05 else None
    if g is None: bpy.data.objects.remove(o); continue
    keep[g].append(o)
    for s_ in o.material_slots:
        if s_.material and s_.material.name not in done: done.add(s_.material.name); dim(s_.material, .55, (.86, .95, 1))
# The room's table lies along x with its head at the left; here it stands along y with its head behind.
def place(objs, turn, move, scale=1.0):
    e = link(bpy.data.objects.new('group', None)); e.matrix_world = Matrix.Translation(move) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(scale, 4)
    for o in objs: o.matrix_world = e.matrix_world @ o.matrix_world
    return e
place(keep['bed'], math.pi / 2, (-.13, -1.12, .03))
# Wide enough for a man and his arms.
for o in keep['bed']: o.matrix_world = Matrix.Diagonal((1.62, 1, 1, 1)) @ o.matrix_world
place(keep['cab'], math.pi / 2, (-1.2, -2.35, 0)); place(keep['tray'], math.pi / 2, (-2.5, -.35, 0), 1.0); place(keep['lamps'], math.pi / 2, (-.13, -1.0, .62), 1.05)
print('#set', {k: len(v) for k, v in keep.items()})
new = load(R + 'art/source/lab/equipment.glb'); comp, tr = [], []
for o in new:
    if o.type != 'MESH': continue
    m = o.matrix_world.copy(); o.parent = None; o.matrix_world = m
    if 'Computer' in o.name: comp.append(o)
    else: bpy.data.objects.remove(o)
def screen(name, seed):
    # Heart line, breath and columns of numbers.
    m = Mat(name, Base_Color=(.004, .005, .006), Roughness=.12); uv = m.n('ShaderNodeSeparateXYZ', Vector=m.at('Generated')); x, y = uv.outputs[0], uv.outputs[2]; t = m.n('ShaderNodeValue'); t.label = 'time'; animate(m.t, f'nodes["{t.name}"].outputs[0].default_value', 0, [0, N / FPS], [0, N]); rows = []
    for k, (h, sp, col) in enumerate(((.80, 1.15, (.1, 1, .35)), (.56, .4, (.1, .65, 1)), (.32, .25, (1, .5, .08)))):
        ph = m.math('FRACT', m.math('ADD', m.math('MULTIPLY', x, 3.0 if k == 0 else 2.2), m.math('MULTIPLY', t.outputs[0], -sp)))
        if k == 0: a = m.math('SUBTRACT', m.math('EXPONENT', m.math('MULTIPLY', m.math('POWER', m.math('ABSOLUTE', m.math('SUBTRACT', ph, .5)), 2.0), -2600)), m.math('MULTIPLY', m.math('EXPONENT', m.math('MULTIPLY', m.math('POWER', m.math('ABSOLUTE', m.math('SUBTRACT', ph, .545)), 2.0), -1800)), .4))
        else: a = m.math('MULTIPLY', m.math('SINE', m.math('MULTIPLY', ph, 6.283)), .4)
        d = m.math('ABSOLUTE', m.math('SUBTRACT', y, m.math('ADD', h, m.math('MULTIPLY', a, .11)))); rows.append((m.math('MULTIPLY', m.ramp(d, .012, .003), m.ramp(x, .72, .70)), col))
    # Lines of small writing: every row has its own length.
    row = m.math('MULTIPLY', y, 15.0); rid = m.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '1D'}, W=m.math('FLOOR', row)).outputs[0]; ink = m.ramp(m.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '2D'}, Vector=m.n('ShaderNodeCombineXYZ', X=m.math('FLOOR', m.math('MULTIPLY', x, 85.0)), Y=m.math('FLOOR', m.math('MULTIPLY', y, 45.0))).outputs[0]).outputs[0], .30, .34)
    num = m.math('MULTIPLY', m.math('MULTIPLY', ink, m.math('LESS_THAN', m.math('FRACT', row), .46)), m.math('MULTIPLY', m.math('GREATER_THAN', x, .755), m.math('LESS_THAN', x, m.math('ADD', .80, m.math('MULTIPLY', rid, .16))))); c = m.mix(num, (0, 0, 0), (.10, .42, .60))
    for f_, col in rows: c = m.mix(f_, c, col)
    m.set(m.p, Emission_Color=c, Emission_Strength=3.2); return m
for i, o in enumerate(comp):
    if 'Display' in o.name or 'Fernseher' in o.name: o.data.materials.clear(); o.data.materials.append(screen('screen%d' % i, i).m); [setattr(p, 'material_index', 0) for p in o.data.polygons]
    else: o.data.materials.clear(); o.data.materials.append((GUN if 'Grau' in o.name else DARK).m)
place(comp, math.radians(-118), (-.55 + 1.78, 1.55, 0), 1.12)   # to the right of the bed, turned toward it
mon = block('monitor', (-1.62, .35, 1.12), (-1.58, 1.15, 1.62), DARK, .01); mo = mesh('mface', [(-1.575, 1.12, 1.15), (-1.575, .38, 1.15), (-1.575, .38, 1.59), (-1.575, 1.12, 1.59)], [(0, 1, 2, 3)], DARK)
def flat_screen():
    m = screen('bigscreen', 9); s_ = next(n for n in m.t.nodes if n.type == 'SEPXYZ'); m.t.links.new(m.n('ShaderNodeCombineXYZ', X=m.math('SUBTRACT', 1, m.n('ShaderNodeSeparateXYZ', Vector=m.at('Generated')).outputs[1]), Z=m.n('ShaderNodeSeparateXYZ', Vector=m.at('Generated')).outputs[2]).outputs[0], s_.inputs[0]); return m
mo.data.materials.clear(); mo.data.materials.append(flat_screen().m); pipe('arm', [(-1.62, .75, 1.35), (-1.9, .75, 1.5), (-2.0, .8, 2.6), (-2.0, .8, H)], .03, STEEL)

# ---------- two surgical robots over the bed ----------
PIV = {1: (.02, 0, .26), 2: (-.20, 0, .67), 3: (-.24, 0, 1.17), 4: (-.155, -.02, 1.31)}; TOP = {}
def robot(at, spin, scale, poses, tag):
    """`poses`: list of (time, turn of the base, and of the four joints, in degrees). It hangs from the ceiling."""
    new = load(R + 'art/source/lab/robot.glb'); bones = {0: link(bpy.data.objects.new(tag + '0', None))}; root = link(bpy.data.objects.new(tag, None)); bones[0].parent = root
    for k in range(1, 5): bones[k] = link(bpy.data.objects.new(tag + str(k), None), bones[k - 1]); a = Vector(PIV[k]); b = Vector(PIV[k - 1]) if k > 1 else Vector(); bones[k].location = a - b
    for o in [o for o in new if o.type == 'MESH']:
        m = o.matrix_world.copy(); bb = [m @ Vector(c) for c in o.bound_box]; z = sum(v.z for v in bb) / 8; n = o.name.lower()
        k = 0 if z < .16 else 1 if (z < .60 and 'elbow_2' not in n and 'body_2' not in n) or 'hand_1' in n else 2 if z < 1.08 or 'hand_2' in n else 3 if z < 1.285 else 4
        if 'body_1' in n or 'elbow_1' in n or 'motor_1' in n: k = 0
        o.parent = bones[k]; o.matrix_parent_inverse.identity(); base = Vector(PIV[k]) if k else Vector(); o.matrix_basis = Matrix.Translation(-base) @ m
        nm = o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
        o.data.materials.clear(); o.data.materials.append((WHITE if 'metalic' in nm else GUN if 'blue' in nm else STEEL if 'steel' in nm else DARK).m)
    for o in new:
        if o.type != 'MESH': bpy.data.objects.remove(o)
    root.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(math.pi, 4, 'X') @ Matrix.Rotation(spin, 4, 'Z') @ Matrix.Scale(scale, 4)
    ts = np.arange(N) / FPS
    for k in range(5):
        v = np.full(N, poses[0][1 + k], float)
        for p in poses[1:]: q = np.clip((ts - p[0] + 1.1) / 1.1, 0, 1); v += (p[1 + k] - v) * (q * q * q * (q * (6 * q - 15) + 10))
        v += .25 * np.sin(ts * (1.1 + .3 * k) + k); bones[k].rotation_mode = 'XYZ'; animate(bones[k], 'rotation_euler', 2 if k == 0 else 1, np.radians(v))
    tip = link(bpy.data.objects.new(tag + 'tip', None), bones[4]); tip.location = Vector((-.03, -.01, 1.56)) - Vector(PIV[4])
    s_ = mesh('needle', *(lambda n: ([(.006 * math.cos(a), .006 * math.sin(a), 0) for a in np.linspace(0, 6.283, n, False)] + [(0, 0, .16)], [(i, (i + 1) % n, n) for i in range(n)]))(10), STEEL, parent=tip)
    e = ring(.012, 0, .02, LED, (0, 0), 16); e.parent = tip; e.location = (0, 0, 0); return tip
robot((.70, -.05, 3.62), 0, 1.42, [(0, -36, -49, 60, -36, -8), (3.6, -32, -35, 40, -36, -2), (5.4, -29, -60, 70, -27, -3), (8.6, -84, -41, 103, -26, -12)], 'robA')
robot((-.72, -.25, 3.62), math.pi, 1.42, [(0, 17, 58, -98, 57, 17), (2.9, 23, 62, -87, 44, 8), (4.9, -5, 76, -127, 60, 8), (9.2, -99, 108, -150, 69, -2)], 'robB')
rail = block('rail', (-1.2, -.45, 3.6), (1.2, .15, 3.7), GUN, .02)

# ---------- light ----------
key = area('key', (.25, .05, 2.35), (0, .0, .9), (.55, .55), 6, (.90, .96, 1), shape='DISK', spread=math.radians(95)); area('key2', (-.75, -.7, 2.45), (0, .2, .9), (.4, .4), 3, (.85, .95, 1), shape='DISK', spread=math.radians(100))
LAMP = glow('lamp', (.80, .92, 1), 7)
for (x, y, z) in ((.25, .05, 2.37), (-.75, -.7, 2.47)): ring(.27, z, z + .015, LAMP, (x, y)); ring(.33, z + .012, z + .10, WHITE, (x, y)); pipe('larm', [(x, y, z + .1), (x * 1.6, y - .3, z + .5), (x * 1.6, y - .5, z + 1.0), (x * 1.2, y - .7, H)], .032, WHITE)
for y in np.arange(Y0 + 2.2, G, 4.8): area('fill', (0, y, H - .32), (0, y, 0), (2.4, 1.0), 7, COOL)
ts = np.arange(N) / FPS; on = np.clip((ts - T['alarm'] + .1) / .2, 0, 1); beat = np.maximum(0, np.sin((ts - T['alarm']) * 2 * math.pi * 1.15)) ** 1.5 * on
animate(REDLED.t, f'nodes["{REDLED.p.name}"].inputs["Emission Strength"].default_value', 0, 8 + 40 * beat)
for i, (x, y) in enumerate(((3.9, DY + 1.6), (-3.9, 3.0), (3.9, 9), (-3.9, 13.5))):
    l = bpy.data.lights.new('alarm', 'POINT'); l.color = REDC; l.shadow_soft_size = .12; o = link(bpy.data.objects.new('alarm', l)); o.location = (x, y, 3.2); animate(l, 'energy', 0, 120 * beat); ring(.09, 3.25, 3.4, REDLED, (x, y), 20)

# Dusty air: lamps draw shafts into it, the alarm sweeps through it.
# Air one can see, without a single grain: the far end of the room lies in a little mist (compositor, below).
def spot(name, at, to, power, color, angle, blend=.35, size=.04):
    l = bpy.data.lights.new(name, 'SPOT'); l.energy = power; l.color = color; l.spot_size = math.radians(angle); l.spot_blend = blend; l.shadow_soft_size = size; o = link(bpy.data.objects.new(name, l)); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); return o
spot('shaft', (.25, .05, 2.33), (0, .1, .7), 60, (.86, .94, 1), 58); spot('shaft', (-2.9, -1.2, 3.8), (-.4, .6, .8), 420, (.70, .84, 1), 26)
for y in (3.4, 7.4, 11.6, 15.4): spot('shaft', (-1.6 if int(y) % 2 else 1.7, y, 3.85), (.9 if int(y) % 2 else -.9, y + .9, 0), 520, (.72, .86, 1), 30)
for x, y in ((3.9, 1.2), (-3.9, 6), (3.9, 11.8), (-3.9, 15.8)):
    a0 = random.random() * 6
    for side_ in (0, math.pi): s_ = spot('siren', (x, y, 3.25), (x + 1, y, 3), 1, REDC, 34, .5, .05); s_.rotation_mode = 'XYZ'; s_.rotation_euler = (math.radians(76), 0, 0); animate(s_, 'rotation_euler', 2, a0 + side_ + ts * 2 * math.pi * .75); animate(s_.data, 'energy', 0, 620 * on)
MOTE = Mat('mote', Base_Color=(.8, .85, .9), Roughness=1.0); mv, mf = [], []
# Few and tiny, and never near the eye: close to the lens they are only dirt on the picture.
for i in range(260):
    c = Vector((rng.uniform(X0, X1), rng.uniform(4, G), rng.uniform(.4, 3.4))); r_ = rng.uniform(.0005, .0011); n = len(mv); mv += [tuple(c + Vector(rng.normal(size=3)).normalized() * r_) for _ in range(4)]; mf += [(n, n + 1, n + 2), (n, n + 2, n + 3), (n, n + 3, n + 1), (n + 1, n + 3, n + 2)]
mo_ = mesh('motes', mv, mf, MOTE); animate(mo_, 'location', 2, .05 * np.sin(ts * .35)); animate(mo_, 'location', 0, .06 * np.sin(ts * .23 + 1))

# ---------- outside ----------
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == 'BACKGROUND'); env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(film + 'sky4.hdr'); mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(tc.outputs['Generated'], mp.inputs[0]); nt.links.new(mp.outputs[0], env.inputs[0])
hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 1.25; nt.links.new(env.outputs[0], hs.inputs['Color'])
sx0 = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'], sx0.inputs[0]); up = nt.nodes.new('ShaderNodeMapRange'); up.interpolation_type = 'SMOOTHSTEP'; up.inputs['From Min'].default_value = .0; up.inputs['From Max'].default_value = .42; nt.links.new(sx0.outputs[2], up.inputs[0])
tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.inputs[6].default_value = (1.05, .68, .46, 1); tint.inputs[7].default_value = (.17, .27, .40, 1); nt.links.new(up.outputs[0], tint.inputs[0]); mu0 = nt.nodes.new('ShaderNodeMix'); mu0.data_type = 'RGBA'; mu0.blend_type = 'MULTIPLY'; mu0.inputs[0].default_value = 1; nt.links.new(hs.outputs[0], mu0.inputs[6]); nt.links.new(tint.outputs[2], mu0.inputs[7]); nt.links.new(mu0.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = .34
px = np.empty(len(env.image.pixels), np.float32); env.image.pixels.foreach_get(px); iw, ih = env.image.size; lum = px.reshape(ih, iw, 4)[::8, ::8, :3].mean(2); jy, jx = np.unravel_index(lum.argmax(), lum.shape); az = (jx * 8 / iw - .5) * 2 * math.pi; el = (jy * 8 / ih - .5) * math.pi
# Blender's sky picture: the middle column looks along +x... turned so that the sun stands ahead, a little to the right.
sun_dir = -az; want = math.radians(90 - 24); mp.inputs['Rotation'].default_value[2] = -(want - sun_dir); print('#sky sun', round(math.degrees(az)), round(math.degrees(el)), float(lum.max()))
sl = bpy.data.lights.new('sun', 'SUN'); sl.energy = 2.2; sl.angle = math.radians(1.2); sl.color = (1, .60, .34); so = link(bpy.data.objects.new('sun', sl)); sd = Vector((math.sin(math.radians(24)) * math.cos(.15), math.cos(math.radians(24)) * math.cos(.15), math.sin(.15))); so.rotation_euler = sd.to_track_quat('Z', 'Y').to_euler()
CITY = Mat('city'); uv = CITY.at('UV'); sep = CITY.n('ShaderNodeSeparateXYZ', Vector=uv); fx, fz = CITY.math('DIVIDE', sep.outputs[0], 1.9), CITY.math('DIVIDE', sep.outputs[1], 3.5); cx, cz = CITY.math('FLOOR', fx), CITY.math('FLOOR', fz); qx, qz = CITY.math('FRACT', fx), CITY.math('FRACT', fz)
win = CITY.math('MULTIPLY', CITY.math('MULTIPLY', CITY.ramp(qx, .16, .19), CITY.ramp(qx, .84, .81)), CITY.math('MULTIPLY', CITY.ramp(qz, .30, .33), CITY.ramp(qz, .82, .79))); wn = CITY.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '3D'}, Vector=CITY.n('ShaderNodeCombineXYZ', X=cx, Y=cz, Z=CITY.math('MULTIPLY', CITY.n('ShaderNodeAttribute', {'attribute_name': 'rnd'}).outputs['Fac'], 91)).outputs[0]); hue = CITY.n('ShaderNodeSeparateColor', Color=wn.outputs[1])
lit = CITY.math('MULTIPLY', win, CITY.ramp(wn.outputs[0], .86, .87)); tone = CITY.mix(CITY.ramp(hue.outputs[0], .62, .72), (1, .30, .06), (.42, .66, 1)); CITY.set(CITY.p, Base_Color=CITY.mix(win, (.030, .033, .040), (.008, .011, .015)), Roughness=CITY.mix(win, (.8,) * 3, (.12,) * 3), Emission_Color=tone, Emission_Strength=CITY.math('MULTIPLY', lit, CITY.math('ADD', .08, CITY.math('MULTIPLY', CITY.math('POWER', hue.outputs[1], 2.0), .8))))
far = CITY.math('SUBTRACT', 1, CITY.math('EXPONENT', CITY.math('DIVIDE', CITY.n('ShaderNodeCameraData').outputs['View Distance'], -520.0))); hz = CITY.n('ShaderNodeEmission', Color=(.135, .120, .125), Strength=.60); mx = CITY.n('ShaderNodeMixShader', Fac=CITY.math('MULTIPLY', far, .93)); CITY.t.links.new(CITY.p.outputs[0], mx.inputs[1]); CITY.t.links.new(hz.outputs[0], mx.inputs[2]); CITY.t.links.new(mx.outputs[0], CITY.o.inputs[0])
def tower(x, y, wx, wy, z0, z1, k=0):
    parts_ = [(x, y, wx, wy, z0, z1)]
    if k: parts_.append((x, y, wx * .7, wy * .7, z1, z1 + (z1 - z0) * .16)); 
    if k > 1: parts_.append((x, y, wx * .42, wy * .42, z1 + (z1 - z0) * .16, z1 + (z1 - z0) * .30))
    V_, F_, U_ = [], [], []
    for a, b, c, d, e, f in parts_:
        q = [(a - c / 2, b - d / 2), (a + c / 2, b - d / 2), (a + c / 2, b + d / 2), (a - c / 2, b + d / 2)]; run = 0
        for i in range(4):
            p0, p1 = q[i], q[(i + 1) % 4]; l_ = math.hypot(p1[0] - p0[0], p1[1] - p0[1]); n = len(V_); V_ += [(*p0, e), (*p1, e), (*p1, f), (*p0, f)]; F_.append((n, n + 1, n + 2, n + 3)); U_ += [(run, e + 500), (run + l_, e + 500), (run + l_, f + 500), (run, f + 500)]; run += l_
        n = len(V_); V_ += [(*p, f) for p in q]; F_.append((n, n + 1, n + 2, n + 3)); U_ += [(.05, .05)] * 4
    t_ = mesh('tower', V_, F_, CITY, U_); a_ = t_.data.attributes.new('rnd', 'FLOAT', 'POINT'); a_.data.foreach_set('value', np.full(len(V_), rng.random(), np.float32))
base = -130
for i in range(520):
    a = rng.uniform(-math.pi * .62, math.pi * .62); d = 95 + 1300 * rng.random() ** 1.15; x, y = d * math.sin(a), G + 40 + d * math.cos(a)
    hgt = rng.uniform(-48, 14) + (150 * max(0, rng.random() - .80) / .2 if d > 330 and abs(a) > .12 else 0) - 14 * (d < 200); ww = rng.uniform(16, 38); tower(x, y, ww, rng.uniform(16, 38), base, base + 112 + hgt, int(rng.integers(0, 3)))
for x, y, ww, dd, z1 in ((-78, 150, 28, 30, 46), (96, 210, 32, 28, 74), (-60, 330, 30, 30, 104), (-150, 300, 40, 34, 82), (190, 420, 44, 40, 128), (-15, 640, 46, 46, 120), (60, 760, 44, 44, 165)): tower(x, G + y, ww, dd, base, z1, 2)
mesh('ground', [(-2500, -2500, base), (2500, -2500, base), (2500, 2500, base), (-2500, 2500, base)], [(0, 1, 2, 3)], CITY, [(.05, .05)] * 4)
# The roof below the glass, and our own building's wall over it.
RY = G + .6; block('roof', (-15, RY - .5, ROOF - .6), (15, RY + 62, ROOF), DECK); block('own', (-15, G + .22, base), (15, G + .5, -.02), WALL); block('own2', (-15, G - 1, H + .3), (15, G + .3, H + 26), WALL)
for sx in (-1, 1): block('parapet', (sx * 15 - .3, RY, ROOF), (sx * 15 + .3, RY + 62, ROOF + .95), WALL, .02)
props = {o.name: o for o in load(R + 'public/art/props.glb')}
def put(name, x, y, turn=0, s=1):
    if name not in props: return
    o = link(props[name].copy()); o.matrix_world = Matrix.Translation((x, y, ROOF)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(s, 4)
for n, x, y, t_ in (('duct', -5.2, 34, 0), ('duct', -5.2, 40, 0), ('aircon', 6.4, 30, 1.57), ('aircon', 6.4, 31.4, 1.57), ('aircon', 6.4, 36, 1.57), ('water_tank', 9, 46, 0), ('water_tank', -10, 58, 0), ('antenna', -9, 44, 0), ('antenna', 11, 60, 0), ('round_duct', 4.8, 42, 0), ('round_duct', 5.8, 43.5, 0), ('pipes', 4.4, 50, 0), ('pipes', -4.6, 50, 0), ('skylight', -6, 25, 0), ('vent', -3.6, 31, 0), ('vent', 3.8, 27.6, 0), ('stair_house', 8.5, 38.5, 1.57), ('dish', -4.2, 45, 2)): put(n, x, y, t_)
KITS = {'kit_steel': paint('kst', (.20, .21, .22), .42, .8), 'kit_concrete': paint('kco', (.16, .16, .165), .85), 'kit_dark': DARK, 'kit_wood': paint('kwo', (.07, .042, .024), .7), 'kit_brick': paint('kbr', (.10, .045, .032), .85), 'kit_terracotta': paint('kte', (.15, .055, .03), .7), 'kit_white': paint('kwh', (.24, .25, .26), .5)}
for o in props.values():
    if o.type == 'MESH':
        for i, m in enumerate(o.data.materials):
            if m.name.split('.')[0] in KITS: o.data.materials[i] = KITS[m.name.split('.')[0]].m
for x, y in ((2.6, 25.5), (-3.2, 29), (3.2, 33), (-3.4, 41), (3.4, 52)): l = bpy.data.lights.new('roof', 'POINT'); l.energy = 90; l.color = WARM; l.shadow_soft_size = .08; o = link(bpy.data.objects.new('roof', l)); o.location = (x, y, ROOF + 2.45); block('post', (x - .04, y - .04, ROOF), (x + .04, y + .04, ROOF + 2.6), GUN); block('head', (x - .16, y - .16, ROOF + 2.6), (x + .16, y + .16, ROOF + 2.68), GUN, .01); block('bulb', (x - .1, y - .1, ROOF + 2.55), (x + .1, y + .1, ROOF + 2.6), AMBER)

# ---------- people ----------
data = np.fromfile(R + 'art/build/film.bin', np.float32); counts = [len(b['bones']) for b in I['bones']]; data = data.reshape(N, sum(counts), 3, 4); starts = np.cumsum([0, *counts])
Cn = np.array(C)
def play(arm, k):
    """Sets every joint of `arm` for every picture from the matrices that carry the model from its rest to its place."""
    M = data[:, starts[k]:starts[k + 1]].astype(float); Rm = np.einsum('ab,ntbc,dc->ntad', Cn, M[..., :3], Cn); Tm = np.einsum('ab,ntb->nta', Cn, M[..., 3])
    # Between two moves the mixed matrices are not quite pure turns.
    u, _, vt = np.linalg.svd(Rm); Rm = u @ vt; arm.animation_data_clear(); arm.matrix_world = Matrix.Identity(4)
    for j, name in enumerate(I['bones'][k]['bones']):
        pb = arm.pose.bones.get(name)
        if not pb: print('#missing', name); continue
        pb.rotation_mode = 'QUATERNION'; rest = np.array(arm.data.bones[name].matrix_local); RR, RT = rest[:3, :3], rest[:3, 3]; q = RR.T @ Rm[:, j] @ RR; loc = (np.einsum('nab,b->na', Rm[:, j], RT) + Tm[:, j] - RT) @ RR
        w4 = np.empty((N, 4)); prev = None
        for f in range(N):
            z = Matrix(q[f]).to_quaternion()
            if prev and prev.dot(z) < 0: z.negate()
            w4[f] = z; prev = z
        for i in range(3): animate(arm, f'pose.bones["{name}"].location', i, loc[:, i])
        for i in range(4): animate(arm, f'pose.bones["{name}"].rotation_quaternion', i, w4[:, i])
def person(file, k, mirror=False):
    new = load(file if ':' in file else R + 'public/art/' + file); arm = next(o for o in new if o.type == 'ARMATURE'); meshes = [o for o in new if o.type == 'MESH']; e = arm.data
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
    for b in e.edit_bones: b.use_connect = False; 
    for b in e.edit_bones: b.parent = None
    bpy.ops.object.mode_set(mode='OBJECT'); arm.hide_render = True
    for o in meshes:
        if mirror:
            o.data = o.data.copy(); co = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', co); co[0::3] *= -1; 
            if o.data.has_custom_normals: bpy.context.view_layer.objects.active = o; bpy.ops.mesh.customdata_custom_splitnormals_clear()
            o.data.vertices.foreach_set('co', co); o.data.flip_normals(); o.data.shade_smooth(); o.data.update()
        o.parent = None; o.matrix_world = Matrix.Identity(4)
        for m in o.modifiers:
            if m.type == 'ARMATURE': m.object = arm
    play(arm, k); return arm, meshes
en = np.array(I['energy'])
def skin(o, side):
    m = o.data.materials[0].copy(); o.data.materials[0] = m; q = Mat.__new__(Mat); q.m = m; q.t = m.node_tree; q.p = next(n for n in q.t.nodes if n.type == 'BSDF_PRINCIPLED'); q.o = next(n for n in q.t.nodes if n.type == 'OUTPUT_MATERIAL'); p = q.p
    base = p.inputs['Base Color'].links[0].from_socket; fine = q.at('Object'); nn = p.inputs['Normal'].links[0].from_socket if p.inputs['Normal'].links else None; pores, lines = q.noise(900, 3, fine), q.noise(260, 6, fine)
    c = q.n('ShaderNodeSeparateColor', {'mode': 'HSV'}, Color=base); living = 1.0; [q.t.links.remove(l) for l in list(p.inputs['Metallic'].links)]; p.inputs['Metallic'].default_value = 0; patchy = q.mix(q.ramp(q.noise(38, 4, fine), .35, .7), (.92, .95, 1.0), (1.06, .93, .90)); col = q.mix(1.0, base, patchy, 'MULTIPLY')
    # Something flows under the skin: thin branching lines that light up with `energy`.
    warp = q.n('ShaderNodeVectorMath', {'operation': 'ADD'}); q.t.links.new(fine, warp.inputs[0]); nz = q.n('ShaderNodeTexNoise', Vector=fine, Scale=28.0, Detail=3.0); sc = q.n('ShaderNodeVectorMath', {'operation': 'SCALE'}); q.t.links.new(nz.outputs[1], sc.inputs[0]); sc.inputs['Scale'].default_value = .022; q.t.links.new(sc.outputs[0], warp.inputs[1])
    st = q.n('ShaderNodeMapping', Vector=warp.outputs[0], Scale=(1.0, .30, 1.0)).outputs[0]; line = lambda s_, seed, wide: q.ramp(q.math('ABSOLUTE', q.math('SUBTRACT', q.noise(s_, 2, q.shift(st, seed), .4), .5)), wide, .0)
    # A few strong veins and a net of thin ones that comes and goes.
    big, thin_, gate = line(30, 0, .0075), line(62, 7.3, .008), q.ramp(q.noise(24, 2, fine), .48, .60); core = q.math('ADD', big, q.math('MULTIPLY', q.math('MULTIPLY', thin_, gate), .5)); halo = line(30, 0, .075)
    val = q.n('ShaderNodeValue'); val.name = 'energy'; animate(q.t, 'nodes["energy"].outputs[0].default_value', 0, en); t = q.n('ShaderNodeValue'); t.name = 'clock'; animate(q.t, 'nodes["clock"].outputs[0].default_value', 0, [0, N / FPS], [0, N])
    run = q.math('ADD', .25, q.math('MULTIPLY', .95, q.math('POWER', q.math('ADD', .5, q.math('MULTIPLY', .5, q.math('SINE', q.math('ADD', q.math('MULTIPLY', q.n('ShaderNodeSeparateXYZ', Vector=fine).outputs[1], 55.0), q.math('ADD', q.math('MULTIPLY', q.noise(16, 2, fine), 14), q.math('MULTIPLY', t.outputs[0], -8.0)))))), 2.0)))
    shine = q.math('MULTIPLY', q.math('MULTIPLY', val.outputs[0], run), q.math('ADD', q.math('MULTIPLY', core, 3.6), q.math('MULTIPLY', q.math('POWER', halo, 2.0), .75))); shine = q.math('MULTIPLY', shine, .8)
    rough = p.inputs['Roughness'].links[0].from_socket if p.inputs['Roughness'].links else p.inputs['Roughness'].default_value
    q.set(p, Base_Color=col, Subsurface_Weight=.85, Subsurface_Scale=.0055, Subsurface_Radius=(1, .36, .20), Roughness=q.math('ADD', q.math('MULTIPLY', rough, .80), q.math('MULTIPLY', q.math('SUBTRACT', q.noise(60, 4, fine), .5), .22)), Specular_IOR_Level=.46, Coat_Weight=.06, Coat_Roughness=.38, Emission_Color=(.035, .36, 1), Emission_Strength=shine, Normal=q.bump(q.math('ADD', q.math('MULTIPLY', pores, .4), lines), .16, .0009, nn))
def whole(o):
    """One closed skin: the file splits it along the seams of its picture, and those would open. And the arm goes on inside the sleeve."""
    if o.data.has_custom_normals: bpy.context.view_layer.objects.active = o; bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); rim = [e for e in bm.edges if e.is_boundary and max(v.co.y for v in e.verts) < -.12]; mid = sum((v.co for e in rim for v in e.verts), Vector()) / (2 * len(rim))
    for back, thin in ((.02, .97), (.02, .93), (.03, .86)):
        new = bmesh.ops.extrude_edge_only(bm, edges=rim)['geom']; vs = [g for g in new if isinstance(g, bmesh.types.BMVert)]; rim = [g for g in new if isinstance(g, bmesh.types.BMEdge)]
        for v in vs: v.co = Vector((mid.x + (v.co.x - mid.x) * thin, v.co.y - back, mid.z + (v.co.z - mid.z) * thin))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); print('#skin', len(bm.verts), 'open edges', sum(e.is_boundary for e in bm.edges)); bm.free(); o.data.shade_smooth(); o.data.update()
for k, mir in ((0, True), (1, False)):
    arm, ms = person(R + 'art/build/film_arms.glb', k, mir); [whole(o) for o in ms]; [skin(o, k) for o in ms]; ms[0].name = 'hand' + 'LR'[k]; cs = ms[0].modifiers.new('folds', 'CORRECTIVE_SMOOTH'); cs.iterations = 8; cs.factor = .5; cs.smooth_type = 'LENGTH_WEIGHTED'; cs.rest_source = 'ORCO'
from mathutils import noise as mn
def folds(o):
    """Real folds in the cloth, modelled and not only painted: rings that gather at elbow, cuff, knee and ankle, long ones that hang from the shoulders."""
    bpy.context.view_layer.objects.active = o; [x.select_set(x is o) for x in bpy.context.view_layer.objects]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.subdivide(number_cuts=1, smoothness=.6); bpy.ops.object.mode_set(mode='OBJECT'); me = o.data; n = len(me.vertices)
    P, Nn = np.empty(n * 3), np.empty(n * 3); me.vertices.foreach_get('co', P); me.vertices.foreach_get('normal', Nn); P, Nn = P.reshape(-1, 3), Nn.reshape(-1, 3); bump = lambda x, at, w: np.exp(-((x - at) / w) ** 2)
    W = {g.name: np.zeros(n) for g in o.vertex_groups}; names = [g.name for g in o.vertex_groups]
    for v in me.vertices:
        for g in v.groups: W[names[g.group]][v.index] = g.weight
    def ridge(q):
        # Sharp on the crest, wide in the valley, as cloth folds.
        r = np.array([mn.noise(Vector(x)) * .72 + mn.noise(Vector(x) * 2.1 + Vector((5, 1, 3))) * .28 for x in q]); return (1 - np.minimum(1, np.abs(r) * 2.6)) ** 1.7
    out = np.zeros(n)
    for side, L in ((-1, 'L'), (1, 'R')):
        S_, E_ = np.array((.19 * side, -.06, -.23)), np.array((.454 * side, .056, -.392)); d = E_ - S_; up = np.linalg.norm(d); d /= up; t = (P - S_) @ d; x_ = np.cross(d, (0, 0, 1.)); x_ /= np.linalg.norm(x_); y_ = np.cross(d, x_); r_ = P - S_ - t[:, None] * d; ang = np.arctan2(r_ @ y_, r_ @ x_)
        w_ = sum(W[k + L] for k in ('arm', 'upper', 'fore', 'cap')); on = w_ > .01; tt = t + .020 * np.sin(ang + side) + .012 * np.sin(2 * ang + 1.3)
        amp = .0016 + .0042 * bump(t, up, .075) + .0036 * bump(t, up + .205, .045) + .0030 * bump(t, .05, .07); q = np.stack([np.cos(ang) * .62 + side * 3, np.sin(ang) * .62, tt / .040], 1); out[on] += (ridge(q[on]) * amp[on] * w_[on])
        w_ = sum(W[k + L] for k in ('thigh', 'shin', 'foot', 'hip')); on = w_ > .01; z = P[:, 2]; ang = np.arctan2(P[:, 1] + .12, P[:, 0] - .10 * side); tt = z + .030 * np.sin(ang * 1 + 2 * side) + .014 * np.sin(2 * ang)
        amp = .0018 + .0062 * bump(z, -1.20, .10) + .0070 * bump(z, -1.56, .07) + .0048 * bump(z, -.82, .07); q = np.stack([np.cos(ang) * .7 + side * 7, np.sin(ang) * .7, tt / .058], 1); out[on] += (ridge(q[on]) * amp[on] * w_[on])
    w_ = W['chest'] + W['belly'] + W['pelvis']; on = w_ > .01; x, y, z = P.T; dia = np.abs(x) * .9 + z; amp = .0020 + .0046 * bump(z, -.74, .06) + .0034 * bump(z, -.40, .12); q = np.stack([x / .16 + 11, (y > -.07) * 2.0 + x * 1.5, dia / .105], 1); out[on] += (ridge(q[on]) ** .75 * amp[on] * w_[on])
    e = np.empty(len(me.edges) * 2, int); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); cnt = np.bincount(e.ravel(), minlength=n)
    for _ in range(6): out = .4 * out + .6 * (np.bincount(e[:, 0], out[e[:, 1]], n) + np.bincount(e[:, 1], out[e[:, 0]], n)) / np.maximum(cnt, 1)
    if me.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    me.vertices.foreach_set('co', (P + Nn * (out - out.mean() * .5)[:, None]).ravel()); me.shade_smooth(); me.update(); print('#folds', n, 'mm', round(out.max() * 1000, 1))
def cloth(o):
    """Two scanned cloths: heavy knitted cotton above, washed twill below. Threads, stitches, soft fuzz against the light."""
    folds(o); m = Mat('cloth', Sheen_Roughness=.42); part = m.n('ShaderNodeVertexColor', {'layer_name': o.data.color_attributes[0].name}); s_ = m.n('ShaderNodeSeparateColor', Color=part.outputs[0]); legs, seam, shirt = m.ramp(s_.outputs[0], .35, .65), s_.outputs[1], s_.outputs[2]; uv = m.at('UV'); gen = m.at('Generated')
    fab = R + 'art/source/fabric/'; k = .1207 / .27
    def scan(name, scale): v = m.n('ShaderNodeMapping', Vector=uv, Scale=(scale,) * 3).outputs[0]; return m.image(fab + name + '_Diffuse.jpg', v), m.image(fab + name + '_nor_gl.jpg', v, True), m.image(fab + name + '_Rough.jpg', v, True), m.image(fab + name + '_Displacement.jpg', v, True)
    A, B = scan('cotton_jersey', k * .92), scan('denim_fabric_05', k * .92); grey = lambda c: m.n('ShaderNodeRGBToBW', Color=c).outputs[0]
    up = m.mix(1.0, m.math('POWER', m.math('MULTIPLY', grey(A[0]), 1 / .43), 1.5), (.046, .054, .064), 'MULTIPLY'); low = m.mix(1.0, m.math('POWER', m.math('MULTIPLY', grey(B[0]), 1 / .134), 1.25), (.030, .033, .040), 'MULTIPLY')
    c = m.mix(shirt, m.mix(legs, up, low), (.010, .010, .011)); worn = m.noise(5, 6, gen); c = m.mix(m.ramp(worn, .30, .72), m.mix(1.0, c, (.74, .75, .78), 'MULTIPLY'), m.mix(1.0, c, (1.30, 1.27, 1.22), 'MULTIPLY'))
    # Seams: a groove, and on both sides of it a row of stitches.
    x = m.n('ShaderNodeSeparateXYZ', Vector=uv); dash = m.ramp(m.math('SINE', m.math('MULTIPLY', m.math('ADD', x.outputs[0], x.outputs[1]), 190)), -.1, .3); row = m.math('MULTIPLY', m.ramp(seam, .16, .26), m.ramp(seam, .46, .36)); st = m.math('MULTIPLY', row, dash)
    c = m.mix(m.ramp(seam, .5, .95), c, m.mix(1.0, c, (.30, .30, .30), 'MULTIPLY')); c = m.mix(m.math('MULTIPLY', st, .8), c, (.12, .125, .13))
    nm = m.n('ShaderNodeNormalMap', Color=m.mix(legs, A[1], B[1]), Strength=1.25).outputs[0]; hgt = m.math('ADD', m.math('SUBTRACT', m.math('MULTIPLY', m.noise(34, 4, gen, .55), .35), m.math('MULTIPLY', seam, .55)), m.math('MULTIPLY', st, .35))
    m.set(m.p, Base_Color=c, Roughness=m.mix(legs, m.math('ADD', .30, m.math('MULTIPLY', A[2], .65)), m.math('ADD', .28, m.math('MULTIPLY', B[2], .62))), Specular_IOR_Level=.30, Sheen_Weight=m.mix(legs, (.30,) * 3, (.14,) * 3), Sheen_Tint=(.75, .82, .92, 1), Normal=m.bump(hgt, .55, .0035, nm)); o.data.materials.clear(); o.data.materials.append(m.m); [setattr(p, 'material_index', 0) for p in o.data.polygons]
arm, ms = person('suit.glb', 2); [cloth(o) for o in ms]
# The cuffs lie on the skin and never sink into it, however the hand turns.
def cuffs(arm):
    suit = bpy.data.objects['suit']; bm = bmesh.new(); bm.from_mesh(suit.data); dl = bm.verts.layers.deform.active
    for s in 'LR':
        g = suit.vertex_groups['fore' + s].index; elbow = arm.data.bones['fore' + s].head_local; rim = [v.co for v in bm.verts if v.is_boundary and v[dl].get(g, 0) > .5]; cuff = sum(rim, Vector()) / len(rim); d = (cuff - elbow).normalized(); long = (cuff - elbow).length
        vg = suit.vertex_groups.new(name='cuff' + s)
        for v in bm.verts:
            if v[dl].get(g, 0) > .5:
                w = min(1, max(0, (.075 - (long - (v.co - elbow).dot(d))) / .035)); w = w * w * (3 - 2 * w)
                if w > 0: vg.add([v.index], w, 'REPLACE')
        sw = suit.modifiers.new('cuff' + s, 'SHRINKWRAP'); sw.target = bpy.data.objects['hand' + s]; sw.wrap_method = 'NEAREST_SURFACEPOINT'; sw.wrap_mode = 'OUTSIDE'; sw.offset = .0035; sw.vertex_group = vg.name
    bm.free()
cuffs(arm)
KIT = {'kit_upper': ((.10, .11, .12), .9), 'kit_trim': ((.024, .027, .032), .6), 'kit_sole': ((.42, .41, .39), .7), 'kit_rubber': ((.008, .008, .01), .85), 'kit_lace': ((.33, .33, .31), .9)}
for k, mir in ((3, True), (4, False)):
    arm, ms = person('legs.glb', k, mir)
    for o in ms:
        for i, m in enumerate(o.data.materials): c, r_ = KIT.get(m.name.split('.')[0], ((.1, .1, .1), .7)); o.data.materials[i] = paint(m.name + 'f', c, r_).m
arm, ms = person('guard.glb', 5); off = [0 if v else 1 for v in I['guardSeen']]
for o in ms:
    animate(o, 'hide_render', 0, off, None, 'CONSTANT'); m = o.data.materials[0]
    if m.name.startswith('guard_kit'):
        u2 = [u.name for u in o.data.uv_layers][1]; q = Mat('gkit'); vc = q.n('ShaderNodeVertexColor', {'layer_name': o.data.color_attributes[0].name}); sx_ = q.n('ShaderNodeSeparateXYZ', Vector=q.n('ShaderNodeUVMap', {'uv_map': u2}).outputs[0]); ID = q.math('MULTIPLY', sx_.outputs[1], 8); is_ = lambda k: q.math('LESS_THAN', q.math('ABSOLUTE', q.math('SUBTRACT', ID, k)), .5); ob = q.at('Object'); w_, s2 = q.noise(9, 7, ob), q.noise(130, 4, ob)
        tone = q.mix(q.ramp(w_, .35, .72), vc.outputs[0], q.mix(1.0, vc.outputs[0], (.55, .56, .58), 'MULTIPLY')); tone = q.mix(1.0, tone, (.62, .66, .70), 'MULTIPLY'); red = q.math('ADD', q.math('MULTIPLY', q.math('ADD', q.math('ADD', is_(1), is_(4)), is_(5)), 5.5), q.math('MULTIPLY', is_(2), 9)); red = q.math('ADD', red, q.math('MULTIPLY', is_(3), .5)); q.set(q.p, Base_Color=tone, Metallic=sx_.outputs[0], Roughness=q.math('ADD', q.math('MULTIPLY', vc.outputs[1], .75), q.math('MULTIPLY', w_, .22)), Coat_Weight=.15, Emission_Color=q.mix(q.math('ADD', is_(2), is_(3)), REDC, (1, .93, .85)), Emission_Strength=red, Normal=q.bump(q.math('ADD', w_, q.math('MULTIPLY', s2, .3)), .12, .003)); o.data.materials[0] = q.m
    else:
        p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); im = next(n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and '_orm' in n.image.name.replace('.', '_').replace('-', '_') + ('_orm' if n.image.name.startswith('orm') else '')); q = Mat.__new__(Mat); q.m = m; q.t = m.node_tree; q.p = p; q.o = None; s_ = q.n('ShaderNodeSeparateColor', Color=im.outputs[0]); col = p.inputs['Base Color'].links[0].from_socket; q.set(p, Base_Color=q.mix(1.0, col, (.72, .76, .82), 'MULTIPLY'), Emission_Color=REDC, Emission_Strength=q.math('MULTIPLY', q.ramp(s_.outputs[0], .08, .5), 5.0))

# ---------- energy round the hands ----------
hot = [f for f in range(N) if en[f] > .25 and T['fist'] - .2 < f / FPS < T['alarm']]; ARC = glow('arc', (.10, .42, 1), 34); rests = {k: {n: None for n in I['bones'][k]['bones']} for k in (0, 1)}
armR = bpy.data.objects['handR'].modifiers[0].object; tipnames = [f'f{i}t' for i in range(5)] + ['hand', 'p4']; heads = {n: np.array(armR.data.bones[n].head_local) for n in tipnames}
def tip_at(k, n, f):
    h = heads[n].copy(); 
    if k == 0: h[0] *= -1
    M = data[f, starts[k] + I['bones'][k]['bones'].index(n)].astype(float); g = Cn.T @ h; return Vector(Cn @ (M[:, :3] @ g + M[:, 3]))
random.seed(11); count = 0
for f in hot[::2]:
    k_ = en[f]
    for a in range(1 + int(3 * k_ * random.random() + (2 if k_ > .9 else 0))):
        k = random.randint(0, 1); p, q = tip_at(k, random.choice(tipnames), f), tip_at(k if random.random() < .72 else 1 - k, random.choice(tipnames), f)
        if (p - q).length < .015 or (p - q).length > .24: continue
        pts = [p, p.lerp(q, .5) + Vector((0, .01, .035)), q]
        for level in range(4):   # every piece breaks again and again, like real sparks
            fine = [pts[0]]
            for g, h in zip(pts, pts[1:]): fine += [g.lerp(h, random.uniform(.4, .6)) + Vector([random.gauss(0, 1) for _ in range(3)]) * (h - g).length * (.10, .15, .20, .24)[level], h]
            pts = fine
        n = len(pts)
        c = bpy.data.curves.new('arc', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = .00012 + .00020 * random.random(); s_ = c.splines.new('POLY'); s_.points.add(n - 1); [setattr(z, 'co', (*v, 1)) for z, v in zip(s_.points, pts)]; c.materials.append(ARC.m); o = link(bpy.data.objects.new('arc', c)); animate(o, 'hide_render', 0, [1, 0, 1], [0, f, f + 1 + random.randint(0, 1)], 'CONSTANT'); count += 1
l = bpy.data.lights.new('energy', 'POINT'); l.color = (.25, .62, 1); l.shadow_soft_size = .05; lo = link(bpy.data.objects.new('energy', l)); flick = np.random.default_rng(2).uniform(.75, 1.25, N); animate(l, 'energy', 0, 1.05 * en ** 1.3 * flick)
mid = np.array([list((tip_at(0, 'f2t', f) + tip_at(1, 'f2t', f)) / 2 + Vector((0, .03, -.05))) for f in range(N)]); [animate(lo, 'location', i, mid[:, i]) for i in range(3)]

# ---------- glass that flies ----------
def flying(name, pieces, thick, mat, A, B, edge=None):
    """All pieces in one mesh. Each has its middle, its way, its spin; `A` drives way and spin, `B` the fall. pieces: (rings, triangles, middle, way, spin axis times turns, position offset)"""
    V_, F_, ce, ve, sp, sides = [], [], [], [], [], []
    for rings, tris, c, v, w, place_ in pieces:
        idx = {}; n = len(V_); flat_ = [p for r in rings for p in r]; near_ = lambda p: min(flat_, key=lambda q: (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2); tris = [[near_(p) for p in t] for t in tris]
        for z in (thick / 2, -thick / 2):
            for r in rings:
                for p in r: idx[(round(p[0], 5), round(p[1], 5), z > 0)] = len(V_); V_.append(place_(p[0], p[1], z))
        m = len(V_) - n; ce += [place_(*c, 0)] * m; ve += [v] * m; sp += [w] * m; g = lambda p, s: idx.get((round(p[0], 5), round(p[1], 5), s))
        for t in tris:
            a = [g(p, True) for p in t]; b = [g(p, False) for p in t]
            if None in a or None in b or len(set(a)) < 3: continue
            ar = (t[1][0] - t[0][0]) * (t[2][1] - t[0][1]) - (t[2][0] - t[0][0]) * (t[1][1] - t[0][1])
            if ar < 0: a.reverse(); b.reverse()
            F_.append(tuple(a)); F_.append(tuple(reversed(b)))
        for r in rings:
            for i in range(len(r)): p, q = r[i], r[(i + 1) % len(r)]; sides.append(len(F_)); F_.append((g(p, True), g(p, False), g(q, False), g(q, True)))
    o = mesh(name, V_, F_, mat); me = o.data
    if edge: me.materials.append(edge.m); ix = np.zeros(len(F_), np.int32); ix[sides] = 1; me.polygons.foreach_set('material_index', ix)
    for n, d in (('ce', ce), ('ve', ve), ('sp', sp)): at = me.attributes.new(n, 'FLOAT_VECTOR', 'POINT'); at.data.foreach_set('vector', np.asarray(d, np.float32).ravel())
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    g = bpy.data.node_groups.new(name, 'GeometryNodeTree'); g.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    i_, u = g.nodes.new('NodeGroupInput'), g.nodes.new('NodeGroupOutput'); at = {}; keyed = {}
    for n in 'AB': x = g.nodes.new('ShaderNodeValue'); x.name = n; keyed[n] = x.outputs[0]
    for n in ('ce', 've', 'sp'): x = g.nodes.new('GeometryNodeInputNamedAttribute'); x.data_type = 'FLOAT_VECTOR'; x.inputs[0].default_value = n; at[n] = x.outputs[0]
    P = g.nodes.new('GeometryNodeInputPosition').outputs[0]; ro = g.nodes.new('ShaderNodeVectorRotate'); ln = g.nodes.new('ShaderNodeVectorMath'); ln.operation = 'LENGTH'; g.links.new(at['sp'], ln.inputs[0]); mu = g.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; g.links.new(ln.outputs['Value'], mu.inputs[0]); g.links.new(keyed['A'], mu.inputs[1])
    for a, b in ((P, 'Vector'), (at['ce'], 'Center'), (at['sp'], 'Axis'), (mu.outputs[0], 'Angle')): g.links.new(a, ro.inputs[b])
    sc = g.nodes.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'; g.links.new(at['ve'], sc.inputs[0]); g.links.new(keyed['A'], sc.inputs['Scale']); a1 = g.nodes.new('ShaderNodeVectorMath'); a1.operation = 'ADD'; g.links.new(ro.outputs[0], a1.inputs[0]); g.links.new(sc.outputs[0], a1.inputs[1]); cb = g.nodes.new('ShaderNodeCombineXYZ'); g.links.new(keyed['B'], cb.inputs[2]); a2 = g.nodes.new('ShaderNodeVectorMath'); a2.operation = 'ADD'; g.links.new(a1.outputs[0], a2.inputs[0]); g.links.new(cb.outputs[0], a2.inputs[1])
    sp_ = g.nodes.new('GeometryNodeSetPosition'); g.links.new(i_.outputs[0], sp_.inputs[0]); g.links.new(a2.outputs[0], sp_.inputs['Position']); g.links.new(sp_.outputs[0], u.inputs[0]); mo = o.modifiers.new('fly', 'NODES'); mo.node_group = g
    for n, v in (('A', A), ('B', B)): animate(g, f'nodes["{n}"].outputs[0].default_value', 0, v)
    return o
def shard():
    m = Mat('shard', Base_Color=(.80, .95, .95), Roughness=.0, Transmission_Weight=1.0, IOR=1.45); g = m.n('ShaderNodeNewGeometry'); at = m.n('ShaderNodeAttribute', {'attribute_name': 'ce'}); return m
SH = Mat('shard', Base_Color=(.82, .96, .95), Roughness=.0, Transmission_Weight=1.0, IOR=1.46)
EDGE = Mat('edge', Base_Color=(.55, .82, .82), Roughness=.08, Transmission_Weight=.85, IOR=1.46, Coat_Weight=1.0, Emission_Color=(.45, .75, .85), Emission_Strength=.035)
sim = np.array(I['sim']) - I['glass']['sim']; tau = np.maximum(0, sim); fall = -.5 * 20 * .55 * tau ** 2; hit = (0, 1.45); vx = 9.8; pcs = []; pl = lambda a, b, z: (GX + a, G - z, b)
for q in L['pane']:
    c = q['c']; dx, dz = c[0] - hit[0], c[1] - hit[1]; d = math.hypot(dx, dz) + 1e-4; near = math.exp(-(d / 1.25) ** 2); r1, r2, r3 = rng.random(3)
    out_ = 2.3 * math.exp(-d / 1.1) + .5; v = (dx / d * out_ * (.6 + .9 * r1) + rng.normal() * .35, vx * (.62 + .62 * near * (.55 + .75 * r2) + .34 * r3), dz / d * out_ * (.6 + .9 * r1) + rng.normal() * .3)
    ax = Vector((-dz / d, rng.normal() * .5, dx / d)).normalized() * (4 + 17 * r3 * (.4 + near)) * (1 if rng.random() < .75 else -1); pcs.append((q['r'], q['t'], c, v, tuple(ax), pl))
# None of them may hang right before the eye: out of focus it is only a pale disc.
cam_ = np.array(I['cam']); eye_ = np.stack([cam_[:, 0], -cam_[:, 2], cam_[:, 1]], 1); late_ = np.arange(N) > int(I['glass']['film'] * FPS) + 5
def clear_of_eye(q, room):
    c, v, pl_ = q[2], np.array(q[3]), q[5]; at = np.array(pl_(c[0], c[1], 0)) + v * tau[:, None]; at[:, 2] += fall; return np.linalg.norm(at - eye_, axis=1)[late_].min() > room
kept = [q for q in pcs if clear_of_eye(q, .55)]; print('#shards', len(pcs), 'kept', len(kept)); pcs = kept
fly = flying('shards', pcs, .008, SH, tau, fall, EDGE); vis = [1, 0]; animate(fly, 'hide_render', 0, vis, [0, broken], 'CONSTANT')
small = []
for i in range(2600):
    a, d = rng.uniform(0, 6.283), .06 + 1.5 * rng.random() ** 1.6; c = (hit[0] + d * math.cos(a), hit[1] + d * math.sin(a)); s_ = .004 + .016 * rng.random() ** 2.5; k = rng.integers(3, 6); w0 = rng.random() * 6; ring_ = [[c[0] + s_ * (.5 + rng.random() * .7) * math.cos(w0 + 6.283 * j / k), c[1] + s_ * (.5 + rng.random() * .7) * math.sin(w0 + 6.283 * j / k)] for j in range(k)]
    near = math.exp(-(d / .8) ** 2); v = (math.cos(a) * 2.6 * rng.random() + rng.normal() * .8, vx * (.80 + .75 * rng.random() * (.35 + near)), math.sin(a) * 2.6 * rng.random() + rng.normal() * .8 + .5); ax = Vector(rng.normal(size=3)).normalized() * rng.uniform(8, 40); small.append(([ring_], [[ring_[0], ring_[j], ring_[j + 1]] for j in range(1, k - 1)], c, v, tuple(ax), pl))
small = [q for q in small if clear_of_eye(q, .30)]; dust = flying('dust', small, .004, SH, tau, fall, EDGE); animate(dust, 'hide_render', 0, vis, [0, broken], 'CONSTANT')

# ---------- the name, made of splinters ----------
gf = I['glass']['film']; tg = ts - gf; ease = lambda k: np.clip(k, 0, 1) ** 3 * (np.clip(k, 0, 1) * (6 * np.clip(k, 0, 1) - 15) + 10)
fast = np.interp(ts, ts, np.gradient(np.array(I['sim']), 1 / FPS)); again = next(f for f in range(int(gf * FPS) + 20, N) if fast[f] > .16) / FPS; print('#name', round(gf, 2), round(again, 2))
W = I['wild']; again = W['again']; A = 1 - ease((ts - W['logo']) / (W['set'] - W['logo'])); A = np.where(ts > again - .2, -3.4 * np.clip(ts - again + .2, 0, 9) ** 1.7, A)
NAME = Mat('name', Base_Color=(.20, .27, .34), Metallic=.92, Roughness=.24, Coat_Weight=1.0, Coat_Roughness=.03); fr_ = NAME.n('ShaderNodeLayerWeight', Blend=.32); inner_ = NAME.n('ShaderNodeValue'); inner_.name = 'light'; animate(NAME.t, 'nodes["light"].outputs[0].default_value', 0, .04 + .20 * ease((ts - W['logo'] - .5) / 1.2) + 3.4 * np.exp(-((ts - W['set']) / .13) ** 2) * (ts >= W['set'] - .12)); NAME.set(NAME.p, Emission_Color=NAME.mix(fr_.outputs[1], (.45, .78, 1), (.08, .42, 1)), Emission_Strength=NAME.math('MULTIPLY', NAME.math('MULTIPLY', inner_.outputs[0], NAME.math('ADD', .18, NAME.math('MULTIPLY', NAME.math('POWER', NAME.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '3D'}, Vector=NAME.n('ShaderNodeAttribute', {'attribute_name': 'ce'}).outputs['Vector']).outputs[0], 1.6), 1.0))), NAME.math('ADD', 1.15, NAME.math('MULTIPLY', fr_.outputs[1], 2.2))))
pcs = []; k_ = .50
for q in L['letters']:
    c = q['c']; a = rng.uniform(0, 6.283); v = (c[0] * k_ * .9 + rng.normal() * .55, rng.uniform(-1.4, 1.1), rng.normal() * .75 + (.25 if c[1] > 0 else -.25)); ax = Vector(rng.normal(size=3)).normalized() * rng.uniform(1.5, 5.5); sc_ = lambda p: [p[0] * k_, p[1] * k_]
    pcs.append(([[sc_(p) for p in r] for r in q['r']], [[sc_(p) for p in t] for t in q['t']], sc_(c), v, tuple(ax), lambda a, b, z: (a, -z, b)))
NEDGE = glow('nedge', (.10, .50, 1), 1.1)
name = flying('name', pcs, .04, NAME, A, np.zeros(N), NEDGE); bv = name.modifiers.new('bev', 'BEVEL'); bv.width = .0022; bv.segments = 1; bv.limit_method = 'ANGLE'; bv.angle_limit = .9
animate(name, 'hide_render', 0, [1, 0, 1], [0, fr(W['back'] + 1.6), fr(again + .55)], 'CONSTANT')
cam = np.array(I['cam']); eye = np.stack([cam[:, 0], -cam[:, 2], cam[:, 1]], 1); pa = np.array(I['paths']); smooth = np.stack([pa[:, 0], -pa[:, 2], pa[:, 1]], 1); 
for _ in range(60): smooth[1:-1] = (smooth[:-2] + smooth[2:]) / 2
away = -I['name'][2] - 4.6 * ease((ts - again + .28) / .62); [animate(name, 'location', i, smooth[:, i] + (away if i == 1 else I['name'][1] if i == 2 else 0)) for i in range(3)]
nl = area('nlight', (0, 0, 0), (0, 1, 0), (3.2, .5), 10, (.55, .8, 1), name); nl.location = (0, -1.1, 1.1); nl.rotation_euler = (math.radians(50), 0, 0); nl.visible_glossy = False; animate(nl.data, 'energy', 0, 7 * ease((ts - W['logo'] - .2) / 1.4) * (ts < again))

# ---------- the eyes ----------
cd = bpy.data.cameras.new('eyes'); co = link(bpy.data.objects.new('eyes', cd)); S.camera = co; cd.sensor_width = 36; cd.sensor_fit = 'HORIZONTAL'; cd.clip_start = .03; cd.clip_end = 4000; co.rotation_mode = 'QUATERNION'; tilt = Quaternion((1, 0, 0), math.pi / 2); prev = None; qs = np.empty((N, 4))
for f in range(N):
    q = tilt @ Quaternion((cam[f, 6], cam[f, 3], cam[f, 4], cam[f, 5]))
    if prev and prev.dot(q) < 0: q.negate()
    qs[f] = q; prev = q
[animate(co, 'location', i, eye[:, i]) for i in range(3)]; [animate(co, 'rotation_quaternion', i, qs[:, i]) for i in range(4)]; animate(cd, 'lens', 0, 18 / np.tan(np.radians(cam[:, 7]) / 2))
cd.dof.use_dof = True; fkeys = [(0, 1.6), (T['right'] - .5, 1.6), (T['right'], .75), (T['right'] + 1.1, .75), (T['right'] + 1.7, 2.0), (T['left'] - .3, 2.0), (T['left'], .75), (T['left'] + 1.1, .75), (T['left'] + 1.7, 4), (T['sit'] + 1.6, 12), (T['hands'], 12), (T['hands'] + .7, .5), (T['alarm'], .5), (T['guard'], 4.0), (T['whip'] + .2, 4.0), (T['whip'] + .5, 14), (gf - .1, 9), (gf + .4, 1.5), (W['back'], 1.5), (W['behind'], 4.2), (W['ahead'], 4.2), (W['ahead'] + .8, 3.75), (again - .2, 3.3), (again + .4, 14)]
cd.dof.aperture_fstop = 2.0
# While the hands are looked at, the focus stays on them, and enough of them is sharp.
near = np.array([v if v else [2, 2] for v in I['sharp']] + [[2, 2]] * N)[:N]; f0, f1 = fr(T['hands'] + .1), fr(T['alarm'])
base = np.interp(np.arange(N), [fr(a) for a, _ in fkeys], [b for _, b in fkeys]); fst = np.full(N, 2.0)
def held(a, b, d, stop, ease=.45):
    k = np.clip(np.minimum((np.arange(N) - fr(a - ease)) / (ease * FPS), (fr(b + ease) - np.arange(N)) / (ease * FPS)), 0, 1); k = k * k * (3 - 2 * k)
    base[:] = np.exp(np.log(base) * (1 - k) + np.log(np.maximum(d, .2)) * k); fst[:] = np.exp(np.log(fst) * (1 - k) + np.log(stop) * k)
held(T['right'] + .1, T['right'] + 1.3, near[:, 1], 4.0); held(T['left'] + .1, T['left'] + 1.3, near[:, 0], 4.0); held(T['hands'] + .3, T['alarm'] - .1, near.mean(1), 5.6)
# In the slow motion too, as long as they float before the eyes; the city behind them stays readable.
held(gf + .3, W['back'] - .05, np.clip(near.mean(1), .3, 1.2), 7.1, .3)
animate(cd, 'dof.focus_distance', 0, base); animate(cd, 'dof.aperture_fstop', 0, fst)

# ---------- one piece per surface: thousands of small still parts would slow every picture ----------
bpy.context.view_layer.update(); used = {o.data.name for o in bpy.data.objects if o.type == 'MESH' and o not in props.values()}
for o in list(props.values()): bpy.data.objects.remove(o)
def still(o):
    p = o
    while p:
        if p.animation_data: return False
        p = p.parent
    return not o.modifiers or all(m.type == 'BEVEL' for m in o.modifiers)
groups = {}
for o in bpy.data.objects:
    if o.type != 'MESH' or not still(o) or not o.data.materials or not o.data.materials[0] or o.data.materials[0].name.startswith(('liquid', 'screen', 'bigscreen', 'edge', 'shard')): continue
    y = sum((o.matrix_world @ Vector(c)).y for c in o.bound_box) / 8; zone = 'out' if y > G + .4 or o.name.startswith(('tower', 'ground')) else 'lab'; groups.setdefault((zone, tuple(m.name if m else '' for m in o.data.materials), tuple(u.name for u in o.data.uv_layers)), []).append(o)
dgr = bpy.context.evaluated_depsgraph_get()
for (zone, ms_, _), objs in groups.items():
    fresh = []
    for o in objs: me = bpy.data.meshes.new_from_object(o.evaluated_get(dgr), preserve_all_data_layers=True, depsgraph=dgr); fresh.append((o, me, o.matrix_world.copy()))
    for o, me, m in fresh: o.modifiers.clear(); o.parent = None; o.data = me; o.matrix_world = m
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=objs[0], selected_objects=objs, selected_editable_objects=objs, object=objs[0]): bpy.ops.object.join()
    objs[0].name = zone + '_' + ms_[0]; objs[0].data.name = objs[0].name
bpy.ops.outliner.orphans_purge(do_recursive=True)

for o in bpy.data.objects:
    if o.type == 'LIGHT': o.visible_camera = False
    if o.type == 'LIGHT' and o.name.startswith('tank'): o.visible_glossy = o.visible_transmission = False
# The light of the hall follows from behind, so that the hands do not sink into the dark.
back = area('back', (0, 0, 0), (0, 1, 0), (1.6, .9), 5, (.55, .85, 1)); back.visible_camera = back.visible_glossy = False; back.rotation_euler = (math.radians(66), 0, 0); [animate(back, 'location', i, eye[:, i] + (0, -1.5, .9)[i]) for i in range(3)]; animate(back.data, 'energy', 0, np.interp(ts, [T['whip'], T['whip'] + .6, gf - .3, gf, again, again + .6], [0, 9, 9, 22, 22, 9]))

# Looking back, the own shoulders are out of the way, and a light behind the guard draws his outline.
for o in bpy.data.objects:
    if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object and m.object != arm for m in o.modifiers): animate(o, 'hide_render', 0, [0, 1, 0], [0, round(fr(W['behind'] - .45)), round(fr(W['ahead'] + .42))], 'CONSTANT')
gy = pa_y = -pa[:, 2] - 3.7; rim = area('rim', (0, 0, 0), (0, 1, 0), (1.4, .5), 1, (.72, .86, 1)); rim.visible_glossy = False; rim.rotation_euler = (math.radians(58), 0, 0); [animate(rim, 'location', i, v) for i, v in enumerate((np.full(N, GX + .7), gy - 1.5, np.full(N, 2.9)))]; animate(rim.data, 'energy', 0, 85 * ((ts > W['back']) & (ts < W['ahead'] + .6)))

gr = area('gred', (0, 0, 0), (0, 1, 0), (.5, .9), 1, (1, .05, .02)); gr.visible_glossy = True; gr.rotation_euler = Vector((1.5, -1.7, -.45)).to_track_quat('-Z', 'Y').to_euler(); [animate(gr, 'location', i, v) for i, v in enumerate((np.full(N, GX - 1.0), gy + 1.7, np.full(N, 1.9)))]; animate(gr.data, 'energy', 0, (10 + 55 * np.maximum(0, np.sin((ts - W['behind']) * 2 * math.pi * .85)) ** 1.5) * ((ts > W['back']) & (ts < W['ahead'] + .6)))

# ---------- how it is taken ----------
S.render.engine = 'CYCLES'; cy = S.cycles; cy.device = 'GPU'; cy.samples = 40; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .02; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; cy.denoising_prefilter = 'ACCURATE'; cy.denoising_quality = 'HIGH'; cy.denoising_use_gpu = True; cy.sample_clamp_direct = 12; cy.max_bounces = 8; cy.diffuse_bounces = 2; cy.glossy_bounces = 3; cy.transmission_bounces = 7; cy.transparent_max_bounces = 8; cy.sample_clamp_indirect = 1.5; cy.volume_bounces = 0; cy.caustics_reflective = cy.caustics_refractive = False; cy.blur_glossy = 1
S.render.use_motion_blur = True; S.render.motion_blur_shutter = .5; S.render.use_persistent_data = True; S.render.resolution_x, S.render.resolution_y = 1920, 1080; S.render.resolution_percentage = 100
# Mist: the further away inside the room, the more of the lamps' blue lies over it.
w.mist_settings.start = 2.5; w.mist_settings.depth = 24; w.mist_settings.falloff = 'QUADRATIC'; bpy.context.view_layer.use_pass_mist = True
cg = bpy.data.node_groups.new('look', 'CompositorNodeTree'); S.compositing_node_group = cg; cg.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor'); rl = cg.nodes.new('CompositorNodeRLayers'); go = cg.nodes.new('NodeGroupOutput')
mm_ = cg.nodes.new('ShaderNodeMath'); mm_.operation = 'MULTIPLY'; cg.links.new(rl.outputs['Mist'], mm_.inputs[0]); mm_.inputs[1].default_value = 1; animate(cg, f'nodes["{mm_.name}"].inputs[1].default_value', 0, [.62, .62, 0, 0], [0, fr(gf - .6), fr(gf + .1), N])
mz = cg.nodes.new('ShaderNodeMix'); mz.data_type = 'RGBA'; mz.blend_type = 'ADD'; mz.clamp_factor = True; cg.links.new(mm_.outputs[0], mz.inputs[0]); cg.links.new(rl.outputs['Image'], mz.inputs[6]); mz.inputs[7].default_value = (.010, .030, .042, 1); cg.links.new(mz.outputs[2], go.inputs[0]); S.render.use_compositing = True
S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; animate(S, 'view_settings.exposure', 0, [0, 0, .45, .45, 1.0, 1.0], [0, fr(gf - .8), fr(gf), fr(again), fr(again + .5), N]); S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_depth = '16'; S.render.image_settings.compression = 15
bpy.ops.file.make_paths_absolute(); bpy.ops.wm.save_as_mainfile(filepath=R + 'art/build/film.blend', compress=False)
print('#done', len(bpy.data.objects), 'arcs', count, 'faces', sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'))
