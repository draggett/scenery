"""
Her hair's colour, on a dressed head texture (12 Dec: the diff sheet showed the base body's blonde hair against the
pictures' brown in every view). The base head texture's hair texels (the scalp's, found by colour above the face and
round to the nape, and the bun's two patches) are taken to the pictures' brown, keeping their strands' light and
dark, and written into the head texture as dressed texels, under what is there already.

  python3 py/blender/paint_hair.py BASE_HEAD.jpg HEAD.png R G B      (R G B: the hair's middle colour, 0..255)
"""
import sys
import numpy as np
from PIL import Image, ImageFilter
base_p, out_p = sys.argv[1:3]; COL = np.array([float(x) for x in sys.argv[3:6]]) / 255
o = np.asarray(Image.open(out_p).convert('RGBA')).astype(np.float32) / 255; H, W = o.shape[:2]
b = np.asarray(Image.open(base_p).convert('RGB').resize((W, H), Image.LANCZOS)).astype(np.float32) / 255
v, u = np.mgrid[0:H, 0:W].astype(np.float32); u = (u + 0.5) / W; v = (v + 0.5) / H
# (the hairline in the texture, mirrored about the middle: how far down the hair comes at each place across; soft
# over 2.5%, and within that only where the texel is darker or yellower than the skin by the brow)
a = np.abs(u - 0.5)
line = np.interp(a, [0, .04, .10, .15, .18, .205, .24, .285, .31, .35, .40, .5], [.118, .125, .148, .185, .24, .30, .31, .30, .38, .40, .38, .36])
line = line + 0.015; soft = np.clip((line - v) / 0.03 + 0.5, 0, 1)
skin = np.median(b[int(.18 * H):int(.22 * H), int(.45 * W):int(.55 * W)].reshape(-1, 3), 0)
lum = b @ np.array([.3, .59, .11], np.float32); L0 = float(skin @ np.array([.3, .59, .11]))
hairy = np.clip(((L0 - lum) / 0.12) + ((b[..., 0] - b[..., 2]) - (skin[0] - skin[2])) / 0.08, 0, 1)
m = np.where(soft > 0.95, np.where(v < line - 0.04, 1.0, np.sqrt(hairy)), np.sqrt(soft * hairy))
# (the bun's patches: below and right of the neck's own edge in the texture; a plain box had painted her neck too)
bun = (u > .50) & (v > np.interp(u, [.50, .52, .60, .67, .72, .74, .78, .86, 1], [.87, .865, .79, .768, .757, .745, .695, .662, .645]))
m = np.maximum(m, bun); m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(np.float32) / 255
mean = float(np.average(lum, weights=m + 1e-6)); k = (np.maximum(lum, .03) / mean) ** 0.85; k = np.minimum(k, 1.12 + 0.3 * np.clip(k - 1.12, 0, 1))   # (the blonde's lights held down)
c = np.clip(COL[None, None] * k[..., None], 0, 1)
mix = b * (1 - m[..., None]) + c * m[..., None]                      # (the hairline's soft edge over the base skin)
put = ((m > 0.02) & (o[..., 3] < 0.5)) | (m > 0.95)                     # (the scalp whole: the picture's veil had left white streaks in it)
o[put, :3] = mix[put]; o[put, 3] = 1
Image.fromarray((o * 255 + 0.5).astype(np.uint8)).save(out_p); print('hair texels', int(put.sum()))
