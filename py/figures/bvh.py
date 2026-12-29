"""BVH motion files ⇄ skeleton + dense clip (anim_io conventions).

Reading: joints become bones (End Sites are dropped); the rest pose is the BVH zero pose
(identity rotations, OFFSETs as rest positions). Rotation channels compose in the listed order,
R = R(ch0) · R(ch1) · R(ch2). Position channels, where present, replace the OFFSET.
`scale` converts file units to metres (e.g. 0.01 for centimetres; 'auto' guesses from the
hip height). Writing: root with 6 channels (position + ZXY rotation), other joints ZXY.
"""
import re
import numpy as np
import quat as Q


def read_bvh(path, scale='auto'):
    text = open(path, 'r', encoding='utf-8', errors='replace').read()
    head, _, motion = text.partition('MOTION')
    tokens = re.findall(r'\{|\}|[^\s{}]+', head)
    names, parents, offsets, channels = [], [], [], []
    stack, i, in_end = [], 0, 0
    while i < len(tokens):
        t = tokens[i]
        if t in ('ROOT', 'JOINT'):
            names.append(tokens[i + 1])
            parents.append(stack[-1] if stack else -1)
            offsets.append([0.0, 0.0, 0.0])
            channels.append([])
            i += 2
            continue
        if t == 'End':  # End Site { OFFSET … }: skip the block
            depth, i = 0, i + 2
            while True:
                if tokens[i] == '{':
                    depth += 1
                elif tokens[i] == '}':
                    depth -= 1
                    if depth == 0:
                        break
                i += 1
            i += 1
            continue
        if t == '{':
            stack.append(len(names) - 1)
        elif t == '}':
            stack.pop()
        elif t == 'OFFSET':
            offsets[stack[-1]] = [float(v) for v in tokens[i + 1:i + 4]]
            i += 4
            continue
        elif t == 'CHANNELS':
            n = int(tokens[i + 1])
            channels[stack[-1]] = tokens[i + 2:i + 2 + n]
            i += 2 + n
            continue
        i += 1

    lines = [l for l in motion.strip().splitlines() if l.strip()]
    n_frames = int(lines[0].split(':')[1])
    frame_time = float(lines[1].split(':')[1])
    data = np.array([[float(v) for v in l.split()] for l in lines[2:2 + n_frames]])
    b = len(names)
    offsets = np.array(offsets)
    rot = np.zeros((n_frames, b, 4))
    rot[..., 3] = 1.0
    pos = np.broadcast_to(offsets, (n_frames, b, 3)).copy()
    col = 0
    for j in range(b):
        ch = channels[j]
        rcols = [(k, c[0].upper()) for k, c in enumerate(ch) if c.lower().endswith('rotation')]
        for k, c in enumerate(ch):
            if c.lower().endswith('position'):
                pos[:, j, 'xyz'.index(c[0].lower())] = data[:, col + k]
        if rcols:
            order = ''.join(a for _, a in rcols)
            ang = data[:, [col + k for k, _ in rcols]]
            rot[:, j] = Q.from_euler(ang, order)
        col += len(ch)
    if data.shape[1] != col:
        raise ValueError(f'{path}: {data.shape[1]} values per frame, channels say {col}')

    if scale == 'auto':
        # Leg length (hip height once T-posed) assumed ≈ 0.95 m for an adult. Falls back to the
        # rest hip height above the lowest joint if the bones cannot be mapped.
        try:
            from retarget import Rig
            rest = {'names': names, 'parents': np.array(parents), 'rest_pos': offsets,
                    'rest_quat': np.tile([0, 0, 0, 1.0], (b, 1)), 'rest_scale': np.ones((b, 3)),
                    'root_parent_world': np.tile(np.eye(4), (b, 1, 1)), 'model_mat': np.eye(4)}
            scale = 0.95 / Rig(rest).hip_height
        except ValueError:
            pass
    if scale == 'auto':
        rest = {'names': names, 'parents': np.array(parents), 'rest_pos': offsets,
                'rest_quat': np.tile([0, 0, 0, 1.0], (b, 1)), 'rest_scale': np.ones((b, 3)),
                'root_parent_world': np.tile(np.eye(4), (b, 1, 1)), 'model_mat': np.eye(4)}
        from retarget import fk
        _, p = fk(rest, rest['rest_quat'][None], offsets[None], rest['rest_scale'][None], np.eye(4))
        up = 1 if np.ptp(p[0, :, 1]) >= np.ptp(p[0, :, 2]) else 2
        hip_h = p[0, 0, up] - p[0, :, up].min()
        scale = 0.95 / hip_h if hip_h > 0 else 1.0
    skel = {
        'names': names, 'parents': np.array(parents), 'rest_pos': offsets * scale,
        'rest_quat': np.tile([0, 0, 0, 1.0], (b, 1)), 'rest_scale': np.ones((b, 3)),
        'root_parent_world': np.tile(np.eye(4), (b, 1, 1)), 'model_mat': np.eye(4),
    }
    duration = frame_time * (n_frames - 1)
    clip = {'names': list(names), 'duration': duration, 'frame_time': frame_time,
            'rot': Q.normalize(rot), 'pos': pos * scale, 'scl': np.ones((n_frames, b, 3))}
    return skel, clip


def write_bvh(path, skel, clip, scale=100.0):
    """Write a clip on `skel` (rest rotations must be identity, as for the canonical skeleton)."""
    if not np.allclose(np.abs(skel['rest_quat'][:, 3]), 1.0):
        raise ValueError('write_bvh needs a skeleton with identity rest rotations')
    names, parents = skel['names'], skel['parents']
    children = {i: [j for j in range(len(names)) if parents[j] == i] for i in range(len(names))}
    out = ['HIERARCHY']

    def emit(i, depth):
        pad = '  ' * depth
        kind = 'ROOT' if parents[i] < 0 else 'JOINT'
        o = skel['rest_pos'][i] * scale
        out.append(f'{pad}{kind} {names[i]}')
        out.append(f'{pad}{{')
        out.append(f'{pad}  OFFSET {o[0]:.6f} {o[1]:.6f} {o[2]:.6f}')
        if parents[i] < 0:
            out.append(f'{pad}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation')
        else:
            out.append(f'{pad}  CHANNELS 3 Zrotation Xrotation Yrotation')
        if children[i]:
            for c in children[i]:
                emit(c, depth + 1)
        else:
            out.append(f'{pad}  End Site')
            out.append(f'{pad}  {{')
            out.append(f'{pad}    OFFSET 0.000000 {5.0 * scale / 100:.6f} 0.000000')
            out.append(f'{pad}  }}')
        out.append(f'{pad}}}')
    for r in [i for i in range(len(names)) if parents[i] < 0]:
        emit(r, 0)
    f = clip['rot'].shape[0]
    frame_time = clip['duration'] / (f - 1)
    out += ['MOTION', f'Frames: {f}', f'Frame Time: {frame_time:.8f}']
    eul = Q.to_euler_zxy(clip['rot'])  # (F, B, 3)
    order = []

    def walk(i):
        order.append(i)
        for c in children[i]:
            walk(c)
    for r in [i for i in range(len(names)) if parents[i] < 0]:
        walk(r)
    for t in range(f):
        vals = []
        for i in order:
            if parents[i] < 0:
                vals += list(clip['pos'][t, i] * scale)
            vals += list(eul[t, i])
        out.append(' '.join(f'{v:.6f}' for v in vals))
    open(path, 'w').write('\n'.join(out) + '\n')
