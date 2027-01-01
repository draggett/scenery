// Stage 2 of docs/chess-activity-plan.md (Dave, 19 Dec: "Start stage 2"): the chess package's script, its rules box and
// two pages moving at once, through the real activity host (js/activities.js) and package (js/ascript/package.js), with a
// stand-in for the server's act messages that keeps py/serve.py's rule: a change judged on a value that has changed since
// is refused (py/test_acts.py checks the server itself).
//   node js/activities/chess/chess-package.test.mjs
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
// (the host fetches the package's files: here from disk)
globalThis.fetch = async (u) => { const t = readFileSync(new URL(u), 'utf8'); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; };
globalThis.localStorage = { getItem: () => null, setItem() {} };
// (the rules scroll is painted on a canvas: here one that draws nothing)
const ctx2d = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ getContext: () => ctx2d, width: 0, height: 0 }) };
const SITE = { objects: [{ id: "west-range", type: "building", at: [-50.35, 11.5], yaw: 0, size: [12.7, 31] }] };
const { ActivityHost } = await import('../../activities.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The server's act messages, with a delay, as py/serve.py answers them. */
const server = {
  acts: {}, last: {}, pages: [], clock: 1000, hold: false, queue: [],
  receive(from, m) { if (this.hold) this.queue.push([from, m]); else setTimeout(() => this.handle(from, m), 2); },
  release() { this.hold = false; const q = this.queue.splice(0); for (const [f, m] of q) this.handle(f, m); },
  handle(from, m) {
    const a = (this.acts[m.act] ??= {}), old = a[m.key];
    if (m.if !== undefined && (old ? old.t : 0) !== m.if) { from.cb({ type: 'act-refused', act: m.act, key: m.key, why: 'someone got there first', stale: true, entry: old ?? null, ref: m.ref }); return; }
    const t = Math.max(++this.clock, (this.last[m.key] ?? 0) + 1); this.last[m.key] = t;
    if (m.val === null) delete a[m.key]; else a[m.key] = { val: m.val, t, by: from.id, name: from.name };
    for (const p of this.pages) p.cb({ type: 'act', act: m.act, key: m.key, val: m.val, t, by: from.id, name: from.name, ref: m.ref });
  }
};
function page(id, name) {
  const said = [];
  const P = {
    id, name, said, cb: null, views: [],
    presence: { id, name, connected: true, sendAct: (scene, act, key, val, lease, check) => { server.receive(P, { act, key, val, ...(check || {}) }); return true; } },
    renderer: { setDrawMatrix() {} }, model: () => null, site: () => SITE, lights: () => null, scene: () => null, me: () => [0, 0, 0], walkTo: (p, then) => (typeof then === "function" ? then() : then?.act?.()),
    ray: () => null, whereOf: () => [0, 0, 0], skills: { face() {}, sit: (t) => { P.sat = t.id; return null; }, step: () => Promise.resolve(), overview: (o) => { P.views.push(o); return Promise.resolve(true); } }, walking: () => false, now: () => server.clock, sceneKey: () => 'castle', animals: () => [], setStatus: (t) => said.push(t), busy: () => true, panel: null
  };
  P.host = new ActivityHost(P);
  P.cb = (m) => { if (m.type === 'act') P.host.onAct(m); else if (m.type === 'act-refused') P.host.onRefused(m); };
  server.pages.push(P);
  return P;
}
const A = page('a', 'Ann'), B = page('b', 'Bea');
ok(await A.host.load(['chess']) === 1 && await B.host.load(['chess']) === 1, 'the chess package loads in both pages');
for (const P of [A, B]) P.host.acts[0].stage.props(P.host.acts[0].ctx);   // (sets each page's script up)
const act = (P) => P.host.acts[0];
const L = (P) => act(P).ctx.host && (act(P).stage.targets(act(P).ctx), null);
const things = (P) => act(P).ctx.host.objects('square').concat(act(P).ctx.host.objects('board'), act(P).ctx.host.objects('seat'), act(P).ctx.host.objects('piece'));
const of = (P, id) => ({ thing: things(P).find((t) => t.id === id) });
const tap = (P, id) => act(P).stage.use(act(P).ctx, of(P, id));
const board = (P) => act(P).ctx.host.objects('board')[0];
const prop = (P, p) => act(P).ctx.host.prop(board(P), p);
const moves = (P) => prop(P, 'moves');
const card = (P) => act(P).stage.card(act(P).ctx, act(P).state, { thing: board(P), label: 'board' });
const press = (P, label) => { const b = card(P).buttons.find((x) => x.label === label); if (!b) throw new Error(`no "${label}" on ${P.name}'s card: ${card(P).buttons.map((x) => x.label)}`); b.run(); };

ok(board(A) && act(A).stage.targets(act(A).ctx).length === 64 + 2 + 1 + 1, `on the kitchen table: the board, two seats, the scroll, 64 squares (${act(A).stage.targets(act(A).ctx).length} targets)`);
ok(/Not begun: white to move/.test(card(A).text) && card(A).buttons.map((b) => b.label).join(',') === 'Play white,Play black,Modern rules instead', `the card at first: ${card(A).text} [${card(A).buttons.map((b) => b.label)}]`);

// the scroll: tapped, it opens in this page only; tapped again, it rolls up
const scroll = (P) => act(P).ctx.host.objects('scroll')[0];
act(A).stage.use(act(A).ctx, { thing: scroll(A) }); await sleep(5);
ok(act(A).ctx.host.prop(scroll(A), 'open') === true && act(B).ctx.host.prop(scroll(B), 'open') === false, 'the scroll opens for its reader alone');
act(A).stage.use(act(A).ctx, { thing: scroll(A) }); await sleep(5);
ok(act(A).ctx.host.prop(scroll(A), 'open') === false, 'and rolls up again');

// a blank square, nothing chosen: the view from above the board (this page only), from my side; a piece's square isn't
tap(A, 'sq-e4'); await sleep(5);
ok(A.views.length === 1 && B.views.length === 0 && Math.abs(A.views[0].from[1] - A.views[0].look[1] - 0.87) < 1e-6, 'a blank square: the view from above');
tap(A, 'sq-e2'); await sleep(5);
ok(A.views.length === 1, 'a piece\'s square: no view');

// nobody plays white yet
tap(A, 'sq-e2'); await sleep(5);
ok(/Nobody plays white yet/.test(A.said.at(-1)), `no player: ${A.said.at(-1)}`);

// both press "Play white" at once: one gets it
server.hold = true; press(A, 'Play white'); press(B, 'Play white'); await sleep(5); server.release(); await sleep(500);
ok(prop(A, 'white') === 'Ann' && prop(B, 'white') === 'Ann', `white is Ann's in both pages: ${prop(A, 'white')} / ${prop(B, 'white')}`);
ok(B.said.includes('Ann plays white'), `Bea is told: ${B.said.at(-1)}`);
press(B, 'Play black'); await sleep(500);
ok(prop(A, 'black') === 'Bea', 'Bea plays black');
ok(/You play black/.test(B.said.at(-1)), `Bea seated: ${B.said.at(-1)}`);
ok(B.sat === 'seat-black', `Bea sits on the black stool: ${B.sat}`);

// the medieval rules: no double step, and the rules' reason is said
tap(A, 'sq-e2'); await sleep(5); tap(A, 'sq-e4'); await sleep(20);
ok(A.said.at(-1) === 'In these rules a pawn steps one square at a time, even on its first move.' && !moves(A).length, `medieval: ${A.said.at(-1)}`);
// modern rules, from the card, before the first move
press(B, 'Modern rules instead'); await sleep(30);
ok(prop(A, 'rules') === 'modern', 'the rules set to modern from the card');
tap(B, 'sq-e7'); await sleep(5);
ok(/It is Ann's move/.test(B.said.at(-1)), `out of turn: ${B.said.at(-1)}`);
// looking at the other side's piece: chosen, not movable; a blank square puts it down
tap(A, 'sq-g8'); await sleep(5); tap(A, 'sq-f6'); await sleep(30);
ok(!moves(A).length && A.views.length === 1, 'the other side\'s piece can be looked at, not moved');
tap(A, 'sq-e2'); await sleep(5); tap(A, 'sq-e4'); await sleep(30);
ok(JSON.stringify(moves(B)) === '["e2e4"]', `the move shared: ${moves(B)}`);
ok(card(A).buttons.map((b) => b.label).join(',') === 'Resign,Offer a draw,Leave the game', `a player's card in the game: ${card(A).buttons.map((b) => b.label)}`);

// a draw offered, declined by a move
press(A, 'Offer a draw'); await sleep(30);
ok(/Ann offers a draw/.test(card(B).text) && card(B).buttons.some((b) => b.label === 'Accept the draw'), `the offer on Bea's card: ${card(B).text}`);
const play = async (P, from, to) => { tap(P, `sq-${from}`); await sleep(5); tap(P, `sq-${to}`); await sleep(30); };
tap(B, 'sq-e7'); await sleep(5);   // (chosen while it was Ann's move: tapped again, put down)
await play(B, 'e7', 'e5');
ok(prop(A, 'draw') === '', 'a move declines the draw');
// my piece put down by a second tap; then a black piece it could take is looked at, not taken
await play(A, 'e4', 'e4'); tap(A, 'sq-e5'); await sleep(5); tap(A, 'sq-e5'); await sleep(20);
ok(moves(A).length === 2, `nothing moved by looking: ${moves(A)}`);
// scholar's mate, taking on f7 by tapping the pawn there
await play(A, 'f1', 'c4'); await play(B, 'b8', 'c6'); await play(A, 'd1', 'h5'); await play(B, 'g8', 'f6');
await play(A, 'h5', 'f7');
ok(JSON.stringify(moves(B)) === '["e2e4","e7e5","f1c4","b8c6","d1h5","g8f6","h5f7"]', `the moves: ${moves(B)}`);
ok(prop(B, 'outcome') === 'checkmate: white wins' && A.said.at(-1) === 'checkmate: white wins', `the end: ${prop(B, 'outcome')} / ${A.said.at(-1)}`);
ok(card(B).buttons.map((b) => b.label).join(',') === 'New game,Leave the game', `the card at the end: ${card(B).buttons.map((b) => b.label)}`);
tap(B, 'sq-e8'); await sleep(5);
ok(B.said.at(-1) === 'The game is over: checkmate: white wins', `after the end: ${B.said.at(-1)}`);

// a late joiner sees the position
const Cc = page('c', 'Cat'); await Cc.host.load(['chess']); Cc.host.setShared(server.acts); act(Cc).stage.props(act(Cc).ctx);
ok(JSON.stringify(moves(Cc)) === JSON.stringify(moves(A)) && prop(Cc, 'white') === 'Ann' && /checkmate: white wins/i.test(card(Cc).text), `a late joiner: ${card(Cc).text}`);

// a new game, a resignation
press(B, 'New game'); await sleep(30);
ok(!moves(A).length && prop(A, 'rules') === 'modern' && prop(A, 'result') === '', 'a new game, the rules kept');
await play(A, 'd2', 'd4');
press(B, 'Resign'); await sleep(30);
ok(prop(A, 'outcome') === 'black resigns: white wins', `resigned: ${prop(A, 'outcome')}`);
// leaving frees the side
press(B, 'Leave the game'); await sleep(30);
ok(prop(A, 'black') === '' && card(Cc).buttons.some((b) => b.label === 'Play black'), 'Bea leaves: black is free');
// Brother Anselm: Ann, playing white, asks him to play black gently; he answers her move from her page, and every page sees it
{
  // (each page's frames: the monk's moves are worked out as Ann's page draws)
  const tick = () => { for (const P of [A, B]) act(P).stage.update(act(P).ctx, act(P).state, 0.02); };
  const until = async (f, ms = 4000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) { tick(); await sleep(20); } return f(); };
  press(A, 'New game'); await sleep(30);
  ok(card(A).buttons.some((x) => x.label === 'The monk plays black: gently') && !card(Cc).buttons.some((x) => /monk/.test(x.label)), 'the monk offered to a player, not a watcher');
  act(A).ctx.monkPause = 0;
  press(A, 'The monk plays black: gently'); await sleep(30);
  ok(prop(B, 'black') === 'Brother Anselm' && prop(B, 'monk') === 'gentle' && prop(B, 'patron') === 'Ann', `he takes black: ${prop(B, 'black')}, ${prop(B, 'monk')}, for ${prop(B, 'patron')}`);
  ok(/Brother Anselm \(the monk, gently\)/.test(card(B).text), `the card names him: ${card(B).text}`);
  await play(A, 'e2', 'e4');
  ok(await until(() => moves(B).length === 2), `he answers: ${moves(B)}`);
  ok(/Brother Anselm plays /.test(A.said.at(-1)), `and says so on Ann's page: ${A.said.at(-1)}`);
  await play(A, 'd2', 'd4');
  ok(await until(() => moves(B).length === 4), `and again: ${moves(B)}`);
  // started again in the middle: the board set up, the rules, sides and the monk kept, and he answers the same first move anew
  ok(!card(Cc).buttons.some((x) => x.label === 'Start again'), 'a watcher is not offered to start again');
  press(A, 'Start again'); await sleep(30); tick();
  ok(!moves(B).length && prop(B, 'black') === 'Brother Anselm' && prop(B, 'rules') === 'modern', `started again: ${moves(B)}`);
  await play(A, 'e2', 'e4');
  ok(await until(() => moves(B).length === 2), `he plays on in the new game: ${moves(B)}`);
  // a draw offered: he answers it, one way or the other
  press(A, 'Offer a draw'); await sleep(30); await until(() => prop(B, 'draw') === '');
  ok(prop(B, 'draw') === '' && /Brother Anselm (accepts|declines)/.test(A.said.at(-1)), `he answers the draw: ${A.said.at(-1)}`);
  // Ann leaves the game: he goes too
  press(A, 'Leave the game'); await sleep(30); await until(() => prop(B, 'black') === '' && prop(B, 'monk') === '');
  ok(prop(B, 'black') === '' && prop(B, 'monk') === '' && prop(B, 'patron') === '', 'his patron leaves: he goes');
}
// a pawn made a queen takes its side's taken queen (the fers) back from beside the board; the pawn is set aside
{
  const { position } = await import('./box.js');
  const g = position('e2e3 d7d5 d1g4 c8g4 h2h4 g8f6 h4h5 a7a6 h5h6 a6a5 h6g7 a5a4 g7h8q'.split(' '), 'modern');
  ok(g.at[63] === 'd1' && !g.taken.includes('d1') && g.taken.includes('h2'), `promotion brings the taken queen back: ${g.at[63]}, ${g.taken}`);
  const h = position('e2e3 d7d5 h2h4 c8g4 h4h5 g8f6 h5h6 a7a6 h6g7 a6a5 g7h8q'.split(' '), 'modern');
  ok(h.at[63] === 'h2', 'with no queen taken, the pawn stands as one');
}
// set up another way by the world (the park's cafe): modern rules only, no scroll, another opponent, and what a pawn becomes is asked
{
  const { listed } = await import('../../activities.js'), park = JSON.parse(readFileSync(new URL('../../../scenes/park/scene.json', import.meta.url), 'utf8')).world.activities;
  SITE.objects.push(JSON.parse(readFileSync(new URL('../../../scenes/park/site.json', import.meta.url), 'utf8')).objects.find((o) => o.id === 'cafe'));
  const D = page('d', 'Dee'); server.acts = {}; await D.host.load([...listed(park).keys()], park); act(D).stage.props(act(D).ctx);
  ok(card(D).buttons.map((b) => b.label).join(',') === 'Play white,Play black' && /by modern rules/.test(card(D).text), `the cafe's card: ${card(D).text} [${card(D).buttons.map((b) => b.label)}]`);
  ok(!act(D).ctx.host.objects('scroll').length && act(D).stage.targets(act(D).ctx).length === 67, 'no scroll there');
  press(D, 'Play white'); await sleep(400);
  ok(card(D).buttons.some((b) => b.label === 'Walter plays black: gently'), `Walter offers: ${card(D).buttons.map((b) => b.label)}`);
  press(D, 'Play black'); await sleep(400);
  for (const m of 'e2e4 d7d5 e4d5 c7c6 d5c6 a7a6 c6b7 a6a5'.split(' ')) await play(D, m.slice(0, 2), m.slice(2));
  await play(D, 'b7', 'a8');
  ok(moves(D).length === 8 && card(D).buttons.map((b) => b.label).join(',') === 'A queen,A rook,A bishop,A knight', `asked: ${card(D).buttons.map((b) => b.label)}`);
  press(D, 'A knight'); await sleep(40);
  ok(moves(D).at(-1) === 'b7a8n' && !card(D).buttons.some((b) => b.label === 'A knight'), `a knight: ${moves(D).at(-1)}`);
  // a second table in one world, by a name of its own
  const E2 = page('e', 'Eve'); await E2.host.load(['chess', 'chess-2'], ['chess', { id: 'chess', as: 'chess-2', settings: { scenery: { table: { rules: ['modern'] } } } }]);
  ok(E2.host.acts.map((a) => a.id).join() === 'chess,chess-2' && E2.host.acts.every((a) => a.manifest.scenery.partner.name === 'Brother Anselm') && E2.host.acts[1].manifest.scenery.table.in === 'west-range', 'two tables, each with its own name');
}
console.log(`${pass} of ${pass + fail} checks pass`);
process.exit(fail ? 1 : 0);
