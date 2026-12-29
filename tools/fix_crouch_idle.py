#!/usr/bin/env python3
"""The men's crouch_idle put right (Dave, 16 Dec: "Fix the crouch").

    python3 -B tools/fix_crouch_idle.py

Rocketbox's m_crouch_idle (its only version; the static set) holds the men with the left knee bent the wrong way, the foot
up beside the shoulder, though m_crouch_in, m_crouch_gestic and m_crouch_out all have the same half-kneel. The clip's own
small movement (the breathing, over its first frame) is kept, put on the half-kneel m_crouch_in ends in. The men's other two,
m_crouch_gestic and m_crouch_out, had the kneeling figure 19 cm behind where m_crouch_in leaves it (the women's meet): both
are moved on to it, so in, idle and out play through without a slide, and end standing where they began. Run once on the
exported clips (tools/body_export.py --clip m_crouch_idle ...); it refuses them already put right.
"""
import os
import sys

sys.dont_write_bytecode = True
import numpy as np  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'py'))
import retarget_dances as D  # noqa: E402  (the clip reader and writer, the men's Rocketbox skeleton)

CLIPS = os.path.join(os.path.dirname(HERE), 'data', 'clips')


def mul(a, b):
    x, y, z, w = np.moveaxis(a, -1, 0)
    X, Y, Z, W = np.moveaxis(b, -1, 0)
    return np.stack([w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z], -1)


def main():
    sk = D.RB.read_mesh_skeleton(os.path.join(D.RB.BODIES, f'{D.RB.TARGETS["m"][0]}.mesh.bin'))
    read = lambda n: D.read_anim(os.path.join(CLIPS, f'm_{n}.anim.bin'), sk)
    idle, down = read('crouch_idle'), read('crouch_in')
    base = down['rot'][-1]
    knee = sk['names'].index('Bip01 L Calf')
    off = 2 * np.degrees(np.arccos(min(1, abs(np.dot(idle['rot'][0, knee], base[knee])))))
    if off < 20:
        raise SystemExit(f'm_crouch_idle is right already (its left knee within {off:.0f} degrees of m_crouch_in)')
    moved = mul(idle['rot'][:1] * [-1, -1, -1, 1], idle['rot'])                 # each joint's turn from the first frame
    print(f'the left knee was {off:.0f} degrees out; the kept movement is at most {2 * np.degrees(np.arccos(np.abs(moved[..., 3]).clip(0, 1))).max():.1f} degrees')
    rot = mul(np.broadcast_to(base, idle['rot'].shape), moved)
    rot /= np.linalg.norm(rot, axis=-1, keepdims=True)
    pos = np.broadcast_to(down['pos'][-1], idle['pos'].shape).copy()
    pos[:, 0] += idle['pos'][:, 0] - idle['pos'][0, 0]
    D.write_anim(os.path.join(CLIPS, 'm_crouch_idle.anim.bin'), {**idle, 'rot': rot, 'pos': pos}, sk)
    for n in ('crouch_gestic', 'crouch_out'):
        c = read(n)
        c['pos'] = c['pos'].copy()
        c['pos'][:, 0] += down['pos'][-1, 0] - c['pos'][0, 0]
        D.write_anim(os.path.join(CLIPS, f'm_{n}.anim.bin'), c, sk)


if __name__ == '__main__':
    main()
