"""Spiral stairs up the castle's wall-walk towers (Dave, 9 Dec: "The towers on the battlements should have a
short passageway to a spiral stone staircase to the top of the towers where defenders can look out over
the land"). For each tower the walk passes through (shell.json walk.through), finds where a round
stairwell fits beside the walk's passage: the largest well (radius up to 1.6 m) at least 0.7 m inside
the tower's face, on whichever side of the walk has room, with a short side passage (at least 0.5 m)
from the walk to it. Writes it to the tower as `stair`: { at, radius, side ("in": through the inner
parapet, "out": through the merlons), edge, along (where the passage leaves the walk, m along that
edge of the centreline), dir (unit x, z: from the walk to the well), width (the passage's) }.

    python3 py/castle_tower_stairs.py scenes/castle/shell.json
"""
import json, math, sys

path = sys.argv[1]; S = json.load(open(path))
C = S['curtain']; pts = C['centreline']; n = len(pts); T = C['thickness']
MD = C.get('merlons', {}).get('depth', 0.5); PD = S['walk'].get('parapet', {}).get('depth', 0.4)
area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
s_in = 1 if area > 0 else -1          # inward is to the left of the centreline's way when it runs anticlockwise (x east, z south)

def nearest(p):
    best = None
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]; ux, uz = b[0] - a[0], b[1] - a[1]; L = math.hypot(ux, uz)
        t = max(0, min(L, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uz) / L)); q = (a[0] + ux / L * t, a[1] + uz / L * t)
        inward = (-uz / L * s_in, ux / L * s_in); side = (p[0] - q[0]) * inward[0] + (p[1] - q[1]) * inward[1]
        d = math.hypot(p[0] - q[0], p[1] - q[1])
        if best is None or d < best[0]: best = (d, i, t, q, side)
    return best

def check_sign():
    # inward must point into the castle: the inner offset of the centreline encloses less area
    a, b = pts[0], pts[1]; L = math.hypot(b[0] - a[0], b[1] - a[1]); m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    v = (-(b[1] - a[1]) / L * s_in, (b[0] - a[0]) / L * s_in); p = (m[0] + v[0] * 3, m[1] + v[1] * 3)
    inside = False
    for i in range(n):
        (xi, zi), (xj, zj) = pts[i], pts[i - 1]
        if (zi > p[1]) != (zj > p[1]) and p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi: inside = not inside
    assert inside, 'inward points outward'
check_sign()

for t in S['towers']:
    if t['id'] not in S['walk'].get('through', []): continue
    cx, cz = t['at']; r = t['radius']; best = None
    for i in range(-70, 71):
        for j in range(-70, 71):
            p = (cx + i * 0.1, cz + j * 0.1); dc = math.hypot(p[0] - cx, p[1] - cz)
            d, e, al, q, side = nearest(p)
            band = T / 2 - (PD if side > 0 else MD)            # the walk's clear band reaches this far from the centreline
            R = min(r - 0.7 - dc, d - band - 0.5)
            if best is None or R > best[0]: best = (R, p, d, e, al, q, side)
    R0, p, d, e, al, q, side = best
    R = min(1.6, math.floor(R0 * 20) / 20)
    u = ((p[0] - q[0]) / d, (p[1] - q[1]) / d); band = T / 2 - (PD if side > 0 else MD)
    k = band + 0.5 + R                                          # as near the walk as the tower allows
    while math.hypot(q[0] + u[0] * k - cx, q[1] + u[1] * k - cz) + R > r - 0.7 + 1e-9: k += 0.05
    c = (q[0] + u[0] * k, q[1] + u[1] * k)
    t['stair'] = {'at': [round(c[0], 3), round(c[1], 3)], 'radius': R, 'side': 'in' if side > 0 else 'out', 'edge': e, 'along': round(al, 3),
                  'dir': [round(u[0], 4), round(u[1], 4)], 'width': 1.2, 'newel': 0.18, 'rise': 0.2, 'perTurn': 14}
    print(t['id'], t['stair'], 'passage %.2f m' % (k - band - R))
json.dump(S, open(path, 'w'), indent=1)
