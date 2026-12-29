"""
The castle guard's loose pieces (Dave, 26 Dec; his pictures in scenes/castle/source/avatars/guard-*.jpeg): the gambeson's high quilted collar and
his ankle boots, round Rocketbox's Sports_Male_01, and the surcoat's top joined to him. The sleeves, belt and hose are painted on the body
(project_outfit.py); below the belt the surcoat, with the gambeson's hem under it, is js/skirt.js's (skirt_texture.py --linen). His kettle hat is
js/hats.js's.

  Blender -b -P py/blender/guard_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit
from ankle_boots import ankle_boots

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Male_01', front, guides, (600, 36, 1450, 220)); GAIN = 0.87
K.slot('collar', 330); K.slot('lining', 40); K.slot('boot', 160); K.slot('shoe', 130)
H, W = K.pics['front'].shape[:2]; s = H / K.SCALE; zr = lambda r: K.C[2] + (H / 2 - r) / s
xf = lambda c: K.C[0] + (c - W / 2) / s; ys = lambda c: K.C[1] + (c - W / 2) / s                # (a front picture's column to x, a side one's to y)
def eroded(test, n=3):
    def keep(pic, v):
        m0 = test(pic); m = m0.copy()
        for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
        return m
    return keep
red_ = lambda q: (q[..., 0] - q[..., 1] > .16) & (q[..., 1] < .3) & (q[..., 2] < .3)
linen_ = lambda q: (q.min(-1) > .38) & (q.min(-1) < .86) & (q[..., 0] - q[..., 2] > .03) & (q[..., 0] - q[..., 2] < .2) & (q[..., 0] - q[..., 1] < .1)
leather = eroded(lambda q: (q[..., 0] - q[..., 2] > .12) & (q[..., 0] - q[..., 1] > .06) & (q[..., 0] < .75) & (q[..., 1] < .5), 2)

# --- the surcoat's top, cut and joined to him, up to its neckline: 238 rows down in the middle of the front picture, 207 by the collar's sides and behind
NX, NF, NB = [0, .03, .06, .085, .11], [zr(236), zr(232), zr(221), zr(210), zr(203)], [zr(207)] * 2 + [zr(206), zr(205), zr(203)]
def inside(p):
    x = abs(p[0] - K.C[0]); return x < .105 and p[2] > np.interp(x, NX, NF if p[1] < .012 else NB)
g = np.linspace(-.105, .105, 121); inside.front, inside.back, inside.half = (g, np.interp(np.abs(g), NX, NF)), (g, np.interp(np.abs(g), NX, NB)), .105
K.slots['tunic'] = (617, 1600, 1431, 1756)
K.sheet('tunic', (0, -.03, 1.427), ([0, 30, 45, 60, 75, 90, 105, 120, 150, 180], [-42, -39, -30, 0, 15, 25, 29, 31, 32, 32]), inside, 'tunic', eroded(red_), near=lambda p: (p[:, 2] > 1.2) & (p[:, 2] < 1.56) & (np.abs(p[:, 0]) < .25), gain=GAIN, rows=15, weave=('front', (380, 260, 480, 330)))

# --- the collar: an oval round the neck, its half widths and front and back read off the pictures at five rows, its top dipping to a V in front
R_ = [246, 232, 214, 196, 178]; HW = np.array([62, 58, 52, 46, 42]) / s; FY, BY = ys(np.array([402, 401, 401, 404, 408])), ys(np.array([508, 506, 500, 494, 491]))
NT = 72; T = np.linspace(0, 2 * math.pi, NT + 1); per = lambda t: abs(math.atan2(math.sin(t), math.cos(t)))
topr = lambda t: np.interp(np.degrees(per(t)), [0, 10, 22, 38, 70, 100, 180], [234, 216, 192, 184, 181, 179, 177])      # (its top edge, as a row)
low_ = lambda t: np.interp(np.degrees(per(t)), [0, 60, 120, 180], [250, 232, 220, 219])                                     # (under the surcoat's neckline)
neck = K.tree(lambda n, p: 1.42 < p[2] < 1.62 and any(k in n for k in ('Neck', 'Head', 'Spine2', 'Clavicle')))
def at(t, r):
    a, f, b = (np.interp(r, R_[::-1], v[::-1]) for v in (HW, FY, BY)); c = np.array([0, (f + b) / 2, zr(r)]); d = np.array([math.sin(t), -math.cos(t), 0.])
    e = 1 / math.sqrt((d[0] / a) ** 2 + (d[1] / ((b - f) / 2)) ** 2); m = K.far(neck, c, d, .2) or 0
    u = min(1, max(0, (r - (np.interp(np.degrees(per(t)), [0, 40, 90, 180], [238, 224, 209, 208]) - 3)) / 6)); return c + d * ((1 - u) * max(e, m + .005) + u * (m + .0005))   # (tucked in under the surcoat's neckline)
NR = 11; col = np.array([[at(t, low_(t) + (topr(t) - low_(t)) * k / (NR - 1)) for t in T] for k in range(NR)])
for _ in range(2):
    q = col.copy(); q[1:-1] = .5 * col[1:-1] + .25 * (col[:-2] + col[2:]); h = q[:, :-1]; q[:, :-1] = .5 * h + .25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); q[:, -1] = q[:, 0]; col = q
pool = K.pool(lambda n, p: 1.40 < p[2] < 1.60 and any(k in n for k in ('Neck', 'Spine2', 'Clavicle', 'Head')))
def even(G, n=8):
    w = [[dict(K.weights(p, pool)) for p in r] for r in G]; names = sorted({b for r in w for q in r for b in q}); A = np.array([[[q.get(b, 0) for b in names] for q in r] for r in w])
    for _ in range(n): h = A[:, :-1]; A[:, :-1] = .5 * h + .25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); A[:, -1] = A[:, 0]; B = A.copy(); B[1:-1] = .5 * A[1:-1] + .25 * (A[:-2] + A[2:]); A = B
    four = lambda v: (lambda o: [(names[i], float(v[i] / v[o].sum())) for i in o if v[i] > 0])(np.argsort(-v)[:4]); return [[four(v) for v in r] for r in A]
cw = even(col); axis = lambda G: (lambda r: np.array([0, np.mean(G[r][:, 1]), np.mean(G[r][:, 2])]))
K.paint('collar', col, eroded(linen_, 1), gain=GAIN); K.grid('collar', col, 'collar', cw, axis(col))
c_ = np.array([0, col[-1][:, 1].mean(), 0]); inn = lambda P, q, dz: np.array([p + (c_ - p) * (1, 1, 0) / np.linalg.norm((c_ - p)[:2]) * q + (0, 0, dz) for p in P])
rim = np.array([col[-1], inn(col[-1], .0025, .0015), inn(col[-1], .005, -.0005), inn(col[-1], .0055, -.014)]); K.grid('collar', rim, 'lining', [cw[-1]] * 3 + [cw[-3]], lambda r: rim[1].mean(0) if r < 2 else rim[r].mean(0) + (0, 0, .0), flip=False)
x0, y0, x1, y1 = K.slots['collar']; L = np.median(K.atlas[y0:y1, x0:x1, :3].reshape(-1, 3), 0); K.fill('lining', np.broadcast_to(L * .8, (8, 8, 3))); print('linen', L.round(3), flush=True)

# --- the boots (ankle_boots.py: the lute player has them too)
ankle_boots(K, leather, GAIN)
K.cuffs()
K.write(out, 'guard')
