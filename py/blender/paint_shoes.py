"""
Shoes painted on a dressed body texture (Dave, 11 Dec: "The lord's shoes need to be darker, as they are supposed to be
slightly shiny black leather"). The front and back pictures never see the tops of the feet, so there the body kept its
own pale trainers: every texel of the feet (triangles with a corner skinned mostly to a Foot or Toe bone) painted
leather of COLOUR (sRGB), with a sheen baked in where the surface faces up and forward (the avatar shader has no
specular of its own), and a little grain. Run after py/blender/project_outfit.py, which rewrites the texture.

  Blender -b -P py/blender/paint_shoes.py -- BODY TEXTURE.png R G B
"""
import bpy, sys, glob, math
import numpy as np

a = sys.argv[sys.argv.index('--') + 1:]
BODY, TEX = a[0], a[1]; COL = np.array([float(x) for x in a[2:5]])

bpy.ops.wm.read_factory_settings(use_empty=True)
f = glob.glob(f'../head/data/avatars/rocketbox/Assets/Avatars/*/{BODY}/Export/{BODY}.fbx')[0]
bpy.ops.import_scene.fbx(filepath=f, use_anim=False, automatic_bone_orientation=False)
ob = next(o for o in bpy.data.objects if o.type == 'MESH')
me = ob.data; me.calc_loop_triangles(); me.calc_normals_split()
M = np.array(ob.matrix_world); R = M[:3, :3]
names = [g.name for g in ob.vertex_groups]
dom = []
for v in me.vertices:
    g = max(v.groups, key=lambda g: g.weight, default=None)
    dom.append(names[g.group] if g else '')
foot = np.array([('Foot' in n or 'Toe' in n) for n in dom])
bmat = next(i for i, sl in enumerate(ob.material_slots) if 'body' in sl.material.name.lower())
uvl = me.uv_layers.active.data

img = bpy.data.images.load(TEX); W, H = img.size
px = np.array(img.pixels[:], np.float32).reshape(H, W, 4)          # (rows bottom first, as Blender keeps them)
rng = np.random.default_rng(3)
grain = rng.normal(size=(H, W)).astype(np.float32)
grain = 0.5 * grain + 0.125 * (np.roll(grain, 1, 0) + np.roll(grain, -1, 0) + np.roll(grain, 1, 1) + np.roll(grain, -1, 1))
HV = np.array([0, -0.55, 1.0]); HV /= np.linalg.norm(HV)              # (the sheen: up and to the front, -y)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
base = lin(COL)
n = 0
for t in me.loop_triangles:
    if t.material_index != bmat or not any(foot[v] for v in t.vertices): continue
    uv = np.array([[uvl[l].uv[0] * W, uvl[l].uv[1] * H] for l in t.loops])
    nr = np.array([R @ np.array(me.loops[l].normal) for l in t.loops]); nr /= np.linalg.norm(nr, axis=1, keepdims=True)
    x0, y0 = np.floor(uv.min(0)).astype(int) - 1; x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    (ua, va), (ub, vb), (uc, vc) = uv
    den = (vb - vc) * (ua - uc) + (uc - ub) * (va - vc)
    if abs(den) < 1e-9: continue
    l1 = ((vb - vc) * (gx - uc) + (uc - ub) * (gy - vc)) / den; l2 = ((vc - va) * (gx - uc) + (ua - uc) * (gy - vc)) / den; l3 = 1 - l1 - l2
    m = (l1 > -0.06) & (l2 > -0.06) & (l3 > -0.06)
    xs, ys = gx[m].astype(int) % W, gy[m].astype(int) % H
    N = l1[m, None] * nr[0] + l2[m, None] * nr[1] + l3[m, None] * nr[2]; N /= np.linalg.norm(N, axis=1, keepdims=True)
    sheen = np.clip(N @ HV, 0, 1) ** 6
    c = base[None] * (1 + 0.25 * grain[ys, xs, None]) + 0.035 * sheen[:, None]
    px[ys, xs, :3] = np.clip(c, 0, 1) ** (1 / 2.2); px[ys, xs, 3] = 1   # (written as sRGB; clothing: alpha 1)
    n += int(m.sum())
img.pixels[:] = px.ravel(); img.filepath_raw = TEX; img.file_format = 'PNG'; img.save()
print('shoes painted', n, 'texels', flush=True)
