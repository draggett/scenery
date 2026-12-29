"""
A hood worn down with its shoulder cape, round Rocketbox's Sports_Male_01 (the rider's, 23 Dec, from rider_garments.py; the lute player's, 26 Dec: his
pictures have the same within a centimetre). Slots 'cape', 'hood' and 'dark' of the kit; cloth: which pixels of the pictures are the hood's.
"""
import math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def hood_cape(K, red, GAIN, EDGE=(1.345, 1.353, 1.376, 1.409, 1.441), BACK=None, lift=0.0):
    """EDGE, BACK: the cape's edge, its height at 0, 7.9, 14.6, 21.2 and 26.6 cm out, in front and behind; lift: the hood higher (m)."""
    BACK = BACK or EDGE
    # --- the cape. Its edge, in the rider's pictures: 1.345 m in front and behind, 1.441 at its points out over the arms (0.266 m out); its middle
    # 1.3 cm behind the figure's origin. Round the ring, t: 0 the front, a quarter his left
    CY = 0.013; NT = 64; T = np.linspace(0, 2 * math.pi, NT + 1)
    per = lambda t: abs(math.atan2(math.sin(t), math.cos(t)))
    def edge(t):
        x = 0.266 * math.sin(t); y = CY - (0.164 if math.cos(t) > 0 else 0.121) * math.cos(t); return np.array([x, y, np.interp(abs(x), [0, .079, .146, .212, .266], EDGE if math.cos(t) > 0 else BACK)])
    def neck(t):
        a = np.degrees(per(t)); r = np.interp(a, [0, 40, 90, 180], [.094, .088, .085, .09]); return np.array([r * math.sin(t), CY - r * math.cos(t), np.interp(a, [0, 40, 90, 180], [1.49, 1.505, 1.52, 1.52])])
    def bulge(t):
        """The cape's profile between the two: the shoulder's height, 0.195 m out at 1.512 in the front picture; a gentle hollow in front."""
        a = np.degrees(per(t)); r = np.interp(a, [0, 45, 90, 135, 180], [.118, .150, .200, .165, .125]); return np.array([r * math.sin(t), CY - r * math.cos(t), np.interp(a, [0, 45, 90, 135, 180], [1.43, 1.468, 1.515, 1.475, 1.44])])
    trunk = K.tree(lambda n, p: 1.15 < p[2] < 1.53 and 'Head' not in n and 'Hand' not in n and 'Finger' not in n and 'Forearm' not in n)
    O = np.array([0, CY, 1.30])
    def clear(p, trees, gap):
        d = p - O; L = np.linalg.norm(d); r = max([K.far(q, O, d, 0.45) or 0 for q in trees]) + gap; return O + d / L * max(L, r)
    RC = 14; cape = np.zeros((RC, NT + 1, 3))
    for j, t in enumerate(T):
        A, B, E = neck(t), bulge(t), edge(t); B = 2 * B - (A + E) / 2                    # (through the bulge at half way)
        for k in range(RC): q = k / (RC - 1); cape[k, j] = clear((1 - q) ** 2 * A + 2 * q * (1 - q) * B + q * q * E, [trunk], 0.007)
    def smooth(G, n, hold=0):
        for _ in range(n):
            g = G.copy(); g[1:-1] = 0.5 * G[1:-1] + 0.25 * (G[:-2] + G[2:]); h = g[:, :-1]; h = 0.5 * h + 0.25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); g[:, :-1] = h; g[:, -1] = g[:, 0]; g[hold:hold + 1] = g[hold:hold + 1]; G = g
        return G
    cape = smooth(cape, 3); cape = np.array([[clear(p, [trunk], 0.005) for p in r] for r in cape])
    H = NT // 2 + 1; K.paint('cape', cape[:, :H], red, gain=GAIN); K.flatten('cape', 0.6)

    def soft(pts, pool, n):
        """Weights of the nearest skin, evened out over the cloth, so it bends as one piece."""
        W = [[dict(K.weights(p, pool)) for p in r] for r in pts]; names = sorted({b for r in W for w in r for b in w}); A = np.array([[[w.get(b, 0) for b in names] for w in r] for r in W])
        A = smooth(A, n); res = []
        for r in A:
            row = []
            for w in r: o = np.argsort(-w)[:4]; s = w[o].sum(); row.append([(names[i], float(w[i] / s)) for i in o if w[i] > 0.004 * s])
            res.append(row)
        return res
    pool = K.pool(lambda n, p: p[2] > 1.2 and 'Head' not in n and 'Hand' not in n and 'Finger' not in n and 'Forearm' not in n)
    cw = soft(cape, pool, 8); K.grid('cape', cape, 'cape', cw, lambda r: O, mirror=True)
    rim = lambda P_, q: P_ + (O - P_) / np.linalg.norm(O - P_, axis=1, keepdims=True) * q
    under = [cape[-1], rim(cape[-1], 0.004), rim(cape[-1], 0.004) + (cape[-4] - cape[-1]) * 0.8]
    K.grid('cape', under, 'dark', [cw[-1], cw[-1], cw[-3]], lambda r: O + (0, 0, 0.4))   # (its thickness, and a little of its underside)

    # --- the hood, lying open behind his neck: rings from inside at the neck up to its rim, over it, out and down to its point behind.
    # Each ring: how far out from the middle and how high (m) at these angles round (0: the V in front, 180 behind), from the outlines
    AT = [0, 30, 60, 90, 135, 180]
    RINGS = [([.080, .076, .074, .074, .080, .085], [1.480, 1.488, 1.500, 1.505, 1.505, 1.500]),      # inside, at the neck
             ([.088, .084, .086, .092, .100, .098], [1.489, 1.504, 1.526, 1.540, 1.545, 1.545]),
             ([.0945, .094, .095, .102, .117, .114], [1.497, 1.519, 1.551, 1.573, 1.582, 1.584]),
             ([.0975, .098, .100, .108, .125, .121], [1.499, 1.522, 1.555, 1.578, 1.588, 1.590]),      # its rim
             ([.0995, .103, .111, .120, .136, .131], [1.497, 1.519, 1.550, 1.570, 1.580, 1.582]),
             ([.101, .115, .137, .150, .150, .136], [1.492, 1.502, 1.524, 1.530, 1.550, 1.553]),       # its widest
             ([.104, .121, .145, .156, .155, .128], [1.487, 1.490, 1.505, 1.508, 1.505, 1.505]),
             ([.105, .122, .146, .155, .155, .155], [1.484, 1.483, 1.493, 1.492, 1.465, 1.460]),
             ([.105, .120, .142, .148, .148, .158], [1.481, 1.477, 1.484, 1.480, 1.435, 1.415]),
             ([.1045, .115, .133, .136, .134, .146], [1.478, 1.470, 1.474, 1.466, 1.415, 1.383]),      # its lower edge, the point behind
             ([.090, .100, .115, .115, .110, .118], [1.476, 1.466, 1.468, 1.458, 1.415, 1.392])]       # turned in under it
    def ring(rz, t):
        a = np.degrees(per(t)); f = np.array(AT, float); i = min(len(AT) - 2, int(np.searchsorted(f, a, 'right') - 1)); u = (a - f[i]) / (f[i + 1] - f[i])
        def cr(v):
            v = np.array([v[1], *v, v[-2]]); p = v[i:i + 4]; m1, m2 = [(v[k + 1] - v[k - 1]) / ((f[min(5, k)] - f[max(0, k - 2)]) or 1) * (f[i + 1] - f[i]) if 1 <= k <= 6 else 0 for k in (i + 1, i + 2)]
            if i == 0: m1 = 0
            if i == len(AT) - 2: m2 = 0
            return (2 * u ** 3 - 3 * u ** 2 + 1) * p[1] + (u ** 3 - 2 * u ** 2 + u) * m1 + (-2 * u ** 3 + 3 * u ** 2) * p[2] + (u ** 3 - u ** 2) * m2
        r, z = cr(rz[0]), cr(rz[1]); return np.array([r * math.sin(t), CY - r * math.cos(t), z])
    rows = np.array([[ring(q, t) for t in T] for q in RINGS]) + (0, 0, lift)
    F = [(r * (NT + 1) + c, r * (NT + 1) + c + 1, (r + 1) * (NT + 1) + c + 1, (r + 1) * (NT + 1) + c) for r in range(RC - 1) for c in range(NT)]
    ct = BVHTree.FromPolygons([Vector(p) for p in cape.reshape(-1, 3)], F)
    rows[4:10] = [[clear(p, [ct, trunk], 0.009) for p in r] for k, r in enumerate(rows[4:10])]
    rows[4:10] = smooth(rows[3:11], 1)[1:7]
    outer = rows[3:]; fine = []                                                             # (twice as fine down, rounded)
    for i in range(len(outer) - 1):
        p = [outer[max(0, i - 1)], outer[i], outer[i + 1], outer[min(len(outer) - 1, i + 2)]]
        for u in (0, .5): fine.append(0.5 * (2 * p[1] + (p[2] - p[0]) * u + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * u * u + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * u ** 3))
    outer = np.array(fine + [outer[-1]])
    K.paint('hood', outer[:, :H], red, gain=GAIN); K.flatten('hood', 0.35)
    hp = K.pool(lambda n, p: p[2] > 1.3 and 'Head' not in n and 'Arm' not in n and 'Hand' not in n and 'Finger' not in n)
    hw = soft(outer, hp, 10); K.grid('hood', outer, 'hood', hw, lambda r: np.array([0, CY, 1.9 if r > 11 else 1.47 if r > 3 else 1.40]), mirror=True)
    K.grid('hood', rows[:4], 'dark', [hw[0]] * 4, lambda r: np.array([0, CY, 3.0]), flip=False)
    x0, y0, x1, y1 = K.slots['cape']; R = np.median(K.atlas[y0:y1, x0:x1, :3].reshape(-1, 3), 0); K.fill('dark', np.broadcast_to(R * 0.62, (8, 8, 3))); print('hood', R.round(3), flush=True)
