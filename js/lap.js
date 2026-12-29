// The lap of someone seated as it is drawn, cloth where cloth lies and the legs where it doesn't, as heights over the figure's own floor plan (x to the left, z ahead; m), for their
// hands to lie on (Dave, 29 Dec: "The alewife's hands still seem to be above rather than touching her lap"): fitted to the bare thigh and then lifted whole till no part of the hand was
// in the cloth, a hand touched it at one fingertip.
const X0 = -0.36, Z0 = -0.04, C = 0.02, NX = 36, NZ = 42;

export class Lap {
  constructor(av) { this.av = av; this.legs = new Float32Array(NX * NZ).fill(NaN); this.goal = new Float32Array(NX * NZ).fill(NaN); this.y = new Float32Array(NX * NZ).fill(NaN); this.n = 0; }

  /** Each frame while hands rest there: the legs looked at now and then, the cloth more often, and gone to by degrees. */
  update(dt) {
    const now = performance.now(), fresh = this.mesh !== this.av.mesh || now - (this.seen ?? -1e9) > 1000; this.seen = now;
    if (fresh || now - this.legsAt > 1500) { this.#legs(); this.legsAt = now; }
    if (fresh || this.n++ % 8 === 0) this.#cloth();
    const f = fresh ? 1 : 1 - Math.exp(-dt * 6); for (let i = 0; i < this.y.length; i++) { const g = this.goal[i], y = this.y[i]; this.y[i] = Number.isNaN(y) || Number.isNaN(g) ? g : y + (g - y) * f; }
  }
  /** How high it is there, or null: nothing of the lap there. */
  top(x, z) {
    const a = (x - X0) / C - 0.5, b = (z - Z0) / C - 0.5, i = Math.floor(a), j = Math.floor(b); let s = 0, w = 0;
    for (const [p, q] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const I = i + p, J = j + q; if (I < 0 || J < 0 || I >= NX || J >= NZ) continue; const y = this.y[J * NX + I], k = (p ? a - i : 1 - a + i) * (q ? b - j : 1 - b + j); if (!Number.isNaN(y)) { s += k * y; w += k; } }
    return w > 0.2 ? s / w : null;
  }

  /** The highest of a triangle's points over each cell it covers. */
  #lay(F, a, b, c) {
    const n = Math.min(12, Math.ceil(Math.max(Math.hypot(a[0] - b[0], a[2] - b[2]), Math.hypot(b[0] - c[0], b[2] - c[2]), Math.hypot(c[0] - a[0], c[2] - a[2])) / (C * 0.6)) || 1);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, v = j / n, w = 1 - u - v, x = Math.floor((w * a[0] + u * b[0] + v * c[0] - X0) / C), z = Math.floor((w * a[2] + u * b[2] + v * c[2] - Z0) / C); if (x < 0 || z < 0 || x >= NX || z >= NZ) continue;
      const y = w * a[1] + u * b[1] + v * c[1], k = z * NX + x; if (!(F[k] >= y)) F[k] = y;
    }
  }
  #legs() {
    const { mesh: m, skin: K } = this.av, B = m.skeleton.bones;
    if (this.mesh !== m) {
      this.mesh = m; const leg = (v) => { let w = 0, b = -1; for (let k = 0; k < 4; k++) { const q = (m.weights[v] >>> (8 * k)) & 255; if (q > w) { w = q; b = (m.boneIdx[v] >>> (8 * k)) & 255; } } return /Thigh|Pelvis|Calf/.test(B[b]?.name); };
      this.tris = []; for (const M of m.materials) for (let o = M.first; o < M.first + M.count; o += 3) if (leg(m.index[o]) && leg(m.index[o + 1]) && leg(m.index[o + 2])) this.tris.push(m.index[o], m.index[o + 1], m.index[o + 2]);
    }
    const done = new Map(), at = (v) => {
      let p = done.get(v); if (p) return p; done.set(v, p = [0, 0, 0]);
      for (let k = 0; k < 4; k++) { const q = ((m.weights[v] >>> (8 * k)) & 255) / 255; if (!q) continue; const j = ((m.boneIdx[v] >>> (8 * k)) & 255) * 16; for (let r = 0; r < 3; r++) p[r] += q * (K[j + r] * m.position[3 * v] + K[j + 4 + r] * m.position[3 * v + 1] + K[j + 8 + r] * m.position[3 * v + 2] + K[j + 12 + r]); }
      return p;
    };
    this.legs.fill(NaN); for (let o = 0; o < this.tris.length; o += 3) this.#lay(this.legs, at(this.tris[o]), at(this.tris[o + 1]), at(this.tris[o + 2]));
  }
  #cloth() {
    const S = this.av.clothOn, g = S?.grid, F = this.goal; if (!g || S.gone) { F.set(this.legs); return; }
    F.fill(NaN); const { U, R } = S, { pos, yaw } = this.av, c = Math.cos(yaw), s = Math.sin(yaw), P = (o) => { const x = g[o] - pos[0], z = g[o + 2] - pos[2]; return [c * x - s * z, g[o + 1] - pos[1], s * x + c * z]; };
    let up = null; for (let r = 0; r < R; r++) { const row = Array.from({ length: U }, (_, u) => P(3 * (r * U + u))); if (up) for (let u = 0; u < U; u++) { const v = (u + 1) % U; this.#lay(F, up[u], up[v], row[u]); this.#lay(F, up[v], row[v], row[u]); } up = row; }
    for (let i = 0; i < F.length; i++) if (Number.isNaN(F[i])) F[i] = this.legs[i];
  }
}
