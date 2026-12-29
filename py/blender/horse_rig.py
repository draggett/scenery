"""
Quaternius's horse skeleton fitted inside a horse's shape (Dave, 13 Dec: "then fit a skeleton based upon the animated
Quaternius models"; the shape from horse_shape.py, made by TripoSG from Dave's pictures, which were painted over guides
rendered from Quaternius's horse by horse_guides.py, so the two horses already stand in the same place at the same size).

  Blender -b -P py/blender/horse_rig.py -- QUATERNIUS.glb SHAPE.glb OUT_DIR [--faces 40000] [--withers 1.52]

1. Quaternius's horse placed as in the guides (the same scale, standing on z = 0).
2. Each bone's head moved to the same place inside the new shape that it has inside Quaternius's: across the bone,
   along two lines at right angles through the joint, the joint keeps its fraction of the way through the body (for a
   leg, front to back and side to side; for the spine, neck, head and tail, top to bottom and side to side). No bone is
   turned (each keeps its direction and roll; its length follows its child's head), so Quaternius's animations, which
   are rotations in the bones' own frames, bend the new horse about the same axes.
3. The shape reduced to `--faces` (its colours kept) and bound to the deforming bones by Blender's bone-heat weights
   (the IK targets and pole bones deform nothing).
4. Checked: side views at moments of Walk, Gallop, Idle, Idle_Headlow and Eating (OUT_DIR/horse-poses.png), and the
   rigged horse with all its animations written to OUT_DIR/horse-rigged.glb.
"""
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
quat_p, shape_p, out_dir = argv[:3]
faces = int(argv[argv.index('--faces') + 1]) if '--faces' in argv else 40000
withers = float(argv[argv.index('--withers') + 1]) if '--withers' in argv else 1.52
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
# ---- 1. Quaternius's horse, as horse_guides.py placed it
bpy.ops.import_scene.gltf(filepath=quat_p)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
qmesh = next(o for o in bpy.data.objects if o.type == 'MESH')
ad = arm.animation_data
saved_action = ad.action if ad else None
if ad: ad.action = None
for pb in arm.pose.bones: pb.matrix_basis.identity()
bpy.context.view_layer.update()
def world_pts(o):
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg)
    return [e.matrix_world @ v.co for v in e.data.vertices]
P = world_pts(qmesh)
fs = [arm.matrix_world @ arm.data.bones[b].head_local for b in ('FrontShoulder.L', 'FrontShoulder.R')]
bk = [arm.matrix_world @ arm.data.bones[b].head_local for b in ('BackShoulder.L', 'BackShoulder.R')]
fx = (fs[0] + fs[1]) / 2; bx = (bk[0] + bk[1]) / 2
ax = (fx - bx); ax.z = 0; ax.normalize()
along = lambda p: (p - bx).dot(ax); L = along(fx); lo_z = min(p.z for p in P)
wz = max(p.z for p in P if 0.75 * L < along(p) < 1.05 * L and abs((p - bx).cross(ax).z) < 0.15 * L)
k = withers / (wz - lo_z)
arm.scale = arm.scale * k; arm.location = arm.location * k
bpy.context.view_layer.update()
arm.location -= Vector((0, 0, min(p.z for p in world_pts(qmesh))))
bpy.context.view_layer.update()
print('Quaternius placed: scale', round(k, 4), flush=True)

def bvh_of(o):
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg)
    bm = bmesh.new(); bm.from_mesh(e.data); bm.transform(e.matrix_world)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    return BVHTree.FromBMesh(bm), bm
QB, _qbm = bvh_of(qmesh)

def fill_unseen(o):
    """The hollow along the spine that none of Dave's pictures shows took the back picture's white and grey: those
    vertices (high on the back, grey or white, not the dark mane) refilled from their neighbours' colours."""
    me = o.data
    if not me.color_attributes: return 0
    ca = me.color_attributes[0]; n = len(me.vertices)
    c = np.zeros(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', c); c = c.reshape(-1, 4)
    if ca.domain == 'POINT': vc = c.copy()
    else:
        li = np.zeros(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', li)
        vc = np.zeros((n, 4)); np.add.at(vc, li, c); vc /= np.maximum(np.bincount(li, minlength=n), 1)[:, None]
    co = np.zeros(n * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    M_ = np.array(o.matrix_world); z = (co @ M_[:3, :3].T + M_[:3, 3])[:, 2]
    mx, mn = vc[:, :3].max(1), vc[:, :3].min(1); sat = (mx - mn) / np.maximum(mx, 1e-6)
    W_ = co @ M_[:3, :3].T + M_[:3, 3]
    nv = np.zeros(n * 3, np.float32); me.vertices.foreach_get('normal', nv); nv = nv.reshape(-1, 3) @ M_[:3, :3].T
    nv /= np.maximum(np.linalg.norm(nv, axis=1, keepdims=True), 1e-9)
    # (Dave, 13 Dec: "the texture for the horses' backs is wrong across the top from their necks to their tails":
    # the top line was seen only edge on in his pictures, and took their sheen and background, grey and white.
    # Behind the withers, everything facing up along the top is refilled from the flanks beside it; on the neck's
    # crest, what is grey or light becomes the mane's own dark)
    wy = (arm.matrix_world @ arm.data.bones['Neck1'].head_local).y if 'Neck1' in arm.data.bones else -0.5
    tail_y = (arm.matrix_world @ arm.data.bones['Tail1'].head_local).y + 0.12 if 'Tail1' in arm.data.bones else 0.7
    top = (z > 1.0) & (nv[:, 2] > 0.55) & (np.abs(W_[:, 0]) < 0.14)
    greyish = (sat < 0.35) & (mx > 0.18)
    bad = top & (W_[:, 1] > wy) & (W_[:, 1] < tail_y)
    crest = top & (W_[:, 1] <= wy) & greyish
    dark = (vc[:, :3].max(1) < 0.12) & (z > 1.2) & (W_[:, 1] <= wy)
    mane = np.median(vc[dark], 0) if dark.sum() > 20 else np.array([0.035, 0.028, 0.025, 1.0])
    vc[crest] = mane
    bad |= (z > 1.0) & greyish & (W_[:, 1] > wy) & (W_[:, 1] < tail_y) & (np.abs(W_[:, 0]) < 0.2)
    zone = (z > 1.05) & (np.abs(W_[:, 0]) < 0.17) & (W_[:, 1] > wy) & (W_[:, 1] < tail_y)
    if (zone & ~bad).sum() > 20:
        med = np.median(mx[zone & ~bad]); bad |= zone & ((mx < 0.7 * med) | (mx > 1.2 * med))   # (the hollow's dark walls, the sheen)
    # (and anywhere on the horse, what the pictures' white background ran onto where they saw it edge on: the backs
    # of the ears and legs, the sides of the mane; Dave, 13 Dec: "white marks on the back of their ears, along the
    # sides of their manes and the backs of all 4 legs". A bay has no white: grey or white and lighter than its coat)
    white = ((mx > 0.28) & (sat < 0.35)) | (mx > 0.55)
    bad |= white
    # (on the neck, from behind the head to the withers, whatever is grey and not the mane's dark: the pale streaks
    # and the blue-grey along the crest on its right side, painted from the left picture mirrored; Dave, 13 Dec:
    # "The right side of the horses' necks have a couple of grey patches, which look wrong")
    # (and over the whole upper body behind the head, the same, and the pale streaks: much lighter than the coat)
    upper = (W_[:, 1] > -1.0) & (z > 1.0)
    coat = np.median(mx[upper & (sat > 0.6)]) if (upper & (sat > 0.6)).sum() > 50 else 0.14
    bad |= upper & (((sat < 0.45) & (mx > 0.06)) | (mx > 1.9 * coat))
    bad |= upper & (W_[:, 1] < wy) & (mx > 1.45 * coat)          # (the streaks on the neck, fainter)
    ev = np.zeros(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', ev); ev = ev.reshape(-1, 2)
    good = ~bad; col_ = vc.copy()
    for _ in range(400):
        if good.all(): break
        acc = np.zeros((n, 4)); cnt = np.zeros(n)
        for a_, b_ in ((0, 1), (1, 0)):
            m_ = good[ev[:, a_]] & ~good[ev[:, b_]]
            np.add.at(acc, ev[m_, b_], col_[ev[m_, a_]]); np.add.at(cnt, ev[m_, b_], 1)
        new_ = (cnt > 0) & ~good
        col_[new_] = acc[new_] / cnt[new_, None]; good = good | new_
    if ca.domain == 'POINT': ca.data.foreach_set('color', col_.astype(np.float32).ravel())
    else: ca.data.foreach_set('color', col_[li].astype(np.float32).ravel())
    print('   (refilled', int(bad.sum()), 'of which white', int(white.sum()), ', crest given the mane colour', int(crest.sum()), ')', flush=True)
    return int(bad.sum())

# ---- the shape, reduced
bpy.ops.import_scene.gltf(filepath=shape_p)
shape = [o for o in bpy.data.objects if o.type == 'MESH' and o != qmesh][-1]
bpy.context.view_layer.objects.active = shape
for o in bpy.data.objects: o.select_set(o == shape)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# (glTF brings its triangles in unjoined: welded, and its faces turned outward, before it is reduced; bone-heat
# weighting needs a closed surface)
bm = bmesh.new(); bm.from_mesh(shape.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
# (and the loose bits TripoSG leaves beside the horse, specks of mane and tail: every piece but the largest dropped)
bm.verts.ensure_lookup_table(); seen = set(); parts = []
for v0 in bm.verts:
    if v0.index in seen: continue
    stack = [v0]; seen.add(v0.index); part = []
    while stack:
        v = stack.pop(); part.append(v)
        for e in v.link_edges:
            w = e.other_vert(v)
            if w.index not in seen: seen.add(w.index); stack.append(w)
    parts.append(part)
parts.sort(key=len, reverse=True)
drop = [v for part in parts[1:] for v in part]
bmesh.ops.delete(bm, geom=drop, context='VERTS')
print('loose pieces dropped', len(parts) - 1, 'with', len(drop), 'vertices', flush=True)
bm.to_mesh(shape.data); bm.free(); shape.data.update()
print('unseen back: vertices refilled', fill_unseen(shape), flush=True)
n0 = len(shape.data.polygons)
dm = shape.modifiers.new('reduce', 'DECIMATE'); dm.ratio = min(1.0, faces / n0)
bpy.ops.object.modifier_apply(modifier=dm.name)
print('shape reduced', n0, '->', len(shape.data.polygons), 'faces', flush=True)
SB, _sbm = bvh_of(shape)

# ---- 2. the joints moved into the shape
def interval(bvh, p, d, reach=3.0):
    """The run of solid along the line p + t d that contains p (or the nearest one): (t0, t1)."""
    o = p - d * reach; ts = []; t = 0.0
    while t < 2 * reach:
        hit, n, _, dist = bvh.ray_cast(o + d * (t + 1e-4), d, 2 * reach - t)
        if hit is None: break
        t = t + 1e-4 + dist
        if not ts or t - reach - ts[-1] > 2e-4: ts.append(t - reach)
    # (from well outside, the crossings pair off: in, out, in, out; the faces' own facing is not trusted)
    runs = [(ts[i], ts[i + 1]) for i in range(0, len(ts) - 1, 2)]
    if not runs: return None
    inside = [r for r in runs if r[0] <= 0 <= r[1]]
    return inside[0] if inside else min(runs, key=lambda r: min(abs(r[0]), abs(r[1])))

deform = [b for b in arm.data.bones if not any(b.name.startswith(s) for s in ('IK', 'Pole', 'FF'))]
for b in arm.data.bones: b.use_deform = b in deform
MW = arm.matrix_world; MWi = MW.inverted()
legs = ('FrontUpperLeg', 'FrontLowerLeg', 'BackLeg', 'BackUpperLeg', 'BackLowerLeg')
def frame_for(b, p):
    d = (MW @ b.tail_local - MW @ b.head_local).normalized()
    if any(b.name.startswith(s) for s in legs) or abs(d.z) > 0.8:
        return [Vector((0, 1, 0)), Vector((1, 0, 0))]                 # (a leg: front to back, side to side)
    u = Vector((0, 0, 1)) - d * d.z; u.normalize()
    return [u, d.cross(u).normalized()]                                # (top to bottom, side to side)
moved = {}
for b in deform:
    p = MW @ b.head_local; q = p.copy()
    if b.parent is None: moved[b.name] = q; continue
    for _ in range(2):
        for d in frame_for(b, p):
            iq = interval(QB, p, d); is_ = interval(SB, q, d)
            if not iq or not is_ or iq[1] - iq[0] < 1e-4: continue
            f = (0 - iq[0]) / (iq[1] - iq[0]); f = min(max(f, 0.0), 1.0)
            target = q + d * (is_[0] + f * (is_[1] - is_[0]))
            step = (target - q).dot(d)
            if abs(step) < 0.15: q = q + d * step             # (a bigger move would be into another part)
    moved[b.name] = q
shift = [(moved[b.name] - (MW @ b.head_local)).length for b in deform]
print('joints moved: median', round(float(np.median(shift)), 3), 'm, most', round(float(max(shift)), 3), 'm', flush=True)
for b in deform:
    sh = (moved[b.name] - (MW @ b.head_local)).length
    if sh > 0.06: print('   ', b.name, round(sh, 3), flush=True)

bpy.context.view_layer.objects.active = arm
for o in bpy.data.objects: o.select_set(o == arm)
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
old = {e.name: (e.head.copy(), e.tail.copy(), e.roll) for e in eb}
for e in eb:
    if e.name not in moved: continue
    h0, t0, roll = old[e.name]
    h = MWi @ moved[e.name]
    kids = [c for c in e.children if c.name in moved]
    if len(kids) == 1 and (old[kids[0].name][0] - h0).length > 1e-6:
        r = (MWi @ moved[kids[0].name] - h).length / (old[kids[0].name][0] - h0).length
    else: r = 1.0
    e.use_connect = False
    e.head = h; e.tail = h + (t0 - h0) * max(0.3, min(3.0, r)); e.roll = roll
bpy.ops.object.mode_set(mode='OBJECT')

# ---- 3. weights
qmesh.hide_render = True; qmesh.hide_viewport = True
for o in bpy.data.objects: o.select_set(o in (shape, arm))
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
groups = {g.index: g.name for g in shape.vertex_groups}
unweighted = sum(1 for v in shape.data.vertices if not any(g.weight > 1e-3 for g in v.groups))
print('weights: vertex groups', len(groups), 'unweighted vertices', unweighted, 'of', len(shape.data.vertices), flush=True)


# ---- 3b. the tail: bone heat gave its lower half to the left hock (it hangs 5-15 cm behind it), so at the gallop
# it was dragged into a stretched sheet between the two (Dave, 13 Dec: "then fix the tail"). The tail found by a
# flood fill from its middle through the narrow column behind the hind legs, and weighted to the tail's bones
# alone, by where along the chain it lies; near the dock it fades into bone heat's weights.
tails = [b for b in arm.data.bones if b.name.startswith('Tail') and b.use_deform]
tails.sort(key=lambda b: int(''.join(c for c in b.name if c.isdigit()) or 0))
chain = [MW @ b.head_local for b in tails] + [MW @ tails[-1].tail_local]
gi = {g.name: g.index for g in shape.vertex_groups}
me_ = shape.data; Wm = shape.matrix_world
Vt = [Wm @ v.co for v in me_.vertices]
dock_z = chain[0].z - 0.04
def near_chain(p):
    best = (1e9, 0, 0.0)
    for k in range(len(chain) - 1):
        a, b = chain[k], chain[k + 1]; d = b - a; L2 = d.length_squared
        t = max(0.0, min(1.0, (p - a).dot(d) / L2)) if L2 > 0 else 0.0
        dist = (p - (a + d * t)).length
        if dist < best[0]: best = (dist, k, t)
    return best
legsegs = [(MW @ b.head_local, MW @ b.tail_local) for b in arm.data.bones if b.use_deform and b.name.startswith(('BackUpperLeg', 'BackLowerLeg'))]
def seg_d(p, a, b):
    d = b - a; t = max(0.0, min(1.0, (p - a).dot(d) / max(d.length_squared, 1e-12))); return (p - (a + d * t)).length
# (the column behind the hind legs, below the dock, nearer the tail's bones than either hind leg's)
col = lambda p: abs(p.x - 0.02) < 0.11 and p.y > chain[0].y + 0.15 and p.z < dock_z and near_chain(p)[0] < min(seg_d(p, a, b) for a, b in legsegs) - 0.01
seeds = [i for i, p in enumerate(Vt) if col(p) and near_chain(p)[0] < 0.06 and p.z < 1.0]
adj = [[] for _ in Vt]
for e in me_.edges: a, b = e.vertices; adj[a].append(b); adj[b].append(a)
tail = set(seeds); stack = list(seeds)
while stack:
    i = stack.pop()
    for j in adj[i]:
        if j not in tail and col(Vt[j]): tail.add(j); stack.append(j)
# (not the buttocks: only what is behind the hindquarters' rear profile, measured at each height from their sides)
zb = lambda z: int(z / 0.02)
yrear = {}
for p in Vt:
    if 0.13 < abs(p.x) < 0.3 and p.y > 0.3: yrear[zb(p.z)] = max(yrear.get(zb(p.z), -9), p.y)
yr = lambda z: max(yrear.get(zb(z) + k, -9) for k in (-1, 0, 1))
tail = {i for i in tail if Vt[i].y > yr(Vt[i].z) + 0.005}
legs_in = sum(1 for i in tail if abs(Vt[i].x) > 0.12)
print('tail: seeds', len(seeds), 'vertices', len(tail), 'z', round(min(Vt[i].z for i in tail), 3), '-', round(max(Vt[i].z for i in tail), 3), 'beyond the column', legs_in, flush=True)
names = [b.name for b in tails]
for i in tail:
    v = me_.vertices[i]; p = Vt[i]
    _, k, t = near_chain(p)
    # (bone k runs from chain[k] to chain[k + 1]; across a joint, the two bones share it)
    w = {names[k]: 1.0}
    if t > 0.7 and k + 1 < len(names): s_ = (t - 0.7) / 0.6; w = {names[k]: 1 - s_, names[k + 1]: s_}
    elif t < 0.3 and k > 0: s_ = (0.3 - t) / 0.6; w = {names[k]: 1 - s_, names[k - 1]: s_}
    f = max(0.0, min(1.0, (dock_z - p.z) / 0.12))          # (1 below the dock: the tail's own)
    old_w = {shape.vertex_groups[g.group].name: g.weight * (1 - f) for g in v.groups}
    for n_, x in w.items(): old_w[n_] = old_w.get(n_, 0.0) + x * f
    for g in list(v.groups): shape.vertex_groups[g.group].remove([i])
    for n_, x in old_w.items():
        if x > 1e-4: shape.vertex_groups[gi[n_]].add([i], x, 'REPLACE')
# (but TripoSG made the lower tail a sheet whose inner edge lies on the back of the left hock: however it was weighted,
# part went with the leg and part with the tail, a stretched web at the gallop. So the tail below the dock is
# rebuilt: TripoSG's dropped, and a tapered volume of hair put along the tail's bones, wider and flatter toward the
# bottom as a hanging tail is, to the old one's length, weighted by the same rule, its colour the old tail's)
# (the old tail, generously: the column behind the hind legs, not inside a leg)
legr = 0.065
old_tail = [i for i, p in enumerate(Vt) if abs(p.x - 0.02) < 0.12 and p.y > chain[0].y + 0.12 and p.z < dock_z - 0.08
            and p.z > min(Vt[j].z for j in tail) - 0.02 and (i in tail or (p.z < 0.75 and min(seg_d(p, a_, b_) for a_, b_ in legsegs) > legr))]
# (and the fin of it fused to the back of the left hock: behind the hind legs' bones, further than a leg is thick)
fin = [i for i, p in enumerate(Vt) if 0.3 < p.z < 0.75 and abs(p.x) < 0.2 and p.y > 0.7
       and min(seg_d(p, a_, b_) for a_, b_ in legsegs) > 0.08]
old_tail = sorted(set(old_tail) | set(fin))
print('tail: fin', len(fin), flush=True)
tip_z = min(Vt[i].z for i in tail); tip_y = float(np.mean([Vt[i].y for i in tail if Vt[i].z < tip_z + 0.08]))
ca = shape.data.color_attributes[0] if shape.data.color_attributes else None
if ca:
    cols = np.zeros(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', cols); cols = cols.reshape(-1, 4)
    if ca.domain == 'POINT': tcol = cols[old_tail].mean(0)
    else:
        ot = set(old_tail); tcol = np.mean([cols[l.index] for l in me_.loops if l.vertex_index in ot], 0)
else: tcol = np.array([0.05, 0.04, 0.035, 1.0])
bm_ = bmesh.new(); bm_.from_mesh(me_); bm_.verts.ensure_lookup_table()
bmesh.ops.delete(bm_, geom=[bm_.verts[i] for i in old_tail], context='VERTS')
# (and the scraps of it left on the hock: every piece but the body)
bm_.verts.ensure_lookup_table(); seen = set(); parts = []
for v0 in bm_.verts:
    if v0.index in seen: continue
    stack = [v0]; seen.add(v0.index); part = []
    while stack:
        v = stack.pop(); part.append(v)
        for e in v.link_edges:
            w_ = e.other_vert(v)
            if w_.index not in seen: seen.add(w_.index); stack.append(w_)
    parts.append(part)
parts.sort(key=len, reverse=True)
bmesh.ops.delete(bm_, geom=[v for part in parts[1:] for v in part], context='VERTS')
print('tail: scraps dropped', len(parts) - 1, 'with', sum(len(p_) for p_ in parts[1:]), 'vertices', flush=True)
# the path: the tail's bones from the dock down, then on to the old tip
path = [c for c in chain[1:]] + [Vector((chain[-1].x, tip_y, tip_z))]
seg = [0.0]
for k in range(1, len(path)): seg.append(seg[-1] + (path[k] - path[k - 1]).length)
NR, NS = 28, 24
def at(u):
    s_ = u * seg[-1]
    for k in range(1, len(path)):
        if s_ <= seg[k] or k == len(path) - 1:
            t = (s_ - seg[k - 1]) / max(seg[k] - seg[k - 1], 1e-9); return path[k - 1].lerp(path[k], min(max(t, 0), 1)), (path[k] - path[k - 1]).normalized()
C_ = [at(r / (NR - 1))[0] for r in range(NR)]
for _ in range(6): C_ = [C_[0]] + [(C_[r - 1] + C_[r] * 2 + C_[r + 1]) / 4 for r in range(1, NR - 1)] + [C_[-1]]   # (no kinks)
rings = []
for r in range(NR):
    u = r / (NR - 1); c = C_[r]; d = (C_[min(r + 1, NR - 1)] - C_[max(r - 1, 0)]).normalized()
    side = Vector((1, 0, 0)); fwd = d.cross(side).normalized(); side = fwd.cross(d).normalized()
    wx = 0.06 + 0.075 * math.sin(math.pi * min(1.0, u * 1.25)) ** 0.7 * (1 - 0.3 * u)    # (half widths, m)
    wy = 0.055 + 0.035 * math.sin(math.pi * min(1.0, u * 1.2)) ** 0.7
    if u > 0.85: k_ = (1 - u) / 0.15; wx *= 0.45 + 0.55 * k_; wy *= 0.45 + 0.55 * k_
    ring = []
    for j in range(NS):
        th = 2 * math.pi * j / NS
        ring.append(bm_.verts.new(c + side * (wx * math.cos(th)) + fwd * (wy * math.sin(th))))
    rings.append(ring)
newf = []
for r in range(NR - 1):
    for j in range(NS):
        newf.append(bm_.faces.new((rings[r][j], rings[r][(j + 1) % NS], rings[r + 1][(j + 1) % NS], rings[r + 1][j])))
cap = bm_.verts.new(at(1.0)[0] + at(1.0)[1] * 0.02)
for j in range(NS): newf.append(bm_.faces.new((rings[-1][j], cap, rings[-1][(j + 1) % NS])))
bmesh.ops.recalc_face_normals(bm_, faces=newf)
bmesh.ops.triangulate(bm_, faces=newf)
bm_.verts.index_update(); new_ids = [v.index for r_ in rings for v in r_] + [cap.index]
bm_.to_mesh(me_); bm_.free(); me_.update()
gi = {g.name: g.index for g in shape.vertex_groups}
# (what is left below the dock is leg, whatever bone heat said: no tail weights there)
tset = set(names); nid_ = set(new_ids); stripped = 0
for v in me_.vertices:
    if v.index in nid_ or (shape.matrix_world @ v.co).z > dock_z - 0.15: continue
    tw = [(g.group, g.weight) for g in v.groups if shape.vertex_groups[g.group].name in tset and g.weight > 0]
    if not tw: continue
    rest_ = [(g.group, g.weight) for g in v.groups if shape.vertex_groups[g.group].name not in tset and g.weight > 0]
    tot = sum(w for _, w in rest_)
    for g_, _ in tw: shape.vertex_groups[g_].remove([v.index])
    if tot > 1e-6:
        for g_, w in rest_: shape.vertex_groups[g_].add([v.index], w / tot, 'REPLACE')
    else:
        near = min(legsegs, key=lambda ab: seg_d(shape.matrix_world @ v.co, *ab))
        bn = next(b.name for b in arm.data.bones if (MW @ b.head_local - near[0]).length < 1e-6)
        shape.vertex_groups[gi[bn]].add([v.index], 1.0, 'REPLACE')
    stripped += 1
print('tail: tail weights taken off', stripped, 'leg vertices', flush=True)
for i in new_ids:
    p = shape.matrix_world @ me_.vertices[i].co; _, k, t = near_chain(p)
    w = {names[k]: 1.0}
    if t > 0.7 and k + 1 < len(names): s_ = (t - 0.7) / 0.6; w = {names[k]: 1 - s_, names[k + 1]: s_}
    elif t < 0.3 and k > 0: s_ = (0.3 - t) / 0.6; w = {names[k]: 1 - s_, names[k - 1]: s_}
    for n_, x in w.items(): shape.vertex_groups[gi[n_]].add([i], x, 'REPLACE')
# (its colour the old tail's, in streaks of lighter and darker hair round it, and darker toward the end)
rng_ = np.random.default_rng(7); streak = 0.7 + 0.6 * rng_.random(NS)
vcol = {}
for r in range(NR):
    for j in range(NS):
        f_ = streak[j] * (1.08 - 0.25 * r / (NR - 1)); vcol[new_ids[r * NS + j]] = tuple(np.clip(np.r_[tcol[:3] * f_, 1.0], 0, 1))
vcol[new_ids[-1]] = tuple(np.r_[tcol[:3] * 0.8, 1.0])
if ca:
    ca = shape.data.color_attributes[0]
    if ca.domain == 'POINT':
        for i, c_ in vcol.items(): ca.data[i].color = c_
    else:
        for l in me_.loops:
            if l.vertex_index in vcol: ca.data[l.index].color = vcol[l.vertex_index]
print('tail rebuilt: old', len(old_tail), 'vertices dropped, tip at z', round(tip_z, 3), ',', len(new_ids), 'new', flush=True)

# ---- 4. poses, side on
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sh_ = sc.display.shading; sh_.light = 'STUDIO'; sh_.color_type = 'VERTEX'; sh_.show_cavity = False
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x, sc.render.resolution_y = 560, 420
sc.world = bpy.data.worlds.new('w'); sc.world.color = (1, 1, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 3.2
cen = Vector((0, -0.25, 1.0))
cam.location = cen + Vector((10, 0, 0)); cam.rotation_euler = (Vector((-1, 0, 0))).to_track_quat('-Z', 'Y').to_euler()
acts = {a.name.split('|')[-1].replace('_AnimalArmature', ''): a for a in bpy.data.actions if a.name.startswith('AnimalArmature|')}
print('actions', sorted(acts), flush=True)
if not arm.animation_data: arm.animation_data_create()
for t in list(arm.animation_data.nla_tracks): arm.animation_data.nla_tracks.remove(t)
paths = []
for name, fracs in (('Idle', [0.0]), ('Walk', [0.0, 0.25, 0.5, 0.75]), ('Gallop', [0.0, 0.33, 0.66]), ('Idle_Headlow', [0.5]), ('Eating', [0.5])):
    a = acts.get(name)
    if not a: print('no action', name); continue
    arm.animation_data.action = a
    f0, f1 = a.frame_range
    for fr in fracs:
        sc.frame_set(int(round(f0 + fr * (f1 - f0))))
        sc.render.filepath = os.path.join(out_dir, f'pose-{name}-{int(fr * 100):02d}.png'); bpy.ops.render.render(write_still=True); paths.append(sc.render.filepath)
def load(p):
    im = bpy.data.images.load(p); w, h = im.size
    return np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1][..., :3]
imgs = [load(p) for p in paths]
cols = 4; rows_ = (len(imgs) + cols - 1) // cols
H, W = imgs[0].shape[:2]; sheet = np.ones((rows_ * H, cols * W, 3), np.float32)
for i, im in enumerate(imgs): sheet[(i // cols) * H:(i // cols + 1) * H, (i % cols) * W:(i % cols + 1) * W] = im
out = bpy.data.images.new('poses', sheet.shape[1], sheet.shape[0]); out.pixels[:] = np.concatenate([sheet, np.ones(sheet.shape[:2] + (1,))], 2)[::-1].ravel()
out.filepath_raw = os.path.join(out_dir, 'horse-poses.png'); out.file_format = 'PNG'; out.save()

# ---- 5. for the game (--game DIR --coat NAME): the mesh in the figures' vertex layout, its colours baked into a
# texture, and each animation baked into skin matrices, frame by frame, as the crowd's walks are (scenes/castle/parts/horses.js plays
# them on the GPU through the figures' own path in js/mesh-gpu.js)
if '--game' in argv:
    import struct
    gdir = argv[argv.index('--game') + 1]; coat = argv[argv.index('--coat') + 1] if '--coat' in argv else 'bay'
    tex_px = int(argv[argv.index('--tex') + 1]) if '--tex' in argv else 2048
    os.makedirs(gdir, exist_ok=True)
    arm.animation_data.action = None
    for pb in arm.pose.bones: pb.matrix_basis.identity()
    bpy.context.view_layer.update()
    # Blender's world (z up, the nose toward -y) to the game's model frame (y up, the nose toward +z, the left
    # side +x), the horse's middle (between its shoulders and hips) at the origin, standing on y = 0
    MWs = shape.matrix_world
    Vw = np.array([MWs @ v.co for v in shape.data.vertices])
    cy = 0.5 * (Vw[:, 1].min() + Vw[:, 1].max())
    G = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, cy), (0, 0, 0, 1)))
    Gi = G.inverted()
    # the texture: the shape unwrapped and its colours baked from the full shape's (150k faces, each vertex
    # painted from Dave's pictures)
    bm_ = bmesh.new(); bm_.from_mesh(shape.data); bmesh.ops.triangulate(bm_, faces=bm_.faces[:]); bm_.to_mesh(shape.data); bm_.free()
    for o in bpy.data.objects: o.select_set(o == shape)
    bpy.context.view_layer.objects.active = shape
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    uvname = shape.data.uv_layers.active.name
    print('uv layers', [l.name for l in shape.data.uv_layers], 'active', uvname, flush=True)
    bpy.ops.import_scene.gltf(filepath=shape_p)
    hi_ = next(o for o in bpy.context.selected_objects if o.type == 'MESH')
    # (welded first: glTF brings its triangles in apart, and the refill spreads colour from vertex to vertex)
    bm2 = bmesh.new(); bm2.from_mesh(hi_.data); bmesh.ops.remove_doubles(bm2, verts=bm2.verts[:], dist=1e-5); bm2.to_mesh(hi_.data); bm2.free(); hi_.data.update()
    fill_unseen(hi_)
    # (the new tail is nowhere near the old one's surface: its own colours baked from a copy of it alone)
    tc_ = shape.copy(); tc_.data = shape.data.copy(); sc.collection.objects.link(tc_); tc_.modifiers.clear(); tc_.parent = None; tc_.matrix_world = shape.matrix_world.copy()
    bm2 = bmesh.new(); bm2.from_mesh(tc_.data); bm2.verts.ensure_lookup_table(); keep_ = set(new_ids)
    bmesh.ops.delete(bm2, geom=[v for v in bm2.verts if v.index not in keep_], context='VERTS'); bm2.to_mesh(tc_.data); bm2.free()
    mh = bpy.data.materials.new('vc'); mh.use_nodes = True; nt = mh.node_tree
    for n_ in list(nt.nodes): nt.nodes.remove(n_)
    attr = nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name = hi_.data.color_attributes[0].name if hi_.data.color_attributes else 'Col'
    em = nt.nodes.new('ShaderNodeEmission'); outn = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(attr.outputs['Color'], em.inputs['Color']); nt.links.new(em.outputs['Emission'], outn.inputs['Surface'])
    hi_.data.materials.clear(); hi_.data.materials.append(mh)
    tc_.data.materials.clear(); tc_.data.materials.append(mh)
    img = bpy.data.images.new(f'{coat}-tex', tex_px, tex_px); img.colorspace_settings.name = 'sRGB'
    ml = bpy.data.materials.new('bake'); ml.use_nodes = True
    tn = ml.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img; ml.node_tree.nodes.active = tn
    shape.data.materials.clear(); shape.data.materials.append(ml)
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 1
    sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = 0.015; sc.render.bake.max_ray_distance = 0.04
    sc.render.bake.margin = 48   # (wide: the texture's mip levels for a horse seen from across the stable reach well past each island's edge; at 6 the black between them ran along the seams on the back)
    for o in bpy.data.objects: o.select_set(o in (shape, hi_, tc_))
    bpy.context.view_layer.objects.active = shape
    bpy.ops.object.bake(type='EMIT')
    bpy.data.objects.remove(tc_)
    img.filepath_raw = os.path.join(gdir, f'{coat}.png'); img.file_format = 'PNG'; img.save()
    bpy.data.objects.remove(hi_)
    print('texture baked', tex_px, flush=True)
    # vertices: one per (vertex, uv) pair; four bone weights each, in bytes summing to 255
    dbones = [b.name for b in arm.data.bones if b.use_deform]; bix = {n_: i for i, n_ in enumerate(dbones)}
    gname = {g.index: g.name for g in shape.vertex_groups}
    me = shape.data
    # (the uvs read into an array, after nothing more can reallocate the mesh's corners: a reference held across
    # calc_normals_split had read zeros)
    UVA = np.zeros(len(me.loops) * 2, np.float32); me.uv_layers[uvname].data.foreach_get('uv', UVA); UVA = UVA.reshape(-1, 2)
    key = {}; pos, nrm, uvs, bi_, bw_, idx = [], [], [], [], [], []
    def octa(n_):
        n_ = np.array(n_, float); n_ /= np.abs(n_).sum() + 1e-12
        if n_[2] < 0: n_[:2] = (1 - np.abs(n_[[1, 0]])) * np.where(n_[:2] >= 0, 1, -1)
        q = np.clip(np.round(n_[:2] * 32767), -32767, 32767).astype(np.int32) & 0xFFFF
        return int(q[0]) | (int(q[1]) << 16)
    def packw(v):
        ws = sorted(((g.weight, bix.get(gname[g.group])) for g in v.groups if gname.get(g.group) in bix and g.weight > 1e-4), reverse=True)[:4]
        if not ws: ws = [(1.0, bix.get('Body', 0))]
        t = sum(w for w, _ in ws); q = [int(round(255 * w / t)) for w, _ in ws]; q[0] += 255 - sum(q)
        I_ = 0; W_ = 0
        for k_, ((w, b), qq) in enumerate(zip(ws, q)): I_ |= b << (8 * k_); W_ |= qq << (8 * k_)
        return I_, W_
    Gm = np.array(G); Gr = Gm[:3, :3]
    for poly in me.polygons:
        if len(poly.loop_indices) != 3: raise SystemExit('triangles expected')
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index; u = (round(float(UVA[li, 0]), 6), round(float(UVA[li, 1]), 6))
            k_ = (vi, u)
            if k_ not in key:
                key[k_] = len(pos); v = me.vertices[vi]
                pw = MWs @ v.co; pg = G @ pw; pos.append((pg.x, pg.y, pg.z))
                nw = (MWs.to_3x3() @ v.normal).normalized(); ng = Gr @ np.array(nw); nrm.append(octa(ng))
                uvs.append((u[0], 1 - u[1])); I_, W_ = packw(v); bi_.append(I_); bw_.append(W_)
            idx.append(key[k_])
    V_, I_n, B_ = len(pos), len(idx), len(dbones)
    with open(os.path.join(gdir, f'{coat}.horse.bin'), 'wb') as f:
        f.write(b'HRSE'); f.write(struct.pack('<4I', 1, V_, I_n, B_))
        f.write(np.array(pos, np.float32).tobytes()); f.write(np.array(nrm, np.uint32).tobytes())
        f.write(np.array(uvs, np.float32).tobytes()); f.write(np.array(bi_, np.uint32).tobytes())
        f.write(np.array(bw_, np.uint32).tobytes()); f.write(np.array(idx, np.uint32).tobytes())
    print('mesh for the game:', V_, 'vertices', I_n // 3, 'triangles', B_, 'bones', flush=True)
    # the animations: each deforming bone's skin matrix (the game's model frame) at 30 a second
    MWa = arm.matrix_world; rest_inv = {n_: arm.data.bones[n_].matrix_local.inverted() for n_ in dbones}
    fps = sc.render.fps / sc.render.fps_base
    for name in ('Idle', 'Idle_2', 'Idle_Headlow', 'Eating', 'Walk', 'Gallop'):
        a = acts.get(name)
        if not a: continue
        arm.animation_data.action = a
        f0, f1 = a.frame_range; dur = (f1 - f0) / fps; n_ = max(2, int(round(dur * 30)))
        frames = np.zeros((n_, B_, 16), np.float32)
        for k_ in range(n_):
            fr_ = f0 + (f1 - f0) * k_ / n_; sc.frame_set(int(math.floor(fr_)), subframe=fr_ - math.floor(fr_))
            for j, bn in enumerate(dbones):
                S_ = G @ MWa @ arm.pose.bones[bn].matrix @ rest_inv[bn] @ MWa.inverted() @ Gi
                frames[k_, j] = [S_[r][c] for c in range(4) for r in range(4)]
        with open(os.path.join(gdir, f'{coat}-{name.lower()}.clip.bin'), 'wb') as f:
            f.write(b'HCLP'); f.write(struct.pack('<3If', 1, n_, B_, dur)); f.write(frames.tobytes())
        print('clip', name, n_, 'frames', round(dur, 2), 's', flush=True)
sc.frame_set(0); arm.animation_data.action = acts.get('Idle')
bpy.data.objects.remove(qmesh)
bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, 'horse-rigged.glb'), export_format='GLB', export_animations=True,
                          export_nla_strips=False, export_animation_mode='ACTIONS') if 'export_animation_mode' in bpy.ops.export_scene.gltf.get_rna_type().properties else \
    bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, 'horse-rigged.glb'), export_format='GLB', export_animations=True, export_nla_strips=True)
print('wrote', os.path.join(out_dir, 'horse-poses.png'), flush=True)
