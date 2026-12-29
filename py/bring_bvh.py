#!/usr/bin/env python3
"""A recorded movement (BVH) brought onto our figures: one clip for the women's skeleton, one for the men's. Numpy only; seconds.

    python3 -B py/bring_bvh.py wave.bvh --id my_wave [--start 1.5 --end 4] [--in-place] [--up z] [--calibrate walk.bvh ...]
        -> data/clips/library/{f,m}_my_wave.anim.bin, which the pages play as lib_my_wave
    python3 -B py/bring_bvh.py --style Neutral Proud
        -> 100STYLE's forward walks and standing, for py/retarget_walks.py and tools/library_walks.py: external/canonical/100style/<Style>/
           (the dataset unpacked in external/100STYLE: https://zenodo.org/records/8127870, CC BY 4.0)

The joints are found by their names; it says which it found. A hand or foot turned wrongly: give --calibrate an ordinary walk by the same person.
Use only recordings whose licence allows changed copies to be passed on, and write the credit into data/clips/catalogue.json (docs/making-figures.md).
"""
import argparse
import csv
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, 'py', 'figures'))
import retarget_bodies as RB  # noqa: E402
from anim_io import read_anim, write_anim  # noqa: E402
from convert_bvh import calibrate_rolls, read_canonical  # noqa: E402
from retarget import Rig, canonical_skeleton  # noqa: E402

STYLE, CANON = os.path.join(HERE, 'external', '100STYLE'), os.path.join(HERE, 'external', 'canonical', '100style')


def styles(names):
    with open(os.path.join(STYLE, 'Frame_Cuts.csv'), encoding='utf-8', errors='replace') as fh:
        cuts = {r['STYLE_NAME'].strip(): r for r in csv.DictReader(fh)}
    roll = calibrate_rolls([os.path.join(STYLE, 'Neutral', f'Neutral_{g}.bvh') for g in ('FW', 'SW', 'ID')])
    for s in names:
        os.makedirs(os.path.join(CANON, s), exist_ok=True)
        for g in ('FW', 'ID'):
            src = os.path.join(STYLE, s, f'{s}_{g}.bvh')
            if not os.path.exists(src): print(f'{s}: no {g}'); continue
            try: a, b = int(cuts[s][f'{g}_START']) / 60, int(cuts[s][f'{g}_STOP']) / 60       # (frames, at 60 a second)
            except (KeyError, ValueError, TypeError): a, b = 0.0, None
            c = read_canonical(src, start=a, end=b, roll=roll)
            write_anim(os.path.join(CANON, s, f'{s}_{g}.anim.bin'), c, canonical_skeleton()); print(f'{s}_{g}: {c["duration"]:.1f} s')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('bvh', nargs='?'); ap.add_argument('--id'); ap.add_argument('--style', nargs='+')
    ap.add_argument('--start', type=float, default=0.0); ap.add_argument('--end', type=float); ap.add_argument('--fps', type=float, default=30.0)
    ap.add_argument('--in-place', action='store_true', help='the hips kept over the start'); ap.add_argument('--up', choices=['y', 'z'], default='y')
    ap.add_argument('--calibrate', nargs='+'); ap.add_argument('--out', default=os.path.join(HERE, 'data', 'clips', 'library'))
    a = ap.parse_args()
    if a.style: return styles(a.style)
    if not a.bvh or not a.id: ap.error('a BVH file and --id, or --style')
    c = read_canonical(a.bvh, a.fps, a.start, a.end, calibrate_rolls(a.calibrate, up=a.up) if a.calibrate else None, up=a.up, say=True)
    if a.in_place: c['pos'][:, 0, [0, 2]] = 0.0
    os.makedirs(a.out, exist_ok=True)
    for k, (body, calib) in RB.TARGETS.items():
        sk = RB.read_mesh_skeleton(os.path.join(RB.BODIES, f'{body}.mesh.bin')); rig = Rig(sk)
        rig.calibrate([read_anim(os.path.join(RB.OUT, f'{calib}.anim.bin'), sk)])
        f = os.path.join(a.out, f'{k}_{a.id}.anim.bin'); n = write_anim(f, RB.from_canonical(rig, c), sk)
        print(f'{os.path.relpath(f, HERE)}: {c["duration"]:.1f} s, {n / 1024:.0f} KB')


if __name__ == '__main__':
    main()
