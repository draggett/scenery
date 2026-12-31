"""Rocketbox's own face shapes for our figures' heads (Dave, 30 Dec: richer faces; notes/richer-faces.md) -> data/face-shapes/<figure>.shapes.bin

    /Applications/Blender.app/Contents/MacOS/Blender -b -P py/blender/face_shapes.py -- ROCKETBOX_ASSETS OUT_FOLDER Male_Adult_08 ...

Reads <name>_facial.fbx (Rocketbox, MIT; its points are those of the plain figure, checked), of which the ARKit set, by the names the camera's
face finder uses. Not the eyes', the jaw's or the tongue's: those stay with the bones (js/pose-tools.js).
After them the mouth's 14 shapes for the sounds of speech (AA_VI_01_PP ... 14_U, here sayPP ... sayU), the jaw's turn taken out of each and
the tongue left out: our jaw bone opens the mouth, with the teeth and the tongue on it.
The file (little-endian; read by js/face-shapes.js): char[4] 'FSHP', u32 version 1, u32 N points, u32 S shapes; S names (u16 length + utf8), padded to 4;
f32[N*2] uv (v down), f32[N*3] position (the body mesh's bind space, metres); S x u32 how many points it moves; then for each shape in turn
u16[n] points, padded to 4, i16[n*3] how far, in thousandths of a millimetre, padded to 4.
"""
import bpy, sys, os, glob, struct
import numpy as np
SHAPES = ['BrowDownLeft', 'BrowDownRight', 'BrowInnerUp', 'BrowOuterUpLeft', 'BrowOuterUpRight', 'CheekPuff', 'CheekSquintLeft', 'CheekSquintRight',
          'MouthDimpleLeft', 'MouthDimpleRight', 'MouthFrownLeft', 'MouthFrownRight', 'MouthFunnel', 'MouthLeft', 'MouthRight', 'MouthLowerDownLeft', 'MouthLowerDownRight',
          'MouthPressLeft', 'MouthPressRight', 'MouthPucker', 'MouthRollLower', 'MouthRollUpper', 'MouthShrugLower', 'MouthShrugUpper', 'MouthSmileLeft', 'MouthSmileRight',
          'MouthStretchLeft', 'MouthStretchRight', 'MouthUpperUpLeft', 'MouthUpperUpRight', 'NoseSneerLeft', 'NoseSneerRight']
SAID = ['01_PP', '02_FF', '03_TH', '04_DD', '05_KK', '06_CH', '07_SS', '08_nn', '09_RR', '10_aa', '11_E', '12_I', '13_O', '14_U']
LEAST = 5e-5                                                    # metres: less is left out


def without_jaw(ob, P, D):
    """The movements D less what the jaw's turn makes of them (that which fits the chin best) and less the tongue's. -> D, degrees"""
    g = {v.index: v.name for v in ob.vertex_groups}; low, tongue = np.zeros(len(P)), np.zeros(len(P))
    for v in ob.data.vertices:
        for q in v.groups:
            if any(s in g[q.group] for s in ('MJaw', 'MBottomLip', 'MouthBottom', 'MTongue')): low[v.index] += q.weight
            if 'MTongue' in g[q.group]: tongue[v.index] += q.weight
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE'); b = next(b for b in arm.data.bones if b.name.endswith('MJaw')); X = P - np.array(arm.matrix_world @ b.head_local)
    ids = np.nonzero(low > 0.9)[0]; chin = ids[P[ids, 2] < P[ids, 2].min() + 0.03]
    def turned(a): c, s = np.cos(a), np.sin(a); return np.stack([np.zeros(len(X)), X[:, 1] * (c - 1) - X[:, 2] * s, X[:, 1] * s + X[:, 2] * (c - 1)], 1)
    a = min(np.linspace(0, 0.4, 401), key=lambda a: np.sum((turned(a)[chin] - D[chin]) ** 2))
    D = (D - low[:, None] * turned(a)) * (tongue < 0.5)[:, None]; D[:, 1] = np.where(D[:, 1] > 0, 0.004 * np.tanh(D[:, 1] / 0.004), D[:, 1])   # (its eh drew the lower lip's sides 10 mm back into the mouth, a dark fold at each corner: 4 at most)
    D[np.linalg.norm(D, axis=1) < 1.5e-4] = 0
    return D, np.degrees(a)


def export(assets, out, name):
    f = glob.glob(os.path.join(assets, 'Avatars', '*', name, 'Export', f'{name}_facial.fbx'))[0]
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=f)
    ob = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.data.shape_keys); me = ob.data; M = np.array(ob.matrix_world); R = M[:3, :3]
    keys = {k.name.split('_', 2)[-1]: k for k in me.shape_keys.key_blocks if k.name.startswith('AK_')}; n = len(me.vertices)
    co = lambda k: (lambda a: (k.data.foreach_get('co', a), a.reshape(-1, 3))[1])(np.zeros(3 * n))
    rest = co(me.shape_keys.key_blocks[0]); D = [(co(keys[s]) - rest) @ R.T for s in SHAPES]; at = rest @ R.T + M[:3, 3]
    said = [without_jaw(ob, at, (co(me.shape_keys.key_blocks['AA_VI_' + s]) - rest) @ R.T) for s in SAID]; D += [d for d, _ in said]; ALL = SHAPES + ['say' + s[3:] for s in SAID]
    moved = np.max([np.linalg.norm(d, axis=1) for d in D], axis=0) > LEAST
    # a point for each place in the picture it is drawn with, as the body files have them (py/figures/body_export.py)
    uv = np.zeros(2 * len(me.loops)); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2).round(6); vi = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', vi)
    pts = sorted({(int(v), *map(float, u)) for v, u in zip(vi, uv) if moved[v]}); V = np.array([p[0] for p in pts]); P = at
    names = b''.join(struct.pack('<H', len(s)) + s.encode() for s in (s[0].lower() + s[1:] for s in ALL)); names += b'\0' * (-len(names) % 4)
    b = b'FSHP' + struct.pack('<3I', 1, len(pts), len(ALL)) + names + np.array([[p[1], 1 - p[2]] for p in pts], '<f4').tobytes() + P[V].astype('<f4').tobytes()
    hit = [np.nonzero(np.linalg.norm(d[V], axis=1) > LEAST)[0] for d in D]; b += struct.pack(f'<{len(hit)}I', *map(len, hit))
    for h, d in zip(hit, D):
        i = h.astype('<u2').tobytes(); q = np.clip(np.round(d[V[h]] * 1e6), -32767, 32767).astype('<i2').tobytes(); b += i + b'\0' * (-len(i) % 4) + q + b'\0' * (-len(q) % 4)
    os.makedirs(out, exist_ok=True); open(os.path.join(out, f'{name.lower()}.shapes.bin'), 'wb').write(b)
    s = SHAPES.index('MouthSmileLeft'); side = P[:, 0] @ np.linalg.norm(D[s], axis=1) / np.linalg.norm(D[s], axis=1).sum()
    print(f'SHAPES {name}: {len(pts)} points, {len(b) / 1000:.0f} kB, smileLeft at x {side * 1000:+.0f} mm, furthest ' + ', '.join(f'{k} {np.linalg.norm(d, axis=1).max() * 1000:.1f}' for k, d in zip(SHAPES, D) if k in ('BrowDownLeft', 'CheekPuff', 'MouthPucker')))

    print('SAID ' + ', '.join(f'{s[3:]} {np.linalg.norm(d, axis=1).max() * 1000:.1f} mm jaw {a:.1f}' for s, (d, a) in zip(SAID, said)))

a = sys.argv[sys.argv.index('--') + 1:]
for n in a[2:]: export(a[0], a[1], n)
