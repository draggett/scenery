"""
The lord's loose garments (Dave, 10 Dec: "Yes, build them"; notes/medieval-avatars.md): a chaperon (a padded
roll, a crown and a hanging tail), a standing fur collar and wide bagged sleeves with fur cuffs, built round
Rocketbox's Sports_Male_01 in its rest pose and textured from swatches of Dave's Gemini picture.

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/lord_garments.py -- FRONT.jpeg OUT_DIR

Writes OUT_DIR/lord-garments.json (vertices in the body's rest space, metres, z up, front -y; per vertex up to
four bones by name and weights; triangles; uv as texel shares of the body texture, rows top first) and
OUT_DIR/lord-garments.png (the swatches, in a corner of the body texture's UV layout that nothing else uses:
js/avatar.js lays it over the dressed body texture). The hat moves with the head bone; the collar and the
sleeves take their weights from the nearest skin under them, so they bend as the body does.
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

# --- the swatches, from the picture: cloth (the skirt), the hat, fur (a cuff)
im = bpy.data.images.load(front_p); PW, PH = im.size
pic = np.array(im.pixels[:], np.float32).reshape(PH, PW, 4)[::-1]          # rows top first
def crop(x0, y0, x1, y1, keep):
    """A swatch: the picture's texels there that keep(rgb) accepts, the others (background, skin, the sleeve
    beside a cuff) filled in from their neighbours."""
    c = pic[y0:y1, x0:x1].copy(); ok = keep(c[..., :3])
    for _ in range(200):
        if ok.all(): break
        src, o2 = c.copy(), ok.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh, so = np.roll(np.roll(src, dy, 0), dx, 1), np.roll(np.roll(ok, dy, 0), dx, 1)
            f = ~o2 & so; c[f] = sh[f]; o2 |= f
        ok = o2
    return c
def crimson(c): r, g, b = c[..., 0], c[..., 1], c[..., 2]; return (r > g * 2.2) & (r > b * 1.6) & (r > 0.12) & (r < 0.75)
def furry(c): mx, mn = c.max(-1), c.min(-1); return (mx - mn < 0.09) & (mx > 0.28) & (mx < 0.85)
SW = {'cloth': crop(470, 600, 570, 760, crimson), 'hat': crop(385, 50, 485, 86, crimson),
      'fur': None, 'leather': None}
# (fur: too little of it in the picture to cut a swatch from; made instead from its colours, the median and the
# spread of the collar's and cuffs' grey texels, as short soft streaks of lighter tips and darker underfur)
fz = np.concatenate([c[furry(c)] for c in (pic[170:250, 372:425, :3], pic[450:580, 700:790, :3], pic[450:580, 75:165, :3])])
fmed, fsd = np.median(fz, 0), fz.std(0)
print('fur colour', fmed.round(3), 'spread', fsd.round(3), flush=True)
rng = np.random.default_rng(7); H, W = 180, 270
nz = np.zeros((H, W))
for _ in range(2600):                                  # (short strands at random angles: tufts, no grain to band)
    y0, x0, a, l = rng.uniform(0, H), rng.uniform(0, W), rng.uniform(0, math.pi), rng.uniform(3, 9)
    v = rng.normal()
    for k in np.linspace(0, l, int(l) + 1):
        nz[int(y0 + k * math.sin(a)) % H, int(x0 + k * math.cos(a)) % W] += v
nz = 0.5 * nz + 0.125 * (np.roll(nz, 1, 0) + np.roll(nz, -1, 0) + np.roll(nz, 1, 1) + np.roll(nz, -1, 1))
nz /= nz.std()
fur = np.clip(fmed[None, None] * 1.05 + 0.6 * fsd[None, None] * nz[..., None], 0, 1)
SW['fur'] = np.concatenate([fur, np.ones((H, W, 1))], -1)
# (the shoes' leather, made: the picture's shoes are too small to cut a swatch from. Across: round the shoe from its
# outside (0), over the top (0.25: a soft band of sheen along it, the avatar shader has no specular), the inside,
# under the sole (0.75: a dark brown sole edge, as the picture's); down: heel to toe. Near black, a fine grain)
LH, LW = 64, 128
uu = (np.arange(LW) + 0.5) / LW; g2 = rng.normal(size=(LH, LW)); g2 = 0.6 * g2 + 0.1 * (np.roll(g2, 1, 0) + np.roll(g2, -1, 0) + np.roll(g2, 1, 1) + np.roll(g2, -1, 1))
dist = lambda a, b: np.minimum(np.abs(a - b), 1 - np.abs(a - b))
sheen = 0.2 * np.exp(-(dist(uu, 0.25) / 0.06) ** 2) + 0.06 * np.exp(-(dist(uu, 0.25) / 0.16) ** 2)
sole = np.exp(-(dist(uu, 0.75) / 0.07) ** 2)
lc = np.array([0.075, 0.07, 0.068])[None, None] * (1 + 0.12 * g2[..., None]) + sheen[None, :, None]
lc = lc * (1 - sole[None, :, None]) + np.array([0.16, 0.1, 0.07])[None, None] * sole[None, :, None]
SW['leather'] = np.concatenate([np.clip(lc, 0, 1), np.ones((LH, LW, 1))], -1)
atlas = np.zeros((TEX, TEX, 4), np.float32)
# (the doublet's black: the picture's cuff, by his left wrist, its darkest half)
cuff = pic[470:500, 730:775, :3].reshape(-1, 3); cuff = cuff[cuff.max(1) < 0.25]
DOUBLET = np.median(cuff, 0) if len(cuff) > 20 else np.array([0.04, 0.04, 0.05])
print('doublet black', DOUBLET.round(3), flush=True)
slots, x = {}, FREE[0]
w = (FREE[2] - FREE[0] - 30) // 4
for k in ('cloth', 'hat', 'fur', 'leather'):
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

# --- the chaperon: on the head bone alone
headv = np.array([i for i, n in enumerate(dom) if CO[i, 2] > HEAD[2] + 0.03])
hp = CO[headv]
cx, cy = (hp[:, 0].max() + hp[:, 0].min()) / 2, (hp[:, 1].max() + hp[:, 1].min()) / 2
top = hp[:, 2].max()
ZR = top - 0.075                                                              # the roll's middle: across the top of the forehead
band = hp[np.abs(hp[:, 2] - ZR) < 0.01]
rx, ry = np.abs(band[:, 0] - cx).max(), np.abs(band[:, 1] - cy).max()
print('head top', round(top, 3), 'roll at', round(ZR, 3), 'radii', round(rx, 3), round(ry, 3), flush=True)
HW = [[('Bip01 Head', 1.0)]]
N = 48
# (measured against the front picture on avatar-fit.html, 11 Dec: the crown had stood 4.6 cm too tall and the roll
# reached 2 cm too far each side)
RO, CH = 0.015, 0.002                                                         # (the roll's reach past the head; the crown above it)
roll_pts, roll_uv = [], []
for i in range(17):                                   # round the tube
    a = 2 * math.pi * i / 16; row, ruv = [], []
    for j in range(N):
        t = 2 * math.pi * j / N
        R0x, R0y = rx + RO, ry + RO
        cxj, cyj = cx + R0x * math.sin(t), cy - R0y * math.cos(t)          # t 0: the front (-y)
        out = np.array([math.sin(t), -math.cos(t), 0.0])
        bulge = 0.032 * (1 + 0.15 * math.sin(3 * t))                          # (a little uneven: it's wound)
        p = np.array([cxj, cyj, ZR]) + bulge * (math.cos(a) * out + np.array([0, 0, math.sin(a)]) * 0.9)
        row.append(p); ruv.append(uv_in('hat', 3 * j / N, i / 16))
    roll_pts.append(row); roll_uv.append(ruv)
add_grid('hat', roll_pts, roll_uv, [[HW[0]] * N for _ in roll_pts], lambda r: np.array([cx, cy, ZR]))
# (the roll's normals: outward from its own tube, not the head's middle)
# the crown: a soft dome from inside the roll over the head, leaning to the wearer's right
crown_pts, crown_uv = [], []
for i in range(10):
    ph = (i / 9) * (math.pi / 2); row, ruv = [], []
    for j in range(N):
        t = 2 * math.pi * j / N
        s = math.cos(ph)
        p = np.array([cx + (rx + 0.022) * s * math.sin(t) - 0.025 * (1 - s), cy - (ry + 0.022) * s * math.cos(t),
                      ZR + 0.01 + (top - ZR + CH) * math.sin(ph)])
        row.append(p); ruv.append(uv_in('hat', 2 * j / N, 0.5 + 0.5 * i / 9))
    crown_pts.append(row); crown_uv.append(ruv)
add_grid('hat', crown_pts, crown_uv, [[HW[0]] * N for _ in crown_pts], lambda r: np.array([cx, cy, ZR - 0.05]))
# the tail (the cornette; Dave, 11 Dec: "should start from the top of his hat, and finish with the serrations"; his
# side view): a broad flap of the hat's cloth from the top of the crown, over its right side and the roll, hanging
# to the jaw, its end cut in five scallops
side = -1 if bone('Bip01 R Clavicle')[0] < 0 else 1                         # the wearer's right: this sign of x
# (Dave, 11 Dec, again: it had started above the hat: now it lies on the crown from its very top, comes over the
# roll, and hangs; across it, it follows round the head, a little behind his ear, as in the side view)
TU, TV = 31, 30
CA = top - ZR + CH                                                          # (the crown's height above its base)
al1 = math.acos(0.035 / CA)                                                 # (where the crown meets the top of the roll)
tside = math.pi / 2 + 0.15 if side > 0 else 3 * math.pi / 2 - 0.15
def crown_at(al, t):                                                        # al 0: the crown's top .. al1: down by the roll
    sa = math.sin(al)
    p = np.array([cx + (rx + 0.022) * sa * math.sin(t) - 0.025 * (1 - sa), cy - (ry + 0.022) * sa * math.cos(t), ZR + 0.01 + CA * math.cos(al)])
    n = np.array([sa * math.sin(t), -sa * math.cos(t), math.cos(al)])
    return p + 0.004 * n / np.linalg.norm(n)
def roll_at(a, t):                                                          # a: round the roll's tube (90: its top, 0: outside)
    out = np.array([math.sin(t), -math.cos(t), 0]); b = 0.032 * (1 + 0.15 * math.sin(3 * t)) + 0.006
    return np.array([cx + (rx + RO) * math.sin(t), cy - (ry + RO) * math.cos(t), ZR]) + b * (math.cos(a) * out + 0.9 * math.sin(a) * np.array([0, 0, 1]))
pts, uvs = [], []
for i in range(TV):
    f = i / (TV - 1); row, ruv = [], []
    for j in range(TU):
        u = j / (TU - 1)
        t = tside + (u - 0.5) * 1.3 * (0.3 + 0.7 * min(1, f / 0.35))
        # (Dave, 11 Dec, a third time, from the fit page: "should start on the top of the hat, not its side": lying
        # flat on the crown it could not be seen until it left the side; in the picture it rises out of the top as a
        # thick fold, stands proud over the crown, and hangs further out from the face, ending at the jaw)
        out = np.array([math.sin(t), -math.cos(t), 0])
        if f < 0.35:                                                         # out of the crown's top, standing proud
            al = al1 * f / 0.35; c0 = crown_at(al, t)
            n = np.array([math.sin(al) * math.sin(t), -math.sin(al) * math.cos(t), math.cos(al)]); n /= np.linalg.norm(n)
            p = c0 + n * 0.028 * math.sin(math.pi * min(1, f / 0.3) * 0.5) ** 0.7
        elif f < 0.5:                                                        # over the roll, held out by the fold
            h = (f - 0.35) / 0.15
            p = roll_at(math.radians(80 - 100 * h), t) + out * 0.022 + np.array([0, 0, 0.012 * (1 - h)])
        else:                                                                # hanging clear of the face
            g = (f - 0.5) / 0.5
            scal = 0.03 * abs(math.cos(math.pi * 5 * u)) ** 0.6              # (the scallops: five rounded tongues)
            p0 = roll_at(math.radians(-20), t) + out * 0.022
            p = p0 + out * 0.012 * g + np.array([0, 0, -(p0[2] - (ZR - 0.145 - scal)) * g])
        row.append(p); ruv.append(uv_in('hat', u, f))
    pts.append(row); uvs.append(ruv)
add_grid('hat', pts, uvs, [[HW[0]] * TU for _ in pts], lambda r: np.array([cx, cy, ZR]), closed=False)

# --- the fur collar (Dave, 11 Dec: "The fur collar with vee-neck is poorly imitated"): a thick roll of fur along a
# path from the vee's point on the chest, up to one side of the neck, standing up round the back, and down again;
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
    return np.array([x, CO[k, 1], z]), NRM[k]
# (Dave, 11 Dec, again: the fur lying down the chest was "spurious": only the standing collar, round the back and
# the sides to the throat; the vee in front is the jacket's own, painted from the picture)
ZN = NECK[2] - 0.02
path = []                                            # (surface point, outward normal, which way the fur lies, its half width)
for t in np.linspace(0.75, 2 * math.pi - 0.75, 40):
    r = radius_at(ZN, t); d = np.array([math.sin(t), -math.cos(t), 0])
    path.append((np.array([NECK[0], NECK[1], ZN]) + r * d, d, np.array([0, 0, 1.0]) + 0.3 * d, 0.03))
# (the chest's surface found point by point bobs in and out: the points and their normals smoothed along the path)
SP = np.array([q[0] for q in path]); NN = np.array([q[1] for q in path])
for _ in range(6):
    SP[1:-1] = 0.25 * SP[:-2] + 0.5 * SP[1:-1] + 0.25 * SP[2:]; NN[1:-1] = 0.25 * NN[:-2] + 0.5 * NN[1:-1] + 0.25 * NN[2:]
path = [(SP[k], NN[k] / np.linalg.norm(NN[k]), q[2], q[3]) for k, q in enumerate(path)]
for _ in range(2):                                   # (the corners rounded: Chaikin)
    q = [path[0]]
    for a, b in zip(path[:-1], path[1:]):
        for w in (0.75, 0.25):
            q.append(tuple(w * np.asarray(a[k]) + (1 - w) * np.asarray(b[k]) for k in range(4)))
    q.append(path[-1]); path = q
L = np.concatenate([[0], np.cumsum([np.linalg.norm(b[0] - a[0]) for a, b in zip(path[:-1], path[1:])])]); L /= L[-1]
pts, uvs, wts, cen = [], [], [], []
CS = 14
for k, (sp, nn, lie, hw) in enumerate(path):
    T = path[min(k + 1, len(path) - 1)][0] - path[max(k - 1, 0)][0]; T /= np.linalg.norm(T)
    N = nn - T * (nn @ T); N /= np.linalg.norm(N)
    D = lie - T * (lie @ T) - N * (lie @ N); D /= np.linalg.norm(D)
    th = 0.011
    c = sp + N * th * 0.8 + D * hw * 0.8
    row = [c + th * math.cos(2 * math.pi * j / CS) * N + hw * math.sin(2 * math.pi * j / CS) * D for j in range(CS)]
    pts.append(row); cen.append(c)
    uvs.append([uv_in('fur', min(L[k], 0.999), j / CS) for j in range(CS)])
    wts.append([nearest_weights(sp, trunk)] * CS)
# (rows along the path, columns round the roll: a ring of CS per path point, closed round)
add_grid('collar', pts, uvs, wts, lambda r: cen[r])

# --- the sleeves (Dave, 11 Dec: "The fabric for his arms should be the same as for his jacket ... join it to the
# vertices around his arm just below the shoulder"): their texels are the arm's own (the jacket's, projected from the
# pictures), each triangle's corners mapped onto the arm's surface under it and given the texels there; their top
# ring lies on the arm, so there is no join to see; only the fur cuff has its own texels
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
    # (lengths along the arm, shoulder 0 to wrist 1, measured in Dave's front picture (11 Dec: "Check that the sleeves
    # with their fur tipping have the same length as in the original"): crimson to 0.81, the fur 0.81-0.89, then the
    # doublet's black cuff and the hand. The arm's own texels carry the picture's fur band from 0.81 too, so the cloth
    # stops there: no second band)
    S0, S1, SE = 0.0, 0.81, 0.89
    SUV, SB = 0.6, 0.6 * 0.81 + 0.04                   # (the sleeve's texels from the arm's 0 .. 0.49; black from 0.53)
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
            want = np.interp(s, [0.1, 0.35, SE], [0.0, 0.085, 0.108])
            r = max(r0 + 0.009 * ease, want) + (0.012 if s > S1 else 0)
            # (its texels: the arm's at 0.6 of the way along, the upper arm's crimson stretched down the sleeve, so the
            # forearm's texels are free to be the doublet's black sleeve under it)
            cu = axis(s * SUV); qu = cu + min(arm_r(cu, t), 0.075) * d
            # (Dave's picture, and the fit page's outline difference, 11 Dec: the sleeve's fullness hangs below the arm,
            # its top lying along it; ours had stood up round the arm as much as it hung: each point dropped by most
            # of its looseness)
            ring.append((c + r * d + 0.8 * (r - r0) * gd, qu, nearest_weights(c + r0 * d, armpool)))
        rows.append((s, c, ring))
    cloth = [r for r in rows if r[0] <= S1 + 1e-6] + [next(r for r in rows if r[0] > S1)]
    add_mapped('sleeves', [[p for p, _, _ in r[2]] for r in cloth], [[q for _, q, _ in r[2]] for r in cloth],
               [[w for _, _, w in r[2]] for r in cloth], TP, TUV, lambda i, cl=cloth: cl[i][1])
    fur = [r for r in rows if r[0] > S1]
    fur_pts = [[p for p, _, _ in r[2]] for r in fur]
    add_grid('sleeves', fur_pts, [[uv_in('fur', 2 * j / SN, k / max(1, len(fur) - 1)) for j in range(SN)] for k in range(len(fur))],
             [[w for _, _, w in r[2]] for r in fur], lambda i, f=fur: f[i][1])
    # (Dave, 11 Dec: "the look has a tight fitting black sleeve showing under the jacket": the arm's texels from just past
    # those the sleeve uses to the wrist painted the doublet's black, as the picture's cuff is: the hand left as it is)
    tri_s = ((TP.mean(1) - ua) @ ax) / np.linalg.norm(hd - ua)
    for k in np.nonzero((tri_s > SB) & (tri_s < 1.0))[0]:
        if np.linalg.norm(TP[k].mean(0) - hd) < 0.035: continue
        uv = TUV[k] * TEX; x0, y0 = np.floor(uv.min(0)).astype(int) - 1; x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ua_, va_), (ub_, vb_), (uc_, vc_) = uv
        den = (vb_ - vc_) * (ua_ - uc_) + (uc_ - ub_) * (va_ - vc_)
        if abs(den) < 1e-9: continue
        l1 = ((vb_ - vc_) * (gx - uc_) + (uc_ - ub_) * (gy - vc_)) / den; l2 = ((vc_ - va_) * (gx - uc_) + (ua_ - uc_) * (gy - vc_)) / den
        m = (l1 > -0.08) & (l2 > -0.08) & (1 - l1 - l2 > -0.08)
        ys, xs = gy[m].astype(int), gx[m].astype(int); ok = (ys >= 0) & (ys < TEX) & (xs >= 0) & (xs < TEX)
        atlas[ys[ok], xs[ok], :3] = DOUBLET[None] * (1 + 0.08 * rng.normal(size=(ok.sum(), 1))); atlas[ys[ok], xs[ok], 3] = 1
    # (the cuff's inside: the fur turned in at the opening)
    last = np.array(fur_pts[-1]); c = fur[-1][1]; ins = c + (last - c) * 0.8 - ax * 0.02
    add_grid('sleeves', [list(last), list(ins)], [[uv_in('fur', 2 * j / SN, 1) for j in range(SN)]] * 2,
             [[w for _, _, w in fur[-1][2]]] * 2, lambda i, c=c: c)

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
out = {'note': 'py/blender/lord_garments.py', 'pos': np.round(P, 5).ravel().tolist(), 'nrm': np.round(NR, 4).ravel().tolist(),
       'uv': np.round(np.array(UV), 5).ravel().tolist(), 'bones': names,
       'bi': [[names.index(n) for n, _ in w] + [0] * (4 - len(w)) for w in BW],
       'bw': [[round(x, 4) for _, x in w] + [0] * (4 - len(w)) for w in BW],
       'tris': T.ravel().tolist(), 'parts': parts}
json.dump(out, open(os.path.join(out_dir, 'lord-garments.json'), 'w'), separators=(',', ':'))
img = bpy.data.images.new('g', TEX, TEX, alpha=True); img.pixels[:] = atlas[::-1].ravel()
img.filepath_raw = os.path.join(out_dir, 'lord-garments.png'); img.file_format = 'PNG'; img.save()
print('garments', len(P), 'vertices', len(T), 'triangles', {k: sum(c for _, c in v) for k, v in parts.items()}, flush=True)
