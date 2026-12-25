"""Cuts the trailer: clips, ramps, transitions, words, light and colour. python trailer/cut.py <first> <last> <out.mp4>, or: stills <folder> <frame> <frame> …"""
import sys, os, json, math, subprocess, random, numpy as np, moderngl
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from plan import *
W, H = 1920, 1080; SUB = 18
gl = moderngl.create_standalone_context(); gl.enable(moderngl.BLEND)
soft = lambda k: (lambda k: k * k * (3 - 2 * k))(min(1, max(0, k)))
out = lambda k, p=4: 1 - (1 - min(1, max(0, k))) ** p
# ---------- pictures ----------
class Clip:
    """Frames of a filmed clip, forwards only."""
    def __init__(s, path, first, rate=60, size=(W, H)):
        s.n = max(0, first) - 1; s.last = None; s.size = size
        s.p = subprocess.Popen(['ffmpeg', '-v', 'error', '-ss', f'{max(0, first) / rate:.5f}', '-i', path, '-vf', 'scale=in_color_matrix=bt709:in_range=tv', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, bufsize=W * H * 3)
    def at(s, n):
        while s.n < n or s.last is None:
            b = s.p.stdout.read(W * H * 3); s.n += 1
            if len(b) < W * H * 3: break
            s.last = b
        return s.last
    def close(s): s.p.stdout.close(); s.p.kill(); s.p.wait()
class Logo:
    """The logo film of the game. Once the name shines, time nearly stands still, so that one can read it."""
    def __init__(s):
        s.p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', R + 'public/film/open.mp4', '-vf', 'scale=in_color_matrix=bt709:in_range=tv', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, bufsize=W * H * 3); s.k = -1; s.a = s.b = None
    def next(s):
        x = s.p.stdout.read(W * H * 3); s.a = s.b; s.k += 1
        if len(x) == W * H * 3: s.b = np.frombuffer(x, np.uint8)
    def at(s, n):
        t = n / FPS; t = t if t < 5.9 else 5.9 + (t - 5.9) * .45 if t < 8.1 else 6.89 + t - 8.1; f = min(185.99, t * 24); k = int(f + 1e-6); still = 5.9 <= n / FPS < 8.1
        while s.k < k + 1: s.next()
        g = f - k if still else 0
        return (s.a * (1 - g) + s.b * g + .5).astype(np.uint8).tobytes() if g > .01 else s.a.tobytes()
    def close(s): s.p.stdout.close(); s.p.kill(); s.p.wait()
def tex(c=3, dtype='f1', size=(W, H)): t = gl.texture(size, c, dtype=dtype); t.repeat_x = t.repeat_y = False; t.filter = moderngl.LINEAR, moderngl.LINEAR; return t
A, A2, B, B2 = tex(), tex(), tex(), tex()
FULL = '#version 330\nin vec2 at; out vec2 uv; void main(){ uv = at*.5+.5; gl_Position = vec4(at,0,1); }'
quad = gl.buffer(np.array([-1, -1, 1, -1, -1, 1, 1, 1], 'f4'))
def full(fs): p = gl.program(vertex_shader=FULL, fragment_shader='#version 330\nin vec2 uv; out vec4 c;\n' + fs); return p, gl.vertex_array(p, [(quad, '2f', 'at')])
def put(p, **k):
    for a, b in k.items():
        if a in p: p[a].value = b
# One moving picture: where it is pushed, turned and pulled, and smeared along that way. Textures are upside down, so y is turned here.
MOVE = '''
uniform sampler2D one, two; uniform vec2 push0, push1; uniform float turn0, turn1, zoom0, zoom1, light, blur, split, slices, time; const float AR = 16./9.;
vec2 back(vec2 u){ u = abs(mod(u+1., 2.)-1.); return vec2(u.x, 1.-u.y); }
vec3 pic(vec2 u){ vec2 b = back(u); return pow((texture(one,b).rgb+texture(two,b).rgb)*.5, vec3(2.2)); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec3 sum = vec3(0); float j = hash(gl_FragCoord.xy+time); vec2 q = uv;
  if (slices != 0.) { float r = floor((uv.y+.13*uv.x)*9.); q.x += slices*(hash(vec2(r,3.))*1.4+.35)*(mod(r,2.)*2.-1.); }
  int n = blur > 0. ? 28 : 1;
  for (int i=0;i<n;i++) {
    float k = n==1 ? 1. : (float(i)+j)/float(n); vec2 p = mix(push0,push1,k); float a = mix(turn0,turn1,k), z = mix(zoom0,zoom1,k);
    vec2 d = (q-.5)*vec2(AR,1.); d = mat2(cos(a),-sin(a),sin(a),cos(a))*d/z; vec2 u = d/vec2(AR,1.)+.5+p;
    if (split > 0.) { vec2 e = (uv-.5)*split*(.3+dot(uv-.5,uv-.5)); sum += vec3(pic(u+e).r, pic(u).g, pic(u-e).b); } else sum += pic(u);
  }
  c = vec4(sum/float(n)*light, 1.);
}'''
move, moveV = full(MOVE)
def half(c=4, size=(W, H), mips=False): t = gl.texture(size, c, dtype='f2'); t.repeat_x = t.repeat_y = False; t.filter = (moderngl.LINEAR_MIPMAP_LINEAR if mips else moderngl.LINEAR), moderngl.LINEAR; return t
SA, SB, SC, SH, ST = half(), half(), half(mips=True), half(), half(mips=True); FA, FB_, FC, FH, FT = (gl.framebuffer([t]) for t in (SA, SB, SC, SH, ST))
O8 = tex(4); F8 = gl.framebuffer([O8])
# ---------- breaking glass ----------
def panes(seed, at=(.5, .5), n=230):
    """The picture as shards: corners, middle of the shard, a number by chance, and how soon it goes."""
    from scipy.spatial import Delaunay
    r = np.random.default_rng(seed); g = [(x, y) for x in (0, .25, .5, .75, 1) for y in (0, .33, .66, 1) if x in (0, 1) or y in (0, 1)]
    for i in range(n): d = .03 + 1.05 * r.random() ** 1.7; w = (i % 19 + r.random() * .55) / 19 * 2 * np.pi; g.append((at[0] + d * np.cos(w) * .62, at[1] + d * np.sin(w)))
    g = np.clip(np.array(g), 0, 1); v = []
    for t in Delaunay(g).simplices:
        q = g[t]; m = q.mean(0); k = r.random(3); d = np.hypot((m[0] - at[0]) * 1.78, m[1] - at[1])
        for i, p in enumerate(q): e = np.eye(3)[i]; v.append([*p, *m, *k, d, *e])
    return gl.buffer(np.array(v, 'f4')), at
shardP = gl.program(vertex_shader='''#version 330
in vec2 p, m; in vec3 k; in float d; in vec3 e; uniform float t; uniform vec2 at; out vec2 u; out vec3 n, edge; out float far; out vec2 where;
void main(){ float s = max(0., t-d*.16), g = s*s; vec2 AR = vec2(16./9.,1.); vec2 r = (p-m)*AR, c = (m-.5)*AR; vec3 w = (k-.5)*vec3(9.,9.,5.)*s;
  mat3 X = mat3(1,0,0, 0,cos(w.x),sin(w.x), 0,-sin(w.x),cos(w.x)), Y = mat3(cos(w.y),0,-sin(w.y), 0,1,0, sin(w.y),0,cos(w.y)), Z = mat3(cos(w.z),sin(w.z),0, -sin(w.z),cos(w.z),0, 0,0,1);
  mat3 M = Z*Y*X; vec3 q = M*vec3(r*(1.-.012*min(1.,s*9.)),0.); vec2 o = normalize((m-at)*AR+1e-4);
  q.xy += c + o*s*(.35+1.1*k.x)*(1.3-min(1.,d)) - vec2(0,1.5*g); q.z += s*(1.1+3.4*k.y)*step(.0,t);
  float z = 2.2/max(.05, 2.2-q.z); gl_Position = vec4(q.xy*2./AR*z, 0., 1.); if (q.z > 2.05) gl_Position = vec4(9.); u = p; n = M*vec3(0,0,1); edge = e; far = s; where = q.xy; }''', fragment_shader='''#version 330
in vec2 u, where; in vec3 n, edge; in float far; out vec4 c; uniform sampler2D pic; uniform float share;
void main(){ vec3 a = texture(pic,u).rgb; float s = step(.0001,far); float rim = 1.-smoothstep(.0,.035,min(edge.x,min(edge.y,edge.z))); vec3 r = reflect(vec3(where*.35,-1.),n);
  float shine = pow(max(0.,dot(normalize(r),normalize(vec3(.35,.6,.75)))),18.); a = a*mix(1.,.55+.45*abs(n.z),s) + s*(vec3(.75,.88,1.)*(shine*1.6+rim*.32)); float o = 1.-.12*s; o *= smoothstep(1.5,.9,far); c = vec4(a*o,o)*share; }''')
# ---------- the O of the name ----------
J = json.load(open(R + 'art/build/logo.json')); rings = [l for l in J['letters'] if l['n'] == 1]
void, voidV = full('''uniform sampler2D a, b; uniform float s, k; const float AR = 16./9.;
float o(vec2 p, float r){ p = abs(p); p.x *= .86; return max(max(p.x,p.y),(p.x+p.y)*.7071*1.13)-r; }
void main(){ vec2 p = (uv-.5)*vec2(AR,1.); float ang = .35*(1.-k); p = mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*p; float d = o(p,s), w = .055*s+.004; vec3 A = texture(a,uv).rgb, Bc = texture(b,(uv-.5)/mix(1.5,1.,k)+.5).rgb;
  float dir = clamp(1.-d*3.,0.,1.); vec3 rim = vec3(.62,.86,1.)*(exp(-abs(d-w*.5)/(w*.5+.002))*1.6 + step(0.,d)*step(d,w)*(1.1+.5*p.y));
  float px = 1./1080.; c = vec4(mix(A*(1.-.75*dir*k), Bc, smoothstep(px,-px,d)) + rim*smoothstep(1.,.7,k), 1.); }''')
over, overV = full('uniform sampler2D a, h; void main(){ vec4 s = texture(h,uv); s /= max(1.,s.a); c = vec4(texture(a,uv).rgb*(1.-s.a)+s.rgb, 1.); }')
# ---------- words ----------
FONT = 'C:/Windows/Fonts/bahnschrift.ttf'
def letters(words, size, weight, wide, track):
    f = ImageFont.truetype(FONT, size * 2); f.set_variation_by_axes([weight, wide]); L = []; x = 0
    for ch in words:
        w = f.getlength(ch)
        if ch != ' ':
            im = Image.new('L', (int(w) + 24, int(size * 2.8))); ImageDraw.Draw(im).text((12, int(size * .3)), ch, font=f, fill=255)
            t = gl.texture(im.size, 1, im.tobytes()); t.build_mipmaps(); t.filter = moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR; t.repeat_x = t.repeat_y = False
            L.append((t, x / 2 + w / 4, w / 2 + 12, size * 1.4))
        x += w + track * size * 2
    return L, (x - track * size * 2) / 2
wordP = gl.program(vertex_shader='''#version 330
in vec2 at; uniform vec2 mid, size; uniform vec3 pos; uniform float turn, scale; out vec2 u; out float h;
void main(){ vec2 q = at*size*.5; q = mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*q; vec2 p = (mid+q+pos.xy)*scale; float z = 1./max(.06, 1.-pos.z); gl_Position = vec4(p*z/vec2(960.,540.),0,1); u = vec2(at.x*.5+.5,.5-at.y*.5); h = at.y; }''', fragment_shader='''#version 330
in vec2 u; in float h; out vec4 c; uniform sampler2D t; uniform float share, cut; void main(){ float a = texture(t,u).r; c = vec4(a*share); }''')
wordV = gl.vertex_array(wordP, [(quad, '2f', 'at')]); READY = {}
def word(i, n):
    """Letters of text `i` in film frame `n`, each drawn several times along its way: that is its motion blur."""
    a, z, words, how = TEXTS[i]
    if i not in READY: s = 330 if how == 'big' else 74; L, w = letters(words, s, *((700, 88, .09) if how == 'big' else (400, 100, .15))); READY[i] = L, w, min(1, 1500 / w)
    L, w, fit = READY[i]; a, z = a * FB, z * FB; r = random.Random(i * 7 + 1); m = len(L); put(wordP, share=1 / SUB)
    for j, (t, x, lw, lh) in enumerate(L):
        t.use(0); g = r.random(), r.random(), r.random()
        for q in range(SUB):
            f = n + (q + .5) / SUB * .75; put(wordP, size=(lw, lh))
            if how == 'big':
                d = abs(j - (m - 1) / 2) * 1.6; k = out((f - a + 7 - d) / 13, 4); e = max(0, (f - z + 5 - d * .5) / 9); drift = 1 + .055 * (f - a) / (z - a)
                if k <= 0 or e >= 1: continue
                side = -1 if j % 2 else 1; p = ((x - w / 2) * drift * (1 + .5 * (1 - k)) + e ** 2 * (x - w / 2) * 2.2, (1 - k) * side * 190 * g[0], (1 - k) * .86 + e ** 3 * .8); put(wordP, mid=(0, 0), pos=p, turn=(1 - k) * (g[1] - .5) * 1.4, scale=fit * drift, share=min(1, k * 3) * (1 - e) / SUB)
            else:
                k = soft((f - a - j * 1.1) / 26); e = soft((z - f - (m - j) * .35) / 16); d = 1 + .10 * (f - a) / (z - a)
                put(wordP, mid=(0, 0), pos=((x - w / 2) * d, (1 - k) * -14 - (0 if a > 133 * FB else 232), 0), turn=0, scale=fit * (1.35 if a > 133 * FB else 1), share=k * e / SUB)
            wordV.render(moderngl.TRIANGLE_STRIP)
# ---------- the finish: light, colour, film ----------
GRADE = '''uniform sampler2D a, w; uniform float words, bars, flash, streak, time, dim, plain; uniform vec2 shake; const float AR = 16./9.;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 glow(vec2 u){ vec3 s = vec3(0); float t = 0., j = hash(gl_FragCoord.xy+fract(time*.618)*331.)*.5236; for (int l=3;l<7;l++){ float r = exp2(float(l))/1080.*.75, k = 1.25-.12*float(l); for (int i=0;i<12;i++){ float an = float(i)*.5236+float(l)*.4+j; vec2 o = vec2(cos(an)/AR,sin(an))*r; s += max(vec3(0), textureLod(a,u+o,float(l)).rgb-.0)*k; t += k; } } return s/t; }
vec3 line(vec2 u){ vec3 s = vec3(0); float j = hash(gl_FragCoord.yx+fract(time*.618)*157.)-.5; for (int i=-14;i<=14;i++){ float x = (float(i)+j)/14.; vec3 q = textureLod(a,u+vec2(x*abs(x)*.42,0),4.5).rgb; s += max(vec3(0),q-.55)*(1.-abs(x)); } return s/14.; }
vec3 film(vec3 x){ x *= .98; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 u = (uv-.5)*(1.-.012*min(1.,length(shake)*60.))+.5+shake; vec2 d = u-.5; float r2 = dot(d*vec2(AR,1.),d*vec2(AR,1.)); vec2 e = d*r2*.0045;
  vec3 x = vec3(texture(a,u+e).r, texture(a,u).g, texture(a,u-e).b);
  vec3 b = glow(u); if (plain < .5) { x += b*.16; x += line(u)*vec3(.55,.78,1.)*(.35+streak*1.8); }
  float wo = textureLod(w,uv,0.).r, halo = textureLod(w,uv,5.).r*.6+textureLod(w,uv,6.).r*.6; x *= 1.-.46*clamp(halo*1.5,0.,1.)*words;
  vec3 ink = vec3(textureLod(w,uv+vec2(.0012,0),0.).r, wo, textureLod(w,uv-vec2(.0012,0),0.).r); x = mix(x, vec3(.90,.96,1.)*(1.9+.4*max(b.r,b.b)), clamp(ink,0.,1.)*words); x += vec3(.45,.72,1.)*halo*.05*words;
  x *= 1.+flash*4.5; x += (b*2.2+vec3(.10,.09,.08))*flash;
  vec3 pure = pow(clamp(x,0.,1.),vec3(1./2.2)); x = pow(film(x), vec3(1./2.2)); float deep = smoothstep(.62,.0,dot(x,vec3(.2126,.7152,.0722))); x = mix(x, pow(x,vec3(.76)), deep*.8); float l = dot(x,vec3(.2126,.7152,.0722));
  float leaf = clamp((x.g-max(x.r*.92,x.b))*3.,0.,1.), sky = clamp((x.b-max(x.r,x.g))*2.2,0.,1.); x = mix(vec3(l),x,1.04-.24*leaf-.20*sky); x.r += leaf*.012; x += (1.-smoothstep(0.,.5,l))*vec3(-.010,.002,.014)*step(.004,l); x += smoothstep(.45,1.,l)*vec3(.018,.004,-.016); x = mix(x, x*x*(3.-2.*x), .10);
  x *= 1.-.27*smoothstep(.28,1.05,r2*1.05); x += (hash(gl_FragCoord.xy+fract(time*.6180)*vec2(911.,577.))-.5)*.012*(1.-.6*l)*smoothstep(0.,.03,l+.012); x = mix(x,pure,plain);
  x *= dim; float y = abs(uv.y-.5); x *= 1.-bars*step(.3721,y)*0.-step(.5-.1279*bars,y); c = vec4(clamp(x,0.,1.),1.); }'''
grade, gradeV = full(GRADE)
# ---------- how a cut moves ----------
def pose(kind, n, a, coming):
    """Push, turn and zoom of a picture `n` frames from its cut at `a`: leaving fast before it, arriving fast after it."""
    k = n - a; px = py = turn = 0.; zoom = 1.; L = 9 if not coming else 14
    if not coming: e = max(0, (k + L) / L) ** 3 if k < 0 else 1.
    else: e = -((1 - min(1, k / L)) ** 4) if k >= 0 else -1.
    if kind == 'whipl': px = e * 1.15
    elif kind == 'whipr': px = -e * 1.15
    elif kind == 'whipu': py = e * 1.15
    elif kind == 'whipd': py = -e * 1.15
    elif kind == 'spin': turn = e * 1.35; zoom = 1 + abs(e) * .55
    elif kind == 'zoom': zoom = 1 + abs(e) * (2.4 if not coming else .9)
    elif kind == 'punch': zoom = 1 + (abs(e) * .30 if coming else 0)
    elif kind == 'flash' and coming: zoom = 1 + abs(e) * .16
    return px, py, turn, zoom
def paint(fbo, t1, t2, kinds, n, light):
    """Renders a picture with every cut that still moves it."""
    p0, p1 = [0, 0, 0, 1], [0, 0, 0, 1]
    for kind, a, coming in kinds:
        for p, f in ((p0, n - .35), (p1, n + .35)):
            q = pose(kind, f, a, coming); p[0] += q[0]; p[1] += q[1]; p[2] += q[2]; p[3] *= q[3]
    moved = sum(abs(x - y) for x, y in zip(p0, p1)); cut = max((abs(n - a) for kind, a, _ in kinds if kind == 'slices' and abs(n - a) < 12), default=None, key=lambda v: -v); sl = 0 if cut is None else max(0, 1 - cut / 10) ** 3 * (1 if any(c for k, _, c in kinds if k == 'slices' and n >= _) else -1)
    hot = max((1 - (n - a) / 12 for kind, a, c in kinds if c and kind in ('punch', 'glass', 'zoom', 'flash') and 0 <= n - a < 12), default=0)
    t1.use(0); t2.use(1); put(move, one=0, two=1, push0=tuple(p0[:2]), push1=tuple(p1[:2]), turn0=p0[2], turn1=p1[2], zoom0=p0[3], zoom1=p1[3], blur=1. if moved > .0015 else 0., light=light, split=.05 * hot ** 2, slices=sl, time=n % 97)
    fbo.use(); gl.disable(moderngl.BLEND); moveV.render(moderngl.TRIANGLE_STRIP)
LONG = {'glass': 62, 'void': 40}   # cuts where the old picture stays for a while
OPEN = {}
def picture(i, n, t1, t2):
    """Loads the frame of clip `i` for film frame `n`; two moments of it when time runs fast."""
    a, z, f = frames(i); c = CLIPS[i][1]
    if c is None or f is None: return False
    x = f(n); v = f(n + 1) - x; k = int(x + 1e-6)
    if i not in OPEN: OPEN[i] = Clip(f'{R}art/build/reel/{c}.mp4', k)
    p = OPEN[i]; t1.write(p.at(k)); b = p.at(k + 1) if v > 1.45 else p.last; t2.write(b); return True
shards = {}
def film(n):
    i = max((k for k in range(len(CLIPS)) if round(CLIPS[k][0] * FB) <= n), default=-1); logo = n - round(LOGO * FB); hits = 0; streak = flash = 0; dim = 1.; bars = 1.
    for k in list(OPEN):
        if k != 'logo' and k < i - 1: OPEN.pop(k).close()
    FC.use(); FC.clear(0, 0, 0, 1)
    if logo >= 0:
        if 'logo' not in OPEN: OPEN['logo'] = Logo()
        B.write(OPEN['logo'].at(logo)); paint(FC, B, B, [], n, 1.); bars = 1 - soft(logo / 40)
    elif i >= 0:
        b, c, pins, light, kind = CLIPS[i]; a, z, _ = frames(i); k = n - a; nxt = CLIPS[i + 1] if i + 1 < len(CLIPS) else None; kinds = [(kind, a, True)] + ([(nxt[4], round(nxt[0] * FB), False)] if nxt and nxt[1] else [])
        ok = picture(i, n, B, B2); long = LONG.get(kind, 0)
        if ok: paint(FB_ if long and k < long else FC, B, B2, kinds, n, light * (soft(k / 24) if kind == 'fade' else 1))
        elif long and k < long: FB_.use(); FB_.clear(0, 0, 0, 1)
        if long and k < long:
            old = CLIPS[i - 1]; picture(i - 1, n, A, A2); paint(FA, A, A2, [(old[4], round(old[0] * FB), True)], n, old[3])
            if kind == 'void':
                SA.use(0); SB.use(1); e = (k + 1) / long; put(void, a=0, b=1, s=.012 + 1.5 * e ** 3.2, k=e); FC.use(); voidV.render(moderngl.TRIANGLE_STRIP)
            else:
                if i not in shards: v, at = panes(i, (.5, .46) if i % 2 else (.44, .56)); shards[i] = gl.vertex_array(shardP, [(v, '2f 2f 3f 1f 3f', 'p', 'm', 'k', 'd', 'e')]), at
                va, at = shards[i]; FH.use(); FH.clear(0, 0, 0, 0); gl.enable(moderngl.BLEND); gl.blend_func = moderngl.ONE, moderngl.ONE; SA.use(0)
                acc = 24
                for q in range(acc): put(shardP, t=(k + q / acc * .8) / 60 * 1.35, at=at, share=1 / acc, pic=0); va.render(moderngl.TRIANGLES)
                gl.disable(moderngl.BLEND); SB.use(0); SH.use(1); put(over, a=0, h=1); FC.use(); overV.render(moderngl.TRIANGLE_STRIP)
        if kind in ('flash', 'glass', 'void'): flash = max(0, 1 - k / (13 if kind == 'flash' else 7)) ** 2 * (1 if kind == 'flash' else .5)
        if kind == 'punch': flash = max(0, 1 - k / 5) ** 2 * .35
        if n >= round(131.4 * FB) and n < 132 * FB: flash = ((n - 131.4 * FB) / (.6 * FB)) ** 2 * .8
        if c == 's1-leap': dim = 1 - .0 * k
    FT.use(); FT.clear(0, 0, 0, 0); gl.enable(moderngl.BLEND); gl.blend_func = moderngl.ONE, moderngl.ONE; seen = 0.; big = 0
    for j, (a, z, *_ ) in enumerate(TEXTS):
        if a * FB - 8 <= n <= z * FB + 10: word(j, n); seen = 1.; big = max(big, max(0, 1 - max(0, n - a * FB - 5) / 14) if TEXTS[j][3] == 'big' and n > a * FB + 2 else 0)
    if logo >= 5.7 * 60: seen = 1.; k = soft((logo - 5.75 * 60) / 30) * soft((8.5 * 60 - logo) / 24); label(k)
    gl.disable(moderngl.BLEND); streak = max(flash, big * .6)
    sx = sy = 0
    for h in HITS:
        t = n / FB - h
        if 0 <= t < .9: e = (1 - t / .9) ** 3 * .0085; sx += e * math.sin(t * 61 + h); sy += e * math.cos(t * 53 + h * 2)
    if n > FRAMES - 30: dim *= soft((FRAMES - 4 - n) / 26)
    SC.build_mipmaps(); ST.build_mipmaps(); SC.use(0); ST.use(1); put(grade, a=0, w=1, words=seen, bars=bars, flash=flash, streak=streak, time=float(n % 1009), dim=dim, plain=float(logo >= 0), shake=(sx, sy)); F8.use(); gradeV.render(moderngl.TRIANGLE_STRIP)
    return F8.read(components=3)
SMALL = []
def label(k):
    """Under the name: where to play, and the credit that the music's licence asks for."""
    if not SMALL: SMALL.append((letters('In your browser and on Windows', 34, 300, 100, .14), -268)); SMALL.append((letters('Music: “Epic Trailer” by Rafael Krux, CC BY 4.0', 17, 350, 100, .06), -486))
    for (L, w), y in SMALL:
        for t, x, lw, lh in L: t.use(0); put(wordP, size=(lw, lh), mid=(0, 0), pos=(x - w / 2, y, 0), turn=0, scale=1, share=k * (1 if y > -400 else .55)); wordV.render(moderngl.TRIANGLE_STRIP)
def flat(b): return np.frombuffer(b, np.uint8).reshape(H, W, 3)[::-1]
if __name__ == '__main__':
    if sys.argv[1] == 'stills':
        os.makedirs(sys.argv[2], exist_ok=True)
        for n in map(int, sys.argv[3:]): Image.fromarray(flat(film(n))).save(f'{sys.argv[2]}/{n:04d}.jpg', quality=90)
    else:
        a, z = int(sys.argv[1]), min(FRAMES, int(sys.argv[2]))
        p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', '60', '-i', '-', '-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'constqp', '-qp', '12', '-g', '30', '-pix_fmt', 'yuv420p', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', sys.argv[3]], stdin=subprocess.PIPE)
        for n in range(a, z): p.stdin.write(film(n))
        p.stdin.close(); p.wait(); print('done', a, z)
