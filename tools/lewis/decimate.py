"""On the server, in ~/triposg: each TripoSG piece (out/lewis-NAME.glb, made by run_locked.sh from its cut-out, seed 42, 50 steps,
guidance 7) reduced by pymeshlab quadric decimation to the given face counts, as lewis/NAME-FACES.obj.
  .venv/bin/python lewis/decimate.py 1500 king queen bishop knight rook pawn"""
import sys, pymeshlab, trimesh
for n in sys.argv[2:]:
    for f in sys.argv[1].split(','):
        src = f'out/lewis-{n}.glb'; m = trimesh.load(src, force='mesh'); m.export(f'/tmp/lw-{n}.ply')
        ms = pymeshlab.MeshSet(); ms.load_new_mesh(f'/tmp/lw-{n}.ply')
        ms.meshing_remove_duplicate_vertices(); ms.meshing_remove_unreferenced_vertices()
        ms.meshing_decimation_quadric_edge_collapse(targetfacenum=int(f), preservenormal=True, preservetopology=True, qualitythr=0.4, optimalplacement=True, planarquadric=True)
        ms.save_current_mesh(f'lewis/{n}-{f}.obj', save_vertex_normal=False)
        print(n, f, ms.current_mesh().face_number())
