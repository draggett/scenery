"""
The monk's loose garments (Dave, 13 Dec: "Yes, build him"; notes/gemini-prompts.md): his hood lying on his back,
the habit's wide sleeves and his brown leather shoes, built round Rocketbox's Sports_Male_01 in its rest pose as
py/blender/lord_garments.py builds the lord's (whose sleeve and shoe code this follows), and textured from
swatches of Dave's Gemini pictures.

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/monk_garments.py -- FRONT.jpeg OUT_DIR

Writes OUT_DIR/monk-garments.json and monk-garments.png, as lord_garments.py writes the lord's. The hood: its
size and how far it stands off the back measured in the side and back pictures (13 Dec): from just above the
shoulders (1.60 m) to a point at 1.31 m, 24 cm across at its widest, standing 10 cm behind the neck at its top
and 4 cm off the back lower down.
"""
import bpy, sys, os, json, math, glob
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
front_p, out_dir = argv[:2]
NAME = 'Sports_Male_01'
fbx = glob.glob(f'../head/data/avatars/rocketbox/Assets/Avatars/*/{NAME}/Export/{NAME}.fbx')[0]
TEX = 2048
# the free corner of the body texture (texels, rows top first; found by rasterising the body's UV islands)
FREE = (600, 36, 1450, 220)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, use_anim=False, automatic_bone_orientation=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
me = ob.data
M = np.array(ob.matrix_world)
CO = np.array([v.co for v in me.vertices]) @ M[:3, :3].T + M[:3, 3]
gname = {g.index: g.name for g in ob.vertex_groups}
WTS = []
for v in me.vertices:
    gs = sorted(((g.weight, gname[g.group]) for g in v.groups if g.weight > 0), reverse=True)[:4]
    s = sum(w for w, _ in gs) or 1
    WTS.append([(n, w / s) for w, n in gs])
dom = [w[0][0] if w else '' for w in WTS]
def bone(n):
    b = arm.data.bones[n]; return np.array(arm.matrix_world @ b.head_local)
HEAD, NECK = bone('Bip01 Head'), bone('Bip01 Neck')
print('head', HEAD.round(3), 'neck', NECK.round(3), flush=True)

# --- the swatches: the habit's black wool (the front picture, inside the scapular on the chest), the same darker
# for the hood's inside, and the shoes' brown leather (made: the picture's shoes are small)
im = bpy.data.images.load(front_p); PW, PH = im.size
pic = np.array(im.pixels[:], np.float32).reshape(PH, PW, 4)[::-1]          # rows top first
rng = np.random.default_rng(7)
cloth = pic[340:460, 395:470].copy(); cloth[..., 3] = 1
lining = cloth.copy(); lining[..., :3] *= 0.6
shoe_px = pic[1080:1130, 300:400, :3].reshape(-1, 3)
shoe_px = shoe_px[(shoe_px[:, 0] > shoe_px[:, 2] + 0.05) & (shoe_px.max(1) < 0.7)]
SHOE = np.median(shoe_px, 0) if len(shoe_px) > 50 else np.array([0.24, 0.16, 0.12])
print('shoe brown', SHOE.round(3), flush=True)
LH, LW = 64, 128
uu = (np.arange(LW) + 0.5) / LW; g2 = rng.normal(size=(LH, LW)); g2 = 0.6 * g2 + 0.1 * (np.roll(g2, 1, 0) + np.roll(g2, -1, 0) + np.roll(g2, 1, 1) + np.roll(g2, -1, 1))
dist = lambda a, b: np.minimum(np.abs(a - b), 1 - np.abs(a - b))
sheen = 0.08 * np.exp(-(dist(uu, 0.25) / 0.08) ** 2)
sole = np.exp(-(dist(uu, 0.75) / 0.07) ** 2)
lc = SHOE[None, None] * (1 + 0.1 * g2[..., None]) + sheen[None, :, None]
lc = lc * (1 - sole[None, :, None]) + (SHOE * 0.55)[None, None] * sole[None, :, None]
SW = {'cloth': cloth, 'lining': lining, 'leather': np.concatenate([np.clip(lc, 0, 1), np.ones((LH, LW, 1))], -1)}
# (his ring of hair, soft mid brown in fine strands as project_outfit.py --tonsure paints it, the strands running down
# the band: s round his head, t from the crown's edge down to the fringe)
HH, HWd = 96, 512
hs = (np.arange(HWd) + 0.5) / HWd; ht = (np.arange(HH) + 0.5) / HH
S_, T_ = np.meshgrid(hs, ht)
wav = 0.004 * np.sin(T_ * 9 + 40 * S_)
strands = 0.5 + 0.5 * np.sin((S_ + wav) * 2 * np.pi * 180 + 3 * np.sin(S_ * 2 * np.pi * 23))
clump = 0.5 + 0.5 * np.sin(S_ * 2 * np.pi * 31 + 2 * np.sin(S_ * 2 * np.pi * 7))
grain = rng.normal(size=(HH, HWd)); grain = 0.5 * grain + 0.125 * (np.roll(grain, 1, 1) + np.roll(grain, -1, 1) + np.roll(grain, 1, 0) + np.roll(grain, -1, 0))
base_h, light_h, dark_h = np.array([0.36, 0.27, 0.185]), np.array([0.5, 0.39, 0.28]), np.array([0.18, 0.13, 0.09])
k_ = np.clip(0.35 * strands + 0.25 * clump + 0.08 * grain + 0.25 * np.exp(-((T_ - 0.35) / 0.15) ** 2) - 0.3 * T_ ** 3, 0, 1)
hair = base_h * (1 - k_[..., None]) + light_h * k_[..., None]
hair = hair * (1 - 0.5 * (T_ ** 4)[..., None]) + dark_h * 0.5 * (T_ ** 4)[..., None]
SW['hair'] = np.concatenate([np.clip(hair, 0, 1), np.ones((HH, HWd, 1))], -1)
atlas = np.zeros((TEX, TEX, 4), np.float32)
slots, x = {}, FREE[0]
# (the hair's band painted from the pictures round his head: given 340 texels round, as the pictures' own resolution)
widths = {'cloth': 200, 'lining': 120, 'leather': 150, 'hair': FREE[2] - FREE[0] - 30 - 470}
for k in ('cloth', 'lining', 'leather', 'hair'):
    w = widths[k]
    s = SW[k]; ys = (np.arange(FREE[3] - FREE[1]) * s.shape[0] / (FREE[3] - FREE[1])).astype(int); xs = (np.arange(w) * s.shape[1] / w).astype(int)
    atlas[FREE[1]:FREE[3], x:x + w] = s[ys][:, xs]; atlas[FREE[1]:FREE[3], x:x + w, 3] = 1
    slots[k] = (x + 4, FREE[1] + 4, x + w - 4, FREE[3] - 4)                 # (a margin: filtering stays inside)
    x += w + 10
def uv_in(k, s, t):
    """A swatch's texel share at s, t in 0..1 (s across, t down), rows top first."""
    x0, y0, x1, y1 = slots[k]
    return [(x0 + (s % 1.0) * (x1 - x0)) / TEX, (y0 + t * (y1 - y0)) / TEX]

parts, P, UV, BW, TRI = {}, [], [], [], []
def add_grid(name, pts, uvs, wts, centre_of, closed=True):
    """pts: rows × columns of points (a ring per row); triangles between; normals outward from centre_of(row)."""
    R, C = len(pts), len(pts[0]); base = len(P); first = len(TRI)
    for r in range(R):
        for c in range(C):
            P.append(pts[r][c]); UV.append(uvs[r][c]); BW.append(wts[r][c])
    cols = C if closed else C - 1
    for r in range(R - 1):
        for c in range(cols):
            a, b = base + r * C + c, base + r * C + (c + 1) % C
            d, e = a + C, b + C
            for t in ((a, b, d), (b, e, d)):
                p = np.array([P[i] for i in t]); n = np.cross(p[1] - p[0], p[2] - p[0])
                if np.dot(n, p.mean(0) - centre_of(r)) < 0: t = (t[0], t[2], t[1])
                TRI.append(t)
    parts.setdefault(name, []).append((first, len(TRI) - first))

def nearest_weights(p, pool):
    i = pool[np.argmin(np.linalg.norm(CO[pool] - p, axis=1))]
    return WTS[i]

# lying flat on the chest in front and standing up behind
NRM = np.array([v.normal for v in me.vertices]) @ M[:3, :3].T; NRM /= np.linalg.norm(NRM, axis=1, keepdims=True) + 1e-9
trunk = np.array([i for i, n in enumerate(dom) if not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Twist'))])
neckpool = np.array([i for i in trunk if abs(CO[i, 2] - (NECK[2] + 0.02)) < 0.07 and abs(CO[i, 0] - NECK[0]) < 0.1])
def radius_at(z, t):
    """The neck's surface's distance from its axis at height z, round angle t (0: the front)."""
    d = np.array([math.sin(t), -math.cos(t)])
    q = CO[neckpool]; q = q[np.abs(q[:, 2] - z) < 0.012]
    rel = q[:, :2] - NECK[:2]; along = rel @ d; perp = np.abs(rel @ np.array([-d[1], d[0]]))
    m = (along > 0) & (perp < 0.02)
    return along[m].max() if m.any() else 0.06
def chest_at(x, z):
    """The front of the body at (x, z): its point and normal."""
    m = trunk[(np.abs(CO[trunk, 0] - x) < 0.015) & (np.abs(CO[trunk, 2] - z) < 0.015)]
    k = m[np.argmin(CO[m, 1])]
# --- the hood: rows across the back from its mouth (1.60 m) down to its point (1.31 m); each row an arch over the
# back, its edges on the body, its middle standing off it (the side picture's measure); the mouth closed by its lining
# down to the body. Each point bends with the skin under it (the spine, neck and shoulders, not the head)
hoodpool = np.array([i for i in trunk if dom[i] != 'Bip01 Head' and CO[i, 2] > 1.2 and CO[i, 1] > -0.02])
def back_y(x, z, last):
    m = hoodpool[(np.abs(CO[hoodpool, 0] - x) < 0.015) & (np.abs(CO[hoodpool, 2] - z) < 0.015)]
    return CO[m, 1].max() if len(m) else last
# (its top rolls over smoothly into the mouth, as his side picture: Dave, 13 Dec, "Viewing the monk from the side, the
# top of his hood/cowl should run smooth like the guide picture, not jagged". The picture: the top 1.558 m at the neck,
# rising to 1.581 and level to 19 cm behind, then rounding down the back. It had been cut flat at 1.60 with a lining
# lid, each point bending with its single nearest skin vertex, so the edge zigzagged as he moved)
ZT, ZB, NRw, NC = 1.545, 1.31, 18, 21
ZTOP, NROLL, HOOD_DROP = 1.581, 7, 0.075                                 # (the roll: a quarter ellipse up from ZT to ZTOP, in to the neck)
zs = np.linspace(ZB, ZT, NRw)
hw = np.interp(zs, [1.31, 1.36, 1.45, 1.55, 1.60], [0.012, 0.07, 0.11, 0.12, 0.105])
dp = np.interp(zs, [1.31, 1.38, 1.48, 1.53, 1.58, 1.60], [0.008, 0.04, 0.055, 0.08, 0.10, 0.09])
# (its top rounded down toward its two edges, under the cowl: it had run level right across, 24 cm wide, and its ends
# stood out past the cowl as square corners shadowing his neck. Dave, 13 Dec: "From behind, I can still see what look
# like rectangle corners that shadow the monk's neck")
UJ = np.array([2 * j / (NC - 1) - 1 for j in range(NC)]); DROP = HOOD_DROP * np.abs(UJ) ** 2
base = np.zeros((NRw, NC, 3))
for k in range(NRw):
    for j in range(NC):
        z = ZB + (ZT - DROP[j] - ZB) * k / (NRw - 1)
        x = hw[k] * UJ[j]
        y = back_y(x, z, base[k - 1, j, 1] if k else 0.05)
        base[k, j] = (x, y, z)
for _ in range(4):                                     # (the back's surface found point by point: smoothed)
    b = base[..., 1].copy()
    base[1:-1, :, 1] = 0.5 * b[1:-1] + 0.25 * (b[:-2] + b[2:])
    base[:, 1:-1, 1] = 0.5 * base[:, 1:-1, 1] + 0.25 * (base[:, :-2, 1] + base[:, 2:, 1])
outer = base.copy()
for k in range(NRw):
    for j in range(NC):
        u = 2 * j / (NC - 1) - 1
        outer[k, j, 1] = base[k, j, 1] + 0.006 + dp[k] * math.sqrt(max(0.0, 1 - u * u))
# the roll: from the top row's outer point, a quarter ellipse up and in to just over the neck's back at ZTOP
neck_top = np.array([back_y(base[-1, j, 0], ZTOP - DROP[j], base[-1, j, 1]) for j in range(NC)])
roll = []
for m in range(1, NROLL + 1):
    a = (math.pi / 2) * m / NROLL; row = outer[-1].copy()
    yin = np.maximum(neck_top, base[-1, :, 1]) + 0.006
    row[:, 1] = yin + (outer[-1, :, 1] - yin) * math.cos(a)
    row[:, 2] = ZT - DROP + (ZTOP - ZT) * math.sin(a)
    roll.append(row)
outer = np.concatenate([outer, np.array(roll)], 0)
NRo = len(outer)
def smooth_weights(p, pool, k=8):
    """Bone weights of the k nearest skin vertices, by inverse distance (one vertex's had made the edge zigzag)."""
    d = np.linalg.norm(CO[pool] - p, axis=1); o = np.argsort(d)[:k]; acc = {}
    for i in o:
        for n, w in WTS[pool[i]]: acc[n] = acc.get(n, 0) + w / (d[i] + 0.01)
    top4 = sorted(acc.items(), key=lambda q: -q[1])[:4]; sm = sum(w for _, w in top4)
    return [(n, w / sm) for n, w in top4]
ow = [[smooth_weights(np.array([outer[k, j, 0], min(base[min(k, NRw - 1), j, 1], outer[k, j, 1]), outer[k, j, 2]]), hoodpool) for j in range(NC)] for k in range(NRo)]
# (rows bottom to top, over the roll; columns across, not closed; normals out behind and up)
zc = [float(outer[k, NC // 2, 2]) for k in range(NRo)]
add_grid('hood', [list(outer[k]) for k in range(NRo)], [[uv_in('cloth', j / (NC - 1), k / (NRo - 1)) for j in range(NC)] for k in range(NRo)],
         ow, lambda r: np.array([0, base[-1, NC // 2, 1] - 0.03, min(zc[r], ZT) - 0.05]), closed=False)
print('hood: top', round(ZTOP, 3), 'at its middle y', outer[-1, NC // 2, 1].round(3), 'back out to', outer[NRw - 1, NC // 2, 1].round(3), flush=True)

# --- the cowl round his neck (Dave, 13 Dec: "The monk's hood looks wrong from the front. It should run straight both
# sides from the slight v-neck in the front ... You may want to run the image to 3D generator on the server to make it
# easier to measure"; "I reckon the problem with the neckline is due to a band join between the figure's neck and skin
# below"). The hood lying on his back had been all there was: in front the cowl was only painted on the skin, so it
# stopped in the level line where the head's neck meets the body. Now a collar stands round the neck, its top rising
# straight from a slight V at the throat to behind the neck, and rolling in onto the neck, over that join. Measured on
# TripoSG's shape of him from his front picture (notes/3d-generators.md), round the Neck joint's axis: the top (the V
# from his front picture: 1.497 m at its point) 1.545 at 40 degrees, 1.55 at 60, 1.57 at the side, 1.575 at 120, 1.59 behind; standing 0.137 m out in
# front, 0.13 at 40 degrees, 0.14 at 60, 0.16 at the side, 0.168 behind; in front it rises off the chest from 1.46.
cowlpool = np.array([i for i in trunk if CO[i, 2] > 1.3])
def body_r(z, t, dz=0.008):
    d = np.array([math.sin(t), -math.cos(t)]); q = CO[cowlpool]; q = q[np.abs(q[:, 2] - z) < dz]
    rel = q[:, :2] - NECK[:2]; al = rel @ d; pe = np.abs(rel @ np.array([-d[1], d[0]])); m = (al > 0) & (pe < 0.015)
    return al[m].max() if m.any() else None
def cowl_top(t):
    a = abs(math.degrees(math.atan2(math.sin(t), math.cos(t))))
    # (his front picture: the V's point 1.497 m, its sides straight up to 1.533 at 6 cm either side, which is about 60
    # degrees round the neck; then the generated shape's, up the sides of the neck to behind it)
    return float(np.interp(a, [0, 60, 90, 120, 180], [1.497, 1.533, 1.565, 1.578, 1.59]))
def cowl_out(t):
    a = abs(math.degrees(math.atan2(math.sin(t), math.cos(t))))
    return float(np.interp(a, [0, 40, 60, 90, 180], [0.137, 0.132, 0.142, 0.162, 0.168]))
CN, CR, CRL, CZB = 72, 16, 6, 1.42
cts = [2 * math.pi * j / CN for j in range(CN)]
grid = np.zeros((CR + CRL, CN + 1, 3)); lastr = [0.1] * CN
for j, t in enumerate(cts):
    h = cowl_top(t); hs = h - 0.018                               # (the standing part's top; the roll above it)
    for k in range(CR):
        z = CZB + (hs - CZB) * k / (CR - 1)
        br = body_r(z, t); br = lastr[j] if br is None else br; lastr[j] = br
        q = min(1.0, max(0.0, (z - (h - 0.075)) / 0.045)); q = q * q * (3 - 2 * q)   # (off the chest and shoulders)
        r = max(br + 0.006, br + 0.006 + (cowl_out(t) - br - 0.006) * q)
        grid[k, j] = (NECK[0] + r * math.sin(t), NECK[1] - r * math.cos(t), z)
    rtop = np.hypot(*(grid[CR - 1, j, :2] - NECK[:2])); nr = (body_r(h, t) or 0.06) + 0.006
    for m in range(1, CRL + 1):                                   # (the roll: up and in to the neck, a quarter ellipse)
        a = (math.pi / 2) * m / CRL; r = nr + (rtop - nr) * math.cos(a); z = hs + (h - hs) * math.sin(a)
        grid[CR - 1 + m, j] = (NECK[0] + r * math.sin(t), NECK[1] - r * math.cos(t), z)
grid = grid[:CR + CRL]
for _ in range(3):                                                # (smoothed round)
    g_ = grid[:, :CN].copy(); grid[:, :CN, :2] = 0.5 * g_[..., :2] + 0.25 * (np.roll(g_, 1, 1)[..., :2] + np.roll(g_, -1, 1)[..., :2])
grid[:, CN] = grid[:, 0]
neckw = np.array([i for i in cowlpool if dom[i] != 'Bip01 Head'])
cw = [[smooth_weights(grid[k, j], neckw) for j in range(CN + 1)] for k in range(len(grid))]
add_grid('cowl', [list(grid[k]) for k in range(len(grid))], [[uv_in('cloth', j / CN, k / (len(grid) - 1)) for j in range(CN + 1)] for k in range(len(grid))],
         cw, lambda r: np.array([NECK[0], NECK[1], CZB - 0.1]), closed=False)
print('cowl: top', cowl_top(0), 'at the V to', cowl_top(math.pi), 'behind; out', cowl_out(0), 'in front', flush=True)

# --- his ring of hair (Dave, 13 Dec: "The ring of hair around the monk's head may likewise benefit from additional
# vertices so we can mimic the thickness of the hair in the guide pictures, in the same manner as used in the RocketBox
# figures"): a band over the scalp along the tonsure's line (project_outfit.py --tonsure: the crown's edge 1.7745 m,
# 6.5 mm higher in front; the fringe 1.743 m in front down to 1.675 behind), standing out from the head by as much as
# the hair in his front picture (outlined 1 cm wider each side across the ring than just below it), rounded over at
# the crown's edge and blunt at the fringe, as a bowl cut is. It moves with the head.
hb_ = arm.data.bones['Bip01 Head']; HAX = np.array(arm.matrix_world @ hb_.head_local)[:2]
headv = np.array([i for i in range(len(CO)) if dom[i] == 'Bip01 Head' and CO[i, 2] > 1.6])
def head_r(z, t, dz=0.006):
    """The scalp's distance from the head's axis at height z round angle t (0: the front, -y; pi/2: +x)."""
    d = np.array([math.sin(t), -math.cos(t)]); q = CO[headv]; q = q[np.abs(q[:, 2] - z) < dz]
    rel = q[:, :2] - HAX; a = rel @ d; perp = np.abs(rel @ np.array([-d[1], d[0]]))
    m = (a > 0) & (perp < 0.012)
    return a[m].max() if m.any() else None
# (4.5 cm deep all the way round, on a line tilting down behind, fitted to his three pictures: the ring 1.775 m down
# to 1.738 over his brow in front, 1.729 down to 1.672 behind. Dave, 13 Dec: "The band for the monk's hair should have
# the same height all the way around". It had followed the bowl painted under it, 3.8 cm deep in front and 9.3 behind;
# project_outfit.py --tonsure paints the scalp under it on the same line)
def ring_top(t): return 1.752 + 0.025 * math.cos(t)
def ring_bot(t): return ring_top(t) - 0.045
side_r = head_r(1.73, math.pi / 2); HT = float(np.clip(0.093 - side_r, 0.006, 0.014)) if side_r else 0.01
print('hair ring: the head', round(side_r or 0, 3), 'out at the side at 1.73 m; the hair', round(HT * 1000, 1), 'mm thick', flush=True)
NA, NPr = 96, 14
ts = [2 * math.pi * j / NA for j in range(NA)]
# (the cross-section: from the scalp under the fringe (blunt: out at once), up the band, rounded over at the top
# onto the scalp; a from -pi/2 at the fringe to pi/2 at the crown's edge)
prof = []
for k in range(NPr):
    a = -math.pi / 2 + math.pi * k / (NPr - 1)
    up = (1 + math.sin(a)) / 2                                  # (0 the fringe, 1 the crown's edge)
    out = max(0.0, math.cos(a)) ** (0.35 if a < 0 else 0.9)    # (blunt at the fringe, tapering to the crown)
    prof.append((up, out))
rows, ruvs, rws = [], [], []
last = [0.075] * NA
for k, (up, out) in enumerate(prof):
    row, ruv, rw_ = [], [], []
    for j, t in enumerate(ts):
        zb, zt = ring_bot(t), ring_top(t); z = zb + (zt - zb) * up
        r0 = head_r(z, t) or last[j]; last[j] = r0
        r = r0 + 0.0015 + HT * out
        row.append(np.array([HAX[0] + r * math.sin(t), HAX[1] - r * math.cos(t), z]))
        ruv.append(uv_in('hair', j / NA, 1 - up)); rw_.append([('Bip01 Head', 1.0)])
    # (closed round: the seam column repeats the first, its texture wrapping to 1)
    row.append(row[0].copy()); u0 = ruv[0]; ruv.append(uv_in('hair', 0.9999, 1 - up)); rw_.append(rw_[0])
    rows.append(row); ruvs.append(ruv); rws.append(rw_)
for _ in range(2):                                              # (smoothed round, so it runs as a combed band)
    for k in range(1, NPr - 1):
        R_ = np.array(rows[k][:NA]); C_ = np.r_[HAX, 0]
        d_ = np.linalg.norm((R_ - C_)[:, :2], axis=1); dsm = 0.5 * d_ + 0.25 * (np.roll(d_, 1) + np.roll(d_, -1))
        for j in range(NA):
            v = (R_[j] - C_)[:2]; R_[j, :2] = HAX + v / np.linalg.norm(v) * dsm[j]
        rows[k] = [*R_, R_[0].copy()]
add_grid('hair', rows, ruvs, rws, lambda r: np.array([HAX[0], HAX[1], 1.70]), closed=False)
# (its texture from his pictures, Dave, 13 Dec: "It should have a texture, see the guide images": each texel of the
# band's swatch is a point on its outside (s round from the front, t down from the crown's edge to the fringe),
# coloured from the picture that faces it most squarely (front, back, or the side picture for either side, mirrored
# for his right), weighted as the cube of how squarely; the pictures 604.6 px a metre, their middle (432, 589) at
# x 0, y -0.0365, z 0.9016)
def pic_load(p):
    im_ = bpy.data.images.load(p); w_, h_ = im_.size
    return np.array(im_.pixels[:], np.float32).reshape(h_, w_, 4)[::-1, :, :3]
pics = {v: pic_load(front_p.replace('-front', f'-{v}')) for v in ('front', 'back', 'side')}
PXM, PC0, PR0, PY0, PZ0 = 604.6, 432, 589, -0.0365, 0.9016
x0_, y0_, x1_, y1_ = slots['hair']
S2, T2 = np.meshgrid((np.arange(x1_ - x0_) + 0.5) / (x1_ - x0_), (np.arange(y1_ - y0_) + 0.5) / (y1_ - y0_))
TH = 2 * np.pi * S2; ups = 1 - T2
# (the band's outside at each texel: the profile's outermost row for its height, from the rows built above)
prof_up = np.array([u for u, _ in prof]); outer_r = []
R_all = np.array([[np.hypot(*(rows[k][j][:2] - HAX)) for j in range(NA)] for k in range(NPr)])
jj = np.clip((S2 * NA).astype(int), 0, NA - 1)
kk = np.clip(np.searchsorted(prof_up[NPr // 2:], ups) + NPr // 2, NPr // 2, NPr - 1)   # (the upper half of the profile: the band's face and top)
RR = R_all[kk, jj]
ZT_ = 1.752 + 0.025 * np.cos(TH); ZZ = ZT_ - 0.045 + 0.045 * ups
XX, YY = HAX[0] + RR * np.sin(TH), HAX[1] - RR * np.cos(TH)
# (each column of the band stretched over the run of hair in that column of the picture, its top to the band's top and
# its bottom to the fringe: the band's line had run a little off the picture's in places, onto the shaved crown behind
# and his forehead in front)
HR0, HR1 = int(PR0 - (1.80 - PZ0) * PXM), int(PR0 - (1.65 - PZ0) * PXM)
def hair_runs(v):
    pc_ = pics[v][HR0:HR1]; hairy = (pc_.mean(-1) < 0.28) & (pc_[..., 0] >= pc_[..., 2]) & (pc_.mean(-1) > 0.03)   # (the hair 0.1-0.2 bright; the shaded nape 0.32)
    lo = np.full(pc_.shape[1], -1); hi = np.full(pc_.shape[1], -1)
    for c in range(pc_.shape[1]):
        rr = np.nonzero(hairy[:, c])[0]
        if len(rr) < 6: continue
        runs = np.split(rr, np.nonzero(np.diff(rr) > 2)[0] + 1); r = max(runs, key=len)
        if len(r) >= 6: lo[c], hi[c] = HR0 + r[0], HR0 + r[-1]
    return lo, hi
RUNS = {v: hair_runs(v) for v in pics}
def look(v, cx, z):
    c = np.clip(np.round(cx).astype(int), 0, pics[v].shape[1] - 1); lo, hi = RUNS[v][0][c], RUNS[v][1][c]
    r = np.where(lo >= 0, hi + (lo - hi) * ups, PR0 - (z - PZ0) * PXM)
    return pics[v][np.clip(np.round(r).astype(int), 0, pics[v].shape[0] - 1), c], lo >= 0
views_ = [(np.clip(np.cos(TH), 0, 1), *look('front', PC0 + XX * PXM, ZZ)),
          (np.clip(-np.cos(TH), 0, 1), *look('back', PC0 - XX * PXM, ZZ)),
          (np.abs(np.sin(TH)), *look('side', PC0 + (YY - PY0) * PXM, ZZ))]
colsum = np.zeros(S2.shape + (3,)); wsum_ = np.zeros(S2.shape)
for w_, c_, ok_ in views_:
    w3 = w_ ** 3 * (0.02 + ok_); colsum += w3[..., None] * c_; wsum_ += w3
HCOL = np.clip(1.35 * colsum / np.maximum(wsum_, 1e-6)[..., None], 0, 1)   # (the pictures are lit; the game lights it again: lifted, as it had come out darker than they show)
atlas[y0_:y1_, x0_:x1_, :3] = HCOL; atlas[y0_:y1_, x0_:x1_, 3] = 1
print('hair ring: painted from the pictures, mean colour', HCOL.reshape(-1, 3).mean(0).round(3), flush=True)

# --- the scapular's back above the belt (Dave, 13 Dec: "should hang down from just under the monk's cowl"): a straight
# panel 30 cm wide from under the hood (1.40 m, on the back) down to the belt, where it meets the panel the skirt
# carries below (js/skirt.js panels: 3 cm out from the waist ring, which lies 7 mm off the body), bridging the
# hollow of the lower back as in his side picture; two faces 3 mm apart, bending with the back under it
ZW = 1.015                                                  # (the waist ring: the Spine joint's height, js/skirt.js)
scap = np.array([i for i in trunk if dom[i] != 'Bip01 Head' and CO[i, 1] > 0.0 and 0.95 < CO[i, 2] < 1.45])
def back_at(x, z):
    for w in (0.02, 0.04, 0.08):
        m = scap[(np.abs(CO[scap, 0] - x) < w) & (np.abs(CO[scap, 2] - z) < 0.015)]
        if len(m): return CO[m, 1].max()
    return 0.0
yt, yb = back_at(0, 1.40) + 0.012, back_at(0, ZW) + 0.007 + 0.03
SR, SC = 14, 9
outer_s, inner_s, sw = [], [], []
for k in range(SR):
    z = 1.40 + (ZW - 1.40) * k / (SR - 1); yl = yt + (yb - yt) * k / (SR - 1)
    hw_ = 0.15 - 0.005 * k / (SR - 1)
    row, rin, rw_ = [], [], []
    for j in range(SC):
        x = hw_ * (2 * j / (SC - 1) - 1)
        y = max(yl, back_at(x, z) + 0.012)                  # (never into the back)
        row.append(np.array([x, y + 0.003, z])); rin.append(np.array([x, y, z])); rw_.append(nearest_weights(np.array([x, back_at(x, z), z]), scap))
    outer_s.append(row); inner_s.append(rin); sw.append(rw_)
suv = [[uv_in('cloth', j / (SC - 1), k / (SR - 1)) for j in range(SC)] for k in range(SR)]
add_grid('scapular', outer_s, suv, sw, lambda r: np.array([0, 0, outer_s[r][0][2]]), closed=False)
add_grid('scapular', inner_s, suv, sw, lambda r: np.array([0, 1.0, inner_s[r][0][2]]), closed=False)
print('scapular above the belt: from', round(yt, 3), 'to', round(yb, 3), flush=True)

# --- the sleeves (Dave, 11 Dec: "The fabric for his arms should be the same as for his jacket ... join it to the
# vertices around his arm just below the shoulder"): their texels are the arm's own (the jacket's, projected from the
# pictures), each triangle's corners mapped onto the arm's surface under it and given the texels there; their top
# ring lies on the arm, so there is no join to see; only the opening's turned-in edge has its own
me.calc_loop_triangles()
uvl = me.uv_layers.active.data
bmat = next(i for i, sl in enumerate(ob.material_slots) if 'body' in sl.material.name.lower())
def arm_tris(S):
    U = bone(f'Bip01 {S} UpperArm')
    sel = [t for t in me.loop_triangles if t.material_index == bmat and any((dom[v].startswith(f'Bip01 {S}') and
           any(k in dom[v] for k in ('UpperArm', 'Forearm', 'Twist', 'UpArm', 'Clavicle'))) or np.linalg.norm(CO[v] - U) < 0.1 for v in t.vertices)]
    TP = CO[np.array([t.vertices[:] for t in sel])]
    TUV = np.array([[[uvl[l].uv[0], 1 - uvl[l].uv[1]] for l in t.loops] for t in sel])     # (rows top first)
    return TP, TUV
def add_mapped(name, pts, onarm, wts, TP, TUV, centre_of):
    """A grid whose texels come from the arm: each triangle, its corners' arm points (onarm) in the arm triangle
    nearest their middle, by barycentric weights in its plane (so one triangle's corners stay in one UV island)."""
    first = len(TRI); R, Cn = len(pts), len(pts[0]); TC = TP.mean(1)
    for r in range(R - 1):
        for c in range(Cn):
            q = [(r, c), (r, (c + 1) % Cn), (r + 1, c)], [(r, (c + 1) % Cn), (r + 1, (c + 1) % Cn), (r + 1, c)]
            for tri in q:
                A = np.array([onarm[i][j] for i, j in tri]); k = np.argmin(np.linalg.norm(TC - A.mean(0), axis=1))
                a, b, cc = TP[k]; e1, e2 = b - a, cc - a; n = np.cross(e1, e2); nn = n @ n
                ids = []
                for (i, j), qa in zip(tri, A):
                    w = qa - a; l1 = np.cross(w, e2) @ n / nn; l2 = np.cross(e1, w) @ n / nn
                    uv = (1 - l1 - l2) * TUV[k][0] + l1 * TUV[k][1] + l2 * TUV[k][2]
                    P.append(np.asarray(pts[i][j])); UV.append(list(uv)); BW.append(wts[i][j]); ids.append(len(P) - 1)
                p3 = np.array([P[x] for x in ids]); fnn = np.cross(p3[1] - p3[0], p3[2] - p3[0])
                if np.dot(fnn, p3.mean(0) - centre_of(tri[0][0])) < 0: ids = [ids[0], ids[2], ids[1]]
                TRI.append(tuple(ids))
    parts.setdefault(name, []).append((first, len(TRI) - first))
for S in ('L', 'R'):
    ua, fa, hd = bone(f'Bip01 {S} UpperArm'), bone(f'Bip01 {S} Forearm'), bone(f'Bip01 {S} Hand')
    armpool = np.array([i for i, n in enumerate(dom) if n.startswith(f'Bip01 {S}') and any(k in n for k in ('UpperArm', 'Forearm', 'Twist', 'UpArm'))])
    armpool = np.array([i for i in armpool if np.dot(CO[i] - ua, hd - ua) > -0.02])
    # (Dave, 11 Dec: "shoulder seams as a better attachment point": the sleeve starts at the shoulder joint, so the
    # shoulder's own skin, the clavicle's and spine's, is part of the surface it starts on)
    seam = np.array([i for i in trunk if np.linalg.norm(CO[i] - ua) < 0.09])
    armpool = np.concatenate([armpool, seam])
    TP, TUV = arm_tris(S)
    L1, L2 = np.linalg.norm(fa - ua), np.linalg.norm(hd - fa)
    def axis(s):                                       # s: 0 shoulder .. 1 wrist, along the two bones
        d = s * (L1 + L2)
        return ua + (fa - ua) * (d / L1) if d <= L1 else fa + (hd - fa) * ((d - L1) / L2)
    ax = (hd - ua) / np.linalg.norm(hd - ua)
    up = np.array([0, 0, 1.0]); e1 = np.cross(ax, up); e1 /= np.linalg.norm(e1); e2 = np.cross(e1, ax)
    gd = -up + ax * (up @ ax); gd /= np.linalg.norm(gd)              # (down, square to the arm)
    def arm_r(c, t):                                   # the arm's surface: nearest pool vertices' distance in that direction
        d = math.cos(t) * e1 + math.sin(t) * e2
        rel = CO[armpool] - c; along_ax = rel @ ax; m = np.abs(along_ax) < 0.03
        if not m.any(): return 0.05
        rr = rel[m] - np.outer(rel[m] @ ax, ax); a = rr @ d
        perp = np.linalg.norm(rr - np.outer(a, d), axis=1); k = (a > 0) & (perp < 0.025)
        return a[k].max() if k.any() else np.linalg.norm(rr, axis=1).max()
    SN, RN = 32, 22
    # (the sleeve's end: in the front picture its opening reaches 56.5 cm out from the middle, just short of the hand;
    # about 17 cm across there, the arm held at 45 degrees)
    ss = np.linspace(0, 1, 201); SE = float(ss[np.argmax([abs(axis(q)[0]) >= 0.565 for q in ss])]) if abs(axis(1.0)[0]) >= 0.565 else 0.95
    S0, S1 = 0.0, SE
    SUV = 0.6
    print(S, 'sleeve to', round(SE, 3), 'of the arm', flush=True)
    rows = []
    for i in range(RN):
        s = S0 + (SE - S0) * i / (RN - 1)
        c = axis(s); ring = []
        for j in range(SN):
            t = 2 * math.pi * j / SN
            d = math.cos(t) * e1 + math.sin(t) * e2
            r0 = min(arm_r(c, t), 0.075)                 # (not out to the chest, under the arm)
            ease = min(1, max(0, (s - S0) / 0.2)); ease = ease * ease * (3 - 2 * ease)
            # (its width, from the picture: 19 cm across at the elbow, 23.5 at the cuff; a ring round the arm, so a
            # little less than the picture's, whose sleeves hang below the arm)
            want = np.interp(s, [0.1, 0.35, SE], [0.0, 0.07, 0.09])
            r = max(r0 + 0.009 * ease, want)
            # (its texels: the arm's at 0.6 of the way along, the upper arm's crimson stretched down the sleeve, so the
            # forearm's texels are free to be the doublet's black sleeve under it)
            cu = axis(s * SUV); qu = cu + min(arm_r(cu, t), 0.075) * d
            # (Dave's picture, and the fit page's outline difference, 11 Dec: the sleeve's fullness hangs below the arm,
            # its top lying along it; ours had stood up round the arm as much as it hung: each point dropped by most
            # of its looseness)
            ring.append((c + r * d + 0.8 * (r - r0) * gd, qu, nearest_weights(c + r0 * d, armpool)))
        rows.append((s, c, ring))
    add_mapped('sleeves', [[p for p, _, _ in r[2]] for r in rows], [[q for _, q, _ in r[2]] for r in rows],
               [[w for _, _, w in r[2]] for r in rows], TP, TUV, lambda i, cl=rows: cl[i][1])
    # (the opening's inside: the wool turned in, in the lining's darker black)
    last = np.array([p for p, _, _ in rows[-1][2]]); c = rows[-1][1]; ins = c + (last - c) * 0.85 - ax * 0.03
    add_grid('sleeves', [list(last), list(ins)], [[uv_in('lining', j / SN, t) for j in range(SN)] for t in (0, 1)],
             [[w for _, _, w in rows[-1][2]]] * 2, lambda i, c=c: c)

# --- the shoes (Dave, 11 Dec: "slightly shiny black leather", then "currently look more like grey over bare feet"):
# the body's feet are bare, toes and the gaps between them modelled. Over each, a shoe lofted from heel to toe: at
# each slice across the foot, a ring round the outside of the foot's points there (so the toes are one rounded cap
# and their gaps are bridged), 4 mm clear of them, up to the ankle; the slices smoothed along the foot, the heel and
# toe closed. Its leather is the picture's shoes' texels (their highlights: the shine)
def shoe(S):
    fb = bone(f'Bip01 {S} Foot')
    pool = np.array([i for i, n in enumerate(dom) if n in (f'Bip01 {S} Foot', f'Bip01 {S} Toe0') and CO[i, 2] < fb[2] + 0.015])
    if not len(pool): pool = np.array([i for i, n in enumerate(dom) if n.startswith(f'Bip01 {S} Foot') or n.startswith(f'Bip01 {S} Toe')])
    Q = CO[pool]; y0, y1 = Q[:, 1].min(), Q[:, 1].max()             # (the toe at y0: the front is -y)
    NS, NR = 22, 28; rows, cen = [], []
    for k in range(NS):
        y = y0 + (y1 - y0) * (0.5 - 0.5 * math.cos(math.pi * k / (NS - 1)))   # (closer slices at the toe and heel)
        q = Q[np.abs(Q[:, 1] - y) < max(0.006, (y1 - y0) / NS)]
        if len(q) < 3: q = Q[np.argsort(np.abs(Q[:, 1] - y))[:6]]
        c = np.array([q[:, 0].mean(), (q[:, 2].min() + q[:, 2].max()) / 2])
        rel = q[:, [0, 2]] - c; ring = []
        for j in range(NR):
            th = 2 * math.pi * j / NR; dv = np.array([math.cos(th), math.sin(th)])
            a_ = rel @ dv; perp = np.abs(rel @ np.array([-dv[1], dv[0]]))
            m = perp < 0.012
            ring.append((a_[m].max() if m.any() else a_.max()) + 0.004)
        rows.append((y, c, np.array(ring)))
    R = np.array([r[2] for r in rows]); Cc = np.array([r[1] for r in rows])
    for _ in range(3):                                                  # (smooth round each ring and along the foot)
        R = 0.5 * R + 0.25 * (np.roll(R, 1, 1) + np.roll(R, -1, 1))
        R[1:-1] = 0.5 * R[1:-1] + 0.25 * (R[:-2] + R[2:]); Cc[1:-1] = 0.5 * Cc[1:-1] + 0.25 * (Cc[:-2] + Cc[2:])
    taper = np.sin(np.linspace(0, math.pi, NS)) ** 0.35                 # (heel and toe drawn in to close)
    taper[0] = taper[-1] = 0.02
    pts, uvs, wts, centres = [], [], [], []
    for k, (y, _, _) in enumerate(rows):
        row, ruv, rw = [], [], []
        for j in range(NR):
            th = 2 * math.pi * j / NR; r = R[k, j] * taper[k]
            p = np.array([Cc[k, 0] + r * math.cos(th), y, Cc[k, 1] + r * math.sin(th)])
            p[2] = max(p[2], Q[:, 2].min() - 0.004)                     # (a flat sole)
            row.append(p); ruv.append(uv_in('leather', j / NR, k / (NS - 1))); rw.append(nearest_weights(p, pool))
        pts.append(row); uvs.append(ruv); wts.append(rw); centres.append(np.array([Cc[k, 0], y, Cc[k, 1]]))
    add_grid('shoes', pts, uvs, wts, lambda r, ce=centres: ce[r])
for S in ('L', 'R'): shoe(S)

# --- normals (from the faces, oriented as built) and the files
P = np.array(P); T = np.array(TRI)
fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
NR = np.zeros_like(P)
for k in range(3): np.add.at(NR, T[:, k], fn)
key = {}
for i, p in enumerate(np.round(P, 5)): key.setdefault(tuple(p), []).append(i)
for ids in key.values():
    if len(ids) > 1: NR[ids] = NR[ids].sum(0)
NR /= np.linalg.norm(NR, axis=1, keepdims=True) + 1e-12
names = sorted({n for w in BW for n, _ in w})
out = {'note': 'py/blender/monk_garments.py', 'pos': np.round(P, 5).ravel().tolist(), 'nrm': np.round(NR, 4).ravel().tolist(),
       'uv': np.round(np.array(UV), 5).ravel().tolist(), 'bones': names,
       'bi': [[names.index(n) for n, _ in w] + [0] * (4 - len(w)) for w in BW],
       'bw': [[round(x, 4) for _, x in w] + [0] * (4 - len(w)) for w in BW],
       'tris': T.ravel().tolist(), 'parts': parts}
json.dump(out, open(os.path.join(out_dir, 'monk-garments.json'), 'w'), separators=(',', ':'))
img = bpy.data.images.new('g', TEX, TEX, alpha=True); img.pixels[:] = atlas[::-1].ravel()
img.filepath_raw = os.path.join(out_dir, 'monk-garments.png'); img.file_format = 'PNG'; img.save()
print('garments', len(P), 'vertices', len(T), 'triangles', {k: sum(c for _, c in v) for k, v in parts.items()}, flush=True)
