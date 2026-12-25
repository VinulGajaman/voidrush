"""The opening: the credit, then the name of the game coming together. blender -b --python blender/open.py -- <folder> <size %> <samples> <frames a-b[:step] or a,b,c>"""
import sys, os, time
src = open('D:/Vinul/Game/blender/film.py', encoding='utf8').read()
exec(src[:src.index('# ---------- surfaces ----------')])
exec(src[src.index('def flying('):src.index('def shard():')])
N = 276; FPS = 24; S.frame_end = N - 1; ts = np.arange(N) / FPS; ease = lambda k: np.clip(k, 0, 1) ** 3 * (np.clip(k, 0, 1) * (6 * np.clip(k, 0, 1) - 15) + 10); out3 = lambda k: 1 - (1 - np.clip(k, 0, 1)) ** 4
CUT, SET = 5.3, 8.3   # the credit bursts; the name is whole
def light(name, at, to, size, power, color, times=None):
    o = area(name, at, to, size, power, color); o.visible_camera = False; o.visible_volume_scatter = False
    if times is not None: animate(o.data, 'energy', 0, power * times)
    return o
# A black floor like still water, and dust in the air.
FL = Mat('floor', Base_Color=(.004, .005, .006), Specular_IOR_Level=.8); v = FL.at('Object'); FL.set(FL.p, Roughness=FL.math('ADD', .05, FL.math('MULTIPLY', FL.ramp(FL.noise(1.3, 6, v), .4, .75), .24)), Normal=FL.bump(FL.noise(5, 3, v), .05, .02)); mesh('floor', [(-60, -20, 0), (60, -20, 0), (60, 90, 0), (-60, 90, 0)], [(0, 1, 2, 3)], FL)
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs[0].default_value = (.0015, .002, .003, 1)
AIR = bpy.data.materials.new('air'); AIR.use_nodes = True; t_ = AIR.node_tree; t_.nodes.clear(); vo = t_.nodes.new('ShaderNodeVolumeScatter'); vo.inputs['Density'].default_value = .011; vo.inputs['Anisotropy'].default_value = .5; ou = t_.nodes.new('ShaderNodeOutputMaterial'); t_.links.new(vo.outputs[0], ou.inputs['Volume']); a_ = block('air', (-14, -9, .01), (14, 16, 9), FL); a_.data.materials.clear(); a_.data.materials.append(AIR)
MOTE = Mat('mote', Base_Color=(.85, .9, 1), Roughness=1.0); mv, mf = [], []
for i in range(140):
    c = Vector((rng.uniform(-5, 5), rng.uniform(1.5, 9), rng.uniform(.05, 3.4))); r_ = rng.uniform(.0012, .003); n = len(mv); mv += [tuple(c + Vector(rng.normal(size=3)).normalized() * r_) for _ in range(4)]; mf += [(n, n + 1, n + 2), (n, n + 2, n + 3), (n, n + 3, n + 1), (n + 1, n + 3, n + 2)]
mo = mesh('motes', mv, mf, MOTE); animate(mo, 'location', 0, .10 * ts + 1.3 * np.where(ts > CUT, 1 - np.exp(-(ts - CUT) * 3), 0) * .5); animate(mo, 'location', 2, .06 * np.sin(ts * .7))

# ---------- the credit ----------
METAL = Mat('metal', Base_Color=(.50, .54, .58), Metallic=1.0, Roughness=.2, Coat_Weight=.6, Coat_Roughness=.06); q = METAL.at('Object'); st = METAL.n('ShaderNodeMapping', Vector=q, Scale=(3, 3, 160)).outputs[0]; METAL.set(METAL.p, Roughness=METAL.math('ADD', .13, METAL.math('MULTIPLY', METAL.noise(3, 4, st), .24)), Normal=METAL.bump(METAL.noise(4, 3, st), .05, .002))
font = bpy.data.fonts.load('C:/Windows/Fonts/bahnschrift.ttf')
def words(text, size, at, gap, start, step, deep):
    x = 0; made = []
    for ch in text:
        if ch == ' ': x += size * .42; continue
        c = bpy.data.curves.new('c', 'FONT'); c.font = font; c.body = ch; c.size = size; c.extrude = deep; c.resolution_u = 32; c.materials.append(METAL.m); o = link(bpy.data.objects.new('credit', c)); wm = o.modifiers.new('weld', 'WELD'); wm.merge_threshold = size * .004; fl = o.modifiers.new('flat', 'DECIMATE'); fl.decimate_type = 'DISSOLVE'; fl.angle_limit = math.radians(.4); bv = o.modifiers.new('edge', 'BEVEL'); bv.width = size * .013; bv.segments = 3; bv.limit_method = 'ANGLE'; bv.angle_limit = math.radians(40); bv.use_clamp_overlap = True; bv.harden_normals = False; bpy.context.view_layer.update(); wd = o.dimensions.x; xs = [v[0] for v in o.bound_box]; c.offset_x = -(min(xs) + max(xs)) / 2; made.append((o, x + wd / 2)); x += wd + gap
    for i, (o, cx) in enumerate(made):
        o.location = (at[0] + cx - (x - gap) / 2, at[1], at[2]); o.rotation_euler = (math.pi / 2, 0, 0); k = out3((ts - start - i * step) / 1.5); j = i - (len(made) - 1) / 2
        gone = np.clip(ts - CUT, 0, 9); animate(o, 'rotation_euler', 2, np.radians(-62) * (1 - k) + gone * (1.2 + .8 * math.sin(i * 7.1)) * 2); animate(o, 'rotation_euler', 0, math.pi / 2 + gone * 2.4 * math.cos(i * 3.3)); animate(o, 'location', 1, at[1] + .5 * (1 - k) - gone * (7.5 + 1.4 * math.sin(i * 5.0))); animate(o, 'location', 0, o.location.x * 1.0 + .012 * j * ease((ts - 1.2) / 4) + gone * j * .30); animate(o, 'location', 2, at[2] + gone * 1.2 * math.sin(i * 2.7)); animate(o, 'hide_render', 0, [1, 0, 1], [0, fr(start + i * step), fr(CUT + 1.0)], 'CONSTANT')
# Only a small, quiet line in the dark.
words('Developed by', .046, (0, 0, 1.262), .010, .45, .035, .0022); words('VINUL GAJAMAN', .088, (0, 0, 1.128), .030, .85, .055, .0070)
line = block('line', (-1, -.0012, -.0010), (1, .0012, .0010), glow('line', (.25, .65, 1), 7)); line.location = (0, .02, 1.075)
# It ends as it began, with this line: it runs out to both sides, the dark opens along it, and through that cut the splinters of the name come.
rip = np.clip((ts - CUT + .62) / .62, 0, 1); animate(line, 'scale', 0, np.maximum(1e-3, (.40 * ease((ts - 1.7) / 1.5) + 9 * rip ** 3.2) * (ts < CUT))); animate(line, 'scale', 2, 1 + 34 * rip ** 7); animate(line, 'scale', 1, 1 + 10 * rip ** 7); animate(line, 'hide_render', 0, [0, 1], [0, fr(CUT)], 'CONSTANT')
on = 1 - ease((ts - CUT + .1) / .5); light('soft', (-2.4, -2.2, 3.6), (0, 0, 1.2), (.5, 2.2), 60, (.75, .87, 1), ease((ts - .2) / 1.2) * on); light('rimA', (3.4, 2.6, 2.6), (0, 0, 1.1), (.4, 2.4), 240, (.55, .78, 1), ease((ts - .6) / 1.5) * on)
sweep = light('sweep', (0, -1.3, 2.7), (0, 0, 1.1), (.22, 1.5), 75, (1, .96, .90), ((ts > 1.2) & (ts < CUT)) * 1.0); animate(sweep, 'location', 0, -4.6 + 9.2 * ease((ts - 1.5) / 3.3))
# Broad, faint cards that only metal can see: they give the flat faces their sheen.
def card(at, size, power, color, times): o = light('card', at, (0, 0, 1.15), size, power, color, times); o.visible_diffuse = False; return o
c1 = card((0, -9, 3.6), (9, 1.1), 520, (.78, .88, 1), ease((ts - .5) / 1.5) * on); animate(c1, 'location', 0, -7 + 12 * ease((ts - .5) / 4.6))
def beam(at, to, power, color, angle, times):
    l = bpy.data.lights.new('beam', 'SPOT'); l.color = color; l.spot_size = math.radians(angle); l.spot_blend = .6; l.shadow_soft_size = .05; o = link(bpy.data.objects.new('beam', l)); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); animate(l, 'energy', 0, power * times); o.visible_camera = False
beam((0, 5.5, 5.2), (0, -1, .9), 1500, (.62, .82, 1), 44, ease((ts - .1) / 2) * on)

# ---------- the name ----------
L_ = L['letters']; k_ = .56; pcs = []; Z0 = 1.12
for q in L_:
    c = q['c']; v = (c[0] * k_ * 1.0 + rng.normal() * 1.5, rng.uniform(-3.4, 6.5), rng.normal() * 1.3 + .3); ax = Vector(rng.normal(size=3)).normalized() * rng.uniform(2.5, 8); sc_ = lambda p: [p[0] * k_, p[1] * k_]
    pcs.append(([[sc_(p) for p in r] for r in q['r']], [[sc_(p) for p in t] for t in q['t']], sc_(c), v, tuple(ax), lambda a, b, z: (a, -z, b)))
rush = ease((ts - CUT - .15) / (SET - CUT - .15)); A = 1.25 * (1 - rush) ** 1.35
NAME = Mat('name', Base_Color=(.22, .28, .34), Metallic=.95, Roughness=.13, Coat_Weight=1.0, Coat_Roughness=.03); ce = NAME.n('ShaderNodeAttribute', {'attribute_name': 'ce'}).outputs['Vector']; val = NAME.n('ShaderNodeValue'); val.name = 'light'
g0 = 10 * np.exp(-((ts - SET) / .07) ** 2) * (ts > SET - .1); animate(NAME.t, 'nodes["light"].outputs[0].default_value', 0, .07 + .20 * ease((ts - SET) / .3) * np.exp(-np.maximum(0, ts - SET) * .5) + .18 * ease((ts - SET - .5) / 1.2) + g0 * .22)
rnd = NAME.math('ADD', .12, NAME.math('POWER', NAME.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '3D'}, Vector=ce).outputs[0], 1.7))
# A line of light runs over the finished name.
px_ = NAME.n('ShaderNodeSeparateXYZ', Vector=NAME.at('Object')); run = NAME.n('ShaderNodeValue'); run.name = 'run'; animate(NAME.t, 'nodes["run"].outputs[0].default_value', 0, -3.4 + 7.4 * np.clip((ts - SET - .55) / 1.25, 0, 1)); dd = NAME.math('ABSOLUTE', NAME.math('SUBTRACT', NAME.math('ADD', px_.outputs[0], NAME.math('MULTIPLY', px_.outputs[2], .35)), run.outputs[0]))
NAME.set(NAME.p, Emission_Color=(.50, .78, 1), Emission_Strength=NAME.math('ADD', NAME.math('MULTIPLY', val.outputs[0], rnd), NAME.math('MULTIPLY', NAME.ramp(dd, .20, .0), 2.6)), Normal=NAME.bump(NAME.noise(3.0, 2, NAME.at('Object')), .05, .05))
# Every splinter was cut at an angle of its own, so that each catches the light at another moment.
tilt = NAME.n('ShaderNodeVectorMath', {'operation': 'SUBTRACT'}); NAME.t.links.new(NAME.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '3D'}, Vector=ce).outputs[1], tilt.inputs[0]); tilt.inputs[1].default_value = (.5, .5, .5); ts_ = NAME.n('ShaderNodeVectorMath', {'operation': 'SCALE'}); NAME.t.links.new(tilt.outputs[0], ts_.inputs[0]); ts_.inputs['Scale'].default_value = .34
ta = NAME.n('ShaderNodeVectorMath', {'operation': 'ADD'}); NAME.t.links.new(NAME.p.inputs['Normal'].links[0].from_socket, ta.inputs[0]); NAME.t.links.new(ts_.outputs[0], ta.inputs[1]); tn = NAME.n('ShaderNodeVectorMath', {'operation': 'NORMALIZE'}); NAME.t.links.new(ta.outputs[0], tn.inputs[0]); NAME.set(NAME.p, Normal=tn.outputs[0])
NEDGE = glow('nedge', (.08, .45, 1), 1.0); animate(NEDGE.t, f'nodes["{NEDGE.p.name}"].inputs["Emission Strength"].default_value', 0, .10 + 2.2 * ease((ts - SET + .3) / .3) * (.72 + .28 * np.exp(-np.maximum(0, ts - SET))))
name = flying('name', pcs, .10, NAME, A, np.zeros(N), NEDGE); bv = name.modifiers.new('bev', 'BEVEL'); bv.width = .0035; bv.segments = 2; bv.limit_method = 'ANGLE'; bv.angle_limit = .9; name.location = (0, 0, Z0); animate(name, 'hide_render', 0, [1, 0], [0, fr(CUT + .06)], 'CONSTANT')
# The cut through the O burns.
la = ease((ts - CUT) / .8); c2 = card((0, -10, 4.2), (12, 1.6), 620, (.70, .85, 1), la); animate(c2, 'location', 0, -5 + 9 * np.clip((ts - CUT) / 6, 0, 1)); only = []; only.append(light('nkey', (-3.2, -2.6, 3.4), (0, 0, Z0), (.7, 3.0), 210, (.78, .90, 1), la)); only.append(light('nrim', (3.6, 2.4, 2.6), (0, 0, Z0), (.4, 3.0), 460, (.35, .66, 1), la)); only.append(light('nfill', (2.6, -4.2, 1.2), (.4, 0, Z0), (3, 1.2), 90, (1, .72, .50), la * (.35 + .65 * ease((ts - SET) / 1.2)))); only.append( light('nred', (-4.2, 2.6, 1.3), (0, 0, Z0), (.4, 2.4), 260, (1, .42, .14), la * ease((ts - SET + .2) / .9)))
# These lamps belong to the name alone; on the wet floor they would lie as white blocks.
mine = bpy.data.collections.new('mine'); mine.objects.link(name)
for o in only: o.light_linking.receiver_collection = mine
# When the name is whole, the first light of an evening rises behind it and lies on the wet floor.
DAWN = bpy.data.materials.new('dawn'); DAWN.use_nodes = True; dt_ = DAWN.node_tree; dt_.nodes.clear(); D = Mat.__new__(Mat); D.m, D.t = DAWN, dt_; xyz = D.n('ShaderNodeSeparateXYZ', Vector=D.at('Object')); z_, x_ = xyz.outputs[2], xyz.outputs[0]
fz = D.math('POWER', 2.718, D.math('MULTIPLY', z_, -.42)); fx = D.math('POWER', 2.718, D.math('MULTIPLY', D.math('POWER', D.math('MULTIPLY', D.math('ABSOLUTE', x_), .055), 2), -1)); cl = D.math('ADD', .62, D.math('MULTIPLY', D.n('ShaderNodeTexNoise', Vector=D.n('ShaderNodeMapping', Vector=D.at('Object'), Scale=(.05, 1, .55)).outputs[0], Scale=1.0, Detail=6.0).outputs[0], .76))
va = D.n('ShaderNodeValue'); va.name = 'rise'; animate(dt_, 'nodes["rise"].outputs[0].default_value', 0, .10 * la + 1.0 * ease((ts - SET + .1) / 1.8)); em = D.n('ShaderNodeEmission', Color=D.mix(D.ramp(z_, .2, 5.5), (1, .34, .08), (.12, .20, .52)), Strength=D.math('MULTIPLY', D.math('MULTIPLY', D.math('MULTIPLY', fz, fx), cl), D.math('MULTIPLY', va.outputs[0], 1.5))); om = D.n('ShaderNodeOutputMaterial'); dt_.links.new(em.outputs[0], om.inputs[0])
sky_ = mesh('dawn', [(-70, 60, 0), (70, 60, 0), (70, 60, 40), (-70, 60, 40)], [(0, 1, 2, 3)], None); sky_.data.materials.clear(); sky_.data.materials.append(DAWN)
beam((0, 9.5, 8.2), (0, -1.5, .9), 5200, (.45, .74, 1), 46, .35 * la + .8 * np.exp(-np.maximum(0, ts - SET) * 1.1) * (ts > SET - .04)); beam((-4.5, 4, 6.5), (.6, 0, .4), 1800, (.7, .88, 1), 22, la); beam((4.5, 4, 6.5), (-.6, 0, .4), 1800, (.7, .88, 1), 22, la)

# ---------- the camera ----------
cd = bpy.data.cameras.new('eyes'); co = link(bpy.data.objects.new('eyes', cd)); S.camera = co; cd.sensor_width = 36; cd.clip_start = .02; co.rotation_mode = 'QUATERNION'; aim = np.empty((N, 4)); pos = np.empty((N, 3)); prev = None; lens = np.empty(N); foc = np.empty(N)
for f in range(N):
    t = f / FPS
    if t < CUT: k = t / CUT; p = Vector((-.55 + 1.0 * k, -4.6 + .75 * k, 1.02 + .20 * k)); to = Vector((-.08 + .12 * k, 0, 1.18)); roll = math.radians(-2.2 + 3.2 * k); lens[f] = 40
    else:
        k = float(ease((t - CUT) / (SET - CUT))); s = (t - CUT); h = max(0, t - SET); a = math.radians(-118 * (1 - k) + 5 * (1 - math.exp(-h * .5))); r = 2.6 + 2.55 * k + .22 * h; p = Vector((r * math.sin(a), -r * math.cos(a), .32 + .72 * k + .5 * math.sin(math.pi * k))); to = Vector((0, 0, Z0 + .02 - .25 * (1 - k))); roll = math.radians(-38 * (1 - k) ** 1.3); lens[f] = 24 + 13 * k
        sh = 0 if t < SET else .012 * math.exp(-h / .16); p += Vector((sh * math.sin(t * 91), 0, sh * math.sin(t * 73)))
    d = to - p; z = (d.to_track_quat('-Z', 'Y') @ Quaternion((0, 0, 1), roll))
    if prev and prev.dot(z) < 0: z.negate()
    aim[f] = z; prev = z; pos[f] = p; foc[f] = d.length
[animate(co, 'location', i, pos[:, i]) for i in range(3)]; [animate(co, 'rotation_quaternion', i, aim[:, i]) for i in range(4)]; animate(cd, 'lens', 0, lens); cd.dof.use_dof = True; animate(cd, 'dof.focus_distance', 0, foc); cd.dof.aperture_fstop = 1.6
S.render.engine = 'CYCLES'; cy = S.cycles; cy.device = 'GPU'; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .02; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; cy.denoising_prefilter = 'ACCURATE'; cy.denoising_quality = 'HIGH'; cy.denoising_use_gpu = True; cy.max_bounces = 5; cy.diffuse_bounces = 1; cy.glossy_bounces = 4; cy.volume_bounces = 0; cy.sample_clamp_indirect = 2; cy.sample_clamp_direct = 12
S.render.use_motion_blur = True; S.render.motion_blur_shutter = .5; S.render.use_persistent_data = True; S.render.resolution_x, S.render.resolution_y = 1920, 1080; S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_depth = '16'; S.render.image_settings.compression = 15
folder, size, samples, what = sys.argv[sys.argv.index('--') + 1:][:4]; S.render.resolution_percentage = int(size); cy.samples = int(samples); os.makedirs(folder, exist_ok=True); p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
if '-' in what: a, b = what.split('-'); b, st = (b.split(':') + ['1'])[:2]; frames = range(int(a), int(b) + 1, int(st))
else: frames = [int(v) for v in what.split(',')]
for f in frames:
    path = f'{folder}/{f:04d}.png'
    if os.path.exists(path) and os.path.getsize(path) > 1000: continue
    u = time.time(); S.frame_set(f); S.render.filepath = path; bpy.ops.render.render(write_still=True); print('#', f, round(time.time() - u, 1), flush=True)
