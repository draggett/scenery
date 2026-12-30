// How the page was doing when it stopped (Dave, 30 Dec: "in the iPad Safari stops responding after a while requiring a page reload"; Chrome there
// too). A page that is stopped cannot say so itself: every five seconds it notes how it is, in this tab only (sessionStorage: gone with
// the tab, sent nowhere), and after a reload what the one before last noted is there, for the frame rate panel's report
// (js/frame-metrics.js), which is sent only by its button.

const KEY = 'scenery.running', STOPS = 'scenery.stops', EVERY = 5;
/** A note in words, or '' if that visit ended as it should. n: { at (s since it began), frames (drawn since the note before), quiet (s since the chip
 *  last answered), ended, hidden, people, camera, mic, scene, pixels,
 *  owed, slowest (s: the oldest frame the chip still had to finish, the slowest of the last half minute), stall (s: the longest the page itself stood still
 *  then), events ([what, s before]: the last things that happened),
 *  wrong (the last fault the graphics told of), less (what was left out by ?less=),
 *  filming (camera on: whether its picture still moved), lost (what the browser said when its graphics ended) }. */
export function wordsOf(n) {
  if (!n || typeof n !== 'object' || !(n.at >= 10)) return '';
  const still = !!n.lost || (!n.hidden && (n.frames === 0 || n.quiet > 8)); if (n.ended && !still) return '';
  const how = n.lost ? `the browser said its graphics had ended (${n.lost})` : n.hidden ? 'while out of sight' : n.quiet > 8 ? `the graphics chip had not answered for ${Math.round(n.quiet)} s` : n.frames === 0 ? 'nothing was being drawn' : `suddenly: ${(n.frames / EVERY).toFixed(0)} frames a second just before`;
  const s1 = (x) => `${(+x || 0).toFixed(1)} s`, more = n.owed === undefined ? '' : `; a frame unfinished for ${s1(n.owed)}, the slowest in the half minute before ${s1(n.slowest)}, the page itself still for at most ${s1(n.stall)}`
    + (Array.isArray(n.events) && n.events.length ? `; just before: ${n.events.map(([w, s]) => `${w} (${Math.round(s)} s)`).join(', ')}` : '')
    + (n.wrong ? `; the graphics had complained: ${n.wrong}` : '') + (n.less ? `; without ${n.less}` : '');
  return `The visit before this one stopped after ${(n.at / 60).toFixed(1)} minutes, ${how} (${[n.scene, `${n.people} others`, `camera ${!n.camera ? 'off' : n.filming === false ? 'on but its picture still' : 'on'}`, `microphone ${n.mic ? 'on' : 'off'}`, `${((n.pixels || 0) / 1e6).toFixed(1)} million pixels`].join(', ')})${more}`;
}
/** how(): { scene, people, camera, mic, pixels, quiet }; stopped(yes): told when the chip has not answered for 8 s, and when it does again.
 *  -> { event(what): something that happened, said once a second at most; frame(): to be called for each one drawn, before: the visits before this one that stopped, the latest first, in words }. */
export function keepNote(how, stopped = () => {}) {
  let was = null, frames = 0, said = false, drawn = null, gaps = [], events = []; const t0 = performance.now();
  try { was = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { /* none, or not ours */ }
  let words = wordsOf(was);   // (the page may have begun again by itself since: the last three are kept)
  try { const all = [words, ...JSON.parse(sessionStorage.getItem(STOPS) || '[]')].filter((w) => w && typeof w === 'string').slice(0, 3); sessionStorage.setItem(STOPS, JSON.stringify(all)); words = all.join('\n'); } catch { /* storage off */ }
  const lately = () => { const now = performance.now(); return { stall: Math.max(0, ...gaps.filter((g) => now - g[0] < 30000).map((g) => g[1])) / 1000, events: events.slice(-5).map(([w, t]) => [w, (now - t) / 1000]) }; };
  const note = (more = {}) => { try { sessionStorage.setItem(KEY, JSON.stringify({ at: Math.round((performance.now() - t0) / 1000), frames, hidden: document.hidden, ...lately(), ...how(), ...more })); } catch { /* storage off */ } };
  let last = {}, silent = 0;   // (silent: at two notes running, as a page long at work hears the chip's answer late)
  setInterval(() => { last = { frames }; note(); silent = !document.hidden && how().quiet > 8 ? silent + 1 : 0; const q = silent > 1; if (q !== said) stopped(said = q); frames = 0; }, EVERY * 1000);
  addEventListener('pagehide', () => note({ ended: true, ...(frames ? {} : last) })); addEventListener('pageshow', (e) => { if (e.persisted) note(); });
  return {
    frame() { const now = performance.now(), g = drawn === null ? 0 : now - drawn; drawn = now; frames++; if (g > 100) gaps = [...gaps.filter((x) => now - x[0] < 30000 && x[1] > g), [now, g]]; },
    event(what) { const now = performance.now(), l = events.at(-1); if (l?.[0] === what && now - l[1] < 1000) return; events.push([what, now]); if (events.length > 20) events.shift(); },
    before: words
  };
}
