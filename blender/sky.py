# Turns the sky photo into public/art/sky.hdr (what is seen), env.hdr (what lights the scene) and sun.json.
# The photo's own houses and lamp posts are painted out, and the sun is taken out because the game has a real sun light.
import bpy, json, numpy as np, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public', 'art')
im = bpy.data.images.load(os.path.join(ROOT, 'art', 'source', 'furry_clouds', 'furry_clouds_4k.hdr'))
W, H = im.size
a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(H, W, 4)[:, :, :3].copy()  # row 0 is straight down
LUM = np.array([.2126, .7152, .0722], np.float32)
row = lambda deg: int(round((deg + 90) / 180 * H))
elev = (np.arange(H) + .5) / H * 180 - 90

# The sun: where it is, and how much light it gives compared with the sky.
lum = a @ LUM
ys, xs = np.nonzero(lum > lum.max() * .05)
sun_x, sun_e = float(xs.mean()), float(elev[int(ys.mean())])
area = (2 * np.pi / W) * (np.pi / H) * np.cos(np.radians(elev))[:, None]
yy, xx = np.mgrid[0:H, 0:W]
near = np.hypot((xx - xs.mean()) * np.cos(np.radians(sun_e)), yy - ys.mean())
glow = np.median(a[(near > 26) & (near < 34)], axis=0)
disc = near < 26
sun_rgb = ((a[disc] - glow) * np.broadcast_to(area, lum.shape)[disc][:, None]).clip(0).sum(axis=0)
a[disc] = glow
a = np.minimum(a, glow.max() * 1.2)

def smooth(m, r):  # box blur along x, wrapping round
    k = np.cumsum(np.concatenate([m[:, -r:], m, m[:, :r + 1]], axis=1), axis=1)
    return (k[:, 2 * r + 1:] - k[:, :-2 * r - 1])[:, :W] / (2 * r + 1)

# Lamp posts: fill across from both sides.
for x0, x1, top in ((1772, 1836, 14), (3486, 3566, 19.5), (3784, 3824, 7.5)):
    k = np.linspace(0, 1, x1 - x0)[None, :, None]
    rows = slice(row(-2), row(top))
    left, right = a[rows, x0 - 12:x0].mean(axis=1, keepdims=True), a[rows, x1:x1 + 12].mean(axis=1, keepdims=True)
    a[rows, x0:x1] = left * (1 - k) + right * k
# Houses and hills: mirror the sky above them down, more hazy toward the horizon.
TOP = 15.5
mask = np.zeros((1, W), np.float32); mask[0, :1690] = 1; mask[0, 4030:] = 1
mask = smooth(mask, 40)[0][None, :, None]
haze_row = np.median(a[row(2):row(5), 1900:2100].reshape(-1, 3), axis=0)
for y in range(row(-2), row(TOP)):
    e = elev[y]
    fill = a[min(H - 1, row(TOP + (TOP - e) * .55))]
    h = np.clip(1 - e / 13, 0, 1) ** 1.4
    keep = np.clip((e - (TOP - 1.5)) / 1.5, 0, 1)
    m = mask[0] * (1 - keep)
    a[y] = a[y] * (1 - m) + (fill * (1 - h) + haze_row * h) * m
# Everything below 0.6 degrees repeats the horizon, a little blurred, so nothing sharp is left there.
line = smooth(a[row(.7):row(1.6)].mean(axis=0)[None].transpose(2, 1, 0)[:, :, 0], 60).T
for y in range(row(-3), row(1.2)):
    k = np.clip((elev[y] - .5) / .7, 0, 1); a[y] = a[y] * k + line * (1 - k)

scale = 1.0 / float(np.median((a @ LUM)[row(5):]) * 2.2)
a *= scale; sun_rgb *= scale; line *= scale

def write(path, img):  # img with row 0 at the bottom; plain RGBE without packing
    img = img[::-1].clip(1e-6)
    m, e = np.frexp(img.max(axis=2)); f = np.ldexp(1.0, 8 - e)[..., None]
    out = np.concatenate([(img * f).clip(0, 255).astype(np.uint8), (e + 128).astype(np.uint8)[..., None]], axis=2)
    with open(path, 'wb') as o:
        o.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n' % img.shape[:2]); o.write(out.tobytes())

os.makedirs(OUT, exist_ok=True)
write(os.path.join(OUT, 'sky.hdr'), a[H // 2:])
env = a.reshape(H // 4, 4, W // 4, 4, 3).mean(axis=(1, 3))
ground = np.array([.26, .27, .28]) * float((line @ LUM).mean())
for y in range(env.shape[0] // 2):
    e = -((y + .5) / env.shape[0] * 180 - 90)
    k = np.clip(e / 25, 0, 1) ** .6
    env[y] = env[env.shape[0] // 2] * (1 - k) + ground * k
write(os.path.join(OUT, 'env.hdr'), env)
haze = [float(v) for v in np.median(line, axis=0)]
json.dump({'x': (sun_x + .5) / W, 'elevation': sun_e, 'light': [float(v) for v in sun_rgb], 'haze': haze}, open(os.path.join(OUT, 'sun.json'), 'w'), indent=1)
print('#sky sun', sun_rgb, 'elev', sun_e, 'haze', haze, 'mean', float((a[H // 2:] @ LUM).mean()))
if '--look' in sys.argv:
    t = (1 - np.exp(-a[H // 2:][::2, ::2] * 1.0)) ** (1 / 2.2); hh, ww, _ = t.shape
    o = bpy.data.images.new('look', ww, hh); b = np.ones((hh, ww, 4), np.float32); b[:, :, :3] = t; o.pixels.foreach_set(b.ravel())
    o.filepath_raw = os.path.join(ROOT, '.check', 'art', 'sky.png'); o.file_format = 'PNG'; o.save()
