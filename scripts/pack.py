# Makes the game data small for the web: python scripts/pack.py <folder with the built game>
# Reads public/art (the masters stay as they are) and replaces the big files in <folder>/art.
#   models: every number becomes the small difference to the one before it, sorted by byte, then gzip
#   photos: AVIF with full colour resolution
#   skies:  a tiny, exact, soft picture plus a photo of what is different from it, so that no bands appear
import gzip, io, json, os, struct, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); ART = os.path.join(ROOT, 'public', 'art'); OUT = os.path.join(sys.argv[1], 'art')
FORMAT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; PARTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
report = []

def avif(im, name, quality):
    if im.mode not in ('RGB', 'RGBA'): im = im.convert('RGBA' if 'A' in im.getbands() or 'transparency' in im.info else 'RGB')
    b = io.BytesIO(); im.save(b, 'AVIF', quality=quality, subsampling='4:4:4', speed=5, max_threads=2)
    back = np.asarray(Image.open(io.BytesIO(b.getvalue())).convert('RGB'), np.float32); was = np.asarray(im.convert('RGB'), np.float32)
    if im.mode == 'RGBA':  # What cannot be seen does not count.
        seen = np.asarray(im)[..., 3] > 0; back, was = back[seen], was[seen]
    report.append((float(10 * np.log10(255 ** 2 / max(1e-9, ((back - was) ** 2).mean()))), name, len(b.getvalue())))
    return b.getvalue()

def planes(q, bits):
    """Differences, folded so that small negative numbers stay small, then all low bytes, all next bytes, and so on."""
    q = q.astype(np.int64); d = np.diff(q, axis=0, prepend=np.zeros((1, q.shape[1]), np.int64)) % (1 << bits)
    d = np.where(d >= 1 << (bits - 1), d - (1 << bits), d); z = np.where(d >= 0, d * 2, -d * 2 - 1).T.reshape(-1)
    return b''.join(((z >> (8 * k)) & 255).astype(np.uint8).tobytes() for k in range(bits // 8))

def model(name, pool):
    b = open(os.path.join(ART, name), 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); data = b[28 + n:]
    view = lambda i: data[j['bufferViews'][i].get('byteOffset', 0):][:j['bufferViews'][i]['byteLength']]
    names = {}
    for m in j['meshes']:
        for p in m['primitives']: names.update({v: k for k, v in p['attributes'].items()})
    used = {}
    for i, a in enumerate(j['accessors']): used.setdefault(a.get('bufferView'), []).append(i)
    plans, out = [None] * len(j['bufferViews']), [None] * len(j['bufferViews'])
    for v, list_ in used.items():
        a = j['accessors'][list_[0]]
        if v is None or len(list_) > 1 or a.get('byteOffset', 0) or a['type'] not in PARTS or 'byteStride' in j['bufferViews'][v]: continue
        c = PARTS[a['type']]; x = np.frombuffer(view(v)[:a['count'] * c * np.dtype(FORMAT[a['componentType']]).itemsize], FORMAT[a['componentType']]).reshape(-1, c)
        if x.dtype == np.float32:
            top = 4095 if names.get(list_[0], '') in ('NORMAL', 'WEIGHTS_0') else 65535
            lo = x.min(0); step = np.maximum((x.max(0) - lo) / top, 1e-12)
            out[v] = planes(np.rint((x - lo) / step), 16); plans[v] = dict(n=len(x), c=c, bits=16, lo=lo.tolist(), step=step.tolist())
        else:
            bits = x.dtype.itemsize * 8; out[v] = planes(x, bits); plans[v] = dict(n=len(x), c=c, bits=bits)
    def picture(im):
        raw = view(im['bufferView']); return avif(Image.open(io.BytesIO(raw)), f"{name}:{im['name']}", 84)
    for im, small in zip(j.get('images', []), pool.map(picture, j.get('images', []))): out[im['bufferView']] = small; im['mimeType'] = 'image/avif'
    for t in j.get('textures', []): t['extensions'] = {**t.get('extensions', {}), 'EXT_texture_avif': {'source': t['source']}}
    if j.get('textures'): j['extensionsUsed'] = sorted({*j.get('extensionsUsed', []), 'EXT_texture_avif'})
    for v in range(len(out)):
        if out[v] is None: out[v] = view(v)
    head = json.dumps(dict(gltf=j, plans=plans, sizes=[len(o) for o in out]), separators=(',', ':')).encode()
    return gzip.compress(struct.pack('<I', len(head)) + head + b''.join(out), 9, mtime=0)

def spread(small, w, h):
    """Enlarges the soft picture; src/game/unpack.ts does exactly the same."""
    sh, sw = small.shape[:2]; x = (np.arange(w) + .5) * sw / w - .5; y = np.clip((np.arange(h) + .5) * sh / h - .5, 0, sh - 1)
    x0 = np.floor(x).astype(int); fx = (x - x0)[None, :, None]; y0 = np.minimum(np.floor(y).astype(int), sh - 2); fy = (y - y0)[:, None, None]
    row = small[:, x0 % sw] * (1 - fx) + small[:, (x0 + 1) % sw] * fx
    return row[y0] * (1 - fy) + row[y0 + 1] * fy

def sky(name, k):
    b = open(os.path.join(ART, name), 'rb').read(); at = b.index(b'\n', b.index(b'-Y ')) + 1; line = b[b.index(b'-Y '):at].split(); h, w = int(line[1]), int(line[3])
    p = np.frombuffer(b[at:], np.uint8).reshape(h, w, 4).astype(np.float64); f = np.log2(p[..., :3] * np.exp2(p[..., 3:] - 136) + 1e-3)
    small = f.reshape(h // k, k, w // k, k, 3).mean((1, 3)).astype(np.float32); rest = f - spread(small, w, h); lo, hi = rest.min((0, 1)), rest.max((0, 1))
    # The few very bright dots round the sun may be cut a little; everything else gets finer steps for it.
    lo, hi = np.maximum(lo, np.percentile(rest, .002, (0, 1)) * 1.1), np.minimum(hi, np.percentile(rest, 99.998, (0, 1)) * 1.1)
    noise = np.random.default_rng(1).random(rest.shape) - .5
    im = Image.fromarray(np.clip(np.rint((rest - lo) / (hi - lo) * 255 + noise * .6), 0, 255).astype(np.uint8))
    a = avif(im, name, 86); back = np.exp2(np.asarray(Image.open(io.BytesIO(a)).convert('RGB')) / 255 * (hi - lo) + lo + spread(small, w, h)); was = np.exp2(f)
    print(f'{name}: step {((hi - lo) / 255).max() * 69.3:.2f} %, typical difference {np.median(np.abs(back / was - 1)) * 100:.2f} %, light in all {back.mean() / was.mean():.4f}')
    head = json.dumps(dict(w=w, h=h, sw=w // k, sh=h // k, lo=lo.tolist(), hi=hi.tolist()), separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
    return struct.pack('<I', len(head)) + head + small.tobytes() + a

with ThreadPoolExecutor(5) as pool, ThreadPoolExecutor(3) as outer:
    put = lambda name, data: open(os.path.join(OUT, name), 'wb').write(data)
    size = lambda top: sum(os.path.getsize(os.path.join(d, f)) for d, _, files in os.walk(top) for f in files); before = size(ART)
    jobs = []
    for f in sorted(os.listdir(ART)):
        stem, end = os.path.splitext(f)
        if end == '.jpg': jobs.append((f, stem + '.avif', pool.submit(lambda f=f: avif(Image.open(os.path.join(ART, f)), f, 84))))
        elif end == '.glb': jobs.append((f, stem + '.bin', outer.submit(model, f, pool)))
        elif end == '.hdr': jobs.append((f, stem + '.bin', pool.submit(sky, f, 16 if stem == 'sky' else 8)))
    # What lies in the forest, and the shapes that already are plain numbers.
    zipped = lambda f: gzip.compress(open(os.path.join(ART, f), 'rb').read(), 9, mtime=0)
    for f in sorted(os.listdir(os.path.join(ART, 'forest'))):
        if f.endswith('.jpg'): jobs.append((f'forest/{f}', f'forest/{f[:-4]}.avif', pool.submit(lambda f=f: avif(Image.open(os.path.join(ART, 'forest', f)), f, 80))))
        elif f.endswith('.bin'): jobs.append((f'forest/{f}', f'forest/{f}', pool.submit(zipped, f'forest/{f}')))
    for f in ('wheel.bin', 'door.bin', 'thin.bin'): jobs.append((f, f, pool.submit(zipped, f)))
    for f, new, job in jobs:
        data = job.result(); put(new, data)
        if new != f and os.path.exists(os.path.join(OUT, f)): os.remove(os.path.join(OUT, f))
        if not f.endswith('.jpg'): print(f'{f}: {os.path.getsize(os.path.join(ART, f)) / 1e6:.2f} -> {len(data) / 1e6:.2f} MB')
report.sort(); print('least alike:', [(round(a, 1), b) for a, b, _ in report[:6]]); print('half are better than', round(report[len(report) // 2][0], 1), 'dB')
print(f'art: {before / 1e6:.1f} -> {size(OUT) / 1e6:.1f} MB')

# The films, small enough to stream: the film grain is what costs the most, so it is calmed a little first.
import subprocess
FILMS = os.path.join(ROOT, 'public', 'film'); TO = os.path.join(sys.argv[1], 'film')
if os.path.isdir(FILMS):
    os.makedirs(TO, exist_ok=True)
    for f in sorted(f for f in os.listdir(FILMS) if f.endswith('.mp4')):
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', os.path.join(FILMS, f), '-vf', 'hqdn3d=1.5:1.2:4:4', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', os.path.join(TO, f)], check=True)
        print(f'film/{f}: {os.path.getsize(os.path.join(FILMS, f)) / 1e6:.1f} -> {os.path.getsize(os.path.join(TO, f)) / 1e6:.1f} MB')

# The browser keeps the pictures and models for a day, and the program, whose name changes with every version, for a year.
open(os.path.join(sys.argv[1], '_headers'), 'w', newline='\n').write('/art/*\n  Cache-Control: public, max-age=86400, stale-while-revalidate=604800\n/film/*\n  Cache-Control: public, max-age=86400, stale-while-revalidate=604800\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Content-Security-Policy: frame-ancestors \'none\'\n  Referrer-Policy: no-referrer\n  Strict-Transport-Security: max-age=31536000\n  Cross-Origin-Opener-Policy: same-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), display-capture=()\n')
