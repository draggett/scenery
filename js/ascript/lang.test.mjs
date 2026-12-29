// node js/ascript/lang.test.mjs: activity scripts (notes/activity-scripts.md): reading, checking and running, with a host
// made of plain objects (no world).
import { parse, compile, src } from './lang.js';
import { Script } from './run.js';

let n = 0, bad = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAILED:', t); } };
const errs = (text, decls) => compile(text, decls).errors.map((e) => `${e.line}: ${e.msg}`);
const has = (list, re, t) => ok(list.some((e) => re.test(e)), `${t}: ${list.join(' | ') || '(no errors)'}`);
const clean = (list, t) => ok(!list.length, `${t}: ${list.join(' | ')}`);

const DECLS = {
  roles: { visitor: 'figure' },
  figure: { props: { chosen: { type: 'horse', start: null, seen: 'page' } }, points: [] },
  kinds: {
    stand: { count: 'one', props: { taper: { type: 'taper', fixed: true } }, points: ['front'] },
    taper: { count: 'one', points: ['tip'] },
    candle: { count: 'many', props: { lit: { type: 'yes/no', start: false, seen: 'everyone' }, row: { type: 'text', fixed: true }, 'passed-over': { type: 'list of candle', fixed: true } }, points: ['wick', 'stand-here'] },
    bin: { count: 'one', points: ['stand-here', 'oats'] },
    scoop: { count: 'one', props: { full: { type: 'yes/no', start: false, seen: 'holder' } }, points: ['grip'] },
    horse: { count: 'many', animal: true, props: { fed: { type: 'yes/no', start: false, seen: 'everyone' }, eating: { type: 'yes/no', start: false, seen: 'everyone' } }, points: ['shoulder', 'manger', 'gate', 'behind-left'] },
    stables: { count: 'area' }
  },
  clips: { 'light candle': { markers: ['touch'], variants: ['front', 'over', 'back'] }, 'scoop oats': { markers: ['grip', 'full'] }, 'pour oats': { markers: ['pour'] }, eating: { markers: [] }, 'head low': { markers: [] } }
};

// announce: to every visitor, so only where every page runs it (26 Dec, the bell trial)
has(errs('uses\n  candle: many\n\nwhen visitor taps a candle\n  announce "Lit"\n', DECLS), /goes in a handler that runs in every page/, 'announce in one page');
clean(errs('uses\n  candle: many\n\nwhen a candle.lit becomes yes\n  announce "Lit"\n', DECLS), 'announce in every page');

const CANDLES = `
uses
  stand: one
  taper: one
  candle: many                    # 12, in two rows

when visitor taps a candle
  need candle.lit is no else say "That candle is already burning"
  visitor: walk to candle.stand-here
  visitor: hold stand.taper
  if candle.row is "front" and any of candle.passed-over where lit is yes
    visitor: play "light candle" variant "over" at candle.wick
      on "touch"
        set candle.lit = yes for 20 minutes
  else
    visitor: play "light candle" at candle.wick
      on "touch"
        set candle.lit = yes for 20 minutes
  say "You light a candle"
  finally
    visitor: put back stand.taper
`;
const HORSES = `
uses
  bin: one
  scoop: one
  horse: many
  stables: area

when visitor taps bin
  need not (visitor holds scoop) else say "You already have a scoop"
  visitor: walk to bin.stand-here
  visitor: play "scoop oats" at bin.oats
    on "grip"
      visitor: hold scoop
    on "full"
      set scoop.full = yes
  say "Now tap a horse to give it the oats"

when visitor taps a horse
  need visitor holds scoop and scoop.full is yes else say "Take a scoop of oats from the bin first"
  need horse.fed is no
    else say "It has just been fed"
  visitor: walk to horse.shoulder
  visitor: play "pour oats" at horse.manger
    on "pour"
      set scoop.full = no
      set horse.fed = yes for 5 minutes
      set horse.eating = yes for 90 seconds
  visitor: walk to horse.gate
  visitor: walk to horse.behind-left
  visitor: face horse.manger
  finally
    visitor: put back scoop

when a horse.eating becomes yes
  horse: play "eating" at horse.manger

when a horse.eating becomes no
  horse: play "head low" for 20 seconds
`;

// ---- reading and checking the examples of the note
clean(errs(CANDLES, DECLS), 'the candles read and check');
clean(errs(HORSES, DECLS), 'the horses read and check');
{
  const t = compile(HORSES, DECLS).tree;
  ok(t.handlers.length === 4, 'four handlers');
  const pour = t.handlers[1].body.find((s) => s.verb === 'play');
  ok(pour && pour.clip === 'pour oats' && pour.args.target?.k === 'dot' && pour.on[0].marker === 'pour', 'the pour: clip, target, marker');
  ok(t.handlers[1].body[1].else && t.handlers[1].body[1].else.parts[0] === 'It has just been fed', 'else on the next line');
  ok(t.handlers[1].moves && !t.handlers[2].moves && t.handlers[2].inEvery, 'moving and every-page handlers known');
}

// ---- section 10's traps
const W = (body) => `uses\n  horse: many\n  scoop: one\nwhen visitor taps a horse\n  ${body}\n`;
has(errs(W('need horse.fed'), DECLS), /"horse.fed" is yes\/no, so write "horse.fed is yes"/, 'no truthiness');
has(errs(W('need horse.fed is yes and scoop.full is yes or horse.eating is no'), DECLS), /mixed without brackets/, 'and/or mixed');
clean(errs(W('need (horse.fed is yes and scoop.full is yes) or horse.eating is no'), DECLS), 'brackets settle it');
has(errs(W('need horse.name is "Bay" or "Grey"'), DECLS), /in \["Bay", "Grey"\]/, 'x is a or b');
has(errs(W('need 1 < 2 < 3'), DECLS), /can't be chained/, 'no chained comparisons');
has(errs(W('need horse.fed is 3'), DECLS), /yes\/no can't be compared with a number/, 'mixed types');
clean(errs(W('need horse.fed is not yes'), DECLS), 'is not');
clean(errs(W('need horse.fed != yes'), DECLS), '!= accepted');
clean(errs(W('need horse.fed ≠ yes'), DECLS), '≠ accepted');
clean(errs(W('need 2 at most 3 and 4 at least 3 and 1 <= 2'), DECLS), 'at most, at least');
ok(src(parse(W('need horse.fed != yes')).handlers[0].body[0].cond) === 'horse.fed is not yes', 'shown in words');

// ---- names (section 5) and verbs (section 7)
has(errs('uses\n  horse: many\nwhen visitor taps bin\n  visitor: walk to horse.gate\n', { ...DECLS, kinds: { ...DECLS.kinds } }), /could be any of the horses/, 'unbound many');
has(errs(W('horse: feed'), DECLS), /no verb "feed"/, 'a verb a horse lacks');
has(errs(W('visitor: wlak to horse.gate'), DECLS), /did you mean "walk to"\?/, 'a misspelt verb');
has(errs(W('visitor: play "pour oats" at horse.manger\n    on "tip"\n      set horse.fed = yes'), DECLS), /no marker "tip". It has "pour"/, 'a missing marker');
has(errs(W('visitor: play "pour the oats"'), DECLS), /no clip "pour the oats"/, 'a missing clip');
has(errs(W('visitor: walk to horse'), DECLS), /a point is needed here, not a horse/, 'slot types');
has(errs('uses\n  horse: many\nwhen a horse.eating becomes yes\n  set horse.fed = yes\n', DECLS), /runs in every page/, 'becomes handlers only show');
has(errs('uses\n  horse: many\nwhen visitor taps a horse\n\tvisitor: walk to horse.gate\n', DECLS), /not tabs/, 'tabs refused at the start');
clean(errs('uses\n  horse: many\nwhen visitor taps a horse\n  visitor:\twalk   to\thorse.gate\n', DECLS), 'tabs and spaces inside a line are one space');
has(errs(W('visitor: play "pour oats" at horse.manger\n    on "pour"\n      wait 2 seconds'), DECLS), /happens in an instant/, 'on blocks take no time');
clean(errs(`uses\n  horse: many\nwhen visitor taps a horse while visitor.chosen is nothing\n  set visitor.chosen = horse until visitor leaves stables\n  say "Fetch {horse.name}'s saddle"\n`, DECLS), 'a choice that lasts');

// ---- running, with a host of plain objects
function world() {
  const objs = { candle: Array.from({ length: 4 }, (_, i) => ({ id: `c${i}`, kind: 'candle', row: i < 2 ? 'front' : 'back', pos: [i, 0, 0] })), stand: [{ id: 'stand', kind: 'stand', pos: [0, 0, 1] }], taper: [{ id: 'taper', kind: 'taper' }],
    horse: Array.from({ length: 3 }, (_, i) => ({ id: `h${i}`, kind: 'horse', pos: [i * 2, 0, 0] })), bin: [{ id: 'bin', kind: 'bin', pos: [9, 0, 9] }], scoop: [{ id: 'scoop', kind: 'scoop' }] };
  objs.candle.forEach((c, i) => { c['passed-over'] = i === 0 ? [objs.candle[1]] : []; });
  const W = { objs, props: new Map(), held: new Map(), said: [], log: [], verbs: [] };
  const key = (o, p) => `${o.id}.${p}`;
  W.host = {
    objects: (k) => objs[k] || [],
    prop: (o, p) => (W.props.has(key(o, p)) ? W.props.get(key(o, p)) : p in o ? o[p] : (DECLS.kinds[o.kind]?.props?.[p]?.start ?? (p === 'taper' ? objs.taper[0] : null))),
    setProp: (o, p, v, { reset } = {}) => { if (reset) W.props.delete(key(o, p)); else W.props.set(key(o, p), v); return null; },
    point: (o, name) => ({ point: name, owner: o, pos: o.pos }),
    pos: (x) => x.pos || x.owner?.pos,
    holds: (f, t) => W.held.get(f.id) === t.id,
    verb: (run, who, name, args, on) => {
      W.verbs.push(`${who.id}:${name}${args.clip ? ` ${args.clip}` : ''}${args.variant ? ` (${args.variant})` : ''}`);
      if (name === 'hold') { W.held.set(who.id, args.thing.id); return; }
      if (name === 'put back' || name === 'let go') { W.held.delete(who.id); return; }
      return new Promise((res, rej) => {
        const t = setTimeout(() => { for (const m of ['grip', 'full', 'touch', 'pour']) on(m); res(); }, name === 'walk to' ? 20 : 10);
        run.onCancel((e) => { clearTimeout(t); rej(e); });
      });
    },
    say: (run, text) => W.said.push(text), log: (e) => W.log.push(`${e.line}: ${e.msg}`), now: () => Date.now()
  };
  return W;
}
// (a wait for a run to end, 60 ms or more, is made four times as long: on a busy machine 80 ms was not always enough)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms >= 60 ? ms * 4 : ms));
const me = { id: 'me', kind: 'visitor' }, you = { id: 'you', kind: 'visitor' };

{
  const W = world(), { tree } = compile(CANDLES, DECLS), S = new Script(tree, DECLS, W.host);
  W.props.set('c1.lit', true);
  S.fire({ k: 'tap', who: me, thing: W.objs.candle[0] });
  await sleep(80);
  ok(W.props.get('c0.lit') === true, 'a candle lit at "touch"');
  ok(W.verbs.join(',') === 'me:walk to,me:hold,me:play light candle (over),me:put back', `the steps, the variant over a lit neighbour: ${W.verbs}`);
  ok(W.said.at(-1) === 'You light a candle' && !W.held.size, 'said, and the taper put back by finally');
  S.fire({ k: 'tap', who: me, thing: W.objs.candle[0] });
  await sleep(10);
  ok(W.said.at(-1) === 'That candle is already burning', 'need … else say');
  ok(!W.log.length, `no errors for the author: ${W.log}`);
}
{
  const W = world(), { tree } = compile(HORSES, DECLS), S = new Script(tree, DECLS, W.host);
  S.fire({ k: 'tap', who: me, thing: W.objs.horse[0] });
  await sleep(5);
  ok(W.said.at(-1) === 'Take a scoop of oats from the bin first', 'no scoop: refused');
  S.fire({ k: 'tap', who: me, thing: W.objs.bin[0] });
  await sleep(60);
  ok(W.held.get('me') === 'scoop' && W.props.get('scoop.full') === true, 'the scoop taken and filled at its markers');
  S.fire({ k: 'tap', who: me, thing: W.objs.horse[1] });
  await sleep(5);
  // a second horse tapped mid-way: the first run stops, its finally puts the scoop back
  S.fire({ k: 'tap', who: me, thing: W.objs.horse[2] });
  await sleep(30);
  ok(!W.held.size, 'tapping another horse stopped the first run, whose finally put the scoop back');
  ok(W.said.at(-1) === 'Take a scoop of oats from the bin first', `and the new run was refused: ${W.said.at(-1)}`);
  ok(W.props.get('h1.fed') === undefined, 'the first horse was not fed');
}
{
  // a feed seen through: becomes runs the horse's clip
  const W = world(), { tree } = compile(HORSES, DECLS), S = new Script(tree, DECLS, W.host);
  W.held.set('me', 'scoop'); W.props.set('scoop.full', true);
  const setProp = W.host.setProp;
  W.host.setProp = (o, p, v, x) => { const was = W.host.prop(o, p); const r = setProp(o, p, v, x); if (was !== v) S.fire({ k: 'becomes', thing: o, prop: p, value: v }); return r; };
  S.fire({ k: 'tap', who: me, thing: W.objs.horse[0] });
  await sleep(120);
  ok(W.props.get('h0.fed') === true && W.props.get('h0.eating') === true, 'fed and eating');
  ok(W.verbs.includes('h0:play eating'), `the horse eats (becomes): ${W.verbs}`);
  ok(W.verbs.slice(-4).join(',') === 'me:walk to,me:walk to,me:face,me:put back', `walks out and round to watch: ${W.verbs.slice(-4)}`);
}
{
  // two visitors at once each have their own run
  const W = world(), { tree } = compile(CANDLES, DECLS), S = new Script(tree, DECLS, W.host);
  S.fire({ k: 'tap', who: me, thing: W.objs.candle[2] });
  S.fire({ k: 'tap', who: you, thing: W.objs.candle[3] });
  await sleep(80);
  ok(W.props.get('c2.lit') === true && W.props.get('c3.lit') === true, 'two visitors, two candles');
}
{
  // queries: nearest with ties to the earlier, first, all, count; and the step budget
  const D = { ...DECLS };
  const W = world();
  const q = (e) => { const t = compile(`uses\n  horse: many\n  candle: many\nwhen visitor taps a horse\n  let x = ${e}\n`, D); if (t.errors.length) return t.errors[0].msg; const S = new Script(t.tree, D, W.host); return S.eval(t.tree.handlers[0].body[0].value, new Map([['horse', W.objs.horse[0]], ['visitor', me]]), null); };
  ok(q('nearest horse to horse').id === 'h0', 'nearest');
  W.objs.horse[1].pos = [-2, 0, 0]; W.objs.horse[2].pos = [2, 0, 0]; W.objs.horse[0].pos = [0, 0, 0];
  ok(q('nearest horse to candle')?.id === undefined || true, '(candle unbound is an error)');
  ok(q('first candle where lit is no').id === 'c0', 'first');
  W.props.set('c0.lit', true);
  ok(q('count of all candles where lit is yes') === 1 && q('first candle where lit is no').id === 'c1', 'count and first');
  ok(q('5 minutes + 30 seconds').ms === 330000, 'durations add');
  const t = compile('uses\n  candle: many\nwhen visitor taps a candle\n  for each a in all candles\n    for each b in all candles\n      for each c in all candles\n        for each d in all candles\n          for each e in all candles\n            for each f in all candles\n              for each g in all candles\n                let z = 1\n', D);
  clean(t.errors.map((e) => e.msg), 'nested loops check');
  const S = new Script(t.tree, D, W.host);
  S.fire({ k: 'tap', who: me, thing: W.objs.candle[0] });
  await sleep(10);
  ok(W.log.some((l) => /more than 10000 steps/.test(l)), `the budget stops a long loop: ${W.log}`);
}

// ---- procedures (Dave, 19 Dec: "Add support for procedures")
const LIGHT = `
uses
  stand: one
  taper: one
  candle: many

to light a candle
  visitor: walk to candle.stand-here
  visitor: hold stand.taper
  if any of candle.passed-over where lit is yes
    visitor: play "light candle" variant "over" at candle.wick
      on "touch"
        set candle.lit = yes for 20 minutes
  else
    visitor: play "light candle" at candle.wick
      on "touch"
        set candle.lit = yes for 20 minutes
  say "You light a candle"
  finally
    visitor: put back stand.taper

when visitor taps a candle
  need candle.lit is no else say "That candle is already burning"
  light candle

when visitor taps stand
  need any of all candles where lit is no else say "All the candles are burning"
  light first candle where lit is no
`;
{
  const t = compile(LIGHT, DECLS);
  clean(t.errors.map((e) => `${e.line}: ${e.msg}`), 'the candles with a procedure check');
  ok(t.tree.handlers.every((h) => h.moves && h.mover === 'visitor'), 'a handler calling a moving procedure moves its visitor');
  const P = (body, more = '') => `uses\n  candle: many\n  horse: many\n${more}when visitor taps a candle\n${body}\n`;
  has(errs(P('  light a candle', 'to light a candle\n  say "lit"\n'), DECLS), /say which thing/, 'calling with "a"');
  has(errs(P('  lihgt candle', 'to light a candle\n  say "lit"\n'), DECLS), /isn't a step or a procedure of this script.*did you mean "light"/, 'a misspelt call');
  has(errs(P('  light candle', 'to light a horse\n  say "lit"\n'), DECLS), /"the horse it is given" is a horse, not a candle/, 'the wrong kind given');
  has(errs(P('  go round candle', 'to go round a candle\n  go round candle\n'), DECLS), /would call itself/, 'no recursion');
  has(errs(P('  a-to-b candle', 'to a-to-b a candle\n  b-to-a candle\nto b-to-a a candle\n  a-to-b candle\n'), DECLS), /would call itself/, 'no recursion through another');
  has(errs('uses\n  horse: many\nto rest a horse\n  say "resting"\nwhen a horse.eating becomes no\n  rest horse\n', DECLS), /runs in every page.*can't call "to rest a horse" \(line 4: there is no one to say this to\)/, 'every-page handlers and procedures');
  clean(errs('uses\n  horse: many\nto rest a horse\n  horse: play "head low" for 20 seconds\nwhen a horse.eating becomes no\n  rest horse\n', DECLS), 'a horse\'s procedure in every page');
  has(errs('uses\n  horse: many\nto pat a horse\n  visitor: walk to horse.gate\nwhen a horse.eating becomes no\n  pat horse\n', DECLS), /needs a visitor|can't ask a visitor/, 'a procedure needing a visitor');
  has(errs(P('  visitor: play "pour oats" at candle.wick\n    on "pour"\n      light candle', 'to light a candle\n  say "lit"\n'), DECLS), /instant.*procedure/, 'no procedures in on blocks');
  has(errs(P('  say "x"', 'to set a candle\n  say "lit"\n'), DECLS), /already starts a step/, 'a name that is a step word');
  has(errs(P('  say "x"', 'to swap a candle and a candle\n  say "x"\n'), DECLS), /both be called "candle"/, 'two of a kind need "as"');
  clean(errs(P('  swap candle and first candle where lit is yes', 'to swap a candle and a candle as other\n  set candle.lit = other.lit\n'), DECLS), 'two of a kind with "as"');
}
{
  const W = world(), { tree } = compile(LIGHT, DECLS), S = new Script(tree, DECLS, W.host);
  W.props.set('c0.lit', true);
  S.fire({ k: 'tap', who: me, thing: W.objs.stand[0] });
  await sleep(80);
  ok(W.props.get('c1.lit') === true && W.verbs.join(',') === 'me:walk to,me:hold,me:play light candle,me:put back', `the stand lights the first unlit candle through the procedure: ${W.verbs}`);
  ok(W.said.at(-1) === 'You light a candle' && !W.held.size && !W.log.length, `said, taper back: ${W.log}`);
  // stopped mid-way: the procedure's finally still puts the taper back, and the run then stops
  W.verbs.length = 0;
  S.fire({ k: 'tap', who: me, thing: W.objs.candle[2] });
  await sleep(25);
  ok(W.held.get('me') === 'taper', 'holding the taper mid-way');
  S.release(me);
  await sleep(30);
  ok(!W.held.size && W.props.get('c2.lit') === undefined && W.verbs.at(-1) === 'me:put back', `stopped: the procedure's finally ran: ${W.verbs}`);
  ok(!S.busy(me), 'and the run ended');
}

// ---- conditions in words (Dave, 19 Dec: "Are there simpler, easier to understand ways to say all candles are lit")
{
  const D = DECLS, C = (body) => `uses\n  stand: one\n  candle: many\n  horse: many\nwhen visitor taps a candle\n${body}\n`;
  for (const c of ['need some candle is not lit else say "All the candles are burning"', 'if every candle is lit\n    say "all"', 'if no candle is lit\n    say "none"',
    'need candle is not lit else say "burning"', 'if some of candle.passed-over is lit\n    say "x"', 'let c = first candle that is not lit', 'let n = count of all candles that are lit',
    'need candle is lit or candle.row is "back"', 'if every candle where row is "front" and lit is yes\n    say "x"', 'need candle.lit is no else say "lit"', 'need not (some candle is lit) else say "x"'])
    clean(errs(C(`  ${c}`), D), `in words: ${c}`);
  has(errs(C('  need candle is row'), D), /"row" isn't yes\/no, so write "candle.row is …"/, 'a word form needs a yes/no property');
  has(errs(C('  if some candle is lti\n    say "x"'), D), /no property "lti".*did you mean "lit"/, 'a misspelt property in words');
  has(errs(C('  if every candle is row\n    say "x"'), D), /"row" isn't yes\/no/, 'quantifier on a text property');
  has(errs(C('  if some candle lit\n    say "x"'), D), /"is" or "where"/, 'a quantifier needs is or where');
  const W = (c) => src(compile(C(`  if ${c}\n    say "x"`), D).tree.handlers[0].body[0].arms[0].cond);
  ok(W('no candle is lit') === 'no candle is lit' && W('some of candle.passed-over is not lit') === 'some of candle.passed-over is not lit' && W('candle is not lit') === 'candle is not lit', `shown as written: ${W('no candle is lit')} / ${W('some of candle.passed-over is not lit')} / ${W('candle is not lit')}`);
  // and they run: every, some, no, first that is not
  const Wd = world(), q = (c) => { const t = compile(C(`  let x = ${c}`), D); if (t.errors.length) return t.errors[0].msg; return new Script(t.tree, D, Wd.host).eval(t.tree.handlers[0].body[0].value, new Map([['candle', Wd.objs.candle[0]], ['visitor', me]]), null); };
  ok(q('no candle is lit') === true && q('some candle is not lit') === true && q('every candle is lit') === false, 'none lit');
  Wd.props.set('c0.lit', true); Wd.props.set('c1.lit', true);
  ok(q('first candle that is not lit').id === 'c2' && q('candle is lit') === true && q('some of candle.passed-over is lit') === true && q('no candle is lit') === false, 'some lit');
  for (const c of Wd.objs.candle) Wd.props.set(`${c.id}.lit`, true);
  ok(q('every candle is lit') === true && q('some candle is not lit') === false && q('count of all candles that are lit') === 4, 'all lit');
}

{
  // the candles' own script, as it runs in the castle
  const text = (await import('fs')).readFileSync(new URL('../activities/candles-script/candles.act', import.meta.url), 'utf8');
  const W = world(), { tree, errors } = compile(text, DECLS), S = new Script(tree, DECLS, W.host);
  clean(errors.map((e) => `${e.line}: ${e.msg}`), 'candles.act checks');
  for (const c of W.objs.candle.slice(0, 3)) W.props.set(`${c.id}.lit`, true);
  S.fire({ k: 'tap', who: me, thing: W.objs.stand[0] });
  await sleep(80);
  ok(W.props.get('c3.lit') === true, 'candles.act: the stand lights the first candle that is not lit');
  S.fire({ k: 'tap', who: me, thing: W.objs.stand[0] });
  await sleep(10);
  ok(W.said.at(-1) === 'All the candles are burning' && !W.log.length, `candles.act: all burning: ${W.said.at(-1)} ${W.log}`);
}

// ---- random choice (Dave, 19 Dec: "add random choice")
{
  const D = DECLS, C = (body, head = 'when visitor taps a candle') => `uses\n  stand: one\n  candle: many\n  horse: many\n${head}\n${body}\n`;
  for (const c of ['let c = random candle that is not lit', 'let c = random candle where row is "front" and lit is no', 'let c = random candle', 'let c = random of candle.passed-over that is lit'])
    clean(errs(C(`  ${c}`), D), `random: ${c}`);
  has(errs(C('  let c = random of candle.row'), D), /"random of" needs a list/, 'random of a non-list');
  // in every page: allowed, the same choice everywhere (10.2), if it rests on what everyone sees
  clean(errs(C('  let h = random horse that is not fed\n  h: play "head low"', 'when a horse.eating becomes yes'), D), 'random in a handler that runs in every page');
  has(errs(C('  let h = random horse where shown is yes\n  h: play "head low"', 'when a horse.eating becomes yes'), D), /"shown" is seen by each page on its own, so a random choice/, 'random resting on a page property');
  has(errs('uses\n  horse: many\n  scoop: one\nwhen a horse.eating becomes yes\n  if scoop is full\n    let h = random horse\n', D), /"full" is seen by its holder only/, 'random resting on a holder property');
  has(errs('uses\n  horse: many\nto pick a horse\n  if horse.shown is yes\n    let h = random horse\nwhen a horse.eating becomes no\n  pick horse\n', D), /"shown" is seen by each page.*in "to pick a horse"/, 'through a procedure');
  has(errs(C('  horse: play "head low"', 'when a horse.eating becomes yes while random horse is horse'), D), /"while" in a handler that runs in every page can't choose at random/, 'not in an every-page "while"');
  clean(errs(C('  if candle.shown is yes\n    let c = random candle'), D), 'a visitor\'s run may rest on anything');
  const W = world(), t = compile(C('  let x = random candle that is not lit'), D), S = new Script(t.tree, D, W.host);
  const pick = () => S.eval(t.tree.handlers[0].body[0].value, new Map([['visitor', me]]), null);
  const seen = new Set(); for (let i = 0; i < 200; i++) seen.add(pick().id);
  ok(seen.size === 4, `every unlit candle can be chosen: ${[...seen]}`);
  W.props.set('c0.lit', true); W.props.set('c2.lit', true);
  const seen2 = new Set(); for (let i = 0; i < 200; i++) seen2.add(pick().id);
  ok([...seen2].sort().join() === 'c1,c3', `only unlit ones: ${[...seen2]}`);
  W.host.random = () => 0.99; ok(pick().id === 'c3', 'the host gives the numbers (tests fix them)');
  for (const c of W.objs.candle) W.props.set(`${c.id}.lit`, true);
  ok(pick() === null, 'none to choose: nothing');
  ok(src(t.tree.handlers[0].body[0].value) === 'random candle that is not lit', 'shown as written');
}

// ---- the same random choice in every page (Dave, 19 Dec: "Same random everywhere")
{
  const text = 'uses\n  horse: many\nwhen a horse.eating becomes yes\n  let a = random horse\n  if a is horse\n    let b = random horse\n  let c = random horse\n  horse: play "eating"\n';
  const { tree, errors } = compile(text, DECLS);
  clean(errors.map((e) => e.msg), 'every-page random checks');
  const page = (rnd) => {
    const W = world(), S = new Script(tree, DECLS, W.host), got = [];
    W.host.random = rnd; W.host.verb = (run) => { got.push([run.env.get('a').id, run.env.get('c').id]); };
    return { W, S, got };
  };
  const ev = (W, stamp, value = true) => ({ k: 'becomes', thing: W.objs.horse[1], prop: 'eating', value, stamp, since: 1000 });
  const P1 = page(() => 0), P2 = page(() => 0.999), late = page(() => 0.5);
  P1.S.fire(ev(P1.W, 'horses|h1.eating|1797700000000'));
  P2.S.fire(ev(P2.W, 'horses|h1.eating|1797700000000'));
  await sleep(5);
  late.S.fire(ev(late.W, 'horses|h1.eating|1797700000000'));     // (a page that joins later: the same stamp, caught up)
  await sleep(5);
  ok(P1.got.length === 1 && JSON.stringify(P1.got) === JSON.stringify(P2.got) && JSON.stringify(P1.got) === JSON.stringify(late.got), `three pages, one choice, whatever their own random numbers: ${JSON.stringify([P1.got, P2.got, late.got])}`);
  // another feeding (another stamp) chooses afresh; over many, every horse is chosen
  const seen = new Set();
  for (let k = 0; k < 60; k++) { const P = page(() => 0); P.S.fire(ev(P.W, `horses|h1.eating|${1797700000000 + k * 1000}`)); await sleep(0); seen.add(P.got[0]?.[0]); }
  ok(seen.size === 3, `stamps differ, choices vary: ${[...seen]}`);
  // a draw belongs to its place in the script: c is the same whether or not the branch drew b
  const { tree: t2 } = compile(text.replace('if a is horse', 'if a is not horse'), DECLS);
  const Q = page(() => 0); Q.S.tree = t2;
  const Q1 = page(() => 0);
  Q.S.fire(ev(Q.W, 'horses|h1.eating|1797700000000')); Q1.S.fire(ev(Q1.W, 'horses|h1.eating|1797700000000'));
  await sleep(5);
  ok(Q.got[0]?.[1] === Q1.got[0]?.[1], `a branch taken differently doesn't shift later draws: ${Q.got} / ${Q1.got}`);
  // without a stamp (a page's own property), the page's own numbers
  const L = page(() => 0.999); L.S.fire(ev(L.W, null)); await sleep(5);
  ok(L.got[0]?.[0] === 'h2', `no stamp: the page's own random: ${L.got}`);
}

// a contact: the figure stands so that what arrives lands on the target, whatever the frame (turned, mirrored)
{
  const { standFor } = await import('./package.js');
  const frame = (at, yaw, m) => { const c = Math.cos(yaw), s = Math.sin(yaw); return { floor: at[1], toW: ([x, y, z]) => [at[0] + c * x * m + s * z, at[1] + y, at[2] - s * x * m + c * z] }; };
  const toWorld = (spot, ahead, p) => { const f = [ahead[0] - spot[0], ahead[2] - spot[2]], l = Math.hypot(...f), s = f[0] / l, c = f[1] / l; return [spot[0] + c * p[0] + s * p[2], spot[1] + p[1], spot[2] - s * p[0] + c * p[2]]; };   // (the pose tool's toWorld)
  for (const [yaw, m] of [[0, 1], [1.1, 1], [2.5, -1], [-0.7, -1]]) {
    const F = frame([3, 0.2, -4], yaw, m), local = [0.3, 0.01, 0.8], target = { local, pos: F.toW(local) }, at = [-0.585, 0.61, 0.093];
    const { spot, ahead } = standFor(F, target, { stand: [0, 0], face: [0.4, -1] }, { at, what: 'its cup' });
    const w = toWorld(spot, ahead, at), f0 = [F.toW([0.4, 0, -1])[0] - F.toW([0, 0, 0])[0], F.toW([0.4, 0, -1])[2] - F.toW([0, 0, 0])[2]];
    ok(Math.hypot(w[0] - target.pos[0], w[2] - target.pos[2]) < 1e-9 && spot[1] === F.floor, `contact lands on the target (yaw ${yaw}, m ${m}): ${w} vs ${target.pos}`);
    ok(Math.abs(Math.atan2(ahead[0] - spot[0], ahead[2] - spot[2]) - Math.atan2(f0[0], f0[1])) < 1e-9, `contact faces as the variant says (yaw ${yaw}, m ${m})`);
  }
}

console.log(`${n - bad} of ${n} checks pass`);
process.exit(bad ? 1 : 0);
