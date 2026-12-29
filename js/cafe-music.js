/**
 * Quiet music in a building, such as a café (scene.json: world.music).
 * - Heard in the café's main room at a low level, faintly through an open door (the way round to it, as
 *   for voices: heardOver), not at all elsewhere.
 * - Turned down while I speak or a group near me speaks.
 * - Loaded only when first heard (4 MB), paused while out of hearing, looped.
 * - Played through Web Audio (a gain node: an <audio>'s volume cannot be set on iPhones), started on a
 *   tap or key press (browsers allow no sound before one).
 */
const LEVEL = 0.14, DUCKED = 0.4, REACH = 8;      // gain in the room; the share left while someone speaks; m past the room

// also the castle chapel's chant (Dave, 9 Dec: "old church music or monks singing ... for the chapel"):
// tracks, a list played in turn from one at random (each loaded as it comes), at its own level
export function cafeMusic({ heard, tracks = [], level = LEVEL }) {
  let at = Math.floor(Math.random() * tracks.length);
  let ctx = null, el = null, gain = null, on = true, playing = false, want = 0, quietSince = 0, unlocked = false, heardAt = 0, err = '';
  const unlock = () => { unlocked = true; ctx?.resume(); };
  const allowed = () => unlocked || !!navigator.userActivation?.hasBeenActive;   // (a tap before this player was made counts too)
  addEventListener('pointerdown', unlock, { capture: true }); addEventListener('keydown', unlock, { capture: true });
  function start() {
    if (el) return;
    ctx = new AudioContext();
    el = new Audio(tracks[at]); el.loop = tracks.length === 1; el.crossOrigin = 'anonymous'; el.preload = 'auto';
    el.addEventListener('ended', () => { at = (at + 1) % tracks.length; el.src = tracks[at]; if (playing) el.play().catch((e) => { playing = false; err = e.message; }); });
    gain = ctx.createGain(); gain.gain.value = 0;
    ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination);
    if (allowed()) ctx.resume();
  }
  return {
    get on() { return on; },
    set on(v) { on = !!v; },
    /** Another list of tracks (another world's; [] for none). */
    set tracks(list) { if (JSON.stringify(list) === JSON.stringify(tracks)) return; el?.pause(); ctx?.close(); el = ctx = gain = null; playing = false; want = 0; tracks = [...list]; at = Math.floor(Math.random() * tracks.length); },
    /** Each frame: where it is heard from (0 = not at all, 1 = in the room), and whether someone speaks. */
    update(now, reach, speaking) {
      heardAt = reach;
      const target = on && tracks.length ? level * reach * (speaking ? DUCKED : 1) : 0;
      if (target > 0.001) {
        start(); quietSince = 0;
        if (!playing && allowed()) { playing = true; ctx.resume(); el.play().catch((e) => { playing = false; err = e.message; }); }
      } else if (playing) {
        quietSince ||= now;
        if (now - quietSince > 3000) { el.pause(); playing = false; }
      }
      if (gain && Math.abs(target - want) > 0.002) { want = target; gain.gain.setTargetAtTime(target, ctx.currentTime, speaking ? 0.15 : 0.6); }
    },
    /** How much of the music reaches the ear: 1 in the café, fading over REACH m by the way round. */
    reach(ear, room, t) {
      if (!room) return 0;
      const here = heard.roomAt(ear);
      if (here && here.building === room.building && here.name === room.name && here.storey === room.storey) return 1;
      const d = heard.over(room.pos, ear, room, t);
      return d < REACH ? 0.5 * (1 - d / REACH) : 0;
    },
    state: () => ({ on, playing, track: tracks[at], level: +want.toFixed(3), reach: +heardAt.toFixed(2), loaded: !!el, error: err, audio: ctx?.state })
  };
}
