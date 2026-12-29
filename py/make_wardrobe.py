#!/usr/bin/env python3
"""The wardrobe's room (scenes/wardrobe): a round floor and a plain wall behind, for the player's page where one dresses one's avatar with
no world loaded (Dave, 25 Dec: "I want to avoid the page using excess memory").

    python3 py/make_wardrobe.py        writes scenes/wardrobe/room.glb; numpy and the standard library only; everything generated (CC0)
"""
import json, math, os, struct
import numpy as np

N, R, H = 48, 4.6, 5.0
floor, wall, base = (0.30, 0.27, 0.24), (0.30, 0.33, 0.37), (0.22, 0.20, 0.18)
P, C, I = [], [], []


def quad(p, c):
    k = len(P); P.extend(p); C.extend([list(x) + [1.0] for x in c]); I.extend([k, k + 1, k + 2, k, k + 2, k + 3])


for i in range(N):
    a, b = (2 * math.pi * k / N for k in (i, i + 1)); A, B = ((math.sin(t), math.cos(t)) for t in (a, b))
    for r0, r1 in ((0.0, 1.2), (1.2, R)):       # (seen from above; a little darker toward the wall)
        d0, d1 = (tuple(v * (1 - 0.35 * r / R) for v in floor) for r in (r0, r1))
        quad([[A[0] * r0, 0, A[1] * r0], [A[0] * r1, 0, A[1] * r1], [B[0] * r1, 0, B[1] * r1], [B[0] * r0, 0, B[1] * r0]], [d0, d1, d1, d0])
    for y0, y1, c0, c1 in ((0.0, 0.12, base, base), (0.12, H, tuple(0.8 * v for v in wall), wall)):   # (seen from within)
        quad([[B[0] * R, y0, B[1] * R], [A[0] * R, y0, A[1] * R], [A[0] * R, y1, A[1] * R], [B[0] * R, y1, B[1] * R]], [c0, c0, c1, c1])
P, C, I = np.array(P, np.float32), np.array(C, np.float32), np.array(I, np.uint32)
K = np.where((np.arange(len(P)) // 4 % 4 < 2)[:, None], [0, 1, 0], -P * [1, 0, 1]); K = (K / np.linalg.norm(K, axis=1)[:, None].clip(1e-9)).astype(np.float32)   # (round, not in facets)
parts = [P.tobytes(), C.tobytes(), I.tobytes(), K.tobytes()]; views, at = [], 0
for q, t in zip(parts, (34962, 34962, 34963, 34962)): views.append(dict(buffer=0, byteOffset=at, byteLength=len(q), target=t)); at += len(q)
doc = dict(asset=dict(version='2.0', generator='scenery/py/make_wardrobe.py', copyright='CC0 (procedural)'), extensionsUsed=['OMI_spawn_point'], scene=0,
           scenes=[dict(nodes=[0, 1])], nodes=[dict(name='room', mesh=0), dict(name='spawn_middle', translation=[0, 0, 0], extensions=dict(OMI_spawn_point=dict(title='middle')))],
           meshes=[dict(primitives=[dict(attributes=dict(POSITION=0, COLOR_0=1, NORMAL=3), indices=2, material=0)])],
           materials=[dict(name='painted', pbrMetallicRoughness=dict(baseColorFactor=[1, 1, 1, 1], metallicFactor=0, roughnessFactor=0.95))],
           accessors=[dict(bufferView=0, componentType=5126, count=len(P), type='VEC3', min=P.min(0).tolist(), max=P.max(0).tolist()),
                      dict(bufferView=1, componentType=5126, count=len(C), type='VEC4'), dict(bufferView=2, componentType=5125, count=len(I), type='SCALAR'),
                      dict(bufferView=3, componentType=5126, count=len(K), type='VEC3')],
           bufferViews=views, buffers=[dict(byteLength=at)])
js = json.dumps(doc, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); b = b''.join(parts)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scenes', 'wardrobe', 'room.glb'); os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 20 + len(js) + 8 + len(b)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(b), 0x004E4942) + b)
print(f'room.glb: {os.path.getsize(out) / 1024:.0f} KB, {len(I) // 3} triangles')
