// The rules of Klondike patience.   node js/activities/patience/klondike.test.mjs
import * as K from './klondike.js';
let pass = 0, fail = 0; const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
const count = (s) => [...s.stock, ...s.waste, ...s.cols.flatMap((c) => [...c.down, ...c.up]), ...s.homes.flatMap((h, i) => Array.from({ length: h }, (_, r) => i * 13 + r))];
const whole = (s) => { const c = count(s); return c.length === 52 && new Set(c).size === 52; };
const card = (t) => K.SUITS.indexOf(t.at(-1)) * 13 + ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(t.slice(0, -1));
const st = (o) => ({ stock: (o.stock || []).map(card), waste: (o.waste || []).map(card), homes: o.homes || [0, 0, 0, 0], cols: Array.from({ length: 7 }, (_, i) => ({ down: (o.down?.[i] || []).map(card), up: (o.up?.[i] || []).map(card) })) });

const d = K.deal(7);
ok(whole(d) && d.stock.length === 24 && d.cols.every((c, i) => c.down.length === i && c.up.length === 1), 'the deal: 24 in the pack, one to seven in the columns, the last of each face up');
ok(JSON.stringify(K.deal(7)) === JSON.stringify(d) && JSON.stringify(K.deal(8)) !== JSON.stringify(d), 'the same number, the same deal');
{ // the shuffle is even: each card about as often at each place
  const at = new Array(52).fill(0); for (let i = 0; i < 20000; i++) at[K.shuffled(i * 7919 + 1)[0]]++;
  const x = at.reduce((a, n) => a + (n - 20000 / 52) ** 2 / (20000 / 52), 0); ok(x < 90, `an even shuffle (chi-squared ${x.toFixed(1)} for 51)`);
}
{ let s = d; for (let i = 0; i < 24; i++) s = K.play(s, 'd'); ok(!s.stock.length && s.waste.length === 24, 'one at a time through the pack'); s = K.play(s, 'd'); ok(JSON.stringify(s.stock) === JSON.stringify(d.stock) && !s.waste.length, 'and it is the pack again, in the same order'); }
{ let s = K.play(d, 'd', 3); ok(s.waste.length === 3 && s.waste.at(-1) === d.stock.at(-3), 'three at a time'); for (let i = 0; i < 8; i++) s = K.play(s, 'd', 3); ok(s.stock.length === 24, 'eight times three, then the pack again'); }
const a = st({ waste: ['3S'], up: [['9H', '8S', '7D'], ['10C'], ['AD'], [], ['KS'], ['4H'], ['2D']], down: [['5C']], homes: [0, 0, 0, 0] });
ok(!K.why(a, '1', '2', 3) && K.play(a, '123').cols[1].up.length === 4 && K.play(a, '123').cols[0].up[0] === card('5C') && !K.play(a, '123').cols[0].down.length, 'a run moves, and the card under it is turned up');
ok(/takes a red 9/.test(K.why(a, 'w', '2')) && /Only a king/.test(K.why(a, '1', '4', 1)) && !K.why(a, '5', '4') && !K.why(a, 'w', '6'), `a card goes on the next higher of the other colour, a king on an empty place: ${K.why(a, 'w', '2')}`);
ok(!K.why(a, '3', 'D') && /ace of diamonds goes there first/.test(K.why(a, '7', 'D')) && /for the hearts/.test(K.why(a, '3', 'H')), 'an ace goes home first, each to its own suit');
{ const s = K.play(K.play(a, '3D'), '7D'); ok(s.homes[2] === 2 && K.play(s, 'D6') === null, 'the 2 follows it home'); const t = K.play({ ...s, waste: [card('3S')] }, 'w6'); ok(K.play(t, 'D6')?.homes[2] === 1, 'and comes back onto a black 3'); }
ok(K.play(a, '99') === null && K.play(a, '1') === null && K.play(a, '129') === null, 'nonsense is refused');
ok(K.why(a, '1', '2', 0) && K.play(a, '120') === null, 'no cards is no move');
{ const s = st({ homes: [12, 12, 12, 11], up: [['KS'], ['KH'], ['KD'], ['KC', 'QC'].slice(0, 1), ['QC']] }); ok(K.clear(s) && K.finish(s).length === 5, 'all face up: the rest goes home'); }
ok(!K.clear(a) && !K.finish(a).length && !K.stuck(a), 'not while one is face down');
ok(K.stuck(st({ up: [['KS'], ['KH'], ['9S'], ['9C'], ['5S'], ['5C'], ['3S']], down: [['2H'], ['AS'], [], ['AC'], [], [], ['AH']], stock: ['7S', '7C'] })), 'no move left is seen');
ok(!K.stuck(st({ up: [['KS'], ['KH'], ['9S'], ['9C'], ['5S'], ['5C'], ['3S']], down: [['2H'], ['AS'], [], ['AC'], [], [], ['AH']], stock: ['7S', '8D', '7C'] })), 'a card in the pack that goes is a move');
{ // many games by a simple player: the cards stay whole, replay agrees, and some come out
  let out = 0, whole1 = true, same = true, longest = 0;
  for (let g = 1; g <= 300; g++) {
    let s = K.deal(g); const ms = []; let idle = 0;
    while (!K.won(s) && idle < 60 && ms.length < 400) {
      let m = null;
      for (const f of ['1', '2', '3', '4', '5', '6', '7', 'w']) { for (const h of K.SUITS) if (!K.why(s, f, h)) { m = f + h; break; } if (m) break; }
      if (!m) for (let f = 1; f <= 7 && !m; f++) { const c = s.cols[f - 1]; if (c.down.length) for (let t = 1; t <= 7; t++) if (!K.why(s, `${f}`, `${t}`, c.up.length)) { m = K.word(f, t, c.up.length); break; } }
      if (!m) for (let t = 1; t <= 7; t++) if (!K.why(s, 'w', `${t}`)) { m = `w${t}`; break; }
      idle = m ? 0 : idle + 1; m ??= 'd'; const n = K.play(s, m); if (!n) break; s = n; ms.push(m); if (!whole(s)) whole1 = false;
    }
    if (K.won(s)) out++; longest = Math.max(longest, ms.join(' ').length); if (JSON.stringify(K.replay(g, ms.join(' '))) !== JSON.stringify(s)) same = false;
  }
  ok(whole1 && same && out > 15, `300 games played: ${out} came out`); console.log(`${out} of 300 games came out for a simple player; the longest took ${longest} characters`);
}
console.log(`${pass} of ${pass + fail} checks pass`); if (fail) process.exit(1);
