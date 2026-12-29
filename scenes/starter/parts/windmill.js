// A part of a world: what this one has that the player doesn't (js/world-parts.js, notes/world-guide.md). A windmill: a round stone tower with
// a door at the ground, and a cone of boards on it that turns to bring the arms into the wind (Dave, 28 Dec). The wind and the arms go by the
// clock everyone shares, so that all see them alike. Settings, from scene.json: at [x, z], height (m, to the tip of the roof), turn (the arms,
// degrees a second), door [x, z] (what it faces), wind (degrees from north, east 90: where it mostly blows from; the sky's clouds come from 109).
import { Mesh, primitive, place, hex, PATTERN, multiply } from '../../../js/activities/props.js';

const MASONRY = 7, TAU = 2 * Math.PI, SIDES = 32, WOOD = hex('#5a4636'), DARK = hex('#3d2f26'), STONE = hex('#b3a996'), HOLE = hex('#15120f');

/** One four-cornered piece with its own normals (round things look round) and uv in metres. */
function patch(m, P, N, UV, col) {
  const b = m.p.length / 3;
  P.forEach((p, k) => { m.p.push(...p); m.n.push(...N[k]); m.uv.push(...UV[k]); m.c.push(...col, 1); });
  m.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
}
/** A board standing up, its grain along it (a box's own runs across), `n` which board of the pattern it is. */
function board(m, lo, hi, col, n = 0) {
  const from = m.uv.length, w = Math.max(hi[0] - lo[0], hi[2] - lo[2]);
  m.box(lo, hi, col);
  for (let v = from; v < m.uv.length; v += 2) { const across = Math.min(1, m.uv[v] / w); m.uv[v] = m.uv[v + 1]; m.uv[v + 1] = (n + 0.04 + 0.92 * across) * 0.14; }
}
const round = (a, r, y) => [r * Math.sin(a), y, r * Math.cos(a)];      // (angle 0 is +z, the front)

/** The tower, its front the door: radius r, wall h high. */
function tower(r, h) {
  const m = new Mesh(), half = 0.46, a0 = Math.asin(half / r), top = 1.95, back = r * Math.cos(a0) - 0.2;
  const fine = 1.6, around = (Math.round((TAU * r * fine) / 0.62) * 0.62) / TAU;           // (stones of some 0.4 x 0.2 m, whole ones round it, so they meet behind)
  const wall = (a, b, y0, y1) => patch(m, [round(a, r, y0), round(b, r, y0), round(b, r, y1), round(a, r, y1)], [a, b, b, a].map((q) => round(q, 1, 0)),
    [[a, y0], [b, y0], [b, y1], [a, y1]].map(([q, y]) => [(q + Math.PI) * around, y * fine]), STONE);
  for (let k = 0; k < 6; k++) wall(a0 * (k / 3 - 1), a0 * ((k + 1) / 3 - 1), top, h);                     // over the door
  for (let k = 0, n = SIDES - 4, s = (TAU - 2 * a0) / n; k < n; k++) wall(a0 + k * s, a0 + (k + 1) * s, 0, h);
  const f = r * Math.cos(a0);                                          // the opening's sides, and its lintel
  m.quad([-half, 0, f], [-half, 0, back], [-half, top, back], [-half, top, f], STONE, [[0, 0], [0.2, 0], [0.2, top], [0, top]]);
  m.quad([half, 0, back], [half, 0, f], [half, top, f], [half, top, back], STONE, [[0, 0], [0.2, 0], [0.2, top], [0, top]]);
  return m;
}
/** What is of wood on the tower: the door, its lintel, a window over it, the small holes under the roof. */
function joinery(r, h) {
  const m = new Mesh(), half = 0.46, back = r * Math.cos(Math.asin(half / r)) - 0.2;
  for (let k = 0; k < 5; k++) { const x = -half + (k * 2 * half) / 5; board(m, [x + 0.004, 0.03, back], [x + (2 * half) / 5 - 0.004, 1.95, back + 0.045], WOOD.map((c) => c * (0.9 + 0.12 * (k % 3))), k); }
  m.box([-half, 0, back - 0.03], [half, 1.95, back + 0.01], HOLE);
  for (const y of [0.4, 1.5]) m.box([-half + 0.04, y, back + 0.045], [half - 0.04, y + 0.12, back + 0.075], DARK);
  m.box([0.27, 0.95, back + 0.045], [0.33, 1.09, back + 0.1], HOLE);
  m.box([-half - 0.16, 1.93, back], [half + 0.16, 2.12, r + 0.03], DARK);
  const y = Math.min(h - 1.15, 2.75);
  m.box([-0.27, y, r - 0.15], [0.27, y + 0.62, r + 0.025], DARK).box([-0.2, y + 0.07, r], [0.2, y + 0.55, r + 0.03], HOLE).box([-0.02, y + 0.07, r], [0.02, y + 0.55, r + 0.045], DARK);
  for (let k = 0; k < 10; k++) {
    const a = ((k + 0.5) * TAU) / 10, d = 0.075 / r, q = [round(a - d, r + 0.006, h - 0.42), round(a + d, r + 0.006, h - 0.42), round(a + d, r + 0.006, h - 0.27), round(a - d, r + 0.006, h - 0.27)];
    m.quad(...q, HOLE);
  }
  return m;
}
/** The roof: four rings of boards, each lapping the one below; under them the ring it turns on; its foot at y = 0. */
function cap(r, h) {
  const m = new Mesh(), R = r + 0.24, rings = 4;
  for (let j = 0; j < rings; j++) {
    const y0 = (j * h) / rings - (j ? 0.06 : 0), y1 = ((j + 1) * h) / rings, r0 = R * (1 - (j * h) / rings / h) + (j ? 0.055 : 0), r1 = Math.max(0.03, R * (1 - y1 / h)), slope = Math.hypot(r0 - r1, y1 - y0), up = (r0 - r1) / slope, out = (y1 - y0) / slope;
    const n = Math.max(12, SIDES + 8 - j * 8);
    for (let k = 0; k < n; k++) {
      const a = (k * TAU) / n, b = ((k + 1) * TAU) / n, col = WOOD.map((c) => c * (0.82 + 0.3 * ((k * 7 + j * 3) % 5) / 4)), N = [a, b, b, a].map((q) => { const o = round(q, out, 0); return [o[0], up, o[2]]; });
      const v = (k + j * 41) * 0.28;
      patch(m, [round(a, r0, y0), round(b, r0, y0), round(b, r1, y1), round(a, r1, y1)], N, [[0, v], [0, v + 0.28], [slope, v + 0.28], [slope, v]], col);
      m.quad(round(a, r0 - 0.05, y0), round(b, r0 - 0.05, y0), round(b, r0, y0), round(a, r0, y0), DARK);      // the boards' ends, from below
      if (!j) { m.tri([0, y0, 0], round(b, r0 - 0.05, y0), round(a, r0 - 0.05, y0), DARK); patch(m, [round(a, r + 0.05, -0.09), round(b, r + 0.05, -0.09), round(b, r + 0.05, 0.02), round(a, r + 0.05, 0.02)], [a, b, b, a].map((q) => round(q, 1, 0)), [[0, 0], [0.2, 0], [0.2, 0.1], [0, 0.1]], DARK); }
    }
  }
  return m.cyl(0, 0, 0.05, h - 0.12, h + 0.16, hex('#7d8288'), 8);     // (lead at the tip)
}
/** A squared beam from a to b (in the plane x = 0), w thick at a and w1 at b. */
function beam(m, a, b, w, w1, col) {
  const l = Math.hypot(b[1] - a[1], b[2] - a[2]), n = [0, (b[2] - a[2]) / l, -(b[1] - a[1]) / l], X = [1, 0, 0];
  const at = (p, h, x, y) => [x * h, p[1] + n[1] * y * h, p[2] + n[2] * y * h], C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  C.forEach(([x, y], k) => { const [x1, y1] = C[(k + 1) % 4], N = [(x + x1) / 2, n[1] * (y + y1) / 2, n[2] * (y + y1) / 2]; patch(m, [at(a, w, x, y), at(a, w, x1, y1), at(b, w1, x1, y1), at(b, w1, x, y)], [N, N, N, N], [[0, k * 0.14 + 0.01], [0, k * 0.14 + 0.13], [l, k * 0.14 + 0.13], [l, k * 0.14 + 0.01]], col); });
  m.quad(at(b, w1, -1, -1), at(b, w1, 1, -1), at(b, w1, 1, 1), at(b, w1, -1, 1), col);
}
/** The tail pole (Dave, 28 Dec: "a wooden shaft hangs down from the turning cap, allowing it to be rotated by hand"): from under the roof, opposite the arms, to a bar at waist height. */
const tailEnd = (r, wall) => [0, 0.85 - wall, -r - 0.62 * (wall - 0.85) - 0.17];
function tail(m, r, wall) {
  const e = tailEnd(r, wall), a = [0, 0.1, -r - 0.06];
  beam(m, a, e, 0.085, 0.07, DARK);
  return m.box([-0.55, e[1] + 0.1, e[2] + 0.02], [0.55, e[1] + 0.17, e[2] + 0.09], WOOD);
}

const SLANT = 0.24, wideOf = (len) => 0.17 * len, firstOf = (len) => 0.2 * len, barsOf = (len) => Math.round((len - firstOf(len)) / 0.2);
/** What was made since vertex `from`, for an arm pointing up, given the arm's slant and turned to the k-th arm's place. */
function toArm(m, from, k) {
  const c = Math.cos(SLANT), s = Math.sin(SLANT), C = [1, 0, -1, 0][k], S = [0, 1, 0, -1][k];
  for (const A of [m.p, m.n]) for (let v = from * 3; v < A.length; v += 3) {
    const x = A[v] * c + A[v + 2] * s, y = A[v + 1], z = A[v + 2] * c - A[v] * s;
    A[v] = x * C - y * S; A[v + 1] = x * S + y * C; A[v + 2] = z;
  }
}
/** The sheets over the arms (Dave, 28 Dec: "white sheets over them to catch the wind"): on the wind's side, tied at every other lath, pressed in a little between them. */
function sheets(len) {
  const m = new Mesh(), wide = wideOf(len) + 0.01, first = firstOf(len), bars = barsOf(len), step = (len - first) / bars, across = 8, along = bars * 2, white = hex('#f6f2e8');
  for (let k = 0; k < 4; k++) {
    const from = m.p.length / 3;
    const at = (i, j) => {
      const u = (2 * i) / across - 1, y = first + (j * step) / 2, tie = Math.sin((j * Math.PI) / 4) ** 2;        // (0 at a tie, 1 half way to the next)
      return [u * (wide - 0.045 * tie * Math.abs(u) ** 3), y, 0.052 + 0.02 * tie * Math.abs(u) - 0.01 * (j % 2) * (1 - u * u)];
    };
    const normal = (i, j) => { const a = at(Math.max(0, i - 1), j), b = at(Math.min(across, i + 1), j), c = at(i, Math.max(0, j - 1)), d = at(i, Math.min(along, j + 1)), n = [-(b[2] - a[2]) / (b[0] - a[0]), -(d[2] - c[2]) / (d[1] - c[1]), 1], l = Math.hypot(...n); return n.map((x) => x / l); };
    for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) { const Q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], P = Q.map((q) => at(...q)); patch(m, P, Q.map((q) => normal(...q)), P.map((q) => [q[0], q[1]]), white); }
    toArm(m, from, k);
  }
  return m;
}
/** The shaft and the four arms, turning about z; the arms' plane at z = 0, the shaft back to -deep. Lattices of laths, a little aslant to the wind. */
function arms(len, deep) {
  const m = new Mesh(), wide = wideOf(len), first = firstOf(len);
  for (let k = 0; k < 12; k++) {
    const a = (k * TAU) / 12, b = ((k + 1) * TAU) / 12, at = (q, r, z) => [r * Math.cos(q), r * Math.sin(q), z];
    patch(m, [at(a, 0.13, 0.1), at(a, 0.13, -deep), at(b, 0.13, -deep), at(b, 0.13, 0.1)], [a, a, b, b].map((q) => at(q, 1, 0)), [[0, 0], [deep, 0], [deep, 0.07], [0, 0.07]], WOOD);
    m.tri([0, 0, 0.1], at(a, 0.13, 0.1), at(b, 0.13, 0.1), DARK);
  }
  for (let k = 0; k < 4; k++) {
    const from = m.p.length / 3, lath = (x0, x1, y0, y1, d = 0.014, z = 0) => (y1 - y0 > x1 - x0 ? board(m, [x0, y0, z - d], [x1, y1, z + d], WOOD) : m.box([x0, y0, z - d], [x1, y1, z + d], WOOD));
    lath(-0.055, 0.055, 0, len, 0.045, -0.03);
    for (const x of [-wide, -wide / 2, wide / 2, wide]) lath(x - 0.016, x + 0.016, first, len);
    const bars = barsOf(len);
    for (let j = 0; j <= bars; j++) { const y = first + ((len - first) * j) / bars; lath(-wide - 0.03, wide + 0.03, y - 0.016, y + 0.016, 0.014, 0.024); }
    toArm(m, from, k);
  }
  return m;
}

const SPELL = 100, SWING = 24;          // s: how long the wind keeps its quarter, and how long the roof takes to follow it
const chance = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
/** Where the wind blows from at t (s), radians from south towards east: mostly its usual quarter, up to 35 degrees either side. */
export function heading(t, wind) {
  const n = Math.floor(t / SPELL), of = (k) => (180 - wind + (chance(k % 9973) - 0.5) * 70) * Math.PI / 180, u = Math.min(1, (t - n * SPELL) / SWING);
  return of(n - 1) + (of(n) - of(n - 1)) * u * u * (3 - 2 * u);
}

export default function windmill({ at = [0, 0], height = 7, turn = 12, door = [at[0], at[1] + 1], wind = 109 }, page) {
  const r = height * 0.21, wall = height * 0.69, len = height * 0.47, hub = height * 0.77, out = r + 0.24 + 0.28;
  const y = page.model()?.nav?.support(at[0], at[1], 1.5) ?? 0, base = [at[0], y, at[1]], foot = place(base, Math.atan2(door[0] - at[0], door[1] - at[1]));
  page.model()?.nav?.walls?.push({ a: at, b: at, r: r + 0.05, y0: y, y1: y + height });     // (nobody walks through it; the arms pass over their heads)
  // the tail pole's foot, where it would be walked into, moves with the roof
  const e = tailEnd(r, wall), foul = { a: [0, 0], b: [0, 0], r: 0.12, y0: y, y1: y + 2 };
  const follow = (t) => { const h = heading(t, wind), c = Math.cos(h), s = Math.sin(h); [[foul.a, e[2]], [foul.b, e[2] + 0.62]].forEach(([p, z]) => { p[0] = at[0] + z * s; p[1] = at[1] + z * c; }); };
  follow(page.now() / 1000); page.model()?.nav?.walls?.push(foul);
  const roof = (t) => place([at[0], y + wall, at[1]], heading(t, wind));
  const turned = (t, M) => { const a = ((t * turn) % 360) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return multiply(M, new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, hub - wall, out, 1])); };
  return {
    props() {
      const t = page.now() / 1000, M = roof(t);
      return [
        primitive('windmill', tower(r, wall), { matrix: foot, pattern: MASONRY }), primitive('windmill:door', joinery(r, wall), { matrix: foot, pattern: PATTERN.wood }),
        primitive('windmill:roof', tail(cap(r, height - wall), r, wall), { matrix: M, pattern: PATTERN.wood }), primitive('windmill:arms', arms(len, out - 0.3), { matrix: turned(t, M), pattern: PATTERN.wood }),
        primitive('windmill:sheets', sheets(len), { matrix: turned(t, M), pattern: PATTERN.fabric, twoSided: true })
      ];
    },
    update() {
      const t = page.now() / 1000, M = roof(t); follow(t);
      page.renderer.setDrawMatrix('windmill:roof', M); for (const id of ['windmill:arms', 'windmill:sheets']) page.renderer.setDrawMatrix(id, turned(t, M));
    }
  };
}
