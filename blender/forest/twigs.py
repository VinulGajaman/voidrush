"""Draws the maple twigs of the forest leaf by leaf: a stalk, side twigs, and on them leaves with lobes, veins and stalks of their own, which lie over
each other and shade each other. Puts them into art/forest/leaves_*.png (cells of small0, small1, island0, island1). Run: python blender/forest/twigs.py"""
import cv2, math, numpy as np
from multiprocessing import Pool
from PIL import Image

N, UPS = 512, 3; n = N * UPS; rng = np.random.default_rng(23); L = 384


def leaf(seed):
    """One leaf from above, pointing up: shape, brightness, which vein is near, and the bend of its surface."""
    r = np.random.default_rng(seed); lobes = [(0, 1.0), (.62, .93), (-.62, .93), (1.25, .74), (-1.25, .74), (1.95, .5), (-1.95, .5)]
    base = np.array([L / 2, L * .74]); size = L * .60; ends = []; around = np.linspace(-2.75, 2.75, 720); reach = np.full(720, .0)
    for a, long in sorted(lobes):
        a += r.normal(0, .035); long *= r.uniform(.94, 1.05); ends.append((np.array([math.sin(a), -math.cos(a)]), long)); off = np.abs(around - a)
        # A lobe is widest in its middle and has a few coarse teeth; between two lobes the leaf still reaches more than half as far.
        d = off / (.40 if long > .6 else .46); lobe = long * (1 - .46 * np.clip(d, 0, 1) ** .8) * np.clip(2.1 - d, 0, 1); teeth = np.abs(((d * 2.6 + .5) % 1) - .5) * 2; reach = np.maximum(reach, lobe * (1 + .085 * teeth * np.clip(d * 4, 0, 1)))
    reach = np.maximum(reach, .10) * (1 + .012 * r.normal(0, 1, 720)); pts = [base + size * q * np.array([math.sin(a), -math.cos(a)]) for a, q in zip(around, reach)] + [base + np.array([0, L * .012])]
    m = np.zeros((L, L), 'u1'); cv2.fillPoly(m, [np.round(np.array(pts) * 16).astype('i4')], 255, cv2.LINE_AA, 4); m = cv2.GaussianBlur(m, (0, 0), 1.1).astype('f4') / 255
    veins, fine = np.zeros((L, L), 'f4'), np.zeros((L, L), 'f4'); to = lambda p: tuple(np.round(p * 16).astype(int).tolist())
    for tip, long in ends:
        end = base + size * long * .97 * tip; cv2.line(veins, to(base), to(end), 1.0, 3, cv2.LINE_AA, 4); side = np.array([tip[1], -tip[0]])
        for q in np.arange(.22, .9, .095):
            p = base + size * long * q * tip
            for s in (-1, 1): cv2.line(fine, to(p), to(p + size * long * (.30 * (1 - q) + .05) * (tip * .85 + side * s * .75)), 1.0, 1, cv2.LINE_AA, 4)
    v = np.maximum(cv2.GaussianBlur(veins, (0, 0), 1.3) * 1.5, cv2.GaussianBlur(fine, (0, 0), .8) * .8).clip(0, 1)
    # Between the veins the leaf is a little arched, and as a whole it hangs down to its sides.
    arch = cv2.GaussianBlur(np.maximum(veins, fine * .7), (0, 0), 7); arch = arch / arch.max(); y, x = np.mgrid[0:L, 0:L] / L - .5; high = -arch * 9 - (np.abs(x) ** 1.6) * 95 + cv2.GaussianBlur(r.normal(0, 1, (L, L)).astype('f4'), (0, 0), 16) * 60
    gy, gx = np.gradient(high.astype('f4')); spots = cv2.GaussianBlur(r.normal(0, 1, (L, L)).astype('f4'), (0, 0), 9); spots /= spots.std(); return dict(m=m, v=v, gx=gx, gy=gy, spots=spots)


LEAVES = [leaf(s) for s in range(6)]


def spray(seed, count, wide, fresh):
    r = np.random.default_rng(seed); col, alp, nor, ao = np.zeros((n, n, 3), 'f4'), np.zeros((n, n), 'f4'), np.zeros((n, n, 2), 'f4'), np.ones((n, n), 'f4'); todo, sticks = [], []
    def twig(p, a, long, rad, depth):
        steps = 9; q = np.array(p, 'f8'); line = [q.copy()]; bend = r.normal(0, .045) + (.03 if a < 0 else -.03) * (depth > 0)
        for k in range(steps): a += bend + r.normal(0, .035); q = q + np.array([math.sin(a), -math.cos(a)]) * long / steps; line.append(q.copy())
        sticks.append((line, rad, depth)); pairs = max(2, round(long / (n * .085)))
        for k in range(1, pairs + 1):
            f = k / pairs; at = np.array([np.interp(f * steps, range(steps + 1), [l[i] for l in line]) for i in (0, 1)])
            for s in (-1, 1):
                if depth == 0 and f < .84 and r.random() < .9: twig(at, a + s * r.uniform(.72, 1.12), long * (.62 - .36 * f) * wide * r.uniform(.8, 1.2), rad * .6, 1)
                elif depth or f > .3: todo.append((at, a + s * r.uniform(.45, 1.25) * (1 - .35 * f), depth))
        todo.append((line[-1], a + r.normal(0, .15), depth))
    twig((n * .5, n * .995), r.normal(0, .06), n * .80, n * .0062, 0)
    r.shuffle(todo); todo = todo[:count]; todo.sort(key=lambda t: t[2] * .3 + r.random()); plan = []
    for at, a, depth in todo: size = n * r.uniform(.125, .19) * (.86 if depth else 1); stalk = size * r.uniform(.24, .42); plan.append([np.array(at), at + np.array([math.sin(a), -math.cos(a)]) * stalk, a, size])
    # Nothing may be cut off by the border of the picture: the whole twig is moved and made as large as fits.
    edge = np.array([[e + np.array([math.sin(a), -math.cos(a)]) * s * .5 + k * s * .62 for k in (-1, 1)] for _, e, a, s in plan]).reshape(-1, 2); low, high = edge.min(0), edge.max(0); high[1] = max(high[1], n * .995); k = min((n * .985) / (high - low).max(), 1.15); shift = np.array([n * .5 - (low[0] + high[0]) / 2 * k, n * .995 - high[1] * k]); fit = lambda q: np.asarray(q) * k + shift
    sticks = [([fit(q) for q in line], rad * k, d) for line, rad, d in sticks]; plan = [(fit(p), fit(e), a, s * k) for p, e, a, s in plan]
    for line, rad, depth in sorted(sticks, key=lambda s: s[2]):
        for k in range(len(line) - 1):
            w = max(2, int(2 * rad * (1 - .55 * k / len(line)))); a, b = (tuple(np.round(p * 16).astype(int).tolist()) for p in (line[k], line[k + 1])); shape = np.zeros((n, n), 'u1'); cv2.line(shape, a, b, 255, w, cv2.LINE_AA, 4); s = shape.astype('f4') / 255; y0, y1 = max(0, int(min(line[k][1], line[k + 1][1])) - 9), int(max(line[k][1], line[k + 1][1])) + 9; s = s[y0:y1]
            col[y0:y1] = col[y0:y1] * (1 - s[..., None]) + np.array([.085, .052, .03]) * r.uniform(.8, 1.2) * s[..., None]; alp[y0:y1] = np.maximum(alp[y0:y1], s)
    for at, end, a, size in plan:
        d = LEAVES[r.integers(len(LEAVES))]; tilt = r.uniform(.58, 1.0); lean = r.uniform(-.5, .5)
        cv2.line(col, *(tuple(np.round(p * 16).astype(int).tolist()) for p in (at, end)), (.13, .10, .035), 3, cv2.LINE_AA, 4); cv2.line(alp, *(tuple(np.round(p * 16).astype(int).tolist()) for p in (at, end)), 1.0, 3, cv2.LINE_AA, 4)
        # The leaf is put down turned, and narrower where it is seen at a slant.
        c, s = math.cos(a), math.sin(a); k_ = size / (L * .60); M = np.array([[c * k_ * tilt, -s * k_, 0], [s * k_ * tilt, c * k_, 0]]); M[:, 2] = end - M[:, :2] @ np.array([L / 2, L * .74])
        box = int(size * 1.5); x0, y0 = int(end[0] - box), int(end[1] - box); X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(n, x0 + 2 * box), min(n, y0 + 2 * box)
        if X1 - X0 < 8 or Y1 - Y0 < 8: continue
        M[:, 2] -= [X0, Y0]; get = lambda im: cv2.warpAffine(im, M, (X1 - X0, Y1 - Y0), flags=cv2.INTER_AREA if k_ < .5 else cv2.INTER_LINEAR); m = get(d['m']); v = get(d['v']); gx, gy, sp = get(d['gx']), get(d['gy']), get(d['spots']); view = np.s_[Y0:Y1, X0:X1]
        # It throws a soft shadow on what already lies below it.
        under = cv2.GaussianBlur(np.roll(m, (int(size * .05), int(size * .02)), (0, 1)), (0, 0), size * .075); ao[view] *= 1 - .7 * under * (1 - m); ao[view] = ao[view] * (1 - m) + m
        tone = r.uniform(.6, 1.42); young = r.random() < fresh; base = np.array([.088, .142, .034] if not young else [.135, .185, .042]) * tone; base = base * (1 + r.normal(0, .07, 3)); yellow = np.array([.21, .17, .035]); age = max(0, r.normal(-.1, .17))
        c3 = base * (1 + .11 * sp[..., None]) * (1 - .15 * np.clip(np.hypot(gx, gy), 0, 1)[..., None]); c3 = c3 * (1 - age) + yellow * tone * age; c3 = c3 * (1 - .52 * v[..., None]) + np.array([.17, .215, .085]) * tone * .52 * v[..., None]
        col[view] = col[view] * (1 - m[..., None]) + np.clip(c3, .004, 1) * m[..., None]; alp[view] = np.maximum(alp[view], m)
        g = np.stack([-(gx * c - gy * s) * 1.1 + lean * c + (1 - tilt) * .5 * r.choice([-1, 1]), (gx * s + gy * c) * 1.1 - lean * s + r.normal(0, .14)], -1); nor[view] = nor[view] * (1 - m[..., None]) + g * m[..., None]
    small = lambda x: x.reshape(N, UPS, N, UPS, -1).mean((1, 3)); A = small(alp)[..., 0]; w = np.maximum(A, 1e-3)[..., None]; c = small(col * alp[..., None]) / w; g = small(nor * alp[..., None]) / w; o = (small(ao * alp) / w)[..., 0]
    z = 1 / np.sqrt(1 + (g ** 2).sum(-1)); return c, A, g * z[..., None], o


def spread(c, a):
    """Colour runs on under the border, so that no dark edge shows in small sizes."""
    out, have = c * (a[..., None] > .35), (a > .35).astype('f4')
    for _ in range(48): b, h = cv2.blur(out, (3, 3)), cv2.blur(have, (3, 3)); new = (have == 0) & (h > 0); out[new] = b[new] / h[new][:, None]; have[new] = 1
    mean = c[a > .5].mean(0); out[have == 0] = mean; return out


if __name__ == '__main__':
    srgb = lambda v: np.where(v <= .0031308, v * 12.92, 1.055 * np.clip(v, 1e-6, None) ** (1 / 2.4) - .055); byte = lambda v: (np.clip(v, 0, 1) * 255 + .5).astype('u1')
    color, normal = np.array(Image.open('art/forest/leaves_color.png')), np.array(Image.open('art/forest/leaves_normal.png'))
    with Pool(4) as pool: done = pool.starmap(spray, [(1, 78, 1.0, .18), (2, 66, .9, .3), (5, 84, 1.05, .12), (4, 70, 1.0, .4)])
    for j, (c, a, g, o) in enumerate(done):
        c = spread(c, a); view = np.s_[1024:1536, 512 * j:512 * j + 512]; edge = np.ones((N, N), 'f4'); edge[:3] = edge[:, :3] = edge[:, -3:] = 0
        color[view] = np.dstack([byte(srgb(c)), byte(a * edge)]); normal[view] = np.dstack([byte(spread(g, a) * .5 + .5), byte(o * .62 + .38 * (np.linspace(1, .5, N)[:, None]) )]); print('twig', j, 'covers', round(float(a.mean()), 2), 'mean colour', np.round(c[a > .5].mean(0), 3))
    Image.fromarray(color).save('art/forest/leaves_color.png'); Image.fromarray(normal).save('art/forest/leaves_normal.png')
