// node js/card-hands.test.mjs: a woman and a man take cards into the fan and throw them, frame by frame, and no finger goes into a card, the table, the packs or the other hand
// (Dave, 31 Dec: "your fingers must not brush through the cards, or through each other"); all four fingers of the right hand behind the cards, its thumb in front.
import { existsSync, readFileSync } from 'node:fs';
import { Avatar, decodeMeshFile } from './avatar.js';
import { segSeg } from './hand-check.js';
import * as C from './card-hands.js';
let pass = 0, fail = 0; const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
const file = (p) => { const u = new URL(p, import.meta.url); if (!existsSync(u)) return { ok: false, status: 404 }; const b = readFileSync(u); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }, LAP = 'made_chess-study-the-board';
globalThis.fetch = async (u) => (String(u).startsWith('data/clips/made/') ? file(`../${u}`) : { ok: false, status: 404 }); globalThis.document ??= { createElement: () => ({ getContext: () => null }) };
const O = await import('./activities/gin-rummy/objects.js'), { sub, add, mul, dot, cross } = C, { FAN } = O, TOP = 0.74;
const spin = (q, v) => { const u = q.slice(0, 3), t = mul(cross(u, v), 2); return add(add(v, mul(t, q[3])), cross(u, t)); }, toW = ([x, y, z]) => [x, y + TOP, z];
let now = 1000; performance.now = () => now;
for (const [body, sides] of [['female_adult_09', ['a', 'b']], ['male_adult_03', ['b']]]) {
  const f = [`../data/bodies/${body}.mesh.bin`, `../data/bodies/${body}.mesh.bin`, `../../../../data/bodies/${body}.mesh.bin`].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); if (!f) { console.log(`(${body} is not here)`); continue; }
  const b = readFileSync(f), mesh = decodeMeshFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  for (const s of sides) {
    const k = s === 'a' ? 1 : -1, av = new Avatar(body, mesh, []), r = av.rig; av.seat = { h: 0.45, front: 0.16, table: [0, TOP, 0.17] }; av.pos = [0, 0, 0.47 * k]; av.yaw = s === 'a' ? Math.PI : 0;
    av.restSeated(LAP); await new Promise((go) => setTimeout(go, 60)); ok(av.restArms.c, 'the hands in the lap to begin with');
    const loc = (P) => { const x = P[0] - av.pos[0], z = P[2] - av.pos[2], c = Math.cos(av.yaw), n = Math.sin(av.yaw); return [c * x - n * z, P[1], n * x + c * z]; }, O0 = loc([0, 0, 0]);
    const lying = (c, half = 0.0003) => { const w = (v) => sub(loc(spin(c.q, v)), O0); return { P: loc(toW(c.p)), ax: [[w([1, 0, 0]), 0.027], [w([0, 0, -1]), 0.0405], [w([0, 1, 0]), half]] }; };
    const gap = (o, c) => { let m = 1; for (let j = 0; j <= 8; j++) { const v = sub(add(o.a, mul(sub(o.b, o.a), j / 8)), c.P); m = Math.min(m, Math.hypot(...c.ax.map(([u, h]) => Math.max(Math.abs(dot(v, u)) - h, 0))) - o.r); } return m; };
    const packs = [[-0.045, 0.007], [0.045, 0.0025]].map(([x, h]) => lying({ p: [x, h, 0], q: [0, 0, 0, 1] }, h)), all = (h) => { const F = C.handFrame(r, h), W = r.fk(); return [...C.rods(r, h, W), ...[1, 2, 3, 4].map((f) => ({ f: 'palm', a: F.at, b: r.at(W, r.fingerChain(h, f).bones[0]), r: 0.012 }))]; };
    let worst = 0, where = ''; const tell = (d, what) => { if (d > worst) { worst = d; where = what; } }, edge = (o, h) => { for (let j = 0; j <= 4; j++) { const v = add(o.a, mul(sub(o.b, o.a), j / 4)); if (v[2] > 0.17 && v[1] > 0.7) tell(TOP + o.r - v[1], `${h}${o.f} and the table`); } };
    const step = (fan = true) => { now += 1000 / 30; av.restSeated(LAP); if (fan) av.fanHand(toW([FAN[0] * k, FAN[1], FAN[2] * k]), TOP); av.update(now / 1000, 1 / 30); };
    for (let i = 0; i < 60; i++) step(false);
    for (let i = 0; i < 75; i++) { step(); for (const o of all('R')) edge(o, 'R'); } ok(worst < 0.001, `${body} ${s}: the right hand up from the lap: ${where} by ${(worst * 1000).toFixed(1)} mm`);
    { const fan = Array.from({ length: 11 }, (_, i) => lying(O.inFan(s, i, 11))), out = (c, P) => dot(sub(P, c.P), c.ax[2][0]), R = C.rods(r, 'R').filter((o) => o.f === 0 ? o.j === 2 : o.j);
      ok(R.every((o) => (o.f ? fan.every((c) => out(c, o.b) < 0) : fan.every((c) => out(c, o.b) > 0))), `${body} ${s}: four fingers behind, the thumb in front`);
      ok(R.filter((o) => o.f).every((o) => fan.some((c) => Math.abs(dot(sub(o.b, c.P), c.ax[0][0])) < 0.031 && Math.abs(dot(sub(o.b, c.P), c.ax[1][0])) < 0.0445)), `${body} ${s}: each finger's end behind a card`); }
    const flat = [0, s === 'b' ? 1 : 0, 0, s === 'b' ? 0 : 1], ways = [...[0, 10].map((i) => [`throws card ${i}`, i, O.throwWay(s, { i, n: 11 }, 0.018, { p: [0.045, 0.005, 0], q: flat })]), [ 'takes from the pack', 10, O.takeWay(s, { p: [-0.045, 0.015, 0], q: [1, 0, 0, 0] }, false, { i: 10, n: 11 })], ['takes from the pile', 4, O.takeWay(s, { p: [0.045, 0.006, 0], q: flat }, true, { i: 4, n: 11 })]];
    for (const [what, i, w] of ways) {
      worst = 0; let far = 0; const fan = Array.from({ length: 11 }, (_, j) => j).filter((j) => j !== i).map((j) => lying(O.inFan(s, j, 11)));
      const pick = av.pickCard({ ...w, top: TOP, edge: [0, 0, 0.3 * k], at: (t) => { const { p, q } = w.grip(t); return { P: toW(p), R: spin(q, [1, 0, 0]), T: spin(q, [0, 0, -1]), N: spin(q, [0, 1, 0]), del: w.del(t), back: w.back(t), open: w.open(t) }; } }); ok(pick, 'the hand is free'); if (!pick) continue;
      while (!pick.over) {
        step(); if (pick.over) break; const t = pick.t, own = lying(w.card(t)), L = all('L'), R = all('R'); for (const o of L) edge(o, 'L');
        for (const [h, H] of [['L', L], ['R', R]]) for (const o of H) { tell(-gap(o, own), `${h}${o.f} and the card at ${t.toFixed(2)}`); for (const c of fan) tell(-gap(o, c), `${h}${o.f} and the fan at ${t.toFixed(2)}`); if (h === 'L') { for (const c of packs) tell(-gap(o, c), `L${o.f} and a pack at ${t.toFixed(2)}`); for (const v of R) tell(o.r + v.r - segSeg(o.a, o.b, v.a, v.b), `L${o.f} and R${v.f} at ${t.toFixed(2)}`); } }
        if (t > 1.27 && t < 2.23) for (const f of [0, 1]) far = Math.max(far, gap(L.find((o) => o.f === f && o.j === 2), own));
      }
      ok(worst < 0.001, `${body} ${s} ${what}: ${where} by ${(worst * 1000).toFixed(1)} mm`); ok(far < 0.0015, `${body} ${s} ${what}: thumb and first finger on it (${(far * 1000).toFixed(1)} mm)`);
      ok(Math.hypot(...sub(w.card(w.total).p, what[0] === 'x' ? [0, 0, 0] : w.card(w.total + 1).p)) < 1e-9, 'it stays where it is put');
    }
  }
}
console.log(`${pass} of ${pass + fail} checks pass`); process.exit(fail ? 1 : 0);
