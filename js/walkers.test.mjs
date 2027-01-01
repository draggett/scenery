// Walkers on the park's paths meet, pass and go on, walking the way they face, never sliding sideways: none waits for good where paths join, and the left is taken when it is the easier way by. node js/walkers.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Walker, Avoider, routesFromSite, goesFirst, catchUp } from './walkers.js';
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url)));
const routes = routesFromSite(read('scenes/park/site.json')), clips = read('data/clips/walks.json').clips, dt = 1 / 30;
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function walk(n, start, minutes) {
  seed = start; let longest = 0, nearest = 9, slid = 0;
  const ws = Array.from({ length: n }, (_, i) => { const r = routes[i % routes.length]; return Object.assign(new Walker({ pos: [0, 0, 0], yaw: 0 }, r, (i / n) * r.length * 1.7 + rnd() * 3, clips[i % clips.length].speed[rnd() < 0.5 ? 'f' : 'm'], i % 4 < 2 ? 1 : -1), { waits: 0 }); });
  for (let t = 0; t < minutes * 60; t += dt) {
    const about = ws.map((w) => w.agent());
    for (const w of ws) {
      const [x, , z] = w.av.pos, y = w.av.yaw; w.avoid(about.filter((a) => a.key !== w), dt); w.place(dt);
      const f = (y + w.av.yaw) / 2; slid = Math.max(slid, Math.abs((w.av.pos[0] - x) * Math.cos(f) - (w.av.pos[2] - z) * Math.sin(f)) / dt);
      w.waits = w.pace < 0.12 ? w.waits + dt : 0; longest = Math.max(longest, w.waits); }
    for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) { const p = ws[a].av.pos, q = ws[b].av.pos; if (t > 5) nearest = Math.min(nearest, Math.hypot(p[0] - q[0], p[2] - q[2])); }
  }
  return { longest, nearest, slid };
}
// (4007: two had stood at the west loop's end from the 40th second on)
for (const s of [4007, 4008, 4012, 4017]) { const r = walk(4, s, 6); assert.ok(r.longest < 8, `four, ${s}: one waited ${r.longest.toFixed(0)} s`); assert.ok(r.nearest > 0.6, `four, ${s}: ${r.nearest.toFixed(2)} m apart`); assert.ok(r.slid < 0.15, `four, ${s}: slid sideways at ${r.slid.toFixed(2)} m/s`); }
for (const s of [8001, 8007, 8010]) { const r = walk(8, s, 6); assert.ok(r.longest < 12, `eight, ${s}: one waited ${r.longest.toFixed(0)} s`); assert.ok(r.slid < 0.2, `eight, ${s}: slid sideways at ${r.slid.toFixed(2)} m/s`); }

// two stopped face to face turn and walk round each other, never through (Dave, 1 Jan: "they gradually drifted through each other, which is wrong")
for (const R of routes) for (const f of [0, 0.35, 0.7, 0.9]) for (const gap of [0.7, 1, 1.5]) for (const [a, b] of [[0, 0], [0, -1], [0.3, -1.2], [0.5, -1.5], [-0.8, -0.2]]) {
  const pair = [new Walker({ pos: [0, 0, 0], yaw: 0 }, R, f * R.length, 0.8, 1, 0), new Walker({ pos: [0, 0, 0], yaw: 0 }, R, f * R.length + gap, 0.78, -1, 0)], [A, B] = pair;
  A.side = a; B.side = b; for (const w of pair) { w.avoider.offset = w.offset + w.side; w.factor = 0; w.yaw = null; w.place(0); }
  const apart = () => Math.hypot(A.av.pos[0] - B.av.pos[0], A.av.pos[2] - B.av.pos[2]), first = apart(); let least = first, t = 0;
  for (; t < 20 && A.s - B.s < 1.2; t += dt) { const g = pair.map((w) => w.agent()); A.avoid([g[1]], dt); A.place(dt); B.avoid([g[0]], dt); B.place(dt); least = Math.min(least, apart()); }
  const what = `${R.id} ${f} ${gap} ${a} ${b}`; assert.ok(t < 6, `${what}: not past each other in ${t.toFixed(0)} s`); assert.ok(least > Math.min(0.5, first - 0.05), `${what}: ${least.toFixed(2)} m apart`);
}

// a device that comes three minutes later finds them where the others have them
{ const set = () => [0, 1, 2, 3].map((i) => Object.assign(new Walker({ pos: [0, 0, 0], yaw: 0 }, routes[i % 2], i * 25, 0.8, i < 2 ? 1 : -1, i), { number: i + 1 })), live = set(), late = set();
  for (let t = 0; t < 180; t += 1 / 60) { const g = live.map((w) => w.agent()); for (const w of live) { w.avoid(g.filter((x) => x.key !== w), 1 / 60); w.place(1 / 60); } }
  catchUp(late, 180); live.forEach((w, i) => assert.ok(Math.hypot(w.av.pos[0] - late[i].av.pos[0], w.av.pos[2] - late[i].av.pos[2]) < 1, `walker ${i} elsewhere`)); }

// one of two goes first, whichever asks
const route = { width: 2 }, at = (x, z, dx, dz, walker, r = route) => ({ p: [x, z], route: r, walker, soon: [1, 2, 3, 4, 5, 6].map((n) => [x + dx * n * 0.4, z + dz * n * 0.4]) });
const a = at(0, 0, 0, 1, 1), b = at(1.2, 1.2, -1, 0, 2), ring = at(1.2, 1.2, -1, 0, 3, { width: 3 }), inWay = at(0, 1, 1, 0, 4);
for (const [x, y] of [[a, b], [a, ring], [a, inWay]]) assert.notEqual(goesFirst(x, y), goesFirst(y, x));
assert.ok(goesFirst(ring, a), 'the wider path first'); assert.ok(goesFirst(inWay, a), 'who is in the way clears it');

// someone coming the other way: right as a rule; left when they are to my right already (facing +z, right is -x)
const pass = (x) => { const v = new Avoider(); let r, z = 5; for (let t = 0; t < 3; t += dt) { z -= 1.6 * dt; r = v.update({ key: 'me', p: [0, 0], v: [0, 0.8], yaw: 0 }, [{ key: 'o', p: [x, z], v: [0, -0.8] }], dt, 0); } return r.offset; };
assert.ok(pass(0) > 0.3, 'dead ahead: to the right'); assert.ok(pass(0.4) > 0.1, 'to my left: to the right'); assert.ok(pass(-0.4) < -0.1, 'to my right: to the left');
console.log('walkers: ok');
