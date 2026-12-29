// A skirt as a sheet of cloth (Dave, 24 Dec, of the strands in js/skirt.js: "I suspect the physics model is wrong").
//
// The strands hang each from its own point, tied loosely to their neighbours, and a length is kept only from the point above down: a knee could
// not draw cloth from the waist or from the sides, so the cloth bulged, or was passed through, and rules had to say which side of a leg it was on.
// Here G x P points of one sheet, sewn round, take it equally from every side:
//
//   lengths    down and round the cloth, kept both ways (half the correction to each end); round it only as a limit: cloth folds, it does not stretch
//   the slant  across each cell, a softer limit: woven cloth gives on the bias, but not without end
//   reach      no point further from the hips than the cloth is long down to it (a quick way to what many passes would come to)
//   bending    round the cloth, points two apart held a little from closing up, so that its folds are round (not down it: it must fold over a knee)
//   bodies     the legs, the space between them, the hips, hands and heels; each point goes out of them the nearest way, with some of its slip
//              along them lost. The points are 5 cm apart and a thigh is 20 across, and it goes 2 cm in a step at the most: it cannot pass between.
//
// Positions in the world (metres), 1/120 s steps, as js/hair-sim.js, whose update, reset and display it uses.
import { HairSim } from './hair-sim.js';

const HIP = 0.1;             // the hip row's pull to its place on the pelvis, a step
const PASSES = 4, DEEP = 6;  // over the lengths, a step; and bent down, where fewer leave it restless
const SLIP = 0.25;           // how much of its slip along a leg a point loses in a step
const NEAR = 0.04;           // its resting shape draws it no harder than from here (m): held out over the knees, it is not pulled back into the lap
const STICK = 0.0007;        // what a leg holds the cloth against, a step (m; its weight is 0.0007)
const SLACK = 0.6;           // how short its length may get where there is more of it than room (in the lap, on the floor): finer folds than its points can show
const FULL = 1.35;           // gathered at the waist: there is this much more cloth round it than its hanging shape shows, for knees spread wide
const RUB = 0.8, RUBS = 4;   // how much of the difference from its neighbours' way a point loses, a step, and how many times over
const SOAK = 0.5;            // how much of the speed a leg's shove would give it the cloth soaks up: it goes with the knee, and does not fly on when the knee stops
const SEAT_PACE = 0.02;      // by a seat: the most a point moves in a step besides going with what carries it (m)
const REACH = 0.08;          // no point is moved further than this within a step (m)
const STAY = 0.5;            // seated and still: how much of its own movement the cloth loses besides, a step (where it only just touched the side of a thigh it trembled there without end)
const RIM = 0.5;             // seated: how far to a thigh's side its front's cloth is still lifted over it (the square of the share of its thickness)
const CLOSE = 0.33;          // points two apart: no nearer than this share of the cloth between them
const BENT_PACE = 0.03;      // bent down: the same (less, and a leg got out of the cloth as the monk rose)
const STILL = 0.15, LIE = 0.0003;   // bent down and keeping still: the knees slower than this (m/s) for a second, and then the most a point moves in a step (it fluttered behind the knees without end; Dave, 25 Dec: "the skirt flutters when it should be still")
const WRING = 0.5, WRUNG = 0.3; // how far a row may be turned from the hips, for each metre below them (rad), and how much of what is over it is turned back in a step
const at = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];

export class SheetSim extends HairSim {
  /**
   * rest: Float32Array(G * P * 4) in rest space (z up), hipRow: the row on the hips, wide: the cloth's length round at each row (m).
   * opts: { damp: how fast what it moves besides its wearer dies away (1/s), shape: the pull to its resting shape, joints: { lthigh, rthigh, lcalf,
   * rcalf, lfoot, rfoot } in rest space, seatFrames, seatPush: js/skirt.js's }. colliders as js/skirt.js bodyColliders.
   */
  constructor(rest, G, P, hipRow, wide, opts, colliders) {
    super(rest, G, P, { gravity: -9.81, damping: 0.995, maxMove: 0.05, maxSteps: 8, ...opts }, []);
    this.rim = RIM; this.bodies = colliders; this.hipRow = hipRow; this.joints = opts.joints; this.damp = opts.damp ?? 9; this.shape = opts.shape ?? 0.0008;
    this.w = Float64Array.from(wide, (c) => 2 * (c / (2 * Math.PI)) * Math.sin(Math.PI / G)); this.dn = new Float64Array(P); this.reach = new Float64Array(P);
    for (let i = 1; i < P; i++) { let s = 0; for (let g = 0; g < G; g++) s += this.len[g * P + i]; this.dn[i] = s / G; if (i > hipRow) this.reach[i] = this.reach[i - 1] + this.dn[i]; }
    this.long = opts.long ?? new Array(G).fill(1);   // (each column's length to the others')
    this.caps = colliders.map(() => ({ a: [0, 0, 0], b: [0, 0, 0], a0: null, b0: null, ra: 0, rb: 0 }));
    this.front = Array.from({ length: G }, (_, g) => { const k = 4 * (g * P + hipRow), y = rest[k + 1] - (opts.joints.lthigh[1]); return -y > 0.7 * Math.abs(rest[k]); });
    this.back = Array.from({ length: G }, (_, g) => { const k = 4 * (g * P + hipRow); return rest[k + 1] - opts.joints.lthigh[1] > 0.7 * Math.abs(rest[k]); });
    this.floorY = -Infinity; this.seatY = -Infinity; this.seats = null; this.seated = false; this.carry = null; this.edge = this.edgeMax = opts.edge ?? 0;
  }
  reset(F) { super.reset(F); for (const c of this.caps) c.a0 = null; this.carry = null; }

  /** Whether a leg is outside the cloth. */
  #outside(F) {
    const J = this.joints, { G, P, x, hipRow: H } = this;
    for (const s of ['l', 'r']) for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const p = at(F[`${s}calf`], J[`${s}calf`].map((v, a) => v + f * (J[`${s}foot`][a] - v)));
      // (how often the row at its height goes round it)
      let i = H, near = 1; for (let r = H; r < P; r++) { let y = 0; for (let g = 0; g < G; g++) y += x[4 * (g * P + r) + 1] / G; if (Math.abs(y - p[1]) < near) { near = Math.abs(y - p[1]); i = r; } } if (near > 0.06) continue;
      let turn = 0, was = null; for (let g = 0; g <= G; g++) { const k = 4 * ((g % G) * P + i), a = Math.atan2(x[k + 2] - p[2], x[k] - p[0]); if (was !== null) turn += Math.atan2(Math.sin(a - was), Math.cos(a - was)); was = a; }
      if (Math.abs(turn) < 3) return true;
    }
    return false;
  }
  /** Just up from a seat (js/skirt.js): the back of it caught before the calves is let down behind them, in a third of a second. */
  rose(F, dt) {
    if (!(this.homing > 0)) { if (this.#outside(F)) this.homing = 0.35; else return; }
    this.homing -= dt; const { G, P, x, xp, target, hipRow: H } = this, f = 1 - Math.exp(-dt * 12), MOST = (0.3 + 14 * Math.max(0, 0.35 - this.homing)) * dt;   // (starting gently: from 0.3 m/s to 5)
    for (let g = 0; g < G; g++) if (!this.front[g]) for (let i = H + 1, k = 4 * (g * P + i); i < P; i++, k += 4) for (let a = 0; a < 3; a++) { const d = Math.max(-MOST, Math.min(MOST, (target[k + a] - x[k + a]) * f)); x[k + a] += d; xp[k + a] += d; }
  }
  /** A leg outside the cloth while its wearer stands (however it came there): after a moment the cloth is hung afresh. -> whether it was. */
  mend(F, dt) {
    if (this.bent || this.seated || this.homing > 0) { this.lost = 0; return false; }
    if ((this.looked = (this.looked ?? 0) + dt) < 0.06) return false; dt = this.looked; this.looked = 0;
    this.lost = this.#outside(F) ? (this.lost ?? 0) + dt : 0; if (this.lost < 0.25) return false;
    const near = this.seats; this.seats = null; this.reset(F); for (let n = 0; n < 60; n++) this.step(F); this.seats = near; this.xp.set(this.x); this.lost = 0; return true;
  }
  /** Hung by rule (js/skirt.js hang): out of the legs, and no more. */
  clear(F) {
    this.by = null; this.#bodies(F); this.#near(); for (let n = 0; n < 2; n++) this.#out(false);
    for (let k = 1; k < this.x.length; k += 4) if (this.x[k] < this.floorY) this.x[k] = this.floorY;
  }
  /**
   * The cloth wrung no more than so far round the hips (Dave, 25 Dec: "fix the bunching of the apron in the fast spins"): spun, it was left behind 130 degrees, half of
   * them just under the hips, and the apron was drawn round her side in a rope. Each row that is over is turned back whole, about its own middle, so nothing in it is moved together.
   */
  #unwring() {
    const { G, P, x, xp, target, hipRow: H, reach } = this, S = 4 * P;
    for (let i = H + 1; i < P; i++) {
      let ax = 0, az = 0, bx = 0, bz = 0, c = 0, d = 0; const most = (this.wring ?? WRING) * reach[i];
      for (let g = 0, k = 4 * i; g < G; g++, k += S) { ax += x[k]; az += x[k + 2]; bx += target[k]; bz += target[k + 2]; } ax /= G; az /= G; bx /= G; bz /= G;
      for (let g = 0, k = 4 * i; g < G; g++, k += S) { const px = x[k] - ax, pz = x[k + 2] - az, tx = target[k] - bx, tz = target[k + 2] - bz; c += tz * px - tx * pz; d += tx * px + tz * pz; }
      const a = Math.atan2(c, d), over = Math.abs(a) - most; if (over <= 0) continue;
      const t = -Math.sign(a) * over * WRUNG, s = Math.sin(t), q = Math.cos(t) - 1;
      for (let g = 0, k = 4 * i; g < G; g++, k += S) { const px = x[k] - ax, pz = x[k + 2] - az, mx = q * px + s * pz, mz = q * pz - s * px; x[k] += mx; x[k + 2] += mz; xp[k] += mx; xp[k + 2] += mz; }
    }
  }
  /** Where the bodies are this step, and were the last (what lies on them goes with them). */
  #bodies(F, dt = 0) {
    const J = this.joints, ends = (s) => ({ h: at(F[`${s}thigh`], J[`${s}thigh`]), k: at(F[`${s}calf`], J[`${s}calf`]), a: at(F[`${s}calf`], J[`${s}foot`]) }), L = ends('l'), R = ends('r');
    const mid = (p, q) => p.map((v, i) => (v + q[i]) / 2), far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), of = (f) => this.bodies.find((c) => c.shape === 'frustum' && c.frame === f);
    // (hands resting on raised knees would knead the cloth up into the lap)
    this.bent = [L, R].some((s) => s.h[1] - s.k[1] < 0.75 * far(s.h, s.k));
    { const was = this.legsWas, v = was && dt ? Math.max(far(L.h, was[0]), far(L.k, was[1]), far(R.k, was[2])) / dt : 1; this.legsWas = [L.h, L.k, R.k]; this.still = this.bent && !this.seated ? Math.max(0, Math.min(1, (this.still ?? 0) + dt * (v < STILL ? 1 : -8))) : 0; }
    this.bodies.forEach((C, n) => {
      const c = this.caps[n]; let a, b;
      if (C.shape === 'ellipsoid') { a = b = at(F[C.frame], C.centre); c.M = F[C.frame]; c.r = C.radii; c.big = Math.max(...C.radii); }
      else if (C.shape === 'figure') { a = b = at(F[C.frame], C.centre); c.M = F[C.frame]; c.hips = C.hips; C.hips.most ??= Float64Array.from({ length: C.hips.rows - 1 }, (_, i) => Math.max(...C.hips.r.subarray(i * C.hips.A, (i + 2) * C.hips.A)) ** 2); c.big = C.big ??= Math.hypot(Math.max(...C.hips.r), C.hips.dz * C.hips.rows / 2); }
      else if (C.gap !== undefined) {
        // (between the legs, as wide as they are apart: the front spans them, it is not drawn in round each)
        const top = mid(L.h, R.h), kn = mid(L.k, R.k), an = mid(L.a, R.a), rk = Math.max(0.01, far(L.k, R.k) / 2 - of('lcalf').ra + 0.03), ra = Math.max(0.01, far(L.a, R.a) / 2 - of('lcalf').rb + 0.03);
        a = C.gap ? kn : [top[0], top[1] - 0.06, top[2]]; b = C.gap ? an : kn; c.ra = Math.min(0.09, C.gap ? rk : 0.03); c.rb = Math.min(0.09, C.gap ? ra : rk);
      } else { a = at(F[C.frame], C.a); b = at(F[C.frame], C.b); c.ra = C.ra; c.rb = C.rb; const M = F[C.frame], ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], u = -(M[4] * ex + M[5] * ey + M[6] * ez) / (ex * ex + ey * ey + ez * ez), f = [-M[4] - u * ex, -M[5] - u * ey, -M[6] - u * ez], l = Math.hypot(...f); c.f = f.map((v) => v / l); c.shin = !C.thigh; c.long = far(a, b); if (C.shoe) { const l2 = ex * ex + ey * ey + ez * ez, w = -ey / l2, U = [w * ex, 1 + w * ey, w * ez], m = Math.hypot(...U) || 1; c.f = null; c.up = U.map((v) => v / m); c.shoe = true; } }
      c.a0 = c.a1 ?? a; c.b0 = c.b1 ?? b; if (far(c.a0, a) > 0.1) { c.a0 = a; c.b0 = b; }
      c.a = c.a1 = a; c.b = c.b1 = b; c.ell = C.shape !== 'frustum'; c.soft = C.gap !== undefined;

      c.hand = /hand/.test(C.frame); c.m = mid(a, b); c.rr = (c.ell ? c.big : far(a, b) / 2 + Math.max(c.ra, c.rb)) ** 2;
    });
  }
  /** Which points are near enough each body to come into it this step (the rest need no looking at in each pass). */
  #near() {   // (the hands not till well up from a seat: they pushed up from her lap under the cloth, and it stood out at both hips)
    const { x, hipRow: H, P } = this, S = 4 * P;
    for (const c of this.caps) {
      const on = (c.on ??= new Int32Array(this.G * P)), [mx, my, mz] = c.m, R = (Math.sqrt(c.rr) + REACH) ** 2; let n = 0;
      if (!((c.hand && (this.bent || this.unseen || this.seated || this.easy > 0)) || (c.shoe && this.seats))) for (let h = 0; h < x.length; h += S) for (let k = h + 4 * H; k < h + S; k += 4) { const dx = x[k] - mx, dy = x[k + 1] - my, dz = x[k + 2] - mz; if (dx * dx + dy * dy + dz * dz < R) on[n++] = k; }
      if (!c.ell && n) {
        // (and of those, the ones near the leg itself, not only the ball round it)
        const [ax, ay, az] = c.a, ex = c.b[0] - ax, ey = c.b[1] - ay, ez = c.b[2] - az, L2 = ex * ex + ey * ey + ez * ez || 1e-9, ra = c.ra + REACH, rb = c.rb - c.ra, all = n; n = 0;
        for (let q = 0; q < all; q++) {
          const k = on[q], px = x[k] - ax, py = x[k + 1] - ay, pz = x[k + 2] - az; let s = (px * ex + py * ey + pz * ez) / L2; s = s < 0 ? 0 : s > 1 ? 1 : s;
          const qx = px - s * ex, qy = py - s * ey, qz = pz - s * ez, r = ra + s * rb; if (qx * qx + qy * qy + qz * qz < r * r) on[n++] = k;
        }
      }
      c.n = n;
    }
  }
  /** Every point out of the bodies; last: and what it loses of its slip there. */
  #out(last) {
    const { G, P, x, xp, reach } = this;
    for (const c of this.caps) {
      if ((c.hand && (this.bent || this.unseen)) || (c.shoe && this.seats)) continue;
      const by = this.by, on = c.on, [mx, my, mz] = c.m, rr = c.rr, [ax, ay, az] = c.a, ex = c.b[0] - ax, ey = c.b[1] - ay, ez = c.b[2] - az, L2 = ex * ex + ey * ey + ez * ez || 1e-9, M = c.M, ell = c.ell, ra = c.ra, dr = c.rb - c.ra;
      for (let n = 0; n < c.n; n++) {
        const k = on[n], x0 = x[k], x1 = x[k + 1], x2 = x[k + 2];
        let s = 0, px, py, pz;
        if (ell) {
          const dx = x0 - mx, dy = x1 - my, dz = x2 - mz; if (dx * dx + dy * dy + dz * dz > rr) continue;
          if (c.hips) {
            // the hips' own outline: as far out as she is, at this height and this way round
            const h = c.hips, A = h.A, R = h.r, lz = (M[8] * dx + M[9] * dy + M[10] * dz) / h.dz + (h.rows - 1) / 2; if (lz <= (this.seated ? 5 : 0) || lz >= h.rows - 1) continue;   // (seated, not what she sits on: it was pushed sideways there, and the seat pushed it back)
            const lx = M[0] * dx + M[1] * dy + M[2] * dz, ly = M[4] * dx + M[5] * dy + M[6] * dz, d2 = lx * lx + ly * ly; if (d2 < 1e-8 || d2 >= h.most[lz | 0]) continue; const d = Math.sqrt(d2);
            let g = Math.atan2(ly, lx) * A / (2 * Math.PI); if (g < 0) g += A; const g0 = Math.floor(g) % A, g1 = (g0 + 1) % A, fg = g - Math.floor(g), i0 = Math.floor(lz), fz = lz - i0, o = i0 * A, q = o + A;
            const r = (R[o + g0] * (1 - fg) + R[o + g1] * fg) * (1 - fz) + (R[q + g0] * (1 - fg) + R[q + g1] * fg) * fz; if (r <= d) continue;
            const f = (r - d) / d, a = lx * f, e = ly * f; px = M[0] * a + M[4] * e; py = M[1] * a + M[5] * e; pz = M[2] * a + M[6] * e;
          } else {
          const u = (M[0] * dx + M[1] * dy + M[2] * dz) / c.r[0], v = (M[4] * dx + M[5] * dy + M[6] * dz) / c.r[1], w = (M[8] * dx + M[9] * dy + M[10] * dz) / c.r[2], q = Math.sqrt(u * u + v * v + w * w); if (q >= 1 || q < 1e-6) continue;
          const f = 1 / q - 1; px = dx * f; py = dy * f; pz = dz * f;
          }
        } else {
          const ox = x0 - ax, oy = x1 - ay, oz = x2 - az; s = (ox * ex + oy * ey + oz * ez) / L2; s = s < 0 ? 0 : s > 1 ? 1 : s;
          const qx = ox - s * ex, qy = oy - s * ey, qz = oz - s * ez, r = ra + s * dr, d2 = qx * qx + qy * qy + qz * qz; if (d2 >= r * r || d2 < 1e-12) continue;
          const q0 = k >> 2, g = (q0 / P) | 0, i = q0 - g * P, f = r / Math.sqrt(d2) - 1; px = qx * f; py = qy * f; pz = qz * f;
          // (seated, cloth at the thigh's very side hangs down it: lifted back over the top it slid down and was lifted again, without end)
          // (the front's cloth goes out by the leg's front, wherever in the leg it is: a thigh is joined to the body, there is no way round behind it;
          // cloth further down than the thigh is long hangs past the knee, and goes round its end the nearest way)
          if (c.f && s < 1 && (c.shin ? s > 0 : reach[i] < c.long) && this.front[g]) { const u = qx * c.f[0] + qy * c.f[1] + qz * c.f[2]; if (u < 0 && !(((this.seated && !this.rising) || this.still > 0) && d2 - u * u > this.rim * r * r)) { const t = Math.sqrt(u * u + r * r - d2) - u; px = c.f[0] * t; py = c.f[1] * t; pz = c.f[2] * t; } }
          // (over a shoe, never under it: Dave, 24 Dec: "Some of the women's feet are pushing through the bottoms of their skirts")
          else if (c.shoe) { const [ux, uy, uz] = c.up, u = qx * ux + qy * uy + qz * uz; if (u < 0) { const t = Math.sqrt(u * u + r * r - d2) - u; px = ux * t; py = uy * t; pz = uz * t; } }
          // (and by a seat the back's by its back: squeezed between a calf and the seat as she gets up, it came through to the front)
          else if (c.f && (this.seats || this.homing > 0 || this.easy > 0 || this.unseen || this.bent) && this.back[g]) { const u = qx * c.f[0] + qy * c.f[1] + qz * c.f[2]; if (u > 0) { const t = Math.sqrt(u * u + r * r - d2) + u; px = -c.f[0] * t; py = -c.f[1] * t; pz = -c.f[2] * t; } }
        }
        if (by && !c.soft) { const b = by; for (let a = 0; a < 3; a++) b[k + a] = (c.a[a] - c.a0[a]) * (1 - s) + (c.b[a] - c.b0[a]) * s; b[k + 3] = 1; }
        x[k] += px; x[k + 1] += py; x[k + 2] += pz; xp[k] += SOAK * px; xp[k + 1] += SOAK * py; xp[k + 2] += SOAK * pz;
        if (last && !c.soft && c.f) {
          // it lies on her, and slides only when drawn harder than it holds
          const l = 1 / (Math.sqrt(px * px + py * py + pz * pz) || 1), x0 = this.x0, s0 = x[k] - x0[k] - (c.a[0] - c.a0[0]) * (1 - s) - (c.b[0] - c.b0[0]) * s, s1 = x[k + 1] - x0[k + 1] - (c.a[1] - c.a0[1]) * (1 - s) - (c.b[1] - c.b0[1]) * s, s2 = x[k + 2] - x0[k + 2] - (c.a[2] - c.a0[2]) * (1 - s) - (c.b[2] - c.b0[2]) * s;
          const n = (s0 * px + s1 * py + s2 * pz) * l * l, t0 = s0 - n * px, t1 = s1 - n * py, t2 = s2 - n * pz, t = Math.sqrt(t0 * t0 + t1 * t1 + t2 * t2) || 1e-9, back = Math.min(1, STICK / t); x[k] -= t0 * back; x[k + 1] -= t1 * back; x[k + 2] -= t2 * back;
        }
        if (last && !c.soft) for (let a = 0; a < 3; a++) { const go = (c.a[a] - c.a0[a]) * (1 - s) + (c.b[a] - c.b0[a]) * s; xp[k + a] += SLIP * (x[k + a] - xp[k + a] - go); }
      }
    }
  }

  /**
   * How far each thigh is raised, 0 to 1 (null: neither), for the top of the skirt to fold with it (Dave, 25 Dec, of the alewife bending down: "strange bulges appear at the
   * tops of her thighs ... The fabric should follow the surface of her thighs"): from waist to hips it kept its standing shape, stiff on the pelvis, and stood up as a ridge
   * over the raised thighs. fold: how far each point of those rows goes with either thigh: only in front, half way at the hip joint (the crease) and wholly 7 cm below it.
   */
  #lifts(F) {
    const J = this.joints, M = F.head; if (!J || !F.lthigh) return null; const { G, P, rest, hipRow: H } = this, step = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    if (!this.fold) {
      this.fold = new Float32Array(2 * G * (H + 1)); const mx = (J.lthigh[0] + J.rthigh[0]) / 2, my = (J.lthigh[1] + J.rthigh[1]) / 2, mz = (J.lthigh[2] + J.rthigh[2]) / 2, way = Math.sign(J.lthigh[0] - J.rthigh[0]) || 1;
      for (let g = 0; g < G; g++) for (let i = 1; i <= H; i++) { const k = 4 * (g * P + i), f = step(my - rest[k + 1], -0.01, 0.08) * Math.max(0, Math.min(1, 0.5 + (mz - rest[k + 2]) / 0.14)), l = step(way * (rest[k] - mx), -0.06, 0.06); this.fold[2 * (g * (H + 1) + i)] = f * l; this.fold[2 * (g * (H + 1) + i) + 1] = f * (1 - l); }
    }
    let any = false; const out = this.lift ??= [0, 0];
    for (const [n, s] of [[0, 'l'], [1, 'r']]) {
      const d = [0, 1, 2].map((a) => J[`${s}calf`][a] - J[`${s}thigh`][a]), l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], A = F[`${s}thigh`], to = (Q) => [0, 1, 2].map((a) => Q[a] * d[0] + Q[4 + a] * d[1] + Q[8 + a] * d[2]), u = to(A), v = to(M);
      const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / l2, ahead = -((u[0] - v[0]) * M[4] + (u[1] - v[1]) * M[5] + (u[2] - v[2]) * M[6]);
      out[n] = ahead > 0 ? step(-cos, -0.93, -0.6) : 0; if (out[n] > 0) any = true;   // (from 22 degrees, more than walking does, to 53)
    }
    return any ? out : null;
  }
  step(F) {
    if (F.length === 16) F = { head: F };
    this.x0.set(this.x);
    const { G, P, rest, x, xp, target, hipRow: H, w, dn, reach, long, o } = this, dt = o.dt, mm = o.maxMove, gdt = o.gravity * dt * dt, M = F.head, W = F.waist ?? M;
    // where it would hang by its cut: from the hips as they are, straight down (js/skirt.js SkirtSim.step)
    const n = Math.hypot(M[4], M[6]) || 1, bx = M[4] / n, bz = M[6] / n; let cx = 0, cy = 0, cz = 0;
    const T = (this.T ??= new Float64Array(16)), fx = bx, fz = bz, lifts = this.#lifts(F);
    for (let i = 0; i <= H; i++) {
      const f = 1 - i / H; for (let e = 0; e < 16; e++) T[e] = M[e] + (W[e] - M[e]) * f;
      const lift = i ? lifts : null;
      for (let g = 0; g < G; g++) { const k = 4 * (g * P + i), rx = rest[k], ry = rest[k + 1], rz = rest[k + 2]; if (lift) { const a = lift[0] * this.fold[2 * (g * (H + 1) + i)], b = lift[1] * this.fold[2 * (g * (H + 1) + i) + 1], q = 1 - a - b, L = F.lthigh, R = F.rthigh; for (let e = 0; e < 3; e++) target[k + e] = q * (T[e] * rx + T[4 + e] * ry + T[8 + e] * rz + T[12 + e]) + a * (L[e] * rx + L[4 + e] * ry + L[8 + e] * rz + L[12 + e]) + b * (R[e] * rx + R[4 + e] * ry + R[8 + e] * rz + R[12 + e]); continue; } target[k] = T[0] * rx + T[4] * ry + T[8] * rz + T[12]; target[k + 1] = T[1] * rx + T[5] * ry + T[9] * rz + T[13]; target[k + 2] = T[2] * rx + T[6] * ry + T[10] * rz + T[14]; }
    }
    for (let g = 0; g < G; g++) {
      const h = 4 * (g * P + H), hx = rest[h], hy = rest[h + 1], tx = target[h], ty = target[h + 1] - rest[h + 2], tz = target[h + 2]; cx += tx / G; cy += target[h + 1] / G; cz += tz / G;
      for (let i = H + 1, k = h + 4; i < P; i++, k += 4) { const dx = rest[k] - hx, dy = rest[k + 1] - hy; target[k] = tx - dx * fz + dy * fx; target[k + 1] = ty + rest[k + 2]; target[k + 2] = tz + dx * fx + dy * fz; }
    }
    // how its wearer goes and turns: the cloth's own movement besides dies away
    const yaw = Math.atan2(-M[2], M[0]), was = this.carry; this.carry = [cx, cy, cz, yaw];
    let gx = 0, gy = 0, gz = 0, gw = 0; const moved = was && Math.hypot(cx - was[0], cy - was[1], cz - was[2]) < 0.1; if (moved) { gx = cx - was[0]; gy = cy - was[1]; gz = cz - was[2]; gw = Math.atan2(Math.sin(yaw - was[3]), Math.cos(yaw - was[3])); }
    const drag = moved ? 1 - Math.exp(-this.damp * dt) : 0;
    const easy_ = 1 - (this.stay ?? STAY) * Math.max(this.calm ?? 0, this.still ?? 0), keep = o.damping * (1 - drag) * easy_, keepY = o.damping * (1 - 0.35 * drag) * easy_, shape = this.shape;
    for (let g = 0; g < G; g++) for (let i = 0, k = 4 * g * P; i < P; i++, k += 4) {
      const x0 = x[k], x1 = x[k + 1], x2 = x[k + 2], t0 = target[k], t1 = target[k + 1], t2 = target[k + 2];
      if (i < H) { xp[k] = x0; xp[k + 1] = x1; xp[k + 2] = x2; x[k] = t0; x[k + 1] = t1; x[k + 2] = t2; continue; }
      const c0 = gx + gw * (x2 - cz), c2 = gz - gw * (x0 - cx);
      let v0 = c0 + (x0 - xp[k] - c0) * keep, v1 = gy + (x1 - xp[k + 1] - gy) * keepY + gdt, v2 = c2 + (x2 - xp[k + 2] - c2) * keep;
      v0 = v0 > mm ? mm : v0 < -mm ? -mm : v0; v1 = v1 > mm ? mm : v1 < -mm ? -mm : v1; v2 = v2 > mm ? mm : v2 < -mm ? -mm : v2;
      xp[k] = x0; xp[k + 1] = x1; xp[k + 2] = x2; const o0 = t0 - x0 - v0, o2 = t2 - x2 - v2;
      if (i === H) { x[k] = x0 + v0 + HIP * o0; x[k + 1] = x1 + v1 + HIP * (t1 - x1 - v1); x[k + 2] = x2 + v2 + HIP * o2; continue; }
      x[k] = x0 + v0 + shape * (o0 > NEAR ? NEAR : o0 < -NEAR ? -NEAR : o0); x[k + 1] = x1 + v1; x[k + 2] = x2 + v2 + shape * (o2 > NEAR ? NEAR : o2 < -NEAR ? -NEAR : o2);
    }
    // (whirl, 0 to 1: its wearer spinning, from 2 rad/s to 4, for js/skirt.js, which then leaves out the small folds it adds: quick to come, slow to go)
    if (!this.bent && !this.seated && !this.seats) this.#unwring();
    { const to = Math.max(0, Math.min(1, (Math.abs(gw) / dt - 2) / 2)), was = this.whirl ?? 0; this.whirl = was + (to - was) * (1 - Math.exp(-dt * (to > was ? 12 : 2))); }
    this.#bodies(F, dt); this.#near();
    // (someone turning round before a seat: the cloth sweeps by it, and is not held between it and a leg, which then came out through it)
    let seats = this.seats && o.seatFrames ? o.seatFrames(this.seats, M, this.hipJ) : null; const S = 4 * P;
    this.turning = Math.abs(gw) > 1.5 * dt ? 0.1 : Math.max(0, (this.turning ?? 0) - dt); if (seats && this.turning > 0 && !this.seated && !seats.some((q) => q.sat)) seats = null;
    if (this.easy > 0) this.easy -= dt;
    const by = this.by = seats || this.easy > 0 || (this.bent && !this.unseen) ? (this.legBy ??= new Float32Array(S * G)).fill(0) : null;   // (how the leg that pushed a point went this step, and 1)
    const floor = this.floorY, chair = this.seatY > floor;
    const passes = this.bent && !this.seated ? DEEP : PASSES;
    for (let it = 0; it < passes; it++) {
      // two points: no further apart than so much (all of what is over), no nearer than so much (some of it), half the correction to each; the hips' row is heavy.
      // Going round a row, the points in hand (a, the next two b and c, and below them d and e) are handed on: each is read and written once
      for (let i = H; i < P; i++) {
        const row = 4 * i, wi = w[i], under = i < P - 1, two = i > H, cell = under ? Math.hypot(dn[i + 1], FULL * (w[i] + w[i + 1]) / 2) : 0, cell2 = cell * cell, pa = two ? 0.5 : 0.1 / 1.1, pb = 1 - pa;
        const h1 = FULL * wi, h12 = h1 * h1, l1 = 0.25 * wi, l12 = l1 * l1, h2 = 2 * h1, h22 = h2 * h2, l2 = 2 * CLOSE * wi, l22 = l2 * l2, last = row + (G - 1) * S;
        let k = row, r = row + S, dx, dy, dz, d, a0 = x[k], a1 = x[k + 1], a2 = x[k + 2], b0 = x[r], b1 = x[r + 1], b2 = x[r + 2], c0 = 0, c1 = 0, c2 = 0, d0 = 0, d1 = 0, d2 = 0, e0 = 0, e1 = 0, e2 = 0;
        if (under) { d0 = x[k + 4]; d1 = x[k + 5]; d2 = x[k + 6]; }
        for (let g = 0; g < G; g++) {
          const r2 = r === last ? row : r + S; c0 = x[r2]; c1 = x[r2 + 1]; c2 = x[r2 + 2];
          dx = b0 - a0; dy = b1 - a1; dz = b2 - a2; d = dx * dx + dy * dy + dz * dz; if (d > h12 || d < l12) { const l = Math.sqrt(d) || 1e-9, f = 0.5 * (l > h1 ? (l - h1) / l : 0.3 * (l - l1) / l); dx *= f; dy *= f; dz *= f; a0 += dx; a1 += dy; a2 += dz; b0 -= dx; b1 -= dy; b2 -= dz; }
          if (two) { dx = c0 - a0; dy = c1 - a1; dz = c2 - a2; d = dx * dx + dy * dy + dz * dz; if (d > h22 || d < l22) { const l = Math.sqrt(d) || 1e-9, f = 0.5 * (l > h2 ? (l - h2) / l : 0.1 * (l - l2) / l); dx *= f; dy *= f; dz *= f; a0 += dx; a1 += dy; a2 += dz; c0 -= dx; c1 -= dy; c2 -= dz; } }
          if (under) {
            const hd = dn[i + 1] * long[g], hd2 = hd * hd, ld = SLACK * hd, ld2 = ld * ld; e0 = x[r + 4]; e1 = x[r + 5]; e2 = x[r + 6];
            dx = d0 - a0; dy = d1 - a1; dz = d2 - a2; d = dx * dx + dy * dy + dz * dz; if (d > hd2 || d < ld2) { const l = Math.sqrt(d) || 1e-9, f = l > hd ? (l - hd) / l : 0.1 * (l - ld) / l, p = f * pa, q = f * pb; a0 += dx * p; a1 += dy * p; a2 += dz * p; d0 -= dx * q; d1 -= dy * q; d2 -= dz * q; }
            dx = e0 - a0; dy = e1 - a1; dz = e2 - a2; d = dx * dx + dy * dy + dz * dz; if (d > cell2) { const l = Math.sqrt(d) || 1e-9, f = (l - cell) / l, p = f * pa, q = f * pb; a0 += dx * p; a1 += dy * p; a2 += dz * p; e0 -= dx * q; e1 -= dy * q; e2 -= dz * q; }
            dx = d0 - b0; dy = d1 - b1; dz = d2 - b2; d = dx * dx + dy * dy + dz * dz; if (d > cell2) { const l = Math.sqrt(d) || 1e-9, f = (l - cell) / l, p = f * pa, q = f * pb; b0 += dx * p; b1 += dy * p; b2 += dz * p; d0 -= dx * q; d1 -= dy * q; d2 -= dz * q; }
            x[k + 4] = d0; x[k + 5] = d1; x[k + 6] = d2; d0 = e0; d1 = e1; d2 = e2;
          }
          x[k] = a0; x[k + 1] = a1; x[k + 2] = a2; a0 = b0; a1 = b1; a2 = b2; b0 = c0; b1 = c1; b2 = c2; k = r; r = r2;
        }
        x[k] = a0; x[k + 1] = a1; x[k + 2] = a2; x[r] = b0; x[r + 1] = b1; x[r + 2] = b2; if (under) { x[k + 4] = d0; x[k + 5] = d1; x[k + 6] = d2; }
      }
      // no further from the hips than the cloth is long
      for (let g = 0; g < G; g++) { const h = g * S + 4 * H; for (let i = H + 2, k = h + 8; i < P; i++, k += 4) { const dx = x[k] - x[h], dy = x[k + 1] - x[h + 1], dz = x[k + 2] - x[h + 2], d = dx * dx + dy * dy + dz * dz, far = reach[i] * long[g]; if (d > far * far) { const f = far / Math.sqrt(d); x[k] = x[h] + dx * f; x[k + 1] = x[h + 1] + dy * f; x[k + 2] = x[h + 2] + dz * f; } } }
      if (!seats) this.#out(it === passes - 1);
      for (let g = 0; g < G; g++) for (let i = H, k = g * S + 4 * H; i < P; i++, k += 4) {
        const low = chair && Math.hypot(x[k] - M[12], x[k + 2] - M[14]) < 0.32 ? this.seatY : floor;
        if (x[k + 1] < low) { x[k + 1] = low; if (it === passes - 1) { xp[k + 1] = low; for (const a of [0, 2]) xp[k + a] += 0.4 * (x[k + a] - xp[k + a]); } }
        if (seats) o.seatPush(x, k, seats, this.seatGap, this.x0, this.edge);
      }
      if (seats) this.#out(it === passes - 1);   // (the legs last: a foot goes in under a bench, and cloth squeezed between the two came out past the ankle)
    }
    // (by a seat: from one side of its edge to the other in one step is a snap; it goes over in a few, besides going with the hips or with the leg under it)
    const ends = [cx, cz];
    // (and just up from one: let down behind the calves at once, it went a quarter of a metre in a picture; 25 Dec)
    if (by) for (let g = 0; g < G; g++) for (let i = H + 1, k = g * S + 4 * i; i < P; i++, k += 4) {
      const x0 = this.x0, hx = gx + gw * (x0[k + 2] - ends[1]), hz = gz - gw * (x0[k] - ends[0]), dx = x[k] - x0[k], dy = x[k + 1] - x0[k + 1], dz = x[k + 2] - x0[k + 2], leg = by[k + 3] && Math.hypot(dx - by[k], dy - by[k + 1], dz - by[k + 2]) < Math.hypot(dx - hx, dy - gy, dz - hz);
      const cx = leg ? by[k] : hx, cy = leg ? by[k + 1] : gy, cz = leg ? by[k + 2] : hz, l = Math.hypot(dx - cx, dy - cy, dz - cz); const most = seats || this.easy > 0 ? SEAT_PACE : BENT_PACE; if (l <= most) continue;
      const f = most / l; x[k] = x0[k] + cx + (dx - cx) * f; x[k + 1] = x0[k + 1] + cy + (dy - cy) * f; x[k + 2] = x0[k + 2] + cz + (dz - cz) * f;
    }
    if (this.still > 0) { const x0 = this.x0, m = SEAT_PACE * (1 - this.still) + LIE; for (let g = 0; g < G; g++) for (let i = H + 1, k = g * S + 4 * i; i < P; i++, k += 4) { const dx = x[k] - x0[k] - gx, dy = x[k + 1] - x0[k + 1] - gy, dz = x[k + 2] - x0[k + 2] - gz, l2 = dx * dx + dy * dy + dz * dz; if (l2 > m * m) { const f = m / Math.sqrt(l2); x[k] = x0[k] + gx + dx * f; x[k + 1] = x0[k + 1] + gy + dy * f; x[k + 2] = x0[k + 2] + gz + dz * f; } } }
    // within the cloth: neighbours rub, each point's way of going drawn toward theirs, so that it moves as cloth does, in broad slow folds
    {
      // (its own numbers close packed, three to a point, a row at a time: neighbours round it are neighbours here)
      const N3 = 3 * G, v = (this.v ??= new Float64Array(N3 * P)), q4 = RUB / 4, q1 = 1 - RUB;
      for (let g = 0; g < G; g++) for (let i = H, k = g * S + 4 * H, q = N3 * H + 3 * g; i < P; i++, k += 4, q += N3) { v[q] = x[k] - xp[k]; v[q + 1] = x[k + 1] - xp[k + 1]; v[q + 2] = x[k + 2] - xp[k + 2]; }
      for (let n = 0; n < RUBS; n++) for (let i = H + 1; i < P; i++) {
        const a = N3 * i, up = -N3, dn = i < P - 1 ? N3 : -N3;
        for (let g = 0, q = a; g < G; g++, q += 3) {
          const r = g === G - 1 ? a : q + 3, l = g === 0 ? a + N3 - 3 : q - 3;
          v[q] = q1 * v[q] + q4 * (v[r] + v[l] + v[q + up] + v[q + dn]); v[q + 1] = q1 * v[q + 1] + q4 * (v[r + 1] + v[l + 1] + v[q + 1 + up] + v[q + 1 + dn]); v[q + 2] = q1 * v[q + 2] + q4 * (v[r + 2] + v[l + 2] + v[q + 2 + up] + v[q + 2 + dn]);
        }
      }
      for (let g = 0; g < G; g++) for (let i = H + 1, k = g * S + 4 * i, q = N3 * i + 3 * g; i < P; i++, k += 4, q += N3) { xp[k] = x[k] - v[q]; xp[k + 1] = x[k + 1] - v[q + 1]; xp[k + 2] = x[k + 2] - v[q + 2]; }
    }
    this.steps++;
  }
}
