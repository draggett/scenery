"""Hats as pieces of their own that any figure can wear (Dave, 23 and 24 Dec: "at the very least a representative variety of hats,
both modern and medieval"): the shape is TripoSG's, made on the server from the picture taken from the corner and reduced there to 5000
faces (scenes/castle/source/hats/NAME.obj; thin shells, hollow as a hat is), laid flat by py/blender/hat_unwrap.py; here it is painted
from its four pictures and turned to the frame js/hats.js fits to a head: the middle of the opening at 0, x to the wearer's left, y up
out of the opening, z forward. tools/build_hats.sh does it all.

  python3 -B py/hats.py NAME FLAT.npz OUT_DIR

Each view's camera (turn, height, size, place, perspective) was fitted to the picture's outline (94 to 98% of it shared). A place on
the hat takes the colour of the views that look at it squarely and unhidden; one no picture sees (the lining, under the brim) that of
the nearest place seen, which on a thin shell is its other side. Writes OUT_DIR/NAME.json and NAME.jpg."""
import json, os, sys
os.environ.setdefault('VECLIB_MAXIMUM_THREADS', '1'); os.environ.setdefault('MKL_NUM_THREADS', '1')   # (thousands of small sums: threads only wait on one another)
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

# views: picture, camera, mirrored (the hat's other side, for one alike on both: 1, its shape faces along x; 2, along z); front, back: the opening's ends in the shape's own
# frame, seen from the wearer's right side: (forward, up); strings: what hangs this far under the brim is taken off; soft: plain cloth,
# the places not seen coloured by all those seen this near; fw: the shape's direction forward; white: where the
# picture's background begins; open: a gap in the crown (the baseball cap's, over its strap), its inside taken to go on across it
HATS = {
    'straw-hat': dict(label='straw hat', strings=0.03, fw=(0, 0, 1), front=(0.45, -0.045), back=(-0.45, -0.045), views=[
        ('front', (0.0, 0.1565, 0.4473, 0.4995, 0.5259, 0.1399), 0), ('back', (np.pi, 0.1538, 0.4463, 0.4984, 0.5255, 0.1582), 0),
        ('side', (np.pi / 2, 0.155, 0.4481, 0.4989, 0.5267, 0.1425), 0), ('side', (-np.pi / 2, 0.155, 0.4481, 0.4989, 0.5267, 0.1425), 0)]),
    'felt-hat': dict(label='felt hat, turned-up brim', soft=0.05, fw=(-1, 0, 0), front=(0.5, -0.24), back=(-0.88, -0.38), views=[
        ('front', (4.6891, 0.1601, 0.4898, 0.5019, 0.4602, 0.0131), 0), ('back', (1.7042, 0.3688, 0.4972, 0.5084, 0.467, 0.1227), 0),
        ('side', (6.1087, 0.2934, 0.4394, 0.4917, 0.497, -0.0051), 0), ('side', (6.1087, 0.2934, 0.4394, 0.4917, 0.497, -0.0051), 1),
        ('corner', (5.6992, 0.2194, 0.4686, 0.4962, 0.4778, 0.0819), 0), ('corner', (5.6992, 0.2194, 0.4686, 0.4962, 0.4778, 0.0819), 1)]),
    'kettle-hat': dict(label='kettle hat', fw=(0, 0, 1), front=(0.66, -0.19), back=(-0.66, -0.19), views=[
        ('front', (0.0, 0.0453, 0.4244, 0.502, 0.494, 0.1373), 0), ('back', (np.pi, 0.0692, 0.4228, 0.4991, 0.492, 0.1122), 0),
        ('side', (np.pi / 2, 0.0196, 0.4087, 0.5009, 0.488, 0.2214), 0), ('side', (-np.pi / 2, 0.0196, 0.4087, 0.5009, 0.488, 0.2214), 0)]),
    'flat-cap': dict(label='flat cap', soft=0.05, fw=(0, 0, 1), front=(0.72, -0.12), back=(-0.9, -0.46), views=[
        ('front', (-0.0117, 0.108, 0.5054, 0.5012, 0.5254, 0.2397), 0), ('back', (3.1004, -0.1089, 0.4809, 0.4946, 0.5349, 0.0205), 0),
        ('side', (np.pi / 2, 0.2708, 0.4016, 0.5126, 0.4966, 0.1021), 0), ('side', (np.pi / 2, 0.2708, 0.4016, 0.5126, 0.4966, 0.1021), 2),
        ('corner', (0.6383, 0.2379, 0.4673, 0.5039, 0.5042, 0.1893), 0), ('corner', (0.6383, 0.2379, 0.4673, 0.5039, 0.5042, 0.1893), 2)]),
    'baseball-cap': dict(label='baseball cap', soft=0.05, open=1, fw=(0, 0, 1), front=(0.44, -0.08), back=(-0.93, -0.43), views=[
        ('front', (-0.0026, 0.2672, 0.5296, 0.4996, 0.503, 0.1622), 0), ('back', (3.1689, 0.046, 0.4789, 0.5075, 0.4507, 0.1276), 0),
        ('side', (np.pi / 2, 0.2691, 0.4443, 0.4957, 0.4937, 0.077), 0), ('side', (np.pi / 2, 0.2691, 0.4443, 0.4957, 0.4937, 0.077), 2),
        ('corner', (0.6445, 0.3422, 0.5017, 0.4989, 0.5025, 0.043), 0), ('corner', (0.6445, 0.3422, 0.5017, 0.4989, 0.5025, 0.043), 2)]),
    'beanie': dict(label='beanie', fw=(0, 0, 1), front=(0.86, -0.73), back=(-0.86, -0.73), views=[
        ('front', (0.0, 0.1255, 0.3247, 0.5023, 0.5095, 0.115), 0), ('back', (np.pi, 0.1076, 0.3268, 0.5026, 0.5124, 0.1442), 0),
        ('side', (np.pi / 2, 0.0364, 0.3281, 0.5015, 0.5147, 0.1273), 0), ('side', (-np.pi / 2, 0.0364, 0.3281, 0.5015, 0.5147, 0.1273), 0)]),
    'bobble-hat': dict(label='bobble hat', white=232, fw=(0, 0, 1), front=(0.66, -0.79), back=(-0.66, -0.79), views=[
        ('front', (0.0, 0.0606, 0.4104, 0.5018, 0.5138, 0.1313), 0), ('back', (np.pi, 0.0837, 0.4114, 0.4985, 0.5128, 0.1157), 0),
        ('side', (np.pi / 2, -0.0351, 0.4232, 0.5008, 0.5156, 0.1373), 0), ('side', (-np.pi / 2, -0.0351, 0.4232, 0.5008, 0.5156, 0.1373), 0)]),
}
SRC, W = 'scenes/castle/source/hats/', 1024
TH, EL = 48, 14                   # (the room inside: directions round, and up from the opening to the top)


def cut_out(name, view):
    """The picture without its white background, its edge colours carried outwards. -> (RGB, inside)."""
    a = np.asarray(Image.open(f'{SRC}{name}-{view}.jpeg').convert('RGB')).astype(float)
    l, _ = ndimage.label(a.min(2) < HATS[name].get('white', 236 if name == 'straw-hat' else 215)); m = ndimage.binary_fill_holes(l == np.bincount(l.ravel())[1:].argmax() + 1)
    inner = ndimage.binary_erosion(m, iterations=5); i = ndimage.distance_transform_edt(~inner, return_distances=False, return_indices=True)
    return a[i[0], i[1]], m


def turned(X, cam):
    c, s = np.cos(cam[0]), np.sin(cam[0]); X = X @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    c, s = np.cos(cam[1]), np.sin(cam[1]); return X @ np.array([[1, 0, 0], [0, c, s], [0, -s, c]])


def texels(P, F, U, N):
    """Every texel the triangles cover (and a little round them): its place and normal on the hat. -> (index, place, normal)."""
    own = -np.ones(W * W, int); at = np.zeros((W * W, 3)); nrm = np.zeros((W * W, 3)); far = np.full(W * W, 9.0)
    for t in range(len(F)):
        q = U[t] * [W, -W] + [-0.5, W - 0.5]; x0, y0 = np.floor(q.min(0) - 1.5).astype(int); x1, y1 = np.ceil(q.max(0) + 1.5).astype(int)
        gx, gy = np.meshgrid(np.arange(max(0, x0), min(W, x1 + 1)), np.arange(max(0, y0), min(W, y1 + 1)))
        M = np.array([[q[0, 0] - q[2, 0], q[1, 0] - q[2, 0]], [q[0, 1] - q[2, 1], q[1, 1] - q[2, 1]]])
        if abs(np.linalg.det(M)) < 1e-9: continue
        dx, dy, det = gx.ravel() - q[2, 0], gy.ravel() - q[2, 1], M[0, 0] * M[1, 1] - M[0, 1] * M[1, 0]
        b = ((M[1, 1] * dx - M[0, 1] * dy) / det, (M[0, 0] * dy - M[1, 0] * dx) / det); b = np.stack([b[0], b[1], 1 - b[0] - b[1]], 1)
        c = np.clip(b, 0, None); c /= c.sum(1, keepdims=True); d = np.linalg.norm(c @ q - np.stack([gx.ravel(), gy.ravel()], 1), axis=1)
        k = gy.ravel() * W + gx.ravel(); o = (d < 1.6) & (d < far[k]); k = k[o]
        own[k] = t; far[k] = d[o]; at[k] = c[o] @ P[F[t]]; nrm[k] = c[o] @ N[F[t]]
    k = np.nonzero(own >= 0)[0]; return k, at[k], nrm[k] / (np.linalg.norm(nrm[k], axis=1, keepdims=True) + 1e-12)


def paint(name, P, F, U, N):
    k, X, Nx = texels(P, F, U, N); col = np.zeros((len(k), 3)); sum_ = np.zeros(len(k)); G = 420
    for view, cam, mirror in HATS[name]['views']:
        flip = np.array([-1 if mirror == 2 else 1, 1, -1 if mirror == 1 else 1]); rgb, inside = cut_out(name, view); Y = turned(X * flip, cam); n = turned(Nx * flip, cam)
        w = 1 / (1 - cam[5] * Y[:, 2]); x, y = cam[3] + cam[2] * Y[:, 0] * w, cam[4] - cam[2] * Y[:, 1] * w
        eye = np.stack([-Y[:, 0] * cam[5], -Y[:, 1] * cam[5], np.ones(len(Y))], 1); eye /= np.linalg.norm(eye, axis=1, keepdims=True); face = (n * eye).sum(1)
        gi = np.clip((y * G).astype(int), 0, G - 1) * G + np.clip((x * G).astype(int), 0, G - 1); near = np.full(G * G, -9.0); np.maximum.at(near, gi, Y[:, 2])
        near = ndimage.grey_closing(near.reshape(G, G), 3).ravel(); seen = Y[:, 2] > near[gi] - 0.03
        h, v = inside.shape[1] * x - 0.5, inside.shape[0] * y - 0.5
        ok = ndimage.map_coordinates(inside.astype(float), [v, h], order=1) > 0.5
        c = np.stack([ndimage.map_coordinates(rgb[..., i], [v, h], order=1, mode='nearest') for i in range(3)], 1)
        q = np.where(seen & ok & (face > 0.12), np.clip(face, 0, 1) ** 4, 0); col += q[:, None] * c; sum_ += q
    good = sum_ > 2e-3; col[good] /= sum_[good, None]; print(name, 'seen', round(good.mean(), 3), 'of', len(k))
    soft = HATS[name].get('soft', 0); src = np.nonzero(sum_ > 0.05)[0] if soft else np.nonzero(good)[0]
    if soft: src = src[::7]
    r, i = cKDTree(X[src]).query(X[~good], k=60 if soft else 6); near = np.exp(-(r / (soft or 1)) ** 2); col[~good] = (col[src][i] * near[..., None]).sum(1) / near.sum(1)[:, None]
    im = np.zeros((W * W, 3)); im[k] = col; have = np.zeros(W * W, bool); have[k] = 1
    j = ndimage.distance_transform_edt(~have.reshape(W, W), return_distances=False, return_indices=True); return im.reshape(W, W, 3)[j[0], j[1]]


def room(P, F, up=EL, gap=0):
    """How far the hat's inside is from the middle of the opening, by direction: rows up from the opening, columns round from the left (x) by the front (z)."""
    t = P[F]; e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]; R = np.zeros((up, TH)); n = np.cross(e1, e2); top = (t[:, 0] * n).sum(1)
    for i in range(up):
        for j in range(TH):
            el, th = np.radians(3 + 87 * i / (EL - 1)), 2 * np.pi * j / TH; d = np.array([np.cos(el) * np.cos(th), np.sin(el), np.cos(el) * np.sin(th)])
            a = n[:, 0] * d[0] + n[:, 1] * d[1] + n[:, 2] * d[2]; a[abs(a) < 1e-12] = 1e-12; r = top / a; o = np.nonzero(r > 0.05)[0]; r, N = r[o], n[o]
            w = r[:, None] * d - t[o, 0]; nn = (N * N).sum(1); u = (np.cross(w, e2[o]) * N).sum(1) / nn; v = (np.cross(e1[o], w) * N).sum(1) / nn
            hit = r[(u >= 0) & (v >= 0) & (u + v <= 1)]; R[i, j] = hit.min() if len(hit) else np.nan
    if gap:                                              # (each row across the gap from the wall on either side)
        for q in R:
            o = np.isfinite(q); a = np.arange(TH); q[~o] = np.interp(a[~o], np.concatenate([a[o] - TH, a[o], a[o] + TH]), np.tile(q[o], 3))
    assert np.isfinite(R).all(), 'a way out of the crown'
    return R


def main():
    name, flat, out = sys.argv[1:4]; H = HATS[name]; d = np.load(flat); P, F, U = d['P'], d['F'], d['U']
    if 'strings' in H:                                   # (strings under the chin, which TripoSG thinks a straw hat has)
        rad = np.hypot(P[:, 0], P[:, 2]); brim = np.array([np.median(P[abs(rad - x) < 0.04, 1]) for x in rad]); hang = P[:, 1] < brim - H['strings']
        keep = ~hang[F].any(1) | (rad[F].min(1) < 0.6); F, U = F[keep], U[keep]
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); N = np.zeros_like(P)
    for k in range(3): np.add.at(N, F[:, k], fn)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    Image.fromarray(np.clip(paint(name, P, F, U, N), 0, 255).astype('uint8')).save(f'{out}/{name}.jpg', quality=88)
    # the wearer's frame
    fw = np.array(H['fw'], float); a, b = [fw * p[0] + np.array([0, p[1], 0]) for p in (H['front'], H['back'])]; z = (a - b) / np.linalg.norm(a - b)
    x = np.cross([0, 1, 0], z); x /= np.linalg.norm(x); R = np.stack([x, np.cross(z, x), z]); Q, M = (P - (a + b) / 2) @ R.T, N @ R.T
    for _ in range(3):                                   # (its middle: half way between the walls, just above the opening)
        r = room(Q, F, 1, H.get('open'))[0]; Q -= [(r[0] - r[TH // 2]) / 2, 0, (r[TH // 4] - r[3 * TH // 4]) / 2]
    r = room(Q, F, EL, H.get('open'))
    key, first, inv = np.unique(np.concatenate([F.reshape(-1, 1), np.round(U.reshape(-1, 2) * 8192).astype(int)], 1), axis=0, return_index=True, return_inverse=True)
    v = F.ravel()[first]; uv = U.reshape(-1, 2)[first]; iv = inv.ravel()
    ints = lambda q, s: np.round(q * s).astype(int).ravel().tolist()
    json.dump(dict(label=H['label'], scale=1e-4, position=ints(Q[v], 1e4), normal=ints(M[v], 1e3), uv=ints(np.stack([uv[:, 0], 1 - uv[:, 1]], 1), 1e4), index=iv.tolist(),
                   room=dict(round=TH, up=EL, from_=3, r=ints(r, 1e4))), open(f'{out}/{name}.json', 'w'), separators=(',', ':'))
    print(name, len(v), 'vertices', len(F), 'faces; opening', r[0][[0, TH // 4, TH // 2, 3 * TH // 4]].round(3), 'top', r[-1, 0].round(3))


if __name__ == '__main__': main()
