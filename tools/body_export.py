"""More Rocketbox figures for the meetings (docs/figures-review.md, Dave 4 Dec): ../head/py/body_export.py
(read, not changed) with its output here, in data/bodies/, as this project only reads ../head.

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/body_export.py -- --avatar Male_Adult_12 [--avatar ...] [--tex 1024]

Clips are shared per armature (f_, m_) and stay in ../head/data/bodies/clips; the activities' own Rocketbox clips
(MIT; notes/mocap-clips-shortlist.md, Dave, 14 Dec: "Rocketbox first") are written here, in data/clips:

    /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/body_export.py -- --clip f_crouch_in [--clip ...]

(a clip missing from the static set, root kept in place, is taken from the xy set, root moving over the floor)
"""
import os, sys, argparse
sys.dont_write_bytecode = True                                                  # (nothing written in ../head, not even its .pyc)

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))             # scenery/
ANIM = os.path.dirname(HERE)                                                    # (the folder beside ../head; from a worktree, further up)
while not os.path.exists(os.path.join(ANIM, 'head', 'py', 'body_export.py')) and os.path.dirname(ANIM) != ANIM: ANIM = os.path.dirname(ANIM)
sys.path.insert(0, os.path.join(ANIM, 'head', 'py'))
import body_export                                                              # noqa: E402

body_export.OUT = os.path.join(HERE, 'data', 'bodies')

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--avatar', action='append', default=[])
    ap.add_argument('--tex', type=int, default=1024)
    ap.add_argument('--clip', action='append', default=[])
    a = ap.parse_args(argv)
    for n in a.avatar:
        body_export.export_avatar(n, a.tex)
        print(f'exported {n} -> {body_export.OUT}', flush=True)
    for c in a.clip:
        body_export.OUT = os.path.join(HERE, 'data')                            # (export_clip writes OUT/clips)
        static = body_export.CLIPS.replace('_xy', '_static')
        body_export.CLIPS = static if os.path.exists(os.path.join(static, f'{c}.max.fbx')) else static.replace('_static', '_xy')
        body_export.reset()
        body_export.export_clip(c)
