"""BVH recordings onto the 22-joint canonical skeleton (retarget.py). Used by py/bring_bvh.py and py/retarget_*.py; numpy only."""
import os
import sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import quat as Q
from bvh import read_bvh
from retarget import Rig, CANON_NAMES


def resample(clip, fps, start=0.0, end=None):
    """Uniformly resample a dense clip (nlerp rotations, lerp positions) over [start, end]."""
    f = clip['rot'].shape[0]
    src_dt = clip['duration'] / (f - 1)
    end = clip['duration'] if end is None else min(end, clip['duration'])
    start = max(0.0, min(start, end))
    n = max(2, int(round((end - start) * fps)) + 1)
    t = np.linspace(start, end, n)
    x = np.clip(t / src_dt, 0, f - 1)
    i0 = np.minimum(np.floor(x).astype(int), f - 2)
    a = (x - i0)[:, None, None]
    q0, q1 = clip['rot'][i0], clip['rot'][i0 + 1]
    q1 = np.where(np.sum(q0 * q1, -1, keepdims=True) < 0, -q1, q1)
    lerp = lambda arr: arr[i0] + (arr[i0 + 1] - arr[i0]) * a
    return {'names': clip['names'], 'duration': float(end - start), 'rot': Q.normalize(q0 + (q1 - q0) * a),
            'pos': lerp(clip['pos']), 'scl': lerp(clip['scl'])}


def calibrate_rolls(paths, floor='motion', up='y'):
    """How the recording's bones are rolled about their own length, from ordinary movement (walks, standing). All the files must share one skeleton."""
    loaded = [read_bvh(p, scale='auto') for p in paths]
    rig = Rig(loaded[0][0], up=up, floor=floor)
    rig.calibrate([c for _, c in loaded])
    return rig.roll


def read_canonical(path, fps=30.0, start=0.0, end=None, roll=None, floor='motion', up='y', face=True, say=False):
    """A BVH file as a canonical clip: from its start point, facing +z at first (face), the joints found by name."""
    skel, clip = read_bvh(path, scale='auto')
    rig = Rig(skel, up=up, floor=floor, roll=roll)
    if roll is None:
        rig.calibrate([clip])
    if say:
        missing = [j for j in CANON_NAMES if j not in rig.map]
        print(f'{os.path.basename(path)}: {len(skel["names"])} joints, {len(rig.map)} of 22 found' + (f'; missing {missing}' if missing else ''))
        print('  ' + ', '.join(f'{k}={skel["names"][v]}' for k, v in rig.map.items()))
    c = resample(rig.to_canonical(clip), fps, start, end)
    p = c['pos'][:, 0]
    if face:
        fwd = Q.apply(c['rot'][0, 0], np.array([0.0, 0.0, 1.0]))
        yaw = Q.from_axis_angle([0.0, 1.0, 0.0], -np.arctan2(fwd[0], fwd[2]))
        c['rot'][:, 0] = Q.mul(np.broadcast_to(yaw, c['rot'][:, 0].shape), c['rot'][:, 0])
        p[:] = Q.apply(np.broadcast_to(yaw, p.shape[:-1] + (4,)), p - p[0] * [1, 0, 1]) + p[0] * [1, 0, 1]
    p[:, [0, 2]] -= p[0, [0, 2]]
    return c
