"""The arch between worlds from Dave's pictures (31 Dec), for js/portal-arch.js: data/portal/arch.bin (stone and ivy), stone.jpg, ivy.webp.
The shape: cut.py, then on the server TripoSG from the corner view, then fit.py there (arch.npz: 99.4% of the front picture's outline).
Its surface is the picture with the ivy, laid on from the front and (the back picture being the front mirrored) from the back; the broken ends and
tops have the side picture; the inside of the doorway a piece of the corner picture. Cards of ivy stand where that picture is green.
  python3 tools/arch/build.py PICTURES ARCH.npz"""
import sys, struct, numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree
PIC, NPZ = sys.argv[1:3]; OUT = 'data/portal/'; PX, X0, Y0, SINK = 0.00579, 512.0, 828.0, 0.03; rng = np.random.default_rng(5)
rd = lambda n: np.asarray(Image.open(f'{PIC}/{n}.jpeg').convert('RGB')).astype(float)
def bleed(a, m):                                          # the colours inside a mask spread past its edge, so that no white shows there
    i = ndimage.distance_transform_edt(~m, return_distances=False, return_indices=True); return a[i[0], i[1]]
front, ivy, side, corner = (rd(n) for n in ('arch-front', 'arch-ivy', 'archi-side', 'arch-corner'))
solid = lambda a: ndimage.binary_erosion(ndimage.binary_closing(255 - a.min(2) > 40, iterations=2), iterations=2)
F = bleed(ivy, solid(front))
# the picture: the front 1024 x 704, under it the side (its height along x), under that the doorway's inside, three pieces end to end
AW, AH = 1024, 1280; bx = (48, 192, 976, 830)
P = Image.new('RGB', (AW, AH)); P.paste(Image.fromarray(F.astype('uint8')).crop(bx).resize((1024, 704), Image.LANCZOS), (0, 0))
s = Image.fromarray(bleed(side, ndimage.binary_erosion(solid(side), iterations=4)).astype('uint8')).crop((386, 58, 638, 968)).transpose(Image.ROTATE_270).resize((1024, 292), Image.LANCZOS)   # (its foot at the left)
P.paste(s, (0, 708))
q = [(x / 2 + 380, y / 2 + 180) for x, y in ((462, 630), (462, 1080), (628, 1112), (628, 655))]
r = Image.open(f'{PIC}/arch-corner.jpeg').convert('RGB').transform((272, 342), Image.QUAD, [v for p in q for v in p], Image.BICUBIC); f = r.transpose(Image.FLIP_TOP_BOTTOM)
strip = Image.new('RGB', (272, 1026)); [strip.paste(k, (0, i * 342)) for i, k in enumerate((r, f, r))]; P.paste(strip.transpose(Image.ROTATE_90).resize((1024, 272), Image.LANCZOS), (0, 1004)); P.save(OUT + 'stone.jpg', quality=84, optimize=True)

# the ivy's sprays, each cut out into a quarter
S = rd('ivy-sprays'); m = ((S.max(2) - S.min(2) > 34) | (S.max(2) < 165)); m = ndimage.binary_opening(ndimage.binary_closing(m, iterations=2), iterations=1); C = bleed(S, ndimage.binary_erosion(m, iterations=2)); al = ndimage.gaussian_filter(m.astype(float), .8) * 255; Z = Image.new('RGBA', (512, 512)); shape = []
for k in range(4):
    a, b = (k % 2) * 512, (k // 2) * 512; ys, xs = np.where(m[b:b + 512, a:a + 512]); x0, x1, y0, y1 = xs.min() + a, xs.max() + a, ys.min() + b, ys.max() + b
    c = Image.fromarray(np.dstack([C, al]).astype('uint8')).crop((x0 - 4, y0 - 4, x1 + 5, y1 + 5)); shape.append((x1 - x0) / (y1 - y0)); Z.paste(c.resize((250, 250), Image.LANCZOS), ((k % 2) * 256 + 3, (k // 2) * 256 + 3))
a = np.asarray(Z).copy(); o = a[:, :, 3] > 100; a[:, :, :3] = bleed(a[:, :, :3], o); Image.fromarray(a).save(OUT + 'ivy.webp', quality=86, exact=True); print('sprays wide to high', np.round(shape, 2))

d = np.load(NPZ); V, T = d['v'].astype(float), d['f']
# a face the shape lacks (Dave, 1 Jan: "From the back at the left side, it seems to be unexpectedly hollowed out"): TripoSG had only the corner view, which
# doesn't show the back of the low wall, and left it open there. The other side's face is put in, mirrored, wherever one would look through to its inside.
def reach(V, T, s, n=3000000):                            # how far out the surface comes on side s (1 front, -1 back), in squares of 1 cm
    r = np.random.default_rng(1); t = V[T]; a = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1); k = r.choice(len(T), n, p=a / a.sum()); u = r.random((n, 2)); f = u.sum(1) > 1; u[f] = 1 - u[f]
    p = t[k, 0] + u[:, :1] * (t[k, 1] - t[k, 0]) + u[:, 1:] * (t[k, 2] - t[k, 0]); Z = np.full((400, 600), -9.); np.maximum.at(Z, ((p[:, 1] * 100 + 10).astype(int), (p[:, 0] * 100 + 300).astype(int)), p[:, 2] * s); return Z
def open_(V, T): return [(Z > -5) & (Z < 0.1) for Z in (reach(V, T, 1), reach(V, T, -1))]
was = open_(V, T); more = []; W0, T0 = V, T
for s_, gap in ((1, was[0]), (-1, was[1])):
    gap = ndimage.binary_dilation(ndimage.binary_opening(gap, iterations=1), iterations=2); t = W0[T0]; c = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); c /= np.linalg.norm(c, axis=1)[:, None] + 1e-12
    w = np.array([(i / 8, j / 8, 1 - (i + j) / 8) for i in range(9) for j in range(9 - i)]); q = np.einsum('wk,tkj->twj', w, t); hit = gap[(q[:, :, 1] * 100 + 10).astype(int), (q[:, :, 0] * 100 + 300).astype(int)].any(1)
    use = T0[hit & (-s_ * c[:, 2] > 0.3) & ((-s_ * t[:, :, 2]).min(1) > 0.1)]
    if not len(use): continue
    ids, k = np.unique(use, return_inverse=True); M = W0[ids].copy(); M[:, 2] = -M[:, 2]
    if s_ < 0: M[:, 2] -= np.interp(M[:, 0], [1.6, 2.5], [0.015, -0.005])           # (flush with the back beside it)
    T = np.vstack([T, k.reshape(-1, 3)[:, ::-1] + len(V)]); V = np.vstack([V, M])
print('open, square metres, front and back:', [g.sum() / 1e4 for g in was], 'now', [g.sum() / 1e4 for g in open_(V, T)])
tri = V[T]; N = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); area = np.linalg.norm(N, axis=1) / 2; ok = area > 1e-9; T, N, area, tri = T[ok], N[ok], area[ok], tri[ok]; n = N / (2 * area[:, None]); mid = tri.mean(1)
# the opening's line, and how far along it (from a foot, over the point is the other's) a point of the doorway's inside is
HALF, SPRING, TOP = 0.75, 1.775, 2.775
R = ((TOP - SPRING) ** 2 + HALF ** 2) / (2 * HALF); CX = HALF - R
def off(x, y): return np.where(y < SPRING, np.abs(x) - HALF, np.hypot(np.abs(x) - CX, y - SPRING) - R)
along = lambda x, y: np.where(y < SPRING, y, SPRING + R * np.arctan2(np.maximum(y - SPRING, 0), np.abs(x) - CX))
toward = np.where(mid[:, 1] < SPRING, -np.sign(mid[:, 0]) * n[:, 0], -((np.abs(mid[:, 0]) - CX) * np.sign(mid[:, 0]) * n[:, 0] + (mid[:, 1] - SPRING) * n[:, 1]) / np.hypot(np.abs(mid[:, 0]) - CX, mid[:, 1] - SPRING))
inside = (off(mid[:, 0], mid[:, 1]) < 0.42) & (toward > 0.62)
kind = np.where(inside, 2, np.where(np.abs(n[:, 2]) > 0.45, 0, np.where(n[:, 1] > 0.6, 3, 1))); H = 3.65; DZ = V[:, 2].max()
def uv(k, p):
    x, y, z = p.T; zz = np.clip((z / DZ + 1) / 2, 0.07, 0.93)
    if k == 0: return np.stack([(x / PX + X0 - bx[0]) / (bx[2] - bx[0]), (Y0 - np.maximum(y, 0.004) / PX - bx[1]) / (bx[3] - bx[1]) * 704 / AH], 1)
    if k == 2: return np.stack([np.clip(along(x, y) / 3.4, 0.002, 0.998), (1006 + 268 * zz) / AH], 1)
    return np.stack([np.clip((y if k == 1 else (x + 2.7) * 0.66) / H, 0.004, 0.996), (711 + 286 * zz) / AH], 1)
# corners: one for each vertex, kind and smooth group (faces round it within 40 degrees)
round_ = [[] for _ in V]; [round_[v].append(i) for i, t in enumerate(T) for v in t]; key, pos, nor, tex, idx = {}, [], [], [], []
for i, t in enumerate(T):
    for v in t:
        g = [j for j in round_[v] if n[j] @ n[i] > 0.77]; w = (N[g]).sum(0); w /= np.linalg.norm(w); q = (v, kind[i], *np.round(w * 6).astype(int))
        # (its foot, uneven below, is drawn down into the ground)
        if q not in key: key[q] = len(pos); pos.append([V[v][0], V[v][1] - 0.16 * max(0, 1 - V[v][1] / 0.16), V[v][2]]); nor.append(w); tex.append(uv(kind[i], V[v][None])[0])
        idx.append(key[q])
# stone inside each side: the shape has a small hole right through one foot, and its back stops short of the ground; and just under its skin along the bottom
def slab(x0, x1, y1, z):
    o = len(pos); q = np.array([[x0, -.12, z], [x1, -.12, z], [x1, y1, z], [x0, y1, z]]); pos.extend(q); nor.extend([[0, 0, np.sign(z)]] * 4); tex.extend(uv(0, q)); idx.extend([o, o + 1, o + 2, o, o + 2, o + 3] if z > 0 else [o, o + 2, o + 1, o, o + 3, o + 2])
for x0, x1 in ((-1.4, -0.95), (0.95, 1.4)):
    for z in (-0.22, 0.22): slab(x0, x1, 2, z)
low = (mid[:, 1] > .32) & (mid[:, 1] < .7) & (np.abs(n[:, 2]) > .8)
for x0 in np.arange(-2.6, 2.59, 0.2):
    if -0.99 < x0 + .1 < 0.99: continue
    for s_ in (-1, 1):
        z = mid[low & (np.abs(mid[:, 0] - x0 - .1) < .25) & (mid[:, 2] * s_ > 0.1), 2]
        if len(z): slab(x0, x0 + .2, .34, s_ * (np.median(np.abs(z)) - 0.012))
# where the picture is green, over the bare stone
green = (ivy[:, :, 1] - np.maximum(ivy[:, :, 0], ivy[:, :, 2]) > 7); green = ndimage.gaussian_filter(green.astype(float), 3); at = lambda x, y: green[int(np.clip(Y0 - y / PX, 0, 1023)), int(np.clip(x / PX + X0, 0, 1023))]
print('green', (green > .4).sum() * PX * PX, 'square metres;', 'faces by kind', np.bincount(kind))
cards = []; W = area * np.where(kind == 2, 0, 1); pick = rng.choice(len(T), 60000, p=W / W.sum()); u = rng.random((60000, 2)); u[u.sum(1) > 1] = 1 - u[u.sum(1) > 1]; pts = tri[pick, 0] + u[:, :1] * (tri[pick, 1] - tri[pick, 0]) + u[:, 1:] * (tri[pick, 2] - tri[pick, 0])
have = np.zeros((0, 3))
for p, i in zip(pts, pick):
    g = at(p[0], p[1])
    if g < 0.33 + 0.3 * rng.random() or (len(have) and np.min(((have - p) ** 2).sum(1)) < 0.062 ** 2): continue
    have = np.vstack([have, p]); size = 0.2 + 0.09 * rng.random(); k = 2 if p[0] > 0.3 and rng.random() < .5 else rng.choice([0, 1, 3], p=[.6, .34, .06]); cards.append((p + n[i] * (0.03 + 0.05 * rng.random()), n[i], size, k))
stone = ndimage.binary_dilation(solid(front), iterations=5); ys, xs = np.where((green > .35) & ~stone); depth = len(cards)
for j in rng.permutation(len(xs))[:3000]:                 # the sprigs that stand out past the stone
    p = np.array([(xs[j] - X0) * PX, (Y0 - ys[j]) * PX, (rng.random() - .5) * 0.6])
    if off(p[0], p[1]) < 0.04: continue
    if np.min(((have - p) ** 2).sum(1)) < 0.09 ** 2: continue
    have = np.vstack([have, p]); cards.append((p, np.array([rng.normal() * .5, .25, rng.choice([-1, 1])]), 0.16 + 0.06 * rng.random(), rng.choice([1, 3], p=[.8, .2])))
print(len(cards), 'cards,', len(cards) - depth, 'past the stone')
cp, cn, ct, cc, ci = [], [], [], [], []
for p, d_, size, k in cards:
    d_ = d_ + rng.normal(size=3) * .22; d_ /= np.linalg.norm(d_); up = np.array([1., 0, 0]) if abs(d_[1]) > .8 else np.array([0, 1., 0]); a = np.cross(up, d_); a /= np.linalg.norm(a); b = np.cross(d_, a); t = rng.normal() * (.3 if k == 2 else 1.1); a, b = a * np.cos(t) + b * np.sin(t), b * np.cos(t) - a * np.sin(t)
    w, h = size / 2 * min(1, shape[k]) * (1 if k != 2 else 1.5), size / 2 * min(1, 1 / shape[k]) * (1 if k != 2 else 1.5); u0, v0 = (k % 2) / 2, (k // 2) / 2; o = len(cp); shade = .62 + .38 * rng.random()
    for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)): cp.append(p + a * w * x + b * h * y + d_ * .35 * h * (y < 0) * .6); cn.append(d_); ct.append((u0 + (x + 1) / 4, v0 + (1 - y) / 4)); cc.append(shade)
    ci += [o, o + 1, o + 2, o, o + 2, o + 3]
def pack(p, n_, t, c, i):
    p, n_, t = (np.array(k, float) for k in (p, n_, t)); return struct.pack('<II', len(p), len(i)) + np.round(p / 4 * 32767).astype('<i2').tobytes() + np.round(np.clip(t, 0, 1) * 65535).astype('<u2').tobytes() + np.round(n_ * 127).astype('i1').tobytes() + np.round(np.array(c) * 255).astype('u1').tobytes() + b'\0' * (-(len(p) * 14) % 4) + np.array(i, '<u4' if len(p) > 65535 else '<u2').tobytes() + b'\0' * (2 * (len(i) % 2))
open(OUT + 'arch.bin', 'wb').write(pack(pos, nor, tex, np.ones(len(pos)), idx) + pack(cp, cn, ct, cc, ci)); print(len(pos), 'corners', len(idx) // 3, 'faces')
# how near the opening's line is to the shape's own
M = np.zeros((700, 800), bool); q = np.round(np.concatenate([V, mid, (tri[:, 0] + tri[:, 1]) / 2, (tri[:, 1] + tri[:, 2]) / 2, pts])[:, :2] * 200).astype(int) + [400, 20]; g = (q[:, 0] >= 0) & (q[:, 0] < 800) & (q[:, 1] < 700) & (q[:, 1] >= 0); M[q[g][:, 1], q[g][:, 0]] = 1
for y in (.1, .3, .6, 1, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.7):
    row = M[int(y * 200) + 18:int(y * 200) + 23].any(0); L = np.where(row[:400])[0].max(); Rr = np.where(row[400:])[0].min(); w = HALF if y < SPRING else CX + np.sqrt(max(R * R - (y - SPRING) ** 2, 0)); print(y, 'left', (400 - L) / 200, 'right', Rr / 200, 'line', round(float(w), 3))
col = np.where(M[20:, 398:403].any(1))[0].min() / 200; print('top', col)
