"""The castle's shell, modelled in Blender from scenes/castle/shell.json and the site's buildings
(stages 3 and 4 of notes/castle-plan.md; Dave, 8 Dec: Blender for the masonry).

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python py/blender/castle.py -- scenes/castle/shell.json scenes/castle/site.json scenes/castle/castle-shell.glb

What it makes, in three objects (three materials; the third, cap: the capstones on the stairs' parapets):
  - masonry (Dave's wall texture):
      - the curtain wall, mitred at its corners and open at its openings, with a parapet of merlons along
        its outer edge (the wall-walk is the wall's top);
      - towers as prisms (8 sides: the octagonal watchtower; more: the round ones), crenellated, or with a
        conical cap (`cap: "cone"`, in the roof material);
      - blocks: solid, or hollow where a site building of the same id fits rooms inside (its walls
        `walls.thickness` thick less the building's own inner lining, cut where its ground storey's
        outside doors are, to the door height js/buildings.js uses, and roofed over at the top);
      - arches: a block with an arched passage through it (the gate);
  - the wall-walk (`walk`, stage 5): the curtain's top, with a low parapet along its inner edge (open
    where a stair lands), passages through the towers and blocks it runs through (cut with Blender's
    boolean), and stairs up from the courts (solid flights against the wall's inner face, a landing at
    the top, a stepped parapet on the open side); packages/castle-shell walks it from the same numbers;
  - roofs (`roof: "gable"` on a block: pitched along its longer side; cones), plain dark slate.
UVs: world metres times UV along each face (Dave's tile covers about 4 m of wall). Coordinates: the
shell's x east, z south, y up, which glTF's exporter gets from Blender's x, -y, z.
"""
import json, math, sys
import bpy, bmesh
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
S = json.load(open(argv[0])); SITE = json.load(open(argv[1])); dst = argv[2]
UV = 0.25
GROUND, DOOR_H = 0.15, 2.1            # as js/buildings.js: an outside door's opening is 0 .. GROUND + DOOR_H
buildings = {o['id']: o for o in SITE.get('objects', []) if o.get('type') == 'building'}

bpy.ops.wm.read_factory_settings(use_empty=True)
meshes = {'masonry': bmesh.new(), 'roof': bmesh.new(), 'cap': bmesh.new()}
uvls = {k: b.loops.layers.uv.new('UVMap') for k, b in meshes.items()}

def W(p):                 # shell (x, y up, z south) -> Blender (x, -z, y)
    return (p[0], -p[2], p[1])

def poly(kind, pts, centre=None):
    """One face through world points (x, y, z), turned to face away from centre (if given)."""
    bm = meshes[kind]
    f = bm.faces.new([bm.verts.new(W(p)) for p in pts])
    f.normal_update()
    if centre is not None:
        c = f.calc_center_median()
        if (c - Vector(W(centre))).dot(f.normal) < 0: f.normal_flip()
    face_uvs(f, uvls[kind])
    return f

def face_uvs(f, uvl):
    n = f.normal
    for loop in f.loops:
        v = loop.vert.co
        if abs(n.z) > 0.7: loop[uvl].uv = (v.x * UV, v.y * UV)
        else:
            tx, ty = -n.y, n.x; l = math.hypot(tx, ty) or 1
            loop[uvl].uv = ((v.x * tx + v.y * ty) / l * UV, v.z * UV)

def prism(kind, ring, y0, y1):
    """A vertical prism over a closed convex ring of (x, z) points, faces outward."""
    n = len(ring); cx = sum(p[0] for p in ring) / n; cz = sum(p[1] for p in ring) / n
    c = (cx, (y0 + y1) / 2, cz)
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]
        poly(kind, [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], c)
    poly(kind, [(x, y1, z) for x, z in ring], (cx, y0 - 1, cz))
    poly(kind, [(x, y0, z) for x, z in ring], (cx, y1 + 1, cz))

def box(kind, x0, y0, z0, x1, y1, z1):
    prism(kind, [(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1)

def offset_lines(pts, d):
    """The closed polyline pts offset by d (to its left in the x-z plane), mitred."""
    n = len(pts); segs = []; out = []
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz)
        segs.append(((a[0] - dz / L * d, a[1] + dx / L * d), (b[0] - dz / L * d, b[1] + dx / L * d)))
    for i in range(n):
        (x1, y1), (x2, y2) = segs[i - 1]; (x3, y3), (x4, y4) = segs[i]
        den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
        if abs(den) < 1e-9: out.append(segs[i][0]); continue
        t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den
        out.append((x1 + t * (x2 - x1), y1 + t * (y2 - y1)))
    return out

lerp = lambda a, b, t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

def merlons_along(a, b, y, mw, gap, h, depth, inward):
    """Merlons standing on y along the segment a-b (x, z), `depth` thick toward `inward` (unit x, z)."""
    L = math.hypot(b[0] - a[0], b[1] - a[1]); step = mw + gap
    k = max(1, int((L - gap) // step)); pad = (L - (k * step - gap)) / 2
    for i in range(k):
        t0 = (pad + i * step) / L; t1 = (pad + i * step + mw) / L
        p0, p1 = lerp(a, b, t0), lerp(a, b, t1)
        q0 = (p0[0] + inward[0] * depth, p0[1] + inward[1] * depth); q1 = (p1[0] + inward[0] * depth, p1[1] + inward[1] * depth)
        prism('masonry', [p0, p1, q1, q0], y, y + h)

# ---- the curtain wall and its parapet
C = S['curtain']; pts = C['centreline']; n = len(pts); T = C['thickness']; H = C['height']; M = C.get('merlons', {})
area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
L_ = offset_lines(pts, T / 2); R_ = offset_lines(pts, -T / 2)
# which offset is the outside: the one with the larger area
A = lambda P: abs(sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n)))
OUT, IN = (L_, R_) if A(L_) > A(R_) else (R_, L_)
# The merlons (Dave, 8 Dec: where the wall changes direction, the gap between the crenellations should
# stay the same, not the leftover of each edge): a mitred merlon on every corner, half its width along
# each edge, and between corners (or a corner and an opening) merlons with equal gaps, as near the given
# gap as a whole number of them allows.
MW, MG, MH_, MDp = M.get('width', 1.0), M.get('gap', 0.8), M.get('height', 1.1), M.get('depth', 0.5)
OUTm = offset_lines(pts, (1 if OUT is L_ else -1) * (T / 2 - MDp))      # the merlons' inner face line
def edge_dirs(i):
    j = (i + 1) % n; L = math.hypot(OUT[j][0] - OUT[i][0], OUT[j][1] - OUT[i][1]) or 1
    u = ((OUT[j][0] - OUT[i][0]) / L, (OUT[j][1] - OUT[i][1]) / L); w = (-u[1], u[0])
    if (IN[i][0] - OUT[i][0]) * w[0] + (IN[i][1] - OUT[i][1]) * w[1] < 0: w = (u[1], -u[0])
    return u, w
# where a tower's stair passage leaves the walk through the merlons (stair side "out"), on OUT's edge i:
# [a, b] metres from OUT[i] (py/castle_tower_stairs.py; Dave, 9 Dec)
def merlon_gaps(i):
    out = []
    for t in S.get('towers', []):
        st = t.get('stair')
        if not st or st['side'] != 'out' or st['edge'] != i: continue
        a, b = pts[i], pts[(i + 1) % n]; L = math.hypot(b[0] - a[0], b[1] - a[1]); q = (a[0] + (b[0] - a[0]) * st['along'] / L, a[1] + (b[1] - a[1]) * st['along'] / L)
        u, _ = edge_dirs(i); m = (q[0] - OUT[i][0]) * u[0] + (q[1] - OUT[i][1]) * u[1]
        out.append((m - st['width'] / 2 - 0.05, m + st['width'] / 2 + 0.05))
    return out
def curtain_merlons(i, s0, s1, oa, ob):
    u, w = edge_dirs(i)
    G = merlon_gaps(i); o0 = math.hypot(oa[0] - OUT[i][0], oa[1] - OUT[i][1])
    U = math.hypot(ob[0] - oa[0], ob[1] - oa[1])
    a0 = MW / 2 if s0 <= 0.0 else 0.0; a1 = MW / 2 if s1 >= 1.0 else 0.0
    use = U - a0 - a1
    k = max(0, round((use - MG) / (MW + MG))); g = (use - k * MW) / (k + 1)
    if g < 0.2: return
    for m in range(k):
        t0 = a0 + g + m * (MW + g); t1 = t0 + MW
        if any(o0 + t1 > ga and o0 + t0 < gb for ga, gb in G): continue
        p0 = (oa[0] + u[0] * t0, oa[1] + u[1] * t0); p1 = (oa[0] + u[0] * t1, oa[1] + u[1] * t1)
        prism('masonry', [p0, p1, (p1[0] + w[0] * MDp, p1[1] + w[1] * MDp), (p0[0] + w[0] * MDp, p0[1] + w[1] * MDp)], H, H + MH_)
def corner_merlon(j):
    i = (j - 1) % n
    Li = math.hypot(OUT[j][0] - OUT[i][0], OUT[j][1] - OUT[i][1])
    if any(ga < MW / 2 for ga, gb in merlon_gaps(j)) or any(gb > Li - MW / 2 for ga, gb in merlon_gaps(i)): return
    ui, wi = edge_dirs(i); uj, wj = edge_dirs(j)
    P = OUT[j]; X = OUTm[j]; h = MW / 2
    A = (P[0] - ui[0] * h, P[1] - ui[1] * h); B = (P[0] + uj[0] * h, P[1] + uj[1] * h)
    A2 = (A[0] + wi[0] * MDp, A[1] + wi[1] * MDp); B2 = (B[0] + wj[0] * MDp, B[1] + wj[1] * MDp)
    prism('masonry', [A, P, X, A2], H, H + MH_)        # (two convex halves, either side of the mitre)
    prism('masonry', [P, B, B2, X], H, H + MH_)
if M:
    for j in range(n): corner_merlon(j)
for i in range(n):
    j = (i + 1) % n
    elen = math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1])
    cuts = sorted([o['along'] for o in C.get('openings', []) if o['edge'] == i])
    spans, t0 = [], 0.0
    for a, b in cuts: spans.append((t0, a / elen)); t0 = b / elen
    spans.append((t0, 1.0))
    for s0, s1 in spans:
        oa, ob, ia, ib = lerp(OUT[i], OUT[j], s0), lerp(OUT[i], OUT[j], s1), lerp(IN[i], IN[j], s0), lerp(IN[i], IN[j], s1)
        prism('masonry', [oa, ob, ib, ia], 0.0, H)
        if M: curtain_merlons(i, s0, s1, oa, ob)

# ---- the wall-walk: its parapet and stairs; the band the passages are cut to
WK = S.get('walk') or {}
s_in = 1 if IN is L_ else -1                        # IN is the centreline offset by s_in * T / 2 to the left
PD = WK.get('parapet', {}).get('depth', 0.4); PH = WK.get('parapet', {}).get('height', 0.9); MD = M.get('depth', 0.5)
IN_w = offset_lines(pts, s_in * (T / 2 - PD)); OUT_w = offset_lines(pts, -s_in * (T / 2 - MD))
def edge_frame(i):
    a, b = pts[i], pts[(i + 1) % n]; L = math.hypot(b[0] - a[0], b[1] - a[1]); u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
    return a, u, (s_in * -u[1], s_in * u[0]), L        # start, along, inward, length
def at(i, along, across):
    # a point on edge i: `along` from its start, `across` inward from the wall's inner face
    a, u, v, L = edge_frame(i); k = T / 2 + across
    return (a[0] + u[0] * along + v[0] * k, a[1] + u[1] * along + v[1] * k)
CAP = 0.1; CAPX = 0.04                                  # the capstones: 10 cm thick, 4 cm proud of each face
def capstone(i, a0, a1, c0, c1, y0):
    # a capstone on edge i's stair parapet (Dave, 8 Dec: capstones up the stair, so it reads apart from
    # the wall), its own material; uv along the flight, so the slabs of its picture run up the stair
    _, u, v, _ = edge_frame(i)
    ring = [at(i, a0, c0 - CAPX), at(i, a1, c0 - CAPX), at(i, a1, c1 + CAPX), at(i, a0, c1 + CAPX)]
    y1 = y0 + CAP; cx = sum(q[0] for q in ring) / 4; cz = sum(q[1] for q in ring) / 4; c = (cx, (y0 + y1) / 2, cz)
    fs = [poly('cap', [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], c) for a, b in zip(ring, ring[1:] + ring[:1])]
    fs += [poly('cap', [(x, y1, z) for x, z in ring], (cx, y0 - 1, cz)), poly('cap', [(x, y0, z) for x, z in ring], (cx, y1 + 1, cz))]
    for f in fs:
        nx, nz = f.normal.x, -f.normal.y
        for loop in f.loops:
            x, z, y = loop.vert.co.x, -loop.vert.co.y, loop.vert.co.z
            al, ac = x * u[0] + z * u[1], x * v[0] + z * v[1]
            if abs(f.normal.z) > 0.7: uv = (al, ac)
            elif abs(nx * u[0] + nz * u[1]) > 0.7: uv = (ac, y)
            else: uv = (al, y)
            loop[uvls['cap']].uv = (uv[0] * UV, uv[1] * UV)
gaps = {}
for t in S.get('towers', []):                          # a tower stair's passage through the inner parapet
    st = t.get('stair')
    if st and st['side'] == 'in': gaps.setdefault(st['edge'], []).append((st['along'] - st['width'] / 2, st['along'] + st['width'] / 2, True))   # (True: put on the parapet's own line)
for st in WK.get('stairs', []):
    N = round(H / st['rise']); g = st['going']; run = N * g; w = st['width']; i = st['edge']; s0 = st['along']; s1 = s0 + run
    gaps.setdefault(i, []).append((s1, s1 + w - 0.3, False))
    for k in range(N):                                   # the flight, step by step, and its stepped parapet
        y = (k + 1) * H / N
        prism('masonry', [at(i, s0 + k * g, 0), at(i, s0 + (k + 1) * g, 0), at(i, s0 + (k + 1) * g, w), at(i, s0 + k * g, w)], 0.0, y)
        prism('masonry', [at(i, s0 + k * g, w - 0.3), at(i, s0 + (k + 1) * g, w - 0.3), at(i, s0 + (k + 1) * g, w), at(i, s0 + k * g, w)], y, y + PH - CAP)
        capstone(i, s0 + k * g, s0 + (k + 1) * g + (0.0 if k == N - 1 else 0.01), w - 0.3, w, y + PH - CAP)
    prism('masonry', [at(i, s1, 0), at(i, s1 + w, 0), at(i, s1 + w, w), at(i, s1, w)], 0.0, H)              # the landing
    prism('masonry', [at(i, s1, w - 0.3), at(i, s1 + w, w - 0.3), at(i, s1 + w, w), at(i, s1, w)], H, H + PH - CAP)
    prism('masonry', [at(i, s1 + w - 0.3, 0), at(i, s1 + w, 0), at(i, s1 + w, w - 0.3), at(i, s1 + w - 0.3, w - 0.3)], H, H + PH - CAP)
    capstone(i, s1, s1 + w, w - 0.3, w, H + PH - CAP)
    capstone(i, s1 + w - 0.3, s1 + w, 0, w - 0.3 - CAPX * 2, H + PH - CAP)
if WK:
    for i in range(n):                                   # the inner parapet, open where a stair lands
        j = (i + 1) % n; a_, u_, _, L = edge_frame(i); t0 = 0.0; spans = []
        Li = math.hypot(IN[j][0] - IN[i][0], IN[j][1] - IN[i][1])
        on = lambda al, pr: (((a_[0] + u_[0] * al - IN[i][0]) * (IN[j][0] - IN[i][0]) + (a_[1] + u_[1] * al - IN[i][1]) * (IN[j][1] - IN[i][1])) / Li / Li) if pr else al / L
        for g0, g1, pr in sorted(gaps.get(i, [])): spans.append((t0, on(g0, pr))); t0 = on(g1, pr)
        spans.append((t0, 1.0))
        for a, b in spans:
            prism('masonry', [lerp(IN[i], IN[j], a), lerp(IN[i], IN[j], b), lerp(IN_w[i], IN_w[j], b), lerp(IN_w[i], IN_w[j], a)], H, H + PH)

def band(i, ext=0.05):
    # the walk's clear band over edge i (between the merlons and the parapet), mitred, a little longer
    j = (i + 1) % n; _, u, _, _ = edge_frame(i)
    e = lambda p, sg: (p[0] + u[0] * ext * sg, p[1] + u[1] * ext * sg)
    return [e(OUT_w[i], -1), e(OUT_w[j], 1), e(IN_w[j], 1), e(IN_w[i], -1)]

def cut_through(part, name, extra=()):
    # a tower or block the walk runs through: its own mesh, the band's passage cut out (boolean), then
    # added to the masonry, its UVs made again
    me = bpy.data.meshes.new(name); part.to_mesh(me); part.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    xs = [v.co.x for v in me.vertices]; zs = [-v.co.y for v in me.vertices]
    bb = (min(xs), min(zs), max(xs), max(zs)); cutters = []
    for i in range(n):
        q = band(i)
        if max(p[0] for p in q) < bb[0] or min(p[0] for p in q) > bb[2] or max(p[1] for p in q) < bb[1] or min(p[1] for p in q) > bb[3]: continue
        cb = bmesh.new(); cu = cb.loops.layers.uv.new('UVMap')
        keep = (meshes['masonry'], uvls['masonry']); meshes['masonry'], uvls['masonry'] = cb, cu
        prism('masonry', q, H, H + WK.get('headroom', 2.5))
        meshes['masonry'], uvls['masonry'] = keep
        cm = bpy.data.meshes.new(f'{name}-cut{i}'); cb.to_mesh(cm); cb.free()
        co = bpy.data.objects.new(cm.name, cm); bpy.context.scene.collection.objects.link(co); cutters.append(co)
        md = ob.modifiers.new(f'cut{i}', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.solver = 'EXACT'; md.use_self = True; md.object = co
    for q, (ring, y0, y1) in enumerate(extra):          # (a tower's stairwell and the passage to it)
        cb = bmesh.new(); cu = cb.loops.layers.uv.new('UVMap')
        keep = (meshes['masonry'], uvls['masonry']); meshes['masonry'], uvls['masonry'] = cb, cu
        prism('masonry', ring, y0, y1)
        meshes['masonry'], uvls['masonry'] = keep
        cm = bpy.data.meshes.new(f'{name}-x{q}'); cb.to_mesh(cm); cb.free()
        co = bpy.data.objects.new(cm.name, cm); bpy.context.scene.collection.objects.link(co); cutters.append(co)
        md = ob.modifiers.new(f'x{q}', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.solver = 'EXACT'; md.use_self = True; md.object = co
    # (use_self: the part is several solids, the tower and its merlons standing on its top face; without it
    # the exact solver dropped some merlons that no cutter touched, the north watchtower six of its twenty;
    # Dave, 13 Dec: "There are unexpected large gaps in the merlons at the top of the towers")
    # one cut at a time: the exact solver now and then gives back nothing for a cutter that grazes a face
    # (the north watchtower vanished whole with its arrow slits and merlons, 9 Dec); such a cutter is
    # nudged a few millimetres and tried again
    mods = list(ob.modifiers)
    for md in mods: md.show_viewport = False
    for md in mods:
        before = len(bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())).polygons)
        md.show_viewport = True
        for tries in range(4):
            got = len(bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get())).polygons)
            if got >= before * 0.5: break
            print('  cut', name, md.name, 'left', got, 'of', before, 'faces: nudged')
            md.object.location.x += 0.003; md.object.location.y += 0.002; md.object.location.z += 0.0025
            bpy.context.view_layer.update()
        else:
            print('  cut', name, md.name, 'FAILED: left out'); md.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    res = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(res)
    uvl = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    for f in bm.faces: face_uvs(f, uvl)
    bm.to_mesh(res); bm.free()
    meshes['masonry'].from_mesh(res)
    for o in cutters + [ob]: bpy.data.objects.remove(o)
    print('cut', name, 'by', len(cutters), 'band(s):', len(me.polygons), '->', len(res.polygons), 'faces')

THROUGH = set(WK.get('through', []))
def part_begin(id_):
    if id_ not in THROUGH: return None
    keep = (meshes['masonry'], uvls['masonry']); pb = bmesh.new(); uvls['masonry'] = pb.loops.layers.uv.new('UVMap'); meshes['masonry'] = pb
    return keep
def part_end(id_, keep, extra=()):
    if keep is None: return
    pb = meshes['masonry']; meshes['masonry'], uvls['masonry'] = keep; cut_through(pb, id_, extra)

# ---- a tower's spiral stair (Dave, 9 Dec: "a short passageway to a spiral stone staircase to the top of
# the towers"; tower `stair`, from py/castle_tower_stairs.py). The same numbers as packages/castle-shell's
# spiralStair: a landing three treads wide at the walk's level where the passage comes in, then treads
# of `rise` round a newel, `perTurn` to a turn (the first turn built solid from the floor, the rest
# slabs), up to the roof, a landing one tread wide there, and a low wall round the hatch but where the
# stair comes out.
def spiral(t):
    st = t['stair']; c = st['at']; R = st['radius']; P = st['perTurn']; a = 2 * math.pi / P
    D = t['height'] - H; N = max(1, round(D / st['rise'])); rr = D / N
    th0 = math.atan2(-st['dir'][1], -st['dir'][0])
    return c, R, P, a, N, rr, th0
SLITS = []
def seg_dist(p, a, b):
    ux, uz = b[0] - a[0], b[1] - a[1]; l2 = ux * ux + uz * uz or 1
    tt = max(0, min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uz) / l2)); return math.hypot(p[0] - a[0] - ux * tt, p[1] - a[1] - uz * tt)
def tower_cutters(t):
    st = t.get('stair')
    if not st: return ()
    c, R, P, a, N, rr, th0 = spiral(t)
    well = [(c[0] + R * math.cos(2 * math.pi * q / 32), c[1] + R * math.sin(2 * math.pi * q / 32)) for q in range(32)]
    u = st['dir']; v = (-u[1], u[0]); hw = st['width'] / 2
    a0 = (c[0] - u[0] * (R + 3.0), c[1] - u[1] * (R + 3.0))   # (back into the walk's band, which is cut anyway)
    pas = [(a0[0] + v[0] * hw, a0[1] + v[1] * hw), (c[0] + v[0] * hw, c[1] + v[1] * hw), (c[0] - v[0] * hw, c[1] - v[1] * hw), (a0[0] - v[0] * hw, a0[1] - v[1] * hw)]
    cut = [(well, H, t['height'] + 0.2), (pas, H, H + 2.1)]
    # arrow slits (Dave, 9 Dec: "Add arrow slits to light the stairwells"): every five treads or so, at
    # standing height over the tread, splayed (0.7 m wide inside, 0.12 m at the face), where the way out
    # through the tower's wall is clear of the walk's passage and of the curtain wall it meets
    top = t['height']; rin = t['radius'] * math.cos(math.pi / t['sides']); C0 = t['at']
    for k0 in range(2, N + 1, 3 if N < 20 else 4):
      for kk in (k0, k0 + 1, k0 - 1, k0 + 2):          # (the nearest tread to it with a clear way out)
        if kk < 1 or kk > N: continue
        th = th0 + (kk + 1) * a; dth = abs(math.atan2(math.sin(th - th0), math.cos(th - th0)))
        y0 = H + kk * rr + 0.85; y1 = min(y0 + 1.0, top - 0.35)    # (shorter near the roof)
        if dth < math.radians(65) or y1 - y0 < 0.7: continue
        ux, uz = math.cos(th), math.sin(th)
        ox, oz = c[0] - C0[0], c[1] - C0[1]; bq = ox * ux + oz * uz; dist = -bq + math.sqrt(bq * bq - (ox * ox + oz * oz - rin * rin))
        ex = (c[0] + ux * dist, c[1] + uz * dist)
        if min(seg_dist(ex, pts[i], pts[(i + 1) % n]) for i in range(n)) < T / 2 + 0.4: continue
        vx, vz = -uz, ux; r0, r1 = R - 0.1, dist + 0.4
        tr = [(c[0] + ux * r0 + vx * 0.35, c[1] + uz * r0 + vz * 0.35), (c[0] + ux * r1 + vx * 0.06, c[1] + uz * r1 + vz * 0.06),
              (c[0] + ux * r1 - vx * 0.06, c[1] + uz * r1 - vz * 0.06), (c[0] + ux * r0 - vx * 0.35, c[1] + uz * r0 - vz * 0.35)]
        cut.append((tr, y0, y1)); SLITS.append((t['id'], kk, round(math.degrees(dth)))); break
    return tuple(cut)
def tower_stair(t):
    st = t.get('stair')
    if not st: return
    c, R, P, a, N, rr, th0 = spiral(t); top = t['height']; rn = st['newel']
    pt = (lambda r, th: (c[0] + r * math.cos(th), c[1] + r * math.sin(th)))
    def wedge(pos, y0, y1):
        # (its top a slab of the capstones' lighter stone, so the treads read against the walls)
        t0, t1 = th0 + (pos - 0.5) * a, th0 + (pos + 0.5) * a
        ring = [pt(rn * 0.5, t0), pt(R + 0.03, t0), pt(R + 0.03, (t0 + t1) / 2), pt(R + 0.03, t1), pt(rn * 0.5, t1)]
        prism('masonry', ring, y0, y1 - 0.06)
        prism('cap', ring, y1 - 0.06, y1)
    for k in range(1, N + 1):                                # treads: step k at position k + 1
        hk = H + k * rr
        wedge(k + 1, H if k <= P - 3 else hk - 0.25, hk)
    wedge(N + 2, top - 0.25, top)                            # the landing at the top
    ring = lambda r: [pt(r, 2 * math.pi * q / 16) for q in range(16)]
    prism('masonry', ring(rn), H, top + 0.9)                 # the newel, standing up through the hatch
    g0, g1 = th0 + (N + 0.5) * a, th0 + (N + 2.5) * a        # the hatch's low wall, open where the stair comes out
    span = 2 * math.pi - (g1 - g0); K = 20
    for q in range(K):
        b0 = g1 + span * q / K; b1 = g1 + span * (q + 1) / K
        prism('masonry', [pt(R, b0), pt(R + 0.3, b0), pt(R + 0.3, b1), pt(R, b1)], top, top + 0.9)

# ---- towers
for t in S.get('towers', []):
    keep = part_begin(t['id'])
    k, r = t['sides'], t['radius']; cx, cz = t['at']
    ring = [(cx + r * math.cos(2 * math.pi * (q + 0.5) / k), cz + r * math.sin(2 * math.pi * (q + 0.5) / k)) for q in range(k)]
    prism('masonry', ring, 0.0, t['height'])
    if t.get('cap') == 'cone':
        o = 0.4; apex = (cx, t['height'] + r * 1.6, cz)
        rr = [(cx + (r + o) * math.cos(2 * math.pi * (q + 0.5) / k), cz + (r + o) * math.sin(2 * math.pi * (q + 0.5) / k)) for q in range(k)]
        for q in range(k):
            a, b = rr[q], rr[(q + 1) % k]
            poly('roof', [(a[0], t['height'], a[1]), (b[0], t['height'], b[1]), apex], (cx, t['height'], cz))
        poly('roof', [(x, t['height'], z) for x, z in rr], (cx, t['height'] + 1, cz))
    elif M:
        # merlons round the top, spaced as the curtain's (Dave, 9 Dec: "reduce the gaps between the merlons to
        # match the spacing on the battlement wall"; the octagon had one a side, 3.6 m apart): as many of the
        # wall's width round the tower's edge as leave gaps nearest the wall's, each following the edge
        # round a corner (in pieces, mitred inside)
        MWt, MGt, d = M.get('width', 1.0), M.get('gap', 0.8), M.get('depth', 0.5)
        Pm = sum(math.hypot(ring[(q + 1) % k][0] - ring[q][0], ring[(q + 1) % k][1] - ring[q][1]) for q in range(k))
        m = max(4, round(Pm / (MWt + MGt))); el = Pm / k; mit = d / math.cos(math.pi / k)
        def at_s(sv):        # the point sv along the edge, the inward normal of its side, and the vertex index if at one
            sv %= Pm; q = int(sv // el); f = (sv - q * el) / el; a, b = ring[q], ring[(q + 1) % k]
            return (a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f), q
        def inner(pnt, q, vertex):
            if vertex:
                l = math.hypot(pnt[0] - cx, pnt[1] - cz); return (pnt[0] - (pnt[0] - cx) / l * mit, pnt[1] - (pnt[1] - cz) / l * mit)
            a, b = ring[q], ring[(q + 1) % k]; ex, ez = b[0] - a[0], b[1] - a[1]; L = math.hypot(ex, ez); nx, nz = -ez / L, ex / L
            if (cx - a[0]) * nx + (cz - a[1]) * nz < 0: nx, nz = -nx, -nz
            return (pnt[0] + nx * d, pnt[1] + nz * d)
        for q in range(m):
            s0 = (q + 0.5) * Pm / m - MWt / 2; s1 = s0 + MWt
            cuts = [s0] + [v * el for v in range(int(s0 // el) + 1, int(s1 // el) + 1)] + [s1]
            # (one solid, bent round a corner: two pieces sharing a face left the tower's mesh open, and the
            # exact boolean then cut the whole north watchtower away)
            cuts = [cv for j, cv in enumerate(cuts) if j == 0 or cv - cuts[j - 1] > 0.02]
            if s1 - cuts[-1] < 0.02 and len(cuts) > 1: cuts[-1] = s1
            outer, inn = [], []
            for j, sv in enumerate(cuts):
                at_v = 0 < j < len(cuts) - 1
                pnt, qv = at_s(sv if not at_v else sv)
                if at_v: pnt = ring[round(sv / el) % k]
                qside = int(((sv - 1e-6) if j == len(cuts) - 1 else sv) % Pm // el)
                outer.append(pnt); inn.append(inner(pnt, qside, at_v))
            prism('masonry', outer + inn[::-1], t['height'], t['height'] + M.get('height', 1.1))
    part_end(t['id'], keep, tower_cutters(t))
    tower_stair(t)

# ---- blocks: solid, or hollow round a building's rooms
def cells(u0, u1, v0, v1, holes):
    """The wall from u0..u1, v0..v1 as rectangles round the holes [(a, b, c, d)] (doors reach v0)."""
    out = []; us = sorted({u0, u1, *[h[0] for h in holes], *[h[1] for h in holes]})
    for a, b in zip(us, us[1:]):
        if b - a < 1e-6: continue
        m = (a + b) / 2; hs = [h for h in holes if h[0] <= m <= h[1]]
        if not hs: out.append((a, b, v0, v1)); continue
        top = max(h[3] for h in hs)
        if top < v1: out.append((a, b, top, v1))
    return out

for b in S.get('blocks', []):
    keep = part_begin(b['id'])
    x0, z0, x1, z1 = b['rect']; y0 = b.get('from', 0.0); Hb = b['height']
    sp = buildings.get(b['id'])
    if b.get('arch'):
        # an arched passage along z: the block's section, a round arch springing at `arch.spring`
        sx = b['arch']; r = (x1 - x0) / 2; cx = (x0 + x1) / 2; ys = sx['spring']
        sec = [(x0, ys)] + [(cx + r * math.cos(math.pi * (1 - q / 16)), ys + r * math.sin(math.pi * (1 - q / 16))) for q in range(1, 16)] + [(x1, ys), (x1, Hb), (x0, Hb)]
        for zz, toward in ((z0, z1), (z1, z0)):
            poly('masonry', [(x, y, zz) for x, y in sec], (cx, ys + r, toward))
        for q in range(len(sec)):
            a, c = sec[q], sec[(q + 1) % len(sec)]
            # side faces: outward from the section's inside (the soffit faces down into the passage)
            inside = (cx, (ys + r + Hb) / 2, (z0 + z1) / 2)
            f = poly('masonry', [(a[0], a[1], z0), (c[0], c[1], z0), (c[0], c[1], z1), (a[0], a[1], z1)])
            # (`inside` is in the masonry over the arch, so every face, the soffit too, faces away from it: the
            # soffit had been flipped to face up into the stone and was culled from below, the passage open to the
            # sky, seen with the portcullis; Dave, 11 Dec: "should appear to be emerging from the ceiling")
            mid = f.calc_center_median(); cen = Vector(W(inside))
            if (mid - cen).dot(f.normal) < 0: f.normal_flip()
            # (the soffit, the arc's 16 strips, faces the arch's own centre: away from `inside` turned the strips
            # near the springing sideways into the wall, culled from the passage, and at its ends the strip above
            # hung in the air below the arch; Dave, 13 Dec: "the far end appears to protrude beyond the end of
            # the passageway")
            if q < 16:
                ctr = Vector(W((cx, ys, (z0 + z1) / 2)))
                if (ctr - mid).dot(f.normal) < 0: f.normal_flip()
        # the vertical faces either side of the passage below the spring are the gatehouse towers' own
    elif sp:
        # the shell's part of each wall: all but its inner lining (0.13 m, as js/buildings.js draws it), so
        # the two never share a face
        t = sp['walls']['thickness'] - 0.13; Wd, Dd = sp['size']
        bx0, bz0 = sp['at'][0] - Wd / 2, sp['at'][1] - Dd / 2       # (yaw 0 only)
        doors = [d for d in sp['storeys'][0].get('doors', []) if d['at'][0] < 0.05 or d['at'][0] > Wd - 0.05 or d['at'][1] < 0.05 or d['at'][1] > Dd - 0.05]
        hole_top = GROUND + DOOR_H
        sides = [('z', 0.0, (0, Wd)), ('z', Dd, (0, Wd)), ('x', 0.0, (t, Dd - t)), ('x', Wd, (t, Dd - t))]
        for axis, at, (u0, u1) in sides:
            holes = []
            for d in doors:
                on = abs(d['at'][1] - at) < 0.05 if axis == 'z' else abs(d['at'][0] - at) < 0.05
                if not on: continue
                u = d['at'][0] if axis == 'z' else d['at'][1]; w = d.get('width', 0.95)
                holes.append((u - w / 2, u + w / 2, 0.0, hole_top))
            for a, c, v0, v1 in cells(u0, u1, 0.0, Hb, holes):
                if axis == 'z':
                    zz0 = bz0 + (0 if at == 0 else Dd - t); box('masonry', bx0 + a, v0, zz0, bx0 + c, v1, zz0 + t)
                else:
                    xx0 = bx0 + (0 if at == 0 else Wd - t); box('masonry', xx0, v0, bz0 + a, xx0 + t, v1, bz0 + c)
        box('masonry', bx0 + t, Hb - 0.6, bz0 + t, bx0 + Wd - t, Hb, bz0 + Dd - t)        # roofed over
    else:
        box('masonry', x0, y0, z0, x1, Hb, z1)
    if b.get('roof') == 'gable':
        pitch = math.radians(b.get('pitch', 40)); o = 0.4
        along_x = (x1 - x0) >= (z1 - z0)
        span = (z1 - z0) if along_x else (x1 - x0); hR = span / 2 * math.tan(pitch)
        c = ((x0 + x1) / 2, Hb + hR / 2, (z0 + z1) / 2)
        if along_x:
            zm = (z0 + z1) / 2
            for ze in (z0 - o, z1 + o):
                poly('roof', [(x0 - o, Hb - o * math.tan(pitch), ze), (x1 + o, Hb - o * math.tan(pitch), ze), (x1 + o, Hb + hR, zm), (x0 - o, Hb + hR, zm)], c)
            for xe in (x0, x1):
                poly('masonry', [(xe, Hb, z0), (xe, Hb, z1), (xe, Hb + hR, zm)], c)
        else:
            xm = (x0 + x1) / 2
            for xe in (x0 - o, x1 + o):
                poly('roof', [(xe, Hb - o * math.tan(pitch), z0 - o), (xe, Hb - o * math.tan(pitch), z1 + o), (xm, Hb + hR, z1 + o), (xm, Hb + hR, z0 - o)], c)
            for ze in (z0, z1):
                poly('masonry', [(x0, Hb, ze), (x1, Hb, ze), (xm, Hb + hR, ze)], c)
    elif b.get('roof') == 'leanTo':
        # a lean-to against the curtain (the stables; Dave, 13 Dec: "a small stables (for horses) inside the castle
        # wall ... against the battlement wall beyond the chapel's altar"): the block's front (x0) its eaves at its
        # height, the roof rising east to `high` where it meets the curtain's inner face (edge `against`); the
        # wedge between the block's back (x1) and that face, which runs a little askew, filled with stone up to the
        # roof, and the end walls carried up under it. (yaw 0, the curtain to the east)
        e = b['against']; ia, ib = IN[e], IN[(e + 1) % n]
        def xin(z): return ia[0] + (ib[0] - ia[0]) * (z - ia[1]) / (ib[1] - ia[1])
        hi_ = b['high']; o = 0.4
        def yat(x, z): return Hb + (x - x0) * (hi_ - Hb) / (xin(z) - x0)
        if xin(z0) > x1 + 0.01 or xin(z1) > x1 + 0.01:
            prism('masonry', [(x1, z0), (max(xin(z0), x1 + 0.01), z0), (max(xin(z1), x1 + 0.01), z1), (x1, z1)], 0.0, hi_)
        tt = sp['walls']['thickness'] - 0.13 if sp else 0.6
        for zz, zi in ((z0, z0 + tt), (z1, z1 - tt)):                # (the end walls up to the roof's slope)
            for zf in (zz, zi):
                poly('masonry', [(x0, Hb, zf), (x1, Hb, zf), (x1, yat(x1, zz), zf)], ((x0 + x1) / 2, Hb, (zz + zi) / 2))
            poly('masonry', [(x0, Hb, zz), (x1, yat(x1, zz), zz), (x1, yat(x1, zz), zi), (x0, Hb, zi)], ((x0 + x1) / 2, Hb - 1, (zz + zi) / 2))
        box('masonry', x1 - tt, Hb, z0, x1, min(yat(x1, z0), yat(x1, z1)), z1)   # (the back wall up under the roof)
        sl = (hi_ - Hb) / (xin((z0 + z1) / 2) - x0)
        c = ((x0 + x1) / 2, Hb - 2.0, (z0 + z1) / 2)
        A, B_ = (x0 - o, Hb - o * sl, z0 - o), (x0 - o, Hb - o * sl, z1 + o)
        C_, D_ = (xin(z1 + o), hi_, z1 + o), (xin(z0 - o), hi_, z0 - o)
        poly('roof', [A, B_, C_], c); poly('roof', [A, C_, D_], c)
        # (its underside too, seen from the yard under the eaves: 15 cm down, the roof's thickness, its edges closed;
        # 2 cm down, it fought the top for the depth buffer seen from afar, flickering in the fly-in: Dave, 13 Dec)
        cu = ((x0 + x1) / 2, hi_ + 5, (z0 + z1) / 2); d = 0.15
        dn = lambda P: (P[0], P[1] - d, P[2])
        poly('roof', [dn(A), dn(B_), dn(C_)], cu); poly('roof', [dn(A), dn(C_), dn(D_)], cu)
        mid = ((A[0] + C_[0]) / 2, (A[1] + C_[1]) / 2 - d / 2, (A[2] + C_[2]) / 2)
        for P, Q in ((A, B_), (B_, C_), (C_, D_), (D_, A)):      # (the fascia round it, facing out)
            poly('roof', [P, Q, dn(Q), dn(P)], mid)
    elif b.get('crenellated') and M:
        d = M.get('depth', 0.5)
        ring = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        for q in range(4):
            a, c = ring[q], ring[(q + 1) % 4]
            dx, dz = ((x0 + x1) / 2 - (a[0] + c[0]) / 2), ((z0 + z1) / 2 - (a[1] + c[1]) / 2); l = math.hypot(dx, dz)
            merlons_along(a, c, Hb, M.get('width', 1.0), M.get('gap', 0.8), M.get('height', 1.1), d, (dx / l if abs(dx) > abs(dz) else 0, dz / l if abs(dz) >= abs(dx) else 0))
    part_end(b['id'], keep)

# ---- out
for kind, bm in meshes.items():
    me = bpy.data.meshes.new(kind); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = False
    ob = bpy.data.objects.new(kind, me); bpy.context.scene.collection.objects.link(ob)
    mat = bpy.data.materials.new(kind); mat.use_nodes = True
    mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.42, 0.40, 0.37, 1) if kind == 'masonry' else (0.6, 0.58, 0.52, 1) if kind == 'cap' else (0.12, 0.13, 0.15, 1)
    me.materials.append(mat)
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT')
print('arrow slits', SLITS)
print('castle shell ->', dst)
