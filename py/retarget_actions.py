#!/usr/bin/env python3
"""Pick-up and reach clips for the activities' skills, from the CMU motion capture database (CPU only).

    python3 -B py/retarget_actions.py            # from the scenery folder; -B: no .pyc files next door
    python3 -B py/retarget_actions.py --survey   # each take, every 0.25 s: hips and hands (to choose the cuts)

Dave, 14 Dec: "Now try the CMU pick-up and reach clips" (notes/mocap-clips-shortlist.md). Takes downloaded from
mocap.cs.cmu.edu into ../data/cmu (outside this project, as the dances'); CMU: "may be copied, modified, or
redistributed without permission". Each clip: a stretch of one take (no loop: played once, js/avatar.js
ACTIONS), facing +z at its start, its hips kept over the start (any steps taken out across the floor, as the
activity places the visitor), the lowest foot on the floor, the wrists within a body's reach; then onto the
women's and the men's Rocketbox armatures (../head/py/retarget_bodies.py, read-only), as py/retarget_dances.py.
Writes data/clips/{f,m}_cmu_<id>.anim.bin and data/clips/actions.json (credits) here.
"""
import argparse
import json
import os
import sys

sys.dont_write_bytecode = True
import numpy as np  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import retarget_dances as D  # noqa: E402  (the CMU reader, the canonical clip, the wrists, the Rocketbox rigs)
from retarget_dances import RB, Q, fk, canonical_skeleton, CANON_NAMES, read_anim, write_anim  # noqa: E402

OUT = D.OUT
# id, label, subject, trial, fps, start s, end s (None: the whole take, for --survey)
ACTIONS = [
    # (a stretch: start, end set; None, None: surveyed only)
    ('bend_pickup', 'bending to pick something up from the floor (CMU 26/09)', '26', '09', 120.0, 0.5, 4.0),
    ('take_ahead', 'taking something from a surface in front, both hands (CMU 80/08)', '80', '08', 120.0, 1.4, 4.6),
    ('reach_low', 'reaching forward and low, one hand, the knees bent (CMU 144/24)', '144', '24', 120.0, 9.9, 11.7),
    ('reach_ahead', 'reaching forward at chest height, one hand (CMU 144/24)', '144', '24', 120.0, 11.9, 13.5),
    ('pickup', 'picking up from the floor, walking (CMU 137/27)', '137', '27', 120.0, None, None),
    ('pickup_squat', 'squat, pick up, set down, walking (CMU 69/70)', '69', '70', 120.0, None, None),
    ('pickup_lean', 'lean over, pick up, set down, walking (CMU 69/73)', '69', '73', 120.0, None, None),
    ('reach_forward', 'lean forward, reach for, both hands (CMU 15/06)', '15', '06', 120.0, None, None),
]
IDX = {n: i for i, n in enumerate(CANON_NAMES)}


# A hand whose own turn is of no use, and how it turns instead: {id: (hand, [(s from the cut's start, degrees about the forearm)])}, 0 the palm
# to the thigh as the arm hangs. bend_pickup's right hand is turned 150 to 187 degrees throughout, by its markers: about half a turn there is no
# telling which way it goes, and it spun from one limit to the other in a thirtieth of a second, six times (Dave, 25 Dec: "It would look much
# better if the right hand started with the palm facing her other hand and then smoothly rotates to the orientation in the clip at 0.69 seconds"). At
# -140 the palm went 40 degrees past facing the floor ("her right palm turns too far and should only go as far as vertically down"); -55 to -70 is straight down.
TURNS = {'bend_pickup': ('hand_r', [(0.0, 0.0), (0.69, -55.0), (2.2, -70.0), (3.2, 0.0)])}


def turned(c, hand, keys):
    """The hand's twist replaced by the keys', eased from each to the next; its bend kept."""
    rot, h, a = c['rot'].copy(), D.N_IDX[hand], np.array([1.0 if hand.endswith('_l') else -1.0, 0.0, 0.0])
    t, deg = np.arange(rot.shape[0]) / D.FPS, np.full(rot.shape[0], keys[-1][1])
    for (t0, d0), (t1, d1) in reversed(list(zip(keys, keys[1:]))):
        u = np.clip((t - t0) / (t1 - t0), 0, 1)
        deg = np.where(t < t1, d0 + (d1 - d0) * u * u * (3 - 2 * u), deg)
    _, bend = D._twist(rot[:, h], a)
    rot[:, h] = D.Q.mul(D.Q.from_axis_angle(np.broadcast_to(a, (len(t), 3)), np.radians(deg)), bend)
    return {**c, 'rot': rot}


def clip_of(subject, trial, fps, start=0.0, end=None, turn=None):
    c = D.canonical(D.read_cmu(subject, trial, fps), start or 0.0, end)
    if turn:
        c = turned(c, *turn)
    c = D.limit_hands(c)
    c, wp = D.ground_and_face(c)
    return c, wp


def survey():
    for aid, label, s, t, fps, *_ in ACTIONS:
        c, wp = clip_of(s, t, fps)
        print(f'\n{aid}: {label}, {c["duration"]:.1f} s')
        print('   t   hips(x z y)        R hand (x y z)      L hand (x y z)    (facing +z at 0; y up)')
        for k in range(0, wp.shape[0], int(D.FPS / 4)):
            h, r, l = wp[k, 0], wp[k, IDX['hand_r']], wp[k, IDX['hand_l']]
            print(f'{k / D.FPS:5.2f}  {h[0]:5.2f} {h[2]:5.2f} {h[1]:4.2f}   {r[0]:5.2f} {r[1]:4.2f} {r[2]:5.2f}   {l[0]:5.2f} {l[1]:4.2f} {l[2]:5.2f}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--survey', action='store_true')
    a = ap.parse_args()
    if a.survey:
        return survey()
    rigs = {}
    for k, (body, calib) in RB.TARGETS.items():
        sk = RB.read_mesh_skeleton(os.path.join(RB.BODIES, f'{body}.mesh.bin'))
        rig = D.Rig(sk)
        rig.calibrate([read_anim(os.path.join(RB.OUT, f'{calib}.anim.bin'), sk)])
        rigs[k] = (rig, sk)
    meta = []
    for aid, label, s, t, fps, start, end in ACTIONS:
        if start is None:
            continue
        c, wp = clip_of(s, t, fps, start, end, TURNS.get(aid))
        # the hips held over the start across the floor (the visitor stands where the activity put them)
        pos = c['pos'].copy()
        pos[:, 0, [0, 2]] = pos[0, 0, [0, 2]]
        c = {**c, 'pos': pos}
        for k, (rig, sk) in rigs.items():
            n = write_anim(os.path.join(OUT, f'{k}_cmu_{aid}.anim.bin'), RB.from_canonical(rig, c), sk)
        meta.append({'id': f'cmu_{aid}', 'label': label, 'duration': round(c['duration'], 3),
                     'credit': f'{D.CMU_CREDIT}: subject {s}, trial {t}', 'url': f'http://mocap.cs.cmu.edu/search.php?subjectnumber={int(s)}'})
        print(f'{aid}: {c["duration"]:.2f} s, {n / 1024:.0f} KB')
    json.dump({'clips': meta, 'credit': D.CMU_CREDIT}, open(os.path.join(OUT, 'actions.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
