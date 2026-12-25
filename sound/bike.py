"""The motor of the rally bike, from a real one: "motorbike crm 250 cc onboard ride pullaway" by martian (freesound.org/s/148868, CC0).
Finds how fast the engine turns at every moment, evens that out, and lays short pieces of the ride against each other into loops that never
repeat themselves noticeably: one row with the throttle open, one with it closed. Writes public/art/bike.ogg and src/bike/turns.ts.

    ffmpeg -i 148868_84709-hq.mp3 -ac 1 -ar 44100 bike.wav && python sound/bike.py bike.wav
"""
import subprocess, sys, tempfile
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfiltfilt, stft

ROOT, R, HOP = Path(__file__).resolve().parent.parent, 44100, 512
OPEN, CLOSED = [52, 64, 78, 94, 108], [35, 44, 55, 68, 84]      # thumps a second at which the loops are made
SECONDS, PAD = 2.6, 0.05
rnd = np.random.default_rng(5)


def follow(x, lo, hi, size, steps, stiff):
    """Thumps a second at every moment: the way through time on which the overtones fit best."""
    F, T, Z = stft(x, R, nperseg=size, noverlap=size - HOP, nfft=32768); df = F[1]; S = np.log(abs(Z[:int(1500 / df)]) + 1e-7); k = int(60 / df) | 1
    c = np.cumsum(np.pad(S, ((k // 2 + 1, k // 2), (0, 0)), 'edge'), 0); W = np.clip(S - (c[k:] - c[:-k]) / k, -1, 3)
    f = np.geomspace(lo, hi, steps); fit = np.empty((steps, W.shape[1])); h = np.arange(1, 13)
    for i, f0 in enumerate(f): g = h[h * f0 < 1350]; w = 1 / np.sqrt(g); fit[i] = ((W[np.round(g * f0 / df).astype(int)] - 0.6 * W[np.round((g - 0.5) * f0 / df).astype(int)]) * w[:, None]).sum(0) / w.sum()
    best, come, M, all_ = fit[:, 0].copy(), np.zeros(fit.shape, int), 6, np.arange(steps)
    for t in range(1, fit.shape[1]):
        c = np.full((2 * M + 1, steps), -1e9)
        for d in range(-M, M + 1): a, b = max(0, -d), steps - max(0, d); c[d + M, a:b] = best[a + d:b + d] - stiff * abs(d)
        j = c.argmax(0); come[:, t] = all_ + j - M; best = c[j, all_] + fit[:, t]
    p = [int(best.argmax())]
    for t in range(fit.shape[1] - 1, 0, -1): p.append(int(come[p[-1], t]))
    p = np.array(p[::-1]); return T, f[p], fit[p, np.arange(len(p))]


def even(x, T, f0, to):
    """The same sound with every thump equally long."""
    n = np.arange(len(x)); pace = np.interp(n / R, T, f0) / to; way = np.concatenate([[0], np.cumsum(pace)[:-1]]); return np.interp(np.arange(int(way[-1])), way, x), way


def loop(pieces, period):
    """Lays pieces of 7 to 13 thumps over each other, each where its waves meet those of the one before; the last one meets the first."""
    over, out = int(2.5 * period), None; fade = np.sin(np.linspace(0, np.pi / 2, over)) ** 2; last = -1
    def join(tail, src, at):
        s = np.arange(max(0, at - int(period / 2)), at + int(period / 2), 2); s = s[s + over < len(src)]; low = sosfiltfilt(LOW, tail)
        c = [np.dot(low, y) / (np.linalg.norm(y) + 1e-9) for y in (sosfiltfilt(LOW, src[i:i + over]) for i in s)]; j = int(np.argmax(c)); return int(s[j]), c[j] / (np.linalg.norm(low) + 1e-9)
    fits = []
    while out is None or len(out) < SECONDS * R:
        k = int(rnd.integers(len(pieces))); src = pieces[k]; long = int(rnd.integers(7, 14) * period); long = min(long, len(src) - int(period) - 1)
        if long < over * 1.6: continue
        at = int(rnd.integers(0, len(src) - long)) ;
        if out is None: out = src[at:at + long].copy(); continue
        at, good = join(out[-over:], src, at); piece = src[at:at + long]
        if good < 0.55 and rnd.random() < 0.93: continue
        fits.append(good); gain = np.clip(np.std(out[-over:]) / (np.std(piece[:over]) + 1e-9), 0.7, 1.4); piece = piece * np.linspace(gain, 1, len(piece))
        out[-over:] = out[-over:] * (1 - fade) + piece[:over] * fade; out = np.concatenate([out, piece[over:]])
    # The end runs into the beginning.
    end = len(out) - over; at, good = join(out[:over], out, end - int(period)); body = out[:at].copy(); body[:over] = out[:over] * fade + out[at:at + over] * (1 - fade); fits.append(good)
    return body, np.mean(fits)


LOW = butter(3, 900, 'low', fs=R, output='sos')
if __name__ == '__main__':
    r, x = wavfile.read(sys.argv[1]); assert r == R; x = x[:int(27.4 * R)] / 32768; x = sosfiltfilt(butter(2, 28, 'high', fs=R, output='sos'), x)
    T, f0, good = follow(x, 26, 125, 8192, 420, 0.03); slope = np.gradient(np.convolve(np.log(f0), np.ones(17) / 17, 'same'), HOP / R)
    sound, table = [], {}; where = 0.0
    for name, levels in (('OPEN', OPEN), ('CLOSED', CLOSED)):
        for f in levels:
            period = R / f; mine = (abs(np.log(f0 / f)) < (0.17 if name == 'OPEN' else 0.36 if f < 40 else 0.2)) & (good > (0.45 if f < 40 else 0.75)) & ((slope > -0.06) if name == 'OPEN' else (slope < 0.03)); pieces = []
            edges = np.flatnonzero(np.diff(np.concatenate([[0], mine.astype(int), [0]])))
            for a, b in zip(edges[::2], edges[1::2]):
                if (b - a) * HOP / R < 0.22: continue
                y, _ = even(x[a * HOP:b * HOP], T[a:b] - T[a], f0[a:b], f)
                if len(y) > R * 0.4:    # once more, finer: what is still uneven
                    T2, g2, _ = follow(y, f * 0.95, f * 1.05, 8192, 60, 0.02); y, _ = even(y, T2, np.convolve(np.pad(g2, 4, 'edge'), np.ones(9) / 9, 'valid'), f)
                pieces.append(y / (np.std(y) + 1e-9))
            body, fit = loop(pieces, period); body *= 0.16 / np.std(body); pad = int(PAD * R); long = len(body)
            around = np.concatenate([body[-pad:], body, body[:pad]]); print(f'{name} {f}: {len(pieces)} pieces, {sum(map(len, pieces)) / R:.1f} s of ride -> {long / R:.2f} s, waves meet {fit:.2f}, peak {abs(body).max():.2f}')
            table.setdefault(name, []).append([f, round(where + PAD, 5), round(long / R, 5)]); sound.append(around); where += len(around) / R
    whole = np.concatenate(sound); whole = np.tanh(whole * 1.05) / 1.05
    with tempfile.TemporaryDirectory() as d:
        wavfile.write(f'{d}/b.wav', R, (np.clip(whole, -1, 1) * 32767).astype('int16')); subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{d}/b.wav', '-c:a', 'libvorbis', '-q:a', '5', str(ROOT / 'public/art/bike.ogg')], check=True)
    row = lambda name: '[' + ', '.join(f'[{f}, {a}, {b}]' for f, a, b in table[name]) + ']'
    (ROOT / 'src/bike/turns.ts').write_text(f"/** Written by sound/bike.py: where the loops of the motor lie in bike.ogg. Thumps a second, begin and length in seconds. */\nexport const OPEN = {row('OPEN')} as const;\nexport const CLOSED = {row('CLOSED')} as const;\n", newline='\n')
