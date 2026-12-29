#!/usr/bin/env python3
"""The castle's rug as a cut-out (Dave, 9 Dec: "The rug image has loose tufts at either end, which is
typical for persian rugs"): its plain background made transparent and cropped, so the fringe of loose
tufts lies on the floor (the surface's "cutout": true; js/mesh-gpu.js discards where alpha < 0.5).

    python3 py/fit_surfaces.py scenes/castle
"""
import sys
import numpy as np
from PIL import Image, ImageFilter

ITEMS = {'rug.jpeg': ('rug.png', True)}   # source picture -> (output, cut the plain background out)

root = sys.argv[1]
for src, (dst, cut) in ITEMS.items():
    im = Image.open(f'{root}/source/{src}').convert('RGB')
    if cut:
        a = np.asarray(im).astype(np.float32)
        bg = np.median(np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3)]), axis=0)
        diff = np.abs(a - bg).sum(2)
        alpha = Image.fromarray((np.clip((diff - 25) / 30, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3))
        ys, xs = np.where(np.asarray(alpha) > 128)
        box = (max(0, xs.min() - 2), max(0, ys.min() - 2), min(im.width, xs.max() + 3), min(im.height, ys.max() + 3))
        rgba = im.copy(); rgba.putalpha(alpha)
        im = rgba.crop(box)
        print(src, 'cut out, cropped to', box)
    im.save(f'{root}/surfaces/{dst}')
    print(dst, im.size)
