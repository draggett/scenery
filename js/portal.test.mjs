// The arch between worlds: its opening, its stones and ivy, where one comes out, what a tap on it means. node js/portal.test.mjs
import assert from 'node:assert/strict'; import { readFileSync, existsSync } from 'node:fs';
import { OPENING, REACH, halfAt, outline, unpack, archWalls } from './portal-arch.js'; import { Portal } from './portal.js';
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
near(halfAt(0), OPENING.half); near(halfAt(OPENING.spring), OPENING.half, 1e-3); near(halfAt(OPENING.top), 0, 1e-3);
const o = outline(11); assert.equal(o.length, Number(readFileSync(new URL('portal.js', import.meta.url), 'utf8').match(/const N = (\d+)/)[1]), 'as many points as the film draws, or a corner is missing');
assert.deepEqual(o[0], [-OPENING.half, 0]); assert.deepEqual(o.at(-1), [OPENING.half, 0]);
assert.equal(outline(11, 0.04).length, o.length); assert.ok(outline(11, 0.04).every(([x, y], i) => Math.hypot(x, y - 1) > Math.hypot(o[i][0], o[i][1] - 1)), 'the film ends in the stone');
// the stones and the ivy: whole, within their reach, and none in the way
const bin = readFileSync(new URL('../data/portal/arch.bin', import.meta.url)), [rock, green] = unpack(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
for (const m of [rock, green]) { const n = m.p.length / 3; assert.ok(n > 1000 && m.i.length % 3 === 0 && m.i.every((i) => i < n) && m.n.length === n * 3 && m.uv.length === n * 2 && m.c.length === n * 4); for (let v = 0; v < n; v += 7) near(Math.hypot(m.n[v * 3], m.n[v * 3 + 1], m.n[v * 3 + 2]), 1, 0.03); }
for (const [m, slack] of [[rock, 0.05], [green, 0.12]]) for (let v = 0; v < m.p.length; v += 3) { const [x, y, z] = m.p.slice(v, v + 3); assert.ok(y > OPENING.top || Math.abs(x) > halfAt(y) - slack, `in the way at ${x}, ${y}`); if (m === rock) assert.ok(x > REACH.left - 0.01 && x < REACH.right + 0.01 && y < REACH.top + 0.01 && y > -0.25 && Math.abs(z) < 0.45); }

const went = [], walks = [], page = { worlds: () => [], pos: () => page.at, yaw: () => page.facing, facing: 0, at: [0, 0, 0], walkTo: (p, then) => walks.push([p, then]), face() {}, go: (n) => went.push(n), stay: (p) => stays.push(p) }, stays = [];
const P = new Portal(page); P.spec = { at: [10, 5], yaw: 90, out: -1 }; P.at = [10, 0, 5]; P.yaw = Math.PI / 2; P.out = -1; P.film = { near: 0, pic: 1, open: 1 }; P.hushed = true; P.key = '';
for (const p of [[3, 0, 1], [12, 0, 5]]) { const q = P.local(p), w = P.world(q[0], q[2]); near(w[0], p[0]); near(w[2], p[2]); }
near(P.local([12, 0, 5])[2], 2); near(P.arrival().pos[0], 8.5); near(Math.sin(P.arrival().yaw), -1); near(P.before().pos[0], 7); near(Math.sin(P.before().yaw), 1);
const w = archWalls(P.at, P.yaw); assert.ok(w.every((k) => Math.hypot(k.a[0] - 10, k.a[1] - 5) > 1 || Math.hypot(k.b[0] - 10, k.b[1] - 5) > 1)); near(P.local([w[1].a[0], 0, w[1].a[1]])[0], OPENING.half + OPENING.deep);
// those who come out stand apart, before its front (Dave, 1 Jan) and out of its doorway; those who come in by the lobby are kept off it
const outs = P.outside(() => true); assert.ok(outs.length >= 8, `${outs.length} places`); for (const [i, p] of outs.entries()) { const q = P.local(p); assert.ok(q[2] < -1.8 && Math.abs(q[0]) < 2.6); for (const o of outs.slice(0, i)) assert.ok(Math.hypot(p[0] - o[0], p[2] - o[2]) > 0.9); }
assert.ok(!P.clearOf(10, 5) && !P.clearOf(12, 7) && P.clearOf(10, 10) && P.clearOf(20, 5));
// walking in by the front, through the opening: away if a world is chosen, else stopped and asked; from behind, nothing (Dave, 31 Dec)
globalThis.document = { createElement: () => ({ append() {} }) }; P.out = 1; P.card = { querySelector: () => ({ append() {} }), classList: { add() {}, remove() {} } };
const step = (a, b, able = true) => { page.facing = Math.sign(b[0] - a[0]) * Math.PI / 2; P.was = null; P.asleep = false; page.at = a; P.update(0, 0.02, able); page.at = b; P.update(0, 0.02, able); };
step([9.9, 0, 5], [10.2, 0, 5]); assert.deepEqual([went, stays], [[], []]); step([10.2, 0, 5], [9.9, 0, 5]); assert.deepEqual([went, stays], [[], [[10.2, 0, 5]]]); P.to = { name: 'park' };
step([10.2, 0, 7], [9.9, 0, 7]); assert.deepEqual(went, []); step([10.2, 0, 5], [9.9, 0, 5], false); assert.deepEqual(went, []); step([9.9, 0, 5], [10.2, 0, 5]); assert.deepEqual(went, []); step([10.2, 0, 5], [9.9, 0, 5]); assert.deepEqual(went, ['park']);
// back through it from behind: asleep, until one is 2 m before it and facing it
const be = (x, facing) => { page.at = [x, 0, 5]; page.facing = facing; P.update(1, 0.02, true); }, OFF = Math.PI / 2, TO = -Math.PI / 2; went.length = 0; P.was = null; P.asleep = P.arriving = P.hushed = false;
be(9.8, OFF); be(10.3, OFF); assert.ok(P.asleep); be(10.3, TO); assert.ok(P.asleep, 'too near'); be(9.8, TO); assert.deepEqual(went, [], 'asleep, it leads nowhere');
be(10.3, OFF); be(11, OFF); be(12.2, OFF); assert.ok(P.asleep, 'not turned to it'); be(12.2, TO); assert.ok(!P.asleep); be(11.3, TO); be(10.4, TO); be(9.9, TO); assert.deepEqual(went, ['park']);
P.was = null; be(9.8, OFF); P.through(); be(10.3, OFF); assert.ok(!P.asleep, 'on the way round to go in');
// come out of it: no card of its own and no way back until one turns round to it, 2 m off; then it leads back
went.length = 0; P.was = null; P.hushed = false; P.asleep = P.arriving = true; be(11.9, OFF); be(12.3, OFF); assert.ok(P.asleep && P.arriving); be(14.6, TO); assert.ok(!P.asleep && P.arriving, 'turned to it from further off: Go back stays'); be(12.3, TO); assert.ok(!P.arriving); be(11.3, TO); be(10.4, TO); be(9.9, TO); assert.deepEqual(went, ['park']);
// the card: only before the front and facing it, never on the way through from behind or round the side with one's back to it (Dave, 1 Jan)
const shown = []; P.card.classList = { add: () => shown.push(page.at[0]), remove() {} }; const fresh = () => { P.was = P.to = null; P.key = ''; P.asleep = P.arriving = P.hushed = false; P.meant = 0; shown.length = 0; };
fresh(); for (let x = 8; x < 13.5; x += 0.03) be(x, OFF); assert.deepEqual(shown, [], 'from behind, right through');
fresh(); for (let x = 8; x < 13.5; x += 0.03) { page.at = [x, 0, 8]; P.update(1, 0.02, true); } assert.deepEqual(shown, [], 'from behind, round the side');
be(9.85, TO); be(8, TO); assert.deepEqual(shown, [], 'behind it, looking either way'); fresh(); be(13, OFF); assert.deepEqual(shown, []); be(13, TO); assert.deepEqual(shown, [13], 'turned to its front'); assert.ok(P.key); be(13, TO + 1.4); assert.ok(P.key); be(13, TO + 1.7); assert.equal(P.key, '', 'turned away');
P.to = { name: 'park' };
// taps: the opening with a world in it is stepping through; its stones ask; the ground before it is the ground
page.at = [16, 0, 5]; const eye = [16, 1.6, 5], tap = (y, z, behind = 40) => P.pick(eye, ((d) => d.map((v) => v / Math.hypot(...d)))([-6, y - 1.6, z - 5]), behind);
walks.length = 0; tap(1.5, 5).act(); near(walks[0][0][0], 11.3); walks[0][1](); near(walks[1][0][0], 8.6);
assert.ok(tap(1, 6.6)); assert.equal(tap(1.5, 5, 3), null); assert.equal(tap(5, 5), null); assert.equal(tap(1.5, 12), null); P.out = -1; assert.equal(tap(1.5, 5), null, 'from behind one sees through'); assert.ok(tap(1, 6.6));
// every world the arch leads to has its place for one and its picture
const at = (p) => new URL(`../scenes/${p}`, import.meta.url);
for (const s of JSON.parse(readFileSync(at('index.json'))).scenes.filter((x) => x.portal)) { const d = JSON.parse(readFileSync(at(`${s.name}/scene.json`))).world.portal; assert.ok(d?.at.length === 2, s.name); if (d.look) { const a = d.yaw * Math.PI / 180; assert.ok(((d.look[0] - d.at[0]) * Math.sin(a) + (d.look[1] - d.at[1]) * Math.cos(a)) * (d.out ?? 1) > 0, `${s.name}: one comes out of the front looking away from the arch`); } assert.ok(existsSync(at(`${s.name}/portal.jpg`)), `${s.name}: its picture`); }
console.log('portal: ok');
