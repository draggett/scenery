#!/usr/bin/env python3
"""The nun's shoulders under her veil painted black (Dave, 21 Dec: "Please fix the white patches on the nun's veil").

Her front picture paints the wimple's white on the body as well, out over the shoulders; there the wimple is a garment of
its own and the veil lies over it, but as her arms come down from the rest pose the shoulders rise up to 2 cm through the
veil, in white. So the body's light texels between 1.3 and 1.5 m that lie further round than FRONT degrees from straight
ahead (the veil's front edge is at 84 there) take the veil's black.

    python3 -B py/nun_shoulders.py BODY.mesh.bin NUN-BODY.png [FRONT]

Run by tools/build_nun.sh after project_outfit.py.
"""
import struct, sys
import numpy as np
from PIL import Image

mesh_p, png = sys.argv[1:3]
FRONT = float(sys.argv[3]) if len(sys.argv) > 3 else 60.0
b = open(mesh_p, 'rb').read(); assert b[:4] == b'MESH'
o = 4
def u32():
    global o; v = struct.unpack_from('<I', b, o)[0]; o += 4; return v
assert u32() == 1
V, I, B, M = u32(), u32(), u32(), u32()
o += 64 + B * (4 + 12 + 16 + 12 + 64 + 64)
def names(n):
    global o; out = []
    for _ in range(n): l = struct.unpack_from('<H', b, o)[0]; out.append(b[o + 2:o + 2 + l].decode()); o += 2 + l
    o = (o + 3) & ~3; return out
names(B); mats = [(u32(), u32(), u32()) for _ in range(M)]; mn = names(M); names(M)
def take(t, n):
    global o; a = np.frombuffer(b, t, n, o); o += a.nbytes; return a
P = take('<f4', 3 * V).reshape(-1, 3); take('<u4', V); UV = take('<f4', 2 * V).reshape(-1, 2); take('<u4', 2 * V); IX = take('<u4', I)
first, count, _ = next(m for m, n in zip(mats, mn) if 'body' in n.lower())
im = Image.open(png); A = np.array(im); H, W = A.shape[:2]
neck = P[(P[:, 2] > 1.44) & (P[:, 2] < 1.5) & (abs(P[:, 0]) < 0.08)]; cy = (neck[:, 1].min() + neck[:, 1].max()) / 2
hide = np.zeros((H, W), bool)
for t in IX[first:first + count].reshape(-1, 3):
    p = P[t]
    if p[:, 2].max() < 1.3 or p[:, 2].min() > 1.5: continue
    uv = UV[t] * [W, H]; (x0, y0), (x1, y1) = np.floor(uv.min(0)).astype(int) - 2, np.ceil(uv.max(0)).astype(int) + 2
    X, Y = np.meshgrid(np.arange(max(0, x0), min(W, x1 + 1)), np.arange(max(0, y0), min(H, y1 + 1)))
    (ax, ay), (bx, by), (qx, qy) = uv; den = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
    if abs(den) < 1e-9: continue
    l1 = ((by - qy) * (X + .5 - qx) + (qx - bx) * (Y + .5 - qy)) / den; l2 = ((qy - ay) * (X + .5 - qx) + (ax - qx) * (Y + .5 - qy)) / den
    e = 2.0 * max(abs(by - qy) + abs(qx - bx), abs(qy - ay) + abs(ax - qx)) / abs(den)       # (2 texels over the edge)
    m = (l1 > -e) & (l2 > -e) & (1 - l1 - l2 > -e); q = l1[..., None] * p[0] + l2[..., None] * p[1] + (1 - l1 - l2)[..., None] * p[2]
    a = np.degrees(np.arctan2(abs(q[..., 0]), -(q[..., 1] - cy)))
    hide[Y, X] |= m & (a > FRONT) & (q[..., 2] > 1.3)
light = A[..., :3].max(-1) > 48
black = np.median(A[hide & ~light][:, :3], 0)
k = hide & light
A[k, :3] = np.clip(black + np.random.default_rng(1).normal(0, 1.2, (k.sum(), 1)), 0, 255).round()
Image.fromarray(A).save(png)
print('shoulders under the veil:', int(k.sum()), 'light texels painted', black.astype(int).tolist(), 'neck y', round(float(cy), 3))
