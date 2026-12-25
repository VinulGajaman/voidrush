# The sounds of the forest: birds, running and falling water, crickets, an owl, steps on soft ground. Written to public/art/forest/forest.ogg,
# with the places in src/forest/sounds.json. Run: python -I sound/forest.py   (needs numpy, scipy and ffmpeg)
import json, os, subprocess, numpy as np
from scipy.signal import butter, resample, sosfiltfilt, stft, istft
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); SRC = os.path.join(ROOT, 'art', 'source'); R = 44100
def load(path, a=0, long=None):
    cut = ['-ss', str(a)] + (['-t', str(long)] if long else [])
    raw = subprocess.run(['ffmpeg', '-v', 'error', *cut, '-i', os.path.join(SRC, path), '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)
def band(x, lo, hi): return sosfiltfilt(butter(2, [lo, hi], 'band', fs=R, output='sos'), x)
out, place, at = [np.zeros(R // 10)], {}, R // 10
def put(name, x):
    global at
    place.setdefault(name, []).append([round(at / R, 4), round(len(x) / R, 4)]); out.extend([x, np.zeros(R // 20)]); at += len(x) + R // 20
def loop(name, x, loud, k=R):
    y = x[:-k].copy(); t = np.linspace(0, np.pi / 2, k); y[:k] = y[:k] * np.sin(t) + x[-k:] * np.cos(t); put(name, np.tanh(y * loud / np.sqrt((y ** 2).mean())))
def level(x, loud): w = min(len(x), R // 20); return np.tanh(1.1 * x * loud / np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'same').max())) / 1.1
# Birds near a park road: the hum of the road is below them, and what is left of it between the calls is taken away.
x = band(load('sound_forest/park_ambience_birds.wav', 180, 28), 1500, 9000); f, t, s = stft(x, R, nperseg=2048); m = np.abs(s); low = np.percentile(m, 35, axis=1, keepdims=True)
x = istft(s * np.clip((m - 1.7 * low) / (m + 1e-12), .06, 1), R, nperseg=2048)[1]; loop('birds', x[R // 4:R // 4 + 27 * R], .045)
river = load('sound_forest/park_ambience_river.wav', 100, 26); loop('river', band(river, 140, 7000)[R:R * 10], .1)
# A waterfall is the same water, more of it and heavier: slower copies over each other and a deep rumble under them.
def slower(a, k, n): y = river[int(a * R):int(a * R) + int(n * k) + 2]; return np.interp(np.arange(n) * k, np.arange(len(y)), y)
n = 9 * R; y = 1.0 * slower(1, .55, n) + .8 * slower(9, .72, n) + .7 * slower(4, 1, n); d = np.random.default_rng(4); deep = band(d.standard_normal(n), 35, 150); y = band(y, 60, 5200) / y.std() + .9 * deep / deep.std(); loop('fall', y, .11)
# Single calls. Each is one group of notes from the recording.
x = band(load('sound_forest/birds-isaiah658_0.ogg'), 900, 11000); e = np.sqrt(np.convolve(x ** 2, np.ones(R // 50) / (R // 50), 'same')); on = e > e.max() * .05; i = 0; calls = []
while i < len(x):
    if on[i]:
        j = i
        while j < len(x) and on[j:j + R // 3].any(): j += R // 20
        if j - i > R // 6: calls.append((e[i:j].max(), i, j))
        i = j
    i += R // 100
for _, i, j in sorted(sorted(calls, reverse=True)[:6], key=lambda c: c[1]): y = x[max(0, i - 800):min(len(x), j + 2500, i + int(2.6 * R))].copy(); k = min(len(y) // 3, 5000); y[:300] *= np.linspace(0, 1, 300); y[-k:] *= np.linspace(1, 0, k); put('call', level(y, .13))
# Crickets: groups of three short trills, many of them, each at its own pace.
n = 9 * R; y = np.zeros(n)
for c in range(7):
    pitch, gap, loud, s = d.uniform(3900, 4900), d.uniform(.55, 1.1), d.uniform(.2, 1) ** 2, d.uniform(0, 1)
    while s < 8.6:
        for q in range(3): k = int(.019 * R); u = np.arange(k) / R; i = int((s + q * .031) * R); y[i:i + k] += loud * np.sin(2 * np.pi * pitch * u) * np.hanning(k)
        s += gap * d.uniform(.93, 1.07)
loop('crickets', band(y + .012 * d.standard_normal(n), 2500, 7000), .022)
# An owl, far away: one long note, a pause, and a shaking one.
def hoot(long, f0, shake): t = np.arange(int(long * R)) / R; f = f0 * (1 + .035 * np.sin(np.pi * t / long)) ; a = np.sin(np.pi * np.clip(t / long, 0, 1)) ** .7 * (1 - shake * .5 * (1 + np.sin(2 * np.pi * 13 * t))); p = 2 * np.pi * np.cumsum(f) / R; return a * (np.sin(p) + .12 * np.sin(2 * p) + .05 * band(d.standard_normal(len(t) + 400), 250, 900)[200:200 + len(t)])
y = np.concatenate([hoot(.75, 372, 0), np.zeros(int(1.5 * R)), hoot(.14, 372, 0), np.zeros(int(.16 * R)), hoot(1.5, 380, .75)]); put('owl', level(np.pad(y, 500), .12))
# Steps on earth, moss and needles: soft, with a little rustle.
for i in range(9):
    g = band(load(f'sound_footsteps/footsteps/grass/{i}.ogg'), 60, 3800); b = band(load(f'sound_footsteps/footsteps/boots/{i}.ogg'), 45, 420); n = max(len(g), len(b)); y = np.pad(g / np.abs(g).max(), (0, n - len(g))) * .55 + np.pad(b / np.abs(b).max(), (0, n - len(b)))
    e = np.sqrt(np.convolve(y ** 2, np.ones(441) / 441, 'same')); o = np.nonzero(e > e.max() * .05)[0]; y = y[max(0, o[0] - 60):o[-1] + 2000]; k = min(len(y) // 2, 3000); y[:40] *= np.linspace(0, 1, 40); y[-k:] *= np.linspace(1, 0, k) ** 2; put('soil', level(y, .15))
# Leaves that brush past or are pushed aside.
for i in (1, 4, 6): g = band(load(f'sound_footsteps/footsteps/grass/{i}.ogg'), 700, 7000); y = np.interp(np.arange(int(len(g) * 1.5)) / 1.5, np.arange(len(g)), g); k = len(y) // 2; y[-k:] *= np.linspace(1, 0, k); put('leaves', level(y, .09))
wav = np.concatenate(out).astype(np.float32)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-map_metadata', '-1', '-q:a', '4', os.path.join(ROOT, 'public', 'art', 'forest', 'forest.ogg')], input=wav.tobytes(), check=True)
json.dump(place, open(os.path.join(ROOT, 'src', 'forest', 'sounds.json'), 'w'), separators=(',', ':')); print({k: [round(b, 2) for _, b in v] for k, v in place.items()}, round(len(wav) / R, 1), 's')
