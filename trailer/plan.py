"""The trailer on paper: what is seen when. Counted in beats of the music (130 a minute).
A clip is pinned down by pairs (beat, its frame); between them its speed swells and sinks, that makes the ramps.
The s… clips were filmed with a high-speed camera (40 % speed): 1 frame per frame is slow motion there, 2.5 is real time."""
import os, json, numpy as np
from scipy.ndimage import gaussian_filter1d
R = 'D:/Vinul/Game/'; BPM = 130; BEAT = 60 / BPM; FPS = 60; FB = BEAT * FPS
CLIPS = [   # begin, clip, pins, brightness, the cut before it
    (1.0, 'a-leap', [(1, 60)], 1.09, 'fade'), (6, 'a-crane', [(7, 196)], 1.03, 'fade'), (10.6, 's1-leap', [(11.6, 107)], 1.06, 'fade'), (15.3, None, [], 1, 'cut'),
    (16, 's1-bill', [(16, 62), (17.2, 96), (18.3, 150), (20, 288)], 1.21, 'flash'), (20, 'a-leap', [(20.4, 242)], 1.12, 'whipl'), (24, 'a-wall', [(24.4, 194)], 1.03, 'spin'), (27, 'b-train', [(28.5, 342)], 1.06, 'whipu'),
    (30, 's2-heli', [(30, 60), (31.2, 129), (32.5, 180), (34, 300)], 1.06, 'whipd'), (34, 's3-wreck', [(34, 0), (35.8, 55), (37, 90), (38.4, 170), (40, 318)], 1.18, 'zoom'), (40, 's3-smash', [(40, 100), (41.3, 214), (42.8, 257), (44, 292)], 1.15, 'whipr'),
    (44, 'c-getin', [(44, 60), (45.5, 150), (47, 225)], 1.18, 'glass'), (47, 'c-carnight', [(47, 14)], 1.24, 'flash'), (53, 'c-carday', [(54, 456)], 1.09, 'slices'), (56, 'c-carnight', [(56.4, 487)], 1.24, 'zoom'),
    (60, 'i-tunnel', [(60, 90), (63, 180), (66, 330), (68, 468)], 1.27, 'void'),
    (68, 'e-falls', [(68, 322)], 0.72, 'flash'), (72, 's5-timber', [(72, 0), (73.5, 50), (74.5, 85), (76, 262)], 1.03, 'whipl'), (76, 'e-vine', [(76.8, 208)], 1.06, 'spin'), (79, 'e-cable', [(79.6, 153)], 1.03, 'whipu'),
    (82, 's5-leap', [(82, 60), (83.5, 160), (86, 234)], 1.03, 'slices'), (86, 'f-ride', [(86, 300)], 1.06, 'zoom'), (89, 's4-flip', [(89, 0), (90, 45), (93, 133)], 1.00, 'whipd'), (93, 'f-flip', [(93, 53)], 1.00, 'cut'),
    (95, 'h-whip', [(95, 60)], 1.06, 'spin'), (97.5, 'g-giant', [(97.5, 118), (100, 215)], 1.06, 'whipl'), (100, 's4-falls', [(100, 60), (104, 185)], 1.03, 'fade'),
    (104, 's2-dive', [(104, 0), (106, 62), (108, 240)], 1.03, 'glass'), (108, 'd-flynight', [(108, 560)], 1.42, 'zoom'), (112, 'g-wild', [(112, 238)], 1.03, 'whipr'), (116, 'h-cave', [(116, 46)], 1.00, 'flash'),
    (120, 'b-collapse', [(120, 235)], 1.06, 'punch'), (121, 'e-rocks', [(121, 90)], 1.09, 'punch'), (122, 'c-carnight', [(122, 70)], 1.24, 'punch'), (123, 'a-zip', [(123, 195)], 1.09, 'punch'), (124, 'f-ride', [(124, 440)], 1.06, 'punch'), (125, 'd-flyday', [(125, 598)], 1.12, 'punch'),
    (126, 'b-train', [(126, 240)], 1.06, 'punch'), (126.5, 'e-falls', [(126.5, 195)], 1.06, 'punch'), (127, 'c-carday', [(127, 470)], 1.09, 'punch'), (127.5, 'f-flip', [(127.5, 40)], 1.00, 'punch'),
    (128, 'd-flynight', [(128, 793)], 1.42, 'zoom'), (132, None, [], 1, 'glass'),
]
TEXTS = [   # from, to, words, how
    (2.4, 5.5, 'It starts with one step', 'quiet'), (7.4, 10.2, 'Don’t look down', 'quiet'),
    (16.0, 18.2, 'RUN', 'big'), (20.5, 22.3, 'JUMP', 'big'), (24.6, 26.2, 'CLIMB', 'big'), (28.4, 29.7, 'SLIDE', 'big'), (31.2, 33.0, 'HANG ON', 'big'), (36.0, 37.6, 'DODGE', 'big'), (41.35, 43.0, 'BREAK', 'big'),
    (48.0, 50.4, 'DRIVE', 'big'), (60.9, 63.4, 'The city ends', 'quiet'), (64.4, 67.4, 'The wild begins', 'quiet'),
    (68.4, 70.4, 'RUN WILD', 'big'), (73.4, 75.0, 'LOOK OUT', 'big'), (76.8, 78.3, 'SWING', 'big'), (83.7, 85.2, 'LEAP', 'big'), (86.4, 88.4, 'RIDE', 'big'), (100.5, 103.4, 'Breathe', 'quiet'), (105.4, 107.4, 'FLY', 'big'),
    (134.0, 138.3, 'How far can you go?', 'quiet'),
]
LOGO = 139.0   # the logo film begins here, with its own sound
FILM = 9.0; END = LOGO * BEAT + FILM + .3; FRAMES = round(END * FPS)
HITS = [16, 20, 24, 30, 36, 41.35, 47, 56, 60, 68, 72, 86, 104, 108, 112, 116, 120, 121, 122, 123, 124, 125, 126, 127, 128, 132]   # the picture jolts
def frames(i):
    """(first film frame, last + 1, function film frame -> frame of the clip)"""
    b, _, pins, _, _ = CLIPS[i]; nxt = CLIPS[i + 1][0] if i + 1 < len(CLIPS) else LOGO; a, z = round(b * FB), round(nxt * FB)
    if len(pins) == 1: at, f = pins[0]; return a, z, lambda n: f + n - at * FB
    if not pins: return a, z, None
    x = np.array([p[0] * FB for p in pins]); y = np.array([p[1] for p in pins], float); t = np.arange(a - 40, z + 60)   # never under 1: every picture is a new one
    v = np.diff(y) / np.diff(x); v = np.maximum(1, gaussian_filter1d(v[np.clip(np.searchsorted(x, t + .5) - 1, 0, len(v) - 1)], 5, mode='nearest')); s = np.concatenate([[0], np.cumsum(v)])[:-1]; s += y[1] - np.interp(x[1], t, s)
    return a, z, lambda n: float(np.interp(n, t, s))
if __name__ == '__main__':
    import subprocess
    print('length', round(END, 2), 'frames', FRAMES)
    for i, (b, c, pins, *_ ) in enumerate(CLIPS):
        if not c: continue
        n = os.path.getsize(f'{R}art/build/reel/{c}.mp4') and int(subprocess.check_output(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'v', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', f'{R}art/build/reel/{c}.mp4']).decode().strip().strip(','))
        a, z, f = frames(i); s = [f(k + 1) - f(k) for k in range(a, z)]; bad = f(a) < -.5 or f(z) > n or min(s) < .9
        print(f'{b:6} {c:11} {f(a):5.0f}-{f(z):4.0f} of {n} speed {min(s):.2f}-{max(s):.2f}', '<<<' if bad else '')
