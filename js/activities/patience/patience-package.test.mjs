// The patience package through the real activity host: its script, its rules box and two pages at one table, with a stand-in for the server
// (as js/activities/chess/chess-package.test.mjs).   node js/activities/patience/patience-package.test.mjs
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
// (the host fetches the package's files: here from disk)
globalThis.fetch = async (u) => { const t = readFileSync(new URL(u), 'utf8'); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; };
globalThis.localStorage = { getItem: () => null, setItem() {} };
// (the rules scroll is painted on a canvas: here one that draws nothing)
const ctx2d = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ getContext: () => ctx2d, width: 0, height: 0 }) };
const SITE = JSON.parse(readFileSync(new URL('../../../scenes/park/site.json', import.meta.url), 'utf8'));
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
import * as K from './klondike.js';
import { placesOf, spotsOf } from './objects.js';
import { cardMesh, W, H } from './cards.js';
const A = page('a', 'Ann'), B = page('b', 'Bea');
ok(await A.host.load(['patience']) === 1 && await B.host.load(['patience']) === 1, 'it loads in both pages');
const act = (P) => P.host.acts[0], T = (P) => act(P).ctx.host.objects('table')[0], get = (P, q) => act(P).ctx.host.prop(T(P), q), put = (P, q, v) => act(P).ctx.host.setProp(T(P), q, v);
for (const P of [A, B]) act(P).stage.props(act(P).ctx);
const card = (P) => act(P).stage.card(act(P).ctx, act(P).state, { thing: T(P), label: 'table' }), labels = (P) => card(P).buttons.map((b) => b.label).join(',');
const press = async (P, label) => { const b = card(P).buttons.find((x) => x.label === label); if (!b) throw new Error(`no "${label}" on ${P.name}'s card: ${labels(P)}`); b.run(); await sleep(25); };
const tap = async (P, place, n = null) => { const all = act(P).ctx.host.objects('spot').filter((t) => t.fixed.place === place && (n === null || t.fixed.n === n)); if (!all.length) throw new Error(`no spot ${place} ${n}`); act(P).stage.use(act(P).ctx, { thing: all.at(-1) }); await sleep(25); };
const chosen = (P) => act(P).ctx.host.prop(act(P).ctx.meFig(), 'chosen')?.fixed.code ?? null, state = (P) => K.replay(get(P, 'seed'), get(P, 'moves'), get(P, 'three') ? 3 : 1);

ok(/not dealt yet/.test(card(A).text) && labels(A) === 'Play patience,From above', `at first: ${card(A).text} [${labels(A)}]`);
await press(A, 'Play patience'); await sleep(30);
ok(get(B, 'player') === 'Ann' && A.sat === 'seat-player' && /Ann is playing/.test(card(B).text) && labels(B) === 'From above', 'Ann sits down to play, and Bea sees it');
await tap(A, 'stock');
ok(get(B, 'seed') > 0 && get(B, 'seed') === get(A, 'seed'), 'a tap on the pack deals, the same for both');
await tap(B, 'stock'); ok(get(A, 'moves') === '' && /Ann is playing/.test(B.said.join()), 'Bea can\'t play Ann\'s cards');
await put(A, 'seed', 7); await put(A, 'moves', ''); await sleep(20);
await tap(A, 'stock'); ok(get(B, 'moves') === 'd' && state(B).waste.length === 1, 'the pack turned');
{ const s = state(A); let f, t; for (f = 1; f <= 7; f++) { for (t = 1; t <= 7; t++) if (f !== t && !K.why(s, `${f}`, `${t}`)) break; if (t <= 7) break; }
  await tap(A, `${f}`); ok(chosen(A) === s.cols[f - 1].up.at(-1) && chosen(B) === null, 'a card chosen, in this page only');
  await tap(A, `${t}`); ok(get(B, 'moves') === `d ${f}${t}` && chosen(A) === null, `it goes where it is tapped to: ${get(B, 'moves')}`);
  await press(A, 'Take back'); ok(get(B, 'moves') === 'd', 'and is taken back'); }
{ const s = state(A), a = s.cols.findIndex((c) => K.rankOf(c.up.at(-1)) === 1); ok(a >= 0, 'an ace lies open in this deal'); await tap(A, `${a + 1}`); await tap(A, `${a + 1}`); ok(new RegExp(`${a + 1}[SHDC]$`).test(get(B, 'moves')) && state(B).homes.some((h) => h === 1), 'tapped twice, an ace goes home'); }
{ const s = state(A), empty = s.cols.findIndex((c) => !c.up.length); if (empty >= 0 && K.rankOf(s.waste.at(-1)) !== 13) { await tap(A, 'waste'); await tap(A, `${empty + 1}`); ok(/Only a king/.test(A.said.at(-1)), `why not, in words: ${A.said.at(-1)}`); } else ok(true, ''); }
await press(A, 'Deal again'); await press(A, 'Three at a time'); await tap(A, 'stock'); ok(get(B, 'three') === true && state(B).waste.length === 3, 'three at a time');
{ // a game played to where all is face up, then the rest sent home
  await press(A, 'Deal again'); await press(A, 'One at a time'); let found = null;
  for (let g = 1; g < 900 && !found; g++) { let s = K.deal(g); const ms = []; let idle = 0;
    while (!K.clear(s) && idle < 60 && ms.length < 400) { let m = null;
      for (let f = 1; f <= 7 && !m; f++) { const c = s.cols[f - 1]; if (c.down.length) for (let t = 1; t <= 7; t++) if (!K.why(s, `${f}`, `${t}`, c.up.length)) { m = K.word(f, t, c.up.length); break; } }
      if (!m) for (const f of ['1', '2', '3', '4', '5', '6', '7', 'w']) { for (const h of K.SUITS) if (!K.why(s, f, h)) { m = f + h; break; } if (m) break; }
      if (!m) for (let t = 1; t <= 7; t++) if (!K.why(s, 'w', `${t}`)) { m = `w${t}`; break; }
      idle = m ? 0 : idle + 1; m ??= 'd'; const n = K.play(s, m); if (!n) break; s = n; ms.push(m); }
    if (K.clear(s)) found = { g, moves: ms.join(' ') }; }
  console.log(JSON.stringify(found)); await put(A, 'seed', found.g); await put(A, 'moves', found.moves); await sleep(20);
  await press(A, 'Send the rest home'); ok(K.won(state(B)) && /come out/.test(card(B).text) && labels(A).startsWith('Deal again'), `it comes out: ${card(B).text} [${labels(A)}]`);
}
await press(A, 'Leave the game'); ok(get(B, 'player') === '' && labels(B).startsWith('Play patience'), 'Ann leaves; the place is free');

// the layout: every card on the mat, in the longest column there can be, and a tap for each that shows
const long = { stock: [], waste: [], homes: [0, 0, 0, 0], cols: Array.from({ length: 7 }, (_, i) => ({ down: i === 6 ? [40, 41, 42, 43, 44, 45] : [], up: i === 6 ? Array.from({ length: 13 }, (_, k) => 12 - k) : [] })) };
ok(placesOf(long).every((q) => !q || (Math.abs(q.p[0]) + W / 2 < 0.224 && q.p[2] + H / 2 < 0.3 && q.p[2] - H / 2 > -0.27)), 'the longest column stays on the table');
ok(new Set(placesOf(null).map((q) => q.p.join())).size === 52 && placesOf(K.deal(3)).filter(Boolean).length === 52 && spotsOf(K.deal(3)).length === 6 + 28 + 14, 'places and spots for a deal');
{ const m = cardMesh(5); let good = true; for (let k = 0; k < m.i.length; k += 3) { const [a, b, c] = [0, 1, 2].map((j) => m.p.slice(3 * m.i[k + j], 3 * m.i[k + j] + 3)), up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); if (Math.sign(up) !== m.n[3 * m.i[k] + 1]) good = false; } ok(good, 'its face looks up and its back down'); }
console.log(`${pass} of ${pass + fail} checks pass`); if (fail) process.exit(1);
process.exit(0);
