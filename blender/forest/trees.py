"""Grows the trees of the forest: stems, limbs and leaf cards, each near and simple. Writes public/art/forest/trees.bin. Run: python blender/forest/trees.py"""
import numpy as np, json, os, math
UP = np.array([0., 1, 0]); norm = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)
class Part:
    def __init__(self): self.p, self.n, self.u, self.c, self.i, self.k = [], [], [], [], [], 0
    def add(self, p, n, u, c, i): p = np.asarray(p, 'f8'); m = len(p); self.p.append(p); self.n.append(np.broadcast_to(np.asarray(n, 'f8'), (m, 3))); self.u.append(np.asarray(u, 'f8')); self.c.append(np.broadcast_to(np.asarray(c, 'f8'), (m, 4))); self.i.append(np.asarray(i) + self.k); self.k += m
    def done(self): return dict(p=np.concatenate(self.p).astype('f4'), n=norm(np.concatenate(self.n)).astype('f4'), u=np.concatenate(self.u).astype('f4'), c=np.clip(np.concatenate(self.c), 0, 1).astype('f4'), i=np.concatenate(self.i).astype('u4').reshape(-1))
def tube(part, line, radius, sides, layer, sway, phase, tile=1.1, uneven=None, shade=1.0, cap=False):
    """A round stem along `line`. `uneven(angle, k)` changes the radius. Colour: shade, sway, phase, which bark."""
    line = np.asarray(line, 'f8'); m = len(line); radius = np.broadcast_to(radius, m); t = norm(np.gradient(line, axis=0)); x = norm(np.cross(t[0], [0.3, 0.1, 1.0])); P, N, U, C = [], [], [], []; long = 0; turns = max(1, round(2 * math.pi * radius.max() / tile)); a = np.arange(sides + 1) / sides * 2 * math.pi
    for k in range(m):
        x = norm(x - t[k] * (x @ t[k])); y = np.cross(t[k], x); r = radius[k] * (uneven(a, k) if uneven else 1); P.append(line[k] + np.outer(np.cos(a) * r, x) + np.outer(np.sin(a) * r, y)); N.append(np.outer(np.cos(a), x) + np.outer(np.sin(a), y))
        if k: long += np.linalg.norm(line[k] - line[k - 1])
        U.append(np.stack([a / (2 * math.pi) * turns, np.full(sides + 1, long / tile)], 1)); s = sway[k] if np.ndim(sway) else sway; h = shade[k] if np.ndim(shade) else shade; C.append(np.tile([h, s, phase, layer], (sides + 1, 1)))
    P = np.array(P)
    if uneven: dv = np.gradient(P, axis=0); du = np.roll(P[:, :-1], -1, 1) - np.roll(P[:, :-1], 1, 1); n = norm(np.cross(dv[:, :-1], du)); n = np.concatenate([n, n[:, :1]], 1); N = n * np.sign((n * np.array(N)).sum(-1, keepdims=True))
    w = sides + 1; q = np.array([[k * w + j, k * w + j + 1, (k + 1) * w + j + 1, k * w + j, (k + 1) * w + j + 1, (k + 1) * w + j] for k in range(m - 1) for j in range(sides)])
    part.add(P.reshape(-1, 3), np.array(N).reshape(-1, 3), np.array(U).reshape(-1, 2), np.array(C).reshape(-1, 4), q)
CELL = {**{f'fir{j}': (j * .25, 0, .25, .5) for j in range(4)}, **{k: (j * .25, .5, .25, .25) for j, k in enumerate(['small0', 'small1', 'island0', 'island1'])}, 'fernb': (0, .75, .25, .25), 'fernc': (.25, .75, .25, .25), 'moss': (.5, .75, .25, .25), 'vinea': (.75, .75, .125, .25), 'vineb': (.875, .75, .125, .25)}
def sheet(part, cell, grid, soft, color, flip=False):
    """`grid` holds points [row from root to tip][column from left to right]."""
    g = np.asarray(grid, 'f8'); R, K = g.shape[:2]; x, y, w, h = CELL[cell]; e = 0.002; u = np.linspace(0, 1, K); u = u[::-1] if flip else u; v = np.linspace(0, 1, R)
    U = np.stack([np.tile(x + e + u * (w - 2 * e), (R, 1)), np.tile((y + h - e - v * (h - 2 * e))[:, None], (1, K))], -1); du = np.gradient(g, axis=1) if K > 1 else 0; dv = np.gradient(g, axis=0); n = norm(np.cross(du, dv)); n = n * (1 - soft[1]) + soft[0] * soft[1] if soft else n
    q = np.array([[r * K + k, r * K + k + 1, (r + 1) * K + k + 1, r * K + k, (r + 1) * K + k + 1, (r + 1) * K + k] for r in range(R - 1) for k in range(K - 1)]); part.add(g.reshape(-1, 3), n.reshape(-1, 3), U.reshape(-1, 2), np.asarray(color).reshape(-1, 4) if np.ndim(color) > 1 else color, q)

def fir(seed, H, R, base, spread, gap, sparse=0.0, flare=1.0, simple=False, moss=0.0, tip=1.0):
    r = np.random.default_rng(seed); wood, leaf = Part(), Part(); bend = r.uniform(-1, 1, 2) * 0.012 * H; mid = lambda h: np.array([bend[0] * math.sin(h / H * 2.6), h, bend[1] * math.sin(h / H * 3.3)])
    hs = np.unique(np.concatenate([[-0.6, 0, .18, .4, .75, 1.3, 2.2], np.linspace(3.5, H, 5 if simple else 13)])) if H > 9 else np.linspace(-0.3, H, 4 if simple else 7)
    hs = hs[hs <= H]; rad = R * np.clip(1 - hs / H, 0.02, 1) ** 0.75; ph = r.uniform(0, 6.28, 4); toes = r.integers(5, 8)
    def uneven(a, k):
        h = max(0, hs[k]); f = flare * math.exp(-h / 0.62); return 1 + f * (0.42 + 0.6 * np.clip(np.cos(a * toes + ph[0]) + 0.35 * np.cos(a * 2 + ph[1]), 0, None) ** 1.3) + 0.05 * np.sin(a * 3 + h * 0.7 + ph[2]) + 0.035 * np.sin(a * 7 + h * 1.9 + ph[3])
    line = np.array([mid(h) for h in hs]); tube(wood, line, rad, (7 if simple else 22) if R > .4 else (5 if simple else 10), 0.0, (hs.clip(0) / H) ** 2 * 0.55, 0.3, 1.3, uneven, shade=0.6 + 0.4 * np.clip(hs / 1.2, 0, 1))
    top = H * 0.985; h = base; k = 0; center = lambda h: mid(h)
    while h < top:
        t = (h - base) / (top - base); reach = spread * ((1 - t) ** 0.78 * min(1, 0.55 + t * 3.5) + 0.06); n = max(3, int(5.2 - 1.5 * t)) if not simple else 3
        for j in range(n):
            if r.random() < sparse: continue
            a = (j + r.uniform(-.28, .28)) / n * 2 * math.pi + k * 2.4; L = reach * r.uniform(.72, 1.18); out = np.array([math.cos(a), 0, math.sin(a)]); side = np.array([-math.sin(a), 0, math.cos(a)]); root = mid(h + r.uniform(-.1, .1) * gap)
            rise = 0.42 - 0.62 * (1 - t) + r.uniform(-.08, .08); phase = r.random(); W = max(0.5, min(L * 0.56, 2.3)) * (1.5 if simple else 1.0) * r.uniform(.9, 1.1)
            f = np.linspace(0, 1, 3 if simple else 4); path = np.array([root + out * L * q + UP * L * (rise * q - (0.26 + 0.12 * (1 - t)) * q * q) for q in f]); fold = r.uniform(.28, .5); cells = f'fir{r.integers(4)}'
            low = lambda x: UP * (-abs(x) * W * fold); xs = (-.5, 0, .5); grid = np.array([[p + side * W * x * (0.9 if q < 0.1 else 1) + low(x) for x in xs] for p, q in zip(path, f)])
            soft = norm(out * 0.75 + UP * (0.55 + 0.5 * t)); inner = lambda q: 0.32 + 0.68 * q ** 0.8; col = np.array([[[inner(q) * (0.72 + 0.28 * t), (h / H) ** 2 * 0.55 + 0.4 * q, phase, 0.5 + 0.5 * r.random()] for _ in xs] for q in f])
            sheet(leaf, cells, grid, (soft, 0.62), col, r.random() < .5)
            if not simple:
                # Little branches hang down from it like a curtain.
                w2 = W * 0.8; hang = np.array([[p - UP * w2 * (0.05 if v else 0.62) + side * r.uniform(-.05, .05) for v in (0, 1)] for p in path]); sheet(leaf, f'fir{r.integers(4)}', hang, (norm(out + UP * .3), 0.6), np.array([[[inner(q) * 0.8, (h / H) ** 2 * 0.55 + 0.45 * q, phase, 0.5] for _ in range(2)] for q in f]))
                if R > .15 and L > 1.2: tube(wood, path[:3], np.linspace(.018 + L * .011, .012, 3), 3, 0.0, (h / H) ** 2 * 0.55, phase, .5, shade=.55)
        h += gap * (1.7 if simple else 1) * r.uniform(.8, 1.2) * (1 - 0.35 * t); k += 1
    if not simple and H > 9:
        # Dead stumps of branches on the bare part of the stem, and moss that hangs from them.
        for _ in range(int(base * 1.5)):
            h = r.uniform(2.6, base + 2); a = r.uniform(0, 6.28); out = np.array([math.cos(a), r.uniform(-.25, .3), math.sin(a)]); L = r.uniform(.4, 2.2) * min(1.4, R * 1.5 + .5); root = mid(h) + np.array([out[0], 0, out[2]]) * R * .8 * (1 - h / H) ** .75; end = root + out * L - UP * L * .15
            tube(wood, [root, (root + end) / 2 + UP * .04 * L, end], np.array([.03, .02, .006]) * (1 + R), 3, 0.0, (h / H) ** 2 * .5, r.random(), .5, shade=.7)
            if r.random() < moss: [beard(leaf, r, root + (end - root) * f, norm(end - root), r.uniform(.22, .5), r.uniform(.4, 1.5)) for f in np.arange(.25, .95, .45 / max(.6, L)) if r.random() < .75]
    return wood.done(), leaf.done()
def beard(leaf, r, at, along, wide, long, tone=1.0):
    a = at - along * wide / 2; b = at + along * wide / 2; ph = r.random(); drift = np.cross(along, UP) * r.uniform(-.06, .06) * long; g = np.array([[a - UP * long + drift, b - UP * long + drift], [a - UP * long / 2, b - UP * long / 2], [a + UP * .03, b + UP * .03]])
    sheet(leaf, 'moss', g, (norm(np.cross(along, UP) + UP * .2), .3), np.array([[[.75 * tone, .75, ph, 0]] * 2, [[.7 * tone, .4, ph, 0]] * 2, [[.6 * tone, .1, ph, 0]] * 2]))

def twig(part, r, root, go, size, cell, color, simple=False, droop=.3):
    """A leafy twig: its stalk sits at `root`, it reaches along `go`, lies flat as branches in the shade do, and its tip and sides hang."""
    go = norm(go); side = np.cross(go, UP) if abs(go[1]) < .95 else np.array([1., 0, 0]); side = norm(side); up = np.cross(side, go); roll = r.uniform(-.5, .5); side = side * math.cos(roll) + up * math.sin(roll); up = np.cross(side, go); f = (0, .5, 1) if not simple else (0, 1); k = (-.5, 0, .5) if not simple else (-.5, .5)
    g = [[root + go * size * q - UP * size * droop * q * q + side * size * x - up * size * (.55 * x * x + .10 * q) for x in k] for q in f]; c = np.asarray(color, 'f8'); col = np.array([[[c[0] * (.7 + .3 * q), c[1] + .12 * q, c[2], c[3]] for _ in k] for q in f]); sheet(part, cell, g, (norm(go * .55 + UP * .75), .55), col, r.random() < .5)

def maple(seed, H, R, spread, cards, simple=False, leafy=1.0, size=1.0, lean=0.0):
    """An old, bent tree under a coat of moss, as in a rain forest: a few heavy limbs, beards of moss, light leaves far out."""
    r = np.random.default_rng(seed); wood, leaf = Part(), Part(); ends = []; ph = r.uniform(0, 6.28, 4); toes = r.integers(4, 7)
    def limb(p, d, L, rad, depth, sway):
        n = (4 if depth else 6) if not simple else 3; pts = [p]; q = p.copy(); d = norm(d); wig = r.uniform(-1, 1, (n, 3)) * (.16 if depth else .1)
        for k in range(n):
            d = norm(d + wig[k] + UP * ((.07 if depth else .1) - (.16 if depth > 1 else 0))); q = q + d * L / n; pts.append(q.copy())
        pts = np.array(pts); f = np.linspace(0, 1, n + 1); rr = rad * (1 - f * (.42 if depth < 2 else .7)); sw = sway + f * .16 * (depth + .2)
        un = (lambda a, k: 1 + (math.exp(-max(0, pts[k][1]) / .5) * (.35 + .7 * np.clip(np.cos(a * toes + ph[0]), 0, None)) if depth == 0 else 0) + .09 * np.sin(a * 2 + k * 1.3 + ph[1]) + .05 * np.sin(a * 5 + k * 2.1)) if depth < 2 and not simple else None
        tube(wood, pts, rr, ((14, 8, 5)[min(depth, 2)]) if not simple else (6, 4, 3)[min(depth, 2)], 1.0, sw, r.random(), 1.1, un, shade=.65 + .35 * f)
        if depth and not simple:
            for _ in range(r.integers(1, 4)): k = r.integers(1, n + 1); along = norm((pts[k] - pts[k - 1]) * [1, .3, 1]); beard(leaf, r, pts[k] - UP * rr[k] * .6, along, min(.8, L * .35), r.uniform(.6, 1.9) * (1 if depth == 1 else .7))
        if depth >= 2: ends.extend([(pts[-1], sw[-1], pts[-1] - pts[-2]), (pts[n // 2 + 1] if n > 2 else pts[-2], sw[n // 2 + 1], pts[n // 2 + 1] - pts[n // 2])]); return
        m = (r.integers(4, 6) if depth == 0 else r.integers(3, 5)); a0 = r.uniform(0, 6.28)
        for j in range(m):
            f_ = 1 if j == 0 else r.uniform(.5, .98) if depth == 0 else r.uniform(.3, .95); k = min(n, max(1, round(f_ * n))); a = a0 + j / m * 6.28 + r.uniform(-.4, .4); out = np.array([math.cos(a), 0, math.sin(a)]); go = norm(d * (.55 if j else 1.2) + out * (1.0 if depth == 0 else .85) + UP * r.uniform(-.05, .35))
            limb(pts[k] * 1.0, go, (spread if depth == 0 else L * .62) * r.uniform(.75, 1.2), rr[k] * (.72 if j == 0 else r.uniform(.42, .6)), depth + 1, sw[k])
    limb(np.array([0., -.4, 0]), np.array([lean, 1, lean * .4]), H * .45, R, 0, 0.0)
    c = np.mean([e[0] for e in ends], 0); big = max(np.linalg.norm(e[0] - c) for e in ends)
    for p, sw, way in ends:
        a0 = r.uniform(-.3, .3)
        for j in range(cards if not simple else 2):
            # The twigs of one branch end fan out from it to all sides, one below the other.
            a = a0 + ((j - .5) * 1.7 if simple else (j - (cards - 1) / 2) * 1.0); flat = norm(way * [1, .25, 1] + (p - c) * [.4, .1, .4] / big); go = np.array([flat[0] * math.cos(a) - flat[2] * math.sin(a), .12 + .22 * r.random() - .1 * j, flat[0] * math.sin(a) + flat[2] * math.cos(a)]); s = size * r.uniform(1.15, 1.6) * (1.3 if simple else 1); out = np.linalg.norm((p - c) / big); shade = .55 + .45 * min(1, out) * (.75 + .25 * r.random())
            if r.random() < leafy: twig(leaf, r, p - norm(go) * s * .12 - UP * .08 * j, go, s, ['small0', 'small1', 'island0', 'island1'][r.integers(4)], [shade, sw + .16, r.random(), .3 + .7 * r.random()], simple, r.uniform(.2, .42))
    return wood.done(), leaf.done()

def bush(seed, H, W, cards, cells, simple=False):
    r = np.random.default_rng(seed); wood, leaf = Part(), Part()
    for j in range(5 if not simple else 2): a = j / 5 * 6.28 + r.uniform(-.4, .4); e = np.array([math.cos(a) * W * .4, H * r.uniform(.5, .85), math.sin(a) * W * .4]); tube(wood, [np.zeros(3) - UP * .1, e * [.35, .55, .35], e], np.array([.022, .015, .005]) * H * .6, 3, 1.0, np.array([0, .15, .4]), r.random(), .5, shade=.6)
    for k in range(cards if not simple else cards // 3):
        a = k * 2.4 + r.uniform(-.4, .4); h = ((k + .5) / (cards if not simple else cards // 3)) ** .8 * .8 + .05; out = np.array([math.cos(a), 0, math.sin(a)]); q = out * W * .10 * (1.2 - h) + UP * h * H * .78; s = min(H, W) * r.uniform(.42, .6) * (1.35 if simple else 1); twig(leaf, r, q, out * (1.1 - .75 * h) + UP * (.12 + .75 * h), s, cells[r.integers(len(cells))], [.45 + .55 * h, .15 + .4 * h, r.random(), .3 + .7 * r.random()], simple, r.uniform(.18, .4))
    return wood.done(), leaf.done()
def snag(seed, H, R, simple=False):
    r = np.random.default_rng(seed); wood, leaf = Part(), Part(); hs = np.array([-.5, 0, .2, .5, 1, 2, 4, 6, H - .5, H]) if not simple else np.array([-.5, .4, 2, H]); ph = r.uniform(0, 6.28, 3); line = np.array([[math.sin(h * .3) * .15, h, 0] for h in hs])
    tube(wood, line, R * (1 - hs.clip(0) / H * .35), 18 if not simple else 7, 1.0, 0, 0, 1.2, lambda a, k: 1 + math.exp(-max(0, hs[k]) / .55) * (.4 + .7 * np.clip(np.cos(a * 6 + ph[0]), 0, None)) + .07 * np.sin(a * 3 + hs[k]) - (.0 if k < len(hs) - 1 else .55 + .3 * np.sin(a * 4 + ph[1])), shade=.65 + .35 * np.clip(hs / 1.5, 0, 1))
    if not simple:
        for _ in range(7): h = r.uniform(2, H - 1); a = r.uniform(0, 6.28); out = np.array([math.cos(a), .15, math.sin(a)]); L = r.uniform(.6, 2); p = np.array([math.sin(h * .3) * .15, h, 0]) + out * R * .5; tube(wood, [p, p + out * L * .5, p + out * L - UP * .2], [.07, .045, .012], 4, 1.0, .05, .5, .5, shade=.75); beard(leaf, r, p + out * (R * .5 + L * .4), norm(out * [1, 0, 1]), L * .8, r.uniform(.5, 1.3))
    if not leaf.p: beard(leaf, r, np.array([0, H * .5, R]), np.array([1., 0, 0]), .5, .5)
    return wood.done(), leaf.done()
KINDS = [
    ('giant0', lambda s: fir(1, 39, .98, 14, 5.4, .95, .06, 1.0, s, .8)), ('giant1', lambda s: fir(2, 33, .7, 10.5, 4.6, .85, .08, .95, s, .8)),
    ('fir0', lambda s: fir(3, 23, .33, 4.6, 3.5, .62, .05, .7, s, .5)), ('fir1', lambda s: fir(4, 18, .2, 7, 2.5, .6, .22, .6, s, .5)),
    ('young0', lambda s: fir(5, 7.5, .085, .5, 1.75, .36, .03, .3, s)), ('young1', lambda s: fir(6, 3.4, .045, .15, 1.0, .24, .02, .2, s)),
    ('maple0', lambda s: maple(7, 13, .42, 4.6, 5, s, 1, .95, .22)), ('maple1', lambda s: maple(18, 10, .3, 3.7, 4, s, 1, .88, -.3)),
    ('bush0', lambda s: bush(9, 2.9, 3.2, 26, ['small0', 'small1', 'island0'], s)), ('bush1', lambda s: bush(10, 1.7, 2.2, 18, ['island0', 'island1', 'small0'], s)),
    ('snag', lambda s: snag(11, 8.5, .46, s))]
def fernery(cell, w, h, quads, seed):
    r = np.random.default_rng(seed); leaf = Part()
    for j in range(quads):
        a = j / quads * math.pi + r.uniform(-.2, .2); x = np.array([math.cos(a), 0, math.sin(a)]); z = np.cross(x, UP); s = r.uniform(.9, 1.1); g = [[x * w * s * i - UP * .03 + z * k for i in (-.5, .5)] if not k_ else [x * w * s * i + UP * h * s + z * k for i in (-.5, .5)] for k_, k in ((0, 0), (1, r.uniform(-.1, .1)))]; sheet(leaf, cell, g, (UP, .75), np.array([[[.4, 0, a / 3.2, .5]] * 2, [[1, .5, a / 3.2, .5]] * 2]))
    return leaf.done()
if __name__ == '__main__':
    out = {}; blob = b''
    def keep(name, m):
        global blob
        head = {'n': len(m['p']), 'i': len(m['i']), 'at': len(blob), 'low': m['p'].min(0).round(3).tolist(), 'high': m['p'].max(0).round(3).tolist()}
        nq = np.zeros((len(m['p']), 4), 'i1'); nq[:, :3] = np.round(m['n'] * 127); wide = len(m['p']) > 65535; assert not wide, name
        for a in (m['p'].astype('<f4'), nq, m['u'].astype('<f4'), np.round(m['c'] * 255).astype('u1'), m['i'].astype('<u2')): b = a.tobytes(); blob += b + b'\0' * (-len(b) % 4)
        out[name] = head
    for name, grow in KINDS:
        for lod, simple in (('', False), ('_far', True)):
            w, l = grow(simple); keep(name + lod + '_wood', w); keep(name + lod + '_leaf', l); print(name + lod, 'wood', len(w['i']) // 3, 'leaf', len(l['i']) // 3, 'high', round(float(max(w['p'][:, 1].max(), l['p'][:, 1].max())), 1))
    keep('fern0_far', fernery('fernb', 1.0, 1.0, 3, 1)); keep('fern1_far', fernery('fernc', 1.0, 1.0, 3, 2))
    os.makedirs('public/art/forest', exist_ok=True); h = json.dumps(out).encode(); h += b' ' * (-len(h) % 4)
    open('public/art/forest/trees.bin', 'wb').write(np.uint32(len(h)).tobytes() + h + blob); print('MB', round((len(blob) + len(h)) / 1e6, 2))
