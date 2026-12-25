"""Makes the small mark of the game from the split O of its logo: public/favicon.svg for the browser tab, public/favicon.ico for old browsers and the .exe."""
import re
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent / 'public'
BACK, HALVES = '#0b1118', ('#ffffff', '#7cc4f5')
path = re.search(r' d="([^"]+)"', (ROOT / 'logo.svg').read_text())[1]
parts = [[tuple(map(float, p)) for p in re.findall(r'(-?[\d.]+) (-?[\d.]+)', s)] for s in path.split('Z') if s.strip()][1:3]   # the two halves of the O
x0, x1 = min(x for p in parts for x, _ in p), max(x for p in parts for x, _ in p)


def place(small):
    """The halves on a field of 64; small ones fill more of it, so that they can still be read."""
    k = (0.50 if small else 0.44)
    return [[(32 + (x - (x0 + x1) / 2) * k, 32 + (y - 50) * k) for x, y in p] for p in parts]


def picture(size):
    big = 1024; im = Image.new('RGBA', (big, big)); d = ImageDraw.Draw(im); u = big / 64
    d.rounded_rectangle((0, 0, big - 1, big - 1), 13 * u, fill=BACK)
    for p, colour in zip(place(size <= 32), HALVES): d.polygon([(x * u, y * u) for x, y in p], fill=colour)
    return im.resize((size, size), Image.LANCZOS)


shapes = ''.join(f'<path fill="{c}" d="M{" L".join(f"{x:.1f} {y:.1f}" for x, y in p)}Z"/>' for p, c in zip(place(True), HALVES))
(ROOT / 'favicon.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="13" fill="{BACK}"/>{shapes}</svg>\n', newline='\n')
sizes = [256, 64, 48, 32, 24, 16]; images = [picture(s) for s in sizes]
images[0].save(ROOT / 'favicon.ico', sizes=[(s, s) for s in sizes], append_images=images[1:])
