"""
A generated mesh (an image-to-3D model's shape, e.g. TripoSG's GLB) lined up with a figure's pictures and painted from
them, rendered front, side, back and three-quarter (Dave, 13 Dec: "can you show me the textured mesh?"; TripoSG makes
the shape only). Lined up as the pictures: its height to the figure's (soles to its top, from the front picture), centred
across, and front to back by the side picture's outline; each vertex takes the colour of the picture facing it most
squarely (front, back, or the side picture for either side, mirrored for the right), weighted by its normal.

  Blender -b -P py/blender/show_generated.py -- MESH.glb FRONT.png GUIDE_DIR BODY_NAME OUT_DIR

Writes OUT_DIR/generated-{front,side,back,threequarter}.png, OUT_DIR/generated-views.png (all four) and
OUT_DIR/generated-aligned.glb (lined up, with its colours).
"""
import bpy, sys, os, json, math
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
mesh_p, front_p, guide_dir, body, out_dir = argv[:5]
frame = json.load(open(os.path.join(guide_dir, f'{body.lower()}-frame.json')))
C, SCALE = np.array(frame['centre']), frame['ortho_scale']
FRONT_SIGN = -1 if frame['front_from'] == '-y' else 1
SIDE_SIGN = 1 if frame.get('side_from', '+x') == '+x' else -1

def load(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1]
pic = {v: load(front_p.replace('-front', f'-{v}')) for v in ('front', 'back', 'side')}
PH, PW = pic['front'].shape[:2]; s = PH / SCALE
def zrow(z): return PH / 2 - (z - C[2]) * s

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=mesh_p)
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
V = np.array([v.co for v in me.vertices])

# --- the figure's extent in the pictures: soles and top (front), and front to back (side), by its outline
def fg(img): return img[..., :3].min(-1) < 0.93
F = fg(pic['front']); rows = np.nonzero(F.any(1))[0]
z_top, z_bot = C[2] + (PH / 2 - rows.min()) / s, C[2] + (PH / 2 - rows.max()) / s
k = (z_top - z_bot) / (V[:, 2].max() - V[:, 2].min())
V = (V - [0.5 * (V[:, 0].max() + V[:, 0].min()), 0, V[:, 2].min()]) * k + [C[0], 0, z_bot]
S = fg(pic['side']); off = []
for z in np.linspace(z_bot + 0.2, z_top - 0.1, 30):
    r = int(zrow(z)); cols = np.nonzero(S[r])[0]
    m = np.abs(V[:, 2] - z) < 0.01
    if len(cols) < 2 or not m.any(): continue
    yc_pic = C[1] + ((cols.min() + cols.max()) / 2 - PW / 2) / (s * -FRONT_SIGN * SIDE_SIGN)
    off.append(yc_pic - (V[m, 1].min() + V[m, 1].max()) / 2)
V[:, 1] += np.median(off)
print('lined up: scale', round(k, 4), 'height', round(z_top - z_bot, 3), 'front-back shift', round(float(np.median(off)), 3), flush=True)
for i, v in enumerate(me.vertices): v.co = V[i]
me.update()

# --- colours from the pictures, by normal
N = np.array([v.normal for v in me.vertices])
def sample(img, x, y):
    return img[np.clip(y.astype(int), 0, PH - 1), np.clip(x.astype(int), 0, PW - 1), :3]
y_ = zrow(V[:, 2])
views = [('front', np.clip(N[:, 1] * FRONT_SIGN, 0, 1), PW / 2 + (V[:, 0] - C[0]) * s),
         ('back', np.clip(-N[:, 1] * FRONT_SIGN, 0, 1), PW / 2 - (V[:, 0] - C[0]) * s),
         ('side', np.clip(N[:, 0] * SIDE_SIGN, 0, 1), PW / 2 - (V[:, 1] - C[1]) * s * FRONT_SIGN * SIDE_SIGN),
         ('side', np.clip(-N[:, 0] * SIDE_SIGN, 0, 1), PW / 2 - (V[:, 1] - C[1]) * s * FRONT_SIGN * SIDE_SIGN)]
col = np.zeros((len(V), 3)); wsum = np.zeros(len(V))
for v, w, x in views:
    c = sample(pic[v], x, y_); w = w ** 3 * (c.min(-1) < 0.97)        # (not the pictures' white background)
    col += w[:, None] * c; wsum += w
col = np.where((wsum > 1e-4)[:, None], col / np.maximum(wsum, 1e-4)[:, None], 0.5)
ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)    # (sRGB pictures to linear)
ca.data.foreach_set('color', np.concatenate([lin, np.ones((len(V), 1))], 1).ravel().astype(np.float32))
me.color_attributes.active_color = ca

# --- renders
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'VERTEX'; sh.show_cavity = False
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x, sc.render.resolution_y = 600, 900
sc.render.film_transparent = False
sc.world = bpy.data.worlds.new('w'); sc.world.color = (1, 1, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
c = C.copy(); c[2] = 0.5 * (z_top + z_bot)
shots = {'front': ((c[0], c[1] + FRONT_SIGN * 10, c[2]), (math.pi / 2, 0, 0 if FRONT_SIGN < 0 else math.pi)),
         'side': ((c[0] + SIDE_SIGN * 10, c[1], c[2]), (math.pi / 2, 0, SIDE_SIGN * math.pi / 2)),
         'back': ((c[0], c[1] - FRONT_SIGN * 10, c[2]), (math.pi / 2, 0, math.pi if FRONT_SIGN < 0 else 0))}
paths = []
for name, (loc, rot) in shots.items():
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = (z_top - z_bot) * 1.08
    cam.location = loc; cam.rotation_euler = rot
    sc.render.filepath = os.path.join(out_dir, f'generated-{name}.png'); bpy.ops.render.render(write_still=True); paths.append(sc.render.filepath)
a = math.radians(35)                                                      # (three-quarter: front left, a little above)
cam.data.type = 'PERSP'; cam.data.lens = 50
d = 4.2; cam.location = (c[0] + SIDE_SIGN * d * math.sin(a), c[1] + FRONT_SIGN * d * math.cos(a), c[2] + 0.5)
cam.rotation_euler = (math.radians(83), 0, SIDE_SIGN * a if FRONT_SIGN < 0 else math.pi - SIDE_SIGN * a)
sc.render.filepath = os.path.join(out_dir, 'generated-threequarter.png'); bpy.ops.render.render(write_still=True); paths.append(sc.render.filepath)
imgs = [load(p) for p in paths]
row = np.concatenate([im[..., :3] for im in imgs], 1)
out = bpy.data.images.new('views', row.shape[1], row.shape[0]); out.pixels[:] = np.concatenate([row, np.ones(row.shape[:2] + (1,))], 2)[::-1].ravel()
out.filepath_raw = os.path.join(out_dir, 'generated-views.png'); out.file_format = 'PNG'; out.save()
bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, 'generated-aligned.glb'), use_selection=False, export_format='GLB')
print('wrote', os.path.join(out_dir, 'generated-views.png'), flush=True)
