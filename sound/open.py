"""Makes the sound of the opening: python -I sound/open.py  ->  art/build/open.wav"""
import os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'film.py'), encoding='utf8').read(); __doc__ = None
exec(src[:src.index('# ---------- the film ----------')])
UP, RIM, HIT = 2.35, 3.45, 5.0; m = Mix(187 / 24)
# The race: air tearing past, every lamp a beat, a low engine of a tone that climbs.
t = tt(2.3); u = t / 2.3; n = rng.normal(size=len(t)); race = (band(n, 70, 420) * .9 + band(n, 400, 2600) * (.25 + .6 * u ** 2)) * (.35 + .65 * u) * (1 + .22 * np.sin(2 * PI * 11 * t)); m.put(race * fade(len(t), .25, .10), 0, .55, (-.5, .5), wet=.12)
m.put(np.tanh(sum(np.sin(2 * PI * np.cumsum(f * (1 + .55 * u ** 2)) / R + f) / (1 + i) for i, f in enumerate((41, 82.5, 123.4, 41.3))) * 1.4) * fade(len(t), .3, .06) * (.4 + .6 * u), 0, .42, bus='score')
for i in range(9): m.put(whoosh(.26, 260, 5200, .5, 20 + i), .16 + i * .185, .24 + .02 * i, (-.9 if i % 2 else .9, .9 if i % 2 else -.9), wet=.2)
for i in range(8): m.put(drum(56, .3), .05 + i * .25, .20 + .035 * i, wet=.12)
# Through the cut in the O: close walls on both sides.
m.put(whoosh(.52, 140, 7000, .62, 41), 1.60, .95, (.2, -.2), wet=.35); m.put(speed(whoosh(.4, 200, 4000, .5, 42), .7), 1.72, .5, (-1, -.6), wet=.4)
# In the void time stands still: one heartbeat, a few drops, thunder far above.
m.put(boom(58, 26, 1.6, .15), 2.18, .75, wet=.5, wetbus='vast'); m.put(heart(), 2.36, .9)
for i in range(9): m.put(speed(ticks[i % 5], rng.uniform(1.6, 2.6)), 2.22 + i * .075 + rng.uniform(0, .04), .045, rng.uniform(-.9, .9), wet=.9, wetbus='vast')
th = band(rng.normal(size=int(2.4 * R)), 30, 900); tk = tt(2.4); th *= np.exp(-tk * 2.0) * (1 + .7 * band(rng.normal(size=len(tk)), .5, 9) * 30).clip(.2, 2.2); m.put(np.tanh(th * 1.6), 2.56, .42, (-.3, .3), wet=.7, wetbus='vast')
# And up.
m.put(boom(110, 30, 2.0, .9), 2.80, .95, wet=.35, wetbus='vast'); m.put(whoosh(1.05, 110, 6500, .66, 43), 2.72, 1.0, (-.4, .4), wet=.3); m.put(riser(1.95, 73, 660), 2.88, .50, bus='score'); m.put(whoosh(1.5, 90, 1500, .4, 44), 3.45, .40, (.6, -.6), wet=.5, wetbus='vast')
for i in range(7): m.put(drum(60, .4), 4.80 - 1.75 * .70 ** i, .26 + .05 * i, wet=.2)
m.put(whoosh(.75, 300, 9000, .97, 45), 4.10, .5, (-.8, .8), wet=.2)
# The name.
m.put(boom(98, 26, 2.8, 1.0), HIT, 1.5, wet=.4, wetbus='vast'); m.put(drum(44, .9), HIT, .9); m.put(cut(load(H + 'metal_07.ogg')), HIT, .38, wet=.8, wetbus='vast'); m.put(speed(cut(load(H + 'metal_07.ogg')), .45), HIT + .02, .40, wet=.8, wetbus='vast'); m.put(zap(.8, 4), HIT, .30, (-.7, .7), wet=.4)
m.put(whoosh(1.5, 130, 5200, .16, 46), HIT + .03, .55, (0, .9, -.9, 0), wet=.5, wetbus='vast')
m.put(pad((36.7, 73.4, 110, 146.8, 220, 293.7), 2.75, 2600, 7) * (np.exp(-tt(2.75) * .65) * fade(int(2.75 * R), .005, .9))[:, None], HIT, 1.7, bus='score', wet=.4, wetbus='vast')
for f, d, p_ in ((587.3, .75, -.5), (880, .98, .1), (1174.7, 1.22, .6)): m.put(bell(f, 1.6), HIT + d, .10, p_, wet=.8, wetbus='vast')
m.finish('open.wav')
