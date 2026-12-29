// A jug turned on the table with both hands till its handle is easily taken (Dave, 29 Dec), and where a jug is put on a table (js/ascript/carry.js, passing.js).
import { turnFor, takeBy, handOf, turning, doing, putOff, handleWay, swingOf, heldTurn, TURN, UP, DOWN } from './ascript/carry.js';
import { between, lap, acrossOf, route, cupBefore, tooFar, askFor } from './ascript/passing.js';
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } }, D = 180 / Math.PI, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
for (const face of [0, 2]) for (let deg = -180; deg < 180; deg += 10) {
  const me = [1, 0, 2], at = [1 + Math.sin(face) * 0.7, 0.78, 2 + Math.cos(face) * 0.7], yaw = face + deg / D, T = turnFor(at, yaw, me, face), w = `handle ${deg} round, facing ${face}`;
  if (!T) { ok(Math.abs(deg) < 80, `${w}: turned`); continue; }
  ok(Math.abs(wrap(T.from - yaw)) < 1e-2, `${w}: from where it is`); ok(Math.abs(wrap(T.to - T.line)) <= TURN.right + 1e-2, `${w}: the handle ends toward the right shoulder`); ok(!turnFor(at, T.to, me, face), `${w}: and is then easily taken`);
  let was = null; for (let t = 0; t <= T.secs; t += 0.02) {
    const q = turning(T, t); if (was) { ok(Math.abs(q.yaw - was.yaw) < 0.09, `${w}: turned smoothly`); for (const s of ['R', 'L']) ok(Math.abs(q.hands[s].a - was.hands[s].a) < 0.12, `${w}: hand ${s} smooth at ${t.toFixed(2)}`); }
    for (const s of ['R', 'L']) { if (q.hands[s].clear < 0.05 && q.on > 0.99 && !(q.over > 0)) ok(Math.abs(wrap(q.hands[s].a - q.yaw - Math.PI)) > 40 / D, `${w}: hand ${s} clear of the handle`); ok(Math.abs(q.hands[s].off) < 96 / D, `${w}: hand ${s} not reaching round behind`); }
    if (was && q.hands.R.clear < 1e-3 && was.hands.R.clear < 1e-3) ok(Math.abs(q.hands.R.a - was.hands.R.a - (q.yaw - was.yaw)) < 1e-6, `${w}: the hands go with it`);
    ok(q.over > 0 || Math.abs(Math.abs(wrap(q.hands.R.a - q.hands.L.a)) - Math.PI) < 1e-6, `${w}: hands across from each other`);
    was = q;
  }
  ok(Math.abs(was.yaw - T.to) < 0.02 && was.over > 0.99, `${w}: done`);
  const v = { use: 'up', at, yaw: T.to, turn: T, secs: putOff(T) + UP }, m = (s, u = v) => doing(u, 0, s * 1000, { at: [0, 0, 0] }, 'jug', false).mode;
  ok(m(1) === 'turn' && m(T.secs + 0.05) === 'up' && m(v.secs + 0.1) === 'carry', `${w}: turned, taken up, carried`);
  const p = { use: 'pass', from: { at, yaw: T.to }, at: [0, 0, 0], yaw: 0, turn: T, secs: putOff(T) + UP + DOWN }; ok(m(1, p) === 'turn' && m(T.secs + 0.05, p) === 'up' && m(putOff(T) + UP + 0.1, p) === 'down' && doing(p, 0, p.secs * 1000 + 50, { at: [0, 0, 0] }, 'jug', false).done, `${w}: turned, then passed`);
}
// a jug is taken with the hand its handle is out to, and turned no further than that takes (the clip Dave made, 29 Dec)
{ const me = [1, 0, 2], by = (deg, x = 0, face = 0.7) => { const f = [Math.sin(face), Math.cos(face)], at = [me[0] + f[0] * 0.65 + x * f[1], 0.78, me[2] + f[1] * 0.65 - x * f[0]]; return { ...takeBy(at, face + deg / D, me, face), at, face }; };
  let left = 0, right = 0, turned = 0;
  for (const face of [0, 2, -2.5]) for (let deg = -180; deg < 180; deg += 5) {
    const q = by(deg, 0, face), o = by(-deg, 0, face), w = `handle ${deg} round`, m = q.hand === 'L' ? 1 : -1; if (q.hand === 'L') left++; else right++;
    ok(Math.abs(q.turn?.secs - o.turn?.secs) < 1e-6 || (!q.turn && !o.turn), `${w}: as much to do as in a looking glass`); if (Math.abs(deg) > 65 && Math.abs(deg) < 175) ok(q.hand !== o.hand, `${w}: and with the other hand`);
    if (!q.turn) continue; turned++; const T = q.turn, by2 = Math.abs(T.to - T.from) * D;
    ok(by2 < 82, `${w}: turned by no more than a quarter: ${by2.toFixed(0)}`); const again = takeBy(q.at, T.to, me, face); ok(!again.turn && again.hand === q.hand, `${w}: and then taken with that hand`);
    let was = null; for (let t = 0; t <= T.secs; t += 0.02) { const u = turning(T, t); if (was !== null) ok(Math.abs(u.yaw - was) < 0.09, `${w}: turned smoothly`); was = u.yaw; } ok(Math.abs(was - T.to) < 0.02, `${w}: done`);
    const v = { use: 'up', at: q.at, yaw: T.to, turn: T, ...(q.hand === 'L' ? { hand: 'L' } : {}), secs: putOff(T) + UP }; for (const t of [0.5, T.secs + 0.1, v.secs + 1]) ok(doing(v, 0, t * 1000, { at: [0, 0, 0] }, 'jug', false).hand === q.hand, `${w}: in the one hand throughout`);
  }
  ok(left && right && turned && turned < (left + right) / 2, `either hand, and mostly not turned: ${left} ${right} ${turned}`); ok(handOf(true) === 'R' && handOf({ hand: 'L' }) === 'L' && handOf(null) === 'R', 'the right hand if nothing is said');
  const his = takeBy([0.111, 0.79, 0.686], Math.atan2(0.111 - 0.18, 0.686) - 133.7 / D, [0, 0, 0], 0); ok(his.hand === 'L' && Math.abs(Math.abs(his.turn.to - his.turn.from) * D - 27) < 6, `the jug of Dave's clip: the left hand, turned about as far (24 degrees there): ${JSON.stringify(his)}`); }
// half way across the table, whichever side one sits
{ const T = { size: [3, 0.6], keep: [], toW: (p) => p, toL: (p) => p }, L = (x, s) => lap(T, [x, -0.77, 0.72 * s]);
  for (const [a, b] of [[L(0, 1), L(0.65, 1)], [L(0, 1), L(0.3, -1)], [L(-0.6, -1), L(0, -1)]]) { const s = between(T, 0.084, 0.105, [], a, b); ok(s && Math.abs(s.at[2]) < 0.13, `put half way across, or a little beyond, for nobody to bow low: ${JSON.stringify(s)}`); }
  ok(acrossOf(T, [0, -0.77, 0.7]) === 1 && acrossOf(T, [1.9, -0.77, 0]) === 0, 'which way is across');
  ok(route(T, 0.084, 0.105, [], [{ id: 'b', pos: L(1.2, -1) }, { id: 'a', pos: L(0, 1) }], { at: [0, 0, 0.1], yaw: Math.PI }, null, L(0.6, 1))?.who.id === 'a', 'taken by the one who comes at it easily'); }
// a mug held by its handle as a jug is, the hand swinging across smoothly on the way to the mouth and back
{ const mug = { at: [-0.081, 0.055, 0], bar: 0.006, sips: { every: 25, of: 'ale' } }, jug = { at: [0, 0.13, -0.1], bar: 0.009 }, cup = { at: [-0.055, 0.055, 0], sips: { every: 25, of: 'water' } };
  ok(Math.abs(handleWay(mug) - Math.PI / 2) < 1e-6 && handleWay(jug) === 0 && handleWay(cup) === 0, 'only a mug with a handle of its own is turned to the hand');
  const low = swingOf({ mode: 'carry' }, mug); let most = 0, was = null;
  for (let t = 0; t <= 3.5; t += 0.02) { const d = { mode: 'sip', t, secs: 3.5 }, a = swingOf(d, mug); most = Math.max(most, a); ok(was === null || Math.abs(a - was) < 0.06, `the swing is smooth at ${t.toFixed(2)}`); ok(Math.abs(heldTurn(d, mug) - a + Math.PI / 2) < 1e-6, 'and the mug goes with it'); was = a; }
  ok(Math.abs(swingOf({ mode: 'sip', t: 0, secs: 3.5 }, mug) - low) < 1e-6 && Math.abs(was - low) < 0.02 && Math.abs(most * D - 80) < 1, 'from the table and back to it, across at the mouth'); ok(swingOf({ mode: 'sip', t: 1.7, secs: 3.5 }, cup) === 0, 'a cup with no handle: as before'); }
// the cup before someone seated, which they drink from by themselves
{ const T = { size: [3, 0.6], keep: [], toW: (p) => p, toL: (p) => p }, mug = (id, x, z) => ({ id, base: [x, 0, z], turn: z > 0 ? Math.PI : 0, d: { held: { at: [-0.081, 0.055, 0], bar: 0.006, sips: { of: 'ale', every: 25 } } } });
  const ask = ({ ale = { a: 6, b: 6, c: 6 }, taken = [], owned = [], seated = true, about = [] } = {}) => cupBefore({ me: () => [0, -0.77, 0.72], seated: () => seated, cacheL: { tables: [T], things: [mug('a', 0.1, 0.2), mug('b', 0.7, 0.2), mug('c', 0.1, -0.2)] },
    entryOf: (t) => (taken.includes(t.id) ? { v: true } : null), owned: (t) => owned.includes(t.id), host: { prop: (t) => ale[t.id] }, myId: () => 1, people: [], about: () => about })?.id ?? null;
  ok(ask() === 'a', 'the one before me'); ok(ask({ ale: { a: 0, b: 0, c: 0 } }) === null, 'none with nothing in it'); ok(ask({ seated: false }) === null, 'not standing'); ok(ask({ taken: ['a'] }) !== 'a' && ask({ owned: ['a'] }) !== 'a', "not another's");
  ok(ask({ taken: ['a', 'c'], about: [{ id: 2, seated: true, pos: [0.7, -0.77, 0.72] }] }) === null, "not the one before my neighbour"); }
// a jug asked for goes as far toward whoever asked as each can take it, by their own reach
{ const T = { size: [3, 0.6], keep: [], toW: (p) => [...p], toL: (p) => p }, P = (x, z, reach) => Object.assign(lap(T, [x, -0.77, z]), { reach, one: 0.68 + (reach - 0.78) / 2, two: 0.6 + 0.35 * (reach - 0.78), more: 0.05 }), man = P(-0.325, -0.72, 0.9), woman = P(0.325, 0.72, 0.78), me = P(0.975, 0.72, 0.9);
  const a = between(T, 0.084, 0.121, [], man, woman, me), b = between(T, 0.084, 0.121, [], Object.assign(P(-0.325, -0.72, 0.78), { more: 0.12 }), Object.assign([...woman], woman, { more: 0.12 }), me); ok(a?.at[0] > 0.15 && b, `the man, and one with shorter arms, up from the bench: ${JSON.stringify([a, b])}`);
  const R = route(T, 0.084, 0.121, [], [{ id: 'man', pos: man }, { id: 'woman', pos: woman }], { at: [-0.7, 0, 0], yaw: 0 }, null, me, 0.05); ok(R?.who.id === 'man' && R.hands === 2 && R.at[0] > 0.15, `by the man and then the woman: ${JSON.stringify(R)}`); }
// a tap on a jug from one's seat: taken if it is near, asked for if not (Dave, 29 Dec: "If the jug is near me, I should take hold of it, otherwise, tapping on a jug signifies a request for it to be passed to me")
{ const T = { size: [3, 0.6], keep: [], toW: (p) => p, toL: (p) => p }, make = ({ x = 0, z = 0, seated = true, others = [{ id: 2, seated: true, pos: [0.7, -0.77, 0.72] }], entry = null } = {}) => { const jug = { id: 'jug', name: 'the jug', base: [x, 0, z], turn: 0, d: { held: { at: [0, 0.134, -0.121], bar: 0.009, pours: {}, asks: 'Ask' } } };
    return { jug, ctx: { me: () => [0, -0.77, 0.72], seated: () => seated, cacheL: { tables: [T], things: [jug], byId: new Map([['jug', jug]]) }, entryOf: (t, k) => (k === 'taken' ? entry : null), owned: () => null, host: { prop: () => 6, heldBy: () => null }, now: () => 1000, myId: () => 1, people: [], about: () => others } }; };
  const far = (o) => { const { ctx, jug } = make(o); return tooFar(ctx, jug); };
  ok(!far({ x: 0.05, z: 0.1 }), 'before me: taken'); ok(far({ x: 1.3 }) && far({ x: -1.3, z: -0.2 }), 'at the far end: asked for'); ok(!far({ x: 1.3, seated: false }), 'standing: walked to, as before');
  ok(far({ entry: { t: 500, by: 2, v: { use: 'pass', at: [0, 0, 0], yaw: 0, secs: 4 } } }), 'on its way to me: waited for'); ok(!far({ x: 0.62, z: 0.1, others: [] }), 'alone, one leans a little further');
  const { ctx, jug } = make({ x: 1.3 }); ok(askFor(ctx, jug) && ctx.asking?.t === jug && ctx.asking.take, 'asked for, to be taken up when it comes'); const A = ctx.asking; ok(askFor(ctx, jug) && ctx.asking === A, 'and once is enough'); }
// carrying a jug, set down where the table is tapped (Dave, 29 Dec: "When carrying the jug a tap on the table signifies a request to put it down on the table at that location")
{ const { roomOn } = await import('./ascript/package.js'), T = { base: [0, 0, 0], size: [3, 0.6], keep: [], toW: (p) => p, toL: (p) => p }, held = { at: [0, 0.134, -0.121], bar: 0.009, pours: {}, stands: 'Set down' }, jug = { id: 'jug', name: 'the jug', base: [9, 0, 9], turn: 0, d: { held } }, cup = { id: 'cup', base: [0.3, 0, 0.1], turn: 0, d: { held: { at: [-0.081, 0.055, 0], sips: { of: 'ale' } } } };
  const put = (want, { seated = true, me = [0, -0.77, 0.72] } = {}) => { const av = { seat: seated, pos: me, yaw: Math.PI }; return roomOn({ me: () => me, seated: () => seated, myId: () => 1, avatarOf: () => av, cacheL: { tables: [T], things: [jug, cup], byId: new Map() }, entryOf: () => null, now: () => 0 }, jug, want); }, off = (q, w) => Math.hypot(q.at[0] - w[0], q.at[2] - w[2]);
  for (const w of [[0, 0, 0.1], [0.12, 0, 0.13], [-0.25, 0, 0.05]]) { ok(off(put(w), w) < 0.002, `seated, just there: ${w}`); ok(off(put(w, { seated: false, me: [w[0], -0.77, 0.75] }), w) < 0.002, `on my feet, just there: ${w}`); }
  const c = put([0.3, 0, 0.1]); ok(off(c, [0.3, 0, 0.1]) > 0.08 && off(c, [0.3, 0, 0.1]) < 0.3, `on a cup: beside it: ${c.at}`); const f = put([1.3, 0, 0]); ok(f && f.at[0] > 0.3 && off(f, [1.3, 0, 0]) > 0.3, `out of reach: as near as I can: ${f?.at}`); ok(!put([0, 0, 2]), 'not on the table'); }
// the body leans no further than the table lets it
{ const { Rig } = await import('./pose-tools.js'); ok(typeof Rig.prototype.trunkIn === 'function' && Rig.prototype.trunkIn.call({}, []) === -1, 'nothing to keep out of: clear'); }
console.log(`${n - bad} of ${n} checks`); process.exit(bad ? 1 : 0);
