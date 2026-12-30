// Walking navigation for the walk camera (PLAN.md S0q): the walker is a vertical capsule of radius
// RADIUS standing on the highest walkable surface within a step's reach of its feet. Buildings
// register zones in their own frame (yaw about y + translation): blockers (boxes: walls, furniture,
// railings, stair sides, closed doors) push the walker out sideways; surfaces (rectangles at a
// height, or stair ramps) carry its feet. Outside every zone the ground is y = 0.

const RADIUS = 0.25;
const STEP = 0.45;        // highest step taken without a stair ramp; blockers lower than this are stepped onto
const HEAD = 1.75;

const distSeg = (px, pz, a, b) => {
  const ux = b[0] - a[0], uz = b[1] - a[1], l2 = ux * ux + uz * uz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * ux + (pz - a[1]) * uz) / l2));
  const cx = a[0] + ux * t, cz = a[1] + uz * t;
  return { d: Math.hypot(px - cx, pz - cz), cx, cz, t };
};
function inPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const p = pts[i], q = pts[j], xi = p[0], zi = p[1], xj = q[0], zj = q[1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export class Nav {
  constructor() {
    this.zones = [];
    // outdoors, at ground level (world xz): tree trunks (circles), hedges and benches (capsules),
    // flower beds (polygons); and the paths, for steering the walker along them
    this.circles = []; this.capsules = []; this.polys = []; this.paths = [];
    // raised, in world xz (the castle's wall-walk and its stairs): ledges carry the feet (polygons at a
    // height y, or ramps: { from: [x, z], dir: unit [x, z], run, y0, y1 }); walls block between heights
    // y0 and y1, as capsules (a, b, r), by the same rule as a zone's blockers
    this.ledges = []; this.walls = [];
  }

  /** A raised ledge (polygon pts at height y, or a ramp): its bounding box is added. */
  addLedge(L) { L.bbox = [Math.min(...L.pts.map((p) => p[0])), Math.min(...L.pts.map((p) => p[1])), Math.max(...L.pts.map((p) => p[0])), Math.max(...L.pts.map((p) => p[1]))]; this.ledges.push(L); }

  /** zone: { at: [x, z] world position of the local origin, yaw (rad), size: [W, D], blockers, surfaces, dynamic() → extra blockers } */
  addZone(z) { z.c = Math.cos(z.yaw); z.s = Math.sin(z.yaw); this.zones.push(z); }

  toLocal(z, x, wz) { const dx = x - z.at[0], dz = wz - z.at[1]; return [z.c * dx - z.s * dz, z.s * dx + z.c * dz]; }
  toWorld(z, lx, lz) { return [z.at[0] + z.c * lx + z.s * lz, z.at[1] - z.s * lx + z.c * lz]; }

  near(z, lx, lz, m = 1) { return lx > -m && lz > -m && lx < z.size[0] + m && lz < z.size[1] + m; }

  /** Height of the support under (x, z) for feet at `feet`. (No lists made on the way: the route grid asks it for every cell of every floor, and the rubbish
   *  was 600 MB in a second; Dave's iPad, 30 Dec.) */
  support(x, wz, feet) {
    let best = 0;
    for (const z of this.zones) {
      const dx = x - z.at[0], dz = wz - z.at[1], lx = z.c * dx - z.s * dz, lz = z.s * dx + z.c * dz;   // (toLocal)
      if (!this.near(z, lx, lz, 0)) continue;
      for (const s of z.surfaces) {
        const r = s.rect;
        if (lx < r[0] || lx > r[2] || lz < r[1] || lz > r[3]) continue;
        let h = s.y;
        if (s.ramp) {
          const t = (lx - s.ramp.from[0]) * s.ramp.dir[0] + (lz - s.ramp.from[1]) * s.ramp.dir[1];
          h = s.ramp.y0 + Math.max(0, Math.min(1, t / s.ramp.run)) * (s.ramp.y1 - s.ramp.y0);
        }
        if (h <= feet + STEP && h > best) best = h;
      }
    }
    for (const L of this.ledges) {
      const b = L.bbox;
      if (x < b[0] || x > b[2] || wz < b[1] || wz > b[3] || !inPoly(x, wz, L.pts)) continue;
      let h = L.y;
      if (L.ramp) {
        const R = L.ramp, t = (x - R.from[0]) * R.dir[0] + (wz - R.from[1]) * R.dir[1];
        h = R.y0 + Math.max(0, Math.min(1, t / R.run)) * (R.y1 - R.y0);
      }
      if (h <= feet + STEP && h > best) best = h;
    }
    return best;
  }

  /**
   * On a spiral stair (the castle's towers: ledges whose ramps are short wedges, each with its own way
   * round), the way round it nearest to (ux, uz), up or down; else null. Walking with the keys follows
   * it, as the paths are followed: a straight line up a spiral meets its outer wall within two treads
   * (Dave, 10 Dec: "The cursor keys work, but won't let me climb the spiral staircase").
   */
  stairAssist(x, wz, feet, ux, uz) {
    for (const L of this.ledges) {
      if (!L.ramp || L.ramp.run > 1.2) continue;
      const [x0, z0, x1, z1] = L.bbox;
      if (x < x0 || x > x1 || wz < z0 || wz > z1 || !inPoly(x, wz, L.pts)) continue;
      const R = L.ramp, t = (x - R.from[0]) * R.dir[0] + (wz - R.from[1]) * R.dir[1];
      const h = R.y0 + Math.max(0, Math.min(1, t / R.run)) * (R.y1 - R.y0);
      if (Math.abs(h - feet) > 0.3) continue;
      const sg = R.dir[0] * ux + R.dir[1] * uz >= 0 ? 1 : -1;
      return [R.dir[0] * sg, R.dir[1] * sg];
    }
    return null;
  }

  /** Is there room to stand at (x, z) with feet at `feet` (radius r)? */
  isFree(x, feet, z, r = RADIUS) {
    if (feet < 0.3) {
      for (const c of this.circles) if (Math.hypot(x - c.x, z - c.z) < c.r + r) return false;
      for (const c of this.capsules) if (distSeg(x, z, c.a, c.b).d < c.r + r) return false;
      for (const p of this.polys) {
        const [x0, z0, x1, z1] = p.bbox;
        if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) continue;
        if (inPoly(x, z, p.pts)) return false;
        for (let i = 0; i < p.pts.length; i++) if (distSeg(x, z, p.pts[i], p.pts[(i + 1) % p.pts.length]).d < r) return false;
      }
    }
    for (const w of this.walls) {
      if (w.y1 <= feet + STEP || w.y0 >= feet + HEAD) continue;
      if (distSeg(x, z, w.a, w.b).d < w.r + r) return false;
    }
    for (const zn of this.zones) {
      const [lx, lz] = this.toLocal(zn, x, z);
      if (!this.near(zn, lx, lz)) continue;
      for (const b of zn.blockers) {
        if (b.max[1] <= feet + STEP || b.min[1] >= feet + HEAD) continue;
        const cx = Math.max(b.min[0], Math.min(lx, b.max[0])), cz = Math.max(b.min[2], Math.min(lz, b.max[2]));
        if (Math.hypot(lx - cx, lz - cz) < r) return false;
      }
    }
    return true;
  }

  /** Push (x, z) out of the outdoor obstacles; returns [x, z]. */
  #outdoor(x, z) {
    for (const c of this.circles) {
      const d = Math.hypot(x - c.x, z - c.z), r = c.r + RADIUS;
      if (d < r) {
        const ox = d < 1e-6 ? 1e-3 : x - c.x, oz = d < 1e-6 ? 0 : z - c.z, l = Math.hypot(ox, oz);
        x = c.x + (ox / l) * r; z = c.z + (oz / l) * r;
      }
    }
    for (const c of this.capsules) {
      const s = distSeg(x, z, c.a, c.b), r = c.r + RADIUS;
      if (s.d < r) { const k = s.d < 1e-6 ? 0 : (r - s.d) / s.d; x += (x - s.cx) * k; z += (z - s.cz) * k; }
    }
    for (const p of this.polys) {
      const [x0, z0, x1, z1] = p.bbox;
      if (x < x0 - RADIUS || x > x1 + RADIUS || z < z0 - RADIUS || z > z1 + RADIUS) continue;
      const inside = inPoly(x, z, p.pts);
      let best = null;
      for (let i = 0; i < p.pts.length; i++) {
        const s = distSeg(x, z, p.pts[i], p.pts[(i + 1) % p.pts.length]);
        if (!best || s.d < best.d) best = s;
      }
      if (!inside && best.d >= RADIUS) continue;
      // to the nearest edge, then the walker's radius beyond it
      const ox = x - best.cx, oz = z - best.cz, l = Math.hypot(ox, oz) || 1, sg = inside ? -1 : 1;
      x = best.cx + (ox / l) * sg * RADIUS; z = best.cz + (oz / l) * sg * RADIUS;
    }
    return [x, z];
  }

  /**
   * Steering along paths (Dave: follow the paths unless obviously heading across the grass): if the
   * walker at (x, z) is on a path and its direction (ux, uz) is within 40° of the path's way (either
   * sense), returns that way as a unit vector; otherwise null.
   */
  pathAssist(x, z, ux, uz) {
    let best = null;
    for (const p of this.paths) {
      for (let i = 0; i < p.pts.length - 1; i++) {
        const a = p.pts[i], b = p.pts[i + 1], s = distSeg(x, z, a, b);
        if (s.d > p.width / 2 + 0.3 || (best && s.d >= best.d)) continue;
        if ((i === 0 && s.t <= 0) || (i === p.pts.length - 2 && s.t >= 1)) continue;   // beyond the path's ends
        const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
        best = { d: s.d, t: [tx / l, tz / l] };
      }
    }
    if (!best) return null;
    const c = best.t[0] * ux + best.t[1] * uz;
    if (Math.abs(c) < Math.cos(40 * Math.PI / 180)) return null;
    return c > 0 ? best.t : [-best.t[0], -best.t[1]];
  }

  /** Move a walker at pos (feet) by (dx, dz) in the world; returns the new [x, y, z]. */
  move(pos, dx, dz, slide = false) {
    let x = pos[0] + dx, wz = pos[2] + dz;
    const feet = pos[1];
    const tx = x, tz = wz;
    for (let iter = 0; iter < 3; iter++) {
      if (feet < 0.3) [x, wz] = this.#outdoor(x, wz);
      for (const w of this.walls) {
        if (w.y1 <= feet + STEP || w.y0 >= feet + HEAD) continue;
        const sg = distSeg(x, wz, w.a, w.b), r = w.r + RADIUS;
        if (sg.d < r) { const k = sg.d < 1e-6 ? 0 : (r - sg.d) / sg.d; x += (x - sg.cx) * k; wz += (wz - sg.cz) * k; }
      }
      for (const z of this.zones) {
        let [lx, lz] = this.toLocal(z, x, wz);
        if (!this.near(z, lx, lz)) continue;
        const list = z.dynamic ? z.blockers.concat(z.dynamic()) : z.blockers;
        for (const b of list) {
          if (b.max[1] <= feet + STEP || b.min[1] >= feet + HEAD) continue;
          const cx = Math.max(b.min[0], Math.min(lx, b.max[0])), cz = Math.max(b.min[2], Math.min(lz, b.max[2]));
          let ox = lx - cx, oz = lz - cz, d = Math.hypot(ox, oz);
          if (d >= RADIUS) continue;
          if (d < 1e-6) {               // centre inside the box: out along the shallowest side
            const pen = [[lx - b.min[0], -1, 0], [b.max[0] - lx, 1, 0], [lz - b.min[2], 0, -1], [b.max[2] - lz, 0, 1]].sort((p, q) => p[0] - q[0])[0];
            lx += pen[1] * (pen[0] + RADIUS); lz += pen[2] * (pen[0] + RADIUS);
          } else {
            lx += (ox / d) * (RADIUS - d); lz += (oz / d) * (RADIUS - d);
          }
        }
        [x, wz] = this.toWorld(z, lx, lz);
      }
    }
    // stop in front of an obstacle (Dave), rather than slide along it, when heading into it
    const cx = x - tx, cz = wz - tz, cl = Math.hypot(cx, cz), ml = Math.hypot(dx, dz);
    if (!slide && cl > 1e-4 && ml > 1e-6 && -(cx * dx + cz * dz) / (cl * ml) > 0.5) return [pos[0], pos[1], pos[2]];
    return [x, this.support(x, wz, feet), wz];
  }
}
