"""Rocketbox's animations for the pose tool's clip library (Dave, 16 Dec: "I would like to include a broad range of
clips"; "What about the RocketBox clips?"), all but the 12 the castle already has in data/clips (MIT, data/clips/LICENSE-rocketbox.md).
Two steps: the FBX files read in Blender (../head/py/body_export.py, not changed) into a folder aside, part by part so
several can run at once; then made small and put in data/clips/library by plain Python:

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/export_library.py -- RAW PART OF
    (the same with "rests" after OF)
    python3 tools/export_library.py RAW

Small: the rotations, and of the positions only the hips' (the other bones keep their length: each figure's own),
at 30 frames a second, or 15 when over 6 s long.  Root: in place where Rocketbox has it so ("static"), else moving
("xy", "xyz"); walks and runs have their steady travel taken out, as ours do (py/retarget_walks.py): speed kept in speeds.json.
"""
import glob, json, os, re, sys
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); ANIM = os.path.dirname(HERE)
while not os.path.exists(os.path.join(ANIM, 'head', 'py', 'body_export.py')) and os.path.dirname(ANIM) != ANIM: ANIM = os.path.dirname(ANIM)
SETS = [os.path.join(ANIM, 'head', 'data', 'avatars', 'rocketbox', 'Assets', 'Animations', 'all_animations_max_motextr_' + k) for k in ('static', 'xy', 'xyz')]
HAVE = re.compile(r'[fm]_(crouch_(in|idle|gestic|out)|work_(table|mid)|drink_(drinking|idle)|documents_take|knock_door|try_door_(in|out)wards)$')
BODY = re.compile(r'Bip01 (Pelvis|Spine\d?|Neck|Head|[LR] (Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe0|Finger\d+))$')
SKIP = re.compile(r'sexy|extremefemale')
ALIAS = {'f_hold_bag_idle_01': 'f_hold_bag_idle'}       # (the men's has no number)
name_out = lambda n: ALIAS.get(n, re.sub(r'[ -]', '_', n))


def wanted():
    out = {}
    for d in SETS:
        for p in sorted(glob.glob(os.path.join(d, '*.max.fbx'))):
            n = os.path.basename(p)[:-8]
            if not HAVE.match(n) and not SKIP.search(n): out.setdefault(n, d)
    return sorted(out.items())


def read(raw, part, of):
    sys.path.insert(0, os.path.join(ANIM, 'head', 'py'))
    import body_export
    body_export.OUT = raw
    for n, d in wanted()[part::of]:
        if os.path.exists(os.path.join(raw, 'clips', name_out(n) + '.anim.bin')): continue
        body_export.CLIPS = d
        try: body_export.reset(); body_export.export_clip(n, name_out(n))
        except Exception as e: print(f'FAILED {n}: {e}', flush=True)


def rests(raw, part, of):
    """What a joint that never moves stands at: the reader leaves out what stays at the file's own rest pose, and that is not
    the figures' (a seated clip's is seated). RAW/rests/NAME.json: { bone: [x, y, z, w] }, in its parent's frame as the clips are."""
    sys.path.insert(0, os.path.join(ANIM, 'head', 'py'))
    import body_export as X
    os.makedirs(os.path.join(raw, 'rests'), exist_ok=True)
    for n, d in wanted()[part::of]:
        o = os.path.join(raw, 'rests', name_out(n) + '.json')
        if os.path.exists(o): continue
        try:
            arm, _ = X.import_fbx(os.path.join(d, n + '.max.fbx')); out = {}; world = X.AVATAR_WORLD_MALE if n.startswith('m_') else X.AVATAR_WORLD
            for b in arm.data.bones: out[b.name] = [float(v) for v in X.trs(world.inverted() @ arm.matrix_world @ b.matrix_local if b.parent is None else b.parent.matrix_local.inverted() @ b.matrix_local)[1]]
            json.dump(out, open(o, 'w'))
        except Exception as e: print(f'FAILED {n}: {e}', flush=True)


def small(raw):
    sys.path.insert(0, os.path.join(ANIM, 'py'))
    import numpy as np
    from anim_io import read_anim, write_anim
    out = os.path.join(HERE, 'data', 'clips', 'library'); os.makedirs(out, exist_ok=True); total, speeds = 0, {}
    for n, d in wanted():
        n = name_out(n); src = os.path.join(raw, 'clips', n + '.anim.bin')
        if not os.path.exists(src): print('missing', n); continue
        c = read_anim(src); F = c['frames']; step = 2 if c['duration'] > 6 and F % 2 else 1
        if c['duration'] > 6 and not F % 2: F -= 1; step = 2          # (an odd count, so that the last frame stays the last)
        rot = c['rot'][:F:step]; f = len(rot); dur = c['duration'] * (F - 1) / (c['frames'] - 1)
        with open(os.path.join(raw, 'rests', n + '.json')) as fh: own = json.load(fh)
        has = {c['names'][i]: rot[:, k] for k, i in enumerate(c['rot_bones'])}
        names = [b for b in c['names'] if not b.endswith('Nub') and (b in has or BODY.match(b))]       # (a face that never moves: the figure's own)
        rot = np.stack([has[b] if b in has else np.tile(own[b], (f, 1)) for b in names], 1)
        B = len(names); at = list(c['pos_bones']).index(c['names'].index('Bip01 Pelvis')); p = c['pos'][:F:step][:, at].copy()
        if re.search(r'_(walk|run)_(?!start|stop|to)', n) or re.search(r'_(walk|run)_neutral$', n):
            # the travel is over the floor: the two axes it moves along (the file's own z is up)
            t = np.linspace(0, 1, f)[:, None]; go = p[-1] - p[0]; go[2] = 0; p -= t * go; speeds[n] = round(float(np.hypot(go[0], go[1]) / 100 / dur), 4)   # (the file is in centimetres)
        pos = np.zeros((f, B, 3)); pos[:, names.index('Bip01 Pelvis')] = p
        rest = dict(rest_quat=np.zeros((B, 4)), rest_pos=np.zeros((B, 3)), rest_scale=np.ones((B, 3)))   # (all rotations written)
        total += write_anim(os.path.join(out, n + '.anim.bin'), dict(names=names, duration=dur, rot=rot, pos=pos, scl=np.ones((f, B, 3))), rest)
    json.dump(speeds, open(os.path.join(raw, 'speeds.json'), 'w'), indent=1); print(f'{total / 1e6:.1f} MB in {out}')


if __name__ == '__main__':
    if '--' in sys.argv: a = sys.argv[sys.argv.index('--') + 1:]; (rests if 'rests' in a else read)(a[0], int(a[1]), int(a[2]))
    else: small(sys.argv[1])
