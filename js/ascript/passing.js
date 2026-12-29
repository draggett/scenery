// A jug passed along a table (Dave, 27 Dec: "if I am with a group sitting at table, I can pass the jug to people too far away ... Either I can pass the jug directly to the
// person seeking to fill his mug, or I pass it to intermediaries who pass it on. This could be introduced into the activity via a means for people to signal they want a drink").
//
// A thing whose "held" has "asks" (the words of a button) can be asked for by someone seated at one of the objects' "tables" whose cup is empty or nearly so. It comes to them by
// whoever sits between: each takes it from where it stands and sets it down where the next can reach it. Made-up people do so by themselves; a visitor is asked, with a button.
//
//   "<jug>.taken"  = { v: { use: 'pass', who, from: { at, yaw }, at, yaw, secs } }   on its way from one place on the table to another in the hand (`hand`: 'L', or the right) of `who`
//                    ('fig:<id>', a made-up person, or a visitor's id); after secs it stands at `at`, as a thing set down (js/ascript/carry.js 'down')
//   "<jug>.wanted" = { v: { by, name, who, at, yaw } }                               `by` asks `who`, a visitor, to pass it to there
//
// The page of whoever asks sees to it, one hand to the next (step, each frame).

import { DOWN, UP, doing, takeBy, putOff, handOf, handleWay, TURN } from './carry.js';

export const REACH = 0.78;
const KEEP = 600000, WAIT = 25000, LOW = 2;   // m from just before someone seated to the handle, leaning over (the shorter figures: lap); ms a jug stays where it is put; ms a visitor has to answer
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** The hand an entry has it in, to go on in the next one: { hand: 'L' }, or nothing for the right. */
export const inHandOf = (e) => (handOf(e?.v) === 'L' ? { hand: 'L' } : {});
/** Is it standing where someone put it (set down, or passed there), as its entry has it. */
export const isDown = (e, now) => !!e?.v && (e.v.use === 'down' || (e.v.use === 'pass' && now - e.t >= e.v.secs * 1000));
/** How big round a thing is (m). */
export const wide = (t) => Math.max(0.03, ...(t.d.parts || []).map((p) => p.radius || Math.max(0, ...(p.profile || []).map((q) => q[0]))));

/** The table a place is on, or null. */
export const tableAt = (L, at, slack = 0.02) => (L?.tables || []).find((T) => { const [x, y, z] = T.toL(at); return Math.abs(y) < 0.1 && Math.abs(x) <= T.size[0] / 2 + slack && Math.abs(z) <= T.size[1] / 2 + slack; }) ?? null;
/** The table someone at `pos` sits at. */
const tableOf = (L, pos) => (L?.tables || []).find((T) => { const [x, y, z] = T.toL(pos); return Math.abs(y + 0.77) < 0.4 && Math.abs(x) <= T.size[0] / 2 + 0.75 && Math.abs(z) <= T.size[1] / 2 + 0.75; }) ?? null;
/**
 * The middle of what someone seated at T reaches over the table with the right hand, leaning no further than the table lets the body: 7 cm before them and 6 to their right, whichever
 * side they sit on; and how far round it, as its `reach`, by the length of their own arm (av: their figure). Measured 29 Dec on the lady, the nun, the alewife (0.49 m from shoulder to
 * wrist: 0.8), the rider and the man in the business suit (0.56: 0.93), the hand on a jug's handle everywhere within.
 */
export function lap(T, pos, av = null) {
  const [x, y, z] = T.toL(pos), side = Math.abs(z) - T.size[1] / 2 >= Math.abs(x) - T.size[0] / 2, s = Math.sign(side ? z : x);
  // (l: the same for the left hand, as far to that side)
  return Object.assign(T.toW(side ? [x + 0.06 * s, y, z - 0.07 * s] : [x - 0.07 * s, y, z - 0.06 * s]), { l: T.toW(side ? [x - 0.06 * s, y, z - 0.07 * s] : [x - 0.07 * s, y, z + 0.06 * s]) }, slight(av?.rig ? armOf(av) - 0.493 : 0));
}
/** How far someone reaches: `reach`, bent as far as they can; `one`, `two`: with a hand, or both at the sides of a thing they turn, leaning no more than 28 degrees or so (Dave, 29 Dec: "she is
 *  reaching too far and almost flattening herself on the table top ... Either she can easily reach it with a slight lean or she can stand up"). By how much longer their arm is than the lady's; measured on
 *  the alewife, the lady and the rider. */
const slight = (more) => ({ reach: REACH + 2 * more, one: 0.68 + more, two: 0.6 + 0.7 * more });
const armOf = (av) => { const r = av.rig, W = r.fk(), at = (n) => r.at(W, r.b[n]), d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); return d(at('RUpperArm'), at('RForearm')) + d(at('RForearm'), at('RHand')); };
const UPRIGHT = 0.8, SEATED = 0.05;   // s till they are up from the bench and begin; m beyond a slight lean's reach: any further, and they get up for it (her jug in the clip Dave made is 4 cm beyond: she stays seated, leaning 33 degrees)
const EASY = 0.78, reachOf = (P) => P.reach ?? REACH;    // (within this much of it one takes a cup up in comfort)
/** Where I sit (my own eyes go forward as I lean), or stand. */
const mySpot = (ctx) => { const av = ctx.avatarOf?.(ctx.myId?.()); return ctx.me?.() && av?.seat && av.pos ? av.pos : ctx.me?.(); };
/** Which of a table's own ways (0: x, 1: z) is across it for someone seated at pos. */
export const acrossOf = (T, pos) => { const [x, y, z] = T.toL(pos); return Math.abs(z) - T.size[1] / 2 >= Math.abs(x) - T.size[0] / 2 ? 1 : 0; };
/** Where the handle is of a thing standing so. */
const handleOf = (t, J) => { const g = gripOf(t); return [J.at[0] - Math.sin(J.yaw) * g, J.at[1], J.at[2] - Math.cos(J.yaw) * g]; };
/** How it is taken from P (a lap), as js/ascript/carry.js takeBy has it: 0: turned with both hands first, its handle pointing away; 1: with the right hand; -1: with the left, its handle out at that side. */
const taken = (at, yaw, P) => { const d = yaw - Math.atan2(at[0] - P[0], at[2] - P[2]), o = Math.atan2(Math.sin(d), Math.cos(d)); return Math.abs(o) > TURN.side ? 0 : o < -TURN.easy ? -1 : 1; };
/** How far the hand goes for a thing standing so, from P: to its handle, or to where that is once turned. */
const reachTo = (t, J, P) => { const k = taken(J.at, J.yaw, P); return k ? flat(handleOf(t, J), (k < 0 && P.l) || P) : flat(J.at, P); };
/** How much further than a slight lean P has to go for a thing at `at`, turned so, its handle g out from its middle (m; 0 or less: no further): with one hand, or both, to turn it first. */
export function strain(at, yaw, g, P) {
  const h = [at[0] - Math.sin(yaw) * g, 0, at[2] - Math.cos(yaw) * g], k = taken(at, yaw, P), S = P.one ? P : slight(0);
  return k ? flat(h, (k < 0 && P.l) || P) - S.one : flat(at, P) - S.two;
}
const gripOf = (t) => Math.hypot(t.d.held.at[0], t.d.held.at[2]);
/** The table I am at. */
export const mine = (ctx) => { const me = mySpot(ctx); return me ? tableOf(ctx.cacheL, me) : null; };
/** Can I take it up from where I sit. */
export function inReach(ctx, at, t = null) { const me = mySpot(ctx), T = me && ctx.seated?.() ? tableOf(ctx.cacheL, me) : null; const J = T && t && placeOn(ctx, t); return !!T && (J ? reachTo(t, J, lap(T, me)) : flat(at, lap(T, me))) <= reachOf(lap(T, me, ctx.avatarOf?.(ctx.myId?.()))) + 0.01; }   // (at: its handle; t: the thing itself)
/** What else stands on the tables now: [{ p, r }]. */
export function standing(ctx, thing) {
  const now = ctx.now();
  return ctx.cacheL.things.filter((t) => t !== thing && t.d.held && !(ctx.owned?.(t) && !ctx.owned(t).here)).map((t) => { const e = ctx.entryOf(t, 'taken'), v = e?.v; return !e || t.d.held.sips ? { p: t.base, r: wide(t) } : v.use === 'down' || v.use === 'pass' ? { p: v.at, r: wide(t) } : null; }).filter(Boolean);
}
/** Where a thing stands on a table: { at, yaw, T }, or null: in a hand, on its way, or on no table. */
export function placeOn(ctx, t) {
  const e = ctx.entryOf(t, 'taken'), at = !e ? t.base : isDown(e, ctx.now()) && ctx.now() - e.t >= e.v.secs * 1000 ? e.v.at : null, T = at && tableAt(ctx.cacheL, at);
  return T ? { at, yaw: e ? e.v.yaw : t.turn, T } : null;
}

/** Those seated at a table, but me: [{ id, name, pos (lap), fig }]; and whoever holds `t` beside it. */
function around(ctx, T, t) {
  const out = [], e = t && ctx.entryOf(t, 'taken');
  for (const id of ctx.people || []) { const av = ctx.figureAvatar?.(id); if (av?.seat && tableOf(ctx.cacheL, av.pos) === T) out.push({ id: `fig:${id}`, fig: id, pos: lap(T, av.pos, av) }); }
  for (const p of ctx.about?.() || []) if ((p.seated || (e && e.by === p.id && !isDown(e, ctx.now()))) && tableOf(ctx.cacheL, p.pos) === T) out.push({ id: p.id, name: p.name, pos: Object.assign(p.seated ? lap(T, p.pos, ctx.avatarOf?.(p.id)) : [...p.pos], { more: 0.1 }) });   // (a visitor may lean as they like, a little further)
  return out;
}

/** The best free place on table T for a thing r round, its handle g out from its middle, that P can set down there and Q take up from there, neither leaning more than slightly (but Q by `most` more, m, and
 *  a visitor as far as they may: `more`): { at, yaw }, or null. goal: who it is for in the end, as near to whom as may be (Dave, 29 Dec: "he could have moved it further toward me"). */
export function between(T, r, g, others, P, Q, goal = Q, most = 0) {
  let best = null, score = Infinity; const wide = acrossOf(T, Q), lenient = (X) => X.more ?? 0;
  for (let x = -T.size[0] / 2 + r + 0.01; x <= T.size[0] / 2 - r; x += 0.03) for (let z = -T.size[1] / 2 + r + 0.01; z <= T.size[1] / 2 - r; z += 0.03) {
    const at = T.toW([x, 0, z]); if ([...others, ...T.keep].some((o) => flat(o.p, at) < r + o.r + 0.02)) continue;
    const from = Math.atan2(at[0] - P[0], at[2] - P[2]);
    for (const turn of [0, 0.4, -0.4, 0.8, -0.8]) {          // (its handle within the hand of whoever sets it down, and as near the hand of the next as that lets it be)
      const yaw = from + turn, h = [at[0] - Math.sin(yaw) * g, 0, at[2] - Math.cos(yaw) * g], sp = strain(at, yaw, g, P), sq = strain(at, yaw, g, Q); if (sp > lenient(P) || sq > Math.max(most, lenient(Q)) || flat(h, P) < 0.2 || flat(h, Q) < 0.2) continue;
      const under = Math.max(0, ...others.map((o) => { const a = h[0] - Q[0], b = h[2] - Q[2], l = Math.hypot(a, b) || 1, t = Math.max(0, Math.min(l, ((o.p[0] - Q[0]) * a + (o.p[2] - Q[2]) * b) / l)); return o.r + 0.05 - Math.hypot(o.p[0] - Q[0] - (a / l) * t, o.p[2] - Q[2] - (b / l) * t); }));   // (a cup under the sleeve of whoever takes it next)
      // (near the one it is for, but not under their nose, whoever brings it would lean across them; past the middle of the table rather than either of them bending low)
      const s = Math.max(0.6, flat(h, goal)) + 0.8 * (Math.max(0, sp + 0.15) + Math.max(0, sq + 0.15)) + 0.6 * Math.abs([x, z][wide]) + 0.08 * Math.abs(turn) + 3 * under; if (s >= score) continue;
      if ([...others, ...T.keep].some((o) => flat(o.p, h) < o.r + 0.03)) continue;
      best = { at: at.map((v) => +v.toFixed(3)), yaw: +Math.atan2(Math.sin(yaw), Math.cos(yaw)).toFixed(3) }; score = s;
    }
  }
  return best;
}
/** The next hand: to where it is easily taken, or nearly, or just; nobody reaching further to pass it than a slight lean takes them, or if it can't be had so, 5 cm further, or 12 (up from the bench then: getUp). next(most, more): a route; had: can I take it up where it is. */
export const passes = (next, had) => next(0, 0) ?? next(0.05, 0) ?? next(0.05, 0.05) ?? (had ? null : next(0.1, 0.12) ?? next(0.17, 0.12));
/** Those at the table, each to lean by so much more. */
export const leaning = (people, more) => (more ? people.map((p) => ({ ...p, pos: Object.assign([...p.pos], p.pos, { more: Math.max(more, p.pos.more ?? 0) }) })) : people);
/** By whom it comes from where its handle is to `to`, in the fewest hands: { who, at, yaw, hands } of the first, or null. have: who has it in their hand, if anyone. */
export function route(T, r, g, others, people, from, have, to, most = 0) {   // (from: where it stands, { at, yaw })
  const far = (p) => strain(from.at, from.yaw, g, p);        // (how far each has to lean for it)
  // (from the one who asks back to the one who can reach it: whoever is found first has the fewest hands after them)
  const seen = new Set(), line = [{ pos: to, hands: 0 }];
  while (line.length) {
    const Q = line.shift();
    const next = people.filter((p) => !seen.has(p.id)).map((p) => ({ p, spot: between(T, r, g, others, p.pos, Q.pos, to, Q.pos === to ? most : 0) })).filter((c) => c.spot);
    const first = next.filter(({ p }) => (have ? p.id === have : far(p.pos) <= (p.pos.more ?? 0))).sort((a, b) => (have ? 0 : far(a.p.pos) - far(b.p.pos)))[0];
    if (first) return { who: first.p, ...first.spot, hands: Q.hands + 1 };
    for (const { p } of next) { seen.add(p.id); line.push({ pos: p.pos, hands: Q.hands + 1 }); }
  }
  return null;
}

/** The cup before me at the table I sit at, with something in it and in nobody's hand, or null. */
export function cupBefore(ctx) {
  const me = mySpot(ctx), T = me && ctx.seated?.() ? tableOf(ctx.cacheL, me) : null; if (!T) return null;
  const others = around(ctx, T, null).filter((p) => p.id !== ctx.myId?.()), my = lap(T, me);
  return ctx.cacheL.things.filter((t) => t.d.held?.sips?.of && !ctx.owned?.(t) && !ctx.entryOf(t, 'taken') && (ctx.host.prop(t, t.d.held.sips.of) || 0) > 0 && tableAt(ctx.cacheL, t.base) === T && flat(handleOf(t, { at: t.base, yaw: t.turn + handleWay(t.d.held) }), my) <= REACH * EASY
    && !others.some((p) => flat(p.pos, t.base) < flat(my, t.base))).sort((a, b) => flat(a.base, me) - flat(b.base, me))[0] ?? null;
}
/** My cup at the table I sit at, if it is empty or nearly so: { T, cup, of } */
function thirsty(ctx) {
  const me = mySpot(ctx); if (!me || !ctx.seated?.()) return null; const T = tableOf(ctx.cacheL, me); if (!T) return null;
  const mine = (t) => ctx.host.heldBy(t) === 'me', cup = ctx.cacheL.things.filter((t) => t.d.held?.sips?.of && !ctx.owned?.(t) && flat(t.base, me) < 0.8 && tableAt(ctx.cacheL, t.base) === T && (mine(t) || !ctx.entryOf(t, 'taken'))).sort((a, b) => mine(b) - mine(a) || flat(a.base, me) - flat(b.base, me))[0], of = cup?.d.held.sips.of;
  return cup && (ctx.host.prop(cup, of) || 0) <= LOW ? { T, cup, of, me: lap(T, me, ctx.avatarOf?.(ctx.myId?.())) } : null;
}
/** What of the kind can be asked for there: the one with something in it first, then the one nearest. */
function askable(ctx, { T, of, me }) {
  const has = (t) => (ctx.host.prop(t, of) || 0) > 0;
  return ctx.cacheL.things.filter((t) => t.d.held?.asks).map((t) => {
    const J = placeOn(ctx, t), e = ctx.entryOf(t, 'taken'); if (J) return J.T === T ? { t, J, far: reachTo(t, J, me) } : null;
    const who = e && !isDown(e, ctx.now()) && e.v.use !== 'pass' && around(ctx, T, t).find((p) => p.id === e.by); return who ? { t, who, far: flat(who.pos, me) } : null;
  }).filter(Boolean).sort((a, b) => has(b.t) - has(a.t) || a.far - b.far)[0] ?? null;
}

/** What can be asked for that stands on a table where my hand gets to it as I am: from my seat, or a step from where I stand; the nearest, or null. */
function byMe(ctx) {
  const me = mySpot(ctx); if (!me) return null; const T = ctx.seated?.() ? tableOf(ctx.cacheL, me) : null; if (ctx.seated?.() && !T) return null;
  const my = T && lap(T, me, ctx.avatarOf?.(ctx.myId?.()));
  return ctx.cacheL.things.filter((t) => t.d.held?.asks).map((t) => { const J = placeOn(ctx, t); return { t, far: !J || (T && J.T !== T) ? Infinity : T ? reachTo(t, J, my) - reachOf(my) : flat(J.at, me) - 1 }; }).filter((q) => q.far <= 0).sort((a, b) => a.far - b.far)[0]?.t ?? null;
}
/** The card's button: ask for it, or take it if it is by me already; null: no need, or none there. take(thing): as a tap on it. */
export function askButton(ctx, take) {
  const now = performance.now(); if (ctx.askAt && now - ctx.askAt.t < 300) return ctx.askAt.b; const say = (b) => { ctx.askAt = { t: now, b }; return b; };
  if (!ctx.cacheL?.tables?.length || ctx.heldMap && ctx.cacheL.byId.get(ctx.heldMap.get('me'))?.d.held.pours) return say(null);
  // (one by me can be taken up whether or not my cup is empty, and though I have asked for it to come nearer: Dave, 29 Dec: "If the jug is near me I should be able to pick it up")
  const by = () => { const t = byMe(ctx); return say(t ? { of: t, label: `Take up ${t.name}`, text: `${cap(t.name)} is before you`, run: () => take(t) } : null); };
  if (ctx.asking) return by();
  const w = thirsty(ctx), a = w && askable(ctx, w); if (!a) return by();
  const cup = (ctx.host.prop(w.cup, w.of) || 0) > 0 ? 'Your cup is nearly empty' : 'Your cup is empty';
  if (a.J && a.far <= reachOf(w.me)) return say({ of: a.t, label: `Take up ${a.t.name}`, text: `${cup}, and ${a.t.name} is before you`, run: () => take(a.t) });
  return say({ label: a.t.d.held.asks, text: cup, run: () => { ctx.engage(); ctx.askAt = null; ctx.asking = { t: a.t, of: w.of, hands: 0, sending: false }; } });
}
/** The property that says how much is in a thing one pours from, or null. What was in it is gone once it is back at its own place, put there or by itself after ten minutes (Dave, 29 Dec: "make the jug go back empty"): package.js prop(). */
export const inIt = (t) => (t?.d?.held?.pours && t.d.parts?.find((p) => p.level)?.level.of) || null;
/** (taken from its own place to be passed: what an earlier round left in it is not to come back) */
function rinsed(ctx, t) { const p = inIt(t); if (p && !ctx.entryOf(t, 'taken') && ctx.entryOf(t, p)) ctx.send(`${t.id}.${p}`, null); }
/** Does it stand on the table I sit at (or is it on its way over it), further than I reach: then a tap asks for it, and nobody is walked round the table (Dave, 29 Dec: "I tapped on the jug and instead of picking it up I was made to stand and walk around the table"). */
export function tooFar(ctx, t) {
  const me = mySpot(ctx); if (!t?.d?.held?.asks || !me || !ctx.seated?.() || ctx.host.heldBy(t) === 'me' || (ctx.heldMap && ctx.cacheL.byId.get(ctx.heldMap.get('me'))?.d.held.pours)) return false;
  const T = tableOf(ctx.cacheL, me), J = T && placeOn(ctx, t), e = ctx.entryOf(t, 'taken'); if (!T) return false;
  if (!J) return !!e && ['down', 'pass'].includes(e.v?.use) && ctx.now() - e.t < e.v.secs * 1000 && tableAt(ctx.cacheL, e.v.at) === T;   // (on its way)
  const h = handleOf(t, J); return J.T === T && !inReach(ctx, h, t) && (flat(h, ctx.me()) > 1.04 || around(ctx, T, t).some((p) => p.id !== ctx.myId?.()));   // (alone there, one leans a little further)
}
/** Ask for it, to take it up once it is before me: true, or false if it is not one to ask for. */
export function askFor(ctx, t) {
  if (!tooFar(ctx, t)) return false; if (ctx.asking?.t === t) { ctx.asking.take = true; return true; } if (ctx.asking?.sending) return true;
  const T = tableOf(ctx.cacheL, mySpot(ctx)), of = ctx.cacheL.things.find((q) => q.d.held?.sips?.of && tableAt(ctx.cacheL, q.base) === T)?.d.held.sips.of ?? null;
  ctx.askAt = null; ctx.asking = { t, of, hands: 0, sending: false, take: true }; return true;
}
/** What a visitor asks me to pass on, as a card; null: nothing. */
export function askedOfMe(ctx) {
  const my = ctx.myId?.(); if (my == null || !ctx.cacheL) return null;
  for (const t of ctx.cacheL.things) {
    const e = t.d.held?.asks ? ctx.entryOf(t, 'wanted') : null, v = e?.v; if (!v || v.who !== my) continue;
    const J = placeOn(ctx, t), mine = ctx.host.heldBy(t) === 'me'; if (!J && !mine) continue;
    return { text: `${v.name} would like ${t.name}`, buttons: [{ label: 'Pass it along', run: () => {
      ctx.engage(); rinsed(ctx, t); if (mine) ctx.heldMap.delete('me');
      const val = mine ? { use: 'down', at: v.at, yaw: v.yaw, secs: DOWN, ...inHandOf(ctx.entryOf(t, 'taken')) } : pass(my, J, v, ctx.avatarOf?.(my), !!getUp(ctx, t, ctx.avatarOf?.(my), J, v));
      return Promise.resolve(ctx.sendIf(`${t.id}.taken`, { v: val, until: ctx.now() + KEEP }, { seen: ctx.stampOf(t, 'taken') })).then((why) => { if (why) ctx.say(`${t.name} was taken first`); });
    } }] };
  }
  return null;
}
/** Where someone is once up from the bench. */
const risen = (av) => [av.pos[0] + 0.2 * Math.sin(av.yaw), av.pos[1], av.pos[2] + 0.2 * Math.cos(av.yaw)];
/** Must someone seated get up to come at a thing standing so, and to put it there after (`to`), not to bow low over the table: { pos (theirs, up), secs }, or null. */
export function getUp(ctx, t, av, ...where) {
  const T = av?.seat && av.pos ? tableOf(ctx.cacheL, av.pos) : null; if (!T) return null; const P = lap(T, av.pos, av);
  return where.some((J) => strain(J.at, J.yaw, gripOf(t), P) > SEATED) ? { pos: risen(av), secs: UPRIGHT } : null;
}
/** (av: whoever passes it; its handle turned to them first if need be) */
const pass = (who, J, to, av, up = false) => { const pos = up ? risen(av) : av?.pos, { hand, turn } = pos ? takeBy(J.at, J.yaw, pos, av.yaw) : { hand: 'R', turn: null }; return { use: 'pass', who, ...(hand === 'L' ? { hand } : {}), from: { at: J.at, yaw: turn ? turn.to : J.yaw }, at: to.at, yaw: to.yaw, ...(turn ? { turn } : {}), ...(up ? { rise: UPRIGHT } : {}), secs: +((up ? UPRIGHT : 0) + putOff(turn) + UP + DOWN).toFixed(3) }; };

/** Has a made-up person a hand free for it: not lifting their own cup now, nor about to. */
function free(ctx, p) {
  const own = ctx.cacheL.things.find((t) => t.d.held?.sips && ctx.owned?.(t)?.id === p.fig); if (!own) return true;
  const d = doing(true, 0, ctx.now(), own.d.held, own.id, true); return d.mode === 'carry' && d.past > 2.2 && d.next > UP + DOWN + 5;
}
/** Each frame, in the page of whoever asks: the next hand, till it is before them. */
export function step(ctx, take = null) {
  const A = ctx.asking; if (!A || A.sending) return;
  const { t } = A, me = mySpot(ctx), want = ctx.entryOf(t, 'wanted'), mineToo = want?.v.by === ctx.myId?.(), end = (say) => { ctx.asking = null; ctx.askAt = null; if (mineToo) ctx.send(`${t.id}.wanted`, null); if (say) ctx.say(say); };
  if (!me || !ctx.seated?.() || ctx.host.heldBy(t) === 'me') return end();   // (or I have taken it up myself)
  const e = ctx.entryOf(t, 'taken'); if (e?.v && ['down', 'pass'].includes(e.v.use) && ctx.now() - e.t < e.v.secs * 1000) return;   // (on its way)
  const J = placeOn(ctx, t), T = tableOf(ctx.cacheL, me); if (!T || (J && J.T !== T)) return end(`${cap(t.name)} has gone from the table`);
  const arm = lap(T, me, ctx.avatarOf?.(ctx.myId?.())), far = J ? reachTo(t, J, arm) : Infinity, others = around(ctx, T, t), by = J ? null : e?.by ?? null;
  // (to where it is easily taken; failing that, to where one can just take it)
  const next = (most, more) => { const N = A.hands < 8 ? route(T, wide(t), gripOf(t), standing(ctx, t), leaning(others, more), J, by, arm, most) : null; return N && J && flat(N.at, J.at) < 0.08 ? null : N; }, R = J && strain(J.at, J.yaw, gripOf(t), arm) <= 0.06 ? null : passes(next, far <= reachOf(arm));
  if (J && !R && far <= reachOf(arm)) {
    if (A.take && take) { end(); take(t); return; }          // (tapped: it is taken up)
    const left = ctx.host.prop(t, A.of) || 0;
    return end(left <= 0 ? `Here is ${t.name}, but it is empty: take it up, and fill it for the table` : left <= 1 ? `Here is ${t.name}, with only a little left: take it up and pour, then fill it for the table` : `Here is ${t.name}: take it up, and pour`);
  }
  if (A.asked) { if (!samePlace(ctx, t, A.asked)) A.asked = null; else if (ctx.now() < A.until) return; else return end(`${A.name || 'Nobody'} did not pass ${t.name}: go round the table for it`); }
  A.since ??= ctx.now(); if (!R && !A.hands && ctx.now() - A.since < 45000 && [...(ctx.people || [])].some((id) => !ctx.figureAvatar?.(id))) { if (!A.told) { A.told = true; ctx.say('The others are still coming in: you will be passed it when they have sat down'); } return; }   // (the made-up people are still coming in)
  if (!R) return end(others.length ? `Nobody at the table can pass you ${t.name}: go round for it` : `There is nobody at the table to pass you ${t.name}: go round for it`);
  if (R.who.fig && !free(ctx, R.who)) return;
  A.hands++; A.sending = true;
  const done = (why) => { A.sending = false; if (why && A.hands > 6) end(); };
  if (R.who.fig) { rinsed(ctx, t); if (A.hands === 1) ctx.say(`You ask for ${t.name}`); Promise.resolve(ctx.sendIf(`${t.id}.taken`, { v: pass(R.who.id, J, R, ctx.figureAvatar?.(R.who.fig), !!getUp(ctx, t, ctx.figureAvatar?.(R.who.fig), J, R)), until: ctx.now() + KEEP }, { seen: ctx.stampOf(t, 'taken') })).then(done); return; }
  A.asked = J ? J.at.join() : `in ${by}`; A.name = R.who.name; A.until = ctx.now() + WAIT; ctx.say(`You ask ${R.who.name || 'your neighbour'} for ${t.name}`);
  Promise.resolve(ctx.send(`${t.id}.wanted`, { v: { by: ctx.myId?.(), name: ctx.who?.().name || 'Someone', who: R.who.id, at: R.at, yaw: R.yaw }, until: ctx.now() + WAIT })).then(done);
}
const samePlace = (ctx, t, was) => { const J = placeOn(ctx, t), e = ctx.entryOf(t, 'taken'); return was === (J ? J.at.join() : `in ${e?.by}`); };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
