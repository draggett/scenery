// node js/door-close.test.mjs
import { DoorCloser } from './door-close.js';
let n = 0, bad = 0; const is = (what, a, b) => { n++; if (a !== b) { bad++; console.log('FAIL', what, a, 'not', b); } };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], door = () => ({ open: true, width: 0.95, M: I, closedBox: { min: [-0.475, 0, -0.05], max: [0.475, 2.1, 0.05] } });
/** Walk along paths { key: t(s) → [x, z] or null }; mine is 'me'. Returns the second the door shut, or null. */
const walk = (paths, secs = 20, d = door(), hook = null, mine = 0) => { const C = new DoorCloser(); if (mine != null) C.opened(d, mine * 1000); for (let i = 0; i < secs * 30; i++) { const t = i / 30, at = (f) => { const q = f(t); return q && [q[0], q[2] ?? 0, q[1]]; };
  hook?.(d, t); const me = at(paths.me), O = Object.entries(paths).filter(([k]) => k !== 'me').map(([key, f]) => ({ key, p: at(f) })).filter((o) => o.p);
  if (C.update([d], me, me && [me[0], me[1] + 1.6, me[2]], O, t * 1000).length) return +t.toFixed(1); } return null; };
const go = (from, to, v = 1.3, wait = 0) => (t) => [0, Math.min(to, from + Math.max(0, t - wait) * v)];
is('alone: 1.15 m past', walk({ me: go(-2, 4) }), 2.4);
is('up to it and no further', walk({ me: go(-2, -0.4) }), null);
is('through and stopped in its way', walk({ me: go(-2, 0.6) }), null);
is('past it, beside it', walk({ me: (t) => [2, -2 + t] }), null);
const two = walk({ me: go(-2, 6), b: go(-4, 6) }); is('one follows: once they are through and clear', two > 3.6 && two < 4.6, true);
const three = walk({ me: go(-2, 6), b: go(-4, 6), c: go(-6, 6) }); is('two follow', three > 5.2 && three < 6.4, true);
const turns = walk({ me: go(-2, 6), b: (t) => [0, -4 + Math.min(2.2, t)] }); is('one who comes near and stops: soon after', turns > 3 && turns < 5.5, true);
is('one going the other way', walk({ me: go(-2, 6), b: (t) => [0.8, -1 - t] }) < 5, true);
is('one standing in the doorway', walk({ me: go(-2, 6), b: () => [0.2, 0.1] }), null);
is('one ahead of me, on my side', walk({ me: go(-2, 6), b: () => [0.5, 3] }), 2.4);
is('one on the floor above', walk({ me: go(-2, 6), b: () => [0, 0, 3] }), 2.4);
is('a jump through it', walk({ me: (t) => [0, t < 1 ? -3 : 3] }), null);
is('shut by hand meanwhile, opened again: left open', walk({ me: go(-2, 4) }, 20, door(), (d, t) => { if (t > 1.8 && t < 2) d.open = false; else if (t >= 2) d.open = true; }), null);
is('back again: closes on the first side', walk({ me: (t) => [0, t < 2 ? -1 + t : Math.max(-4, 1 - (t - 2))] }) > 4, true);
is('found open: left open', walk({ me: go(-2, 4) }, 20, door(), null, null), null);
is('opened long before: left open', walk({ me: go(-2, 4, 1.3, 70) }, 90), null);
is('opened a while before, on the way there', walk({ me: go(-2, 4, 1.3, 40) }, 60) > 41, true);
console.log(`${n - bad} of ${n} pass`); process.exit(bad ? 1 : 0);
