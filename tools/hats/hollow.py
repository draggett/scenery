"""On the server (~/triposg, by its .venv): a hat that TripoSG made as a solid plug (the beanie, the bobble hat: their pictures show no inside): set
upright by its hem, hollowed to a wall of even thickness, then reduced for the game. A bobble is left solid.
  python hats/hollow.py NAME FACES WALL BALL      (beanie-7 5000 0.05 0.3; bobble-hat-42 6000 0.05 0.4; BALL: what is narrower than this is no part of the crown)"""
import sys, numpy as np, trimesh, pymeshlab
from scipy import ndimage
from skimage import measure
n, f, wall, ball = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
m = trimesh.load(f'hats/{n}.glb', force='mesh'); P = np.concatenate([m.vertices, m.triangles_center])
for _ in range(4):                                       # (upright: a plane through the lowest places round the hem)
    th = np.arctan2(P[:, 2], P[:, 0]); k = ((th + np.pi) / (2 * np.pi) * 36).astype(int) % 36; low = np.array([P[k == i][P[k == i][:, 1].argmin()] for i in range(36)])
    a, b, c = np.linalg.lstsq(np.c_[low[:, 0], low[:, 2], np.ones(36)], low[:, 1], rcond=None)[0]; u = np.array([-a, 1, -b]) / np.sqrt(a * a + 1 + b * b); T = trimesh.geometry.align_vectors(u, [0, 1, 0])[:3, :3]; P = P @ T.T
    print('leaned', np.degrees(np.arccos(u[1])).round(2))
P -= [np.ptp(P[:, 0]) / 2 + P[:, 0].min(), 0, np.ptp(P[:, 2]) / 2 + P[:, 2].min()]
h = 0.0075; lo = P.min(0) - 0.12; N = np.ceil((P.max(0) - lo + 0.12) / h).astype(int); G = np.zeros(N, bool); G[tuple(np.round((P - lo) / h).astype(int).T)] = 1
s = ndimage.generate_binary_structure(3, 1); G = ndimage.binary_fill_holes(ndimage.binary_closing(G, s, iterations=4))
E = np.flip(np.maximum.accumulate(np.flip(G, 1), 1), 1); E = np.pad(E, ((0, 0), (80, 0), (0, 0)), mode='edge')    # (all that lies under it, and on down)
dist = lambda A: ndimage.distance_transform_edt(A) * h
C = dist(E) > ball; E &= dist(~C) < ball; inside = (dist(E) > wall)[:, 80:]
A = G & ~inside; l, k = ndimage.label(A); A = l == np.bincount(l.ravel())[1:].argmax() + 1
d = ndimage.gaussian_filter(np.where(A, -ndimage.distance_transform_edt(A) + .5, ndimage.distance_transform_edt(~A) - .5), 0.8)
v, t, _, _ = measure.marching_cubes(d, 0.0); q = trimesh.Trimesh(v * h + lo, t[:, ::-1]); q = max(q.split(only_watertight=False), key=lambda a: len(a.faces))
if q.volume < 0: q.invert()
print('hollow: genus', 1 - q.euler_number / 2, len(q.faces)); q.export(f'hats/{n}-c.ply')
ms = pymeshlab.MeshSet(); ms.load_new_mesh(f'hats/{n}-c.ply')
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=f, preservenormal=True, preservetopology=True, qualitythr=0.4, optimalplacement=True)
ms.save_current_mesh(f'hats/{n}-closed.obj', save_vertex_normal=False); print(ms.current_mesh().face_number())
