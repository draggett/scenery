#!/usr/bin/env python3
"""Write a procedural living room as glTF 2.0 binary (stage S0 of PLAN.md).

    python3 py/make_room.py [--out scenes/room]

Writes <out>/room.glb and <out>/scene.json. numpy and the standard library only; no downloads.
Everything here is generated, so the scene is ours (CC0).

Frame: y up, metres, floor at y = 0 (as docs/formats.md's display frame). The room spans
x in [-3.5, 3.5], z in [-3, 3], 2.7 m high. Walls and ceiling are single-sided, facing inward,
so an orbit camera outside sees in (a doll's house); furniture is closed boxes.

Materials: 'painted' (vertex colours, COLOR_0, linear), 'floor' (procedural wood planks),
'rug' (procedural pattern), 'lampshade' (emissive). Seats and spawn points are empty nodes with
the OMI glTF extensions OMI_seat (back, foot and knee points in the node's frame) and
OMI_spawn_point; a node's +z axis is the facing direction, as for the avatars.
"""
import argparse, json, math, os, struct, zlib
import numpy as np

# ---------------------------------------------------------------- geometry
class Builder:
    """Collects triangles per material: position, normal, uv, colour (rgba, linear)."""
    def __init__(self):
        self.groups = {}

    def g(self, mat):
        return self.groups.setdefault(mat, dict(p=[], n=[], uv=[], c=[], i=[]))

    def quad(self, mat, p0, p1, p2, p3, colour=(1, 1, 1), uv=None):
        """Quad p0 p1 p2 p3 counter-clockwise seen from the front."""
        g = self.g(mat)
        p = np.array([p0, p1, p2, p3], dtype=np.float64)
        n = np.cross(p[1] - p[0], p[3] - p[0]); n /= np.linalg.norm(n)
        base = len(g['p'])
        g['p'] += p.tolist(); g['n'] += [n.tolist()] * 4
        g['uv'] += uv if uv is not None else [[0, 0], [1, 0], [1, 1], [0, 1]]
        g['c'] += [list(colour) + [1.0]] * 4
        g['i'] += [base, base + 1, base + 2, base, base + 2, base + 3]

    def box(self, mat, lo, hi, colour, faces='xXyYzZ', uv_scale=None):
        """Axis-aligned box, outward faces. faces: subset of x X y Y z Z (min/max sides)."""
        x0, y0, z0 = lo; x1, y1, z1 = hi
        def uvq(a0, b0, a1, b1):
            if uv_scale is None: return None
            s = uv_scale
            return [[a0 / s, b0 / s], [a1 / s, b0 / s], [a1 / s, b1 / s], [a0 / s, b1 / s]]
        if 'x' in faces: self.quad(mat, (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), colour, uvq(z0, y0, z1, y1))
        if 'X' in faces: self.quad(mat, (x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), colour, uvq(z1, y0, z0, y1))
        if 'y' in faces: self.quad(mat, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), colour, uvq(x0, z0, x1, z1))
        if 'Y' in faces: self.quad(mat, (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), colour, uvq(x0, z1, x1, z0))
        if 'z' in faces: self.quad(mat, (x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), colour, uvq(x1, y0, x0, y1))
        if 'Z' in faces: self.quad(mat, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), colour, uvq(x0, y0, x1, y1))

    def wall(self, mat, axis, at, inward, span, height, holes, colour):
        """A wall plane facing `inward` (+1/-1 along axis 'x' or 'z'), with rectangular holes
        (u0, u1, v0, v1) in wall coordinates (u along the wall, v up). Split into rectangles."""
        u_lo, u_hi = span
        us = sorted({u_lo, u_hi, *[h[0] for h in holes], *[h[1] for h in holes]})
        vs = sorted({0.0, height, *[h[2] for h in holes], *[h[3] for h in holes]})
        for a, b in zip(us[:-1], us[1:]):
            for c, d in zip(vs[:-1], vs[1:]):
                mu, mv = 0.5 * (a + b), 0.5 * (c + d)
                if any(h[0] <= mu <= h[1] and h[2] <= mv <= h[3] for h in holes): continue
                self.wall_rect(mat, axis, at, inward, a, b, c, d, colour)

    def wall_rect(self, mat, axis, at, inward, a, b, c, d, colour):
        P = (lambda u, v: (at, v, u)) if axis == 'x' else (lambda u, v: (u, v, at))
        q = [P(a, c), P(b, c), P(b, d), P(a, d)]
        # front faces the room: flip winding if needed
        n = np.cross(np.subtract(q[1], q[0]), np.subtract(q[3], q[0]))
        k = 0 if axis == 'x' else 2
        if np.sign(n[k]) != inward: q = [q[1], q[0], q[3], q[2]]
        self.quad(mat, *q, colour=colour)


def srgb(h):
    """'#rrggbb' (sRGB, as a designer would pick it) -> linear rgb."""
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return tuple(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).round(5).tolist())


def build_room():
    B = Builder()
    X, Z, H = 3.5, 3.0, 2.7
    wall_c, ceil_c, trim_c = srgb('#e9e2d6'), srgb('#f4f1ea'), srgb('#cfc6b8')
    # floor (textured, uv 1 per metre) and ceiling
    B.quad('floor', (-X, 0, Z), (X, 0, Z), (X, 0, -Z), (-X, 0, -Z), uv=[[-X, Z], [X, Z], [X, -Z], [-X, -Z]])
    B.quad('painted', (-X, H, -Z), (X, H, -Z), (X, H, Z), (-X, H, Z), ceil_c)
    # walls: back (z = -Z) with two windows, left (x = -X) with one, right (x = +X) with a door,
    # front (z = +Z) plain
    win = [(-2.4, -0.9, 0.9, 2.2), (0.9, 2.4, 0.9, 2.2)]
    B.wall('painted', 'z', -Z, +1, (-X, X), H, win, wall_c)
    B.wall('painted', 'x', -X, +1, (-Z, Z), H, [(-1.0, 1.0, 0.9, 2.2)], wall_c)
    B.wall('painted', 'x', X, -1, (-Z, Z), H, [(0.8, 1.7, 0.0, 2.1)], wall_c)
    B.wall('painted', 'z', Z, -1, (-X, X), H, [], wall_c)
    # skirting boards
    for lo, hi in [((-X, 0, -Z), (X, 0.1, -Z + 0.015)), ((-X, 0, Z - 0.015), (X, 0.1, Z)),
                   ((-X, 0, -Z), (-X + 0.015, 0.1, Z)), ((X - 0.015, 0, -Z), (X, 0.1, 0.8)),
                   ((X - 0.015, 0, 1.7), (X, 0.1, Z))]:
        B.box('painted', lo, hi, trim_c)
    # window sills and frames (thin), seen from inside
    frame_c = srgb('#f7f7f5')
    for u0, u1, v0, v1 in win:
        B.box('painted', (u0 - 0.05, v0 - 0.04, -Z), (u1 + 0.05, v0, -Z + 0.12), frame_c)
        B.box('painted', (0.5 * (u0 + u1) - 0.02, v0, -Z), (0.5 * (u0 + u1) + 0.02, v1, -Z + 0.04), frame_c)
    B.box('painted', (-X, 0.86, -1.05), (-X + 0.12, 0.9, 1.05), frame_c)
    # outside: lawn below the windows, and a far hedge, so the windows show something
    B.quad('painted', (-30, -0.02, 30), (30, -0.02, 30), (30, -0.02, -30), (-30, -0.02, -30), srgb('#6f8f4e'))
    B.box('painted', (-12, 0, -9), (12, 1.6, -8), srgb('#3f5f32'))
    B.box('painted', (-10, 0, -10), (-9, 1.6, 10), srgb('#3f5f32'))

    # dining table with four chairs (seats face the table)
    wood, wood_dark = srgb('#9c6b43'), srgb('#6e4a2e')
    tx, tz = -1.2, -0.6
    B.box('painted', (tx - 0.8, 0.72, tz - 0.45), (tx + 0.8, 0.76, tz + 0.45), wood)
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = tx + sx * 0.72, tz + sz * 0.37
            B.box('painted', (cx - 0.03, 0, cz - 0.03), (cx + 0.03, 0.72, cz + 0.03), wood_dark)
    seats = []
    chair_c = srgb('#40566b')
    for i, (cx, cz, yaw) in enumerate([(tx - 0.35, tz - 0.75, 0.0), (tx + 0.35, tz - 0.75, 0.0),
                                       (tx - 0.35, tz + 0.75, math.pi), (tx + 0.35, tz + 0.75, math.pi)]):
        # chair faces +z rotated by yaw: yaw 0 faces +z (toward the table from the back side)
        f = np.array([math.sin(yaw), 0, math.cos(yaw)])
        r = np.array([math.cos(yaw), 0, -math.sin(yaw)])
        def P(u, v, w): return tuple((np.array([cx, 0, cz]) + r * u + f * w + np.array([0, v, 0])).tolist())
        def pbox(u0, v0, w0, u1, v1, w1, c):
            a, b = np.array(P(u0, v0, w0)), np.array(P(u1, v1, w1))
            B.box('painted', np.minimum(a, b), np.maximum(a, b), c)
        pbox(-0.22, 0.42, -0.22, 0.22, 0.46, 0.22, chair_c)          # seat
        pbox(-0.22, 0.46, -0.24, 0.22, 0.92, -0.2, chair_c)          # back
        for su in (-1, 1):
            for sw in (-1, 1):
                pbox(su * 0.19 - 0.02, 0, sw * 0.19 - 0.02, su * 0.19 + 0.02, 0.42, sw * 0.19 + 0.02, wood_dark)
        seats.append(dict(name=f'chair{i + 1}', translation=[cx, 0.0, cz], yaw=yaw,
                          seat=dict(back=[0, 0.46, -0.2], knee=[0, 0.46, 0.2], foot=[0, 0.0, 0.3], angle=1.5708)))

    # sofa against the front wall, facing -z, with a low table and a rug
    sofa_c, cush_c = srgb('#7a5b8c'), srgb('#8e70a0')
    sx0, sx1, sz1 = 0.4, 2.6, Z - 0.05
    B.box('painted', (sx0, 0.0, sz1 - 0.9), (sx1, 0.42, sz1), sofa_c)            # base
    B.box('painted', (sx0, 0.42, sz1 - 0.25), (sx1, 0.85, sz1), sofa_c)          # back
    B.box('painted', (sx0, 0.42, sz1 - 0.9), (sx0 + 0.2, 0.62, sz1 - 0.25), sofa_c)
    B.box('painted', (sx1 - 0.2, 0.42, sz1 - 0.9), (sx1, 0.62, sz1 - 0.25), sofa_c)
    for k in range(3):
        a = sx0 + 0.2 + k * 0.6
        B.box('painted', (a + 0.01, 0.42, sz1 - 0.88), (a + 0.59, 0.5, sz1 - 0.26), cush_c)
    for k, ux in enumerate([sx0 + 0.5, 0.5 * (sx0 + sx1), sx1 - 0.5]):
        seats.append(dict(name=f'sofa{k + 1}', translation=[ux, 0.0, sz1 - 0.6], yaw=math.pi,
                          seat=dict(back=[0, 0.5, -0.35], knee=[0, 0.5, 0.25], foot=[0, 0.0, 0.4], angle=1.5708)))
    B.box('rug', (0.2, 0.0, 0.2), (2.8, 0.008, 2.0), (1, 1, 1), faces='Y', uv_scale=None)
    # rug uv: whole texture over the rug
    g = B.groups['rug']; g['uv'][-4:] = [[0, 1], [1, 1], [1, 0], [0, 0]]
    B.box('painted', (1.0, 0.0, 0.7), (2.0, 0.4, 1.3), wood)                      # coffee table
    # bookshelf on the left wall, books as coloured boxes
    shelf_c = srgb('#d9cfc0')
    bx0, bx1, bz0, bz1 = -X, -X + 0.32, 1.4, 2.6
    B.box('painted', (bx0, 0, bz0), (bx1, 1.9, bz0 + 0.02), shelf_c)
    B.box('painted', (bx0, 0, bz1 - 0.02), (bx1, 1.9, bz1), shelf_c)
    rng = np.random.default_rng(7)
    book_cols = [srgb(h) for h in ('#a23b2a', '#2e5c8a', '#c9a227', '#3f7a4a', '#5b4a7a', '#c46f2e', '#2b2b2b')]
    for k, y in enumerate([0.02, 0.48, 0.94, 1.4, 1.88]):
        B.box('painted', (bx0, y - 0.02, bz0), (bx1, y, bz1), shelf_c)
        if y > 1.8: continue
        z = bz0 + 0.04
        while z < bz1 - 0.08:
            w = rng.uniform(0.025, 0.05); h = rng.uniform(0.24, 0.38)
            B.box('painted', (bx0 + 0.03, y, z), (bx0 + 0.03 + rng.uniform(0.17, 0.24), y + h, z + w),
                  book_cols[rng.integers(len(book_cols))])
            z += w + 0.004
    # floor lamp by the sofa
    lx, lz = 2.95, 1.7
    B.box('painted', (lx - 0.15, 0, lz - 0.15), (lx + 0.15, 0.03, lz + 0.15), srgb('#333333'))
    B.box('painted', (lx - 0.015, 0.03, lz - 0.015), (lx + 0.015, 1.45, lz + 0.015), srgb('#333333'))
    B.box('lampshade', (lx - 0.2, 1.4, lz - 0.2), (lx + 0.2, 1.7, lz + 0.2), (1, 1, 1), faces='xXzZ')
    # a plant in the corner
    B.box('painted', (2.9, 0, -2.9), (3.3, 0.4, -2.5), srgb('#b5654a'))
    for k in range(9):
        a = k * 2.4; r = 0.12 + 0.05 * (k % 3)
        cx, cz = 3.1 + r * math.cos(a), -2.7 + r * math.sin(a)
        B.box('painted', (cx - 0.08, 0.4, cz - 0.08), (cx + 0.08, 0.7 + 0.08 * (k % 4), cz + 0.08), srgb('#3d7a3a'))

    spawns = [dict(name='door', translation=[2.9, 0.0, 1.25], yaw=-math.pi / 2),
              dict(name='window', translation=[0.0, 0.0, -1.9], yaw=0.0),
              dict(name='middle', translation=[0.6, 0.0, -0.2], yaw=-2.4)]
    return B, seats, spawns, dict(X=X, Z=Z, H=H, lamp=[lx, 1.55, lz])


# ---------------------------------------------------------------- textures
def png(rgb):
    """uint8 HxWx3 -> PNG bytes."""
    h, w, _ = rgb.shape
    raw = b''.join(b'\x00' + rgb[y].tobytes() for y in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def wood_texture(n=512, seed=1):
    """Planks along u (x), 8 per texture (texture = 1 m, planks 12.5 cm wide), staggered butt joints,
    per-plank tone, fine straight grain streaks with a gentle wave."""
    rng = np.random.default_rng(seed)
    v, u = np.mgrid[0:n, 0:n] / n
    plank = np.floor(v * 8).astype(int)
    offs = rng.uniform(0, 1, 8)[plank]
    tone = rng.uniform(0.85, 1.1, 8)[plank]
    uu = (u + offs) % 1.0
    # streaks: 1-D noise across the plank, stretched along it, a slight wave
    w = v * 8 * 40 + 1.5 * np.sin(2 * np.pi * (uu * 1.5 + offs * 7))
    streak = sum(a * np.sin(f * w + p) for a, f, p in [(0.5, 1.0, 0.3), (0.3, 2.3, 1.7), (0.2, 5.1, 4.1)])
    base = np.array([150, 104, 64], float) / 255
    col = base[None, None] * (tone * (0.93 + 0.07 * streak))[..., None]
    seam = (np.abs(v * 8 - np.round(v * 8)) < 0.008) | (np.abs(uu - 0.5) < 0.0012)
    col[seam] *= 0.6
    col *= (1 + rng.normal(0, 0.015, (n, n)))[..., None]
    return (np.clip(col, 0, 1) * 255).astype(np.uint8)


def rug_texture(n=256):
    v, u = np.mgrid[0:n, 0:n] / n
    d = np.maximum(np.abs(u - 0.5), np.abs(v - 0.5))
    a, b, c = (np.array(x, float) for x in ([150, 45, 40], [222, 200, 160], [40, 60, 95]))
    col = np.where((d > 0.44)[..., None], c, np.where((d > 0.40)[..., None], b, a))
    diamond = (np.abs(u - 0.5) + np.abs(v - 0.5)) % 0.12 < 0.02
    col[diamond & (d < 0.36)] = b
    return col.astype(np.uint8)


# ---------------------------------------------------------------- glTF
def yaw_quat(yaw):
    return [0.0, math.sin(yaw / 2), 0.0, math.cos(yaw / 2)]


def write_glb(path, B, seats, spawns):
    bin_parts, views, accessors = [], [], []

    def add_view(data, target=None):
        off = sum(len(p) for p in bin_parts)
        bin_parts.append(data + b'\x00' * (-len(data) % 4))
        v = dict(buffer=0, byteOffset=off, byteLength=len(data))
        if target: v['target'] = target
        views.append(v); return len(views) - 1

    def add_acc(arr, ctype, typ, target, minmax=False):
        view = add_view(arr.tobytes(), target)
        a = dict(bufferView=view, componentType=ctype, count=len(arr), type=typ)
        if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accessors.append(a); return len(accessors) - 1

    images, textures, materials, mat_index = [], [], [], {}
    def add_image(rgb):
        images.append(dict(bufferView=add_view(png(rgb)), mimeType='image/png'))
        textures.append(dict(source=len(images) - 1, sampler=0)); return len(textures) - 1

    floor_tex, rug_tex = add_image(wood_texture()), add_image(rug_texture())
    for name, m in [('painted', dict(pbrMetallicRoughness=dict(baseColorFactor=[1, 1, 1, 1], metallicFactor=0, roughnessFactor=0.9))),
                    ('floor', dict(pbrMetallicRoughness=dict(baseColorTexture=dict(index=floor_tex), metallicFactor=0, roughnessFactor=0.6))),
                    ('rug', dict(pbrMetallicRoughness=dict(baseColorTexture=dict(index=rug_tex), metallicFactor=0, roughnessFactor=1))),
                    ('lampshade', dict(pbrMetallicRoughness=dict(baseColorFactor=[1, 0.95, 0.85, 1], metallicFactor=0, roughnessFactor=1),
                                       emissiveFactor=[1.0, 0.85, 0.6], doubleSided=True))]:
        mat_index[name] = len(materials); materials.append(dict(name=name, **m))

    prims = []
    for name, g in B.groups.items():
        if not g['i']: continue
        attrs = dict(POSITION=add_acc(np.array(g['p'], np.float32), 5126, 'VEC3', 34962, True),
                     NORMAL=add_acc(np.array(g['n'], np.float32), 5126, 'VEC3', 34962),
                     TEXCOORD_0=add_acc(np.array(g['uv'], np.float32), 5126, 'VEC2', 34962))
        if name == 'painted':
            attrs['COLOR_0'] = add_acc(np.array(g['c'], np.float32), 5126, 'VEC4', 34962)
        idx = add_acc(np.array(g['i'], np.uint32), 5125, 'SCALAR', 34963)
        prims.append(dict(attributes=attrs, indices=idx, material=mat_index[name]))

    nodes = [dict(name='room', mesh=0)]
    for s in spawns:
        nodes.append(dict(name=f'spawn_{s["name"]}', translation=s['translation'], rotation=yaw_quat(s['yaw']),
                          extensions=dict(OMI_spawn_point=dict(title=s['name']))))
    for s in seats:
        nodes.append(dict(name=f'seat_{s["name"]}', translation=s['translation'], rotation=yaw_quat(s['yaw']),
                          extensions=dict(OMI_seat=s['seat'])))
    doc = dict(asset=dict(version='2.0', generator='scenery/py/make_room.py', copyright='CC0 (procedural)'),
               extensionsUsed=['OMI_spawn_point', 'OMI_seat'],
               scene=0, scenes=[dict(name='room', nodes=list(range(len(nodes))))], nodes=nodes,
               meshes=[dict(name='room', primitives=prims)], materials=materials,
               textures=textures, images=images,
               samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)],
               accessors=accessors, bufferViews=views)
    binary = b''.join(bin_parts)
    doc['buffers'] = [dict(byteLength=len(binary))]
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    glb = (struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary))
           + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(binary), 0x004E4942) + binary)
    with open(path, 'wb') as f: f.write(glb)
    ntri = sum(len(g['i']) // 3 for g in B.groups.values())
    return len(glb), ntri


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'scenes', 'room'))
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    B, seats, spawns, dims = build_room()
    size, ntri = write_glb(os.path.join(a.out, 'room.glb'), B, seats, spawns)
    scene = dict(
        name='Living room (procedural)', credit='Generated by py/make_room.py', licence='CC0', url='',
        meshes=[dict(file='room.glb')],
        lights=dict(sun=dict(direction=[-0.35, -0.75, 0.55], colour=[1.0, 0.95, 0.85], intensity=0.35),
                    sky=[0.62, 0.64, 0.68], ground=[0.30, 0.26, 0.22],
                    points=[dict(position=dims['lamp'], colour=[1.0, 0.8, 0.55], intensity=1.6, range=5.0),
                            dict(position=[-1.2, 2.5, -0.6], colour=[1.0, 0.92, 0.8], intensity=1.0, range=4.5)]),
        background=[0.62, 0.75, 0.9],
        camera=dict(orbit=dict(target=[0.0, 0.9, 0.0], distance=9.5, yaw=0.6, pitch=0.62),
                    walk=dict(spawn='door', eyeHeight=1.6)),
        bounds=[[-dims['X'], 0.0, -dims['Z']], [dims['X'], dims['H'], dims['Z']]])
    with open(os.path.join(a.out, 'scene.json'), 'w') as f: json.dump(scene, f, indent=2)
    print(f'room.glb: {size / 1024:.0f} KB, {ntri} triangles, {len(seats)} seats, {len(spawns)} spawn points')


if __name__ == '__main__':
    main()
