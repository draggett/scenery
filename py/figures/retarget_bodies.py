"""Canonical clips (retarget.py) onto the Rocketbox skeletons, a women's and a men's; run by itself, 100STYLE's standing clips (first py/bring_bvh.py --style NAMES)."""
import json
import os
import struct
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import quat as Q  # noqa: E402
from anim_io import read_anim, write_anim, _mat, _names, BONE_RECORD  # noqa: E402
from retarget import Rig, canonical_skeleton, CANON_NAMES, CANON_HIP_HEIGHT, fk  # noqa: E402
from convert_bvh import resample  # noqa: E402

OUT = os.path.join(ROOT, 'data', 'bodies', 'clips')
BODIES = os.path.join(ROOT, 'data', 'bodies')
# a women's and a men's body for each armature, and the clips that calibrate their bone rolls
TARGETS = {'f': ('female_adult_01', 'f_gestic_talk_neutral_01'), 'm': ('male_adult_04', 'm_gestic_talk_neutral_01')}
STYLE = ['Neutral', 'Akimbo', 'ArmsFolded', 'HandsInPockets', 'Waving', 'Proud', 'Elated', 'OnPhoneLeft', 'Old',
         'WiggleHips', 'Robot', 'Zombie']
CREDITS = {
    '100style': '100STYLE, Mason, Starke and Komura (CC BY 4.0)',
}


def read_mesh_skeleton(path):
    """The skeleton block of a .mesh.bin (as anim_io.read_splat_skeleton for a .splat.bin)."""
    buf = open(path, 'rb').read()
    if buf[:4] != b'MESH':
        raise ValueError(f'{path}: not a mesh file')
    _v, _i, b, _m = struct.unpack_from('<4I', buf, 8)
    model_mat = _mat(struct.unpack_from('<16f', buf, 24))
    o = 88
    parents, rest_pos, rest_quat, rest_scale, inv, rpw = [], [], [], [], [], []
    for _ in range(b):
        rec = struct.unpack_from('<i3f4f3f16f16f', buf, o)
        o += BONE_RECORD
        parents.append(rec[0])
        rest_pos.append(rec[1:4]); rest_quat.append(rec[4:8]); rest_scale.append(rec[8:11])
        inv.append(_mat(rec[11:27])); rpw.append(_mat(rec[27:43]))
    names, o = _names(buf, o, b)
    return {'names': names, 'parents': np.array(parents), 'rest_pos': np.array(rest_pos),
            'rest_quat': np.array(rest_quat), 'rest_scale': np.array(rest_scale), 'bone_inverse': np.array(inv),
            'root_parent_world': np.array(rpw), 'model_mat': model_mat}


def trs(t, q, s):
    m = np.eye(4)
    x, y, z, w = q
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m[:3, :3] = r * np.asarray(s)[None, :]
    m[:3, 3] = t
    return m


def rest_world(sk, i, pre):
    """Bone i's rest world matrix (in the rig's aligned frame)."""
    chain = []
    while i >= 0:
        chain.append(i)
        i = sk['parents'][i]
    m = pre @ sk['root_parent_world'][chain[-1]]
    for j in reversed(chain):
        m = m @ trs(sk['rest_pos'][j], sk['rest_quat'][j], sk['rest_scale'][j])
    return m


def from_canonical(rig, canon):
    """Rig.from_canonical, for a rig whose hips are under a root bone (Rocketbox: Bip01 > Bip01 Pelvis)."""
    sk, m = rig.skel, rig.map
    cw, _ = fk(canonical_skeleton(), canon['rot'], canon['pos'], canon['scl'], np.eye(4))
    f, b = cw.shape[0], len(sk['names'])
    rot = np.broadcast_to(sk['rest_quat'], (f, b, 4)).copy()
    pos = np.broadcast_to(sk['rest_pos'], (f, b, 3)).copy()
    scl = np.broadcast_to(sk['rest_scale'], (f, b, 3)).copy()
    world = np.zeros((f, b, 4))
    inv = {v: k for k, v in m.items()}
    for i in rig.order:
        p = sk['parents'][i]
        parent_world = world[:, p] if p >= 0 else np.broadcast_to(Q.rotation_part(rig.pre @ sk['root_parent_world'][i]), (f, 4))
        if i in inv:
            world[:, i] = Q.mul(cw[:, CANON_NAMES.index(inv[i])], rig.tpose_world[i])
            rot[:, i] = Q.mul(Q.conj(parent_world), world[:, i])
        else:
            world[:, i] = Q.mul(parent_world, rot[:, i])
    hips = m['hips']
    target = canon['pos'][:, 0] * (rig.hip_height / CANON_HIP_HEIGHT) + np.array([rig.rest_hips[0], rig.rest_floor, rig.rest_hips[2]])
    p = sk['parents'][hips]
    base = rig.pre @ sk['root_parent_world'][hips] if p < 0 else rest_world(sk, p, rig.pre)
    h = np.concatenate([target, np.ones((f, 1))], axis=1) @ np.linalg.inv(base).T
    pos[:, hips] = h[:, :3]
    return {'names': list(sk['names']), 'duration': canon['duration'], 'rot': Q.normalize(rot), 'pos': pos, 'scl': scl}


def in_place(canon):
    """Face +Z (the camera) at the start, hips kept over the start point (dances turn but stay put)."""
    pos0 = canon['pos'][:, 0]
    fwd = Q.apply(canon['rot'][0, 0], np.array([0.0, 0.0, 1.0]))
    yaw = Q.from_axis_angle([0.0, 1.0, 0.0], -np.arctan2(fwd[0], fwd[2]))
    canon['rot'][:, 0] = Q.mul(np.broadcast_to(yaw, canon['rot'][:, 0].shape), canon['rot'][:, 0])
    pos0[:] = Q.apply(np.broadcast_to(yaw, pos0.shape[:-1] + (4,)), pos0 - pos0[0] * [1, 0, 1]) + pos0[0] * [1, 0, 1]
    pos0[:, [0, 2]] = 0.0
    return canon


def sources():
    """(id, label, dataset, canonical clip) for each source."""
    out = []
    canon_sk = canonical_skeleton()
    for s in STYLE:
        c = read_anim(os.path.join(ROOT, 'external', 'canonical', '100style', s, f'{s}_ID.anim.bin'), canon_sk)
        label = {'OnPhoneLeft': 'on the phone', 'ArmsFolded': 'arms folded', 'HandsInPockets': 'hands in pockets',
                 'WiggleHips': 'wiggling hips', 'Akimbo': 'hands on hips'}.get(s, s.lower())
        out.append((f'style_{s.lower()}', f'standing: {label}', '100style', resample(c, 30.0)))
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    rigs = {}
    for k, (body, calib) in TARGETS.items():
        sk = read_mesh_skeleton(os.path.join(BODIES, f'{body}.mesh.bin'))
        rig = Rig(sk)
        rig.calibrate([read_anim(os.path.join(OUT, f'{calib}.anim.bin'), sk)])
        missing = [j for j in CANON_NAMES if j not in rig.map]
        print(f'{k}: {body}, mapped {len(rig.map)}/22' + (f', missing {missing}' if missing else ''))
        rigs[k] = (rig, sk)
    lib = []
    for cid, label, ds, canon in sources():
        canon = in_place({**canon, 'rot': canon['rot'].copy(), 'pos': canon['pos'].copy()})
        for k, (rig, sk) in rigs.items():
            n = write_anim(os.path.join(OUT, f'{k}_{cid}.anim.bin'), from_canonical(rig, canon), sk)
        lib.append({'id': cid, 'label': label, 'dataset': ds, 'credit': CREDITS[ds], 'duration': round(float(canon['duration']), 1)})
        print(f'{cid}: {canon["duration"]:.1f} s, {canon["rot"].shape[0]} frames, {n / 1024:.0f} KB each')
    json.dump({'clips': lib}, open(os.path.join(OUT, 'library.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
