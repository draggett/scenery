#!/usr/bin/env python3
"""Walking clips for the Rocketbox bodies (PLAN.md: walking avatars; CPU only, a few seconds).

    python3 -B py/retarget_walks.py          # from the scenery folder; -B: no .pyc files next door

From each 100STYLE forward walk (CC BY 4.0; canonical clips in ../data/canonical/100style, made by
../py/convert_all.py) take a straight stretch of two to four gait cycles whose last pose matches its
first (so it loops without a jump), measure its speed, turn it to walk along +z and take the forward
progress out (the walker is moved by the scene at that speed, so the feet do not slide), then put it
on the women's and the men's Rocketbox armatures with the head project's retargeting
(../head/py/retarget_bodies.py, imported read-only). Writes data/clips/{f,m}_walk_<style>.anim.bin
and data/clips/walks.json (speeds) in this project; nothing is written next door.
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import numpy as np  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ANIM = os.path.normpath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, os.path.join(ANIM, 'head', 'py'))
import retarget_bodies as RB  # noqa: E402  (adds ../py to the path)
import quat as Q  # noqa: E402
from anim_io import read_anim, write_anim  # noqa: E402
from retarget import Rig, canonical_skeleton, CANON_NAMES, CANON_HIP_HEIGHT  # noqa: E402
from convert_bvh import resample  # noqa: E402

OUT = os.path.join(HERE, '..', 'data', 'clips')
STYLES = {'Neutral': 'neutral', 'Proud': 'proud', 'Strutting': 'strutting', 'ArmsBySide': 'arms by side'}
# Left out (Dave, 1 Dec: an arm ran through the body): ArmsBehindBack and HandsInPockets put the hands
# against the back or the hips, which these clips' performers' proportions do not match on Rocketbox
# bodies; Old has no clean loop at a walking pace.
LEGS = [CANON_NAMES.index(j) for j in ('thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r', 'upperarm_l', 'upperarm_r')]


def heading(q):
    f = Q.apply(q, np.array([0.0, 0.0, 1.0]))
    return np.arctan2(f[..., 0], f[..., 2])


def best_loop(c, fps=30.0):
    """(i, j): frames i..j, j - i in 2–4.5 s, end pose ≈ start pose, straight and steady."""
    rot, pos = c['rot'], c['pos'][:, 0]
    F = rot.shape[0]
    feat = rot[:, LEGS]                                    # F × 8 × 4 local rotations
    h = np.unwrap(heading(rot[:, 0]))
    step = np.linalg.norm(np.diff(pos[:, [0, 2]], axis=0), axis=1)
    path = np.concatenate([[0], np.cumsum(step)])
    best = (1e9, 0, 0)
    lo, hi = int(2.0 * fps), int(4.5 * fps)
    for i in range(int(fps), F - hi - 1, 3):
        js = np.arange(i + lo, i + hi)
        err = (1 - np.abs(np.einsum('jbk,bk->jb', feat[js], feat[i]))).sum(axis=1)
        disp = np.linalg.norm(pos[js][:, [0, 2]] - pos[i, [0, 2]], axis=1)
        straight = disp / np.maximum(path[js] - path[i], 1e-6)
        turn = np.abs(h[js] - h[i])
        # heading must stay steady along the whole stretch, not only at its ends
        span = np.array([np.ptp(h[i:j + 1]) for j in js])
        speed = disp / ((js - i) / fps)
        score = err * 20 + (1 - straight) * 30 + turn * 5 + span * 3 + (speed < 0.6) * 10
        k = int(np.argmin(score))
        if score[k] < best[0]:
            best = (float(score[k]), i, int(js[k]))
    return best


def make_loop(c, i, j, fps=30.0):
    rot, pos = c['rot'][i:j + 1].copy(), c['pos'][i:j + 1].copy()
    T = (j - i) / fps
    d = pos[-1, 0, [0, 2]] - pos[0, 0, [0, 2]]
    v = float(np.linalg.norm(d) / T)
    yaw = Q.from_axis_angle([0.0, 1.0, 0.0], -np.arctan2(d[0], d[1]))   # walk along +z
    rot[:, 0] = Q.mul(np.broadcast_to(yaw, rot[:, 0].shape), rot[:, 0])
    p = pos[:, 0] - pos[0, 0] * [1, 0, 1]
    p = Q.apply(np.broadcast_to(yaw, p.shape[:-1] + (4,)), p)
    t = np.arange(len(p)) / fps
    p[:, 2] -= v * t                                     # forward progress out; sway and bob stay
    p[:, 0] -= p[0, 0]
    pos[:, 0] = p
    # close the loop exactly: spread the small end mismatch of the root over the clip
    gap = pos[-1, 0] - pos[0, 0]; gap[1] = 0
    pos[:, 0] -= np.outer(t / T, gap)
    return {'names': c['names'], 'duration': T, 'rot': Q.normalize(rot), 'pos': pos, 'scl': c['scl'][i:j + 1].copy()}, v


def main():
    os.makedirs(OUT, exist_ok=True)
    rigs = {}
    for k, (body, calib) in RB.TARGETS.items():
        sk = RB.read_mesh_skeleton(os.path.join(RB.BODIES, f'{body}.mesh.bin'))
        rig = Rig(sk)
        rig.calibrate([read_anim(os.path.join(RB.OUT, f'{calib}.anim.bin'), sk)])
        rigs[k] = (rig, sk)
    canon_sk = canonical_skeleton()
    meta = {'clips': [], 'credit': '100STYLE, Mason, Starke and Komura (CC BY 4.0), retargeted by py/retarget_walks.py'}
    for style, label in STYLES.items():
        src = os.path.join(ANIM, 'data', 'canonical', '100style', style, f'{style}_FW.anim.bin')
        if not os.path.exists(src):
            print(f'{style}: no forward walk'); continue
        c = resample(read_anim(src, canon_sk), 30.0)
        score, i, j = best_loop(c)
        loop, v = make_loop(c, i, j)
        entry = {'id': f'walk_{style.lower()}', 'label': f'walking: {label}', 'duration': round(loop['duration'], 3), 'speed': {}}
        for k, (rig, sk) in rigs.items():
            write_anim(os.path.join(OUT, f'{k}_walk_{style.lower()}.anim.bin'), RB.from_canonical(rig, loop), sk)
            entry['speed'][k] = round(v * rig.hip_height / CANON_HIP_HEIGHT, 4)
        meta['clips'].append(entry)
        print(f'{style}: frames {i}-{j} ({loop["duration"]:.2f} s), score {score:.2f}, {v:.2f} m/s canonical')
    json.dump(meta, open(os.path.join(OUT, 'walks.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
