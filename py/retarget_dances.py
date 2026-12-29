#!/usr/bin/env python3
"""Dance clips for the Rocketbox bodies from the CMU Graphics Lab Motion Capture Database (free to use and to change; not to be resold by itself).

    python3 -B py/retarget_dances.py            # reads external/cmu/<subject>.asf and <subject>_<trial>.amc (http://mocap.cs.cmu.edu)

Each dance: a stretch that loops, its drift across the floor taken out, the lowest foot on the floor, the wrists within a body\'s reach, facing +z at the start;
then onto the women\'s and the men\'s skeletons (py/figures/). Writes data/clips/{f,m}_dance_<id>.anim.bin and data/clips/dances.json.
py/retarget_actions.py takes its reader and its joints from here.
"""
import argparse
import json
import os
import re
import sys

sys.dont_write_bytecode = True
import numpy as np  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'figures'))
import retarget_bodies as RB  # noqa: E402
import quat as Q  # noqa: E402
from anim_io import read_anim, write_anim  # noqa: E402
from retarget import Rig, canonical_skeleton, fk, CANON_NAMES, CANON_OFFSET, T_POSE  # noqa: E402
from convert_bvh import resample  # noqa: E402

OUT = os.path.join(HERE, '..', 'data', 'clips')
CMU = os.path.join(HERE, '..', 'external', 'cmu')
FPS = 30.0
N_IDX = {n: i for i, n in enumerate(CANON_NAMES)}

CMU_CREDIT = 'CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu)'

# id, label, source, start and end (s) of the stretch to search for a loop in
DANCES = [
    # (CMU's Charleston takes are 3.7-4.6 s each, too short a loop (Dave, 5 Dec): four of them joined, ~15 s;
    # start and end trims (s) per take)
    ('cmu_charleston', 'dance: Charleston (CMU 93/04, 05, 08, 03)',
     ('cmu_chain', '93', [('04', 0.0, None), ('05', 0.1, None), ('08', 0.0, None), ('03', 0.25, None)], 120.0), 0.0, None),
    ('cmu_salsa', 'dance: salsa steps (CMU 60/01)', ('cmu', '60', '01', 60.0), 2.0, 30.0),
]

# CMU bone → canonical joint (the bone's rotation turns it about its first joint)
CMU_MAP = {'root': 'hips', 'lowerback': 'spine', 'upperback': 'spine1', 'thorax': 'spine2', 'lowerneck': 'neck',
           'head': 'head', 'lclavicle': 'shoulder_l', 'lhumerus': 'upperarm_l', 'lradius': 'forearm_l',
           'lhand': 'hand_l', 'rclavicle': 'shoulder_r', 'rhumerus': 'upperarm_r', 'rradius': 'forearm_r',
           'rhand': 'hand_r', 'lfemur': 'thigh_l', 'ltibia': 'calf_l', 'lfoot': 'foot_l', 'ltoes': 'toe_l',
           'rfemur': 'thigh_r', 'rtibia': 'calf_r', 'rfoot': 'foot_r', 'rtoes': 'toe_r'}


# ── reading the sources ─────────────────────────────────────────────────────────────────────

def read_asf(path):
    txt = open(path).read()
    bones = {'root': {'dir': np.zeros(3), 'len': 0.0, 'C': np.eye(3), 'dof': ['rx', 'ry', 'rz']}}
    for blk in re.findall(r'begin(.*?)end', txt.split(':bonedata')[1].split(':hierarchy')[0], re.S):
        name = re.search(r'name\s+(\S+)', blk).group(1)
        dirn = np.array([float(x) for x in re.search(r'direction\s+(\S+)\s+(\S+)\s+(\S+)', blk).groups()])
        ln = float(re.search(r'length\s+(\S+)', blk).group(1))
        ax = re.search(r'axis\s+(\S+)\s+(\S+)\s+(\S+)\s+(\w+)', blk)
        C = Q.to_matrix(Q.from_euler(np.array([float(x) for x in ax.groups()[:3]])[::-1], ax.group(4)[::-1]))
        dm = re.search(r'dof\s+([^\n]+)', blk)
        bones[name] = {'dir': dirn, 'len': ln, 'C': C, 'dof': dm.group(1).split() if dm else []}
    parent = {}
    for line in txt.split(':hierarchy')[1].split('begin')[1].split('end')[0].strip().splitlines():
        p, *cs = line.split()
        for c in cs:
            parent[c] = p
    return bones, parent


def read_cmu(subject, trial, fps):
    """World rotations (deltas from the ASF rest pose) of the mapped bones, and the root position."""
    bones, parent = read_asf(os.path.join(CMU, f'{subject}.asf'))
    frames, cur = [], None
    for line in open(os.path.join(CMU, f'{subject}_{trial}.amc')):
        s = line.split()
        if not s or s[0].startswith(('#', ':')):
            continue
        if len(s) == 1 and s[0].isdigit():
            cur = {}
            frames.append(cur)
        elif cur is not None:
            cur[s[0]] = [float(x) for x in s[1:]]
    f = len(frames)
    order = ['root']
    while len(order) < len(bones):
        order += [b for b in bones if b not in order and parent.get(b) in order]
    world = {}
    for b in order:
        if b == 'root':
            vals = np.array([fr['root'][3:6] for fr in frames])
            loc = Q.to_matrix(Q.from_euler(vals[:, ::-1], 'ZYX'))        # R = Rz Ry Rx
            world[b] = loc
            continue
        B = bones[b]
        ang = np.zeros((f, 3))
        for k, d in enumerate(B['dof']):
            ang[:, 'xyz'.index(d[1])] = [fr.get(b, [0] * 3)[k] for fr in frames]
        M = Q.to_matrix(Q.from_euler(ang[:, ::-1], 'ZYX'))
        loc = B['C'] @ M @ B['C'].T
        world[b] = world[parent[b]] @ loc
    root = np.array([fr['root'][:3] for fr in frames])
    leg = bones['lfemur']['len'] + bones['ltibia']['len']
    # world rotations → canonical: turn each rest bone onto its canonical T-pose direction
    rotw = np.tile([0.0, 0, 0, 1], (f, len(CANON_NAMES), 1))
    for b, j in CMU_MAP.items():
        wq = Q.from_matrix(world[b])
        corr = np.array([0.0, 0, 0, 1])
        if j in T_POSE and bones[b]['len'] > 0:
            corr = Q.between(bones[b]['dir'], T_POSE[j][1])
        rotw[:, CANON_NAMES.index(j)] = Q.mul(wq, Q.conj(corr)[None])
    # canonical local rotations from the world ones
    par = canonical_skeleton()['parents']
    rot = rotw.copy()
    for i in range(1, len(CANON_NAMES)):
        rot[:, i] = Q.mul(Q.conj(rotw[:, par[i]]), rotw[:, i])
    return {'rot': Q.normalize(rot), 'root': root * (0.85 / leg), 'fps': fps}


# ── making a looping, grounded canonical clip ───────────────────────────────────────────────

def canonical(src, start=0.0, end=None):
    f = src['rot'].shape[0]
    pos = np.broadcast_to(CANON_OFFSET, (f, len(CANON_NAMES), 3)).copy()
    r = src['root']
    pos[:, 0] = [0, 0.95, 0] + (r - r[0]) * [1, 1, 1]
    c = {'names': list(CANON_NAMES), 'duration': (f - 1) / src['fps'], 'rot': src['rot'],
         'pos': pos, 'scl': np.ones((f, len(CANON_NAMES), 3))}
    return resample(c, FPS, start, end)


def heading(q):
    f = Q.apply(q, np.array([0.0, 0.0, 1.0]))
    return np.arctan2(f[..., 0], f[..., 2])


def turn(c, ang, about):
    """c turned by ang (radians, per frame or one) about +y through the point about (x, z) of the hips."""
    ang = np.broadcast_to(np.asarray(ang, dtype=float), c['rot'].shape[:1])
    q = Q.from_axis_angle(np.broadcast_to([0.0, 1.0, 0.0], ang.shape + (3,)), ang)
    rot, pos = c['rot'].copy(), c['pos'].copy()
    rot[:, 0] = Q.mul(q, rot[:, 0])
    p = pos[:, 0] - [about[0], 0, about[1]]
    pos[:, 0] = Q.apply(q, p * [1, 0, 1]) + [about[0], 0, about[1]] + p * [0, 1, 0]
    return {**c, 'rot': rot, 'pos': pos}


def chain(parts, xfade=0.4):
    """Takes joined one after another: each turned and moved to carry on from where the last ended (its
    hips' heading and place), the join cross-faded over xfade s; then the heading the whole has turned
    through, end against start, spread over it, so it can loop (Charleston: Dave, 5 Dec)."""
    out = parts[0]
    n = int(xfade * FPS)
    for c in parts[1:]:
        c = turn(c, heading(out['rot'][-n, 0]) - heading(c['rot'][0, 0]), c['pos'][0, 0, [0, 2]])
        c['pos'][:, 0] += (out['pos'][-n, 0] - c['pos'][0, 0]) * [1, 0, 1]
        a = (np.arange(n) + 1)[:, None, None] / (n + 1)
        tail, head = out['rot'][-n:], c['rot'][:n]
        head = head * np.sign(np.sum(head * tail, -1, keepdims=True) + 1e-12)
        mid_rot = Q.normalize(tail * (1 - a) + head * a)
        mid_pos = out['pos'][-n:] * (1 - a) + c['pos'][:n] * a
        out = {**out, 'rot': np.concatenate([out['rot'][:-n], mid_rot, c['rot'][n:]]),
               'pos': np.concatenate([out['pos'][:-n], mid_pos, c['pos'][n:]]),
               'scl': np.concatenate([out['scl'][:-n], c['scl']])}
    f = out['rot'].shape[0]
    out['duration'] = (f - 1) / FPS
    h = np.unwrap(heading(out['rot'][:, 0]))
    drift = np.angle(np.exp(1j * (h[-1] - h[0])))
    return turn(out, -drift * np.linspace(0, 1, f), out['pos'][0, 0, [0, 2]])


def make_loop(c, min_len=6.0, blend=0.4, whole_turns=False):
    """Cut where the pose comes back nearest the first frame (after min_len s); blend the end into the start.
    whole_turns: the heading the loop has turned through, past whole turns, spread over it (a dance with spins
    ends facing anywhere; blending that back in 0.4 s would be a snap turn)."""
    rot, pos = c['rot'], c['pos']
    f = rot.shape[0]
    lo = min(f - 2, int(min(min_len, 0.6 * c['duration']) * FPS))
    err = (1 - np.abs(np.einsum('fjk,jk->fj', rot[lo:, 1:], rot[0, 1:]))).sum(1)
    err += 3 * np.abs(pos[lo:, 0, 1] - pos[0, 0, 1])
    j = lo + int(np.argmin(err))
    rot, pos = rot[:j + 1].copy(), pos[:j + 1].copy()
    if whole_turns:
        h = np.unwrap(heading(rot[:, 0]))
        cut = turn({**c, 'rot': rot, 'pos': pos}, -np.angle(np.exp(1j * (h[-1] - h[0]))) * np.linspace(0, 1, j + 1), pos[0, 0, [0, 2]])
        rot, pos = cut['rot'], cut['pos']
    n = min(int(blend * FPS), j // 3)
    # take out the drift: the hips end where they started (x, z)
    t = np.linspace(0, 1, j + 1)[:, None]
    gap = (pos[-1, 0] - pos[0, 0]) * [1, 0, 1]
    pos[:, 0] -= t * gap
    for k in range(n):                       # last n frames toward the first frame's pose
        a = (k + 1) / n
        i = j - n + 1 + k
        q0 = rot[0] * np.sign(np.sum(rot[0] * rot[i], -1, keepdims=True) + 1e-12)
        rot[i] = Q.normalize(rot[i] * (1 - a) + q0 * a)
        pos[i, 0, 1] = pos[i, 0, 1] * (1 - a) + pos[0, 0, 1] * a
    return {**c, 'duration': j / FPS, 'rot': Q.normalize(rot), 'pos': pos,
            'scl': c['scl'][:j + 1]}, float(err.min())


def ground_and_face(c):
    """Face +z at the start, hips over the origin at the start, the lowest foot (most of the time) on the floor."""
    fwd = Q.apply(c['rot'][0, 0], np.array([0.0, 0.0, 1.0]))
    yaw = Q.from_axis_angle([0.0, 1.0, 0.0], -np.arctan2(fwd[0], fwd[2]))
    rot, pos = c['rot'].copy(), c['pos'].copy()
    rot[:, 0] = Q.mul(np.broadcast_to(yaw, rot[:, 0].shape), rot[:, 0])
    p = pos[:, 0] - pos[0, 0] * [1, 0, 1]
    pos[:, 0] = Q.apply(np.broadcast_to(yaw, p.shape[:-1] + (4,)), p)
    _, wp = fk(canonical_skeleton(), rot, pos, c['scl'], np.eye(4))
    feet = [CANON_NAMES.index(n) for n in ('foot_l', 'foot_r', 'toe_l', 'toe_r')]
    low = wp[:, feet, 1].min(1)
    pos[:, 0, 1] -= np.percentile(low, 20)
    return {**c, 'rot': rot, 'pos': pos}, wp


# ── wrists within a body's reach (Dave, 5 Dec: "the hands are at a peculiar angle to the wrists") ──────

# degrees: palm-ward flexion, extension, toward the thumb (radial), toward the little finger (ulnar); the hand's
# own twist; the forearm's (pronation and supination, about its own length). Palms down in the T-pose: the palm
# faces -y, the thumb +z, for both hands.
WRIST = {'flex': 70.0, 'ext': 60.0, 'radial': 20.0, 'ulnar': 35.0, 'twist': 35.0, 'forearm_twist': 70.0}


def _soft(x, lo, hi):
    """x held within [lo, hi] (degrees), easing in over the last 30% so it does not stop dead."""
    def one(x, lim):
        k = 0.7 * lim
        return np.where(x <= k, x, k + 0.3 * lim * np.tanh((x - k) / (0.3 * lim)))
    return np.where(x >= 0, one(np.maximum(x, 0), hi), -one(np.maximum(-x, 0), -lo))


def _twist(q, a):
    """q = twist * bend: the twist's angle (radians) about the unit axis a, and the bend (a swing, measured in
    the frame the twist leaves: CMU's wrist turns the hand over, then the hand bends in its own frame)."""
    v, w = q[:, :3], q[:, 3]
    ang = np.angle(np.exp(1j * 2 * np.arctan2(v @ a, w)))
    return ang, Q.mul(Q.conj(Q.from_axis_angle(np.broadcast_to(a, v.shape), ang)), q)


def limit_hands(c):
    """Each wrist bent and twisted no further than a person's can. CMU's takes have the forearm's roll
    (their wrist bone's ry) on the hand: up to 100 degrees of twist there. Half the hand's twist goes to the
    forearm (where a body turns the hand over: Rocketbox has no forearm twist bone, so it is shared), each
    twist is held within its range, and the hand's bend within flexion, extension and deviation limits."""
    rot = c['rot'].copy()
    f = rot.shape[0]
    for hand, fore, side in (('hand_l', 'forearm_l', 1.0), ('hand_r', 'forearm_r', -1.0)):
        a = np.array([side, 0.0, 0.0])
        A = np.broadcast_to(a, (f, 3))
        h, fa = N_IDX[hand], N_IDX[fore]
        tw, bend = _twist(rot[:, h], a)
        rot[:, fa] = Q.mul(rot[:, fa], Q.from_axis_angle(A, tw / 2))     # half the twist up the forearm
        ftw, fbend = _twist(rot[:, fa], a)
        ftw = np.radians(_soft(np.degrees(ftw), -WRIST['forearm_twist'], WRIST['forearm_twist']))
        rot[:, fa] = Q.mul(Q.from_axis_angle(A, ftw), fbend)
        htw = np.radians(_soft(np.degrees(tw / 2), -WRIST['twist'], WRIST['twist']))
        ap = Q.apply(bend, A)
        s = ap @ a
        flex, dev = np.degrees(np.arctan2(-ap[:, 1], s)), np.degrees(np.arctan2(ap[:, 2], s))
        # a hand held bent the whole take (salsa's left 44-71 degrees to the little finger's side, the
        # Charleston's right 27-55): the markers', not the dancer's; its middle brought to a relaxed wrist's
        flex += np.clip(np.median(flex), -20.0, 20.0) - np.median(flex)
        dev += np.clip(np.median(dev), -15.0, 5.0) - np.median(dev)
        flex = _soft(flex, -WRIST['ext'], WRIST['flex'])
        dev = _soft(dev, -WRIST['ulnar'], WRIST['radial'])
        d = A + np.tan(np.radians(flex))[:, None] * [0, -1.0, 0] + np.tan(np.radians(dev))[:, None] * [0, 0, 1.0]
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        rot[:, h] = Q.mul(Q.from_axis_angle(A, htw), Q.between(A, d))
    return {**c, 'rot': Q.normalize(rot)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    rigs = {}
    for k, (body, calib) in RB.TARGETS.items():
        sk = RB.read_mesh_skeleton(os.path.join(RB.BODIES, f'{body}.mesh.bin'))
        rig = Rig(sk)
        rig.calibrate([read_anim(os.path.join(RB.OUT, f'{calib}.anim.bin'), sk)])
        rigs[k] = (rig, sk)
    meta_path = os.path.join(OUT, 'dances.json')
    old = {c['id']: c for c in json.load(open(meta_path))['clips']} if os.path.exists(meta_path) else {}
    for cid, label, src, start, end in DANCES:
        if args.only and args.only != cid:
            continue
        if src[0] == 'cmu_chain':
            c = chain([canonical(read_cmu(src[1], t, src[3]), a, b) for t, a, b in src[2]])
            trials = ', '.join(t for t, _, _ in src[2])
            credit, url = f'{CMU_CREDIT}: subject {src[1]}, trials {trials} joined', f'http://mocap.cs.cmu.edu/search.php?subjectnumber={int(src[1])}'
        else:
            s = read_cmu(*src[1:])
            credit, url = f'{CMU_CREDIT}: subject {src[1]}, trial {src[2]}', f'http://mocap.cs.cmu.edu/search.php?subjectnumber={int(src[1])}'
        if src[0] != 'cmu_chain':
            c = canonical(s, start, end)
        # (a joined chain is cut near its end: it is long enough, and its takes are all wanted)
        c, err = make_loop(c, min_len=c['duration'] - 1.5 if src[0] == 'cmu_chain' else 6.0)
        c = limit_hands(c)
        c, wp = ground_and_face(c)
        travel = float(np.max(np.linalg.norm(c['pos'][:, 0, [0, 2]], axis=1)))
        for k, (rig, sk) in rigs.items():
            n = write_anim(os.path.join(OUT, f'{k}_dance_{cid}.anim.bin'), RB.from_canonical(rig, c), sk)
        old[f'dance_{cid}'] = {'id': f'dance_{cid}', 'label': label, 'credit': credit, 'url': url,
                    'duration': round(c['duration'], 3), 'travel': round(travel, 2)}
        print(f'{cid}: {c["duration"]:.2f} s loop (end error {err:.2f}), hips stray up to {travel:.2f} m, '
              f'hips {c["pos"][:, 0, 1].min():.2f}-{c["pos"][:, 0, 1].max():.2f} m, {n / 1024:.0f} KB')
    order = [f'dance_{d[0]}' for d in DANCES]
    clips = sorted(old.values(), key=lambda c: order.index(c['id']) if c['id'] in order else 99)
    json.dump({'clips': clips, 'credits': {'cmu': CMU_CREDIT}}, open(meta_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
