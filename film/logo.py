"""The VOIDRUSH letters and the glass that breaks: flat shapes cut into splinters. Writes art/build/logo.json for the film and public/logo.svg for the menu."""
import json, math, random
import numpy as np
from shapely.geometry import Polygon, LineString, box, Point, MultiPoint
from shapely.ops import unary_union, voronoi_diagram, triangulate
from shapely import constrained_delaunay_triangles
from shapely.affinity import translate
random.seed(7); rnd = random.random
S, C = .215, .20   # stroke and cut corner; letters are 1 high
def cut(w, c, r=(1, 1, 1, 1)):   # a box whose corners (bottom left, bottom right, top right, top left) are cut off
    a, b, d, e = (c * k for k in r); return Polygon([(a, 0), (w - b, 0), (w, b), (w, 1 - d), (w - d, 1), (e, 1), (0, 1 - e), (0, a)])
def inner(w, c, r=(1, 1, 1, 1), x0=S, x1=None, y0=S, y1=1 - S):
    x1 = w - S if x1 is None else x1; k = c * .55; a, b, d, e = (k * q for q in r)
    return Polygon([(x0 + a, y0), (x1 - b, y0), (x1, y0 + b), (x1, y1 - d), (x1 - d, y1), (x0 + e, y1), (x0, y1 - e), (x0, y0 + a)])
def O():
    # A ring of two halves: the gap is the void.
    ring = cut(.94, C).difference(inner(.94, C)); return ring.difference(Polygon([(.60, .5), (.70, .5), (1.02, 1.2), (.92, 1.2)])).difference(Polygon([(.24, .5), (.34, .5), (.02, -.2), (-.08, -.2)]))
V = Polygon([(0, 1), (.245, 1), (.49, .33), (.735, 1), (.98, 1), (.60, 0), (.38, 0)]); I = box(0, 0, S, 1)
D = cut(.92, C, (0, 1, 1, 0)).difference(inner(.92, C, (0, 1, 1, 0)))
R = unary_union([cut(.90, C, (0, 0, 1, 0)).intersection(box(0, .34, 1, 1)).difference(inner(.90, C, (0, .8, 1, 0), y0=.34 + S * .92)), box(0, 0, S, 1), Polygon([(.40, .36), (.65, .36), (.93, 0), (.66, 0)])])
U = cut(.90, C, (1, 1, 0, 0)).difference(inner(.90, C, (1, 1, 0, 0), y1=1.2))
mid = .5; Sx = unary_union([box(.0, 1 - S, .88, 1), box(0, mid - S / 2, .88, mid + S / 2), box(0, 0, .88, S), box(0, mid - S / 2, S, 1), box(.88 - S, 0, .88, mid + S / 2)]).intersection(cut(.88, C, (0, 1, 0, 1))).difference(Polygon([(0, mid - S), (C * .8, mid - S / 2), (0, mid - S / 2 + C * .8)])).difference(Polygon([(.88, mid + S), (.88 - C * .8, mid + S / 2), (.88, mid + S / 2 - C * .8)]))
H = unary_union([box(0, 0, S, 1), box(.88 - S, 0, .88, 1), box(0, mid - S / 2, .88, mid + S / 2)])
word, x = [], 0
for g, w, k in ((V, .98, .10), (O(), .94, .16), (I, S, .16), (D, .92, .16), (R, .90, .13), (U, .90, .15), (Sx, .88, .15), (H, .88, 0)): word.append(translate(g, x, 0)); x += w + k
W = x; word = [translate(g, -W / 2, -.5) for g in word]
def polys(g): return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > 2e-5]
def cells(points, area): return [c.intersection(area) for c in voronoi_diagram(MultiPoint(points), envelope=area.buffer(5)).geoms if c.intersects(area)]
def shape(p):
    p = p.simplify(1e-4); t = [[list(q)[:2] for q in k.exterior.coords[:3]] for k in constrained_delaunay_triangles(p).geoms]
    c = p.representative_point() if not p.convex_hull.contains(p.centroid) else p.centroid
    return {'c': [round(c.x, 5), round(c.y, 5)], 'r': [[[round(a, 5), round(b, 5)] for a, b in r.coords[:-1]] for r in [p.exterior, *p.interiors]], 't': t}
out = {'width': W, 'letters': [], 'pane': []}
for n, g in enumerate(word):
    a, b, c, d = g.bounds; pts = [(a + (c - a) * rnd(), b + (d - b) * rnd()) for _ in range(13)]
    for cell in cells(pts, box(a - .1, b - .1, c + .1, d + .1)):
        for p in polys(cell.intersection(g)): out['letters'].append({'n': n, **shape(p)})
# The pane, 4 x 3.4 m, hit in the middle at 1.45 m: small splinters there, long blades further out.
area = box(-2, 0, 2, 3.4); hit = (0, 1.45); pts = []
for i in range(620):
    r = .04 + 2.9 * rnd() ** 1.75; a = rnd() * 2 * math.pi; pts.append((hit[0] + r * math.cos(a), hit[1] + r * math.sin(a) * 1.05))
pts = [p for p in pts if area.buffer(.3).contains(Point(p))]
# Stretch the cells along the rays: cracks run outward.
def bend(p, k): dx, dy = p[0] - hit[0], p[1] - hit[1]; r = math.hypot(dx, dy); a = math.atan2(dy, dx); return (a * k, math.log(r + .12))
for c in cells(pts, area):
    for p in polys(c): out['pane'].append(shape(p))
json.dump(out, open('art/build/logo.json', 'w'))
path = ' '.join('M' + ' L'.join(f'{(a + W / 2) * 100:.1f} {(.5 - b) * 100:.1f}' for a, b in r.coords[:-1]) + 'Z' for g in word for p in polys(g) for r in [p.exterior, *p.interiors])
open('public/logo.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W * 100:.0f} 100"><path fill="#fff" fill-rule="evenodd" d="{path}"/></svg>')
print('letters', len(out['letters']), 'pane', len(out['pane']), 'width', round(W, 2))
from PIL import Image, ImageDraw
im = Image.new('RGB', (1500, 900), '#101418'); d = ImageDraw.Draw(im); col = lambda: tuple(int(90 + 140 * rnd()) for _ in range(3))
for q in out['letters']:
    c = col()
    for t in q['t']: d.polygon([(750 + a * 190, 120 - b * 190) for a, b in t], fill=c)
for g in word:
    for p in polys(g):
        d.polygon([(750 + a * 190, 330 - b * 190) for a, b in p.exterior.coords], fill='#e8edf0')
        for r in p.interiors: d.polygon([(750 + a * 190, 330 - b * 190) for a, b in r.coords], fill='#101418')
for q in out['pane']: d.polygon([(750 + a * 130, 890 - b * 130) for a, b in q['r'][0]], outline=(150, 190, 200))
im.save('.check/logo.png')
