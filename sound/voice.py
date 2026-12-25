# The guard's voice: two recorded shouts, made bigger and sent through the loudspeaker of a helmet.
import os, subprocess, wave, numpy as np
from scipy.signal import butter, sosfiltfilt, resample
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'art', 'source', 'voice'); R = 44100
def read(f):
    p = [n for n in os.listdir(D) if n.startswith(f)][0]
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(D, p), '-ac', '1', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True).stdout, np.float32).astype(float)
band = lambda x, a, b: sosfiltfilt(butter(2, [a, b], 'band', fs=R, output='sos'), x)
def shout(f, a, b, deep, out):
    x = read(f)[int(a * R):int(b * R)]; x = resample(x, int(len(x) / deep)); x /= abs(x).max()
    n = 500; x[:n] *= np.linspace(0, 1, n); x[-4000:] *= np.linspace(1, 0, 4000)
    # The voice itself, a pressed copy from the small loudspeaker with its two loud regions, and the rumble of a big chest.
    near = band(x, 110, 6500); box = np.tanh(band(x, 420, 3600) * 5) * .5; box = band(box, 380, 4200) + .55 * band(box, 1500, 2700); chest = band(np.tanh(x * 2), 90, 260)
    y = .55 * near + .75 * box + .5 * chest; y = np.concatenate([y, np.zeros(int(.3 * R))])
    # Bounces between the roofs.
    for d, g, top in ((.071, .2, 2600), (.137, .15, 1900), (.236, .1, 1300)): k = int(d * R); y[k:] += g * band(y, 200, top)[:-k]
    y *= .85 / abs(y).max(); w = wave.open(os.path.join(D, out), 'wb'); w.setparams((1, 2, R, 0, 'NONE', '')); w.writeframes((y * 32767).astype(np.int16).tobytes()); w.close(); print(out, round(len(y) / R, 2), 's')
shout('537816', .06, .62, .84, 'hey.wav'); shout('422724', 0, .52, .84, 'stop.wav')
