// The dance floor's couples (scenes/park/parts/dance.js): who dances with whom, and where. Dave, 31 Dec: "Yes, add those".
import { existsSync, readFileSync } from 'node:fs';
import { buildTimeline, coupleSpots, dancersIn, danceSpots } from '../scenes/park/parts/dance.js';
import { COUPLE_DANCES, DANCES } from './avatar.js';
let bad = 0; const ok = (what, v) => { console.log(`${v ? 'ok  ' : 'FAIL'} ${what}`); if (!v) bad++; };
const root = new URL('../', import.meta.url), info = new Map(JSON.parse(readFileSync(new URL('data/clips/dances.json', root))).clips.map((c) => [c.id, c]));
const clips = [...DANCES.map((d) => d.id), ...COUPLE_DANCES.flatMap((d) => [`${d.id}_a`, `${d.id}_b`])];
ok('each dance has its length, and a clip for women and for men', clips.every((id) => info.get(id)?.duration > 0 && ['f', 'm'].every((k) => existsSync(new URL(id.startsWith('lib_') ? `data/clips/library/${k}_${id.slice(4)}.anim.bin` : `data/clips/${k}_${id}.anim.bin`, root)))));
const C = COUPLE_DANCES[0].id, A = info.get(`${C}_a`), B = info.get(`${C}_b`), floor = { id: 'f', at: [18, 0, -25], radius: 4.5, gaps: [270] }, gap = (p, q) => Math.hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]);
ok('partners\' clips are as long as each other', A.duration === B.duration);
ok('an odd number has one more for couples, and only for couples', dancersIn({ n: 3, dance: C }) === 4 && dancersIn({ n: 5, dance: C }) === 6 && dancersIn({ n: 1, dance: C }) === 2 && dancersIn({ n: 3, dance: 'dance_cmu_twist' }) === 3);
for (const layout of ['circle', 'line']) {
  const s = coupleSpots(floor, 6, layout, info, C, [true, false, false, true, true, false], () => 0.5), mid = [0, 1, 2].map((k) => ({ pos: [0, 1, 2].map((a) => (s[2 * k].pos[a] + s[2 * k + 1].pos[a]) / 2) }));
  ok(`${layout}: the man leads and the woman follows, whichever comes first`, s.map((p) => p.part).join('') === 'abbaab');
  ok(`${layout}: partners begin 0.7 to 1.3 m apart, facing each other`, [0, 2, 4].every((i) => { const d = gap(s[i], s[i + 1]), a = Math.atan2(s[i + 1].pos[0] - s[i].pos[0], s[i + 1].pos[2] - s[i].pos[2]), t = (x) => Math.abs(Math.atan2(Math.sin(x), Math.cos(x))); return d > 0.7 && d < 1.3 && t(s[i].yaw - a) < 0.7 && t(s[i + 1].yaw - a - Math.PI) < 0.7; }));
  ok(`${layout}: couples are 2.2 m or more from each other`, [[0, 1], [1, 2], [0, 2]].every(([a, b]) => gap(mid[a], mid[b]) > 2.2));
}
const walk = (w, dt, v) => { const q = w.pts[w.pts.length - 1], dx = q.x - w.pos[0], dz = q.z - w.pos[2], d = Math.hypot(dx, dz); if (d < v * dt) { w.pos = [q.x, 0, q.z]; return true; } w.pos = [w.pos[0] + dx / d * v * dt, 0, w.pos[2] + dz / d * v * dt]; return false; };
const ctx = { walkSpeed: { f: 0.9, m: 1 }, exitFrom: () => ({ pos: [0, 0, -40] }), routeFor: (a, b) => [{ x: a[0], z: a[2] }, { x: b[0], z: b[2] }], followRoute: walk };
const rec = (events) => ({ floor: 'f', seed: 5, events }), last = (sl) => sl.segs[sl.segs.length - 1], ev = (t, n, dance, timing = 'sync') => ({ t, n, dance, layout: 'circle', timing });
let L = buildTimeline(rec([ev(0, 5, C, 'offset')]), floor, info, ctx), on = L.slots.filter((s) => s.segs.length);
ok('five asked for: six dance, all from the same moment', on.length === 6 && new Set(on.map((s) => last(s).t0)).size === 1);
ok('one of each couple leads, and partners keep the same beat when couples are offset', [0, 2, 4].every((i) => new Set([last(on[i]).id, last(on[i + 1]).id]).size === 2 && last(on[i]).beat === last(on[i + 1]).beat) && new Set(on.map((s) => last(s).beat)).size === 3);
L = buildTimeline(rec([ev(0, 3, 'dance_cmu_twist'), ev(60000, 3, C), ev(120000, 3, 'shuffle')]), floor, info, ctx);
const mid = L.slots.map((s) => s.segs.filter((g) => g.k === 'dance').map((g) => g.id));
ok('three twisting, then couples: a fourth comes in; then the shuffle: they go', mid[3].length === 1 && mid[3][0].startsWith(C) && L.slots[3].segs.some((g) => g.off) && mid[0].length === 3);
ok('couples\' dances are not in the shuffle or a dance each', !DANCES.some((d) => d.id === C));
ok('other dances\' places are as before', danceSpots(floor, 4, 'line', 0.3, () => 0.5).length === 4);
process.exit(bad ? 1 : 0);
