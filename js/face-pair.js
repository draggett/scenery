// The face tool's old and new faces, side by side (Dave, 30 Dec: Rocketbox's own face shapes, to be judged "before anything changes in the
// worlds"; notes/richer-faces.md): the same figure twice, making the same face, the one by its bones alone, as in the worlds now, the other with
// Rocketbox's face shapes (js/face-shapes.js) for all but the jaw, the eyes and their lids.
import { BS } from './face-drive.js';
import { SAID } from './face-shapes.js';
import { SpeechMouth, soundOf } from './speech-mouth.js';

/** The sounds of speech, one mouth shape each, by an example. */
const SOUNDS = { PP: 'p b m', FF: 'f v', TH: 'th', DD: 't d', KK: 'k g', CH: 'ch sh', SS: 's z', nn: 'n l', RR: 'r', aa: 'ah', E: 'eh', I: 'ee', O: 'oh', U: 'oo w' };
const GAP = 0.21;                                               // metres either side of the middle
/** [what it says, the values (S: Left, Right or both)] */
const SLIDERS = [['smile', 'mouthSmileS'], ['cheeks raised', 'cheekSquintS'], ['brows down', 'browDownS'], ['brows up, inner', 'browInnerUp'], ['brows up, outer', 'browOuterUpS'], ['nose wrinkled', 'noseSneerS'],
  ['mouth down', 'mouthFrownS'], ['mouth wide', 'mouthStretchS'], ['dimples', 'mouthDimpleS'], ['upper lip up', 'mouthUpperUpS'], ['lower lip down', 'mouthLowerDownS'], ['lips pursed', 'mouthPucker'], ['lips rounded', 'mouthFunnel'],
  ['lips pressed', 'mouthPressS'], ['lower lip in', 'mouthRollLower'], ['upper lip in', 'mouthRollUpper'], ['chin raised', 'mouthShrugLower'], ['cheeks puffed', 'cheekPuff'], ['mouth to left', 'mouthLeft'], ['mouth to right', 'mouthRight'],
  ['jaw open', 'jawOpen'], ['eyes shut', 'eyeBlinkS'], ['eyes narrowed', 'eyeSquintS'], ['eyes wide', 'eyeWideS']];
const TRIES = {
  'at rest': {}, smile: { mouthSmileS: 0.7, cheekSquintS: 0.4 }, grin: { mouthSmileS: 1, cheekSquintS: 0.8, mouthUpperUpS: 0.4, mouthLowerDownS: 0.3, jawOpen: 0.15, eyeSquintS: 0.5 }, surprised: { browInnerUp: 1, browOuterUpS: 1, eyeWideS: 1, jawOpen: 0.4 },
  cross: { browDownS: 1, noseSneerS: 0.5, eyeSquintS: 0.5, mouthPressS: 0.6 }, sad: { browInnerUp: 0.8, mouthFrownS: 0.9, mouthShrugLower: 0.5 }, disgusted: { noseSneerS: 1, mouthUpperUpS: 0.7, browDownS: 0.6, eyeSquintS: 0.5 },
  kiss: { mouthPucker: 1 }, 'cheeks puffed': { cheekPuff: 1, mouthPressS: 0.4 }, 'lips in': { mouthRollLower: 1, mouthRollUpper: 1, mouthPressS: 0.5 }, 'half a smile': { mouthSmileLeft: 0.8, cheekSquintLeft: 0.4, mouthDimpleLeft: 0.4 }
};

/** o: { renderer, $, load(): another of the figure shown, wear(av): one's own expressions on it, back(): the page's own pose again }. */
export function faces2({ renderer, $, load, wear, back }) {
  let twin = null, f0 = null, job = 0, on = false, now = {}, last = 0, sound = null, voice = null;
  const two = $('two'), all = document.querySelectorAll('.twoonly'), box = $('sliders');
  for (const [t, n] of SLIDERS) { const l = document.createElement('label'); l.append(t, Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 1, step: 0.01, value: 0, name: n })); box.append(l); }
  const inputs = [...box.querySelectorAll('input')]; let whole = null;   // (whole: a face tried that is not the same on both sides)
  for (const [t, v] of Object.entries(TRIES)) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { sound = null; whole = Object.keys(v).some((k) => /Left$/.test(k)) ? v : null; for (const i of inputs) i.value = v[i.name] ?? 0; }; $('tries').append(b, ' '); }
  box.oninput = () => { whole = sound = null; };
  for (const s of SAID) { const b = document.createElement('button'); b.textContent = SOUNDS[s]; b.onclick = () => { sound = s; whole = null; for (const i of inputs) i.value = 0; }; $('sounds').append(b, ' '); }
  /** The voice moves both mouths: the microphone's, or for tests a recording's. */
  async function speak(stream = null) {
    if (voice) { voice.stop(); voice = null; $('speak').textContent = 'Speak'; $('spoke').textContent = ''; return; }
    try {
      stream ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const v = await SpeechMouth.create(renderer.device), off = v.stop.bind(v); await v.start(stream); v.stop = () => { off(); stream.getTracks().forEach((t) => t.stop()); }; voice = v; sound = whole = null; v.resume();
      $('speak').textContent = 'Stop'; $('spoke').textContent = 'Say something: both faces follow your voice. The sound stays in this page.';
    } catch (e) { $('spoke').textContent = `The microphone: ${e.message}`; }
  }
  $('speak').onclick = () => speak();
  /** What the sliders ask for, by name; one's own expressions (the page's other sliders) with them. */
  function wanted(av) {
    const o = {}, far = +$('howfar').value, side = $('side').value, put = (k, x) => { if (x) o[k] = Math.min(1, (o[k] || 0) + x); };
    if (whole) for (const k in whole) put(k, whole[k]); else for (const i of inputs) { const x = +i.value; if (!x) continue; if (/S$/.test(i.name)) for (const s of side ? [side] : ['Left', 'Right']) put(i.name.replace(/S$/, s), x); else put(i.name, x); }
    for (const k in o) o[k] *= far;
    if (av.ownFace) { const e = [...$('exprs').querySelectorAll('[type=range]')].map((x) => +x.value); av.ownFace.vals.forEach((b, i) => b.forEach((v, j) => put(BS[j], v * e[i]))); }
    return o;
  }
  const drop = () => { if (twin?.h) renderer.removeAvatar(twin.h); twin = null; };
  async function shown(f) {
    f0 = f; const mine = ++job; drop(); if (!on || !f?.h) return;
    const av = await load(); if (mine !== job) return;
    av.pos = [GAP, 0, 0]; av.yaw = 0; av.update(0); await wear(av).catch(() => {}); if (mine !== job) return;
    av.ownImages = f.av.ownImages; av.ownPositions = f.av.ownPositions; av.richFace = true;
    const h = renderer.addAvatar(av); h.tint = f.h.tint; h.hideCards = f.h.hideCards; twin = { av, h, of: f };
  }
  two.onchange = () => {
    on = two.checked; for (const e of all) e.hidden = !on; $('headbox').classList.toggle('two', on);
    if (f0) { f0.av.pos = [on ? -GAP : 0, 0, 0]; f0.av.yaw = 0; f0.av.update(0); if (!on) back(); shown(f0); }
  };
  return {
    speak, get voice() { return voice; }, get on() { return on; }, get twin() { return twin; }, shown,
    reshaped(f) { if (twin) { twin.av.ownPositions = f.av.ownPositions; if (twin.h.ownPos) renderer.device.queue.writeBuffer(twin.h.ownPos, 0, twin.av.ownPositions); } },
    /** Both faces, eased to what is asked for, each frame; each turned on its own spot as the view is (the camera stays before them). */
    frame(f, view) {
      f0 = f; if (!on) return;
      const t = performance.now() / 1000, k = 1 - Math.exp(-Math.min(0.1, t - last) * 9), talk = voice?.values ?? null, asked = sound ? soundOf(sound) : null, to = asked ? { ...asked.values } : wanted(f.av); last = t; voice?.pump(true);
      if (asked) asked.said.forEach((x, i) => { if (x) to['say' + SAID[i]] = x; });
      for (const n of new Set([...Object.keys(now), ...Object.keys(to)])) { const x = (now[n] || 0) + ((to[n] || 0) - (now[n] || 0)) * k; if (x < 0.002 && !to[n]) delete now[n]; else now[n] = x; }
      // (the voice is quicker than the easing here, and smoothed already)
      const all = talk ? { ...now, ...Object.fromEntries(Object.entries(talk).map(([n, x]) => [n, Math.max(x, now[n] || 0)])) } : now, said = Float32Array.from(SAID, (n, i) => (talk ? voice.said[i] : now['say' + n] || 0)), speaking = !!talk || said.some((x) => x);
      const bs = Float32Array.from(BS, (n) => all[n] || 0), face = { q: null, bs, more: all }; f.av.richFace = speaking ? true : undefined;   // (as the worlds have it: the camera's shapes on both, the sounds' own on the right)
      const cap = $('twocap').children, says = speaking ? ['Now: speech by the camera’s shapes', 'New: Rocketbox’s speech shapes'] : ['The bones alone', 'With Rocketbox’s face shapes']; says.forEach((x, i) => { if (cap[i].textContent !== x) cap[i].textContent = x; });
      f.av.pos = [-GAP, 0, 0];
      for (const av of twin?.of === f ? [f.av, twin.av] : [f.av]) { av.yaw = Math.atan2(-av.pos[0], view.dist) - view.yaw; av.faceState = av === f.av || !speaking ? face : { ...face, said }; if (av.ownFace) { av.ownFace.full ??= av.ownFace.add; av.ownFace.add = $('moves').checked ? av.ownFace.full : (av.ownFace.none ??= av.ownFace.full.map(() => ({}))); } av.update(0); if (av.ownFace && !$('creases').checked) av.ownFace.w = null; }
      if (twin?.of === f) renderer.updateAvatar(twin.h, 0, [0, 0]);
    }
  };
}
