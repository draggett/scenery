#!/usr/bin/env python3
"""A whole-sky backdrop from a 360-degree equirectangular panorama (the castle, Dave 8 Dec).

    python3 py/make_panorama_backdrop.py scenes/castle/source/panorama.jpeg scenes/castle/backdrop.jpg

Unlike py/make_backdrop.py (which cuts the sky out of a city skyline), the panorama's own sky and
clouds are kept: Gemini's mountains have clouds resting on snowy peaks, and no colour test separates
them reliably. Two fixes:
  - the seam: the two edges are cross-faded over 32 columns (they differed about twice as much as two
    neighbouring columns do);
  - handedness: the image is mirrored left to right. The renderer (backdropUV in js/mesh-gpu.js) has
    u growing toward +x from +z, which is the mirror of a panorama seen from inside; mirroring here
    keeps the shader as the park uses it.
Prints the size and the horizon row (the middle row of an equirectangular image).
"""
import json, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
a = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
H, W, _ = a.shape
B = 32
for i in range(B):
    w = 0.5 * (1 - (i + 0.5) / B)          # 0.5 at the seam, 0 at B columns in
    l, r = a[:, i].copy(), a[:, W - 1 - i].copy()
    a[:, i] = l * (1 - w) + r * w
    a[:, W - 1 - i] = r * (1 - w) + l * w
a = a[:, ::-1]
Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(dst, quality=92)
print(json.dumps({'size': [W, H], 'horizonRow': H // 2, 'seamDiff': round(float(np.abs(a[:, 0] - a[:, -1]).mean()), 2)}))
