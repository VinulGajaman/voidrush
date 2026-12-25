# Cleans the breathing recording (CC0, opengameart.org) and writes public/art/breath.wav: every breath starts on a full second.
import wave, os, numpy as np
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
w = wave.open(os.path.join(R, 'art', 'source', 'breathing_tired', 'breathing_tired.wav')); sr = w.getframerate()
a = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2).mean(1) / 32768
N, H = 1024, 256; win = np.hanning(N)
S = np.array([np.fft.rfft(a[i:i + N] * win) for i in range(0, len(a) - N, H)])
t = np.arange(len(S)) * H / sr
floor = np.abs(S[((t > .75) & (t < 1.15)) | ((t > 1.95) & (t < 2.35))]).mean(0)
gain = np.clip(1 - 1.7 * floor / np.maximum(np.abs(S), 1e-9), .04, 1); gain = (gain + np.roll(gain, 1, 0) + np.roll(gain, -1, 0)) / 3
f = np.fft.rfftfreq(N, 1 / sr); gain *= np.clip((f - 90) / 120, 0, 1)
out = np.zeros(len(a)); norm = np.zeros(len(a)) + 1e-6
for k, s in enumerate(S * gain): i = k * H; out[i:i + N] += np.fft.irfft(s) * win; norm[i:i + N] += win ** 2
out /= np.maximum(norm, .2); parts = []
for x0, x1 in ((.1, .62), (1.24, 1.76), (2.38, 2.96)):
    p = out[int(x0 * sr):int(x1 * sr)].copy(); n = int(.05 * sr); p[:n] *= np.linspace(0, 1, n); p[-n:] *= np.linspace(1, 0, n)
    P = np.abs(np.fft.rfft(p)); q = np.fft.rfftfreq(len(p), 1 / sr); print('breath', round(x1 - x0, 2), 's, middle of its sound', int((P * q).sum() / P.sum()), 'Hz')
    p *= .16 / np.sqrt((p ** 2).mean()); parts.append(np.concatenate([np.tanh(p), np.zeros(sr - len(p))]))
o = wave.open(os.path.join(R, 'public', 'art', 'breath.wav'), 'wb'); o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr)
o.writeframes((np.concatenate(parts) * 32000).astype('<i2').tobytes()); o.close()
