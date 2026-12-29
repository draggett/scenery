"""
The lady's loose pieces (Dave, 10 Dec: "Start the lady"; notes/medieval-avatars.md), round Rocketbox's
Sports_Female_01 in its rest pose: a veil over the head falling behind the shoulders, a gold circlet, gold cauls
over the hair at the ears; and the body's hair bun flattened onto the skull, under the veil. (The surcoat below the
waist is the gown's own picture now: py/blender/skirt_texture.py; its hem had been a band here, 11 Dec.)

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/lady_garments.py -- FRONT.jpeg BACK.jpeg GUIDE_DIR OUT_DIR

Writes OUT_DIR/lady-garments.json and OUT_DIR/lady-garments.png, as py/blender/lord_garments.py does.
"""
import bpy, sys, os, json, math, glob
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
front_p, back_p, guide_dir, out_dir = argv[:4]
NAME = 'Sports_Female_01'
fbx = glob.glob(f'../head/data/avatars/rocketbox/Assets/Avatars/*/{NAME}/Export/{NAME}.fbx')[0]
TEX = 2048
FREE = (630, 1478, 1418, 1594)          # the body texture's free corner (texels, rows top first)
frame = json.load(open(os.path.join(guide_dir, f'{NAME.lower()}-frame.json')))
C, SCALE = np.array(frame['centre']), frame['ortho_scale']
FRONT_SIGN = -1 if frame['front_from'] == '-y' else 1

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
limb = np.array([any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Twist')) for n in dom])
def bone(n):
    b = arm.data.bones[n]; return np.array(arm.matrix_world @ b.head_local)
HEAD, NECK, SPINE = bone('Bip01 Head'), bone('Bip01 Neck'), bone('Bip01 Spine1')

def load(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1]
pic = {'front': load(front_p), 'back': load(back_p)}
PH, PW = pic['front'].shape[:2]
def to_img(P, view):
    s = PH / SCALE; dx = (P[..., 0] - C[0]) * s
    return PW / 2 + (dx if view == 'front' else -dx), PH / 2 - (P[..., 2] - C[2]) * s
def sample(img, x, y):
    return img[np.clip(y.astype(int), 0, img.shape[0] - 1), np.clip(x.astype(int), 0, img.shape[1] - 1)]

# --- the atlas: three slots in the free corner
atlas = np.zeros((TEX, TEX, 4), np.float32)
widths = {'veil': 110, 'gold': 110, 'caul': 110, 'leather': 110, 'plait': 110}
slots, x = {}, FREE[0]
for k, w in widths.items():
    slots[k] = (x + 3, FREE[1] + 3, x + w - 3, FREE[3] - 3); x += w + 6
def uv_in(k, s, t):
    x0, y0, x1, y1 = slots[k]
    return [(x0 + (s % 1.0 if s != 1 else 1) * (x1 - x0)) / TEX, (y0 + t * (y1 - y0)) / TEX]
def put(k, img):
    x0, y0, x1, y1 = slots[k]; x0 -= 3; y0 -= 3; x1 += 3; y1 += 3
    ys = (np.arange(y1 - y0) * img.shape[0] / (y1 - y0)).astype(int); xs = (np.arange(x1 - x0) * img.shape[1] / (x1 - x0)).astype(int)
    atlas[y0:y1, x0:x1, :3] = img[ys][:, xs, :3]; atlas[y0:y1, x0:x1, 3] = 1
rng = np.random.default_rng(3)
def weave(col, amp=0.03, n=64):
    nz = rng.normal(size=(n, n)); nz = 0.5 * nz + 0.25 * (np.roll(nz, 1, 0) + np.roll(nz, 1, 1))
    return np.clip(np.array(col)[None, None] * (1 + amp * nz[..., None]), 0, 1)
put('veil', weave([0.93, 0.91, 0.85], 0.04))
put('gold', pic['front'][78:91, 372:464])                     # the circlet, across her brow
# the cauls' net (made, not cut: a crop of the picture's caul took in veil and cheek at its edges, a brown smear;
# Dave, 11 Dec): braided brown hair under gold cords in diamonds, a darker knot where they cross. Colours from the
# front picture's caul (dark, middle); the cords a soft gold. Eight diamonds round each caul, five down.
def caul_net(n=192):
    v, u = np.mgrid[0:n, 0:n] / n
    hair = np.array([0.345, 0.249, 0.153]); dark = np.array([0.216, 0.129, 0.043]); gold = np.array([0.78, 0.63, 0.34])
    a, b = (u * 8 + v * 5) % 1.0, (u * 8 - v * 5) % 1.0
    plait = 0.5 + 0.5 * np.sin(2 * math.pi * (u * 40 + 3 * np.abs(((v * 10) % 1.0) - 0.5)))      # (the braids' ripple)
    img = hair[None, None] * (0.75 + 0.45 * plait[..., None]) + 0.04 * rng.normal(size=(n, n, 1))
    lo = np.minimum(np.minimum(a, 1 - a), np.minimum(b, 1 - b))                                # (distance to a cord)
    img = np.where(lo[..., None] < 0.06, (img * 0.6 + dark * 0.4), img)                         # (the cords' shadow)
    img = np.where(lo[..., None] < 0.035, gold[None, None] * (0.85 + 0.15 * rng.random((n, n, 1))), img)
    knot = (np.minimum(a, 1 - a) < 0.07) & (np.minimum(b, 1 - b) < 0.07)
    img = np.where(knot[..., None], gold * 0.7, img)
    return np.clip(img, 0, 1)
put('caul', caul_net())
# (her shoes' leather, made as the lord's (py/blender/lord_garments.py): across, round the shoe from its outside (0), over
# the top (0.25: a soft sheen), the inside, under the sole (0.75: a darker edge); down, heel to toe. Brown, the
# picture's shoes' middle and dark (sRGB, sampled at the toes below her hem); a fine grain)
def leather(n=64, m=128):
    uu = (np.arange(m) + 0.5) / m; g2 = rng.normal(size=(n, m)); g2 = 0.6 * g2 + 0.1 * (np.roll(g2, 1, 0) + np.roll(g2, -1, 0) + np.roll(g2, 1, 1) + np.roll(g2, -1, 1))
    dist = lambda a, b: np.minimum(np.abs(a - b), 1 - np.abs(a - b))
    sheen = 0.12 * np.exp(-(dist(uu, 0.25) / 0.06) ** 2) + 0.05 * np.exp(-(dist(uu, 0.25) / 0.16) ** 2)
    sole = np.exp(-(dist(uu, 0.75) / 0.07) ** 2)
    lc = np.array([0.33, 0.22, 0.16])[None, None] * (1 + 0.1 * g2[..., None]) + sheen[None, :, None]
    lc = lc * (1 - sole[None, :, None]) + np.array([0.2, 0.13, 0.09])[None, None] * sole[None, :, None]
    return np.clip(lc, 0, 1)
put('leather', leather())
# (her bun's coiled plait: the cauls' hair without the net; across, round the coil; down, from its middle out:
# a braid's ripple along each turn of the coil, three turns, darker between them)
def plait(n=128):
    v, u = np.mgrid[0:n, 0:n] / n
    hair = np.array([0.345, 0.249, 0.153]); dark = np.array([0.216, 0.129, 0.043])
    turn = (v * 3) % 1.0
    braid = 0.5 + 0.5 * np.sin(2 * math.pi * (u * 18 + 2.0 * np.abs(turn - 0.5)))
    img = hair[None, None] * (0.7 + 0.5 * braid[..., None]) + 0.03 * rng.normal(size=(n, n, 1))
    gap = np.exp(-((turn - 0.0) / 0.08) ** 2) + np.exp(-((turn - 1.0) / 0.08) ** 2)
    img = img * (1 - 0.6 * gap[..., None]) + dark * 0.6 * gap[..., None]
    return np.clip(img, 0, 1)
put('plait', plait())

parts, P, UV, BW, TRI = {}, [], [], [], []
def add_grid(name, pts, uvs, wts, centre_of, closed=True):
    R, Cn = len(pts), len(pts[0]); base = len(P); first = len(TRI)
    for r in range(R):
        for c in range(Cn):
            P.append(np.asarray(pts[r][c], float)); UV.append(uvs[r][c]); BW.append(wts[r][c])
    for r in range(R - 1):
        for c in range(Cn if closed else Cn - 1):
            a, b = base + r * Cn + c, base + r * Cn + (c + 1) % Cn
            d, e = a + Cn, b + Cn
            for t in ((a, b, d), (b, e, d)):
                p = np.array([P[i] for i in t]); n = np.cross(p[1] - p[0], p[2] - p[0])
                if np.dot(n, p.mean(0) - centre_of(r)) < 0: t = (t[0], t[2], t[1])
                TRI.append(t)
    parts.setdefault(name, []).append((first, len(TRI) - first))
body_pool = np.array([i for i in range(len(CO)) if not limb[i]])
def nearest_weights(p, pool=body_pool):
    return WTS[pool[np.argmin(np.linalg.norm(CO[pool] - p, axis=1))]]
def surface_r(cx, cy, z, t, pool=body_pool, dz=0.012):
    """The body's distance from the axis (cx, cy) at height z round angle t (0: the front), arms left out."""
    d = np.array([math.sin(t), -math.cos(t)])
    q = CO[pool]; q = q[np.abs(q[:, 2] - z) < dz]
    rel = q[:, :2] - np.array([cx, cy]); a = rel @ d; perp = np.abs(rel @ np.array([-d[1], d[0]]))
    m = (a > 0) & (perp < 0.025)
    return a[m].max() if m.any() else None
HW = [('Bip01 Head', 1.0)]

# --- the body's hair bun, flattened onto the skull (Dave, 11 Dec: "The white head cloth should fall touching the back
# of her head as can be seen in the side view guide image"): Sports_Female_01 has a bun modelled at the back of her
# head, 7 cm proud of the skull from z 1.58 to 1.69, and the veil and circlet went round it, standing off her head
# like a box. Her pictures have her hair in the cauls at her ears instead. The skull's back is a circle (in the
# middle, through the head's back just above and below the bun), narrowing to the sides; the bun's vertices
# behind it are brought onto it, 2 mm in. The moves go to the game
# in the garments file (bodyMove: old position, new position, new normal; js/avatar.js applyGarments matches them by
# position), and CO is moved here too, so the veil and circlet are fitted over the flattened head.
BUN = (1.565, 1.705, 0.095)                                    # (z from, z to, y beyond: behind the skull's middle)
head_v = np.array([i for i in range(len(CO)) if CO[i, 2] > HEAD[2] - 0.04 and not limb[i]])
# (the skull's back in the middle: a circle through the head's back just above and just below the bun)
def back_y(z0):
    m = (np.abs(CO[head_v, 2] - z0) < 0.006) & (np.abs(CO[head_v, 0]) < 0.03); return CO[head_v[m], 1].max()
pts = [(z, back_y(z)) for z in (BUN[1] + 0.005, BUN[1] + 0.02, BUN[0] - 0.005)]
(z1, y1), (z2, y2), (z3, y3) = pts
Am = np.array([[2 * (z2 - z1), 2 * (y2 - y1)], [2 * (z3 - z1), 2 * (y3 - y1)]])
bm = np.array([z2 ** 2 - z1 ** 2 + y2 ** 2 - y1 ** 2, z3 ** 2 - z1 ** 2 + y3 ** 2 - y1 ** 2])
zc, yc = np.linalg.solve(Am, bm); Rs = math.hypot(z1 - zc, y1 - yc)
hx = np.abs(CO[head_v[np.abs(CO[head_v, 2] - 0.5 * (BUN[0] + BUN[1])) < 0.01], 0]).max()   # (the head's half width there)
print('skull back: circle centre z', round(zc, 3), 'y', round(yc, 3), 'r', round(Rs, 3), 'half width', round(hx, 3), pts, flush=True)
moves = []
for i in head_v:
    x, y, z = CO[i]
    if not (BUN[0] < z < BUN[1]) or y < BUN[2] - 0.03 or z - zc > Rs: continue
    yb = yc + math.sqrt(max(0.0, Rs ** 2 - (z - zc) ** 2))                     # (the skull's back at this height, middle)
    yt = yc + (yb - yc) * math.sqrt(max(0.0, 1 - (x / (hx + 0.005)) ** 2)) - 0.002   # (narrowing to the sides)
    if y <= yt: continue
    nr = np.array([x / (hx + 0.005) ** 2, (yt - yc) / max(1e-3, (yb - yc)) ** 2, (z - zc) / Rs ** 2]); nr /= np.linalg.norm(nr)
    q = np.array([x, yt, z])
    moves.append([*np.round(CO[i], 5), *np.round(q, 5), *np.round(nr, 4)]); CO[i] = q
print('bun: moved', len(moves), 'vertices', flush=True)

# --- the head's shape
hv = np.array([i for i in range(len(CO)) if CO[i, 2] > HEAD[2] + 0.02 and not limb[i]])
hp = CO[hv]
cx, cy, top = (hp[:, 0].max() + hp[:, 0].min()) / 2, (hp[:, 1].max() + hp[:, 1].min()) / 2, hp[:, 2].max()
ZC = top - 0.075                                       # the circlet, across the brow
print('head top', round(top, 3), 'circlet', round(ZC, 3), 'neck', NECK.round(3), flush=True)


# --- the cauls: gold-netted buns over the ears (Dave, 11 Dec: "The buns should be larger, touching and covering her
# ears, and not free of the face. See the front and side guide images"): in the pictures each is an oval about 9.5 cm
# tall, from 2 cm under the circlet to about the mouth, 7 cm front to back, set against the cheek and over the ear and
# standing about 3.5 cm out from it; the veil falls outside them. Here an ellipsoid centred just inside the ear's outer
# edge, so its inner half lies within the head (no gap to the face) and the ear is inside it.
CAUL = []
for sgn in (-1, 1):
    ear = hp[np.abs(hp[:, 2] - (ZC - 0.075)) < 0.02]; ex = ear[:, 0].max() if sgn > 0 else ear[:, 0].min()
    ey = np.median(ear[np.abs(ear[:, 0] - ex) < 0.02][:, 1])
    c0 = np.array([ex - sgn * 0.008, ey - 0.004, ZC - 0.0675])
    print('caul', sgn, 'ear', round(ex, 3), round(ey, 3), 'centre', c0.round(3), flush=True)
    pts, uvs = [], []
    for i in range(15):
        ph = -math.pi / 2 + math.pi * i / 14; row, ruv = [], []
        for j in range(24):
            th = 2 * math.pi * j / 24
            row.append(c0 + np.array([sgn * 0.04 * math.cos(ph) * math.cos(th), 0.035 * math.cos(ph) * math.sin(th), 0.0475 * math.sin(ph)]))
            ruv.append(uv_in('caul', j / 24, i / 14))
        pts.append(row); uvs.append(ruv)
    add_grid('cauls', pts, uvs, [[HW] * 24] * 15, lambda r, c0=c0: c0)
    CAUL += [p for row in pts for p in row]
CAUL = np.array(CAUL)
def caul_r(cx, cy, z, t, dz=0.012):
    """The cauls' distance from the axis (cx, cy) at height z round angle t, as surface_r."""
    d = np.array([math.sin(t), -math.cos(t)]); q = CAUL[np.abs(CAUL[:, 2] - z) < dz]
    rel = q[:, :2] - np.array([cx, cy]); a = rel @ d; perp = np.abs(rel @ np.array([-d[1], d[0]]))
    m = (a > 0) & (perp < 0.03)
    return a[m].max() if m.any() else 0.0

# --- her bun (Dave, 11 Dec: "Don't forget the ladies hair bun at the back under the head cloth"): in the back
# picture a coiled plait seen through the veil, about 6 cm across and 6.5 tall, its top tucked under the circlet (Dave, 11 Dec: "The hair bun is
# completely below the band rather than being partially under it"), on the back of her head (the body's own bun, higher, was flattened above). Half an ellipsoid standing 2 cm proud of the
# skull there, its pole straight back, the plait's turns round the pole.
zb_ = ZC - 0.022; hb_ = hp[np.abs(hp[:, 2] - zb_) < 0.01]; hb_ = hb_[np.abs(hb_[:, 0]) < 0.02]
by_ = hb_[:, 1].max() if len(hb_) else cy + 0.09
cb = np.array([0.0 if not len(hb_) else float(np.median(hb_[:, 0])), by_ - 0.004, zb_])
print('bun at', cb.round(3), flush=True)
pts, uvs = [], []
for i in range(11):
    a = math.pi * 0.62 * i / 10; row, ruv = [], []                     # (from the pole round to just past the rim)
    for j in range(24):
        th = 2 * math.pi * j / 24
        row.append(cb + np.array([0.031 * math.sin(a) * math.cos(th), 0.024 * math.cos(a), 0.0335 * math.sin(a) * math.sin(th)]))
        ruv.append(uv_in('plait', j / 24, min(1.0, i / 8)))
    pts.append(row); uvs.append(ruv)
add_grid('bun', pts, uvs, [[HW] * 24] * 11, lambda r: cb - np.array([0, 0.03, 0]))
PLAIT = np.array([p for row in pts for p in row])
def bun_r(cx, cy, z, t, dz=0.01):
    """The bun's distance from the axis (cx, cy) at height z round angle t, as surface_r."""
    d = np.array([math.sin(t), -math.cos(t)]); q = PLAIT[np.abs(PLAIT[:, 2] - z) < dz]
    rel = q[:, :2] - np.array([cx, cy]); a = rel @ d; perp = np.abs(rel @ np.array([-d[1], d[0]]))
    m = (a > 0) & (perp < 0.025)
    return a[m].max() if m.any() else 0.0

# --- the circlet: a thin gold band, over the veil (Dave, 11 Dec: "The gold band should be outside of the white
# headcloth as it functions to hold it in place"): on the brow, where the veil ends under it, close to the skin;
# round the sides and back just over the veil, drawn in under it, and over the bun
N = 64
# (its middle 1.671 m up and 1.9 cm tall in the pictures, rows 78 to 90: it had been 1.5 cm lower and 1.2 cm tall, with a
# quarter of its picture on its outer face, streaks; the diff sheet, 12 Dec)
ZB = ZC + 0.014
def circ_r(t, dz, off):
    s_ = max(surface_r(cx, cy, ZB + d_, t, hv) or 0.08 for d_ in (-0.009, 0.0, 0.009))
    r = s_ + off + 0.002
    return max(r, bun_r(cx, cy, ZB + dz, t, 0.002) + 0.003 + off - 0.006)
rows = []
for k, (dz, off) in enumerate(((-0.0095, 0.006), (0.0095, 0.006), (0.0095, 0.009), (-0.0095, 0.009))):
    rows.append([np.array([cx, cy, 0]) + circ_r(2 * math.pi * j / N, dz, off) * np.array([math.sin(2 * math.pi * j / N), -math.cos(2 * math.pi * j / N), 0]) + [0, 0, ZB + dz] for j in range(N)])
rows.append(rows[0])
add_grid('circlet', rows, [[uv_in('gold', abs((4 * j / N) % 2 - 1), (1, 0, 0, 1, 1)[k]) for j in range(N)] for k in range(5)], [[HW] * N] * 5, lambda r: np.array([cx, cy, ZB]))

# --- the veil: a dome over the head to the circlet, then open at the face (behind the cauls), falling behind
# the shoulders, longest at the back
VN = 56
def zbot(t):                                              # t 0: the front; the back is pi
    # (the back picture's hem: 1.198 m in the middle, 1.22 9 cm out, 1.257 at 16 cm, up over the arms; 12 Dec)
    s2 = math.sin(t) ** 2; return 1.197 + 0.1 * s2 + 0.08 * s2 ** 4 + 0.2 * max(0, math.cos(t)) ** 2
pts, uvs, wts = [], [], []
dome = 10; FACE = math.radians(57)                       # (FACE: how far round the face is open at the circlet)
def zdome(t):                                             # the dome's edge: at the circlet; in front, up to the crown
    # (in front, as her pictures: its edge runs from the crown, 1.1 cm under the top, down and back to the circlet 57
    # degrees round, her parted hair showing before it. Dave, 13 Dec, having checked the front picture: "indeed the
    # head cloth starts above the gold band showing her hair")
    a = abs(math.atan2(math.sin(t), math.cos(t))) / FACE
    return ZC + 0.004 if a >= 1 else ZC + 0.004 + (top - 0.011 - ZC - 0.004) * (1 - a ** 2)
for i in range(dome + 1):                                 # over the top: full rings, the last at its edge
    ph = math.pi / 2 * (1 - i / dome); row, ruv, rw = [], [], []
    for j in range(VN):
        t = 2 * math.pi * j / VN
        # (its edge down to the side pieces' top: it had stopped 1.7 cm above them, hair showing between, 11 Dec)
        z = zdome(t) + (top - zdome(t)) * math.sin(ph)
        # (close on the brow where the circlet goes over it, 4 mm; 12 mm higher up, and round the sides and back,
        # where it meets the side pieces)
        off = 0.012 - 0.008 * max(0.0, math.cos(t)) ** 1.5 * (1 - min(1.0, max(0.0, (z - ZC - 0.01) / 0.03)))
        # (drawn in under the circlet, which holds it: 5 mm off at the band, widening over 3 cm above; Dave,
        # 11 Dec: "the gold headband too wide, as you can see by looking at the guide image")
        off = min(off, 0.0015 + 0.0105 * min(1.0, max(0.0, (z - ZB - 0.012) / 0.03)))
        # (over the crown a half ellipsoid from the band to the top, never closer than the hair: the head's own
        # radius there had given it a flat top with corners; after Dave's ellipses, 12 Dec)
        e_ = ((surface_r(cx, cy, ZC, t, hv) or 0.08) + off) * math.sqrt(max(0.0, 1 - max(0.0, (z - ZC) / (top - ZC)) ** 2))
        r = (max(e_, (surface_r(cx, cy, z, t, hv) or 0.0) + 0.003) if z < top - 0.02 else e_) if i else 0.0
        row.append(np.array([cx + r * math.sin(t), cy - r * math.cos(t), z])); ruv.append(uv_in('veil', j / VN, 0.1 * i / dome)); rw.append(HW)   # (veil texels: a plain weave)
    pts.append(row); uvs.append(ruv); wts.append(rw)
add_grid('veil', pts, uvs, wts, lambda r: np.array([cx, cy, ZC - 0.04]))
# (down the sides and back: from the circlet down, round the back half and the sides behind the ears)
OPEN = math.radians(92)
VR = 30
def cols_at(z):                                          # (open from FACE at the circlet to OPEN 5 cm under it, behind the cauls' fronts)
    o = FACE + (OPEN - FACE) * min(1.0, max(0.0, (ZC + 0.004 - z) / 0.05)); return [o + (2 * math.pi - 2 * o) * j / (VN - 1) for j in range(VN)]
pts, uvs, wts = [], [], []
prev = None
for i in range(VR):
    f = i / (VR - 1); row, ruv, rw = [], [], []
    rr = []
    for j in range(VN):
        zz = ZC + 0.004 - f * (ZC + 0.004 - 1.3); t = cols_at(zz)[j]
        z = ZC + 0.004 - f * (ZC + 0.004 - zbot(t))
        r = surface_r(cx, cy, z, t) or 0.08
        # (Dave's front picture on avatar-fit.html, 11 Dec: the veil spreads from the circlet like a tent, 15.5 cm
        # each side by the chin, 20 cm down, rather than following the head: out 0.35 for each 1 it falls, most at
        # the sides; resting on the shoulders below. At the back it had stood out like a hood, seen walking)
        rc = surface_r(cx, cy, ZC, t, hv) or 0.08
        pin = 0.0015 + 0.0125 * min(1.0, 8 * f)                         # (close under the circlet, as the dome)
        r = max(r + pin, rc + pin + 0.35 * (ZC - z) * (0.1 + 0.9 * math.sin(t) ** 2))   # (the sides: at the back it hangs close)
        r = max(r, caul_r(cx, cy, z, t) + 0.006, bun_r(cx, cy, z, t) + 0.005)   # (outside the cauls and the bun)
        if prev is not None: r = max(r, prev[j] * 0.995)              # (it falls, it doesn't tuck in under the jaw)
        r = min(r, 0.23 if abs(math.sin(t)) > 0.8 else 0.26)
        rr.append(r)
        # (folds: Dave, 11 Dec: "The head cloth in the guide has folds unlike the model": soft vertical folds, as the
        # back picture's, from nothing at the circlet to 1.1 cm deep at the hem, about 7 cm apart round the back)
        # (deeper and sharper-crested: Dave, 11 Dec: "accentuate the contrast in the folds for the headcloth")
        sw = math.sin(16 * t + 0.6 * math.sin(5 * t))
        r = r + (0.02 * f ** 0.7) * math.copysign(abs(sw) ** 0.6, sw)
        p = np.array([cx + r * math.sin(t), cy - r * math.cos(t), z])
        row.append(p); ruv.append(uv_in('veil', j / (VN - 1), 0.1 + 0.9 * f))
        rw.append(HW if z > NECK[2] + 0.06 else nearest_weights(p))
    prev = rr
    pts.append(row); uvs.append(ruv); wts.append(rw)
add_grid('veil', pts, uvs, wts, lambda r: np.array([cx, cy, pts[r][0][2]]), closed=False)

# --- the body under the gown, tucked in (Dave, 11 Dec: "The skirt doesn't fit her waist and needs to be narrowed"):
# the gown (js/skirt.js, the lady's OUTFITS settings) hangs from a ring close round the waist, the Spine joint's
# height, straight down to a ring round the hips, then flares; her hips and seat bulge past that straight run by up to
# 6.5 mm (the surcoat's hem band had hidden it). Rather than stand the gown off her, the body below the waistline is
# brought inside it, 8 mm in, radially; nothing above the waistline moves, so the waistline is the gown's clean top
# edge. (The moves go in bodyMove with the bun's.)
GN, G_EASE, G_FLARE = 24, 0.005, 0.21                  # (as js/avatar.js OUTFITS.lady.skirt: ease, flare)
gzw, gzh = bone('Bip01 Spine')[2], bone('Bip01 Pelvis')[2] - 0.06
mm = (np.abs(CO[:, 2] - gzh) < 0.04) & (np.abs(CO[:, 0]) < 0.3); gcy = (CO[mm, 1].min() + CO[mm, 1].max()) / 2
def gband(lo, hi, tol=0.15):
    q = CO[(CO[:, 2] >= lo) & (CO[:, 2] <= hi) & (np.abs(CO[:, 0]) <= 0.3)]
    ang = np.arctan2(q[:, 1] - gcy, q[:, 0]); rr = np.hypot(q[:, 0], q[:, 1] - gcy); r = np.zeros(GN)
    for g in range(GN):
        ph = 2 * math.pi * g / GN; d = np.abs(np.arctan2(np.sin(ang - ph), np.cos(ang - ph))); k = d < math.pi / GN + tol
        if k.any(): r[g] = (rr[k] * np.cos(d[k])).max()
    return np.maximum(r, (np.roll(r, 1) + np.roll(r, -1)) / 2 - 0.01)   # (js/skirt.js: no dips between bins)
g_rw = gband(gzw - 0.02, gzw + 0.015, 0.04) + 0.007; g_rh = gband(gzh - 0.05, gzw - 0.03) + G_EASE
def gown_r(z, ph):
    """The gown's distance from (0, gcy) at height z, round angle ph (js/skirt.js's: 0 at +x, pi/2 at the back, +y)."""
    g = (ph % (2 * math.pi)) / (2 * math.pi) * GN; g0 = int(g) % GN; g1 = (g0 + 1) % GN; w = g - int(g)
    a, b = g_rw[g0] * (1 - w) + g_rw[g1] * w, g_rh[g0] * (1 - w) + g_rh[g1] * w
    if z >= gzh: return a + (b - a) * (gzw - z) / (gzw - gzh)
    return b + (gzh - z) * math.tan(G_FLARE)
tucked = 0
for i in range(len(CO)):
    x, y, z = CO[i]
    if limb[i] or not (gzh - 0.12 < z < gzw - 0.002): continue
    ph = math.atan2(y - gcy, x); r = math.hypot(x, y - gcy)
    lim = gown_r(z, ph) * math.cos(math.pi / GN) - 0.008     # (inside the chord between two chains)
    if r <= lim: continue
    q = np.array([lim * math.cos(ph), gcy + lim * math.sin(ph), z])
    moves.append([*np.round(CO[i], 5), *np.round(q, 5), round(math.cos(ph), 4), round(math.sin(ph), 4), 0.0]); CO[i] = q; tucked += 1
print('under the gown: tucked', tucked, 'vertices', flush=True)

# --- the base body's bikini strings under the skin (Dave: "the white line on her right shoulder"): Rocketbox's body
# wears a halter bikini, modelled; its strings stand off the skin from the cups up beside the neck and round behind it,
# and its back band round the ribs. Neither picture sees a string squarely, so they took light colours (the veil's,
# the fur's): a thin pale line from her neck down to the bust. The strings' vertices (those with texels in the base
# texture's band island) go 6 mm under the skin at the nearest body vertex that isn't the bikini's.
uvl = me.uv_layers.active.data; vuv = {}
for poly in me.polygons:
    for li in poly.loop_indices: vuv.setdefault(me.loops[li].vertex_index, []).append(tuple(uvl[li].uv))
bik = np.array([i in vuv and any(0.765 < 1 - q[1] < 0.85 and 0.28 < q[0] < 0.73 for q in vuv[i]) for i in range(len(CO))])
bik_cups = np.array([i in vuv and all(1 - q[1] > 0.765 and 0.28 < q[0] < 0.73 for q in vuv[i]) for i in range(len(CO))])
skin_i = np.array([i for i in range(len(CO)) if not bik_cups[i] and not limb[i]])
VN = np.array([v.normal for v in me.vertices]) @ M[:3, :3].T; VN /= np.linalg.norm(VN, axis=1, keepdims=True) + 1e-9
# --- her bust under the surcoat (Dave, 12 Dec: "the RocketBox women used as a prototype has protruding breasts in contrast
# to the guide picture from the side"): the base body's bust stands 3.5 cm proud of the ribs with a hollow under it;
# in the side picture the surcoat slopes from the neck to the bust and falls straight from there. The front of the
# torso is brought onto such a surface: half an ellipse across, its depth A(z) even from the waist to the bust, then
# sloping to the chest, easing into the body at the waist, the collarbones and the sides. Her back likewise: a step of
# 1 to 1.5 cm across it at 1.21 m (the bikini's band) had shown as the ragged edge of a cape; a smooth surface fitted
# through the back's own vertices takes it out.
YC = 0.03
def ease(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def bust_y(x, z):
    A = np.interp(z, [1.04, 1.10, 1.16, 1.22, 1.27, 1.31, 1.34, 1.37, 1.40, 1.44], [.113, .117, .119, .120, .117, .106, .094, .075, .050, .02])
    return YC - A * np.sqrt(np.clip(1 - (x / np.interp(z, [1.04, 1.30], [.14, .165])) ** 2, 0.05, 1))
bw = lambda x, z: ease(1.05, 1.10, z) * (1 - ease(1.35, 1.41, z)) * (1 - ease(.11, .145, np.abs(x)))
bz = (CO[:, 2] > 1.05) & (CO[:, 2] < 1.42) & (np.abs(CO[:, 0]) < .15) & ~limb
bk = bz & (CO[:, 1] > YC) & (VN[:, 1] > 0.1) & ~bik
terms = lambda x, z: np.stack([x ** i * (z - 1.23) ** j for i in (0, 2, 4) for j in range(4)], -1)
fit_ = np.linalg.lstsq(terms(CO[bk, 0] / .1, CO[bk, 2]), CO[bk, 1], rcond=None)[0]
back_y_ = lambda x, z: terms(np.asarray(x) / .1, np.asarray(z)) @ fit_
shaped = 0; mi_ = {}
for i in np.nonzero(bz & ~bik)[0]:
    x, y, z = CO[i]; fr_ = y < YC and VN[i, 1] < 0.3
    if not fr_ and not bk[i]: continue
    Y = bust_y if fr_ else back_y_; w = float(bw(x, z))
    if w < 0.01: continue
    q = np.array([x, y + w * (float(Y(x, z)) - y), z]); e = 0.004
    nx, nz = (float(Y(x + e, z)) - float(Y(x - e, z))) / (2 * e), (float(Y(x, z + e)) - float(Y(x, z - e))) / (2 * e)
    n = np.array([nx, -1, nz]) if fr_ else np.array([-nx, 1, -nz]); n = (1 - w) * VN[i] + w * n / np.linalg.norm(n); n /= np.linalg.norm(n)
    moves.append([*np.round(CO[i], 5), *np.round(q, 5), *np.round(n, 4)]); CO[i] = q; VN[i] = n; mi_[i] = len(moves) - 1; shaped += 1
print('bust and back shaped:', shaped, 'vertices', flush=True)
sunk = 0
for i in np.nonzero(bik)[0]:
    j = skin_i[np.argmin(np.linalg.norm(CO[skin_i] - CO[i], axis=1))]
    q = CO[j] - 0.006 * VN[j]
    if bz[i]:   # (under the surcoat its band and cups are the only surface there is: sunk, they left a groove across her
        # back and lines over her bust; onto the shaped surface instead, 12 Dec)
        x, y, z = CO[i]; w = float(bw(x, z)); Y = bust_y if y < YC else back_y_; q = (1 - w) * q + w * np.array([x, float(Y(x, z)), z])
        n = np.array([(float(Y(x + .004, z)) - float(Y(x - .004, z))) / .008, -1, (float(Y(x, z + .004)) - float(Y(x, z - .004))) / .008]) * (1 if y < YC else -1)
        n = (1 - w) * VN[j] + w * n / np.linalg.norm(n); n /= np.linalg.norm(n) + 1e-9
    else: n = VN[j]
    moves.append([*np.round(CO[i], 5), *np.round(q, 5), *np.round(n, 4)]); CO[i] = q; mi_[i] = len(moves) - 1; sunk += 1
# (laid flat, the rims of its cups and band fold over on the cloth: slivers facing inward, drawn dark, dashes on her
# bust; each folded triangle's shortest edge is drawn to a point, twins at a texture seam together, 12 Dec)
twin = {}
for i in mi_: twin.setdefault(tuple(moves[mi_[i]][:3]), []).append(i)
def fold_(v):
    n = np.cross(CO[v[1]] - CO[v[0]], CO[v[2]] - CO[v[0]]); c = CO[list(v)].mean(0)
    return n[1] * (1 if c[1] < YC else -1) > 1e-9 and float(bw(c[0], c[2])) > 0.3
folded = 0
tri_ = [tuple(t.vertices) for t in me.loop_triangles] if len(me.loop_triangles) else [tuple(q.vertices) for q in me.polygons]
tri_ = [v for v in tri_ if all(i in mi_ for i in v)]
for _ in range(4):
    for v in tri_:
        if not fold_(v): continue
        a, b = min(((v[0], v[1]), (v[1], v[2]), (v[2], v[0])), key=lambda e: np.linalg.norm(CO[e[0]] - CO[e[1]]))
        if np.linalg.norm(CO[a] - CO[b]) > 0.012: continue
        for i in twin[tuple(moves[mi_[a]][:3])]: CO[i] = CO[b]; moves[mi_[i]][3:6] = np.round(CO[b], 5); folded += 1
print('folded slivers closed (moved):', folded, 'still folded', sum(fold_(v) for v in tri_), flush=True)
print('bikini strings under the skin:', sunk, 'vertices', flush=True)

# --- fuller sleeves (Dave, 11 Dec: "Yes, carry on", to her sleeves): measured across the arm in the front picture
# (column by column, the outline's run down through the arm, on the fit page), her green sleeves are 18-25% wider than
# the bare arm: 59 px against 72-79 px on the upper arm (644 px/m: about 2 cm), 49-63 against 57-71 on the forearm,
# the extra mostly below the arm: the cloth hangs. The arm's surface is moved out from its bones' line by that much
# (half the width each side), easing off into the shoulder and to nothing at the wrist's cuff, where the hand begins.
def arm_out(t):
    """Extra radius at t along the arm (shoulder 0, elbow 0.5, wrist 1)."""
    if t < 0.08: return 0.011 * max(0.0, t / 0.08)        # (easing in from the shoulder joint)
    if t < 0.45: return 0.011
    if t < 0.6: return 0.011 - 0.005 * (t - 0.45) / 0.15
    if t < 0.93: return 0.006 - 0.002 * (t - 0.6) / 0.33
    return 0.004 * max(0.0, (1.0 - t) / 0.07)
fuller = 0
for S in ('L', 'R'):
    sh, el, wr = bone(f'Bip01 {S} UpperArm'), bone(f'Bip01 {S} Forearm'), bone(f'Bip01 {S} Hand')
    for i in range(len(CO)):
        if not (dom[i].startswith(f'Bip01 {S}') and any(k in dom[i] for k in ('UpperArm', 'Forearm', 'Twist', 'UpArm'))): continue
        best = None
        for a, b, t0 in ((sh, el, 0.0), (el, wr, 0.5)):
            ab = b - a; u = float(np.clip(np.dot(CO[i] - a, ab) / np.dot(ab, ab), 0, 1)); q = a + u * ab
            d = np.linalg.norm(CO[i] - q)
            if best is None or d < best[0]: best = (d, q, t0 + 0.5 * u)
        d, q, t = best; e = arm_out(t)
        if e <= 0 or d < 1e-4: continue
        n = (CO[i] - q) / d
        new = CO[i] + n * e * (0.7 - 0.5 * n[2])          # (most below, little above: the cloth hangs; checked on the fit page)
        moves.append([*np.round(CO[i], 5), *np.round(new, 5), *np.round(n, 4)]); CO[i] = new; fuller += 1
print('fuller sleeves: moved', fuller, 'vertices', flush=True)

# --- her shoes (Dave, 11 Dec: "Yes, carry on", to her shoes; her feet were bare under the gown, the body's own pale
# trainers' texels on them): the lord's loft (py/blender/lord_garments.py shoe), a ring round the outside of the foot's
# points at each slice heel to toe, 4 mm clear, smoothed, closed; her picture's are soft brown leather, a little pointed,
# so the toe is drawn out 1.2 cm forward to a narrower end.
def shoe(S):
    fb = bone(f'Bip01 {S} Foot')
    pool = np.array([i for i, n in enumerate(dom) if n in (f'Bip01 {S} Foot', f'Bip01 {S} Toe0') and CO[i, 2] < fb[2] + 0.015])
    if not len(pool): pool = np.array([i for i, n in enumerate(dom) if n.startswith(f'Bip01 {S} Foot') or n.startswith(f'Bip01 {S} Toe')])
    Q = CO[pool]; y0, y1 = Q[:, 1].min(), Q[:, 1].max()             # (the toe at y0: the front is -y)
    NS, NR = 22, 28; rows = []
    for k in range(NS):
        y = y0 + (y1 - y0) * (0.5 - 0.5 * math.cos(math.pi * k / (NS - 1)))
        q = Q[np.abs(Q[:, 1] - y) < max(0.006, (y1 - y0) / NS)]
        if len(q) < 3: q = Q[np.argsort(np.abs(Q[:, 1] - y))[:6]]
        c = np.array([q[:, 0].mean(), (q[:, 2].min() + q[:, 2].max()) / 2])
        rel = q[:, [0, 2]] - c; ring = []
        for j in range(NR):
            th = 2 * math.pi * j / NR; dv = np.array([math.cos(th), math.sin(th)])
            a_ = rel @ dv; perp = np.abs(rel @ np.array([-dv[1], dv[0]])); m = perp < 0.012
            ring.append((a_[m].max() if m.any() else a_.max()) + 0.004)
        rows.append((y, c, np.array(ring)))
    R = np.array([r[2] for r in rows]); Cc = np.array([r[1] for r in rows])
    for _ in range(3):
        R = 0.5 * R + 0.25 * (np.roll(R, 1, 1) + np.roll(R, -1, 1))
        R[1:-1] = 0.5 * R[1:-1] + 0.25 * (R[:-2] + R[2:]); Cc[1:-1] = 0.5 * Cc[1:-1] + 0.25 * (Cc[:-2] + Cc[2:])
    taper = np.sin(np.linspace(0, math.pi, NS)) ** 0.35; taper[0] = taper[-1] = 0.02
    sole_z = Q[:, 2].min() - 0.004
    pts, uvs, wts, centres = [], [], [], []
    for k, (y, _, _) in enumerate(rows):
        f = max(0.0, 1 - k / 5)                                         # (the toe's first slices: drawn out forward)
        yy = y - 0.012 * f ** 1.5; row, ruv, rw = [], [], []
        for j in range(NR):
            th = 2 * math.pi * j / NR; r = R[k, j] * taper[k] * (1 - 0.25 * f)
            p = np.array([Cc[k, 0] + r * math.cos(th), yy, Cc[k, 1] + r * math.sin(th)])
            p[2] = max(p[2], sole_z)
            row.append(p); ruv.append(uv_in('leather', j / NR, k / (NS - 1))); rw.append(nearest_weights(p, pool))
        pts.append(row); uvs.append(ruv); wts.append(rw); centres.append(np.array([Cc[k, 0], yy, Cc[k, 1]]))
    add_grid('shoes', pts, uvs, wts, lambda r, ce=centres: ce[r])
for S in ('L', 'R'): shoe(S)

# --- normals and the files
P = np.array(P); T = np.array(TRI)
fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
NR = np.zeros_like(P)
for k in range(3): np.add.at(NR, T[:, k], fn)
NR /= np.linalg.norm(NR, axis=1, keepdims=True) + 1e-12
names = sorted({n for w in BW for n, _ in w})
out = {'note': 'py/blender/lady_garments.py', 'pos': np.round(P, 5).ravel().tolist(), 'nrm': np.round(NR, 4).ravel().tolist(),
       'uv': np.round(np.array(UV), 5).ravel().tolist(), 'bones': names,
       'bi': [[names.index(n) for n, _ in w] + [0] * (4 - len(w)) for w in BW],
       'bw': [[round(x, 4) for _, x in w] + [0] * (4 - len(w)) for w in BW],
       'tris': T.ravel().tolist(), 'parts': parts, 'bodyMove': moves}
json.dump(out, open(os.path.join(out_dir, 'lady-garments.json'), 'w'), separators=(',', ':'))
img = bpy.data.images.new('g', TEX, TEX, alpha=True); img.pixels[:] = atlas[::-1].ravel()
img.filepath_raw = os.path.join(out_dir, 'lady-garments.png'); img.file_format = 'PNG'; img.save()
print('garments', len(P), 'vertices', len(T), 'triangles', {k: sum(c for _, c in v) for k, v in parts.items()}, flush=True)
