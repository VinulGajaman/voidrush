"""Packs all pictures of the forest: colour, direction, and one with occlusion, roughness and shape. Run: python blender/forest/pictures.py"""
from PIL import Image
import numpy as np, glob, os
from concurrent.futures import ThreadPoolExecutor
S, O = 'art/source/forest', 'public/art/forest'; os.makedirs(O, exist_ok=True)
GROUND = ['forrest_ground_01', 'brown_mud_leaves_01', 'forest_leaves_02', 'bark_brown_02', 'pine_bark', 'mossy_rock', 'lichen_rock', 'river_small_rocks']
THINGS = ['rock_moss_set_01', 'rock_moss_set_02', 'boulder_01', 'dead_tree_trunk', 'tree_stump_01', 'pine_roots', 'dry_branches_medium_01', 'fern_02', 'shrub_02', 'nettle_plant', 'weed_plant_02', 'grass_medium_01', 'moss_01']
def rgb(f, n): return Image.open(f).convert('RGB').resize((n, n), Image.LANCZOS)
def spread(c, a):
    """Colour runs on under the border of a leaf."""
    c = np.asarray(c, 'f4'); w = (np.asarray(a) > 90).astype('f4'); k = w[..., None] * c; out, have = c.copy(), w.copy(); size = c.shape[0]; levels = []
    while size > 1: levels.append((k, w)); size //= 2; k = k.reshape(size, 2, size, 2, 3).sum((1, 3)); w = w.reshape(size, 2, size, 2).sum((1, 3))
    fill = k / max(w.max(), 1e-3)
    for k, w in reversed(levels): fill = np.repeat(np.repeat(fill, 2, 0), 2, 1); fill = np.where(w[..., None] > 0, k / np.maximum(w, 1e-3)[..., None], fill)
    return Image.fromarray(np.clip(np.where(np.asarray(a)[..., None] > 90, c, fill), 0, 255).astype('u1'))
def one(job):
    kind, i, d = job; n = 1024
    if kind == 'g': c, nr, arm = rgb(f'{S}/{d}/Diffuse.jpg', n), rgb(f'{S}/{d}/nor_gl.jpg', n), rgb(f'{S}/{d}/arm.jpg', n); a = Image.new('L', (n, n), 255)
    else:
        f = {k: next((x for x in sorted(glob.glob(f'{S}/{d}/textures/*')) if k in os.path.basename(x) and (d != 'pine_roots' or 'roots_a' in x)), None) for k in ('diff', 'nor_gl', 'arm', 'rough')}; c, nr = rgb(f['diff'], n), rgb(f['nor_gl'], n)
        arm = rgb(f['arm'], n) if f['arm'] else Image.merge('RGB', (Image.new('L', (n, n), 235), rgb(f['rough'], n).getchannel(0), Image.new('L', (n, n), 0))); a = Image.new('L', (n, n), 255); shape = f'{S}/{d}/shape.png'
        if os.path.exists(shape):
            im = Image.open(shape); im = Image.fromarray((np.asarray(im).astype('f4') / 257).astype('u1')) if im.mode.startswith('I') else im.convert('L'); a = im.resize((n, n), Image.LANCZOS); c = spread(c, a)
    r = arm.split(); arm = Image.merge('RGB', (r[0], r[1], a))
    c.save(f'{O}/{kind}{i}_color.jpg', quality=88, subsampling=0 if kind == 'm' else 2); nr.save(f'{O}/{kind}{i}_normal.jpg', quality=88); arm.save(f'{O}/{kind}{i}_arm.jpg', quality=85, subsampling=0); return f'{kind}{i} {d} mean {np.asarray(c).mean((0, 1)).round()} shape {np.asarray(a).mean() / 255:.2f}'
def edges(c):
    """The soft rim of needles and leaves had come out white, a pale film over every tree further away: it takes the colour of the nearest whole leaf."""
    from scipy.ndimage import distance_transform_edt
    p = np.asarray(c).copy(); firm = p[..., 3] > 230; y, x = distance_transform_edt(~firm, return_distances=False, return_indices=True); p[..., :3] = p[y, x, :3]; return Image.fromarray(p)
def leaves():
    c, m = edges(Image.open('art/forest/leaves_color.png')), Image.open('art/forest/leaves_normal.png').convert('RGB'); a = c.getchannel(3); r = m.split(); flat = Image.new('L', c.size, 255)
    c.convert('RGB').save(f'{O}/l0_color.jpg', quality=90, subsampling=0); Image.merge('RGB', (r[0], r[1], flat)).save(f'{O}/l0_normal.jpg', quality=88); Image.merge('RGB', (r[2], Image.new('L', c.size, 165), a)).save(f'{O}/l0_arm.jpg', quality=90, subsampling=0)
if __name__ == '__main__':
    leaves()
    with ThreadPoolExecutor(4) as pool:
        for line in pool.map(one, [('g', i, d) for i, d in enumerate(GROUND)] + [('m', i, d) for i, d in enumerate(THINGS)]): print(line)
    print('MB', round(sum(os.path.getsize(f) for f in glob.glob(O + '/*')) / 1e6, 1))
