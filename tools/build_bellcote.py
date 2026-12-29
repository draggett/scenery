"""The chapel's bell-cote and its bell, as models for js/activities/chapel-bell (Dave, 26 Dec: "chapel bells are usually in an external
tower so that the sound travels widely"): an open stone arch on the chapel's west gable, a bell on a wooden headstock in it,
with a lever for the chain that goes down through the roof to a rope.
Our own shapes; the stone is the castle's wall texture at half size. Metres, y up from the ground, z in from the wall's outer face, x along it.
  python3 tools/build_bellcote.py"""
import io, json, math, struct
import numpy as np
from PIL import Image
OUT = 'js/activities/chapel-bell/'
W, FRONT, BACK, FOOT, SILL, HALF, SPRING, EAVE, PEAK = 1.3, 0.75, -0.45, 13.7, 16.2, 0.62, 17.75, 18.15, 19.25
AXLE = (17.7, 0.15)                                       # y, z: what the bell and its headstock turn about

class Mesh:
    def __init__(s): s.p, s.n, s.uv, s.c, s.i = [], [], [], [], []
    def face(s, pts, c=(1, 1, 1), normals=None):
        P = np.array(pts, float); n = np.cross(P[1] - P[0], P[2] - P[0]); n /= np.linalg.norm(n) or 1; b = len(s.p); k = np.argmax(np.abs(n))
        for j, p in enumerate(P):
            s.p.append(p); s.n.append(n if normals is None else normals[j]); s.c.append((*c, 1))
            u, v = ((p[2], p[1]), (p[0], p[2]), (p[0], p[1]))[k]; s.uv.append((u * 0.25, -v * 0.25))   # (as the castle's walls: a tile covers 4 m)
        for j in range(1, len(P) - 1): s.i += [b, b + j, b + j + 1]
    def prism(s, prof, z0, z1, c=(1, 1, 1)):               # a convex outline in x, y (anticlockwise from the front), from z0 to z1
        s.face([(x, y, z1) for x, y in prof], c); s.face([(x, y, z0) for x, y in prof[::-1]], c)
        for (a, b), (d, e) in zip(prof, prof[1:] + prof[:1]): s.face([(a, b, z1), (a, b, z0), (d, e, z0), (d, e, z1)], c)
    def box(s, a, b, c=(1, 1, 1)): s.prism([(a[0], a[1]), (b[0], a[1]), (b[0], b[1]), (a[0], b[1])], a[2], b[2], c)
    def lathe(s, prof, y0, z0, c, sides=28):
        for (r0, a), (r1, b) in zip(prof, prof[1:]):
            l = math.hypot(r1 - r0, b - a) or 1; nr, ny = (a - b) / l, (r1 - r0) / l       # (outline from the top down on the outside)
            for k in range(sides):
                t = [2 * math.pi * (k + d) / sides for d in (0, 1)]; at = lambda r, y, q: (r * math.sin(q), y0 + y, z0 + r * math.cos(q)); N = lambda q: (nr * math.sin(q), ny, nr * math.cos(q))
                q = [(r0, a, t[0]), (r1, b, t[0]), (r1, b, t[1]), (r0, a, t[1])]
                if r0 < 1e-6: q = q[:3]
                s.face([at(*x) for x in q], c, [N(x[2]) for x in q])

def write(name, parts, picture=None):
    B, views, accs, prims, mats = bytearray(), [], [], [], []
    def add(raw, **a):
        while len(B) % 4: B.append(0)
        views.append({'buffer': 0, 'byteOffset': len(B), 'byteLength': len(raw)}); B.extend(raw)
        if a: accs.append({'bufferView': len(views) - 1, **a}); return len(accs) - 1
        return len(views) - 1
    for m, textured in parts:
        P = np.array(m.p, 'f4'); f = lambda x, t: add(np.array(x, 'f4').tobytes(), componentType=5126, count=len(x), type=t)
        at = {'POSITION': add(P.tobytes(), componentType=5126, count=len(P), type='VEC3', min=P.min(0).tolist(), max=P.max(0).tolist()), 'NORMAL': f(m.n, 'VEC3'), 'TEXCOORD_0': f(m.uv, 'VEC2'), 'COLOR_0': f(m.c, 'VEC4')}
        prims.append({'attributes': at, 'indices': add(np.array(m.i, 'u4').tobytes(), componentType=5125, count=len(m.i), type='SCALAR'), 'material': len(mats)})
        mats.append({'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], **({'baseColorTexture': {'index': 0}} if textured else {})}, 'doubleSided': False})
    doc = {'asset': {'version': '2.0', 'generator': 'tools/build_bellcote.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}], 'meshes': [{'primitives': prims}], 'materials': mats}
    if picture: doc.update(images=[{'bufferView': add(picture), 'mimeType': 'image/jpeg'}], textures=[{'source': 0}])
    while len(B) % 4: B.append(0)
    doc.update(accessors=accs, bufferViews=views, buffers=[{'byteLength': len(B)}]); j = json.dumps(doc, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(OUT + name, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(B)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(B), 0x004E4942) + B)
    print(name, sum(len(m.i) for m, _ in parts) // 3, 'triangles', (28 + len(j) + len(B)) // 1024, 'KB')

stone, slate = Mesh(), Mesh()
roof = lambda x: PEAK - abs(x) * (PEAK - EAVE) / W
stone.box((-W, FOOT, BACK), (W, SILL, FRONT))
for s in (-1, 1):
    a, b = sorted((s * W, s * HALF)); stone.prism([(a, SILL), (b, SILL), (b, roof(b)), (a, roof(a))], BACK, FRONT)
    stone.box((s * 0.85 - 0.16, FOOT - 0.35, -0.4), (s * 0.85 + 0.16, FOOT, 0)); stone.box((s * 0.85 - 0.16, FOOT - 0.62, -0.22), (s * 0.85 + 0.16, FOOT - 0.35, 0))   # (corbels under what stands out)
N = 16; arc = [(-HALF * math.cos(math.pi * k / N), SPRING + HALF * math.sin(math.pi * k / N)) for k in range(N + 1)]
for (a, b), (c, d) in zip(arc, arc[1:]):
    stone.prism([(a, b), (c, d), (c, roof(c)), (a, roof(a))], BACK, FRONT)
for s in (-1, 1):                                          # the coping: two slabs, their eaves past the wall
    q = [(0, PEAK), (s * (W + 0.14), roof(W + 0.14)), (s * (W + 0.14), roof(W + 0.14) + 0.12), (0, PEAK + 0.12)]
    slate.prism(q if s > 0 else q[::-1], BACK - 0.08, FRONT + 0.08, (0.2, 0.19, 0.18))
iron = (0.035, 0.033, 0.035); z = (FRONT + BACK) / 2
slate.box((-0.025, PEAK, z - 0.025), (0.025, PEAK + 0.75, z + 0.025), iron); slate.box((-0.18, PEAK + 0.48, z - 0.025), (0.18, PEAK + 0.53, z + 0.025), iron)
im = Image.open('scenes/castle/source/castle-wall-texture.jpeg').convert('RGB').resize((512, 512), Image.LANCZOS); o = io.BytesIO(); im.save(o, 'JPEG', quality=84)
write('bell-cote.glb', [(stone, True), (slate, False)], o.getvalue())

bell = Mesh(); y, z = AXLE
bell.box((-HALF, y - 0.09, z - 0.09), (HALF, y + 0.09, z + 0.09), (0.16, 0.1, 0.06))                                  # the headstock
bell.box((-0.27, y - 0.02, z), (-0.23, y + 0.02, z + 1.42), iron)                                                       # the lever the rope hangs from
bell.box((-0.03, y - 0.2, z - 0.03), (0.03, y - 0.09, z + 0.03), iron)
out = [(0, 0), (0.13, -0.015), (0.18, -0.06), (0.2, -0.16), (0.22, -0.32), (0.26, -0.45), (0.33, -0.55), (0.36, -0.6)]
bell.lathe(out + [(0.33, -0.6), (0.24, -0.42), (0.19, -0.2), (0.12, -0.06), (0, -0.05)], y - 0.18, z, (0.17, 0.15, 0.07))
bell.lathe([(0, -0.1), (0.015, -0.1), (0.015, -0.5), (0.05, -0.54), (0.05, -0.6), (0, -0.64)], y - 0.18, z, iron, 8)     # the clapper
write('bell.glb', [(bell, False)])
