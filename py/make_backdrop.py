#!/usr/bin/env python3
"""A city backdrop from a 360-degree panorama (Dave, 1 Dec): the sky is cut out (made transparent) so
the scene's own procedural sky and clouds show behind the buildings.

    python3 py/make_backdrop.py scenes/park/source/city-panorama.jpg scenes/park/backdrop.png

Per column, from the top down: the sky is a smooth gradient, so each pixel is compared with the sky
colour extrapolated from the rows above it; the first run of pixels that departs from it is where
the buildings start. Alpha ramps over the boundary pixel (anti-aliased edge); sky pixels take the
colour of the building just below, so bilinear filtering at the edge brings no blue fringe. Prints
the sky's colour just above the skyline (the photo's haze colour) and the lowest sky row (to place
the horizon).
"""
import json, sys
import numpy as np
from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
a = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
H, W, _ = a.shape
T0, T1 = 10.0, 22.0          # colour distance: sky below T0, building above T1, ramp between
stop = np.zeros(W, int); alpha = np.zeros((H, W), np.float32)
haze = []
for x in range(W):
    col = a[:, x]
    est = col[0].copy(); slope = np.zeros(3, np.float32)
    y = 1
    while y < H - 1:
        pred = est + slope
        d = np.abs(col[y] - pred).max()
        d2 = np.abs(col[y + 1] - (pred + slope)).max()
        if d > T0 and d2 > T0:             # two in a row: not sky
            break
        # follow the gradient (slow update, so a building's first pixels cannot drag it along)
        new = est * 0.0 + col[y]
        slope = slope * 0.9 + (new - est) * 0.1
        est = est * 0.5 + pred * 0.5 if d > 4 else new
        y += 1
    stop[x] = y
    d = np.abs(col[y] - (est + slope)).max()
    alpha[y:, x] = 1.0
    alpha[y, x] = float(np.clip((d - T0) / (T1 - T0), 0.25, 1.0))
    haze.append(col[max(0, y - 3)])

# a spire or a gap one pixel wide is fine; a lone column stopping far from both neighbours is noise
for x in range(1, W - 1):
    l, r = stop[x - 1], stop[x + 1]
    if abs(stop[x] - l) > 25 and abs(stop[x] - r) > 25 and abs(l - r) < 6:
        y = (l + r) // 2
        alpha[:, x] = 0.0; alpha[y:, x] = 1.0; stop[x] = y

rgb = a.copy()
for x in range(W):
    rgb[:stop[x], x] = a[min(H - 1, stop[x] + 1), x]
out = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
Image.fromarray(out, 'RGBA').save(dst, optimize=True)
low = np.argsort(stop)[-20:]
info = {
    'size': [W, H], 'lowestSkyRow': int(np.median(stop[low])),
    'hazeColour': [round(float(c), 1) for c in np.median(np.array(haze)[np.argsort(stop)[-200:]], axis=0)],
    'skyColumnsMedianStop': int(np.median(stop))
}
print(json.dumps(info))
