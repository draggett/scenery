"""
The horses' left hind leg mended (Dave, 23 Dec: "the left rear leg of the horses has a weird defect at the joint. I suspect this is an
artefact from the TripoSG model"). TripoSG had fused the tail to the left hock; taking the tail off (py/blender/horse_rig.py) left a hole
through the inside of the hock and rags of tail behind it. The right hind leg is whole, so the leg between two level cuts is replaced by the
right's there, mirrored, moved back to where the left one stands (their fronts and outsides, both sound, say by how much at each height). At each cut
the triangles are split along the line and the new edge is drawn onto the old one, the move fading out over 5 cm. It keeps the right leg's
texture coordinates; only the left leg's own colours are changed, toward the new piece's over the last 7 cm to each cut. Its bone weights are the left leg's at the same place.

  python py/horse_leg.py IN.horse.bin IN.png OUT.horse.bin OUT.png     (IN: as horse_rig.py writes them; the bay's: git show 339d291:data/horses/…)
"""
import sys, struct
import numpy as np
LO, HI = 0.27, 0.845                                            # (the cuts, m: below and above the damage)
LEFT, RIGHT, TAIL = (24, 25, 26), (28, 29, 30), range(31, 38)     # (bones: shoulder, upper and lower leg, each side)

from PIL import Image
src, png, dst, png2 = sys.argv[1:5]; b = open(src, 'rb').read(); _, V, I, B = struct.unpack('<4I', b[4:20]); o = 20
def take(t, n):
    global o; r = np.frombuffer(b, t, n, o); o += r.nbytes; return r.copy()
P, N, UV, BI, BW, T = take('<f4', 3 * V).reshape(-1, 3).astype(float), take('<u4', V), take('<f4', 2 * V).reshape(-1, 2).astype(float), take('<u4', V), take('<u4', V), take('<u4', I).reshape(-1, 3).astype(int)
sh = lambda q, k: ((q >> (16 * k)) & 0xffff).astype(np.uint16).astype(np.int16) / 32767.0
nx, ny = sh(N, 0), sh(N, 1); nz = 1 - np.abs(nx) - np.abs(ny); t = np.maximum(-nz, 0); NN = np.stack([nx - np.sign(nx) * t, ny - np.sign(ny) * t, nz], 1); NN /= np.linalg.norm(NN, axis=1, keepdims=True)
W = np.zeros((V, B))
for k in range(4): np.add.at(W, (np.arange(V), (BI >> (8 * k)) & 255), ((BW >> (8 * k)) & 255) / 255)
A = np.concatenate([P, UV, NN, W], 1)                            # (all that is carried along an edge when it is split)
dom = W.argmax(1)

def clip(A, T, y, above):
    """The triangles on one side of the level y, those across it split along it."""
    A = list(A); out, edge = [], {}; h = lambda i: (A[i][1] - y) * (1 if above else -1)
    def cross(i, j):
        k = (min(i, j), max(i, j))
        if k not in edge: u = h(k[0]) / (h(k[0]) - h(k[1])); q = A[k[0]] * (1 - u) + A[k[1]] * u; q[1] = y; edge[k] = len(A); A.append(q)
        return edge[k]
    for t in T:
        s = [h(i) >= 0 for i in t]; n = sum(s)
        if n == 3: out.append(t)
        elif n:
            r = s.index(True) if n == 1 else (s.index(False) + 1) % 3; a, b_, c = (t[(r + k) % 3] for k in range(3))
            if n == 1: out.append((a, cross(a, b_), cross(a, c)))
            else: out += [(a, b_, cross(b_, c)), (a, cross(b_, c), cross(a, c))]
    return np.array(A), np.array(out)
def rim(A, T, y):
    """The cut's edges at the level y: pairs of points."""
    e = {}
    for t in T:
        for i, j in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            if abs(A[i][1] - y) < 1e-7 and abs(A[j][1] - y) < 1e-7: k = tuple(sorted((tuple(np.round(A[i][:3], 5)), tuple(np.round(A[j][:3], 5))))); e[k] = e.get(k, 0) + 1
    return np.array([k for k, n in e.items() if n == 1 and k[0] != k[1]])
def loops(E):
    """How many closed rings the edges make, and how many ends are loose."""
    nb = {}
    for a, b_ in E: nb.setdefault(tuple(a), []).append(tuple(b_)); nb.setdefault(tuple(b_), []).append(tuple(a))
    seen, n = set(), 0
    for p in nb:
        if p in seen: continue
        n += 1; st = [p]
        while st:
            q = st.pop()
            if q not in seen: seen.add(q); st += nb[q]
    return n, sum(len(v) != 2 for v in nb.values())

side = np.where(np.isin(dom, LEFT), 1, np.where(np.isin(dom, RIGHT), -1, 0)); y = A[T][:, :, 1]
leftT = (side[T] == 1).any(1) & (A[T][:, :, 0].mean(1) > 0); band = (y.max(1) > LO) & (y.min(1) < HI)
tail = np.isin(dom[T], TAIL).any(1)
gone = leftT & band & ~tail; rest = T[~gone]
Aa, up = clip(A, T[gone], HI, True); Ab, down = clip(Aa, T[gone], LO, False)      # (the left leg's own above and below)
A2 = Ab
rightT = T[(side[T] == -1).any(1) & (A[T][:, :, 0].mean(1) < 0) & band]; R1, r1 = clip(A, rightT, HI, False); R2, r2 = clip(R1, r1, LO, True)
used = np.unique(r2); D = R2[used]; new = np.searchsorted(used, r2)[:, [0, 2, 1]]                            # (mirrored: the other way round)
keepL = np.isin(np.arange(len(A)), np.unique(T[gone])); L = A[keepL]
print('left leg between the cuts:', gone.sum(), 'triangles out,', len(new), 'in; rings above', loops(rim(A2, up, HI)), 'below', loops(rim(A2, down, LO)), 'the right leg\'s', loops(rim(R2, r2, HI)), loops(rim(R2, r2, LO)), flush=True)

# --- how far back the left leg stands, by its front; how much further in, by its outside
D[:, 0] *= -1; D[:, 5] *= -1
ys = np.arange(LO + 0.01, HI, 0.03); f = lambda Q, k: np.array([np.percentile(Q[np.abs(Q[:, 1] - q) < 0.022][:, k], 98) for q in ys])
dz, dx = np.polyfit(ys, f(L, 2) - f(D, 2), 3), np.polyfit(ys, f(L, 0) - f(D, 0), 2); print('back by', np.polyval(dz, ys[::4]).round(3), 'out by', np.polyval(dx, ys[::4]).round(3), flush=True)
D[:, 2] += np.polyval(dz, D[:, 1]); D[:, 0] += np.polyval(dx, D[:, 1])
# --- each new edge drawn onto the old one
def onto(p, E):
    a, d = E[:, 0], E[:, 1] - E[:, 0]; u = np.clip(((p - a) * d).sum(1) / (d * d).sum(1), 0, 1); q = a + u[:, None] * d; return q[np.linalg.norm(q - p, axis=1).argmin()]
for lev, tt in ((HI, up), (LO, down)):
    E = rim(A2, tt, lev); i = np.nonzero(np.abs(D[:, 1] - lev) < 1e-6)[0]; ring = D[i, :3].copy(); c0, c1 = ring.mean(0), E.reshape(-1, 3).mean(0); ang = np.arctan2(ring[:, 2] - c0[2], ring[:, 0] - c0[0])
    # (each point to where the old ring is in its own direction from the middle)
    M = np.array([onto(c1 + (p - c0) * 1.0, E) for p in ring]); mv = M - ring; near = np.nonzero(np.abs(D[:, 1] - lev) < 0.05)[0]; w = 1 - np.abs(D[near, 1] - lev) / 0.05; w = w * w * (3 - 2 * w)
    for j, wj in zip(near, w):
        g = np.arctan2(D[j, 2] - c0[2], D[j, 0] - c0[0]); s = np.exp(-(np.arctan2(np.sin(ang - g), np.cos(ang - g)) / 0.2) ** 2) + 1e-9
        if j not in i: D[j, :3] += wj * (s[:, None] * mv).sum(0) / s.sum()
    D[i, :3] = M; print('edge at', lev, 'moved', np.linalg.norm(mv, axis=1).mean().round(4), 'most', np.linalg.norm(mv, axis=1).max().round(4), flush=True)
# --- the colours at the cuts: the difference round each, taken off the left leg's own texture beside it, less with distance
im = np.asarray(Image.open(png).convert('RGB')).astype(float); TH, TW = im.shape[:2]; paint = im.copy(); FADE = 0.07; own = np.zeros((TH, TW), bool)
def at(uv): return im[np.clip((uv[:, 1] * TH).astype(int), 0, TH - 1), np.clip((uv[:, 0] * TW).astype(int), 0, TW - 1)]
BINS = 48; angb = (np.arange(BINS) + 0.5) / BINS * 2 * np.pi - np.pi
def round_(A_, tt, lev, c):
    """The colour round a cut, by the angle: of the texels just inside each of its triangles."""
    X, C = [], []
    for t in tt:
        i = [k for k in t if abs(A_[k][1] - lev) < 1e-6]
        if len(i) == 2:
            m = A_[list(t)].mean(0)
            for u in np.linspace(0.05, 0.95, 7): q = A_[i[0]] * (1 - u) + A_[i[1]] * u; q = q + (m - q) * 0.12; X.append(np.arctan2(q[2] - c[2], q[0] - c[0])); C.append(q[3:5])
    X, C = np.array(X), at(np.array(C)); w = np.exp(-(np.arctan2(np.sin(X[None] - angb[:, None]), np.cos(X[None] - angb[:, None])) / 0.12) ** 2) + 1e-9; return (w[..., None] * C[None]).sum(1) / w.sum(1)[:, None]
for lev, tt in ((HI, up), (LO, down)):
    c = rim(A2, tt, lev).reshape(-1, 3).mean(0); diff = round_(D, new, lev, c) - round_(A2, tt, lev, c); print('colour step at', lev, np.abs(diff).mean().round(1), 'of 255', flush=True)
    for t in np.concatenate([tt, rest[(side[rest] == 1).any(1)]]):
        q = A2[t]; e = (q[:, 1] - lev) * (1 if lev == HI else -1)
        if e.min() > FADE or e.min() < -1e-6: continue
        u, v = q[:, 3] * TW, q[:, 4] * TH; x0, x1, y0, y1 = int(u.min()) - 2, int(u.max()) + 3, int(v.min()) - 2, int(v.max()) + 3; gx, gy = np.meshgrid(np.arange(max(0, x0), min(TW, x1)), np.arange(max(0, y0), min(TH, y1))); fx, fy = gx + 0.5, gy + 0.5
        den = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2])
        if abs(den) < 1e-9: continue
        a = ((v[1] - v[2]) * (fx - u[2]) + (u[2] - u[1]) * (fy - v[2])) / den; b_ = ((v[2] - v[0]) * (fx - u[2]) + (u[0] - u[2]) * (fy - v[2])) / den; g = 1 - a - b_
        lim = 2.0 * max(np.hypot(u[k] - u[k - 1], v[k] - v[k - 1]) for k in range(3)) / abs(den); inside = np.minimum(np.minimum(a, b_), g); m = (inside >= -lim) & ((inside >= 0) | ~own[gy, gx])   # (and 2 texels beyond its edges, for the filtering)
        if not m.any(): continue
        a, b_, g = np.clip(a[m], 0, 1), np.clip(b_[m], 0, 1), np.clip(g[m], 0, 1); X = (a[:, None] * q[0, :3] + b_[:, None] * q[1, :3] + g[:, None] * q[2, :3]) / (a + b_ + g)[:, None]
        w = np.clip(1 - np.abs(X[:, 1] - lev) / FADE, 0, 1); w = w * w * (3 - 2 * w); th = (np.arctan2(X[:, 2] - c[2], X[:, 0] - c[0]) + np.pi) / (2 * np.pi) * BINS - 0.5; k = np.floor(th).astype(int); f_ = (th - k)[:, None]; dd = diff[k % BINS] * (1 - f_) + diff[(k + 1) % BINS] * f_
        paint[gy[m], gx[m]] = im[gy[m], gx[m]] + w[:, None] * dd; own[gy[m & (inside >= 0)], gx[m & (inside >= 0)]] = True
src_im = Image.open(png); out_ = np.clip(np.round(paint), 0, 255).astype(np.uint8); out_ = np.dstack([out_, np.asarray(src_im)[..., 3]]) if src_im.mode == 'RGBA' else out_; Image.fromarray(out_).save(png2)
print('texels changed', int((np.abs(paint - im).max(2) > 0.5).sum()), flush=True)
# --- the left leg's bone weights at the same heights
for j in range(len(D)):
    d = np.linalg.norm((L[:, :3] - D[j, :3]) * (0.35, 1, 0.35), axis=1); k = np.argsort(d)[:24]; w = L[k, 8:]; w = np.where(np.isin(np.arange(B), LEFT), w, 0).sum(0); D[j, 8:] = w / w.sum()

# --- together, the rags left standing alone dropped
A3 = np.concatenate([A2, D]); T3 = np.concatenate([rest, up, down, new + len(A2)]); par = {}
def root(x):
    while par.setdefault(x, x) != x: par[x] = par[par[x]]; x = par[x]
    return x
K = [tuple(np.round(p, 5)) for p in A3[:, :3]]
for t in T3:
    for i in t[1:]: par[root(K[i])] = root(K[t[0]])
R_ = [root(K[t[0]]) for t in T3]; names, cnt = np.unique(np.array([hash(r) for r in R_]), return_counts=True); size = dict(zip(names, cnt)); dn = len(A2)
drop = np.array([size[hash(r)] < 60 and t[0] < dn and 0.2 < A3[t[0]][1] < 1.0 and A3[t[0]][2] < -0.6 for r, t in zip(R_, T3)]); T3 = T3[~drop]; print('pieces', sorted(cnt.tolist(), reverse=True)[:8], 'rags dropped', int(drop.sum()), flush=True)
# (the new piece's normals from its own shape, its edges' the old leg's)
fn = np.cross(D[new[:, 1], :3] - D[new[:, 0], :3], D[new[:, 2], :3] - D[new[:, 0], :3]); acc = {}
for t, n in zip(new, fn):
    for i in t: acc[K[dn + i]] = acc.get(K[dn + i], 0) + n
for i in range(len(D)):
    n = acc.get(K[dn + i], D[i, 5:8])
    if min(abs(D[i, 1] - HI), abs(D[i, 1] - LO)) < 1e-6: q = np.unique(np.concatenate([up.ravel(), down.ravel()])); q = q[np.abs(A2[q, 1] - D[i, 1]) < 1e-6]; n = A2[q[np.linalg.norm(A2[q, :3] - D[i, :3], axis=1).argmin()], 5:8]
    A3[dn + i, 5:8] = n
used = np.unique(T3); A3 = A3[used]; T3 = np.searchsorted(used, T3); n = A3[:, 5:8]; n = n / (np.abs(n).sum(1, keepdims=True) + 1e-12); f2 = (1 - np.abs(n[:, [1, 0]])) * np.where(n[:, :2] >= 0, 1, -1); xy = np.where(n[:, 2:] < 0, f2, n[:, :2])
q = np.clip(np.round(xy * 32767), -32767, 32767).astype(np.int64) & 0xffff; NO = (q[:, 0] | (q[:, 1] << 16)).astype('<u4')
w = A3[:, 8:]; k4 = np.argsort(-w, 1)[:, :4]; w4 = np.take_along_axis(w, k4, 1); w4 = w4 / w4.sum(1, keepdims=True); q = np.round(w4 * 255).astype(np.int64); q[:, 0] += 255 - q.sum(1)
bi = sum(k4[:, k].astype(np.int64) << (8 * k) for k in range(4)).astype('<u4'); bw = sum(q[:, k] << (8 * k) for k in range(4)).astype('<u4')
with open(dst, 'wb') as g:
    g.write(b'HRSE' + struct.pack('<4I', 1, len(A3), T3.size, B))
    for a, ty in ((A3[:, :3], '<f4'), (NO, '<u4'), (A3[:, 3:5], '<f4'), (bi, '<u4'), (bw, '<u4'), (T3, '<u4')): g.write(np.asarray(a).astype(ty).tobytes())
print('written', dst, len(A3), 'vertices', len(T3), 'triangles', flush=True)
