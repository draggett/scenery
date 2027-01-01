// The gin rummy package through the real activity host: two pages and one who watches, with the dealer (js/card-dealer.js, the same as the server's:
// py/test_cards.py), and a game against the partner.   node js/activities/gin-rummy/gin-rummy-package.test.mjs
import { readFileSync } from 'node:fs';
let pass = 0, fail = 0; const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
globalThis.fetch = async (u) => { const t = readFileSync(new URL(u), 'utf8'); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const store = {}; globalThis.sessionStorage = { getItem: (k) => store[`${turnOf}${k}`] ?? null, setItem(k, v) { store[`${turnOf}${k}`] = v; } }; let turnOf = '';
const ctx2d = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ getContext: () => ctx2d, width: 0, height: 0 }) };
const SITE = JSON.parse(readFileSync(new URL('../../../scenes/park/site.json', import.meta.url), 'utf8'));
const { ActivityHost } = await import('../../activities.js'), { CardTable } = await import('../../card-dealer.js');
const G = await import('./gin.js'), O = await import('./objects.js'), { roundOf } = await import('./box.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seed = 3; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const server = { T: null, pages: [], told: [],
  cards(from, act, what, ref) { setTimeout(() => {
    const T = this.T ?? new CardTable(rnd), why = T.do(from.id, from.name, JSON.parse(JSON.stringify(what))); if (why) return from.cb({ type: 'cards-refused', scene: 'park', act, why, ref }); this.T = T; this.tell(act, from, ref); }, 1); },
  tell(act, from, ref) { const T = this.T, none = !Object.keys(T.seats).length; for (const p of this.pages) { const m = { type: 'cards', scene: 'park', act, table: none ? null : T.view(p.id), ...(p === from ? { ref } : {}) }; this.told.push([p.id, m]); p.cb(m); } if (none) this.T = null; } };
const draws = {};
function page(id, name) {
  const said = [], P = { id, name, said, sat: null, at: [0, 0, 0], figures: {},
    presence: { id, name, connected: true, sendAct: () => true, sendCards: (scene, act, what, ref) => { server.cards(P, act, what, ref); return true; } },
    renderer: { setDrawMatrix: (i, m) => { (draws[id] ??= {})[i] = m; } }, model: () => null, site: () => SITE, lights: () => null, scene: () => null, me: () => P.at, walkTo: (p, then) => (typeof then === 'function' ? then() : then?.act?.()),
    ray: () => null, whereOf: () => [0, 0, 0], skills: { face() {}, sit: (t) => { P.sat = t.id; return null; }, step: () => Promise.resolve(), overview: () => Promise.resolve(true) }, walking: () => false, now: () => Date.now(), sceneKey: () => 'park', animals: () => [], setStatus: (t) => said.push(t), busy: () => true, panel: null,
    figure: (n, s) => { P.figures[n] = s; } };
  P.host = new ActivityHost(P); P.cb = (m) => P.host.onCards(m); server.pages.push(P); return P;
}
const A = page(1, 'Ann'), B = page(2, 'Bea'), C = page(3, 'Cy');
for (const P of [A, B, C]) ok(await P.host.load(['gin-rummy']) === 1, `it loads in ${P.name}'s page`);
const act = (P) => P.host.acts[0], table = (P) => act(P).ctx.host.objects('table')[0], T = (P) => act(P).ctx.cards.view(), S = (P) => roundOf(T(P));
for (const P of [A, B, C]) { act(P).stage.props(act(P).ctx); act(P).ctx.quick = 2; const c = act(P).ctx; P.at = [...table(P).pos]; void c; }
const card = (P) => act(P).stage.card(act(P).ctx, act(P).state, { thing: table(P), label: 'table' }), labels = (P) => card(P).buttons.map((b) => b.label).join(',');
const press = async (P, label) => { turnOf = P.name; const b = card(P).buttons.find((x) => x.label.startsWith(label)); if (!b) throw new Error(`no "${label}" on ${P.name}'s card: ${labels(P)} (${card(P).text})`); b.run(); await sleep(12); };
const tap = async (P, id) => { turnOf = P.name; card(P).hand.tap(id); await sleep(12); }, spot = async (P, n) => { turnOf = P.name; act(P).stage.use(act(P).ctx, { thing: act(P).ctx.host.objects('spot').find((s) => s.fixed.place === n) }); await sleep(12); };
const frame = (P) => { turnOf = P.name; act(P).stage.update(act(P).ctx, act(P).state, 0.016); };

ok(/nobody is playing/.test(card(A).text) && labels(A) === 'Play gin rummy,From above', `at first: ${card(A).text}`);
await press(A, 'Play gin rummy'); ok(A.sat === 'seat-a' && T(B).seats.a.name === 'Ann' && /Rose plays/.test(labels(A)), 'Ann sits; Rose may be asked');
await press(B, 'Play gin rummy'); ok(B.sat === 'seat-b' && /Deal the cards/.test(labels(A)) && /Deal the cards/.test(labels(B)), 'Bea sits opposite');
ok(/Ann and Bea are playing/.test(card(C).text) && labels(C) === 'From above', 'Cy sees who plays'); await spot(C, 'stock'); ok(!C.said.length, 'and only looks on');
for (const P of [A, B, C]) frame(P);
await press(B, 'Deal the cards'); ok(card(A).hand.cards.length === 10 && card(B).hand.cards.length === 10 && !card(C).hand, 'ten cards each, shown to each alone');
{ const theirs = server.T.hands.b, told = server.told.filter(([id]) => id !== 2).map(([, m]) => m.table?.hands.b); ok(told.includes(10) && !told.some(Array.isArray), 'no other page was told Bea\'s hand'); ok(theirs.every((c) => card(B).hand.cards.some((h) => h.n === c)), 'and she sees all of it'); }
for (let k = 0; k < 3; k++) for (const P of [A, B, C]) frame(P);
{ const D = act(C).ctx.deck; ok(D.stock.length === 31 && D.hands.a.length === 10 && D.hands.b.every((t) => t.code === null) && D.pile[0].code === T(C).pile[0], 'Cy\'s page draws backs for what it has not been told'); ok(act(A).ctx.deck.hands.a.every((t) => t.code !== null) && act(A).ctx.deck.hands.b.every((t) => t.code === null), 'Ann\'s: her own faces, not Bea\'s'); }
// a hand played by taps, each thinking as Rose does
const who = (s) => (s === 'a' ? A : B); let steps = 0;
{ const w = who(G.other(S(A).turn)); await spot(w, 'stock'); ok(/turn/.test(w.said.at(-1)), `out of turn: ${w.said.at(-1)}`); }
while (S(A).phase !== 'over' && S(A).phase !== 'knocked' && steps++ < 150) {
  const s = S(A).turn, P = who(s), d = G.think(T(P).hands[s], S(P), T(P).pile.at(-1)), seq = T(P).seq;
  if (d.take === 'pass') await press(P, 'Pass'); else if (d.take === 'stock') await spot(P, 'stock'); else if (d.take === 'pile') await spot(P, 'pile');
  else { await tap(P, `card-${d.throw}`); if (steps < 4) ok(card(P).hand.cards.find((c) => c.on)?.n === d.throw, 'chosen'); if (d.knock) await press(P, G.best(T(P).hands[s].filter((c) => c !== d.throw)).points ? 'Knock' : 'Gin!'); else if (steps % 2) await tap(P, `card-${d.throw}`); else await press(P, 'Throw it'); }
  if (T(P).seq === seq) { ok(false, `${P.name} could not ${JSON.stringify(d)}: ${P.said.at(-1)}`); break; } for (const Q of [A, B, C]) frame(Q);
}
for (let k = 0; k < 12; k++) { for (const P of [A, B, C]) frame(P); await sleep(6); }
ok(S(C).phase === 'over' && !S(C).foul, `the hand ends: ${card(C).text}`); ok(S(A).result.none || (S(A).score.a + S(A).score.b === S(A).result.points && Array.isArray(T(C).hands.a) && Array.isArray(T(C).hands.b)), 'both hands lie open, and the score is counted');
ok(new Set([...act(C).ctx.deck.hands.a, ...act(C).ctx.deck.hands.b, ...act(C).ctx.deck.pile].map((t) => t.code)).size === 20 + T(C).pile.length, 'every open card is drawn once');
{ const g = O.groupsOf(T(A), S(A), 'a').flat().concat(O.groupsOf(T(A), S(A), 'b').flat()); ok(S(A).result.none || new Set(g).size === 20, 'all twenty laid out'); for (const s of ['a', 'b']) for (const [, p] of O.laidOut(s, O.groupsOf(T(A), S(A), s))) if (Math.abs(p.p[0]) > 0.25) ok(false, `off the mat: ${p.p}`); }
await press(A, 'Deal the next hand'); ok(S(B).phase === 'offer' && S(B).round === 2, 'and on');
await press(B, 'Leave the game'); ok(/Nobody is across/.test(card(A).text) && /Rose plays/.test(labels(A)), 'Bea leaves: Rose may take her place'); frame(C);
await press(A, 'Rose plays'); ok(T(C).seats.b.name === 'Rose' && T(C).seats.b.bot, 'Rose does'); frame(A); frame(C); ok(A.figures['gin-rummy:partner']?.body === 'female_adult_09' && C.figures['gin-rummy:partner']?.seat?.id === 'seat-b', 'and sits there in every page');
ok(card(A).hand.cards.every((c) => T(A).hands.a.includes(c.n)), 'her cards are not shown to Ann');
steps = 0; act(A).ctx.deck.dealt = 0;
while (S(A).phase !== 'over' && steps++ < 600) { frame(A); frame(C); if (S(A).turn === 'a' && S(A).phase !== 'knocked') { const d = G.think(T(A).hands.a, S(A), T(A).pile.at(-1)); if (d.take === 'pass') await press(A, 'Pass'); else if (d.take) await spot(A, d.take); else { await tap(A, `card-${d.throw}`); await press(A, d.knock ? (G.best(T(A).hands.a.filter((c) => c !== d.throw)).points ? 'Knock' : 'Gin!') : 'Throw it'); } } else await sleep(4); }
ok(S(A).phase === 'over' && !S(A).foul, `a hand with Rose: ${card(A).text}`);
A.at = [90, 0, 0]; frame(A); await sleep(15); frame(C); ok(T(C) === null && C.figures['gin-rummy:partner'] === null, 'Ann goes away: her place and Rose\'s are free, and the cards are gathered');
console.log(`${pass} of ${pass + fail} checks pass`); process.exit(fail ? 1 : 0);
