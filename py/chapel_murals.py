"""Faded wall paintings for the castle chapel (Dave, 9 Dec: "Add faded wall paintings to the chapel
walls"), one per bay of each side wall, as decals (PNG, alpha: where the paint survives). In the manner
of English and French chapels of the 13th-14th c.: painted hangings along the dado, a frieze of lozenges,
red masonry pattern (false ashlar, double-lined, a rosette in each stone), a vine scroll under the
springing, and in some bays a consecration cross in a double ring. Then aged: colours faded toward the
limewash, the paint thin and patchy, flaked away in places and lost low down to damp, the panel's edges
feathered so no rectangle shows.
Run: python3 py/chapel_murals.py scenes/castle/surfaces   (writes mural-1.png .. mural-4.png)
Each is 3.1 m x 3.8 m (the wall between two shafts, 0.5 m to 4.3 m up) at 150 px/m."""
import math, os, sys, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

PM = 150; WM, HM = 3.1, 3.8; W, H = int(WM * PM), int(HM * PM)
RED, OCHRE, DARK, GREEN = (150, 52, 38), (184, 130, 58), (92, 48, 36), (92, 110, 72)
Y = lambda m: H - int(m * PM)          # metres up from the panel's foot (0.5 m above the floor) -> pixel row

def fbm(seed, scale, oct=5):
    rs = np.random.RandomState(seed); out = np.zeros((H, W)); amp = 1; tot = 0
    for o in range(oct):
        n = max(2, int(W / scale * 2 ** o)), max(2, int(H / scale * 2 ** o))
        a = Image.fromarray((rs.rand(n[1], n[0]) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
        out += amp * np.asarray(a, float) / 255; tot += amp; amp *= 0.5
    return out / tot

def paint(seed, cross):
    R = random.Random(seed)
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    # the dado: painted hangings, 0 to 1.15 m: folds in ochre and red, a scalloped top with a rod
    top = Y(1.15); fold = int(0.22 * PM)
    for x in range(-fold, W + fold, fold):
        col = RED if (x // fold) % 2 else OCHRE
        d.polygon([(x, top + 10), (x + fold, top + 10), (x + fold - 6, H), (x + 6, H)], fill=col + (255,))
        d.line([(x + fold // 2, top + 18), (x + fold // 2 + 4, H)], fill=DARK + (255,), width=3)
    for x in range(0, W, fold): d.chord([x, top - 8, x + fold, top + 26], 0, 180, fill=(236, 228, 210, 255))
    d.line([(0, top - 4), (W, top - 4)], fill=DARK + (255,), width=6)
    # the frieze, 1.15 to 1.4 m: lozenges between lines
    f0, f1 = Y(1.4), Y(1.15) - 10
    d.rectangle([0, f0, W, f1], fill=(226, 206, 168, 255))
    for yy in (f0, f1): d.line([(0, yy), (W, yy)], fill=RED + (255,), width=5)
    lw = int(0.25 * PM)
    for k, x in enumerate(range(0, W + lw, lw)):
        cy = (f0 + f1) / 2; hh = (f1 - f0) / 2 - 6
        d.polygon([(x, cy - hh), (x + lw / 2, cy), (x, cy + hh), (x - lw / 2, cy)], fill=(RED if k % 2 else GREEN) + (255,))
        d.ellipse([x - 5, cy - 5, x + 5, cy + 5], fill=(236, 228, 210, 255))
    # false ashlar, 1.4 to 3.45 m: double red lines, stones 0.6 x 0.3 m, staggered, a rosette in each
    a0, a1 = Y(3.45), Y(1.4) - 2; sw, sh = int(0.6 * PM), int(0.3 * PM)
    for r, yy in enumerate(range(a1, a0, -sh)):
        for yl in (yy, yy - 5): d.line([(0, yl), (W, yl)], fill=RED + (255,), width=2)
        off = (sw // 2) * (r % 2)
        for x in range(-off, W, sw):
            for xl in (x, x + 5): d.line([(xl, yy - sh), (xl, yy)], fill=RED + (255,), width=2)
            cx, cy = x + sw / 2 + 2, yy - sh / 2
            if cross and abs(cx - W / 2) < sw * 0.9 and abs(cy - Y(2.3)) < sh * 1.6: continue
            col = RED if (r + x // sw) % 2 else OCHRE
            for p in range(5):
                t = p * 2 * math.pi / 5 + R.random() * 0.2
                d.ellipse([cx + 7 * math.cos(t) - 4.5, cy + 7 * math.sin(t) - 4.5, cx + 7 * math.cos(t) + 4.5, cy + 7 * math.sin(t) + 4.5], fill=col + (255,))
            d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=OCHRE + (255,) if col == RED else RED + (255,))
    for yl in (a0, a0 + 5): d.line([(0, yl), (W, yl)], fill=RED + (255,), width=2)
    # the vine scroll, 3.45 to 3.8 m
    s0, s1 = Y(3.8), Y(3.45); cy = (s0 + s1) / 2; amp = (s1 - s0) / 2 - 10
    pts = [(x, cy + amp * math.sin(x / (0.4 * PM) * 2 * math.pi)) for x in range(0, W + 1, 3)]
    d.line(pts, fill=GREEN + (255,), width=5)
    for k, x in enumerate(range(int(0.1 * PM), W, int(0.2 * PM))):
        yv = cy + amp * math.sin(x / (0.4 * PM) * 2 * math.pi); s = -1 if k % 2 else 1
        d.ellipse([x - 9, yv + s * 14 - 6, x + 9, yv + s * 14 + 6], fill=GREEN + (255,))
        if k % 3 == 0: d.ellipse([x - 7, yv - s * 16 - 7, x + 7, yv - s * 16 + 7], fill=RED + (255,))
    for yl in (s0 + 2, s1 - 2): d.line([(0, yl), (W, yl)], fill=RED + (255,), width=4)
    # a consecration cross: a red cross pattee in a double ring, 0.45 m across, at 2.3 m
    if cross:
        cx, cy, rr = W / 2, Y(2.3), 0.24 * PM
        d.ellipse([cx - rr - 14, cy - rr - 14, cx + rr + 14, cy + rr + 14], fill=(236, 228, 210, 255), outline=RED + (255,), width=6)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=RED + (255,), width=4)
        for ang in range(4):
            t = ang * math.pi / 2; c, s = math.cos(t), math.sin(t)
            P = lambda u, v: (cx + c * u - s * v, cy + s * u + c * v)
            d.polygon([P(4, -5), P(rr - 6, -16), P(rr - 6, 16), P(4, 5)], fill=RED + (255,))
    # age it: the colours faded toward the limewash, the paint thin and patchy, flaked, lost low down
    a = np.asarray(img, float); rgb, al = a[..., :3], a[..., 3] / 255
    lime = np.array([228, 220, 204.0]); rgb = rgb * 0.62 + lime * 0.38
    grey = rgb.mean(-1, keepdims=True); rgb = rgb * 0.75 + grey * 0.25
    thin = 0.35 + 0.45 * fbm(seed, 60)
    flake = (fbm(seed + 11, 14, 4) > 0.62 - 0.06 * R.random())                  # flaked off
    patch = np.clip((fbm(seed + 23, 180, 3) - 0.28) * 3.0, 0, 1)                  # whole patches lost
    yy = np.arange(H)[:, None] / H; damp = np.clip((yy - 0.62) * 3.2, 0, 1) * (0.6 + 0.4 * fbm(seed + 5, 40))
    xx = np.arange(W)[None, :] / W; edge = np.clip(np.minimum(np.minimum(xx, 1 - xx) * W / 40, np.minimum(yy, 1 - yy) * H / 40), 0, 1)
    alpha = al * thin * (1 - flake * 0.9) * patch * (1 - damp) * edge
    out = np.dstack([np.clip(rgb, 0, 255), np.clip(alpha * 255 * 0.85, 0, 255)]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA').filter(ImageFilter.GaussianBlur(0.7))

dst = sys.argv[1]
for k, (seed, cross) in enumerate([(3, True), (8, False), (13, False), (21, True)], 1):
    paint(seed, cross).save(os.path.join(dst, f'mural-{k}.png')); print(f'mural-{k}.png', W, H)
