"""
The jumper and miniskirt (Dave, 26 Dec; his pictures in scenes/castle/source/avatars/miniskirt-*.jpeg; 25 Dec: a "tight miniskirt that follows the curve of
the woman's hips"), round Rocketbox's Sports_Female_01: the skirt, her ankle boots, and the jumper's top joined to her. The sleeves, the jumper below the
chest and the tights are painted on the body (project_outfit.py). The skirt is no hanging cloth: it is close and stiff, so it goes with her hips and
thighs, each part of its hem by the thighs' shares, half and half in the middle, and costs no more than her sleeves.

  Blender -b -P py/blender/miniskirt_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Female_01', front, guides, (630, 1478, 1418, 1594)); GAIN = 0.87
K.slot('skirt', 430); K.slot('inside', 30); K.slot('boot', 130); K.slot('shoe', 120)
H, W = K.pics['front'].shape[:2]; s = H / K.SCALE; zr = lambda r: K.C[2] + (H / 2 - r) / s; rz = lambda z: H / 2 - (z - K.C[2]) * s
xf = lambda c: K.C[0] + (c - W / 2) / s; ys = lambda c: K.C[1] + (c - W / 2) / s; ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def eroded(test, n=3):
    def keep(pic, v):
        m0 = test(pic); m = m0.copy()
        for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
        return m
    return keep
cream = eroded(lambda q: (q.min(-1) > .45) & (q.min(-1) < .93) & (q[..., 0] - q[..., 2] > .025) & (q[..., 0] - q[..., 2] < .2) & (q[..., 0] - q[..., 1] < .08))
denim = eroded(lambda q: (q[..., 2] > q[..., 0] + .05) & (q.max(-1) < .5), 2)
black = eroded(lambda q: q.max(-1) < .42, 2)

# --- the jumper from its outlines: its half width between the arms (front), its front and back (side)
def mid_run(r):
    m = K.pics['front'][r].min(-1) < .945; a = b = W // 2
    while m[a - 1]: a -= 1
    while m[b + 1]: b += 1
    return (b - a) / 2 / s
rows = np.arange(490, 238, -12); Z = np.array([zr(r) for r in rows]); A = np.array([mid_run(r) if r > 326 else .158 for r in rows]); sd = [np.nonzero(K.pics['side'][r].min(-1) < .945)[0] for r in rows]
F, B = np.array([ys(c.min()) for c in sd]), np.array([ys(c.max()) for c in sd])
print('jumper', [(round(z, 3), round(a, 3), round(f, 3), round(b, 3)) for z, a, f, b in zip(Z, A, F, B)], flush=True)
K.torso(Z, np.minimum(A, .16), F, B, (.98, 1.04), (1.35, 1.41), (1.27, 1.34), strings=.0006)

# --- its top, cut and joined to her, up to the round neck: 236 rows down in the middle of the front picture, 212 at its sides and behind
NX, NF, NB = [0, .02, .04, .06, .072, .08], [zr(r) for r in (238, 236, 230, 219, 211, 208)], [zr(r) for r in (214, 214, 213, 211, 209, 208)]
def inside(p):
    x = abs(p[0] - K.C[0]); return x < .082 and p[2] > np.interp(x, NX, NF if p[1] < .06 else NB)
g = np.linspace(-.082, .082, 121); inside.front, inside.back, inside.half = (g, np.interp(np.abs(g), NX, NF)), (g, np.interp(np.abs(g), NX, NB)), .082
K.slots['jumper'] = (628, 6, 1420, 182)
K.sheet('jumper', (0, .03, 1.36), ([0, 30, 45, 60, 75, 90, 105, 120, 150, 180], [-8, -8, -8, -6, 0, 14, 24, 30, 30, 30]), inside, 'jumper', cream, near=lambda p: (p[:, 2] > 1.15) & (p[:, 2] < 1.495) & (np.abs(p[:, 0]) < .25),
        gain=GAIN, rows=13, weave=('front', (370, 270, 460, 330)))

# --- the skirt: its outlines row by row, a rounded oval between them, clear of her skin
SR = np.array([457, 463, 474, 487, 505, 530, 560, 590, 620, 650, 680, 710, 732, 745]); AW = np.array([mid_run(min(int(r), 738)) for r in SR])
FY, BY = ys(np.interp(SR, [457, 480, 520, 560, 590, 650, 745], [337, 335, 334, 336, 340, 340, 339])), ys(np.interp(SR, [457, 480, 505, 530, 560, 600, 650, 700, 745], [462, 470, 479, 484, 488, 489, 484, 479, 476]))
print('skirt', [(int(r), round(a, 3), round(f, 3), round(b, 3)) for r, a, f, b in zip(SR, AW, FY, BY)], flush=True)
skin = K.tree(lambda n, p: .5 < p[2] < 1.2 and not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Calf'))); NT = 72; T = np.linspace(0, 2 * math.pi, NT + 1)
P0 = K.CO.copy()                                                        # (as the torso left them: K.move keeps CO up to date)
from mathutils import Vector
from mathutils.bvhtree import BVHTree
K.me.calc_loop_triangles(); body = BVHTree.FromPolygons([Vector(p) for p in P0], [t.vertices[:] for t in K.me.loop_triangles if all(.5 < P0[v][2] < 1.25 and not any(k in K.dom[v] for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Calf')) for v in t.vertices)])
G = []
for r, a, f, b in zip(SR, AW, FY, BY):
    c = np.array([0, (f + b) / 2, zr(r)]); row = []
    for t in T:
        d = np.array([math.sin(t), -math.cos(t), 0.]); p = 2.25; e = (abs(d[0] / a) ** p + abs(d[1] / ((b - f) / 2)) ** p) ** (-1 / p); row.append(c + d * max(e, (K.far(body, c, d, .35) or 0) + .006))
    G.append(row)
G = np.array(G)
for _ in range(2): q = G.copy(); q[1:-1] = .5 * G[1:-1] + .25 * (G[:-2] + G[2:]); h = q[:, :-1]; q[:, :-1] = .5 * h + .25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); q[:, -1] = q[:, 0]; q[..., 2] = G[..., 2]; G = q
pool = K.pool(lambda n, p: .9 < p[2] < 1.2 and not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Thigh')))
def weigh(p):
    """The waist as her waist; down from the hips to the hem more and more the thighs', hers on each side, shared across the middle."""
    k = .94 * float(ease(.965, .80, p[2])); l = float(ease(-.10, .10, p[0])); w = {n: x * (1 - k) for n, x in K.weights(p, pool)}
    for n, x in (('Bip01 L Thigh', l), ('Bip01 R Thigh', 1 - l)): w[n] = w.get(n, 0) + k * x
    o = sorted(w.items(), key=lambda q: -q[1])[:4]; t = sum(x for _, x in o); return [(n, x / t) for n, x in o if x > 0]
sw = [[weigh(p) for p in r] for r in G]; mid = lambda M: (lambda r: M[r].mean(0))
K.paint('skirt', G[:, :NT // 2 + 1], denim, gain=GAIN); K.grid('skirt', G, 'skirt', sw, mid(G), mirror=True)
cen = lambda R, q, dz: R + (R.mean(0) - R) * (1, 1, 0) / np.linalg.norm((R.mean(0) - R)[:, :2], axis=1, keepdims=True) * q + (0, 0, dz)
hem = np.array([G[-1], cen(G[-1], .003, -.001), cen(G[-1], .005, .004), cen(G[-1], .006, .05)]); K.grid('skirt', hem, 'inside', [sw[-1], sw[-1], sw[-1], sw[-3]], lambda r: hem[r].mean(0) + (0, 0, .2) if r < 2 else hem[r].mean(0), flip=False)
n0 = len(K.TRI); lin = np.array([cen(G[-1], .005, .004), cen(G[-1], .007, .05)]); K.grid('skirt', lin, 'inside', [sw[-1], sw[-3]], mid(lin), flip=True)       # (seen from below: its own inside)
top = np.array([G[0], cen(G[0], .003, .001), cen(G[0], .009, -.004)]); K.grid('skirt', top, 'inside', [sw[0]] * 3, lambda r: top[0].mean(0) - (0, 0, .3))
x0, y0, x1, y1 = K.slots['skirt']; D = np.median(K.atlas[y0:y1, x0:x1, :3].reshape(-1, 3), 0); K.fill('inside', np.broadcast_to(D * .6, (8, 8, 3))); print('denim', D.round(3), flush=True)
# (her thighs under it drawn in a little, more where it is tight, so they do not come through as she moves)
for i, (p, n) in enumerate(zip(P0, K.VN)):
    if not (.66 < p[2] < 1.0) or not any(k in K.dom[i] for k in ('Thigh', 'Pelvis')): continue
    q = p - n * .009 * float(ease(.665, .72, p[2]) * ease(1.0, .95, p[2]))
    if np.abs(q - p).max() > 5e-5: K.move(i, q, n)

# --- the boots: her left one's shaft from the front and side pictures, an oval between them, clear of her ankle
leg = K.tree(lambda n, p: n in ('Bip01 L Calf', 'Bip01 L Foot') and p[2] < .35); NQ = 28
def run(v, r):
    m = K.pics[v][int(r)].max(-1) < .5; c0 = W // 2 + 8 if v == 'front' else 0; c = np.nonzero(m[c0:])[0] + c0; return c.min(), c.max()
def outline(r):
    r = min(r, 1100); a, b = np.array([run('front', q) for q in range(r - 1, r + 2)]).mean(0); c, d = np.array([run('side', q) for q in range(r - 1, r + 2)]).mean(0); c = max(c, d - 68); return xf((a + b) / 2), (b - a) / 2 / s, ys((c + d) / 2), (d - c) / 2 / s
def tube(rs, gap):
    Q = []
    for r in rs:
        cx, ax, cy, ay = outline(r); c = np.array([cx, cy, zr(r)]); row = []
        for j in range(NQ + 1): th = 2 * math.pi * (j % NQ) / NQ; d = np.array([math.sin(th), -math.cos(th), 0]); m = K.far(leg, c, d, .2) or 0; row.append(c + d * max(min(1 / math.sqrt((d[0] / ax) ** 2 + (d[1] / ay) ** 2), (m or .04) + .02), m + gap))
        Q.append(row)
    return np.array(Q)
print('boot', [np.round(outline(r), 3).tolist() for r in (1056, 1078, 1100)], flush=True)
shaft = tube([1054, 1059, 1068, 1078, 1088, 1098, 1108, 1118], .006)
for _ in range(2): q = shaft.copy(); q[1:-1] = .5 * shaft[1:-1] + .25 * (shaft[:-2] + shaft[2:]); h = q[:, :-1]; q[:, :-1] = .5 * h + .25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); q[:, -1] = q[:, 0]; shaft = q
K.paint('boot', shaft, black, gain=GAIN)
lip = np.array([shaft[0], cen(shaft[0], .003, .001), cen(shaft[0], .005, -.012)])
for S, mir in (('L', np.ones(3)), ('R', np.array([-1, 1, 1]))):
    foot = K.pool(lambda n, p: n in (f'Bip01 {S} Calf', f'Bip01 {S} Foot') and p[2] < .3); g = shaft * mir; w = [[K.weights(p, foot) for p in r] for r in g]
    K.grid('boots', g, 'boot', w, mid(g)); l = lip * mir; K.grid('boots', l, 'boot', [w[0]] * 3, lambda r: l[0].mean(0) - (0, 0, .3 if r == 0 else -.3), tile=(1, .05))
    sh = K.shoe(S, 'shoe', top=.03, clear=.007)
    if S == 'L': K.paint('shoe', np.array(sh), black, gain=GAIN)
K.cuffs()
# (the bikini's rims, laid flat under the plain knit, leave some slivers folded over: dark ticks on her chest. Each lies on its neighbours, so it is left out)
from mesh_cut import Mesh
M = Mesh('data/bodies/sports_female_01.mesh.bin'); M.move(K.moves); t = M.T; a, b, c = (M.P[t[:, k]] for k in range(3)); m = (a + b + c) / 3
fold = (np.einsum('ij,ij->i', np.cross(b - a, c - a), M.N[t].sum(1)) < 0) & (m[:, 2] > 1.04) & (m[:, 2] < 1.36) & (np.abs(m[:, 0]) < .15); fold[K.drop] = False
K.drop += np.nonzero(fold)[0].tolist(); print('slivers left out', int(fold.sum()), flush=True)
K.write(out, 'miniskirt')
