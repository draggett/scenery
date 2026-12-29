// A world's own code: loaded in its order, one that fails left out, all taken away with the world.  node js/world-parts.test.mjs
import assert from 'node:assert/strict';
import { WorldParts } from './world-parts.js';
let n = 0; const ok = (v, t) => { assert.ok(v, t); n++; }, eq = (a, b, t) => { assert.deepEqual(a, b, t); n++; };
console.warn = console.error = () => {};
const log = [], page = { now: () => 5 }, asked = [];
const mods = {
  mill: { default: async (s, p) => ({ props: () => [`mill ${s.turn}`, null], update: (now, dt) => log.push(['mill', now, dt]), remove: () => log.push('mill gone'), t: p.now() }) },
  horses: { default: () => ({ props: () => ['horse'], animals: () => 'the horses', agents: () => [{ key: 'h' }], ready: async () => { throw new Error('late'); } }) },
  bad: { default: () => { throw new Error('no'); } }, empty: {}, cross: { default: () => ({ update: () => { throw new Error('each frame'); }, props: () => 'cross' }) }
};
const load = async (url) => { asked.push(url.split('/scenes/')[1]); const m = mods[/parts\/(.*)\.js/.exec(url)[1]]; if (!m) throw new Error('404'); return m; };
const P = new WorldParts(page, load);
await P.load('green', [{ part: 'cross' }, { part: 'mill', turn: 3 }, { part: 'bad' }, { part: 'empty' }, { part: 'gone' }, { part: '../../evil' }, { part: 'horses', from: 'castle' }, { part: 'mill', from: 'https://x' }]);
eq(P.list.map((m) => m.name), ['cross', 'mill', 'horses'], 'those that fail are left out, the order kept');
ok(asked.includes('green/parts/mill.js') && asked.includes('castle/parts/horses.js'), "its own folder, or another world's");
ok(!asked.some((u) => /evil|https/.test(u)), 'nothing outside scenes/ is asked for');
eq(P.props(), ['cross', 'mill 3', 'horse']); eq(P.find('mill').t, 5, 'the page is lent'); eq(P.find('nobody'), null);
P.ready(); P.update(100, 0.1); eq(log, [['mill', 100, 0.1]], 'one that throws each frame does not stop the next');
eq(P.animals(), 'the horses'); eq(P.agents(), [{ key: 'h' }]);
eq(P.find('mill').on, true); P.on = false; eq([P.on, P.find('mill').on, P.find('horses').on], [false, false, false], 'the music button reaches them all');
await P.load('park', [{ part: 'mill', turn: 9 }]); ok(log.includes('mill gone'), 'the world before is taken away'); eq([P.props(), P.find('mill').on], [['mill 9'], false], 'the button as it was');
// another world asked for while one still loads: only the last stays
const slow = new WorldParts(page, async (u) => { if (u.includes('/a/')) await new Promise((r) => setTimeout(r, 20)); return load(u); });
await Promise.all([slow.load('a', [{ part: 'mill', turn: 1 }]), slow.load('b', [{ part: 'mill', turn: 2 }])]); eq(slow.props(), ['mill 2']);
P.clear(); eq([P.props(), P.animals(), P.agents()], [[], null, []]);
console.log(`${n} checks pass`);
