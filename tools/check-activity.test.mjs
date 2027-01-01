// node tools/check-activity.test.mjs: the activity checker (tools/check-activity.mjs) and things as plain data (js/ascript/plain-objects.js):
// the packages here are ready, and copies of the starter broken in one way each are refused for that reason.
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkActivity } from './check-activity.mjs';
import { wanted } from '../js/activities.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0; const ok = (c, t) => { if (c) pass++; else { fail++; console.log('FAILED:', t); } };
for (const id of ['lantern', 'supper-bell', 'chapel-bell', 'serving-ale', 'chess', 'patience', 'gin-rummy', 'candles-script', 'horses-script', 'candles', 'horses']) { const r = await checkActivity(join(ROOT, 'js/activities', id)); ok(!r.wrong.length, `${id} is ready: ${r.wrong.join(' | ')}`); }

const tmp = mkdtempSync(join(tmpdir(), 'activity-')); let n = 0;
/** A copy of the starter with one file changed: refused, for this reason. */
async function broken(what, file, change, re, of = 'js/activities/lantern', patience = 2500) {
  const dir = join(tmp, String(n++), of.split('/').at(-1)); cpSync(join(ROOT, of), dir, { recursive: true });
  const f = join(dir, file), was = readFileSync(f, 'utf8');
  let now; if (file.endsWith('.json')) { const d = JSON.parse(was); await change(d, dir); now = JSON.stringify(d); } else now = change(was);
  writeFileSync(f, now);
  const r = await checkActivity(dir, { patience });
  if (re === null) ok(!r.wrong.length, `${what}: should be ready: ${r.wrong.join(' | ')}`); else ok(r.wrong.some((w) => re.test(w)), `${what}: ${r.wrong.join(' | ') || '(nothing found wrong)'}`);
}
const thing = (d) => d.things[0], glb = (dir, name = 'post.glb') => copyFileSync(join(ROOT, 'scenes/room/room.glb'), join(dir, name));
const mine = { file: 'post.glb', by: 'me', licence: 'CC0-1.0' };
try {
  await broken('a copy kept elsewhere, unchanged', 'manifest.json', () => {}, null);
  await broken('no licence', 'manifest.json', (d) => { delete d.licence; }, /no "licence"/);
  await broken('a manifest with a word it doesn\'t know', 'manifest.json', (d) => { d.colour = 'red'; }, /"colour" isn't known/);
  await broken('another folder\'s id', 'manifest.json', (d) => { d.id = 'lamp'; }, /its id is "lamp"/);
  await broken('a newer player', 'manifest.json', (d) => { d.api = '1.9'; }, /written for API 1\.9/);
  await broken('script and scripts', 'manifest.json', (d) => { d.scripts = 'a.js'; }, /not both/);
  await broken('a property misspelt', 'lantern.act', (s) => s.replace('lantern is lit', 'lantern is litt'), /lantern\.act:7/);
  await broken('a marker the clip hasn\'t', 'lantern.act', (s) => s.replace('on "touch"', 'on "tuch"'), /lantern\.act:9.*tuch/);
  await broken('no such place', 'objects.json', (d) => { thing(d).place = 'pole'; }, /"place" must name/);
  await broken('a point missing', 'objects.json', (d) => { delete thing(d).points.wick; }, /has the point "wick"/);
  await broken('a shape there isn\'t', 'objects.json', (d) => { thing(d).parts[0].shape = 'sphere'; }, /no shape "sphere"/);
  await broken('a colour in words', 'objects.json', (d) => { thing(d).parts[0].colour = 'grey'; }, /"colour" must be/);
  await broken('shown by no property', 'objects.json', (d) => { thing(d).parts.at(-1).shown = 'burning'; }, /no property "burning"/);
  await broken('a movement there isn\'t', 'objects.json', (d) => { d.clips['reach out'].variants[0].action = 'juggle'; }, /movement "juggle"/);
  await broken('two where there is one', 'objects.json', (d) => { d.things.push({ ...thing(d), id: 'other' }); }, /said to be one lantern/);
  await broken('a model not here', 'objects.json', (d) => { thing(d).parts.push({ model: 'post.glb' }); }, /post\.glb, which isn't here/);
  await broken('a model with no credit', 'objects.json', (d, dir) => { glb(dir); thing(d).parts.push({ model: 'post.glb' }); }, /say in the manifest's "credits"/);
  await broken('a model with its credit', 'manifest.json', (d, dir) => { glb(dir); d.credits = [mine]; }, null);
  await broken('a licence not accepted', 'manifest.json', (d, dir) => { glb(dir); d.credits = [{ ...mine, licence: 'CC-BY-NC-4.0' }]; }, /"CC-BY-NC-4\.0" isn't accepted/);
  await broken('credit asked for, not agreed', 'manifest.json', (d, dir) => { glb(dir); d.credits = [{ ...mine, licence: 'CC-BY-4.0' }]; }, /needs the world's agreement/);
  await broken('not a model', 'manifest.json', (d, dir) => { writeFileSync(join(dir, 'post.glb'), 'a text that is not a model at all'); d.credits = [mine]; }, /not a glTF 2\.0/);
  await broken('a program', 'manifest.json', (d, dir) => { writeFileSync(join(dir, 'x.exe'), 'x'); }, /this kind of file isn't accepted/);
  await broken('a building there isn\'t', 'manifest.json', (d) => { d.scenery.post.in = 'chapell'; }, /no world here has the building chapell/);
  await broken('outside its building', 'manifest.json', (d) => { d.scenery.post = { in: 'chapel', at: [40, 5] }; d.where = 'place:Chapel'; }, /outside the chapel/);
  await broken('turned into the wall', 'manifest.json', (d) => { d.scenery.post = { in: 'chapel', at: [1.5, 5], yaw: -90 }; d.where = 'place:Chapel'; }, /in its wall or beyond/);
  await broken('the same the right way round', 'manifest.json', (d) => { d.scenery.post = { in: 'chapel', at: [1.5, 5], yaw: 90 }; d.where = 'place:Chapel'; }, null);
  await broken('where it is itself', 'manifest.json', (d) => { d.where = [-28.4, 0, 13]; }, /"where" is at lantern itself/);
  await broken('where it isn\'t', 'manifest.json', (d) => { d.where = [40, 0, 40]; }, /beyond "reach"/);
  await broken('a swing from nowhere', 'objects.json', (d) => { thing(d).parts[2].swing = { while: 'lit', axis: 'x', degrees: 10, seconds: 2 }; }, /"about" must be/);
  await broken('a swing that never grows', 'objects.json', (d) => { thing(d).parts[2].swing = { while: 'lit', about: [0, 1, 0], axis: 'x', degrees: 10, seconds: 2, grows: 0 }; }, /"grows" is how many seconds/);
  await broken('hands on nothing', 'objects.json', (d) => { thing(d).hands = { while: 'lit', at: 'rope' }; }, /"at" must name a point/);
  await broken('a sound there isn\'t', 'objects.json', (d) => { thing(d).sounds = [{ when: 'lit', make: 'gong' }]; }, /no sound "gong"/);
  await broken('a sound not here', 'objects.json', (d) => { thing(d).sounds = [{ when: 'lit', file: 'gong.mp3' }]; }, /gong\.mp3, which isn't here/);
  await broken('told to all from one page', 'lantern.act', (s) => s.replace('say "You light', 'announce "You light'), /goes in a handler that runs in every page/);
  // two at one place: the second stands beside, or stays put where there is no room (26 Dec: "two monks in the same position")
  { const { beside } = await import('../js/ascript/package.js'), at = [0, 1, 0], spot = [0, 0, 0.5], go = (others, isFree = () => true) => beside({ others: () => others, model: { nav: { isFree } } }, spot, [0, 0, 0], at).spot;
    const apart = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    ok(go([]) === spot && apart(go([spot]), spot) > 0.45 && Math.abs(Math.hypot(go([spot])[0], go([spot])[2]) - 0.5) < 1e-9, 'a second visitor stands beside the first');
    ok(apart(go([spot, go([spot])]), go([spot])) > 0.45, 'and a third beside both'); ok(go([spot], () => false) === spot, 'no room: as it was'); }
  // things carried, poured and drunk from, and made-up people (Dave, 26 Dec: serving ale): the small worked example, and copies of it broken
  { const r = await checkActivity(join(ROOT, 'tools/fixtures/water-jug')); ok(!r.wrong.length, `water-jug is ready: ${r.wrong.join(' | ')}`); }
  { const { doing, flowing, underTap, putDown, tipOf, POUR, FILL } = await import('../js/ascript/carry.js'), cup = { at: [0, 0, 0], sips: { every: 20, from: [0, 0.1, 0] } }, when = (id, n) => { const out = []; for (let t = 0; t < n * 1000; t += 100) if (doing(true, 1000, 1000 + t, cup, id, true).mode === 'sip') { if (!(t - out.at(-1)?.[1] <= 100)) out.push([t, t]); out.at(-1)[1] = t; } return out; };
    const a = when('cup-1', 200), b = when('cup-2', 200), gaps = a.slice(1).map((s, i) => s[0] - a[i][0]);
    ok(a.length === 10 && a.every(([s, e]) => Math.abs(e - s - 3300) < 200) && new Set(gaps).size > 5 && String(a) !== String(b) && String(a) === String(when('cup-1', 200)), `a sip in each stretch, at uneven times of its own, alike in every page: ${gaps}`);
    { const D = (t) => putDown(doing(true, 1000, 1000 + t * 1000, cup, 'cup-1', true)), next = b && a[1][0] / 1000; ok(D(1).held && D(1).u === 0 && D(8).u === 1 && !D(8).held && D(next - 1.2).held && D(next - 0.05).u === 0 && D(next + 1).held, 'a cup stands on the table between sips, the hand off it, and is in the hand for each'); }
    ok(doing(true, 1000, 1000 + 3000, cup, 'x', false).mode === 'carry', 'nothing drunk from an empty cup');
    const at = (use, t, secs) => doing({ use, at: [0, 0, 0], secs }, 0, t * 1000, {}, 'jug', false); ok(!flowing(at('pour', 0.5, POUR.secs)) && flowing(at('pour', 2, POUR.secs)) && tipOf(at('pour', 2, POUR.secs)) > 0.8 && at('pour', 4, POUR.secs).mode === 'carry', 'poured, then carried again');
    ok(!flowing(at('fill', 1, FILL.secs)) && flowing(at('fill', 3, FILL.secs)) && !flowing(at('fill', 5.5, FILL.secs)) && Math.abs(underTap({ at: [0, 0.4, 0] }, { pours: { from: [0, 0.2, 0.1] } }, 0) - 0.165) < 1e-9 && underTap({ at: [0, 0.2, 0] }, { pours: { from: [0, 0.2, 0.1] } }, 0) > 0, 'held under the tap while it runs, its lip below it, never in the floor'); }
  const water = (what, change, re, file = 'objects.json', patience = undefined) => broken(what, file, change, re, 'tools/fixtures/water-jug', patience), cupOf = (d) => d.things.find((t) => t.id === 'cup-a');
  await water('held by nothing', (d) => { cupOf(d).held = {}; }, /the point of it the hand holds/);
  await water('sips without end', (d) => { cupOf(d).held.sips.every = 2; }, /at least 8/);
  await water('sips of what isn\'t counted', (d) => { cupOf(d).held.sips.of = 'beer'; }, /"of" must name a number property/);
  await water('"taken" made by the author', (d) => { d.kinds.cup.props.taken = { type: 'yes/no', start: false, seen: 'everyone' }; }, /has "taken" by itself/);
  await water('a level of nothing', (d) => { cupOf(d).parts[1].level.of = 'depth'; }, /"of" must name a number property/);
  await water('pouring with nothing that pours', (d) => { delete d.things.find((t) => t.id === 'jug').held.pours; }, /"held" with "pours" to pour/);
  await water('a figure there isn\'t', (d) => { d.figures.who[0].body = 'dragon'; }, /is a "dragon", which there isn't/);
  await water('a figure with a cup others can tap', (d) => { d.figures.who[0].holds = 'cup-a'; }, /can't also have a "tap"/);
  await water('two with the jug at once', (s) => s.replace('    need jug is not taken else say "Someone else has the jug"\n', ''), null, 'water-jug.act', 20000);   // (refused by the player itself, in the same words)
  // a pouring seen from the side, with nobody in the way
  { const { pourView } = await import('../js/ascript/package.js'), me = [0, 0, 0.6], at = [0, 0.84, 0], go = (others, isFree = () => true) => pourView({ others: () => others, model: { nav: { isFree } } }, me, at), a = go([]), b = go([[a.from[0] * 0.6, 0, a.from[2]]]);
    ok(Math.abs(a.from[0]) > 1 && a.from[1] > 1.4 && b && Math.hypot(b.from[0] - a.from[0], b.from[2] - a.from[2]) > 0.8, 'poured: seen from the side, from the other one if someone is there'); ok(go([], () => false) === null, 'no room for it: from one\'s own eyes'); }
  await water('a jug turned inside out', (d) => { d.things.find((t) => t.id === 'jug').parts[0] = { shape: 'turned', at: [0, 0, 0], profile: [[0.05, 0.2], [0.06, 0]], colour: '#aa9977' }; }, /a list of \[radius, height\]/);
  await water('a card that asks a number, and a turned jug', (d) => { const j = d.things.find((t) => t.id === 'jug'); j.card = [{ when: 'water', say: 'Water in it' }, { say: 'Empty' }]; j.parts[0] = { shape: 'turned', at: [0, 0, 0], profile: [[0.05, 0], [0.08, 0.1], [0.05, 0.2]], open: 0.006, colour: '#aa9977' }; }, null, 'objects.json', 20000);
  await water('set down where there is no table', (d) => { d.things.find((t) => t.id === 'jug').held.stands = 'Set it down'; }, /"stands" needs "tables"/);
  await water('asked for, but never set down', (d) => { d.things.find((t) => t.id === 'jug').held.asks = 'Ask for it'; }, /"asks" needs "stands"/);
  // passed along a table (js/ascript/passing.js): over one or two neighbours, in the fewest hands; nobody between: not at all
  { const { route, between, lap } = await import('../js/ascript/passing.js'), T = { size: [3, 0.6], keep: [], toW: (p) => p, toL: (p) => p }, sit = (id, x, side) => ({ id, pos: lap(T, [x, -0.77, side * 0.72]) }), r = (people, to, side = -1) => route(T, 0.084, 0.121, [], people.map((p) => ({ ...p, pos: Object.assign([...p.pos], p.pos, { more: 0.05 }) })), { at: [-0.7, 0, -0.05], yaw: 0 }, null, sit('me', to, side).pos, 0.1);
    const man = (p) => { Object.assign(p.pos, { reach: 0.91, one: 0.745, two: 0.645 }); return p; }, a = man(sit('a', -0.325, -1)), b = sit('b', 0.325, 1), one = r([a], 0.325), two = r([b, a], 0.975, 1);
    ok(one?.who.id === 'a' && one.hands === 1 && two?.who.id === 'a' && two.hands === 2, `passed on by one, or by two: ${JSON.stringify([one, two])}`); ok(r([b], 0.975) === null && r([], 0) === null, 'nobody who can reach it: not passed');
    const { passes, leaning, strain } = await import('../js/ascript/passing.js'), J = { at: [-0.62, 0, 0], yaw: 0 }, by = [a, b], me2 = sit('me', 0.975, 1).pos, R = passes((m, k) => route(T, 0.084, 0.121, [], leaning(by, k), J, null, me2, m), false), pose = (P) => strain(R.at, R.yaw, 0.121, P);
    ok(R?.who.id === 'a' && R.hands === 2 && pose(a.pos) <= 0.051 && pose(b.pos) <= 0.051 && !a.pos.more, `neither who passes it nor who takes it next bends low: ${JSON.stringify(R)}`);   // (29 Dec)
    const tried = [], none = (m, k) => { tried.push([m, k]); return null; }; passes(none, true); ok(tried.every(([m]) => m <= 0.05), 'nobody is troubled further for one who can take it up already'); passes(none, false); ok(tried.some(([m]) => m > 0.1) && tried.every(([, k]) => k <= 0.12), 'whoever asks may reach further, those who pass it hardly');
    ok(strain([0, 0, 0], 0, 0.105, [0, 0, -0.7]) < 0 && strain([0, 0, 0], Math.PI, 0.105, [0, 0, -0.7]) > 0, 'a handle turned away takes both hands, and so must be nearer');
    const cup = [{ p: [0, 0, 0], r: 0.05 }], s = between(T, 0.084, 0.105, cup, a.pos, b.pos); ok(!s || Math.hypot(s.at[0], s.at[2]) > 0.15, 'not set down on a cup'); }
  // where to stand for a thing on a table (28 Dec: a long table's mugs could not be filled by anyone standing)
  { const { standAt } = await import('../js/ascript/package.js'), at = [0, 0.8, 0], me = [3, 0, 0], roomy = (S, o) => { const l = Math.hypot(S.spot[0], S.spot[2]), f = [-S.spot[0] / l, -S.spot[2] / l], jug = [S.spot[0] - f[1] * 0.25 + f[0] * 0.36, S.spot[2] + f[0] * 0.25 + f[1] * 0.36]; return Math.hypot(o[0] - jug[0], o[2] - jug[1]) > 0.33; }, far = (S) => Math.hypot(S.spot[0], S.spot[2]), go = (isFree, o = {}, want = null, most) => standAt({ others: () => o.others || [], people: o.people, figureAvatar: (f) => f, model: { nav: { isFree } } }, at, me, want, most);
    for (const o of [[-0.4, 0, 0.55], [0.45, 0, 0.5], [0.5, 0, -0.4]]) { const S = go(() => true, { others: [o] }); ok(S && roomy(S, o), `room for the jug by the right side, someone at ${o}: ${JSON.stringify(S?.spot)}`); }   // (29 Dec)
    const benches = (x, y, z) => Math.abs(z) > 0.92 || Math.abs(x) > 2, a = go(benches), b = go(benches, { others: [a.spot] }), want = { spot: [0, 0, -1], ahead: at };
    ok(a && benches(...a.spot) && far(a) <= 1.02 + 1e-6 && a.ahead === at, `past the bench, within a stretch: ${JSON.stringify(a)}`);
    ok(b && Math.hypot(b.spot[0] - a.spot[0], b.spot[2] - a.spot[2]) > 0.25, 'not where someone else stands'); ok(go(benches, { people: [{ pos: [a.spot[0] * 0.7, 0, a.spot[2] * 0.7] }] })?.spot.join() !== a.spot.join(), 'nor over someone made up who sits between');
    ok(go(benches, {}, want) === want, 'the place its script gives, if that is free'); ok(go(benches, {}, null, 0.88) === null, 'too far for the hand: nowhere'); ok(far(go(() => true)) < 0.6, 'near it, where nothing is in the way'); }
  await water('a table of nowhere', (d) => { d.things.find((t) => t.id === 'jug').held.stands = 'Set it down'; d.tables = [{ place: 'nowhere', size: [1, 1] }]; }, /tables\[0\]: "place" must name/);
  await water('seen from nowhere', (d) => { d.clips.pour.variants[0].view = 'moon'; }, /"view" is "side"/);
  // what only playing it finds
  await broken('never lit', 'lantern.act', (s) => s.replace('= yes for 5 minutes', '= no'), /lantern\.lit should be yes, but Ann has no/);
  await broken('never goes out', 'lantern.act', (s) => s.replace(' for 5 minutes', ''), /lantern\.lit should be no, but Ann has yes/);
  await broken('lit for one alone', 'objects.json', (d) => { d.kinds.lantern.props.lit.seen = 'page'; }, /but Bea has no/);
  await broken('says something else', 'lantern.act', (s) => s.replace('You light the lantern', 'Lit'), /was not told/);
  await broken('waits for ever', 'lantern.act', (s) => s.replace('  if lantern is lit', '  wait until lantern.lit becomes no\n  if lantern is lit'), /still going/);
  await broken('two at once, both told so', 'tests.json', (d) => { d.tests = [{ name: 'at once', steps: [{ who: 'Ann', taps: 'lantern', 'at-once': true }, { who: 'Bea', taps: 'lantern' }, { who: 'Bea', told: 'You light' }] }]; }, /Bea was not told "You light", but: Someone got there first/);
  await broken('its words in the list', 'tests.json', (d) => { d.tests[0].steps.push({ who: 'Bea', status: 'burning' }); }, /should say "burning", but says "not lit"/);
  await broken('a test of nothing', 'tests.json', (d) => { d.tests[0].steps[0].taps = 'lamp'; }, /"lamp" can't be tapped/);
} finally { rmSync(tmp, { recursive: true }); }

const S = { world: { activities: ['candles', 'chess'] } }, ask = (a, o) => wanted(S, new URLSearchParams({ activities: a }), o).join();
ok(ask('1') === 'candles,chess' && ask('draft:lantern') === '' && ask('draft:lantern', { drafts: true }) === 'lantern' && ask('draft:lantern,chess', { drafts: true }) === 'lantern,chess' && ask('draft:../x', { drafts: true }) === '', 'a draft only where drafts are allowed, by its name alone');
ok(wanted(S, new URLSearchParams()).join() === 'candles,chess' && ask('0') === '' && ask('chess') === 'chess' && !wanted({ world: {} }, new URLSearchParams()).length, 'all that a world accepts, with nothing asked; none with 0; none where none are accepted');
console.log(`check-activity: ${pass} of ${pass + fail} passed`); process.exit(fail ? 1 : 0);
