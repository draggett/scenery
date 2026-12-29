"""On the server (~/triposg, by its .venv): a hat's pinholes closed (its shell on a fine grid, thickened and thinned again), then reduced for the
game. The felt hat: felt-7 5000 5 (seed 7, closed by 5 steps). The straw hat needed no closing: seed 42, its largest piece reduced as at the end
here. 25 Dec: kettle-hat-7 5000 3, baseball-cap-42 5000 5, flat-cap-7 5000 5 1 (its cloth so thin that a hole opened in the crown: THICK steps are added).
  python hats/reduce.py NAME FACES CLOSE [THICK]"""
import sys, numpy as np, trimesh, pymeshlab
from scipy import ndimage
from skimage import measure
n, f, c = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
m = trimesh.load(f'hats/{n}.glb', force='mesh'); print(n, 'genus', 1 - m.euler_number / 2, 'watertight', m.is_watertight)
h = 0.0075; lo = m.bounds[0] - 0.12; N = np.ceil((m.bounds[1] - lo + 0.12) / h).astype(int); G = np.zeros(N, bool)
P = np.concatenate([m.vertices, m.triangles_center]); I = np.round((P - lo) / h).astype(int); G[tuple(I.T)] = 1
s = ndimage.generate_binary_structure(3, 1); G = ndimage.binary_closing(G, s, iterations=c); G = ndimage.binary_dilation(G, s, iterations=int(sys.argv[4])) if len(sys.argv) > 4 else G; l, k = ndimage.label(G); G = l == np.bincount(l.ravel())[1:].argmax() + 1
d = ndimage.gaussian_filter(np.where(G, -ndimage.distance_transform_edt(G) + .5, ndimage.distance_transform_edt(~G) - .5), 1.8 if len(sys.argv) > 4 else 0.8)
v, t, _, _ = measure.marching_cubes(d, 0.0); q = trimesh.Trimesh(v * h + lo, t[:, ::-1]); q = max(q.split(only_watertight=False), key=lambda a: len(a.faces))
if q.volume < 0: q.invert()
print('closed: genus', 1 - q.euler_number / 2, len(q.faces)); q.export(f'hats/{n}-c.ply')
ms = pymeshlab.MeshSet(); ms.load_new_mesh(f'hats/{n}-c.ply')
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=f, preservenormal=True, preservetopology=True, qualitythr=0.4, optimalplacement=True)
ms.save_current_mesh(f'hats/{n}-closed.obj', save_vertex_normal=False); print(ms.current_mesh().face_number())
