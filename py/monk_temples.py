#!/usr/bin/env python3
"""The monk's temples cleared of the base figure's own hair (Dave, 21 Dec: "Fix the brown mark at the monk's temple").

project_outfit.py --tonsure shaves the head round the ring of hair but takes the front of the face as it is, and the base
figure's hairline reaches it at the temples and just above the ears. Texels in those places darker than the skin round
them become that skin (its broad colour, with a fine grain), and the edge between the shaved skin and the face is eased.

    python3 -B py/monk_temples.py MONK-HEAD.png        (run by tools/build_monk.sh after project_outfit.py)
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter as blur, label

p = sys.argv[1]; im = np.array(Image.open(p)); C = im[..., :3].astype(np.float32); H, W = C.shape[:2]; yy, xx = np.mgrid[0:H, 0:W]
# centre, half sizes (texels of 2048): the temples' wedges, and the points above the ears
PLACES = [(722, 497, 62, 58), (1325, 482, 62, 78), (538, 638, 20, 26), (1508, 638, 20, 26)]
lum = C @ [0.2126, 0.7152, 0.0722]
for cx, cy, rx, ry in PLACES:
    m = 90; s = np.s_[max(0, cy - ry - m):cy + ry + m, max(0, cx - rx - m):cx + rx + m]
    c, l, x, y = C[s], lum[s], xx[s], yy[s]
    skin = l > 150                                             # (the shaved skin is 163 to 180; the ring and the hair are under 140)
    r = np.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2)
    num = np.stack([blur(np.where(skin, c[..., k], 0), 14) for k in range(3)], -1); den = blur(skin.astype(np.float32), 14)[..., None]
    fill = num / np.maximum(den, 1e-3) * (1 + 0.01 * np.random.default_rng(5).normal(size=l.shape))[..., None]
    lb, _ = label(l < 140); ring = binary_dilation(np.isin(lb, np.setdiff1d(np.unique(lb[0]), [0])), iterations=1)   # (the ring of hair itself, dark from the top of the patch, left as it is)
    w = np.clip((1.15 - r) / 0.3, 0, 1) * (den[..., 0] > 0.05) * ~ring
    C[s] = c * (1 - w[..., None]) + fill * w[..., None]
    print('temple or ear at', (cx, cy), 'dark texels before', int(((l < 150) & (w > 0.5)).sum()), 'after', int(((C[s] @ [0.2126, 0.7152, 0.0722] < 150) & (w > 0.5)).sum()))
# the inside of his mouth and his eyes, islands of their own low on the left, had been shaved with the rest: the body's own again (Dave's voice opens his mouth, 31 Dec)
own = np.array(Image.open('data/bodies/sports_male_01_0.jpg').convert('RGB').resize((W, H))); inside = ((xx < 0.11 * W) & (yy > 0.617 * H)) | ((xx < 0.203 * W) & (yy > 0.7 * H)) | ((xx < 0.36 * W) & (yy > 0.83 * H)); C[inside] = own[inside]
im[..., :3] = np.clip(C, 0, 255).round(); Image.fromarray(im).save(p)
