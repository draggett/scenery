"""
The nun's garments (Dave, 13 Dec: "The 3 images for the nun are in the guides folder"; notes/gemini-prompts.md): her
veil (black, lined white, a dome over the head from the wimple's band, open at the face, falling to the middle of her
back), the habit's wide sleeves, the scapular's back above the belt, black shoes; built round Rocketbox's
Sports_Female_01 as py/blender/lady_garments.py builds the lady's (whose bun, bust and veil code this follows) and
py/blender/monk_garments.py the monk's (his sleeves and scapular). Her white wimple lies on her head, neck and
shoulders: painted from the pictures (project_outfit.py).

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/nun_garments.py -- FRONT BACK GUIDE_DIR OUT_DIR

Writes OUT_DIR/nun-garments.json (with bodyMove: the bun flattened, the bust laid flat, the body tucked inside the
habit) and nun-garments.png.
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

# --- the atlas: four slots in the free corner
atlas = np.zeros((TEX, TEX, 4), np.float32)
widths = {'veil': 110, 'lining': 110, 'leather': 110, 'cloth': 110, 'belt': 110}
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
# (the veil's black and the wimple's white: the pictures' own, their medians, woven; the habit's black for the sleeves'
# turned-in edges; shoes black leather)
bv = pic['back'][300:420, 380:450, :3].reshape(-1, 3); VEIL = np.median(bv[bv.max(1) < 0.3], 0)
fw = pic['front'][230:280, 360:470, :3].reshape(-1, 3); LINEN = np.median(fw[fw.min(1) > 0.6], 0)
print('veil', VEIL.round(3), 'linen', LINEN.round(3), flush=True)
put('veil', weave(VEIL, 0.06)); put('lining', weave(LINEN, 0.03)); put('cloth', weave(VEIL * 0.8, 0.05))
def leather(n=64, m=128):
    uu = (np.arange(m) + 0.5) / m; g2 = rng.normal(size=(n, m)); g2 = 0.6 * g2 + 0.1 * (np.roll(g2, 1, 0) + np.roll(g2, -1, 0) + np.roll(g2, 1, 1) + np.roll(g2, -1, 1))
    dist = lambda a, b: np.minimum(np.abs(a - b), 1 - np.abs(a - b))
    sheen = 0.12 * np.exp(-(dist(uu, 0.25) / 0.06) ** 2) + 0.05 * np.exp(-(dist(uu, 0.25) / 0.16) ** 2)
    sole = np.exp(-(dist(uu, 0.75) / 0.07) ** 2)
    lc = np.array([0.06, 0.055, 0.055])[None, None] * (1 + 0.1 * g2[..., None]) + sheen[None, :, None]
    lc = lc * (1 - sole[None, :, None]) + np.array([0.03, 0.028, 0.028])[None, None] * sole[None, :, None]
    return np.clip(lc, 0, 1)
put('leather', leather())
# (her belt's brown leather: her pictures' (0.37, 0.25, 0.19), a fine grain, its edges darker; across, round her; down,
# its width)
_bl = weave([0.37, 0.25, 0.19], 0.08); _e = np.linspace(0, 1, _bl.shape[0])[:, None, None]
put('belt', np.clip(_bl * (0.65 + 0.35 * np.minimum(1, np.minimum(_e, 1 - _e) / 0.15)), 0, 1))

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


# (no cauls, bun or circlet: the veil sits on her head, the wimple's band across her brow at the circlet's height)
def caul_r(cx, cy, z, t, dz=0.012): return 0.0
def bun_r(cx, cy, z, t, dz=0.01): return 0.0
ZB = ZC + 0.014

# --- the wimple and the veil (Dave, 13 Dec: "The nun's cowl seems to be in 3 pieces rather than a single piece: top of
# head, back of head and the rest that flows over her shoulders. Underneath the cowl, the wimple is incomplete"; the
# wimple, as Gemini describes it: wrapped closely round her chin, throat and neck, framing the face; a smooth white band
# across the upper forehead meeting the veil; resting over the upper chest and shoulders beneath the veil). As her
# pictures (644 px/m): the band from 1.705 m down to her brows at 1.646; the face open between, about 7 cm each side, to
# the chin at 1.51; under the chin to the throat, then out over the chest and shoulders as a short cape to 1.377. The
# veil is one surface now, crown to hem: a dome down to the band's top, its front edge an arch over the band and down
# beside the face, the rest falling behind, spreading to 15.5 cm each side by the chin.
# Both grids run round the head from their front edge (t = o(z), the opening's half angle at that height; 0 where the
# cloth is whole across the front) to its mirror, 2 pi - o, so each is a single sheet; their seams in front, where
# the first and last columns meet, have their normals shared (see the normals, below).
VN = 56
ZBT, ZBB, ZCHIN, ZCAPE = 1.715, 1.646, 1.51, 1.377          # (the band's top, under the veil's edge at 1.703; its bottom)
FW = math.radians(62)                                       # (the face's half opening at the cheeks)
def lining(pts, wts, centre_of, closed=True, slot='lining'):
    """The veil's lining (white, or the veil's black): its points 2 mm in toward the head's axis, its faces turned inward."""
    lp = [[p + np.array([cx - p[0], cy - p[1], 0]) * (0.002 / max(1e-3, math.hypot(cx - p[0], cy - p[1]))) for p in row] for row in pts]
    luv = [[uv_in(slot, j / max(1, len(row) - 1), i / max(1, len(lp) - 1)) for j in range(len(row))] for i, row in enumerate(lp)]
    n0 = len(TRI); add_grid('veil', lp, luv, wts, centre_of, closed)
    for k in range(n0, len(TRI)): a, b, c = TRI[k]; TRI[k] = (a, c, b)
def blend_w(a, b, s):
    """Bone weights a and b mixed, s of b."""
    d = {}
    for n, w in a: d[n] = d.get(n, 0) + (1 - s) * w
    for n, w in b: d[n] = d.get(n, 0) + s * w
    top4 = sorted(d.items(), key=lambda q: -q[1])[:4]; sm = sum(w for _, w in top4)
    return [(n, w / sm) for n, w in top4]
def cowl_w(z, p):
    """The cowl's bone weights (Dave, 13 Dec: "The cowl should deform as the nun turns her head"): the head's alone from
    the chin up, the neck's and shoulders' alone from the base of the neck down, eased between them down the neck, so turning her head twists the cloth round her neck and carries it a little over her shoulders, rather than
    turning it whole or tearing it at one height."""
    s = min(1.0, max(0.0, (1.53 - z) / 0.12)); s = s * s * (3 - 2 * s)   # (the head's down to the chin: blended from the brows, the wimple under the jaw had lagged behind it)
    return HW if s <= 0 else blend_w(HW, nearest_weights(p), s)
def cols(o): return [o + (2 * math.pi - 2 * o) * j / (VN - 1) for j in range(VN)]

# the wimple's radius round the head's axis, on a regular ring of angles, row by row down: close over the head and
# face (3 to 4 mm), never falling in by more than its drop (under the chin to the throat, a 45 degree slope; over the
# chest), resting 8 mm over the chest and shoulders below the throat
TA = np.linspace(0, 2 * math.pi, 145)
WZ = np.concatenate([np.linspace(ZBT, ZCHIN, 50), np.linspace(ZCHIN, ZCAPE, 36)[1:]])
WR = np.zeros((len(WZ), len(TA)))
for i, z in enumerate(WZ):
    for j, t in enumerate(TA):
        s_ = surface_r(cx, cy, z, t, body_pool, 0.008 if z > ZCHIN else 0.016)
        r = (s_ or 0.06) + (0.0035 if z > ZCHIN else 0.008)
        if i: r = max(r, WR[i - 1, j] - 1.0 * (WZ[i - 1] - z))
        WR[i, j] = min(r, 0.2)
for _ in range(2):                                          # (smoothed round, so it reads as cloth)
    WR = 0.5 * WR + 0.25 * (np.roll(WR, 1, 1) + np.roll(WR, -1, 1)); WR[:, -1] = WR[:, 0]
_lo = WZ < ZCHIN + 0.01                                     # (and down the neck and cape: it had stood in ridges, row by row)
for _ in range(12):
    sm = WR.copy(); sm[1:-1] = 0.5 * WR[1:-1] + 0.25 * (WR[:-2] + WR[2:]); sm[-1] = 0.5 * WR[-1] + 0.5 * WR[-2]
    WR = np.where(_lo[:, None], np.maximum(sm, WR - 0.002), WR)
# (the two soft folds across the cape below her throat, as her front picture's, at 1.459 and 1.43 m: 4 and 3 mm proud,
# most in front; Dave, 13 Dec: "the two folds around her neck below as per the front-view guide")
for zf, hf in ((1.459, 0.004), (1.43, 0.003)):
    WR += hf * np.exp(-((WZ[:, None] - zf) / 0.006) ** 2) * np.clip(0.5 + 0.8 * np.cos(TA)[None, :], 0, 1)
def wimple_r(z, t):
    i = np.interp(z, WZ[::-1], np.arange(len(WZ))[::-1]); i0 = int(min(len(WZ) - 2, i)); a = i - i0
    rr = (1 - a) * WR[i0] + a * WR[i0 + 1]
    return float(np.interp(t % (2 * math.pi), TA, rr))
def face_open(z):
    """The face's half opening at height z: from nothing above the brows, round as a rounded rectangle to the chin."""
    if z >= ZBB + 0.004 or z <= ZCHIN: return 0.0
    s = (ZBB + 0.004 - z) / (ZBB + 0.004 - ZCHIN)
    return FW * max(0.0, 1 - abs(2 * s - 1) ** 5) ** 0.2
# (painted from her pictures: Dave, 13 Dec: "We might be able to improve on the wimple too by painting it as a texture
# close around her face with the two folds around her neck below as per the front-view guide". Its own part of the body
# texture, the largest no texel of hers uses: 640 by 96 texels across its top; across, round her, most of it in front
# (u = g(t / 2 pi), its slope 2.5 in front, nothing behind, where the veil hides it); down, its rows. Each texel's point
# on the wimple, seen from the front, or from the side at her sides, takes the picture's colour where that is white
# linen, its plain weave elsewhere: under the veil, at the face's edge)
WSLOT = (704 + 3, 0 + 3, 1344 - 3, 96 - 3)
def g_(q): return 0.5 + 0.5 * math.copysign(abs(2 * q - 1) ** 2.5, q - 0.5)
def g_inv(u): return 0.5 + 0.5 * np.sign(u - 0.5) * np.abs(2 * u - 1) ** 0.4
def wimple_uv(t, i):
    x0, y0, x1, y1 = WSLOT; u = g_((t % (2 * math.pi)) / (2 * math.pi)) if t < 2 * math.pi - 1e-9 else 1.0
    return [(x0 + u * (x1 - x0)) / TEX, (y0 + (i / (len(WZ) - 1)) * (y1 - y0)) / TEX]
pic['side'] = load(front_p.replace('-front', '-side'))
SIDE_SIGN = 1 if frame.get('side_from', '+x') == '+x' else -1
def paint_wimple():
    x0, y0, x1, y1 = WSLOT; W_, H_ = x1 - x0 + 6, y1 - y0 + 6
    uu = (np.arange(W_) - 3 + 0.5) / (x1 - x0); vv = np.clip((np.arange(H_) - 3 + 0.5) / (y1 - y0), 0, 1)
    U, V = np.meshgrid(np.clip(uu, 0, 1), vv); T = 2 * math.pi * g_inv(U)
    Z = np.interp(V * (len(WZ) - 1), np.arange(len(WZ)), WZ)
    R = np.array([[wimple_r(Z[a, b], T[a, b]) for b in range(W_)] for a in range(H_)])
    Px, Py = cx + R * np.sin(T), cy - R * np.cos(T); s = PH / SCALE
    cf = np.clip(np.cos(T), 0, 1) ** 1.5; cs = np.clip(np.abs(np.sin(T)) - 0.3, 0, 1) ** 1.5
    fx = PW / 2 + (Px - C[0]) * s; fy = PH / 2 - (Z - C[2]) * s
    sx = PW / 2 - (Py - C[1]) * s * FRONT_SIGN * SIDE_SIGN
    colf = sample(pic['front'], fx.ravel(), fy.ravel()).reshape(H_, W_, -1)[..., :3]
    cols_ = sample(pic['side'], sx.ravel(), fy.ravel()).reshape(H_, W_, -1)[..., :3]
    lin = weave(LINEN, 0.03, 64); plain = lin[np.arange(H_) % 64][:, np.arange(W_) % 64]
    def white(c): return (c.min(-1) > 0.38) & (c.max(-1) - c.min(-1) < 0.16)
    wf = cf * white(colf); ws = cs * white(cols_); wsum = wf + ws
    col = (wf[..., None] * colf + ws[..., None] * cols_ + 1e-3 * plain) / (wsum + 1e-3)[..., None]
    col = np.where((wsum > 0.05)[..., None], col, plain)
    # (over her shoulders, from the veil's edge back, the veil's black: it had come through as white specks; Dave, 21 Dec)
    col = np.where(((np.minimum(T, 2 * math.pi - T) > math.radians(76)) & (Z < 1.47) & (R > 0.15))[..., None], VEIL[:3], col)
    atlas[y0 - 3:y1 + 3, x0 - 3:x1 + 3, :3] = col; atlas[y0 - 3:y1 + 3, x0 - 3:x1 + 3, 3] = 1
    print('wimple painted from the pictures:', round(float((wsum > 0.05).mean()) * 100), '% of its texels', flush=True)
paint_wimple()
pts, uvs, wts = [], [], []
for i, z in enumerate(WZ):
    row, ruv, rw = [], [], []
    for j, t in enumerate(cols(face_open(z))):
        r = wimple_r(z, t); p = np.array([cx + r * math.sin(t), cy - r * math.cos(t), z])
        row.append(p); ruv.append(wimple_uv(t, i)); rw.append(cowl_w(z, p))
    pts.append(row); uvs.append(ruv); wts.append(rw)
add_grid('wimple', pts, uvs, wts, lambda r: np.array([cx, cy, WZ[r] + 0.02]), closed=False)
print('wimple:', len(WZ), 'rows, face open', round(math.degrees(FW)), 'degrees at the cheeks', flush=True)

def zbot(t):                                              # t 0: the front; the back is pi
    # (her back picture: the veil's hem 1.107 m in the middle, 1.20 at her shoulders; higher in front of them)
    s2 = math.sin(t) ** 2; return 1.107 + 0.093 * s2 + 0.2 * max(0, math.cos(t)) ** 2
ZD = 1.703                                                 # (the veil's front edge, on the band)
OPEN = math.radians(84)
def veil_open(zz):                                        # (its front edge: an arch over the band, then down beside the face)
    # (smoothly from nothing at the band's top: it had opened 29 degrees in its first row, a crease over the brow; Dave,
    # 13 Dec: "some small defects in the nun's cowl where the pieces join")
    q = min(1.0, max(0.0, (ZD - zz) / 0.07)); return OPEN * q * q * (3 - 2 * q)
dome, VR = 12, 34
# (behind, it falls straight from the back of her head, not following her back in: Dave, 13 Dec: "The cowl should fall
# straight down to brush against the side of her bottom". Her side picture: its back 1.5 cm behind her head's at 1.6 m,
# leaning out 14.5 cm for each metre down, 13 cm behind her waist at the hem)
_m = (np.abs(CO[:, 2] - 1.6) < 0.006) & (np.abs(CO[:, 0]) < 0.03) & ~limb; YHB = CO[_m, 1].max()
def back_line(z): return YHB + 0.0155 + 0.145 * max(0.0, 1.6 - z)
print('veil: head back at 1.6 m, y', round(YHB, 3), flush=True)
pts, uvs, wts = [], [], []
prev = None
rows = [('dome', i / dome) for i in range(dome + 1)] + [('fall', (k / VR) ** 1.5) for k in range(1, VR + 1)]   # (closer rows under the arch)
for i, (kind, f) in enumerate(rows):
    row, ruv, rw, rr = [], [], [], []
    for j in range(VN):
        if kind == 'dome':
            t = 2 * math.pi * j / (VN - 1)
            ph = math.pi / 2 * (1 - f); z = ZD + (top + 0.006 - ZD) * math.sin(ph)
            rc = max(surface_r(cx, cy, ZD, t, hv) or 0.08, wimple_r(ZD, t)) + 0.005
            e_ = rc * math.cos(ph) ** 0.85 if f < 1 else rc
            r = max(e_, (surface_r(cx, cy, z, t, hv) or 0.0) + 0.005) if f > 0 else 0.0
            if f > 0 and z < top - 0.01: r = max(r, wimple_r(min(z, ZBT), t) + 0.005)
        else:
            zz = ZD - f * (ZD - 1.3); t = cols(veil_open(zz))[j]
            z = ZD - f * (ZD - zbot(t))
            rc = max(surface_r(cx, cy, ZD, t, hv) or 0.08, wimple_r(ZD, t)) + 0.005
            r = (surface_r(cx, cy, z, t) or 0.08) + 0.012
            # (from the front, straight down at 20 degrees from the vertical: Dave, 13 Dec, "from the front, the nun's veil
            # should run down straight at perhaps 20 degrees from the vertical, see the guide image". Her back picture:
            # 11.2 cm out at 1.6 m, 16.5 at 1.45, out 0.36 for each 1 down. It had spread out 0.5 from the band, too
            # wide by the chin, then been held at 23 cm, so it bent in)
            s2_ = math.sin(t) ** 2; xl = max(rc, 0.112 + 0.36 * (1.6 - max(z, 1.43)))   # (to her shoulders; below them straight down: carried on to the hem, 27 cm out, it stood out like wings over her lowered arms, which in her pictures are raised)
            r = max(r, rc * (1 - s2_) + xl * s2_)
            if z > ZCAPE - 0.01: r = max(r, wimple_r(z, t) + 0.006)            # (outside the wimple)
            if prev is not None: r = max(r, prev[j] * 0.995)                   # (it falls, it doesn't tuck in)
            if math.cos(t) < -0.7 and z < 1.6:                                  # (behind: out to the straight line)
                # (only behind, from 45 degrees off the back: pushed out along the radius, the line had swung the veil far
                # out beside her, 20 cm at the chin, seen from the front; 13 Dec)
                wb = min(1.0, (-math.cos(t) - 0.7) / 0.25); wb = wb * wb * (3 - 2 * wb)
                rt = (back_line(z) - cy) / -math.cos(t)
                if rt > r: r = r + wb * (rt - r)
            r = min(r, 0.3)
            # (the cowl as one: Dave, 13 Dec: "There are some small defects in the nun's cowl where the pieces join.
            # Wouldn't it be easier to use a single mesh for the cowl as a whole?" The veil's front edge curls in over
            # its last 25 degrees to rest on the wimple, beside the face and down to the cape's hem, so no gap shows
            # between them; a straight strip of lining from its edge back to the wimple had read as a flap)
            if z > ZCAPE:
                o_ = veil_open(zz); d_ = min(t - o_, 2 * math.pi - o_ - t)
                q_ = min(1.0, d_ / math.radians(25)); q_ = q_ * q_ * (3 - 2 * q_)
                q_ = max(q_, min(1.0, (ZCAPE + 0.03 - z) / 0.03))                # (easing out above the cape's hem)
                c_ = 0.004 + 0.005 * min(1.0, max(0.0, (1.5 - z) / 0.03))         # (9 mm over the shoulders: the wimple had come through; 21 Dec)
                r = wimple_r(z, t) + c_ + (r - wimple_r(z, t) - c_) * q_
        rr.append(r)
        if kind == 'fall':
            sw = math.sin(16 * t + 0.6 * math.sin(5 * t)); r = r + (0.016 * f ** 0.7) * math.copysign(abs(sw) ** 0.6, sw)   # (soft folds, as her back picture's)
            if z > ZCAPE - 0.01: r = max(r, wimple_r(z, t) + (0.009 if z < 1.49 else 0.006))   # (the folds' hollows outside the wimple too)
        p = np.array([cx + r * math.sin(t), cy - r * math.cos(t), z])
        row.append(p); ruv.append(uv_in('veil', j / (VN - 1), i / (len(rows) - 1)))
        rw.append(cowl_w(z, p))
    prev = rr
    pts.append(row); uvs.append(ruv); wts.append(rw)
add_grid('veil', pts, uvs, wts, lambda r: np.array([cx, cy, min(ZD, pts[r][0][2]) - 0.03]), closed=False)
# (white round her face, the veil's black from her shoulders down: from beside and behind her the far side's white had
# shown under the hem as pale patches; Dave, 21 Dec: "Please fix the white patches on the nun's veil")
_k = next(i for i, row in enumerate(pts) if row[0][2] < 1.47)
lining(pts[:_k + 1], wts[:_k + 1], lambda r: np.array([cx, cy, min(ZD, pts[r][0][2]) - 0.03]), closed=False)
lining(pts[_k:], wts[_k:], lambda r: np.array([cx, cy, min(ZD, pts[_k + r][0][2]) - 0.03]), closed=False, slot='veil')

# --- the body under the gown, tucked in (Dave, 11 Dec: "The skirt doesn't fit her waist and needs to be narrowed"):
# the gown (js/skirt.js, the lady's OUTFITS settings) hangs from a ring close round the waist, the Spine joint's
# height, straight down to a ring round the hips, then flares; her hips and seat bulge past that straight run by up to
# 6.5 mm (the surcoat's hem band had hidden it). Rather than stand the gown off her, the body below the waistline is
# brought inside it, 8 mm in, radially; nothing above the waistline moves, so the waistline is the gown's clean top
# edge. (The moves go in bodyMove with the bun's.)
GN, G_EASE, G_FLARE = 24, 0.02, 0.055                  # (as js/avatar.js OUTFITS.nun.skirt: ease, flare)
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

trunk = np.array([i for i, n in enumerate(dom) if not any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Twist'))])

# --- the scapular's back above the belt (Dave, 13 Dec: "should hang down from just under the monk's cowl"): a straight
# panel 30 cm wide from under the hood (1.40 m, on the back) down to the belt, where it meets the panel the skirt
# carries below (js/skirt.js panels: 3 cm out from the waist ring, which lies 7 mm off the body), bridging the
# hollow of the lower back as in his side picture; two faces 3 mm apart, bending with the back under it
ZW = bone('Bip01 Spine')[2]                                 # (the waist ring: the Spine joint's height, js/skirt.js)
scap = np.array([i for i in trunk if dom[i] != 'Bip01 Head' and CO[i, 1] > 0.0 and 0.9 < CO[i, 2] < 1.4])
def back_at(x, z):
    for w in (0.02, 0.04, 0.08):
        m = scap[(np.abs(CO[scap, 0] - x) < w) & (np.abs(CO[scap, 2] - z) < 0.015)]
        if len(m): return CO[m, 1].max()
    return 0.0
yt, yb = back_at(0, 1.33) + 0.012, back_at(0, ZW) + 0.007 + 0.012
SR, SC = 14, 9
outer_s, inner_s, sw = [], [], []
for k in range(SR):
    z = 1.33 + (ZW - 1.33) * k / (SR - 1); yl = yt + (yb - yt) * k / (SR - 1)
    hw_ = 0.113 - 0.002 * k / (SR - 1)   # (22.6 cm wide, as her back picture's, the belt showing beside it; Dave, 13 Dec: "Her belt should be visible at the back of her waist")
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
    ss = np.linspace(0, 1, 201); SE = float(ss[np.argmax([abs(axis(q)[0]) >= 0.515 for q in ss])]) if abs(axis(1.0)[0]) >= 0.515 else 0.95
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
            want = np.interp(s, [0.1, 0.35, SE], [0.0, 0.06, 0.08])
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
    add_grid('sleeves', [list(last), list(ins)], [[uv_in('cloth', j / SN, t) for j in range(SN)] for t in (0, 1)],
             [[w for _, _, w in rows[-1][2]]] * 2, lambda i, c=c: c)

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
# --- her belt (Dave, 13 Dec: "Her belt should be visible at the back of her waist"): a leather band round her waist
# from 1.063 to 1.096 m, as her pictures, 4 mm over her body; under the scapular at the back, and open in front where the
# scapular is painted on her (its edges 11.3 cm out each side, as her front picture's), so it shows 2 cm beside it,
# front and back
BZ0, BZ1, BN = 1.063, 1.096, 40
_bm = (np.abs(CO[:, 2] - 1.08) < 0.04) & ~limb; bcx, bcy = CO[_bm, 0].mean(), (CO[_bm, 1].min() + CO[_bm, 1].max()) / 2
def belt_r(z, t): return (surface_r(bcx, bcy, z, t, body_pool, 0.01) or 0.12) + 0.004
_r0 = belt_r(1.08, 0.3); BT0 = math.asin(min(0.99, 0.113 / _r0))
pts, uvs, wts = [], [], []
for k, z in enumerate((BZ1, (BZ0 + BZ1) / 2, BZ0)):
    row, ruv, rw = [], [], []
    for j in range(BN):
        t = BT0 + (2 * math.pi - 2 * BT0) * j / (BN - 1); rr = max(belt_r(z_, t) for z_ in (BZ0, BZ1))
        p = np.array([bcx + rr * math.sin(t), bcy - rr * math.cos(t), z])
        row.append(p); ruv.append(uv_in('belt', (j / (BN - 1)) * 4 % 1.0, k / 2)); rw.append(nearest_weights(p))
    pts.append(row); uvs.append(ruv); wts.append(rw)
add_grid('belt', pts, uvs, wts, lambda r: np.array([bcx, bcy, 1.08]), closed=False)
print('belt: open', round(math.degrees(BT0)), 'degrees each side in front', flush=True)

# --- normals and the files
P = np.array(P); T = np.array(TRI)
fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
NR = np.zeros_like(P)
for k in range(3): np.add.at(NR, T[:, k], fn)
NR /= np.linalg.norm(NR, axis=1, keepdims=True) + 1e-12
# (the seams where a sheet's first and last columns meet, in the veil and the wimple: one normal, shared)
_key = np.round(P / 2e-5).astype(np.int64); _, _inv = np.unique(_key, axis=0, return_inverse=True); _inv = _inv.ravel()
_sum = np.zeros((_inv.max() + 1, 3)); np.add.at(_sum, _inv, NR); NR = _sum[_inv]; NR /= np.linalg.norm(NR, axis=1, keepdims=True) + 1e-12
names = sorted({n for w in BW for n, _ in w})
out = {'note': 'py/blender/nun_garments.py', 'pos': np.round(P, 5).ravel().tolist(), 'nrm': np.round(NR, 4).ravel().tolist(),
       'uv': np.round(np.array(UV), 5).ravel().tolist(), 'bones': names,
       'bi': [[names.index(n) for n, _ in w] + [0] * (4 - len(w)) for w in BW],
       'bw': [[round(x, 4) for _, x in w] + [0] * (4 - len(w)) for w in BW],
       'tris': T.ravel().tolist(), 'parts': parts, 'bodyMove': moves}
json.dump(out, open(os.path.join(out_dir, 'nun-garments.json'), 'w'), separators=(',', ':'))
img = bpy.data.images.new('g', TEX, TEX, alpha=True); img.pixels[:] = atlas[::-1].ravel()
img.filepath_raw = os.path.join(out_dir, 'nun-garments.png'); img.file_format = 'PNG'; img.save()
print('garments', len(P), 'vertices', len(T), 'triangles', {k: sum(c for _, c in v) for k, v in parts.items()}, flush=True)
