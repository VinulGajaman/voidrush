"""Finishes the pictures of the film: eyelids, colours, halation, flashes, grain. python film/post.py <in folder> <out folder or .mp4> [frames or .wav] [opening]"""
import sys, os, json, math, subprocess, numpy as np, cv2
from concurrent.futures import ThreadPoolExecutor
R = 'D:/Vinul/Game/'; I = json.load(open(R + 'art/build/film.json')); T, W, F, N = I['marks'], I['wild'], I['fps'], I['frames']; G0, LAND = I['glass']['film'], I['land']['film']
cv2.setNumThreads(2); soft = lambda k: (lambda k: k * k * (3 - 2 * k))(min(1, max(0, k)))
LUM = np.array([.0722, .7152, .2126], np.float32)
def eyelids(t):
    """How far the eyes are open, and how sharp they see."""
    keys = [(0, 0), (1.35, 0), (1.75, .34), (2.05, .22), (2.35, 0), (2.6, 0), (3.05, .62), (3.5, .5), (3.72, 0), (3.86, 0), (4.25, .95), (4.5, 1), (5.62, 1), (5.72, 0), (5.88, 1), (T['right'] + 2.3, 1), (T['right'] + 2.38, 0), (T['right'] + 2.52, 1), (T['sit'] + .5, 1), (T['sit'] + .6, 0), (T['sit'] + .75, 1), (T['hands'] + .2, 1), (T['hands'] + .29, 0), (T['hands'] + .42, 1)]
    o = 1.0
    for (a, x), (b, y) in zip(keys, keys[1:]):
        if a <= t <= b: o = x + (y - x) * soft((t - a) / (b - a)); break
    return o, max(0, 1 - max(0, t - 1.5) / 3.6)
yy = xx = None
def finish(im, t, f):
    """`im`: 0 to 1, blue green red, as the renderer shows it."""
    global yy, xx
    if 1400 < im.shape[1] < 1920: im = cv2.resize(im, (1920, 1080), interpolation=cv2.INTER_LANCZOS4)
    h, w = im.shape[:2]
    if yy is None or yy.shape != (h, w): yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); yy = yy / h - .5; xx = xx / w - .5
    k = w / 1720; open_, blur = eyelids(t)
    if blur > .01: im = cv2.GaussianBlur(im, (0, 0), .1 + 20 * k * blur ** 1.4)
    # Hits: the picture rushes toward its middle and the colours part.
    hit = 0
    for at, much, fade in ((T['burst'], .7, .16), (T['alarm'], .25, .1), (G0, 1.0, .16), (W['set'], .35, .14), (W['again'] + .05, .8, .22), (LAND, .7, .14)):
        if t >= at - .02: hit += much * math.exp(-max(0, t - at) / fade)
    if hit > .03:
        acc = im.copy(); n = 7
        for i in range(1, n): s = 1 + .012 * i * hit; acc += cv2.warpAffine(im, np.float32([[s, 0, w / 2 * (1 - s)], [0, s, h / 2 * (1 - s)]]), (w, h), borderMode=cv2.BORDER_REPLICATE)
        im = acc / n
    ca = .0009 + .006 * min(1, hit)
    for c, s in ((0, 1 - ca), (2, 1 + ca)): im[..., c] = cv2.warpAffine(im[..., c], np.float32([[s, 0, w / 2 * (1 - s)], [0, s, h / 2 * (1 - s)]]), (w, h), borderMode=cv2.BORDER_REPLICATE)
    im = np.clip(im, 0, 1) ; l = (im @ LUM)[..., None]
    # Rich but true: skin stays warm, light stays blue, and only the very strongest colours are held back a little.
    mx, mn = im.max(2, keepdims=True), im.min(2, keepdims=True); sat = (mx - mn) / (mx + 1e-4); red = np.clip((im[..., 2:3] - np.maximum(im[..., 1:2], im[..., 0:1])) * 3.2, 0, 1); spark = np.clip((im[..., 0:1] - im[..., 1:2] * 1.06) * 7, 0, 1) * np.clip((im[..., 0:1] - .38) * 4, 0, 1); en = I['energy'][min(f, N - 1)]
    keep = 1.12 - .30 * sat ** 2 + .10 * red; outside = soft((t - G0 + .4) / .5) * (1 - soft((t - W['back']) / .4) * (1 - soft((t - W['ahead']) / .5))); keep = keep + .04 * outside; im = l + (im - l) * keep
    # Deep blacks, a long quiet middle, hard bright openings.
    l = np.clip(im @ LUM, 0, 1)[..., None]; gain = 1.08 + .10 * outside; x = l * gain; y = np.clip((x - .022) / .978, 0, 1); y = y ** 1.20; y = y * (1 + .55 * y) / (1 + .55 * y * y); im = im * (y / (l + 1e-4)); l = y
    im = im * (np.float32([1.12, 1.01, .90]) * (1 - l) + np.float32([.94, 1.0, 1.045]) * l)
    # Light spills over: a soft glow, a red rim on film, and long streaks as wide lenses draw them.
    small = cv2.resize(im, (w // 4, h // 4), interpolation=cv2.INTER_AREA); hot = np.clip(small - .62, 0, 1) * 1.6; g1, g2 = cv2.GaussianBlur(hot, (0, 0), 3.2 * k), cv2.GaussianBlur(hot, (0, 0), 17 * k); st = cv2.GaussianBlur(np.clip(small - .80, 0, 1) * 2, (0, 0), sigmaX=62 * k, sigmaY=.8)
    glow = .20 * g1 * np.float32([.8, .8, 1.15]) + .34 * g2 + .30 * st * np.float32([1.35, .85, .45]); im = 1 - (1 - np.clip(im, 0, 1)) * (1 - np.clip(cv2.resize(glow, (w, h)), 0, 1))
    # Flashes on the beats.
    fl = sum(a * math.exp(-max(0, t - at) / fade) * (t >= at - .021) for at, a, fade in ((T['burst'], .55, .10), (G0, .85, .075), (W['set'], .42, .12)))
    # Running through the name: its light bursts past the lens and dies away.
    b = .85 * math.exp(-max(0, t - 940 / F) / .12) * (t >= 939.5 / F)
    if b > .01: im = 1 - (1 - np.clip(im, 0, 1)) * (1 - b * np.exp(-((xx - .03) ** 2 * 2 + (yy + .1) ** 2 * 2.4))[..., None] * np.float32([1, .78, .42]))
    if fl > .01: r2 = xx ** 2 * 1.6 + yy ** 2; fall = np.exp(-r2 * 3.0)[..., None]; im = 1 - (1 - im) * (1 - np.clip(fl * fall * np.float32([1, .93, .82]), 0, 1))
    im *= (1 - .55 * np.clip((xx ** 2 * 1.15 + yy ** 2 * .9), 0, 1) ** 1.05 * 1.5)[..., None]
    rng = np.random.default_rng(f); g = cv2.GaussianBlur(rng.normal(size=(h, w)).astype(np.float32), (0, 0), .75 * max(k, .5)); im += (g * .0045 * (1 - .5 * l[..., 0]))[..., None] * np.float32([1.1, 1, 1])
    if open_ < .999:
        # Two lids that meet a little below the middle, soft and warm at the edge.
        o = open_ * .74; curve = 1 - (xx * 1.55) ** 2 * .75; top = .06 - o * curve; bot = .06 + o * .85 * curve; e = .035 + .09 * open_; m = np.clip((yy - top) / e, 0, 1) * np.clip((bot - yy) / e, 0, 1); m = m * m * (3 - 2 * m); im = im * m[..., None] + ((1 - m) * (.010 if open_ > .02 else .004))[..., None] * np.float32([.5, .6, 1.4])
    im *= soft(t / .4) if t < .4 else 1
    return np.clip(im, 0, 1)
HIT = 5.0
def opening(im, t, f):
    """The new opening (blender/logo.py): cold night, warm lamps, light that spills, and a hard hit when the name lights up."""
    if im.shape[1] < 1920: im = cv2.resize(im, (1920, 1080), interpolation=cv2.INTER_CUBIC)
    h, w = im.shape[:2]; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); yy = yy / h - .5; xx = xx / w - .5; k = w / 1720; hit = sum(a * math.exp(-max(0, t - at) / b) for at, a, b in ((2.84, .55, .16), (HIT, 1.15, .15)) if t >= at - .021); zoom = lambda m, s: cv2.warpAffine(m, np.float32([[s, 0, w / 2 * (1 - s)], [0, s, h / 2 * (1 - s)]]), (w, h), borderMode=cv2.BORDER_REPLICATE)
    if hit > .03: im = sum(zoom(im, 1 + .013 * i * hit) for i in range(8)) / 8
    im = im.copy(); ca = .0010 + .006 * min(1, hit)
    for c, s in ((0, 1 - ca), (2, 1 + ca)): im[..., c] = zoom(im[..., c], s)
    # Cold shadows, warm lights, deep blacks.
    l = np.clip(im @ LUM, 0, 1)[..., None]; im = l + (im - l) * 1.22; y = np.clip((l - .012) / .988, 0, 1); y = y ** 1.02 * 1.10; im = np.clip(im * (y / (l + 1e-4)), 0, 1.2); im = im * (np.float32([1.16, 1.02, .86]) * (1 - l) + np.float32([.95, 1.0, 1.04]) * l)
    small = cv2.resize(im, (w // 4, h // 4), interpolation=cv2.INTER_AREA); hot = np.clip(small - .42, 0, 1) * 1.7; g1, g2 = cv2.GaussianBlur(hot, (0, 0), 3.5 * k), cv2.GaussianBlur(hot, (0, 0), 22 * k); st = cv2.GaussianBlur(np.clip(small - .74, 0, 1) * 2.4, (0, 0), sigmaX=85 * k, sigmaY=.8)
    glow = .22 * g1 + (.42 + .5 * min(1, hit)) * g2 + .34 * st * np.float32([1.4, .85, .45]); im = 1 - (1 - np.clip(im, 0, 1)) * (1 - np.clip(cv2.resize(glow, (w, h)), 0, 1))
    fl = .80 * math.exp(-max(0, t - HIT) / .085) * (t >= HIT - .021); im = 1 - (1 - im) * (1 - np.clip(fl * np.exp(-(xx ** 2 * 1.0 + yy ** 2 * 5) * 3)[..., None] * np.float32([1, .90, .74]), 0, 1))
    im *= (1 - 1.05 * np.clip(xx ** 2 * 1.1 + yy ** 2 * .9, 0, 1))[..., None]; g = cv2.GaussianBlur(np.random.default_rng(f).normal(size=(h, w)).astype(np.float32), (0, 0), .75); im += (g * .0045)[..., None]
    return np.clip(im * soft(t / .35) * soft((7.76 - t) / .55), 0, 1)
FINISH = opening if 'opening' in sys.argv else (lambda im, t, f: finish(im, 1000., N - 1)) if 'menu' in sys.argv else finish; sys.argv = [a for a in sys.argv if a not in ('opening', 'menu')]
def one(src, f):
    p = f'{src}/{f:04d}.png'; im = cv2.imread(p, cv2.IMREAD_UNCHANGED)
    if im is None: return None
    d = 65535 if im.dtype == np.uint16 else 255; return (FINISH(im[..., :3].astype(np.float32) / d, f / F, f) * 255 + .5).astype(np.uint8)
if __name__ == '__main__':
    src, out = sys.argv[1:3]; wav = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3].endswith('.wav') else None; frames = [int(v) for v in sys.argv[3].split(',')] if len(sys.argv) > 3 and not wav else sorted(int(p[:4]) for p in os.listdir(src) if p.endswith('.png'))
    if out.endswith('.mp4'):
        a = one(src, frames[0]); h, w = a.shape[:2]
        ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{w}x{h}', '-r', str(F), '-i', '-', *(['-i', wav, '-c:a', 'aac', '-b:a', '256k', '-shortest'] if wav else ['-an']), '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'film', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
        for _ in range(frames[0]): ff.stdin.write(bytes(w * h * 3))  # The eyes are still shut.
        with ThreadPoolExecutor(6) as ex:
            for i in range(0, len(frames), 24):
                for im in ex.map(lambda f: one(src, f), frames[i:i + 24]): ff.stdin.write(im.tobytes())
        ff.stdin.close(); print(ff.wait(), len(frames), 'pictures')
    else:
        os.makedirs(out, exist_ok=True)
        for f in frames:
            im = one(src, f); l = (im @ LUM[::1]).ravel(); mx, mn = im.max(2).astype(float), im.min(2).astype(float); print(f, np.percentile(l, (10, 50, 90, 99)).round(), 'sat', round(float(np.mean((mx - mn) / (mx + 1))), 2)); cv2.imwrite(f'{out}/{f:04d}.png', im)
