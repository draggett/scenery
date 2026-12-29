"""A painting made into a faded wall painting (a decal: PNG whose alpha is where the paint survives), aged
as py/chapel_murals.py ages its patterns: colours faded toward the limewash, the paint thin and patchy,
flaked, lost low down to damp, the edges feathered. For the castle chapel's St Christopher (Dave, 9 Dec:
"Add a St Christopher painting opposite the door").
Run: python3 py/fade_painting.py SRC DST [--crop x0 y0 x1 y1] [--size W_m H_m] [--seed n] [--strength s]
  (crop in pixels of SRC; size in metres, at 150 px/m; the picture is fitted to it, cut to fill)"""
import argparse
import numpy as np
from PIL import Image, ImageFilter, ImageOps

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('dst')
ap.add_argument('--crop', type=int, nargs=4); ap.add_argument('--size', type=float, nargs=2, default=[3.1, 3.8])
ap.add_argument('--seed', type=int, default=5); ap.add_argument('--strength', type=float, default=0.85)
ap.add_argument('--wash', type=float, default=0.32, help='how far the colours fade toward the limewash')
ap.add_argument('--flake', type=float, default=0.64, help='higher: fewer flakes lost')
ap.add_argument('--loss', type=float, default=0.22, help='higher: more patches lost')
A = ap.parse_args()
PM = 150; W, H = int(A.size[0] * PM), int(A.size[1] * PM)
im = Image.open(A.src).convert('RGB')
if A.crop: im = im.crop(A.crop)
im = ImageOps.fit(im, (W, H), Image.LANCZOS)

def fbm(seed, scale, oct=5):
    rs = np.random.RandomState(seed); out = np.zeros((H, W)); amp = 1; tot = 0
    for o in range(oct):
        n = max(2, int(W / scale * 2 ** o)), max(2, int(H / scale * 2 ** o))
        a = Image.fromarray((rs.rand(n[1], n[0]) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
        out += amp * np.asarray(a, float) / 255; tot += amp; amp *= 0.5
    return out / tot

rgb = np.asarray(im, float)
lime = np.array([228, 220, 204.0])
# paint is darker than the wall where it is: its strength where it differs from the limewash (a pale
# background in the picture then reads as bare wall)
diff = np.clip(np.abs(rgb - lime).mean(-1) / 70, 0, 1) ** 0.7
rgb = rgb * (1 - A.wash) + lime * A.wash; grey = rgb.mean(-1, keepdims=True); rgb = rgb * 0.78 + grey * 0.22
thin = 0.55 + 0.45 * fbm(A.seed, 60)
flake = fbm(A.seed + 11, 14, 4) > A.flake
patch = np.clip((fbm(A.seed + 23, 220, 3) - A.loss) * 3.0, 0, 1)
yy = np.arange(H)[:, None] / H; damp = np.clip((yy - 0.8) * 4.0, 0, 1) * (0.6 + 0.4 * fbm(A.seed + 5, 40))
xx = np.arange(W)[None, :] / W; edge = np.clip(np.minimum(np.minimum(xx, 1 - xx) * W / 50, np.minimum(yy, 1 - yy) * H / 50), 0, 1)
alpha = (0.35 + 0.65 * diff) * thin * (1 - flake * 0.85) * patch * (1 - damp) * edge * A.strength
out = np.dstack([np.clip(rgb, 0, 255), np.clip(alpha * 255, 0, 255)]).astype(np.uint8)
Image.fromarray(out, 'RGBA').filter(ImageFilter.GaussianBlur(0.6)).save(A.dst); print(A.dst, W, H)
