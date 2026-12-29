"""
The groom's loose pieces (Dave, 23 Dec; his pictures in scenes/castle/source/avatars/groom-*.jpeg): his linen coif and his
leather shoes, round Rocketbox's Sports_Male_01. His tunic, belt and hose lie close and are painted on the body
(project_outfit.py); the tunic's skirt is js/skirt.js's, his pouch painted on it (skirt_texture.py).

  Blender -b -P py/blender/groom_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Male_01', front, guides, (600, 36, 1450, 220))
HEAD = K.bone('Bip01 Head')

# --- the coif: looked at from behind his head, rings out from its back to its edge. The edge in the pictures: across the brow at
# 1.765 m, down before the ears, under them to the jaw's corner, back along the nape. mid: the middle of the skull
mid = np.array([HEAD[0], HEAD[1] - 0.004, HEAD[2] + 0.085])
skull = K.tree(lambda n, p: p[2] > HEAD[2] - 0.12)
# (the edge as side-picture points, forward of mid and up from it (m), from the brow round by the jaw to the nape)
s = K.pics['side'].shape[0] / K.SCALE; px = lambda c, r: ((K.pics['side'].shape[1] / 2 - c) / s - (mid[1] - K.C[1]) * K.FS * K.SS * -1 * -1, (K.pics['side'].shape[0] / 2 - r) / s + K.C[2] - mid[2])
EDGE = np.array([px(*q) for q in ((375, 66), (386, 82), (398, 104), (407, 130), (411, 152), (415, 168), (440, 163), (470, 156), (489, 152))])
print('mid', mid.round(3), 'the edge, forward and up', EDGE.round(3).tolist(), flush=True)
NA, NR = 72, 22
def edge_dir(a):
    """The edge's direction from mid at angle a round (0: the top, pi/2: his left, pi: the nape)."""
    u = abs(math.atan2(math.sin(a), math.cos(a))) / math.pi; L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(EDGE, axis=0), axis=1))]; q = u * L[-1]
    f, z = np.interp(q, L, EDGE[:, 0]), np.interp(q, L, EDGE[:, 1]); w = math.sin(math.pi * min(1, max(0, u))) ** 0.6 * 0.083   # (out to the side: nothing at the brow's middle and the nape's)
    return np.array([math.copysign(w, math.sin(a)) if w > 1e-6 else 0, -f, z])
back = np.array([0, 1.0, 0.25]); back /= np.linalg.norm(back)
D = np.zeros((NR, NA + 1, 3)); Rr = np.zeros((NR, NA + 1))
for j in range(NA + 1):
    e = edge_dir(2 * math.pi * (j % NA) / NA); e /= np.linalg.norm(e); om = math.acos(np.clip(back @ e, -1, 1))
    for k in range(NR):
        t = k / (NR - 1); D[k, j] = (math.sin((1 - t) * om) * back + math.sin(t * om) * e) / math.sin(om) if om > 1e-6 else back
        Rr[k, j] = K.far(skull, mid, D[k, j]) or np.nan
Rr = np.where(np.isnan(Rr), np.nanmedian(Rr), Rr)
sm = Rr.copy()                                                      # (drawn tight over the ears and the hollows round them, as linen is)
for _ in range(10):
    g = sm.copy(); g[1:-1] = 0.5 * sm[1:-1] + 0.25 * (sm[:-2] + sm[2:]); g[:, :-1] = 0.5 * g[:, :-1] + 0.25 * (np.roll(g[:, :-1], 1, 1) + np.roll(g[:, :-1], -1, 1)); g[:, -1] = g[:, 0]; g[0] = g[0, :-1].mean(); sm = np.maximum(g, Rr)
lift = 0.005 - 0.003 * np.clip((np.arange(NR) / (NR - 1) - 0.9) / 0.1, 0, 1)[:, None]
pts = mid + D * (sm + lift)[..., None]
K.slot('coif', 420); K.slot('hem', 60); K.slot('leather', 150)
def linen(pic, v, n=4):
    m = (pic.min(2) > 0.55) & (pic.max(2) < 0.97) & (pic.max(2) - pic.min(2) < 0.13)
    for a, d in ((a, d) for a in (0, 1) for d in range(-n, n + 1)): m = m & np.roll((pic.min(2) > 0.5) & (pic.max(2) < 0.975) & (pic.max(2) - pic.min(2) < 0.15), d, a)   # (well inside it)
    return m
K.paint('coif', pts, linen)
head = [[[('Bip01 Head', 1.0)]] * (NA + 1)] * NR
K.grid('coif', pts, 'coif', head, lambda r: mid)
x0, y0, x1, y1 = K.slots['coif']; K.fill('hem', np.broadcast_to(np.median(K.atlas[y0:y1, x0:x1, :3].reshape(-1, 3), 0) * 0.8, (8, 8, 3)))
# --- its ties: from its corners by the jaw down under the chin, knotted there, two ends hanging
def cord(path, r0, w, name='coif'):
    """A flat cord along a path of points, r0 thick, w wide, its flat side facing out from the head."""
    path = np.array(path); t = np.gradient(path, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True); o = path - np.array([mid[0], mid[1], HEAD[2] + 0.02]); o -= (o * t).sum(1, keepdims=True) * t; o /= np.linalg.norm(o, axis=1, keepdims=True); b = np.cross(t, o)
    ring = [[p + math.cos(q) * w * b[i] + math.sin(q) * r0 * o[i] for q in np.linspace(0, 2 * math.pi, 7)] for i, p in enumerate(path)]
    K.grid(name, ring, 'hem', [[[('Bip01 Head', 1.0)]] * 7] * len(ring), lambda r: path[r])
chin = K.tree(lambda n, p: HEAD[2] - 0.13 < p[2] < HEAD[2] + 0.12)
low = np.array([mid[0], HEAD[1] - 0.045, HEAD[2] + 0.03])                # (inside the jaw)
j0 = min(range(NA // 2), key=lambda j: np.linalg.norm(pts[-1, j, 1:] - (mid[1] - EDGE[5, 0], mid[2] + EDGE[5, 1])))
for sd in (j0, NA - j0):
    a = pts[-1, sd]; path = [a + (0, 0, 0.004)]
    for q in np.linspace(0.08, 1, 14):
        d = a - low; d /= np.linalg.norm(d); e = np.array([0, -0.38, -1.0]); e /= np.linalg.norm(e); d = (1 - q) * d + q * e; d /= np.linalg.norm(d); r = K.far(chin, low, d, 0.2); path.append(low + d * ((r or 0.05) + 0.0055))
    pp = np.array(path)
    for _ in range(3): pp[1:-1] = 0.5 * pp[1:-1] + 0.25 * (pp[:-2] + pp[2:])
    cord(pp, 0.0012, 0.0035); knot = pp[-1]
s_ = lambda x, y, z: knot + np.array([x, y, z])
cord([s_(-0.006, 0, 0), s_(-0.002, -0.004, 0), s_(0.002, -0.004, 0), s_(0.006, 0, 0)], 0.004, 0.004)
for sg in (1, -1):
    cord([s_(sg * 0.002, -0.003, 0), s_(sg * 0.014, -0.006, 0.004), s_(sg * 0.026, -0.006, -0.002), s_(sg * 0.024, -0.005, -0.012), s_(sg * 0.012, -0.005, -0.008), s_(sg * 0.002, -0.003, 0)], 0.001, 0.0028)
    cord([s_(sg * 0.002, -0.003, 0), s_(sg * 0.007, -0.007, -0.012), s_(sg * 0.011, -0.010, -0.028), s_(sg * 0.012, -0.014, -0.044)], 0.001, 0.003)
K.grid('coif', [pts[-1], mid + D[-1] * (Rr[-1] - 0.004)[:, None]], 'hem', head, lambda r: mid + (0, 0.5, 0.4))   # (its edge turned in to his skin)

# --- the tunic's top: cut and joined to him (garment_kit.py `sheet`; Dave, 23 Dec: the mesh tool), up to the neckline found in his pictures. It was a
# yoke lying loose on him, over the join of the head's and the body's meshes, with a gap showing under its edge in front
def wool(pic, v, n=3):
    m0 = (pic[..., 0] - pic[..., 2] > 0.12) & (pic[..., 2] < 0.26) & (pic[..., 0] < 0.6); m = m0.copy()
    for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
    return m
line = K.neckline()
fp = K.pics['front']                                                # (his ties' ends, lying on the cloth in the picture: plain cloth from just beside them there)
for c0, c1, r0, r1, o in ((410, 423, 239, 256, -13), (441, 454, 237, 264, 14)):
    e = lambda n: np.clip(np.minimum(np.arange(n), n - 1 - np.arange(n)) / 1.5, 0, 1); w = (e(c1 - c0)[None] * np.clip((r1 - 1 - r0 - np.arange(r1 - r0)) / 1.5, 0, 1)[:, None])[..., None]; fp[r0:r1, c0:c1] = (1 - w) * fp[r0:r1, c0:c1] + w * fp[r0:r1, c0 + o:c1 + o].copy()
K.slots['tunic'] = (617, 1600, 1431, 1756)
K.sheet('tunic', (0, -.03, 1.427), ([0, 30, 45, 60, 75, 90, 105, 120, 150, 180], [-42, -39, -30, 0, 15, 25, 29, 31, 32, 32]), line, 'tunic', wool, near=lambda p: (p[:, 2] > 1.2) & (p[:, 2] < 1.56) & (np.abs(p[:, 0]) < .25), gain=0.89, rows=15, weave=('front', (330, 290, 415, 350)))

# --- the shoes: leather from the front picture's
sh = [K.shoe(S, 'leather', clear=0.006) for S in 'LR']
px_ = K.pics['front'][1090:1130, 310:380].reshape(-1, 3); px_ = px_[(px_[:, 0] > px_[:, 2] + 0.08) & (px_.max(1) < 0.75)]; L = np.median(px_, 0) * 0.82; print('leather', L.round(3), flush=True)
rng = np.random.default_rng(7); g = rng.normal(size=(64, 128)); g = 0.6 * g + 0.1 * sum(np.roll(g, d, a) for d in (1, -1) for a in (0, 1))
u = (np.arange(128) + 0.5) / 128; dist = lambda c: np.minimum(np.abs(u - c), 1 - np.abs(u - c)); sole = np.exp(-(dist(0.75) / 0.07) ** 2)[None, :, None]
lc = L * (1 + 0.1 * g[..., None]) + 0.05 * np.exp(-(dist(0.25) / 0.08) ** 2)[None, :, None]; K.fill('leather', lc * (1 - sole) + L * 0.5 * sole)
# --- his ears laid flat under the coif, whose bulge over them stays (their tips had shown through it, the more so on a captured face)
for i, (p, n) in enumerate(zip(K.CO, K.VN)):
    ax = abs(p[0] - mid[0])
    if K.dom[i] == 'Bip01 Head' and ax > 0.074 and HEAD[2] + 0.02 < p[2] < HEAD[2] + 0.14 and p[1] > mid[1] - 0.045:
        q = p.copy(); q[0] = mid[0] + math.copysign(0.074 + 0.3 * (ax - 0.074), p[0] - mid[0]); K.moves.append([round(float(v), 5) for v in (*p, *q, *n)])
print('ears laid flat:', len(K.moves), 'vertices', flush=True)
# --- his sleeves' ends, cut and joined at the line found in his pictures (Dave, 23 Dec: the wrists)
K.cuffs()
K.write(out, 'groom')
