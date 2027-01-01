// The things of gin rummy (gin-rummy.act): a cafe table with a green mat, a chair either side, the pack, the pile, and each player's cards,
// held in a fan in the right hand with their backs to everyone else, and taken and put in one at a time by the left (Dave, 31 Dec; js/card-hands.js). What lies where follows from the dealer's table
// as this page may see it (py/cards.py): a card whose face this page has not been told is drawn as a back on both sides.
import { primitive, place, PATTERN, HIDDEN, Mesh, hex } from '../props.js';
import { composeTRS } from '../../mat4.js';
import { cafeTableMesh, cafeChairMesh } from '../chess/pieces.js';
import { cardMesh, ringMesh, PICTURE, W, H, THICK, BACK } from '../patience/cards.js';
import { box, roundOf, placesOf, myHand, whyNot, nameOf } from './box.js';
import * as G from './gin.js';
import { TAKE } from '../../card-hands.js';

const CARDS_URL = new URL('../patience/cards.png', import.meta.url).href;
export const kinds = {
  table: {
    count: 'one',
    props: { cards: { type: 'text', start: '', seen: 'page', dealt: true }, partner: { type: 'text', fixed: true } },
    points: ['middle'],
    events: ['place taken', 'partner wanted', 'partner sent away', 'cards dealt', 'rules asked for', 'seen from above', 'pack drawn from', 'thrown card taken', 'first card passed', 'chosen card thrown', 'knocked', 'left'],
    rules: box
  },
  card: { count: 'many', plural: 'cards', props: { code: { type: 'number', fixed: true } } },
  spot: { count: 'many', plural: 'spots', props: { place: { type: 'text', fixed: true } } },
  seat: { count: 'many', plural: 'seats', props: { side: { type: 'text', fixed: true } }, points: ['stand', 'look'] }
};
export const figure = { props: { chosen: { type: 'card', start: null, seen: 'holder' } }, points: [] };
export const clips = {};

// ---- where things are (m, from the table's middle; x to the right of who sits at a, z toward them; b sits opposite)
const STOOL = 0.47, STAND = 0.95, MAT = 0.002, LAP = 'made_chess-study-the-board', K = { a: 1, b: -1 };
const STOCK = [-0.045, 0], PILE = [0.045, 0], ROW = 0.185, OPEN = 0.115, FAN = [0.0743, 0.1145, 0.25];   // (FAN: the point the held cards turn about, the player's own way round: a little to their right)

// turns as quaternions
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const about = (i, a) => { const q = [0, 0, 0, Math.cos(a / 2)]; q[i] = Math.sin(a / 2); return q; };
const spin = (q, v) => { const [x, y, z] = mul(mul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [x, y, z]; };
const slerp = (a, b, u) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = d < 0 ? -1 : 1; d = Math.min(1, d * s); const t = Math.acos(d), n = Math.sin(t); const [p, r] = n < 1e-4 ? [1 - u, u] : [Math.sin((1 - u) * t) / n, Math.sin(u * t) / n]; const q = a.map((v, i) => v * p + b[i] * r * s), l = Math.hypot(...q); return q.map((v) => v / l); };
const FLIP = about(2, Math.PI), side = (s) => about(1, s === 'b' ? Math.PI : 0), turned = (s, [x, y, z]) => [x * K[s], y, z * K[s]];
export { FAN };
/** Lying on the table, for who sits at s. */
const flat = (s, x, z, i, up, yaw = 0) => ({ p: turned(s, [x, MAT + THICK * (i + 0.5), z]), q: up ? mul(side(s), about(1, yaw)) : mul(mul(side(s), about(1, yaw)), FLIP) });
/** Held: card i of n in the fan of s, its face to them. */
export function inFan(s, i, n) {
  const lean = about(0, Math.PI / 2 - 0.5), a = ((n - 1) / 2 - i) * 0.125, q = mul(lean, about(1, a));      // (lifted by its top edge till it faces them; then round the point they turn about)
  const up = spin(q, [0, 0, -1]), out = spin(lean, [0, 1, 0]);
  return { p: turned(s, FAN.map((v, k) => v + up[k] * (H / 2 + 0.022) + out[k] * THICK * 1.6 * (i - n / 2))), q: mul(side(s), q) };
}
/** Laid down: groups of cards side by side, one row for each player; the last, what is left over (if `loose`), spread wider. */
export function laidOut(s, groups) {
  const out = new Map(), gap = 0.014, step = (g) => (g.loose ? 0.026 : 0.0165), wide = groups.reduce((a, g) => a + W + (g.length - 1) * step(g) + gap, -gap); let x = -wide / 2 + W / 2, i = 0;
  for (const g of groups) { for (const c of g) { out.set(c, flat(s, x, OPEN, i++, true)); x += step(g); } x += W + gap - step(g); }
  return out;
}
/** The groups of an open hand: its sets and runs, those laid off on them, what is left. */
export function groupsOf(T, S, s) {
  const hand = T.hands[s]; if (!Array.isArray(hand)) return [];
  const r = S.result && !S.result.none ? S.result : null, byRank = (m) => [...m].sort((a, b) => a - b), loose = (d) => (d.length ? [Object.assign([...d], { loose: true })] : []);
  if (!r) { const b = G.best(hand); return [...b.melds.map(byRank), ...loose(b.dead)]; }
  const mine = s === S.knocker ? r.k : r.o, groups = mine.melds.map((m) => [...m]);
  if (s === S.knocker) for (const c of r.o.off) (groups.find((m) => G.fits(c, m)) ?? groups[0]).push(c);
  return [...groups.map(byRank), ...loose(mine.dead)];
}
/** My cards in the order I hold them: the sets and runs, then the rest. */
export const inOrder = (hand) => { const b = G.best(hand); return { b, groups: [...b.melds.map((m) => [...m].sort((x, y) => x - y)), b.dead] }; };

function frameAt(at, yaw, floor) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { yaw, floor, toW: ([x, y, z]) => [at[0] + c * x + s * z, at[1] + y, at[2] - s * x + c * z], toL: ([X, Y, Z]) => { const dx = X - at[0], dz = Z - at[2]; return [c * dx - s * dz, Y - at[1], s * dx + c * dz]; } };
}

export function layout(ctx) {
  const T = ctx.manifest.scenery?.table, b = T && ctx.building(T.in); if (!b) return null;
  if (ctx.cacheGin) return ctx.cacheGin;
  const top = b.at([T.at[0], T.top, T.at[1]]), F = frameAt(top, b.yaw + ((T.yaw ?? 0) * Math.PI) / 180, top[1] - T.top), down = -T.top;
  // (nobody walks through the table)
  if (T.solid && !ctx.walled && ctx.model?.nav?.walls) { const [w, d] = T.own.map((v) => v / 2), end = (x) => { const p = F.toW([x, 0, 0]); return [p[0], p[2]]; }; ctx.walled = true; ctx.model.nav.walls.push({ a: end(-w + d), b: end(w - d), r: d, y0: F.floor + 0.05, y1: F.floor + T.top }); }
  const table = { id: 'table', kind: 'table', name: 'the card table', frame: F, fixed: { partner: ctx.manifest.scenery.partner?.name ?? 'Rose' }, points: { middle: [0, 0.02, 0] }, pos: F.toW([0, 0.02, 0]),
    get overhead() { return typeof innerWidth === 'number' && innerWidth < innerHeight ? 1 : 0.6; },
    target: { pos: F.toW([0.34, 0.02, 0]), r: 0.1, near: 2.2, label: 'A table for gin rummy' } };
  const seats = ['a', 'b'].map((s) => {
    const k = K[s], at = F.toW([0, down + 0.45, k * STOOL]), name = `the card player's chair, ${s === 'a' ? 'this side' : 'the far side'}`;
    return { id: `seat-${s}`, kind: 'seat', side: s, name, frame: F, fixed: { side: s }, pos: at, points: { stand: [0, down, k * STAND], look: [0, 0, k * 0.17] },
      sit: { at: F.toW([0, down, k * STOOL]), yaw: F.yaw + (k > 0 ? Math.PI : 0), h: 0.45, front: 0.16, table: STOOL - T.own[1] / 2, look: F.toW([0, 0, k * 0.05]), wide: [-0.22, 0.22].map((x) => F.toW([x, 0.02, k * 0.21])), label: name },
      target: { pos: at, r: 0.22, near: 0, label: 'A card player\'s chair', verb: 'Play gin rummy' } };
  });
  const spots = [['stock', STOCK, 'The pack'], ['pile', PILE, 'The pile of thrown cards']].map(([p, [x, z], name]) => { const pos = F.toW([x, 0.012, z]); return { id: `sp-${p}`, kind: 'spot', name, frame: F, fixed: { place: p }, pos, target: { pos, r: 0.035, fine: true, near: 0, label: name } }; });
  const cards = Array.from({ length: 52 }, (_, c) => ({ id: `card-${c}`, kind: 'card', name: `the ${nameOf(c)}`, frame: F, fixed: { code: c }, pos: F.toW([0, 0, 0]) }));
  return (ctx.cacheGin = { things: [table, ...seats, ...spots, ...cards], table, seats: { a: seats[0], b: seats[1] }, F });
}

export function props(ctx, L) {
  const F = L.F, T = ctx.manifest.scenery.table, lights = ctx.lights(F.toW([0, 0, 0])), out = [], put = (id, mesh, matrix, o = {}) => out.push(primitive(ctx.propId(id), mesh, { matrix, pattern: PATTERN.plain, lights, ...o }));
  put('table', cafeTableMesh(T.own[0], T.own[1], T.top), place(F.toW([0, -T.top, 0]), F.yaw));
  for (const [k, z, turn] of [['chair', STOOL + 0.06, Math.PI], ['chair2', -STOOL - 0.06, 0]]) put(k, cafeChairMesh(), place(F.toW([0, -T.top, z]), F.yaw + turn));
  const mat = new Mesh(); mat.box([-0.25, 0, -0.27], [0.25, MAT - 0.0008, 0.27], hex('#174a31')); put('mat', mat, place(F.toW([0, 0, 0]), F.yaw), { pattern: PATTERN.fabric });
  const ring = ringMesh(hex('#4f8f6c'), 0, 0.0015); for (const [x, z] of [STOCK, PILE]) put(`place-${x > 0 ? 'pile' : 'stock'}`, ring, place(F.toW([x, MAT, z]), F.yaw), { twoSided: true });
  for (let c = 0; c < 52; c++) put(`card-${c}`, cardMesh(c), HIDDEN, { image: PICTURE });
  const back = cardMesh(BACK); for (let c = 0; c < 52; c++) put(`back-${c}`, back, HIDDEN, { image: PICTURE });
  ctx.deck = null;
  return out;
}

// ---- the cards moving. A token is one card of the 52, its face (code) known here or not; `to` names where it belongs.
const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }, LIFT = 0.35;
const freshDeck = () => ({ log: [], pile0: null, stock: Array.from({ length: 52 }, (_, k) => ({ k, code: null, ways: [], at: null, drawn: null })), pile: [], hands: { a: [], b: [] } });
/** The tokens moved as the log says; what is new: [{ e, tok }], or null for a table taken as it lies. */
export function follow(D, T) {
  const log = T?.log ?? [], old = JSON.stringify(D.log), on = D.log.length > 0 && log.length >= D.log.length && JSON.stringify(log.slice(0, D.log.length)) === old && (log.length > 1 || T.pile[0] === D.pile0), news = [];
  if (!on) { D.stock.push(...D.pile.splice(0), ...D.hands.a.splice(0), ...D.hands.b.splice(0)); for (const t of D.stock) { t.code = null; t.flip = false; t.job = t.way = null; } }
  for (const e of log.slice(on ? D.log.length : 0)) {
    if (e.o === 'deal') {
      const n = (s) => (T.hands[s] === undefined ? 0 : 10);
      for (let i = 0; i < 10; i++) for (const s of ['a', 'b']) if (i < n(s)) { const tok = D.stock.pop(); D.hands[s].push(tok); news.push({ e, tok }); }
      const tok = D.stock.pop(); tok.by = 'a'; D.pile.push(tok); news.push({ e, tok }); D.pile0 = null;
    } else if (e.o === 'move') {
      let tok;
      if (e.f === 'stock') tok = D.stock.pop(); else if (e.f === 'pile') { tok = D.pile.pop(); if (tok) tok.code = e.c; } else { const h = D.hands[e.f], i = Math.max(h.findIndex((t) => t.code === e.c), -1), j = i >= 0 ? i : h.findIndex((t) => t.code === null); tok = h.splice(j < 0 ? h.length - 1 : j, 1)[0]; }
      if (!tok) continue; if (e.t === 'pile') { tok.code = e.c; D.pile.push(tok); } else D.hands[e.t].push(tok); news.push({ e, tok });
    }
  }
  // (the faces this page is told now)
  D.pile.forEach((t, i) => { t.code = T.pile[i] ?? t.code; });
  for (const s of ['a', 'b']) { const h = T?.hands[s]; if (Array.isArray(h) && !(T.seats[s]?.bot && !opened(T, s))) { const left = new Set(h); for (const t of D.hands[s]) if (!left.delete(t.code)) t.code = null; const rest = [...left]; for (const t of D.hands[s]) if (t.code === null) t.code = rest.shift() ?? null; } }
  const first = D.pile0; D.log = JSON.parse(JSON.stringify(log)); if (log.length === 1) D.pile0 = T.pile[0]; else D.pile0 = first ?? -1;
  return { news, fresh: !on };
}
/** Has this hand been laid down for all to see? */
export const opened = (T, s) => T.log.some((e) => e.s === s && (e.o === 'show' || e.show));

/** Where each token belongs now: Map token → { key, pose }. */
function goals(ctx, D, T, S, held) {
  const out = new Map(); D.stock.forEach((t, i) => out.set(t, { key: `s${i}`, pose: flat('a', ...STOCK, i, false) }));
  D.pile.forEach((t, i) => out.set(t, { key: `p${i}`, pose: { p: flat('a', ...PILE, i, true).p, q: mul(side(t.by), about(1, (((i * 37) % 11) - 5) * 0.012)) } }));   // (by: whoever threw it, it lies their way round)
  for (const s of ['a', 'b']) {
    const h = D.hands[s]; if (!h.length) continue;
    if (opened(T, s)) { const at = ctx.laid ??= {}, key = `${T.seq}`; if (at.key !== key) { at.key = key; at.a = laidOut('a', groupsOf(T, S, 'a')); at.b = laidOut('b', groupsOf(T, S, 'b')); } for (const t of h) { const p = at[s].get(t.code) ?? at[G.other(s)].get(t.code); if (p) out.set(t, { key: `o${p.p.join()}`, pose: p }); } continue; }
    const mine = placesOf(T).me === s ? inOrderKept(ctx, T, h) : h;
    mine.forEach((t, i) => out.set(t, held[s] ? { key: `f${s}${i}/${mine.length}`, pose: inFan(s, i, mine.length) } : { key: `t${s}${i}`, pose: flat(s, (i - (mine.length - 1) / 2) * 0.014, ROW, i, false) }));
  }
  return out;
}
function inOrderKept(ctx, T, h) { const c = ctx.kept ??= {}; if (c.T !== T) { c.T = T; c.order = inOrder(T.hands[placesOf(T).me]).groups.flat(); } return [...h].sort((x, y) => c.order.indexOf(x.code) - c.order.indexOf(y.code)); }

/** Where a token is at t, over its ways; those done are dropped. */
function poseAt(tok, t) {
  while (tok.ways.length && t >= tok.ways[0].t0 + tok.ways[0].secs) tok.at = tok.ways.shift().to;
  const w = tok.ways[0]; if (!w || t < w.t0) return tok.at;
  const u = ease((t - w.t0) / w.secs), p = tok.at.p.map((v, k) => v + (w.to.p[k] - v) * u); p[1] += 4 * u * (1 - u) * (w.high ?? 0.02); return { p, q: slerp(tok.at.q, w.to.q, u) };
}
// ---- a card taken from the pack or the pile and put into the fan, or picked out of the fan and thrown, by the left hand: the card's way first, and the hand on it all the while
/** A card pushed up out of the fan by d (m), in its own plane. */
const raised = ({ p, q }, d) => { const u = spin(q, [0, 0, -d]); return { p: p.map((v, k) => v + u[k]), q }; };
/** A card on the table before s, tipped up by a corner by `t` (radians; how: TAKE.pack or TAKE.pile), so that a finger goes under it; flat, its middle would lie at `at`. Face down, its top is toward them, so that it comes up the right way. */
function tipped(s, at, how, t = how.tilt) {
  const q0 = how === TAKE.pile ? side(s) : mul(side(s), about(0, Math.PI)), R = spin(q0, [1, 0, 0]), T = spin(q0, [0, 0, -1]), d = R.map((v, k) => T[k] * Math.sin(how.by) - v * Math.cos(how.by)), n = Math.sin(t / 2), turn = [-d[2] * n, 0, d[0] * n, Math.cos(t / 2)];   // (about the level line across the way it is lifted)
  const low = R.map((v, k) => v * W / 2 - T[k] * H / 2), up = spin(turn, low); return { p: at.map((v, k) => v + low[k] - up[k]), q: mul(turn, q0) };   // (it turns on its lowest corner)
}
/** Along a list of [time, value] at t, eased from each to the next. */
const along = (L, t, mix) => { let i = 0; while (i < L.length - 1 && t >= L[i + 1][0]) i++; if (i === L.length - 1 || t <= L[i][0]) return L[i][1]; return mix(L[i][1], L[i + 1][1], ease((t - L[i][0]) / (L[i + 1][0] - L[i][0]))); };
const num = (a, b, u) => a + (b - a) * u, pose = (a, b, u) => ({ p: a.p.map((v, k) => v + (b.p[k] - v) * u), q: slerp(a.q, b.q, u) });
/** From one place to another in one sweep, up and over by way of `mid`. */
const sweep = (a, mid, b, u) => ({ p: a.p.map((v, k) => (1 - u) * (1 - u) * v + 2 * u * (1 - u) * mid[k] + u * u * b.p[k]), q: slerp(a.q, b.q, u) });
/** The thumb and first finger come to it apart, close on it, and let go (s). */
const fingers = { back: (t) => along([[0.88, TAKE.back], [1.15, 0], [2.3, 0], [2.52, TAKE.back]], t, num), open: (t) => along([[1.12, 1], [1.24, 0], [2.25, 0], [2.33, 1]], t, num) };
const CLEAR = 0.085, slotOf = (key) => { const m = /^f([ab])(\d+)\/(\d+)$/.exec(key ?? ''); return m && { s: m[1], i: +m[2], n: +m[3] }; };
/** Which way the fingers point on card i of n. */
const pointing = (i, n) => TAKE.d0 + (TAKE.k - 1) * (i - (n - 1) / 2) * 0.125;
/** Thrown by s: from the fan (`from`, where it is in it; up: how far it stands out already) to where it lies on the pile. When each thing happens (s): the hand there, closed on it, clear of the fan, over the pile, let go. */
export function throwWay(s, slot, up, end) {
  const held = inFan(s, slot.i, slot.n), out = raised(held, TAKE.up + CLEAR), over = tipped(s, end.p, TAKE.pile), d = pointing(slot.i, slot.n), mid = [over.p[0] * 0.5 + out.p[0] * 0.5, out.p[1] + 0.03, K[s] * 0.1];
  const T = { up: 0.95, down: 0.85, total: 3.35, clear: 1.65 };
  const card = (t) => (t < 1.25 ? raised(held, along([[0.3, up], [0.7, TAKE.up]], t, num)) : t < 1.6 ? raised(held, TAKE.up + CLEAR * ((t - 1.25) / 0.35) ** 2) : t < 2.25 ? sweep(out, mid, over, 1 - (1 - (t - 1.6) / 0.65) ** 2)
    : t < 2.58 ? tipped(s, end.p, TAKE.pile, along([[2.38, TAKE.pile.tilt], [2.57, 0]], t, num)) : along([[2.58, tipped(s, end.p, TAKE.pile, 0)], [2.75, end]], t, pose));
  return { ...T, card, grip: (t) => (t < 2.25 ? card(t) : over), del: (t) => along([[1.5, d], [2.2, TAKE.pile.del]], t, num), ...fingers };
}
/** Taken by s from the pack or the pile (up: it lies face up) into its place in the fan. */
export function takeWay(s, start, up, slot) {
  const held = inFan(s, slot.i, slot.n), top = raised(held, TAKE.up + CLEAR), how = up ? TAKE.pile : TAKE.pack, tip = tipped(s, start.p, how), d = pointing(slot.i, slot.n), from = how.del, mid = [tip.p[0] * 0.5 + top.p[0] * 0.5, top.p[1] + 0.03, K[s] * 0.1];
  const T = { up: 0.95, down: 0.85, total: 3.35, clear: 1.3 };
  const card = (t) => (t < 0.8 ? along([[0.3, start], [0.8, tipped(s, start.p, how, 0)]], t, pose) : t < 1.25 ? tipped(s, start.p, how, along([[0.86, 0], [1.08, how.tilt]], t, num)) : t < 1.95 ? sweep(tip, mid, top, ease((t - 1.25) / 0.7))
    : raised(held, along([[1.95, TAKE.up + CLEAR], [2.25, TAKE.up], [2.45, TAKE.up], [2.6, 0]], t, num)));
  return { ...T, card, grip: (t) => (t < 1.25 ? tip : t < 2.25 ? card(t) : raised(held, TAKE.up)), del: (t) => along([[1.25, from], [1.9, d]], t, num), ...fingers };
}
/** The left hand of whoever sits at s sent along a card's way; null if it has something else to do. */
function sendHand(ctx, L, s, way) {
  const av = ctx.sitter?.(L.seats[s]), F = L.F, o = F.toW([0, 0, 0]), to = (q, v) => { const d = F.toW(spin(q, v)); return d.map((c, k) => c - o[k]); }; if (!av?.pickCard || !(av.fan?.u > 0.97)) return null;
  return av.pickCard({ up: way.up, down: way.down, total: way.total, top: o[1], edge: F.toW([0, 0, K[s] * ctx.manifest.scenery.table.own[1] / 2]), at: (t) => { const { p, q } = way.grip(t); return { P: F.toW(p), R: to(q, [1, 0, 0]), T: to(q, [0, 0, -1]), N: to(q, [0, 1, 0]), del: way.del(t), back: way.back(t), open: way.open(t) }; } });
}

/** The deal or a move just made: which way each card goes. */
function set(ctx, L, D, T, t) {
  const S = roundOf(T), { news, fresh } = follow(D, T), late = D.started === undefined; D.started = true;
  if (fresh && news.length && !late && news.length < 30) {              // a new deal: gathered, squared up, then dealt in turn
    const all = goals(ctx, D, T, S, {}), pack = [...D.stock, ...news.map((n) => n.tok).reverse()], gather = 0.4;
    pack.forEach((tok, i) => { tok.ways = [{ t0: t, secs: gather, to: flat('a', ...STOCK, i, false) }]; });
    news.forEach(({ tok }, i) => { const g = all.get(tok); tok.ways.push({ t0: t + gather + 0.1 + i * 0.09, secs: 0.3, to: g.pose, high: 0.03 }); tok.key = g.key; });
    D.dealt = t + gather + 0.6 + news.length * 0.09; return;
  }
  if (fresh || news.length !== 1 || late) return;
  const { e, tok } = news[0], s = e.s; if (e.t === 'pile') tok.by = s;
  // (it waits where it is till the hand is free, and is brought by it; with nobody's hand there it goes by itself)
  tok.job = { s, thrown: e.t === 'pile', up: e.f === 'pile', since: t, slot: slotOf(tok.key) };
}

export function draw(ctx, L, view) {
  const T = view.prop(L.table, 'cards') || null, S = roundOf(T), F = L.F, t = performance.now() / 1000, D = ctx.deck ??= freshDeck();
  if (ctx.shownT !== T || !D.started) { ctx.shownT = T; if (T || D.log.length) set(ctx, L, D, T ?? { log: [], pile: [], hands: {}, seats: {} }, t); }
  // whoever sits there: the cards up in the right hand once they are dealt, the left in the lap; their eyes on their cards, or the pile
  const held = {}, eyes = ctx.eyes?.();
  for (const s of ['a', 'b']) {
    const av = ctx.sitter?.(L.seats[s]); if (!av) continue; const k = K[s], has = !!T && D.hands[s].length > 0 && !opened(T, s) && !!T.seats[s];
    av.restSeated?.(LAP); av.cupAt = { at: F.toW([k * 0.33, 0, k * 0.12]), seen: performance.now() }; av.waitPose?.('lap', F.toW([0, 0, 0]), ctx.manifest.scenery.table.own[1] / 2, 0.23);
    if (has && t > (D.dealt ?? 0) && av.fanHand) held[s] = av.fanHand(F.toW(turned(s, FAN)), F.floor + ctx.manifest.scenery.table.top) > 0.97;
    if (eyes?.av !== av) { const n = Math.floor(ctx.now() / 3100) + (k > 0 ? 0 : 2); av.gazeAt?.(F.toW(has && n % 4 ? turned(s, [FAN[0], FAN[1] + 0.09, FAN[2] - 0.03]) : [PILE[0], 0.02, 0])); }
  }
  const all = goals(ctx, D, T, S, held), chosen = view.prop(view.me(), 'chosen')?.fixed.code ?? -1, own = T && placesOf(T).me;
  for (const [tok, g] of all) {                                         // (the hand's own cards first: the rest of the fan makes room for them, or closes up behind)
    const j = tok.job; if (!j || !tok.at) { tok.job = null; continue; }
    const av = ctx.sitter?.(L.seats[j.s]), to = slotOf(g.key), busy = tok.ways.length || tok.way, able = av?.pickCard && av.fan?.u > 0.97 && (j.thrown ? j.slot : to); let way = null;
    if (able && !busy) {
      const q0 = tok.at.q; if (!j.thrown && !j.up) tok.flip = false;    // (face down: which way round it lies does not show)
      let start = tok.at; if (!j.thrown && j.up && (tok.by ?? 'a') !== j.s) { start = { p: start.p, q: mul(q0, about(1, Math.PI)) }; tok.flip = !tok.flip; } if (!j.thrown && !j.up) start = { p: start.p, q: tipped(j.s, start.p, TAKE.pack, 0).q };
      way = j.thrown ? throwWay(j.s, j.slot, tok.up ?? 0, g.pose) : takeWay(j.s, start, j.up, to); const pick = sendHand(ctx, L, j.s, way); if (pick) { tok.way = { way, pick, t0: t, s: j.s }; tok.key = g.key; tok.job = null; D.room = { ...D.room, [j.s]: t + way.clear }; }
    }
    if (tok.job && (!able || t - j.since > 4)) tok.job = null;
  }
  for (const [tok, g] of all) {
    if (!tok.at) { tok.at = g.pose; tok.key = g.key; }
    if (tok.key !== g.key && !tok.job && !tok.way) {
      const last = tok.ways.at(-1), a = slotOf(tok.key), b = slotOf(g.key), wait = a && b ? Math.max(D.room?.[b.s] ?? 0, [...all.keys()].some((x) => x.job?.s === b.s) ? Infinity : 0) : 0;
      if (wait < Infinity) {
        const go = (secs, to) => { const l = tok.ways.at(-1); tok.ways.push({ t0: l ? l.t0 + l.secs : Math.max(t, wait), secs, to }); }, was = last?.to ?? tok.at;
        if (a && !b) go(LIFT * 0.6, raised(was, 0.09)); if (b && !a) go(LIFT, raised(g.pose, 0.1));   // (in and out of the fan by its top, not through the fingers behind it)
        go(a && b ? 0.25 : LIFT, g.pose); tok.key = g.key;
      }
    }
    const w = tok.way, lift = own && tok.code === chosen && chosen >= 0 && held[own] && !tok.ways.length && !w, mark = tok.ways.length || w ? null : `${tok.key}|${tok.code}|${lift}`;
    if (mark && tok.drawn === mark) continue; tok.drawn = mark;
    let P; if (w) { const late = t - w.pick.t0 - w.pick.t, u = w.pick.over || late > 0.4 ? t - w.pick.t0 : w.pick.t; P = w.way.card(u); if (w.pick.over || u >= w.way.total) { tok.way = null; tok.at = w.way.card(w.way.total); P = tok.at; if (tok.key !== g.key) tok.drawn = null; } } else P = poseAt(tok, t);
    let { p, q } = P; tok.up = lift ? 0.018 : 0; if (lift) p = raised(P, 0.018).p; if (tok.flip) q = mul(q, about(1, Math.PI));
    // (its face as soon as this page has been told it; drawn as a back both sides till then)
    const M = composeTRS(F.toW(p), mul(about(1, F.yaw), q), [1, 1, 1]), id = tok.code === null ? `back-${tok.k}` : `card-${tok.code}`; if (tok.as && tok.as !== id && ctx.shownBy?.[tok.as] === tok.k) ctx.draw(tok.as, HIDDEN); (ctx.shownBy ??= {})[id] = tok.k; tok.as = id; ctx.draw(id, M);
  }
  sitDown(ctx, L, T);
  inTurn(ctx, L, T, S);
}

/** The partner's figure, on their chair (standing behind it while someone else sits there). */
function sitDown(ctx, L, T) {
  const s = T && ['a', 'b'].find((x) => T.seats[x]?.bot), seat = s && L.seats[s], sits = !!seat && (ctx.partnerFig === `${s} sitting` || !ctx.sitter?.(seat)), key = s ? `${s} ${sits ? 'sitting' : 'standing'}` : '';
  if ((ctx.partnerFig ?? '') === key) return; ctx.partnerFig = key; if (!key) { ctx.figure?.('partner', null); return; }
  const at = L.F.toW([0, 0, 0]), pos = L.F.toW([0, -ctx.manifest.scenery.table.top, K[s] * (STAND + (sits ? 0 : 0.25))]);
  ctx.figure?.('partner', { body: ctx.manifest.scenery.partner.body, pos, yaw: Math.atan2(at[0] - pos[0], at[2] - pos[2]), look: sits ? null : at, seat: sits ? seat : null });
}
/** What this page does by itself: the partner's turns, a hand laid down after a knock, and my place given up once I have gone off. */
function inTurn(ctx, L, T, S) {
  if (!T || ctx.ginBusy) return; const { me, bot } = placesOf(T); if (!me && !bot) return;
  const ask = (m, wait) => { ctx.ginBusy = true; setTimeout(async () => { try { if (ctx.cards.view() === T) { const no = await ctx.cards.do({ seq: T.seq, ...m }); if (no) { console.info(`gin rummy: ${no}`); await new Promise((ok) => setTimeout(ok, 1500)); } } } finally { ctx.ginBusy = false; } }, wait); };
  const at = ctx.me?.(), far = at && Math.hypot(at[0] - L.table.pos[0], at[2] - L.table.pos[2]) > 9;
  // (not one who has just come back to a place kept for them, and is on the way to it: they have two minutes)
  if (!me || (at && !far)) { ctx.wasNear = !!me; ctx.farSince = null; } else if (far) ctx.farSince ??= performance.now();
  if (far && me && (ctx.wasNear || performance.now() - ctx.farSince > 120000)) { ctx.wasNear = false; ask({ op: 'up', seat: me }, 0); return; }
  if (S.phase === 'knocked') { const s = G.other(S.knocker); if ((s === me || s === bot) && !opened(T, s)) ask({ op: 'show', seat: s }, ctx.quick ?? 1800); return; }
  if (!bot || S.turn !== bot || !['offer', 'draw', 'throw'].includes(S.phase) || performance.now() / 1000 < (ctx.deck?.dealt ?? 0)) return;
  const d = G.think(T.hands[bot], S, T.pile.at(-1)), wait = ctx.quick ?? (S.phase === 'throw' ? 3700 : 2600) + Math.random() * 1200;
  ask({ seat: bot, ...(d.take === 'pass' ? { op: 'say', note: 'pass' } : d.take ? { op: 'move', from: d.take, to: bot } : { op: 'move', from: bot, to: 'pile', card: d.throw, ...(d.knock ? { show: true, note: 'knock' } : {}) }) }, wait);
}

/** How the hand ended, in words. */
export function ending(T, S) {
  const r = S.result; if (!r) return ''; if (r.none) return 'The pack is down to two cards: nobody wins this hand.';
  const n = (s) => T.seats[s]?.name ?? 'The other player', k = n(S.knocker), o = n(G.other(S.knocker));
  const how = r.gin ? `${k} has gin: ${r.points} points` : r.undercut ? `${k} knocked with ${r.k.points}, but ${o} has only ${r.o.points}: ${r.points} points to ${o}` : `${k} knocked with ${r.k.points} against ${r.o.points}: ${r.points} points`;
  return S.won ? `${how}. ${n(S.won)} wins the game!` : `${how}.`;
}
export function card(view, thing) {
  if (thing.kind !== 'table') return null;
  const T = view.prop(thing, 'cards') || null, S = roundOf(T), { me, bot } = placesOf(T), Rose = view.prop(thing, 'partner'), buttons = [], add = (label, event) => buttons.push({ label, event });
  const n = (s) => (s === me ? 'You' : T?.seats[s]?.name ?? 'nobody'), other = me && G.other(me), top = T?.pile.at(-1), seated = T ? Object.keys(T.seats) : [];
  const score = S.round ? ` ${n(me ?? 'a')} ${S.score[me ?? 'a']}, ${n(other ?? 'b')} ${S.score[other ?? 'b']}.` : '';
  let text, hand = null;
  if (!me) {
    text = seated.length ? `Gin rummy: ${seated.map((s) => T.seats[s].name).join(' and ')} ${seated.length > 1 ? 'are' : 'is'} playing.${S.phase === 'over' ? ` ${ending(T, S)}` : ''}${score}${seated.filter((s) => T.seats[s].away && !T.seats[s].bot).map((s) => ` ${T.seats[s].name} has been cut off: the place is kept for two minutes.`).join('')}` : 'Gin rummy, for two: nobody is playing.';
    if (seated.length < 2) add('Play gin rummy', 'place taken'); add('From above', 'seen from above'); return { text, buttons };
  }
  const own = myHand(T), chosen = view.prop(view.me(), 'chosen')?.fixed.code ?? null, away = T.seats[other]?.away, turn = S.turn === me;
  if (own && !opened(T, me)) {
    const { b, groups } = inOrder(own); hand = { picture: CARDS_URL, cards: groups.flatMap((g, i) => g.map((c, j) => ({ id: `card-${c}`, n: c, label: `the ${nameOf(c)}`, apart: i > 0 && j === 0, on: c === chosen }))) };
    text = S.phase === 'offer' ? (turn ? `The ${nameOf(top)} is turned up: take it, or pass.` : `${n(S.turn)} may take the ${nameOf(top)}, or pass.`)
      : S.phase === 'draw' ? (turn ? 'Your turn: take a card.' : `${n(S.turn)}'s turn.`) : S.phase === 'throw' ? (turn ? (chosen === null ? 'Now choose a card to throw.' : `Throw the ${nameOf(chosen)}?`) : `${n(S.turn)} has taken ${S.taken !== null ? `the ${nameOf(S.taken)}` : 'a card'}.`) : S.phase === 'knocked' ? `${n(S.knocker)} knocked${S.knocker === me ? '' : 's'}.` : '';
    if (S.phase !== 'throw' || !turn) text += ` ${b.points} left over in your hand.`;
    if (S.phase === 'offer' && turn) { add('Take it', 'thrown card taken'); add('Pass', 'first card passed'); }
    if (S.phase === 'draw' && turn) { add('From the pack', 'pack drawn from'); if (!S.mustDraw) add(`Take the ${nameOf(top)}`, 'thrown card taken'); }
    if (S.phase === 'throw' && turn && chosen !== null) { if (!whyNot(T, 'knock', chosen)) add(G.best(own.filter((c) => c !== chosen)).points ? 'Knock' : 'Gin!', 'knocked'); if (!whyNot(T, 'throw', chosen)) add('Throw it', 'chosen card thrown'); }
  } else text = S.phase === 'over' ? ending(T, S) : S.phase === 'knocked' ? `${n(S.knocker)} knocked${S.knocker === me ? '' : 's'}: the hands are laid down.` : 'Gin rummy, for two.';
  if (S.foul) text += ` (${n(S.foul.seat)} ${S.foul.what}.)`;
  if (away) text += ` ${n(other)} has been cut off: the place is kept for two minutes.`;
  if (!T.seats[other]) { text += ' Nobody is across from you.'; add(`${Rose} plays`, 'partner wanted'); }
  else if (S.phase === 'none' || S.phase === 'over') add(S.phase === 'none' ? 'Deal the cards' : S.won ? 'A new game' : 'Deal the next hand', 'cards dealt');
  if (S.phase === 'none') add('How to play', 'rules asked for');
  if (bot && (S.phase === 'none' || S.phase === 'over')) add(`Thank ${Rose}`, 'partner sent away');
  add('From above', 'seen from above'); add('Leave the game', 'left');
  return { text: text + score, buttons, hand };
}
export const status = (view) => { const L = view.things('table')[0], T = L && (view.prop(L, 'cards') || null); if (!T) return 'nobody playing'; const S = roundOf(T); return S.phase === 'none' ? `${Object.keys(T.seats).length} at the table` : `${S.score.a} to ${S.score.b}`; };
