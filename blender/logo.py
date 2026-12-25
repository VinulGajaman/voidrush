"""The opening: a race through the rain at night, up out of the void, and the towers are the name.
blender -b --python blender/logo.py -- <folder> <size %> <samples> <frames a-b[:step] or a,b,c>
Axes: x right along the name, y up the page, z height, in metres."""
import sys, os, time, re
src = open('D:/Vinul/Game/blender/film.py', encoding='utf8').read()
exec(src[:src.index('# ---------- surfaces ----------')])
FPS = 24; N = 187; S.render.fps = FPS; S.frame_end = N - 1; ts = np.arange(N) / FPS; rng = np.random.default_rng(11)
ease = lambda k: np.clip(k, 0, 1) ** 3 * (np.clip(k, 0, 1) * (6 * np.clip(k, 0, 1) - 15) + 10)
UP, RIM, HIT = 2.35, 3.45, 5.0      # the way turns up; over the roofs; the name lights up
K = 1.5; HIGH = 128
P = lambda x, y: (x * K, (100 - y) * K)       # from the drawing of the name to metres

# ---------- surfaces: everything fades into the wet air with its distance ----------
def air(m, near=260., far=1900., most=.93, tone=(.010, .016, .026), warm=(.055, .026, .010)):
    """Haze without a volume: the further, the more of the glow of the city lies over a thing. From high above it is clear."""
    d = m.n('ShaderNodeCameraData').outputs['View Distance']; k = m.n('ShaderNodeValue'); k.name = 'air'; z = m.n('ShaderNodeSeparateXYZ', Vector=m.n('ShaderNodeNewGeometry').outputs['Position']).outputs[2]
    f = m.math('MULTIPLY', m.math('MULTIPLY', m.ramp(d, near * .1, far), most), k.outputs[0]); e = m.n('ShaderNodeEmission', Color=m.mix(m.ramp(z, 0, 150), warm, tone)); mx = m.t.nodes.new('ShaderNodeMixShader')
    # The hit runs through the streets as a ring of light.
    pp = m.n('ShaderNodeSeparateXYZ', Vector=m.n('ShaderNodeNewGeometry').outputs['Position']); dd_ = m.math('SQRT', m.math('ADD', m.math('POWER', m.math('SUBTRACT', pp.outputs[0], 571), 2), m.math('POWER', m.math('MULTIPLY', m.math('SUBTRACT', pp.outputs[1], 75), 1.35), 2)))
    rg = m.n('ShaderNodeValue'); rg.name = 'ring'; animate(m.t, 'nodes["ring"].outputs[0].default_value', 0, -500 + 3300 * np.clip((ts - HIT) / 1.15, 0, 1) ** .75); pwr = m.n('ShaderNodeValue'); pwr.name = 'force'; animate(m.t, 'nodes["force"].outputs[0].default_value', 0, 1.9 * np.exp(-np.maximum(0, ts - HIT) / .45) * (ts >= HIT - .05))
    behind = m.math('SUBTRACT', rg.outputs[0], dd_); ring = m.math('MULTIPLY', m.math('MULTIPLY', m.math('ADD', m.math('MULTIPLY', m.ramp(behind, 0, 12), m.ramp(behind, 60, 12)), m.math('MULTIPLY', m.math('MULTIPLY', m.ramp(behind, 0, 30), m.ramp(behind, 700, 0)), .16)), m.ramp(pp.outputs[2], 60, 0, .05, 1)), pwr.outputs[0]); er = m.n('ShaderNodeEmission', Color=(.16, .50, 1), Strength=ring); ad = m.t.nodes.new('ShaderNodeAddShader')
    m.t.links.new(m.p.outputs[0], ad.inputs[0]); m.t.links.new(er.outputs[0], ad.inputs[1])
    m.t.links.new(f, mx.inputs[0]); m.t.links.new(ad.outputs[0], mx.inputs[1]); m.t.links.new(e.outputs[0], mx.inputs[2]); m.t.links.new(mx.outputs[0], m.o.inputs['Surface'])
    animate(m.t, 'nodes["air"].outputs[0].default_value', 0, 1 - .86 * ease((ts - RIM + .2) / 1.3)); return m
def facade(name, lit, power, wall, blackout):
    m = Mat(name, Base_Color=wall, Roughness=.32, Metallic=.0); pos = m.n('ShaderNodeNewGeometry'); xyz = m.n('ShaderNodeSeparateXYZ', Vector=pos.outputs['Position']); nn = m.n('ShaderNodeSeparateXYZ', Vector=pos.outputs['True Normal'])
    x, y, z = xyz.outputs; side = m.math('SUBTRACT', m.math('MULTIPLY', x, nn.outputs[1]), m.math('MULTIPLY', y, nn.outputs[0]))   # metres along the wall
    up = m.math('SUBTRACT', 1, m.ramp(m.math('ABSOLUTE', nn.outputs[2]), .4, .6))
    u, v = m.math('DIVIDE', side, 2.7), m.math('DIVIDE', z, 3.6); fu, fv = m.math('FRACT', u), m.math('FRACT', v)
    box = lambda f, a, b, s=.02: m.math('MULTIPLY', m.ramp(f, a, a + s), m.math('SUBTRACT', 1, m.ramp(f, b - s, b)))
    glass = m.math('MULTIPLY', m.math('MULTIPLY', box(fu, .10, .90), box(fv, .22, .86)), up)
    cell = m.n('ShaderNodeCombineXYZ', X=m.math('FLOOR', u), Y=m.math('FLOOR', v), Z=m.math('ROUND', m.math('MULTIPLY', nn.outputs[0], 3))).outputs[0]
    wn = m.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '3D'}, Vector=cell); r, rc = wn.outputs[0], m.n('ShaderNodeSeparateColor', Color=wn.outputs[1])
    # Whole floors are lit where people still work, other rooms one by one.
    fl = m.n('ShaderNodeTexWhiteNoise', {'noise_dimensions': '2D'}, Vector=m.n('ShaderNodeCombineXYZ', X=m.math('FLOOR', v), Y=m.math('FLOOR', m.math('DIVIDE', side, 46))).outputs[0]).outputs[0]
    on = m.math('MAXIMUM', m.math('LESS_THAN', r, lit), m.math('MULTIPLY', m.math('LESS_THAN', fl, .10), m.math('LESS_THAN', r, .8)))
    # Behind the pane: a bright ceiling, darker below, the dark of furniture.
    room = m.math('MULTIPLY', m.ramp(fv, .2, .86, .25, 1.0), m.math('ADD', .35, m.math('MULTIPLY', rc.outputs[0], 1.0)))
    tint = m.mix(m.ramp(rc.outputs[1], .55, .75), (1, .56, .24), (.60, .80, 1)); pw = m.n('ShaderNodeValue'); pw.name = 'power'
    dirt = m.noise(.09, 5, pos.outputs['Position'])
    m.set(m.p, Base_Color=m.mix(glass, m.mix(m.ramp(dirt, .3, .7), wall, tuple(c * .45 for c in wall)), (.012, .016, .020)), Roughness=m.math('ADD', m.math('MULTIPLY', glass, -.26), .36), Emission_Color=tint,
          Emission_Strength=m.math('MULTIPLY', m.math('MULTIPLY', m.math('MULTIPLY', glass, on), room), pw.outputs[0]), Normal=m.bump(m.math('SUBTRACT', 1, glass), 1.0, .35))
    m.power = f'nodes["{pw.name}"].outputs[0].default_value'; animate(m.t, m.power, 0, power * (1 - blackout * ease((ts - HIT + .55) / .5))); m.xyz, m.nn = xyz, nn; return m

# ---------- the name, eight towers ----------
svg = open(R + 'public/logo.svg', encoding='utf8').read(); path = re.search(r'fill-rule="evenodd" d="([^"]+)"', svg).group(1)
rings = [[P(*map(float, p.split())) for p in re.split(r'\s*L\s*', r.strip().rstrip('Zz ')) if p.strip()] for r in path.split('M') if r.strip()]
def towers(name, rings, mat, z0, z1, inset=0.):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = (z1 - z0) / 2; c.offset = -inset
    for r in rings:
        s = c.splines.new('POLY'); s.points.add(len(r) - 1); s.use_cyclic_u = True
        for p, q in zip(s.points, r): p.co = (*q, 0, 1)
    c.materials.append(mat.m); o = link(bpy.data.objects.new(name, c)); o.location.z = (z0 + z1) / 2; return o
SKIN = air(facade('skin', .17, 5.5, (.050, .056, .064), -.25)); towers('name', rings, SKIN, 0, HIGH)
# Ledges every few floors and strong corners give the walls depth when the way leads close by them.
STONE = air(Mat('stone', Base_Color=(.030, .034, .040), Roughness=.42))
for z in (5.2, 34.2, 63, 91.8): towers('ledge', rings, STONE, z, z + .9, -.7)
# The roofs: dark and wet, with an edge of light. When the name is hit, light runs through them from the middle outward.
ROOF = Mat('roof', Base_Color=(.05, .06, .07), Roughness=.25, Metallic=.6); g = ROOF.n('ShaderNodeNewGeometry').outputs['Position']; rx = ROOF.n('ShaderNodeSeparateXYZ', Vector=g); wave = ROOF.n('ShaderNodeValue'); wave.name = 'wave'
animate(ROOF.t, 'nodes["wave"].outputs[0].default_value', 0, -60 + 1500 * np.clip((ts - HIT) / .62, 0, 1) ** .8)
away = ROOF.math('ABSOLUTE', ROOF.math('SUBTRACT', rx.outputs[0], 155 * K)); lit = ROOF.math('SUBTRACT', 1, ROOF.ramp(ROOF.math('SUBTRACT', away, wave.outputs[0]), -34, 0)); front = ROOF.math('MULTIPLY', lit, ROOF.ramp(ROOF.math('SUBTRACT', wave.outputs[0], away), 190, 0))
calm = ROOF.n('ShaderNodeValue'); calm.name = 'calm'; animate(ROOF.t, 'nodes["calm"].outputs[0].default_value', 0, 1.1 * (1 + 2.6 * np.exp(-np.maximum(0, ts - HIT) / .22)) * (ts >= HIT - .05))
sw = ROOF.n('ShaderNodeValue'); sw.name = 'sweep'; animate(ROOF.t, 'nodes["sweep"].outputs[0].default_value', 0, -200 + 1650 * ease((ts - HIT - .75) / 1.5)); slant = ROOF.math('ADD', rx.outputs[0], ROOF.math('MULTIPLY', rx.outputs[1], .5)); gl = ROOF.ramp(ROOF.math('ABSOLUTE', ROOF.math('SUBTRACT', slant, sw.outputs[0])), 75, 0)
wet = ROOF.ramp(ROOF.noise(.035, 5, g), .35, .65); plates = ROOF.n('ShaderNodeTexBrick', {'offset': .5}, Vector=g, Scale=.045, **{'Mortar Size': .012, 'Color1': (1, 1, 1, 1), 'Color2': (.80, .80, .80, 1), 'Mortar': (.25, .25, .25, 1)}).outputs[0]
ROOF.set(ROOF.p, Roughness=ROOF.math('ADD', .08, ROOF.math('MULTIPLY', wet, .34)), Emission_Color=ROOF.mix(front, ROOF.mix(gl, (.50, .76, 1), (1, .97, .92)), (.30, .70, 1)),
         Emission_Strength=ROOF.math('MULTIPLY', ROOF.math('MULTIPLY', lit, ROOF.math('ADD', calm.outputs[0], ROOF.math('ADD', ROOF.math('MULTIPLY', front, 5), ROOF.math('MULTIPLY', gl, 1.9)))), ROOF.math('MULTIPLY', ROOF.math('MULTIPLY', ROOF.math('ADD', .30, ROOF.math('MULTIPLY', wet, .55)), ROOF.ramp(rx.outputs[1], -25, 150, .42, 1.25)), ROOF.n('ShaderNodeSeparateColor', Color=plates).outputs[0])))
towers('roofs', rings, ROOF, HIGH, HIGH + .3, 1.2)
EDGE = glow('edge', (.35, .74, 1), 1); eg = 5 * ease((ts - UP) / .8) + 16 * ((ts >= HIT - .05) * np.exp(-np.maximum(0, ts - HIT) / .5)) + 7 * (ts >= HIT - .05); animate(EDGE.t, f'nodes["{EDGE.p.name}"].inputs["Emission Strength"].default_value', 0, eg)
for r in rings:
    c = bpy.data.curves.new('edge', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = .55; c.bevel_resolution = 1; s = c.splines.new('POLY'); s.points.add(len(r) - 1); s.use_cyclic_u = True; c.materials.append(EDGE.m)
    for p, q in zip(s.points, r): p.co = (*q, HIGH + .7, 1)
    link(bpy.data.objects.new('edge', c))

# ---------- the city around ----------
def inside(p):   # is this spot under one of the towers?
    k = False
    for r in rings:
        for a, b in zip(r, r[1:] + r[:1]):
            if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]: k = not k
    return k
W = 762 * K; CITY = air(facade('city', .15, 3.4, (.060, .060, .062), .86)); TOP = air(Mat('top', Base_Color=(.028, .030, .034), Roughness=.5)); bv, bf, tv, tf = [], [], [], []
def tower(x0, y0, x1, y1, h, v=bv, f=bf, z=0.):
    n = len(v); v += [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), (x0, y0, h), (x1, y0, h), (x1, y1, h), (x0, y1, h)]; f += [(n, n + 1, n + 5, n + 4), (n + 1, n + 2, n + 6, n + 5), (n + 2, n + 3, n + 7, n + 6), (n + 3, n, n + 4, n + 7)]
    if v is bv: m = len(tv); tv.extend([(x0, y0, h), (x1, y0, h), (x1, y1, h), (x0, y1, h)]); tf.append((m, m + 1, m + 2, m + 3))
CX, CY, RD = 96., 84., 21.; lamps = []; rows = []
for j in range(-16, 24):
    y0 = -30 - RD - CY + (j + 1) * (CY + RD) if j < 0 else 150 + 30 + j * (CY + RD); y1 = y0 + CY; y0 -= RD * 0; rows.append(y0 - RD / 2 if j >= 0 else y1 + RD / 2)
    for i in range(-14, 26):
        x0 = i * (CX + RD); x1 = x0 + CX; far = math.hypot((x0 + x1) / 2 - W / 2, (y0 + y1) / 2 - 75); tall = 1 + 1.1 * math.exp(-((far - 1500) / 600) ** 2)
        for a, b in ((0, .5), (.5, 1)):
            for c, d in ((0, .5), (.5, 1)):
                h = (rng.uniform(16, 62) if rng.random() < .8 else rng.uniform(60, 92)) * tall; q = 1.5; X0, X1, Y0, Y1 = x0 + CX * a + q, x0 + CX * b - q, y0 + CY * c + q, y0 + CY * d - q; tower(X0, Y0, X1, Y1, h)
                if rng.random() < .5: tower(X0 + 9, Y0 + 9, X1 - 9, Y1 - 9, h + rng.uniform(5, 16))
                for _ in range(3): bx, by, s = rng.uniform(X0 + 3, X1 - 8), rng.uniform(Y0 + 3, Y1 - 8), rng.uniform(2, 5); tower(bx, by, bx + s, by + s, h + rng.uniform(1.5, 4))
mesh('city', bv, bf, CITY); mesh('tops', tv, tf, TOP)

# ---------- the wet street ----------
ROAD = air(Mat('road', Base_Color=(.018, .019, .021), Specular_IOR_Level=.7)); g = ROAD.n('ShaderNodeNewGeometry').outputs['Position']; pud = ROAD.ramp(ROAD.noise(.10, 5, g), .46, .60); fine = ROAD.noise(5, 6, g); q = ROAD.n('ShaderNodeSeparateXYZ', Vector=g)
rip = ROAD.n('ShaderNodeTexVoronoi', {'feature': 'F1'}, Vector=g, Scale=1.4).outputs[0]
dash = lambda a, b, off, l: ROAD.math('MULTIPLY', ROAD.math('LESS_THAN', ROAD.math('ABSOLUTE', ROAD.math('SUBTRACT', a, off)), .10), ROAD.math('LESS_THAN', ROAD.math('FRACT', ROAD.math('DIVIDE', b, l)), .4))
marks = ROAD.math('MINIMUM', 1, ROAD.math('ADD', dash(q.outputs[1], q.outputs[0], -15, 9), ROAD.math('ADD', dash(q.outputs[1], q.outputs[0], -11.5, 9), dash(q.outputs[1], q.outputs[0], -18.5, 9))))
ROAD.set(ROAD.p, Base_Color=ROAD.mix(ROAD.math('MULTIPLY', marks, ROAD.ramp(fine, .3, .5)), ROAD.mix(pud, (.030, .031, .033), (.008, .009, .010)), (.42, .42, .40)), Roughness=ROAD.math('SUBTRACT', ROAD.math('ADD', .30, ROAD.math('MULTIPLY', fine, .16)), ROAD.math('MULTIPLY', pud, .345)), Normal=ROAD.bump(ROAD.math('ADD', ROAD.math('MULTIPLY', fine, ROAD.math('SUBTRACT', 1, pud)), ROAD.math('MULTIPLY', rip, .10)), .35, .02))
# From high above the streets are rivers of warm light; the place of the name lies dark.
q_ = ROAD.n('ShaderNodeSeparateXYZ', Vector=g)
sg = ROAD.n('ShaderNodeValue'); sg.name = 'glowing'; animate(ROAD.t, 'nodes["glowing"].outputs[0].default_value', 0, .30 * ease((ts - RIM) / .9) * (1 - .62 * ease((ts - HIT + .55) / .5))); ROAD.set(ROAD.p, Emission_Color=(1, .40, .11), Emission_Strength=ROAD.math('MULTIPLY', sg.outputs[0], ROAD.math('MULTIPLY', ROAD.ramp(ROAD.noise(.022, 3, g), .32, .72, .15, 1.3), ROAD.ramp(ROAD.math('ABSOLUTE', ROAD.math('SUBTRACT', q_.outputs[1], 75)), 72, 92, .10, 1))))
mesh('ground', [(-9000, -9000, 0), (10000, -9000, 0), (10000, 9000, 0), (-9000, 9000, 0)], [(0, 1, 2, 3)], ROAD)
WARM, COLD = glow('warm', (1, .50, .17), 1), glow('cold', (.55, .80, 1), 1); dark = lambda p, k: p * (1 - k * ease((ts - HIT + .55) / .5))
for m, p in ((WARM, 34), (COLD, 40)): animate(m.t, f'nodes["{m.p.name}"].inputs["Emission Strength"].default_value', 0, dark(p, .70))
def strip(v, f, c, d): n = len(v); a, b, z = c; dx, dy, dz = d; v += [(a + sx * dx, b + sy * dy, z + sz * dz) for sz in (-1, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; f += [(n, n + 1, n + 2, n + 3), (n + 7, n + 6, n + 5, n + 4), (n, n + 4, n + 5, n + 1), (n + 1, n + 5, n + 6, n + 2), (n + 2, n + 6, n + 7, n + 3), (n + 3, n + 7, n + 4, n)]
wv, wf, cv_, cf, pv, pf = [], [], [], [], [], []
for y in [-24.5, -5.5] + [r for r in rows]:
    for x in np.arange(-1500, 2700, 31.): strip(wv, wf, (x, y, 9.2), (1.1, .16, .06)); near = abs(y) < 30 and -500 < x < 700; near and strip(pv, pf, (x, y + (.7 if y > -15 else -.7), 4.6), (.07, .07, 4.6))
for i in range(-14, 26):
    for y in np.arange(-1500, 2400, 31.):
        if not -30 < y < 180: strip(wv, wf, (i * (CX + RD) - RD / 2, y, 9.2), (.16, 1.1, .06))
mesh('lamps', wv, wf, WARM); mesh('posts', pv, pf, STONE)
# Light on the way through the O: cold tubes up the corners of the void, that pull the eye upward.
VOID = [P(*p) for p in ((140.5, 78.5), (169.5, 78.5), (180.5, 67.5), (180.5, 44.5), (169.5, 21.5), (140.5, 21.5), (129.5, 32.5), (129.5, 55.5))]; mid = np.mean(VOID, 0)
for q in VOID: d = (mid - np.array(q)); d /= np.linalg.norm(d); a = np.array(q) + d * .9; strip(cv_, cf, (a[0], a[1], HIGH / 2), (.06, .06, HIGH / 2 - 1))
for k in range(9):
    z = 12 + k * 13.6
    for a, b in zip(VOID, VOID[1:] + VOID[:1]):
        A, B = np.array(a), np.array(b); c = (A + B) / 2; d = (mid - c) / np.linalg.norm(mid - c); L_ = np.linalg.norm(B - A)
        if k % 2 == 0 and rng.random() < .45: n = len(cv_); t_ = (B - A) / L_ * L_ * .36; e = c + d * .35; cv_ += [(*(e - t_), z), (*(e + t_), z), (*(e + t_), z + .22), (*(e - t_), z + .22)]; cf.append((n, n + 1, n + 2, n + 3))
mesh('tubes', cv_, cf, COLD)
# Traffic: white one way, red the other, in the streets around.
def traffic(name, color, sign, power):
    v, f = [], []
    for y in rows + [-15.]:
        for x in rng.uniform(-2500, 3700, 46): strip(v, f, (x, y - sign * 4.5, .75), (.12, .75, .16))
    m = glow(name, color, 1); animate(m.t, f'nodes["{m.p.name}"].inputs["Emission Strength"].default_value', 0, dark(power, .5)); o = mesh(name, v, f, m); animate(o, 'location', 0, sign * 17 * ts)
traffic('white', (1, .90, .74), 1, 60); traffic('red', (1, .03, .015), -1, 26)

# ---------- the camera's way ----------
def way(keys, times=ts):
    """A smooth way through (time, value, value, ...): cubic, with the slope of the neighbours at every key."""
    k = np.array(keys, float); T_, V = k[:, 0], k[:, 1:]; d = np.diff(V, axis=0) / np.diff(T_)[:, None]; h = np.diff(T_)[:, None]; m = np.vstack([d[:1], (d[:-1] * h[1:] + d[1:] * h[:-1]) / (h[:-1] + h[1:]), d[-1:]]); out = np.empty((len(times), V.shape[1]))
    for n, t in enumerate(np.clip(times, T_[0], T_[-1])):
        i = min(len(T_) - 2, int(np.searchsorted(T_, t, 'right')) - 1); H = T_[i + 1] - T_[i]; u = (t - T_[i]) / H
        out[n] = (2 * u ** 3 - 3 * u * u + 1) * V[i] + (u ** 3 - 2 * u * u + u) * H * m[i] + (3 * u * u - 2 * u ** 3) * V[i + 1] + (u ** 3 - u * u) * H * m[i + 1]
    return out
A0, A1 = P(118.8, 90), P(131, 63.2); X, Y = mid; END = (571., 75., 100.); TILT, FAR = math.radians(66), 1560.
fin = np.array([END[0], END[1] - FAR * math.cos(TILT), END[2] + FAR * math.sin(TILT)])
at = way([(0, -170, -15, 2.0), (.5, -88, -16, 2.0), (1.0, 6, -18.5, 2.6), (1.35, 90, -21, 3.6), (1.62, 150, -9, 5), (1.80, A0[0], A0[1], 6.4), (2.02, A1[0], A1[1], 8.5), (2.25, X - 11, Y - 7, 12), (2.62, X - 1, Y, 19), (2.90, X + 1, Y + 2, 34), (3.2, X, Y, 84), (RIM, X, Y - 1, 150), (3.75, X + 6, Y - 14, 215), (4.05, X + 60, Y - 70, 350), (4.85, *(fin * [1, 1, .985])), (HIT, *fin), (9, *(fin * [1, 1, 1]))])
h = np.maximum(0, ts - HIT); at[ts >= HIT] = fin + (np.array(END) - fin) * (.055 * (1 - np.exp(-h * .9)) + .012 * h)[ts >= HIT][:, None]
# Which way it looks: heading (from north, to the right), up, and leaning.
look = way([(0, 90, 1, 0), (.6, 91, 2, -5), (1.1, 92, 2, 6), (1.40, 78, 3, -16), (1.64, 40, 4, -26), (1.86, 25, 5, -6), (2.06, 27, 9, 9), (2.3, 34, 34, 6), (2.62, 28, 80, 0), (2.9, 10, 89, 0), (3.2, -40, 88, 0), (RIM, -52, 66, 0), (3.72, -40, 14, 5), (4.0, -18, -30, 7), (4.4, -4, -60, 3), (4.8, 0, -66.4, 0), (HIT, 0, -66, 0), (9, 0, -66, 0)])
lens = way([(0, 22), (1.2, 19), (1.9, 17), (2.6, 18), (RIM, 17), (4.1, 21), (4.85, 34), (HIT, 35), (9, 35)])[:, 0]
cd = bpy.data.cameras.new('eyes'); co = link(bpy.data.objects.new('eyes', cd)); S.camera = co; cd.sensor_width = 36; cd.clip_start = .05; cd.clip_end = 20000; co.rotation_mode = 'QUATERNION'; aim = np.empty((N, 4)); prev = None
for f, t in enumerate(ts):
    sh = 1.0 * math.exp(-max(0, t - HIT) / .20) * (t >= HIT) + .10 * (t < 2.2) + .28 * math.exp(-((t - 3.2) / .3) ** 2); w = lambda a, b: math.sin(t * a + b) * .6 + math.sin(t * a * 2.3 + b * 2) * .4
    hd, up, ro = (math.radians(v) for v in look[f]); z = Quaternion((0, 0, 1), -hd + math.radians(.55 * sh * w(47, 1))) @ Quaternion((1, 0, 0), math.pi / 2 + up + math.radians(.6 * sh * w(53, 2))) @ Quaternion((0, 0, 1), -ro)
    if prev and prev.dot(z) < 0: z.negate()
    aim[f] = z; prev = z
[animate(co, 'location', i, at[:, i]) for i in range(3)]; [animate(co, 'rotation_quaternion', i, aim[:, i]) for i in range(4)]; animate(cd, 'lens', 0, lens)

# ---------- rain, clouds, lightning ----------
RAIN = Mat('rain', Base_Color=(.8, .9, 1), Roughness=.1, Emission_Color=(.62, .80, 1), Emission_Strength=.55); rv, rf = [], []
for f0 in np.arange(0, 3.9, .02):
    c = at[min(N - 1, int(f0 * FPS))]
    for _ in range(34):
        q = c + rng.normal(size=3) * [5.5, 5.5, 5] ; l = rng.uniform(.05, .13); r_ = .0032; n = len(rv); rv += [(q[0], q[1], q[2] + l), (q[0] + r_, q[1], q[2]), (q[0] - r_ / 2, q[1] + r_, q[2]), (q[0] - r_ / 2, q[1] - r_, q[2])]; rf += [(n, n + 1, n + 2), (n, n + 2, n + 3), (n, n + 3, n + 1)]
ro_ = mesh('rain', rv, rf, RAIN); ro_.visible_shadow = False
# Time nearly stands still while the way turns up: then the drops hang in the air.
slow = 1 - .93 * np.exp(-((ts - 2.6) / .30) ** 4); fall = np.cumsum(slow) / FPS * 8.5; animate(ro_, 'location', 2, fall[int(2.0 * FPS)] - fall)
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); SK = Mat.__new__(Mat); SK.m, SK.t, SK.p = w, w.node_tree, bg; dirv = SK.n('ShaderNodeTexCoord').outputs['Generated']; zz = SK.n('ShaderNodeSeparateXYZ', Vector=dirv).outputs[2]
cl = SK.ramp(SK.noise(3.2, 8, dirv, .62), .36, .70); bolt = SK.n('ShaderNodeValue'); bolt.name = 'bolt'
fl = lambda a: np.where(ts >= a, np.exp(-(ts - a) / .055) + .8 * np.where(ts >= a + .13, np.exp(-(ts - a - .13) / .13), 0), 0); flash = 1.0 * fl(2.54) + .35 * fl(3.62); animate(w.node_tree, 'nodes["bolt"].outputs[0].default_value', 0, 1 + 26 * flash)
SK.set(bg, Color=SK.mix(SK.ramp(zz, .0, .30), (.060, .030, .014), SK.mix(cl, (.006, .010, .017), (.026, .036, .052))), Strength=bolt.outputs[0])
# A cold light high up, so that wet edges shine, and a flash of the lightning on the walls.
su = bpy.data.lights.new('moon', 'SUN'); su.angle = .02; su.color = (.55, .75, 1); so = link(bpy.data.objects.new('moon', su)); so.rotation_euler = (math.radians(38), math.radians(-24), 0); animate(su, 'energy', 0, .10 + 3.2 * flash + .25 * ease((ts - HIT) / .5))

# Windows, roofs and streets are seen shining, but need not be lamps: thousands of them would only make it slow.
for q in (SKIN, CITY, STONE, TOP, ROAD, ROOF, RAIN, EDGE): q.m.cycles.emission_sampling = 'NONE'
S.render.engine = 'CYCLES'; cy = S.cycles; cy.device = 'GPU'; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .03; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; cy.max_bounces = 4; cy.diffuse_bounces = 1; cy.glossy_bounces = 3; cy.sample_clamp_indirect = 6; cy.caustics_reflective = False
S.render.use_motion_blur = True; S.render.motion_blur_shutter = .5; S.render.use_persistent_data = True; S.render.resolution_x, S.render.resolution_y = 1920, 1080; S.view_settings.view_transform = 'AgX'
try: S.view_settings.look = 'AgX - Punchy'
except TypeError: pass
S.view_settings.exposure = .9
folder, size, samples, what = sys.argv[sys.argv.index('--') + 1:][:4]; S.render.resolution_percentage = int(size); cy.samples = int(samples); os.makedirs(folder, exist_ok=True); p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
if '-' in what: a, b = what.split('-'); b, st = (b.split(':') + ['1'])[:2]; frames = range(int(a), int(b) + 1, int(st))
else: frames = [int(v) for v in what.split(',')]
for f in frames:
    path = f'{folder}/{f:04d}.png'
    if os.path.exists(path) and os.path.getsize(path) > 1000: continue
    u = time.time(); S.frame_set(f); S.render.filepath = path; bpy.ops.render.render(write_still=True); print('#', f, round(time.time() - u, 1), flush=True)
