"""
Cutting a figure's mesh along a line and joining a new piece to the cut (Dave, 23 Dec: "Would it make sense to develop a specialist tool for
cutting and joining meshes"; notes/medieval-avatars.md). Works on the game's own mesh (data/bodies/*.mesh.bin), numpy only, so its
triangles can be named by number: js/avatar.js applyGarments leaves out those in the garments file's `drop`.

The line is where a function of place is nought. A vertex that lies near it is slid along an edge to it (Dave: "it is okay to move back the
vertices that stick out a lot ... just a matter of adjusting the UV values as the vertex is moved back"); an edge crossed far from both its ends is
split. Either way texture coordinates and weights are taken from the old surface at the new place, so the picture stays where it was.
"""
import struct
import numpy as np

class Mesh:
    """P places, UV, BI/BW bones and weights (four each), T triangles, MAT each triangle's material, SRC the triangle of the file each came from."""
    def __init__(self, path):
        b = open(path, 'rb').read(); assert b[:4] == b'MESH'; _, V, I, B, M = struct.unpack_from('<5I', b, 4); o = 24 + 64 + B * (4 + 4 * (3 + 4 + 3 + 16 + 16))
        def names(n):
            nonlocal o; out = []
            for _ in range(n): l = struct.unpack_from('<H', b, o)[0]; out.append(b[o + 2:o + 2 + l].decode()); o += 2 + l
            o = (o + 3) & ~3; return out
        self.bones = names(B); mats = [struct.unpack_from('<3I', b, o + 12 * m) for m in range(M)]; o += 12 * M; self.mats = names(M); names(M)
        def take(t, n):
            nonlocal o; a = np.frombuffer(b, t, n, o).copy(); o += a.nbytes; return a
        self.P = take('<f4', 3 * V).reshape(-1, 3).astype(float); N = take('<u4', V); self.UV = take('<f4', 2 * V).reshape(-1, 2).astype(float); bi, bw = take('<u4', V), take('<u4', V); T = take('<u4', I).reshape(-1, 3).astype(int)
        q = lambda a: np.stack([(a >> (8 * k)) & 255 for k in range(4)], 1); W = np.zeros((V, B)); bi, bw = q(bi), q(bw) / 255
        for k in range(4): np.add.at(W, (np.arange(V), bi[:, k]), bw[:, k])
        self.W, self.T, self.SRC, self.MAT = W, T, np.arange(len(T)), np.full(len(T), -1)
        for m, (f, c, _) in enumerate(mats): self.MAT[f // 3:(f + c) // 3] = m
        h = lambda k: ((N >> (16 * k)) & 0xffff).astype(np.uint16).astype(np.int16) / 32767.0; x, y = h(0), h(1); z = 1 - np.abs(x) - np.abs(y); t = np.maximum(-z, 0)
        self.N = np.stack([x - np.sign(x) * t, y - np.sign(y) * t, z], 1); self.N /= np.linalg.norm(self.N, axis=1, keepdims=True); self.T0, self.moved = T.copy(), np.zeros(V, bool)
    def move(self, moves):
        """The body's own vertices reshaped (bodyMove: old place, new place, normal), as the game does it."""
        old = np.array([m[:3] for m in moves]); new = np.array([m[3:9] for m in moves]); n = 0
        for i, p in enumerate(self.P.copy()):
            d = np.abs(old - p).sum(1); k = d.argmin()
            if d[k] < 3e-4: self.P[i], self.N[i] = new[k, :3], new[k, 3:]; n += 1
        return n
    def twins(self):
        """Each vertex's place number: a texture seam's copies share one."""
        _, k = np.unique(np.round(self.P, 5), axis=0, return_inverse=True); return k.ravel()

    def cut(self, f, tris, slide=0.3):
        """The triangles tris cut along f(places) = 0. slide: a vertex whose nearest crossing is less than this share of the edge away goes to it.
        Returns (below, above, slid, split): the triangles (numbers in the new T) on each side of the line, and how many of each were done."""
        P, T = self.P, self.T; tris = np.asarray(tris); F = np.full(len(P), np.nan); used = np.unique(T[tris]); F[used] = f(P[used]); tw = self.twins(); lone = lambda p: float(f(p[None])[0])
        def cross(i, j):
            """How far along the edge i-j the line lies (found by halving: f need not run evenly along it)."""
            a, b, sa = 0.0, 1.0, np.sign(F[i])
            for _ in range(24): m = (a + b) / 2; a, b = (m, b) if np.sign(lone(P[i] * (1 - m) + P[j] * m)) == sa else (a, m)
            return (a + b) / 2
        # --- slide: by place, so every copy goes with it; each copy's texture place read off its own old triangles
        best = {}
        for a, b in {tuple(sorted(e)) for t in T[tris] for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0]))}:
            if F[a] * F[b] >= 0: continue
            c = cross(a, b)
            for i, j, s in ((a, b, c), (b, a, 1 - c)):
                if s < slide and s < best.get(tw[i], (1,))[0]: best[tw[i]] = (s, P[i] * (1 - s) + P[j] * s)
        of = {}
        for k in tris:
            for i in T[k]: of.setdefault(i, []).append(k)
        P0, UV0, W0 = P.copy(), self.UV.copy(), self.W.copy(); n = 0
        for i in used:
            if tw[i] not in best: continue
            q = best[tw[i]][1]; got = min((self._on(P0[T[k]], q) + (k,) for k in of[i]), key=lambda g: g[0]); w = got[1]; t = T[got[2]]
            self.moved[i:i + 1] = True; P[i] = q; self.UV[i] = w @ UV0[t]; self.W[i] = np.clip(w, 0, 1) @ W0[t] / np.clip(w, 0, 1).sum(); F[i] = 0.0; n += 1
        # --- split what is still crossed
        side = np.zeros(len(T), int); side[tris] = np.sign(F[T[tris]].sum(1)).astype(int); P, UV, W, out, src, mat, gone, edge, oside = list(P), list(self.UV), list(self.W), [], [], [], [], {}, []; F = list(F)
        def mid(i, j):
            i, j = min(i, j), max(i, j)
            if (i, j) not in edge:
                s = cross(i, j); edge[i, j] = len(P); P.append(P[i] * (1 - s) + P[j] * s); UV.append(UV[i] * (1 - s) + UV[j] * s); W.append(W[i] * (1 - s) + W[j] * s); F.append(0.0)
            return edge[i, j]
        for k in tris:
            t = T[k]; s = [np.sign(F[i]) for i in t]
            if 1 not in s or -1 not in s: continue
            gone.append(k)
            if 0 in s: r = s.index(0); a, b, c = (t[(r + q) % 3] for q in range(3)); m = mid(b, c); new = [(a, b, m), (a, m, c)]
            else: r = next(q for q in range(3) if s.count(s[q]) == 1); a, b, c = (t[(r + q) % 3] for q in range(3)); u, v = mid(a, b), mid(a, c); new = [(a, u, v), (u, b, c), (u, c, v)]
            out += new; src += [self.SRC[k]] * len(new); mat += [self.MAT[k]] * len(new); oside += [int(np.sign(sum(F[i] for i in q))) for q in new]
        self.P, self.UV, self.W = np.array(P), np.array(UV), np.array(W); keep = np.ones(len(T), bool); keep[gone] = False
        self.T = np.concatenate([T[keep], np.array(out, int).reshape(-1, 3)]); self.SRC = np.concatenate([self.SRC[keep], np.array(src, int)]); self.MAT = np.concatenate([self.MAT[keep], np.array(mat, int)])
        side = np.concatenate([np.array(side)[keep], np.array(oside, int)]); self.on = np.nonzero(np.array(F) == 0)[0]
        return np.nonzero(side < 0)[0], np.nonzero(side > 0)[0], n, len(gone)
    def changes(self, gone):
        """With the triangles gone (numbers in T) taken out: which of the file's own triangles the game must leave out, and the triangles to add for them."""
        left = np.ones(len(self.T), bool); left[gone] = False; V0 = len(self.moved); same = (self.T < V0).all(1); same[same] = ~self.moved[self.T[same]].any(1) & (self.T[same] == self.T0[self.SRC[same]]).all(1)
        drop = np.ones(len(self.T0), bool); drop[self.SRC[left & same]] = False; return np.nonzero(drop)[0], self.T[left & ~same], self.MAT[left & ~same]
    @staticmethod
    def zip(a, b):
        """A strip of triangles between two rows of points, given by how far along each is (both rising, from the same start to the same end): (row, number) corners."""
        i = j = 0; out = []
        while i < len(a) - 1 or j < len(b) - 1:
            if j == len(b) - 1 or (i < len(a) - 1 and a[i] + a[i + 1] <= b[j] + b[j + 1]): out.append(((0, i), (0, i + 1), (1, j))); i += 1
            else: out.append(((0, i), (1, j + 1), (1, j))); j += 1
        return out
    @staticmethod
    def _on(p, q):
        """How far q is from the triangle p, and its place in it (three weights)."""
        a, e = p[0], np.stack([p[1] - p[0], p[2] - p[0]], 1); s, *_ = np.linalg.lstsq(e, q - a, rcond=None); w = np.array([1 - s.sum(), *s]); c = np.clip(w, 0, None); c /= c.sum(); return np.linalg.norm(c @ p - q), w if w.min() > -0.05 else c
    def rim(self, tris, cut=True):
        """The loose edges of the triangles tris that lie on the last cut (cut=False: all its loose edges), as rings of vertices in order (by place; a seam's copies as one)."""
        tw = self.twins(); e = {}
        for t in self.T[np.asarray(tris)]:
            for i, j in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
                if tw[i] != tw[j]: k = (min(tw[i], tw[j]), max(tw[i], tw[j])); e.setdefault(k, []).append((i, j))
        ok = np.zeros(len(self.P), bool); ok[self.on if cut else slice(None)] = True; nb, rep = {}, {}
        for k, v in e.items():
            if len(v) == 1 and ok[v[0][0]] and ok[v[0][1]]:
                for a, b in (k, k[::-1]): nb.setdefault(a, []).append(b)
                rep[tw[v[0][0]]], rep[tw[v[0][1]]] = v[0]
        rings, seen = [], set()
        for a in nb:
            if a in seen: continue
            r = [a]; seen.add(a)
            for way in (1, 0):
                while True:
                    nx = [b for b in nb[r[-1]] if b not in seen]
                    if not nx: break
                    r.append(nx[0]); seen.add(nx[0])
                if way: r.reverse()
            rings.append(([rep[q] for q in r], r[-1] in nb[r[0]] and len(r) > 2))
        return sorted(rings, key=lambda r: -len(r[0]))
