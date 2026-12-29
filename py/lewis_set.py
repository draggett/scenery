"""The Lewis-style chess set (Dave, 20 Dec: "I've attached a picture of the Lewis chess pieces as imagined by Gemini …
Please extract each piece and use TripoSG to generate the corresponding 3D low-poly models for use in the chess
activity"): each piece's shape is TripoSG's, made from its cut-out picture on the server and reduced there by quadric
decimation (notes/chess-activity-plan.md); here each is turned to the board's frame (foot at y = 0, front toward +z),
sized for 5 cm squares, and painted by its own pictures: the front picture projected from the front onto the triangles
that face forward, the back picture (Dave, 20 Dec: "Here are the pieces shown from behind") from behind onto the rest.

  python3 -B py/lewis_set.py CUT_DIR OBJ_DIR FACES OUT_DIR

CUT_DIR holds {king,queen,bishop,knight,rook,pawn}-cut.png and -back.png (RGBA, cut from the white background);
OBJ_DIR their reduced meshes {name}-{FACES}.obj. Writes OUT_DIR/lewis-mesh.js (the meshes, quantised, base64) and
OUT_DIR/lewis-atlas.jpg (the pictures in greyscale, fronts above, backs below; the side's colour tints them)."""
import base64, json, sys
import numpy as np
from PIL import Image
from scipy import ndimage

CUT, OBJ, FACES, OUT = sys.argv[1:5]
NAMES = {'K': 'king', 'Q': 'queen', 'B': 'bishop', 'N': 'knight', 'R': 'rook', 'P': 'pawn'}
HEIGHT = {'K': 0.058, 'Q': 0.054, 'B': 0.052, 'N': 0.052, 'R': 0.05, 'P': 0.042}   # (m; the king tallest, the pawn least)
FOOT = 0.04                       # (m: no piece wider or deeper than this, so it stands in its 5 cm square)
CW, CH = 256, 384                 # (a cell of the atlas: each picture fitted in one)


def load_obj(p):
    V, F = [], []
    for ln in open(p):
        if ln.startswith('v '): V.append([float(x) for x in ln.split()[1:4]])
        elif ln.startswith('f '): F.append([int(x.split('/')[0]) - 1 for x in ln.split()[1:4]])
    return np.array(V), np.array(F)


def largest(V, F):
    """The largest connected part (TripoSG leaves the odd speck)."""
    import scipy.sparse as sp
    n = len(V); e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    g = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n))
    k, lab = sp.csgraph.connected_components(g, directed=False)
    keep = np.bincount(lab[F[:, 0]], minlength=k).argmax()
    fk = F[lab[F[:, 0]] == keep]; used = np.unique(fk); remap = -np.ones(n, int); remap[used] = np.arange(len(used))
    return V[used], remap[fk]


def normals(V, F):
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    vn = np.zeros_like(V)
    for k in range(3): np.add.at(vn, F[:, k], fn)
    return fn / (np.linalg.norm(fn, axis=1, keepdims=True) + 1e-12), vn / (np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12)


def silhouette(V, F, box, shape):
    """The mesh seen from the front, drawn into a picture of the given shape over the bbox `box` (x0, x1, y0, y1)."""
    from PIL import ImageDraw
    H, W = shape; x0, x1, y0, y1 = box
    im = Image.new('L', (W, H)); d = ImageDraw.Draw(im)
    P = np.stack([(V[:, 0] - x0) / (x1 - x0) * (W - 1), (y1 - V[:, 1]) / (y1 - y0) * (H - 1)], 1)
    for f in F: d.polygon([tuple(P[i]) for i in f], fill=255)
    return np.asarray(im) > 0


def bleed(rgb, mask):
    """The piece's colours carried out over the background (each background pixel takes the nearest piece pixel's,
    softened), so edge texels never read the white."""
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    soft = ndimage.gaussian_filter(rgb[iy, ix], (3, 3, 0))
    return np.where(mask[..., None], rgb, soft)


def picture(p):
    pic = np.asarray(Image.open(p)).astype(np.float32) / 255
    rgb, al = pic[..., :3], pic[..., 3] > 0.5
    ys, xs = np.nonzero(al)
    return rgb[ys.min():ys.max() + 1, xs.min():xs.max() + 1], al[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def cell(rgb, al):
    """A picture fitted to an atlas cell, in greyscale (its bone at about 0.95), its background bled."""
    g = bleed(rgb, al)
    lum = (g @ [0.299, 0.587, 0.114]); lum = lum / np.percentile(lum[al], 90) * 0.95
    c = np.asarray(Image.fromarray(np.clip(lum * 255, 0, 255).astype(np.uint8)).resize((CW - 8, CH - 8), Image.LANCZOS)).astype(np.float32) / 255
    return np.pad(c, 4, mode='edge')


atlas = np.zeros((CH * 2, CW * 6), np.float32)
out = {}
for col, (t, name) in enumerate(NAMES.items()):
    rgb, al = picture(f'{CUT}/{name}-cut.png')
    brgb, bal = picture(f'{CUT}/{name}-back.png')

    V, F = load_obj(f'{OBJ}/{name}-{FACES}.obj'); V, F = largest(V, F)
    lo, hi = V.min(0), V.max(0)
    # which way the pictures face: the shape turned about y in 5° steps, its outline seen from +z against the front
    # picture and from -z against the back; the turn that fits both best is kept (TripoSG turns a figure seen
    # three-quarter on, like the knight's horse, toward the viewer)
    V = V - (V.min(0) + V.max(0)) / 2
    def fit(W):
        l, h = W.min(0), W.max(0)
        f = silhouette(W, F, (l[0], h[0], l[1], h[1]), al.shape)
        Wb = W * [-1, 1, 1]; l, h = Wb.min(0), Wb.max(0)
        bk = silhouette(Wb, F[:, ::-1], (l[0], h[0], l[1], h[1]), bal.shape)
        return (f & al).sum() / (f | al).sum(), (bk & bal).sum() / (bk | bal).sum()
    best = None
    for deg in range(0, 360, 5):
        a = np.radians(deg); c, s_ = np.cos(a), np.sin(a)
        W = V @ np.array([[c, 0, -s_], [0, 1, 0], [s_, 0, c]])
        fi, bi = fit(W)
        if best is None or fi + bi > best[0]: best = (fi + bi, deg, W, fi, bi)
    _, deg, V, iou, biou = best
    lo, hi = V.min(0), V.max(0)
    # projection to the picture: x across its bbox, y down it (the front view)
    u = (V[:, 0] - lo[0]) / (hi[0] - lo[0]); v = (hi[1] - V[:, 1]) / (hi[1] - lo[1])
    # to metres: foot at y = 0, centred over the square, as tall as HEIGHT unless that makes it too broad
    s = HEIGHT[t] / (hi[1] - lo[1]); s = min(s, FOOT / max(hi[0] - lo[0], hi[2] - lo[2]))
    c = (lo + hi) / 2; M = (V - [c[0], lo[1], c[2]]) * s
    fn, vn = normals(M, F)
    if (np.einsum('ij,ij->i', fn, M[F].mean(1) - M.mean(0)) < 0).mean() > 0.5: F = F[:, ::-1]; fn, vn = -fn, -vn   # (outward)
    # the back: triangles facing away take their own copies of their vertices, reading the back picture (seen from
    # behind, so mirrored across: the piece's right on the picture's right)
    back = fn[:, 2] < 0
    bv = np.unique(F[back]); remap = np.arange(len(M)); remap[bv] = len(M) + np.arange(len(bv))
    Fb = F.copy(); Fb[back] = remap[F[back]]
    P = np.concatenate([M, M[bv]]); N = np.concatenate([vn, vn[bv]])
    U = np.concatenate([u, 1 - u[bv]]); Vv = np.concatenate([v, v[bv]]); row = np.concatenate([np.zeros(len(M)), np.ones(len(bv))])   # (the back: the row below)
    # the cell: the picture's bbox fitted to CW x CH, in greyscale, its background bled
    atlas[:CH, col * CW:(col + 1) * CW] = cell(rgb, al)
    atlas[CH:, col * CW:(col + 1) * CW] = cell(brgb, bal)
    # atlas uv: the cell's inner area (4 px margin)
    au = (col * CW + 4 + U * (CW - 8)) / (6 * CW); av = (row * CH + 4 + Vv * (CH - 8)) / (2 * CH)
    q = 32767 / np.abs(P).max()
    out[t] = {
        'h': round(float(P[:, 1].max()), 4), 'r': round(float(np.hypot(P[:, 0], P[:, 2]).max()), 4), 'q': 1 / q,
        'p': base64.b64encode(np.round(P * q).astype('<i2').tobytes()).decode(),
        'n': base64.b64encode(np.round(N * 127).astype('i1').tobytes()).decode(),
        'uv': base64.b64encode(np.round(np.stack([au, av], 1) * 65535).astype('<u2').tobytes()).decode(),
        'i': base64.b64encode(Fb.astype('<u2').tobytes()).decode()
    }
    print(t, name, 'faces', len(F), 'verts', len(P), 'turned', deg, 'fit front', round(float(iou), 3), 'back', round(float(biou), 3),
          'size (m)', np.round(P.max(0) - P.min(0), 4).tolist())

Image.fromarray(np.clip(atlas * 255, 0, 255).astype(np.uint8)).save(f'{OUT}/lewis-atlas.jpg', quality=88)
js = ('// The Lewis-style set: shapes by TripoSG from Gemini pictures (Dave, 20 Dec), made by py/lewis_set.py; do not edit.\n'
      '// Each: h (height, m), r (reach from the middle), q (metres a unit), p (int16 xyz), n (int8 normals), uv (uint16, of\n'
      '// lewis-atlas.jpg), i (uint16 triangles). Front toward +z, foot at y = 0.\n'
      'export const LEWIS = ' + json.dumps(out, separators=(',', ':')) + ';\n')
open(f'{OUT}/lewis-mesh.js', 'w').write(js)
print('lewis-mesh.js', len(js) // 1024, 'KB')
