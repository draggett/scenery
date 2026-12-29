"""
Where a sleeve ends and the wrist begins, found in a figure's front and back pictures (Dave, 23 Dec: "The algorithm could first consider the texture
boundary independent of existing vertices"). Used both by garment_kit.py `cuffs`, which cuts the mesh there, and by project_outfit.py (--cuffs), which
paints cloth to one side of it and leaves the body's own skin on the other. numpy only.
"""
import numpy as np

INSIDE = 0.014     # how far in under the cuff's edge the mesh is cut, and the body's picture turns from cloth to skin (m)

class Cuff:
    """One arm's cuff: a tube round the arm (o a point on its middle at the wrist's bone, d along it to the hand, R how wide the pictures show it), cut straight across at some slant."""
    def __init__(self, pics, see, elbow, wrist, name=''):
        self.o, d = np.array(wrist, float), np.array(wrist, float) - elbow; self.d = d / np.linalg.norm(d); w = np.cross((0, 1, 0), self.d); self.w = w / np.linalg.norm(w); self.v = np.cross(self.d, self.w); self.v *= np.sign(self.v[1])
        T, U = np.arange(-.075, .0601, .0005), np.arange(-.045, .0451, .001)
        def look(v, X):
            pic = pics[v]; r, c = see(v, X); r, c = r - .5, c - .5; r0, c0 = np.floor(r).astype(int), np.floor(c).astype(int); fr, fc = (r - r0)[..., None], (c - c0)[..., None]
            return (pic[r0, c0] * (1 - fc) + pic[r0, c0 + 1] * fc) * (1 - fr) + (pic[r0 + 1, c0] * (1 - fc) + pic[r0 + 1, c0 + 1] * fc) * fr
        hue = lambda a: a / (a.sum(-1, keepdims=True) + 1e-6); sides = (('front', -1), ('back', 1)); wide = []
        pale = np.median(look('front', self.o + T[T < -.05][:, None] * self.d).min(1)) > .6; lim_, lit_ = (.93, .95) if pale else (.6, .72)   # (a cream jumper's sleeve, 26 Dec: told from the white behind it by less)
        for v, _ in sides:                                          # (how wide the sleeve is near its end, and where its middle lies)
            cl = look(v, self.o + T[None, :, None] * self.d + U[:, None, None] * self.w).min(2)[:, (T > -.02) & (T < -.008)] < lim_; k = [np.nonzero(q)[0] for q in cl.T]; wide.append([(np.median([U[q[-1]] for q in k]) + np.median([U[q[0]] for q in k])) / 2, (np.median([U[q[-1]] for q in k]) - np.median([U[q[0]] for q in k])) / 2])
        m, self.R = np.mean(wide, 0); self.o = self.o + m * self.w; th, s, said = [], [], []
        for v, sg in sides:
            # (on the sleeve's own round surface, not its middle: it slants toward the camera, and the line would lie a centimetre out)
            q = look(v, self.o + T[None, :, None] * self.d + U[:, None, None] * self.w + sg * np.sqrt(np.clip(self.R ** 2 - U ** 2, 0, None))[:, None, None] * self.v)
            mid = np.abs(U) < .008; K, S = self.cloth, _ = np.median(q[mid][:, T < -.05].reshape(-1, 3), 0), np.median(q[mid][:, T > .035].reshape(-1, 3), 0)
            # (cloth and skin by hue, whatever the light; the white behind him left out)
            dh = hue(S) - hue(K); t = (hue(q) - hue(K)) @ dh / (dh @ dh); t = np.where(q.min(2) > lit_, np.nan, t); us, ts = [], []
            for i in range(len(U)):
                x = t[i]; ok = np.isfinite(x)
                if ok.mean() < .85 or abs(U[i]) > self.R * .9: continue
                k = int(np.cumsum(np.where(ok, .5 - x, 0).clip(-.5, .5)).argmax())     # (cloth before it, skin after: the best parting)
                if not 20 < k < len(T) - 20: continue
                j = next((j for j in range(max(1, k - 6), min(len(T) - 1, k + 7)) if x[j] < .5 <= x[j + 1]), None); us.append(U[i]); ts.append(T[k] if j is None else T[j] + (T[j + 1] - T[j]) * (.5 - x[j]) / (x[j + 1] - x[j]))
            assert len(us) > 12, (name, v, len(us)); th.append(sg * np.arccos(np.clip(np.array(us) / self.R, -1, 1))); s.append(np.array(ts)); said.append(f'{v} {len(us)} rows')
        th, s = np.concatenate(th), np.concatenate(s); B = self._b(th); ok = np.ones(len(s), bool)
        for lim in (.006, .003, .002): self.k = np.linalg.lstsq(B[ok], s[ok], rcond=None)[0]; e = np.abs(B @ self.k - s); ok = e < lim
        print(f'cuff {name}:', ', '.join(said), f'; {1000 * self.R:.0f} mm half across, {1000 * self.k[0]:.1f} mm past the wrist\'s bone, slant {1000 * np.hypot(*self.k[1:]):.1f} mm; fits {ok.mean():.0%} of them within 2 mm, the middle one {1000 * np.median(e):.1f}', flush=True)
    @staticmethod
    def _b(a): return np.stack([np.ones_like(a), np.cos(a), np.sin(a)], -1)
    def polar(self, P):
        """Places to (angle round the arm, distance from its middle, how far past the cuff's line: toward the hand is more)."""
        q = np.asarray(P, float) - self.o; x, y = q @ self.w, q @ self.v; a = np.arctan2(y, x); return a, np.hypot(x, y), q @ self.d - self._b(a) @ self.k
    def ray(self, a, t):
        """The point on the middle, and the direction out from it, for an angle and a distance past the line."""
        return self.o + self.d * (t + float(self._b(np.float64(a)) @ self.k)), self.w * np.cos(a) + self.v * np.sin(a)
