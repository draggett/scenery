"""CMU's recordings from their BVH conversion by Bruce Hahne (cgspeed), whose site and CMU's allow any use (READMEFIRST.txt beside them):
external/cmu-bvh/<subject>_<trial>.bvh, 120 frames a second, a T-pose in frame 0. Used by retarget_dances.py where the .amc isn't to hand (CMU's own
site was down on 30 and 31 Dec 2026).

    python3 -B py/cmu_bvh.py FOLDER [names]     # the dances below onto our figures, as FOLDER/{f,m}_dance_cmu_<name>.anim.bin
    python3 -B py/cmu_bvh.py --park             # the park's own, into data/clips with their entries in dances.json
"""
import json, os, re
import numpy as np

JOINTS = {'hips': 'Hips', 'spine': 'LowerBack', 'spine1': 'Spine', 'spine2': 'Spine1', 'neck': 'Neck', 'head': 'Head'}


def euler(ch, v):
    """Rotation matrices from a joint's channels, in the order given (degrees)."""
    M = np.broadcast_to(np.eye(3), v.shape[:1] + (3, 3))
    for k, c in enumerate(ch):
        if not c.endswith('rotation'): continue
        a = np.radians(v[:, k]); co, si = np.cos(a), np.sin(a); R = np.zeros((len(a), 3, 3)); i = 'XYZ'.index(c[0]); j, l = (i + 1) % 3, (i + 2) % 3
        R[:, i, i] = 1; R[:, j, j] = co; R[:, l, l] = co; R[:, j, l] = -si; R[:, l, j] = si; M = M @ R
    return M


def read_bvh(path):
    """{joint: {'R': world rotations, 'p': world places}} in the file's own units, its parents, and the seconds a frame."""
    head, body = open(path, encoding='latin-1').read().split('MOTION'); names, par, off, ch, stack = [], [], [], [], []
    for l in head.splitlines():
        w = l.split()
        if not w: continue
        if w[0] in ('ROOT', 'JOINT'): names.append(w[1]); par.append(stack[-1] if stack else -1); off.append(None); ch.append([]); cur = len(names) - 1
        elif w[0] == 'End': cur = None
        elif w[0] == '{': stack.append(cur if cur is not None else -2)
        elif w[0] == '}': stack.pop()
        elif w[0] == 'OFFSET' and stack[-1] >= 0: off[stack[-1]] = np.array([float(x) for x in w[1:4]])
        elif w[0] == 'CHANNELS': ch[stack[-1]] = w[2:]
    dt = float(re.search(r'Frame Time:\s*([\d.]+)', body).group(1)); V = np.array([[float(x) for x in l.split()] for l in body.split('Frame Time:')[1].splitlines()[1:] if l.strip()])
    out, k = {}, 0
    for i, n in enumerate(names):
        c = ch[i]; v = V[:, k:k + len(c)]; k += len(c); R = euler(c, v); t = np.array(off[i]) + (v[:, :3] if len(c) == 6 else 0)
        if par[i] >= 0: P = out[names[par[i]]]; p = P['p'] + np.einsum('fij,fj->fi', P['R'], np.broadcast_to(t, (len(V), 3))); R = P['R'] @ R
        else: p = np.broadcast_to(t, (len(V), 3))
        out[n] = {'R': R, 'p': p}
    return out, dict(zip(names, par)), dt


def joint_of(canon):
    """The recording's joint for one of the canonical skeleton's."""
    if canon in JOINTS: return JOINTS[canon]
    n, s = canon.rsplit('_', 1); side = {'l': 'Left', 'r': 'Right'}[s]
    return side + {'shoulder': 'Shoulder', 'upperarm': 'Arm', 'forearm': 'ForeArm', 'hand': 'Hand', 'thigh': 'UpLeg', 'calf': 'Leg', 'foot': 'Foot', 'toe': 'ToeBase'}[n]


def canonical_bvh(path, names, parents, t_pose, Q):
    """The same as retarget_dances.read_cmu's, from a .bvh: rotations measured from the T-pose in frame 0, each bone there turned onto the canonical
    one's direction. Frame 0 itself is left out."""
    J, _, dt = read_bvh(path); f = len(J['Hips']['p']) - 1; rotw = np.tile([0.0, 0, 0, 1], (f, len(names), 1))
    at = lambda n, k=0: J[joint_of(n)]['p'][k]
    for i, n in enumerate(names):
        R = J[joint_of(n)]['R']; q = Q.from_matrix(R[1:] @ R[0].T)
        if n in t_pose:
            d = at(t_pose[n][0]) - at(n); L = np.linalg.norm(d)
            if L > 1e-6: q = Q.mul(q, Q.conj(Q.between(d / L, t_pose[n][1]))[None])
        rotw[:, i] = q
    rot = rotw.copy()
    for i in range(1, len(names)): rot[:, i] = Q.mul(Q.conj(rotw[:, parents[i]]), rotw[:, i])
    leg = np.linalg.norm(at('calf_l') - at('thigh_l')) + np.linalg.norm(at('foot_l') - at('calf_l'))
    return {'rot': Q.normalize(rot), 'root': J['Hips']['p'][1:] * (0.85 / leg), 'fps': 1 / dt}


def find_loop(R, group, min_len):
    """The two moments of a take (one person's, or a couple's together) most alike in place and in movement, at least min_len seconds apart: judged by
    where every joint is, seen from the group's own middle and the first one's heading. → (from, to, the mean gap in metres)"""
    P = [R.fk(R.canonical_skeleton(), c['rot'], c['pos'], c['scl'], np.eye(4))[1] for c in group]; mid = np.mean([p[:, 0] for p in P], 0) * [1, 0, 1]; h = -R.heading(group[0]['rot'][:, 0])
    X = np.concatenate([p - mid[:, None] for p in P], 1); co, si = np.cos(h)[:, None], np.sin(h)[:, None]
    X = np.stack([X[..., 0] * co + X[..., 2] * si, X[..., 1], -X[..., 0] * si + X[..., 2] * co], -1); V = np.gradient(X, axis=0) * 30
    F = np.concatenate([X, 0.12 * V], -1).reshape(len(X), -1).astype(np.float32); s = (F * F).sum(1); D = np.maximum(0, s[:, None] + s[None] - 2 * F @ F.T); n = int(min_len * 30)
    D[np.tril_indices(len(D), n - 1)] = np.inf; i, j = np.unravel_index(np.argmin(D), D.shape)
    return int(i), int(j), float(np.linalg.norm(X[i] - X[j], axis=-1).mean())


def loop_group(R, group, i, j, blend=0.5):
    """The take from i to j as a loop, everyone moved alike: the way the group has gone and turned, end against start, spread over it, then its last
    half second drawn into the first pose; the first one starts facing +z and the group's middle starts over the origin."""
    Q = R.Q; mid = np.mean([c['pos'][:, 0] for c in group], 0) * [1, 0, 1]; h = np.unwrap(R.heading(group[0]['rot'][:, 0])); n = j - i; t = np.linspace(0, 1, n + 1)
    turn = -h[i] - t * np.angle(np.exp(1j * (h[j] - h[i]))); q = Q.from_axis_angle(np.broadcast_to([0.0, 1.0, 0.0], (n + 1, 3)), turn); out = []
    go = Q.apply(q, mid[i:j + 1] - mid[i]); go = go - t[:, None] * go[-1]
    for c in group:
        rot, pos = c['rot'][i:j + 1].copy(), c['pos'][i:j + 1].copy(); rot[:, 0] = Q.mul(q, rot[:, 0]); pos[:, 0] = Q.apply(q, pos[:, 0] - mid[i:j + 1]) + go
        for k in range(min(int(blend * 30), n // 3)):
            m = min(int(blend * 30), n // 3); a = (k + 1) / m; a = a * a * (3 - 2 * a); f = n - m + 1 + k; q0 = rot[0] * np.sign(np.sum(rot[0] * rot[f], -1, keepdims=True) + 1e-12)
            rot[f] = Q.normalize(rot[f] * (1 - a) + q0 * a); pos[f, 0] = pos[f, 0] * (1 - a) + pos[0, 0] * a
        L = R.limit_hands({**c, 'rot': Q.normalize(rot), 'pos': pos, 'scl': c['scl'][i:j + 1], 'duration': n / 30})
        w = R.fk(R.canonical_skeleton(), L['rot'], L['pos'], L['scl'], np.eye(4))[1]; feet = [R.N_IDX[x] for x in ('foot_l', 'foot_r', 'toe_l', 'toe_r')]
        L['pos'][:, 0, 1] -= np.percentile(w[:, feet, 1].min(1), 20); out.append(L)
    return out


def level_head(R, c, want=-4.0):
    """The conversion holds heads back (0 to 25 degrees, its rest pose's, not the dancers'): the middle of the head's pitch over the take brought down to
    want degrees, half of it in the neck. A dancer who looks up now and then still does."""
    Q = R.Q; n, h = R.N_IDX['neck'], R.N_IDX['head']; W = c['rot'][:, 0]; par = R.canonical_skeleton()['parents']; chain = []; k = h
    while k > 0: chain.append(k); k = par[k]
    for k in reversed(chain): W = Q.mul(W, c['rot'][:, k])
    up = np.degrees(np.arcsin(np.clip(Q.apply(W, np.array([0.0, 0.0, 1.0]))[:, 1], -1, 1))); d = np.radians(max(0.0, np.median(up) - want)) / 2
    rot = c['rot'].copy(); q = Q.from_axis_angle(np.array([1.0, 0.0, 0.0]), d)
    for k in (n, h): rot[:, k] = Q.normalize(Q.mul(rot[:, k], np.broadcast_to(q, rot[:, k].shape)))
    return {**c, 'rot': rot}


def on_the_floor(R, c, hop=0.7):
    """For a take whose floor wanders (90_31: 20 cm up and down in the squats): the lowest each foot comes within hop seconds is the floor there."""
    w = R.fk(R.canonical_skeleton(), c['rot'], c['pos'], c['scl'], np.eye(4))[1]; low = w[:, [R.N_IDX[x] for x in ('foot_l', 'foot_r', 'toe_l', 'toe_r')], 1].min(1)
    n = int(hop * 15); P = np.pad(low, 2 * n, mode='edge'); m = np.array([P[i:i + 2 * n + 1].min() for i in range(len(P) - 2 * n)]); k = np.hanning(2 * n + 3)[1:-1]
    floor = np.convolve(m, k / k.sum(), 'valid'); pos = c['pos'].copy(); pos[:, 0, 1] -= floor[:len(pos)]; return {**c, 'pos': pos}


# name: takes (two: a couple, kept together, files ...a and ...b), frames a second (60 and 61 were taken at 60; the conversion says 120 for all), the stretch
# to look in (s), the shortest loop (s). Dave, 31 Dec: "Yes, download them"; which of these go in the park is Dave's choice.
DANCES = {
    'macarena': (['143_35'], 120, 0.5, 10.3, 8.3), 'chicken': (['18_15'], 120, 0, 12.7, 5.4), 'chickenpair': (['18_15', '19_15'], 120, 0, 12.7, 5.4),
    'twist_b': (['15_04'], 120, 133, 139, 2.5), 'twist_c': (['141_12'], 120, 0.9, 4.2, 1.5), 'cabbage': (['15_05'], 120, 117, 123.3, 4),
    'lambada': (['55_02'], 120, 0.2, 18, 6), 'whirl': (['55_01'], 120, 0.2, 15, 5), 'russian': (['90_31'], 120, 2.3, 7.3, 1.6),
    'salsa1': (['60_01', '61_01'], 60, 1.5, 35.8, 12), 'salsa8': (['60_08', '61_08'], 60, 1.5, 54, 12)}


# the ones in the park (Dave, 31 Dec: "Yes, add those"): name above, id, label
PARK = [('macarena', 'macarena', 'the Macarena (CMU 143/35)'), ('chicken', 'chicken', 'chicken dance (CMU 18/15)'), ('twist_b', 'twist', 'the Twist (CMU 15/04)'),
        ('cabbage', 'cabbage', 'Cabbage Patch (CMU 15/05)'), ('salsa8', 'couple', 'salsa in couples (CMU 60/08 and 61/08)')]


def start_apart(R, pair):
    """A couple's loop, begun where they stand most quietly face to face, about a metre apart: they walk to those places before they dance."""
    n = len(pair[0]['rot']) - 1; p = [c['pos'][:n, 0] * [1, 0, 1] for c in pair]; d = p[1] - p[0]; dist = np.linalg.norm(d, axis=1); at = np.arctan2(d[:, 0], d[:, 2])
    off = lambda a, b: np.abs(np.angle(np.exp(1j * (a - b)))); face = off(R.heading(pair[0]['rot'][:n, 0]), at) + off(R.heading(pair[1]['rot'][:n, 0]), at + np.pi)
    move = sum(np.abs(np.gradient(c['rot'][:n], axis=0)).sum((1, 2)) for c in pair); k = int(np.argmin(face + 3 * np.abs(dist - 0.95) + 0.5 * move))
    turned = lambda x: np.concatenate([x[k:n], x[:k + 1]]); return [{**c, **{f: turned(c[f]) for f in ('rot', 'pos', 'scl')}} for c in pair]


def own_place(R, c):
    """The clip begun over its own origin, facing +z, and where that is from the couple's middle: { x, z, yaw }."""
    x, z = c['pos'][0, 0, [0, 2]]; yaw = float(R.heading(c['rot'][0, 0])); t = R.turn(c, -yaw, (x, z)); t['pos'][:, 0] -= [x, 0, z]
    return t, {'x': round(float(x), 3), 'z': round(float(z), 3), 'yaw': round(yaw, 3)}


def rigs_of(R):
    rigs = {}
    for k, (body, calib) in R.RB.TARGETS.items():
        sk = R.RB.read_mesh_skeleton(os.path.join(R.RB.BODIES, f'{body}.mesh.bin')); rig = R.Rig(sk)
        rig.calibrate([R.read_anim(os.path.join(R.RB.OUT, f'{calib}.anim.bin'), sk)]); rigs[k] = (rig, sk)
    return rigs


def loops(R, name):
    """The dance's loop: one clip, or a couple's two."""
    takes, fps, a, b, least = DANCES[name]; group = []; src = os.path.join(R.ANIM, 'data', 'cmu-bvh')
    raw = [canonical_bvh(os.path.join(src, f'{t}.bvh'), R.CANON_NAMES, R.canonical_skeleton()['parents'], R.T_POSE, R.Q) for t in takes]
    for s in raw:
        c = R.canonical({**s, 'fps': fps}, a, b); c['pos'][:, 0] += (s['root'][0] - raw[0]['root'][0]) * [1, 0, 1]; c = level_head(R, c)
        group.append(on_the_floor(R, c) if name == 'russian' else c)
    n = min(len(c['rot']) for c in group); i, j, gap = find_loop(R, [{**c, **{k: c[k][:n] for k in ('rot', 'pos', 'scl')}} for c in group], least)
    print(f'{name}: {a + i / 30:.2f} to {a + j / 30:.2f} s, a loop of {(j - i) / 30:.2f} s, joined within {100 * gap:.1f} cm')
    return loop_group(R, group, i, j)


def stray(c): return round(float(np.linalg.norm(c['pos'][:, 0, [0, 2]], axis=1).max()), 2)


def main(out, names):
    import retarget_dances as R
    rigs = rigs_of(R); os.makedirs(out, exist_ok=True)
    def write(id, c):
        for k, (rig, sk) in rigs.items(): R.write_anim(os.path.join(out, f'{k}_{id}.anim.bin'), R.RB.from_canonical(rig, c), sk)
    if out != R.OUT:
        for name in names or DANCES:
            L = loops(R, name)
            for x, c in enumerate(L): write(f'dance_cmu_{name}' + ('' if len(L) == 1 else 'ab'[x]), c)
        return
    path = os.path.join(R.OUT, 'dances.json'); meta = json.load(open(path)); old = {c['id']: c for c in meta['clips']}
    for name, id, label in PARK:
        L = loops(R, name); takes = DANCES[name][0]
        if len(L) == 2: L = start_apart(R, L); reach = max(stray(c) for c in L)
        for x, c in enumerate(L):
            cid = f'dance_cmu_{id}' + ('' if len(L) == 1 else '_' + 'ab'[x]); s, t = takes[x].split('_'); more = {}
            if len(L) == 2: c, at = own_place(R, c); more = {'place': at, 'reach': reach}
            write(cid, c); old[cid] = {'id': cid, 'label': 'dance: ' + (label if len(L) == 1 else ('salsa in a couple, leading' if x == 0 else 'salsa in a couple, following') + f' (CMU {s}/{t})'),
                                       'credit': f'{R.CMU_CREDIT}: subject {s}, trial {t}', 'url': f'http://mocap.cs.cmu.edu/search.php?subjectnumber={int(s)}', 'duration': round(c['duration'], 3), 'travel': stray(c), **more}
            print('  ', cid, old[cid]['duration'], old[cid]['travel'], more)
    meta['clips'] = list(old.values()); json.dump(meta, open(path, 'w'), indent=1)


if __name__ == '__main__':
    import sys
    if len(sys.argv) < 2: sys.exit(__doc__)
    import retarget_dances
    main(retarget_dances.OUT if sys.argv[1] == '--park' else sys.argv[1], sys.argv[2:])
