"""
The alewife's loose pieces (Dave, 23 Dec; his pictures in scenes/castle/source/avatars/alewife-*.jpeg): her white kerchief, tied at the
nape, her belt, the knot of her apron's strings and her shoes, round Rocketbox's Sports_Female_01, whose bun is flattened under
the kerchief and whose bust goes under a loose gown. The gown, sleeves and neckline are painted on the body (project_outfit.py); below
the belt the gown and the apron, a cloth of its own in front of it, are js/skirt.js's (skirt_texture.py --apron).

  Blender -b -P py/blender/alewife_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Female_01', front, guides, (630, 1478, 1418, 1594)); GAIN = 0.9
K.slot('kerchief', 250); K.slot('belt', 330); K.slot('shoe', 110); K.slot('linen', 40)
H, W = K.pics['front'].shape[:2]; s = H / K.SCALE; zr = lambda r: K.C[2] + (H / 2 - r) / s; rz = lambda z: H / 2 - (z - K.C[2]) * s
Yc = lambda c: K.C[1] + (c - W / 2) / s
K.flat_bun()

# --- the gown above the waist, from the pictures' outlines: its half width between the arms (front), its front and back (side)
def mid_run(r):
    m = K.pics['front'][r].min(-1) < 0.9; a = b = W // 2
    while m[a - 1]: a -= 1
    while m[b + 1]: b += 1
    return (b - a) / 2 / s
rows = np.arange(490, 326, -12); Z = np.array([zr(r) for r in rows]); A = np.array([mid_run(r) for r in rows]); sd = [np.nonzero(K.pics['side'][r].min(-1) < 0.9)[0] for r in rows]
F, B = np.array([Yc(c.min()) for c in sd]), np.array([Yc(c.max()) for c in sd])
for z, a, f, b in ((1.335, .156, -.061, .150), (1.358, .158, -.044, .150), (1.382, .16, -.030, .147), (1.405, .16, -.012, .143), (1.43, .16, .004, .136)): Z, A, F, B = np.append(Z, z), np.append(A, a), np.append(F, f), np.append(B, b)
print('gown', [(round(z, 3), round(a, 3), round(f, 3), round(b, 3)) for z, a, f, b in zip(Z, A, F, B)], flush=True)
K.torso(Z, np.minimum(A, 0.16), F, B, (0.93, 0.98), (1.35, 1.41), (1.27, 1.34), strings=0.0006)

def eroded(test, n=2):
    def keep(pic, v):
        m0 = test(pic); m = m0.copy()
        for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
        return m
    return keep
white = eroded(lambda q: (q.min(-1) > 0.5) & (q.min(-1) < 0.955) & (q[..., 0] - q[..., 2] < 0.14))
leather = eroded(lambda q: (q[..., 0] - q[..., 2] > 0.1) & (q[..., 0] - q[..., 1] > 0.04) & (q[..., 0] < 0.62) & (q[..., 1] < 0.45))
from mathutils import Vector

# --- the kerchief: a cap drawn over an axis square to its edge, which runs in one plane from the brow, over the ears' tops, to the knot at
# the nape; out along each ray to the shape whose outlines are the pictures' (an oval at each height: its half width, its front and back)
KZ = [1.500, 1.545, 1.552, 1.560, 1.576, 1.591, 1.607, 1.622, 1.638, 1.653, 1.669, 1.684, 1.700, 1.715, 1.725, 1.731, 1.737]
KX = [.050, .058, .062, .068, .079, .084, .089, .092, .093, .090, .0845, .080, .0745, .061, .048, .037, .004]
KB = [.095, .102, .145, .161, .170, .175, .176, .175, .168, .161, .153, .142, .128, .111, .096, .085, .050]
KF = [-.05, -.05, -.05, -.052, -.055, -.058, -.06, -.06, -.06, -.057, -.054, -.05, -.044, -.022, -.006, .005, .040]
E0, E1 = np.array([0, -.045, 1.697]), np.array([0, .087, 1.547]); O = (E0 + E1) / 2; FW = (E0 - E1) / np.linalg.norm(E0 - E1); N = np.array([0, -FW[2], FW[1]]); N = N if N[2] > 0 else -N; X = np.array([1., 0, 0])
def cap_r(d):
    r = np.linspace(0.02, 0.3, 561); q = O + r[:, None] * d; z = q[:, 2]; x, f, b = (np.interp(z, KZ, v) for v in (KX, KF, KB)); v = (q[:, 0] / x) ** 2 + ((q[:, 1] - (f + b) / 2) / ((b - f) / 2)) ** 2
    o = np.nonzero((v > 1) | (z > KZ[-1]))[0]; return r[o[0]] if len(o) else 0.1
skull = K.tree(lambda n, p: 'Head' in n or 'Neck' in n); NT, NR = 64, 26; T = np.linspace(0, 2 * math.pi, NT + 1)
def dirn(th, a): return math.cos(th) * N + math.sin(th) * (math.cos(a) * FW + math.sin(a) * X)
TH = np.radians(np.linspace(0, 90, NR)); R = np.array([[cap_r(dirn(th, a)) for a in T] for th in TH])
def smooth(R, n):
    for _ in range(n):
        q = R.copy(); q[1:-1] = 0.5 * R[1:-1] + 0.25 * (R[:-2] + R[2:]); h = q[:, :-1]; h = 0.5 * h + 0.25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); q[:, :-1] = h; q[:, -1] = q[:, 0]; R = q
    return R
R = smooth(R, 2); C_ = np.array([[(K.far(skull, O, dirn(th, a), 0.3) or 0) + 0.004 for a in T] for th in TH]); print('kerchief: pushed out by the head at', round(float((C_ > R).mean()), 3), 'most', round(float((C_ - R).max()), 3), flush=True)
R = np.maximum(smooth(np.maximum(R, C_), 1), C_ - 0.001)
cap = np.array([[O + R[i, j] * dirn(TH[i], T[j]) for j in range(NT + 1)] for i in range(NR)]); hw = [('Bip01 Head', 1.0)]; ws = lambda g: [[hw] * len(r) for r in g]
K.paint('kerchief', cap[:, :NT // 2 + 1], white, gain=GAIN); K.flatten('kerchief', 0.22); K.grid('kerchief', cap, 'kerchief', ws(cap), lambda r: O, mirror=True)
rim = np.array([cap[-1], O + (cap[-1] - O) * 0.965 - N * 0.001, O + (cap[-1] - O) * 0.955 + N * 0.012])       # (its thickness, and a turning inside)
K.grid('kerchief', rim, 'linen', ws(rim), lambda r: O - N * 0.3 if r == 0 else O + (0, 0, 0))
x0, y0, x1, y1 = K.slots['kerchief']; LIN = np.median(K.atlas[y0:y1, x0:x1, :3].reshape(-1, 3), 0); g = np.linspace(-1, 1, 24); K.fill('linen', LIN * (0.93 + 0.07 * np.cos(9 * g[:, None] + 2 * g[None]))[..., None])
def ball(c, r, name, w, slot='linen'):
    G = np.array([[c + np.array(r) * (math.sin(a) * math.sin(b), -math.sin(a) * math.cos(b), math.cos(a)) for b in np.linspace(0, 2 * math.pi, 13)] for a in np.linspace(0.02, math.pi - 0.02, 8)]); K.grid(name, G, slot, [[w(p) for p in q] for q in G], lambda i: np.array(c))
KN = np.array([0, .106, 1.548]); ball(KN, (.018, .010, .010), 'kerchief', lambda p: hw)
def tail(tip, side, wide, bow):
    """A tail of the knot: a leaf of cloth, 2.5 mm thick, a crease down its middle."""
    a = KN + (side * .010, 0, -.002); G = []
    for t in np.linspace(0, 1, 9):
        c = a + (np.array(tip) - a) * t + np.array([0, bow, 0.012]) * math.sin(math.pi * t); h = wide * (0.35 + 0.65 * math.sin(math.pi * min(1, 0.12 + t * 0.7)) if t < 0.97 else 0.12); u = np.array([side * .55, 0, .83]); n = np.array([side * .25, 1, 0]) / 1.03
        G.append([c + u * h + n * 0, c + n * .005, c - u * h, c + n * .002, c + u * h])
    G = np.array(G); K.grid('kerchief', G, 'linen', ws(G), lambda i: G[i].mean(0) + n * -.0005)
tail((.066, .092, 1.512), 1, .0125, .008); tail((-.066, .128, 1.511), -1, .0125, .004)

# --- the gown's top (Dave, 23 Dec: the mesh tool's trial, on her neckline): the head's mesh comes down over the chest as a bib and met the body's in an
# open seam the bikini's straps had hidden, so the painted neckline had a notch, a square step by each shoulder, and creases below. Her body is cut
# along a line below all that and one new sheet joined to it, up to the pictures' neckline (garment_kit.py `sheet`)
inside = K.neckline()                                               # (skin and cloth told apart in her pictures; first a curve measured by hand, 5 mm low behind)
green = eroded(lambda q: (q[..., 1] > q[..., 2] + .06) & (q[..., 1] > q[..., 0] - .02) & (q[..., 1] < .6), 3)
K.slots['gown'] = (628, 6, 1420, 182)
K.sheet('gown', (0, .03, 1.36), ([0, 30, 45, 60, 75, 90, 105, 120, 150, 180], [-8, -8, -8, -6, 0, 14, 24, 30, 30, 30]), inside, 'gown', green, near=lambda p: (p[:, 2] > 1.15) & (np.abs(p[:, 0]) < .25),
        gain=GAIN, weave=('front', (372, 325, 460, 385)))

# --- the belt: 2.4 cm deep, a little lower in front, an oval round the gown as the pictures', and its picture, buckle and all
trunk = K.tree(lambda n, p: 0.95 < p[2] < 1.3 and not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm'))); NB = 72; tb = np.linspace(0, 2 * math.pi, NB + 1); bp = K.pool(lambda n, p: 1.0 < p[2] < 1.2 and not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm')))
def ring(dz, grow):
    G = []
    for t in tb:
        zm = 1.0995 - 0.011 * max(0, math.cos(t)) ** 2 - 0.004 * max(0, -math.cos(t)) ** 4; c = np.array([0, .0055, zm + dz]); d = np.array([math.sin(t), -math.cos(t), 0]); G.append(c + d * ((K.far(trunk, c, d, 0.3) or 0.11) + grow))
    return G
G = np.array([ring(.0125, -.003), ring(.012, .004), ring(0, .0085), ring(-.012, .0125), ring(-.0125, .002)]); r_ = np.linalg.norm(G[..., :2] - (0, .0055), axis=2)
for k in range(5):
    q = r_[k, :-1]; q = np.maximum(q, 0.5 * q + 0.25 * (np.roll(q, 1) + np.roll(q, -1))); G[k, :-1, :2] = np.array([0, .0055]) + (G[k, :-1, :2] - (0, .0055)) * (q / r_[k, :-1])[:, None]; G[k, -1] = G[k, 0]
bw = [[K.weights(p, bp) for p in q] for q in G]; bw = [bw[2]] * 5
K.paint('belt', G[1:4], leather, gain=GAIN, sharp=2); K.grid('belt', G, 'belt', bw, lambda r: np.array([0, .0055, 1.095]))
b0 = G[2][NB // 2]; ball(b0 + (0, .005, .002), (.011, .008, .010), 'belt', lambda p: bw[2][NB // 2])                     # (the knot of the apron's strings, its bow painted below it)

for S in 'LR':
    sh = K.shoe(S, 'shoe', top=0.02, clear=0.007)
    if S == 'L': K.paint('shoe', np.array(sh), leather, gain=GAIN)
# --- her sleeves' ends, cut and joined at the line found in her pictures (Dave, 23 Dec: the wrists)
K.cuffs()
K.write(out, 'alewife')
