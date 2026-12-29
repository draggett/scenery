"""Canonical skeleton and retargeting (PLAN.md stage 3).

Canonical skeleton: 22 joints whose rest (local and world) rotations are all identity in a
T-pose, with the figure upright (+Y), facing +Z and its left side at +X. A canonical clip's
local rotations therefore compose to world rotations Q_j(t) that are *deltas from the T-pose*.
That is what makes clips transferable:

  source → canonical:  Q_j(t) = W_src(j)(t) · T_src(j)⁻¹
  canonical → target:  W_tgt(j)(t) = Q_j(t) · T_tgt(j)

W is a bone's world rotation in the aligned frame and T its world rotation once the rest pose
is bent into the canonical T-pose ("T-posing": hips frame upright and facing +Z, spine and neck
up, arms out along ±X, legs down, feet forward; hands and head keep their angle to the forearm / neck). Target bones with no canonical joint
(twist, fingers, face) keep their rest local rotation. The root translation is stored in
canonical units: metres for a hip height of 0.95 m, relative to the rest hip position in x, z.
"""
import re
import numpy as np
import quat as Q

CANON_HIP_HEIGHT = 0.95

# name, parent, offset from parent in the canonical T-pose (metres; used for BVH output)
CANONICAL = [
    ('hips', None, (0.0, CANON_HIP_HEIGHT, 0.0)),
    ('spine', 'hips', (0.0, 0.10, 0.0)),
    ('spine1', 'spine', (0.0, 0.12, 0.0)),
    ('spine2', 'spine1', (0.0, 0.12, 0.0)),
    ('neck', 'spine2', (0.0, 0.17, 0.0)),
    ('head', 'neck', (0.0, 0.10, 0.0)),
    ('shoulder_l', 'spine2', (0.03, 0.13, 0.0)),
    ('upperarm_l', 'shoulder_l', (0.15, 0.0, 0.0)),
    ('forearm_l', 'upperarm_l', (0.28, 0.0, 0.0)),
    ('hand_l', 'forearm_l', (0.25, 0.0, 0.0)),
    ('shoulder_r', 'spine2', (-0.03, 0.13, 0.0)),
    ('upperarm_r', 'shoulder_r', (-0.15, 0.0, 0.0)),
    ('forearm_r', 'upperarm_r', (-0.28, 0.0, 0.0)),
    ('hand_r', 'forearm_r', (-0.25, 0.0, 0.0)),
    ('thigh_l', 'hips', (0.09, -0.05, 0.0)),
    ('calf_l', 'thigh_l', (0.0, -0.43, 0.0)),
    ('foot_l', 'calf_l', (0.0, -0.42, 0.0)),
    ('toe_l', 'foot_l', (0.0, -0.05, 0.13)),  # toe joint on the floor: leg length = 0.95
    ('thigh_r', 'hips', (-0.09, -0.05, 0.0)),
    ('calf_r', 'thigh_r', (0.0, -0.43, 0.0)),
    ('foot_r', 'calf_r', (0.0, -0.42, 0.0)),
    ('toe_r', 'foot_r', (0.0, -0.05, 0.13)),  # toe joint on the floor: leg length = 0.95
]
CANON_NAMES = [c[0] for c in CANONICAL]
CANON_PARENT = np.array([-1 if p is None else CANON_NAMES.index(p) for _, p, _ in CANONICAL])
CANON_OFFSET = np.array([o for _, _, o in CANONICAL], dtype=float)

UP, LEFT = np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0])
FOOT_DIR = CANON_OFFSET[CANON_NAMES.index('toe_l')] / np.linalg.norm(CANON_OFFSET[CANON_NAMES.index('toe_l')])
# T-pose: joint → (canonical child that sets the bone direction, direction).
T_POSE = {
    'spine': ('spine1', UP), 'spine1': ('spine2', UP), 'spine2': ('neck', UP), 'neck': ('head', UP),
    'shoulder_l': ('upperarm_l', LEFT), 'upperarm_l': ('forearm_l', LEFT), 'forearm_l': ('hand_l', LEFT),
    'shoulder_r': ('upperarm_r', -LEFT), 'upperarm_r': ('forearm_r', -LEFT), 'forearm_r': ('hand_r', -LEFT),
    'thigh_l': ('calf_l', -UP), 'calf_l': ('foot_l', -UP),
    'thigh_r': ('calf_r', -UP), 'calf_r': ('foot_r', -UP),
    # Feet forward and slightly down, as in CANONICAL (some rest poses, e.g. one dataset's, have the
    # foot straight along the shin; without this the retargeted foot points down).
    'foot_l': ('toe_l', FOOT_DIR), 'foot_r': ('toe_r', FOOT_DIR),
}


# Axis each joint's bone runs along in the T-pose: a roll about it is not fixed by bone
# directions alone (a straight chain, as in one dataset's folded zero pose, says nothing about it).
ROLL_AXIS = {j: d for j, (_, d) in T_POSE.items()}
ROLL_AXIS.update({'hand_l': LEFT, 'hand_r': -LEFT, 'head': UP})
# Joints whose roll calibrate() sets from the motion (mean twist against the parent → 0).
TWIST_JOINTS = ['spine', 'spine1', 'spine2', 'neck', 'head', 'shoulder_l', 'shoulder_r',
                'thigh_l', 'thigh_r', 'upperarm_l', 'upperarm_r', 'calf_l', 'calf_r',
                'forearm_l', 'forearm_r', 'hand_l', 'hand_r', 'foot_l', 'foot_r']


# Hinge joints: the parent's roll is set so the child's bend axis is anatomical. Knees bend the
# shin back (axis +X); with arms out palms down, elbows bend the forearm forward (left −Y, right +Y).
HINGES = {'thigh_l': ('calf_l', LEFT), 'thigh_r': ('calf_r', LEFT),
          'upperarm_l': ('forearm_l', -UP), 'upperarm_r': ('forearm_r', UP)}


def swing_axis(q, bone_axis, min_angle=np.radians(20)):
    """Angle-weighted mean axis of the swing part of q (twist about bone_axis removed), over
    frames bent more than min_angle; None if fewer than 20 such frames."""
    tw = Q.from_axis_angle(np.broadcast_to(bone_axis, q[..., :3].shape), twist_angles(q, bone_axis))
    sw = Q.mul(q, Q.conj(tw))
    sw = sw * np.sign(sw[..., 3:4] + 1e-12)
    ang = 2 * np.arccos(np.clip(sw[..., 3], -1, 1))
    sel = ang > min_angle
    if sel.sum() < 20:
        return None
    ax = sw[sel, :3] / (np.linalg.norm(sw[sel, :3], axis=-1, keepdims=True) + 1e-12)
    h = (ax * ang[sel, None]).sum(0)
    return h / np.linalg.norm(h)


def twist_angles(q, axis):
    """Twist (radians, wrapped to ±π) of quaternions q about a unit axis (swing–twist split)."""
    t = 2.0 * np.arctan2(q[..., :3] @ axis, q[..., 3])
    return (t + np.pi) % (2 * np.pi) - np.pi


def canonical_skeleton():
    b = len(CANONICAL)
    return {
        'names': list(CANON_NAMES), 'parents': CANON_PARENT.copy(),
        'rest_pos': CANON_OFFSET.copy(), 'rest_quat': np.tile([0.0, 0, 0, 1], (b, 1)),
        'rest_scale': np.ones((b, 3)), 'root_parent_world': np.tile(np.eye(4), (b, 1, 1)),
        'model_mat': np.eye(4),
    }


# ── bone-name mapping ─────────────────────────────────────────────────────────────────────

EXCLUDE = re.compile(r'twist|roll|end|nub|site|thumb|index|middle|ring|pinky|finger|eye|jaw|mouth|brow|lid|tongue|ik|pole|helper|hipjoint')
# Aliases per role, longest first so 'forearm' wins over 'arm' and 'upleg' over 'leg'. Sided roles
# need a left/right token, 'hips', 'neck' and 'head' must have none. Joint-style names (100STYLE:
# Collar, Shoulder, Elbow, Wrist, Hip, Knee, Ankle) name the bone that starts at that joint.
ALIASES = [
    ('upperarm', ['upperarm', 'uparm']), ('forearm', ['forearm', 'lowerarm', 'elbow']),
    ('thigh', ['upperleg', 'upleg', 'thigh']), ('calf', ['lowerleg', 'calf', 'shin', 'knee']),
    ('toe', ['toebase', 'toes', 'ball', 'toe']), ('shoulder', ['clavicle', 'shoulder', 'collar']),
    ('hand', ['hand', 'wrist']), ('foot', ['foot', 'ankle']), ('upperarm', ['arm']), ('calf', ['leg']),
    ('thigh', ['hip']),
    ('head', ['head']), ('neck', ['neck01', 'neck1', 'neck']), ('hips', ['hips', 'hip', 'pelvis']),
]
UNSIDED = ('hips', 'neck', 'head')


def _tokens(name):
    name = name.split(':')[-1].split('|')[-1]
    name = re.sub(r'([a-z0-9])([A-Z])', r'\1_\2', name)
    return [t for t in re.split(r'[^a-zA-Z0-9]+', name.lower()) if t]


def _side(tokens):
    for t in tokens:
        if t in ('l', 'left'):
            return 'l'
        if t in ('r', 'right'):
            return 'r'
    return None


def map_bones(skel):
    """Canonical joint name → bone index in skel, for the joints that can be found."""
    names, parents = skel['names'], skel['parents']
    depth = np.zeros(len(names), int)
    for i in range(len(names)):
        p = parents[i]
        while p >= 0:
            depth[i] += 1
            p = parents[p]
    cands = {}
    for i, n in enumerate(names):
        toks = _tokens(n)
        side = _side(toks)
        base = ''.join(t for t in toks if t not in ('l', 'r', 'left', 'right'))
        if EXCLUDE.search(base):
            continue
        for role, aliases in ALIASES:
            if (role in UNSIDED) != (side is None):
                continue
            if any(base.endswith(a) for a in aliases):
                key = role if role in UNSIDED else f'{role}_{side}'
                cands.setdefault(key, []).append(i)
                break
    # Also accept canonical names themselves (BVH written by write_bvh).
    for i, n in enumerate(names):
        if n in CANON_NAMES and n not in cands:
            cands[n] = [i]
    m = {k: min(v, key=lambda i: depth[i]) for k, v in cands.items()}
    # Collar → Shoulder chains (100STYLE): the inner one is the clavicle, the outer the upper arm.
    for sd in ('l', 'r'):
        sh = sorted(cands.get(f'shoulder_{sd}', []), key=lambda i: depth[i])
        if f'upperarm_{sd}' not in m and len(sh) >= 2 and parents[sh[1]] == sh[0]:
            m[f'shoulder_{sd}'], m[f'upperarm_{sd}'] = sh[0], sh[1]
    # Spine: the bones strictly between the hips and the neck.
    if 'hips' in m and 'neck' in m and not all(k in m for k in ('spine', 'spine1', 'spine2')):
        chain, p = [], parents[m['neck']]
        while p >= 0 and p != m['hips']:
            chain.append(p)
            p = parents[p]
        chain.reverse()
        if len(chain) >= 3:
            m.update(spine=chain[0], spine1=chain[len(chain) // 2], spine2=chain[-1])
        elif len(chain) == 2:
            m.update(spine=chain[0], spine2=chain[1])
        elif len(chain) == 1:
            m.update(spine2=chain[0])
    return {k: v for k, v in m.items() if k in CANON_NAMES}


# ── forward kinematics ────────────────────────────────────────────────────────────────────

def topo_order(parents):
    order, seen = [], set()

    def visit(i):
        if i in seen:
            return
        seen.add(i)
        if parents[i] >= 0:
            visit(parents[i])
        order.append(i)
    for i in range(len(parents)):
        visit(i)
    return order


def _yaw_to_canonical(skel, mapping, pre):
    """Rotation about +Y that puts the figure's left (thigh_r → thigh_l) on +X."""
    if 'thigh_l' not in mapping or 'thigh_r' not in mapping:
        return np.eye(4)
    _, pos = fk(skel, skel['rest_quat'][None], skel['rest_pos'][None], skel['rest_scale'][None], pre)
    lat = pos[0, mapping['thigh_l']] - pos[0, mapping['thigh_r']]
    # R_y(θ) maps (x, z) → (x cos θ + z sin θ, −x sin θ + z cos θ); θ = atan2(z, x) sends lat to +X.
    ang = np.arctan2(lat[2], lat[0])
    c, s = np.cos(ang), np.sin(ang)
    m = np.eye(4)
    m[0, 0], m[0, 2], m[2, 0], m[2, 2] = c, s, -s, c
    return m


def fk(skel, rot, pos, scl, pre):
    """World rotations (F,B,4) and positions (F,B,3) in the frame `pre` (4×4) maps the scene into.
    Rotations compose as quaternions, which assumes uniform scale along each chain."""
    f, b = rot.shape[:2]
    parents = skel['parents']
    mats = np.zeros((f, b, 4, 4))
    wq = np.zeros((f, b, 4))
    for i in topo_order(parents):
        local = np.zeros((f, 4, 4))
        local[:, :3, :3] = Q.to_matrix(rot[:, i]) * scl[:, i, None, :]
        local[:, :3, 3] = pos[:, i]
        local[:, 3, 3] = 1.0
        p = parents[i]
        if p >= 0:
            mats[:, i] = mats[:, p] @ local
            wq[:, i] = Q.mul(wq[:, p], rot[:, i])
        else:
            base = pre @ skel['root_parent_world'][i]
            mats[:, i] = base @ local
            wq[:, i] = Q.mul(Q.rotation_part(base)[None].repeat(f, 0), rot[:, i])
    return Q.normalize(wq), mats[:, :, :3, 3]


class Rig:
    """A skeleton prepared for retargeting: mapping, aligned frame, T-pose world rotations.

    floor: 'rest' takes the floor from the rest pose's lowest foot/toe joint (right for rigs
    whose rest pose stands on the floor, e.g. our .splat.bin files and canonical BVH);
    'motion' estimates it from the clip (2nd percentile of the lowest foot/toe joint), for
    mocap BVH whose root OFFSET has nothing to do with the floor.
    """

    def __init__(self, skel, up='y', mapping=None, floor='rest', roll=None):
        """roll: {canonical joint: radians} about ROLL_AXIS, applied in the T-pose (see calibrate)."""
        if floor not in ('rest', 'motion'):
            raise ValueError("floor must be 'rest' or 'motion'")
        self.floor_mode = floor
        self.roll = dict(roll or {})
        self.skel = skel
        self.map = mapping if mapping is not None else map_bones(skel)
        missing = [k for k in ('hips', 'thigh_l', 'thigh_r') if k not in self.map]
        if missing:
            raise ValueError(f'cannot map {missing} (bones: {skel["names"][:8]}…)')
        pre = skel['model_mat'].copy()
        if up == 'z':  # Z-up → Y-up: (x, y, z) → (x, z, −y)
            pre = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.0]]) @ pre
        self.pre = _yaw_to_canonical(skel, self.map, pre) @ pre
        self.order = topo_order(skel['parents'])
        self.eyes = self._find_eyes()
        self._tpose()
        if self.eyes and 'head' not in self.roll:
            self._face_forward()

    def _find_eyes(self):
        l = r = None
        for i, n in enumerate(self.skel['names']):
            toks = _tokens(n)
            if 'eye' in toks and not {'lid', 'brow', 'eyelid'} & set(toks):
                side = _side(toks)
                if side == 'l' and l is None:
                    l = i
                elif side == 'r' and r is None:
                    r = i
        return (l, r) if l is not None and r is not None else None

    def _face_forward(self):
        """Roll the head about the vertical so the eyes' left–right line runs along +X."""
        one = lambda a: a[None]
        _, pos = fk(self.skel, one(self.tpose_local), one(self.skel['rest_pos']), one(self.skel['rest_scale']), self.pre)
        lat = pos[0, self.eyes[0]] - pos[0, self.eyes[1]]
        self.roll['head'] = self.roll.get('head', 0.0) + float(np.arctan2(lat[2], lat[0]))
        self._tpose()

    def calibrate(self, clips, max_frames=1500, passes=2):
        """Set bone rolls from motion so that, on average, no bone is twisted against its parent.

        Needed for rest poses whose bone frames are arbitrary about the bone axis (one dataset has
        the clavicles at 179° and thighs at 170°, which tears the skin in LBS, and its knees
        bent forwards). Thighs and upper arms are set by the hinge of the knee / elbow (HINGES),
        the other joints by mean twist → 0. A rig with eyes keeps its eye-based head. Use
        ordinary motion such as walking. Returns {joint: correction in degrees} of the first pass."""
        rot = np.concatenate([c['rot'] for c in clips])
        pos = np.concatenate([c['pos'] for c in clips])
        scl = np.concatenate([c['scl'] for c in clips])
        step = max(1, rot.shape[0] // max_frames)
        sample = {'names': clips[0]['names'], 'duration': 1.0, 'rot': rot[::step], 'pos': pos[::step], 'scl': scl[::step]}
        before = None
        for _ in range(passes):
            for j in TWIST_JOINTS:
                if j not in self.map or (j == 'head' and self.eyes):
                    continue
                canon = self.to_canonical(sample)
                axis = ROLL_AXIS[j] / np.linalg.norm(ROLL_AXIS[j])
                h = None
                if j in HINGES and HINGES[j][0] in self.map:
                    child, want = HINGES[j]
                    caxis = ROLL_AXIS[child] / np.linalg.norm(ROLL_AXIS[child])
                    h = swing_axis(canon['rot'][:, CANON_NAMES.index(child)], caxis)
                if h is not None:
                    h = h - axis * np.dot(h, axis)
                    mean = float(np.arctan2(np.dot(np.cross(h, want), axis), np.dot(h, want)))
                else:
                    tw = twist_angles(canon['rot'][:, CANON_NAMES.index(j)], axis)
                    mean = float(np.arctan2(np.sin(tw).mean(), np.cos(tw).mean()))
                if before is None:
                    before = {}
                before.setdefault(j, np.degrees(mean))
                self.roll[j] = self.roll.get(j, 0.0) + mean
                self._tpose()
        return before or {}

    def _tpose(self):
        sk, m = self.skel, self.map
        local = sk['rest_quat'].copy()
        one = lambda a: a[None]
        # Hips: a full frame, since some rest poses are not upright (one dataset's lies along +X):
        # turn hips → spine to +Y and the hips' left (thigh_r → thigh_l) to +X.
        up_child = next((m[k] for k in ('spine', 'spine1', 'spine2', 'neck') if k in m), None)
        if up_child is not None:
            wq, pos = fk(sk, one(local), one(sk['rest_pos']), one(sk['rest_scale']), self.pre)
            h = m['hips']
            y = pos[0, up_child] - pos[0, h]
            x = pos[0, m['thigh_l']] - pos[0, m['thigh_r']]
            y = y / np.linalg.norm(y)
            x = x - y * np.dot(x, y)
            x = x / np.linalg.norm(x)
            cur = np.stack([x, y, np.cross(x, y)], axis=1)  # columns: current frame axes
            fix = Q.from_matrix(cur.T)                       # rotation taking them to X, Y, Z
            base = Q.rotation_part(self.pre @ sk['root_parent_world'][h])
            local[h] = Q.mul(Q.conj(base), Q.mul(fix, wq[0, h]))
        for j in CANON_NAMES:  # parents before children
            if j not in m or j == 'hips':
                continue
            b = m[j]
            child, direction = T_POSE.get(j, (None, None))
            roll = self.roll.get(j, 0.0)
            if (child is None or child not in m) and not roll:
                continue
            wq, pos = fk(sk, one(local), one(sk['rest_pos']), one(sk['rest_scale']), self.pre)
            fix = np.array([0.0, 0.0, 0.0, 1.0])
            if child is not None and child in m:
                d = pos[0, m[child]] - pos[0, b]
                if np.linalg.norm(d) > 1e-9:
                    fix = Q.between(d, direction)
            if roll:  # roll about the bone's T-pose axis (world), after the swing
                fix = Q.mul(Q.from_axis_angle(ROLL_AXIS[j], roll), fix)
            new_world = Q.mul(fix, wq[0, b])
            p = sk['parents'][b]
            parent_world = wq[0, p] if p >= 0 else Q.rotation_part(self.pre @ sk['root_parent_world'][b])
            local[b] = Q.mul(Q.conj(parent_world), new_world)
        self.tpose_local = local
        wq, pos = fk(sk, one(local), one(sk['rest_pos']), one(sk['rest_scale']), self.pre)
        self.tpose_world = wq[0]
        hips = m['hips']
        self.feet = [m[k] for k in ('foot_l', 'foot_r', 'toe_l', 'toe_r') if k in m]
        if not self.feet:
            raise ValueError('no feet mapped')
        self.rest_hips = pos[0, hips]
        self.rest_floor = pos[0, self.feet, 1].min()
        # Hip height = leg length in the T-pose (independent of where the file puts the root).
        self.hip_height = self.rest_hips[1] - self.rest_floor
        if self.hip_height <= 0:
            raise ValueError('hips at or below the feet: check `up`')

    # ── source → canonical ────────────────────────────────────────────────────────────────
    def to_canonical(self, clip):
        sk, m = self.skel, self.map
        wq, pos = fk(sk, clip['rot'], clip['pos'], clip['scl'], self.pre)
        f, nc = wq.shape[0], len(CANON_NAMES)
        world = np.zeros((f, nc, 4))
        local = np.zeros((f, nc, 4))
        for j, name in enumerate(CANON_NAMES):
            p = CANON_PARENT[j]
            if name in m:
                b = m[name]
                world[:, j] = Q.mul(wq[:, b], Q.conj(self.tpose_world[b]))
            else:  # absent joint: follows its parent (identity local)
                world[:, j] = world[:, p] if p >= 0 else np.array([0, 0, 0, 1.0])
            local[:, j] = world[:, j] if p < 0 else Q.mul(Q.conj(world[:, p]), world[:, j])
        cpos = np.broadcast_to(CANON_OFFSET, (f, nc, 3)).copy()
        floor = self.rest_floor if self.floor_mode == 'rest' else \
            np.percentile(pos[:, self.feet, 1].min(axis=1), 2)
        hips = pos[:, m['hips']] - np.array([self.rest_hips[0], floor, self.rest_hips[2]])
        cpos[:, 0] = hips * (CANON_HIP_HEIGHT / self.hip_height)
        return {'names': list(CANON_NAMES), 'duration': clip['duration'], 'rot': Q.normalize(local),
                'pos': cpos, 'scl': np.ones((f, nc, 3))}

    # ── canonical → this rig ──────────────────────────────────────────────────────────────
    def from_canonical(self, canon):
        sk, m = self.skel, self.map
        cw, _ = fk(canonical_skeleton(), canon['rot'], canon['pos'], canon['scl'], np.eye(4))
        f, b = cw.shape[0], len(sk['names'])
        rot = np.broadcast_to(sk['rest_quat'], (f, b, 4)).copy()
        pos = np.broadcast_to(sk['rest_pos'], (f, b, 3)).copy()
        scl = np.broadcast_to(sk['rest_scale'], (f, b, 3)).copy()
        world = np.zeros((f, b, 4))
        inv = {v: k for k, v in m.items()}
        for i in self.order:
            p = sk['parents'][i]
            parent_world = world[:, p] if p >= 0 else \
                np.broadcast_to(Q.rotation_part(self.pre @ sk['root_parent_world'][i]), (f, 4))
            if i in inv:
                world[:, i] = Q.mul(cw[:, CANON_NAMES.index(inv[i])], self.tpose_world[i])
                rot[:, i] = Q.mul(Q.conj(parent_world), world[:, i])
            else:
                world[:, i] = Q.mul(parent_world, rot[:, i])
        # Root translation: canonical units → this rig, then into the hip bone's parent frame.
        hips = m['hips']
        target = canon['pos'][:, 0] * (self.hip_height / CANON_HIP_HEIGHT) + \
            np.array([self.rest_hips[0], self.rest_floor, self.rest_hips[2]])
        base = self.pre @ sk['root_parent_world'][hips] if sk['parents'][hips] < 0 else None
        if base is None:
            raise ValueError('hips must be a root bone')
        h = np.concatenate([target, np.ones((f, 1))], axis=1) @ np.linalg.inv(base).T
        pos[:, hips] = h[:, :3]
        return {'names': list(sk['names']), 'duration': canon['duration'], 'rot': Q.normalize(rot), 'pos': pos, 'scl': scl}
