"""
The lute player's loose pieces (Dave, 26 Dec; his pictures in scenes/castle/source/avatars/lutenist-*.jpeg): his green hood worn down with its cape, as
the rider's, and ankle boots, as the guard's, round Rocketbox's Sports_Male_01. His tunic, belt and hose are painted on the body and his beard on the head
(project_outfit.py); the tunic below the belt is js/skirt.js's.

  Blender -b -P py/blender/lutenist_garments.py -- FRONT.jpeg GUIDE_DIR OUT_DIR
"""
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from garment_kit import Kit
from hood_cape import hood_cape
from ankle_boots import ankle_boots

front, guides, out = sys.argv[sys.argv.index('--') + 1:][:3]
K = Kit('Sports_Male_01', front, guides, (600, 36, 1450, 220)); GAIN = 0.88
K.slot('cape', 250); K.slot('hood', 200); K.slot('dark', 40); K.slot('boot', 160); K.slot('shoe', 130)
def eroded(test, n=3):
    def keep(pic, v):
        m0 = test(pic); m = m0.copy()
        for a, d in ((a, d) for a in (0, 1) for d in (-n, n)): m &= np.roll(m0, d, a)
        return m
    return keep
green = eroded(lambda q: (q[..., 1] > q[..., 0] * 1.12) & (q[..., 1] > q[..., 2] * 1.05) & (q[..., 1] < 0.45))
leather = eroded(lambda q: (q[..., 0] - q[..., 2] > .12) & (q[..., 0] - q[..., 1] > .06) & (q[..., 0] < .75) & (q[..., 1] < .5), 2)
# (the cape's edge read off his pictures: half a centimetre below the rider's in front, a little more behind)
hood_cape(K, green, GAIN, EDGE=(1.339, 1.346, 1.361, 1.402, 1.440), BACK=(1.332, 1.338, 1.362, 1.401, 1.440), lift=-0.003)
ankle_boots(K, leather, GAIN, top=1043)
K.cuffs()
K.write(out, 'lutenist')
