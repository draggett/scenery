// Copied from ../head/js/hair-sim.js (the full-body demo, 3 Dec) for the scene player's strand hair
// (PLAN.md stage H); unchanged apart from this note.
// Stage H1: guide-strand physics (CPU). No imports, so node can test it (head/test/hair-sim.test.mjs).
//
// Each guide is a chain of P points with fixed segment lengths. Per step (fixed dt, 1/120 s):
//   roots      points 0 and 1 follow the head (the rest pose through the head matrix): the root keeps
//              its direction out of the scalp
//   Verlet     x' = x + damping (x - x_prev) + g dt^2, the per-step move clamped
//   shape      each point pulled toward its rest position (through the head matrix), strongly near
//              the root and weakly at the tip: a bob or fringe keeps its body without bending forces
//   colliders  (H2) points pushed out of ellipsoids and frusta, each in the head's, the neck's, the body's
//              torso's (B3m) or the world's frame (skull, face, neck, shoulders), with some speed lost on contact; collisions
//              and the length pass are interleaved twice
//   length     follow-the-leader from the root (no stretch), with the dynamic FTL velocity correction
//              (each point's velocity loses the next point's correction, Mueller et al. 2012)
// Positions are in world space (metres), 4 floats per point (xyz, t along the strand).

export const SIM_DEFAULTS = { dt: 1 / 120, gravity: -9.81, damping: 0.985, stiffRoot: 0.12, stiffTip: 0.002, ftlDamping: 0.9, maxMove: 0.02, maxSteps: 4, friction: 0.2 };

/** 4x4 column-major matrix times point. */
function xf(M, x, y, z, out, o) {
  out[o] = M[0] * x + M[4] * y + M[8] * z + M[12];
  out[o + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
  out[o + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
}

const norm = (f) => (f.length === 16 ? { head: f } : f);

/**
 * A signed-distance grid of part of the skin (29 Nov: the ellipsoids sat up to 2 cm inside the head in
 * places, so hair sank into the forehead and neck). points: shape (3V), normals (3V), verts: the part's
 * skin vertices, edge: Set of those on a cut (the part's open border: no collisions near them).
 * Each cell stores the outward normal and the signed distance (+ outside) to the nearest vertex's
 * tangent plane; cells with no vertex within ~1 cm never collide (hair is kept out before it gets
 * that deep). -> { shape: 'sdf', origin, cell, dims, data }
 */
export function buildSDF(points, normals, verts, edge, { cell = 0.004, pad = 0.02, frame = 'head', margin = 0.0015 } = {}) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of verts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], points[3 * v + a]); hi[a] = Math.max(hi[a], points[3 * v + a]); }
  const origin = lo.map((x) => x - pad), dims = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a] + 2 * pad) / cell) + 1);
  // vertices bucketed in 8 mm cubes (a flat grid, counts then offsets)
  const B = 0.008, bd3 = [0, 1, 2].map((a) => Math.ceil(dims[a] * cell / B) + 1), bIdx = (x, y, z) => x + bd3[0] * (y + bd3[1] * z);
  const vb = Int32Array.from(verts, (v) => bIdx(...[0, 1, 2].map((a) => Math.floor((points[3 * v + a] - origin[a]) / B))));
  const start = new Int32Array(bd3[0] * bd3[1] * bd3[2] + 1); for (const k of vb) start[k + 1]++;
  for (let k = 0; k + 1 < start.length; k++) start[k + 1] += start[k];
  const fill = start.slice(0, -1), list = new Int32Array(verts.length); verts.forEach((v, i) => { list[fill[vb[i]]++] = v; });
  const isEdge = new Uint8Array(points.length / 3); for (const v of edge) isEdge[v] = 1;
  const [nx, ny, nz] = dims, data = new Float32Array(4 * nx * ny * nz);
  const [o0, o1, o2] = origin, [bx, by, bz] = bd3;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const cx = o0 + i * cell, cy = o1 + j * cell, cz = o2 + k * cell, o = 4 * (i + nx * (j + ny * k));
    const b0 = Math.floor((cx - o0) / B), b1 = Math.floor((cy - o1) / B), b2 = Math.floor((cz - o2) / B);
    let bv = -1, bd = Infinity;
    for (let z = Math.max(0, b2 - 1); z <= Math.min(bz - 1, b2 + 1); z++) for (let y = Math.max(0, b1 - 1); y <= Math.min(by - 1, b1 + 1); y++) for (let x = Math.max(0, b0 - 1); x <= Math.min(bx - 1, b0 + 1); x++) {
      const kk = x + bx * (y + by * z);
      for (let q = start[kk], e = start[kk + 1]; q < e; q++) { const v = list[q], dx = cx - points[3 * v], dy = cy - points[3 * v + 1], dz = cz - points[3 * v + 2], d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; bv = v; } }
    }
    if (bv >= 0) {
      const n0 = normals[3 * bv], n1 = normals[3 * bv + 1], n2 = normals[3 * bv + 2];
      data[o + 3] = (cx - points[3 * bv]) * n0 + (cy - points[3 * bv + 1]) * n1 + (cz - points[3 * bv + 2]) * n2;
      // near the cut: the distance is kept but the normal is zero, so the push fades out smoothly across
      // a cell (a jump to 'no collision' made hair at the edge chatter and never settle)
      if (!isEdge[bv]) { data[o] = n0; data[o + 1] = n1; data[o + 2] = n2; }
      continue;
    }
    data[o + 3] = 1;   // no skin within ~1 cm: no collision (treating such cells inside the part's box as deep inside caught open space beside the neck, and hair there never settled)
  }
  return { shape: 'sdf', frame, origin, cell, dims, data, margin };
}

/** Trilinear sample of an SDF grid at a point (its frame): [nx, ny, nz, d] (normal not normalised). */
export function sampleSDF(G, px, py, pz, out = new Float64Array(4)) {
  const [nx, ny, nz] = G.dims, fx = (px - G.origin[0]) / G.cell, fy = (py - G.origin[1]) / G.cell, fz = (pz - G.origin[2]) / G.cell;
  if (fx < 0 || fy < 0 || fz < 0 || fx > nx - 1 || fy > ny - 1 || fz > nz - 1) { out.fill(0); out[3] = 1; return out; }
  const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(ny - 2, Math.floor(fy)), k = Math.min(nz - 2, Math.floor(fz)), a = fx - i, b = fy - j, c = fz - k;
  out.fill(0);
  for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const w = (dx ? a : 1 - a) * (dy ? b : 1 - b) * (dz ? c : 1 - c), o = 4 * (i + dx + nx * (j + dy + ny * (k + dz)));
    for (let q = 0; q < 4; q++) out[q] += w * G.data[o + q];
  }
  return out;
}

const _s = new Float64Array(4);
/** Is a root inside collider C (so the strand should ignore it)? For a skin grid only when more than
 *  3 mm under the skin: roots sit on the skin, inside the push margin. */
export function rootInside(C, px, py, pz) {
  if (C.shape === 'sdf') return sampleSDF(C, px, py, pz, _s)[3] < -0.003;
  return !!resolve(C, px, py, pz);
}
/** A point (collider frame) inside collider C -> { x, y, z, depth } on its surface, or null. */
export function resolve(C, px, py, pz) {
  if (C.shape === 'sdf') {
    const s = sampleSDF(C, px, py, pz, _s), d = s[3], m = C.margin ?? 0.0015; if (d >= m) return null;
    const l = Math.hypot(s[0], s[1], s[2]); if (l < 0.02) return null;
    const k = (m - d) * Math.min(1, l) / l;   // weaker where the normal fades (toward a cut)
    return { x: px + s[0] * k, y: py + s[1] * k, z: pz + s[2] * k, depth: Math.max(0, -d) * Math.min(1, l) };
  }
  if (C.shape === 'ellipsoid') {
    const [cx, cy, cz] = C.centre, [ra, rb, rc] = C.radii, ux = (px - cx) / ra, uy = (py - cy) / rb, uz = (pz - cz) / rc, q = Math.hypot(ux, uy, uz);
    if (q >= 1 || q < 1e-9) return null;
    const x = cx + ux / q * ra, y = cy + uy / q * rb, z = cz + uz / q * rc;
    return { x, y, z, depth: Math.hypot(x - px, y - py, z - pz) };
  }
  // frustum (a capsule whose radius goes from ra at a to rb at b; round ends)
  const [ax, ay, az] = C.a, ex = C.b[0] - ax, ey = C.b[1] - ay, ez = C.b[2] - az, L2 = ex * ex + ey * ey + ez * ez;
  const s = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey + (pz - az) * ez) / L2)), r = C.ra + s * (C.rb - C.ra);
  const qx = ax + s * ex, qy = ay + s * ey, qz = az + s * ez, dx = px - qx, dy = py - qy, dz = pz - qz, dist = Math.hypot(dx, dy, dz);
  if (dist >= r || dist < 1e-9) return null;
  return { x: qx + dx / dist * r, y: qy + dy / dist * r, z: qz + dz / dist * r, depth: r - dist };
}

export class HairSim {
  /**
   * rest: Float32Array(G * P * 4), the groomed guides in the head's frame (bind space); G, P.
   * colliders: [{ shape: 'ellipsoid', frame, centre, radii } | { shape: 'frustum', frame, a, b, ra, rb }]
   * in bind space; frame 'head' or 'neck' (moved by that joint's matrix) or 'world' (fixed: the body,
   * which is not tracked). A bare { centre, radii } is a head ellipsoid.
   */
  constructor(rest, G, P, opts = {}, colliders = null) {
    this.o = { ...SIM_DEFAULTS, ...opts }; this.G = G; this.P = P; this.rest = rest;
    this.pin = opts.pin || null;   // per guide: points held at rest under the head (at least 2; a ponytail's tie holds its scalp part)
    this.colliders = !colliders ? [] : Array.isArray(colliders) ? colliders : [{ shape: 'ellipsoid', frame: 'head', ...colliders }];
    this.len = new Float32Array(G * P);
    for (let g = 0; g < G; g++) for (let i = 1; i < P; i++) {
      const a = 4 * (g * P + i - 1), b = 4 * (g * P + i);
      this.len[g * P + i] = Math.hypot(rest[b] - rest[a], rest[b + 1] - rest[a + 1], rest[b + 2] - rest[a + 2]);
    }
    this.x = new Float32Array(rest); this.xp = new Float32Array(rest); this.target = new Float32Array(G * P * 4);
    this.x0 = new Float32Array(rest); this.disp = new Float32Array(rest);   // the state before the last step, and the display copy
    this.d = new Float32Array(3 * P); this.acc = 0; this.F = null; this.steps = 0;
    // a guide ignores any collider its root is inside (the face ellipsoid reaches the temples, where
    // short hair is rooted; Dave's business cut sat 9 mm inside it at rest)
    const NC = this.colliders.length; this.skip = new Uint8Array(G * NC);
    for (let g = 0; g < G; g++) this.colliders.forEach((C, c) => { const k = 4 * g * P; if (rootInside(C, rest[k], rest[k + 1], rest[k + 2])) this.skip[g * NC + c] = 1; });
  }

  get M() { return this.F?.head ?? null; }
  set M(v) { if (v === null) this.F = null; }

  /** Put every point at its rest position under the head matrix (no velocity). frames: { head, neck } or the head's 4x4. */
  reset(frames) {
    const F = norm(frames); this.F = F; const { G, P, rest } = this, M = F.head;
    for (let k = 0; k < G * P; k++) { xf(M, rest[4 * k], rest[4 * k + 1], rest[4 * k + 2], this.x, 4 * k); this.x[4 * k + 3] = rest[4 * k + 3]; }
    this.xp.set(this.x); this.x0.set(this.x); this.acc = 0;
  }

  /** Positions for display: between the last two steps, by the time left over (no extrapolation, so
   *  no shimmer at rest; at most one step, 8 ms, behind). */
  display() {
    const f = this.acc / this.o.dt, { x, x0, disp } = this;
    for (let i = 0; i < x.length; i++) disp[i] = x0[i] + (x[i] - x0[i]) * f;
    return disp;
  }

  /** Advance by elapsed seconds (fixed substeps). frames: { head, neck } 4x4s (column-major) this frame,
   *  or the head's alone. Both are interpolated from the previous frame across the substeps. */
  update(elapsed, frames) {
    const F = norm(frames);
    if (!this.F) { this.reset(F); return 0; }
    const { dt, maxSteps } = this.o;
    this.acc = Math.min(this.acc + elapsed, maxSteps * dt);
    const n = Math.floor(this.acc / dt); this.acc -= n * dt;
    const F0 = this.F;
    for (let s = 1; s <= n; s++) {
      const f = s / n, Fi = {};   // linear blend of matrices: fine for small per-frame rotations
      for (const key of Object.keys(F)) { const A = F0[key] || F[key], B = F[key], C = new Float64Array(16); for (let k = 0; k < 16; k++) C[k] = A[k] + (B[k] - A[k]) * f; Fi[key] = C; }
      this.step(Fi);
    }
    if (n) this.F = F;
    return n;
  }

  /** Push point k out of every collider (frames F); returns the largest depth found (m). */
  collide(k, F, friction = 0) {
    const x = this.x, NC = this.colliders.length, g = Math.floor(k / (4 * this.P)); let worst = 0;
    for (let c = 0; c < NC; c++) {
      const C = this.colliders[c]; if (this.skip[g * NC + c]) continue;
      const M = C.frame === 'world' ? null : C.frame === 'torso' ? F.torso ?? null : F[C.frame] || F.head;   // torso: the body's (B3m), fixed without one
      // into the collider's frame (rigid inverse)
      let px = x[k], py = x[k + 1], pz = x[k + 2];
      if (M) { const rx = px - M[12], ry = py - M[13], rz = pz - M[14], s2 = M[0] * M[0] + M[1] * M[1] + M[2] * M[2]; px = (M[0] * rx + M[1] * ry + M[2] * rz) / s2; py = (M[4] * rx + M[5] * ry + M[6] * rz) / s2; pz = (M[8] * rx + M[9] * ry + M[10] * rz) / s2; }   // a scaled rotation's inverse (GNM on a body is scaled)
      const q = resolve(C, px, py, pz); if (!q) continue;
      worst = Math.max(worst, q.depth);
      let dx = q.x - px, dy = q.y - py, dz = q.z - pz;
      if (M) { const ex = M[0] * dx + M[4] * dy + M[8] * dz, ey = M[1] * dx + M[5] * dy + M[9] * dz, ez = M[2] * dx + M[6] * dy + M[10] * dz; dx = ex; dy = ey; dz = ez; }
      x[k] += dx; x[k + 1] += dy; x[k + 2] += dz;
      if (friction) for (let a = 0; a < 3; a++) this.xp[k + a] += friction * (x[k + a] - this.xp[k + a]);   // contact: lose some speed (stopping dead here broke the length passes)
    }
    return worst;
  }

  step(F) {
    F = norm(F); this.x0.set(this.x);
    const { G, P, rest, x, xp, target, len, d } = this, o = this.o, dt = o.dt, gdt = o.gravity * dt * dt, mm = o.maxMove, M = F.head;
    for (let k = 0; k < G * P; k++) xf(M, rest[4 * k], rest[4 * k + 1], rest[4 * k + 2], target, 4 * k);
    const hasC = this.colliders.length > 0;
    for (let g = 0; g < G; g++) {
      const base = g * P, pn = this.pin ? Math.max(2, this.pin[g]) : 2;   // held points: the root pair, or up to a ponytail's tie
      for (let i = 0; i < P; i++) {
        const k = 4 * (base + i);
        if (i < pn) { for (let a = 0; a < 3; a++) { xp[k + a] = x[k + a]; x[k + a] = target[k + a]; } continue; }
        const t = (i - pn + 2) / (P - pn + 1), stiff = o.stiffRoot * (1 - t) ** 2 + o.stiffTip;   // t as before with two pins
        for (let a = 0; a < 3; a++) {
          let v = (x[k + a] - xp[k + a]) * o.damping + (a === 1 ? gdt : 0);
          v = Math.max(-mm, Math.min(mm, v));
          xp[k + a] = x[k + a];
          x[k + a] += v + stiff * (target[k + a] - x[k + a] - v);
        }
      }
      // collisions and lengths, interleaved twice: collide, then follow the leader from the root
      // (recording each point's correction for the dynamic FTL velocity fix)
      d.fill(0);   // corrections summed over both passes (the second alone left the velocity fix with ~nothing: chaotic swirling)
      for (let pass = 0; pass < (hasC ? 2 : 1); pass++) {
        if (hasC) for (let i = pn; i < P; i++) this.collide(4 * (base + i), F, pass === 0 ? o.friction : 0);
        for (let i = pn - 1; i < P; i++) {
          const k = 4 * (base + i), kp = k - 4;
          let dx = x[k] - x[kp], dy = x[k + 1] - x[kp + 1], dz = x[k + 2] - x[kp + 2]; const l = Math.hypot(dx, dy, dz) || 1e-9, s = len[base + i] / l;
          const nx = x[kp] + dx * s, ny = x[kp + 1] + dy * s, nz = x[kp + 2] + dz * s;
          d[3 * i] += nx - x[k]; d[3 * i + 1] += ny - x[k + 1]; d[3 * i + 2] += nz - x[k + 2];
          x[k] = nx; x[k + 1] = ny; x[k + 2] = nz;
        }
      }
      // dynamic FTL: point i's velocity loses ftlDamping x the next point's correction
      for (let i = pn; i < P - 1; i++) { const k = 4 * (base + i); for (let a = 0; a < 3; a++) xp[k + a] += o.ftlDamping * d[3 * (i + 1) + a]; }
    }
    this.steps++;
  }

  /** Penetration of the guide points (not the pinned roots) into the colliders, with the last frames:
   *  { maxMm, meanMm, inside (share deeper than 1 mm) }. Measures only (positions unchanged). */
  penetration() {
    const F = this.F; if (!F) return null; let mx = 0, sum = 0, n = 0, inside = 0, deep = 0;
    for (let g = 0; g < this.G; g++) for (let i = 2; i < this.P; i++) {
      const k = 4 * (g * this.P + i), NC = this.colliders.length; let worst = 0;
      for (let c = 0; c < NC; c++) {
        const C = this.colliders[c]; if (this.skip[g * NC + c]) continue;
        const M = C.frame === 'world' ? null : C.frame === 'torso' ? F.torso ?? null : F[C.frame] || F.head;   // torso: the body's (B3m), fixed without one
        let px = this.x[k], py = this.x[k + 1], pz = this.x[k + 2];
        if (M) { const rx = px - M[12], ry = py - M[13], rz = pz - M[14], s2 = M[0] * M[0] + M[1] * M[1] + M[2] * M[2]; px = (M[0] * rx + M[1] * ry + M[2] * rz) / s2; py = (M[4] * rx + M[5] * ry + M[6] * rz) / s2; pz = (M[8] * rx + M[9] * ry + M[10] * rz) / s2; }   // a scaled rotation's inverse (GNM on a body is scaled)
        const q = resolve(C, px, py, pz); if (q) worst = Math.max(worst, q.depth);
      }
      mx = Math.max(mx, worst); sum += worst; n++; if (worst > 0.001) inside++; if (worst > 0.002) deep++;
    }
    return { maxMm: +(mx * 1000).toFixed(2), meanMm: +(sum / n * 1000).toFixed(3), inside: +(inside / n).toFixed(4), deep2: deep / n };
  }

  /** Largest relative stretch of any segment. */
  stretch() {
    let w = 0; const { G, P, x, len } = this;
    for (let g = 0; g < G; g++) for (let i = 1; i < P; i++) { const a = 4 * (g * P + i - 1), b = a + 4; w = Math.max(w, Math.abs(Math.hypot(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]) / len[g * P + i] - 1)); }
    return w;
  }

  /** Total kinetic energy proxy (sum of squared per-step moves), for tests. */
  motion() { let e = 0; for (let k = 0; k < this.G * this.P; k++) for (let a = 0; a < 3; a++) e += (this.x[4 * k + a] - this.xp[4 * k + a]) ** 2; return e; }
}

/** An ellipsoid (axis-aligned in the head's frame) around the scalp points S (3N), for the collider:
 *  centre at the bounding box's middle, radii from the box, shrunk so the strands' rest pose (a few mm
 *  out) stays outside. */
export function headEllipsoid(points, shrink = 0.97) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], points[i + a]); hi[a] = Math.max(hi[a], points[i + a]); }
  return { centre: [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2), radii: [0, 1, 2].map((a) => shrink * (hi[a] - lo[a]) / 2) };
}
