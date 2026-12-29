"""
Clothes of two colours, divided down the middle (the drummer's, Dave, 26 Dec: his left half mustard and right half dark blue, his hose the other way round).

The pictures are first made of one plain colour, a mid blue nothing like skin or leather, so that everything which tells cloth from skin by its colour, and the
side picture serving for both his sides, work as for any other clothes; the two colours are then put back by place, a seam as sharp as the texture allows.
Colours sRGB, 0-1; numpy only.
"""
import numpy as np

YELLOW, NAVY, PLAIN = np.array([191, 135, 49]) / 255, np.array([28, 35, 54]) / 255, np.array([0.30, 0.42, 0.72])
HIP = 0.80                                                         # (above it the tunic, below it the hose, out of sight under the skirt)
LUM = np.array([.3, .59, .11]); step = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1)

# the drummer's pictures (864 x 1178): x0, y0, x1, y1 of all that is not cloth between his head and his shoes: neck, hands, belt and its hanging end. There cloth is told
# by its colour alone; elsewhere all that is not the white behind him is cloth (its lit folds are as pale as skin)
OTHER = {'front': [(330, 0, 530, 255), (0, 480, 96, 640), (768, 480, 864, 640), (320, 484, 545, 536), (428, 520, 462, 640)],
         'back': [(330, 0, 530, 232), (0, 480, 96, 640), (768, 480, 864, 640), (320, 480, 545, 512)], 'side': [(330, 0, 520, 246), (335, 480, 545, 520), (335, 490, 432, 625)]}

def plain(pic, view, top=190, foot=1052):
    """A picture (rows top first) with both cloths made PLAIN, light and dark kept; between those rows, clear of the head and the shoes."""
    H = pic.shape[0]; r, g, b = pic[..., 0], pic[..., 1], pic[..., 2]; L = pic @ LUM; rows = np.zeros(H, bool); rows[int(top * H / 1178):int(foot * H / 1178)] = True
    y = step(b / np.maximum(r, .02), .47, .38) * step(r, .16, .24) * step(g / np.maximum(r, .02), .56, .62); n = step(b / np.maximum(r, .02), 1.12, 1.3) * step(L, .42, .32)
    cloth = rows[:, None] & (pic.min(-1) < .93)
    for x0, y0, x1, y1 in OTHER[view]: k = H / 1178; cloth[int(y0 * k):int(y1 * k), int(x0 * k):int(x1 * k)] = False
    y, n = np.where(cloth, np.maximum(step(L, .26, .3), step(r - b, .02, .06)), y), np.where(cloth, 1, n); y, n = y * rows[:, None], n * rows[:, None] * (1 - y); t = np.where(y > n, L / (YELLOW @ LUM), np.clip(L / (NAVY @ LUM), .3, 1.8)); q = pic * (1 - y - n)[..., None] + PLAIN * ((y + n) * t)[..., None]
    # (where the two meet, and at the outline against the white, a pixel is neither: plain too, as light as the cloth next to it)
    def near(m, k):
        for ax in (0, 1):
            m = np.logical_or.reduce([np.roll(m, d, ax) for d in range(-k, k + 1)])
        return m
    sure = y + n > .97; white = pic.min(-1) > .93; mixed = near((y > .97) & (L > .4), 3) & near((n > .97) & (L < .2), 3); sure &= ~mixed; todo = ~sure & rows[:, None] & (mixed | (near(y > .97, 4) & near(n > .97, 4)) | (near(white, 5) & near(sure, 5))) & ~white; have = sure & ~near(white, 3)
    for _ in range(8):
        num, cnt = np.zeros_like(t), np.zeros_like(t)
        for d, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)): h = np.roll(have, d, ax); num += np.roll(t, d, ax) * h; cnt += h
        new = ~have & (cnt > 0) & (todo | (sure & near(white, 3))); t = np.where(new, num / np.maximum(cnt, 1), t); have |= new
    q = np.where((todo & have)[..., None], PLAIN * t[..., None], q); return q.astype(np.float32)

def halves(col, x, z, skirt=False):
    """Colours (…, 3) at places x (+ his left) and heights z: the plain cloth in its own colour there, all else as it was. skirt: the tunic's, however low."""
    w = step(col[..., 2] / np.maximum(col[..., 0], .02), 1.1, 1.7); t = np.clip(col @ LUM / (PLAIN @ LUM), .3, 1.6)
    left = (x > 0) if skirt else (x > 0) == ((z > HIP) | (np.abs(x) > .3)); c = np.where(left[..., None], YELLOW, NAVY)
    return col * (1 - w)[..., None] + c * (w * t)[..., None]
