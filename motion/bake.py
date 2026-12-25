# Turns recordings of real people (CMU motion capture, art/source/cmu_mocap) into src/game/moves.json.
# Every frame is stored relative to the trunk (x right, y up the spine, z out of the back): for each arm and leg the
# directions of its three parts, and how chest and hips turn against the trunk. The game puts its own body on them.
import sys, os, json, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from bvh import load
SRC = os.path.join(HERE, '..', 'art', 'source', 'cmu_mocap')
unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
def smooth(a, w):
    k = np.exp(-.5 * (np.arange(-3 * w, 3 * w + 1) / w) ** 2); k /= k.sum(); n = 3 * w
    p = np.concatenate([np.repeat(a[:1], n, 0), a, np.repeat(a[-1:], n, 0)]); f = p.reshape(len(p), -1)
    return np.stack([np.convolve(f[:, i], k, 'valid') for i in range(f.shape[1])], 1).reshape(a.shape)
def rotvec(M):
    t = np.arccos(np.clip((np.trace(M, axis1=1, axis2=2) - 1) / 2, -1, 1)); v = np.stack([M[:, 2, 1] - M[:, 1, 2], M[:, 0, 2] - M[:, 2, 0], M[:, 1, 0] - M[:, 0, 1]], 1)
    return v * (t / np.maximum(2 * np.sin(t), 1e-6))[:, None]
def body(name):
    N, _, P, R, dt = load(os.path.join(SRC, name + '.bvh')); at = lambda n: P[:, N.index(n)]
    P = smooth(P, 2)
    hip = (at('LeftUpLeg') + at('RightUpLeg')) / 2; up = unit(at('Neck') - hip)
    x = unit(at('RightArm') - at('LeftArm')) + unit(at('RightUpLeg') - at('LeftUpLeg')); x = unit(x - up * (x * up).sum(1)[:, None]); T = np.stack([x, up, np.cross(x, up)], 2)
    local = lambda v: np.einsum('nji,nj->ni', T, v)
    out = []
    for s in ('Left', 'Right'):
        a = [at(s + 'Arm'), at(s + 'ForeArm'), at(s + 'Hand'), at(s + 'HandIndex1_end')]; l = [at(s + 'UpLeg'), at(s + 'Leg'), at(s + 'Foot'), at(s + 'ToeBase')]
        for c in (a, l): out += [local(unit(q - p)) for p, q in zip(c, c[1:])]
    F = np.diag([-1., 1, -1])
    turn = lambda n: rotvec(np.einsum('nji,njk->nik', T, R[:, N.index(n)]) @ F)
    return np.concatenate(out + [smooth(turn('Spine1'), 3), smooth(turn('Hips'), 3)], 1), T, P, N, up
def at_frames(D, f):
    f = np.clip(f, 0, len(D) - 1); i = np.floor(f).astype(int); j = np.minimum(i + 1, len(D) - 1); k = (f - i)[:, None]; return D[i] * (1 - k) + D[j] * k
def finish(C):
    C = C.copy(); C[:, :36] = unit(C[:, :36].reshape(len(C), 12, 3)).reshape(len(C), 36); return C
def mirror(C):
    M = C.copy(); M[:, :18], M[:, 18:36] = C[:, 18:36], C[:, :18]; M[:, 0:36:3] *= -1; M[:, [37, 38, 40, 41]] *= -1; return M
moves = {}
def cycle(key, name, a, b, n=32):
    """One double step that closes on itself. It begins when the right foot passes the left one, which stands.
    If only one clean step was recorded, the other is its mirror image."""
    D, T, P, N, up = body(name); fwd = P[b, 0] - P[a, 0]; fwd[1] = 0; fwd = unit(fwd)
    d = (P[:, N.index('RightFoot')] - P[:, N.index('LeftFoot')]) @ fwd
    c = [(i, d[i + 1] > d[i]) for i in range(a, min(b, len(d) - 1)) if d[i] * d[i + 1] <= 0]; print(name, c)
    up_ = [i for i, r in c if r]; u = np.arange(n) / n
    if len(up_) > 1: f0, f1 = up_[0], up_[1]; C = at_frames(D, f0 + u * (f1 - f0)); C += (D[f0] - D[f1]) * (u - .5)[:, None]
    else:
        (f0, r), (f1, _) = c[-2:]; h = n // 2; A = at_frames(D, f0 + np.arange(h) / h * (f1 - f0)); g = mirror(D[f1:f1 + 1])[0] - D[f0]
        A -= g * (np.arange(h) / h - .5)[:, None]; C = np.concatenate([A, mirror(A)] if r else [mirror(A), A])
    lean = np.degrees(np.arctan2(up[f0:f1] @ fwd, up[f0:f1, 1])).mean()
    print(key, 'frames', f0, f1, 'seconds', round((f1 - f0) / 120, 2), 'lean', round(lean, 1), 'gap', np.abs(D[f0] - D[f1]).max().round(2)); moves[key] = finish(C)
def once(key, name, a, b, n, by_turn=False):
    D, T, P, N, up = body(name); f = np.linspace(a, b, n)
    if by_turn:
        fwd = P[b, 0] - P[a, 0]; fwd[1] = 0; fwd = unit(fwd) * (1 if by_turn > 0 else -1)
        g = np.arange(a, b + 1); t = np.unwrap(np.arctan2(up[g] @ fwd, up[g, 1])); t = np.maximum.accumulate(t); t += np.linspace(0, .15, len(t)); t = (t - t[0]) / (t[-1] - t[0]); f = np.interp(np.linspace(0, 1, n), t, g)
    print(key, f.round().astype(int)[::4]); moves[key] = finish(at_frames(D, f))
cycle('runA', '127_35', 170, 235); cycle('runB', '49_04', 20, 118)
once('jump', '127_25', 58, 136, 20); once('leap', '49_04', 148, 222, 20)
once('roll', '128_11', 40, 222, 40, 1); once('back', '88_01', 44, 100, 24); once('side', '90_08', 196, 254, 24); once('slide', '128_09', 100, 166, 16)
json.dump({k: [[int(round(x * 1000)) for x in r] for r in v] for k, v in moves.items()}, open(os.path.join(HERE, '..', 'src', 'game', 'moves.json'), 'w'), separators=(',', ':'))
print(os.path.getsize(os.path.join(HERE, '..', 'src', 'game', 'moves.json')) / 1e3, 'kB')
