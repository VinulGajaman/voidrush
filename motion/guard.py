# Whole-body recordings for the guard: src/game/guard.json. Everything is seen from the way he runs: x right, y up, z back.
# One moment: for the left and then the right side the directions of upper arm, forearm, hand, thigh, shin, foot (7 numbers a side would
# not be enough to bend toes; those follow from the ground); then chest and hips as two arrows each (up, right); then the height of
# the hips and the way gone forward, in leg lengths.
import os, sys, json, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from bvh import load
SRC = os.path.join(HERE, '..', 'art', 'source', 'cmu_mocap'); unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
def smooth(a, w):
    k = np.exp(-.5 * (np.arange(-3 * w, 3 * w + 1) / w) ** 2); k /= k.sum(); n = 3 * w; p = np.concatenate([np.repeat(a[:1], n, 0), a, np.repeat(a[-1:], n, 0)]); f = p.reshape(len(p), -1)
    return np.stack([np.convolve(f[:, i], k, 'valid') for i in range(f.shape[1])], 1).reshape(a.shape)
def body(name, a, b, way=None):
    """`way`: frames between which he goes straight ahead; without it, where the hips look in the middle."""
    N, _, P, R, dt = load(os.path.join(SRC, name + '.bvh')); at = lambda n: P[:, N.index(n)]; P = smooth(P, 2)
    if way: f = P[way[1], 0] - P[way[0], 0]
    else: x = at('RightUpLeg')[a:b].mean(0) - at('LeftUpLeg')[a:b].mean(0); f = np.cross([0, 1, 0], x)
    f = f * [1, 0, 1]; f = unit(f); r = np.cross(f, [0, 1, 0]); M = np.stack([r, [0, 1, 0], -f]); go = lambda v: v @ M.T
    leg = np.linalg.norm(P[5, N.index('LeftUpLeg')] - P[5, N.index('LeftLeg')]) + np.linalg.norm(P[5, N.index('LeftLeg')] - P[5, N.index('LeftFoot')])
    out = []
    for s in ('Left', 'Right'):
        for c in ([s + 'Arm', s + 'ForeArm', s + 'Hand', s + 'HandIndex1_end'], [s + 'UpLeg', s + 'Leg', s + 'Foot', s + 'ToeBase']): out += [go(unit(at(q) - at(p))) for p, q in zip(c, c[1:])]
    hip = (at('LeftUpLeg') + at('RightUpLeg')) / 2
    cu = unit(at('Neck') - at('Spine')); cr = at('RightArm') - at('LeftArm'); cr = unit(cr - cu * (cr * cu).sum(1)[:, None])
    pr = unit(at('RightUpLeg') - at('LeftUpLeg')); pu = at('Spine') - hip; pu = unit(pu - pr * (pu * pr).sum(1)[:, None])
    out += [go(cu), go(cr), go(pu), go(pr)]; low = np.minimum(at('LeftToeBase')[:, 1], at('RightToeBase')[:, 1]); floor = np.percentile(low[a:b], 4)
    return np.concatenate(out + [((hip[:, 1] - floor) / leg)[:, None], (hip @ f / leg)[:, None]], 1)
def at_frames(D, f): i = np.floor(f).astype(int); j = np.minimum(i + 1, len(D) - 1); k = (f - i)[:, None]; return D[i] * (1 - k) + D[j] * k
clips = {}
def tidy(C): C = C.copy(); C[:, :48] = unit(C[:, :48].reshape(len(C), 16, 3)).reshape(len(C), 48); return C
def once(key, name, a, b, rate, way=None):
    """`rate` pictures a second."""
    D = body(name, a, b, way); n = int(round((b - a) / 120 * rate)) + 1; C = tidy(at_frames(D, np.linspace(a, b, n))); C[:, 49] -= C[0, 49]; clips[key] = dict(time=(b - a) / 120, frames=C)
    print(key, n, 'pictures', round((b - a) / 120, 2), 's; hips', C[:, 48].min().round(2), C[:, 48].max().round(2), 'way', C[-1, 49].round(2))
def mirror(C):
    M = C.copy(); M[:, :18], M[:, 18:36] = C[:, 18:36], C[:, :18]; M[:, 0:36:3] *= -1
    for u in (36, 42): M[:, u] *= -1; M[:, u + 4] *= -1; M[:, u + 5] *= -1
    return M
def cycle(key, name, a, b, n=32):
    """One double step that closes on itself, from the moment the right foot passes the left one, which stands."""
    D = body(name, a, b, (a, b)); N, _, P, R, dt = load(os.path.join(SRC, name + '.bvh')); f = P[b, 0] - P[a, 0]; f[1] = 0; f = unit(f); d = smooth((P[:, N.index('RightFoot')] - P[:, N.index('LeftFoot')])[:, None] @ f, 2)
    c = [(i, d[i + 1] > d[i]) for i in range(a, b) if d[i] * d[i + 1] <= 0]; print(key, c); up = [i for i, r in c if r]; u = np.arange(n) / n
    if len(up) > 1: f0, f1 = up[-2], up[-1]; C = at_frames(D, f0 + u * (f1 - f0)); C[:, :49] += ((D[f0] - D[f1]) * (u - .5)[:, None])[:, :49]
    else:
        (f0, r), (f1, _) = c[-2:]; h = n // 2; A = at_frames(D, f0 + np.arange(h) / h * (f1 - f0)); g = mirror(D[f1:f1 + 1])[0] - D[f0]; g[49] = 0; A -= g * (np.arange(h) / h - .5)[:, None]; C = np.concatenate([A, mirror(A)] if r else [mirror(A), A])
    # Both sides alike: a trained runner. A third of the difference stays, because nobody is a mirror.
    H = np.roll(mirror(C), n // 2, 0); C = .67 * C + .33 * H; C[:, 49] = 0; clips[key] = dict(time=(f1 - f0) / 120, frames=tidy(C))
cycle('driveA', '127_06', 60, 173); cycle('driveB', '104_54', 150, 249); cycle('driveC', '16_55', 90, 181)
once('start', '104_54', 16, 246, 40, (120, 246)); once('point', '14_24', 889, 1066, 30); once('leapA', '49_04', 142, 240, 40, (120, 250)); once('leapB', '127_25', 48, 150, 40, (20, 180))
out = {k: dict(time=round(c['time'], 3), frames=[[int(round(x * 1000)) for x in r] for r in c['frames']]) for k, c in clips.items()}
F = os.path.join(HERE, '..', 'src', 'game', 'guard.json'); json.dump(out, open(F, 'w'), separators=(',', ':')); print(os.path.getsize(F) / 1e3, 'kB')
