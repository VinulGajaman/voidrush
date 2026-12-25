"""The sound of the trailer: python trailer/sound.py -> art/build/reel/sound.wav
Music: "Epic Trailer" by Rafael Krux (CC BY 4.0), cut to the picture; recorded sounds as in the game; engines, booms and whooshes computed."""
import os, sys, json
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
src = open(os.path.join(HERE, '..', 'sound', 'film.py'), encoding='utf8').read(); __doc__ = None; __file__ = os.path.join(HERE, '..', 'sound', 'film.py')
exec(src[:src.index('# ---------- the film ----------')])
import plan as P
at = lambda b: b * P.BEAT
m = Mix(P.END); N_ = m.n; tf = np.arange(N_) / R; EV = json.load(open(os.path.join(ROOT, 'art', 'build', 'reel', 'events.json')))
def bed(x, a, z, g, up=.12, down=.2, pan=0, wet=0, bus='dry', wetbus='hall'):
    n = int((z - a) * R); up, down = min(up, (z - a) * .45), min(down, (z - a) * .45); x = np.tile(x, n // len(x) + 1)[:n] if len(x) < n else x[:n]; m.put(x * fade(n, up, down), a, g, pan, wet=wet, bus=bus, wetbus=wetbus)
norm = lambda x: x / np.sqrt((x ** 2).mean()) * .1
# ---------- music: bars 1 to 26, then the last seven, so that its final stroke breaks the glass ----------
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SRC, 'music_trailer/epic_trailer.ogg'), '-ac', '2', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
S = np.frombuffer(raw, np.float32).astype(float).reshape(-1, 2); i = lambda b: int((.0397 + at(b)) * R); k = int(.03 * R); pre = int(.0397 * R)
mu = np.zeros((N_ + R, 2)); a = S[i(0) - pre:i(104)].copy(); mu[:len(a) - pre] += a[pre:]; j = int(at(104) * R); b = S[i(236) - k:]; r = np.linspace(0, 1, k)[:, None]; mu[j - k:j] *= np.cos(r * PI / 2); b = b.copy(); b[:k] *= np.sin(r * PI / 2); b = b[:len(mu) - j + k]; mu[j - k:j - k + len(b)] += b
mu = mu[:N_]; low = band(mu, None, 300); q = lambda *p: np.interp(tf, [at(x) for x, _ in p], [y for _, y in p])[:, None]
veil = q((0, 1), (15.2, .82), (15.9, .9), (15.98, 0), (59.6, 0), (60.6, .9), (66, .75), (67.95, .35), (68, 0), (99.6, 0), (100.4, .95), (103.6, .85), (103.98, .6), (104, 0))
gain = q((0, 0), (3, .4), (15.1, .62), (15.35, .0), (15.97, 0), (16, 1), (59.6, 1), (60.6, .85), (68, 1), (99.6, 1), (100.4, .6), (103.4, .7), (103.8, .15), (103.98, .15), (104, 1.06), (132, 1.1), (134.5, .75), (138.6, 0), (200, 0))
m.bus['score'][:N_] += (low * veil * 1.5 + mu * (1 - veil)) * gain * .92
# ---------- steps, exactly when the feet meet the ground ----------
grass = [cut(load(F + f'grass/{f}')) for f in sorted(os.listdir(os.path.join(SRC, F, 'grass')))[:9] if f.endswith(('ogg', 'wav'))]; n = 0
for t0, c, ev, *_ in EV: pass
for e in EV:
    t0, c = e[0], e[1]; wild = c in ('e-falls', 's5-timber', 'e-vine', 'e-cable', 's5-leap', 's4-falls', 'e-rocks'); slow = c[0] == 's'
    st = e[4] if len(e) > 4 else []
    if c in ('e-falls', 'e-vine'): st = [t0 + .05 + .222 * q_ for q_ in range(7 if c == 'e-falls' else 1)]
    for t in st:
        n += 1; x = (grass if wild else boots)[n % 9]; k_ = .62 if slow else .92 + .1 * rng.random(); early = t < at(15.5); tunnel = at(60) <= t < at(68)
        m.put(speed(x, k_), t, (.62 if early else .42 if tunnel else .22), .22 * (-1) ** n, wet=.8 if tunnel else .35 if early else .12, wetbus='vast' if tunnel else 'hall')
        if early: m.put(band(drum(58, .3), None, 130), t, .22)
# ---------- cuts ----------
for i_, (b, c, pins, _, kind) in enumerate(P.CLIPS):
    t = at(b)
    if kind[:4] == 'whip' or kind in ('spin', 'zoom', 'slices'): m.put(whoosh(.62, 160, 6000, .5, i_), t - .31, .62, (-.8, .8) if kind == 'whipl' else (.8, -.8) if kind == 'whipr' else 0, wet=.2)
    if kind == 'zoom': m.put(boom(64, 30, 1.2, .3), t, .42)
    if kind == 'punch': m.put(drum(60, .5), t, .75, wet=.25); m.put(whoosh(.22, 400, 9000, .35, i_), t - .07, .30)
    if kind == 'glass':
        for q_, (x, g) in enumerate(((glass, .85), (hits[i_ % 6], .7), (hits[(i_ + 2) % 6], .5), (falls[i_ % 4], .45))): m.put(speed(x, (1, .86, 1.1, .8)[q_]), t + .01 + .03 * q_, g, (-.4, .4, 0, .2)[q_], wet=.5)
        m.put(boom(80, 27, 3, .8), t, .95, wet=.4)
for b, *_ , how in P.TEXTS:
    if how == 'big': m.put(boom(72, 34, 1.1, .6), at(b), .50, wet=.35); m.put(speed(steel[int(b) % 6], .55), at(b), .13, wet=.6)
    elif b < 133: m.put(bell(587.33 / 2, 4), at(b), .035, wet=1, wetbus='vast')
for b, g in ((16, 1.15), (36, .9), (47, .8), (68, 1.1), (86, .7), (104, 1.1), (120, .8), (128, .8), (132, 1.3)): m.put(boom(92, 27, 3.4, .9), at(b), g, wet=.5, wetbus='vast')
for b, s_, g in ((15.4, 2.4, .5), (36, 1.0, .3), (47, .8, .3), (68, 1.9, .55), (104, 1.7, .5), (120, 1.6, .35), (132, 1.85, .55)): m.put(riser(s_, 70, 900), at(b) - s_, g, bus='score')
# ---------- places and stunts ----------
air = [norm(band(load(f'sound_wind/wind/{f}'), 60, 5200)) for f in ('Wind.ogg', 'Wind2.ogg', 'Wind3.ogg')]; rain = norm(load('sound_rain/files/' + sorted(os.listdir(os.path.join(SRC, 'sound_rain/files')))[0])); rainy = norm(band(load('sound_water/loop_rain.ogg'), 200, 9000)); water = norm(load('sound_water/loop_water_01.ogg')); river = norm(load('sound_forest/park_ambience_river.wav')); birds = norm(band(load('sound_forest/park_ambience_birds.wav'), 700)); thunder = load('sound_thunder/rain-thunder.ogg')[int(R * 21.2):int(R * 29)]; thunder /= np.abs(thunder).max(); tyre = norm(cut(load('sound_tyre/squeal.wav')))
X = lambda f: cut(load(H + f)); fall = lambda t, g=.6: [m.put(speed(X('explosion.ogg'), .7), t, g, wet=.4)] + [m.put(speed(X(f'slam_0{1 + q_}.ogg'), .6 + .1 * q_), t + .05 * q_ + .02, g * .7, .5 * (-1) ** q_, wet=.3) for q_ in range(4)]
roar = lambda s, seed=1: norm(band(np.random.default_rng(seed).normal(size=int(s * R)), 90, 3600)); torrent = lambda s: norm(band(np.random.default_rng(5).normal(size=int(s * R)), 160, 7000)) * .7
bed(air[0], 0, at(15.35), 1.5, 1.2, .03); bed(air[1], at(10.6), at(15.35), 1.5, .5, .02)   # high up, alone; then nothing at all, one breath long
br = band(load('breathing_tired/breathing_tired.wav'), 150, 6000); br /= np.abs(br).max(); bed(br[int(.4 * R):], .3, at(10.4), .30, .4, .4, wet=.1, wetbus='close'); bed(speed(br, .62), at(100.2), at(103.7), .34, .2, .1, wet=.2)
for t in (at(12.2), at(13.6), at(14.8), at(100.4), at(101.8), at(103.0)): m.put(heart(), t, .95)
fall(at(16) + .02, .5); m.put(whoosh(1.0, 120, 3000, .6, 3), at(20.4), .6); m.put(whoosh(.7, 200, 5000, .5, 4), 10.13, .5)
m.put(speed(X('hit_02.ogg'), .8), 11.3, .4); m.put(band(roar(.9), 500, 4000) * fade(int(.9 * R), .02, .4), 13.18, .9)
bed(norm(band(np.tile(air[2], 1), None, 260)), at(27), at(30), 3.4, .05, .1); [m.put(speed(steel[q_ % 6], .5), at(27) + .1 + .23 * q_, .14, wet=.3) for q_ in range(6)]
s_ = at(34) - at(30.2); x = roar(s_, 7) * np.exp(-((tt(s_)[:int(s_ * R)] * 7.6) % 1) * 5) * 2.2; m.put(x * fade(len(x), .5, .12), at(30.2), 1.0, wet=.2); m.put(steel[2], 14.42, .4); m.put(speed(boots[3], .8), 14.42, .5)
fall(at(35.9), .95); [m.put(speed(hits[q_ % 6], .4 + .05 * q_), at(36) + .1 * q_, .12, rng.uniform(-.7, .7), wet=.3) for q_ in range(8)]; m.put(whoosh(1.4, 60, 900, .7, 5), at(37.4), .9, (.1, .9))
for q_, x in enumerate((glass, hits[1], hits[3], falls[1], falls[2])): m.put(speed(x, (.8, .7, .9, .6, .7)[q_]), 19.08 + .02 * q_, (.95, .7, .5, .5, .4)[q_], (-.3, .4, 0, .5, -.5)[q_], wet=.5)
# The car. Its engine is the game's own, turned faster and slower; the doors, gravel and gas around it.
A = json.load(open(os.path.join(ROOT, 'art', 'build', 'reel', 'engine.json'))); BK = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(ROOT, 'public', 'art', 'sounds.ogg'), '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout; BK = np.frombuffer(BK, np.float32).astype(float); RP = [950, 1900, 3200, 4800, 6500, 8200]; LP = [norm(BK[int(f * R):int((f + l) * R)]) for f, l in A]
def motor(curve, s, loops=LP, rps=RP):
    t = tt(s); rpm = np.interp(t, *curve); out = np.zeros(len(t))
    for q_, (x, r0) in enumerate(zip(loops, rps)):
        lo, hi = rps[q_ - 1] if q_ else 1, rps[q_ + 1] if q_ + 1 < len(rps) else 1e5; w = np.clip(np.where(rpm < r0, (rpm - lo) / (r0 - lo), (hi - rpm) / (hi - r0)), 0, 1); ph = np.cumsum(rpm / r0) % (len(x) - 1); g = ph.astype(int); out += np.sin(w * PI / 2) * (x[g] * (1 - ph + g) + x[g + 1] * (ph - g))
    return out
m.put(X('door_close_01.ogg'), 21.1, .7, -.3); m.put(motor(([0, .12, .28, .5], [700, 3800, 2600, 4200]), .5) * fade(int(.5 * R), .01, .03), 21.2, 2.0)
a_, z_ = at(47), at(60); e_ = motor(([0, .35, 1.1, 1.12, 1.9, 1.92, 2.76, 2.78, 3.5, 4.13, 4.15, 5.0, 5.02, 6.0], [4200, 6200, 8300, 5600, 8300, 6000, 8000, 5200, 6900, 7600, 6200, 8300, 6400, 8000]), z_ - a_); inn = np.interp(tt(z_ - a_), [0, 3.1, 3.12, 4.13, 4.15, 5.6, 5.62], [0, 0, 0, 0, 0, 0, 1])[:len(e_)]; e_ = band(e_, None, 700) * inn * 1.5 + e_ * (1 - inn); m.put(e_ * fade(len(e_), .02, .35), a_, 1.15, wet=.12)
for t, g in ((21.72, 1.1), (21.93, 1.3), (26.0, .9)): x = band(roar(1.1, int(t * 9)), 500, 9000); m.put(x * fade(len(x), .02, .8), t, g * 1.4, .1, wet=.2)
m.put(tyre[:int(.8 * R)] * fade(min(len(tyre), int(.8 * R)), .02, .3), 21.7, 1.6, .3); fall(25.15, .28); fall(26.18, .28); bed(rain, at(47), at(53), 1.4, .02, .05); bed(rain, at(56), at(60), 1.4, .02, .3); m.put(thunder, 22.9, .55, .3, wet=.3)
# The way into the woods
bed(air[2], at(60), at(68), 1.1, .4, .1, wet=.6, wetbus='vast'); bed(birds, at(63), at(76), .9, 1.6, .5, .3); bed(river, at(64), at(82), 1.2, 1.5, .4, -.2)
for a_, z_, g in ((at(67.4), at(69.2), 2.6), (at(100), at(104), 2.0), (at(114.4), at(116), 2.2), (at(116), at(117.6), 3.0), (at(126.5), at(127), 2.4)): bed(band(torrent(z_ - a_), None, 1200 if a_ == at(100) else None), a_, z_, g, .2 if a_ != at(116) else .01, .35 if a_ != at(100) else .02, wet=.15)
for q_ in range(3): m.put(speed(cut(load(f'sound_water/splash_0{q_ + 1}.ogg')), .8), at(68) + .04 * q_, .5, .5 * (q_ - 1), wet=.2)
for q_ in range(5): m.put(speed(X(f'wooden_0{q_ % 3 + 1}.ogg'), .45 + .08 * q_), at(72.4) + .17 * q_, .40, .5 - .2 * q_, wet=.4)
fall(at(74.1), .75); m.put(whoosh(.9, 80, 1500, .6, 8), at(73.2), .6); m.put(whoosh(.9, 150, 3000, .5, 9), at(77), .6, (-.6, .6)); m.put(speed(boots[2], .7), at(76.8), .5)
zipx = band(roar(at(82) - at(79.6), 11), 1500, 7000); m.put(zipx * fade(len(zipx), .1, .1) * (1 + .4 * np.sin(2 * PI * 38 * tt(len(zipx) / R)[:len(zipx)])), at(79.6), .7, wet=.2)
bed(rainy, at(82), at(86), 1.7, .03, .05); m.put(thunder, at(82.6), .55, -.3, wet=.3); m.put(whoosh(1.3, 80, 2400, .6, 12), at(83.6), .7)
# The bike: one big cylinder
def thump(rpm):
    n = int(120 / rpm * R) * 12; y = np.zeros(n); c = n // 12; g = np.random.default_rng(3); a = np.arange(int(c * .8)) / R
    for q_ in range(12): p = np.exp(-a * 85) * np.sin(2 * PI * 118 * a) + .55 * np.exp(-a * 140) * np.sin(2 * PI * 236 * a + 1) + g.normal(size=len(a)) * np.exp(-a * 120) * .4; y[q_ * c:q_ * c + len(a)] += p * (1 + .12 * g.normal())
    return norm(np.tanh(np.concatenate([y, y[:4]]) * 2.2))
BR = [2600, 4200, 6000, 8200]; BL = [thump(x) for x in BR]
def bike(a, z, curve, g): x = motor((np.array(curve[0]), curve[1]), z - a, BL, BR); x = x + .35 * np.tanh(band(x, 900, 6000) * 8) * .3; m.put(x * fade(len(x), .02, .08), a, g * .55, wet=.12)
bike(at(86), at(89), ([0, .6, .62, 1.38], [5200, 7600, 5600, 8200]), 2.2); bike(at(89), at(95), ([0, .3, 1.8, 2.0, 2.76], [6800, 3300, 2600, 6400, 7600]), 1.5); bike(at(95), at(97.5), ([0, .7, 1.1], [7800, 6000, 7600]), 2.0); bike(at(97.5), at(100), ([0, 1.1], [5600, 8200]), 2.1); bike(at(124), at(125), ([0, .5], [6200, 8000]), 2.2); bike(at(127.5), at(128), ([0, .3], [7600, 5200]), 2.0)
bed(rainy, at(95), at(97.5), 1.4, .03, .05); m.put(whoosh(2.0, 60, 1500, .6, 14), at(89.6), .8)
for q_ in range(4): m.put(speed(X(f'wooden_0{q_ % 3 + 1}.ogg'), .42), at(98) + .16 * q_, .34, .3, wet=.4)
# In the air
for a_, z_, g in ((at(104.3), at(108), 2.0), (at(108), at(112), 2.0), (at(112), at(116), 1.7), (at(117), at(120), 2.0), (at(123), at(124), 1.6), (at(125), at(126), 1.6), (at(128), at(132), 1.7)): x = band(air[1] * 1, 120, 4800); bed(np.roll(x, int(a_ * 9000)) * (1 + .3 * np.sin(2 * PI * 23 * np.arange(len(x)) / R)), a_, z_, g, .15 if a_ == at(104.3) else .02, .03)
m.put(speed(X('paper_01.ogg'), .5), 49.78, .7, wet=.2); m.put(whoosh(.5, 200, 4000, .5, 15), 49.7, .6)
fall(at(120), .55); m.put(speed(X('slam_03.ogg'), .6), at(121) + .1, .4); e_ = motor(([0, .46], [6000, 8200]), .46) * fade(int(.46 * R), .01, .03); m.put(e_, at(122), 1.8); m.put(motor(([0, .24], [7600, 8200]), .24) * fade(int(.24 * R), .01, .03), at(127), 1.8); m.put(hits[0], 57.83, .8, wet=.3); m.put(glass, 57.83, .7, wet=.3)
# ---------- the logo film with its own sound ----------
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(ROOT, 'art', 'build', 'open.wav'), '-ac', '2', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout; o = np.frombuffer(raw, np.float32).astype(float).reshape(-1, 2)
for t in (at(133.6), at(135.2), at(136.8)): m.put(heart(), t, .8)
mus = m.bus['score'].copy(); fx = band(m.bus['dry'] + sum(np.stack([fftconvolve(m.bus[k_][:, c], h[:, c])[:len(mus)] for c in (0, 1)], 1) for k_, h in (('hall', HALL), ('vast', VAST), ('close', CLOSE)) if np.abs(m.bus[k_]).max() > 0), 26)[:N_]; mus = mus[:N_]
# The music makes room for loud blows, and only for them.
e = np.sqrt(np.convolve((fx ** 2).mean(1), np.ones(R // 10) / (R // 10), 'same')); mus = mus * (1 / (1 + 1.1 * np.clip(e / .30 - .5, 0, 1.4)))[:, None]; lead = np.interp(tf, [0, at(15.5), at(16.5), at(60), at(61), at(67.5), at(68.5), at(100), at(100.5), at(103.9), at(104.5), at(132), at(133)], [.42, .42, .58, .58, .8, .8, .58, .58, .8, .8, .55, .55, .8])[:, None]; mix = mus * 1.12 + fx * lead
j = int(at(P.LOGO) * R); o = o[:N_ - j]; mix[j:j + len(o)] += o * .95
ring = o[int(5 * R):].copy(); ring[:R // 5] *= np.linspace(0, 1, R // 5)[:, None]; ring = np.stack([fftconvolve(ring[:, c], VAST[:, c]) for c in (0, 1)], 1)[:N_ - j - 5 * R]; mix[j + 5 * R:j + 5 * R + len(ring)] += ring * .22   # the name rings on
e = np.sqrt(np.convolve((mix ** 2).mean(1), np.ones(R // 8) / (R // 8), 'same')); mix *= (1 / (1 + np.maximum(0, e / .26 - 1) * .45))[:, None]; mix[-R // 4:] *= np.linspace(1, 0, R // 4)[:, None]
out = os.path.join(ROOT, 'art', 'build', 'reel', 'sound.wav'); subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(R), '-ac', '2', '-i', '-', '-af', 'volume=1.5dB,alimiter=limit=0.86:attack=3:release=60:level=false', '-ar', '48000', '-c:a', 'pcm_s16le', out], input=mix.astype(np.float32).tobytes(), check=True)
print('rms per 4 beats, music | effects | mix'); d = lambda x, a, z: 20 * np.log10(np.sqrt((x[int(at(a) * R):int(at(z) * R)] ** 2).mean()) + 1e-6)
print(' '.join(f'{b}:{d(mus, b, b + 4):.0f}|{d(fx, b, b + 4):.0f}|{d(mix, b, b + 4):.0f}' for b in range(0, 156, 4)))
