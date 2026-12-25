"""Puts the photographed twigs together into one picture: leaves_color.png (with shape) and leaves_normal.png (direction, shade). Run with Blender."""
import OpenImageIO as oiio, numpy as np, json, os
D = 'art/forest/cards/'; info = json.load(open(D + 'cards.json')); S = 2048
col = np.zeros((S, S, 3), 'f4'); alp = np.zeros((S, S), 'f4'); nor = np.zeros((S, S, 3), 'f4'); nor[..., 2] = 1; ao = np.ones((S, S), 'f4'); rng = np.random.default_rng(5)
def load(name):
    i = oiio.ImageInput.open(D + name + '.exr'); px = []; ch = []; k = 0
    while i.seek_subimage(k, 0): sp = i.spec(); px.append(np.asarray(i.read_image(k, 0, 0, sp.nchannels, 'float')).reshape(sp.height, sp.width, -1)); ch += sp.channelnames; k += 1
    i.close(); px = np.concatenate(px, -1)
    get = lambda key, part: px[..., next(k for k, c in enumerate(ch) if key.lower() in c.lower().replace(' ', '') and c.split('.')[-1] in part)]
    a = np.clip(px[..., next(k for k, c in enumerate(ch) if 'combined' in c.lower() and c.endswith('A'))], 0, 1)
    c = np.stack([get('diffusecolor', 'R'), get('diffusecolor', 'G'), get('diffusecolor', 'B')], -1); n = np.stack([get('normal', 'X'), get('normal', 'Y'), get('normal', 'Z')], -1); o = get('ambientocclusion', 'RV'); return c, a, n, o
def spread(c, a, steps=40):
    """Colour runs on under the border, so that no dark edge shows in small sizes."""
    c = c * (a[..., None] > 0.02); w = np.clip(a, 0, 1).copy(); c = np.where(a[..., None] > 0.02, c, 0); w = (a > 0.02).astype('f4'); out = c.copy()
    for _ in range(steps):
        s = sum(np.roll(out * w[..., None], d, ax) for d in (1, -1) for ax in (0, 1)); k = sum(np.roll(w, d, ax) for d in (1, -1) for ax in (0, 1)); fill = (w == 0) & (k > 0); out[fill] = s[fill] / k[fill][:, None]; w[fill] = 1
    mean = c[a > 0.5].mean(0) if (a > 0.5).any() else 0; out[w == 0] = mean; return out
def put(x, y, c, a, n, o, cut=False):
    h, w = a.shape; whole = np.maximum(a, 1e-3)[..., None]; firm = (a > 0.9) if (a > 0.9).mean() > 0.01 else (a > 0.5); a = np.minimum(1, a * 1.5); a = a * np.clip(c.sum(-1) / np.maximum(a, 1e-3) / 0.03 - 0.4, 0, 1) if cut else a; full = lambda v: spread(np.where(firm[..., None], v / whole, 0), firm.astype('f4'))  # Half-covered dots at the border take their colour from the firm ones beside them.
    col[y:y + h, x:x + w] = full(c); alp[y:y + h, x:x + w] = a; m = full(n); m[..., 2] = np.abs(m[..., 2]) + 0.15; m /= np.linalg.norm(m, axis=-1, keepdims=True) + 1e-6; nor[y:y + h, x:x + w] = m; ao[y:y + h, x:x + w] = full(np.repeat(o[..., None], 3, -1))[..., 0]
for j in range(4): put(512 * j, 0, *load(f'fir{j}'))
for j, name in enumerate(['small0', 'small1', 'island0', 'island1']): put(512 * j, 1024, *load(name))
for j, name in enumerate(['fernb', 'fernc']): put(512 * j, 1536, *load(name))
for j, name in enumerate(['vinea', 'vineb']): put(1536 + 256 * j, 1536, *load(name))
# Moss that hangs down in beards: thousands of thin threads, thick at the top, torn at the bottom.
k = 3; n = 512 * k; a = np.zeros((n, n), 'f4'); c = np.zeros((n, n, 3), 'f4'); m = np.zeros((n, n, 3), 'f4'); m[..., 2] = 1; yy, xx = np.mgrid[0:n, 0:n]
long = lambda x: (0.42 + 0.3 * np.sin(x * 9 + 1) * np.sin(x * 23) + 0.22 * np.sin(x * 4.2 + 2)) 
for t in range(1500):
    x0 = rng.beta(1.6, 1.6); L = np.clip(long(x0) * rng.uniform(0.35, 1.25), 0.05, 0.97); s = np.linspace(0, 1, int(L * n)); ph = rng.uniform(0, 6.28, 3); x = (0.03 + 0.94 * x0) * n + n * (0.012 * np.sin(s * 5 + ph[0]) + 0.006 * np.sin(s * 17 + ph[1]) + 0.003 * np.sin(s * 47 + ph[2])) * s ** 0.6 + (0.5 - x0) * n * 0.1 * s
    w = rng.uniform(1.6, 4.6) * (1 - 0.75 * s) * (0.75 + 0.5 * np.sin(s * 60 + ph[1]) ** 2); tone = rng.uniform(0.55, 1.5); base = np.array([0.105, 0.125, 0.032]) * tone * (1 + rng.uniform(-0.2, 0.25, 3)); y = (s * L * n).astype(int)
    for d in range(-5, 6):
        ix = np.clip((x + d).astype(int), 0, n - 1); hit = np.abs(d) <= w; a[y[hit], ix[hit]] = 1; c[y[hit], ix[hit]] = base * (0.62 + 0.38 * (1 - (d / 5.5) ** 2)); m[y[hit], ix[hit], 0] = d / np.maximum(w[hit], 1) * 0.7
def small(v): return v.reshape(512, k, 512, k, -1).mean((1, 3))
A = small(a)[..., 0]; put(1024, 1536, small(c), A, small(m) * A[..., None], (0.55 + 0.45 * np.linspace(0, 1, 512)[:, None] ** 0.5) * A)
srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.clip(v, 1e-6, None) ** (1 / 2.4) - 0.055)
def save(file, v): v = (np.clip(v, 0, 1) * 255 + 0.5).astype('u1'); o = oiio.ImageOutput.create(file); o.open(file, oiio.ImageSpec(S, S, v.shape[2], 'uint8')); o.write_image(v); o.close()
save('art/forest/leaves_color.png', np.dstack([srgb(np.clip(col, 0, 1)), alp])); save('art/forest/leaves_normal.png', np.dstack([nor[..., :2] * 0.5 + 0.5, ao]))
view = np.dstack([srgb(np.clip(col, 0, 1)) * alp[..., None] + 0.45 * (1 - alp[..., None])]); save('.check/atlas.png', view)
print('mean colours', [np.round(col[y:y + 512, x:x + 512][alp[y:y + 512, x:x + 512] > 0.5].mean(0), 3).tolist() for y in (0, 1024, 1536) for x in (0, 512, 1024, 1536)])
