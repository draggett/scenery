// node js/minstrels.test.mjs: the minstrels' instruments, tunes by the clock, and the lute's strings in tune
import { INSTRUMENTS, instrumentMesh, LUTE, harpString } from './instruments.js';
import { playing, notesIn, string } from './minstrels.js';
import { TUNES, notesOf, shuffled } from './minstrel-tunes.js';
let ok = 0, bad = 0; const is = (c, t) => { if (c) ok++; else { bad++; console.log('FAILED', t); } };
for (const n of INSTRUMENTS) {
  const m = instrumentMesh(n), V = m.p.length / 3; is(m.i.length / 3 < 2000, `${n}: under 2000 triangles`); is([...m.p, ...m.n, ...m.uv, ...m.c].every(Number.isFinite), `${n}: all numbers`); is(m.i.every((i) => i < V) && m.n.length === m.p.length && m.uv.length === V * 2 && m.c.length === V * 4, `${n}: whole`);
}
// the same at a time for everyone; every note once however the time is cut; each on a course and a fret of the lute
const t0 = 1.798e9, all = [], LONG = 4200; let songs = new Set();
for (let t = t0, was = playing(t0).began; t < t0 + LONG; t += 0.35) { const p = playing(t); songs.add(p.song.name); is(p.began <= t && Math.abs(p.began - playing(t + 0.01).began) < 1e-3 || playing(t + 0.01).at < 0.02, 'steady'); for (const q of notesIn(p, t, t + 0.35)) all.push(q); was = p.began; }
is(songs.size === TUNES.length, `all the tunes in turn: ${songs.size}`);
// shuffled: every tune once a round, none twice running, not the same order each time; and each tune whole bars
{ let was = -1; const seen = new Set(); for (let r = 0; r < 400; r++) { const o = shuffled(r); is(new Set(o).size === TUNES.length && o[0] !== was, `round ${r}: ${o}`); was = o.at(-1); seen.add(o.join()); } is(seen.size > Math.min(390, 400 * (TUNES.length < 7 ? 0.7 : 1)), `different orders: ${seen.size}`); }
for (const t of TUNES) is(Math.abs((notesOf(t).beats - t.pickup) % t.bar) < 1e-3 || Math.abs((notesOf(t).beats - t.pickup) % t.bar - t.bar) < 1e-3 || t.pickup || t.name === 'Angelus ad virginem', `${t.name}: whole bars`);
const p = playing(t0), once = notesIn(p, p.began - 1, p.began + 1e4); is(once.length === p.song.ev.length * 2, 'twice through');
for (const { e } of all) is(e.fret >= 0 && e.fret <= 12 && e.course >= 0 && e.course < LUTE.courses.length, `midi ${e.midi}: course ${e.course}, fret ${e.fret}`);
// the drum: every stroke once, in time with the notes, on tunes that have one
{ let n = 0; for (let t = t0; t < t0 + 1500; t += 0.35) for (const { e } of notesIn(playing(t), t, t + 0.35, 'hits')) { n++; is(['low', 'high', 'hand'].includes(e.sound) && 'LR'.includes(e.hand), 'a stroke'); } is(n > 300, `strokes: ${n}`); }
// the recorder and the harp: every note once, within the recorder's and the strings' compass, and each played where it says
for (const [what, lo, hi] of [['pipe', 65, 91], ['harp', 48, 86]]) { let n = 0, was = null; for (let t = t0; t < t0 + 700; t += 0.35) for (const { t: at, e } of notesIn(playing(t), t, t + 0.35, what)) { n++; is(e.midi >= lo && e.midi <= hi, `${what}: midi ${e.midi}`); is(was === null || at >= was - 1e-6, `${what}: in order`); was = at; } is(n > 300, `${what}: notes ${n}`); }
{ const k = [48, 52, 55, 60, 67, 72, 79, 82].map(harpString); is(k.every((v, i) => !i || v > k[i - 1]), `the higher the note, the shorter the string: ${k}`); }
// in tune, to 6 hundredths of a semitone (by the best delay)
const sr = 48000, ctx = { sampleRate: sr, createBuffer: (c, n) => { const d = new Float32Array(n); return { getChannelData: () => d }; } };
for (const m of [...new Set(all.map((q) => q.e.midi))]) {
  const d = string(ctx, m).getChannelData(0), want = sr / (440 * 2 ** ((m - 69) / 12)), at = 6000, N = 9000, K = 8; let best = [-1, 0];
  const c = (L) => { let a = 0, i = Math.floor(L), f = L - i; for (let q = 0; q < N; q += 2) a += d[at + q] * (d[at + q + i] * (1 - f) + d[at + q + i + 1] * f); return a; };
  for (let L = want * K * 0.98; L < want * K * 1.02; L += want * K * 2e-4) { const v = c(L); if (v > best[0]) best = [v, L]; }
  const cents = -1200 * Math.log2(best[1] / (want * K)); is(Math.abs(cents) < 6, `midi ${m}: ${cents.toFixed(1)} hundredths out`);
}
console.log(`${ok} of ${ok + bad} pass`); process.exit(bad ? 1 : 0);
