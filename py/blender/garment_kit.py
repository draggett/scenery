"""
What the garment scripts share (Dave, 23 Dec: the groom, the rider and the alewife, from his Gemini pictures): a Rocketbox
body in its rest pose, pieces built round it as grids of points, each painted from the front, back and side pictures it was
measured in, and the files js/avatar.js reads (OUTFITS garments, garmentTexture). lord_, lady_, monk_ and nun_garments.py came
first and each has its own copy of the older parts of this.
"""
import bpy, os, json, math, glob
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mesh_cut import Mesh
from cuff_line import Cuff, INSIDE

RB = '../head/data/avatars/rocketbox/Assets/Avatars'

class Kit:
    def __init__(self, body, pictures, guide_dir, free, tex=2048, parti=None):
        """pictures: the front picture's path (with -back and -side beside it); free: the body texture's free corner (x0, y0, x1, y1), rows top first; parti: the module, for clothes in two colours."""
        self.TEX, self.FREE, self.body = tex, free, body
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.fbx(filepath=glob.glob(f'{RB}/*/{body}/Export/{body}.fbx')[0], use_anim=False, automatic_bone_orientation=False)
        self.arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); ob = self.ob = next(o for o in bpy.data.objects if o.type == 'MESH')
        me = self.me = ob.data; M = np.array(ob.matrix_world)
        self.CO = np.array([v.co for v in me.vertices]) @ M[:3, :3].T + M[:3, 3]
        self.VN = np.array([v.normal for v in me.vertices]) @ M[:3, :3].T; self.VN /= np.linalg.norm(self.VN, axis=1, keepdims=True) + 1e-9
        gname = {g.index: g.name for g in ob.vertex_groups}; self.WTS = []
        for v in me.vertices:
            gs = sorted(((g.weight, gname[g.group]) for g in v.groups if g.weight > 0), reverse=True)[:4]; s = sum(w for w, _ in gs) or 1
            self.WTS.append([(n, w / s) for w, n in gs])
        self.dom = [w[0][0] if w else '' for w in self.WTS]
        fr = json.load(open(os.path.join(guide_dir, f'{body.lower()}-frame.json'))); self.C, self.SCALE = np.array(fr['centre']), fr['ortho_scale']
        self.FS = -1 if fr['front_from'] == '-y' else 1; self.SS = 1 if fr.get('side_from', '+x') == '+x' else -1
        def load(p):
            im = bpy.data.images.load(p); w, h = im.size; return np.array(im.pixels[:], np.float32).reshape(h, w, 4)[::-1, :, :3]
        self.pics = {v: load(pictures.replace('-front', f'-{v}')) for v in ('front', 'back', 'side')}
        self.parti = parti
        if parti: self.pics = {v: parti.plain(q, v) for v, q in self.pics.items()}
        self.atlas = np.zeros((tex, tex, 4), np.float32); self.slots = {}; self.x = free[0]
        self.parts, self.P, self.UV, self.BW, self.TRI, self.jobs, self.moves = {}, [], [], [], [], [], []; self.drop, self.nrm, self.strung, self.own, self.on_head, self.same = [], {}, [], {}, [], []   # (the body's own triangles left out; normals given, not worked out: mesh_cut.py)

    def bone(self, n): return np.array(self.arm.matrix_world @ self.arm.data.bones[n].head_local)
    def pool(self, test): return np.array([i for i, n in enumerate(self.dom) if test(n, self.CO[i])])
    def tree(self, test):
        """The body's own surface (its triangles all of whose corners pass), to cast rays at."""
        self.me.calc_loop_triangles(); T = [t.vertices[:] for t in self.me.loop_triangles if all(test(self.dom[v], self.CO[v]) for v in t.vertices)]
        return BVHTree.FromPolygons([Vector(p) for p in self.CO], T)
    @staticmethod
    def far(tree, o, d, reach=0.5):
        """How far out from o the surface's furthest crossing along d is, or None."""
        o, d = Vector(o), Vector(d).normalized(); h = tree.ray_cast(o + d * reach, -d, reach); return None if h[0] is None else reach - h[3]
    def weights(self, p, pool, k=8):
        d = np.linalg.norm(self.CO[pool] - p, axis=1); o = np.argsort(d)[:k]; acc = {}
        for i in o:
            for n, w in self.WTS[pool[i]]: acc[n] = acc.get(n, 0) + w / (d[i] + 0.004)
        t = sorted(acc.items(), key=lambda q: -q[1])[:4]; s = sum(w for _, w in t); return [(n, w / s) for n, w in t]

    # --- the woman's body reshaped (bodyMove: old place, new place, new normal; js/avatar.js applyGarments), as lady_ and nun_garments.py first did
    def move(self, i, q, n):
        """Vertex i to q, its normal n; moved twice, its one entry is changed."""
        if not hasattr(self, 'mi'): self.mi = {}
        n = np.asarray(n, float) / (np.linalg.norm(n) + 1e-12); e = [*np.round(q, 5), *np.round(n, 4)]
        if i in self.mi: self.moves[self.mi[i]][3:] = e
        else: self.mi[i] = len(self.moves); self.moves.append([*np.round(self.CO[i], 5), *e])
        self.CO[i] = q; self.VN[i] = n
    def flat_bun(self, z0=1.565, z1=1.705, y_from=0.065):
        """Her bun, 7 cm proud of the skull, brought onto the skull's back (nun_garments.py's circle)."""
        CO = self.CO; hv = self.pool(lambda n, p: p[2] > self.bone('Bip01 Head')[2] - 0.04 and not any(k in n for k in ('Arm', 'Hand', 'Finger')))
        back = lambda z: CO[hv[(np.abs(CO[hv, 2] - z) < 0.006) & (np.abs(CO[hv, 0]) < 0.03)], 1].max()
        (a1, b1), (a2, b2), (a3, b3) = [(z, back(z)) for z in (z1 + 0.005, z1 + 0.02, z0 - 0.005)]
        zc, yc = np.linalg.solve([[2 * (a2 - a1), 2 * (b2 - b1)], [2 * (a3 - a1), 2 * (b3 - b1)]], [a2 ** 2 - a1 ** 2 + b2 ** 2 - b1 ** 2, a3 ** 2 - a1 ** 2 + b3 ** 2 - b1 ** 2]); R = math.hypot(a1 - zc, b1 - yc)
        hx = np.abs(CO[hv[np.abs(CO[hv, 2] - (z0 + z1) / 2) < 0.01], 0]).max() + 0.005; k = 0
        for i in hv:
            x, y, z = CO[i]
            if not z0 < z < z1 or y < y_from or abs(z - zc) > R: continue
            yb = yc + math.sqrt(R * R - (z - zc) ** 2); yt = yc + (yb - yc) * math.sqrt(max(0.0, 1 - (x / hx) ** 2)) - 0.002
            if y > yt: self.move(i, np.array([x, yt, z]), (x / hx ** 2, (yt - yc) / max(1e-3, yb - yc) ** 2, (z - zc) / R ** 2)); k += 1
        print('bun flattened:', k, 'vertices', flush=True)
    def torso(self, Z, A, F, B, low, high, side_high, p=2.3, strings=-0.009):
        """The torso from the heights low to high brought onto a loose gown's shape: at each height in Z its half width A, its front F and back B (y),
        rounded across. Easing out over the ends (pairs of heights); at the sides already by side_high, under the arms. The base body's bikini, the
        only surface there under it, comes with it, its strings above go under the skin."""
        CO, me = self.CO, self.me; limb = np.array([any(k in n for k in ('Arm', 'Hand', 'Finger', 'Forearm', 'Twist')) for n in self.dom]); ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
        uvl = me.uv_layers.active.data; vuv = {}; own = [('body' in m.name.lower()) for m in me.materials]
        for poly in me.polygons:
            if not own[poly.material_index]: continue                # (the head's bib has the same places in its own picture: it had been taken for bikini, and folded up)
            for li in poly.loop_indices: vuv.setdefault(me.loops[li].vertex_index, []).append(tuple(uvl[li].uv))
        isl = lambda q: 0.765 < 1 - q[1] < 0.85 and 0.28 < q[0] < 0.73
        bik = np.array([i in vuv and any(isl(q) for q in vuv[i]) for i in range(len(CO))]); cups = np.array([i in vuv and all(isl(q) for q in vuv[i]) for i in range(len(CO))])
        def f(q):
            a, fr, bk = np.interp(q[2], Z, A), np.interp(q[2], Z, F), np.interp(q[2], Z, B); yc, b = (fr + bk) / 2, (bk - fr) / 2; return (abs(q[0]) / a) ** p + (abs(q[1] - yc) / b) ** p, yc
        def w_(x, z): return ease(*low, z) * (1 - ease(*high, z)) * (1 - ease(*side_high, z) * ease(0.09, 0.14, abs(x)))
        skin = np.nonzero(~cups & ~limb)[0]; n_ = [0, 0]; near = {i: skin[np.argmin(np.linalg.norm(CO[skin] - CO[i], axis=1))] for i in np.nonzero(bik)[0]}; old = CO.copy(), self.VN.copy()
        for i in np.nonzero(~limb & (CO[:, 2] > low[0]) & (CO[:, 2] < high[1]))[0]:
            q = old[0][i]; w = float(w_(q[0], q[2])); b0, nn = q, old[1][i]
            if bik[i]: j = near[i]; b0, nn = old[0][j] - 0.006 * old[1][j], old[1][j]
            if w < 0.01 and not bik[i]: continue
            v, yc = f(q); d = np.array([q[0], q[1] - yc, 0]); t = q + d * (max(v, 1e-6) ** (-1 / p) - 1); g = np.array([f(t + e)[0] - f(t - e)[0] for e in np.eye(3) * 0.003]); g /= np.linalg.norm(g) + 1e-12
            self.move(i, (1 - w) * b0 + w * t, (1 - w) * nn + w * g); n_[0] += 1
        for i in np.nonzero(bik & (old[0][:, 2] >= high[0] - 0.015))[0]: j = near[i]; self.strung.append(old[0][i]); self.move(i, CO[j] + strings * self.VN[j], self.VN[j]); n_[1] += 1   # (under the skin as it is now; or level with it, where the seam they hid would show)
        if strings > -0.005:                                         # (level with the skin: one even normal over them and the rims they lay on, or they shade as a cord)
            S_ = CO[np.nonzero(bik & (old[0][:, 2] >= high[0] - 0.015))[0]]; hv = np.nonzero((CO[:, 2] > high[0] - 0.03) & (CO[:, 2] < high[0] + 0.2) & ~limb)[0]; far_ = np.array([np.linalg.norm(S_ - CO[i], axis=1).min() for i in hv]); src = hv[~bik[hv]]; vn = self.VN.copy()
            for i, d in zip(hv, far_):
                if d < 0.022: g = np.exp(-(np.linalg.norm(CO[src] - CO[i], axis=1) / 0.016) ** 2) * np.clip(vn[src] @ vn[i], 0, 1); k = (g[:, None] * vn[src]).sum(0); t = min(1, (0.022 - d) / 0.008); self.move(i, CO[i].copy(), (1 - t) * vn[i] + t * k / (np.linalg.norm(k) + 1e-9))
        # (laid flat, the cups' and band's rims fold over: each folded sliver's shortest edge drawn to a point, its twins at a texture seam with it)
        twin = {}
        for i in self.mi: twin.setdefault(tuple(self.moves[self.mi[i]][:3]), []).append(i)
        me.calc_loop_triangles(); T = [t.vertices[:] for t in me.loop_triangles if all(i in self.mi and low[1] < CO[i, 2] < high[0] for i in t.vertices)]; c = 0
        fold = lambda v: np.dot(np.cross(CO[v[1]] - CO[v[0]], CO[v[2]] - CO[v[0]]), self.VN[list(v)].sum(0)) < -1e-9
        for _ in range(8):
            for v in T:
                if not fold(v): continue
                a, b = min(((v[0], v[1]), (v[1], v[2]), (v[2], v[0])), key=lambda e: np.linalg.norm(CO[e[0]] - CO[e[1]]))
                if np.linalg.norm(CO[a] - CO[b]) < 0.012:
                    for i in twin[tuple(self.moves[self.mi[a]][:3])]: self.move(i, CO[b].copy(), self.VN[b]); c += 1
        for _ in range(6):                                           # (those left: drawn to a point whole, on a plain cloth)
            for v in T:
                if fold(v) and max(np.linalg.norm(CO[v[k]] - CO[v[k - 1]]) for k in range(3)) < 0.045:
                    q, nn = CO[list(v)].mean(0), self.VN[list(v)].sum(0); c += 1
                    for a in v:
                        for i in twin[tuple(self.moves[self.mi[a]][:3])]: self.move(i, q.copy(), nn)
        print('torso:', n_[0], 'vertices onto the gown,', n_[1], 'strings under the skin,', c, 'slivers closed,', sum(fold(v) for v in T), 'left', [np.round(CO[list(v)].mean(0), 3).tolist() for v in T if fold(v)][:8], flush=True)

    # --- the swatches
    def slot(self, k, w):
        """A strip of the free corner, w texels wide."""
        x0, y0, x1, y1 = self.FREE; assert self.x + w <= x1, f'no room for {k}: {self.x + w} > {x1}'
        self.slots[k] = (self.x + 4, y0 + 4, self.x + w - 4, y1 - 4); self.x += w + 6; return self.slots[k]
    def fill(self, k, img):
        """A swatch's pixels, to its margins too (filtering stays inside)."""
        x0, y0, x1, y1 = self.slots[k]; h, w = y1 - y0 + 8, x1 - x0 + 8; ys = np.clip(((np.arange(h) - 4) * img.shape[0] / (h - 8)).astype(int), 0, img.shape[0] - 1); xs = np.clip(((np.arange(w) - 4) * img.shape[1] / (w - 8)).astype(int), 0, img.shape[1] - 1)
        self.atlas[y0 - 4:y1 + 4, x0 - 4:x1 + 4, :3] = np.clip(img[ys][:, xs, :3], 0, 1); self.atlas[y0 - 4:y1 + 4, x0 - 4:x1 + 4, 3] = 1
    def uv(self, k, s, t):
        x0, y0, x1, y1 = self.slots[k]; return [(x0 + s * (x1 - x0)) / self.TEX, (y0 + t * (y1 - y0)) / self.TEX]

    # --- the pieces
    def grid(self, name, pts, slot, wts, inside, flip=False, tile=(1, 1), mirror=False):
        """pts: rows × columns of points, closed round by repeating the first column; triangles between, facing away from inside(row). uv: across, down (mirror: the swatch is one half, from the first column to the middle one, and the other half is its mirror image)."""
        R, C = len(pts), len(pts[0]); base, first = len(self.P), len(self.TRI)
        for r in range(R):
            for c in range(C):
                self.P.append(np.asarray(pts[r][c], float)); self.UV.append(self.uv(slot, (1 - abs(2 * c / (C - 1) - 1) if mirror else c / (C - 1)) * tile[0], r / (R - 1) * tile[1])); self.BW.append(wts[r][c])
        for r in range(R - 1):
            for c in range(C - 1):
                a = base + r * C + c; b, d, e = a + 1, a + C, a + C + 1
                for t in ((a, b, d), (b, e, d)):
                    p = [self.P[i] for i in t]; n = np.cross(p[1] - p[0], p[2] - p[0])
                    if np.linalg.norm(n) < 1e-10: continue
                    if (np.dot(n, sum(p) / 3 - inside(r)) < 0) != flip: t = (t[0], t[2], t[1])
                    self.TRI.append(t)
        self.parts.setdefault(name, []).append((first, len(self.TRI) - first))
    def see(self, v, X):
        """Points to a picture's (row, column)."""
        H, W = self.pics[v].shape[:2]; s = H / self.SCALE; row = H / 2 - (X[..., 2] - self.C[2]) * s
        if v == 'side': return row, W / 2 - (X[..., 1] - self.C[1]) * s * self.FS * self.SS
        return row, W / 2 + (X[..., 0] - self.C[0]) * s * (1 if v == 'front' else -1)
    def paint(self, slot, pts, keep, plain=None, sharp=4, views=('front', 'back', 'side'), gain=1.0, weave=None):
        """A grid's swatch from the pictures: each texel its point on the grid, its colour from whichever picture faces it, the more the squarer. keep(rgb,
        view) → which pixels are this piece's (not the skin or background beside it); a texel with none takes its nearest neighbour's (weave: a plain cloth; (view, box) a patch of it well seen, whose weave goes where no picture sees it squarely)."""
        x0, y0, x1, y1 = self.slots[slot]; h, w = y1 - y0, x1 - x0; G = np.asarray(pts, float); R, C = G.shape[:2]
        def at(A, S, T):
            r, c = T * (R - 1), S * (C - 1); r0, c0 = np.minimum(r.astype(int), R - 2), np.minimum(c.astype(int), C - 2); fr, fc = (r - r0)[..., None], (c - c0)[..., None]
            return (A[r0, c0] * (1 - fc) + A[r0, c0 + 1] * fc) * (1 - fr) + (A[r0 + 1, c0] * (1 - fc) + A[r0 + 1, c0 + 1] * fc) * fr
        N = np.cross(np.gradient(G, axis=0), np.gradient(G, axis=1)); N /= np.linalg.norm(N, axis=2, keepdims=True) + 1e-12
        if (N * (G - G.reshape(-1, 3).mean(0))).sum() < 0: N = -N
        S, T = np.meshgrid((np.arange(w) + 0.5) / w, (np.arange(h) + 0.5) / h); X, Nn = at(G, S, T), at(N, S, T); col, ws = np.zeros((h, w, 3)), np.zeros((h, w))
        for v in views:
            f = Nn[..., 1] * self.FS if v == 'front' else -Nn[..., 1] * self.FS if v == 'back' else np.abs(Nn[..., 0])
            r, c = self.see(v, X); pic = self.pics[v]; ok = keep(pic, v)
            r, c = np.clip(r, 0, pic.shape[0] - 1).astype(int), np.clip(c, 0, pic.shape[1] - 1).astype(int); q = np.clip(f, 0, 1) ** sharp * ok[r, c]; col += q[..., None] * pic[r, c]; ws += q
        got = ws > 0.004; out = np.where(got[..., None], col / np.maximum(ws, 1e-9)[..., None], 0); share = got.mean()
        if weave:   # (its shade evened from the texels well seen, near by; its weave its own there, else the picture's plain patch laid to scale)
            v, (a0, b0, a1, b1) = weave; q = self.pics[v][b0:b1, a0:a1]; k = np.exp(-(np.arange(-12, 13) / 6.0) ** 2); k /= k.sum(); bl = lambda A, ax: np.apply_along_axis(lambda x: np.convolve(np.pad(x, 12, mode='symmetric'), k, 'valid'), ax, A)
            fine = q - bl(bl(q, 0), 1); mm = self.SCALE / self.pics[v].shape[0]; across = np.linalg.norm(np.diff(G, axis=1), axis=2).sum(1).mean() / mm; down = np.linalg.norm(np.diff(G, axis=0), axis=2).sum(0).mean() / mm
            tri = lambda x, n: np.abs((x + n - 1) % (2 * n - 2) - (n - 1)); fy, fx = tri(T * down, fine.shape[0]), tri(S * across, fine.shape[1]); r0, c0 = np.minimum(fy.astype(int), fine.shape[0] - 2), np.minimum(fx.astype(int), fine.shape[1] - 2); fy, fx = (fy - r0)[..., None], (fx - c0)[..., None]
            tex = (fine[r0, c0] * (1 - fx) + fine[r0, c0 + 1] * fx) * (1 - fy) + (fine[r0 + 1, c0] * (1 - fx) + fine[r0 + 1, c0 + 1] * fx) * fy
            seen = np.clip((ws - 0.15) / 0.3, 0, 1); f_ = lambda n, m: np.exp(-(np.minimum(np.arange(n), n - np.arange(n)) / m) ** 2)
            def wide(A, sy=26, sx=9): B = np.concatenate([A, A[::-1]]); K_ = f_(2 * h, sy)[:, None] * f_(w, sx)[None]; return np.real(np.fft.ifft2(np.fft.fft2(B) * np.fft.fft2(K_)))[:h]
            n0 = wide(seen) + 1e-6; n1 = wide(seen, 60, 60) + 1e-6; low = np.stack([(wide(seen * out[..., c]) + 0.02 * wide(seen * out[..., c], 60, 60)) / (n0 + 0.02 * n1) for c in range(3)], 2)
            out = np.where((seen > 0)[..., None], low + (out - low) * seen[..., None], low) + tex * (1 - seen)[..., None]; got[:] = True
        for _ in range(400):
            if got.all() or not got.any(): break
            nb, n = np.zeros_like(out), np.zeros(got.shape)
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                g = np.roll(got, (dy, dx), (0, 1)); nb += np.roll(out, (dy, dx), (0, 1)) * g[..., None]; n += g
            new = ~got & (n > 0); out[new] = nb[new] / n[new][:, None]; got |= new
        if plain is not None and not got.any(): out[:] = plain
        if self.parti: out = self.parti.halves(out, X[..., 0], X[..., 2])
        self.fill(slot, out * gain); print(f'{slot}: {share:.0%} seen in the pictures', flush=True)
    def flatten(self, slot, power=0.4, lo=0.6, hi=1.3):
        """A plain cloth's own light and shade in the pictures lessened (the game lights it again): its middle colour, times what is left of each texel's lightness."""
        x0, y0, x1, y1 = self.slots[slot]; q = self.atlas[y0:y1, x0:x1, :3].copy(); M = np.median(q.reshape(-1, 3), 0); r = np.clip(q.mean(2) / M.mean(), lo, hi) ** power; self.fill(slot, M * r[..., None])
    def swatch(self, slot, v, box, gain=1.0):
        """A swatch cut from a picture: box x0, y0, x1, y1."""
        self.fill(slot, self.pics[v][box[1]:box[3], box[0]:box[2]] * gain)

    def place(self, v, r, c):
        """A front or back picture's (row, column) to a place's (x, z)."""
        H, W = self.pics[v].shape[:2]; s = H / self.SCALE; return self.C[0] + (np.asarray(c) - W / 2) / s * (1 if v == 'front' else -1), self.C[2] + (H / 2 - np.asarray(r)) / s
    def neckline(self, neck_z=None, chest_z=None, off=0.03, split=None, even_sides=True, soft=3):
        """Where skin meets cloth round the neck, found in the front and back pictures (Dave, 23 Dec: "The algorithm could first consider the texture boundary
        independent of existing vertices"). Two colours are read off each picture, the skin's on the neck and the cloth's on the chest, `off` to each side of
        the middle; down each column the edge is where a pixel passes half way from the one to the other, to a fraction of a pixel. Where something else lies over
        it (ties, hair) it is drawn across. Returns inside(place), as `sheet` wants, with .front and .back, (x, z) curves, and .half, how far out it goes."""
        nb, hb = self.bone('Bip01 Neck'), self.bone('Bip01 Head'); neck_z = neck_z or nb[2] * .45 + hb[2] * .55; chest_z = chest_z or nb[2] - .13; split = nb[1] if split is None else split; cur = {}
        for v in ('front', 'back'):
            pic = self.pics[v]; mid = lambda x, z: (lambda r, c: pic[int(r) - 3:int(r) + 4, int(c) - 3:int(c) + 4].reshape(-1, 3))(*self.see(v, np.array([x, 0, z])))
            S, K = (np.median(np.concatenate([mid(self.C[0] + o, z) for o in (-off, off)]), 0) for z in (neck_z, chest_z)); r0, r1 = (int(self.see(v, np.array([0, 0, z]))[0]) for z in (neck_z, chest_z))
            # (told apart by hue, whatever the light on them: skin -1, cloth 1; the white behind him, and what is neither, 0)
            sm = sum(np.roll(pic, (a, b), (0, 1)) for a in (-1, 0, 1) for b in (-1, 0, 1)) / 9; hue = lambda q: q / (q.sum(-1, keepdims=True) + 1e-6); d = hue(K) - hue(S); t = (hue(sm) - hue(S)) @ d / (d @ d); off_ = np.linalg.norm(hue(sm) - hue(S) - t[..., None] * d, axis=2) / np.linalg.norm(d)
            lab = np.where((sm.min(2) > .8) | (off_ > .8) | (t < -1) | (t > 2.2), 0, np.where(t < .5, -1, 1)); lum = pic.sum(2); xs, zs = [], []
            for x in np.arange(-.16, .1601, self.SCALE / pic.shape[0]):
                c = int(round(float(self.see(v, np.array([self.C[0] + x, 0, 0]))[1]))); q, l = lab[r0:r1, c], lum[r0:r1, c]
                k = [i for i in range(8, len(q) - 14) if (q[i - 8:i] == -1).mean() >= .75 and (q[i:i + 14] == 1).mean() >= .75 and (q[i - 8:i] == -1).sum() + (q[i:i + 8] == 1).sum() >= 14]
                if not k: continue
                i = max(k, key=lambda i: (q[i - 8:i] == -1).sum() + (q[i:i + 8] == 1).sum()); a, b = np.median(l[i - 8:i - 3]), np.median(l[i + 3:i + 8]); e = float(i)
                if a - b > .15:                                      # (and to a fraction of a pixel by the light, half way down)
                    w = [n for n in range(i - 4, i + 4) if l[n] >= (a + b) / 2 > l[n + 1]]
                    if w: n = min(w, key=lambda n: abs(n - i)); e = n + (l[n] - (a + b) / 2) / (l[n] - l[n + 1]) + .5
                xs.append(x); zs.append(float(self.place(v, r0 + e, c)[1]))
            xs, zs = np.array(xs), np.array(zs)
            for lim in (.02, .012, .008, .006, .005):                # (what hangs over it, a tie's end say, stands out from the curve of the rest)
                f = np.polynomial.Polynomial.fit(xs, zs, 6 if lim < .02 else 2, w=1 / (1 + (np.abs(zs - np.median(zs)) / .02) ** 2) if lim == .02 else None); ok = np.abs(zs - f(xs)) < lim + .1 * np.maximum(0, np.abs(xs) - .05); xs, zs = xs[ok], zs[ok]
            # (its end, where the neck runs out to one side: the last column of an unbroken run there, gaps of less than 3 cm allowed)
            m = int(np.abs(xs).argmin()); a, b = m, m
            while a > 0 and xs[a] - xs[a - 1] < .03: a -= 1
            while b + 1 < len(xs) and xs[b + 1] - xs[b] < .03: b += 1
            xs, zs = xs[a:b + 1], zs[a:b + 1]
            half = np.mean([max(xs), -min(xs)]); g = np.linspace(-half, half, 121); y = np.interp(g, xs, zs); y = (y + y[::-1]) / 2 if even_sides else y
            k = np.exp(-(np.arange(-3 * soft, 3 * soft + 1) / soft) ** 2); k /= k.sum(); pad = np.concatenate([2 * y[0] - y[3 * soft:0:-1], y, 2 * y[-1] - y[-2:-3 * soft - 2:-1]]); y = np.convolve(pad, k, 'valid')
            cur[v] = g, y; print(f'neckline, {v}: skin {S.round(2)}, cloth {K.round(2)}; {len(xs)} columns, out to {half:.3f}; high', [round(float(np.interp(x, g, y)), 4) for x in (0, .02, .04, .06, .08)], flush=True)
        half = max(cur[v][0][-1] for v in cur)
        def inside(p):
            g, y = cur['front' if p[1] < split else 'back']; x = p[0] - self.C[0]; return abs(x) < half and p[2] > np.interp(x, g, y)
        inside.front, inside.back, inside.half = cur['front'], cur['back'], half; return inside

    def off_head(self, M, head):
        """The bikini's strings lie on the head mesh's rim, point on point, and the game moves whatever stands in a place: the head's points left where they were."""
        hp = M.P[np.unique(M.T[M.MAT == head])]; st = np.array(self.strung).reshape(-1, 3); on = lambda A, p: len(A) and np.abs(A - p).sum(1).min() < 3e-4
        # (moves taken out: each point's number in the list with them, or a later move changes another point's; the jumper's back, 26 Dec)
        n, was = len(self.moves), {id(self.moves[k]): i for i, k in getattr(self, 'mi', {}).items()}; self.moves = [m for m in self.moves if not (on(st, np.array(m[:3])) and on(hp, np.array(m[:3])))]; print(n - len(self.moves), 'of the head\'s points left alone', flush=True); self.mi = {was[id(m)]: k for k, m in enumerate(self.moves) if id(m) in was}
    def sheet(self, name, centre, cut, inside, slot, keep, near, gain=1.0, lift=0.0035, under=7, cols=96, rows=11, weave=None, weld=0.025):
        """A new sheet of cloth joined into the body's own mesh (Dave, 23 Dec: "a generic tool that we could apply to any case where we want to keep the RocketBox head,
        neck and hands, along with the skeleton and replace the vertices on the arms, body and legs as appropriate to the clothing"). Places are told by
        the direction they are seen in from centre: how far round (0 in front, 180 behind), how high. The body is cut along the line cut (degrees round, both
        sides alike: degrees up) and the cloth runs from the cut's own points up to where inside(place) first holds, lying on the outermost of the body's surfaces,
        evened out, and lift off the skin at its free edge, which is turned in. Within weld of the head's mesh the body's skin takes the head's weights. All the body above the cut is taken out, and new bare skin runs from the head mesh's own rim to `under` degrees below the cloth's edge (Dave, 23 Dec: "Why not join the two meshes so that no gaps can occur with movement?"). Its
        picture goes in slot, from the pixels keep tells; its weights are those of the body under it, evened out, and at the cut the body's own."""
        O = np.array(centre, float); wrap = lambda a: np.abs((np.asarray(a) + 180) % 360 - 180)
        def ang(P): d = P - O; return np.degrees(np.arctan2(d[:, 0], -d[:, 1])), np.degrees(np.arctan2(d[:, 2], np.hypot(d[:, 0], d[:, 1])))
        def ray(az, el): az, el = np.radians(az), np.radians(el); return np.array([np.sin(az) * np.cos(el), -np.cos(az) * np.cos(el), np.sin(el)])
        ease = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); low = lambda a: np.interp(wrap(a), *cut)
        M = Mesh(f'data/bodies/{self.body.lower()}.mesh.bin'); head = next(i for i, n in enumerate(M.mats) if 'head' in n.lower()); body = next(i for i, n in enumerate(M.mats) if 'body' in n.lower()); rest = M.P.copy(); self.off_head(M, head); M.move(self.moves) if self.moves else None; by = near(M.P)[M.T].all(1); outer = BVHTree.FromPolygons([Vector(p) for p in M.P], [t.tolist() for t in M.T[by]])
        if weld:                                                      # (head and body carry different weights where they meet: they part there as she moves, which the bikini's straps had hidden)
            hT = M.T[by & (M.MAT == head)]; hs = BVHTree.FromPolygons([Vector(p) for p in M.P], [t.tolist() for t in hT]); W1 = M.W.copy()
            for v in np.unique(M.T[by & (M.MAT == body)]):
                q, _, k, d = hs.find_nearest(Vector(M.P[v])); t = float(ease((weld - d) / (weld - .005)))
                if t > 0: w = np.clip(M._on(M.P[hT[k]], np.array(q))[1], 0, 1); M.W[v] = (1 - t) * W1[v] + t * (w @ W1[hT[k]]) / w.sum(); M.moved[v] = True
        skin_T, M0, W0 = M.T[by].copy(), M.P.copy(), M.W.copy()
        # --- the free edge: up from the cut till inside holds; evened out round it
        AZ = np.arange(0, 360, 3.0); top = []
        for a in AZ:
            e = low(a) + 4
            while e < 85 and not inside(O + ray(a, e) * (self.far(outer, O, ray(a + .7, e), .3) or .1)): e += .25
            top.append(e)
        g = np.exp(-(np.minimum(AZ, 360 - AZ) / 8) ** 2); top = np.real(np.fft.ifft(np.fft.fft(top) * np.fft.fft(g / g.sum()))); high = lambda a: np.interp(np.asarray(a) % 360, np.append(AZ, 360), np.append(top, top[0]))
        # --- the cuts, and what lies between them out
        below, above, n1, n2 = M.cut(lambda P: (lambda a, e: e - low(a))(*ang(P)), np.nonzero(by & (M.MAT == body))[0]); rings = M.rim(below); ring, closed = rings[0]; assert closed, 'the cut is not one ring'
        # (the head's own rim about the neck, and what is not of one piece with it: the base's collar behind the shoulders)
        hk = np.nonzero(M.MAT == head)[0]; now = M.P; M.P = np.concatenate([rest, now[len(rest):]]); hring, hclosed = min((r for r in M.rim(hk, cut=False) if r[1] and near(M.P[r[0]]).all()), key=lambda r: M.P[r[0]][:, 2].min()); tw = M.twins(); M.P = now; comp = {}
        def root(x):
            while comp.setdefault(x, x) != x: comp[x] = comp[comp[x]]; x = comp[x]
            return x
        for t in tw[M.T[hk]]: comp[root(t[1])] = root(t[0]); comp[root(t[2])] = root(t[0])
        main = root(tw[hring[0]]); bib = [k for k in hk if near(M.P)[M.T[k]].all() and M.P[M.T[k]][:, 2].max() < O[2] + .16 and (root(tw[M.T[k][0]]) != main or (lambda a, e: (e < high(a) - under + 2).all())(*ang(M.P[M.T[k]])))]
        ha = ang(M.P[hring])[0] % 360; o_ = np.argsort(ha); hring = [hring[i] for i in o_]; ha = ha[o_]; k = np.abs(ha - 180).argmin(); hring = hring[k:] + hring[:k + 1]; ha = np.concatenate([ha[k:], ha[:k] + 360, [ha[k] + 360]]); he = ang(M.P[hring])[1]; hid = above
        drop, piece, pm = M.changes(np.concatenate([hid, bib]).astype(int)); self.drop += drop.tolist(); assert (pm == body).all()
        ra = ang(M.P[ring])[0] % 360; ring = [ring[i] for i in np.argsort(ra)]; ra = np.sort(ra); k = np.abs(ra - 180).argmin(); a0 = ra[k]; ring = ring[k:] + ring[:k + 1]; ra = np.concatenate([ra[k:], ra[:k] + 360, [a0 + 360]])   # (from the middle of the back round to it)
        print(f'{name}: cut in one ring of {len(ring) - 1}, {n1} slid, {n2} split; joined to the head at its rim of {len(hring) - 1}; {len(drop)} triangles out, {len(piece)} in for them', flush=True)
        # (the skin left under the edge tucked 4 mm in, so none comes through as she moves)
        left = np.ones(len(M.T), bool); left[np.concatenate([hid, bib]).astype(int)] = False; vs = np.unique(M.T[left & near(M.P)[M.T].all(1)]); a, e = ang(M.P[vs]); vs = vs[(e > low(a) + 4) & (e < high(a) - 1)]; a, e = ang(M.P[vs]); old = np.array([m[:3] for m in self.moves]).reshape(-1, 3)
        for v, t in zip(vs, ease((high(a) - 1 - e) / 3)):
            d = M.P[v] - O; q = M.P[v] - d / np.linalg.norm(d) * .004 * t; M.P[v] = q
            if v < len(rest):
                j = np.nonzero(np.abs(old - rest[v]).sum(1) < 3e-4)[0]
                for i in j: self.moves[i][3:6] = np.round(q, 5).tolist()
                if not len(j): self.moves.append([*np.round(rest[v], 5), *np.round(q, 5), *np.round(M.N[v], 4)]); old = np.concatenate([old, rest[v][None]])
        # --- the cloth's points
        ca = np.linspace(a0, a0 + 360, cols + 1); El = np.array([low(ca) + (high(ca) - low(ca)) * q for q in np.linspace(0, 1, rows)]); at = lambda r, c, R, e=0: O + ray(ca[c], El[r, c] + e) * R
        S = np.array([[max(self.far(outer, O, ray(ca[c] + e, El[r, c]), .3) or np.nan for e in (-.7, 0, .7)) for c in range(cols + 1)] for r in range(rows)]); assert np.isfinite(S).all(); S[0] = np.interp(ca, ra, np.linalg.norm(M.P[ring] - O, axis=1)); R = S.copy()
        def even(A):                                               # (the first row, at the cut, kept)
            q = A.copy(); q[1:-1] = .5 * A[1:-1] + .25 * (A[:-2] + A[2:]); h = q[1:, :-1]; q[1:, :-1] = .5 * h + .25 * (np.roll(h, 1, 1) + np.roll(h, -1, 1)); q[:, -1] = q[:, 0]; return q
        for _ in range(8): R = np.concatenate([S[:1], np.maximum(even(R)[1:], S[1:] - .001)])
        R += lift * ease(np.linspace(0, 1, rows) / .5)[:, None]; G = np.array([[at(r, c, R[r, c]) for c in range(cols + 1)] for r in range(rows)]); self.paint(slot, G[::-1], keep, gain=gain, sharp=1.5, weave=weave)
        # --- its weights
        nb = len(M.bones); num = {n: i for i, n in enumerate(M.bones)}; W = np.zeros((rows, cols + 1, nb)); W[0] = np.array([np.interp(ca, ra, M.W[ring][:, b]) for b in range(nb)]).T
        for r in range(1, rows):                                       # (those of the very place on the body under each point: the skin beside the edge had come through it, walking)
            for c in range(cols + 1):
                h = outer.find_nearest(Vector(at(r, c, S[r, c]))); t = skin_T[h[2]]; w = M._on(M0[t], np.array(h[0]))[1]; W[r, c] = np.clip(w, 0, 1) @ W0[t]
        for _ in range(3): W = even(W)
        four = lambda w: (lambda q: [(M.bones[i], float(w[i] / w[q].sum())) for i in q if w[i] > 0])(np.argsort(-w)[:4])
        # --- the strip from the cut's points to the cloth's second row; the body's cut triangles, in its own picture; the rest of the cloth; its edge
        base, first, n = len(self.P), len(self.TRI), len(ring)
        for i, p in enumerate(ring): self.P.append(M.P[p]); self.UV.append(self.uv(slot, (ra[i] - a0) / 360, 1)); self.BW.append(four(M.W[p]))
        for c in range(cols + 1): self.P.append(G[1, c]); self.UV.append(self.uv(slot, c / cols, 1 - 1 / (rows - 1))); self.BW.append(four(W[1, c]))
        for t in M.zip(ra, ca):
            t = [base + i + n * r for r, i in t]; p = [self.P[i] for i in t]; self.TRI.append(tuple(t) if np.dot(np.cross(p[1] - p[0], p[2] - p[0]), p[0] - O) > 0 else (t[0], t[2], t[1]))
        vs = np.unique(piece); to = {v: len(self.P) + i for i, v in enumerate(vs)}; joint = {tuple(np.round(M.P[p], 5)) for p in ring}
        for v in vs:
            if v < len(M.N) and tuple(np.round(M.P[v], 5)) not in joint: self.nrm[len(self.P)] = M.N[v]
            self.P.append(M.P[v]); self.UV.append(M.UV[v].tolist()); self.BW.append(four(M.W[v]))
        self.TRI += [tuple(to[v] for v in t) for t in piece]; self.parts.setdefault(name, []).append((first, len(self.TRI) - first))
        x0, y0, x1, y1 = self.slots[slot]; bw = [[four(w) for w in q] for q in W]
        self.slots[slot + ' up'] = (x0, y0, x1, y1 - (y1 - y0) / (rows - 1)); self.grid(name, G[:0:-1], slot + ' up', bw[:0:-1], lambda r: O)
        self.slots[slot + ' edge'] = (x0, y0, x1, y0 + 6); self.grid(name, [G[-1], [at(-1, c, max(S[-1, c] - .003, R[-1, c] - .007), -.6) for c in range(cols + 1)]], slot + ' edge', [bw[-1]] * 2, lambda r: G[-1].mean(0) - (0, 0, .3))
        # --- the bare skin from the head's own rim down under the cloth's edge: its first points are the rim's, so head and new skin are one surface however she moves
        if len(hring):
            sa = np.linspace(ha[0], ha[-1], 97); he_ = np.interp(sa, ha, he); lo_ = np.minimum(he_, high(sa) - under); nr = 8; hr = np.linalg.norm(M.P[hring] - O, axis=1); E_ = np.array([he_ + (lo_ - he_) * q for q in np.linspace(0, 1, nr)])
            Q = np.array([[max(self.far(outer, O, ray(sa[c] + e, E_[r, c]), .3) or 0 for e in (-.7, 0, .7)) for c in range(97)] for r in range(nr)]); Q[0] = np.interp(sa, ha, hr)
            Ws = np.zeros((nr, 97, nb)); Ws[0] = np.array([np.interp(sa, ha, M.W[hring][:, b]) for b in range(nb)]).T
            for r in range(1, nr):
                for c in range(97): h = outer.find_nearest(Vector(O + ray(sa[c], E_[r, c]) * Q[r, c])); t = skin_T[h[2]]; w = np.clip(M._on(M0[t], np.array(h[0]))[1], 0, 1); Ws[r, c] = w @ W0[t] / w.sum()
            for _ in range(6): Q = even(Q); Ws = even(Ws)
            Q -= .004 * ease((high(sa) - 1 - E_) / 3) * (np.arange(nr) > 0)[:, None]; pt = np.array([[O + ray(sa[c], E_[r, c]) * Q[r, c] for c in range(97)] for r in range(nr)]); n0, f0 = len(self.P), len(self.TRI)
            # (the rim's points are the head's very own, `own`, and the skin is drawn with the head's picture from the rim's places in it: a captured face's shape and colour go on into it)
            # (at the nape the picture's two halves meet: each end of the ring takes the copy of that point on its own side; and the skin's places are a little way up the neck, clear of the picture's edge)
            for e, o in ((0, 1), (-1, -2)): same = [v for v in np.unique(M.T[hk]) if tw[v] == tw[hring[e]]]; hring[e] = min(same, key=lambda v: np.linalg.norm(M.UV[v] - M.UV[hring[o]]))
            hT = M.T[hk]; edge_ = set(tw[hring]); up = []
            for i in hring:
                n_ = [v for v in np.unique(hT[(hT == i).any(1)]) if tw[v] not in edge_]; up.append(M.UV[i] + .5 * (M.UV[n_].mean(0) - M.UV[i]) if n_ else None)
            ok_ = [k for k, u in enumerate(up) if u is not None]; up = np.array([up[min(ok_, key=lambda q: abs(q - k))] if u is None else u for k, u in enumerate(up)])
            for i in hring: self.own[len(self.P)] = int(i); self.nrm[len(self.P)] = M.N[i]; self.P.append(M.P[i]); self.UV.append(M.UV[i].tolist()); self.BW.append(four(M.W[i]))
            ru = up; near_ = [int(np.abs(ha - a).argmin()) for a in sa]; cu = np.array([ru[k] for k in near_])
            for c, a in enumerate(sa):
                j = int(np.clip(np.searchsorted(ha, a), 1, len(ha) - 1)); t = (a - ha[j - 1]) / max(ha[j] - ha[j - 1], 1e-6)
                if np.linalg.norm(ru[j] - ru[j - 1]) < .08: cu[c] = ru[j - 1] * (1 - t) + ru[j] * t   # (not across a seam of the picture)
            for c in range(97): self.P.append(pt[1, c]); self.UV.append(cu[c].tolist()); self.BW.append(four(Ws[1, c]))
            for t in M.zip(ha, sa):
                t = [n0 + i + len(hring) * r for r, i in t]; p = [self.P[i] for i in t]; n = np.cross(p[1] - p[0], p[2] - p[0])
                if np.linalg.norm(n) > 1e-10: self.TRI.append(tuple(t) if n @ (p[0] - O) > 0 else (t[0], t[2], t[1]))
            self.parts.setdefault('skin', []).append((f0, len(self.TRI) - f0)); g0 = len(self.P); self.grid('skin', pt[1:], slot, [[four(w) for w in q] for q in Ws[1:]], lambda r: O); assert len(self.P) - g0 == 7 * 97; self.UV[g0:] = [cu[c].tolist() for _ in range(7) for c in range(97)]; self.on_head = ['skin']
        # --- one place, one set of weights: the base's own copies of a point differ where the bikini's edge lay on the skin, and parted as she bent
        n = len(rest); kept = np.ones(len(M.T0), bool); kept[self.drop] = False; vs = np.unique(M.T0[kept]); vs = vs[near(M.P[vs])]; w0 = Mesh(f'data/bodies/{self.body.lower()}.mesh.bin').W; seen = np.zeros(n, bool); to_ = {}
        hd = np.zeros(n, bool); hd[M.T0[M.MAT[:len(M.T0)] == head]] = True; vs = np.concatenate([vs[hd[vs]], vs[~hd[vs]]])   # (the head's copy first)
        for v in vs:
            if seen[v]: continue
            for u in vs[np.abs(M.P[vs] - M.P[v]).max(1) < 5e-5]:
                seen[u] = True; to_[u] = v
                if np.abs(w0[u] - w0[v]).max() > .003: self.same.append([int(u), int(v)])
        for i in range(base, len(self.P)):
            if i in self.own: continue
            q = np.abs(M.P[vs] - self.P[i]).max(1); j = int(q.argmin())
            if q[j] < 5e-5: self.BW[i] = four(w0[to_[vs[j]]])
        print(f'{name}: {len(self.same)} copies of a point given the weights of the first', flush=True)
        return G

    def cuffs(self, lift=0.0045, loose=0.009, length=0.09, turn=0.0042):
        """The sleeves' ends (Dave, 23 Dec: the wrists), where the front and back pictures have them (cuff_line.py). The arm is cut INSIDE short of that line; the
        sleeve's side of the cut is drawn out over the hand's to the line, over the last `length` of the sleeve, as wide as the pictures show it, but between `lift` and `loose` off the skin;
        its edge is turned in and goes back to the very points of the skin's side, so arm, cuff and hand are one surface. Cloth keeps its place in the body's own
        picture (project_outfit.py --cuffs paints it, to the same line)."""
        ease = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1)); four = lambda w: (lambda q: [(M.bones[i], float(w[i] / w[q].sum())) for i in q if w[i] > 0])(np.argsort(-w)[:4])
        M = Mesh(f'data/bodies/{self.body.lower()}.mesh.bin'); body = next(i for i, n in enumerate(M.mats) if 'body' in n.lower()); M.move(self.moves) if self.moves else None
        surf = BVHTree.FromPolygons([Vector(p) for p in M.P], [t.tolist() for t in M.T]); T0, P0, W0 = M.T.copy(), M.P.copy(), M.W.copy(); hems = []
        for S in 'LR':
            C = Cuff(self.pics, self.see, self.bone(f'Bip01 {S} Forearm'), self.bone(f'Bip01 {S} Hand'), S); side = np.sign(C.o[0])
            a, rad, t = C.polar(M.P); near = (rad < .07) & (t > -.2) & (t < .1) & (M.P[:, 0] * side > .3); tr = np.nonzero(near[M.T].all(1) & (M.MAT == body))[0]
            hand, _, n1, n2 = M.cut(lambda P: -(C.polar(P)[2] + INSIDE), tr); on = np.zeros(len(M.P), bool); on[M.on] = True; ring, closed = M.rim(hand)[0]; assert closed, f'{S}: the cut is not one ring'
            # --- the sleeve's triangles, their points on the cut copied, so the skin keeps its own
            a, rad, t = C.polar(M.P); sleeve = np.setdiff1d(np.nonzero((M.MAT == body) & ((t > -.3) & (t < 5e-4 - INSIDE) & (rad < .09) & (M.P[:, 0] * side > .2))[M.T].all(1))[0], hand); us = np.unique(M.T[sleeve]); us = us[t[us] > -length]
            cut = us[on[us]]; n0 = len(M.P); to = np.arange(n0); to[cut] = n0 + np.arange(len(cut)); keep = dict(P=M.P[cut].copy(), UV=M.UV[cut].copy(), W=M.W[cut].copy())
            M.P, M.UV, M.W = (np.concatenate([x, y]) for x, y in ((M.P, keep['P']), (M.UV, keep['UV']), (M.W, keep['W']))); M.T[sleeve] = to[M.T[sleeve]]; back = {n0 + i: v for i, v in enumerate(cut)}
            for v in to[us]:
                aa, r0, tt = (float(q[0]) for q in C.polar(M.P[v][None])); k = float(ease((tt + length) / (length - INSIDE)))
                if k <= 0: continue
                nt = tt + INSIDE * k; o, d = C.ray(aa, nt); sk = self.far(surf, o, d, .08) or r0; r = (1 - k) * r0 + k * max(sk + lift, min(C.R, sk + loose)); q = o + d * r; h = surf.find_nearest(Vector(o + d * sk)); tq = T0[h[2]]; w = np.clip(M._on(P0[tq], np.array(h[0]))[1], 0, 1)
                M.P[v] = q; M.W[v] = (1 - k) * M.W[v] + k * (w @ W0[tq]) / w.sum()
                if v < len(M.moved): M.moved[v] = True
            # --- its edge: each edge of the cut on the sleeve's side, turned in, and back to the skin's own points
            for q in M.T[sleeve]:
                for i, j in ((q[0], q[1]), (q[1], q[2]), (q[2], q[0])):
                    if i in back and j in back: hems.append((i, j, back[i], back[j], C))
            print(f'cuff {S}: cut in a ring of {len(ring)}, {n1} slid, {n2} split; {len(cut)} points of the sleeve drawn over', flush=True)
        drop, piece, pm = M.changes(np.zeros(0, int)); assert (pm == body).all(); self.drop += drop.tolist(); first = len(self.TRI); vs = np.unique(piece); to = {v: len(self.P) + i for i, v in enumerate(vs)}
        for v in vs:
            if v < len(M.N) and np.abs(M.P[v] - P0[v]).max() < 1e-6: self.nrm[len(self.P)] = M.N[v]
            self.P.append(M.P[v]); self.UV.append(M.UV[v].tolist()); self.BW.append(four(M.W[v]))
        self.TRI += [tuple(to[v] for v in t) for t in piece]; self.parts.setdefault('cuffs', []).append((first, len(self.TRI) - first)); first = len(self.TRI)
        dark = hems[0][4].cloth * .3; self.slot('in the cuffs', 14); self.fill('in the cuffs', np.broadcast_to(dark, (8, 8, 3))); ku = self.uv('in the cuffs', .5, .5)
        for i, j, si, sj, C in hems:                                # (the turned edge the cloth's colour, dark within)
            def inn(v): a, r, t = (float(q[0]) for q in C.polar(M.P[v][None])); o, d = C.ray(a, t - .001); return o + d * (r - turn)
            b = len(self.P)
            for p, u, w in ((M.P[i], M.UV[i], i), (M.P[j], M.UV[j], j), (inn(i), M.UV[i], i), (inn(j), M.UV[j], j), (inn(i), ku, i), (inn(j), ku, j), (M.P[si], ku, si), (M.P[sj], ku, sj)): self.P.append(p); self.UV.append(list(map(float, u))); self.BW.append(four(M.W[w]))
            for q in ((1, 0, 2), (1, 2, 3), (5, 4, 6), (5, 6, 7)): self.TRI.append(tuple(b + k for k in q))
        self.parts.setdefault('hems', []).append((first, len(self.TRI) - first))
        print(f'cuffs: {len(drop)} triangles out, {len(piece)} in for them, {len(self.TRI) - first} in the hems', flush=True)

    def shoe(self, S, slot, top=0.015, clear=0.004):
        """A shoe over a bare foot, lofted from heel to toe (monk_garments.py's)."""
        fb, CO = self.bone(f'Bip01 {S} Foot'), self.CO; pool = self.pool(lambda n, p: n in (f'Bip01 {S} Foot', f'Bip01 {S} Toe0') and p[2] < fb[2] + top)
        Q = CO[pool]; y0, y1 = Q[:, 1].min(), Q[:, 1].max(); NS, NR = 22, 28; rows = []
        for k in range(NS):
            y = y0 + (y1 - y0) * (0.5 - 0.5 * math.cos(math.pi * k / (NS - 1))); q = Q[np.abs(Q[:, 1] - y) < max(0.006, (y1 - y0) / NS)]
            if len(q) < 3: q = Q[np.argsort(np.abs(Q[:, 1] - y))[:6]]
            c = np.array([q[:, 0].mean(), (q[:, 2].min() + q[:, 2].max()) / 2]); rel = q[:, [0, 2]] - c; ring = []
            for j in range(NR):
                th = 2 * math.pi * j / NR; dv = np.array([math.cos(th), math.sin(th)]); a = rel @ dv; m = np.abs(rel @ np.array([-dv[1], dv[0]])) < 0.012
                ring.append((a[m].max() if m.any() else a.max()) + clear)
            rows.append((y, c, ring))
        R, Cc = np.array([r[2] for r in rows]), np.array([r[1] for r in rows])
        for _ in range(3):
            R = 0.5 * R + 0.25 * (np.roll(R, 1, 1) + np.roll(R, -1, 1)); R[1:-1] = 0.5 * R[1:-1] + 0.25 * (R[:-2] + R[2:]); Cc[1:-1] = 0.5 * Cc[1:-1] + 0.25 * (Cc[:-2] + Cc[2:])
        taper = np.sin(np.linspace(0, math.pi, NS)) ** 0.35; taper[0] = taper[-1] = 0.02; pts, wts = [], []
        for k, (y, _, _) in enumerate(rows):
            row = []
            for j in range(NR + 1):
                th = 2 * math.pi * j / NR; r = R[k, j % NR] * taper[k]; row.append(np.array([Cc[k, 0] + r * math.cos(th), y, max(Cc[k, 1] + r * math.sin(th), Q[:, 2].min() - 0.004)]))
            pts.append(row); wts.append([self.weights(p, pool, 1) for p in row])
        self.grid('shoes', pts, slot, wts, lambda r: np.array([Cc[r, 0], rows[r][0], Cc[r, 1]])); return pts

    def write(self, out_dir, name):
        # (between the swatches the nearest one's colour: seen small, their edges had taken black from there)
        x0, y0, x1, y1 = self.FREE; A = self.atlas[y0:y1, x0:x1]; have = np.nonzero(A[..., 3].max(0) > 0)[0]
        if len(have):
            for c in np.nonzero(A[..., 3].max(0) == 0)[0]: A[:, c] = A[:, have[np.abs(have - c).argmin()]]
        P, T = np.array(self.P), np.array(self.TRI); fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); N = np.zeros_like(P)
        for k in range(3): np.add.at(N, T[:, k], fn)
        key = {}
        for part, spans in self.parts.items():                     # (one normal along a piece's seams; a lining keeps its own)
            for i in {int(i) for a, n in spans for i in T[a:a + n].ravel()}: key.setdefault((part, *np.round(P[i], 5)), []).append(i)
        for ids in key.values():
            if len(ids) > 1: N[ids] = N[ids].sum(0)
        for i, n in self.nrm.items(): N[i] = n
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; names = sorted({n for w in self.BW for n, _ in w}); pad = lambda w: w + [0] * (4 - len(w))
        out = {'note': f'py/blender ({name})', 'pos': np.round(P, 5).ravel().tolist(), 'nrm': np.round(N, 4).ravel().tolist(), 'uv': np.round(np.array(self.UV), 5).ravel().tolist(), 'bones': names,
               'bi': [pad([names.index(n) for n, _ in w]) for w in self.BW], 'bw': [pad([round(x, 4) for _, x in w]) for w in self.BW], 'tris': T.ravel().tolist(), 'parts': self.parts}
        if self.moves: out['bodyMove'] = self.moves
        if self.drop: out['drop'] = self.drop
        if self.own: out['own'] = [[k, v] for k, v in self.own.items()]
        if self.on_head: out['head'] = self.on_head
        if self.same: out['same'] = self.same
        json.dump(out, open(os.path.join(out_dir, f'{name}-garments.json'), 'w'), separators=(',', ':'))
        im = bpy.data.images.new('g', self.TEX, self.TEX, alpha=True); im.pixels[:] = self.atlas[::-1].ravel(); im.filepath_raw = os.path.join(out_dir, f'{name}-garments.png'); im.file_format = 'PNG'; im.save()
        print('garments', name, len(P), 'vertices', len(T), 'triangles', {k: sum(c for _, c in v) for k, v in self.parts.items()}, flush=True)
