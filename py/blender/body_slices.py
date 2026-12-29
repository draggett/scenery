"""
Horizontal slices through the Rocketbox figures (Dave, 12 Dec: "we ought to be able to do better by measuring the shape
of horizontal slices through the RocketBox figures, based upon a measure from head to toe that compensates for varying
figure height", and "people vary in respect to their relative heights for their necks, torso and legs, but we should be
easily able to distinguish those and hence compensate").

The measure from toe to head runs between landmarks, the skeleton's joints, so the same number is the same place on
every figure whatever its proportions: 0 the sole, 1 the ankle, 2 the knee, 3 the hip joint, 4 the waist (Spine),
5 the base of the neck, 6 the base of the skull (Head), 7 the crown. Each slice is the outline of the figure cut
there: the distance from its middle at 48 angles (0 the wearer's left, 90 degrees the back). The arms are left out;
below the hip joints the two legs are cut separately (the left one given).

  Blender -b -P py/blender/body_slices.py -- OUT.json BODY [BODY ...]
"""
import bpy, sys, glob, json, math
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]; OUT, BODIES = argv[0], argv[1:]
NA, PER = 48, 8                                                # (angles; slices between one landmark and the next)
RB = '../head/data/avatars/rocketbox/Assets/Avatars'
ARM = ('Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger', 'UpArm', 'ForeTwist')
def slices(body):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=glob.glob(f'{RB}/*/{body}/Export/{body}.fbx')[0], use_anim=False, automatic_bone_orientation=False)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); bone = lambda n: np.array(arm.matrix_world @ arm.data.bones['Bip01 ' + n].head_local)
    S, arms, leg = [], [], []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); M = np.array(o.matrix_world)
        co = np.array([v.co for v in me.vertices]) @ M[:3, :3].T + M[:3, 3]; gn = {g.index: g.name for g in o.vertex_groups}
        top = [gn[max(v.groups, key=lambda g: g.weight).group] if len(v.groups) else '' for v in me.vertices]
        t = np.array([t.vertices[:] for t in me.loop_triangles]); S.append(co[t])
        a = np.array([any(k in n for k in ARM) for n in top]); arms.append(a[t].sum(1) >= 2)
    T = np.concatenate(S); T = T[~np.concatenate(arms)]
    lm = [T[..., 2].min(), bone('L Foot')[2], bone('L Calf')[2], bone('L Thigh')[2], bone('Spine')[2], bone('Neck')[2], bone('Head')[2], T[..., 2].max()]
    ang = 2 * math.pi * np.arange(NA) / NA; D = np.stack([np.cos(ang), np.sin(ang)], 1); rows = []
    for k in range(7 * PER):
        s = (k + 0.5) / PER; z = float(np.interp(s, range(8), lm)); q = T[(T[..., 2].min(1) < z) & (T[..., 2].max(1) > z)]
        seg = []
        for P in q:                                            # (the cut across each triangle: two points on its edges)
            e = [P[i] + (P[j] - P[i]) * (z - P[i, 2]) / (P[j, 2] - P[i, 2]) for i, j in ((0, 1), (1, 2), (2, 0)) if (P[i, 2] - z) * (P[j, 2] - z) < 0]
            if len(e) == 2: seg.append([e[0][:2], e[1][:2]])
        seg = np.array(seg)
        if s < 3: seg = seg[seg[..., 0].mean(1) > 0]           # (the left leg)
        c = (seg.reshape(-1, 2).min(0) + seg.reshape(-1, 2).max(0)) / 2; A, B = seg[:, 0] - c, seg[:, 1] - c; r = np.zeros(NA)
        for i, d in enumerate(D):                              # (the furthest crossing of each ray)
            n = np.array([-d[1], d[0]]); a, b = A @ n, B @ n; x = a * b <= 0
            if x.any(): w = a[x] / (a[x] - b[x] + 1e-12); r[i] = max(0, ((A[x] + (B[x] - A[x]) * w[:, None]) @ d).max())
        if (r <= 0).any() and (r > 0).any(): g = np.nonzero(r > 0)[0]; r = np.interp(np.arange(NA), g, r[g], period=NA)
        rows.append({'s': round(s, 4), 'z': round(z, 4), 'c': c.round(4).tolist(), 'r': r.round(4).tolist()})
    return {'landmarks': [round(float(v), 4) for v in lm], 'slices': rows}
out = {'note': 'py/blender/body_slices.py', 'landmarks': ['sole', 'ankle', 'knee', 'hip', 'waist', 'neck', 'skull', 'crown'], 'angles': NA, 'bodies': {}}
for b in BODIES: out['bodies'][b] = slices(b); print('sliced', b, out['bodies'][b]['landmarks'], flush=True)
json.dump(out, open(OUT, 'w'), separators=(',', ':'))
