// Package "castle-shell" (scenery-package/1): a castle's masonry, modelled in Blender (stage 3 of
// docs/castle-plan.md; Dave, 8 Dec: Blender for the shell). Taxonomy: structure.castle.shell.
//
// A site object { type: "castle-shell", shell: "shell.json", model: "castle-shell.glb" } names, in the
// scene's folder, the shell's description (format castle-shell/1: the curtain wall's centreline,
// thickness, height and openings; towers; blocks) and the model py/blender/castle.py made from it. The
// model has two materials: masonry, drawn with Dave's wall texture (`texture`, a file in the scene's
// folder; its UVs are metres times 0.25, so the tile covers about 4 m), and roofs, plain slate. The walker
// is kept out of the masonry from the same description: the curtain as capsules along its centreline
// (not across its openings), the towers as circles, solid blocks as polygons. A block that is a site
// building is hollow, and the building (packages/buildings, js/buildings.js in shell mode) keeps the
// walker in its rooms; an arched block is a passage.
//
// The wall-walk (shell.json `walk`, stage 5): the curtain's top is a raised ledge for the walker (js/nav.js
// ledges), kept between the merlons and the inner parapet (walls by height), through the towers and blocks
// it passes (`through`: the model has passages cut there) and stopped by the others (the keep). Stairs:
// a ramp and a landing per flight, against the wall's inner face, with its stepped parapet as walls.
// The same numbers as py/blender/castle.py, which models it.
import { loadGltf } from '../../js/gltf.js';
import { plain } from '../../js/site-kit.js';

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The closed polyline pts offset by d (to its left in x-z), mitred (as py/blender/castle.py). */
function offsetLines(pts, d) {
  const n = pts.length, segs = [], out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    segs.push([[a[0] - dz / L * d, a[1] + dx / L * d], [b[0] - dz / L * d, b[1] + dx / L * d]]);
  }
  for (let i = 0; i < n; i++) {
    const [[x1, y1], [x2, y2]] = segs[(i - 1 + n) % n], [[x3, y3], [x4, y4]] = segs[i];
    const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(den) < 1e-9) { out.push(segs[i][0]); continue; }
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
    out.push([x1 + t * (x2 - x1), y1 + t * (y2 - y1)]);
  }
  return out;
}

const GROUND = 0.15, DOOR_H = 2.1;                     // (js/buildings.js: an outside door's opening)

/**
 * A tower's spiral stair (Dave, 9 Dec: "a short passageway to a spiral stone staircase to the top of the
 * towers where defenders can look out"; tower `stair` from py/castle_tower_stairs.py, modelled the same
 * by py/blender/castle.py): positions round the well `a` apart from th0 (towards the walk); a landing at
 * the walk's height over positions -1..1, tread k (1..N) at position k + 1, height H + k rr, the top
 * landing at N + 2. For the walker: each tread a ramp from the last one's height to its own (a smooth
 * helix), the landings flat; the newel, the well's wall (open to the passage, and to the roof where the
 * stair comes out), each tread's riser (solid down to the floor for the first turn, a slab after), and a
 * stop beyond the top landing; the roof flat at the top with the well left out of it, and its merlons as
 * a wall. Returns the stair's way up for the route finder.
 */
export function spiralStair(t, H, nav) {
  const st = t.stair, c = st.at, R = st.radius, P = st.perTurn, a = 2 * Math.PI / P, top = t.height;
  const N = Math.max(1, Math.round((top - H) / st.rise)), rr = (top - H) / N, th0 = Math.atan2(-st.dir[1], -st.dir[0]);
  const pt = (r, th) => [c[0] + r * Math.cos(th), c[1] + r * Math.sin(th)];
  const ang = (pos) => th0 + pos * a, rw = (st.newel + R) / 2;
  // (the treads reach 10 cm into the well's wall, and the roof 5 cm over the well: a 2 cm crack between
  // them at the rim, where nothing held the feet, dropped a walker to the ground; 9 Dec)
  const wedge = (p0, p1) => { const q = [pt(0, 0)]; for (let s = 0; s <= 4; s++) q.push(pt(R + 0.1, ang(p0) + (ang(p1) - ang(p0)) * s / 4)); return q; };
  const radial = (pos, y0, y1) => nav.walls.push({ a: pt(st.newel, ang(pos)), b: pt(R, ang(pos)), r: 0.02, y0, y1 });
  // the landing, the passage to it from the walk
  nav.addLedge({ pts: wedge(-1.5, 1.5), y: H });
  const u = st.dir, v = [-u[1], u[0]], hw = st.width / 2, back = R + 1.6;
  const p0 = [c[0] - u[0] * back, c[1] - u[1] * back];
  nav.addLedge({ pts: [[p0[0] + v[0] * hw, p0[1] + v[1] * hw], [c[0] + v[0] * hw, c[1] + v[1] * hw], [c[0] - v[0] * hw, c[1] - v[1] * hw], [p0[0] - v[0] * hw, p0[1] - v[1] * hw]], y: H });
  for (const sg of [-1, 1]) {
    const e = [c[0] - u[0] * (R - 0.1) + v[0] * sg * (hw + 0.05), c[1] - u[1] * (R - 0.1) + v[1] * sg * (hw + 0.05)], f = [c[0] - u[0] * (R + 0.5) + v[0] * sg * (hw + 0.05), c[1] - u[1] * (R + 0.5) + v[1] * sg * (hw + 0.05)];   // (the passage is 0.5 m: no further, or they pinch the walk)
    nav.walls.push({ a: e, b: f, r: 0.05, y0: H, y1: H + 2.1 });        // the passage's sides
  }
  // the treads
  for (let k = 1; k <= N; k++) {
    const h0 = H + (k - 1) * rr, h1 = H + k * rr, m = ang(k + 1), from = pt(rw, ang(k + 0.5)), dir = [-Math.sin(m), Math.cos(m)];
    nav.addLedge({ pts: wedge(k + 0.5, k + 1.5), spiral: true, ramp: { from, dir, run: rw * a, y0: h0, y1: h1 } });
    radial(k + 0.5, k <= P - 3 ? H : h1 - 0.3, h1);
  }
  radial(-1.5, H, H + (P - 3) * rr);                                   // the first turn's solid end, behind the landing
  nav.addLedge({ pts: wedge(N + 1.5, N + 2.5), y: top, spiral: true });  // the top landing
  radial(N + 2.5, top - 0.55, top + 0.9);                              // and its far end
  nav.walls.push({ a: c, b: c, r: st.newel, y0: H, y1: top + 0.9 });   // the newel
  // the well's wall: open to the passage (below 2.1 m) and where the stair comes out on the roof
  const K = 48;
  for (let q = 0; q < K; q++) {
    const t0 = th0 + 2 * Math.PI * q / K, t1 = th0 + 2 * Math.PI * (q + 1) / K, tm = (t0 + t1) / 2;
    const rel = (x) => ((x - th0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    const inSpan = (lo, hi) => { const r0 = rel(tm), l = rel(ang(lo)), h = l + (hi - lo) * a; return r0 >= l && r0 <= h || r0 + 2 * Math.PI <= h; };
    const entry = rel(tm) < 1.5 * a || rel(tm) > 2 * Math.PI - 1.5 * a, out = inSpan(N + 0.5, N + 2.5);
    nav.walls.push({ a: pt(R + 0.12, t0), b: pt(R + 0.12, t1), r: 0.12, y0: entry ? H + 2.1 : H, y1: out ? top : top + 0.9 });
  }
  // the roof: the tower's top, the well left out (a keyhole: the ring, in to the well and round it the other way)
  const k = t.sides, r = t.radius, ring = [];
  for (let q = 0; q <= k; q++) { const th = 2 * Math.PI * (q + 0.5) / k; ring.push([t.at[0] + r * Math.cos(th), t.at[1] + r * Math.sin(th)]); }
  const hole = []; for (let q = 32; q >= 0; q--) hole.push(pt(R - 0.05, 2 * Math.PI * q / 32));
  nav.addLedge({ pts: [...ring, ...hole], y: top });
  const MDt = 0.5;
  for (let q = 0; q < k; q++) {                                        // the merlons, and the crenels between: a wall to look over
    const t0 = 2 * Math.PI * (q + 0.5) / k, t1 = 2 * Math.PI * (q + 1.5) / k, rm = r - MDt / 2;
    nav.walls.push({ a: [t.at[0] + rm * Math.cos(t0), t.at[1] + rm * Math.sin(t0)], b: [t.at[0] + rm * Math.cos(t1), t.at[1] + rm * Math.sin(t1)], r: MDt / 2, y0: top, y1: top + 1.1 });
  }
  // the way up, for the route finder: from the landing, round the walking line, out onto the roof
  const path = []; for (let q = 1; q <= N + 2; q++) path.push(pt(rw, ang(q)));
  const outAt = pt(R + 0.9, ang(N + 1.5));
  return { c, R, bot: pt(rw, ang(0)), top: outAt, y0: H, y1: top, path, run: rw * a * (N + 2) + 1.5 };
}

/** The wall-walk and its stairs for the walker (nav ledges and walls). */
export function walkNav(S, nav, hollow = new Set()) {
  const C = S.curtain, W = S.walk; if (!W) return;
  const pts = C.centreline, n = pts.length, T = C.thickness, H = C.height;
  const PD = W.parapet?.depth ?? 0.4, PH = W.parapet?.height ?? 0.9, MD = C.merlons?.depth ?? 0.5, MH = C.merlons?.height ?? 1.1;
  const area = (P) => Math.abs(P.reduce((s, p, i) => s + p[0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * p[1], 0));
  const sIn = area(offsetLines(pts, T / 2)) > area(offsetLines(pts, -T / 2)) ? -1 : 1;
  const off = (d) => offsetLines(pts, sIn * d);         // d > 0: inward
  const IN = off(T / 2), OUT = off(-T / 2), INp = off(T / 2 - PD / 2), OUTm = off(-(T / 2 - MD / 2)), INf = off(T / 2 + 0.03);
  const frame = (i) => { const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { a, u, v: [sIn * -u[1], sIn * u[0]], L }; };
  const at = (i, along, across) => { const { a, u, v } = frame(i), k = T / 2 + across; return [a[0] + u[0] * along + v[0] * k, a[1] + u[1] * along + v[1] * k]; };
  const gaps = {}, mgaps = {};
  for (const t of S.towers || []) {                    // a tower stair's passage: through the parapet ("in") or the merlons ("out")
    const st = t.stair; if (!st) continue;
    (st.side === 'in' ? gaps : mgaps)[st.edge] ||= [];
    (st.side === 'in' ? gaps : mgaps)[st.edge].push([st.along - st.width / 2, st.along + st.width / 2, true]);   // (true: centreline metres, to be put on the line)
  }
  for (const st of W.stairs || []) {
    const N = Math.round(H / st.rise), g = st.going, run = N * g, w = st.width, i = st.edge, s0 = st.along, s1 = s0 + run, { u } = frame(i);
    (gaps[i] ||= []).push([s1, s1 + w - 0.3]);
    // the flight: a ramp from the ground to the walk; its open side walled, step by step, to the parapet's top
    nav.addLedge({ pts: [at(i, s0, 0), at(i, s1, 0), at(i, s1, w), at(i, s0, w)], ramp: { from: at(i, s0, (w - 0.3) / 2), dir: u, run, y0: 0, y1: H } });   // (from: mid-tread, for the path finder)
    for (let k = 0; k < N; k++) nav.walls.push({ a: at(i, s0 + k * g, w - 0.15), b: at(i, s0 + (k + 1) * g, w - 0.15), r: 0.15, y0: 0, y1: (k + 1) * H / N + PH });
    // the landing, walled on its open side and its far end
    nav.addLedge({ pts: [at(i, s1, 0), at(i, s1 + w, 0), at(i, s1 + w, w), at(i, s1, w)], y: H, solid: true });   // (solid: built up from the ground)
    nav.walls.push({ a: at(i, s1, w - 0.15), b: at(i, s1 + w, w - 0.15), r: 0.15, y0: 0, y1: H + PH });
    nav.walls.push({ a: at(i, s1 + w - 0.15, 0), b: at(i, s1 + w - 0.15, w), r: 0.15, y0: 0, y1: H + PH });
  }
  const lerp2 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, { L } = frame(i);
    nav.addLedge({ pts: [OUT[i], OUT[j], IN[j], IN[i]], y: H });                                       // the walk
    let m0 = 0;                                                                                       // the merlons, but where a tower stair's passage goes out
    // (measured along the merlons' own line, offset and mitred: the centreline's metres put the gap off to one side)
    const Lm = Math.hypot(OUTm[j][0] - OUTm[i][0], OUTm[j][1] - OUTm[i][1]), um = [(OUTm[j][0] - OUTm[i][0]) / Lm, (OUTm[j][1] - OUTm[i][1]) / Lm], { a: ca, u: cu } = frame(i);
    const onM = (al) => ((ca[0] + cu[0] * al - OUTm[i][0]) * um[0] + (ca[1] + cu[1] * al - OUTm[i][1]) * um[1]);
    for (const [g0, g1] of (mgaps[i] || []).sort((x, y) => x[0] - y[0])) {
      nav.walls.push({ a: lerp2(OUTm[i], OUTm[j], m0), b: lerp2(OUTm[i], OUTm[j], Math.max(0, (onM(g0) - MD / 2) / Lm)), r: MD / 2, y0: H, y1: H + MH }); m0 = Math.min(1, (onM(g1) + MD / 2) / Lm);
    }
    nav.walls.push({ a: lerp2(OUTm[i], OUTm[j], m0), b: OUTm[j], r: MD / 2, y0: H, y1: H + MH });
    let f0 = 0;                                                                                       // the wall's inner face (from a stair), not across its openings
    for (const o of (C.openings || []).filter((q) => q.edge === i).sort((x, y) => x.along[0] - y.along[0])) {
      nav.walls.push({ a: lerp2(INf[i], INf[j], f0), b: lerp2(INf[i], INf[j], o.along[0] / L), r: 0.03, y0: 0, y1: H }); f0 = o.along[1] / L;
    }
    nav.walls.push({ a: lerp2(INf[i], INf[j], f0), b: INf[j], r: 0.03, y0: 0, y1: H });
    let t0 = 0;                                                                                       // the parapet, but where a stair lands
    const Lp = Math.hypot(INp[j][0] - INp[i][0], INp[j][1] - INp[i][1]), up = [(INp[j][0] - INp[i][0]) / Lp, (INp[j][1] - INp[i][1]) / Lp];
    const onP = (al, proj) => (proj ? ((ca[0] + cu[0] * al - INp[i][0]) * up[0] + (ca[1] + cu[1] * al - INp[i][1]) * up[1]) / Lp : al / L);
    for (const [g0, g1, proj] of (gaps[i] || []).sort((x, y) => x[0] - y[0])) {
      nav.walls.push({ a: lerp2(INp[i], INp[j], t0), b: lerp2(INp[i], INp[j], onP(g0, proj) - PD / 2 / (proj ? Lp : L)), r: PD / 2, y0: H, y1: H + PH });
      t0 = onP(g1, proj) + PD / 2 / (proj ? Lp : L);
    }
    nav.walls.push({ a: lerp2(INp[i], INp[j], t0), b: INp[j], r: PD / 2, y0: H, y1: H + PH });
  }
  // what the walk does not pass through stops it: towers as rings, blocks by their sides (a hollow
  // building's only above its doors, so the walker still goes in at the ground)
  for (const t of S.towers || []) if (t.stair && (W.through || []).includes(t.id)) (nav.spirals ||= []).push(spiralStair(t, H, nav));
  const through = new Set(W.through || []);
  for (const t of S.towers || []) {
    if (through.has(t.id)) continue;
    const [cx, cz] = t.at; nav.walls.push({ a: [cx, cz], b: [cx, cz], r: t.radius, y0: 0.3, y1: t.height });
  }
  for (const k of S.blocks || []) {
    if (through.has(k.id) || k.arch) continue;
    const [x0, z0, x1, z1] = k.rect, P = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0 = hollow.has(k.id) ? GROUND + DOOR_H + 0.05 : 0.3;
    for (let q = 0; q < 4; q++) nav.walls.push({ a: P[q], b: P[(q + 1) % 4], r: 0.05, y0, y1: k.height });
  }
}

export function shellNav(S, nav, hollow = new Set()) {
  const C = S.curtain, pts = C.centreline, n = pts.length, r = C.thickness / 2;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const cuts = (C.openings || []).filter((o) => o.edge === i).map((o) => o.along).sort((x, y) => x[0] - y[0]);
    let t0 = 0;
    // (a capsule's round end reaches r past its end point: stop r short of an opening)
    for (const [c0, c1] of cuts) { nav.capsules.push({ a: lerp(a, b, t0), b: lerp(a, b, (c0 - r) / L), r, h: C.height }); t0 = (c1 + r) / L; }
    nav.capsules.push({ a: lerp(a, b, t0), b, r, h: C.height });
  }
  for (const t of S.towers || []) nav.circles.push({ x: t.at[0], z: t.at[1], r: t.radius, h: t.height });      // (h: how tall, so a click is not seen through it)
  for (const k of S.blocks || []) {
    if (k.arch || hollow.has(k.id)) continue;
    const [x0, z0, x1, z1] = k.rect;
    nav.polys.push({ pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], bbox: [x0, z0, x1, z1], h: k.height });
  }
}

/**
 * A raised portcullis across an arched block (Dave, 11 Dec: "a raised portcullis inside the entrance to the
 * castle"): a grid of square oak bars `bar` thick, `pitch` apart, in the plane z, drawn up into its slot in the
 * masonry over the arch so only its foot shows: the lowest rails, iron straps where the bars cross, and an iron
 * spike under each upright, its tip at `bottom` (above head height: the walker passes under it). The bars run
 * 0.3 m on into the stone. Returns { oak, iron } as lists of triangles' corners (world, y up).
 */
export function portcullis(k) {
  const pc = k.portcullis, [x0, , x1] = k.rect, cx = (x0 + x1) / 2, r = (x1 - x0) / 2, ys = k.arch.spring;
  const zc = pc.z, b = pc.bar, h = b / 2, yb = pc.bottom + 0.3;                  // (the uprights' feet: over the spikes)
  const top = (x) => ys + Math.sqrt(Math.max(0, r * r - (x - cx) ** 2));       // (the arch's soffit over x)
  const oak = [], iron = [];
  const box = (out, lo, hi) => {
    const [a, b2, c] = lo, [d, e, f] = hi, P = (i, j, l) => [i ? d : a, j ? e : b2, l ? f : c];
    const faces = [[[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
      [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]];
    for (const q of faces) { const v = q.map((t) => P(...t)); out.push([v[0], v[1], v[2]], [v[0], v[2], v[3]]); }
  };
  const n = Math.floor((x1 - x0 - b) / pc.pitch), x00 = cx - (n * pc.pitch) / 2;
  for (let i = 0; i <= n; i++) {                                                  // the uprights, and a spike under each
    const x = x00 + i * pc.pitch, t = Math.min(top(x - h), top(x + h)) + 0.3;
    if (t - 0.3 < yb + 0.15) continue;                                            // (none where the arch comes down to the foot)
    box(oak, [x - h, yb, zc - h], [x + h, t, zc + h]);
    const tip = [x, pc.bottom, zc], c4 = [[x - h, yb, zc - h], [x + h, yb, zc - h], [x + h, yb, zc + h], [x - h, yb, zc + h]];
    for (let q = 0; q < 4; q++) iron.push([c4[q], c4[(q + 1) % 4], tip]);
    box(iron, [x - h - 0.01, yb, zc - h - 0.01], [x + h + 0.01, yb + 0.06, zc + h + 0.01]);   // (the spike's iron shoe)
  }
  for (let y = yb + 0.12; y < ys + r - 0.2; y += pc.pitch) {                     // the rails, on the bars' outer face
    const w = Math.sqrt(Math.max(0, r * r - Math.max(0, y + h - ys) ** 2)) + 0.3;  // (to the arch at that height, and on into it)
    box(oak, [cx - w, y - h, zc + h], [cx + w, y + h, zc + h + b]);
    for (let i = 0; i <= n; i++) {                                                // iron straps where they cross
      const x = x00 + i * pc.pitch; if (Math.abs(x - cx) > w - 0.3) continue;
      box(iron, [x - h - 0.015, y - h - 0.015, zc + h + b - 0.005], [x + h + 0.015, y + h + 0.015, zc + h + b + 0.01]);
    }
  }
  return { oak, iron };
}
/**
 * The masonry in parts, each to be made to look old by its own rain (js/mesh-gpu.js aged; Dave, 30 Dec: "Carry on with the rest of the walls and paths"): [primitive, top, dry], top the
 * height its rain runs start from (m), dry 1 for what no rain reaches (the towers' stairs and passages, the gate's arch). Each part has only its own points, so what is out of view is left out.
 */
function parted(p, S) {
  const ix = p.indices, P = p.position, m = p.matrix, groups = new Map(), MERLON = 1.2, curtain = S.curtain.height + MERLON;
  const placed = (x, y, z) => {
    for (const t of S.towers || []) { const r = Math.hypot(x - t.at[0], z - t.at[1]); if (r < t.radius + 0.6) return [t.height + MERLON, r < t.radius - 0.7 && y < t.height - 0.3 ? 1 : 0]; }
    for (const k of S.blocks || []) {
      const [x0, z0, x1, z1] = k.rect, into = Math.min(x - x0, x1 - x, z - z0, z1 - z); if (into < -0.6) continue;
      // (a gable's rain comes down its ends from the ridge; the long walls are under the eaves, and streaked less)
      const rise = k.roof === 'gable' ? 0.3 * Math.min(x1 - x0, z1 - z0) * Math.tan((k.pitch ?? 40) * Math.PI / 180) : k.crenellated ? MERLON : 0;
      return [k.height + rise, into > 0.2 && y < k.height - 0.3 ? 1 : 0];
    }
    return [curtain, 0];
  };
  for (let i = 0; i < ix.length; i += 3) {
    const c = [0, 0, 0]; for (let k = 0; k < 3; k++) { const j = 3 * ix[i + k]; for (let r = 0; r < 3; r++) c[r] += (m[r] * P[j] + m[4 + r] * P[j + 1] + m[8 + r] * P[j + 2] + m[12 + r]) / 3; }
    const [top, dry] = placed(...c), key = `${top.toFixed(1)}|${dry}`;
    if (!groups.has(key)) groups.set(key, { top, dry, l: [] }); groups.get(key).l.push(ix[i], ix[i + 1], ix[i + 2]);
  }
  return [...groups.values()].map(({ top, dry, l }) => {
    const at = new Map(), own = []; const indices = Uint32Array.from(l, (v) => { let n = at.get(v); if (n === undefined) { n = own.length; at.set(v, n); own.push(v); } return n; });
    const cut = (a) => { if (!a) return a; const w = a.length / p.vertexCount, out = new a.constructor(own.length * w); own.forEach((v, n) => { for (let q = 0; q < w; q++) out[n * w + q] = a[v * w + q]; }); return out; };
    return [{ ...p, position: cut(p.position), normal: cut(p.normal), uv: cut(p.uv), colour: cut(p.colour), indices, vertexCount: own.length }, top, dry];
  });
}
/** Triangles (lists of three corners) as a primitive: flat normals, uv the corners' metres on the face's plane. */
function triPrim(tris) {
  const P = [], N = [], U = [];
  for (const [a, b, c] of tris) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const L = Math.hypot(...nn) || 1; nn = nn.map((v) => v / L);
    const ax = Math.abs(nn[0]) > 0.6 ? [2, 1] : Math.abs(nn[1]) > 0.6 ? [0, 2] : [0, 1];
    for (const p of [a, b, c]) { P.push(...p); N.push(...nn); U.push(p[ax[0]], p[ax[1]]); }
  }
  const V = P.length / 3;
  return { position: new Float32Array(P), normal: new Float32Array(N), uv: new Float32Array(U), indices: Uint32Array.from({ length: V }, (_, i) => i), vertexCount: V,
    matrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) };
}

export const builders = {
  'castle-shell': {
    async build(items, ctx) {
      const base = new URL(ctx.base || './', location.href);
      for (const o of items) {
        const r = await fetch(new URL(o.shell, base));
        if (!r.ok) { ctx.dropped.push(`${o.id} (${o.shell}: HTTP ${r.status})`); continue; }
        const S = await r.json();
        const g = await loadGltf(new URL(o.model, base).href);
        let image = null;
        if (o.texture) {
          const tr = await fetch(new URL(o.texture, base));
          if (tr.ok) image = await createImageBitmap(await tr.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
          else ctx.dropped.push(`${o.id} texture (${o.texture}: HTTP ${tr.status})`);
        }
        for (const p of g.primitives) {
          const { material, ...rest } = p;
          const kind = g.materials[material]?.name || 'masonry';
          const roofTex = kind === 'roof' && ctx.surfaces?.[o.roofSurface];
          if (roofTex) {
            // the roof's own picture (stone tiles): the model's uv are metres / 4
            const k = 4 / (roofTex.tile ?? 2), uv = rest.uv ? rest.uv.map((x) => x * k) : null;
            ctx.primitives.push({ ...rest, uv, materialData: plain({ image: roofTex.image, baseColor: o.roofTint || [1, 1, 1, 1], doubleSided: true }), procId: 5, params: [0, 0, 0, 0], part: 'buildings' });
          } else if (kind === 'cap') {
            // the capstones on the stairs' parapets (Dave, 8 Dec): their own picture (o.capSurface), uv metres / 4 along the flight
            const capTex = ctx.surfaces?.[o.capSurface], k = 4 / (capTex?.tile ?? 2), uv = rest.uv ? rest.uv.map((x) => x * k) : null;
            if (capTex && o.aged) for (const [part, top, dry] of parted({ ...rest, uv }, S)) ctx.primitives.push({ ...part, materialData: plain({ image: capTex.image, baseColor: [1, 1, 1, 1] }), procId: 5, params: [256, 0, top, dry], part: 'buildings' });
            else if (capTex) ctx.primitives.push({ ...rest, uv, materialData: plain({ image: capTex.image, baseColor: [1, 1, 1, 1] }), procId: 5, params: [o.weathered === false ? 0 : 8, 0, 0, 0], part: 'buildings' });
            else ctx.primitives.push({ ...rest, materialData: plain({ baseColor: [0.55, 0.53, 0.48, 1] }), procId: 5, params: [1, 0, 0, 0], part: 'buildings' });
          } else if (kind === 'roof') ctx.primitives.push({ ...rest, materialData: plain({ baseColor: [0.06, 0.065, 0.075, 1] }), procId: 5, params: [2, 0, 0, 0], part: 'buildings' });
          // the wall's picture, weathered (procId 5 pattern 8: grime streaks, damp, moss; Dave, 8 Dec)
          else if (image) {
            const vary = o.textureVary ? 32 : 0, look = () => plain({ image, baseColor: o.tint || [1, 1, 1, 1] });
            if (o.aged) for (const [part, top, dry] of parted(rest, S)) ctx.primitives.push({ ...part, materialData: look(), procId: 5, params: [256 + vary, 0, top, dry], part: 'buildings' });
            else ctx.primitives.push({ ...rest, materialData: look(), procId: 5, params: [(o.weathered === false ? 0 : 8) + vary, 0, 0, 0], part: 'buildings' });
          }
          else ctx.primitives.push({ ...rest, materialData: plain({ baseColor: [0.12, 0.112, 0.1, 1] }), procId: 5, params: [1, 0, 0, 0], part: 'buildings' });
        }
        for (const k of S.blocks || []) {                    // a raised portcullis in an arched block
          if (!k.arch || !k.portcullis) continue;
          const { oak, iron } = portcullis(k), wood = ctx.surfaces?.[o.portcullisSurface || 'oak'];
          const op = triPrim(oak);
          if (wood) { const t = wood.tile ?? 2; for (let q = 0; q < op.uv.length; q++) op.uv[q] /= t; }
          ctx.primitives.push({ ...op, materialData: plain({ image: wood?.image, baseColor: wood ? [0.5, 0.42, 0.36, 1] : [0.26, 0.19, 0.13, 1], doubleSided: true }), procId: 5, params: [0, 0, 0, 0], part: 'buildings' });
          ctx.primitives.push({ ...triPrim(iron), materialData: plain({ baseColor: [0.03, 0.028, 0.026, 1], doubleSided: true }), procId: 5, params: [0, 0, 0, 0], part: 'buildings' });
        }
        const hollow = new Set((ctx.site.objects || []).filter((b) => b.type === 'building' && b.shell).map((b) => b.id));
        shellNav(S, ctx.nav, hollow);
        walkNav(S, ctx.nav, hollow);
        ctx.model.buildings = (ctx.model.buildings || 0) + (S.blocks?.length || 0) + (S.towers?.length || 0);
      }
    }
  }
};
