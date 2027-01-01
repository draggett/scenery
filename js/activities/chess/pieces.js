// The chess set, board and rules scroll for the chess activity (docs/chess-activity-plan.md; Dave, 19 Dec: "better looking
// 3D chess pieces suitable for the medieval period"; "We also need a way to present the medieval rules, e.g. as a scroll
// that avatars can unroll"). Made here, as the other props are (js/activities/props.js), so nothing is taken from scans.
//
// The pieces are abstract, as most of Europe played with until the 13th century: the shapes came with the game from the
// Islamic world, where pieces weren't figures. The king is a turned body with a raised back, like a seat; the fers a
// smaller one with a knob; the aufin (the elephant, al-fil) has two tusks, which later became the bishop's mitre; the
// knight a stub of a horse's head; the rook (rukh) a block split at the top into two horns; the pawn a small dome. The
// sides are bone and red, as in many medieval sets, or bone and black.
//
//   pieceMesh(type, side, palette) → Mesh (metres, its foot at y = 0, its front toward +z)
//   boardMesh() → Mesh: the board, its top at y = TOP; squareAt(s) → [x, TOP, z] (a1 at white's left, white at +z)
//   scroll: scrollParts(), scrollPlace(base, u) (u: how far it is unrolled, 0..1), paintScroll(canvas, options)

import { Mesh, hex } from '../props.js';
import { optionsOf } from './chess-rules.js';

export const SQUARE = 0.05, BORDER = 0.03, TOP = 0.022;          // (m: a square, the frame, the board's height)
export const PALETTES = {
  red: { w: '#e6d8b8', b: '#8a2618', name: 'bone and red' },
  black: { w: '#e6d8b8', b: '#2a221d', name: 'bone and black' }
};

/** A turned shape about y with smooth shading: profile [[r, y], …] from the foot (r > 0) up to the top (r = 0). */
export function lathe(m, prof, col, n = 28, x0 = 0, z0 = 0) {
  const rows = prof.map(([r, y], i) => {
    const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)];
    const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1;
    return { r, y, nr: dy / l, ny: -dr / l };               // (the outward normal of the profile there)
  });
  const base = m.p.length / 3;
  for (const R of rows) for (let k = 0; k <= n; k++) {
    const a = (2 * Math.PI * k) / n, c = Math.cos(a), s = Math.sin(a);
    m.p.push(x0 + R.r * c, R.y, z0 + R.r * s); m.n.push(R.nr * c, R.ny, R.nr * s); m.uv.push(k / n, R.y * 20); m.c.push(col[0], col[1], col[2], 1);
  }
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < n; k++) {
    const a = base + i * (n + 1) + k, b = a + n + 1;
    m.i.push(a, b + 1, a + 1, a, b, b + 1);
  }
  const foot = m.p.length / 3; m.p.push(x0, prof[0][1], z0); m.n.push(0, -1, 0); m.uv.push(0, 0); m.c.push(col[0], col[1], col[2], 1);   // (the underside)
  for (let k = 0; k < n; k++) m.i.push(foot, base + k, base + k + 1);
  return m;
}
/** A prism: the polygon pts ([x, y], star-shaped about its first point… given as `mid`) pushed out along z from z0 to z1. */
function prism(m, pts, mid, z0, z1, col) {
  for (let k = 0; k < pts.length; k++) {
    const [x0, y0] = pts[k], [x1, y1] = pts[(k + 1) % pts.length];
    m.quad([x0, y0, z1], [x1, y1, z1], [x1, y1, z0], [x0, y0, z0], col);
    m.tri([mid[0], mid[1], z1], [x1, y1, z1], [x0, y0, z1], col); m.tri([mid[0], mid[1], z0], [x0, y0, z0], [x1, y1, z0], col);
  }
  return m;
}
/** A frustum of a box: the bottom face lo (centre c0, half sizes h0 [x, z]) to the top (c1, h1), given as corner points. */
function frustum(m, c0, h0, c1, h1, col) {
  const B = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [c0[0] + a * h0[0], c0[1], c0[2] + b * h0[1]]);
  const T = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [c1[0] + a * h1[0], c1[1], c1[2] + b * h1[1]]);
  for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; m.quad(B[j], B[k], T[k], T[j], col); }
  m.quad(T[0], T[3], T[2], T[1], col); m.quad(B[0], B[1], B[2], B[3], col);
  return m;
}
/** A cone from a base circle (centre c, radius r) to a tip, as a few faces. */
function cone(m, c, r, tip, col, n = 10) {
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n, a1 = (2 * Math.PI * (k + 1)) / n;
    m.tri([c[0] + r * Math.cos(a1), c[1], c[2] + r * Math.sin(a1)], [c[0] + r * Math.cos(a0), c[1], c[2] + r * Math.sin(a0)], tip, col);
  }
  return m;
}
const smooth = (pts, k = 6) => {                             // (a round top: a quarter circle from [r, y] to the axis)
  const [r, y] = pts.at(-1), out = pts.slice(0, -1);
  for (let i = 0; i <= k; i++) { const a = (i / k) * Math.PI / 2; out.push([r * Math.cos(a), y + r * 0.8 * Math.sin(a)]); }
  return out;
};

const PLINTH = (r) => [[r, 0], [r * 1.03, 0.0025], [r * 0.95, 0.005], [r * 0.86, 0.0075]];
/** A carved band round a body of radius r at height y (as the ring-cut lines on bone pieces). */
const BAND = (r, y) => [[r, y], [r * 0.93, y + 0.0009], [r * 0.93, y + 0.0021], [r, y + 0.003]];
/** One piece, its foot at y = 0, its front (the knight's head, the king's seat open) toward +z. */
export function pieceMesh(type, side, palette = 'red') {
  const col = hex((PALETTES[palette] || PALETTES.red)[side]), m = new Mesh();
  switch (type) {
    case 'P': return lathe(m, smooth([...PLINTH(0.0115), [0.0099, 0.009], ...BAND(0.0098, 0.0095), [0.0096, 0.0135], [0.0092, 0.016]]), col);
    case 'Q': lathe(m, smooth([...PLINTH(0.0135), [0.0118, 0.01], ...BAND(0.0117, 0.0105), [0.0114, 0.024], [0.0106, 0.028]]), col);
      return lathe(m, smooth([[0.0062, 0.0335], [0.0066, 0.0365], [0.0058, 0.039], [0.0045, 0.0405]], 5), col, 20);   // (a knob, as on many abstract queens)
    case 'K': {
      lathe(m, smooth([...PLINTH(0.016), [0.0142, 0.011], ...BAND(0.0141, 0.0115), [0.0138, 0.026], ...BAND(0.0136, 0.0265), [0.013, 0.033]]), col);
      prism(m, [[-0.0095, 0.03], [0.0095, 0.03], [0.0095, 0.046], [0.0065, 0.051], [0, 0.0525], [-0.0065, 0.051], [-0.0095, 0.046]], [0, 0.04], -0.0105, -0.0035, col);   // (the raised back, like a seat's)
      return lathe(m, smooth([[0.0035, 0.0395], [0.0036, 0.0415], [0.0026, 0.0435]], 4), col, 16, 0, 0.003);
    }
    case 'B': {
      lathe(m, smooth([...PLINTH(0.0135), [0.0118, 0.01], ...BAND(0.0117, 0.0105), [0.0116, 0.02], [0.0105, 0.0235]]), col);
      for (const s of [-1, 1]) cone(m, [s * 0.0048, 0.025, 0.001], 0.0042, [s * 0.0085, 0.04, 0.0035], col);   // (the elephant's two tusks)
      return m;
    }
    case 'N': {
      lathe(m, smooth([...PLINTH(0.0135), [0.0118, 0.01], ...BAND(0.0117, 0.0105), [0.0116, 0.022], [0.0105, 0.026]]), col);
      return frustum(m, [0, 0.017, 0.003], [0.0055, 0.007], [0, 0.0385, 0.0205], [0.0036, 0.0048], col);   // (the horse's head, a stub forward and up)
    }
    case 'R': {
      lathe(m, [...PLINTH(0.0135), [0.0125, 0.008], [0, 0.008]], col);
      return prism(m, [[-0.0105, 0.007], [0.0105, 0.007], [0.0105, 0.027], [0.0088, 0.035], [0.003, 0.029], [0, 0.0262], [-0.003, 0.029], [-0.0088, 0.035], [-0.0105, 0.027]], [0, 0.016], -0.0078, 0.0078, col);   // (a block split into two horns)
    }
  }
  return m;
}

/** The board: 64 squares of bone and walnut in an oak frame, its top at y = TOP, a1 at white's left (white sits at +z). */
export function boardMesh() {
  const m = new Mesh(), H = 4 * SQUARE, F = H + BORDER, light = hex('#d8c294'), dark = hex('#5e3d26'), oak = hex('#7a5532');
  m.box([-F, 0, -F], [F, TOP - 0.002, F], oak);
  m.box([-F, TOP - 0.002, -F], [F, TOP + 0.002, -H], oak); m.box([-F, TOP - 0.002, H], [F, TOP + 0.002, F], oak);
  m.box([-F, TOP - 0.002, -H], [-H, TOP + 0.002, H], oak); m.box([H, TOP - 0.002, -H], [F, TOP + 0.002, H], oak);
  for (let s = 0; s < 64; s++) {
    const [x, , z] = squareAt(s), h = SQUARE / 2, c = ((s & 7) + (s >> 3)) % 2 ? light : dark;
    m.quad([x - h, TOP, z + h], [x + h, TOP, z + h], [x + h, TOP, z - h], [x - h, TOP, z - h], c);
  }
  return m;
}
/** The middle of square s on the board's top, in the board's frame. */
export const squareAt = (s) => [((s & 7) - 3.5) * SQUARE, TOP, (3.5 - (s >> 3)) * SQUARE];

// ---------------------------------------------------------------- the rules scroll
/**
 * A rotulus: parchment between two oak rollers. The top roller stays; the bottom one holds what is still rolled up and
 * moves away as it is unrolled, so the text is read from the top. The renderer can't change a mesh once made, so the
 * parchment is SEG strips (each a slice of the picture), shown flat while unrolled and hidden in the roller after; the
 * bottom roller grows with what it holds. In its own frame: the rollers along x, the parchment from the top roller along
 * +z, its writing up (+y); held, or laid on a table, by its placement.
 */
export const SCROLL = { W: 0.26, L: 0.43, SEG: 24, R: 0.013, THICK: 0.0006 };
export function scrollParts() {
  const { W, L, SEG, R } = SCROLL, seg = L / SEG, white = [1, 1, 1], back = hex('#d9c7a0'), oak = hex('#6e4a2c');
  const strips = Array.from({ length: SEG }, (_, i) => {
    const m = new Mesh(), v0 = i / SEG, v1 = (i + 1) / SEG;
    m.quad([-W / 2, 0, seg], [W / 2, 0, seg], [W / 2, 0, 0], [-W / 2, 0, 0], white, [[0, v1], [1, v1], [1, v0], [0, v0]]);   // (the writing, a slice of the picture)
    m.quad([-W / 2, -0.0002, 0], [W / 2, -0.0002, 0], [W / 2, -0.0002, seg], [-W / 2, -0.0002, seg], back, [[0.995, 0.995], [0.995, 0.995], [0.995, 0.995], [0.995, 0.995]]);   // (its back: plain parchment)
    return m;
  });
  const roller = new Mesh();                                   // (along x, radius 1 in y and z: scaled to what it holds)
  const n = 14, ends = W / 2 + 0.03;
  for (let k = 0; k < n; k++) {
    const a0 = (2 * Math.PI * k) / n, a1 = (2 * Math.PI * (k + 1)) / n, P = (x, a, r = 1) => [x, r * Math.sin(a), r * Math.cos(a)];
    roller.quad(P(-W / 2, a0), P(W / 2, a0), P(W / 2, a1), P(-W / 2, a1), back);
  }
  const knobs = new Mesh();                                    // (the oak rod's ends, beyond the parchment)
  for (const s of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const a0 = (2 * Math.PI * k) / n, a1 = (2 * Math.PI * (k + 1)) / n, P = (x, a, r) => [x, r * Math.sin(a), r * Math.cos(a)];
      knobs.quad(P(s * (W / 2), a0, R * 0.7), P(s * (ends - 0.008), a0, R * 0.7), P(s * (ends - 0.008), a1, R * 0.7), P(s * (W / 2), a1, R * 0.7), oak);
      knobs.quad(P(s * (ends - 0.008), a0, R * 1.25), P(s * ends, a0, R * 0.9), P(s * ends, a1, R * 0.9), P(s * (ends - 0.008), a1, R * 1.25), oak);
    }
  }
  if (knobs) for (let v = 0; v < knobs.n.length; v += 3) if (knobs.n[v] * knobs.p[v] < 0) { knobs.n[v] *= -1; knobs.n[v + 1] *= -1; knobs.n[v + 2] *= -1; }
  return { strips, roller, knobs };
}
/**
 * Where each part goes at u (0 rolled up, 1 open), under the scroll's placement `base` (a mat4, Float32Array): a map of
 * part name (strip:<i>, top, bottom, topKnobs, bottomKnobs) → mat4, or null for hidden.
 */
export function scrollPlace(base, u, mul) {
  const { L, SEG, R, THICK } = SCROLL, seg = L / SEG, open = Math.max(0, Math.min(1, u)) * L, out = {};
  const rolled = (len) => Math.sqrt(R * R + (THICK * len) / Math.PI);   // (a roller's radius with len of parchment on it)
  const rTop = rolled(0.02), rBot = rolled(L - open);
  const T = (x, y, z, sx = 1, sy = 1, sz = 1) => new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, x, y, z, 1]);
  // (both rollers rest on what the scroll lies on; the parchment leaves each from underneath, flat between them)
  const lift = 0.0012;
  for (let i = 0; i < SEG; i++) {
    const z0 = i * seg, shown = Math.min(seg, open - z0);
    out[`strip:${i}`] = shown > 1e-4 ? mul(base, T(0, lift, rTop + z0, 1, 1, shown / seg)) : null;   // (the partly unrolled strip squeezed to what shows)
  }
  out.top = mul(base, T(0, rTop, 0, 1, rTop, rTop)); out.topKnobs = mul(base, T(0, Math.max(rTop, R * 1.25), 0));
  const zb = rTop + open + rBot;
  out.bottom = mul(base, T(0, rBot, zb, 1, rBot, rBot)); out.bottomKnobs = mul(base, T(0, Math.max(rBot, R * 1.25), zb));
  return out;
}

/** What the scroll says, for these rules: { title, by, lines: [{ head, text }], source }. */
export function scrollText(options) {
  const o = optionsOf(options);
  if (o.set !== 'medieval') return { title: 'Of the Game of Chess', by: 'as it is played now', lines: [{ head: '', text: 'These are the modern rules: the queen and the bishop go as far as the way is clear. The queen was once the Fers, the king’s counsellor, who went one square aslant; she was given her long move about 1475–1500.' }], source: '' };
  const lines = [
    { head: 'The board', text: 'Sixty-four squares, white and dark, with a white square at each player’s right hand.' },
    { head: 'The King', text: 'goes one square, straight or aslant, and no further. If he is attacked and cannot escape, he is mated and the game is lost.' },
    { head: 'The Fers', text: `stands beside the King. She is his counsellor (the Persian farzīn), carved here as a queen, and the queen of the new chess grew from her: about 1475–1500 players in Spain and Italy gave her the long move she has now. In this game she goes only one square aslant.${o.fersLeap ? ' On her first move she may leap to the third square, straight or aslant, over any man between, but she may not take with that leap.' : ''}` },
    { head: 'The Aufin', text: 'leaps to the third square aslant, over any man between.' },
    { head: 'The Knight', text: 'leaps to the third square, one square straight and one aslant.' },
    { head: 'The Rook', text: 'goes straight, as far as the way is clear.' },
    { head: 'The Pawn', text: `goes one square forward and takes one square forward aslant.${o.doubleStep ? ' Some are accustomed to let it go to the third square on its first move, until a man has been taken; so it is played here.' : ''}` },
    { head: 'A new Fers', text: o.onlyWithoutFers ? 'A pawn that reaches the far side becomes a Fers, not a queen of the new kind, and only once its side has lost its Fers: the lost Fers is brought back to stand in its place. She may leap on her first move.' : 'A pawn that reaches the far side becomes a Fers, not a queen of the new kind. She may leap on her first move.' }
  ];
  if (o.kingLeap) lines.push({ head: 'By later custom', text: 'a King never yet checked may, on his first move, leap to the third square, but not across a square the enemy attacks.' });
  lines.push({ head: 'At this table', text: `The book says nothing of a king who cannot move and is not in check: here ${o.stalemate === 'draw' ? 'the game is drawn' : o.stalemate === 'win' ? 'the side that left him so wins' : 'the side that left him so loses'}.${o.bareKing ? ' Nor of a king left bare of all his men: here the side that bares him wins, unless the bare king can bare his rival at once, when it is drawn.' : ''}` });
  return { title: 'Of the Game of Chess', by: 'as King Alfonso of Castile set it down in his Book of Games, 1283', lines, source: 'Read from H. J. R. Murray, A History of Chess (1913), pp. 457–460.' };
}

/** The scroll's picture: parchment, a red title and initial, the rules in a book hand. Returns the canvas. */
export function paintScroll(canvas, options) {
  // the lettering a little smaller where the rules run long, until they fit above the foot
  for (let k = 1; k > 0.6; k -= 0.04) if (paintAt(canvas, options, k) <= canvas.height - 70) break;
  return canvas;
}
function paintAt(canvas, options, k) {
  const w = canvas.width = 1024, h = canvas.height = 1700, g = canvas.getContext('2d'), T = scrollText(options);
  g.fillStyle = '#e8d8b0'; g.fillRect(0, 0, w, h);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);   // (the same mottling everywhere)
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${120 + rnd() * 60},${90 + rnd() * 40},${40 + rnd() * 30},${0.025 + rnd() * 0.05})`; const r = 6 + rnd() * 40; g.beginPath(); g.arc(rnd() * w, rnd() * h, r, 0, 7); g.fill(); }
  const edge = g.createLinearGradient(0, 0, w, 0); edge.addColorStop(0, 'rgba(110,70,30,0.35)'); edge.addColorStop(0.06, 'rgba(110,70,30,0)'); edge.addColorStop(0.94, 'rgba(110,70,30,0)'); edge.addColorStop(1, 'rgba(110,70,30,0.35)');
  g.fillStyle = edge; g.fillRect(0, 0, w, h);
  g.fillStyle = '#e8d8b0'; g.fillRect(w - 24, h - 24, 24, 24);   // (the corner the scroll's back takes its colour from)
  const M = 96, ink = '#2a1d12', red = '#9a2216', blue = '#28407a', serif = 'Georgia, "Times New Roman", serif';
  g.textAlign = 'center'; g.fillStyle = red; g.font = `bold 64px ${serif}`; g.fillText(T.title, w / 2, 150);
  g.fillStyle = ink; g.font = `italic 30px ${serif}`; wrap(g, T.by, w / 2, 205, w - 2 * M, 38, 'center');
  g.strokeStyle = red; g.lineWidth = 3; g.beginPath(); g.moveTo(M, 270); g.lineTo(w - M, 270); g.stroke();
  let y = 340; g.textAlign = 'left';
  T.lines.forEach((L, i) => {
    if (i === 0) {                                            // (an illuminated initial on the first rule)
      g.fillStyle = blue; g.fillRect(M, y - 52, 84, 84); g.strokeStyle = '#c9a23a'; g.lineWidth = 4; g.strokeRect(M + 4, y - 48, 76, 76);
      g.fillStyle = '#f2e6c8'; g.font = `bold 66px ${serif}`; g.fillText(L.head[0], M + 18, y + 20);
    }
    const x = i === 0 ? M + 100 : M;
    g.fillStyle = red; g.font = `bold ${Math.round(34 * k)}px ${serif}`; const head = i === 0 ? L.head.slice(1) : L.head; g.fillText(head, x, y); const hw = g.measureText(head + ' ').width;
    g.fillStyle = ink; g.font = `${Math.round(33 * k)}px ${serif}`;
    const x2 = i === 0 ? x : M;                                // (beside the initial, every line indented)
    y = wrap(g, L.text, x + hw, y, w - M - x - hw, Math.round(44 * k), 'left', x2, w - M - x2) + Math.round((i === 0 ? 70 : 62) * k);
  });
  g.fillStyle = 'rgba(42,29,18,0.7)'; g.font = `italic 24px ${serif}`; g.textAlign = 'center'; if (T.source) g.fillText(T.source, w / 2, Math.min(h - 40, y + 30));
  return y;
}
/** Words wrapped from (x, y): the first line width w0, the rest from x2 width w2; returns the last line's y. */
function wrap(g, text, x, y, w0, lh, align, x2 = x, w2 = w0) {
  let line = '', lx = x, lw = w0;
  for (const word of text.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > lw && line) { g.fillText(line, lx, y); y += lh; line = word; lx = x2; lw = w2; } else line = t;
  }
  if (line) g.fillText(line, lx, y);
  return y;
}

// ---------------------------------------------------------------- the seats and the table
/** A three-legged wooden stool (Dave, 19 Dec: "For the kitchen and ale house, 3 legged wooden stools will suffice for
 *  chairs"): a round seat 45 cm up, its three legs splayed out, a little worn. Its foot at y = 0. */
export function stoolMesh(h = 0.45) {
  const m = new Mesh(), wood = hex('#80583a'), top = hex('#8d6544');
  lathe(m, [[0.165, h - 0.04], [0.172, h - 0.03], [0.172, h - 0.012], [0.165, h], [0.12, h + 0.003], [0, h + 0.004]], top, 24);
  for (let k = 0; k < 3; k++) {
    const a = (2 * Math.PI * k) / 3 + 0.3, c = Math.cos(a), s = Math.sin(a);
    frustum(m, [0.2 * c, 0, 0.2 * s], [0.016, 0.016], [0.1 * c, h - 0.04, 0.1 * s], [0.02, 0.02], wood);   // (each leg leans in to the seat)
  }
  return m;
}
/** A small table for two (75 cm high), as the alehouse would have: a plank top on a central post and cross feet. */
export function tableMesh(w = 0.8, d = 0.7, h = 0.74) {
  const m = new Mesh(), oak = hex('#6f4b2e'), dark = hex('#5a3c24');
  m.box([-w / 2, h - 0.04, -d / 2], [w / 2, h, d / 2], oak);
  m.box([-0.05, 0.05, -0.05], [0.05, h - 0.04, 0.05], dark);
  m.box([-w / 2 + 0.06, 0, -0.04], [w / 2 - 0.06, 0.06, 0.04], dark); m.box([-0.04, 0, -d / 2 + 0.06], [0.04, 0.06, d / 2 - 0.06], dark);
  return m;
}
/** The same for a cafe (the park's; Dave, 31 Dec): a white top on two black posts with round feet, as the round tables there. */
export function cafeTableMesh(w = 1.2, d = 0.6, h = 0.74) {
  const m = new Mesh(), white = hex('#f2f0ea'), black = hex('#1c1c1e');
  m.box([-w / 2, h - 0.03, -d / 2], [w / 2, h, d / 2], white);
  for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) { lathe(m, [[0.17, 0], [0.17, 0.02], [0.05, 0.045], [0.028, 0.07], [0.028, h - 0.05], [0.09, h - 0.03]], black, 20, x, 0); }
  return m;
}
/** The cafe's chair, its front toward +z, its seat at h (js/buildings.js chairAt, in its colours). */
export function cafeChairMesh(h = 0.45) {
  const m = new Mesh(), black = hex('#1c1c1e'), teal = hex('#2f6f73');
  m.box([-0.22, h - 0.04, -0.22], [0.22, h, 0.22], teal); m.box([-0.22, h, -0.24], [0.22, h + 0.45, -0.2], black);
  for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) m.box([x - 0.02, 0, z - 0.02], [x + 0.02, h - 0.04, z + 0.02], black);
  return m;
}
