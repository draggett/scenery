// The park's dancing (Dave, 4 and 5 Dec): a group dances on the dance floor, chosen in a section of the panel, the same in every view. Its records are among
// the world's shared figures (dance, danceGone: py/serve.py, docs/shared-scene.md); dance.js plays them, dance-music.js gives the music.
import { DanceFloor, dancersIn, mergeDance } from './dance.js';
import { danceMusic, trackFor } from './dance-music.js';
import { DANCES, COUPLE_DANCES } from '../../../js/avatar.js';

const PANEL = `<h1 style="margin-top:14px">Dancing</h1>
    <div class="subtitle">A group dances on the park's dance floor (off the north avenue): they walk in, take their places and dance to openly licensed motion capture (Rocketbox, CMU). Nobody is seated.</div>
    <div class="control-group"><label><span>Where</span></label><select id="dance-floor" aria-label="Dance floor" autocomplete="off"></select></div>
    <div class="control-group"><label><span>Dancers</span></label><select id="dance-n" aria-label="How many dance" autocomplete="off"></select></div>
    <div class="control-group"><label><span>Dance</span></label><select id="dance-clip" aria-label="Which dance" autocomplete="off"></select></div>
    <div class="control-group"><label><span>Arrangement</span></label><select id="dance-layout" aria-label="Arrangement" autocomplete="off"><option value="circle">a loose circle</option><option value="line">a line</option></select></div>
    <div class="control-group"><label><span>Timing</span></label><select id="dance-timing" aria-label="Timing" autocomplete="off"><option value="sync">in step</option><option value="offset">offset, one after another</option></select></div>
    <div class="btn-row">
      <button id="dance-go" title="Up to six walk onto the dance floor and dance">Dance</button>
      <button id="dance-stop" title="They stop and walk off (click again to clear at once)">Stop dancing</button>
    </div>
    <div class="hint" id="dance-info"></div>`;

export default async function dancing(settings, page) {
  const box = page.panel(PANEL), $ = (id) => box.querySelector(`#${id}`), floors = () => page.model()?.danceFloors || [];
  const tunes = danceMusic(); globalThis.__danceMusic = tunes;
  const danceFloor = new DanceFloor({
    get renderer() { return page.renderer; }, get crowd() { return page.crowd; }, model: page.model, get walkSpeed() { return page.walk.speeds; }, floors,
    // (the same route in every page: round the site only, not the chairs and doors as they are here now)
    routeFor: page.walk.route,
    // (dancers come from ~20 m off, by the north gate, and go back there: Dave, 5 Dec: at 8 m their walk was missed)
    exitFrom: (pos) => page.walk.exitFrom(pos, 20), followRoute: page.walk.follow,
    clock: () => page.now() / 1000,                     // (the shared clock: the dancers are in step in every view)
    onChange: () => info()
  });
  globalThis.__dance = danceFloor;   // (for tests)
  for (let n = 1; n <= 6; n++) $('dance-n').add(new Option(`${n}`, n));
  $('dance-n').value = 6;
  DANCES.forEach((d) => $('dance-clip').add(new Option(d.short, d.id)));
  COUPLE_DANCES.forEach((d) => $('dance-clip').add(new Option(d.short, d.id)));
  $('dance-clip').add(new Option('a different dance each', 'mixed'));
  $('dance-clip').add(new Option('shuffled: one dance after another, without end', 'shuffle'));
  for (const f of floors()) $('dance-floor').add(new Option(f.label, f.id));
  for (const id of ['dance-n', 'dance-clip', 'dance-layout', 'dance-timing']) page.keep(id);   // (kept in this browser for the next visit; Dave, 5 Dec)
  $('dance-go').disabled = !floors().length;
  if (!floors().length) $('dance-info').textContent = 'No dance floor in this scene.';

  const wanted = () => ({ floor: $('dance-floor').value, n: +$('dance-n').value, dance: $('dance-clip').value, layout: $('dance-layout').value, timing: $('dance-timing').value });
  $('dance-go').onclick = () => {
    const floor = floors().find((f) => f.id === $('dance-floor').value);
    if (!floor) return;
    page.lookAt([floor.at[0], 1.0, floor.at[2]], { distance: 11, pitch: 0.4 });
    page.changeFigures({ dance: wanted() });
  };
  function info() {
    const gs = danceFloor.groups, g = gs.find((x) => !x.leaving);
    if (!g) { $('dance-info').textContent = gs.length ? 'Leaving…' : ''; return; }
    const what = g.dance === 'mixed' ? 'each their own dance' : g.dance === 'shuffle' ? 'all the dances, shuffled' : [...DANCES, ...COUPLE_DANCES].find((d) => d.id === g.dance)?.short ?? g.dance;
    $('dance-info').textContent = `${dancersIn(g)} dancing on ${g.floor.label}: ${what}, ${g.timing === 'sync' ? 'in step' : 'offset'}. Motion: Rocketbox (MIT) and the CMU mocap database; see Credits.`;
  }
  // a change while they dance takes effect at once: they pause, then start the new routine (Dave, 5 Dec)
  // (in every view: the change goes to the world, and each page restyles its dancers from it)
  for (const id of ['dance-n', 'dance-clip', 'dance-layout', 'dance-timing']) $(id).addEventListener('change', () => {
    const d = page.figures().dance;
    if (d && !d.stop && d.floor === $('dance-floor').value) page.changeFigures({ dance: wanted() });
  });
  $('dance-stop').onclick = () => {
    // they stop and walk off, in every view; a second click, while they go, clears them at once
    const f = page.figures();
    if (f.dance || f.danceGone) page.changeFigures({ dance: null }); else danceFloor.clear();
  };

  return {
    floor: danceFloor, music: tunes,
    set on(v) { tunes.on = v; },
    update: (now, dt) => danceFloor.update(now, dt),
    agents: () => danceFloor.agents(),                  // (walkers give way to them too)
    /** The dancers as the world has them: every page plays the same records on the shared clock. */
    async figures(f) {
      const d = f.dance?.events ? f.dance : null, e = d && d.events[d.events.length - 1];
      if (e && !d.stop) for (const [id, v] of [['dance-floor', d.floor], ['dance-n', e.n], ['dance-clip', e.dance], ['dance-layout', e.layout], ['dance-timing', e.timing]]) $(id).value = String(v);
      try { await danceFloor.sync(d, f.danceGone?.events ? f.danceGone : null); } catch (err) { $('dance-info').textContent = err.message; console.error(err); }
    },
    change(f, patch, t) { if ('dance' in patch) Object.assign(f, mergeDance(f.dance, f.danceGone, patch.dance, t, Math.floor(Math.random() * 2 ** 31))); },
    /** Heard from where I listen, panned by the way I face, fading with distance (Dave, 5 Dec). */
    sound(now) {
      const ear = page.ear();
      tunes.update(now, ear ? danceFloor.dancingNow().map((f) => ({ key: trackFor(f.dance), at: f.at, radius: f.radius, level: 1 })) : [], ear, page.facing(), page.speaking());
    },
    remove() { danceFloor.clear(); tunes.stop(); box.remove(); }
  };
}
