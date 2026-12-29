"""Python side of js/splat-format.js: the skeleton from a .splat.bin and .anim.bin clips.

A skeleton here is a dict:
  names [B], parents int[B] (−1 root), rest_pos (B,3), rest_quat (B,4 xyzw), rest_scale (B,3),
  root_parent_world (B,4,4), model_mat (4,4)
Matrices are stored column-major in the files and are ordinary row/column (M[r, c]) arrays here.
A clip is a dense dict: names [B], duration, rot (F,B,4), pos (F,B,3), scl (F,B,3) local TRS.
"""
import struct
import numpy as np

BONE_RECORD = 172


def _names(buf, o, n):
    out = []
    for _ in range(n):
        (ln,) = struct.unpack_from('<H', buf, o)
        o += 2
        out.append(bytes(buf[o:o + ln]).decode('utf-8'))
        o += ln
    return out, (o + 3) & ~3


def _mat(vals):
    return np.array(vals, dtype=float).reshape(4, 4, order='F')


def read_splat_skeleton(path):
    buf = open(path, 'rb').read()
    if buf[:4] != b'SPLT':
        raise ValueError(f'{path}: not a splat file')
    version, n, b = struct.unpack_from('<3I', buf, 4)
    if version != 1:
        raise ValueError(f'{path}: version {version}')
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
    return {
        'names': names, 'parents': np.array(parents), 'rest_pos': np.array(rest_pos),
        'rest_quat': np.array(rest_quat), 'rest_scale': np.array(rest_scale),
        'bone_inverse': np.array(inv), 'root_parent_world': np.array(rpw), 'model_mat': model_mat,
        'splat_count': n,
    }


def read_anim(path, skel=None):
    """Read a clip. With a skeleton, return it dense over the skeleton's bones (rest where absent)."""
    buf = open(path, 'rb').read()
    if buf[:4] != b'ANIM':
        raise ValueError(f'{path}: not an animation file')
    version, b, f = struct.unpack_from('<3I', buf, 4)
    if version != 1:
        raise ValueError(f'{path}: version {version}')
    (duration,) = struct.unpack_from('<f', buf, 16)
    n_rot, n_pos, n_scl = struct.unpack_from('<3I', buf, 20)
    names, o = _names(buf, 32, b)
    rot_b = np.frombuffer(buf, '<u2', n_rot, o); o += 2 * n_rot
    pos_b = np.frombuffer(buf, '<u2', n_pos, o); o += 2 * n_pos
    scl_b = np.frombuffer(buf, '<u2', n_scl, o); o += 2 * n_scl
    o = (o + 3) & ~3
    rot = np.frombuffer(buf, '<i2', f * n_rot * 4, o).reshape(f, n_rot, 4) / 32767.0
    o += f * n_rot * 8
    o = (o + 3) & ~3
    pos = np.frombuffer(buf, '<f4', f * n_pos * 3, o).reshape(f, n_pos, 3).astype(float); o += f * n_pos * 12
    scl = np.frombuffer(buf, '<f4', f * n_scl * 3, o).reshape(f, n_scl, 3).astype(float)
    sparse = {'names': names, 'duration': float(duration), 'frames': f, 'rot_bones': rot_b, 'pos_bones': pos_b,
              'scl_bones': scl_b, 'rot': np.clip(rot, -1, 1), 'pos': pos, 'scl': scl}
    if skel is None:
        return sparse
    return densify(sparse, skel)


def densify(sparse, skel):
    idx = {n: i for i, n in enumerate(skel['names'])}
    f, b = sparse['frames'], len(skel['names'])
    rot = np.broadcast_to(skel['rest_quat'], (f, b, 4)).copy()
    pos = np.broadcast_to(skel['rest_pos'], (f, b, 3)).copy()
    scl = np.broadcast_to(skel['rest_scale'], (f, b, 3)).copy()
    for arr, bones, dst in ((sparse['rot'], sparse['rot_bones'], rot), (sparse['pos'], sparse['pos_bones'], pos),
                            (sparse['scl'], sparse['scl_bones'], scl)):
        for j, cb in enumerate(bones):
            k = idx.get(sparse['names'][cb])
            if k is not None:
                dst[:, k] = arr[:, j]
    rot /= np.linalg.norm(rot, axis=-1, keepdims=True)
    return {'names': list(skel['names']), 'duration': sparse['duration'], 'rot': rot, 'pos': pos, 'scl': scl}


def write_anim(path, clip, skel, eps=1e-5):
    """Write a dense clip; channels equal to the skeleton's rest values are left out."""
    rot, pos, scl = clip['rot'], clip['pos'], clip['scl']
    f, b = rot.shape[:2]
    if f < 2:
        raise ValueError('a clip needs at least 2 frames')
    rest_q, rest_p, rest_s = skel['rest_quat'], skel['rest_pos'], skel['rest_scale']
    rq = rot / np.linalg.norm(rot, axis=-1, keepdims=True)
    rot_b = [k for k in range(b) if np.any(1 - np.abs(np.sum(rq[:, k] * rest_q[k], -1)) > eps)]
    pos_b = [k for k in range(b) if np.any(np.abs(pos[:, k] - rest_p[k]) > eps)]
    scl_b = [k for k in range(b) if np.any(np.abs(scl[:, k] - rest_s[k]) > eps)]
    out = bytearray()
    out += b'ANIM' + struct.pack('<3If3I', 1, b, f, clip['duration'], len(rot_b), len(pos_b), len(scl_b))
    for n in clip['names']:
        e = n.encode('utf-8')
        out += struct.pack('<H', len(e)) + e
    out += b'\0' * (-len(out) % 4)
    out += np.array(rot_b + pos_b + scl_b, dtype='<u2').tobytes()
    out += b'\0' * (-len(out) % 4)
    from quat import hemisphere_continuous
    q = hemisphere_continuous(rq[:, rot_b], axis=0) if rot_b else np.zeros((f, 0, 4))
    out += np.round(np.clip(q, -1, 1) * 32767).astype('<i2').tobytes()
    out += b'\0' * (-len(out) % 4)
    out += pos[:, pos_b].astype('<f4').tobytes()
    out += scl[:, scl_b].astype('<f4').tobytes()
    open(path, 'wb').write(bytes(out))
    return len(out)
