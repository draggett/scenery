"""
The skirt's own picture, projected from Dave's front and back pictures (Dave, 11 Dec: "The lord is still missing his
purse and dagger which hang down from his belt. These could be painted on rather than modelled in 3D").

The skirt (js/skirt.js) is a ring of chains hanging from the waist, drawn with uv: u round the ring (0 at +x, the
wearer's left, then the back at 0.25, the right side at 0.5, the front at 0.75), v down the chains' rows (0 at the
waist, the Spine joint's height; 1/(P-1) at the hips, the Pelvis joint less 6 cm; then evenly down to the hem). This
lays the skirt out at rest as js/skirt.js restChains does, finds each texel's point, and takes its colour from the
picture that faces it (blended between them round the sides); where the picture has only its white background (the
sides, below its hem), the skirt's plain colour.

  Blender -b -P py/blender/skirt_texture.py -- BODY FRONT BACK GUIDE_DIR OUT.png LENGTH R G B [FLARE [EASE]] [--true-x] [--sides]
  (FLARE, EASE: as js/avatar.js OUTFITS gives them, the skirt's flare and its hip ring's clearance)
  (R G B: the skirt's colour, linear, as js/avatar.js OUTFITS gives it)
"""
import bpy, sys, glob, json, math
import numpy as np

a = sys.argv[sys.argv.index('--') + 1:]
# --true-x: each texel's column from its own position across, as the body's texture is projected (clamped to the
# picture's cloth), not the picture's row spread over the skirt's width. The lady's gown hangs from a ring narrower
# than her picture's flare at the belt, and spreading squeezed the openings' white edges 3 cm inward there, out of
# line with the body's above, the belt's plaques over them (Dave, 11 Dec: "The vertical white stripe between the
# green and the blue on her back should align precisely above the belt")
rng_s = np.random.default_rng(3)
TRUE_X = '--true-x' in a; a = [x for x in a if x != '--true-x']
# --sides: the lady's surcoat round her sides, which neither picture faces (Dave, 11 Dec: "Note from the side view how
# the ermine is supposed to sweep back and up to form the white vertical curve"): in the side picture the ermine
# front's hem runs back round the side, level, and rises behind into the opening's white edge. Both pictures meet
# the sides in the same band (the front's ermine reaches its outline at 0.905 .. 0.945 m, the back's edges sweep out
# to the sides there), so round each side: that band in the front picture's spotted ermine, the green kirtle above
# it with the belt across it (the back picture's, at 1.005 .. 1.035), the blue gown below
SIDES = '--sides' in a; a = [x for x in a if x != '--sides']
# --profile: a true side picture (FRONT with -side for -front, drawn over the guides' side view: the figure's left in
# profile) for the skirt's sides, the left from it and the right from it mirrored; the front and back pictures had
# only their outlines' edge pixels to give there, a pale streak down the monk's habit (Dave, 13 Dec)
PROFILE = '--profile' in a; a = [x for x in a if x != '--profile']
# --flare-side X: as js/avatar.js's flareSide, the flare at the sides, blending to FLARE at the front and back (the nun's
# habit, Dave 13 Dec: "Yes, reshape them")
FLARE_SIDE = None
if '--flare-side' in a: k = a.index('--flare-side'); FLARE_SIDE = float(a[k + 1]); del a[k:k + 2]
# --tunic RISE: a short skirt over hose (the groom's and the rider's, 23 Dec): the hem in the pictures curves up by RISE pixels to its
# sides, the hose below it is not cloth of the skirt's, nor is the pale fringe at its outline. --gain as project_outfit.py's
TUNIC = None
if '--tunic' in a: k = a.index('--tunic'); TUNIC = float(a[k + 1]); del a[k:k + 2]
GAIN = 1.0
if '--gain' in a: k = a.index('--gain'); GAIN = float(a[k + 1]); del a[k:k + 2]
# --linen FRONT,BACK,SIDE: the guard's (26 Dec), a pale gambeson showing below his surcoat: its hem's rows in the three pictures, given, as pale cloth can't be
# told there from the outline's fringe; the slit in front, open to the white behind him at its foot, dark; no slit at his sides, half hidden by his hand
LINEN = None
if '--linen' in a: k = a.index('--linen'); LINEN = [int(q) for q in a[k + 1].split(',')]; del a[k:k + 2]
PALE = 0.6 if LINEN is None else 0.9
# --side-hand X0,Y0,X1,Y1: that box of the side picture, where his hand hangs before the skirt, painted over with the cloth behind it, mirrored (the lute
# player's, 26 Dec: his orange tunic is too like skin to tell the hand by its colour); then the side picture serves for both his sides
HAND = None
if '--side-hand' in a: k = a.index('--side-hand'); HAND = [int(q) for q in a[k + 1].split(',')]; del a[k:k + 2]
# --apron TO,SHARE,ROW0,ROW1: the alewife's (23 Dec): a gown in green, its front the back picture mirrored (the front one has the apron over it), in
# the picture's top SHARE; below that the apron alone, edge to edge, as js/skirt.js's panel wears it (texV), from ROW0 to ROW1 of the front picture
APRON = None
if '--apron' in a: k = a.index('--apron'); APRON = [float(q) for q in a[k + 1].split(',')]; del a[k:k + 2]
# --hang X: hung X above the Spine joint, as js/avatar.js gives it
HANG = 0.0
if '--hang' in a: k = a.index('--hang'); HANG = float(a[k + 1]); del a[k:k + 2]
# --parti: two colours down the middle (parti.py)
PARTI = '--parti' in a; a = [x for x in a if x != '--parti']
if PARTI: import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import parti
# --hue T: only pixels of the skirt's own hue (within T of it, as shares of red, green and blue), but for what hangs in the middle in front: a red gown's
# pale outline had come in at the sides, and its red had passed for a hand (the flute player, 27 Dec)
HUE = None
if '--hue' in a: k = a.index('--hue'); HUE = float(a[k + 1]); del a[k:k + 2]
BODY, FRONT, BACK, GUIDE, OUT = a[:5]; LENGTH = float(a[5]); COL = np.array([float(x) for x in a[6:9]]); FLARE = float(a[9]) if len(a) > 9 else 0.17
EASE = float(a[10]) if len(a) > 10 else None
N, P, MARGIN = 24, 8, 0.02                                     # (js/skirt.js: the verlet mode's chains and rows)
TW, TH = 1024, 512
BG = 0.95                                                      # (the pictures' background is pure white; at 0.82 the lady's ermine was taken for it, 11 Dec)

if APRON: TW, TH = 2048, int(1024 * APRON[1])
if SIDES: TW, TH = 2048, 1024                                      # (the fur's edges: smooth)

bpy.ops.wm.read_factory_settings(use_empty=True)
f = glob.glob(f'../head/data/avatars/rocketbox/Assets/Avatars/*/{BODY}/Export/{BODY}.fbx')[0]
bpy.ops.import_scene.fbx(filepath=f, use_anim=False, automatic_bone_orientation=False)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
bone = lambda n: np.array(arm.matrix_world @ arm.data.bones[n].head_local)
dg = bpy.context.evaluated_depsgraph_get(); me = ob.evaluated_get(dg).to_mesh()
M = np.array(ob.matrix_world); CO = np.array([v.co for v in me.vertices]) @ M[:3, :3].T + M[:3, 3]

# --- the skirt at rest, as js/skirt.js fitBody and restChains
zw, zh = bone('Bip01 Spine')[2] + HANG, bone('Bip01 Pelvis')[2] - 0.06
m = (np.abs(CO[:, 2] - zh) < 0.04) & (np.abs(CO[:, 0]) < 0.3); cy = (CO[m, 1].min() + CO[m, 1].max()) / 2
def band(lo, hi, tol=0.15):
    q = CO[(CO[:, 2] >= lo) & (CO[:, 2] <= hi) & (np.abs(CO[:, 0]) <= 0.3)]
    ang = np.arctan2(q[:, 1] - cy, q[:, 0]); rr = np.hypot(q[:, 0], q[:, 1] - cy); r = np.zeros(N)
    for g in range(N):
        ph = 2 * math.pi * g / N; d = np.abs(np.arctan2(np.sin(ang - ph), np.cos(ang - ph))); k = d < math.pi / N + tol
        if k.any(): r[g] = (rr[k] * np.cos(d[k])).max()
    return np.maximum(r, (np.roll(r, 1) + np.roll(r, -1)) / 2 - 0.01)   # (js/skirt.js: no dips between bins; left out until 12 Dec, when her waist's side bin, with no vertex in it, came to nothing)
rw = band(zw - 0.02, zw + 0.015, 0.04) + 0.007; rh = band(zh - 0.05, zw - 0.03) + (MARGIN + 0.005 if EASE is None else EASE)
flare = FLARE; s1 = math.hypot(zw - zh, rh.max() - rw.max()); seg = (LENGTH - s1) / (P - 2)
def fl_at(ph): return flare if FLARE_SIDE is None else flare + (FLARE_SIDE - flare) * np.cos(ph) ** 2
def point(u, v):
    """The rest point at (u, v), and its outward direction round the ring."""
    ph = 2 * math.pi * u; g = u * N; g0 = int(g) % N; g1 = (g0 + 1) % N; t = g - int(g)
    i = v * (P - 1)
    if i <= 1: r, z = (rw[g0] * (1 - t) + rw[g1] * t) * (1 - i) + (rh[g0] * (1 - t) + rh[g1] * t) * i, zw + (zh - zw) * i
    else:
        d = (i - 1) * seg; fl = fl_at(ph); r, z = (rh[g0] * (1 - t) + rh[g1] * t) + d * math.sin(fl), zh - d * math.cos(fl)
    return np.array([r * math.cos(ph), cy + r * math.sin(ph), z]), np.array([math.cos(ph), math.sin(ph)])

# --- the pictures, in the guide camera's frame
fr = json.load(open(f'{GUIDE}/{BODY.lower()}-frame.json')); C = np.array(fr['centre']); SC = fr['ortho_scale']
FRONT_SIGN = -1 if fr.get('front_from', '-y') == '-y' else 1
def load(p):
    im = bpy.data.images.load(p); W, H = im.size
    return np.array(im.pixels[:], np.float32).reshape(H, W, 4)[::-1, :, :3]
pics = {'front': load(FRONT), 'back': load(BACK)}
if PROFILE: pics['side'] = load(FRONT.replace('-front', '-side'))
if PARTI: pics = {k: parti.plain(q, k) for k, q in pics.items()}
SIDE_SIGN = 1 if fr.get('side_from', '+x') == '+x' else -1
if HAND: q = pics['side']; x0, y0, x1, y1 = HAND; q[y0:y1, x0:x1] = q[y0:y1, x1:2 * x1 - x0][:, ::-1].copy()
if LINEN:
    q = pics['front']; cc_ = q.shape[1] // 2; b_ = q[560:LINEN[0], cc_ - 24:cc_ + 24]; b_[b_.min(-1) > 0.86] = 0.1; q[655:LINEN[0], cc_ - 9:cc_ + 9] = 0.1
green = lambda c: (c[..., 1] > c[..., 0] - 0.012) & (c[..., 1] - c[..., 2] > 0.05) & (c[..., 1] < 0.6)
if APRON: apron_pic = pics['front']
# (each picture's coat, row by row: the run of cloth round its middle, its edges; the skirt's half that faces the
# picture is spread across that run, so the coat's whole width, purse and dagger at its side included, lands on it
# rather than only what lies over the body at rest)
def outline(pic):
    H, W = pic.shape[:2]; cc = int(W / 2 - C[0] * H / SC); runs = np.zeros((H, 2), int) - 1
    for r in range(H):
        cloth = pic[r, :, :].min(1) < BG
        if not cloth[cc]: continue
        a = cc
        while a > 0 and cloth[a - 1]: a -= 1
        b = cc
        while b < W - 1 and cloth[b + 1]: b += 1
        runs[r] = (a, b)
    return runs
runs = {k: outline(v) for k, v in pics.items() if k != 'side'}
# (whole arrays at once, 12 Dec: texel by texel it took ten minutes)
U, V = np.meshgrid((np.arange(TW) + 0.5) / TW, (np.arange(TH) + 0.5) / TH); PHI = 2 * np.pi * U
def points():
    g = U * N; g0 = g.astype(int) % N; g1 = (g0 + 1) % N; t = g - g.astype(int); i = V * (P - 1)
    w_, h_ = rw[g0] * (1 - t) + rw[g1] * t, rh[g0] * (1 - t) + rh[g1] * t; d = (i - 1) * seg
    fl = fl_at(PHI); r = np.where(i <= 1, w_ * (1 - i) + h_ * i, h_ + d * np.sin(fl)); z = np.where(i <= 1, zw + (zh - zw) * i, zh - d * np.cos(fl))
    return r, r * np.cos(PHI), z
RR, X_, Z_ = points()
def column(view):
    """Each texel's row and column in a picture, whether it lies on the picture's cloth, and how far across its
    half of the row it is (0 the middle, 1 the outline)."""
    pic = pics[view]; H, W = pic.shape[:2]; s = H / SC; R = runs[view]
    row = np.trunc(H / 2 - (Z_ - C[2]) * s).astype(int)
    hem = max(r for r in range(H) if R[r, 0] >= 0 and r < H * 0.85)
    if LINEN: hem = LINEN[0 if view == 'front' else 1]
    row = np.minimum(row, hem - 4); ok = row >= 0; row = np.clip(row, 0, H - 1); ok &= R[row, 0] >= 0   # (below the picture's hem: its last rows)
    a, b = R[row, 0], R[row, 1]; k = 0.5 * (1 + 0.96 * np.cos(PHI))   # (0: the picture's left edge .. 1: its right)
    col = a + (b - a) * (k if view == 'front' else 1 - k); across = np.abs(np.cos(PHI))
    if TRUE_X:                                                       # (true across to the openings' edges, 11 cm out;
        # beyond, the rest of the picture's row spread over the rest of the skirt, so the belt's plaques reach its side)
        # (the skirt's half width at the row: its radius at the texel had left a gap at the waist's side, 12 Dec)
        RS = np.broadcast_to(np.abs(X_).max(1, keepdims=True), X_.shape); X0 = np.minimum(0.11, 0.87 * RS)
        sg = 1 if view == 'front' else -1; xt = X_ - C[0]; ax = np.abs(xt); cc = W / 2 - C[0] * s
        hw = np.where(xt * sg > 0, b - cc, cc - a) / s
        X = np.where(ax <= X0, ax, X0 + (ax - X0) * (hw - X0) / np.maximum(RS - X0, 1e-3))
        col = np.clip(cc + np.copysign(X, xt) * s * sg, a, b); across = np.clip(X / np.maximum(hw, 1e-3), 0, 1)
    if TUNIC is not None:
        col = np.clip(col, a + 16, b - 16); row = np.minimum(row, (hem - 7 - (TUNIC if view == 'front' or not LINEN else 2) * across ** 2).astype(int))
    return row, col.astype(int), ok, across

lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
plain = srgb(COL)
own = lambda c: np.linalg.norm(c / np.maximum(c.sum(-1, keepdims=True), 1e-3) - plain / plain.sum(), axis=-1) < np.where(c.max(-1) < 0.3, 0.2, np.where(c.max(-1) < 0.52, HUE, 0))
out = np.zeros((TH, TW, 3)); wsum = np.zeros((TH, TW)); ACROSS = {}
for view in ('front', 'back'):
    f_ = np.sin(PHI) * (FRONT_SIGN if view == 'front' else -FRONT_SIGN); row, col, ok, ACROSS[view] = column(view)
    c = pics[view][row, col]; w = np.maximum(0.0, f_ + 0.02) ** 12 + 1e-12
    w = np.where(ok & (f_ >= -0.2) & (c.min(-1) <= (BG if TUNIC is None else PALE)), w, 0.0)   # (not the background)
    if HUE: w = np.where(own(c) | ((np.abs(X_ - C[0]) < 0.05) & (c.min(-1) < 0.7)), w, 0.0)
    out += w[..., None] * c; wsum += w
if PROFILE:
    sp = pics['side']; H, W = sp.shape[:2]; s_ = H / SC
    row = np.clip(np.trunc(H / 2 - (Z_ - C[2]) * s_).astype(int), 0, H - 1)
    Y_ = cy + RR * np.sin(PHI)
    col = np.clip((W / 2 - (Y_ - C[1]) * s_ * FRONT_SIGN * SIDE_SIGN).astype(int), 0, W - 1)
    if TUNIC is not None:                                            # (its own hem, and what lies behind his hand from beside it: the cloth further back)
        hm = LINEN[2] + 12 if LINEN else max(r for r in range(int(H * 0.45), int(H * 0.8)) if (sp[r, int(W / 2 - 20):int(W / 2 + 70)].min(-1) < 0.6).any() and (sp[r].min(-1) < 0.6).sum() > 1.25 * (sp[int(H * 0.72)].min(-1) < 0.6).sum())
        row = np.minimum(row, hm - 18); run = sp.min(-1) < PALE; lo_, hi_ = run.argmax(1), W - 1 - run[:, ::-1].argmax(1); col = np.clip(col, lo_[row] + 16, hi_[row] - 16)
        if not HAND: col = np.where((row > 485) & (row < (605 if not LINEN else 662)) & (col < (452 if not LINEN else 460)), (452 if not LINEN else 460) + (452 - col) % 48 if LINEN else 452 + (452 - col) % 60, col); print('side hem', hm)
    c = sp[row, col]; g_ = np.abs(np.cos(PHI))
    skin_ = (c[..., 0] > (0.35 if TUNIC is None else 0.75)) & (c[..., 0] - c[..., 2] > 0.12)          # (his hand beside the habit)
    if LINEN: skin_ &= row < 605
    if HUE: skin_ = ~own(c)
    w = np.where((c.min(-1) <= PALE) & ~skin_, np.maximum(0.0, g_ + 0.02) ** 12, 0.0)
    if TUNIC is not None and not HAND: w = np.where((X_ < C[0]) & (np.sin(PHI) * FRONT_SIGN > -0.1), 0.0, w)   # (his right, before the side: the front picture's, with the pouch the side picture can't show)
    out += w[..., None] * c; wsum += w
got = wsum > 0; out[got] /= wsum[got][:, None]; out = out.astype(np.float32)
# where no picture reached, the nearest texel that one did (out to 12 texels), and past that the plain colour
for _ in range(12 if TUNIC is None else 80):
    nb = np.zeros_like(out); cnt = np.zeros(got.shape)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        sg = np.roll(np.roll(got, dy, 0), dx, 1); so = np.roll(np.roll(out, dy, 0), dx, 1)
        nb += so * sg[..., None]; cnt += sg
    new = (~got) & (cnt > 0); out[new] = nb[new] / cnt[new][:, None]; got |= new
out[~got] = plain
if SIDES:
    # (the opening's lower part, measured in the three pictures by the angle round from her side, + to the back, an
    # angle being the arc cosine of how far across the picture's half it lies; 12 Dec, the diff sheet's list. The
    # ermine is 7 cm deep at the side, 0.86 to 0.93 m up, rises in front into the panel, and ends 24 degrees behind
    # the side, where only the white edge, 1.1 cm, goes on up the back. The belt is 3.7 cm, a little lower in front.
    # Ermine, belt and brocade, and the gown below, are the side picture's own)
    side = load(FRONT.replace('-front', '-side')); sr = outline(side); s_ = side.shape[0] / SC; rowz = lambda z: side.shape[0] / 2 - (z - C[2]) * s_
    # (behind or before her side: from the row's widest place each side, which isn't at angle 0: the waist's middle is
    # forward of the hips')
    # (each side of each row as two quarter ellipses, before and behind that widest place, after Dave, 12 Dec: "fit
    # horizontal ellipses as cut throughs": the angle round the ellipse, so it runs on evenly through the side)
    th = np.zeros((TH, TW)); left = np.cos(PHI[0]) > 0; Y_ = cy + RR * np.sin(PHI)
    for half in (left, ~left):
        ix = np.nonzero(half)[0]; ax_, y_ = np.abs(X_[:, ix] - C[0]), Y_[:, ix]; k = ax_.argmax(1)[:, None]
        A_, yc = np.take_along_axis(ax_, k, 1), np.take_along_axis(y_, k, 1); d = y_ - yc
        B_ = np.where(d > 0, y_.max(1, keepdims=True) - yc, yc - y_.min(1, keepdims=True))
        th[:, ix] = np.degrees(np.arctan2(d / np.maximum(B_, 1e-4), ax_ / A_))
    up = np.interp(th, [-50, -44, -37, -25, 0, 22, 28, 37, 41, 44, 47.5, 50], [1.04, .989, .956, .941, .928, .938, .947, .963, .978, .994, 1.009, 1.04])
    lo = np.interp(th, [-59, -35, 0, 8, 14, 19, 23, 26, 28], [.911, .880, .858, .860, .868, .883, .904, .926, .95]); lo = np.minimum(lo, up - 0.014)   # (its lower corner behind rounded up into the white edge)
    tri = lambda d, L: L - np.abs(np.mod(d, 2 * L) - L)
    arc = np.radians(th) * 0.2 * s_ + 200                             # (round, in picture pixels)
    ec = 402 + tri(arc, 84); t = np.clip((up - Z_) / np.maximum(up - lo, 1e-3), 0, 1)
    u_, l_ = np.interp(ec, [407, 457, 489], [553, 562, 557]) + 3, np.interp(ec, [407, 457, 489], [598, 606, 603]) - 3
    at = lambda r, c: side[np.clip(r, 0, side.shape[0] - 1).astype(int), np.clip(c, 0, side.shape[1] - 1).astype(int)]
    ermine = at(u_ + t * (l_ - u_), ec)
    thin = np.array([0.86, 0.84, 0.79]) * (0.96 + 0.08 * rng_s.random((TH, TW, 1)))
    ermine = np.where((th > 20)[..., None], thin, ermine)
    zc = np.interp(th, [-45, 0], [1.005, 1.024]); bt = (zc + 0.0185 - Z_) / 0.037; bc = 411 + np.mod(arc, 75)
    belt = at(507 - (bc - 387) * 0.2233 + bt * 21, bc); green = at(380 + tri(rowz(Z_) * 1.0, 100), 402 + tri(arc, 68))
    gr = np.clip(rowz(np.minimum(Z_, 0.83)), 0, max(r for r in range(side.shape[0]) if sr[r, 0] >= 0 and r < side.shape[0] * 0.93) - 4).astype(int)
    blue = at(gr, (sr[gr, 0] + sr[gr, 1]) / 2 + 0.96 * (sr[gr, 1] - sr[gr, 0]) / 2 * np.sin(np.radians(th + 44)))
    c = np.where((Z_ < lo)[..., None], blue, np.where((Z_ <= up)[..., None], ermine, np.where(((bt > 0) & (bt < 1))[..., None], belt, green)))
    w = np.clip((42 - np.abs(th)) / 8, 0, 1)[..., None]; w = w * w * (3 - 2 * w)
    out = (out * (1 - w) + c * w).astype(np.float32)
if APRON:
    # (the gown: the back picture round the back, its mirror image round the front, so they meet at the sides; each column's own hem at the hem)
    bk = pics['back']; H, W = bk.shape[:2]; s_ = H / SC; R0 = H / 2 - (zw - C[2]) * s_; gm = green(bk); gm &= np.roll(gm, 3, 1) & np.roll(gm, -3, 1); gm[:, :int(W / 2 - 0.29 * s_)] = False; gm[:, int(W / 2 + 0.29 * s_):] = False
    last = max(r for r in range(int(R0), H) if gm[r].sum() > 60); rs = np.arange(int(R0), last + 1)
    # (its half width there, inside the pale line of the apron's edge, which shows round her sides from behind)
    hw = np.interp(rs, [455, 487, 520, 580, 640, 700, 800, 900, 1100], [58, 74, 90, 110, 122, 131, 143, 150, 162]); lo_, hi_ = W / 2 - hw, W / 2 + hw
    cs = np.arange(int(lo_[-1]) + 6, int(hi_[-1]) - 6); hm = np.array([np.nonzero(gm[:, c])[0].max() for c in cs]).astype(float); hem = np.polyval(np.polyfit((cs - W / 2) / 100, hm, 4), (np.clip(np.arange(W), cs[0], cs[-1]) - W / 2) / 100) - 8
    zs = Z_[:, 0]; fr_ = ((zs[0] - zs) / (zs[0] - zs[-1]))[:, None]; row = R0 + fr_ * (last - R0); L_, H_ = np.interp(row, rs, lo_), np.interp(row, rs, hi_)
    a_ = np.arcsin(np.clip(np.cos(PHI), -1, 1)) / (np.pi / 2); k_ = 0.7 * np.cos(PHI) + 0.3 * a_; col = (L_ + H_) / 2 - k_ * (H_ - L_) / 2; row = R0 + fr_ * (np.interp(col, np.arange(W), hem) - R0)   # (her left, +x, is the picture's left from behind)
    r0, c0 = np.clip(np.floor(row).astype(int), 0, H - 2), np.clip(np.floor(col).astype(int), 0, W - 2); fy, fx = (row - r0)[..., None], (col - c0)[..., None]
    out = ((bk[r0, c0] * (1 - fx) + bk[r0, c0 + 1] * fx) * (1 - fy) + (bk[r0 + 1, c0] * (1 - fx) + bk[r0 + 1, c0 + 1] * fx) * fy).astype(np.float32)
    print('gown: rows', int(R0), last, 'half widths', ((hi_ - lo_) / 2 / s_)[::100].round(3), flush=True)
    TO, SHARE, R0, R1 = APRON; ah = 1024 - TH; H, W = apron_pic.shape[:2]; s_ = H / SC
    pale = (apron_pic.min(-1) > 0.45) & (apron_pic.min(-1) < 0.95) & (apron_pic.max(-1) - apron_pic.min(-1) < 0.2); pale &= np.roll(pale, 2, 1) & np.roll(pale, -2, 1); pale[:, :int(W / 2 - 0.215 * s_)] = False; pale[:, int(W / 2 + 0.215 * s_):] = False
    rs = np.arange(int(R0), int(R1)); lo_ = np.array([np.nonzero(pale[r])[0].min() for r in rs]).astype(float); hi_ = np.array([np.nonzero(pale[r])[0].max() for r in rs]).astype(float)
    fl = lambda q: np.convolve(np.pad([np.median(q[max(0, i - 9):i + 10]) for i in range(len(q))], 9, 'edge'), np.ones(19) / 19, 'valid'); lo_, hi_ = fl(lo_) + 1, fl(hi_) - 1
    zs = Z_[:, 0]; vz = np.interp((np.arange(ah) + 0.5) / ah * TO, V[:, 0], zs); zt, zb_ = zs[0], np.interp(TO, V[:, 0], zs); fr_ = (zt - vz) / (zt - zb_); row = R0 + fr_ * (R1 - 1 - R0)
    ph = ((np.arange(TW) + 0.5) / TW - 0.5) * 2 * math.radians(52); q = np.sin(ph) / math.sin(math.radians(52)); L_, H_ = np.interp(row, rs, lo_), np.interp(row, rs, hi_)
    col = (L_ + H_)[:, None] / 2 + q[None] * (H_ - L_)[:, None] / 2; r0, c0 = np.floor(row).astype(int), np.floor(col).astype(int); fy, fx = (row - r0)[:, None, None], (col - c0)[..., None]; r0 = np.minimum(r0, H - 2)[:, None]
    ap = (apron_pic[r0, c0] * (1 - fx) + apron_pic[r0, c0 + 1] * fx) * (1 - fy) + (apron_pic[r0 + 1, c0] * (1 - fx) + apron_pic[r0 + 1, c0 + 1] * fx) * fy
    print('apron: its half widths in the picture, m', ((hi_ - lo_) / 2 / s_)[::60].round(3), 'ends at', round(float(zb_), 3), flush=True); out = np.concatenate([out, ap.astype(np.float32)]); TH = 1024
if PARTI: out = parti.halves(out, X_ - C[0], Z_, skirt=True)
if GAIN != 1: out = out * GAIN
print('skirt texture: from the pictures', round(got.mean(), 3), 'zw', round(zw, 3), 'zh', round(zh, 3), flush=True)
img = bpy.data.images.new('skirt', TW, TH, alpha=True)
px = np.concatenate([out, np.ones((TH, TW, 1), np.float32)], 2)[::-1]
img.pixels[:] = px.ravel(); img.filepath_raw = OUT; img.file_format = 'PNG'; img.save()
