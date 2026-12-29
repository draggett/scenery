// Where the camera stands when it is not in my avatar's eyes (Dave, 23 Dec 2026): "switch the camera between the avatar's own
// view and another view that has the avatar side on, at the edge so that the field of view encompasses the social relationship
// between the avatar and the people in his/her field of view. This camera should be placed higher than the figures so that it
// won't run the risk of being positioned inside or just behind another figure", and "a drone's eye view from above, with the
// ceiling for the room stripped away". Geometry only: the page tells it what is solid and who is there (views.test.mjs).

export const VIEWS = ['own', 'side', 'above'];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const HIGH = 2.45;                    // the camera beside, above my feet (heads are at 1.8)
const EDGE = 0.65;                    // room left behind my back, to the picture's edge (m)
const OFFS = [0, 0.26, -0.2, 0.52, -0.4, 0.8, 1.1];   // turned from square side on; + goes round behind me

/**
 * How far ahead of me the picture reaches (m): to the people I am with, those within 55 degrees of the way I face and 7 m,
 * the nearest and any up to 2 m beyond them; 2.4 with nobody there.
 */
export function reach(me, people, clear = () => true) {
  const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), seen = [];
  for (const p of people) {
    const dx = p[0] - me.pos[0], dz = p[2] - me.pos[2], d = Math.hypot(dx, dz), along = dx * fx + dz * fz;
    if (d < 0.2 || d > 7 || Math.abs(p[1] - me.pos[1]) > 1.2 || along < d * Math.cos(0.96) || !clear(p)) continue;
    seen.push({ d, along });
  }
  if (!seen.length) return 2.4;
  const near = Math.min(...seen.map((s) => s.d));
  return clamp(Math.max(...seen.filter((s) => s.d < near + 2).map((s) => s.along)), 1, 6);
}

/**
 * The view beside me. me { pos, yaw, head (height above the feet) }; D from reach(); aspect, fovY of the picture; free(q): the
 * camera may stand there; sight(a, b): nothing solid between; ceiling: its height, or Infinity; prev { side, off } the choice
 * so far, kept while it serves; turn, zoom: the person's own changes. → { eye, target, fovY, side, off, share }
 */
export function sideView({ me, D, aspect, fovY, free = () => true, sight = () => true, ceiling = Infinity, prev = null, turn = 0, zoom = 1 }) {
  const f = [Math.sin(me.yaw), Math.cos(me.yaw)], [x, y, z] = me.pos;
  const wide = Math.atan(Math.tan(fovY / 2) * aspect);
  // (never nearer than 1.6 m: a wide picture then shows more of what is ahead of me, and I stay at its edge)
  const half = Math.max(D / 2 + EDGE, 1.6 * Math.tan(wide)), ahead = half - EDGE;
  const mid = [x + f[0] * ahead, y + Math.min(1.15, me.head * 0.72), z + f[1] * ahead], up = Math.min(HIGH, ceiling - 0.3 - y) - (mid[1] - y);
  const want = 1.06 * (half / Math.tan(wide)) * zoom;
  const head = [x, y + me.head, z], other = [x + f[0] * D, y + me.head, z + f[1] * D];
  const at = (side, off, d) => { const a = me.yaw + side * (Math.PI / 2 + off) + turn; return [mid[0] + Math.sin(a) * d, mid[1] + up, mid[2] + Math.cos(a) * d]; };
  const look = (side, off) => {
    for (const k of [1, 0.85, 0.7, 0.55, 0.42, 0.3]) {
      const eye = at(side, off, want * k);
      if (free(eye) && sight(eye, head) && sight(eye, other)) return { eye, side, off, share: k };
    }
    return null;
  };
  let best = prev && look(prev.side, prev.off);
  if (!best || best.share < 0.7) {
    const worth = (c) => c.share - 0.3 * Math.abs(c.off) + (prev && c.side === prev.side ? 0.15 : 0);
    let w = best ? worth(best) + 0.1 : -Infinity;
    for (const off of OFFS) for (const side of [prev?.side ?? 1, -(prev?.side ?? 1)]) {
      if (1 - 0.3 * Math.abs(off) + 0.15 <= w) continue;
      const c = look(side, off); if (c && worth(c) > w) { best = c; w = worth(c); }
    }
  }
  // (no room beside me, as in a tower's passage or on its stair: behind me, over my shoulder, as far back as there is room)
  if (best && Math.hypot(best.eye[0] - x, best.eye[2] - z) < 1) best = null;
  const behind = (k) => [x - f[0] * k, y + Math.min(HIGH, ceiling - 0.2 - y), z - f[1] * k];
  best ??= { eye: behind([1.8, 1.4, 1, 0.7].find((k) => free(behind(k)) && sight(behind(k), head)) ?? 0.5), side: prev?.side ?? 1, off: prev?.off ?? 0, share: 0.3 };
  // nearer than it would like, by a wall: a wider lens takes in the same (up to a point)
  const d = Math.hypot(best.eye[0] - mid[0], best.eye[2] - mid[2]);
  const fov = clamp(2 * Math.atan(Math.tan(Math.atan(half * Math.min(1, zoom) / Math.max(0.5, d))) / aspect), fovY, 1.45);
  return { ...best, target: mid, fovY: fov };
}

/** The view from above: a little back from straight over me, so faces and fronts show. north: the way that is up the picture. */
export function aboveView({ me, indoors, north = 0, zoom = 1 }) {
  const h = (indoors ? 7.5 : 12) * zoom, back = h * 0.3, [x, y, z] = me.pos;
  return { eye: [x - Math.sin(north) * back, y + h, z - Math.cos(north) * back], target: [x, y + 0.6, z] };
}

/** A projection (GL's clip conventions) that also cuts away all that is above height y, seen from over it: its near plane laid there (Lengyel). */
export function cutAbove({ view: V, proj, eye }, y) {
  const P = Float32Array.from(proj), C = [-V[4], -V[5], -V[6], y - eye[1]];
  const q = [(Math.sign(C[0]) + P[8]) / P[0], (Math.sign(C[1]) + P[9]) / P[5], -1, (1 + P[10]) / P[14]], k = 2 / (C[0] * q[0] + C[1] * q[1] + C[2] * q[2] + C[3] * q[3]);
  P[2] = C[0] * k; P[6] = C[1] * k; P[10] = C[2] * k + 1; P[14] = C[3] * k;
  return P;
}

/** The view in use, eased from one place to the next. */
export class Outside {
  constructor(from) { this.eye = [...from.eye]; this.target = [...from.target]; this.fovY = from.fovY; this.turn = 0; this.north = null; this.size = 1; this.choice = null; this.D = null; this.to = null; }
  /** A drag turns the camera round me (from above, the ground under it); a pinch or the wheel brings it nearer. */
  drag(dx, above) { if (above) this.north = wrap((this.north ?? 0) + dx * 0.006); else this.turn = clamp(this.turn - dx * 0.006, -1.3, 1.3); }
  zoom(f) { if (Number.isFinite(f) && f > 0) this.size = clamp(this.size * f, 0.5, 2.5); }
  ease(dt) {
    if (!this.to) return;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 3.5), mv = (a, b) => a.map((v, i) => v + (b[i] - v) * k);
    this.eye = mv(this.eye, this.to.eye); this.target = mv(this.target, this.to.target); this.fovY += (this.to.fovY - this.fovY) * k;
  }
}
