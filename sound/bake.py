# Cuts, softens and levels the recorded sounds and puts them into public/art/sounds.ogg, with the places in src/game/sounds.json.
# Run: python -I sound/bake.py   (needs numpy, scipy and ffmpeg)
import json, os, subprocess, numpy as np
from scipy.signal import butter, sosfiltfilt
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); SRC = os.path.join(ROOT, 'art', 'source'); R = 44100
B, G, H, F = 'sound_breaking/bfh1_', 'sound_breaking/bfh1_glass_', 'sound_100/', 'sound_footsteps/footsteps/'
# name: files, loudness (rms of the loudest 50 ms), highest frequency that stays: soft sounds tire the ear less.
SETS = {
    'step': ([F + f'boots/{i}.ogg' for i in range(9)], .16, 5200), 'grit': ([F + f'gravel/{i}.ogg' for i in range(9)], .08, 6000),
    'steel': ([F + f'metal/{i}.ogg' for i in (0, 2, 4, 5, 6, 7)], .13, 5000), 'puddle': ([F + f'water/{i}.ogg' for i in range(5)], .13, 6500),
    'splash': ([f'sound_water/splash_{i:02d}.ogg' for i in (1, 3, 5, 7)], .13, 6500), 'mud': ([f'sound_water/slime_{i:02d}.ogg' for i in (2, 5, 8, 11)], .11, 4200),
    'land': ([B + 'hit_02.ogg', B + 'hit_07.ogg', B + 'wood_hit_02.ogg', H + 'slam_03.ogg'], .22, 3200), 'body': ([B + 'hit_06.ogg', B + 'wood_hit_03.ogg'], .18, 2800),
    'hand': ([B + 'wood_hit_01.ogg', B + 'hit_08.ogg', H + 'hit_04.ogg'], .13, 3600), 'pipe': ([H + 'metal_01.ogg', H + 'metal_03.ogg', H + 'metal_05.ogg'], .11, 3800),
    'glass': (['sound_glass/glass_breaking.wav'], .24, 9500), 'shards': ([G + f'falling_{i:02d}.ogg' for i in (1, 2, 3, 4)], .07, 8500), 'whoosh': (['sound_wind/wind/Wind3.ogg'], .12, 3000),
    'wings': (['sound_wind/wind/Wind2.ogg'], .12, 3000),
    # The car: its doors, its starter button, metal that is crushed, scraped and thrown about.
    'latch': ([H + 'door_open.ogg', H + 'switch_01.ogg'], .12, 5000), 'door': ([H + 'slam_01.ogg', H + 'slam_05.ogg'], .24, 2600), 'button': ([H + 'switch_02.ogg'], .1, 5000),
    'crash': ([B + 'metal_hit_01.ogg', B + 'metal_hit_03.ogg', B + 'metal_hit_05.ogg', B + 'metal_falling_02.ogg'], .3, 5200), 'debris': ([B + 'metal_falling_01.ogg', B + 'metal_falling_03.ogg', B + 'metal_falling_04.ogg'], .12, 5600),
    # The guard's voice, made by sound/voice.py.
    'hey': (['voice/hey.wav'], .3, 6000), 'stop': (['voice/stop.wav'], .3, 6000),
}
RAIN = 'sound_rain/files/2.ogg'
def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, path), '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)
out, place, at = [np.zeros(R // 10)], {}, R // 10
for name, (files, loud, top) in SETS.items():
    place[name] = []
    for f in files:
        x = load(f); x = sosfiltfilt(butter(2, [38, top], 'band', fs=R, output='sos'), np.pad(x, 2000))[1500:]
        e = np.sqrt(np.convolve(x ** 2, np.ones(441) / 441, 'same')); on = np.nonzero(e > e.max() * .04)[0]
        x = x[max(0, on[0] - 60): on[-1] + 2600]; n = len(x)
        x[:50] *= np.linspace(0, 1, 50); k = min(n // 2, 4000); x[-k:] *= np.linspace(1, 0, k) ** 2
        w = min(n, R // 20); x *= loud / np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'same').max())
        x = np.tanh(x * 1.1) / 1.1
        place[name].append([round(at / R, 4), round(n / R, 4)]); out += [x, np.zeros(R // 20)]; at += n + R // 20
# Wind that can go round and round: its end is faded over its beginning.
x = load('sound_wind/wind/Wind.ogg'); x = sosfiltfilt(butter(2, [90, 2600], 'band', fs=R, output='sos'), x)[R // 3: -R // 2]; k = R
loop = x[:-k].copy(); t = np.linspace(0, np.pi / 2, k); loop[:k] = loop[:k] * np.sin(t) + x[-k:] * np.cos(t); loop *= .1 / np.sqrt((loop ** 2).mean())
place['wind'] = [[round(at / R, 4), round(len(loop) / R, 4)]]; out.append(np.tanh(loop)); at += len(loop); out.append(np.zeros(R // 20))
# Rain that can go on for ever, and one long roll of thunder, near and far.
def round_and_round(name, x, loud):
    global at
    k = R; loop = x[:-k].copy(); t = np.linspace(0, np.pi / 2, k); loop[:k] = loop[:k] * np.sin(t) + x[-k:] * np.cos(t); loop *= loud / np.sqrt((loop ** 2).mean())
    place[name] = [[round(at / R, 4), round(len(loop) / R, 4)]]; out.append(np.tanh(loop)); at += len(loop); out.append(np.zeros(R // 20)); at += R // 20
at += R // 20
x = load(RAIN); round_and_round('rain', sosfiltfilt(butter(2, [120, 7500], 'band', fs=R, output='sos'), x)[R: R * 13], .1)
x = load('sound_thunder/rain-thunder.ogg'); x = sosfiltfilt(butter(2, [32, 3200], 'band', fs=R, output='sos'), x)[int(R * 21.2): int(R * 32.2)]
x[:R // 50] *= np.linspace(0, 1, R // 50); x[-4 * R:] *= np.linspace(1, 0, 4 * R) ** 1.5; w = R // 5; x *= .3 / np.sqrt(np.convolve(x ** 2, np.ones(w) / w, 'same').max()); x = np.tanh(x * 1.1) / 1.1
place['thunder'] = [[round(at / R, 4), round(len(x) / R, 4)]]; out.append(x); at += len(x); out.append(np.zeros(R // 20))
at += R // 20
x = load('sound_tyre/squeal.wav'); x = sosfiltfilt(butter(2, [260, 5200], 'band', fs=R, output='sos'), x); k = min(R // 4, len(x) // 5)
loop = x[:-k].copy(); t = np.linspace(0, np.pi / 2, k); loop[:k] = loop[:k] * np.sin(t) + x[-k:] * np.cos(t); loop *= .1 / np.sqrt((loop ** 2).mean())
place['squeal'] = [[round(at / R, 4), round(len(loop) / R, 4)]]; out.append(np.tanh(loop)); at += len(loop); out.append(np.zeros(R // 20)); at += R // 20
# The engine is worked out: eight cylinders push hot gas into their pipes, four of them into each main pipe, and every pipe throws part of it
# back from its open end. Each loop holds a whole number of rounds and everything in it wraps round, so it has no seam.
rnd, C = np.random.default_rng(8), 520.0
def engine(rpm):
    cycle = 120 / rpm * R; rounds = max(4, round(2.4 * R / cycle)); n = round(cycle * rounds); y = np.zeros(n); f = np.fft.rfftfreq(n, 1 / R); w = 2j * np.pi * f
    # Flat crank: the banks fire in turn, evenly. No two cylinders and no two rounds are quite alike.
    own, late, hard = 1 + .13 * rnd.standard_normal(8), 2.2 * rnd.standard_normal(8), rpm / 8000
    for bank in (0, 1):
        g = np.zeros(n)
        for c in range(8):
            if c % 2 != bank: continue
            for r in range(rounds):
                start = (r + c / 8) * cycle + (late[c] + 1.2 * rnd.standard_normal()) * cycle / 720; m = int(cycle * .3); a = np.arange(m) / (cycle / 720)
                p = (1 - np.exp(-a / 5)) * np.exp(-a / 34) - .32 * np.exp(-((a - 95) / 34) ** 2); hiss = rnd.standard_normal(m) * np.exp(-a / 40) * (.16 + .3 * hard)
                np.add.at(g, (int(start) + np.arange(m)) % n, own[c] * (1 + .07 * rnd.standard_normal()) * (p + hiss))
        # The pipes: a short one for each cylinder, a long one for the bank. High notes are lost on every way back.
        s = np.fft.rfft(g)
        for length, back, soft in ((.42 + .03 * bank, .5, 2600), (1.75 + .16 * bank, .62, 1100)):
            loss = 1 / (1 + f / soft); s = s * (1 - .25 * loss) / (1 + back * loss * np.exp(-w * 2 * length / C))
        y += np.fft.irfft(s * (w / (w + 2 * np.pi * 150)), n)
    y = y / np.sqrt((y ** 2).mean()); y = np.tanh(y * (.55 + .5 * hard))
    s = np.fft.rfft(y); body = 1 + 1.3 * np.exp(-((f - 115) / 55) ** 2) + .7 * np.exp(-((f - 420) / 150) ** 2); s *= body * (f / (f + 38)) / np.sqrt(1 + (f / (1500 + 2300 * hard)) ** 4); y = np.fft.irfft(s, n)
    return y * .16 / np.sqrt((y ** 2).mean())
# A real crash is not one bang: it is a dull blow, steel that folds in hundreds of small cracks within half a second, and parts that rain down after it.
# A window is the same with glass. Both are put together from many short pieces of recordings, each with its own pitch, time and strength.
def pitched(x, k): n = int(len(x) / k); return np.interp(np.arange(n) * k, np.arange(len(x)), x)
def band(x, lo, hi): return sosfiltfilt(butter(2, [lo, hi], 'band', fs=R, output='sos'), x)
def grains(y, sources, many, when, long, pitch, gain, dice):
    for _ in range(many):
        s = sources[dice.integers(len(sources))]; k = dice.uniform(*pitch); n = int(dice.uniform(*long) * R); a = dice.integers(0, max(1, len(s) - int(n * k) - 1)); p = pitched(s[a:a + int(n * k)], k); n = len(p)
        if n < 80: continue
        p = p / (np.abs(p).max() + 1e-6) * np.minimum(1, np.arange(n) / 40) * np.exp(-np.arange(n) / n * 4); t = when(dice); i = int(t * R)
        if i + n < len(y): y[i:i + n] += p * gain(t) * dice.uniform(.35, 1)
def blow(n, hi, lo, fall, dice):
    t = np.arange(n) / R; f = lo + (hi - lo) * np.exp(-t / .045); y = np.sin(2 * np.pi * np.cumsum(f) / R) * np.exp(-t / fall); c = dice.standard_normal(n) * np.exp(-t / .012); return np.tanh(y * 2.2) + .8 * band(c, 90, 2600)
def finish(name, y, loud, top, low=34):
    global at
    y = band(np.pad(y, 2000), low, top)[2000:-2000]; w = R // 20; y *= loud / np.sqrt(np.convolve(y ** 2, np.ones(w) / w, 'same').max()); y = np.tanh(y * 1.25) / 1.25; k = R // 3; y[-k:] *= np.linspace(1, 0, k) ** 2
    place.setdefault(name, []).append([round(at / R, 4), round(len(y) / R, 4)]); out.append(y); out.append(np.zeros(R // 20)); at += len(y) + R // 20
strip = lambda x: x[np.nonzero(np.abs(x) > .03 * np.abs(x).max())[0][0]:]
metal = [strip(load(B + f)) for f in ('metal_hit_01.ogg', 'metal_hit_03.ogg', 'metal_hit_05.ogg', 'metal_falling_01.ogg', 'metal_falling_02.ogg', 'metal_falling_03.ogg', 'metal_falling_04.ogg')]
crisp, big = [strip(load(G + f'falling_{i:02d}.ogg')) for i in (1, 2, 3, 4)], strip(load('sound_glass/glass_breaking.wav'))
for v in range(3):
    dice = np.random.default_rng(40 + v); n = int(2.7 * R); y = np.zeros(n); t = np.arange(n) / R
    y[:R] += 1.5 * blow(R, 110 - 12 * v, 36, .2, dice)[:R]
    # Steel folds: at first so fast that it is one roar, then single cracks. Big pieces groan while they bend.
    grains(y, metal[:3], 150, lambda d: d.exponential(.11) + .002, (.02, .11), (.34, .8), lambda s: .62 * np.exp(-s / .22), dice)
    grains(y, metal, 26, lambda d: .12 + d.exponential(.3), (.08, .3), (.4, .9), lambda s: .4 * np.exp(-s / .6), dice)
    bend = dice.standard_normal(n); groan = sum(band(bend, f * .93, f * 1.07) * g for f, g in ((148 + 9 * v, 3), (262, 2.2), (415, 1.5), (690, .8))); y += groan * np.clip((t - .03) / .05, 0, 1) * np.exp(-t / .24) * (.55 + .45 * np.sin(2 * np.pi * (17 + 4 * v) * t + 3 * np.sin(23 * t)))
    m = min(len(big), int(1.1 * R)); s = int(.045 * R); y[s:s + m] += .5 * big[:m] / np.abs(big).max() * np.exp(-np.arange(m) / R / .4)
    grains(y, crisp, 40, lambda d: .15 + d.gamma(2, .28), (.04, .2), (.8, 1.5), lambda s: .16, dice); grains(y, metal[3:], 9, lambda d: .5 + d.gamma(2, .3), (.15, .45), (.7, 1.25), lambda s: .22 * np.exp(-s / 1.6), dice)
    finish('wreck', y, .4, 7600)
for v in range(2):
    dice = np.random.default_rng(70 + v); n = int(3 * R); y = np.zeros(n); t = np.arange(n) / R
    # The body meets the pane, the crack runs, the pane bursts, and the pieces hit the floor when they have fallen as far as they have to.
    y[:R // 2] += .8 * blow(R // 2, 150, 58, .07, dice); c = dice.standard_normal(R // 10) * np.exp(-np.arange(R // 10) / R / .004); y[:R // 10] += .9 * band(c, 1400, 9000)
    b = pitched(big, 1.06 - .13 * v); m = min(len(b), n - 700); y[500:500 + m] += .95 * b[:m] / np.abs(b).max()
    grains(y, crisp, 130, lambda d: .015 + d.exponential(.14), (.015, .09), (.85, 1.9), lambda s: .3 * np.exp(-s / .3), dice)
    grains(y, crisp, 170, lambda d: .5 + d.gamma(3, .15), (.03, .2), (.7, 1.6), lambda s: .27 * np.exp(-max(0, s - .75) / .5), dice)
    pour = band(dice.standard_normal(n), 2600, 8800) * np.interp(np.arange(n), np.arange(0, n + 441, 441), dice.uniform(0, 1, len(np.arange(0, n + 441, 441))) ** 3); y += pour * .22 * np.exp(-((t - .72) / .26) ** 2)
    finish('pane', y, .3, 9200, 45)
RPM = [950, 1900, 3200, 4800, 6500, 8200]; place['engine'] = []
for rpm in RPM: x = np.tanh(engine(rpm)); place['engine'].append([round(at / R, 5), round(len(x) / R, 5)]); out += [x, x[:R // 20]]; at += len(x) + R // 20
# Flying. What a wingsuit pilot hears is the air tearing at helmet and cloth: a deep roar that is never even but comes in thuds and lulls, and
# over it the hem of the suit that beats twenty to thirty times a second. The recorded wind gives the grain of both.
air = load('sound_wind/wind/Wind.ogg')[R // 3:]; air = air / np.sqrt((air ** 2).mean()); dice = np.random.default_rng(12)
def slow(n, lo, hi): z = band(np.repeat(dice.standard_normal(n // 100 + 1), 100)[:n], lo, hi); return z / z.std()
def grain(n): i = dice.integers(0, len(air) - R, n // (R // 2) + 2); w = np.hanning(R); y = np.zeros(n + 2 * R); [y.__iadd__(np.pad(air[a:a + R] * w, (j * (R // 2), len(y) - R - j * (R // 2)))) for j, a in enumerate(i) if j * (R // 2) + R <= len(y)]; return y[R // 2:R // 2 + n]
n = 9 * R; pink = np.fft.irfft(np.fft.rfft(dice.standard_normal(n)) / np.sqrt(np.maximum(np.fft.rfftfreq(n, 1 / R), 20)), n); pink /= pink.std()
thud = np.exp(.42 * slow(n, 1.2, 9)); lull = np.exp(.2 * slow(n, .25, 1.2))
roar = 1.0 * band(pink, 32, 150) * thud ** 1.3 + .8 * band(pink, 150, 900) * thud ** .7 + .55 * band(grain(n), 200, 2400) + .95 * band(pink, 900, 3600) * thud ** .4
round_and_round('roar', roar * lull, .11)
n = 7 * R; flap = np.zeros(n + R); src = band(grain(n + R), 130, 3000) + 2.4 * band(dice.standard_normal(n + R), 400, 3000); strong = np.exp(.45 * slow(n + R, .8, 7)); s = 0.
while s < n - R // 10:
    i = int(s); k = int(R * dice.uniform(.018, .034)); t = np.arange(k) / R; a = strong[i] * dice.uniform(.5, 1.15); j = dice.integers(0, n)
    flap[i:i + k] += a * (src[j:j + k] * np.minimum(1, t / .0022) * np.exp(-t / .0075) + .5 * np.sin(2 * np.pi * dice.uniform(75, 125) * t) * np.exp(-t / .011)); s += R / (26 * dice.uniform(.74, 1.32))
round_and_round('flap', band(flap[:n], 55, 3400), .075)
# The cloth fills with one deep blow, then beats a few times until it stands. The small parachute does the same, bigger and slower.
for v, (deep, long, beats) in enumerate([(88, .10, 15), (74, .13, 12), (52, .2, 9)]):
    n = int(1.3 * R); t = np.arange(n) / R; y = .5 * band(grain(n), 150, 2600) * np.clip(t / .05, 0, 1) * np.exp(-t / .16); m = n - int(.05 * R)
    y[-m:] += (.7 * np.sin(2 * np.pi * np.cumsum(deep * (.55 + .8 * np.exp(-t / .05))) / R) * np.exp(-t / long) + 2.2 * band(dice.standard_normal(n), 120, 2800) * np.exp(-t / .028))[:m]
    for b in range(8): i = int((.13 + b / beats * dice.uniform(.85, 1.15)) * R); k = int(.05 * R); u = np.arange(k) / R; y[i:i + k] += .95 * .74 ** b * band(dice.standard_normal(k + 400), 140, 2400)[200:200 + k] * np.minimum(1, u / .003) * np.exp(-u / .013)
    finish('fill', y, .24, 3000)
wav = np.concatenate(out).astype(np.float32)
def encode(args, name, data=None):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args, '-c:a', 'libvorbis', '-map_metadata', '-1', os.path.join(ROOT, 'public', 'art', name)], input=data, check=True)
encode(['-f', 'f32le', '-ar', str(R), '-ac', '1', '-i', '-', '-q:a', '5'], 'sounds.ogg', wav.tobytes())
if '--music' in os.sys.argv: encode(['-i', os.path.join(SRC, 'music_steller', 'steller_dreams.flac'), '-q:a', '4', '-ar', str(R)], 'music.ogg')
json.dump(place, open(os.path.join(ROOT, 'src', 'game', 'sounds.json'), 'w'), separators=(',', ':'))
print('#sounds', len(sum(place.values(), [])), 'pieces,', round(len(wav) / R, 1), 's')
