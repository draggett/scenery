"""More 100STYLE walks (CC BY 4.0) for the pose tool's clip library, made as py/retarget_walks.py makes the castle's four:
a loop of two to four steps, in place, its speed kept (Old, Penguin, Robot and Rushed left out: no clean loop).
    python3 -B tools/library_walks.py [RAW, for speeds-100style.json]"""
import json, os, sys
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); ANIM = os.path.dirname(HERE)
while not os.path.exists(os.path.join(ANIM, 'head', 'py', 'retarget_bodies.py')) and os.path.dirname(ANIM) != ANIM: ANIM = os.path.dirname(ANIM)
sys.path.insert(0, os.path.join(ANIM, 'scenery', 'py'))     # (its paths go from the main checkout)
import retarget_walks as W                                  # noqa: E402
STYLES = sys.argv[2:] or ['Angry', 'BentForward', 'BigSteps', 'Cat', 'Crouched', 'Depressed', 'Drunk', 'Elated', 'GracefulArms', 'Heavyset', 'HighKnees', 'InTheDark', 'LimpLeft', 'March', 'Monk', 'Skip', 'Stiff', 'Sweep', 'Tiptoe', 'WalkingStickRight', 'Waving', 'Zombie']
if __name__ == '__main__':
    rigs, speeds, out = {}, {}, os.path.join(HERE, 'data', 'clips', 'library'); os.makedirs(out, exist_ok=True)
    for k, (body, calib) in W.RB.TARGETS.items():
        sk = W.RB.read_mesh_skeleton(os.path.join(W.RB.BODIES, f'{body}.mesh.bin')); rig = W.Rig(sk)
        rig.calibrate([W.read_anim(os.path.join(W.RB.OUT, f'{calib}.anim.bin'), sk)]); rigs[k] = (rig, sk)
    canon = W.canonical_skeleton()
    for style in STYLES:
        src = os.path.join(W.ANIM, 'data', 'canonical', '100style', style, f'{style}_FW.anim.bin')
        if not os.path.exists(src): print(f'{style}: no forward walk'); continue
        c = W.resample(W.read_anim(src, canon), 30.0); score, i, j = W.best_loop(c); loop, v = W.make_loop(c, i, j)
        for k, (rig, sk) in rigs.items():
            W.write_anim(os.path.join(out, f'{k}_style_walk_{style.lower()}.anim.bin'), W.RB.from_canonical(rig, loop), sk)
            speeds[f'{k}_style_walk_{style.lower()}'] = round(v * rig.hip_height / W.CANON_HIP_HEIGHT, 4)
        print(f'{style}: {loop["duration"]:.2f} s, score {score:.2f}, {v:.2f} m/s')
    json.dump(speeds, open(os.path.join(sys.argv[1], 'speeds-100style.json'), 'w'), indent=1)
