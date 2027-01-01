// The things of patience (patience.act): a cafe table with a green mat, two chairs (one to play from, one across it to watch from), the 52
// cards, and the spots where a tap lands. Which card is where follows from the table's shared deal and moves (box.js); here they are put
// there: a card played slides over under the player's finger (js/avatar.js fingerTo), the same in every page.
import { primitive, place, PATTERN, HIDDEN, Mesh, hex } from '../props.js';
import { composeTRS } from '../../mat4.js';
import { cafeTableMesh, cafeChairMesh } from '../chess/pieces.js';
import { box, gameOf, whereIs } from './box.js';
import * as K from './klondike.js';
import { cardMesh, ringMesh, PICTURE, W, H, THICK } from './cards.js';

const text = (start, more = {}) => ({ type: 'text', start, seen: 'everyone', ...more });
export const kinds = {
  table: {
    count: 'one',
    props: { seed: { type: 'number', start: 0, seen: 'everyone' }, moves: text(''), three: { type: 'yes/no', start: false, seen: 'everyone' }, player: text('', { held: true }) },
    points: ['middle'],
    events: ['place taken', 'cards dealt', 'one wanted', 'three wanted', 'move taken back', 'rest sent home', 'seen from above', 'left'],
    rules: box
  },
  card: { count: 'many', plural: 'cards', props: { code: { type: 'number', fixed: true } } },
  spot: { count: 'many', plural: 'spots', props: { place: { type: 'text', fixed: true }, n: { type: 'number', fixed: true } } },
  seat: { count: 'many', plural: 'seats', props: { side: { type: 'text', fixed: true } }, points: ['stand', 'look'] }
};
export const figure = { props: { chosen: { type: 'card', start: null, seen: 'holder' } }, points: [] };
export const clips = {};

// ---- where things are on the mat (m, from the table's middle; x to the player's right, z toward them)
const STOOL = 0.47, STAND = 0.95, MAT = 0.002, PITCH = 0.062, TOP_Z = -0.21, COL_Z = -0.115, LOWEST = 0.24;
const colX = (i) => (i - 3) * PITCH, HOME_X = [3, 4, 5, 6].map(colX), LAP = 'made_chess-study-the-board';
/** How far down a column its cards lie one from the next: [face down, face up], closer in a long one. */
function steps(col) {
  const d = 0.009, u = 0.024, long = col.down.length * d + Math.max(0, col.up.length - 1) * u, k = Math.min(1, (LOWEST - COL_Z) / (long || 1)); return [d * k, u * k];
}
/** Every card's place in a state: by code, { p: [x, y, z], up }. With no deal yet, the pack squared up. */
export function placesOf(s) {
  const out = new Array(52), lay = (c, x, z, i, up) => { out[c] = { p: [x, MAT + THICK * (i + 0.5), z], up }; };
  if (!s) { for (let c = 0; c < 52; c++) lay(c, colX(0), TOP_Z, c, false); return out; }
  s.stock.forEach((c, i) => lay(c, colX(0), TOP_Z, i, false));
  // (the last three turned up lie side by side, as when three are turned at a time)
  s.waste.forEach((c, i) => lay(c, colX(1) + 0.015 * Math.max(0, i - Math.max(0, s.waste.length - 3)), TOP_Z, i, true));
  s.homes.forEach((n, h) => { for (let r = 0; r < n; r++) lay(h * 13 + r, HOME_X[h], TOP_Z, r, true); });
  s.cols.forEach((col, i) => {
    const [d, u] = steps(col), D = col.down.length;
    col.down.forEach((c, j) => lay(c, colX(i), COL_Z + j * d, j, false)); col.up.forEach((c, j) => lay(c, colX(i), COL_Z + D * d + j * u, D + j, true));
  });
  return out;
}
/** Where taps land: each pile, and each card of a column by the strip of it that shows, the last by all its length. */
export function spotsOf(s) {
  const out = [], add = (place, n, x, z, label, k = 0) => out.push({ id: `sp-${place}-${n}-${k}`, place, n, at: [x, MAT + 0.004, z], label });
  add('stock', -1, colX(0), TOP_Z, !s ? 'The pack of cards' : s.stock.length ? 'The pack' : 'Turn the cards over');
  if (!s) return out;
  const w = s.waste.at(-1); add('waste', -1, colX(1) + 0.015 * Math.min(2, Math.max(0, s.waste.length - 1)), TOP_Z, w === undefined ? 'Turned cards go here' : `The ${K.nameOf(w)}`);
  s.homes.forEach((n, h) => add(K.SUITS[h], -1, HOME_X[h], TOP_Z, n ? `The ${K.nameOf(h * 13 + n - 1)}` : `The ${K.SUIT_NAMES[h]}' home`));
  s.cols.forEach((col, i) => {
    const [d, u] = steps(col), D = col.down.length, all = D + col.up.length, x = colX(i), top = COL_Z - H / 2; let z = top;
    if (!all) { add(`${i + 1}`, -1, x, COL_Z, 'An empty place, for a king'); return; }
    for (let j = 0; j < all; j++) {
      const last = j === all - 1, h = last ? H : j < D ? d : u, label = j < D ? 'A card face down' : `The ${K.nameOf(col.up[j - D])}`;
      if (last) [0.15, 0.5, 0.85].forEach((f, k) => add(`${i + 1}`, j, x, z + H * f, label, k)); else add(`${i + 1}`, j, x, z + h / 2, label);
      z += h;
    }
  });
  return out;
}

function frameAt(at, yaw, floor) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { yaw, floor, toW: ([x, y, z]) => [at[0] + c * x + s * z, at[1] + y, at[2] - s * x + c * z], toL: ([X, Y, Z]) => { const dx = X - at[0], dz = Z - at[2]; return [c * dx - s * dz, Y - at[1], s * dx + c * dz]; } };
}
const now = (ctx) => { const T = ctx.cacheTable, get = (p) => (T && ctx.host ? ctx.host.prop(T, p) : null); return gameOf(get('seed') || 0, get('moves') || '', !!get('three')); };

export function layout(ctx) {
  const T = ctx.manifest.scenery?.table, b = T && ctx.building(T.in); if (!b) return null;
  if (!ctx.cacheF) { const top = b.at([T.at[0], T.top, T.at[1]]); ctx.cacheF = frameAt(top, b.yaw + ((T.yaw ?? 0) * Math.PI) / 180, top[1] - T.top); }
  const F = ctx.cacheF, down = -T.top;
  // (nobody walks through the table)
  if (T.solid && !ctx.walled && ctx.model?.nav?.walls) { const [w, d] = T.own.map((v) => v / 2), end = (x) => { const p = F.toW([x, 0, 0]); return [p[0], p[2]]; }; ctx.walled = true; ctx.model.nav.walls.push({ a: end(-w + d), b: end(w - d), r: d, y0: F.floor + 0.05, y1: F.floor + T.top }); }
  const table = ctx.cacheTable ??= { id: 'table', kind: 'table', name: 'the card table', frame: F, points: { middle: [0, 0.02, 0] }, pos: F.toW([0, 0.02, -0.17]),
    get overhead() { return typeof innerWidth === 'number' && innerWidth < innerHeight ? 1 : 0.55; },   // (seen from above: all seven columns, on a phone held upright too)
    target: { pos: F.toW([0.34, 0.02, 0]), r: 0.1, near: 2.2, label: 'A table for patience' } };
  const seats = ctx.cacheSeats ??= ['player', 'watcher'].map((side) => {
    const k = side === 'player' ? 1 : -1, at = F.toW([0, down + 0.45, k * STOOL]), name = side === 'player' ? 'the card player\'s chair' : 'the chair across from the card player';
    return { id: `seat-${side}`, kind: 'seat', side, name, frame: F, fixed: { side }, pos: at, points: { stand: [0, down, k * STAND], look: [0, 0, k * 0.17] },
      sit: { at: F.toW([0, down, k * STOOL]), yaw: F.yaw + (k > 0 ? Math.PI : 0), h: 0.45, front: 0.16, table: STOOL - T.own[1] / 2, look: F.toW([0, 0, k * 0.05]), wide: [-0.22, 0.22].map((x) => F.toW([x, 0.02, k * 0.21])), label: name },
      target: { pos: at, r: 0.22, near: 0, label: name[0].toUpperCase() + name.slice(1), verb: side === 'player' ? 'Play patience' : 'Sit and watch' } };
  });
  const cards = ctx.cacheCards ??= Array.from({ length: 52 }, (_, c) => ({ id: `card-${c}`, kind: 'card', name: `the ${K.nameOf(c)}`, frame: F, fixed: { code: c }, pos: F.toW([0, 0, 0]) }));
  const g = now(ctx);
  if (ctx.cacheKey !== g.key) {
    ctx.cacheKey = g.key;
    ctx.cacheSpots = spotsOf(g.state).map((q) => ({ id: q.id, kind: 'spot', name: q.label, frame: F, fixed: { place: q.place, n: q.n }, pos: F.toW(q.at), target: { pos: F.toW(q.at), r: 0.03, fine: true, near: 0, label: q.label } }));
  }
  return { things: [table, ...seats, ...ctx.cacheSpots, ...cards], table, F };
}

const GOLD = '#f2c14e', BLUE = '#4db8ff';
export function props(ctx, L) {
  const F = L.F, T = ctx.manifest.scenery.table, lights = ctx.lights(F.toW([0, 0, 0])), out = [], put = (id, mesh, matrix, o = {}) => out.push(primitive(ctx.propId(id), mesh, { matrix, pattern: PATTERN.plain, lights, ...o }));
  put('table', cafeTableMesh(T.own[0], T.own[1], T.top), place(F.toW([0, -T.top, 0]), F.yaw));
  for (const [k, z, turn] of [['chair', STOOL + 0.06, Math.PI], ['chair2', -STOOL - 0.06, 0]]) put(k, cafeChairMesh(), place(F.toW([0, -T.top, z]), F.yaw + turn));
  const mat = new Mesh(); mat.box([-0.224, 0, -0.27], [0.224, MAT - 0.0008, 0.29], hex('#174a31')); put('mat', mat, place(F.toW([0, 0, 0]), F.yaw), { pattern: PATTERN.fabric });
  const spot = ringMesh(hex('#4f8f6c'), 0, 0.0015); [...HOME_X, colX(0), colX(1)].forEach((x, i) => put(`place-${i}`, spot, place(F.toW([x, MAT, TOP_Z]), F.yaw), { twoSided: true }));
  for (let i = 0; i < 7; i++) put(`col-${i}`, spot, place(F.toW([colX(i), MAT, COL_Z]), F.yaw), { twoSided: true });
  for (let c = 0; c < 52; c++) put(`card-${c}`, cardMesh(c), HIDDEN, { image: PICTURE });
  const gold = ringMesh(hex(GOLD)), blue = ringMesh(hex(BLUE));
  for (let i = 0; i < 13; i++) put(`mark-${i}`, gold, HIDDEN, { twoSided: true });
  for (let i = 0; i < 8; i++) put(`to-${i}`, blue, HIDDEN, { twoSided: true });
  ctx.shown = ctx.lying = ctx.marked = null;
  return out;
}

// ---- the cards moving
const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }, mix = (a, b, u) => a.map((v, k) => v + (b[k] - v) * u);
const UP = 0.5, SLIDE = 0.45, AWAY = 0.5;       // (s: a finger to the card, the card on its way, the hand back)
/** A card lying (turned about its long axis by a: 0 face up, π face down) at p in the table's frame. */
function lie(F, p, a) { const y = F.yaw / 2, z = a / 2; return composeTRS(F.toW(p), [Math.sin(y) * Math.sin(z), Math.sin(y) * Math.cos(z), Math.cos(y) * Math.sin(z), Math.cos(y) * Math.cos(z)], [1, 1, 1]); }
const same = (a, b) => a.up === b.up && a.p.every((v, k) => Math.abs(v - b.p[k]) < 1e-6);
/** Where a card is at t on one of its ways: { from, to: { p, up }, t0, secs }, over the others. */
function along(w, t) {
  const u = ease((t - w.t0) / w.secs), p = mix(w.from.p, w.to.p, u), far = Math.hypot(w.to.p[0] - w.from.p[0], w.to.p[2] - w.from.p[2]), turns = w.from.up !== w.to.up;
  if (u > 0 && u < 1) p[1] = mix([w.from.p[1]], [w.to.p[1]], u)[0] + 4 * u * (1 - u) * (turns ? 0.03 : 0.012 + Math.min(0.02, far * 0.08)) + (w.over || 0);
  const a = (up) => (up ? 0 : Math.PI); return { p, a: a(w.from.up) + (a(w.to.up) - a(w.from.up)) * u };
}
/** The state after each of the moves made since the shown one, if the shown game went on from there (else none). */
function since(was, g) {
  if (!was?.state || !g.state || was.seed !== g.seed || was.n !== g.n || !g.moves.startsWith(was.moves) || (was.moves && g.moves[was.moves.length] !== ' ')) return null;
  const more = K.list(g.moves.slice(was.moves.length).trim()); if (more.length > 120) return null;
  let s = was.state; return more.map((m) => { s = K.play(s, m, g.n) ?? s; return { m, s }; });
}
/** A deal or moves just made: each card's ways from where it is to where it goes, one after another. */
function set(ctx, L, g, t) {
  const was = ctx.shown, C = ctx.lying, last = (i) => C[i].ways.at(-1)?.to ?? C[i].at; ctx.shown = g;
  const goal = placesOf(g.state), fresh = ctx.sinceOf?.(L.table, g.moves ? 'moves' : 'seed');
  // (a page just come, or one that has been asleep: they lie where they lie)
  if (!was || (fresh != null && ctx.now() - fresh > 8000)) { C.forEach((c, i) => { c.at = goal[i]; c.ways = []; c.drawn = false; }); return; }
  if (g.state && !g.moves && was.seed !== g.seed) {   // a new deal: the pack gathered, then dealt from, row by row
    const pack = placesOf(null), order = []; for (let r = 0; r < 7; r++) for (let c = r; c < 7; c++) order.push(r < c ? g.state.cols[c].down[r] : g.state.cols[c].up[0]);
    const gather = was.state ? 0.35 : 0, home = new Map([...g.state.stock, ...[...order].reverse()].map((c, i) => [c, { p: pack[i].p, up: false }]));
    C.forEach((c, i) => { const from = last(i), a = home.get(i), k = order.indexOf(i); c.ways = gather ? [{ from, to: a, t0: t, secs: gather }] : []; if (!gather) c.at = a; if (k >= 0) c.ways.push({ from: a, to: goal[i], t0: t + gather + 0.05 + k * 0.055, secs: 0.3, over: 0.01 }); });
    return;
  }
  const steps = since(was, g), hand = steps?.length === 1 && finger(ctx, L, was, steps[0], t), t0 = hand ? hand : t;
  (steps?.length ? steps : [{ s: g.state }]).forEach(({ s, m }, n) => {
    const to = placesOf(s), at = t0 + n * 0.13, moved = m && m !== 'd' ? K.parse(m) : null;
    C.forEach((c, i) => {
      const from = last(i); if (same(from, to[i])) return;
      // (the card uncovered is turned over once the others are off it)
      const later = moved && from.up !== to[i].up ? SLIDE * 0.8 : 0; c.ways.push({ from, to: to[i], t0: Math.max(at + later, c.ways.at(-1) ? c.ways.at(-1).t0 + c.ways.at(-1).secs : 0), secs: later ? 0.3 : SLIDE });
    });
  });
}
/** The player's finger to the card that moves, and along with it. Returns when the card goes (s), or 0: nobody's hand is free. */
function finger(ctx, L, was, { m, s }, t) {
  const av = ctx.sitter?.(L.things.find((q) => q.id === 'seat-player')), q = K.parse(m); if (!av?.fingerTo || (q.draw && !was.state.stock.length)) return 0;
  const c = q.draw ? was.state.stock.at(-1) : q.from === 'w' ? was.state.waste.at(-1) : K.SUITS.includes(q.from) ? K.SUITS.indexOf(q.from) * 13 + was.state.homes[K.SUITS.indexOf(q.from)] - 1 : was.state.cols[+q.from - 1].up.at(-q.k);
  const from = ctx.lying[c].ways.at(-1)?.to ?? ctx.lying[c].at, to = placesOf(s)[c], old = ctx.finger, F = L.F;
  let f = old?.f, start;
  if (f && !f.over && f.t != null && f.t < f.down + 0.25) start = Math.max(f.t + 0.28, old.strokes.at(-1).t1 + 0.2);   // (still out over the cards: on to the next)
  else if ((f && !f.over) || !av.lapped || av.action) return 0;
  else { start = UP; ctx.finger = { strokes: [], f: null }; }
  const A = ctx.finger, stroke = { t0: start, t1: start + SLIDE, way: { from, to, t0: start, secs: SLIDE } }; A.strokes.push(stroke);
  const O = [0, 0.004, 0.012], tipOf = (w, x) => along(w, x).p.map((v, k) => v + O[k]);
  if (A.strokes.length > 1) { f.down = stroke.t1 + 0.1; f.total = f.down + AWAY; return t + start - f.t; }
  const tip = (x) => {
    const S = A.strokes, i = S.findLastIndex((k) => x >= k.t0), k = S[Math.max(0, i)], n = S[i + 1];
    if (i < 0) { const p = tipOf(k.way, k.t0); p[1] += 0.05 * (1 - ease(x / UP)); return F.toW(p); }
    const p = tipOf(k.way, Math.min(x, k.t1)); if (x <= k.t1) return F.toW(p);
    if (n) { const u = ease((x - k.t1) / Math.max(0.05, n.t0 - k.t1)), z = mix(p, tipOf(n.way, n.t0), u); z[1] += 4 * u * (1 - u) * 0.03; return F.toW(z); }
    p[1] += 0.05 * ease((x - k.t1) / 0.4); return F.toW(p);
  };
  const o = F.toW([0, 0, 0]), toward = F.toW([0, 0, -0.8]).map((v, k) => v - o[k]); toward[1] = -0.35;
  A.f = av.fingerTo({ hand: from.p[0] + to.p[0] < -0.12 ? 'L' : 'R', up: UP, down: stroke.t1 + 0.1, total: stroke.t1 + 0.1 + AWAY, tip, toward, low: true });
  return t + UP + 0.03;
}

export function draw(ctx, L, view) {
  const g = now(ctx), F = L.F, t = performance.now() / 1000, chosen = view.prop(view.me(), 'chosen'), code = chosen ? chosen.fixed.code : -1;
  // (not ctx.cards: that is the page's own, for a dealt game's hands; js/activities.js)
  ctx.lying ??= Array.from({ length: 52 }, () => ({ at: null, ways: [], drawn: false, lift: 0 }));
  if (ctx.shown?.key !== g.key) set(ctx, L, g, t);
  // the chosen card, and those on it: raised a little
  const at = g.state && code >= 0 ? whereIs(g.state, code) : null, run = !at ? [] : /[1-7]/.test(at.from) ? g.state.cols[+at.from - 1].up.slice(-at.k) : [code];
  const mark = `${g.key}|${code}`, marks = ctx.marked !== mark; ctx.marked = mark;
  ctx.lying.forEach((c, i) => {
    while (c.ways.length && t >= c.ways[0].t0 + c.ways[0].secs) { c.at = c.ways.shift().to; c.drawn = false; }
    const lift = run.includes(i) ? 0.007 : 0, w = c.ways[0]; if (c.lift !== lift) { c.lift = lift; c.drawn = false; }
    if (w && t >= w.t0) { const q = along(w, t); ctx.draw(`card-${i}`, lie(F, q.p, q.a)); c.drawn = false; } else if (!c.drawn) { c.drawn = true; ctx.draw(`card-${i}`, lie(F, [c.at.p[0], c.at.p[1] + lift, c.at.p[2]], c.at.up ? 0 : Math.PI)); }
  });
  if (marks) {
    const P = placesOf(g.state), flat = (p, y) => place(F.toW([p[0], p[1] + y, p[2]]), F.yaw), to = !at ? [] : ['1', '2', '3', '4', '5', '6', '7', K.SUITS[K.suitOf(code)]].filter((x) => x !== at.from && !K.why(g.state, at.from, x, at.k));
    for (let i = 0; i < 13; i++) ctx.draw(`mark-${i}`, i < run.length ? flat(P[run[i]].p, 0.007 + THICK * 0.4) : HIDDEN);
    for (let i = 0; i < 8; i++) {
      const x = to[i], h = K.SUITS.indexOf(x), n = h >= 0 ? g.state.homes[h] : 0, last = x === undefined ? undefined : h >= 0 ? (n ? h * 13 + n - 1 : undefined) : g.state.cols[+x - 1].up.at(-1);
      ctx.draw(`to-${i}`, x === undefined ? HIDDEN : flat(last !== undefined ? P[last].p : [h >= 0 ? HOME_X[h] : colX(+x - 1), MAT, h >= 0 ? TOP_Z : COL_Z], THICK * 0.6));
    }
  }
  // whoever sits there: their hands in their laps between moves, their eyes on the cards
  const eyes = ctx.eyes?.();
  for (const s of L.things) if (s.kind === 'seat') {
    const av = ctx.sitter?.(s); if (!av) continue; const k = s.side === 'player' ? 1 : -1;
    av.restSeated?.(LAP); av.cupAt = { at: F.toW([k * 0.33, 0, k * 0.12]), seen: performance.now() };
    av.waitPose?.('lap', F.toW([0, 0, 0]), ctx.manifest.scenery.table.own[1] / 2, 0.23);
    if (eyes?.av !== av) { const n = Math.floor(ctx.now() / 3700) + (k > 0 ? 0 : 5); av.gazeAt?.(F.toW([colX((n * 5) % 7) * 0.8, 0.02, ((n * 3) % 5) * 0.06 - 0.14])); }
  }
}

export function card(view, thing) {
  if (thing.kind !== 'table') return null;
  const get = (p) => view.prop(thing, p), me = view.me().name, player = get('player'), mine = player === me, g = gameOf(get('seed') || 0, get('moves') || '', !!get('three')), s = g.state, out = !!s && K.won(s);
  const home = s ? s.homes.reduce((a, n) => a + n, 0) : 0, how = g.n === 3 ? 'three cards at a time' : 'one card at a time';
  const buttons = [], add = (label, event) => buttons.push({ label, event });
  let text = !s ? 'Patience, for one: the cards are not dealt yet.' : out ? 'The patience has come out: every card is home.' : `Patience, ${how}: ${home} of 52 cards home.`;
  if (player && !mine) text += ` ${player} is playing.`;
  if (!player) add('Play patience', 'place taken');
  if (mine) {
    if (s && !out && g.stuck) text += ' No move is left that helps: take some back, or deal again.';
    if (s && !out && K.clear(s, g.n)) add('Send the rest home', 'rest sent home');
    if (g.moves && !out) add('Take back', 'move taken back');
    add(!s ? 'Deal the cards' : 'Deal again', 'cards dealt');
    if (!g.moves) add(g.n === 3 ? 'One at a time' : 'Three at a time', g.n === 3 ? 'one wanted' : 'three wanted');
  }
  add('From above', 'seen from above');
  if (mine) add('Leave the game', 'left');
  return { text, buttons };
}
export const status = (view) => { const T = view.things('table')[0]; if (!T) return ''; const g = gameOf(view.prop(T, 'seed') || 0, view.prop(T, 'moves') || '', !!view.prop(T, 'three')); return !g.state ? 'not dealt' : K.won(g.state) ? 'come out' : `${g.state.homes.reduce((a, n) => a + n, 0)} cards home`; };
