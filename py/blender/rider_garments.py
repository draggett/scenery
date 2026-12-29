"""
The rider's loose pieces (Dave, 23 Dec; his pictures in scenes/castle/source/avatars/rider-*.jpeg): his red hood worn down, a
cape over the shoulders with the hood lying behind his neck, and his boots with their turned-down cuffs, round Rocketbox's
Sports_Male_01. His cotehardie, belt and hose are painted on the body and his beard on the head (project_outfit.py); the
skirt below the belt is js/skirt.js's.

  Blender -b -P py/blender/rider_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit
from hood_cape import hood_cape

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Male_01', front, guides, (600, 36, 1450, 220))
GAIN = 0.85
K.slot('cape', 250); K.slot('hood', 200); K.slot('dark', 40); K.slot('boot', 130); K.slot('cuff', 60); K.slot('shoe', 120)
def eroded(test, n=3):
    def keep(pic, v):
        m0 = test(pic); m = m0.copy()
        for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
        return m
    return keep
red = eroded(lambda q: (q[..., 0] - q[..., 2] > 0.17) & (q[..., 0] - q[..., 1] > 0.17) & (q[..., 1] < 0.35))
leather = eroded(lambda q: (q[..., 0] - q[..., 2] > 0.08) & (q[..., 0] < 0.72) & (q[..., 2] < 0.42), 2)

# --- the cape and the hood, lying open behind his neck (hood_cape.py: the lute player has them too)
hood_cape(K, red, GAIN)

# --- the boots: his left one's outline row by row from the front and side pictures, an oval between them, clear of his calf
s = K.pics['front'].shape[0] / K.SCALE; HH, WW = K.pics['front'].shape[:2]; zr = lambda r: (HH / 2 - r) / s + K.C[2]
def run(v, r):
    m = K.pics[v][r].min(-1) < 0.86; c0 = WW // 2 + 8 if v == 'front' else 0; c = np.nonzero(m[c0:])[0] + c0; return c.min(), c.max()
def outline(r):
    if r > 1040: cx, ax, cy, ay = outline(1040); return cx, ax * 0.97, cy - 0.0002 * (r - 1040), ay * 0.92      # (below, the side picture has his foot too)
    a, b = np.array([run('front', q) for q in range(r - 2, r + 3)]).mean(0); c, d = np.array([run('side', q) for q in range(r - 2, r + 3)]).mean(0)
    return ((a + b) / 2 - WW / 2) / s + K.C[0], (b - a) / 2 / s, ((c + d) / 2 - WW / 2) / s + K.C[1], (d - c) / 2 / s
leg = K.tree(lambda n, p: n in ('Bip01 L Calf', 'Bip01 L Foot', 'Bip01 L Thigh') and p[2] < 0.6)
NB = 28
def tube(rs, gap, grow=0.0):
    G = []
    for r in rs:
        cx, ax, cy, ay = outline(r); c = np.array([cx, cy, zr(r)]); row = []
        for j in range(NB + 1):
            th = 2 * math.pi * (j % NB) / NB; d = np.array([math.sin(th), -math.cos(th), 0]); e = 1 / math.sqrt((d[0] / (ax + grow)) ** 2 + (d[1] / (ay + grow)) ** 2); row.append(c + d * max(e, (K.far(leg, c, d, 0.2) or 0) + gap))
        G.append(row)
    return np.array(G)
print('boot', [np.round(outline(r), 3).tolist() for r in (868, 900, 940, 1000, 1040, 1070)], flush=True)
shaft = tube([*range(912, 1050, 12), 1050, 1062, 1072], 0.005)
c_ = shaft[-1].mean(0)
for j in range(NB + 1): d = shaft[-1][j] - c_; r = K.far(leg, c_, d, 0.2); shaft[-1][j] = c_ + d / np.linalg.norm(d) * ((r or np.linalg.norm(d)) + 0.001)   # (its last ring in against the ankle)
shaft[0] += (shaft[1] - shaft[0]) * (1, 1, 0) * 1.0
cuff = tube([862, 866, 878, 890, 902, 912, 919], 0.007)
top = cuff[0] + (cuff[0].mean(0) - cuff[0]) * (0.13, 0.13, 0) - (0, 0, 0.012); foot_ = cuff[-1] + (cuff[-1].mean(0) - cuff[-1]) * (0.1, 0.1, 0) + (0, 0, 0.004)
K.paint('boot', shaft, leather, gain=GAIN); K.paint('cuff', cuff, leather, gain=GAIN)
flipx = np.array([-1, 1, 1])
for S, mir in (('L', np.ones(3)), ('R', flipx)):
    foot = K.pool(lambda n, p: n in (f'Bip01 {S} Calf', f'Bip01 {S} Foot') and p[2] < 0.3); calf = [(f'Bip01 {S} Calf', 1.0)]
    g = shaft * mir; w = [[calf if p[2] > 0.17 else K.weights(p, foot) for p in r] for r in g]; mid_ = lambda G: (lambda r: G[r].mean(0))
    K.grid('boots', g, 'boot', w, mid_(g)); g = np.array([top, *cuff, foot_]) * mir; w = [[calf] * (NB + 1)] * len(g)
    K.grid('boots', g[1:-1], 'cuff', w, mid_(g[1:-1])); K.grid('boots', g[:2], 'cuff', w, lambda r: g[0].mean(0) - (0, 0, 0.3), tile=(1, 0.05)); K.grid('boots', g[-2:], 'cuff', w, lambda r: g[-1].mean(0) + (0, 0, 0.3), tile=(1, 0.05))
    sh = K.shoe(S, 'shoe', top=0.03, clear=0.009)
    if S == 'L': K.paint('shoe', np.array(sh), leather, gain=GAIN)
# --- his sleeves' ends, cut and joined at the line found in his pictures (Dave, 23 Dec: the wrists)
K.cuffs()
K.write(out, 'rider')
