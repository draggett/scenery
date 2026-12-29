"""
An outfit's pictures again in other colours, for a figure of the same shape (Dave, 27 Dec: "Then add her "sister" playing the harp"): the cloth by the
wardrobe's template of it (py/cloth_template.py: which texels are the main cloth, and their light and shade), the hair by its own picture.

  python3 py/recolour_outfit.py FROM TO CLOTH(#rrggbb) HAIR_FROM(r,g,b 0-1) HAIR_TO(r,g,b)
"""
import sys
import numpy as np
from PIL import Image
a, b, cloth, h0, h1 = sys.argv[1:6]; O = 'data/outfits/'; C = np.array([int(cloth[i:i + 2], 16) for i in (1, 3, 5)], float); H0, H1 = (np.array([float(q) for q in h.split(',')]) for h in (h0, h1))
load = lambda f: np.asarray(Image.open(f).convert('RGBA')).astype(np.float32)
def save(A, f): Image.fromarray(np.clip(A + .5, 0, 255).astype(np.uint8)).save(f, compress_level=6); print('wrote', f)
def dye(P, m, mid):
    """Texels m of a picture to the cloth's colour, each as light or dark as it was beside the middle one."""
    L = P[..., :3] @ np.array([.3, .59, .11], np.float32); P[..., :3] = np.where(m[..., None], C * (np.clip(L / mid, .25, 1.9) ** .8)[..., None], P[..., :3]); return P
red = lambda P: (P[..., 0] > 1.75 * P[..., 1]) & (P[..., 0] > 1.6 * P[..., 2]) & (P[..., 3] > 0)
def mids(P, m): return float(np.median((P[..., :3] @ np.array([.3, .59, .11]))[m]))
for k in ('body', 'skirt'):
    P = load(f'{O}{a}-{k}.png'); T = np.asarray(Image.open(f'data/templates/{a}-{k}.png').convert('RGB')); m = (np.abs(T[..., 1].astype(int) - 20) < 5) & (P[..., 3] > 0); m |= red(P) & (T[..., 1] < 50); mid = mids(P, m); MID = mid if k == 'body' else MID; save(dye(P, m, mid), f'{O}{b}-{k}.png')
def strands(P, m): P[..., :3] = np.where(m[..., None], P[..., :3] * (H1 / H0), P[..., :3]); return P
G = load(f'{O}{a}-garments.png'); x = np.arange(G.shape[1])[None] * 2048 / G.shape[1]; y = np.arange(G.shape[0])[:, None] * 2048 / G.shape[0]
G = strands(G, (x < 693) & (y > 1470)); m = red(G) & ((y < 200) | (x > 1176)); G = dye(G, m, MID); save(G, f'{O}{b}-garments.png')
Image.open(f'{O}{a}-skin.png').save(f'{O}{b}-skin.png', optimize=True)
