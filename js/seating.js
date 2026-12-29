// Sitting down at a table and getting up again (Dave, 3 Dec: "push the chair back to allow you space
// to stand up and get past the chair ... push the chair back to its original position before moving
// away"; sitting is the reverse). Each is a short timed sequence that is a pure function of the time
// since it began, so the person doing it and everyone watching (who are sent its kind, how far in
// it is, the side stepped to and how far the chair goes back) see the same thing.
//
// A seat is { at: [x, y, z] the seat point (feet when seated), f: [fx, fz] its forward, yaw, h: seat
// height, front: its front edge ahead of the seat point, table: the table's edge ahead of the seat
// point (or null), chair: whether there is a chair to move }. Chairs at a table get the full
// sequence (hands on the table, chair pushed back and tucked in: Dave's answers, 3 Dec); sofas,
// benches and chairs without a table the simpler one (stand up and step forward; sit down).

export const UP = 1, DOWN = 2;
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const seg = (t, a, b) => ease((t - a) / (b - a));
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)));

/** Whether a seat gets the full sequence (a chair at a table). */
export const full = (seat) => !!(seat.chair && seat.table != null);

/** How long a sequence lasts (s). */
export function duration(kind, isFull) { return isFull ? (kind === UP ? 3.85 : 3.7) : (kind === UP ? 1.1 : 1.0); }
/** Where the seated pose puts the ankles, ahead of the seat's front edge (m; js/pose-tools.js sit). */
export const FEET_AHEAD = 0.18;

/** Where someone stands before sitting down (and after getting up): beside the chair, or in front of the seat. */
export function approach(seat, side, back) {
  const { at, f } = seat, s = [f[1] * side, -f[0] * side];
  if (!full(seat)) { const d = seat.front + 0.15; return [at[0] + f[0] * d, at[1], at[2] + f[1] * d]; }
  const d = seat.front + 0.08 - back;
  return [at[0] + f[0] * d + s[0] * 0.6, at[1], at[2] + f[1] * d + s[1] * 0.6];
}

/**
 * Which side to step out to (+1 the seat's right, -1 its left) and how far the chair goes back (m):
 * the side with more room (walls, tables, and other chairs), and 0.22 m back where there is room
 * behind it, else 0.2 m (the feet stay put while it goes back: seated, the legs reach no further).
 * free(x, y, z, r): room to stand at a point; chairs: the other chairs' seat points.
 */
export function plan(seat, free, chairs) {
  const { at, f } = seat;
  const nearest = (x, z) => chairs.reduce((m, c) => Math.min(m, Math.hypot(c[0] - x, c[2] - z)), 9);
  let side = 1, best = -1;
  for (const sg of [1, -1]) {
    const x = at[0] + f[1] * sg * 0.6, z = at[2] - f[0] * sg * 0.6;
    const score = (free(x, at[1], z, 0.2) ? 1 : 0) + Math.min(1, nearest(x, z));
    if (score > best) { best = score; side = sg; }
  }
  let back = 0.2;
  for (const o of [0.22]) {
    const cx = at[0] - f[0] * o, cz = at[2] - f[1] * o, bx = at[0] - f[0] * (o + 0.26), bz = at[2] - f[1] * (o + 0.26);
    if (free(bx, at[1], bz, 0.04) && nearest(cx, cz) > 0.5) { back = o; break; }
  }
  return { side, back };
}

/**
 * The sequence at time t (s): { pos (feet), yaw, w: how far seated (0 standing, 1 seated), hands: on the
 * table (0..1), lean: forward (rad), reach: one hand to the chair's back (0..1), chair: its offset
 * back (m), walk: stepping, done }.
 */
export function state(seat, kind, t, side, back) {
  const { at, f, yaw, front } = seat, s = [f[1] * side, -f[0] * side];
  const out = (d, sd) => [at[0] + f[0] * d + s[0] * sd, at[1], at[2] + f[1] * d + s[1] * sd];
  if (!full(seat)) {
    const d = front + 0.15;
    if (kind === UP) return { pos: out(d * seg(t, 0.3, 1.0), 0), yaw, w: 1 - seg(t, 0, 0.8), hands: 0, lean: 0.35 * bump(t, 0, 0.8), reach: 0, grip: 0, chair: 0, walk: false, done: t >= 1.1 };
    return { pos: out(d * (1 - seg(t, 0, 0.7)), 0), yaw, w: seg(t, 0.1, 0.9), hands: 0, lean: 0.35 * bump(t, 0.1, 0.9), reach: 0, grip: 0, chair: 0, walk: false, done: t >= 1.0 };
  }
  const stand = front + 0.08;          // feet in front of the seat's edge, calves to it
  // (Dave, 4 Dec) the chair is moved under you with both hands on its seat: to get up, take hold of it,
  // lift your bottom a little and push it back; to sit, sit almost all the way down, take hold of it
  // and pull it in. The feet stay where they are on the floor while the chair moves, and step on their
  // own: back a little before standing (to stand at the table's edge, not in it), forward under the
  // table before pulling the chair in. feet: how far ahead of where the seated pose puts them (m, in
  // the body's frame); FEET: where the seated pose puts the ankles, ahead of the body's origin.
  const FEET = front + FEET_AHEAD;
  if (kind === UP) {
    // hold the seat; lift; push back, the feet staying put; step them back; let go and rise; step out
    // beside the chair; reach back and tuck it in
    const b = back * seg(t, 0.6, 1.3), r = seg(t, 1.65, 2.45), pd = -b + stand * r;
    const planted = stand - FEET - stand * r;          // (rising: where the standing feet will be)
    return {
      pos: out(pd, 0.6 * seg(t, 2.45, 3.15)), yaw,
      w: 1 - 0.15 * seg(t, 0.35, 0.6) - 0.85 * r, hands: 0, grip: seg(t, 0, 0.45) - seg(t, 1.55, 1.85),
      feet: b + (planted - b) * seg(t, 1.3, 1.6),
      lean: 0.25 * (seg(t, 0, 0.45) - seg(t, 1.65, 1.95)) + 0.3 * bump(t, 1.65, 2.45),
      reach: seg(t, 3.0, 3.25) - seg(t, 3.65, 3.85), chair: b - back * seg(t, 3.15, 3.75), walk: t > 2.45 && t < 3.15, done: t >= 3.85
    };
  }
  // reach for the chair's back and pull it out; step in front of it; sit almost all the way down, the
  // feet staying put; take hold of the seat; step the feet forward under the table; pull the chair in,
  // the feet staying put; let go and settle
  const sd = seg(t, 1.5, 2.2), pl = seg(t, 2.6, 3.3);
  return {
    pos: out(-back + stand * (1 - sd) + back * pl, 0.6 * (1 - seg(t, 0.9, 1.5))), yaw,
    w: 0.85 * sd + 0.15 * seg(t, 3.25, 3.55), hands: 0, grip: seg(t, 2.0, 2.35) - seg(t, 3.3, 3.65),
    feet: (stand * sd - FEET) * (1 - seg(t, 2.3, 2.6)) + back * (1 - pl) * seg(t, 2.3, 2.6),
    lean: 0.3 * bump(t, 1.5, 2.2) + 0.25 * (seg(t, 2.0, 2.35) - seg(t, 3.3, 3.65)),
    reach: seg(t, 0, 0.25) - seg(t, 0.75, 0.95), chair: back * seg(t, 0.2, 0.8) - back * pl, walk: t > 0.9 && t < 1.5, done: t >= 3.7
  };
}

/** The pose layers for the avatar (its seat field): world targets turned into its own frame (feet at the origin, facing +z). */
export function poseFor(seat, st, side) {
  const c = Math.cos(st.yaw), sn = Math.sin(st.yaw);
  const local = (p) => { const dx = p[0] - st.pos[0], dz = p[2] - st.pos[2]; return [c * dx - sn * dz, p[1] - st.pos[1], sn * dx + c * dz]; };
  const { at, f } = seat;
  const out = { h: seat.h, front: seat.front, w: st.w, lean: st.lean, hands: st.hands, reach: st.reach, grip: st.grip || 0 };
  if (st.feet !== undefined) out.feetZ = seat.front + FEET_AHEAD + st.feet;
  if (seat.table != null) out.table = local([at[0] + f[0] * (seat.table + 0.1), at[1] + 0.77, at[2] + f[1] * (seat.table + 0.1)]);
  if (seat.chair) {
    const d = -(st.chair + 0.24), s = [f[1] * side, -f[0] * side];
    // the chair back's top corner on my side
    out.chairBack = local([at[0] + f[0] * d + s[0] * 0.15, at[1] + 0.9, at[2] + f[1] * d + s[1] * 0.15]);
    out.reachSide = side;
    // both hands on the seat's sides, a little ahead of the hips (moving the chair while on it)
    if (out.grip > 0) {
      const g = 0.06 - st.chair, gp = [f[1], -f[0]];
      for (const sg of [1, -1]) {
        const q = local([at[0] + f[0] * g + gp[0] * sg * 0.25, at[1] + seat.h - 0.02, at[2] + f[1] * g + gp[1] * sg * 0.25]);
        out[q[0] >= 0 ? 'gripL' : 'gripR'] = q;
      }
    }
  }
  return out;
}

/**
 * What a seat is for the clothes of whoever is at it (an avatar's `seats`: js/skirt.js), in the world: st a world's seat
 * ({ matrix, back, knee, solid? }: js/buildings.js; without a solid, a plain box under the seat point), chair: its offset
 * back, as it is moved (m).
 */
export function solids(st, chair = 0) {
  const m = st.matrix, S = st.solid || { hw: 0.22, front: st.knee[2], back: -0.2, top: 0 }, x = S.x || 0;
  return [{ pos: [m[12] + m[0] * x - m[8] * chair, m[13], m[14] + m[2] * x - m[10] * chair], yaw: Math.atan2(m[8], m[10]), h: st.back[1], hw: S.hw, front: S.front, back: S.back, top: S.top || 0, thick: S.thick ?? 0 }];
}
