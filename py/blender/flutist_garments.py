"""
The flute player's loose pieces (Dave, 27 Dec: "I've added the flute-player images"; his pictures in scenes/castle/source/avatars/flutist-*.jpeg): her two
plaits wound round the head, her belt and her shoes, round Rocketbox's Sports_Female_01, whose bun is flattened under the plaits and whose bust goes under a
gown. The gown and her dark hair are painted on the body (project_outfit.py); below the belt the gown is js/skirt.js's (skirt_texture.py).

  Blender -b -P py/blender/flutist_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Female_01', front, guides, (630, 1478, 1418, 1594)); GAIN = 1.02
K.slot('plait', 60); K.slot('belt', 330); K.slot('shoe', 110); K.slot('brass', 24)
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
leather = eroded(lambda q: (q[..., 0] - q[..., 2] > 0.05) & (q[..., 0] - q[..., 1] > 0.02) & (q[..., 0] < 2.1 * q[..., 1]) & (q[..., 0] < 0.62) & (q[..., 1] < 0.45))
from mathutils import Vector

# --- her plaits: one of three strands from below one ear over the crown to below the other, as the front, side and back pictures have its middle
# (x from the middle, y and z by the side picture's column and row), laid on the skull
col = Yc
SIDE_ = [(0, 412, 54), (28, 416, 60), (47, 427, 79), (55, 446, 104), (48, 464, 124), (30, 479, 133)]
half = [np.array([x / s, col(c), zr(r)]) for x, c, r in SIDE_]; path = [p * (-1, 1, 1) for p in half[:0:-1]] + half
skull = K.tree(lambda n, p: 'Head' in n or 'Neck' in n); O = np.array([0, col(440), zr(110)])
def spline(P, n):
    P = np.array(P); d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; t = np.linspace(0, d[-1], n)
    Q = np.stack([np.interp(t, d, P[:, k]) for k in range(3)], 1)
    for _ in range(int(n * .35)): Q[1:-1] = .5 * Q[1:-1] + .25 * (Q[:-2] + Q[2:])
    return Q
NS_ = 121; C0 = spline(path, NS_); D = C0 - O; D /= np.linalg.norm(D, axis=1)[:, None]; R0 = np.array([K.far(skull, O, d, .3) or np.linalg.norm(c - O) for d, c in zip(D, C0)])
for _ in range(6): R0[1:-1] = np.maximum(R0[1:-1], .5 * R0[1:-1] + .25 * (R0[:-2] + R0[2:]))
print('plaits: the pictures\' line less the skull', np.round((np.linalg.norm(C0 - O, axis=1) - R0)[::12], 3), flush=True)
C0 = O + D * (R0 + .0055)[:, None]; T_ = np.gradient(C0, axis=0); T_ /= np.linalg.norm(T_, axis=1)[:, None]; U_ = D - (D * T_).sum(1)[:, None] * T_; U_ /= np.linalg.norm(U_, axis=1)[:, None]; B_ = np.cross(T_, U_)
long = np.linalg.norm(np.diff(C0, axis=0), axis=1).sum(); TURNS = round(long / .046); hw = [('Bip01 Head', 1.0)]; end = np.minimum(1, np.minimum(np.arange(NS_), np.arange(NS_)[::-1]) / 9 + .28)
print('plaits:', round(long, 3), 'm,', TURNS, 'turns', flush=True)
for k in range(3):
    f = 2 * math.pi * (np.linspace(0, TURNS, NS_) + k / 3); c = C0 + B_ * (.0088 * np.sin(f) * end)[:, None] + U_ * (.0042 * np.sin(2 * f) * end - .004 * (1 - end))[:, None]
    t = np.gradient(c, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; u = U_ - (U_ * t).sum(1)[:, None] * t; u /= np.linalg.norm(u, axis=1)[:, None]; b_ = np.cross(t, u)
    G = np.array([[c[i] + (u[i] * -math.cos(a) * .0058 + b_[i] * math.sin(a) * .0078) * end[i] for a in np.linspace(0, 2 * math.pi, 9)] for i in range(NS_)])
    K.grid('plaits', G, 'plait', [[hw] * 9] * NS_, lambda i, c=c: c[min(i, NS_ - 1)], tile=(1, 1))
# (their picture: hair the colour of the pictures', in fine strands along, dark where a strand lies against the next)
hx, hy = 40, 160; rng = np.random.default_rng(5); n = rng.normal(size=(hy, hx)); g = np.zeros_like(n)
for k in range(-14, 15): g += np.roll(n, k, 0) * (1 - abs(k) / 15)
g /= g.std(); a = np.abs(np.linspace(-1, 1, hx)); HAIR = np.median(K.pics['front'][50:62, 395:440].reshape(-1, 3), 0)
K.fill('plait', HAIR[None, None] * ((1.12 + .16 * g) * np.interp(a, [0, .45, .8, 1], [1.12, 1, .55, .35])[None])[..., None])

# --- the gown's top joined to the body up to the pictures' neckline, as the alewife's (garment_kit.py `sheet`)
inside = K.neckline()                                            
red = eroded(lambda q: (q[..., 0] > 2.2 * q[..., 1]) & (q[..., 0] < .62), 3)
K.slots['gown'] = (628, 6, 1420, 182)
K.sheet('gown', (0, .03, 1.36), ([0, 30, 45, 60, 75, 90, 105, 120, 150, 180], [-8, -8, -8, -6, 0, 14, 24, 30, 30, 30]), inside, 'gown', red, near=lambda p: (p[:, 2] > 1.15) & (np.abs(p[:, 0]) < .25),
        gain=GAIN, weave=('front', (372, 325, 460, 385)))

# --- the belt: 2.4 cm deep, a little lower in front, an oval round the gown as the pictures', and its picture, buckle and all (its hanging end is painted on the gown)
trunk = K.tree(lambda n, p: 0.95 < p[2] < 1.3 and not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm'))); NB = 72; BZ = zr(446); tb = np.linspace(0, 2 * math.pi, NB + 1); bp = K.pool(lambda n, p: 1.0 < p[2] < 1.2 and not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm')))
def ring(dz, grow):
    G = []
    for t in tb:
        zm = BZ - 0.013 * max(0, math.cos(t)) ** 2 - 0.004 * max(0, -math.cos(t)) ** 4; c = np.array([0, .0055, zm + dz]); d = np.array([math.sin(t), -math.cos(t), 0]); G.append(c + d * ((K.far(trunk, c, d, 0.3) or 0.11) + grow))
    return G
G = np.array([ring(.0155, -.003), ring(.015, .004), ring(0, .0085), ring(-.015, .0125), ring(-.0155, .002)]); r_ = np.linalg.norm(G[..., :2] - (0, .0055), axis=2)
for k in range(5):
    q = r_[k, :-1]; q = np.maximum(q, 0.5 * q + 0.25 * (np.roll(q, 1) + np.roll(q, -1))); G[k, :-1, :2] = np.array([0, .0055]) + (G[k, :-1, :2] - (0, .0055)) * (q / r_[k, :-1])[:, None]; G[k, -1] = G[k, 0]
bw = [[K.weights(p, bp) for p in q] for q in G]; bw = [bw[2]] * 5
r_ = K.pics['back'][443:450, 350:480].reshape(-1, 3); LEATHER = np.median(r_, 0) * GAIN; print('leather', LEATHER.round(3), flush=True); g = rng.normal(size=(30, 200)); g = sum(np.roll(g, k, 1) for k in range(-6, 7)) / 3.6
K.fill('belt', LEATHER * ((1 + .07 * g) * np.interp(np.arange(30), [0, 4, 8, 21, 25, 29], [.6, .85, 1, 1, .85, .6])[:, None])[..., None]); K.grid('belt', G, 'belt', bw, lambda r: np.array([0, .0055, BZ - .005]))
# (its brass buckle, a little to her right, and the end looped over the belt beside it, as the front picture's)
def on_belt(x, up, off): a = math.asin(max(-1, min(1, x / .13))); k = a / (2 * math.pi) * NB; i = int(math.floor(k)); f = k - i; p = (1 - f) * G[2][i % NB] + f * G[2][(i + 1) % NB]; d = np.array([math.sin(a), -math.cos(a), 0]); return p + d * off + np.array([0, 0, up])
K.fill('brass', np.array([[[.52, .40, .22]]])); fw = bw[2][0]
def bar(name, path, rad, slot, flat=1.0):
    P = np.array(path); t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; u = np.tile([0., -1, 0], (len(P), 1)); u -= (u * t).sum(1)[:, None] * t; u /= np.linalg.norm(u, axis=1)[:, None]; b = np.cross(t, u)
    Q = np.array([[P[i] + (u[i] * -math.cos(a) * flat + b[i] * math.sin(a)) * rad for a in np.linspace(0, 2 * math.pi, 9)] for i in range(len(P))]); K.grid(name, Q, slot, [[fw] * 9] * len(P), lambda i: P[min(i, len(P) - 1)])
bar('belt', [on_belt(-.010 + .013 * math.sin(a), .017 * math.cos(a), .006) for a in np.linspace(0, 2 * math.pi, 15)], .0022, 'brass')
bar('belt', [on_belt(-.022 + .024 * k, .0, .008) for k in np.linspace(0, 1, 5)], .0016, 'brass')
bar('belt', [on_belt(x, z, o) for x, z, o in ((.004, .018, .002), (.009, .017, .009), (.013, .006, .012), (.011, -.008, .012), (.006, -.020, .010), (.004, -.034, .013))], .0105, 'belt', .35)

for S in 'LR':
    sh = K.shoe(S, 'shoe', top=0.02, clear=0.007)
    if S == 'L': K.paint('shoe', np.array(sh), leather, gain=GAIN)
# --- her sleeves' ends, cut and joined at the line found in her pictures
K.cuffs()
K.write(out, 'flutist')
