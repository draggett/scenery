// The things of the chess activity (chess.act; docs/chess-activity-plan.md), as the workshop will describe them later:
// the board on a small table of its own in the alehouse (60 cm deep, so both players reach across it; Dave, 20 Dec), its 64
// squares, its 32 pieces, and the two places to play from, a three-legged stool on each side (Dave, 19 Dec: "For the
// kitchen and ale house, 3 legged wooden stools will suffice for chairs"). The board's rules box (box.js) answers the script's questions from its shared properties;
// which piece is where is followed through the moves. The set, board, stool and rules scroll are pieces.js's.
//
// Where it goes is the manifest's scenery.table: a building, the board's middle in its frame, the table's height, and
// which way white sits; so the board can move to the alehouse when that is built (Dave, 19 Dec: "Kitchen, then alehouse").

import { primitive, place, PATTERN, HIDDEN, Mesh, hex, multiply } from '../props.js';
import { box, position } from './box.js';
import * as C from './chess-rules.js';
import * as P from './pieces.js';
import { stauntonMesh, stauntonHeight } from './staunton.js';
import { think, bestMove } from './engine.js';
import { poseAt, eyesUp, boardSpot, tipWay } from './players.js';

let LW = null;                          // (lewis.js, with its picture: fetched only where that set is used)
/** The package as a world has set it up (js/activities.js settled): which rules may be chosen, the first of them to begin with. */
export async function configure(manifest) {
  const T = manifest.scenery?.table || {}, first = T.rules?.[0] ?? 'medieval';
  if (!T.pieces || T.pieces === 'lewis') LW ??= await import('./lewis.js');
  return { kinds: { ...kinds, board: { ...kinds.board, props: { ...kinds.board.props, rules: { ...kinds.board.props.rules, start: first } } } } };
}

export const kinds = {
  board: {
    count: 'one',
    props: {
      moves: { type: 'list of text', start: [], seen: 'everyone' },
      rules: { type: 'text', start: 'medieval', seen: 'everyone' },
      white: { type: 'text', start: '', seen: 'everyone', held: true },     // (the players' names: theirs while they are here)
      black: { type: 'text', start: '', seen: 'everyone', held: true },
      draw: { type: 'text', start: '', seen: 'everyone' },                  // (who offers a draw)
      result: { type: 'text', start: '', seen: 'everyone' },                // (a resignation or an agreed draw)
      monk: { type: 'text', start: '', seen: 'everyone', held: true },      // (Brother Anselm's strength when he plays: gentle or strong)
      partner: { type: 'text', fixed: true },                               // (who plays when asked: the manifest's scenery.partner; chess.act, engine.js)
      partnerIs: { type: 'text', fixed: true },
      farewell: { type: 'text', fixed: true },
      choice: { type: 'yes/no', fixed: true },                              // (may the rules be chosen?)
      patron: { type: 'text', start: '', seen: 'everyone', held: true },    // (who asked him to play: his moves are worked out in their page)
      whiteLook: { type: 'number', start: 0, seen: 'everyone' },            // (when white last looked up at black in their own view, by the
      blackLook: { type: 'number', start: 0, seen: 'everyone' }             // server's clock, ms; and black at white: players.js eyesUp)
    },
    points: ['middle'],
    events: ['white taken', 'black taken', 'modern chosen', 'medieval chosen', 'queen made', 'rook made', 'bishop made', 'knight made', 'resigned', 'draw offered', 'draw accepted', 'new game wanted', 'left',
      'gentle monk wanted', 'strong monk wanted', 'monk sent away'],
    rules: box
  },
  square: { count: 'many', plural: 'squares', props: { name: { type: 'text', fixed: true } } },
  piece: { count: 'many', plural: 'pieces', props: { home: { type: 'text', fixed: true } } },
  // the rules scroll on the table: tapped, it unrolls and its words are shown to read (Dave, 19 Dec: "Clicking on the scroll
  // didn't open it, allowing me to read it"); open is each page's own, so one visitor reading doesn't open it for the rest
  scroll: { count: 'one', props: { open: { type: 'yes/no', start: false, seen: 'page' } }, points: [] },
  seat: { count: 'many', plural: 'seats', props: { side: { type: 'text', fixed: true } }, points: ['stand', 'look'] }
};
/** What each visitor has in hand: the piece they chose, and the far square a pawn of theirs waits to be changed on; seen only by them. */
export const figure = { props: { chosen: { type: 'piece', start: null, seen: 'holder' }, onto: { type: 'square', start: null, seen: 'holder' } }, points: [] };
/**
 * The chess player's clips, made in the pose tool (its library's group "Playing chess", CC0; docs/pose-steps.md): each a move
 * from white's stool, or a look over the board. Dave, 21 Dec: "The pose tool has created a suite of clips for chess players,
 * please take a look and use them to improve the chess activity." The times of `grasp` and `release` are the library's own
 * where the server has it (js/ascript/package.js), so a clip changed there is followed here.
 */
const moveClip = (from, to, hand, grasp, release, name) => ({ library: `chess-${name}-${from}-to-${to}`, markers: { grasp, release }, from, to, hand });
export const clips = {
  'pawn a2 to a4': moveClip('a2', 'a4', 'L', 1.9, 2.7, 'pawn'), 'pawn d2 to d4': moveClip('d2', 'd4', 'L', 1.75, 2.5, 'pawn'),
  'pawn e2 to e4': moveClip('e2', 'e4', 'R', 1.7, 2.45, 'pawn'), 'knight b1 to c3': moveClip('b1', 'c3', 'R', 1.7, 2.5, 'knight'),
  'knight g1 to f3': moveClip('g1', 'f3', 'R', 1.65, 2.4, 'knight'), 'bishop f1 to c4': moveClip('f1', 'c4', 'R', 1.75, 2.65, 'bishop'),
  'queen d1 to h5': moveClip('d1', 'h5', 'R', 1.6, 2.75, 'queen'), 'rook a1 to a3': moveClip('a1', 'a3', 'L', 1.9, 2.75, 'rook'),
  'rook h1 to h3': moveClip('h1', 'h3', 'R', 1.65, 2.4, 'rook'), 'study the board': { library: 'chess-study-the-board', markers: {} }
};
const AHEAD = 0.5;                       // (how far before the figure the board's middle was where the clips were made, m)
const PINCH = 0.03;                      // (how high up a piece the fingers take it)
/** The recorded move nearest to one from p to q (squares' places as the player sees them: x to their right, z toward them). */
export function nearestClip(p, q) {
  let best = null, bd = Infinity;
  for (const c of Object.values(clips)) {
    if (!c.from) continue; const a = P.squareAt(C.sqOf(c.from)), b = P.squareAt(C.sqOf(c.to));
    const over = (x) => Math.max(0, c.hand === 'L' ? x : -x);   // (a hand kept from the other side of the board, where it hardly reaches)
    const d = Math.hypot(a[0] - p[0], a[2] - p[2]) + Math.hypot(b[0] - q[0], b[2] - q[2]) + over(p[0]) + over(q[0]); if (d < bd) { bd = d; best = c; }
  }
  return best;
}

const START = C.initial('modern').board;
/** A frame: toW (local → world), toL (back), yaw, floor. */
function frameAt(at, yaw, floor) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { yaw, floor, toW: ([x, y, z]) => [at[0] + c * x + s * z, at[1] + y, at[2] - s * x + c * z], toL: ([X, Y, Z]) => { const dx = X - at[0], dz = Z - at[2]; return [c * dx - s * dz, Y - at[1], s * dx + c * dz]; } };
}
const SCROLL_AT = [-0.42, 0.001, -0.135], SCROLL_YAW = 0.12, SCROLL_MID = [-0.4, 0.02, 0.08];   // (on the table, to white's left)
const CUP = { white: [0.49, 0, 0.16], black: [-0.46, 0, -0.225] };   // (clear of the taken pieces, and of the scroll)
const MARKS = { w: '#f2c14e', b: '#4db8ff' };   // the ring and dots of a chosen piece, by its side
/**
 * The chess table of its own (Dave, 20 Dec: "a 60 cm table in the kitchen and the pose tool"): scenery.table.own [w, d],
 * a table for two 60 cm deep, so that each player, seated, reaches the far side of the board (its far row 48 cm past the
 * table's edge), a three-legged stool on each side, the seat's front edge under the table's. STOOL: the stools' middles
 * from the board's (m); STAND: where a player stands, behind the stool. Pose tool: the same (pose-tool.html CHESS).
 */
export const STOOL = 0.47, STAND = 0.95;
// the pieces: the Lewis-style figures (Dave, 20 Dec), or the abstract set (the manifest's scenery.table.pieces: 'abstract',
// and where the figures' picture can't be had, as in the tests)
const setOf = (ctx) => ctx.manifest.scenery?.table?.pieces || 'lewis', LEWIS_ON = (ctx) => !!LW?.LEWIS_ATLAS && setOf(ctx) === 'lewis';
const ABSTRACT_H = { P: 0.018, Q: 0.04, K: 0.05, B: 0.04, N: 0.038, R: 0.035 };
let H = ABSTRACT_H;   // (each piece's height, for where a tap on it lands and a dot sits on it)
const heights = (ctx) => { const by = LEWIS_ON(ctx) ? LW.lewisHeight : setOf(ctx) === 'staunton' ? stauntonHeight : null; H = by ? Object.fromEntries([...'PQKBNR'].map((t) => [t, by(t)])) : ABSTRACT_H; };

/** The things where the manifest puts them; without the building (another world), no board. */
export function layout(ctx) {
  heights(ctx);
  const T = ctx.manifest.scenery?.table, b = T && ctx.building(T.in);
  if (!b) return null;
  if (!ctx.cacheF) {
    const top = b.at([T.at[0], T.top, T.at[1]]), yaw = b.yaw + ((T.whiteYaw ?? 0) * Math.PI) / 180;
    ctx.cacheF = frameAt(top, yaw, top[1] - T.top);
  }
  const F = ctx.cacheF, down = -T.top, who = ctx.manifest.scenery.partner || {};
  // (nobody walks through the table, where the world says so)
  if (T.solid && !ctx.walled && ctx.model?.nav?.walls) { const [w, d] = T.own.map((v) => v / 2), end = (x) => { const p = F.toW([x, 0, 0]); return [p[0], p[2]]; }; ctx.walled = true; ctx.model.nav.walls.push({ a: end(-w + d), b: end(w - d), r: d, y0: F.floor + 0.05, y1: F.floor + T.top }); }
  const board = ctx.cacheBoard ??= { id: 'board', kind: 'board', name: 'the chess board', frame: F, fixed: { partner: who.name || '', partnerIs: who.is || who.name || '', farewell: who.farewell || 'thanks you for the game', choice: (T.rules?.length ?? 2) > 1 }, pos: F.toW([0, 0.02, 0]), points: { middle: [0, 0.02, 0] },
    target: { pos: F.toW([0, 0.03, 0]), r: 0.26, near: 2.2, label: 'A chess board on a small table' } };
  const chair = T.style === 'cafe' ? 'chair' : 'stool', seats = ctx.cacheSeats ??= ['white', 'black'].map((side) => {
    const sz = side === 'white' ? 1 : -1, at = F.toW([0, down + 0.45, sz * STOOL]);
    // sit: the stool as a seat of the world's (Dave, 21 Dec: "Tapping on an empty stool should make the avatar seat on that
    // stool facing the table"): its middle on the floor, facing the board, the seat 45 cm up, the table's edge 17 cm ahead
    return { id: `seat-${side}`, kind: 'seat', side, name: `the ${side} ${chair}`, frame: F, fixed: { side }, pos: at, points: { stand: [0, down, sz * STAND], look: [0, 0, sz * 0.17] },
      sit: { at: F.toW([0, down, sz * STOOL]), yaw: F.yaw + (sz > 0 ? Math.PI : 0), h: 0.45, front: 0.16, table: STOOL - (T.own ? T.own[1] / 2 : 0.3), look: F.toW([0, 0, sz * 0.16]), wide: [-0.22, 0.22].map((x) => F.toW([x, 0.02, sz * 0.21])), label: `the ${side} ${chair} at the chess board` },
      target: { pos: at, r: 0.22, near: 0, label: `The ${chair} on ${side}'s side`, verb: `Play ${side}` } };
  });
  const pieces = ctx.cachePieces ??= START.flatMap((p, s) => (p ? [{ id: `pc-${C.sqName(s)}`, kind: 'piece', name: p, frame: F, fixed: { home: C.sqName(s) }, pos: F.toW(P.squareAt(s)) }] : []));
  // the squares: a tap lands on a piece's middle where one stands, so the piece is what is aimed at
  const g = game(ctx), key = g.key;
  if (ctx.cacheKey !== key) {
    ctx.cacheKey = key;
    ctx.cacheSquares = Array.from({ length: 64 }, (_, s) => {
      const p = g.st.board[s], q = P.squareAt(s), h = p ? H[p[1]] * 0.6 : 0.002;
      return { id: `sq-${C.sqName(s)}`, kind: 'square', name: C.sqName(s), frame: F, fixed: { name: C.sqName(s) }, pos: F.toW(q),
        target: { pos: F.toW([q[0], q[1] + h, q[2]]), r: 0.027, fine: true, near: 0, label: p ? `the ${C.nameOf(p[1], g.st.opts)} on ${C.sqName(s)}` : C.sqName(s) } };
    });
  }
  const scroll = T.scroll === false ? null : ctx.cacheScroll ??= { id: 'scroll', kind: 'scroll', name: 'the rules scroll', frame: F, pos: F.toW(SCROLL_MID),
    target: { pos: F.toW(SCROLL_MID), r: 0.17, near: 0, label: 'The rules, written on a scroll', verb: 'Read the rules' } };
  return { things: [board, ...seats, ...(scroll ? [scroll] : []), ...ctx.cacheSquares, ...pieces], board, scroll, F };
}
/** The game now, from the board's shared moves and rules. */
function game(ctx) {
  const B = ctx.cacheBoard, moves = (B && ctx.host?.prop(B, 'moves')) || [], rules = (B && ctx.host?.prop(B, 'rules')) || 'medieval';
  const g = position(moves, rules);
  g.key ??= `${rules}|${moves.join(' ')}`;
  return g;
}

const PIECES = START.flatMap((p, s) => (p ? [{ p, s }] : []));
export function props(ctx, L) {
  const F = L.F, lights = ctx.lights(F.toW([0, 0, 0])), pal = ctx.manifest.scenery.table.palette || 'red', out = [];
  out.push(primitive(ctx.propId('board'), P.boardMesh(), { matrix: place(F.toW([0, 0, 0]), F.yaw), pattern: PATTERN.plain, lights }));
  const T = ctx.manifest.scenery.table;
  if (T.own) out.push(primitive(ctx.propId('table'), (T.style === 'cafe' ? P.cafeTableMesh : P.tableMesh)(T.own[0], T.own[1], T.top), { matrix: place(F.toW([0, -T.top, 0]), F.yaw), pattern: T.style === 'cafe' ? PATTERN.plain : PATTERN.wood, lights }));
  if (T.style === 'cafe') for (const [k, z, turn] of [['stool', STOOL + 0.06, Math.PI], ['stool2', -STOOL - 0.06, 0]]) out.push(primitive(ctx.propId(k), P.cafeChairMesh(), { matrix: place(F.toW([0, -T.top, z]), F.yaw + turn), pattern: PATTERN.plain, lights }));
  else for (const [k, z, turn] of [['stool', STOOL, 0.4], ['stool2', -STOOL, -0.5]]) out.push(primitive(ctx.propId(k), P.stoolMesh(), { matrix: place(F.toW([0, -T.top, z]), F.yaw + turn), pattern: PATTERN.wood, lights }));
  const mesh = {}, lewis = LEWIS_ON(ctx), make = lewis ? LW.lewisMesh : setOf(ctx) === 'staunton' ? stauntonMesh : P.pieceMesh, image = (side) => (lewis ? LW.lewisAtlas(side) : null);
  for (const { p } of PIECES) mesh[p] ??= make(p[1], p[0], pal);
  for (const c of ['w', 'b']) mesh[`${c}Q`] ??= make('Q', c, pal);
  PIECES.forEach(({ p, s }) => {
    out.push(primitive(ctx.propId(`pc-${C.sqName(s)}`), mesh[p], { matrix: HIDDEN, pattern: PATTERN.plain, lights, twoSided: !lewis, image: image(p[0]) }));
    if (p[1] === 'P') out.push(primitive(ctx.propId(`pq-${C.sqName(s)}`), mesh[`${p[0]}Q`], { matrix: HIDDEN, pattern: PATTERN.plain, lights, twoSided: !lewis, image: image(p[0]) }));   // (a pawn made a fers, or a queen)
  });
  // (one rook, bishop and knight a side to spare, for a pawn made one with none of them taken)
  if (T.rules?.includes('modern')) for (const c of ['w', 'b']) for (const t of ['R', 'B', 'N']) out.push(primitive(ctx.propId(`spare-${c}${t}`), mesh[c + t], { matrix: HIDDEN, pattern: PATTERN.plain, lights, twoSided: !lewis, image: image(c) }));
  // where the chosen piece may go: a ring round it and a dot on each square
  // (gold for white's pieces, blue for black's; Dave, 21 Dec: "perhaps use different colour for each side")
  for (const [side, tint] of Object.entries(MARKS)) {
    const ring = new Mesh(), dot = new Mesh(), gold = hex(tint), n = 20;
    for (let k = 0; k < n; k++) {
      const a0 = (2 * Math.PI * k) / n, a1 = (2 * Math.PI * (k + 1)) / n, R0 = 0.021, R1 = 0.025;
      ring.quad([R0 * Math.cos(a0), 0, R0 * Math.sin(a0)], [R0 * Math.cos(a1), 0, R0 * Math.sin(a1)], [R1 * Math.cos(a1), 0, R1 * Math.sin(a1)], [R1 * Math.cos(a0), 0, R1 * Math.sin(a0)], gold);
      dot.tri([0, 0, 0], [0.007 * Math.cos(a1), 0, 0.007 * Math.sin(a1)], [0.007 * Math.cos(a0), 0, 0.007 * Math.sin(a0)], gold);
    }
    out.push(primitive(ctx.propId(`ring-${side}`), ring, { matrix: HIDDEN, pattern: PATTERN.plain, twoSided: true }));
    for (let i = 0; i < 28; i++) out.push(primitive(ctx.propId(`dot-${side}${i}`), dot, { matrix: HIDDEN, pattern: PATTERN.plain, twoSided: true }));
  }
  // the rules scroll, lying half open on the table beside the board (the medieval rules; rolled up for the modern)
  ctx.drawn = ''; ctx.spares = {}; if (!L.scroll) return out;
  const parts = P.scrollParts(), sheet = P.paintScroll(document.createElement('canvas'), 'medieval');
  parts.strips.forEach((m, i) => out.push(primitive(ctx.propId(`strip:${i}`), m, { matrix: HIDDEN, image: sheet, pattern: PATTERN.plain, lights })));
  for (const [k, m] of [['top', parts.roller], ['bottom', parts.roller], ['topKnobs', parts.knobs], ['bottomKnobs', parts.knobs]]) out.push(primitive(ctx.propId(`scroll:${k}`), m, { matrix: HIDDEN, pattern: PATTERN.wood, lights, twoSided: true }));
  return out;
}

/** Each frame, if anything changed: the pieces on their squares (taken ones beside the board), the chosen piece's squares. */
export function draw(ctx, L, view, dt = 0.016) {
  const g = game(ctx), me = view.me(), chosen = view.prop(me, 'chosen'), F = L.F;
  for (const t of L.things) if (t.kind === 'seat') ctx.sitter?.(t)?.restSeated(`made_${clips['study the board'].library}`);   // (hands on the thighs, not on the board)
  const moving = pieces(ctx, L, view, g);
  if (!moving) study(ctx, L, view, g);
  players(ctx, L, view, moving);
  resigned(ctx, L, view, g, moving);
  if (L.scroll) drawScroll(ctx, L, view, g, dt);
  monkPlays(ctx, L, view, g);
  monkFigure(ctx, L, view);
  // the chosen piece: a ring, and a dot where it may go
  const key = `${g.key}|${chosen?.id ?? ''}`;
  if (ctx.drawn === key) return;
  ctx.drawn = key;
  const at = (q, y = 0) => F.toW([q[0], q[1] + y, q[2]]);
  const from = chosen ? g.at.indexOf(chosen.fixed?.home ?? view.prop(chosen, 'home')) : -1;
  const side = from >= 0 ? g.st.board[from]?.[0] : null;   // (either side's, whoever's move it is)
  const to = side ? C.reach(g.st, from) : [];
  for (const c of Object.keys(MARKS)) {
    const mine = c === side;
    ctx.draw(`ring-${c}`, mine ? place(at(P.squareAt(from), 0.0015), F.yaw) : HIDDEN);
    for (let i = 0; i < 28; i++) ctx.draw(`dot-${c}${i}`, mine && i < to.length ? place(at(P.squareAt(to[i]), 0.0015 + (g.st.board[to[i]] ? H[g.st.board[to[i]][1]] + 0.004 : 0)), F.yaw) : HIDDEN);
  }
}

/** Where each piece is in game g: its home → { p: [x, y, z] in the board's frame, turn, q: a pawn made a fers }. */
function places(g) {
  const out = new Map(), takenBy = { w: 0, b: 0 };
  for (const { p, s } of PIECES) {
    const home = C.sqName(s), where = g.at.indexOf(home), turn = p[0] === 'w' ? Math.PI : 0;
    if (where >= 0) { out.set(home, { p: P.squareAt(where), turn, q: p[1] === 'P' && g.st.board[where]?.[1] !== 'P' ? g.st.board[where]?.[1] ?? '' : '' }); continue; }
    // taken: in a row beside the board, on the side of the player who took it
    const i = takenBy[p[0]]++, side = p[0] === 'w' ? -1 : 1;
    out.set(home, { p: [4 * P.SQUARE + P.BORDER + 0.04 + (i % 4) * 0.04, 0, side * (0.04 + Math.floor(i / 4) * 0.045)], turn, q: '' });
  }
  return out;
}
const smooth = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const mix = (a, b, u) => a.map((v, k) => v + (b[k] - v) * u);
const GLIDE = 0.8, ASIDE = 0.5;          // (s: a piece moved by nobody's hand; a taken piece put beside the board)
/**
 * The pieces, each frame. The board's shared moves say where they are; a move just made is shown being made: whoever sits on
 * the mover's stool (in every page: me, another visitor, the monk) plays the clip nearest to it, brought to its squares
 * (js/avatar.js startSeated), and the piece goes with their fingers from `grasp` to `release`; a taken one is put aside just
 * before. With nobody there it slides across by itself. One move at a time; far behind (a page just joined, or hidden for a while),
 * the pieces are put where they are. Returns true while a move is being shown.
 */
function pieces(ctx, L, view, g) {
  const now = performance.now() / 1000, put = (home, q) => {
    const m = place(L.F.toW(q.p), L.F.yaw + q.turn); if (home[1] !== '2' && home[1] !== '7') { ctx.draw(`pc-${home}`, m); return; }
    // (a pawn: itself, a queen or fers, or the spare rook, bishop or knight of its side)
    const S = (ctx.spares ??= {}), want = 'RBN'.includes(q.q || '-') ? `spare-${home[1] === '2' ? 'w' : 'b'}${q.q}` : '', mine = want && (S[want] ?? home) === home;
    for (const k in S) if (S[k] === home && k !== want) { ctx.draw(k, HIDDEN); delete S[k]; }
    if (mine) { S[want] = home; ctx.draw(want, m); }
    ctx.draw(`pq-${home}`, q.q === 'Q' ? m : HIDDEN); ctx.draw(`pc-${home}`, q.q === 'Q' || mine ? HIDDEN : m);
  };
  let A = ctx.moving;
  if (!A) {
    if (ctx.shownKey === g.key) return false;
    const was = ctx.shown, n = was?.moves.length ?? 0, since = ctx.sinceOf?.(L.board, 'moves');
    const next = was && was.st.opts.set === g.st.opts.set && g.moves.length > n && g.moves.length <= n + 2 && was.moves.every((m, i) => m === g.moves[i]) && (since == null || ctx.now() - since < 12000);
    if (!next) { ctx.shown = g; ctx.shownKey = g.key; for (const [home, q] of places(g)) put(home, q); return false; }
    A = ctx.moving = begin(ctx, L, view, was, position(g.moves.slice(0, n + 1), view.prop(L.board, 'rules')));
    if (!A) { ctx.shown = null; return false; }
  }
  if (!A.ready) return true;                              // (the clip on its way)
  let t = now - A.t0;
  if (A.av && A.av.action !== A.action && t < A.release) { A.av = null; A.lost = now; A.release = t + GLIDE; A.fromNow = A.at; }   // (they got up, or left, meanwhile: it slides on)
  for (const [home, q] of A.a) {
    const z = A.b.get(home), mover = home === A.home; if (!mover && q.p.every((v, k) => Math.abs(v - z.p[k]) < 1e-6) && q.q === z.q) continue;
    if (mover && t < A.release) {
      let p = q.p;
      if (A.fromNow) p = mix(A.fromNow, A.to, smooth((t - (A.release - GLIDE)) / GLIDE));
      else if (t >= A.grasp) {
        const u = smooth((t - A.grasp) / (A.release - A.grasp)), h = A.av?.pinchWorld(A.hand), f = h && L.F.toL(h);
        if (f) {
          f[1] -= PINCH; A.off ??= f.map((v, k) => v - q.p[k]);        // (as it was taken, and coming onto the middle of its square as it is let go)
          p = f.map((v, k) => v - A.off[k] * (1 - u)); p = mix(p, A.to, smooth((t - (A.release - 0.2)) / 0.2));
        } else { p = mix(q.p, A.to, u); p[1] += 4 * u * (1 - u) * A.lift; }
        p[1] = Math.max(p[1], P.TOP);
      }
      A.at = p; put(home, { ...q, p });
    } else {
      // a piece taken, the rook of a castling, a pawn made a fers: moved over by itself
      const t0 = mover || !A.taken.has(home) ? A.release : A.release - ASIDE - 0.1, from = mover ? { ...q, p: A.to } : q, u = smooth((t - t0) / ASIDE), p = mix(from.p, z.p, u);
      p[1] += 4 * u * (1 - u) * (Math.hypot(z.p[0] - from.p[0], z.p[2] - from.p[2]) > 0.01 ? 0.1 : 0);
      put(home, { ...z, p, q: t < A.release ? q.q : z.q });
    }
  }
  if (t < A.release + ASIDE + 0.05) return true;
  if (A.av && A.av.action === A.action) return true;      // (their hand on its way back)
  ctx.shown = A.g; ctx.shownKey = A.g.key; ctx.moving = null; ctx.stirred = ctx.now();
  for (const [home, q] of A.b) put(home, q);
  return true;
}
/** A move about to be shown: from game g0 to g1, by whoever sits on the mover's stool. */
function begin(ctx, L, view, g0, g1) {
  const m = C.find(g0.st, g1.moves.at(-1)); if (!m) return null;
  const side = g0.st.turn, a = places(g0), b = places(g1), from = P.squareAt(m.from), to = P.squareAt(m.to), home = g0.at[m.from];
  // how high it must go: over what stands within 3 cm of its way (a piece taken is gone by then)
  let lift = 0.02; const L2 = (to[0] - from[0]) ** 2 + (to[2] - from[2]) ** 2 || 1;
  g0.st.board.forEach((p, s) => {
    if (!p || s === m.from || s === m.to) return; const q = P.squareAt(s), u = ((q[0] - from[0]) * (to[0] - from[0]) + (q[2] - from[2]) * (to[2] - from[2])) / L2;
    if (u > 0 && u < 1 && Math.hypot(from[0] + u * (to[0] - from[0]) - q[0], from[2] + u * (to[2] - from[2]) - q[2]) < 0.04) lift = Math.max(lift, H[p[1]] + 0.01);
  });
  const A = { a, b, g: g1, home, to, lift, taken: new Set(g1.taken), av: null, hand: 'R', t0: performance.now() / 1000, grasp: 0, release: GLIDE, ready: true };
  const own = side === 'w' ? 'white' : 'black', seats = L.things.filter((t) => t.kind === 'seat'), seat = seats.find((t) => t.side === own);
  let av = ctx.sitter?.(seat), sat = seat;
  if (!av && view.prop(L.board, 'white') === view.prop(L.board, 'black')) { sat = seats.find((t) => t !== seat); av = ctx.sitter?.(sat); }   // (playing both sides, from one stool)
  if (!av || (av.action && (!av.action.seated || av.action.move))) return A;
  // from their side of the board: the recorded move nearest to this one
  const k = sat.side === 'white' ? 1 : -1, see = (q) => [k * q[0], 0, k * q[2]], c = nearestClip(see(from), see(to)), W = (q) => L.F.toW([q[0], q[1] + PINCH, q[2]]);
  A.ready = false;
  av.endSeated().then(() => av.startSeated({ clip: `made_${c.library}`, ahead: AHEAD }, L.F.toW([0, 0, 0]), { hand: c.hand, grasp: c.markers.grasp, release: c.markers.release, from: W(from), to: W(to), lift })).then((secs) => {
    if (secs) Object.assign(A, { av, action: av.action, hand: c.hand, grasp: c.markers.grasp, release: c.markers.release });
  }).catch((e) => console.warn('chess: a clip', e)).finally(() => { A.t0 = A.av ? A.action.t0 : performance.now() / 1000; A.ready = true; });
  return A;
}
/** Between moves the players look the board over, now and then: whoever is to move after 20 s, then the other, and so on. */
const STUDY = 20000;
function study(ctx, L, view, g) {
  if (view.prop(L.board, 'outcome')) return;
  ctx.stirred ??= ctx.now(); const k = Math.floor((ctx.now() - ctx.stirred) / STUDY); if (k === (ctx.studied ?? 0)) return;
  ctx.studied = k; if (k < 1) return;
  const side = (g.st.turn === 'w') === (k % 2 === 1) ? 'white' : 'black', av = ctx.sitter?.(L.things.find((t) => t.kind === 'seat' && t.side === side));
  if (av && !av.action && av.lapped && !av.finger?.t && !(performance.now() - (av.cupNear ?? -1e9) < 600)) av.startSeated({ clip: `made_${clips['study the board'].library}`, ahead: AHEAD }, L.F.toW([0, 0, 0])).catch((e) => console.warn('chess: a clip', e));
}

/** The players' ways between moves (players.js): how they sit, and where they look. */
function players(ctx, L, view, moving) {
  const now = ctx.now(), B = L.board, F = L.F, T = ctx.manifest.scenery.table, since = ctx.sinceOf?.(B, 'moves') ?? null, eyes = ctx.eyes?.();
  const at = {}; for (const t of L.things) if (t.kind === 'seat') at[t.side] = ctx.sitter?.(t) ?? null;
  // a drink they have brought: to the right of the board, their hand off it but for a sip (js/ascript/plain-objects.js; Dave, 30 Dec: "so her right hand is free to move chess pieces")
  if (T.own) for (const side of ['white', 'black']) if (at[side]) at[side].cupAt = { at: F.toW(CUP[side]), seen: performance.now() };
  const looked = { white: view.prop(B, 'whiteLook') || 0, black: view.prop(B, 'blackLook') || 0 }, over = !!view.prop(B, 'outcome');
  for (const side of ['white', 'black']) {
    const av = at[side], them = at[side === 'white' ? 'black' : 'white']; if (!av?.waitPose) continue;
    // (in my own view, my hands stay in my lap: a fist against my cheek would be before my eyes; the others see it)
    const own = !!eyes && eyes.av === av;
    if (T.own) av.waitPose(own || over || performance.now() - (av.cupNear ?? -1e9) < 600 ? 'lap' : poseAt(side, since, now), F.toW([0, 0, 0]), T.own[1] / 2, 4 * P.SQUARE + P.BORDER);
    av.gazeAt(them && !moving && eyesUp(side, now, looked) ? them.headWorld() : F.toW(boardSpot(side, now)));
    // my looking up at them, told to the others (at most every 6 s), so that in every page I look up and they look back
    if (own && them) {
      const h = them.headWorld(), d = h.map((v, k) => v - eyes.pos[k]), l = Math.hypot(...d), on = (d[0] * eyes.dir[0] + d[1] * eyes.dir[1] + d[2] * eyes.dir[2]) / l > 0.978;   // (within 12 degrees)
      ctx.lookOn = on ? ctx.lookOn ?? now : null;
      if (on && now - ctx.lookOn > 250 && now - Math.max(looked[side], ctx.lookSaid ?? 0) > 6000) { ctx.lookSaid = now; ctx.host.setProp(B, `${side}Look`, now); }
    }
  }
}
/**
 * Resigning (Dave, 22 Dec: "On resign, tip the king over with one finger"): whoever sits on the resigner's stool puts a finger to
 * their king, near its top, and pushes; past its balance it falls the rest by itself, and lies there (or leans on its neighbour, with
 * no room to fall) until the next game. With nobody there it goes over by itself; a page that comes later finds it lying.
 */
const PUSH = { up: 1.7, hold: 0.25, push: 0.7, fall: 0.35, total: 4.2 };
function resigned(ctx, L, view, g, moving) {
  const B = L.board, r = /^(white|black) resigns/.exec(view.prop(B, 'result') || '')?.[1] ?? '', since = r ? ctx.sinceOf?.(B, 'result') : null, key = r && `${r}|${since}`;
  if (ctx.tip && ctx.tip.key !== key) { if (ctx.tip.finger) ctx.tip.finger.over = true; ctx.tip = null; ctx.shown = null; ctx.shownKey = null; }   // (a new game: stood up again)
  if (!r || moving || ctx.shownKey !== g.key) return;
  const now = performance.now() / 1000;
  if (!ctx.tip) {
    const c = r[0], home = c === 'w' ? 'e1' : 'e8', sq = g.at.indexOf(home); if (sq < 0) return;
    const k = P.squareAt(sq), foot = 0.0175, tall = H.K, others = []; g.st.board.forEach((p, s) => { if (p && s !== sq) { const q = P.squareAt(s); others.push({ x: q[0], z: q[2], h: H[p[1]] }); } });
    const sign = c === 'w' ? 1 : -1, way = tipWay([k[0], k[2]], others, sign, foot, tall);
    const A = ctx.tip = { key, home, k, foot, tall, turn: c === 'w' ? Math.PI : 0, ...way, t0: now, finger: null, drawn: -1 };
    if (since != null && ctx.now() - since > 12000) A.t0 = -1e6;
    else {
      const seats = L.things.filter((t) => t.kind === 'seat'); let av = ctx.sitter?.(seats.find((t) => t.side === r));
      if (!av && view.prop(B, 'white') === view.prop(B, 'black')) av = ctx.sitter?.(seats.find((t) => t.side !== r));   // (playing both sides, from one stool)
      if (av?.fingerTo) {
        if (ctx.eyes?.()?.av === av) ctx.aside?.((PUSH.total + 1.2) * 1000);   // (in my own view the card is over my king)
        // the finger behind the king's head, coming down to it from above; it follows it over, then lets it go
        const u = A.d, back = -(foot * 0.55 + 0.007), high = tall * 0.86, along = (th, b, y) => { const x = b + foot; return [Math.cos(th) * x + Math.sin(th) * y - foot, Math.max(0, -Math.sin(th) * x + Math.cos(th) * y)]; };
        // (th turns the king about its foot's far edge: along the push, x from that edge, and up, y)
        const tipAt = (t) => {
          const away = t < PUSH.up ? 1 - smooth((t - PUSH.up + 0.5) / 0.5) : 0, gone = smooth((t - PUSH.up - PUSH.hold - PUSH.push) / 0.5);
          const [x, y] = along(Math.min(angleAt(A, t), A.lean), back, high);
          return L.F.toW([k[0] + u[0] * (x - 0.03 * away - 0.02 * gone), k[1] + y + 0.045 * away + 0.05 * gone, k[2] + u[1] * (x - 0.03 * away - 0.02 * gone)]);
        };
        A.lean = Math.min(A.angle, 0.42);
        const o = L.F.toW([0, 0, 0]), dw = L.F.toW([u[0], 0, u[1]]).map((v, i) => v - o[i]), m = L.F.toW([0, 0, -sign]).map((v, i) => v - o[i]);
        A.finger = av.fingerTo({ hand: A.hand, up: PUSH.up, down: PUSH.up + PUSH.hold + PUSH.push + 0.45, total: PUSH.total, tip: tipAt, toward: [dw[0] * 0.45 + m[0] * 0.75, -0.55, dw[2] * 0.45 + m[2] * 0.75] });
      }
    }
    A.lean ??= Math.min(A.angle, 0.42);
  }
  const A = ctx.tip; if (A.drawn === A.angle) return;
  let t;
  if (A.finger) { if (A.finger.t != null) t = A.finger.t; else if (A.finger.over) { A.finger = null; A.t0 = now; t = PUSH.up; } else return; if (A.finger?.over) t = 99; }
  else t = now - A.t0 + PUSH.up;
  const th = angleAt(A, t); if (th === A.drawn) return; A.drawn = th;
  // turned by th about the foot's edge on the side it falls to
  const c = Math.cos(L.F.yaw), s = Math.sin(L.F.yaw), [x, z] = A.d, d = [c * x + s * z, -s * x + c * z], ax = [d[1], 0, -d[0]], e = L.F.toW([A.k[0] + x * A.foot, A.k[1], A.k[2] + z * A.foot]);
  ctx.draw(`pc-${A.home}`, multiply(aboutLine(e, ax, th), place(L.F.toW(A.k), L.F.yaw + A.turn)));
}
/** How far over the king is, t s into the resigner's movement: pushed slowly, then falling. */
function angleAt(A, t) {
  const a = t - PUSH.up - PUSH.hold, lean = A.lean ?? Math.min(A.angle, 0.42); if (a <= 0) return 0;
  if (a < PUSH.push) return lean * (a / PUSH.push) ** 1.5;
  const f = Math.min(1, (a - PUSH.push) / PUSH.fall); return lean + (A.angle - lean) * f * (0.4 + 0.6 * f);
}
/** A turn by a (radians) about the level line through p along the unit vector u: a matrix, column by column. */
function aboutLine(p, [x, , z], a) {
  const c = Math.cos(a), s = Math.sin(a), k = 1 - c, R = [c + x * x * k, z * s, x * z * k, 0, -z * s, c, x * s, 0, x * z * k, -x * s, c + z * z * k, 0];
  return new Float32Array([...R, p[0] - (R[0] * p[0] + R[4] * p[1] + R[8] * p[2]), p[1] - (R[1] * p[0] + R[5] * p[1] + R[9] * p[2]), p[2] - (R[2] * p[0] + R[6] * p[1] + R[10] * p[2]), 1]);
}

/** The scroll: lying half open (rolled up under modern rules), or unrolled while I read it, its words beside the view. */
function drawScroll(ctx, L, view, g, dt) {
  let open = view.prop(L.scroll, 'open') === true;
  const me = ctx.me(), mid = L.scroll.pos;
  if (open && (!me || Math.hypot(me[0] - mid[0], me[2] - mid[2]) > 6)) { ctx.host.setProp(L.scroll, 'open', false); open = false; }   // (walked off: put down)
  const rest = g.st.opts.set === 'medieval' ? 0.62 : 0, want = open ? 1 : rest;
  const u0 = ctx.scrollU ?? rest, u = Math.abs(want - u0) < 0.005 ? want : u0 + Math.sign(want - u0) * Math.min(Math.abs(want - u0), dt / 1.4);   // (about 1.4 s end to end)
  if (u !== ctx.scrollU) {
    ctx.scrollU = u;
    const S = P.scrollPlace(place(L.F.toW(SCROLL_AT), L.F.yaw + SCROLL_YAW), u, multiply);
    for (const [k, m] of Object.entries(S)) ctx.draw(k.startsWith('strip:') ? k : `scroll:${k}`, m || HIDDEN);
  }
  reading(ctx, L, open, g);
}
/** The scroll's words, to read: a parchment panel at the side of the view while it is open, with a button to roll it up. */
function reading(ctx, L, open, g) {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  let el = document.getElementById('chess-scroll');
  if (!open) { if (el) el.style.display = 'none'; return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'chess-scroll'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'The rules of chess');
    el.style.cssText = 'position:fixed;right:16px;top:70px;bottom:150px;width:min(400px,40vw);overflow:auto;z-index:31;background:#ead9b0;color:#2a1d12;'
      + 'font:15px/1.45 Georgia,"Times New Roman",serif;padding:18px 22px 16px;border-radius:6px;box-shadow:0 6px 24px rgba(0,0,0,.5);border:1px solid #b89a63';
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    document.body.append(el);
  }
  el.style.display = 'block';
  const set = g.st.opts.set;
  if (el.dataset.set === set) { el.onclose = () => ctx.host.setProp(L.scroll, 'open', false); return; }
  el.dataset.set = set;
  const T = P.scrollText('medieval'), esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  el.innerHTML = `<button type="button" aria-label="Roll up the scroll" style="float:right;margin:-6px -10px 0 8px;background:#7a2b1c;color:#fff;border:0;border-radius:5px;padding:4px 10px;cursor:pointer;font:13px system-ui">Roll it up</button>`
    + `<h2 style="margin:0 0 2px;color:#9a2216;text-align:center;font-size:22px">${esc(T.title)}</h2><div style="text-align:center;font-style:italic;margin-bottom:10px">${esc(T.by)}</div>`
    + (set === 'modern' ? '<p style="background:#d8c08a;padding:6px 8px;border-radius:4px;margin:0 0 10px">This game is being played by the modern rules: the queen and the bishop go as far as the way is clear, a pawn may step two at first, and a king may castle. The queen was the old game’s Fers, given her long move about 1475–1500. The scroll gives the old rules, should the next game be played by them.</p>' : '')
    + T.lines.map((l) => `<p style="margin:0 0 9px"><b style="color:#9a2216">${esc(l.head)}</b> ${esc(l.text)}</p>`).join('')
    + `<div style="font-style:italic;font-size:12.5px;opacity:.8;margin-top:10px">${esc(T.source)}</div>`;
  el.querySelector('button').onclick = (e) => { e.stopPropagation(); el.onclose?.(); };
  el.onclose = () => ctx.host.setProp(L.scroll, 'open', false);
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** The board's card: how the game stands, and what I can do (each button one of the board's events, by me). */
/**
 * Brother Anselm at the board (Dave, 20 Dec: "start on the computer opponent"): in the page of the visitor who asked him to
 * play (the patron), when it is his side's move, engine.js works out his move off the page's thread and, after a pause as
 * if he thinks, it goes into the board's shared moves as a player's would; every page sees it the same way. Offered a
 * draw, he takes it when the game is level or going against him. If the patron leaves, his side, strength and patron go
 * with them (held properties), and he goes back to his prayers.
 */
/** The monk himself, on the stool at his side of the table (standing behind it if someone sits there) and looking down at the
 * board, in every page while he plays. */
function monkFigure(ctx, L, view) {
  const B = L.board, MONK = view.prop(B, 'partner'), side = !MONK ? '' : view.prop(B, 'white') === MONK ? 'white' : view.prop(B, 'black') === MONK ? 'black' : '';
  const seat = side && L.things.find((t) => t.kind === 'seat' && t.fixed.side === side);
  const sits = !!seat?.sit && ((ctx.monkFig || '') === `${side} sitting` || !ctx.sitter?.(seat)), key = side && `${side} ${sits ? 'sitting' : 'standing'}`;   // (he sits once whoever was there has got up)
  if (ctx.monkFig === key) return;
  ctx.monkFig = key;
  if (!side) { ctx.figure?.('monk', null); return; }
  const pos = L.F.toW(seat.points.stand), at = B.pos;
  ctx.figure?.('monk', { body: ctx.manifest.scenery.partner.body, pos, yaw: Math.atan2(at[0] - pos[0], at[2] - pos[2]), look: sits ? null : at, seat: sits ? seat : null });
}
function monkPlays(ctx, L, view, g) {
  const B = L.board, H = ctx.host, me = view.me().name, MONK = view.prop(B, 'partner');
  if (!view.prop(B, 'monk') || view.prop(B, 'patron') !== me) return;
  const side = view.prop(B, 'white') === MONK ? 'w' : view.prop(B, 'black') === MONK ? 'b' : null;
  if (!side || view.prop(B, 'outcome')) return;
  const moves = view.prop(B, 'moves') || [], rules = view.prop(B, 'rules'), key = `${rules}|${moves.join(' ')}`;
  const draw = view.prop(B, 'draw');
  if (draw && draw !== MONK && ctx.monkDraw !== `${key}|${draw}`) {
    ctx.monkDraw = `${key}|${draw}`;
    const r = bestMove(moves, rules, { level: 'strong', ms: 300 }), mine = r ? (g.st.turn === side ? r.score : -r.score) : 0;
    if (mine <= 30) { H.setProp(B, 'result', 'drawn by agreement'); H.setProp(B, 'draw', ''); ctx.say(`${MONK} accepts the draw`); }
    else { H.setProp(B, 'draw', ''); ctx.say(`${MONK} declines the draw, and plays on`); }
    return;
  }
  if (g.st.turn !== side) { ctx.monkOn = null; return; }
  if (ctx.monkOn === key) return;
  ctx.monkOn = key;
  const level = view.prop(B, 'monk'), t0 = Date.now();
  think(moves, rules, { level }).then(async (r) => {
    if (!r || r.error) { if (r?.error) console.warn('the monk', r.error); return; }
    await new Promise((ok) => setTimeout(ok, Math.max(0, (ctx.monkPause ?? 1400 + Math.random() * 1600) - (Date.now() - t0))));   // (as if he thinks)
    while (ctx.moving) await new Promise((ok) => setTimeout(ok, 200));   // (the move before his is seen first, their hand back)
    const now = H.prop(B, 'moves') || [];
    if (now.join(' ') !== moves.join(' ') || H.prop(B, 'rules') !== rules || H.prop(B, 'outcome') || H.prop(B, 'monk') !== level) { ctx.monkOn = null; return; }
    const st = C.replay(rules, moves), m = C.find(st, r.move), san = m ? C.san(st, m) : r.move;
    const why = await H.setProp(B, 'moves', [...moves, r.move]);
    if (why) { ctx.monkOn = null; return; }
    if (H.prop(B, 'draw')) H.setProp(B, 'draw', '');
    ctx.say(`${MONK} plays ${san}`);
  });
}

export function card(view, thing) {
  if (thing.kind !== 'board') return null;
  const B = thing, MONK = view.prop(B, 'partner'), isA = view.prop(B, 'partnerIs'), me = view.me().name, w = view.prop(B, 'white'), b = view.prop(B, 'black'), rules = view.prop(B, 'rules');
  const out = view.prop(B, 'outcome'), moves = view.prop(B, 'moves') || [], draw = view.prop(B, 'draw'), mine = w === me || b === me;
  if (view.prop(view.me(), 'onto') && !view.prop(B, 'outcome')) return { text: 'Your pawn has reached the far end. What does it become?', buttons: ['queen', 'rook', 'bishop', 'knight'].map((k) => ({ label: `A ${k}`, event: `${k} made` })) };
  const rulesName = rules === 'medieval' ? 'Alfonso\'s medieval rules' : 'modern rules';
  const monk = view.prop(B, 'monk'), monkSide = !MONK ? '' : w === MONK ? 'white' : b === MONK ? 'black' : '', thinking = monkSide && !out && view.prop(B, 'turn') === monkSide;
  const who = (n) => (n === MONK ? `${MONK} (${isA === MONK ? '' : `${isA}, `}${monk === 'strong' ? 'at his best' : 'gently'})` : n || 'nobody');
  const text = `Chess, by ${rulesName}. White: ${who(w)}; black: ${who(b)}. ${out ? `${cap(out)}.` : `${moves.length ? cap(view.prop(B, 'turn')) : `Not begun: ${view.prop(B, 'turn')}`} to move.`}${thinking ? ` ${MONK} is thinking.` : ''}${draw && !out ? ` ${draw === me ? 'You offer' : `${draw} offers`} a draw.` : ''}`;
  const buttons = [];
  // the monk, to play the free side for a visitor who plays the other
  const free = !w ? 'white' : !b ? 'black' : '';
  if (free && mine && !monkSide && MONK) {
    buttons.push({ label: `${cap(isA)} plays ${free}: gently`, event: 'gentle monk wanted' });
    buttons.push({ label: 'At his best', event: 'strong monk wanted' });
  }
  if (monkSide && (mine || view.prop(B, 'patron') === me)) buttons.push({ label: `Thank ${isA}`, event: 'monk sent away' });
  if (!w) buttons.push({ label: 'Play white', event: 'white taken' });
  if (!b) buttons.push({ label: 'Play black', event: 'black taken' });
  if (!moves.length && !out && view.prop(B, 'choice')) buttons.push(rules === 'medieval' ? { label: 'Modern rules instead', event: 'modern chosen' } : { label: 'Medieval rules instead', event: 'medieval chosen' });
  if (mine && moves.length && !out) {
    buttons.push({ label: 'Resign', event: 'resigned' });
    buttons.push(draw && draw !== me ? { label: 'Accept the draw', event: 'draw accepted' } : draw ? null : { label: 'Offer a draw', event: 'draw offered' });
  }
  if (out) buttons.push({ label: 'New game', event: 'new game wanted' });
  // in the middle of a game too, but not one against another visitor: that is theirs as well, so it ends by resigning or a draw
  // (Dave, 21 Dec: "how do I start a new game?")
  else if (mine && moves.length && [w, b].every((n) => !n || n === me || n === MONK)) buttons.push({ label: 'Start again', event: 'new game wanted' });
  if (mine) buttons.push({ label: 'Leave the game', event: 'left' });
  return { text, buttons: buttons.filter(Boolean) };
}
export const status = (view) => { const B = view.things('board')[0]; if (!B) return ''; const o = view.prop(B, 'outcome'); return o || `${view.prop(B, 'turn')} to move (${(view.prop(B, 'moves') || []).length} moves)`; };
