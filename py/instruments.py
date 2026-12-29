"""
The minstrels' instruments' pictures (Dave, 26 Dec: lute, fiddle, bow and harp, each a sheet of three views in scenes/castle/source/instruments):
the front and back views cut out of the sheet, set side by side at one scale, the white round them filled with the colour at their edge, as
data/instruments/NAME.jpg; and the front view's outline (scenes/castle/parts/instruments.js builds the shapes on it).

  python3 py/instruments.py [lute fiddle]        (prints each outline: height up the instrument and its left and right edge, in its own length)
"""
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as nd

def harp():
    """The harp's sheet (Dave, 27 Dec): its side view and its back view, the white and the strings' gaps filled from the wood beside them; scenes/castle/parts/instruments.js reads places on it."""
    im = np.array(Image.open('scenes/castle/source/instruments/harp.jpeg').convert('RGB')); out = []
    for x0, y0, x1, y1 in ((500, 50, 860, 710), (1030, 60, 1190, 700)):
        a = im[y0:y1, x0:x1]; core = nd.binary_erosion(nd.binary_opening(a.astype(int).sum(2) < 470, iterations=2), iterations=3); iy, ix = nd.distance_transform_edt(~core, return_distances=False, return_indices=True)
        out.append(np.array(Image.fromarray(a[iy, ix]).resize((512, 1024), Image.LANCZOS)))
    out[1][-32:, -32:] = 255                                     # (a white corner, for the parts with a colour of their own)
    Image.fromarray(np.concatenate(out, 1)).save('data/instruments/harp.jpg', quality=88); print('harp')
if 'harp' in sys.argv: harp(); sys.argv.remove('harp'); (len(sys.argv) > 1) or sys.exit()
W, H = 512, 1024                                                 # (each view's half of the picture)
for name in sys.argv[1:] or ['lute', 'fiddle']:
    im = np.array(Image.open(f'scenes/castle/source/instruments/{name}.jpeg').convert('RGB')); on = nd.binary_fill_holes(nd.binary_opening(im.min(2) < 236, iterations=1))
    l, n = nd.label(nd.binary_dilation(on, iterations=6)); sizes = nd.sum(on, l, range(1, n + 1)); keep = sorted(np.argsort(sizes)[::-1][:3] + 1, key=lambda k: np.nonzero(l == k)[1].mean())
    out = np.zeros((H, W * 2, 3), np.uint8); shape = None
    for v, k in enumerate(keep[1:]):                              # (the corner view first: not used)
        m = on & (l == k); r, c = np.nonzero(m); r0, r1 = r.min(), r.max() + 1; low = m[r1 - (r1 - r0) // 3:r1]; mid = np.median([(np.nonzero(q)[0].min() + np.nonzero(q)[0].max()) / 2 for q in low if q.any()]); L = r1 - r0
        # (filled outward from 3 px within the edge)
        core = nd.binary_erosion(m & (im.min(2) < 222), iterations=2) | (nd.binary_erosion(m, iterations=3) & (im.min(2) < 222)); iy, ix = nd.distance_transform_edt(~core, return_distances=False, return_indices=True); full = im[iy, ix]
        y = r0 + (np.arange(H) + .5) / H * L; x = mid + ((np.arange(W) + .5) / W - .5) * L / 2
        for ch in range(3): out[:, v * W:(v + 1) * W, ch] = nd.map_coordinates(full[..., ch].astype(float), np.meshgrid(y, x, indexing='ij'), order=1, mode='nearest')
        if v == 0: shape = [(round((r1 - q - .5) / L, 4), round((np.nonzero(m[q])[0].min() - mid) / L, 4), round((np.nonzero(m[q])[0].max() + 1 - mid) / L, 4)) for q in range(r0, r1, max(1, L // 48))]
    Image.fromarray(out).save(f'data/instruments/{name}.jpg', quality=88); print(name, 'length px', L); print(' '.join(f'{a}:{b},{c}' for a, b, c in shape))
