"""
The drummer's joined and loose pieces (Dave, 26 Dec; his pictures in scenes/castle/source/avatars/drummer-*.jpeg): the top of his tunic, half mustard and half
dark blue, cut and joined to Rocketbox's Sports_Male_01 at the round neckline found in the pictures, its cuffs, and ankle boots as the guard's. The rest of the
tunic, his belt and hose are painted on the body (project_outfit.py --parti); the tunic below the belt is js/skirt.js's.

  Blender -b -P py/blender/drummer_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import parti
from garment_kit import Kit
from ankle_boots import ankle_boots

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Male_01', front, guides, (600, 36, 1450, 220), parti=parti); GAIN = 0.88
K.slot('boot', 160); K.slot('shoe', 130)
def eroded(test, n=3):
    def keep(pic, v):
        m0 = test(pic); m = m0.copy()
        for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
        return m
    return keep
wool = eroded(lambda q: (q[..., 2] > q[..., 0] * 1.6) & (q[..., 0] < .6))
leather = eroded(lambda q: (q[..., 0] - q[..., 2] > .12) & (q[..., 0] - q[..., 1] > .06) & (q[..., 0] < .75) & (q[..., 1] < .5), 2)
line = K.neckline()
K.slots['tunic'] = (617, 1600, 1431, 1756)
K.sheet('tunic', (0, -.03, 1.427), ([0, 30, 45, 60, 75, 90, 105, 120, 150, 180], [-42, -39, -30, 0, 15, 25, 29, 31, 32, 32]), line, 'tunic', wool, near=lambda p: (p[:, 2] > 1.2) & (p[:, 2] < 1.56) & (np.abs(p[:, 0]) < .25), gain=GAIN, rows=15, weave=('front', (330, 290, 415, 350)))
ankle_boots(K, leather, GAIN, top=1050)
K.cuffs()
K.write(out, 'drummer')
