"""A Rocketbox avatar (FBX) -> data/bodies/<name>.mesh.bin + textures, and Rocketbox clips -> .anim.bin.

Run in headless Blender 3.5 (its Python has numpy):
  /Applications/Blender.app/Contents/MacOS/Blender -b -P py/figures/body_export.py -- --avatar Female_Adult_01 [--clips f_gestic_talk_neutral_01 ...] [--tex 1024]
  ... -- --info <file.fbx>          (print objects, materials, bones; write nothing)

Mesh file (.mesh.bin, little-endian; see docs/formats.md "Mesh file"):
  char[4] 'MESH', u32 version 1, u32 V (vertices), u32 I (indices), u32 B (bones), u32 M (materials)
  f32[16] modelMat                 bind space -> display frame (y up, metres, feet on y = 0), column-major
  B x bone record (172 bytes)       as in .splat.bin: i32 parent, restPos, restQuat, restScale, boneInverse, rootParentWorld
  B x name, padded to 4             (u16 byteLength + utf8)
  M x material: u32 first index, u32 index count, u32 flags (1 head, 2 alpha-tested), then names padded:
     M x name, M x texture file (relative to the .mesh.bin; '' none)
  f32[V*3] position (bind space), u32[V] normal (octahedral 2 x snorm16), f32[V*2] uv (v down: image rows),
  u32[V] bones (4 x u8), u32[V] weights (4 x unorm8 summing to 255), u32[I] indices
Bind space here is Blender's world space after the FBX import (z up, metres); modelMat turns it to y up.
The skinning is the splat file's: S_k = modelMat . world_k . boneInverse_k (js/splat-format.js).
"""
import bpy, sys, os, struct, math, argparse
import numpy as np
from mathutils import Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RB = os.path.join(ROOT, 'external', 'rocketbox', 'Assets')
OUT = os.path.join(ROOT, 'data', 'bodies')
CLIPS = os.path.join(RB, 'Animations', 'all_animations_max_motextr_static')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # anim_io.py (numpy only)

# the Rocketbox avatars' armature object (Female_Adult_01: scale 0.01, z rotated 90 deg, 0.92329 m up);
# clips are made relative to it (export_clip)
AVATAR_WORLD = Matrix(((0, 0.01, 0, 0), (-0.01, 0, 0, 0), (0, 0, 0.01, 0.92329), (0, 0, 0, 1)))
# the male avatars' (Male_Adult_01/03/04: 0.89518 m up, as the m_ clips' own armature)
AVATAR_WORLD_MALE = Matrix(((0, 0.01, 0, 0), (-0.01, 0, 0, 0), (0, 0, 0.01, 0.89518), (0, 0, 0, 1)))
C_ZUP_TO_YUP = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(path):
    reset()
    bpy.ops.import_scene.fbx(filepath=path, use_anim=True, automatic_bone_orientation=False)
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    return arm, meshes


def find_avatar(name):
    for grp in ('Adults', 'Children', 'Professions'):
        p = os.path.join(RB, 'Avatars', grp, name, 'Export', f'{name}.fbx')
        if os.path.exists(p): return p, os.path.join(RB, 'Avatars', grp, name, 'Textures')
    raise FileNotFoundError(name)


def colmajor(m):
    return [m[r][c] for c in range(4) for r in range(4)]


def trs(m):
    t, q, s = m.decompose()
    return [t.x, t.y, t.z], [q.x, q.y, q.z, q.w], [s.x, s.y, s.z]


def oct_normal(n):
    n = n / (np.abs(n).sum(1, keepdims=True) + 1e-12)
    x, y, z = n[:, 0].copy(), n[:, 1].copy(), n[:, 2]
    neg = z < 0
    ox, oy = x[neg].copy(), y[neg].copy()
    x[neg] = (1 - np.abs(oy)) * np.sign(ox + (ox == 0))
    y[neg] = (1 - np.abs(ox)) * np.sign(oy + (oy == 0))
    qx = np.round(np.clip(x, -1, 1) * 32767).astype(np.int16).view(np.uint16).astype(np.uint32)
    qy = np.round(np.clip(y, -1, 1) * 32767).astype(np.int16).view(np.uint16).astype(np.uint32)
    return qx | (qy << 16)


def names_bytes(names):
    b = bytearray()
    for n in names:
        e = n.encode('utf-8'); b += struct.pack('<H', len(e)) + e
    while len(b) % 4: b.append(0)
    return bytes(b)


def skeleton(arm):
    bones = list(arm.data.bones)
    idx = {b.name: i for i, b in enumerate(bones)}
    W = arm.matrix_world
    recs = []
    for b in bones:
        if b.parent is None: local, rpw = b.matrix_local, W
        else: local, rpw = b.parent.matrix_local.inverted() @ b.matrix_local, Matrix.Identity(4)
        p, q, s = trs(local)
        inv = (W @ b.matrix_local).inverted()
        recs.append(dict(name=b.name, parent=idx[b.parent.name] if b.parent else -1, pos=p, quat=q, scl=s, inv=colmajor(inv), rpw=colmajor(rpw)))
    return recs, idx


def material_texture(mat):
    if not mat or not mat.use_nodes: return None, False
    alpha = False
    for n in mat.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED' and n.inputs['Alpha'].is_linked: alpha = True
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and any(l.to_socket.name == 'Base Color' for l in n.outputs['Color'].links):
            return n.image, alpha
    imgs = [n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    col = [i for i in imgs if 'color' in i.name.lower()]
    return (col or imgs or [None])[0], alpha or any('opacity' in (i.name or '').lower() for i in imgs)


def save_texture(img, tex_dir, out_dir, stem, size, alpha):
    src = bpy.path.abspath(img.filepath)
    if not os.path.exists(src):   # the FBX's path may be stale: look in the avatar's Textures folder
        cand = os.path.join(tex_dir, os.path.basename(src.replace('\\', '/')))
        if os.path.exists(cand): img.filepath = cand; img.reload()
    im = img.copy(); im.scale(size, size)
    ext = 'png' if alpha else 'jpg'; fn = f'{stem}.{ext}'
    sc = bpy.context.scene; sc.render.image_settings.file_format = 'PNG' if alpha else 'JPEG'
    sc.render.image_settings.color_mode = 'RGBA' if alpha else 'RGB'; sc.render.image_settings.quality = 90
    im.save_render(os.path.join(out_dir, fn), scene=sc)
    bpy.data.images.remove(im)
    return fn


def export_avatar(name, tex_size):
    fbx, tex_dir = find_avatar(name)
    arm, meshes = import_fbx(fbx)
    recs, bidx = skeleton(arm)
    os.makedirs(OUT, exist_ok=True)
    P, N, UV, BI, BW, mats = [], [], [], [], [], {}
    tris = {}   # material name -> list of index triples
    base = 0
    for ob in meshes:
        me = ob.data; me.calc_loop_triangles(); me.calc_normals_split()
        M = ob.matrix_world; R = M.to_3x3()
        vg = {g.index: bidx.get(g.name, -1) for g in ob.vertex_groups}
        # per corner: (vertex, uv) -> new vertex
        uvl = me.uv_layers.active.data if me.uv_layers.active else None
        key = {}
        for lt in me.loop_triangles:
            mat = ob.material_slots[lt.material_index].material if ob.material_slots else None
            mname = mat.name if mat else 'none'
            if mname not in mats: mats[mname] = mat
            tri = []
            for li in lt.loops:
                vi = me.loops[li].vertex_index
                uv = tuple(round(c, 6) for c in uvl[li].uv) if uvl else (0.0, 0.0)
                k = (vi, uv)
                if k not in key:
                    key[k] = base + len(key)
                    v = me.vertices[vi]
                    P.append(tuple(M @ v.co)); n = (R @ me.loops[li].normal).normalized(); N.append(tuple(n))
                    UV.append((uv[0], 1 - uv[1]))
                    ws = sorted(((g.weight, vg.get(g.group, -1)) for g in v.groups if vg.get(g.group, -1) >= 0 and g.weight > 0), reverse=True)[:4]
                    s = sum(w for w, _ in ws) or 1
                    ws = [(w / s, b) for w, b in ws] + [(0.0, 0)] * (4 - len(ws))
                    BI.append([b for _, b in ws]); BW.append([w for w, _ in ws])
                tri.append(key[k])
            tris.setdefault(mname, []).append(tri)
        base += len(key)
    # materials: head first is not required; flags from names (Rocketbox: 'head', 'body', 'opacity')
    order, flags, texfiles, idx = [], [], [], []
    stem = name.lower()
    for mname, mat in mats.items():
        t = tris.get(mname, [])
        if not t: continue
        img, alpha = material_texture(mat)
        low = mname.lower()
        f = (1 if 'head' in low else 0) | (2 if alpha or 'opacity' in low else 0)
        fn = save_texture(img, tex_dir, OUT, f'{stem}_{len(order)}', tex_size, bool(f & 2)) if img else ''
        order.append((mname, len(idx), 3 * len(t))); flags.append(f); texfiles.append(fn)
        for tr in t: idx.extend(tr)
    P = np.array(P, np.float32); N = np.array(N, np.float64); UV = np.array(UV, np.float32)
    BI = np.array(BI, np.uint32); BW = np.array(BW, np.float64); I = np.array(idx, np.uint32)
    # model matrix: z up -> y up, feet on y = 0, centred in x and z
    Y = (np.array(C_ZUP_TO_YUP)[:3, :3] @ P.T).T
    off = np.array([-(Y[:, 0].max() + Y[:, 0].min()) / 2, -Y[:, 1].min(), -(Y[:, 2].max() + Y[:, 2].min()) / 2])
    model = Matrix.Translation(off) @ C_ZUP_TO_YUP
    q = np.round(np.clip(BW, 0, 1) * 255).astype(np.int64); big = BW.argmax(1)
    q[np.arange(len(q)), big] += 255 - q.sum(1)
    bones_u = BI[:, 0] | (BI[:, 1] << 8) | (BI[:, 2] << 16) | (BI[:, 3] << 24)
    w_u = (q[:, 0] | (q[:, 1] << 8) | (q[:, 2] << 16) | (q[:, 3] << 24)).astype(np.uint32)
    out = bytearray()
    out += b'MESH' + struct.pack('<5I', 1, len(P), len(I), len(recs), len(order))
    out += struct.pack('<16f', *colmajor(model))
    for r in recs:
        out += struct.pack('<i3f4f3f16f16f', r['parent'], *r['pos'], *r['quat'], *r['scl'], *r['inv'], *r['rpw'])
    out += names_bytes([r['name'] for r in recs])
    for (mname, first, cnt), f in zip(order, flags): out += struct.pack('<3I', first, cnt, f)
    out += names_bytes([m for m, _, _ in order]) + names_bytes(texfiles)
    out += P.tobytes() + oct_normal(N).astype(np.uint32).tobytes() + UV.tobytes() + bones_u.astype(np.uint32).tobytes() + w_u.tobytes() + I.tobytes()
    path = os.path.join(OUT, f'{stem}.mesh.bin')
    open(path, 'wb').write(out)
    height = Y[:, 1].max() - Y[:, 1].min()
    print(f'{name}: {len(P)} vertices, {len(I) // 3} triangles, {len(recs)} bones, height {height:.3f} m, {len(out) / 1e6:.2f} MB -> {path}')
    for (mname, first, cnt), f, fn in zip(order, flags, texfiles): print(f'  material {mname}: {cnt // 3} triangles, flags {f}, {fn}')
    return arm


def export_clip(clip, out_name=None, avatar_world=None):
    """A Rocketbox animation FBX -> .anim.bin (local TRS of every bone from the posed armature).
    Root bones also take the clip armature's own (possibly animated) object transform, relative to the
    avatar's armature (avatar_world; the avatars' all match to within millimetres), so the root's local
    transform carries any motion of the armature object and the small offset between the two files."""
    import anim_io
    if avatar_world is None: avatar_world = AVATAR_WORLD_MALE if clip.startswith('m_') else AVATAR_WORLD
    path = os.path.join(CLIPS, f'{clip}.max.fbx')
    arm, _ = import_fbx(path)
    act = arm.animation_data.action if arm.animation_data else None
    if not act: raise RuntimeError(f'{clip}: no action')
    f0, f1 = (int(round(x)) for x in act.frame_range)
    sc = bpy.context.scene; fps = sc.render.fps / sc.render.fps_base
    bones = list(arm.pose.bones); names = [b.name for b in bones]
    F = f1 - f0 + 1; B = len(bones)
    rot = np.zeros((F, B, 4)); pos = np.zeros((F, B, 3)); scl = np.zeros((F, B, 3))
    for fi, fr in enumerate(range(f0, f1 + 1)):
        sc.frame_set(fr)
        for bi, pb in enumerate(bones):
            m = (avatar_world.inverted() @ arm.matrix_world @ pb.matrix) if pb.parent is None else pb.parent.matrix.inverted() @ pb.matrix
            p, q, s = trs(m); rot[fi, bi] = q; pos[fi, bi] = p; scl[fi, bi] = s
    for bi in range(B):   # sign-continuous quaternions
        for fi in range(1, F):
            if np.dot(rot[fi, bi], rot[fi - 1, bi]) < 0: rot[fi, bi] *= -1
    # rest values from the clip's own armature (channels equal to rest are dropped by the writer)
    rest = dict(names=names, rest_pos=np.zeros((B, 3)), rest_quat=np.zeros((B, 4)), rest_scale=np.ones((B, 3)))
    for bi, b in enumerate(arm.data.bones):
        m = b.matrix_local if b.parent is None else b.parent.matrix_local.inverted() @ b.matrix_local
        p, q, s = trs(m); rest['rest_pos'][bi] = p; rest['rest_quat'][bi] = q; rest['rest_scale'][bi] = s
    os.makedirs(os.path.join(OUT, 'clips'), exist_ok=True)
    out = os.path.join(OUT, 'clips', f'{out_name or clip}.anim.bin')
    anim_io.write_anim(out, dict(names=names, duration=(F - 1) / fps, rot=rot, pos=pos, scl=scl), rest)
    print(f'clip {clip}: {F} frames at {fps:g} fps ({(F - 1) / fps:.2f} s), {B} bones -> {out}')


def info(path):
    arm, meshes = import_fbx(path)
    print('armature world', [[round(x, 5) for x in r] for r in arm.matrix_world])
    print('armature', arm.name, 'world scale', tuple(round(x, 4) for x in arm.matrix_world.to_scale()), len(arm.data.bones), 'bones')
    print('root bones', [b.name for b in arm.data.bones if b.parent is None])
    for ob in meshes:
        print('mesh', ob.name, len(ob.data.vertices), 'verts', len(ob.data.polygons), 'faces', [s.material.name for s in ob.material_slots if s.material])
    print('first bones', [b.name for b in arm.data.bones][:30])


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--avatar', action='append', default=[])
    ap.add_argument('--clips', nargs='*', default=[])
    ap.add_argument('--tex', type=int, default=1024)
    ap.add_argument('--info')
    a = ap.parse_args(argv)
    if a.info: info(a.info)
    for n in a.avatar: export_avatar(n, a.tex)
    for c in a.clips: export_clip(c)
