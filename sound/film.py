"""Makes the sound of the opening and of the film: python -I sound/film.py  ->  art/build/open.wav, art/build/film.wav
Recorded sounds (art/source, credits in the game's settings) are cut, bent and set into rooms; hum, servos, alarm, energy, drums and music are computed here."""
import json, os, subprocess, numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve, resample
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); SRC = os.path.join(ROOT, 'art', 'source'); R = 48000; rng = np.random.default_rng(4); PI = np.pi
def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, path), '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)
def band(x, lo=None, hi=None, order=2):
    if lo: x = sosfiltfilt(butter(order, lo, 'high', fs=R, output='sos'), x, axis=0)
    if hi: x = sosfiltfilt(butter(order, min(hi, R * .49), 'low', fs=R, output='sos'), x, axis=0)
    return x
def cut(x):   # from the first real sound to the last
    e = np.sqrt(np.convolve(x ** 2, np.ones(480) / 480, 'same')); on = np.nonzero(e > e.max() * .03)[0]; x = x[max(0, on[0] - 80):on[-1] + 2000].copy(); x[:40] *= np.linspace(0, 1, 40); k = min(len(x) // 3, 3000); x[-k:] *= np.linspace(1, 0, k) ** 2; return x / (np.abs(x).max() + 1e-9)
def speed(x, k): return resample(x, max(64, int(len(x) / k)))   # slower is deeper, too
def fade(n, a, b): e = np.ones(n); a, b = int(a * R), int(b * R); e[:a] *= np.linspace(0, 1, max(a, 1))[:n] ** 2 if a else 1; e[n - b:] *= np.linspace(1, 0, max(b, 1))[-n:] ** 2 if b else 1; return e
tt = lambda s: np.arange(int(s * R)) / R
B, G, H, F = 'sound_breaking/bfh1_', 'sound_breaking/bfh1_glass_', 'sound_100/', 'sound_footsteps/footsteps/'
def room(seconds, dark, seed, early=()):
    r = np.random.default_rng(seed); n = int(seconds * R); t = np.arange(n) / R; h = r.normal(size=(n, 2)) * np.exp(-6.9 * t / seconds)[:, None]; h = .55 * band(h, 160, dark) + .45 * band(h, 160, dark * .35) ; h[:int(.012 * R)] *= .1
    for at, g in early: h[int(at * R)] += np.array([g, g * .8]) * 14 * r.uniform(.6, 1, 2)
    return h / np.sqrt((h ** 2).sum(0)).mean()
HALL, VAST, CLOSE = room(2.1, 5200, 1, ((.017, .6), (.031, .4), (.047, .3))), room(6.5, 4200, 2), room(.5, 6500, 3, ((.004, .5), (.009, .4)))
class Mix:
    def __init__(s, seconds): s.n = int(seconds * R); s.bus = {k: np.zeros((s.n + R * 8, 2)) for k in ('dry', 'hall', 'vast', 'close', 'score')}
    def put(s, x, t, gain=1.0, pan=0.0, bus='dry', wet=0.0, wetbus='hall'):
        """`pan` -1 left to 1 right, one number or a curve over the sound."""
        if x.ndim == 1: p = np.interp(np.linspace(0, 1, len(x)), np.linspace(0, 1, np.size(pan)), np.atleast_1d(pan)) if np.size(pan) > 1 else np.full(len(x), float(pan)); a = (p + 1) * PI / 4; x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.414
        i = int(round(t * R)); 
        if i < 0: x = x[-i:]; i = 0
        x = x[:len(s.bus['dry']) - i] * gain
        s.bus[bus][i:i + len(x)] += x
        if wet: s.bus[wetbus][i:i + len(x)] += x * wet
    def finish(s, name, duck=None, muffle=None, top=.97):
        b = s.bus; out = b['dry'].copy()
        for k, h in (('hall', HALL), ('vast', VAST), ('close', CLOSE)):
            if np.abs(b[k]).max() > 0: out += np.stack([fftconvolve(b[k][:, c], h[:, c])[:len(out)] for c in (0, 1)], 1)
        t = np.arange(len(out)) / R
        if muffle: k = np.interp(t, *muffle)[:, None]; low = band(out, None, 420); out = low * k * 1.25 + out * (1 - k)
        out = out + b['score']
        if duck: out *= np.interp(t, *duck)[:, None]
        out = band(out[:s.n], 24)
        # Glue: loud moments push the rest down a little, then a soft ceiling.
        e = np.sqrt(np.convolve((out ** 2).mean(1), np.ones(R // 12) / (R // 12), 'same')); out *= (1 / (1 + np.maximum(0, e / .30 - 1) * .30))[:, None]; g = 1.15 / np.percentile(np.abs(out), 99.9); out = np.tanh(out * g * 1.05) * top; out[-R // 8:] *= np.linspace(1, 0, R // 8)[:, None]
        p = os.path.join(ROOT, 'art', 'build', name); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '2', '-i', '-', '-c:a', 'pcm_s16le', p], input=out.astype(np.float32).tobytes(), check=True); print(name, round(len(out) / R, 2), 's, peak', round(float(np.abs(out).max()), 2))

# ---------- instruments ----------
def boom(f0=70, f1=30, s=2.2, click=.5): t = tt(s); f = f1 + (f0 - f1) * np.exp(-t * 16); x = np.sin(2 * PI * np.cumsum(f) / R) * np.exp(-t * 2.3); x += click * band(rng.normal(size=len(t)), 60, 1800) * np.exp(-t * 34); return np.tanh(x * 1.8) * fade(len(t), .001, .3)
def drum(f=62, s=.5): t = tt(s); x = np.sin(2 * PI * np.cumsum(f * (1 + 1.4 * np.exp(-t * 42))) / R) * np.exp(-t * 9) + .5 * band(rng.normal(size=len(t)), 90, 1500) * np.exp(-t * 46); return np.tanh(x * 1.5) * fade(len(t), .0005, .1)
def whoosh(s, lo=180, hi=2400, peak=.55, seed=0):
    t = tt(s); r = np.random.default_rng(seed); n = r.normal(size=len(t)); k = np.where(t / s < peak, t / s / peak, (1 - t / s) / (1 - peak)); a, b = band(n, lo, lo * 3), band(n, lo * 2, hi); return (a * k ** 1.6 + b * .8 * k ** 3.2) * .5
def riser(s, a=110, b=880): t = tt(s); u = t / s; x = sum(np.sin(2 * PI * np.cumsum((a + (b - a) * u ** 2.4) * d) / R + d * 9) for d in (1, 1.006, 1.5, 2.01)) * .14; return (x + .55 * band(rng.normal(size=len(t)), 900, 9000) * u ** 2) * u ** 2.6
def pad(notes, s, bright=900, seed=0):
    r = np.random.default_rng(seed); t = tt(s); out = np.zeros((len(t), 2))
    for f in notes:
        for d in range(5):
            w = 1 + r.normal() * .004; ph = r.random() * 6.28; v = sum(np.sin(2 * PI * f * w * h * t + ph * h + .3 * np.sin(2 * PI * (.1 + .07 * d) * t)) / h ** 1.35 for h in range(1, 9)); p = r.uniform(.25, .75); out += np.stack([v * np.cos(p * PI / 2), v * np.sin(p * PI / 2)], 1)
    return band(out, 45, bright) / (len(notes) * 5)
def bell(f, s=4, seed=0): t = tt(s); return sum(np.sin(2 * PI * f * k * t + i) * np.exp(-t * (1.0 + .9 * i)) * a for i, (k, a) in enumerate(((1, 1), (2.76, .5), (5.4, .32), (8.93, .18), (.5, .5)))) * .4 * fade(int(s * R), .002, .5)
def zap(s=.5, seed=0):
    r = np.random.default_rng(seed); t = tt(s); g = (r.random(int(s * 420) + 2) ** 5); g = np.interp(t * 420, np.arange(len(g)), g); n = band(r.normal(size=len(t)), 1400, 11000); return (n * g * 1.6 + .35 * np.sign(np.sin(2 * PI * 100 * t)) * g) * np.exp(-t / s * 3.2) * fade(len(t), .001, .05)
def servo(s, f=310, seed=0):
    t = tt(s); u = t / s; v = np.sin(PI * u) ** .7; ph = 2 * PI * np.cumsum(f * (.55 + .75 * v)) / R; x = (np.sin(ph) * .5 + .3 * np.sin(2 * ph + .4) + .22 * np.sin(5.02 * ph) + .10 * np.sin(11 * ph)) * (.85 + .15 * np.sin(2 * PI * 47 * t)); x += .16 * band(np.random.default_rng(seed).normal(size=len(t)), 700, 4200); x *= v; k = np.exp(-t * 90); x += .5 * k * np.sin(2 * PI * 190 * t); x[-len(k):] += .35 * k[::-1] * 0; return x * .5 * fade(len(t), .004, .03)
def heart(): a = drum(48, .28); b = drum(41, .3) * .75; x = np.zeros(int(.62 * R)); x[:len(a)] += a; i = int(.23 * R); x[i:i + len(b)] += b; return band(x, 28, 190)
glass = cut(load('sound_glass/glass_breaking.wav')); hits = [cut(load(G + f'breaking_{i:02d}.ogg')) for i in range(1, 7)]; falls = [cut(load(G + f'falling_{i:02d}.ogg')) for i in range(1, 5)]; ticks = [cut(load(H + f'glass_{i:02d}.ogg')) for i in range(1, 6)]
boots = [cut(load(F + f'boots/{i}.ogg')) for i in range(9)]; steel = [cut(load(F + f'metal/{i}.ogg')) for i in (0, 2, 4, 5, 6, 7)]; body = [cut(load(B + f'hit_{i:02d}.ogg')) for i in (2, 6, 7)]; wind = load('sound_wind/wind/Wind.ogg'); wind /= np.abs(wind).max()

# ---------- the film ----------
I = json.load(open(os.path.join(ROOT, 'art', 'build', 'film.json'))); T, W, N, FPS = I['marks'], I['wild'], I['frames'], I['fps']; END = N / FPS; G0, AGAIN, LAND = I['glass']['film'], W['again'], I['land']['film']; m = Mix(END); tf = np.arange(int((END + 1) * R)) / R
inside = np.interp(tf, [0, .3, 2.2, 5.5, G0 - .02, G0 + .05], [0, .25, .5, 1, 1, 0])
hum = sum(np.sin(2 * PI * 50 * h * tf + h) * a for h, a in ((1, .5), (2, .35), (3, .12), (4, .15), (7, .05))) * .10 + band(rng.normal(size=len(tf)), 90, 420) * .11 + band(rng.normal(size=len(tf)), 1800, 5200) * .010; hum *= 1 + .15 * np.sin(2 * PI * .31 * tf); m.put(hum * inside, 0, .62, wet=.25)
# The heart on the screen, and the own one in the ears.
t = .9
while t < G0 - .2:
    k = np.interp(t, [0, 5, T['burst'], T['alarm'], G0], [.95, .87, .78, .52, .38]); 
    if t < T['whip']: m.put(np.sin(2 * PI * 988 * tt(.085)) * fade(int(.085 * R), .004, .02), t, .040 if t > 4 else .025, .55, wet=.8)
    m.put(heart(), t, np.interp(t, [0, 4, 6, 14, T['burst'], T['alarm'], G0], [.95, .8, .35, .25, .5, .7, .95])); t += k
# Breathing one feels more than hears: the hiss is taken out of it, only the soft body of the breath stays, and between two breaths it is quiet.
br = load('breathing_tired/breathing_tired.wav'); br = band(br / np.abs(br).max(), 120, 7800); L_ = len(br) / R
env = np.sqrt(np.convolve(br ** 2, np.hanning(int(.06 * R)) / np.hanning(int(.06 * R)).sum(), 'same')); env /= np.percentile(env, 98); calm = band(band(br, 120, 1500), 120, 2100) * np.clip((env - .10) / .30, 0, 1) ** 1.3 * np.minimum(1, .55 / np.maximum(env, .2)) ** .6
t = .5
while t < G0: m.put(calm * fade(len(calm), .25, .35), t, np.interp(t, [0, T['sit'], T['hands'], T['alarm'], G0], [.46, .40, .26, .34, .40]), wet=.10, wetbus='close'); t += L_ + np.interp(t, [0, 10, T['alarm'], T['off']], [1.1, .9, .5, .1])
breath_gain = np.interp(np.arange(len(m.bus['dry'])) / R, [0], [1])
for a, s_, p in ((2.5, 1.2, .5), (4.3, 1.2, .5), (7.5, 1.2, .45), (1.8, 1.2, -.5), (3.8, 1.2, -.55), (8.1, 1.2, -.5)): m.put(servo(s_, 240 + 130 * rng.random(), int(a * 10)), a, .28, p, wet=.45); m.put(steel[int(a) % 6], a + s_ - .04, .05, p, wet=.8)
rub = band(rng.normal(size=int(2.6 * R)), 300, 3800); g_ = np.interp(np.arange(len(rub)) / R, np.arange(0, 2.61, .09), rng.random(29 + 0 if len(np.arange(0, 2.61, .09)) == 29 else len(np.arange(0, 2.61, .09))) ** 2.5); m.put(rub * g_ * fade(len(rub), .1, .3), T['sit'] - 1.4, .16, wet=.15, wetbus='close'); m.put(body[1], T['sit'] + .35, .10, wet=.4)
for k in (T['right'] + .1, T['left'] + .1): m.put(rub[:R] * g_[:R] * fade(R, .1, .3), k, .10, .4 if k < T['left'] else -.4, wet=.15, wetbus='close')
# Energy in the hands.
en = np.interp(tf, np.arange(N) / FPS, I['energy']); en = np.maximum(0, en) * (tf < T['alarm'] + .6); buzz = (np.sign(np.sin(2 * PI * 60 * tf + 2 * np.sin(2 * PI * 7.3 * tf))) * .16 + np.sin(2 * PI * 120 * tf) * .4 + band(rng.normal(size=len(tf)), 2500, 9000) * .10 * (rng.random(len(tf) // 160 + 1).repeat(160)[:len(tf)] > .55)); m.put(band(buzz, 60, 7000) * en ** .8, 0, .30, .1, wet=.25)
for i in range(70):
    t = rng.uniform(T['hands'] + .8, T['alarm'] + .2); e = np.interp(t, np.arange(N) / FPS, I['energy'])
    if e > .12: m.put(zap(rng.uniform(.06, .3), i), t, .10 + .30 * e, rng.uniform(-.6, .6), wet=.35)
m.put(riser(2.2, 60, 700), T['burst'] - 2.2, .32, bus='score'); m.put(whoosh(.9, 100, 5000, .95, 9), T['burst'] - .86, .55); m.put(boom(110, 31, 3, 1), T['burst'], 1.15, wet=.4); m.put(zap(1.1, 99), T['burst'], .85, wet=.5); m.put(steel[2], T['burst'] + .1, .15, .7, wet=1); m.put(steel[4], T['burst'] + .21, .12, -.7, wet=1)
# The alarm: one low horn on every sweep of the red light.
def horn(s=.62): t = tt(s); f = 392 + 60 * np.sin(PI * t / s); ph = 2 * PI * np.cumsum(f) / R; return np.tanh((np.sin(ph) + .6 * np.sin(2 * ph) + .45 * np.sin(3 * ph) + .3 * np.sin(5 * ph)) * 1.2) * fade(len(t), .03, .10) * .5
t = T['alarm']
while t < G0: m.put(band(horn(), 260, 3400), t, .20, .25 * np.sin(t * 3), wet=.75); t += 1 / 1.15
# He comes.
m.put(cut(load(H + 'door_open.ogg')), T['guard'] - 1.0, .22, .8, wet=.6)
for i, t in enumerate(np.arange(T['guard'] - .72, T['guard'] + .55, .30)): m.put(speed(boots[i % 9], .85), t, .26, .75, wet=.6); m.put(steel[i % 6], t + .02, .06, .75, wet=.5)
hey = cut(load('voice/hey.wav')); m.put(hey, T['guard'] + .42, .72, .55, wet=.35); m.put(whoosh(.45, 260, 5200, .6, 21), T['alarm'] + .42, .50, (0, .9), wet=.2); m.put(whoosh(.45, 220, 5200, .6, 22), T['whip'] - .12, .65, (.9, -.5), wet=.2); m.put(boom(80, 36, 1.4, .7), T['guard'] + .05, .6, wet=.4)
# The run, with drums under it.
n = 0
for h in I['heard']:
    t = h['film']
    if h['what'] == 'step':
        roof = t > LAND; m.put(speed(boots[n % 9], 1.0 + .05 * (n % 3)), t, .62 if not roof else .50, .16 * (-1) ** n, wet=.40 if not roof else .06); n += 1
        if t < G0: m.put(drum(56, .45), t, .50, wet=.2, bus='score', wetbus='hall')
        if t < G0: m.put(speed(boots[(n + 4) % 9], .86), t + .13, .20, .5, wet=.7)
for i, t in enumerate(np.arange(T['whip'] + .1, G0 - .2, .109)): m.put(drum(88 if i % 4 else 60, .16), t, .13 + .03 * (i % 4 == 0), (-.4, .4)[i % 2], bus='score')
m.put(riser(G0 - T['off'], 82, 1175), T['off'], .55, bus='score'); m.put(whoosh(.7, 120, 4200, .97, 12), G0 - .68, .9)
# The glass. Then time stands still.
for x, g, p in ((glass, .85, 0), (hits[0], .7, -.4), (hits[3], .7, .4), (hits[5], .55, 0)): m.put(x[:int(.55 * R)] * fade(min(len(x), int(.55 * R)), 0, .3), G0, g, p, wet=.35, wetbus='vast')
m.put(boom(130, 26, 4.5, 1.2), G0, 1.6, wet=.35, wetbus='vast'); slow = band(speed(glass, .22), 60, 5200); m.put(slow * fade(len(slow), .15, 1.5), G0 + .10, .42, (-.6, .6, -.3), wet=.9, wetbus='vast')
roll = lambda t: 2 * PI * np.clip((t - W['roll']) / (W['rolled'] - W['roll']), 0, 1)
for i in range(38): t = G0 + .3 + rng.random() ** 1.4 * 4.6; x = band(speed(falls[i % 4] if i % 3 == 0 else ticks[i % 5], rng.uniform(.28, .6)), 200, 6500); m.put(x, t, rng.uniform(.04, .12), np.sin(roll(t) + rng.normal() * .8) * .9, wet=1.0, wetbus='vast')
air = band(rng.normal(size=int((AGAIN - G0) * R)), 40, 260); u = np.linspace(0, 1, len(air)); m.put(air * (.5 + .5 * np.sin(2 * PI * u * 3.2)) * fade(len(air), .6, .2), G0, .62, np.sin(np.linspace(0, 14, 60)) * .8); m.put(whoosh(2.3, 60, 900, .5, 31), W['roll'] + .1, .8, (-.9, .9, .9, -.9), wet=.4, wetbus='vast')
m.put(boom(52, 24, 2.4, .1), G0 + 1.4, .5); m.put(boom(50, 23, 2.4, .1), G0 + 2.9, .5); one = br[:int(1.3 * R)]; one = band(speed(one, .45), 70, 2600); m.put(one * fade(len(one), .3, .6), G0 + 1.0, .28, wet=.2, wetbus='close')
# Behind: he reaches out, all in slow motion.
m.put(whoosh(1.0, 90, 2600, .62, 32), W['back'], .85, (0, .95, 0), wet=.4); m.put(boom(74, 28, 2, .5), W['behind'] - .1, .8, wet=.4); st = band(speed(cut(load('voice/stop.wav')), .42), 60, 3000); m.put(st, W['behind'] + .15, 1.0, 0, wet=.7, wetbus='vast')
for t in (W['behind'] - .2, W['behind'] + .95): x = band(speed(horn(), .5), 80, 1500); m.put(x, t, .22, 0, wet=1.0, wetbus='vast')
# The name: splinters fly home, faster and faster, and lock.
m.put(whoosh(1.1, 90, 3200, .6, 33), W['ahead'] - .05, .85, (0, -.95, 0), wet=.4); span = W['set'] - W['logo']
for i in range(52): t = W['logo'] + .25 + (span - .28) * (i / 52) ** .6; m.put(speed(ticks[i % 5], rng.uniform(.7, 1.9))[::-1 if i % 2 else 1], t, .06 + .14 * i / 52, rng.uniform(-.8, .8), wet=.8, wetbus='vast')
m.put(riser(span, 73, 880), W['logo'], .42, bus='score'); m.put(boom(100, 27, 3, 1), W['set'], 1.45, wet=.45, wetbus='vast'); m.put(cut(load(H + 'metal_07.ogg')), W['set'], .4, wet=1, wetbus='vast'); m.put(hits[1], W['set'], .35, wet=.8, wetbus='vast')
hold = AGAIN - W['set']; m.put(pad((36.7, 73.4, 110, 146.8, 220, 349.2), hold + .2, 2600, 11) * fade(int((hold + .2) * R), .004, .25)[:, None], W['set'], 1.7, bus='score'); [m.put(bell(f, 3), W['set'] + d, .15, p, wet=.9, wetbus='vast') for f, d, p in ((587.3, 0, -.4), (698.5, .05, .4), (1174.7, .1, 0))]
# Time comes back.
rev = glass[::-1][-int(.9 * R):]; m.put(rev * fade(len(rev), .5, 0), AGAIN - .88, .6, wet=.3); m.put(whoosh(.8, 80, 4000, .97, 41), AGAIN - .76, 1.0); m.put(boom(120, 30, 2, 1), AGAIN + .02, 1.2, wet=.2); m.put(glass, AGAIN + .02, .75, (0, .7), wet=.2); m.put(hits[4], AGAIN + .03, .6, -.5, wet=.2)
gust = band(wind[:int(5 * R)], 80, 5200); m.put(gust * fade(len(gust), .15, .5), AGAIN, 1.6); m.put(whoosh(.8, 160, 5200, .7, 42), AGAIN + .12, .8, (-.5, .5))
P = 940 / FPS; m.put(whoosh(.7, 120, 5200, .5, 44), P - .35, .8); m.put(zap(.5, 9), P, .55, wet=.3); m.put(boom(90, 34, 1.2, .9), P, .9, wet=.2); m.put(hits[2], P, .45, .4, wet=.2)   # through the name
m.put(boom(95, 38, 1.1, .8), LAND, 1.1); m.put(body[0], LAND, .85); m.put(body[2], LAND + .16, .55, -.3); m.put(rub[:int(.75 * R)] * fade(int(.75 * R), .02, .25), LAND + .05, .5, (-.4, .4)); m.put(body[1], LAND + .48, .4, .3); [m.put(x, LAND + d, .28, p, wet=.15) for x, d, p in ((falls[0], .1, -.6), (falls[2], .35, .6), (falls[3], .7, -.2))]
t = LAND + .7
while t < END: m.put(calm * fade(len(calm), .2, .3), t, .42); t += L_ - .15
for i, t in enumerate(np.arange(LAND + .87, END, .219)): m.put(drum(60, .4), t, .5, bus='score')
m.put(pad((36.7, 55, 73.4, 110), END - LAND, 1100, 13) * fade(int((END - LAND) * R), .8, .1)[:, None], LAND, .9, bus='score')
m.put(pad((36.7, 55, 58.3), T['alarm'] - 1, 520, 21) * fade(int((T['alarm'] - 1) * R), 5, .6)[:, None], 1, .60, bus='score'); m.put(pad((73.4, 77.8, 110, 116.5), G0 - T['alarm'], 1500, 22) * np.linspace(.4, 1.3, int((G0 - T['alarm']) * R))[:, None] ** 1.5, T['alarm'], .85, bus='score'); m.put(pad((36.7, 110, 164.8), W['ahead'] - G0, 700, 23) * fade(int((W['ahead'] - G0) * R), 1.5, .8)[:, None], G0, .55, bus='score')
m.finish('film.wav', duck=([0, T['hands'], T['burst'] - .5, T['burst'], G0 + .6, G0 + 1.2, W['set'] - .05, W['set'], END], [.52, .55, .7, 1, 1, .8, .85, 1, 1]), muffle=([0, 1.4, 5.2, G0 + .5, G0 + 1.0, W['set'] - .4, W['set'], AGAIN - .1, AGAIN], [1, .95, 0, 0, .35, .25, 0, 0, 0]))
