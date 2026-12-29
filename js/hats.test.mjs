// node js/hats.test.mjs: each hat's files, and its room for a head
import { readFileSync, statSync } from 'node:fs';
import { HATS, roomTo } from './hats.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
for (const name of Object.keys(HATS)) {
  if (name === 'none') continue;
  const g = JSON.parse(readFileSync(new URL(`../data/hats/${name}.json`, import.meta.url))), V = g.position.length / 3, hat = { room: g.room, roomR: g.room.r.map((x) => x * g.scale) };
  t(`${name}: a name the server passes on`, /^[a-z-]{1,20}$/.test(name));
  t(`${name}: its picture`, statSync(new URL(`../data/hats/${name}.jpg`, import.meta.url)).size > 20000);
  t(`${name}: whole`, g.normal.length === 3 * V && g.uv.length === 2 * V && g.index.length % 3 === 0 && Math.max(...g.index) === V - 1 && g.uv.every((x) => x >= 0 && x <= 10000));
  t(`${name}: room all round and up`, g.room.r.length === g.room.round * g.room.up && hat.roomR.every((r) => r > 0.3 && r < 1.75), hat.roomR);
  const L = roomTo(hat, 1, 0, 0), R = roomTo(hat, -1, 0, 0), F = roomTo(hat, 0, 0, 1), B = roomTo(hat, 0, 0, -1);
  t(`${name}: the head in the middle`, Math.abs(L - R) < 0.03 * L && Math.abs(F - B) < 0.03 * F, [L, R, F, B]);
  t(`${name}: the same just either side of where the round begins`, Math.abs(roomTo(hat, 1, 0.3, 1e-6) - roomTo(hat, 1, 0.3, -1e-6)) < 1e-3);
  // (a bobble stands on the crown, solid)
  t(`${name}: the crown above, by the mesh`, Math.abs((name === 'bobble-hat' ? 0.46 : 0) + roomTo(hat, 0, 1, 0) - Math.max(...g.position.filter((_, i) => i % 3 === 1)) * g.scale) < 0.12, roomTo(hat, 0, 1, 0));
}
console.log(`${n - bad} of ${n} checks pass`); if (bad) process.exit(1);
