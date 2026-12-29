"""
Ankle boots round Rocketbox's Sports_Male_01, from the front and side pictures (the guard's, 26 Dec, from guard_garments.py; the lute player's too).
Slots 'boot' and 'shoe' of the kit; leather: which pixels of the pictures are the boots'; top: the row of the pictures their tops are at.
"""
import math
import numpy as np

def ankle_boots(K, leather, GAIN, top=1041):
    H, W = K.pics['front'].shape[:2]; s = H / K.SCALE; zr = lambda r: K.C[2] + (H / 2 - r) / s
    xf = lambda c: K.C[0] + (c - W / 2) / s; ys = lambda c: K.C[1] + (c - W / 2) / s                # (a front picture's column to x, a side one's to y)
    # --- the boots: his left one's shaft from the front and side pictures row by row, an oval between them, clear of his ankle
    leg = K.tree(lambda n, p: n in ('Bip01 L Calf', 'Bip01 L Foot') and p[2] < .35); NB_ = 28
    def run(v, r):
        m = K.pics[v][int(r)].min(-1) < .8; c0 = W // 2 + 8 if v == 'front' else 0; c = np.nonzero(m[c0:])[0] + c0; return c.min(), c.max()
    def outline(r):
        if r > 1072: cx, ax, cy, ay = outline(1072); return cx, ax * 1.02, cy, ay * 1.02                                      # (below, the pictures have his foot too)
        a, b = np.array([run('front', q) for q in range(r - 1, r + 2)]).mean(0); c, d = np.array([run('side', q) for q in range(r - 1, r + 2)]).mean(0); c = max(c, d - 64)   # (his other foot in front of it)
        return xf((a + b) / 2), (b - a) / 2 / s, ys((c + d) / 2), (d - c) / 2 / s
    def tube(rs, gap, grow=0.):
        G = []
        for r in rs:
            cx, ax, cy, ay = outline(r); c = np.array([cx, cy, zr(r)]); row = []
            for j in range(NB_ + 1): th = 2 * math.pi * (j % NB_) / NB_; d = np.array([math.sin(th), -math.cos(th), 0]); e = 1 / math.sqrt((d[0] / (ax + grow)) ** 2 + (d[1] / (ay + grow)) ** 2); row.append(c + d * max(min(e, (K.far(leg, c, d, .2) or .04) + .02), (K.far(leg, c, d, .2) or 0) + gap))
            G.append(row)
        return np.array(G)
    print('boot', [np.round(outline(r), 3).tolist() for r in (top + 1, 1056, 1070)], flush=True)
    shaft = tube([top, *range(top + 5, 1099, 8)], .006)
    for _ in range(2): q = shaft.copy(); q[1:-1] = .5 * shaft[1:-1] + .25 * (shaft[:-2] + shaft[2:]); h = q[:, :-1]; q[:, :-1] = .5 * h + .25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); q[:, -1] = q[:, 0]; shaft = q
    K.paint('boot', shaft, leather, gain=GAIN)
    lip = np.array([shaft[0], shaft[0] + (shaft[0].mean(0) - shaft[0]) * (.07, .07, 0) + (0, 0, .0015), shaft[0] + (shaft[0].mean(0) - shaft[0]) * (.12, .12, 0) - (0, 0, .012)])
    for S, mir in (('L', np.ones(3)), ('R', np.array([-1, 1, 1]))):
        foot = K.pool(lambda n, p: n in (f'Bip01 {S} Calf', f'Bip01 {S} Foot') and p[2] < .3); g = shaft * mir; w = [[K.weights(p, foot) for p in r] for r in g]
        K.grid('boots', g, 'boot', w, lambda r: g[r].mean(0)); l = lip * mir; K.grid('boots', l, 'boot', [w[0]] * 3, lambda r: l[0].mean(0) - (0, 0, .3 if r == 0 else -.3), tile=(1, .05))
        sh = K.shoe(S, 'shoe', top=.03, clear=.007)
        if S == 'L': K.paint('shoe', np.array(sh), leather, gain=GAIN)
