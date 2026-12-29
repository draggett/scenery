"""
Dress a Rocketbox body from Gemini's pictures (Dave, 10 Dec: "Yes, start the lord"; notes/medieval-avatars.md):
the dressed front and back pictures, drawn over the guides of py/blender/avatar_guides.py (same frame), projected
onto the body's texture.

  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/project_outfit.py -- Sports_Male_01 \
      FRONT.jpeg BACK.jpeg GUIDE_DIR OUT.png [--tex 2048]

Each texel of the body material: its point in the rest pose (as the guides were rendered), seen from the front
and from the back camera (orthographic, the guide's frame); its colour from the pictures, weighted by how
squarely each camera sees it and only where that camera sees it (a depth test against the body), blended at the
sides. The bare hands (texels bound to a hand or finger bone) keep the body's own texels. OUT.png: RGBA, alpha 255 for clothing, 0 for "keep the body's own texel" (js/avatar.js OUTFITS texture).
"""
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
name, front_p, back_p, guide_dir, out_p = argv[:5]
TEX = int(argv[argv.index('--tex') + 1]) if '--tex' in argv else 2048
# --under-veil (the lady): her back picture shows her sheer veil over her shoulders and back, and the veil is a
# garment of its own (py/blender/lady_garments.py), so the body's texels there are the gown under it, not the veil
# (Dave, 11 Dec: "she should not have a white cloth on her back under the headcloth. Look at the guide picture of
# her from behind")
UNDER_VEIL = '--under-veil' in argv
# --side: a third picture, FRONT with -side for -front, drawn over the guides' side view (the figure's left in profile,
# py/blender/avatar_guides.py), projected onto the texels that face the sides: the left from it, the right from it
# mirrored (Dave, 13 Dec, the monk: "see if we can improve on how we create the models")
SIDE = '--side' in argv
# --tonsure: the head's shaved skin from the pictures, not the body's own hair: where they show skin on the scalp (above
# 1.62 m, away from the face), as on the monk's crown and the back of his head below his ring of hair (Dave, 13 Dec)
TONSURE = '--tonsure' in argv
# --clean-shaven: the body's own stubble lifted to skin, as the monk's (the groom, 23 Dec)
SHAVEN = '--clean-shaven' in argv
# --beard r,g,b: a short full beard and moustache in this colour, grown from the body's own stubble (the rider, 23 Dec): his picture's is
# too small to project (150 px of face), so its place and depth are his own stubble's, filled out, in fine strands
BEARD_C = np.array([float(q) for q in argv[argv.index('--beard') + 1].split(',')]) if '--beard' in argv else None
# --hair X: the body's own hair times this
HAIR_K = float(argv[argv.index('--hair') + 1]) if '--hair' in argv else 1.0
# --hair-dull X: and that much of the way to grey (the drummer: his own hair, lit, had come out ginger)
HAIR_D = float(argv[argv.index('--hair-dull') + 1]) if '--hair-dull' in argv else 0.0
# --hair-colour r,g,b: Sports_Female_01's own fair hair in this colour (sRGB, 0-1), its strands kept (the flute player, 27 Dec): told from her skin by
# its colour, and by its place in the head's texture (never within the face, nor on the ears)
HAIR_C = np.array([float(q) for q in argv[argv.index('--hair-colour') + 1].split(',')]) if '--hair-colour' in argv else None
# --neck-skin Z: the head mesh's own skin down to this height (m), whatever the pictures show: a hood stands round it
NECK_Z = float(argv[argv.index('--neck-skin') + 1]) if '--neck-skin' in argv else None
# --neckline: the alewife's wide one over bare skin (23 Dec), its curve as her pictures have it, in front and behind, and 1.5 cm more: within it her own skin,
# body and head alike (told by the pictures' colours it was ragged), and the head's own above it whatever they show (her kerchief is modelled)
NECKLINE = '--neckline' in argv
# --round-neck: with it, a jumper's instead (26 Dec): higher and narrower
ROUND = '--round-neck' in argv
# --cuffs: cloth and skin parted at the wrists by the line found in the pictures (cuff_line.py), INSIDE short of it, where garment_kit.py cuts the mesh
CUFFS = '--cuffs' in argv
# --surcoat X: a dark sleeveless surcoat over pale sleeves (the guard, 26 Dec): within X of the middle, from the belt to the shoulders, nothing pale: neither the sleeve
# hanging before his side in the side picture nor the one at the armhole's edge
SURCOAT = float(argv[argv.index('--surcoat') + 1]) if '--surcoat' in argv else None
# --feet r,g,b: the bare feet's soles, and what the pictures show pale there, in this colour, under the shoes that stand round them (their skin had shown at the soles, walking)
FEET = np.array([float(q) for q in argv[argv.index('--feet') + 1].split(',')]) if '--feet' in argv else None
# --skin-tone: the body's own skin (the face, neck and hands, which are kept) matched to the pictures' skin in colour and
# tone, its own fine detail kept (Dave, 13 Dec: "the guides generally show better skin texture for face, neck and hands
# than the models. Would it be practical to update the model's skin texture using the guides as inspiration?"; "Yes,
# try it"). The pictures' faces are too small (about 150 px tall, the texture's about 650) to project as they are, and
# carry their own studio lighting; so they set the tone: in log colour, the mean skin's colour moved half way to theirs,
# its brightness kept, its contrast stretched by their ratio within 1 to 1.1, learned on the face skin both see
# squarely and applied to every kept skin texel, head and hands.
SKIN_TONE = '--skin-tone' in argv
TONE = None
RB = '../head/data/avatars/rocketbox/Assets/Avatars'
fbx = next(os.path.join(RB, g, name, 'Export', f'{name}.fbx') for g in ('Adults', 'Professions') if os.path.exists(os.path.join(RB, g, name, 'Export', f'{name}.fbx')))
frame = json.load(open(os.path.join(guide_dir, f'{name.lower()}-frame.json')))
C, SCALE = np.array(frame['centre']), frame['ortho_scale']
FRONT_SIGN = -1 if frame['front_from'] == '-y' else 1          # the front camera's side of the figure (y)

def load(p):
    im = bpy.data.images.load(p); w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]   # top row first
    return a
pic = {'front': load(front_p), 'back': load(back_p)}
if UNDER_VEIL or SIDE: pic['side'] = load(front_p.replace('-front', '-side'))
SIDE_SIGN = 1 if frame.get('side_from', '+x') == '+x' else -1     # the side camera's side of the figure (x)
# --parti: clothes in two colours down the middle, the drummer's (parti.py)
PARTI = '--parti' in argv
if PARTI: sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import parti; pic = {v: parti.plain(q, v) for v, q in pic.items()}
guide = {v: load(os.path.join(guide_dir, f'{name.lower()}-{v}.png')) for v in ('front', 'back')}
PH, PW = pic['front'].shape[:2]
# --wipe x0,y0,x1,y1: in that box of the front picture, what is pale (the ends of the groom's coif ties, lying on his tunic: they are
# modelled, groom_garments.py) painted over with the cloth beside it (Dave's groom, 23 Dec)
if '--wipe' in argv:
    x0_, y0_, x1_, y1_ = (int(q) for q in argv[argv.index('--wipe') + 1].split(','))
    for r_ in range(y0_, y1_):
        row_ = pic['front'][r_, x0_:x1_]; cloth_ = row_[:, 2] < 0.3; cloth_ &= np.roll(cloth_, 2) & np.roll(cloth_, -2)
        if cloth_.sum() > 4: k_ = np.nonzero(cloth_)[0]; j_ = np.arange(len(row_)); row_[:] = np.where(cloth_[:, None], row_, row_[k_[np.abs(j_[:, None] - k_[None]).argmin(1)]])
# --side-hand X0,Y0,X1,Y1: as skirt_texture.py's: that box of the side picture painted over with the cloth behind it, mirrored
if '--side-hand' in argv: x0_, y0_, x1_, y1_ = (int(q) for q in argv[argv.index('--side-hand') + 1].split(',')); pic['side'][y0_:y1_, x0_:x1_] = pic['side'][y0_:y1_, x1_:2 * x1_ - x0_][:, ::-1].copy()
# --outline Z0,Z1: between these heights (m), the pictures' plain background and the few pixels at the figure's outline painted over with the
# cloth inside it, mirrored: where the body is a little wider than the figure drawn on it (inside his thighs, behind his knees), the
# background had been painted on the hose, white patches seen when he sat (Dave, 25 Dec: "small visible tears in the inside of his right leg")
def fill_outline(im, z0, z1, rim=5):
    from collections import deque
    H, W = im.shape[:2]; bg = np.median(np.concatenate([im[:40, :40].reshape(-1, 3), im[:40, -40:].reshape(-1, 3)]), 0); like = np.abs(im - bg).max(2) < 0.13; out_ = np.zeros((H, W), bool)
    q = deque([(r, c) for r in range(H) for c in (0, W - 1) if like[r, c]] + [(r, c) for c in range(W) for r in (0, H - 1) if like[r, c]])
    for r, c in q: out_[r, c] = True
    while q:
        r, c = q.popleft()
        for a, b in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
            if 0 <= a < H and 0 <= b < W and like[a, b] and not out_[a, b]: out_[a, b] = True; q.append((a, b))
    for r in range(int(H / 2 - (z1 - C[2]) * H / SCALE), int(H / 2 - (z0 - C[2]) * H / SCALE)):
        e = np.flatnonzero(np.diff(np.concatenate([[1], out_[r].astype(int), [1]]))); runs = [(a + rim, b - 1 - rim) for a, b in zip(e[::2], e[1::2]) if b - a > 4 * rim]   # (the cloth, from its first column to its last)
        if not runs: continue
        x = np.arange(W); best = np.full(W, 1e9); src = x.copy()
        for a, b in runs:
            d = np.maximum(np.maximum(a - x, x - b), 0); m = np.where(x < a, np.minimum(2 * a - x, b), np.where(x > b, np.maximum(2 * b - x, a), x)); src = np.where(d < best, m, src); best = np.minimum(best, d)
        im[r] = im[r, src]
if '--outline' in argv:
    for v_ in pic: fill_outline(pic[v_], *(float(q) for q in argv[argv.index('--outline') + 1].split(',')))
# --gain X: the clothes darker by this (the pictures are lit already, and the game's sun lights them again)
GAIN = float(argv[argv.index('--gain') + 1]) if '--gain' in argv else 1.0
for v in guide:   # the guides at the pictures' size (nearest: only for the "unchanged" test)
    g = guide[v]; ys = (np.arange(PH) * g.shape[0] / PH).astype(int); xs = (np.arange(PW) * g.shape[1] / PW).astype(int)
    guide[v] = g[ys][:, xs]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, use_anim=False, automatic_bone_orientation=False)
dg = bpy.context.evaluated_depsgraph_get()

def to_img(P, view):
    """World points (N,3) → picture pixel (x, y) and depth toward the camera (smaller nearer). view 'side': the
    figure's left, facing the picture's left edge; 'sideR': its right, the side picture mirrored (the same pixel)."""
    s = PH / SCALE
    if view in ('side', 'sideR'):
        x = PW / 2 - (P[:, 1] - C[1]) * s * FRONT_SIGN * SIDE_SIGN
        y = PH / 2 - (P[:, 2] - C[2]) * s
        cam_x = C[0] + (SIDE_SIGN if view == 'side' else -SIDE_SIGN) * 10
        return x, y, np.abs(P[:, 0] - cam_x)
    dx = (P[:, 0] - C[0]) * s
    x = PW / 2 + (dx if view == 'front' else -dx)
    y = PH / 2 - (P[:, 2] - C[2]) * s
    cam_y = C[1] + (FRONT_SIGN if view == 'front' else -FRONT_SIGN) * 10
    depth = np.abs(P[:, 1] - cam_y)
    return x, y, depth

# --moves GARMENTS.json: the body as its garments file reshapes it (bodyMove: old position, new position, normal), so
# the pictures land on the figure as it is drawn (the lady's bust, sleeves and waist; 12 Dec)
MOVES = {}
if '--moves' in argv:
    for m in json.load(open(argv[argv.index('--moves') + 1]))['bodyMove']: MOVES.setdefault(tuple(int(round(c * 1000)) for c in m[:3]), []).append(m)
def moved(co, nrm=None):
    co = co.copy(); n = 0
    for i, c in enumerate(co.copy()):
        k = [int(round(v * 1000)) for v in c]
        for d in ((a, b, e) for a in (0, -1, 1) for b in (0, -1, 1) for e in (0, -1, 1)):
            m = next((m for m in MOVES.get((k[0] + d[0], k[1] + d[1], k[2] + d[2]), ()) if abs(m[0] - c[0]) + abs(m[1] - c[1]) + abs(m[2] - c[2]) < 5e-5), None)
            if m: co[i] = m[3:6]; n += 1; break
        if m and nrm is not None: nrm[i] = m[6:9]
    return co, n
# every mesh's triangles in the world (for the depth maps), and the body material's (to paint)
def part(o, me, co, M, sel, kind, mat):
    uvl = me.uv_layers.active.data
    # the bare hands: vertices bound mostly to a hand or finger bone keep the body's own texels (its skin, so
    # the skin tone can follow the wearer's; Gemini's copy of them is a shade off)
    gname = {g.index: g.name for g in o.vertex_groups}
    def bare(v):
        gs = sorted(((g.weight, gname.get(g.group, '')) for g in me.vertices[v].groups), reverse=True)
        return bool(gs) and any(k in gs[0][1] for k in ('Hand', 'Finger'))
    hand = np.array([bare(v) if kind == 'body' else co[v, 2] > ZCUT for v in range(len(me.vertices))], float)
    nrm = np.array([v.normal for v in me.vertices]) @ M[:3, :3].T
    nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
    if MOVES: co, k_ = moved(co, nrm); print(kind, 'vertices moved', k_, flush=True)
    return {'P': co[np.array([t.vertices[:] for t in sel])], 'N': nrm[np.array([t.vertices[:] for t in sel])],
            'UV': np.array([[uvl[l].uv[:] for l in t.loops] for t in sel]), 'mat': mat,
            'H': hand[np.array([t.vertices[:] for t in sel])]}

# (the neck and upper chest are in the head's texture: dressed below the Head bone, where the picture isn't skin)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
hb = next(b for b in arm.data.bones if b.name.endswith(' Head'))
ZCUT = (arm.matrix_world @ hb.head_local).z
print('head bone at', round(ZCUT, 3), flush=True)
HEAD_AXIS = np.array(arm.matrix_world @ hb.head_local)[:2]
tris_all, parts = [], {}
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles()
    M = np.array(o.matrix_world)
    co = np.array([v.co for v in me.vertices]); co = co @ M[:3, :3].T + M[:3, 3]
    lt = np.array([t.vertices[:] for t in me.loop_triangles])
    tris_all.append((moved(co)[0] if MOVES else co)[lt])
    mats = [s.material.name if s.material else '' for s in o.material_slots]
    for kind, bi in (('body', next((i for i, n in enumerate(mats) if 'body' in n.lower()), None)),
                     ('head', next((i for i, n in enumerate(mats) if 'head' in n.lower()), None))):
      if bi is None: continue
      sel = [t for t in me.loop_triangles if t.material_index == bi]
      parts[kind] = part(o, me, co, M, sel, kind, mats[bi])
tris_all = np.concatenate(tris_all)
print('triangles', {k: len(v['P']) for k, v in parts.items()}, 'all', len(tris_all), flush=True)


def zbuffer(view):
    zb = np.full((PH, PW), np.inf, np.float32)
    for T in tris_all:
        x, y, d = to_img(T, view)
        x0, x1 = int(max(0, np.floor(x.min()))), int(min(PW - 1, np.ceil(x.max())))
        y0, y1 = int(max(0, np.floor(y.min()))), int(min(PH - 1, np.ceil(y.max())))
        if x0 > x1 or y0 > y1: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        den = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if abs(den) < 1e-9: continue
        a = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / den
        b = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / den
        c = 1 - a - b
        inside = (a >= -1e-4) & (b >= -1e-4) & (c >= -1e-4)
        z = a * d[0] + b * d[1] + c * d[2]
        sub = zb[y0:y1 + 1, x0:x1 + 1]
        np.minimum(sub, np.where(inside, z, np.inf), out=sub)
    return zb
VIEWS = ('front', 'back', 'side', 'sideR') if SIDE else ('front', 'back')
zb = {v: zbuffer(v) for v in VIEWS}
print('depth maps done', flush=True)

def sample(img, x, y):
    xi = np.clip(x.astype(int), 0, PW - 1); yi = np.clip(y.astype(int), 0, PH - 1)
    return img[yi, xi]
def skin(c):
    """Skin-coloured picture pixels (warm, not as saturated as the gold chain; red cloth and grey fur fail)."""
    r, g, b = c[:, 0], c[:, 1], c[:, 2]
    return (r > 0.35) & (r - g > 0.08) & (r - g < 0.32) & (g - b > 0.02) & (g - b < 0.16)

if TONSURE or SHAVEN or BEARD_C is not None:
    # (Dave, 13 Dec, with pictures of the monk's head in the game: "the skin has a dark brown stain, where it should have the
    # same colour as the skin on the front of the face" and "The top of the head is messed up. I thought that monks
    # shaved the top of their heads". Painting the scalp where the pictures showed skin had left the body's own hair on
    # the crown, which no camera sees squarely, and the side picture's ear shadow behind the ear. The head is now
    # painted by its shape, as his pictures: the crown shaved above the ring (its top edge 1.781 m in front, 1.768
    # behind); the ring of hair down to 1.743 in front (the fringe), 1.709 at the sides, 1.675 behind; shaved below
    # it, wherever the body's own texture is hair. Shaved skin: the body's own face colour; the ring: the pictures'
    # brown in fine strands, darker at its lower edge.)
    _b = load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data', 'bodies', f'{name.lower()}_0.jpg'))[..., :3]
    _m = ((_b[..., 0] > 0.62) & (_b[..., 0] - _b[..., 2] > 0.12) & (_b.mean(2) > 0.6)).astype(np.float32)
    _k = 9; _c = np.pad(_m, _k).cumsum(0).cumsum(1)
    BASE_SKIN = (_c[2 * _k:, 2 * _k:] - _c[:-2 * _k, 2 * _k:] - _c[2 * _k:, :-2 * _k] + _c[:-2 * _k, :-2 * _k]) / (2 * _k) ** 2 > 0.5
    BASE_SKIN = np.pad(BASE_SKIN, ((0, TEX - BASE_SKIN.shape[0]), (0, TEX - BASE_SKIN.shape[1])))
    FACE_SKIN = np.median(np.concatenate([_b[650:760, 650:780].reshape(-1, 3), _b[650:760, 1270:1400].reshape(-1, 3)]), 0)   # (the face's sides, by the ears, which the shaved scalp meets)
    _f = pic['front']; _rows = [int(PH / 2 - (z - C[2]) * PH / SCALE) for z in (1.775, 1.75)]
    _q = _f[_rows[0]:_rows[1], int(PW / 2 - 30):int(PW / 2 + 30), :3].reshape(-1, 3); RING = np.median(_q[_q.mean(1) < 0.45], 0)
    print('tonsure: face skin', FACE_SKIN.round(3), 'ring', RING.round(3), flush=True)
    # (clean-shaven: Dave, 13 Dec, "the monk should not have a moustache and facial hair on his chin". The base head
    # texture's stubble, over the upper lip, round the mouth and on the chin and jaw (texels 620..1430 across, 745..1240
    # down), lifted to the skin round it: each texel darker than the clean skin beside the moustache by more than a
    # little is hair, softened a texel or two; there the skin's colour, shaded as the skin's broad light and shade, with
    # a fine grain. The lips (an ellipse round 1020, 828) and the nostrils (above 745) kept.)
    def _box1(a, r, ax):                                                  # (a box blur of radius r along axis ax)
        if r < 1: return a
        a = np.moveaxis(a, ax, 0); pad = np.concatenate([np.repeat(a[:1], r + 1, 0), a, np.repeat(a[-1:], r, 0)]); c = pad.cumsum(0)
        return np.moveaxis((c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1), 0, ax)
    class _nd:                                                            # (Blender's Python has no SciPy: three box blurs, near a Gaussian)
        @staticmethod
        def gaussian_filter(a, sigma):
            r = max(1, int(round(sigma * 1.13))) if sigma >= 0.6 else 0; a = np.asarray(a, np.float64)
            for _ in range(3): a = _box1(_box1(a, r, 0), r, 1)
            return a
    _H, _W = _b.shape[:2]; _yy, _xx = np.mgrid[0:_H, 0:_W]
    _ref = np.median(np.concatenate([_b[760:800, 700:790].reshape(-1, 3), _b[760:800, 1250:1340].reshape(-1, 3)]), 0)
    _L = _b.mean(2); _Lr = _ref.mean()
    # (darker than the skin, or greyer: the stubble under the lower lip is grey rather than dark)
    _sat = (_b[..., 0] - _b[..., 2]) / np.maximum(_L, 1e-3); _sr = (_ref[0] - _ref[2]) / _Lr
    _hair = np.maximum(np.clip((0.99 * _Lr - _L) / (0.14 * _Lr), 0, 1), np.clip((0.88 * _sr - _sat) / (0.3 * _sr), 0, 1))
    _hair = _nd.gaussian_filter(_hair, 1.2)
    _box = np.clip(np.minimum.reduce([(_xx - 620) / 40, (1430 - _xx) / 40, (_yy - 745) / 12, (1240 - _yy) / 50]), 0, 1)
    _lip = np.clip((np.hypot((_xx - 1020) / 128, (_yy - 828) / 28) - 1) / 0.15, 0, 1)
    BEARD = (np.clip(1.3 * _hair, 0, 1) * _box * _lip).astype(np.float32)
    # (the skin's broad shading from the clean skin round about, not the lips; where there is none, even)
    _skin = (BEARD < 0.05) & (_lip > 0.99) & (_yy > 760)
    _num = _nd.gaussian_filter(np.where(_skin, _L, 0), 45); _den = _nd.gaussian_filter(_skin.astype(float), 45)
    _shade = np.where(_den > 0.15, _num / np.maximum(_den, 1e-3) / _Lr, 1.0); _shade = np.clip(_nd.gaussian_filter(_shade, 20), 0.95, 1.06)
    _grain = 1 + 0.012 * _nd.gaussian_filter(np.random.default_rng(3).normal(size=(_H, _W)), 0.8) / 0.3
    CLEAN = _b * (1 - BEARD[..., None]) + (_ref[None, None] * (_shade * _grain)[..., None]) * BEARD[..., None]
    BEARD = np.pad(BEARD, ((0, TEX - _H), (0, TEX - _W))); CLEAN = np.pad(CLEAN, ((0, TEX - _H), (0, TEX - _W), (0, 0)))
    print('clean-shaven:', int((BEARD > 0.5).sum()), 'texels of stubble lifted to the skin', _ref.round(3), flush=True)
def own_hair(out):
    """The beard and the hair's colour (--beard, --hair), over the finished head texture."""
    H, W = _b.shape[:2]; assert (H, W) == (TEX, TEX), (H, W); cur = np.where(out[..., 3:] > 0.5, out[..., :3], _b); a = np.zeros((H, W)); rng = np.random.default_rng(11)
    if HAIR_K != 1:
        L = _b.mean(2); w = np.clip((0.58 - L) / 0.16, 0, 1) * np.clip((940 - _yy) / 60, 0, 1)
        for x0, y0, x1, y1 in ((730, 556, 1330, 650), (900, 430, 1130, 556), (420, 610, 590, 870), (1470, 610, 1640, 870)):   # (not his brows and eyes, nor his ears)
            w *= 1 - np.clip(np.minimum.reduce([_xx - x0, x1 - _xx, _yy - y0, y1 - _yy]) / 14.0, 0, 1)
        if SHAVEN: w *= np.clip(1 - 4 * BEARD[:H, :W], 0, 1)   # (his stubble is skin by now)
        w = _nd.gaussian_filter(w, 1.5); cur = cur * (1 - w * (1 - HAIR_K))[..., None]; cur = cur + (cur.mean(2, keepdims=True) * (1.06, 1.0, 0.94) - cur) * (w * HAIR_D)[..., None]; a = np.maximum(a, w > 0.01)
    if BEARD_C is not None:
        B = BEARD[:H, :W].astype(np.float64); depth = np.clip(_nd.gaussian_filter(B, 15) * 2.0 - 0.14, 0, 1) * np.clip((np.hypot((_xx - 1020) / 128, (_yy - 828) / 28) - 0.96) / 0.12, 0, 1)
        depth *= np.clip(np.minimum(_xx - 640, 1410 - _xx) / 170, 0, 1) * np.where((_xx < 780) & (_yy < 880), 0, 1)   # (fading towards the ears; no stray patch on the cheek)
        depth *= np.clip((1100 - _yy) / 130, 0, 1)                           # (thinning out under the jaw)
        n = rng.normal(size=(H, W)); st = np.zeros((H, W))                  # (strands: noise drawn out down the face, leaning outwards from the chin)
        for k in range(-7, 8): st += np.roll(np.roll(n, k, 0), 0, 1)
        lean = np.zeros((H, W))
        for k in range(-7, 8): lean += np.roll(np.roll(n, k, 0), k // 2, 1) * (_xx > 1022) + np.roll(np.roll(n, k, 0), -(k // 2), 1) * (_xx <= 1022)
        st = _nd.gaussian_filter(np.where(np.abs(_xx - 1022) < 60, st, lean), 0.7); st /= st.std()
        m = np.clip(depth * (0.8 + 0.17 * st) + 0.2 * B * depth, 0, 0.94); shade = np.clip(1 + 0.24 * _nd.gaussian_filter(st, 0.8) / 0.8, 0.5, 1.7)
        cur = cur * (1 - m[..., None]) + BEARD_C * shade[..., None] * m[..., None]; a = np.maximum(a, m > 0.02)
    out[..., :3] = np.where(a[..., None] > 0, cur, out[..., :3]); out[..., 3] = np.where(a > 0, 1, out[..., 3])
def tonsure(p, n, gx, gy, col, keep):
    t = np.arctan2(p[:, 0] - HEAD_AXIS[0], (p[:, 1] - HEAD_AXIS[1]) * FRONT_SIGN)       # (0: the front)
    ct = np.cos(t); z = p[:, 2]
    # (the ring as his pictures: a band 4.5 cm deep all the way round, its top 1.777 m over his brow and 1.727 behind;
    # the same line as the hair's band in monk_garments.py, which stands over it. Dave, 13 Dec: "The band for the monk's
    # hair should have the same height all the way around". It had been 3.8 cm deep in front, 9.3 behind)
    ztop = 1.752 + 0.025 * ct
    zbot = ztop - 0.045
    face = (n[:, 1] * FRONT_SIGN > 0.3) & (z < zbot)
    crown = z > ztop
    ring = ~crown & (z > zbot)
    # (and the body's own hair at the temples, and on the nape down to the neck: it had stopped at 1.60 m, leaving his own
    # brown hair on the nape under a seam across the back of the head; Dave, 13 Dec, the pictures' nape is shaved)
    below = ~crown & ~ring & (~face | (z > 1.712)) & ~BASE_SKIN[gy, gx] & (z > 1.5)
    grain = 1 + 0.03 * np.sin(p[:, 0] * 2900 + p[:, 2] * 1700) * np.sin(p[:, 1] * 2300 - p[:, 2] * 900)
    shaved = FACE_SKIN[None] * (0.97 * grain)[:, None]
    # (lighter, with texture: Dave, 13 Dec: "The monk's brown (painted) hair would benefit from a lighter brown with some
    # texture". A mid brown, 1.6 times the pictures' median, warmer in its highlights; clumps of hair combed down, about
    # 1.5 cm wide, each lighter or darker, finer strands within them wavering as they fall, a fine grain, a sheen round the
    # ring's shoulder, darker under its lower edge)
    # (a soft mid brown: the pictures' median 1.6 times lighter had come out ginger in the sun, so less red; 13 Dec)
    base = np.array([0.36, 0.27, 0.185]); light = np.array([0.5, 0.39, 0.28]); dark = np.array([0.18, 0.13, 0.09])
    wav = 0.04 * np.sin(z * 260 + t * 7)                                  # (strands waver as they fall)
    clump = np.sin(t * 29 + wav * 9 + 1.7 * np.sin(t * 11)) * 0.5 + 0.5
    strand = 0.5 + 0.5 * np.sin((t + wav) * 620 + 2.3 * np.sin(t * 83)) * np.sin((t - wav) * 410 + 0.7 + 3 * np.sin(t * 47))   # (fine: about 1.5 mm)
    grain = 0.5 + 0.5 * np.sin(p[:, 0] * 5100 + p[:, 1] * 3700 + p[:, 2] * 900) * np.sin(p[:, 1] * 4300 - p[:, 0] * 2900 + p[:, 2] * 1300)
    h = (z - zbot) / np.maximum(ztop - zbot, 1e-3)                          # (0 at the lower edge, 1 at the crown's edge)
    sheen = np.exp(-((h - 0.72) / 0.18) ** 2)
    k = np.clip(0.28 + 0.14 * clump + 0.3 * strand + 0.2 * grain + 0.3 * sheen - 0.45 * np.clip(1 - h / 0.25, 0, 1), 0, 1)
    hair = np.where(k[:, None] < 0.5, dark[None] + (base - dark)[None] * (2 * k)[:, None], base[None] + (light - base)[None] * (2 * k - 1)[:, None])
    col = np.where(crown[:, None] | below[:, None], shaved, np.where(ring[:, None], hair, col))
    keep = np.where(crown | ring | below, 0.0, keep)
    bw = BEARD[gy, gx] > 0.02                                             # (clean-shaven: the stubble lifted to skin)
    col = np.where(bw[:, None], CLEAN[gy, gx], col); keep = np.where(bw, 0.0, keep)
    return col, keep

def under_veil(p, col, n, seen):
    """Texels on her back (the back half) whose colour is the veil's (pale, unsaturated), from the veil's hem up:
    the gown under it, as the back picture shows through the veil. Her surcoat is sideless: below the veil's hem
    its blue back panel runs between ermine-edged openings (the edges 9 cm either side of the middle), the green
    kirtle showing through them; under the veil the openings' edges curve out to the armholes (17 cm out, 10 cm
    up) and the blue covers the back from arm to arm. Across the back of her neck, the surcoat's ermine collar
    (about 1.41 .. 1.455 in the middle, lower along the shoulders, 12 cm either side). Above it, her neck: the body's own skin (the second result).
    The blue and green are the picture's own texels from below the hem, tiled, so the cloth runs on unbroken;
    the ermine is the front picture's, spots and all (Dave, 11 Dec: "Note the discontinuity in the lower back
    compared to the guide image. Also the ermine in the guide image across the back of her neck is mis
    presented")."""
    x, y, z = p[:, 0] - C[0], p[:, 1], p[:, 2]
    mx, mn = col.max(1), col.min(1)
    veil = (mx - mn < 0.1) & (col.mean(1) > 0.35)
    yb = (y - C[1]) * -FRONT_SIGN                                          # (+: behind the middle)
    nf = n[:, 1] * FRONT_SIGN                                              # (+: facing the front camera)
    shows = (seen & (nf > 0.02)) | (nf > 0.3)                              # (what the front view shows: never the back's cloth)
    back = (yb > -0.02) & ~shows
    # (the shoulders' tops, just forward of the middle: the front picture alone, its ermine, blue edge and sleeve. They
    # had been painted with the back's blue, jagged patches over the ermine from the front: the diff sheet, 12 Dec)
    # (and the front of the torso everywhere: the bust's old edges, hidden from the camera, had let the back picture in)
    tops = ((yb > -0.05) & ~back & (z > 1.36)) | ((nf > 0.2) & (yb < 0) & (np.abs(x) < 0.16) & (z > 1.0)) | ((yb < -0.03) & (np.abs(x) < 0.125) & (z > 1.15) & (z < 1.42))
    if tops.any():
        fx, fy, _ = to_img(p[tops], 'front'); col = col.copy(); col[tops] = sample(pic['front'], fx, fy)
    ax = np.abs(x)
    # (a U: lowest in the middle, curving up towards the shoulders; Dave, 11 Dec: "the ermine around her neck
    # curves up towards the shoulders rather than a straight horizontal")
    collar = back & (z >= 1.405 + 2.5 * ax ** 2) & (z < 1.45 + 2.5 * ax ** 2) & (ax < 0.125)
    # (all of her neck above the collar to the hairline, veil-coloured texels, as skin: Dave, 11 Dec: "and remove
    # the pale band on her neck")
    # (by place, whatever the colour, behind the middle; at the neck's sides only what is the veil's colour)
    neck = (back | ((yb > -0.06) & veil)) & (z >= 1.45 + 2.5 * ax ** 2) & (ax < 0.1)
    # (from 1.18 up, all of the back between the arms (the veil's hem, darker, had left a ragged seam), and the
    # veil's colour further out, over the arms' tops; below 1.18 the picture as it is, the same cloth)
    m = back & (z > 1.18) & (z < 1.52) & ~neck & (ax < 0.26) & (veil | (ax < 0.19))
    out = col.copy()
    s_ = PH / SCALE                                                       # (picture pixels per metre)
    px, pz = (x * s_).astype(int), (z * s_).astype(int)
    def tile(img, c0, c1, r0, r1):
        return img[r0 + pz % (r1 - r0), c0 + px % (c1 - c0), :3]
    # (the cloth above 1.18 from the picture below it, mirrored about that line, so it meets the picture there
    # with no seam; across, the texel's own column where the panel (or the opening) is below it, else mirrored
    # into it: no repeats)
    bx, by, _ = to_img(p, 'back'); rb = PH / 2 - (1.18 - C[2]) * s_
    tri = lambda d, L: L - np.abs(np.mod(d, 2 * L) - L)
    sy = np.clip(rb + tri(rb - by, 90), 0, PH - 1).astype(int)
    def fold(c, c0, c1): return (c0 + tri(c - c0, c1 - c0)).astype(int)
    blue_ = pic['back'][sy, fold(bx, 366, 465), :3]
    green_ = pic['back'][sy, np.where(bx < PW / 2, fold(bx, 338, 346), fold(bx, 486, 493)), :3]
    # (the openings' ermine edges, from the hem's 9 cm either side up under the veil, curving out to under the
    # armpits: Dave, 11 Dec: "the white bands on the blue top rise up to just under the shoulders, underneath
    # the white headcloth" then "under the armpits, my mistake"; the green kirtle outside them)
    xe = 0.09 + 0.08 * np.clip((z - 1.19) / 0.16, 0, 1) ** 2
    opening = z < 1.355                                                    # (into the armpit: Dave, 11 Dec, "the white stripes should continue to her arm pit rather than finishing below")
    hw_ = 0.006 * np.clip(np.abs(n[:, 1]) * 1.2, 0.2, 1)                   # (the same width on the cloth where it turns to the side, not a broad patch there)
    edge = opening & (np.abs(ax - xe) < hw_)
    kirtle = opening & (ax > xe + hw_)
    sleeve = ax > np.interp(z, [1.355, 1.45], [0.172, 0.15])               # (the armhole: from the armpit to the front's blue edge on the shoulder)
    erm = tile(pic['front'], 360, 400, 390, 500)
    w = m & ~collar
    out[w] = blue_[w]
    out[w & (kirtle | sleeve)] = green_[w & (kirtle | sleeve)]
    out[w & edge & ~sleeve] = ERMINE_EDGE
    out[collar & m] = erm[collar & m]
    # (her sides below the arms, which neither picture faces: they had taken the pictures' outline pixels, smeared white
    # and blue. There the side picture has the kirtle's green brocade, so its own texels, 12 Dec)
    sp = pic['side']; gr = (380 + tri(PH / 2 - (z - C[2]) * s_, 100)).astype(int); gc = (402 + tri((y - C[1]) * s_ + 300, 68)).astype(int)
    k = np.clip(np.where(nf > 0, 0.3 - nf, 0.55 + nf) / 0.2, 0, 1) * np.clip((ax - 0.09) / 0.01, 0, 1) * np.clip((0.2 - ax) / 0.02, 0, 1) * ((z > 1.0) & (z < 1.37))
    k = np.where(back & (ax < xe + 0.006) & (z < 1.355), 0, k)[:, None]
    # (and the sleeves where they had taken the pictures' white background at the arm's outline: white glints)
    glint = (ax > 0.17) & (z < 1.45) & (out.min(1) > 0.45) & (out.max(1) - out.min(1) < 0.15)
    # (and all along the sleeves where neither picture faces them, the brocade laid along the arm)
    arm_ = np.clip((0.5 - np.abs(n[:, 1])) / 0.25, 0, 1) * np.clip((ax - 0.185) / 0.015, 0, 1) * (z < 1.45)
    k = np.maximum(k, np.maximum(glint, arm_)[:, None]); far = ax > 0.185
    gr = np.where(far, 380 + tri((ax - z) * 0.707 * s_, 100), gr).astype(int)
    out = out * (1 - k) + sp[gr, gc, :3] * k
    return out, neck
ERMINE_EDGE = np.array([0.86, 0.84, 0.79])

def skin_tone(out, tone_k, head):
  global TONE
  gy = np.concatenate([q[0] for q in tone_k]); gx = np.concatenate([q[1] for q in tone_k])
  pc = np.concatenate([q[2] for q in tone_k]); ws = np.concatenate([q[3] for q in tone_k]); zz = np.concatenate([q[4] for q in tone_k])
  # (the body's own textures: which of its two files is the head's differs, the man's _0, the woman's _1; the one with
  # skin at the kept texels. They may be smaller than TEX: the woman's are 1024)
  best = None
  for k_ in (0, 1):
      b_ = load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data', 'bodies', f'{name.lower()}_{k_}.jpg'))[..., :3]
      c_ = b_[gy * b_.shape[0] // TEX, gx * b_.shape[1] // TEX]
      sk = (c_[:, 0] > 0.25) & (c_[:, 0] - c_[:, 2] > 0.06) & (c_[:, 0] - c_[:, 1] > 0.04) & (c_[:, 1] - c_[:, 2] > 0.02)
      if best is None or sk.mean() > best[0]: best = (sk.mean(), k_, c_)
  _, k_, bc = best
  print('skin tone: the', 'head' if head else 'body', 'from', f'{name.lower()}_{k_}.jpg', flush=True)
  isskin = (bc[:, 0] > 0.25) & (bc[:, 0] - bc[:, 2] > 0.06)
  if head and TONE is None:                      # (learned on the face's skin, seen squarely, both skin)
      m = isskin & skin(pc) & (ws > 0.5) & (zz > ZCUT - 0.06) & (zz < ZCUT + 0.12)
      lp, lb = np.log(np.clip(pc[m], 0.02, 1)), np.log(np.clip(bc[m], 0.02, 1))
      d = lp.mean(0) - lb.mean(0); lum = d.mean()
      k = float(np.clip(lp.mean(1).std() / max(1e-3, lb.mean(1).std()), 1.0, 1.1))
      TONE = (lb.mean(0), 0.5 * (d - lum), k)   # (half its colour, none of its brightness: in full it had tanned the nun's face orange and blotched it, the pictures' shading taken for skin)
      print('skin tone from', int(m.sum()), 'texels: pictures', np.exp(lp.mean(0)).round(3), 'body', np.exp(lb.mean(0)).round(3), 'contrast', round(k, 2), flush=True)
  if TONE is None: return
  mb, sh, k = TONE
  lc = np.log(np.clip(bc[isskin], 0.02, 1))
  out[gy[isskin], gx[isskin], :3] = np.clip(np.exp(mb + sh + (lc - mb) * k), 0, 1); out[gy[isskin], gx[isskin], 3] = 1

def woman_hair(out):
    """--hair-colour, over the finished head texture."""
    b = load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data', 'bodies', f'{name.lower()}_1.jpg'))[..., :3]; i = np.arange(TEX) * b.shape[0] // TEX; b = b[i][:, i].astype(np.float64)
    y, x = np.mgrid[0:TEX, 0:TEX] * (1000 / TEX); L = b.mean(2); sat = (b[..., 0] - b[..., 2]) / np.maximum(L, 1e-3); step = lambda a, c, q: np.clip((q - a) / (c - a), 0, 1)
    w = np.maximum(step(0.42, 0.6, sat), step(0.56, 0.42, L)); bun = w; w = w * step(1.0, 1.22, np.hypot((x - 500) / 172, (y - 292) / 150)) * step(430, 405, y); r = np.abs(x - 500)
    w *= 1 - np.minimum.reduce([step(212, 222, r), step(304, 294, r), step(290, 306, y)])
    w = np.maximum(w, step(1.24, 1.42, np.hypot((x - 500) / 172, (y - 292) / 150)) * step(292, 262, y))   # (her palest strands, well inside)
    w = np.where((y > 640) & (x > 515), bun, w); q = np.minimum(np.arange(TEX), TEX - np.arange(TEX)); k = np.exp(-(q / 2.0) ** 2); k /= k.sum(); K_ = np.fft.rfft2(k[:, None] * k[None]); w = np.clip(np.fft.irfft2(np.fft.rfft2(w) * K_, (TEX, TEX)), 0, 1)
    mid = np.median(L[(w > 0.9) & (y < 430)]); hair = HAIR_C * np.clip(L / mid, 0.35, 1.6)[..., None] ** 0.6; cur = np.where(out[..., 3:] > 0.5, out[..., :3], b); on = w > 0.01
    out[..., :3] = np.where(on[..., None], cur * (1 - w[..., None]) + hair * w[..., None], out[..., :3]); out[..., 3] = np.maximum(out[..., 3], on); print('hair:', int((w > 0.5).sum()), 'texels to', HAIR_C, flush=True)
EVEN = None
def even_skin(out, ev, head):
    """The bare skin within the neckline of one shade, the neck's, its fine detail kept: the base's chest is pinker than its neck, in two textures that meet there."""
    global EVEN
    gy, gx, w = (np.concatenate([e[k] for e in ev]) for k in range(3)); wm = np.zeros((TEX, TEX)); wm[gy, gx] = 1; L = np.log(np.clip(out[..., :3], 0.02, 1)); m = (w > 0) & (w < 1)
    if head or EVEN is None: EVEN = np.median(L[gy[m], gx[m]], 0) if head else np.log(SKIN_MID); print('skin within the neckline to', np.exp(EVEN).round(3), flush=True)
    r = np.minimum(np.arange(TEX), TEX - np.arange(TEX)); K_ = np.fft.rfft2(np.exp(-(r[:, None] / 12.0) ** 2) * np.exp(-(r[None] / 12.0) ** 2)); f = lambda A: np.fft.irfft2(np.fft.rfft2(A) * K_, (TEX, TEX)); d = f(wm) + 1e-6
    for c in range(3): low = f(wm * L[..., c]) / d; out[gy, gx, c] = np.exp(L[gy, gx, c] + 0.9 * w * (EVEN[c] - low[gy, gx]))
if NECKLINE:
    BASE_B = load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data', 'bodies', f'{name.lower()}_0.jpg'))[..., :3]; q_ = BASE_B.reshape(-1, 3); SKIN_MID = np.median(q_[(q_[:, 0] > 0.55) & (q_[:, 0] - q_[:, 2] > 0.12) & (q_[:, 0] - q_[:, 2] < 0.4)], 0); print('skin', SKIN_MID.round(3), flush=True)
    # (the gown between her arms, row by row: at its outline the pictures' white background had come in, a pale rag at her waist's sides)
    RUN = {}
    for v_ in ('front', 'back'):
        m_ = pic[v_].min(-1) < (0.945 if ROUND else 0.9); in__ = 24 if ROUND else 9;   # (a jumper: well in from its shaded edges)
        q_ = np.zeros((PH, 2)); q_[:, 1] = PW
        for r_ in range(328, 492):
            a_ = b_ = PW // 2
            while m_[r_, a_ - 1]: a_ -= 1
            while m_[r_, b_ + 1]: b_ += 1
            q_[r_] = a_ + in__, b_ - in__
        RUN[v_] = q_
if CUFFS:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from cuff_line import Cuff, INSIDE
    arm_ = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); bone_ = lambda n: np.array(arm_.matrix_world @ arm_.data.bones[n].head_local)
    CUFF = {S: Cuff(pic, lambda v, X: tuple(q.reshape(X.shape[:-1]) for q in to_img(X.reshape(-1, 3), v)[1::-1]), bone_(f'Bip01 {S} Forearm'), bone_(f'Bip01 {S} Hand'), S) for S in 'LR'}
def inward(p, x, y, view):
    if not NECKLINE: return x
    R_ = RUN[view][np.clip(y.astype(int), 0, PH - 1)]; return np.where((np.abs(p[:, 0]) < 0.17) & (p[:, 2] > 0.95) & (p[:, 2] < 1.29), np.clip(x, R_[:, 0], R_[:, 1]), x)
def paint(body, out_p, head):
  out = np.zeros((TEX, TEX, 4), np.float32)          # rgb, alpha (clothing)
  tone_k = []; even_ = []
  cov = np.zeros((TEX, TEX), bool)
  for k in range(len(body['P'])):
      P, N, UV, HB = body['P'][k], body['N'][k], body['UV'][k], body['H'][k]
      u = UV[:, 0] * TEX; v = (1 - UV[:, 1]) * TEX      # texture file rows top first
      x0, x1 = int(max(0, np.floor(u.min()))), int(min(TEX - 1, np.ceil(u.max())))
      y0, y1 = int(max(0, np.floor(v.min()))), int(min(TEX - 1, np.ceil(v.max())))
      den = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2])
      if abs(den) < 1e-12: continue
      gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
      a = ((v[1] - v[2]) * (gx - u[2]) + (u[2] - u[1]) * (gy - v[2])) / den
      b = ((v[2] - v[0]) * (gx - u[2]) + (u[0] - u[2]) * (gy - v[2])) / den
      c = 1 - a - b
      m = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)
      if not m.any(): continue
      a, b, c, gx, gy = a[m], b[m], c[m], gx[m].astype(int), gy[m].astype(int)
      p = a[:, None] * P[0] + b[:, None] * P[1] + c[:, None] * P[2]
      n = a[:, None] * N[0] + b[:, None] * N[1] + c[:, None] * N[2]; n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
      col = np.zeros((len(p), 3)); wsum = np.zeros(len(p)); keep = np.zeros(len(p))
      if SURCOAT: coat = (np.abs(p[:, 0]) < SURCOAT) & (p[:, 2] > 1.0) & (p[:, 2] < 1.53)
      for view in VIEWS:
          if view in ('side', 'sideR'):
              toward = SIDE_SIGN if view == 'side' else -SIDE_SIGN
              w = np.clip(n[:, 0] * toward, 0, 1) ** 1.5
              x, y, d = to_img(p, view)
              vis = d <= sample(zb[view][..., None], x, y)[:, 0] + 0.02
              w = w * vis
              q_ = sample(pic['side'], x, y)
              if SURCOAT and not head: w = np.where(coat & ((q_.min(1) > 0.2) | (np.abs(p[:, 1] - 0.01) < 0.075)), 0, w)
              col += w[:, None] * q_; wsum += w
              continue
          toward = FRONT_SIGN if view == 'front' else -FRONT_SIGN     # the normal's y pointing at this camera (its side; the
          # sign had been the wrong way round, so every texel was the even blend of both pictures: two chains; Dave, 11 Dec)
          w = np.clip(n[:, 1] * toward, 0, 1) ** 1.5
          x, y, d = to_img(p, view)
          vis = d <= sample(zb[view][..., None], x, y)[:, 0] + 0.02
          # (a point that neither camera sees squarely, as the edges of the body's modelled bikini top: the picture on
          # its own side, front or back, rather than the even blend, which had brought the back picture's veil onto the
          # lady's front as a thin pale line; Dave, 11 Dec)
          w = w + 0.05 * ((p[:, 1] - C[1]) * toward > 0)
          if view == 'front': seen = vis
          if ROUND and SURCOAT and not head: w = np.where(coat & (p[:, 2] < 1.29), np.clip(0.5 + 0.8 * n[:, 1] * toward, 0, 1) ** 2, w); vis = vis | (coat & (p[:, 2] < 1.29))   # (one plain knit: front into back softly round her sides)
          w = w * vis + 1e-4                                      # (a point seen by neither: a faint even blend)
          if SURCOAT and not head: x = np.where(coat, np.clip(x, PW / 2 - 0.155 * PH / SCALE, PW / 2 + 0.155 * PH / SCALE), x); y = np.where(coat, np.maximum(y, 262), y)   # (its own cloth, well inside its edges)
          col += w[:, None] * sample(pic[view], inward(p, x, y, view), y); wsum += w
      col /= wsum[:, None]; keep = a * HB[0] + b * HB[1] + c * HB[2]
      if head:   # (the face and the bare neck kept: skin in the picture, but never 9 cm or more below the Head bone)
          z = p[:, 2]; keep = np.where(z < ZCUT - 0.09, 0.0, np.maximum(keep, skin(col).astype(float)))
          if '--bare-neck' in argv: keep = np.maximum(keep, (skin(col) & (col[:, 2] > 0.3) & (z > ZCUT - 0.14)).astype(float))   # (all the skin above his neckline his own: the pictures' had shown as a band of another shade)
          keep = np.where((z >= ZCUT - 0.09) & (wsum < 0.05), 1.0, keep)   # (under the jaw, seen by neither camera: skin)
          if NECK_Z is not None: keep = np.where(z > NECK_Z, 1.0, keep)
          if BEARD_C is not None: keep = np.where((z > ZCUT - 0.05) & (col[:, 0] - col[:, 2] < 0.3) & (col[:, 0] < 0.6) & (n[:, 1] * FRONT_SIGN > -0.3), 1.0, keep)   # (the picture's beard: own_hair paints it)
          if TONSURE:
              col, keep = tonsure(p, n, gx, gy, col, keep)
          elif SHAVEN:
              bw = BEARD[gy, gx] > 0.02; col = np.where(bw[:, None], CLEAN[gy, gx] / GAIN, col); keep = np.where(bw, 0.0, keep)
      if NECKLINE:
          ax = np.abs(p[:, 0]); in_ = np.where(p[:, 1] < 0.07, p[:, 2] > np.interp(ax, [0, .040, .0715, .090, .094], [1.3775, 1.385, 1.4007, 1.418, 1.42]), p[:, 2] > np.interp(ax, [0, .067, .094], [1.430, 1.434, 1.449])) & (ax < 0.112)   # (1.5 cm past the line, under the sheet joined there: alewife_garments.py)
          if ROUND: in_ = np.where(p[:, 1] < 0.06, p[:, 2] > np.interp(ax, [0, .02, .04, .06, .072, .08], [1.417, 1.42, 1.429, 1.446, 1.459, 1.463]), p[:, 2] > np.interp(ax, [0, .06, .08], [1.454, 1.459, 1.463])) & (ax < .09)
          keep = np.where(in_ | (head & (p[:, 2] > 1.47)), 1.0, 0.0 if head else keep)
      if CUFFS and not head:
          for C_ in CUFF.values():
              if np.sign(C_.o[0]) * p[0, 0] < 0.3: continue
              _, r_, t_ = C_.polar(p); at_ = (r_ < 0.07) & (t_ > -0.09) & (t_ < 0.09); keep = np.where(at_, (t_ > 0.003 - INSIDE).astype(float), keep)
      if FEET is not None and not head: ft = (p[:, 2] < 0.09) & ((n[:, 2] < -0.2) | (p[:, 2] < 0.022) | (col.min(1) > 0.36) | (wsum < 0.05)); col = np.where(ft[:, None], FEET, col); keep = np.where(ft, 0.0, keep)
      if TONSURE:
          # (his neck bare down to the cowl's V, 1.497 m in front (monk_garments.py's cowl stands round it): the body's own
          # skin, head and body meshes both. The front picture's dark collar had been painted there, on the old level
          # neckline, and showed as jagged black marks once the V was cut lower; Dave, 13 Dec: "There are 2 small black
          # marks")
          rr_ = np.hypot(p[:, 0] - HEAD_AXIS[0], p[:, 1] - HEAD_AXIS[1]); fr_ = n[:, 1] * FRONT_SIGN > 0.3
          nk = (p[:, 2] > 1.485) & (p[:, 2] < 1.63) & (rr_ < 0.085) & fr_
          keep = np.where(nk, 1.0, keep)
          # (the back and sides of his neck, on the body's mesh and the head's, up to where the head's painting by its
          # shape takes over: the same shaved skin as his scalp, so no seam shows between them; the body's own texture
          # there had been his brown hair on the nape)
          nb = (p[:, 2] > 1.5) & (p[:, 2] < (1.62 if head else 1.7)) & (rr_ < 0.1) & ~fr_
          if head: nb &= ~BASE_SKIN[gy, gx]
          g_ = 1 + 0.03 * np.sin(p[:, 0] * 2900 + p[:, 2] * 1700) * np.sin(p[:, 1] * 2300 - p[:, 2] * 900)
          col = np.where(nb[:, None], FACE_SKIN[None] * (0.97 * g_)[:, None], col); keep = np.where(nb, 0.0, keep)
      if NECKLINE and not head:   # (the bikini's strings on her shoulders: skin)
          bt = BASE_B[gy * BASE_B.shape[0] // TEX, gx * BASE_B.shape[1] // TEX]; odd = in_ & ~((bt[:, 0] > 0.45) & (bt[:, 0] - bt[:, 1] > 0.05) & (bt[:, 0] - bt[:, 1] < 0.3) & (bt[:, 1] - bt[:, 2] > 0.02))
          col = np.where(odd[:, None], SKIN_MID / GAIN, col); keep = np.where(odd, 0.0, keep)
      if NECKLINE:
          ev = np.clip((1.52 - p[:, 2]) / 0.05, 0, 1) * (in_ | (head & (p[:, 2] > 1.47))); even_.append((gy[ev > 0], gx[ev > 0], ev[ev > 0]))
      skin_ = np.zeros(len(p), bool)
      if UNDER_VEIL and not head: col, skin_ = under_veil(p, col, n, seen)
      elif UNDER_VEIL: col, skin_ = under_veil(p, col, n, seen); keep = np.where((p[:, 1] - C[1]) * -FRONT_SIGN > -0.05, skin(col).astype(float), keep); keep = np.where((p[:, 2] > 1.42) & (col[:, 0] > 0.4) & (col[:, 0] - col[:, 2] > 0.12) & (col[:, 0] - col[:, 1] > 0.05), 1.0, keep)   # (the head mesh's neck and collar too)
      if PARTI: col = np.where((keep > 0.5)[:, None], col, parti.halves(col, p[:, 0], p[:, 2]))
      out[gy, gx, :3] = np.where((keep > 0.5)[:, None], col, col * GAIN) if GAIN != 1 else col
      out[gy, gx, 3] = (keep <= 0.5) & ~skin_            # alpha 1: clothing; 0: the body's own texel (a canvas drops a clear texel's colour)
      if SKIN_TONE:
          kept_ = (keep > 0.5) & ~skin_
          tone_k.append((gy[kept_], gx[kept_], col[kept_], wsum[kept_], p[kept_, 2]))
      cov[gy, gx] = True
  if SKIN_TONE: skin_tone(out, tone_k, head)
  if even_: even_skin(out, even_, head)
  if head and (BEARD_C is not None or HAIR_K != 1): own_hair(out)
  if head and HAIR_C is not None: woman_hair(out)
  if UNDER_VEIL and not head:   # (the sunk strings' strip of the texture lies against the back band's: their pale texels had
      # bled into it as dashes; the band's top row carried up over them, 12 Dec)
      r0, r1, c0, c1 = (int(q * TEX) for q in (0.788, 0.8205, 0.42, 0.58)); st = cov[r0:r1, c0:c1]
      out[r0:r1, c0:c1] = np.where(st[..., None], out[r1 + 3, c0:c1][None], out[r0:r1, c0:c1])
  # (texels between islands: filled from their neighbours, so filtering at the islands' edges brings no black)
  for _ in range(32 if UNDER_VEIL else 16):
      if cov.all(): break
      src = out.copy(); s2 = cov.copy()
      for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
          sh = np.roll(np.roll(src, dy, 0), dx, 1); sc = np.roll(np.roll(cov, dy, 0), dx, 1)
          fill = ~s2 & sc
          out[fill] = sh[fill]; s2 |= fill
      cov = s2
  im = bpy.data.images.new('out', TEX, TEX, alpha=True)
  rgba = out.copy(); rgba[..., :3] = np.clip(rgba[..., :3], 0, 1)
  im.pixels[:] = rgba[::-1].ravel()
  im.filepath_raw = out_p; im.file_format = 'PNG'; im.save()
  print('wrote', out_p, 'kept texels', int((out[..., 3] < 0.5).sum()), flush=True)

for kind, o_p in (('head', out_p.replace('-body', '-head')), ('body', out_p)):   # (the head first: its face sets the skin's tone, --skin-tone)
    paint(parts[kind], o_p, kind == 'head')
