"""
A horse's shape, made by TripoSG from its side picture, lined up with its three pictures and painted from them (Dave,
13 Dec: "use the server and TripoSG to create a model, then texture it from the Gemini images, and then fit a skeleton based
upon the animated Quaternius models"). The pictures were painted over guides rendered by horse_guides.py, so the guides'
frame (horse-frame.json) maps them onto the world: the horse's nose toward -y, its left side +x, standing on z = 0.

Lined up: TripoSG's shape turned so its picture's right (+x) runs along +y and its depth along x; scaled to the side
picture's outline (the height and the length, which agree to within a few per cent), and across (x) to the front
picture's widest body; then nudged to the side picture's outline. Each vertex takes the colour of the picture facing it
most squarely, weighted by its normal: the side picture for the left side, mirrored for the right; the front and back.

  Blender -b -P py/blender/horse_shape.py -- MESH.glb SIDE.png GUIDE_DIR OUT_DIR

Writes OUT_DIR/horse-shape.glb (lined up, vertex colours) and OUT_DIR/horse-views.png (side, front, back,
three-quarter).
"""
import bpy, sys, os, json, math
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
mesh_p, side_p, guide_dir, out_dir = argv[:4]
os.makedirs(out_dir, exist_ok=True)
fr = json.load(open(os.path.join(guide_dir, 'horse-frame.json')))
C, SCALE = np.array(fr['centre']), fr['ortho_scale']

def load(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1]
pic = {v: load(side_p.replace('-side', f'-{v}')) for v in ('side', 'front', 'back')}
PH, PW = pic['side'].shape[:2]; s = PW / SCALE                 # (pixels a metre: the frame's width is its ortho scale)
def row(z): return PH / 2 - (z - C[2]) * s
def col_side(y): return PW / 2 + (y - C[1]) * s                # (the camera at +x looking -x: the picture's right is +y)
def col_front(x): return PW / 2 + (x - C[0]) * s               # (at -y looking +y: its right is +x)
def col_back(x): return PW / 2 - (x - C[0]) * s
def fg(img): return (img[..., :3].min(-1) < 0.92) | (img[..., :3].max(-1) - img[..., :3].min(-1) > 0.06)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=mesh_p)
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
V0 = np.array([v.co for v in me.vertices])
# TripoSG: its picture's right along +x, up +z, toward the viewer -y; turned so the picture's right is +y and the
# viewer's side (the horse's left) is +x
V = np.stack([-V0[:, 1], V0[:, 0], V0[:, 2]], 1)

S = fg(pic['side']); rr, cc = np.nonzero(S)
z_top, z_bot = C[2] + (PH / 2 - rr.min()) / s, C[2] + (PH / 2 - rr.max()) / s
y_lo, y_hi = C[1] + (cc.min() - PW / 2) / s, C[1] + (cc.max() - PW / 2) / s
kz = (z_top - z_bot) / np.ptp(V[:, 2]); ky = (y_hi - y_lo) / np.ptp(V[:, 1]); k = 0.5 * (kz + ky)
V = (V - [V[:, 0].mean(), V[:, 1].min(), V[:, 2].min()]) * k + [C[0], y_lo, z_bot]
# across: the front picture's widest body, against the shape's at the same height
Fm = fg(pic['front']); widths = []
for z in np.linspace(z_bot + 0.9 * (z_top - z_bot) * 0.55, z_bot + 0.9 * (z_top - z_bot) * 0.8, 12):
    r_ = int(row(z)); cs = np.nonzero(Fm[r_])[0]
    m = np.abs(V[:, 2] - z) < 0.01
    if len(cs) > 1 and m.any(): widths.append(((cs.max() - cs.min()) / s) / np.ptp(V[m, 0]))
kx = float(np.median(widths)) if widths else 1.0
V[:, 0] = C[0] + (V[:, 0] - C[0]) * kx
# the neck and head straightened: TripoSG, seeing the horse from its side only, turned them a little toward the
# camera (the front picture shows them straight). Each slice across the neck and head, along y, is moved across so its
# middle lies on the body's; the move fades in from the chest up to the neck, so the shoulders and legs stay put.
ymid_body = C[1]
bins = np.linspace(V[:, 1].min(), V[:, 1].max(), 60); offs = np.zeros(len(bins))
for b, y in enumerate(bins):
    m = (np.abs(V[:, 1] - y) < 0.03) & (V[:, 2] > z_bot + 0.62 * (z_top - z_bot))
    offs[b] = 0.5 * (V[m, 0].min() + V[m, 0].max()) - C[0] if m.sum() > 30 else 0.0
for _ in range(3): offs[1:-1] = 0.5 * offs[1:-1] + 0.25 * (offs[:-2] + offs[2:])
# (only ahead of the withers: the part of the horse in front of its front legs' tops)
y_w = V[:, 1].min() + 0.33 * np.ptp(V[:, 1])
off = np.interp(V[:, 1], bins, offs) * np.clip((y_w - V[:, 1]) / 0.15, 0, 1)
wz = np.clip((V[:, 2] - (z_bot + 0.5 * (z_top - z_bot))) / (0.15 * (z_top - z_bot)), 0, 1); wz = wz * wz * (3 - 2 * wz)
V[:, 0] -= off * wz
print('neck straightened: most', round(float(np.abs(off * wz).max()), 3), 'm across', flush=True)
print('lined up: height scale', round(kz, 4), 'length scale', round(ky, 4), 'used', round(k, 4), 'across', round(kx, 3),
      'height', round(z_top - z_bot, 3), 'length', round(y_hi - y_lo, 3), flush=True)
for i, v in enumerate(me.vertices): v.co = V[i]
me.update()
# how well the outline matches: the shape's side silhouette against the picture's
proj = np.zeros((PH, PW), bool)
r_ = np.clip(row(V[:, 2]).astype(int), 0, PH - 1); c_ = np.clip(col_side(V[:, 1]).astype(int), 0, PW - 1); proj[r_, c_] = True
from collections import deque
print('side outline: picture', int(S.sum()), 'px; shape covers', round(float((proj & S).sum()) / max(1, proj.sum()), 3), 'of its own points inside it', flush=True)

# --- colours from the pictures, by normal
N = np.array([v.normal for v in me.vertices])
def sample(img, x, y):
    return img[np.clip(y.astype(int), 0, PH - 1), np.clip(x.astype(int), 0, PW - 1), :3]
y_ = row(V[:, 2])
views = [('side', np.clip(N[:, 0], 0, 1), col_side(V[:, 1])),
         ('side', np.clip(-N[:, 0], 0, 1), col_side(V[:, 1])),          # (the right side: the left's picture, mirrored)
         ('front', np.clip(-N[:, 1], 0, 1), col_front(V[:, 0])),
         ('back', np.clip(N[:, 1], 0, 1), col_back(V[:, 0]))]
col = np.zeros((len(V), 3)); wsum = np.zeros(len(V))
for v, w, x in views:
    c = sample(pic[v], x, y_); w = w ** 3 * fg(c[None])[0]
    col += w[:, None] * c; wsum += w
col = np.where((wsum > 1e-4)[:, None], col / np.maximum(wsum, 1e-4)[:, None], 0.35)
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)
ca.data.foreach_set('color', np.concatenate([lin, np.ones((len(V), 1))], 1).ravel().astype(np.float32))
me.color_attributes.active_color = ca

# --- renders
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'VERTEX'; sh.show_cavity = False
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x, sc.render.resolution_y = 800, 600
sc.world = bpy.data.worlds.new('w'); sc.world.color = (1, 1, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
from mathutils import Vector
cen = Vector((C[0], C[1], C[2]))
def shot(name, pos, ortho=True):
    cam.data.type = 'ORTHO' if ortho else 'PERSP'; cam.data.ortho_scale = SCALE; cam.data.lens = 40
    cam.location = pos; cam.rotation_euler = (cen - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out_dir, f'horse-{name}.png'); bpy.ops.render.render(write_still=True); return sc.render.filepath
paths = [shot('side', cen + Vector((10, 0, 0))), shot('front', cen + Vector((0, -10, 0))), shot('back', cen + Vector((0, 10, 0))),
         shot('threequarter', cen + Vector((3.2, -3.0, 0.9)), ortho=False)]
imgs = [load(p) for p in paths]
row_ = np.concatenate([im[..., :3] for im in imgs], 1)
out = bpy.data.images.new('views', row_.shape[1], row_.shape[0]); out.pixels[:] = np.concatenate([row_, np.ones(row_.shape[:2] + (1,))], 2)[::-1].ravel()
out.filepath_raw = os.path.join(out_dir, 'horse-views.png'); out.file_format = 'PNG'; out.save()
bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, 'horse-shape.glb'), export_format='GLB')
print('wrote', os.path.join(out_dir, 'horse-views.png'), flush=True)
