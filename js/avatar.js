// An avatar in the scene (PLAN.md S1): a Rocketbox skinned mesh body (`.mesh.bin`, format in
// docs/formats.md, written by py/figures/body_export.py) playing a clip (`.anim.bin`). The files are
// in data/bodies. Skinning runs on the GPU
// (js/mesh-gpu.js); this module decodes, samples the clip, computes skin matrices on the CPU and
// keeps the avatar's placement (feet on the floor at `pos`, facing `yaw`, 0 = +z).

import { fetchBlocks } from './blocks.js';
import { Lap } from './lap.js';
import { bitmapOf, made, share, spent, SHADED } from './pixels.js';
import { decodeAnimFile, createPose, resetPose, bindClip, sampleClip, mixPose, computeSkinMatrices, createSkinScratch, encodeOctNormal } from './splat-format.js';
import { Rig } from './pose-tools.js';
import * as TA from './table-arms.js';
import { cardArms } from './card-hands.js';
import { composeTRS, invert } from './mat4.js';
import { faceValue, Blinker, BS, BS_FIRST } from './face-drive.js';
import { LiveEyes } from './eyes.js';
const LATER = new Set(BS.slice(BS_FIRST)), EYES_SENT = ['eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookUpLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft'].map((n) => BS.indexOf(n));
import { exprLift, followFace } from './face-creases.js';
import { filesVersion, getKept, putKept } from './bake-cache.js';

/** A rotation [x, y, z, w] scaled by k (0: none, 1: all of it). */
const scaleTurn = (q, k) => {
  const w = Math.max(-1, Math.min(1, q[3])), a = 2 * Math.acos(w), s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-6 || k <= 0) return k <= 0 ? [0, 0, 0, 1] : q;
  const h = (a * k) / 2, f = Math.sin(h) / s;
  return [q[0] * f, q[1] * f, q[2] * f, Math.cos(h)];
};
const copyPose = (dst, src) => { dst.pos.set(src.pos); dst.quat.set(src.quat); dst.scl.set(src.scl); };

// The bodies exported next door, and the clips made for their two armatures (f_ / m_).
export const BODIES = [
  ['female_adult_01', 'woman: shirt and jeans'], ['female_adult_05', 'woman: blazer and jeans'],
  ['female_adult_09', 'woman: long cardigan'], ['business_female_01', 'woman: trouser suit'],
  ['medical_female_01', 'woman: scrubs'],
  // (more, 4 Dec: docs/figures-review.md; exported here by tools/body_export.py into data/bodies; offered once
  // measured and cloned: woman: brown dress, vest top, patterned top, red blazer still to come)
  ['female_adult_04', 'woman: leather jacket'],
  // dancers (Dave, 5 Dec: "female figures in dance outfits with swirling dresses or skirts"): OUTFITS below
  ['dancer_red', 'woman: dancer, red circle skirt'], ['dancer_blue', 'woman: dancer, blue half-circle skirt'], ['dancer_gold', 'woman: dancer, long gold skirt'],
  // medieval (Dave, 10 Dec: "a suite of avatars in medieval clothing"; docs/medieval-avatars.md): OUTFITS below
  ['lord', 'man: medieval lord'], ['lady', 'woman: medieval lady'], ['monk', 'man: medieval monk'], ['nun', 'woman: medieval nun'], ['groom', 'man: medieval groom'], ['rider', 'man: medieval rider'], ['guard', 'man: medieval guard'], ['lutenist', 'man: medieval lute player'], ['drummer', 'man: medieval drummer'], ['flutist', 'woman: medieval flute player'], ['harpist', 'woman: medieval harp player'], ['miniskirt', 'woman: jumper and miniskirt'], ['alewife', 'woman: medieval alewife'],
  ['business_male_01', 'man: business suit'],
  ['male_adult_04', 'man: jacket and hoodie'], ['male_adult_08', 'man: shirt and trousers'],
  ['business_male_04', 'man: waistcoat'], ['medical_male_01', 'man: scrubs'],
  ['male_adult_12', 'man: denim jacket'], ['male_adult_03', 'man: tweed jacket'], ['business_male_07', 'man: shirt and tie']   // (man: T-shirt, grey jacket to come)
];
/**
 * Dance outfits (5 Dec; docs/skirt-physics.md): Rocketbox's woman in a bikini (Sports_Female_01, a whole bare
 * body) with a bodice and shoes painted onto her body texture (our own plain colours: no third-party
 * textures) and a simulated skirt (js/skirt.js; the renderer gives one to any avatar with an outfit's
 * skirt). top: the bodice (sRGB 0-255); shoes; skirt: { kind: circle | half, length from the waist (m),
 * colour (linear RGB) }.
 */
export const OUTFITS = {
  dancer_red: { base: 'sports_female_01', top: [20, 18, 22], shoes: [25, 18, 16], skirt: { kind: 'circle', length: 0.6, colour: [0.42, 0.02, 0.03] } },
  dancer_blue: { base: 'sports_female_01', top: [235, 232, 222], shoes: [200, 190, 180], skirt: { kind: 'half', length: 0.5, colour: [0.03, 0.09, 0.32] } },
  dancer_gold: { base: 'sports_female_01', top: [16, 52, 34], shoes: [120, 80, 30], skirt: { kind: 'circle', length: 0.76, colour: [0.55, 0.33, 0.04] } },
  // the medieval figures: texture, the body texture dressed from Gemini's pictures (py/blender/project_outfit.py;
  // its alpha 0 where the body's own texel stays: the bare hands); headTexture, the collar and upper chest, which
  // Rocketbox keeps in the head's texture (Dave, 10 Dec: "Fix the collar"); garments, the loose pieces (the hat,
  // the fur collar, the sleeves: py/blender/lord_garments.py) added to the body's mesh, their swatches in
  // garmentTexture, in a corner of the body texture nothing else uses (Dave, 10 Dec: "Yes, build them"); the houppelande's skirt simulated
  lord: { base: 'sports_male_01', texture: 'data/outfits/lord-body.png', skin: 'data/outfits/lord-skin.png', headTexture: 'data/outfits/lord-head.png',
    garments: 'data/outfits/lord-garments.json', garmentTexture: 'data/outfits/lord-garments.png', // (the coat's bell, a stiff wool flaring to the picture's hem: flare, stiff and length tuned on avatar-fit.html, Dave 11 Dec)
      skirt: { kind: 'half', length: 0.54, flare: 0.3, stiff: 10, damp: 6, outward: true, colour: [0.13, 0.008, 0.011], texture: 'data/outfits/lord-skirt.png' } },
  // (Dave, 10 Dec: "Start the lady": her veil, circlet, cauls and the surcoat's hem from py/blender/lady_garments.py;
  // the floor-length skirt simulated)
  lady: { base: 'sports_female_01', texture: 'data/outfits/lady-body.png', skin: 'data/outfits/lady-skin.png', headTexture: 'data/outfits/lady-head.png',
    garments: 'data/outfits/lady-garments.json', garmentTexture: 'data/outfits/lady-garments.png',
    sheer: { veil: 0.7 },   // (her veil slightly translucent, Dave 11 Dec: the picture's shows her hair and the cauls through it)
    // (an A-line gown to the floor, close at the hips, shallow folds: tuned on avatar-fit.html, Dave 11 Dec; its picture
    // carries the surcoat below the waist, ermine front, the side openings and the blue back: py/blender/skirt_texture.py)
    skirt: { kind: 'circle', length: 1.08, flare: 0.21, stiff: 3, flutes: 0.3, ease: 0.005, damp: 6, outward: true, feet: true, colour: [0.016, 0.037, 0.1], texture: 'data/outfits/lady-skirt.png' } },
  // (Dave, 13 Dec: "Yes, build him": a Benedictine's black habit, its scapular and beads painted on, from his front, back and
  // side pictures (py/blender/project_outfit.py --side); the hood, sleeves and shoes from py/blender/monk_garments.py;
  // below the belt the habit simulated, to the ankles; tools/build_monk.sh builds it all)
  monk: { base: 'sports_male_01', texture: 'data/outfits/monk-body.png', skin: 'data/outfits/monk-skin.png', headTexture: 'data/outfits/monk-head.png',
    garments: 'data/outfits/monk-garments.json', garmentTexture: 'data/outfits/monk-garments.png',
    skirt: { kind: 'circle', length: 0.92, flare: 0.045, flareSide: 0.08, attach: true, stiff: 3, flutes: 0.5, ease: 0.035, damp: 6, outward: true, feet: true, colour: [0.009, 0.009, 0.009], texture: 'data/outfits/monk-skirt.png',
      // (the scapular below the belt, front and back: 29 cm wide, ending 24 cm from the floor, the back one standing well
      // off the habit as in his side picture; Dave, 13 Dec: "The scapular is separate from the skirt")
      panels: [{ u: 0.75, width: 0.29, to: 0.84, off: [0.01, 0.006, 0.006] }, { u: 0.25, width: 0.3, to: 0.84, off: [0.03, 0.025, 0.06] }] } },
  // (Dave, 13 Dec: the nun, from her front, back and side pictures as the monk: her white wimple painted on, the black
  // veil lined in white, the sleeves, the scapular's back above the belt and her shoes from py/blender/nun_garments.py,
  // with the lady's bun and bust shaping; below the belt the habit and its scapular as his; tools/build_nun.sh)
  nun: { base: 'sports_female_01', texture: 'data/outfits/nun-body.png', skin: 'data/outfits/nun-skin.png', headTexture: 'data/outfits/nun-head.png',
    garments: 'data/outfits/nun-garments.json', garmentTexture: 'data/outfits/nun-garments.png',
    skirt: { kind: 'circle', length: 0.96, flare: 0.055, flareSide: 0.13, attach: true, stiff: 3, flutes: 0.5, ease: 0.02, damp: 6, outward: true, feet: true, colour: [0.007, 0.007, 0.007], texture: 'data/outfits/nun-skirt.png',
      panels: [{ u: 0.75, width: 0.23, to: 0.86, off: [0.01, 0.006, 0.006] }, { u: 0.25, width: 0.226, to: 0.86, off: [0.012, 0.01, 0.015] }] } },
  // (Dave, 23 Dec: the stable groom, from his three pictures: tunic, belt and hose painted on, the coif and shoes from
  // py/blender/groom_garments.py; the tunic's skirt to mid thigh, its pouch painted on it; tools/build_groom.sh)
  groom: { base: 'sports_male_01', texture: 'data/outfits/groom-body.png', skin: 'data/outfits/groom-skin.png', headTexture: 'data/outfits/groom-head.png',
    garments: 'data/outfits/groom-garments.json', garmentTexture: 'data/outfits/groom-garments.png',
    skirt: { kind: 'half', length: 0.36, flare: 0.24, ease: 0.008, stiff: 20, close: true, flutes: 0.4, damp: 6, outward: true, colour: [0.11, 0.03, 0.015], texture: 'data/outfits/groom-skirt.png' } },
  // (Dave, 23 Dec: the alewife, from his three pictures: gown and neckline painted on, the kerchief, belt and shoes from
  // py/blender/alewife_garments.py; the apron a cloth of its own before the skirt; tools/build_alewife.sh)
  alewife: { base: 'sports_female_01', texture: 'data/outfits/alewife-body.png', skin: 'data/outfits/alewife-skin.png', headTexture: 'data/outfits/alewife-head.png',
    garments: 'data/outfits/alewife-garments.json', garmentTexture: 'data/outfits/alewife-garments.png',
    skirt: { kind: 'circle', length: 1.008, hang: 0.048, flare: 0.062, flareSide: 0.1, attach: true, stiff: 3, flutes: 0.5, ease: 0.03, damp: 6, outward: true, feet: true, colour: [0.11, 0.115, 0.04], texture: 'data/outfits/alewife-skirt.png',
      texV: 0.7, panels: [{ u: 0.75, own: true, width: [0.27, 0.41, 0.5], to: 0.714, off: [0.001, 0.006, 0.008] }] } },
  // (Dave, 23 Dec: the lord's rider: cotehardie, belt, hose and beard painted on, the red hood and the cuffed boots from
  // py/blender/rider_garments.py; tools/build_rider.sh)
  rider: { base: 'sports_male_01', texture: 'data/outfits/rider-body.png', skin: 'data/outfits/rider-skin.png', headTexture: 'data/outfits/rider-head.png', beard: true,   // (beard: not on a captured face, js/face-bake3.js dressedHead)
    garments: 'data/outfits/rider-garments.json', garmentTexture: 'data/outfits/rider-garments.png',
    skirt: { kind: 'half', length: 0.33, flare: 0.24, ease: 0.008, stiff: 20, close: true, flutes: 0.4, damp: 6, outward: true, colour: [0.012, 0.018, 0.045], texture: 'data/outfits/rider-skirt.png' } },
  // (Dave, 26 Dec: a jumper, a miniskirt and ankle boots, from his three pictures; the skirt goes with her hips and thighs, no hanging cloth;
  // py/blender/miniskirt_garments.py, tools/build_miniskirt.sh)
  miniskirt: { base: 'sports_female_01', texture: 'data/outfits/miniskirt-body.png', skin: 'data/outfits/miniskirt-skin.png', headTexture: 'data/outfits/miniskirt-head.png',
    garments: 'data/outfits/miniskirt-garments.json', garmentTexture: 'data/outfits/miniskirt-garments.png' },
  // (Dave, 26 Dec: the castle guard, from his three pictures: a quilted gambeson with a high collar under a red surcoat, whose top is joined to him;
  // py/blender/guard_garments.py, tools/build_guard.sh. His kettle hat is js/hats.js's)
  guard: { base: 'sports_male_01', texture: 'data/outfits/guard-body.png', skin: 'data/outfits/guard-skin.png', headTexture: 'data/outfits/guard-head.png',
    garments: 'data/outfits/guard-garments.json', garmentTexture: 'data/outfits/guard-garments.png',
    skirt: { kind: 'half', length: 0.35, flare: 0.23, ease: 0.008, stiff: 20, close: true, flutes: 0.4, damp: 6, outward: true, colour: [0.1, 0.008, 0.014], texture: 'data/outfits/guard-skirt.png' } },
  // (Dave, 26 Dec: the first of the minstrels, a lute player, from his three pictures: tunic, belt, hose and beard painted on, the hood worn down and the
  // ankle boots from py/blender/lutenist_garments.py; tools/build_lutenist.sh)
  lutenist: { base: 'sports_male_01', texture: 'data/outfits/lutenist-body.png', skin: 'data/outfits/lutenist-skin.png', headTexture: 'data/outfits/lutenist-head.png', beard: true,
    garments: 'data/outfits/lutenist-garments.json', garmentTexture: 'data/outfits/lutenist-garments.png',
    skirt: { kind: 'half', length: 0.43, flare: 0.24, ease: 0.008, stiff: 20, close: true, flutes: 0.4, damp: 6, outward: true, colour: [0.2, 0.038, 0.011], texture: 'data/outfits/lutenist-skirt.png' } },
  // (Dave, 26 Dec: the drummer, half mustard and half dark blue; py/blender/parti.py, drummer_garments.py; tools/build_drummer.sh)
  drummer: { base: 'sports_male_01', texture: 'data/outfits/drummer-body.png', skin: 'data/outfits/drummer-skin.png', headTexture: 'data/outfits/drummer-head.png',
    garments: 'data/outfits/drummer-garments.json', garmentTexture: 'data/outfits/drummer-garments.png',
    skirt: { kind: 'half', length: 0.395, flare: 0.24, ease: 0.008, stiff: 20, close: true, flutes: 0.4, damp: 6, outward: true, colour: [0.06, 0.06, 0.06], texture: 'data/outfits/drummer-skirt.png' } },
  // (Dave, 27 Dec: the flute player, from his three pictures: a long madder gown, belt and shoes, two plaits wound round her head; and her "sister" with the
  // harp, the same shapes in other colours; py/blender/flutist_garments.py, py/recolour_outfit.py, tools/build_flutist.sh)
  flutist: { base: 'sports_female_01', texture: 'data/outfits/flutist-body.png', skin: 'data/outfits/flutist-skin.png', headTexture: 'data/outfits/flutist-head.png',
    garments: 'data/outfits/flutist-garments.json', garmentTexture: 'data/outfits/flutist-garments.png',
    skirt: { kind: 'circle', length: 1.02, hang: 0.034, flare: 0.058, flareSide: 0.112, attach: true, stiff: 3, flutes: 0.5, ease: 0.02, damp: 6, outward: true, feet: true, colour: [0.1, 0.012, 0.011], texture: 'data/outfits/flutist-skirt.png' } },
  harpist: { base: 'sports_female_01', texture: 'data/outfits/harpist-body.png', skin: 'data/outfits/harpist-skin.png', headTexture: 'data/outfits/harpist-head.png',
    garments: 'data/outfits/flutist-garments.json', garmentTexture: 'data/outfits/harpist-garments.png',
    skirt: { kind: 'circle', length: 1.02, hang: 0.034, flare: 0.058, flareSide: 0.112, attach: true, stiff: 3, flutes: 0.5, ease: 0.02, damp: 6, outward: true, feet: true, colour: [0.035, 0.09, 0.095], texture: 'data/outfits/harpist-skirt.png' } },
};
// the bodies exported here (tools/body_export.py), not next door
const LOCAL_BODIES = new Set(['sports_female_01', 'sports_male_01', 'female_adult_04', 'female_adult_11', 'sports_female_02', 'female_party_02', 'business_female_02',
  'male_adult_12', 'male_adult_09', 'male_adult_03', 'business_male_07', 'male_adult_07']);
// Clips: Rocketbox's own (MIT) and 100STYLE standing styles (CC BY 4.0) retargeted by
// py/figures/retarget_bodies.py.
/** Openly licensed dances (py/retarget_dances.py): CMU mocap, and Rocketbox's own (MIT); the dance floor's choices. */
export const DANCES = [
  { id: 'lib_dancing_cool', label: 'dancing: cool (Rocketbox)', short: 'cool' },
  { id: 'lib_dancing_neutral', label: 'dancing: easy-going (Rocketbox)', short: 'easy-going' },
  { id: 'lib_dancing_silly', label: 'dancing: silly (Rocketbox)', short: 'silly' },
  { id: 'lib_dancing_aggressive', label: 'dancing: wild (Rocketbox)', short: 'wild' },
  { id: 'dance_cmu_charleston', label: 'dancing: Charleston (CMU mocap)', short: 'Charleston' },
  { id: 'dance_cmu_salsa', label: 'dancing: salsa steps (CMU mocap)', short: 'salsa steps' },
  { id: 'dance_cmu_macarena', label: 'dancing: the Macarena (CMU mocap)', short: 'the Macarena' },
  { id: 'dance_cmu_chicken', label: 'dancing: chicken dance (CMU mocap)', short: 'chicken dance' },
  { id: 'dance_cmu_twist', label: 'dancing: the Twist (CMU mocap)', short: 'the Twist' },
  { id: 'dance_cmu_cabbage', label: 'dancing: Cabbage Patch (CMU mocap)', short: 'Cabbage Patch' }
];
/** Danced by two together, each with a clip of their own (<id>_a leads, <id>_b follows; where each begins is in data/clips/dances.json): Dave, 31 Dec. */
export const COUPLE_DANCES = [{ id: 'dance_cmu_couple', label: 'dancing: salsa in couples (CMU mocap)', short: 'salsa, in couples' }];
export const CLIPS = [
  ['style_neutral', 'standing (100STYLE)'], ['gestic_listen_neutral_01', 'listening (Rocketbox)'],
  ['gestic_talk_neutral_01', 'talking (Rocketbox)'], ['style_waving', 'waving (100STYLE)'],
  ['style_handsinpockets', 'hands in pockets (100STYLE)'], ['style_armsfolded', 'arms folded (100STYLE)'],
  ['style_akimbo', 'hands on hips (100STYLE)'], ['style_proud', 'proud (100STYLE)'], ['style_elated', 'elated (100STYLE)'],
  // dances we may share (py/retarget_dances.py; credits in data/clips/dances.json and credits.html)
  ...DANCES.map((d) => [d.id, d.label])
];
/**
 * Rocketbox's own clips for the activities' skills (MIT; tools/body_export.py --clip, into data/clips; Dave, 14 Dec:
 * "Rocketbox first"), and the actions made of them: segments [clip, from s, to s] played once, one after another,
 * over whatever the body is doing (Avatar.startAction). An action's index is how it is shared (the state's g).
 */
export const ACT_CLIPS = /^(crouch_(in|idle|gestic|out)|work_(table|mid)|drink_(drinking|idle)|documents_take|knock_door|try_door_(inwards|outwards)|cmu_[a-z_]+)$/;
// (cmu_*: pick-up and reach stretches of CMU takes, py/retarget_actions.py, credits in data/clips/actions.json;
// a segment's fourth number is its playback rate: the takes' reaches are quicker than lighting a candle)
export const ACTIONS = {
  crouch: { f: [['crouch_in', 0, 2.5], ['crouch_idle', 0, 1.5], ['crouch_out', 0, 2.67]], m: [['crouch_in', 0, 4.5], ['crouch_idle', 0, 1.5], ['crouch_out', 0, 4.5]] },
  workMid: { f: [['work_mid', 0, 4]], m: [['work_mid', 0, 4]] },
  workTable: { f: [['work_table', 0, 3.6]], m: [['work_table', 0, 3.6]] },   // (leaning over: hands forward at ~0.9 m from 1.5 s)
  knock: { f: [['knock_door', 0, 3.17]], m: [['knock_door', 0, 3]] },
  take: { f: [['documents_take', 0, 4]], m: [['documents_take', 0, 4]] },
  pickUp: { f: [['cmu_bend_pickup', 0, 3.5]], m: [['cmu_bend_pickup', 0, 3.5]] },             // (the hand at the floor ~1.7 s)
  takeAhead: { f: [['cmu_take_ahead', 0, 3.2]], m: [['cmu_take_ahead', 0, 3.2]] },             // (hands at ~0.7 m, 0.6 m ahead, 0.7–2.8 s)
  reachLow: { f: [['cmu_reach_low', 0, 1.8, 0.6]], m: [['cmu_reach_low', 0, 1.8, 0.6]] },      // (3 s; the hand out ~1.4 s)
  reachAhead: { f: [['cmu_reach_ahead', 0, 1.6, 0.6]], m: [['cmu_reach_ahead', 0, 1.6, 0.6]] }, // (2.7 s; the hand out ~1.2 s)
  // made in the pose tool (Dave, 17 Dec: "This was recorded for lighting candel 1 and should work for other candles on the front
  // row, but will need modifying for candels on the back row"): played to its end, held there (hold s), and played back (back
  // times as fast); tip: how far along what the hand holds its tip is, which a reach brings to its point as the clip ends
  lightFront: { f: [['made_light-candle']], m: [['made_light-candle']], tip: 0.27, hold: 0.5, back: 1.5 },
  lightBack: { f: [['made_light-candle-back-row']], m: [['made_light-candle-back-row']], tip: 0.27, hold: 0.5, back: 1.5 },
  // (arc: the hand raised so much, m, on its way there and back: over a candle already lit to the right)
  lightFrontOver: { f: [['made_light-candle']], m: [['made_light-candle']], tip: 0.27, hold: 0.5, back: 1.5, arc: 0.17 },
  // (Dave, 18 Dec: "I've added clips \"scoop oats\" and \"pour oats\". Please use for the horse feeding activity"): whole movements, played
  // once as they were made, from where the figure stood for them (js/activities/horses); no reach over them
  scoopOats: { f: [['made_scoop-oats']], m: [['made_scoop-oats']], whole: true },
  pourOats: { f: [['made_pour-oats']], m: [['made_pour-oats']], whole: true },
  // (down, held there with a slight sway while a jug fills at a low tap, and up: 6.7 s; the hands go by what they hold, js/ascript/carry.js)
  stoopHold: { f: [['cmu_bend_pickup', 0, 1.26, 0.84], ['cmu_bend_pickup', 1.26, 1.32, 0.0175], ['cmu_bend_pickup', 1.32, 0, -0.76]], m: [['cmu_bend_pickup', 0, 1.26, 0.84], ['cmu_bend_pickup', 1.26, 1.32, 0.0175], ['cmu_bend_pickup', 1.32, 0, -0.76]], whole: true }
};
/** Clips made in the pose tool: made_<its name in the library>, for setClip and startAction; made_try is the one it was last asked to
 *  show in a world, kept by this browser. */
export const TRY_CLIPS = 'pose-tool-try';
async function fetchMade(id, kind) {
  if (id === 'try') { const r = await (await caches.open(TRY_CLIPS)).match(`/try/${kind}`); if (!r) throw new Error(`The clip to try was not made for ${kind === 'f' ? "women's" : "men's"} figures`); return r; }
  const r = await fetch(`/clips/anim?id=${encodeURIComponent(id)}&body=${kind}`, { cache: 'no-cache' }).catch(() => null);
  return r?.ok ? r : fetch(`data/clips/made/${kind}_${id}.anim.bin`);   // (a server without the library: the files alone)
}
/** A seated move's change to its clip at time t: eased in to a as the piece is taken, on to b as it is set down, and out again. */
const MOVE_EASE = 0.9;
function moveMix(M, t, a, b) {
  const e = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  return t < M.grasp ? a * e((t - M.grasp + MOVE_EASE) / MOVE_EASE) : t < M.release ? a + (b - a) * e((t - M.grasp) / (M.release - M.grasp)) : b * (1 - e((t - M.release) / MOVE_EASE));
}
export const ACTION_NAMES = Object.keys(ACTIONS);
export const BODY_DIR = 'data/bodies/';
/** Where a body's mesh and textures are (clips stay in BODY_DIR). */
export const bodyDir = (body) => (LOCAL_BODIES.has(body) ? 'data/bodies/' : BODY_DIR);

/**
 * .mesh.bin → { V, I, modelMat, skeleton: { bones, order }, materials, position, normal, uv, boneIdx, weights, index }.
 * Copied from decodeMeshFile in ../head/js/body.js (1 Dec 2026).
 */
export function decodeMeshFile(buf) {
  const dv = new DataView(buf); let o = 0;
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4)); o = 4;
  if (magic !== 'MESH') throw new Error('not a mesh file');
  const u32 = () => { const v = dv.getUint32(o, true); o += 4; return v; }, f32s = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) { a[i] = dv.getFloat32(o, true); o += 4; } return a; };
  const version = u32(); if (version !== 1) throw new Error(`mesh version ${version}`);
  const V = u32(), I = u32(), B = u32(), M = u32();
  const modelMat = f32s(16), bones = [];
  for (let b = 0; b < B; b++) {
    const parent = dv.getInt32(o, true); o += 4;
    bones.push({ parent, restPos: f32s(3), restQuat: f32s(4), restScale: f32s(3), boneInverse: f32s(16), rootParentWorld: f32s(16) });
  }
  const names = (n) => { const out = []; for (let i = 0; i < n; i++) { const l = dv.getUint16(o, true); o += 2; out.push(new TextDecoder().decode(new Uint8Array(buf, o, l))); o += l; } o = (o + 3) & ~3; return out; };
  names(B).forEach((n, i) => { bones[i].name = n; });
  const mats = []; for (let m = 0; m < M; m++) mats.push({ first: u32(), count: u32(), flags: u32() });
  names(M).forEach((n, i) => { mats[i].name = n; }); names(M).forEach((t, i) => { mats[i].texture = t; });
  const take = (T, n) => { const a = new T(buf.slice(o, o + n * T.BYTES_PER_ELEMENT)); o += n * T.BYTES_PER_ELEMENT; return a; };
  const position = take(Float32Array, 3 * V), normal = take(Uint32Array, V), uv = take(Float32Array, 2 * V);
  const boneIdx = take(Uint32Array, V), weights = take(Uint32Array, V), index = take(Uint32Array, I);
  const order = [], seen = new Uint8Array(B);
  const visit = (i) => { if (seen[i]) return; if (bones[i].parent >= 0) visit(bones[i].parent); seen[i] = 1; order.push(i); };
  for (let i = 0; i < B; i++) visit(i);
  return { V, I, modelMat, skeleton: { bones, order }, materials: mats, position, normal, uv, boneIdx, weights, index };
}

/**
 * Skin tone (PLAN.md stage P, step 1): each body's textures with a skin mask in their alpha channel
 * (the body and head textures are JPEGs without alpha), and the skin's reference colour (linear RGB):
 * the median of the head texture's skin-like texels. Texels count as skin by their chromaticity's
 * nearness to that reference and a sane brightness (as for the body skin in ../head). The shader then
 * scales only the skin by the avatar's tint (target / reference). Computed once per body.
 */
const SKIN = new Map();
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
// Where they are in a head's picture (the heads share one layout): the middle, across and down, half the width and height; how dark, of the skin's
// brightness, is left out; how much less red than the skin it may be; how far it takes the skin tone, of 255. On fair figures only: a light tone would bleach a dark one's brows and turn the lips lilac
const FEATURES = [[0.497, 0.409, 0.064, 0.034, 0.2, 0.03, 215], [0.431, 0.284, 0.06, 0.032, 0.05, 0.03, SHADED], [0.567, 0.284, 0.06, 0.032, 0.05, 0.03, SHADED], [0.497, 0.36, 0.05, 0.024, 0.05, 0.03, SHADED],
  [0.499, 0.32, 0.125, 0.14, 0.02, 0.05, SHADED], [0.385, 0.247, 0.06, 0.036, 0.02, 0.05, SHADED], [0.613, 0.247, 0.06, 0.036, 0.02, 0.05, SHADED], [0.24, 0.37, 0.05, 0.075, 0.04, 0, SHADED], [0.757, 0.37, 0.05, 0.075, 0.04, 0, SHADED], [0.5, 0.54, 0.32, 0.11, 0.04, 0, SHADED]];   // (the face, the brows' outer ends, the ears, the neck)
// figures whose face patch differs in hue from the skin round it: the hue evened out over the skin (each
// texel's chromaticity toward its neighbourhood's), its brightness kept (Dave, 4 Dec: man: denim jacket's
// face showed a hard colour step on each cheek under a lighter skin tone)
const EVEN_SKIN = new Set(['male_adult_12']);
/** A figure's finished pictures as blocks: index.json { ref, slots: { material: file } }; its hair cards as they are. */
async function inBlocks(mesh, dir) {
  const r = await fetch(`${dir}index.json`); if (!r.ok) throw new Error(`${dir}index.json: HTTP ${r.status}`); const { ref, slots } = await r.json();
  const images = await Promise.all(mesh.materials.map(async (m, i) => { if (slots[i]) return fetchBlocks(dir + slots[i]); if (!m.texture) return null; const t = await fetch((mesh.dir || BODY_DIR) + m.texture); return t.ok ? createImageBitmap(await t.blob(), { colorSpaceConversion: 'none' }) : null; }));
  return { images, ref, pixelData: [], cardData: [] };
}
async function skinTextures(mesh, body = '') {
  const raw = await Promise.all(mesh.materials.map(async (m) => {
    if (!m.texture) return null;
    const t = await fetch((mesh.dir || BODY_DIR) + m.texture);
    const opts = { colorSpaceConversion: 'none' }; return t.ok ? made(await createImageBitmap(await t.blob(), opts), { url: (mesh.dir || BODY_DIR) + m.texture, opts }) : null;
  }));
  const pixels = (img) => { const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0); return { c, x, d: x.getImageData(0, 0, img.width, img.height) }; };
  // the reference: median skin-like texel of the head texture (warm, not too dark or bright)
  const headIdx = mesh.materials.findIndex((m, i) => raw[i] && /head/i.test(m.name) && !(m.flags & 2));
  let ref = [0.5, 0.33, 0.25];
  if (headIdx >= 0) {
    const { d, c } = pixels(raw[headIdx]), rs = [], gs = [], bs = [];
    for (let i = 0; i < d.data.length; i += 16) {
      const r = d.data[i] / 255, g = d.data[i + 1] / 255, b = d.data[i + 2] / 255;
      if (r > g && g > b && r - b > 0.08 && r > 0.25 && r < 0.97) { rs.push(lin(r)); gs.push(lin(g)); bs.push(lin(b)); }
    }
    const med = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1] ?? 0.3; };
    if (rs.length > 50) ref = [med(rs), med(gs), med(bs)];
    spent(d, c);
  }
  const refSum = ref[0] + ref[1] + ref[2], rc = ref[0] / refSum, gc = ref[1] / refSum, refLum = refSum / 3;
  const hx = rc - 1 / 3, hy = gc - 1 / 3, hl = Math.hypot(hx, hy) || 1;     // the skin's hue, from grey
  // where skin surely is: texels of triangles bound to the head (face bones included), neck and hands;
  // there the colour test is generous, elsewhere strict (pink cloth had been taken for skin; Dave's
  // blazer test, 3 Dec)
  const bones = mesh.skeleton.bones, core = bones.map((b) => /Head|Neck|Hand|Finger|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Tongue/.test(b.name));
  const dominant = (v) => { let best = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; best = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return best; };
  // and the skin near the neck in the body texture (by the collar): triangles within 9 cm of the neck
  // bone in the rest pose (Dave, 3 Dec: a brownish strip by the collar stayed untinted); the hue test
  // there still keeps out clothing of another hue
  const nb = bones.findIndex((b) => / Neck$/.test(b.name)), NM = nb >= 0 ? invert(bones[nb].boneInverse) : null;
  const nearNeck = (v) => NM && Math.hypot(mesh.position[v * 3] - NM[12], mesh.position[v * 3 + 1] - NM[13], mesh.position[v * 3 + 2] - NM[14]) < 0.09;
  // (the sports figures, under our own and the dancers: nearly bare, and what they wear is painted afterwards; their arms and legs, left to the
  // strict test, stayed pale under a dark face; Dave, 26 Dec: "matching the skin colour of the head to that of the body")
  const bare = /^sports_/.test(body);
  const regionOf = (m, img) => {
    const c = new OffscreenCanvas(img.width, img.height), x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; const read = () => { const d = x.getImageData(0, 0, img.width, img.height).data; spent(c); return d; };
    // the head texture holds no clothing: all of it (its lower neck is bound to the spine, and had been
    // held to the strict test: orange-tan by the collar; Dave, 3 Dec)
    if (/head/i.test(m.name)) { x.fillRect(0, 0, img.width, img.height); return read(); }
    for (let t = m.first; t < m.first + m.count; t += 3) {
      const vs = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
      if (!bare && !vs.every((v) => core[dominant(v)]) && !vs.every(nearNeck)) continue;
      x.beginPath();
      vs.forEach((v, j) => { const px = mesh.uv[v * 2] * img.width, py = mesh.uv[v * 2 + 1] * img.height; j ? x.lineTo(px, py) : x.moveTo(px, py); });
      x.closePath(); x.fill(); x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke();
    }
    return read();
  };
  const pixelData = [], cardData = [];                    // the masked pixels, kept (a face picture is baked into them); the hair cards' (recoloured: js/hair-colour.js)
  const images = await Promise.all(mesh.materials.map(async (m, i) => {
    const img = raw[i];
    if (img && m.flags & 2) { const p = pixels(img); cardData[i] = p.d; spent(p.c); }  // hair cards and lashes keep their own alpha
    if (!img || m.flags & 2) return img;
    const { d, c } = pixels(img), a = d.data, region = regionOf(m, img), W = img.width, H = img.height; spent(c, img);
    for (let k = 0; k < a.length; k += 4) {
      const r = lin(a[k] / 255), g = lin(a[k + 1] / 255), b = lin(a[k + 2] / 255), sum = r + g + b + 1e-6;
      const lum = sum / 3 / refLum, inCore = region[k] > 127;
      let wc;
      if (inCore) {
        // where skin surely is: near the skin's hue, at any saturation from pale to rich (the pale upper
        // forehead had failed a plain distance from the median and was left untinted: a band on Dave's
        // avatar, 3 Dec); greys (stubble) and other hues still fail
        const ux = r / sum - 1 / 3, uy = g / sum - 1 / 3, along = (ux * hx + uy * hy) / hl, perp = Math.abs(ux * hy - uy * hx) / hl;
        // (greyer, stubbly or shaded skin too: left untinted, the neck by the collar stayed orange-tan
        // under a strong tint; Dave, 3 Dec)
        // (a sports figure's shins are redder, to 0.055; what it wears starts at 0.23)
        wc = (1 - Math.min(1, Math.max(0, (perp - (bare ? 0.065 : 0.025)) / 0.035))) * Math.min(1, Math.max(0, (along / hl - 0.08) / 0.2)) * Math.min(1, Math.max(0, (1.6 - along / hl) / 0.3));
      } else {
        const dc = Math.hypot(r / sum - rc, g / sum - gc);
        wc = 1 - Math.min(1, Math.max(0, (dc - 0.012) / 0.018));
      }
      const lo = inCore ? 0.1 : 0.2, w = wc * Math.min(1, Math.max(0, (lum - lo) / 0.15)) * Math.min(1, Math.max(0, (3 - lum) / 0.8));
      a[k + 3] = Math.round(w * 255);
    }
    spent(region);
    // the head: speckled holes in the mask filled from round about (Dave, 4 Dec: man: denim jacket's
    // stubbly cheeks, half in the mask, stayed dark brown in patches under a lighter skin tone); a texel
    // mostly surrounded by skin is skin, the eyes' and mouth's openings (mostly not) stay out
    if (/head/i.test(m.name)) {
      const R = 5, f = new Float32Array(W * H), t = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) f[i] = a[i * 4 + 3] / 255;
      for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += f[y * W + x + R]; if (x - R - 1 >= 0) acc -= f[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc; } }
      for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) f[y * W + x] = acc / ((2 * R + 1) * (2 * R + 1)); } }
      for (let i = 0; i < W * H; i++) a[i * 4 + 3] = Math.max(a[i * 4 + 3], Math.round(255 * Math.min(1, Math.max(0, f[i] * 1.4 - 0.25))));
      // the lips, the eyes' rims and the nostrils too, redder than the mask's hue or in shadow: left out, they stayed pink and pale on a dark face (Dave,
      // 30 Dec). The lips most of the way, so that they keep some of their own colour, and below what is taken for plain skin elsewhere (220 and up:
      // js/face-bake3.js, hair-colour.js); the rest all the way, with a mark of its own (js/pixels.js SHADED): at the lips' 84 % they were twice as light as the darkest skin round them, orange-brown
      // (Dave, 30 Dec). What is darkest, the lashes, stays out
      for (const [cu, cv, ru, rv, dark, less, part] of refLum > 0.2 ? FEATURES : []) for (let y = Math.floor((cv - rv) * H); y < (cv + rv) * H; y++) for (let x = Math.floor((cu - ru) * W); x < (cu + ru) * W; x++) {
        const k = 4 * (y * W + x), e = Math.hypot((x / W - cu) / ru, (y / H - cv) / rv); if (e >= 1 || a[k + 3] >= part) continue;
        const r = lin(a[k] / 255), g = lin(a[k + 1] / 255), b = lin(a[k + 2] / 255), sum = r + g + b + 1e-6, c01 = (q) => Math.min(1, Math.max(0, q));
        a[k + 3] = Math.max(a[k + 3], Math.round(part * c01((1 - e) / 0.2) * c01((r / sum - rc + less) / 0.03) * c01((sum / 3 / refLum - dark) / (0.75 * dark))));
      }
    }
    // straight from the pixel data: a canvas would premultiply, losing the colour where the mask is 0
    pixelData[i] = d;
    return bitmapOf(d);
  }));
  for (const x of [...images, ...pixelData, ...cardData]) share(x);
  return { images, ref, pixelData, cardData };
}
/** The skin's hue evened out (EVEN_SKIN): in the mask (alpha), each texel's chromaticity replaced by its
 *  neighbourhood's (weighted by the mask, about 50 texels across), its brightness (r + g + b) kept. */
function evenSkin(a, W, H, R = 24) {
  const N = W * H, ch = [new Float32Array(N), new Float32Array(N), new Float32Array(N)], wt = new Float32Array(N), sums = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = lin(a[i * 4] / 255), g = lin(a[i * 4 + 1] / 255), b = lin(a[i * 4 + 2] / 255), s = r + g + b + 1e-6, w = a[i * 4 + 3] / 255;
    sums[i] = s; wt[i] = w; ch[0][i] = w * r / s; ch[1][i] = w * g / s; ch[2][i] = w * b / s;
  }
  const t = new Float32Array(N), blur = (f) => { for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += f[y * W + x + R]; if (x - R - 1 >= 0) acc -= f[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc; } }
    for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) f[y * W + x] = acc; } } } };
  ch.forEach(blur); blur(wt);
  const enc = (c) => Math.round(255 * Math.min(1, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
  for (let i = 0; i < N; i++) {
    const w = a[i * 4 + 3] / 255; if (w < 0.05 || wt[i] < 1e-6) continue;
    for (let k = 0; k < 3; k++) { const own = lin(a[i * 4 + k] / 255), even = (ch[k][i] / wt[i]) * sums[i]; a[i * 4 + k] = enc(own * (1 - w) + even * w); }
  }
}
/**
 * A donor patch's skin (tools/bald-donor.mjs): the Rocketbox heads share one UV layout, so the donor's
 * part (scalp, ears, neck) reads the donor's own head texture there: those texels copied into a copy of
 * this figure's head texture, feathered over a few texels at the edge and scaled to this figure's skin
 * (median ratio over the skin both share outside the part). Under the hair the figure's own texels are
 * hair; the donor's are skin. Sets mesh.donorMask (0..1 per texel: the bald repaint leaves it alone).
 */
async function donorSkin(mesh, patch, images, pixelData) {
  const dUrl = `${bodyDir(patch.donor)}${patch.donor}.mesh.bin`, r = await fetch(dUrl); if (!r.ok) throw new Error(dUrl);
  let dMesh = decodeMeshFile(await r.arrayBuffer()); dMesh.dir = bodyDir(patch.donor);
  if (!SKIN.has(patch.donor)) SKIN.set(patch.donor, skinTextures(dMesh));
  let D = await SKIN.get(patch.donor);
  // a donor that is itself a clone (the women's: woman: scrubs, built from the men's donor first): its
  // own clone's skin, the men's donor's texels in its part, is what this figure's part reads
  const dPatch = (await baldHeads())?.[patch.donor];
  if (dPatch?.uvs && dPatch.donor && dPatch.donor !== patch.donor) {
    const key = `${patch.donor}#bald`;
    if (!SKIN.has(key)) SKIN.set(key, (async () => { const m = applyBald(dMesh, dPatch); return donorSkin(m, dPatch, D.images, D.pixelData); })());
    D = await SKIN.get(key); dMesh = applyBald(dMesh, dPatch);
  }
  const hi = mesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && pixelData[i]);
  const di = dMesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && D.pixelData[i]);
  if (hi < 0 || di < 0) throw new Error('no head texture');
  const A = pixelData[hi], B0 = D.pixelData[di], W = A.width, H = A.height;
  let B = B0;
  if (B0.width !== W || B0.height !== H) {                 // (to this figure's size)
    const c = new OffscreenCanvas(W, H), x = c.getContext('2d'), bm = await createImageBitmap(B0, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    x.drawImage(bm, 0, 0, W, H); B = x.getImageData(0, 0, W, H);
  }
  // rasters in UV: the face's core (C: the figure's eyes, brows, nose, mouth), the shaved (S: a painted
  // beard there)
  const N = W * H, V0 = mesh.V - patch.pos.length / 3, H0 = mesh.materials.find((m) => /head/i.test(m.name) && !(m.flags & 2));
  const raster = (T, P) => {
    const [a, b, c] = P;
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den, l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den;
      if (l1 >= -0.01 && l2 >= -0.01 && 1 - l1 - l2 >= -0.01) T[y * W + x] = 1;
    }
  };
  const C = new Float32Array(N), S = new Float32Array(N), core = new Set(patch.coreTex || []), shave = new Set(patch.shave || []);
  const uvF = (i) => [mesh.uv[2 * i] * W, mesh.uv[2 * i + 1] * H];
  for (let t = H0.first; t < H0.first + H0.count; t += 3) {
    const v = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]; if (v[0] === v[1] || v.some((i) => i >= V0)) continue;
    if (v.every((i) => core.has(i))) raster(C, v.map(uvF));
    if (v.every((i) => shave.has(i))) raster(S, v.map(uvF));
  }
  const blur = (f, R) => { const t = new Float32Array(N), o = new Float32Array(N);
    for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += f[y * W + x + R]; if (x - R - 1 >= 0) acc -= f[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc / (2 * R + 1); } }
    for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) o[y * W + x] = acc / (2 * R + 1); } }
    return o; };
  const a = A.data, bd = B.data, med = (q) => { q.sort((x, y) => x - y); return q[q.length >> 1]; };
  // the clone's texture: the donor's skin (its broad shading flattened: the collar's shadow down its neck),
  // scaled to this figure's skin, everywhere but the figure's face's core (its eyes, brows, nose, mouth;
  // patch.coreTex), which keeps its own texels less any painted beard (patch.shave); feathered between
  // (the face's own texels feathered inward from its edge, so nothing from outside it, hair or sideburn,
  // comes in; the band a little wider at larger textures)
  const R1 = Math.max(4, Math.round(W / 120)), O = new Float32Array(N); for (let i = 0; i < N; i++) O[i] = C[i] * (1 - S[i]);
  const Ob = blur(blur(O, R1), R1);
  // (where the head's picture ends, at a bare neck and shoulders, nothing beyond it counts: a pale line had run round a dancer's neck; 26 Dec)
  if (patch.bare) { const U = new Float32Array(N); for (let t = H0.first; t < H0.first + H0.count; t += 3) { const v = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]; if (v[0] !== v[1]) raster(U, v.map(uvF)); } const Ub = blur(blur(U, R1), R1); for (let i = 0; i < N; i++) if (Ub[i] > 0.01) Ob[i] = Math.min(1, Ob[i] / Ub[i]); }
  const wd = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = Math.min(1, Math.max(0, (Ob[i] - 0.5) / 0.45)); wd[i] = 1 - t * t * (3 - 2 * t); }
  const sk = new Float32Array(N), Lc = [0, 1, 2].map(() => new Float32Array(N)), mc = [[], [], []];
  for (let i = 0; i < N; i++) if (bd[i * 4 + 3] > 240) { sk[i] = 1; for (let c = 0; c < 3; c++) { Lc[c][i] = bd[i * 4 + c]; if (!(i % 7)) mc[c].push(bd[i * 4 + c]); } }
  const R2 = Math.max(8, Math.round(W / 40)), skB = blur(sk, R2), Lb = Lc.map((f) => blur(f, R2)), M = mc.map((q) => (q.length ? med(q) : 180));
  // (over a narrower window and fully: a clone as donor carries its own join, a lighter band across the
  // forehead's top, and the wider, partial flattening had kept it; Dave, 3 Dec)
  // (where the donor's texture is not skin, its island's edge and beyond, where a figure's UVs can reach:
  // its median skin)
  const flat = (i, c) => { const l = skB[i] > 0.05 ? Lb[c][i] / skB[i] : M[c], v = bd[i * 4 + c] * Math.min(1.6, Math.max(0.6, (M[c] / Math.max(1, l)) ** 1)), t = Math.min(1, Math.max(0, (bd[i * 4 + 3] - 150) / 90)); return v * t + M[c] * (1 - t); };
  const Fl = [0, 1, 2].map((c) => { const f = new Float32Array(N); for (let i = 0; i < N; i++) f[i] = flat(i, c); return f; });
  // the donor's skin brought to the figure's tone near its face: the ratio of the two over the face's
  // skin round about (a wide blur), eased to the overall ratio where the face is far off; the join then
  // has no step in colour (Dave, 3 Dec: the joins lack smoothing across them)
  // (only the face's plain skin counts: its brows, eyes and lips, dark, had made the scalp darker than a
  // pale forehead below it; Dave, 3 Dec)
  const lum = (i) => a[i * 4] * 0.3 + a[i * 4 + 1] * 0.59 + a[i * 4 + 2] * 0.11, lq = []; for (let i = 0; i < N; i += 3) if (C[i] && !S[i] && a[i * 4 + 3] > 240) lq.push(lum(i));
  const lm = lq.length ? med(lq) : 160;
  const R3 = Math.max(16, Math.round(W / 12)), Vm = new Float32Array(N); for (let i = 0; i < N; i++) { const l = C[i] && !S[i] && a[i * 4 + 3] > 240 ? lum(i) : 0; Vm[i] = l > lm * 0.8 && l < lm * 1.25 ? 1 : 0; }
  // (the overall ratio taken against the flattened skin too, as the local one is: against the donor's raw
  // skin it had come out lower, the scalp darker than a paler halo round the face, the band across the
  // forehead's top; Dave, 3 Dec)
  const rs = [[], [], []]; for (let i = 0; i < N; i += 2) if (Vm[i] && bd[i * 4 + 3] > 240) for (let k = 0; k < 3; k++) rs[k].push((a[i * 4 + k] + 1) / (Fl[k][i] + 1));
  // (down to 0.15: man: denim jacket's dark skin needed less than the 0.5 it had been held to, and his scalp
  // came out far lighter than his face; the first review sheet of the new figures, 4 Dec)
  const GMIN = 0.15, gain = rs[0].length > 100 ? rs.map((q) => Math.max(GMIN, Math.min(2, med(q)))) : [1, 1, 1];
  const cov = blur(blur(Vm, R3), R3), num = [0, 1, 2].map((c) => { const f = new Float32Array(N); for (let i = 0; i < N; i++) f[i] = Vm[i] * a[i * 4 + c]; return blur(blur(f, R3), R3); });
  const den = [0, 1, 2].map((c) => { const f = new Float32Array(N); for (let i = 0; i < N; i++) f[i] = Vm[i] * Fl[c][i]; return blur(blur(f, R3), R3); });
  const out = new Uint8ClampedArray(a);
  for (let i = 0; i < N; i++) { const k = wd[i], w = Math.min(1, cov[i] / 0.03);   // (reaching further from the face: a paler band had stayed across the top of the women's foreheads; Dave, 3 Dec)
    for (let c = 0; c < 3; c++) { const lg = den[c][i] > 1e-3 ? Math.max(GMIN, Math.min(2, num[c][i] / den[c][i])) : gain[c], g = lg * w + gain[c] * (1 - w);
      out[i * 4 + c] = Math.round(a[i * 4 + c] * (1 - k) + Fl[c][i] * g * k); }
    out[i * 4 + 3] = Math.round(a[i * 4 + 3] * (1 - k) + Math.max(bd[i * 4 + 3], 200) * k); }
  if (globalThis.__donorDebug === 3) for (let i = 0; i < N; i++) { out[i * 4] = Math.round(255 * (i % W) / W); out[i * 4 + 1] = Math.round(255 * Math.floor(i / W) / H); out[i * 4 + 2] = 128; } else if (globalThis.__donorDebug === 2) { out.fill(globalThis.__donorGrey || 200); for (let i = 3; i < out.length; i += 4) out[i] = 255; } else if (globalThis.__donorDebug) for (let i = 0; i < N; i++) { const k = wd[i]; out[i * 4] = Math.round(255 * (1 - k)); out[i * 4 + 1] = Math.round(255 * k); out[i * 4 + 2] = (((i % W) >> 4) + ((i / W) >> 4)) & 1 ? 60 : 160; }   // (dev: own texels red, donor's green, a 16-texel check)
  if (globalThis.__donorDump) (globalThis.__donorImgs ||= {})[patch.donor + '>' + mesh.V] = { A, B, out, W, H, wd };   // (dev)
  const img = new ImageData(out, W, H), pix = pixelData.slice(), ims = images.slice();
  pix[hi] = img; ims[hi] = await bitmapOf(img);
  mesh.donorMask = wd; mesh.donorGain = gain;
  return { images: ims, pixelData: pix };
}
let BALD = null;
const SKIN_FILES = ['js/avatar.js', 'js/bake-cache.js', 'data/bald-donor.json', 'data/bald-heads.json'];   // (what a donor skin is made from)
// bald clones: from a same-sex donor (data/bald-donor.json, tools/bald-donor.mjs) where made, else the
// older rebuilt scalp (data/bald-heads.json)
const baldJson = (f) => fetch(f).then((r) => (r.ok ? r.json() : null)).then((d) => d?.bodies || {}).catch(() => ({}));
const baldHeads = () => (BALD ??= Promise.all([baldJson('data/bald-donor.json'), baldJson('data/bald-heads.json')]).then(([a, b]) => ({ ...b, ...Object.fromEntries(Object.entries(a).filter(([k]) => BALD_DONOR.has(k))) })));
const BALD_DONOR = new Set(['business_male_01', 'male_adult_04', 'male_adult_08', 'business_male_04', 'medical_male_01',   // (the men first; 3 Dec)
  'medical_female_01', 'female_adult_01', 'female_adult_05', 'female_adult_09', 'business_female_01',   // (the women: woman: scrubs from the men's donor, then the rest from her clone)
  'sports_male_01', 'sports_female_01',                      // (the heads of our own figures and the dancers; 26 Dec)
  'male_adult_12', 'male_adult_03', 'female_adult_04']);   // (more figures, 4 Dec: docs/figures-review.md)
/**
 * A mesh with a bald head: the head material's hair-region triangles made degenerate (so the face's
 * triangles keep their places: the step A anchors refer to them) and the new scalp's triangles added
 * at the end of the head material; the new vertices on the head bone, with one neck texel's UV.
 */
export function applyBald(mesh, patch) {
  const n = patch.pos.length / 3, V = mesh.V + n, hm = mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2));
  const position = new Float32Array(3 * V); position.set(mesh.position); for (let i = 0; i < 3 * n; i++) position[3 * mesh.V + i] = patch.pos[i] / 1e5;
  const mv = patch.moved || []; for (let i = 0; i < mv.length; i += 4) for (let k = 0; k < 3; k++) position[3 * mv[i] + k] += mv[i + 1 + k] / 1e5;   // (the neck's hair pressed onto it)
  const normal = new Uint32Array(V); normal.set(mesh.normal); normal.set(patch.nrm, mesh.V); const nt = patch.nrmT || []; for (let i = 0; i < nt.length; i += 2) normal[nt[i]] = nt[i + 1];   // (the stitch's own vertices: normals across it)
  const uv = new Float32Array(2 * V); uv.set(mesh.uv); for (let i = 0; i < n; i++) { uv[2 * (mesh.V + i)] = patch.uvs ? patch.uvs[2 * i] / 1e4 : patch.uv[0]; uv[2 * (mesh.V + i) + 1] = patch.uvs ? patch.uvs[2 * i + 1] / 1e4 : patch.uv[1]; }   // (donor patches: the donor's own UVs, the Rocketbox heads sharing one layout)
  const ru = patch.reUV || []; for (let i = 0; i < ru.length; i += 3) { uv[2 * ru[i]] = ru[i + 1] / 1e4; uv[2 * ru[i] + 1] = ru[i + 2] / 1e4; }   // (the figure's kept vertices outside its face's core: the donor's UVs, so its skin)
  // (a donor's part carries its own bones and weights, by name; the older patches, the head bone alone)
  const boneIdx = new Uint32Array(V); boneIdx.set(mesh.boneIdx); if (patch.bones) boneIdx.set(patch.bones, mesh.V); else boneIdx.fill(patch.bone, mesh.V);
  const weights = new Uint32Array(V); weights.set(mesh.weights); if (patch.weights) weights.set(patch.weights, mesh.V); else weights.fill(255, mesh.V);
  const HM = mesh.materials[hm], add = patch.tris.length, index = new Uint32Array(mesh.index.length + add);
  index.set(mesh.index.subarray(0, HM.first + HM.count));
  for (const t of patch.removed) { const o = HM.first + t, a = index[o]; index[o + 1] = a; index[o + 2] = a; }   // degenerate
  for (let i = 0; i < add; i++) { const t = patch.tris[i]; index[HM.first + HM.count + i] = t >= 0 ? mesh.V + t : -t - 1; }   // (< 0: the body's own vertex, along a stitch)
  index.set(mesh.index.subarray(HM.first + HM.count), HM.first + HM.count + add);
  const materials = mesh.materials.map((m, i) => (i === hm ? { ...m, count: m.count + add } : i > hm ? { ...m, first: m.first + add } : { ...m }));
  return { ...mesh, V, I: index.length, position, normal, uv, boneIdx, weights, index, materials, baldUV: patch.uvs ? null : patch.uv, baldSeam: patch.uvs ? [] : [...(patch.seam || []), ...mv.filter((_, i) => i % 4 === 0)] };   // (a donor's part brings its own skin: js/avatar.js donorSkin)   // (seam and pressed neck: painted as the scalp)
}

/**
 * Garments added to a mesh (py/blender/lord_garments.py): their vertices after the mesh's, skinned to its bones
 * by name, and their triangles at the end of material mi (the body: they sample its texture).
 */
// sheer: { part: opacity }: those parts' triangles in a material of their own after the rest, drawn see-through
// (js/mesh-gpu.js: alpha to coverage at that opacity; the lady's veil, Dave 11 Dec: "slightly translucent")
export function applyGarments(mesh, g, mi, sheer = null) {
  const n = g.pos.length / 3, V = mesh.V + n, names = mesh.skeleton.bones.map((b) => b.name);
  const position = new Float32Array(3 * V); position.set(mesh.position); position.set(g.pos, 3 * mesh.V);
  const normal = new Uint32Array(V); normal.set(mesh.normal);
  const uv = new Float32Array(2 * V); uv.set(mesh.uv); uv.set(g.uv, 2 * mesh.V);
  const boneIdx = new Uint32Array(V); boneIdx.set(mesh.boneIdx);
  const weights = new Uint32Array(V); weights.set(mesh.weights);
  const map = g.bones.map((b) => Math.max(0, names.indexOf(b)));
  // (moves of the body's own vertices, matched by rest position, every copy at a UV seam: the lady's hair bun
  // flattened onto her skull under the veil, Dave 11 Dec)
  let fitPosition = mesh.fitPosition;
  if (g.bodyMove?.length) {
    fitPosition ??= mesh.position;   // (js/skirt.js fits to the body as it was: the moves tuck it in under the skirt)
    const cell = (x, y, z) => `${Math.round(x * 500)},${Math.round(y * 500)},${Math.round(z * 500)}`, grid = new Map();
    g.bodyMove.forEach((m, k) => grid.set(cell(m[0], m[1], m[2]), [...(grid.get(cell(m[0], m[1], m[2])) ?? []), k]));
    for (let v = 0; v < mesh.V; v++) {
      const x = position[3 * v], y = position[3 * v + 1], z = position[3 * v + 2];
      let hit = -1;
      for (let a = -1; a <= 1 && hit < 0; a++) for (let b = -1; b <= 1 && hit < 0; b++) for (let c = -1; c <= 1 && hit < 0; c++)
        for (const k of grid.get(cell(x + a * 0.002, y + b * 0.002, z + c * 0.002)) ?? []) { const m = g.bodyMove[k]; if (Math.abs(m[0] - x) + Math.abs(m[1] - y) + Math.abs(m[2] - z) < 3e-4) { hit = k; break; } }
      if (hit < 0) continue;
      const m = g.bodyMove[hit]; position.set(m.slice(3, 6), 3 * v); normal[v] = encodeOctNormal(m[6], m[7], m[8]);
    }
  }
  for (let i = 0; i < n; i++) {
    normal[mesh.V + i] = encodeOctNormal(g.nrm[3 * i], g.nrm[3 * i + 1], g.nrm[3 * i + 2]);
    const w = g.bw[i].map((x) => Math.round(x * 255)); w[0] += 255 - w.reduce((a, b) => a + b, 0);   // (summing to 255)
    let bi = 0, ww = 0; for (let k = 0; k < 4; k++) { bi |= map[g.bi[i][k]] << (8 * k); ww |= w[k] << (8 * k); }
    boneIdx[mesh.V + i] = bi >>> 0; weights[mesh.V + i] = ww >>> 0;
  }
  // (same: [vertex, vertex] of the mesh's own that stand in one place: the first takes the second's bones, or they part as she bends)
  for (const [v, u] of g.same ?? []) { boneIdx[v] = boneIdx[u]; weights[v] = weights[u]; }
  // (each sheer part's triangles: g.parts gives [first triangle, count] ranges)
  const sheerOf = new Float32Array(g.tris.length / 3);
  // (own: garment points that are the mesh's own vertices, [point, vertex], so nothing can part there; head: parts drawn with the head's picture, at the end
  // of its material, as skin that goes on from the head's rim: Dave, 23 Dec, "Why not join the two meshes so that no gaps can occur with movement?")
  const own1 = new Map(g.own ?? []), vert = (i) => own1.get(i) ?? mesh.V + i, onHead = new Uint8Array(sheerOf.length), hi = g.head ? mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2)) : -1, face = [];
  if (hi >= 0) for (const part of g.head) for (const [f, c] of g.parts?.[part] ?? []) onHead.fill(1, f, f + c);
  for (const [part, op] of Object.entries(sheer ?? {})) for (const [f, c] of g.parts?.[part] ?? []) sheerOf.fill(op, f, f + c);
  const ops = [...new Set(sheerOf)].filter((o) => o > 0), keep = [], extra = ops.map(() => []);
  for (let t = 0; t < sheerOf.length; t++) (onHead[t] ? face : sheerOf[t] > 0 ? extra[ops.indexOf(sheerOf[t])] : keep).push(g.tris[3 * t], g.tris[3 * t + 1], g.tris[3 * t + 2]);
  // (drop: the body's own triangles, by number, that cut pieces among the garments stand in for (py/blender/mesh_cut.py; Dave, 23 Dec):
  // drawn to a point, not taken out, so that those after them keep their numbers, as the face's landmarks need)
  const own = mesh.index.slice(); for (const t of g.drop ?? []) own[3 * t + 1] = own[3 * t + 2] = own[3 * t];
  const M = mesh.materials[mi], add = keep.length, more = extra.reduce((a, e) => a + e.length, 0);
  const index = new Uint32Array(mesh.index.length + add + face.length + more), end = M.first + M.count;
  // (each lot goes in at its material's end)
  const lots = [[end, keep]]; if (face.length) lots.push([mesh.materials[hi].first + mesh.materials[hi].count, face]); lots.sort((a, b) => a[0] - b[0]);
  let from = 0, to = 0; for (const [e, lot] of lots) { index.set(own.subarray(from, e), to); to += e - from; from = e; for (const i of lot) index[to++] = vert(i); } index.set(own.subarray(from), to);
  const materials = mesh.materials.map((m, i) => ({ ...m, first: m.first + lots.reduce((s, [e, lot]) => s + (m.first >= e ? lot.length : 0), 0), count: m.count + (i === mi ? add : i === hi ? face.length : 0) }));
  let at = mesh.index.length + add + face.length;
  extra.forEach((e, k) => { for (let i = 0; i < e.length; i++) index[at + i] = vert(e[i]); materials.push({ ...M, name: `${M.name} sheer`, first: at, count: e.length, sheer: ops[k], flags: 0, of: mi }); at += e.length; });
  return { ...mesh, V, I: index.length, position, normal, uv, boneIdx, weights, index, materials, baseV: mesh.baseV ?? mesh.V, ...(fitPosition && { fitPosition }) };
}

/** The tint for a target skin colour (linear RGB) on this body: per-channel target / reference. */
export function skinTint(ref, target) {
  if (!target) return null;
  // (up to 16 times: man: denim jacket's skin, dark, needs 7-14 times in green and blue for a light tone;
  // held at 4 it stayed orange-brown beside the face picture; Dave, 4 Dec)
  return [0, 1, 2].map((k) => Math.max(0.06, Math.min(16, target[k] / Math.max(1e-3, ref[k]))));
}

/**
 * A dancer's bodice (a camisole-cut leotard: waist down to the hips, up to under the arms, straps over the
 * shoulders, a lower neckline in front) and shoes, painted into a copy of the body texture's texels
 * (ImageData, alpha the skin mask): the fabric's colour times the old texel's shading, alpha 0 (no skin tint).
 * Rest space: metres, z up, the front is -y.
 */
function paintOutfit(mesh, mi, img, outfit) {
  const W = img.width, H = img.height, c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  const P = mesh.position, m = mesh.materials[mi];
  // the bodice: waist to under the arms, the neckline level (lower in front), texel by texel so its edges are
  // clean (whole triangles left blocks where they crossed it: Dave, 5 Dec, three squares at the straps' feet and
  // between the cups, from painted straps and a notch, both gone; the bikini's own halter strings go up to the neck)
  const bodiceAt = (px, y, z) => px <= 0.19 && z >= 0.84 && z <= (y < 0 ? 1.3 : 1.33);
  const shoe = (v) => P[3 * v + 2] < 0.075;
  // (Sports_Female_01's bikini top is a shell of its own over the breasts, its texels an island at the
  // bottom of the texture: painted whole)
  const cups = (v) => mesh.uv[2 * v + 1] > 0.755 && mesh.uv[2 * v] > 0.27 && mesh.uv[2 * v] < 0.73 && P[3 * v + 2] > 1.1;
  // (the cups flat: their print showed through a white bodice in the shading kept)
  const shade = (a, k, col, flat) => {
    const lum = Math.min(1.25, (0.3 * a[k] + 0.59 * a[k + 1] + 0.11 * a[k + 2]) / 150), sh = flat ? 0.95 : 0.55 + 0.45 * lum;   // keep some of the folds' shading
    for (let ch = 0; ch < 3; ch++) a[k + ch] = col[ch] * sh;
    a[k + 3] = 0;
  };
  if (outfit.top) {
    const torso = torsoTest(mesh);
    img = new ImageData(new Uint8ClampedArray(img.data), W, H);
    const a = img.data, done = new Uint8Array(W * H);   // (each texel once: shading one twice, where triangles share an edge, drew their edges darker)
    eachTexel(mesh, mi, W, H, (vs) => vs.every(torso) && !vs.every(cups) && vs.some((v) => Math.abs(P[3 * v]) < 0.25 && P[3 * v + 2] > 0.8 && P[3 * v + 2] < 1.4),
      (k, px, py, pz) => { if (!done[k >> 2] && bodiceAt(Math.abs(px), py, pz)) { done[k >> 2] = 1; shade(a, k, outfit.top, false); } });
  }
  for (const [test, col, flat] of [[cups, outfit.top, true], [shoe, outfit.shoes]]) {
    if (!col) continue;
    x.clearRect(0, 0, W, H); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineWidth = 1.5;
    for (let t = m.first; t < m.first + m.count; t += 3) {
      const vs = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
      if (!vs.every(test)) continue;
      x.beginPath(); vs.forEach((v, j) => { const px = mesh.uv[v * 2] * W, py = mesh.uv[v * 2 + 1] * H; j ? x.lineTo(px, py) : x.moveTo(px, py); });
      x.closePath(); x.fill(); x.stroke();
    }
    const mask = x.getImageData(0, 0, W, H).data, a = (img = new ImageData(new Uint8ClampedArray(img.data), W, H)).data;
    for (let k = 0; k < a.length; k += 4) {
      const w = mask[k] / 255; if (!w) continue;
      const lum = Math.min(1.25, (0.3 * a[k] + 0.59 * a[k + 1] + 0.11 * a[k + 2]) / 150), sh = flat ? 0.95 : 0.55 + 0.45 * lum;
      for (let ch = 0; ch < 3; ch++) a[k + ch] = a[k + ch] * (1 - w) + col[ch] * sh * w;
      a[k + 3] = a[k + 3] * (1 - w);
    }
  }
  if (outfit.skirt) img = paintSkirtBand(mesh, mi, img, outfit.skirt.colour);
  return img;
}

/** A body's picture with the skin painted into it (white in the picture at url) in the skin mask, its alpha. */
async function openSkin(img, url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }), W = img.width, H = img.height, x = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  x.drawImage(bm, 0, 0, W, H); spent(bm); const m = x.getImageData(0, 0, W, H).data, out = new ImageData(new Uint8ClampedArray(img.data), W, H);
  for (let k = 0; k < m.length; k += 4) if (m[k] > out.data[k + 3]) out.data[k + 3] = m[k];
  spent(m, x.canvas);
  return out;
}

/**
 * A body texture dressed from pictures (OUTFITS texture; py/blender/project_outfit.py): its clothing texels in place
 * of the body's (its alpha 255), with no skin tint (alpha 0 in ours); where its alpha is 0 (the bare hands) the
 * body's own texel and skin mask kept. Under a skirt, the body is painted in the skirt's colour as for the dancers.
 */
async function dressedTexels(img, url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  // (a body texture smaller than the dressed one, the woman's 1024: brought up to its size, texel by texel, so
  // the clothes keep their detail; the skin mask in its alpha goes with it)
  let up = null;
  if (bm.width > img.width) {
    const W2 = bm.width, H2 = bm.height, sx = img.width / W2, sy = img.height / H2; up = new Uint8ClampedArray(W2 * H2 * 4);
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const s = 4 * ((y * sy | 0) * img.width + (x * sx | 0)), d = 4 * (y * W2 + x); up[d] = img.data[s]; up[d + 1] = img.data[s + 1]; up[d + 2] = img.data[s + 2]; up[d + 3] = img.data[s + 3]; }
    img = new ImageData(up, W2, H2);
  }
  const W = img.width, H = img.height, c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bm, 0, 0, W, H); spent(bm);
  const d = x.getImageData(0, 0, W, H).data, out = new ImageData(new Uint8ClampedArray(img.data), W, H), a = out.data;
  for (let k = 0; k < a.length; k += 4) if (d[k + 3] >= 128) { a[k] = d[k]; a[k + 1] = d[k + 1]; a[k + 2] = d[k + 2]; a[k + 3] = 0; }
  spent(d, c, up);
  return out;
}

/** Vertices of the torso (skinned mostly to the pelvis, spine, neck, clavicles or thighs: not the arms or hands). */
function torsoTest(mesh) {
  const bones = mesh.skeleton.bones, ok = new Set(bones.map((b, i) => (/(Pelvis|Spine\d?|Neck|Clavicle|Thigh)$/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  return (v) => { let bw = -1, bb = -1; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return ok.has(bb); };
}

/**
 * Each texel of the triangles that triOk(vertices) takes, with the rest-space point it shows (interpolated
 * across its triangle, so a test on it draws clean edges through the triangles): fn(k (index into the RGBA
 * data), x, y, z). A texel's width of slack round each triangle (the point extrapolated), so no seams.
 */
export function eachTexel(mesh, mi, W, H, triOk, fn) {
  const P = mesh.position, U = mesh.uv, m = mesh.materials[mi];
  for (let t = m.first; t < m.first + m.count; t += 3) {
    const vs = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
    if (!triOk(vs)) continue;
    const px = vs.map((v) => U[2 * v] * W - 0.5), py = vs.map((v) => U[2 * v + 1] * H - 0.5);
    const det = (py[1] - py[2]) * (px[0] - px[2]) + (px[2] - px[1]) * (py[0] - py[2]);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(...px)) - 1), x1 = Math.min(W - 1, Math.ceil(Math.max(...px)) + 1);
    const y0 = Math.max(0, Math.floor(Math.min(...py)) - 1), y1 = Math.min(H - 1, Math.ceil(Math.max(...py)) + 1);
    const slack = 1.0 / Math.sqrt(Math.abs(det)), [a, b, c] = vs.map((v) => 3 * v);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const l0 = ((py[1] - py[2]) * (x - px[2]) + (px[2] - px[1]) * (y - py[2])) / det;
      const l1 = ((py[2] - py[0]) * (x - px[2]) + (px[0] - px[2]) * (y - py[2])) / det, l2 = 1 - l0 - l1;
      if (l0 < -slack || l1 < -slack || l2 < -slack) continue;
      fn(4 * (y * W + x), l0 * P[a] + l1 * P[b] + l2 * P[c], l0 * P[a + 1] + l1 * P[b + 1] + l2 * P[c + 1], l0 * P[a + 2] + l1 * P[b + 2] + l2 * P[c + 2]);
    }
  }
}

/**
 * Under the skirt's top, the body painted in the skirt's colour (Dave, 5 Dec: the clothes behind the skirt could
 * show through): from a clean level line at the skirt's waist (the Spine joint's height, js/skirt.js fitBody)
 * down over the hips and seat, on the torso (vertices skinned mostly to the pelvis or spine, and the thighs'
 * tops where the bodice reached; not the hands beside them). Texel by texel: each texel's height comes from its triangle's corners, so
 * the line cuts straight through the triangles it crosses, as if they had been split along it, without
 * changing the mesh. colour: linear RGB, as the skirt's (the body texture is sRGB-decoded when sampled).
 */
function paintSkirtBand(mesh, mi, img, colour) {
  const W = img.width, H = img.height, P = mesh.position, U = mesh.uv, m = mesh.materials[mi], bones = mesh.skeleton.bones;
  const bi = (re) => bones.findIndex((b) => re.test(b.name)), pelvis = bi(/ Pelvis$/), spine = bi(/ Spine$/), thighs = [bi(/ L Thigh$/), bi(/ R Thigh$/)];
  if (pelvis < 0 || spine < 0) return img;
  const zOf = (b) => invert(bones[b].boneInverse)[14];
  const line = zOf(spine), low = zOf(pelvis) - 0.2;
  const torso = (v) => {
    if (Math.abs(P[3 * v]) > 0.2) return false;
    let bw = -1, bb = -1; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } }
    // (the thighs' tops too, as far down as the bodice goes (paintOutfit: 0.84 m), so none of it is left below)
    return bb === pelvis || bb === spine || (thighs.includes(bb) && P[3 * v + 2] >= 0.83);
  };
  // (a little darker than the skirt, as in the shade it would cast: where the body comes through it, lit as
  // the skin is, full colour read as a lighter patch; at 0.3 it read on the gold skirt as the dark top showing
  // through (Dave, 5 Dec); 0.55 matched the gold and the red seen from behind in the Charleston)
  const srgb = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055), col = colour.map((c) => srgb(c * 0.55));
  const out = new ImageData(new Uint8ClampedArray(img.data), W, H), a = out.data;
  for (let t = m.first; t < m.first + m.count; t += 3) {
    const vs = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
    const z = vs.map((v) => P[3 * v + 2]);
    if (Math.min(...z) > line || Math.max(...z) < low || !vs.every(torso)) continue;
    const px = vs.map((v) => U[2 * v] * W - 0.5), py = vs.map((v) => U[2 * v + 1] * H - 0.5);
    const det = (py[1] - py[2]) * (px[0] - px[2]) + (px[2] - px[1]) * (py[0] - py[2]);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(...px)) - 1), x1 = Math.min(W - 1, Math.ceil(Math.max(...px)) + 1);
    const y0 = Math.max(0, Math.floor(Math.min(...py)) - 1), y1 = Math.min(H - 1, Math.ceil(Math.max(...py)) + 1);
    // (a texel's width of slack round each triangle, so no seams between them; the height outside it
    // extrapolated, so the line stays where it is)
    const slack = 1.0 / Math.sqrt(Math.abs(det));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const l0 = ((py[1] - py[2]) * (x - px[2]) + (px[2] - px[1]) * (y - py[2])) / det;
      const l1 = ((py[2] - py[0]) * (x - px[2]) + (px[0] - px[2]) * (y - py[2])) / det, l2 = 1 - l0 - l1;
      if (l0 < -slack || l1 < -slack || l2 < -slack) continue;
      if (l0 * z[0] + l1 * z[1] + l2 * z[2] > line) continue;
      const k = 4 * (y * W + x);
      a[k] = col[0]; a[k + 1] = col[1]; a[k + 2] = col[2]; a[k + 3] = 0;   // (alpha 0: no skin tint)
    }
  }
  return out;
}

/** An apron is painted on the legs with the rest of the front: off them, for when the skirt swings up (Dave, 25 Dec). The pale texels there take the colour of the others. */
function plainLegs(mesh, mi, img) {
  const W = img.width, H = img.height, a = img.data, P = mesh.position, bones = mesh.skeleton.bones, leg = bones.map((b) => /^Bip01 [LR] (Thigh|Calf)$/.test(b.name)), hip = invert(bones[bones.findIndex((b) => / Pelvis$/.test(b.name))].boneInverse)[14];
  const on = new Uint8Array(W * H), of = (v) => { let w = 0; for (let k = 0; k < 32; k += 8) if (leg[(mesh.boneIdx[v] >> k) & 255]) w += (mesh.weights[v] >> k) & 255; return w > 127 && P[3 * v + 2] < hip; };
  eachTexel(mesh, mi, W, H, (vs) => vs.every(of), (k) => { on[k >> 2] = 1; });
  const lum = (k) => (a[k] + a[k + 1] + a[k + 2]) / 3, L = []; for (let i = 0; i < on.length; i += 7) if (on[i]) L.push(lum(4 * i)); if (!L.length) return [img, on];
  L.sort((p, q) => p - q); const most = 1.6 * L[Math.floor(0.3 * L.length)] + 8, s = [0, 0, 0]; let n = 0; for (let i = 0; i < on.length; i++) if (on[i] && lum(4 * i) <= most) { n++; for (let c = 0; c < 3; c++) s[c] += a[4 * i + c]; }
  const out = new ImageData(new Uint8ClampedArray(a), W, H); for (let i = 0; i < on.length; i++) if (on[i] && lum(4 * i) > most) for (let c = 0; c < 3; c++) out.data[4 * i + c] = s[c] / n;
  // (2: the gown's olive about the ankles, a ring above the shoes, as red as it is green; 3: the shoes' brown, far redder)
  const foot = bones.map((b, i) => leg[i] || /^Bip01 [LR] (Foot|Toe0)$/.test(b.name)), low = (v) => { let w = 0; for (let k = 0; k < 32; k += 8) if (foot[(mesh.boneIdx[v] >> k) & 255]) w += (mesh.weights[v] >> k) & 255; return w > 127 && P[3 * v + 2] < hip; };
  eachTexel(mesh, mi, W, H, (vs) => vs.every(low), (k, x, y, z) => { if (!on[k >> 2]) { const olive = a[k + 1] > 0.85 * a[k]; if (olive ? z > 0.07 : z < 0.1) on[k >> 2] = olive ? 2 : 3; } });
  return [out, on];
}

/**
 * The body cut through along a level line at the waist (the Spine joint's height, where js/skirt.js hangs the skirt
 * from), and its trunk taken away below it down to the knees, so the skirt joins it there (Dave, 13 Dec, the monk and
 * the nun: "the belt holds the fabric in ... we need to attach the skirt mesh to the nodes on the body, but realise for
 * that to work we need additional vertices"). Triangles crossing the line are clipped to it: new vertices where their
 * edges cross, each weighted and textured between the edge's ends, so the body ends in a clean ring. The arms and
 * hands are left whole. Returns the mesh with waistCut: the ring's points [x, y, ...] for the skirt to fit to.
 */
export function cutAtWaist(mesh, mi, hang = 0) {
  const bones = mesh.skeleton.bones, bi = (re) => bones.findIndex((b) => re.test(b.name));
  const W = invert(bones[bi(/ Spine$/)].boneInverse), zc = W[14] + hang, zk = zc - 0.45;
  const arm = new Set(bones.map((b, i) => (/Clavicle|UpperArm|Forearm|Hand|Finger/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const BV = mesh.baseV ?? mesh.V, P = mesh.position;
  const isArm = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return arm.has(bb); };
  const legs = new Set(bones.map((b, i) => (/^Bip01 [LR] (Thigh|Calf)$/.test(b.name) ? i : -1)).filter((i) => i >= 0)), zl = invert(bones[bi(/ Pelvis$/)].boneInverse)[14] - 0.08, F = mesh.fitPosition ?? P;
  const thigh = (v) => { if (F[3 * v + 2] > zl) return false; let w = 0; for (let k = 0; k < 32; k += 8) if (legs.has((mesh.boneIdx[v] >> k) & 255)) w += (mesh.weights[v] >> k) & 255; return w > 127; };
  const M = mesh.materials[mi], idx = mesh.index, add = { pos: [], uv: [], nrm: [], bi: [], w: [] }, edge = new Map(), ring = [];
  const mixW = (a, b, t) => {          // (two vertices' four bone weights mixed: the strongest four, summing to 255)
    const d = new Map();
    for (const [v, s] of [[a, 1 - t], [b, t]]) for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255, bb = (mesh.boneIdx[v] >> (8 * k)) & 255; if (w) d.set(bb, (d.get(bb) ?? 0) + s * w); }
    const top = [...d].sort((p, q) => q[1] - p[1]).slice(0, 4), sm = top.reduce((s, p) => s + p[1], 0);
    const w = top.map((p) => Math.round((p[1] / sm) * 255)); w[0] += 255 - w.reduce((s, x) => s + x, 0);
    let ib = 0, ww = 0; top.forEach((p, k) => { ib |= p[0] << (8 * k); ww |= w[k] << (8 * k); }); return [ib >>> 0, ww >>> 0];
  };
  const cross = (a, b) => {            // (the new vertex where edge a-b crosses the line; one per edge)
    const key = a < b ? `${a},${b}` : `${b},${a}`; if (edge.has(key)) return edge.get(key);
    const za = P[3 * a + 2], zb = P[3 * b + 2], t = (zc - za) / (zb - za), v = mesh.V + add.pos.length / 3;
    for (let k = 0; k < 3; k++) add.pos.push(P[3 * a + k] + (P[3 * b + k] - P[3 * a + k]) * t);
    for (let k = 0; k < 2; k++) add.uv.push(mesh.uv[2 * a + k] + (mesh.uv[2 * b + k] - mesh.uv[2 * a + k]) * t);
    add.nrm.push(t < 0.5 ? mesh.normal[a] : mesh.normal[b]);
    const [ib, ww] = mixW(a, b, t); add.bi.push(ib); add.w.push(ww);
    ring.push(add.pos[add.pos.length - 3], add.pos[add.pos.length - 2]); edge.set(key, v); return v;
  };
  const keep = [], extra = []; let cut = 0, clipped = 0;
  for (let o = M.first; o < M.first + M.count; o += 3) {
    const t = [idx[o], idx[o + 1], idx[o + 2]];
    if (t.some((v) => v >= BV) || t.some(isArm)) { keep.push(...t); continue; }   // (garments, arms and hands)
    const z = t.map((v) => P[3 * v + 2]), below = z.map((q) => q < zc);
    if (!below.some(Boolean) || z.some((q) => q < zk)) { keep.push(...t); continue; }   // (above it; or the legs below the knees)
    if (below.every(Boolean)) { if (t.every(thigh)) keep.push(...t); else cut++; continue; }   // (the thighs kept, for a skirt swung up; js/skirt.js underGown leaves them out while it covers them)
    clipped++;
    // (rotated so the odd one out is first: one above and two below, or two above and one below)
    const n = below.filter(Boolean).length, odd = below.findIndex((b) => (n === 2 ? !b : b)), a = t[odd], b = t[(odd + 1) % 3], c = t[(odd + 2) % 3];
    const ab = cross(a, b), ac = cross(a, c);
    if (n === 2) extra.push(a, ab, ac);              // (a above: the corner kept)
    else extra.push(ab, b, c, ab, c, ac);            // (b and c above: the quad kept)
  }
  const n = add.pos.length / 3, V = mesh.V + n;
  const grow = (A, k, more, T) => { const B = new T(k * V); B.set(A); B.set(more, k * mesh.V); return B; };
  const position = grow(P, 3, add.pos, Float32Array), uv = grow(mesh.uv, 2, add.uv, Float32Array);
  const normal = grow(mesh.normal, 1, add.nrm, Uint32Array), boneIdx = grow(mesh.boneIdx, 1, add.bi, Uint32Array), weights = grow(mesh.weights, 1, add.w, Uint32Array);
  const fitPosition = mesh.fitPosition ? grow(mesh.fitPosition, 3, add.pos, Float32Array) : undefined;
  const body = [...keep, ...extra], diff = body.length - M.count, index = new Uint32Array(idx.length + diff);
  index.set(idx.subarray(0, M.first)); index.set(body, M.first); index.set(idx.subarray(M.first + M.count), M.first + body.length);
  const materials = mesh.materials.map((m, i) => (i === mi ? { ...m, count: body.length } : m.first > M.first ? { ...m, first: m.first + diff } : { ...m }));
  console.info(`waist cut at ${zc.toFixed(3)} m: ${cut} triangles taken away, ${clipped} clipped, ${n} new vertices`);
  return { ...mesh, V, I: index.length, position, normal, uv, boneIdx, weights, index, materials, ...(fitPosition && { fitPosition }), waistCut: { z: zc, ring: Float32Array.from(ring) }, fitIndex: mesh.fitIndex ?? mesh.index };   // (the body's triangles before the cut: js/skirt.js measures it by them)
}

/** Up off a bench at a table: how long it takes (s), and how far forward one then stands (m). */
export const RISE = 0.9, STEP = 0.2;
export class Avatar {
  /** body: a BODIES name. */
  /** blocks: a folder of its pictures ready for the chip (js/blocks.js, a trial): only to be drawn, with no pixels to paint on. */
  static async load(body, { bald = false, without = [], blocks = null } = {}) {
    const outfit = OUTFITS[body];
    if (outfit) {   // a dancer: the base figure, its texture painted, a skirt (the renderer's)
      // (a chosen hairstyle: bald to begin with, the dancers here, and ours with garments through js/dress.js, their own head put back bald)
      const av = await Avatar.load(outfit.base, { bald: bald && !outfit.garments, blocks });
      av.body = body; av.outfit = outfit; av.cacheKey = av.bald ? `${body}#bald` : body;
      const headFirst = () => av.mesh.materials.find((m) => /head/i.test(m.name) && !(m.flags & 2))?.first ?? 0, first0 = headFirst();
      const bi = av.mesh.materials.findIndex((m) => /body/i.test(m.name));
      if (bi >= 0 && av.skinPixels?.[bi]) {
        const pix = av.skinPixels.slice(); pix[bi] = outfit.texture ? await dressedTexels(av.skinPixels[bi], outfit.texture) : paintOutfit(av.mesh, bi, av.skinPixels[bi], outfit);
        if (outfit.skirt?.panels?.some((p) => p.own)) [pix[bi], av.plainLegs] = plainLegs(av.mesh, bi, pix[bi]);   // (which texels are her legs: js/fabric.js)
        av.skinPixels = pix; av.images = av.images.slice();
        if (outfit.garmentTexture) { const under = pix[bi]; pix[bi] = await dressedTexels(under, outfit.garmentTexture); spent(under); }
        // (the skin painted with the clothes, hands, wrists and legs: drawn open to the skin tone as the head is; py/cloth_template.py. skinPixels keeps
        // telling the painted from the bare)
        av.images[bi] = await bitmapOf(outfit.skin ? await openSkin(pix[bi], outfit.skin) : pix[bi]);
        const hi = av.mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2));
        if (outfit.headTexture && hi >= 0 && pix[hi]) {
          av.headBare = pix[hi];   // (before it is dressed: where its skin is, for a face picture; js/face-bake3.js dressedHead)
          pix[hi] = await dressedTexels(pix[hi], outfit.headTexture);
          // (drawn with its bare skin in the mask, so that it takes a skin tone: the painting had taken the whole head out, and the groom, rider, alewife,
          // monk and nun kept their own faces whatever was chosen; Dave, 25 Dec. The picture kept, skinPixels, still tells the painted from the bare)
          const { dressedHead } = await import('./face-bake3.js'), { base, keep } = dressedHead(av.headBare, pix[hi], outfit.beard); for (let k = 0; k < keep.length; k++) if (keep[k]) base.data[4 * k + 3] = 0;
          av.images[hi] = await bitmapOf(base);
        }
      }
      if (outfit.garments) {
        const r = await fetch(outfit.garments);
        if (!r.ok) throw new Error(`${outfit.garments}: HTTP ${r.status}`);
        const g = await r.json();
        for (const part of without) for (const [f, c] of g.parts?.[part] ?? []) for (let t = f; t < f + c; t++) g.tris[3 * t + 1] = g.tris[3 * t + 2] = g.tris[3 * t];   // (left off: js/dress.js)
        av.mesh = applyGarments(av.mesh, g, bi, outfit.sheer);
        // (a sheer material takes the texture of the material it came from)
        for (const m of av.mesh.materials.slice(av.images.length)) { av.images.push(av.images[m.of]); if (av.skinPixels) av.skinPixels.push(av.skinPixels[m.of]); }
      }
      // (the body cut at the waist for the skirt to hang from: js/skirt.js fits its top to the cut's ring)
      if (outfit.skirt?.attach && bi >= 0) av.mesh = cutAtWaist(av.mesh, bi, outfit.skirt.hang);
      // the head's measurements are the base figure's (data/head-landmarks.json, head-anchors.json; Dave, 21 Dec: "when I have
      // captured my face it is being applied to the avatar ... it doesn't seem to be"), its triangles further on by this much
      av.base = outfit.base; av.headShift = headFirst() - first0;
      // the skirt's own picture (py/blender/skirt_texture.py: the lord's purse and dagger, Dave 11 Dec)
      if (blocks && outfit.skirt?.texture) av.skirtImage = await fetchBlocks(`${blocks}skirt.blocks`);
      else if (outfit.skirt?.texture) {
        const r = await fetch(outfit.skirt.texture);
        if (!r.ok) throw new Error(`${outfit.skirt.texture}: HTTP ${r.status}`);
        av.skirtImage = made(await createImageBitmap(await r.blob()), { url: outfit.skirt.texture });
      }
      return av;
    }
    const url = `${bodyDir(body)}${body}.mesh.bin`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status} (the bodies are made by py/figures/body_export.py, or tools/body_export.py)`);
    let mesh = decodeMeshFile(await r.arrayBuffer());
    mesh.dir = bodyDir(body);
    // a figure's own glasses (woman: red blazer's) left out: ours are offered instead (js/glasses.js)
    mesh.materials = mesh.materials.filter((m) => !/glasses/i.test(m.name));
    if (!blocks && !SKIN.has(body)) SKIN.set(body, skinTextures(mesh, body));
    const { images, ref, pixelData, cardData } = blocks ? await inBlocks(mesh, blocks) : await SKIN.get(body);
    // the bald clone (a chosen hair style; tools/bald-heads.mjs): the hair region's triangles dropped and a
    // new scalp over the hairless GNM head fitted to the face, the face kept
    const patch = bald ? (await baldHeads())?.[body] : null;
    if (patch) mesh = applyBald(mesh, patch);
    let imgs = images, pix = pixelData;
    if (patch?.uvs && patch.donor) {                       // a donor's part: its own skin texels too
      // (kept between visits, js/bake-cache.js: 1.5-6 s a figure, the women's through two donors)
      const key = `${body}>${patch.donor}#${await filesVersion(SKIN_FILES)}`, kept = await getKept('skins', key);
      const hi = mesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && pixelData[i]);
      if (kept && hi >= 0 && kept.img?.width === pixelData[hi].width && kept.img.height === pixelData[hi].height) {
        pix = pixelData.slice(); imgs = images.slice(); pix[hi] = kept.img;
        imgs[hi] = await bitmapOf(kept.img);
        mesh.donorMask = Float32Array.from(kept.mask, (x) => x / 255); mesh.donorGain = kept.gain;
      } else {
        try {
          ({ images: imgs, pixelData: pix } = await donorSkin(mesh, patch, images, pixelData));
          if (hi >= 0 && mesh.donorMask) putKept('skins', key, { img: pix[hi], mask: Uint8Array.from(mesh.donorMask, (x) => Math.round(x * 255)), gain: mesh.donorGain });
        } catch (e) { console.warn('donor skin', e); }
      }
    }
    const av = new Avatar(body, mesh, imgs);
    av.skinRef = ref; av.skinPixels = pix; av.cardPixels = cardData;
    if (patch) { av.bald = true; av.cacheKey = `${body}#bald`; }
    return av;
  }

  constructor(body, mesh, images) {
    this.body = body; this.mesh = mesh; this.images = images;
    this.armature = /(^|_)male/i.test(body) && !/female/i.test(body) ? 'm' : 'f';
    const B = mesh.skeleton.bones.length;
    this.skin = new Float32Array(B * 16); this.scratch = createSkinScratch(B); this.pose = createPose(mesh.skeleton);
    this.clip = null; this.map = null; this.t0 = performance.now() / 1000;
    this.clip2 = null; this.map2 = null; this.pose2 = createPose(mesh.skeleton);
    this.k = 0; this.kTarget = 0;       // blend toward the second clip (talking), eased
    this.seat = null;                   // { h }: sitting on a seat of height h
    this.lookAt = null;                 // world point to turn the head toward
    this.rig = new Rig(this);
    this.pos = [0, 0, 0]; this.yaw = 0;
    this.update(0);
  }

  async #load(name) {
    // walking and dance clips are made here (py/retarget_walks.py, py/retarget_dances.py); the rest come from the head project
    const url = /^lib_/.test(name) ? `data/clips/library/${this.armature}_${name.slice(4)}.anim.bin`   // (the pose tool's library: tools/clip_catalogue.py)
      : /^(walk_|dance_cmu_)/.test(name) || ACT_CLIPS.test(name) ? `data/clips/${this.armature}_${name}.anim.bin` : `${BODY_DIR}clips/${this.armature}_${name}.anim.bin`;
    const made = /^made_([a-z0-9-]+)$/.exec(name)?.[1], r = await (made ? fetchMade(made, this.armature) : fetch(url));
    if (!r.ok) throw new Error(`${made ? name : url}: HTTP ${r.status}`);
    const clip = decodeAnimFile(await r.arrayBuffer());
    const map = bindClip(clip, this.mesh.skeleton);
    const out = { clip, map, foot: made ? 0 : this.#footOffset(clip, map) };   // (made here: its feet are where they were put)
    // walks: the arm bones' average over the cycle, toward which the swing is damped (Dave: some
    // walkers swung their arms too much)
    const damp = { walk_strutting: 0.45, walk_proud: 0.55, walk_neutral: 0.75 }[name];
    if (damp !== undefined) { out.armMean = this.#armMean(clip, map); out.armDamp = damp; }
    return out;
  }

  #armBones() {
    return this.mesh.skeleton.bones.map((b, i) => [b.name, i]).filter(([n]) => /(Clavicle|UpperArm|Forearm|Hand)$/.test(n)).map(([, i]) => i);
  }

  #armMean(clip, map) {
    const bones = this.#armBones(), acc = new Float32Array(bones.length * 4);
    for (let k = 0; k < 24; k++) {
      resetPose(this.mesh.skeleton, this.pose);
      sampleClip(clip, map, (clip.duration * k) / 24, this.pose);
      bones.forEach((b, j) => {
        const q = this.pose.quat.subarray(b * 4, b * 4 + 4), s = k && (q[0] * acc[j * 4] + q[1] * acc[j * 4 + 1] + q[2] * acc[j * 4 + 2] + q[3] * acc[j * 4 + 3]) < 0 ? -1 : 1;
        for (let c = 0; c < 4; c++) acc[j * 4 + c] += s * q[c];
      });
    }
    bones.forEach((b, j) => { const l = Math.hypot(acc[j * 4], acc[j * 4 + 1], acc[j * 4 + 2], acc[j * 4 + 3]) || 1; for (let c = 0; c < 4; c++) acc[j * 4 + c] /= l; });
    return { bones, q: acc };
  }

  /** Pull the arm bones toward their mean by (1 − damp): a smaller swing, the same posture. */
  #dampArms(mean, damp) {
    const q = this.pose.quat;
    mean.bones.forEach((b, j) => {
      const o = b * 4, m = mean.q;
      const sg = q[o] * m[j * 4] + q[o + 1] * m[j * 4 + 1] + q[o + 2] * m[j * 4 + 2] + q[o + 3] * m[j * 4 + 3] < 0 ? -1 : 1;
      let l = 0; const v = [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) { v[c] = damp * q[o + c] + (1 - damp) * sg * m[j * 4 + c]; l += v[c] * v[c]; }
      l = Math.sqrt(l) || 1; for (let c = 0; c < 4; c++) q[o + c] = v[c] / l;
    });
  }

  /** How far the clip holds the feet above their rest height (its lowest ankle over the clip). */
  #footOffset(clip, map) {
    let low = Infinity;
    for (let k = 0; k < 24; k++) {
      resetPose(this.mesh.skeleton, this.pose);
      sampleClip(clip, map, (clip.duration * k) / 24, this.pose);
      const W = this.rig.fk();
      low = Math.min(low, this.rig.at(W, this.rig.b.LFoot)[1], this.rig.at(W, this.rig.b.RFoot)[1]);
    }
    const off = low - this.rig.restAnkle;
    return Math.abs(off) > 0.005 && Math.abs(off) < 0.25 ? off : 0;
  }

  async setClip(name) {
    this.clip2 = null; this.stepTurns = false;   // (one clip: a dancer, a filler)
    if (!name) { this.clip = null; return; }
    ({ clip: this.clip, map: this.map, foot: this.foot, armMean: this.armMean, armDamp: this.armDamp } = await this.#load(name));
    this.foot2 = 0;
    this.t0 = performance.now() / 1000;
  }

  /** A clip for this body, loaded but not put on (scenes/park/parts/dance.js changes dances while the old one fades out). */
  async clipSet(name) { const c = await this.#load(name); return { clip: c.clip, map: c.map, foot: c.foot }; }

  /** Two clips cross-faded by this.k (eased toward kTarget): e.g. listening and talking. */
  async setClipPair(a, b) {
    const [x, y] = await Promise.all([this.#load(a), this.#load(b)]);
    ({ clip: this.clip, map: this.map, foot: this.foot } = x); ({ clip: this.clip2, map: this.map2, foot: this.foot2 } = y);
    this.walkPair = /walk/.test(b);           // (standing and walking)
    this.stepTurns = true;                    // (turning on the spot steps round: #turnSteps)
    this.t0 = performance.now() / 1000 - Math.random() * 20;   // not all in step
  }

  /**
   * Turning on the spot (Dave, 6 Dec: the feet stayed put and slid round; then: turning clockwise the
   * right foot turns first, round the back of its heel, and the left is brought alongside it,
   * counter-clockwise the other way about). While standing and turning, the feet stay planted in the
   * world as the body turns over them; once it has turned ~30° past them (or stops turning) the foot on
   * the side turned to pivots on its heel, toes lifted, to past the body's heading (up to ~35° ahead,
   * turning fast: each step up to ~65°; Dave, 6 Dec: fewer, bigger steps), then the
   * other foot steps round to stand beside it. When the feet have caught up they go back to the clip's.
   */
  #turnSteps(dt) {
    const T = (this.ts ||= { on: false, w: 0, plant: null, step: null, feetYaw: this.yaw, lastYaw: this.yaw, lastPos: this.pos.slice() });
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), dts = Math.max(dt, 1e-3);
    const rate = wrap(this.yaw - T.lastYaw) / dts, speed = Math.hypot(this.pos[0] - T.lastPos[0], this.pos[2] - T.lastPos[2]) / dts;
    T.lastYaw = this.yaw; T.lastPos = this.pos.slice();
    const standing = this.stepTurns && !this.seat && this.clip && !(this.walkPair && (this.kTarget >= 0.5 || this.k > 0.3));
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const toWorld = (l) => [this.pos[0] + c * l[0] + s * l[2], l[1], this.pos[2] - s * l[0] + c * l[2]];
    const toLocal = (p) => { const dx = p[0] - this.pos[0], dz = p[2] - this.pos[2]; return [c * dx - s * dz, p[1], s * dx + c * dz]; };
    const W = this.rig.fk(), b = this.rig.b;
    if (b.LFoot < 0 || b.RFoot < 0) return;
    const ank = { L: this.rig.at(W, b.LFoot), R: this.rig.at(W, b.RFoot) };
    // walking, sitting, moved (more than a shuffle), or not turning: the feet as the clip has them
    if (!standing || speed > 0.35 || (!T.on && Math.abs(rate) < 0.4)) {
      T.on = false; T.w = 0; T.step = null; T.feetYaw = this.yaw;
      T.plant = { L: { p: toWorld(ank.L), yaw: this.yaw }, R: { p: toWorld(ank.R), yaw: this.yaw } };
      return;
    }
    T.on = true;
    const diff = wrap(this.yaw - T.feetYaw), still = Math.abs(rate) < 0.2;
    if (!T.step && (Math.abs(diff) > 0.55 || (still && Math.abs(diff) > 0.05))) {
      const dir = Math.sign(diff), lead = dir > 0 ? 'L' : 'R', trail = lead === 'L' ? 'R' : 'L';   // (+yaw: to the left)
      const Yt = this.yaw + (still ? 0 : dir * Math.min(0.6, Math.abs(rate) * 0.4)), cT = Math.cos(Yt - this.yaw), sT = Math.sin(Yt - this.yaw);
      // where the clip's foot would be with the body at Yt (world)
      const rest = (f) => toWorld([cT * ank[f][0] + sT * ank[f][2], ank[f][1], -sT * ank[f][0] + cT * ank[f][2]]);
      const rl = rest(lead), pl = T.plant[lead].p;
      const dur = Math.max(0.26, Math.min(0.38, 0.4 - Math.abs(rate) * 0.04));
      T.step = { t: 0, dur, Yt, order: [lead, trail], from: { [lead]: T.plant[lead], [trail]: T.plant[trail] },
        to: { [lead]: { p: [pl[0] + (rl[0] - pl[0]) * 0.4, rl[1], pl[2] + (rl[2] - pl[2]) * 0.4], yaw: Yt }, [trail]: { p: rest(trail), yaw: Yt } } };
    }
    const cur = { L: { ...T.plant.L }, R: { ...T.plant.R } };
    if (T.step) {
      const S = T.step; S.t += dt;
      const ph = Math.min(1, Math.floor(S.t / S.dur)), f = S.order[ph], u0 = Math.min(1, (S.t - ph * S.dur) / S.dur), u = u0 * u0 * (3 - 2 * u0);
      if (ph === 1 && !S.done0) { S.done0 = true; T.plant[S.order[0]] = S.to[S.order[0]]; cur[S.order[0]] = { ...S.to[S.order[0]] }; }
      const a = S.from[f], z = S.to[f], arc = Math.sin(Math.PI * u0);
      cur[f] = { p: [a.p[0] + (z.p[0] - a.p[0]) * u, a.p[1], a.p[2] + (z.p[2] - a.p[2]) * u], yaw: a.yaw + wrap(z.yaw - a.yaw) * u,
        lift: ph === 0 ? 0.012 * arc : 0.06 * arc, toeUp: ph === 0 ? 0.35 * arc : 0.1 * arc };
      if (S.t >= 2 * S.dur) { T.plant[f] = S.to[f]; cur[f] = { ...S.to[f] }; T.feetYaw = S.Yt; T.step = null; }
    }
    // weight: in quickly; out once the feet have caught up and the body is still
    const settled = !T.step && still && Math.abs(wrap(this.yaw - T.feetYaw)) < 0.05;
    T.w += ((settled ? 0 : 1) - T.w) * Math.min(1, dt * (settled ? 5 : 14));
    if (settled && T.w < 0.02) { T.on = false; T.w = 0; return; }
    const tg = {};
    for (const f of ['L', 'R']) {
      const l = toLocal(cur[f].p);
      if (Math.hypot(l[0] - ank[f][0], l[2] - ank[f][2]) > 0.5) { T.on = false; T.w = 0; T.step = null; return; }   // (stretched: start again)
      tg[f] = { p: [l[0], ank[f][1] + (cur[f].lift || 0), l[2]], yaw: wrap(cur[f].yaw - this.yaw), toeUp: cur[f].toeUp || 0 };
    }
    this.rig.legsTo(tg, T.w);
  }

  /** Wave the right hand (js/pose-tools.js Rig.wave). */
  startWave() { this.waveAt = performance.now() / 1000; }

  /** Pose at time t (s) since the clip started; fills this.skin (display frame: y up, metres, feet on y = 0). */
  update(t, dt = 1 / 30) {
    this.k += (this.kTarget - this.k) * Math.min(1, dt * 2.5); this.t = t;
    const k = this.k;
    resetPose(this.mesh.skeleton, this.pose);
    if (this.clip) { sampleClip(this.clip, this.map, t, this.pose); if (this.armMean) this.#dampArms(this.armMean, this.armDamp); }
    if (this.clip2 && k > 0.01) {
      resetPose(this.mesh.skeleton, this.pose2);
      sampleClip(this.clip2, this.map2, t, this.pose2);
      mixPose(this.pose, this.pose2, k);
    }
    // an action (an activity's skill: crouching, working at a table): its segments over the clips, faded in and out
    let aw = 0, afoot = 0;
    if (this.action && !this.seat && !this.action.seated) {
      const A = this.action, at = performance.now() / 1000 - A.t0;
      if (at > A.total) this.action = null;
      else {
        let i = 0, lt = at; while (i < A.steps.length - 1 && lt > A.steps[i].len) { lt -= A.steps[i].len; i++; }
        const st = A.steps[i];
        this.poseA ||= createPose(this.mesh.skeleton); resetPose(this.mesh.skeleton, this.poseA);
        sampleClip(st.clip, st.map, Math.min(st.from + lt * st.rate, st.clip.duration - 1e-3), this.poseA);
        const u = Math.max(0, Math.min(1, at / A.fadeIn, (A.total - at) / A.fadeOut)); aw = u * u * (3 - 2 * u);
        mixPose(this.pose, this.poseA, aw); afoot = st.foot || 0;
      }
    }
    // feet down to the floor (the clips float them a few cm), then the pose layers
    // (up from a bench for a moment, to reach over a table: `risen` says so each frame; stepped forward off it, and down again. Dave, 29 Dec: "Either she can easily reach it with a slight lean or she can stand up")
    if (this.risen || this.riseW) { const w = this.riseW = Math.max(0, Math.min(1, (this.riseW ?? 0) + (this.seat && performance.now() - (this.risen ?? -1e9) < 300 ? 1 : -1) * dt / RISE)); this.riseU = w * w * (3 - 2 * w); if (!w) this.risen = null; }
    const S = this.seat, sw = S ? (S.w ?? 1) * (1 - (this.riseU ?? 0)) : 0;
    if ((this.clip || aw > 0) && sw < 1) this.rig.groundOffset(((this.foot || 0) * (1 - k) + (this.clip2 ? (this.foot2 || 0) * k : 0)) * (1 - aw) + afoot * aw);
    this.#turnSteps(dt);
    if (sw > 0) {
      // part way between standing and seated (getting up, sitting down: js/seating.js): the seated
      // pose blended with the standing one
      if (sw < 1) { this.poseStand ||= createPose(this.mesh.skeleton); copyPose(this.poseStand, this.pose); }
      this.rig.sit(S.h, (1 - this.k) * (1 - Math.max(S.hands || 0, S.grip || 0)), S.front ?? 0.2);
      if (sw < 1) mixPose(this.pose, this.poseStand, 1 - sw);
      // where the feet stand on the floor (moving the chair: js/seating.js)
      if (S.feetZ !== undefined) this.rig.feetTo(S.feetZ, Math.min(1, sw * 4));
    }
    if (S && this.riseU > 0) this.rig.shift([0, 0, STEP * this.riseU]);
    if (S) {
      if (S.lean) this.rig.lean(S.lean);
      // hands on the table (to rise and to lower myself); one hand to the chair's back (to move it)
      if (S.hands > 0 && S.table) this.rig.handsAt({ L: [S.table[0] + 0.2, S.table[1], S.table[2]], R: [S.table[0] - 0.2, S.table[1], S.table[2]] }, S.hands);
      // both hands on the chair's seat (to move it while sitting on it)
      if (S.grip > 0 && S.gripL && S.gripR) this.rig.handsAt({ L: S.gripL, R: S.gripR }, S.grip);
      if (S.reach > 0 && S.chairBack) this.rig.handsAt({ [S.chairBack[0] >= 0 ? 'L' : 'R']: S.chairBack }, S.reach);
    }
    this.legs0 = null;                                     // (as they were before a lean over the table, if there is one)
    const resting = this.#restingArms(S, sw, dt), move = this.#seatedAction(S, sw);
    const tip0 = this.reach && this.action?.tip ? this.#tipNow(this.reach.hand) : null;   // (before the arms are kept off the body)
    this.rig.armClearance();
    if (move) this.#handOnMove(move);
    const wait = this.#waitBody(S, sw, move, dt);
    // a wave (a tap on someone, or waving back): 2.4 s, raised over 0.4 s and lowered over 0.5 s
    if (this.waveAt != null) {
      const wt = performance.now() / 1000 - this.waveAt;
      if (wt > 2.4) this.waveAt = null;
      else this.rig.wave(Math.min(1, wt / 0.4, (2.4 - wt) / 0.5), Math.max(0, wt - 0.3) * 2 * Math.PI * 1.7);
    }
    // a reach (an activity's skill, js/activities.js: lighting a candle, tipping oats): a hand to a point in the
    // world and back, raised over 0.6 s, held, lowered over 0.6 s; a low point bends the back a little
    if (this.reach) {
      const R = this.reach, rt = performance.now() / 1000 - R.t0;
      if (rt > R.dur) this.reach = null;
      else if (this.action?.tip) this.#tipTo(R, tip0);
      else {
        const u = Math.max(0, Math.min(1, rt / 0.6, (R.dur - rt) / 0.6)), w = u * u * (3 - 2 * u);
        const dx = R.at[0] - this.pos[0], dz = R.at[2] - this.pos[2], c = Math.cos(this.yaw), s = Math.sin(this.yaw);
        const local = [c * dx - s * dz, R.at[1] - this.pos[1], s * dx + c * dz];
        if (local[1] < 1.0 && !this.action) this.rig.lean(Math.min(0.45, (1.0 - local[1]) * 0.9) * w);   // (an action's clip bends the body itself)
        // the reaching shoulder led forward: the chest turned toward the point, the more the further across it is,
        // and a lean on toward it (Dave, 14 Dec: "lean forward with his right shoulder, when reaching out")
        if (R.shoulder) {
          const across = Math.atan2(R.hand === 'R' ? local[0] : -local[0], Math.max(0.05, local[2]));
          this.rig.twist((R.hand === 'R' ? 1 : -1) * Math.max(0.2, Math.min(0.75, 0.25 + 0.7 * across)) * w, Math.min(0.3, Math.hypot(local[0], local[2]) * 0.4) * w);
        }
        this.rig.handsAt({ [R.hand]: local }, w);
        // the hand turned at the wrist as it holds something (grip: { along, palm }, world directions)
        if (R.grip) { const toL = (v) => [c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]]; this.rig.orientHand(R.hand, toL(R.grip.along), toL(R.grip.palm), w); }
      }
    }
    // the head toward what it looks at, after the reach (a chest turned by it would carry the head off the point:
    // Dave, 14 Dec: "The head turns relative to the shoulders so that it keeps facing the candle")
    if (this.lookAt) {
      // (waving: the head may turn further, ~100° (chest and neck too), so it stays on whom one waves
      // at, someone walking by, until the hand is down; Dave, 6 Dec)
      const dx = this.lookAt[0] - this.pos[0], dz = this.lookAt[2] - this.pos[2], c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      this.rig.look([c * dx - s * dz, this.lookAt[1] - this.pos[1], s * dx + c * dz], dt, 4, this.waveAt != null ? 1.75 : this.listening && this.seat ? 1.4 : 1.22);
      if (this.gaze) this.gaze.w = 1;
    } else if (this.#gazing(S, sw, move, dt)) {
      // (seated at a game: down at the board, or up at whoever sits opposite; over a clip that turns the head itself, faded)
    } else if (this.rig.lookDir && !(move?.w > 0.99)) {   // (a seated clip's own head: it looks at the board)
      // let go: back to straight ahead, eased (it had snapped back at once), then the clip's own head
      const d = this.rig.lookDir;
      this.rig.look([0, this.seat ? 1.2 : 1.6, 3], dt, 3);
      if (Math.abs(Math.atan2(d[0], d[2])) < 0.03 && Math.abs(d[1]) < 0.05) this.rig.lookDir = null;
    }
    // a hand closed round something held (a prop an activity draws there: handFrame was asked for it lately), eased
    const F = this.fingersR && performance.now() - this.fingersR.seen < 120 ? this.fingersR : null;   // (taking hold of a handle or letting go of it: opened and closed as the hand comes to it, #hold)
    if (F) { (this.gripW ||= { L: 0, R: 0 })[F.s] = F.g; this.rig.openHand(F.s, (1 - F.g) * F.w); this.rig.grip(F.s, F.g + 0.16 * (1 - F.g) * F.w); }
    if (this.flatL && performance.now() - this.flatL.seen < 120) { const { s, w } = this.flatL; this.rig.openHand(s, w); this.rig.grip(s, 0.16 * w); this.rig.flatThumb(s, w); }   // (nearly flat, as the other is, on a jug they turn)
    for (const sd of ['L', 'R']) {
      if (F && sd === F.s) continue; const g = (this.gripW ||= { L: 0, R: 0 }), on = performance.now() - ((this.holdAt ||= {})[sd] || -1e9) < 250;
      g[sd] = Math.max(0, Math.min(1, g[sd] + (on ? 1 : -1) * dt * 5));
      if (g[sd] > 0) this.rig.grip(sd, g[sd] * g[sd] * (3 - 2 * g[sd]));
    }
    // seated at a table: gestures stay out of its top
    if (S?.table && sw > 0.5) this.rig.clearTable(S.table[2] - 0.1, S.table[1] - 0.02, Math.min(1, (sw - 0.5) * 4) * (1 - Math.max(resting, move?.w || 0)), dt);
    if (wait) this.#waitArms(wait);
    if (this.legs0) this.rig.legsBack(this.legs0);         // (the feet stay on the floor)
    // (bending down: js/pose-tools.js; a world asks for it for everyone, scene.json world.knees. Clips made in the pose tool say themselves where the knees go)
    if ((this.kneesIn ?? Avatar.kneesIn) && !(sw > 0) && !/^made_/.test(this.action?.name ?? '')) this.rig.kneesIn();
    // a live face (the user's camera, or a peer's over the network): head, eyes, brows, mouth, jaw
    // the head's turn from the camera gives way (eased) while looking at whom one waves at, or who waves
    // (Dave, 6 Dec: that look before the camera's head); the face itself stays live
    this.camHeadK = (this.camHeadK ?? 1) + ((this.lookWins ? 0 : this.listening ? 0.4 : 1) - (this.camHeadK ?? 1)) * Math.min(1, dt * 4);
    this.faceW = null;                                    // (how far each of its face shapes is made: js/face-shapes.js)
    if (this.faceState) { const fs = this.faceState, own = this.ownFace; if (own) followFace(own, fs.bs);
      const less = own ? Math.max(0, 1 - own.w.reduce((s, x) => s + x, 0)) : 1;
      const live = own?.short ? (n) => faceValue(fs, n) * (LATER.has(n) ? less : 1) : this.#withEyes(fs, dt) ?? ((n) => faceValue(fs, n));
      this.rig.expression(fs.q && this.camHeadK < 0.999 ? scaleTurn(fs.q, this.camHeadK) : fs.q, own ? (n) => exprLift(own, n, live(n)) : live, own); }
    else if (Avatar.liveEyes) { if (this.ownFace) this.ownFace.w = null; this.eyesW = 1; const e = this.#ownEyes(dt); if (e) this.rig.expression(null, (n) => e.value(n)); }
    else { if (this.ownFace) this.ownFace.w = null;   // no live face (no camera, a walker, a group member): blinks of its own (Dave, 4 Dec)
      const b = (this.blinker ||= new Blinker()).value(performance.now() / 1000);
      const E = this.eyesAt ? this.#eyesTo(this.eyesAt) : null;
      if (b > 0 || E) this.rig.expression(null, (n) => (n === 'eyeBlinkLeft' || n === 'eyeBlinkRight' ? Math.max(b, E?.lid ?? 0) : E?.[n] ?? 0));
    }
    if (this.mouth) this.rig.jaw(this.mouth * 0.22);      // speaking: the jaw opens up to ~12°
    if (this.hauling) this.#haul();
    this.restK = resting > 0 ? resting * (1 - (move?.w ?? 0)) * (1 - (wait?.u ?? 0)) : 0; this.lapDt = dt; if (this.restK > 0) this.#lapHands(this.restK); if (this.fan || this.pick) cardArms(this, S && sw >= 1, dt, (P) => this.#toLocal(P));
    if (this.holding || this.holdW > 0) this.#hold(dt);
    this.poser?.(this, dt);                               // (someone who plays an instrument: scenes/castle/parts/minstrels.js)
    // (sitting in a gown: the hands lie on its cloth, not on the legs under it; js/skirt.js handsOn says which way that is, and how far)
    if (this.onCloth) for (const s of ['L', 'R']) {
      const up = (this.clothUp ??= { L: [0, 0, 0], R: [0, 0, 0] })[s], to = performance.now() - this.onCloth.at < 400 ? this.onCloth[s] : null, f = 1 - Math.exp(-dt * 5); for (let k = 0; k < 3; k++) up[k] += ((to?.[k] ?? 0) - up[k]) * f;
      if (Math.hypot(...up) > 5e-4) this.rig.shiftHand(s, up);
    }
    computeSkinMatrices(this.mesh, this.pose, this.skin, this.scratch);
    return this.skin;
  }

  /**
   * Bake the current clip into skin matrices (crowd fillers: the GPU plays them back, blending
   * neighbouring frames, so a filler costs no pose work on the CPU). fps samples per second; one
   * cycle is run first so the arm clearance, which starts from the previous frame, has settled.
   * Returns { frames: Float32Array(n x bones x 16), n, bones, duration }.
   */
  bake(fps = 30) {
    if (!this.clip || this.clip2 || this.seat || this.lookAt) return null;
    const dur = this.clip.duration, n = Math.max(2, Math.round(dur * fps)), B = this.mesh.skeleton.bones.length;
    const frames = new Float32Array(n * B * 16);
    for (let k = 0; k < n; k++) this.update((k * dur) / n, dur / n);
    for (let k = 0; k < n; k++) frames.set(this.update((k * dur) / n, dur / n), k * B * 16);
    // close the loop: the walk clips end 7-24 cm (hands, feet) away from where they start, a pop
    // every cycle; spread that gap evenly over the cycle so the last frame runs into the first
    const end = this.update(dur - 1e-4, dur / n), M = B * 16;
    for (let k = 1; k < n; k++) for (let j = 0; j < M; j++) frames[k * M + j] -= (end[j] - frames[j]) * (k / n);
    return { frames, n, bones: B, duration: dur };
  }

  /** World position of the eyes (for others to look at). */
  headWorld() {
    const W = this.scratch.world;
    const p = this.rig.face ? this.rig.facePoint(W) : this.rig.at(W, this.rig.b.head), c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.pos[0] + c * p[0] + s * p[2], this.pos[1] + p[1], this.pos[2] - s * p[0] + c * p[2]];
  }

  /** Play an action (ACTIONS) once over the body; resolves when its clips are loaded and it has begun, with its length (s). */
  async startAction(name, { fadeIn = 0.4, fadeOut = 0.5 } = {}) {
    const segs = /^made_/.test(name) ? [[name, 0, Infinity]] : ACTIONS[name]?.[this.armature]; if (!segs) return 0;
    const steps = await Promise.all(segs.map(async ([clip, from = 0, to = Infinity, rate = 1]) => { const c = await this.#load(clip); return { ...c, from, rate, len: (Math.min(to, c.clip.duration) - from) / rate }; }));
    const { tip = 0, hold = 0, back = 1, arc = 0 } = ACTIONS[name] || {}, peak = steps[0].len;
    if (tip) steps.push({ ...steps[0], from: peak, rate: 0, len: hold }, { ...steps[0], from: peak, rate: -back, len: peak / back });
    const total = steps.reduce((a, s) => a + s.len, 0);
    this.action = { name, steps, total, fadeIn, fadeOut, tip, peak, hold, back, arc, t0: performance.now() / 1000 };
    return total;
  }

  /**
   * A clip made seated (the pose tool's chess player: data/pose-clips/chess-*), played once over my body on its seat.
   * made: { clip, ahead: how far before the figure what it was made at has its middle (m) }; centre: that middle, in the world.
   * move (a piece moved; Dave, 21 Dec: "please take a look and use them to improve the chess activity"): { hand, grasp, release
   * (s into the clip), from, to (where the pinch is to be at them, in the world), lift (m, how high over them it is carried) }.
   * The clip was made for one move by one figure: the hand's way is shifted so its pinch is at from and to at those times, on
   * this body, the back bending further where the arm would not reach. Resolves with its length (s), or 0.
   */
  async startSeated({ clip, ahead = 0.5 }, centre, move = null) {
    const c = await this.#load(clip); if (!this.seat || (this.seat.w ?? 1) < 1) return 0;
    const toL = (P) => { const x = P[0] - this.pos[0], z = P[2] - this.pos[2], k = Math.cos(this.yaw), n = Math.sin(this.yaw); return [k * x - n * z, P[1] - this.pos[1], n * x + k * z]; };
    const A = { name: clip, seated: true, steps: [{ ...c, from: 0, rate: 1, len: c.clip.duration }], total: c.clip.duration, fadeIn: 0.4, fadeOut: 0.5, dz: toL(centre)[2] - ahead, move: null };
    if (move) {
      const s = move.hand, was = createPose(this.mesh.skeleton); copyPose(was, this.pose);
      const at = (t) => { resetPose(this.mesh.skeleton, this.pose); sampleClip(c.clip, c.map, t, this.pose); this.rig.shift([0, 0, A.dz]); return this.rig.pinchAt(s); };
      const F = toL(move.from), T = toL(move.to), g = at(move.grasp); if (!g) { copyPose(this.pose, was); return 0; }
      const bg = this.rig.bendToReach(s, F), r = at(move.release), br = this.rig.bendToReach(s, T), mid = at((move.grasp + move.release) / 2);
      copyPose(this.pose, was);
      const off = (a, b) => a.map((v, k) => v - b[k]), dg = off(F, g), dr = off(T, r);
      A.move = { ...move, dg, dr, bg, br, over: Math.hypot(...dg) > 0.02 ? 0.05 : 0, away: Math.hypot(...dr) > 0.02 ? 0.05 : 0, arc: Math.max(0, (move.lift || 0) - (mid[1] - (g[1] + r[1]) / 2)) };
    }
    A.t0 = performance.now() / 1000; this.action = A;
    return A.total;
  }
  /** Leave off a seated look (one with no move) now, eased; resolves when it is over. */
  async endSeated(secs = 0.4) {
    const A = this.action; if (!A?.seated || A.move) return;
    A.total = Math.min(A.total, performance.now() / 1000 - A.t0 + secs); A.fadeOut = secs;
    await new Promise((ok) => setTimeout(ok, secs * 1000 + 30)); if (this.action === A) this.action = null;
  }
  /**
   * While asked for (each frame), seated: the arms as at the start of a seated clip (its hands on the thighs), the body still
   * its own; so a player's hands are not on the board, and are where the clips take them from.
   */
  restSeated(clip) {
    const R = this.restArms ??= { w: 0 };
    if (R.clip !== clip) { R.clip = clip; this.#load(clip).then((c) => { if (R.clip === clip) R.c = c; }).catch(() => {}); }
    R.on = performance.now();
  }
  /** Seated, the hands lying on the lap as it is drawn, cloth and all, w of the way, each finger along it (Dave, 29 Dec: "The seated figures appear to have their hands hovering over their laps
   *  rather than resting on their laps"): the arms were one figure's, and went up and down with everyone's back. */
  #lapHands(w, only = null) {
    const W = this.scratch.world, b = this.rig.b; if (!this.skin || !W) return; const H = this.rig.at(W, b.LThigh), K = this.rig.at(W, b.LCalf); if (Math.abs(K[1] - H[1]) > 0.6 * Math.hypot(K[0] - H[0], K[1] - H[1], K[2] - H[2])) return;   // (not sitting yet)
    const L = this.lap ??= new Lap(this); if (!only) L.update(this.lapDt ?? 0.016); for (const s of only ? [only] : ['L', 'R']) this.rig.handOnLap(s, (x, z) => L.top(x, z), w);
  }
  #restingArms(S, sw, dt) {
    const R = this.restArms; if (!R?.c) return 0;
    R.w = Math.max(0, Math.min(1, R.w + (S && sw >= 1 && performance.now() - R.on < 250 ? 1 : -1) * dt * 2.5)); if (!S || !R.w) return 0;
    const B = this.mesh.skeleton.bones, w = R.w * R.w * (3 - 2 * R.w), arms = this.armBones ??= B.map((_, i) => i).filter((i) => { for (let k = i; k >= 0; k = B[k].parent) if (/[LR] Clavicle$/.test(B[k].name)) return true; return false; });
    this.poseR ||= createPose(this.mesh.skeleton); copyPose(this.poseR, this.pose); this.poseA ||= createPose(this.mesh.skeleton);
    resetPose(this.mesh.skeleton, this.poseA); sampleClip(R.c.clip, R.c.map, 0, this.poseA);
    for (const i of arms) for (const [k, n] of [['quat', 4], ['pos', 3], ['scl', 3]]) for (let j = i * n; j < i * n + n; j++) this.poseR[k][j] = this.poseA[k][j];
    mixPose(this.pose, this.poseR, w); return w;
  }
  /**
   * While asked for (each frame), seated at a table: how I sit waiting (js/table-arms.js): 'lap', 'head' (resting on the left hand) or
   * 'clasp' (the hands interlinked before the chest). at: the middle of what is on the table, at the height of its top; deep: from
   * there to the table's edge before me (m); wide: from there to the sides of what must be kept clear of elbows (a board). From one to another by way of the lap; a move leaves it as its hand comes up.
   */
  waitPose(name, at, deep, wide = 0) { const w = this.waiting ??= { u: 0, name: 'lap', want: 'lap', bend: 0, lap: null }; w.want = name; w.on = performance.now(); w.at = at; w.deep = deep; w.wide = wide; }
  /** Sitting with the hands in the lap, or on the way out of it to nothing else? */
  get lapped() { return !this.waiting || this.waiting.u === 0; }
  /**
   * One finger put to something on the table. o: { hand, total (s), up (s, by when the finger is there), down (s, from when it
   * comes away), tip(t) → where its tip is to be (world), toward: the way it points (world), low: the elbow let hang }. Begins once the hands are in the lap
   * and no clip is playing. Returns { t: seconds since it began, or null, over: true once done or given up }.
   */
  fingerTo(o) { const F = this.finger = { ...o, t: null, over: false, asked: performance.now() / 1000 }; return F; }
  /** Seated at a table (its top at height `top`), cards held in a fan in the right hand, P (world) the point they turn about (js/card-hands.js), asked for each frame. Returns how far up the hand is (0 to 1). */
  fanHand(P, top) { const f = this.fan ??= { u: 0 }; f.P = P; f.top = top; f.on = performance.now(); return f.u; }
  /**
   * The left hand to a card, first finger behind it and thumb on its face, and wherever the card goes. o: { up (s: from the lap to it), down (s: back again), total (s), top (the table's height), edge (a point on
   * its edge before me), at(t) → { P, R, T, N: the card's middle, its right, its top and the way it faces (world), del: which way the fingers point on it, back: how far off it they are (m), open: how far (0 to 1) } }.
   * Returns it, with t: how long since it began, as last drawn, and over; or null when the hand has something else to do.
   */
  pickCard(o) { if (!this.lapped || this.action || this.pick || (this.finger && !this.finger.over)) return null; return (this.pick = { ...o, t0: performance.now() / 1000, t: 0, over: false }); }
  /** Look at a point (world) while seated, asked for each frame, when nothing else has my attention. */
  gazeAt(P) { const g = this.gaze ??= { w: 0 }; g.at = P; g.on = performance.now(); }
  #toLocal(P) { const x = P[0] - this.pos[0], z = P[2] - this.pos[2], c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [c * x - s * z, P[1] - this.pos[1], s * x + c * z]; }
  #gazing(S, sw, move, dt) {
    const g = this.gaze; if (!g) { this.eyesAt = null; return false; }
    const on = S && sw >= 1 && performance.now() - g.on < 700 && !this.action?.seated;
    g.w = Math.max(0, Math.min(1, g.w + (on ? 1 : -1) * dt * 2)); if (!g.w) { this.eyesAt = null; return false; }
    // (the head resting on a hand: it goes a quarter of the way to where it looks, the hand with it, so that the elbow stays about where it was put, and the eyes some of the rest)
    const w8 = this.waiting, rest = w8?.name === 'head' ? w8.u : 0; this.eyesAt = null;
    const w = g.w * g.w * (3 - 2 * g.w); this.poseG ||= createPose(this.mesh.skeleton); copyPose(this.poseG, this.pose);
    const P = this.#toLocal(g.at), B = rest ? this.#toLocal(w8.at) : P;
    this.rig.look(rest ? P.map((v, k) => v + (B[k] - v) * 0.75 * Math.min(1, rest * 2)) : P, dt, 5); if (rest) this.eyesAt = { P, w: w * Math.min(1, rest * 2) };
    if (w < 1) { mixPose(this.poseG, this.pose, w); copyPose(this.pose, this.poseG); }
    if (!on && g.w < 0.02) { g.w = 0; this.rig.lookDir = null; }
    return true;
  }
  /**
   * Eyes of my own (js/eyes.js; Dave, 30 Dec), with no camera to say what they do: on what I look at, before the head is there, or
   * resting here and there. Null where nobody could tell (eyesFar, js/crowd.js).
   */
  #ownEyes(dt, open = this.mouth || (this.kTarget > 0.5 ? 1 : 0)) {
    if (this.eyesFar) return null;
    const E = (this.eyes ??= new LiveEyes()), P = this.eyesAt?.P ?? (this.lookAt ? this.#toLocal(this.lookAt) : this.gaze?.w > 0.5 ? this.#toLocal(this.gaze.at) : null); let at = null, base = [0, 0];
    if (P) {
      const r = this.rig, W = r.fk(), f = r.faceDir(W), l = r.leftDir(W), e = r.facePoint(W), d = P.map((v, k) => v - e[k]), n = Math.hypot(...d) || 1, dot = (a) => (a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / n;
      const up = [f[1] * l[2] - f[2] * l[1], f[2] * l[0] - f[0] * l[2], f[0] * l[1] - f[1] * l[0]], y = Math.atan2(dot(l), dot(f));
      if (Math.abs(y) < 1.4) { at = Math.abs(d[1]) < 0.3 ? 'face' : 'thing'; base = [y, Math.asin(Math.max(-1, Math.min(1, dot(up))))]; }   // (further round: once the head has turned some of the way)
    }
    return E.step(dt, { open, at, base, calm: this.waveAt != null || !!this.lookWins });
  }
  /** The value of each part of a live face, with eyes of my own where the face that came has none (the voice alone moves the mouth): null, as it came. */
  #withEyes(fs, dt) {
    if (!Avatar.liveEyes) return null;
    const now = performance.now(); if (EYES_SENT.some((i) => fs.bs[i] > 0.004)) this.eyesSentAt = now;
    const w = this.eyesW = Math.max(0, Math.min(1, (this.eyesW ?? 1) + (now - (this.eyesSentAt ?? -1e9) > 1500 ? 1 : -1) * dt * 4)); if (!w) return null;
    const e = this.#ownEyes(dt, Math.max(faceValue(fs, 'jawOpen'), faceValue(fs, 'mouthFunnel') * 0.5)); if (!e) return null;
    return (n) => { const v = faceValue(fs, n); return n.startsWith('eye') ? Math.max(v, w * e.value(n)) : v; };
  }
  /** The eyes alone turned to a point: the face's own values for it (as a camera would give them). */
  #eyesTo({ P, w }) {
    const r = this.rig, W = r.fk(), f = r.faceDir(W), l = r.leftDir(W), e = r.facePoint(W), d = P.map((v, k) => v - e[k]), n = Math.hypot(...d) || 1, dot = (a) => (a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / n;
    const up = [f[1] * l[2] - f[2] * l[1], f[2] * l[0] - f[0] * l[2], f[0] * l[1] - f[1] * l[0]], lim = (v) => Math.max(-1, Math.min(1, v)) * w;
    const y = lim(Math.atan2(dot(l), dot(f)) / 0.35), p = lim(Math.asin(dot(up)) / 0.3), U = Math.max(0, p) * 0.75, D = Math.max(0, -p);   // (13 degrees up at most: further, and only the whites show)
    return { eyeLookUpLeft: U, eyeLookUpRight: U, eyeLookDownLeft: D, eyeLookDownRight: D, eyeLookOutLeft: Math.max(0, y), eyeLookInRight: Math.max(0, y), eyeLookInLeft: Math.max(0, -y), eyeLookOutRight: Math.max(0, -y) };
  }
  /** The waiting pose's (or the finger's) part in the body: how far in it is, and the back's bend, before the head is turned. */
  #waitBody(S, sw, move, dt) {
    const w = this.waiting; if (!w) return null;
    const now = performance.now(), sitting = S && sw >= 1, asked = sitting && now - w.on < 700, F = this.finger, mid = this.#toLocal(w.at), T = { top: mid[1], edge: mid[2] - w.deep, x: mid[0], wide: w.wide };
    const save = () => { this.poseW ||= createPose(this.mesh.skeleton); copyPose(this.poseW, this.pose); return () => copyPose(this.pose, this.poseW); };
    if (F && !F.over) {
      if (!asked || (F.t == null && now / 1000 - F.asked > 8)) F.over = true;
      else if (F.t == null && !w.u && !this.action) {
        F.t0 = now / 1000; w.name = 'finger'; const Ps = [0, 0.5, 1].map((k) => this.#toLocal(F.tip(F.up + (F.down - F.up) * k)));
        w.bend = TA.bendToPoint(this.rig, F.hand, Ps, save);
      }
      if (F.t0 != null) { F.t = now / 1000 - F.t0; if (F.t > F.total) F.over = true; }
    }
    const pointing = F && !F.over && F.t0 != null, ease = (u) => u * u * (3 - 2 * u);
    if (pointing) w.u = Math.max(0.001, Math.min(1, F.t / F.up, (F.total - F.t) / (F.total - F.down)));
    else {
      // (a move about to be made: the arms go to its clip's as its hand comes up over the table, before it takes the piece)
      const M = move?.A.move, want = asked && !(F && !F.over) && (!move || (M && w.u === 1 && move.t < M.grasp - 1.05)) ? (M ? w.name : w.want) : 'lap';
      if (!w.u && want !== 'lap') {
        w.name = want; w.sway = { a: 0, side: 0 }; const dir = this.rig.lookDir, g = this.gaze;
        w.bend = TA.bendFor(this.rig, want, T, save, g && (() => { this.rig.lookDir = null; this.rig.look(this.#toLocal(w.at), 1, 1); })); this.rig.lookDir = dir;
        w.cant = w.bend === null; if (w.cant) { w.name = 'clasp'; w.bend = TA.bendFor(this.rig, 'clasp', T, save); }   // (no elbow of this body comes down on this table)
      }
      if (w.name === 'finger' && w.u) w.u = Math.max(0, w.u - dt * 1.4);
      else w.u = Math.max(0, Math.min(1, w.u + ((want === w.name || (want === 'head' && w.name === 'clasp' && w.cant)) && want !== 'lap' ? dt / (w.name === 'clasp' ? 2.6 : 2.1) : -dt / (M ? 0.85 : w.name === 'clasp' ? 2.1 : 1.8))));
    }
    if (!w.u) return null;
    const u = w.u, k = ease(u), W = this.rig.fk(), b = this.rig.b;
    const lap = { L: this.rig.at(W, b.LHand), R: this.rig.at(W, b.RHand) }; this.legs0 ??= this.rig.legsNow(W); if (w.name === 'finger') this.rig.bend(w.bend * k, F.hand); else TA.leanOn(this.rig, w.bend, k);
    return { u, T, lap, name: w.name, F, M: move?.A.move };
  }
  /** Its arms, last: the hands kept where the lap (or a clip) has them, then on their way over the table's edge. */
  #waitArms({ u, T, lap, name, F, M }) {
    const r = this.rig, sk = this.mesh.skeleton, hands = name === 'finger' ? [F.hand] : (name === 'head' ? ['L'] : ['L', 'R']).filter((x) => x !== M?.hand);   // (a hand off to take a piece goes straight there)
    if (name === 'head') {
      const k = u * u * (3 - 2 * u), w = this.waiting; TA.tiltHead(r, k);
      if (u > 0.45 && w.bend?.E) TA.plant(r, w.bend.E, T, w.sway, Math.min(1, (u - 0.45) / 0.45));
    }
    for (const s of ['L', 'R']) { const H = r.at(r.fk(), r.b[`${s}Hand`]); r.shiftHand(s, lap[s].map((v, k) => v - H[k])); }
    const A = (this.poseP ||= [0, 1, 2, 3].map(() => createPose(sk))), [P0, Pb, P1, P2] = A; copyPose(P0, this.pose);
    const part = (a, b) => { const v = Math.max(0, Math.min(1, (u - a) / (b - a))); return v * v * (3 - 2 * v); };
    if (u < 0.6) { TA.over(r, T, hands, false); copyPose(Pb, this.pose); copyPose(this.pose, P0); }
    if (u < 1) { TA.over(r, T, hands, true); copyPose(P1, this.pose); copyPose(this.pose, P0); }
    if (name === 'finger') { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), d = F.toward; TA.point(r, F.hand, this.#toLocal(F.tip(F.t)), [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]], F.low ? T.top : null); }
    else if (name === 'clasp') TA.clasp(r, T, part(0.6, 0.88), part(0.82, 1)); else TA.solve(r, name, T);   // (the fingers go between each other last)
    copyPose(P2, this.pose);
    if (u >= 1) return;                                    // (there)
    copyPose(this.pose, P0); if (u < 0.6) mixPose(this.pose, Pb, part(0, 0.36)); mixPose(this.pose, P1, part(0.24, 0.6)); mixPose(this.pose, P2, name === 'clasp' ? part(0.4, 0.7) : part(0.45, 1));
  }
  /** The seated clip's pose over the seat's, now: { w (its weight), t (into it), A, pinch (its hand's, as the clip has it) } or null. */
  #seatedAction(S, sw) {
    const A = this.action; if (!A?.seated) return null;
    const t = performance.now() / 1000 - A.t0;
    if (!S || sw < 1 || t > A.total) { this.action = null; return null; }
    const u = Math.max(0, Math.min(1, t / A.fadeIn, (A.total - t) / A.fadeOut)), w = u * u * (3 - 2 * u), st = A.steps[0];
    this.poseA ||= createPose(this.mesh.skeleton); resetPose(this.mesh.skeleton, this.poseA);
    sampleClip(st.clip, st.map, Math.min(t, st.clip.duration - 1e-3), this.poseA);
    if (A.move) this.legs0 = this.rig.legsNow();           // (a move's clip leans as it was posed, and its feet went along: they stay where they stood)
    mixPose(this.pose, this.poseA, w); this.rig.shift([0, 0, A.dz * w]);
    const M = A.move, out = { A, t, w, pinch: null };
    if (M) {
      out.pinch = this.rig.pinchAt(M.hand);
      this.rig.bend(moveMix(M, t, M.bg, M.br), M.hand);
    }
    return out;
  }
  /** Its hand brought to where this move's piece is, and is going. */
  #handOnMove({ A, t, pinch }) {
    const M = A.move; if (!M || !pinch) return;
    const hump = (a, b) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return 16 * u * u * (1 - u) * (1 - u); };
    const d = [0, 1, 2].map((k) => moveMix(M, t, M.dg[k], M.dr[k]));
    d[1] += M.over * hump(M.grasp - MOVE_EASE, M.grasp) + M.arc * hump(M.grasp, M.release) + M.away * hump(M.release, M.release + MOVE_EASE);   // (over the pieces on the way)
    const now = this.rig.pinchAt(M.hand); if (moveMix(M, t, 1, 1) > 0) this.rig.shiftHand(M.hand, pinch.map((v, k) => v + d[k] - now[k]));
  }
  /** Where a hand's pinch is in the world, as last drawn. */
  pinchWorld(side) {
    const p = this.rig.pinchAt(side, this.scratch.world); if (!p) return null; const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.pos[0] + c * p[0] + s * p[2], this.pos[1] + p[1], this.pos[2] - s * p[0] + c * p[2]];
  }
  /**
   * What update() just gave with only my arms left, the rest drawn in to a point behind and below my eyes (`eye`, in
   * the world): from my own eyes, leaning
   * over a board, I see my hands at work, not the inside of my head or my chest in the way.
   */
  armsOnly(eye, body = false) {
    const B = this.mesh.skeleton.bones, out = this.skinArms ??= new Float32Array(this.skin.length), r = this.rig;
    const under = (i, ...top) => { for (let k = i; k >= 0; k = B[k].parent) if (top.includes(k)) return true; return false; };
    // (body: all but the chest, neck and head, which leaning over the board would come up into my eyes, so that seated I see my lap, legs and hands, as I would; Dave, 22 Dec: "it looks like my
    // stool is empty")
    const rest = body ? (this.headBones ??= B.map((_, i) => i).filter((i) => under(i, r.b.spine2 >= 0 ? r.b.spine2 : r.b.neck >= 0 ? r.b.neck : r.b.head) && !under(i, r.b.LUpperArm, r.b.RUpperArm)))
      : (this.restBones ??= B.map((_, i) => i).filter((i) => !under(i, r.b.LUpperArm, r.b.RUpperArm)));
    const dx = eye[0] - this.pos[0], dz = eye[2] - this.pos[2], c = Math.cos(this.yaw), s = Math.sin(this.yaw), at = [c * dx - s * dz, eye[1] - this.pos[1] - 0.45, s * dx + c * dz - 0.25]; out.set(this.skin);
    for (const i of rest) { out.fill(0, i * 16, i * 16 + 16); for (let k = 0; k < 3; k++) out[i * 16 + 12 + k] = at[k]; out[i * 16 + 15] = 1; }
    return out;
  }

  /**
   * An action's clip adapted to where its point is now: what the hand holds has its tip brought to the point as the clip
   * ends, by the same shift of the hand over its last part (and back), the elbow and the hand's turn kept as in the clip.
   */
  #tipTo(R, tip0) {
    const A = this.action, at = performance.now() / 1000 - A.t0, s = R.hand, now = this.#tipNow(s); if (!now || !tip0) return;
    if (!A.end) {                                          // (where the clip itself ends; at its very end it would begin again)
      const was = createPose(this.mesh.skeleton), st = A.steps[0]; copyPose(was, this.pose);
      resetPose(this.mesh.skeleton, this.pose); sampleClip(st.clip, st.map, A.peak - 1e-3, this.pose); A.end = this.#tipNow(s); copyPose(this.pose, was);
      if (!A.end) return;
    }
    const dx = R.at[0] - this.pos[0], dz = R.at[2] - this.pos[2], c = Math.cos(this.yaw), n = Math.sin(this.yaw);
    const P = [c * dx - n * dz, R.at[1] - this.pos[1], n * dx + c * dz], t = at <= A.peak ? at : Math.min(A.peak, A.peak - (at - A.peak - A.hold) * A.back);
    const u = Math.max(0, Math.min(1, (t / A.peak - 0.4) / 0.6)), w = u * u * (3 - 2 * u);
    const b = 16 * u * u * (1 - u) * (1 - u) * A.arc;
    if (w > 0) this.rig.shiftHand(s, P.map((v, k) => (v - A.end[k] + tip0[k] - now[k]) * w + (k === 1 ? b : 0)));
  }
  /** The tip of what an action's hand holds (display frame). */
  #tipNow(s) { const F = this.rig.holdAxis(s); return F && F.grip.map((v, k) => v + F.axis[k] * this.action.tip); }

  /**
   * Where a hand holds things, in the world, as last drawn: { pos (the middle of the grip), fwd (along the fingers),
   * up (across the palm, toward the thumb: a held taper's or handle's axis), side,
   * axis (the same from the line of the hand and the palm, as the pose tool has what is held) }; for an activity's held props.
   */
  handFrame(side = 'R') {
    const W = this.scratch.world, r = this.rig, bones = this.mesh.skeleton.bones;
    const find = (s) => (this.fingerBones ||= {})[s] ?? (this.fingerBones[s] = bones.findIndex((b) => b.name.endsWith(s)));
    (this.holdAt ||= {})[side] = performance.now();          // (asked for: the hand closes round what it holds)
    const h = r.at(W, r.b[`${side}Hand`]), fi = find(`${side} Finger2`), ti = find(`${side} Finger0`);
    if (fi < 0 || ti < 0) return null;
    const f = r.at(W, fi), t = r.at(W, ti), sub = (a, b) => a.map((v, k) => v - b[k]);
    const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
    const fwd = norm(sub(f, h)); let up = sub(t, h); const d = up[0] * fwd[0] + up[1] * fwd[1] + up[2] * fwd[2];
    up = norm(up.map((v, k) => v - d * fwd[k]));
    const sd = [fwd[1] * up[2] - fwd[2] * up[1], fwd[2] * up[0] - fwd[0] * up[2], fwd[0] * up[1] - fwd[1] * up[0]];
    // the middle of the grip: the hollow of the fist, 7.8 cm along the hand from the wrist and 2.2 cm in from it
    // toward the palm (inside the curled fingers: measured on the Rocketbox hands, closed)
    const A = r.handAxes(side, W);
    const G = this.gripAt?.s === side && performance.now() - this.gripAt.seen < 120 ? this.gripAt : null, ga = G ? G.a : 0.078, gp = G ? G.p : 0.022;   // (a handle the fingers go round: where #hold has it)
    const grip = A ? h.map((v, k) => v + A.along[k] * ga + A.palm[k] * gp) : h.map((v, k) => v + (f[k] - v) * 0.75 + sd[k] * 0.025);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), rot = (v) => [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
    const p = rot(grip);
    const H = r.holdAxis(side, W);
    return { along: rot(A ? A.along : fwd), axis: rot(H ? H.axis : up), pos: [this.pos[0] + p[0], this.pos[1] + p[1], this.pos[2] + p[2]], fwd: rot(fwd), up: rot(up), side: rot(sd), yaw: this.yaw };
  }

  /** Reach a hand (R or L) to a world point for dur seconds (raised and lowered within it). */
  startReach(at, { hand = 'R', dur = 2.4, shoulder = false, grip = null } = {}) { this.reach = { at: [...at], hand, dur, shoulder, grip, t0: performance.now() / 1000 }; }

  /** Both hands round an upright rope, one above the other, going up and down with it, the back bending as it is drawn low (an activity's "hands":
   *  js/ascript/plain-objects.js; Dave, 26 Dec: "pull the rope after it rises up and starts to descend"). */
  #haul() {
    if (performance.now() - this.hauling.seen > 400) { this.hauling = null; return; }
    const { at, apart, w } = this.hauling.hold(), dx = at[0] - this.pos[0], dz = at[2] - this.pos[2], c = Math.cos(this.yaw), s = Math.sin(this.yaw), P = [c * dx - s * dz, at[1] - this.pos[1], s * dx + c * dz];
    if (w <= 0) return;
    if (P[1] < 1.35) this.rig.lean(Math.min(0.5, (1.35 - P[1]) * 0.75) * w);
    for (const [h, side, up] of [['R', -1, 0.5], ['L', 1, -0.5]]) {
      const y = P[1] + up * apart, a = Math.max(-0.5, Math.min(0.8, (y - 1.25) * 1.2)), along = [-side * 0.25, Math.sin(a), Math.cos(a)], l = Math.hypot(...along), A = along.map((v) => v / l), palm = [-side, 0, 0];
      this.rig.handsAt({ [h]: [P[0] - A[0] * 0.078 + side * 0.022, y - A[1] * 0.078, P[2] - A[2] * 0.078] }, w);
      this.rig.orientHand(h, A, palm, w); this.rig.grip(h, w);
    }
  }

  /** A hand (the right, or `holding.hand`) round the handle of something carried, poured from or drunk from (js/ascript/carry.js); it gives way while the arm reaches out for something. */
  /** While a jug is filled or poured from, and on until its holder walks, turns, sits or puts it down: the feet exactly where they stood as it began, not even swaying with the
   *  clip, the hips lowered as far as straight legs need (Dave, 26 Dec: "the feet should not move as the jug is filled or when the avatar straightens up"). */
  #plantFeet(on, dt, w) {
    let P = this.planted; if (!on && !P) return;
    const legs = this.rig.legsNow(), b = this.rig.b, gone = (P) => !!this.seat || !!this.action || Math.hypot(this.pos[0] - P.pos[0], this.pos[2] - P.pos[2]) > 0.03 || Math.abs(this.yaw - P.yaw) > 0.05;
    if (P && gone(P)) P.w -= dt / 0.25;                    // (off: the feet let go of, quickly)
    if (P && P.w <= 0) P = this.planted = null;
    if (!P) { if (on && !this.seat && !this.action) this.planted = { pos: [...this.pos], yaw: this.yaw, w: 1, at: Object.fromEntries(Object.entries(legs).map(([s, g]) => [s, g.p[2]])) }; return; }
    const u = Math.min(P.w, w), k = u * u * (3 - 2 * u), W = this.rig.fk(); let low = 0;
    for (const [s, g] of Object.entries(legs)) {
      g.to = g.p[2].map((v, i) => v + (P.at[s][i] - v) * k);
      const [S, K, F] = ['Thigh', 'Calf', 'Foot'].map((n) => this.rig.at(W, b[`${s}${n}`])), far = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
      low = Math.max(low, far(S, g.to) - 0.99 * (far(S, K) + far(K, F)));
    }
    if (low > 0) this.rig.shift([0, -Math.min(0.06, low) * k, 0]);
    this.rig.legsBack(legs);
  }
  #hold(dt) {
    let h = this.holding; const was = this.heldIn; if (h && was && was !== h && (was.hand ?? 'R') !== (h.hand ?? 'R') && this.holdW > 0) h = was; else if (h) this.heldIn = h;   // (what one hand had is let go of before the other takes something)
    const K = h?.hand === 'L' ? 'L' : 'R', O = K === 'L' ? 'R' : 'L', X = K === 'L' ? -1 : 1, on = h && h === this.holding && !h.off && performance.now() - h.seen < 400;   // (off: let go of; the hand goes back to what it was doing, eased)
    this.holdW = Math.max(0, Math.min(1, (this.holdW ?? 0) + (on && !this.reach ? 1 : -1) * dt * 2.6)); if (h && !on && !(this.holdW > 0)) { if (h === this.holding) this.holding = null; this.planted = this.heldIn = null; } if (!(this.holdW > 0) || !h) return;
    this.rig.solids = this.#solids(); const w = this.holdW * this.holdW * (3 - 2 * this.holdW), { p, tip, swing = 0, lean, over, watch, open, left, reach, bar } = h.at(this.rig, this);
    const rig = this.rig, unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], seat = bar ? rig.barSeat(K, bar) : null, by = seat ? 1 - (open?.k ?? 0) : 0, sa = 0.078 + (seat ? (seat.a - 0.078) * by : 0), sp = 0.022 + (seat ? (seat.p - 0.022) * by : 0), flat = (P, H, M) => P.map((v, k) => v - H[k] * 0.078 - M[k] * 0.022), wrist = (P, H, M) => P.map((v, k) => v - H[k] * sa - M[k] * sp);   // (a handle lies in the crook of the fingers, not on the palm)
    this.gripAt = { seen: performance.now(), s: K, a: sa, p: sp };
    const idle = this.seat && !this.action ? { at: rig.at(rig.fk(), rig.b[`${O}Hand`]), ...rig.handAxes(O) } : null;   // (the other hand as it lies, before the body leans)
    let across = swing;   // (how far the hand points to the left)
    if (watch?.aside) {   // (over the table to one side: the hand along the arm, not bent back to point ahead)
      const W = this.rig.fk(), S = this.rig.at(W, this.rig.b[`${K}UpperArm`]), a = Math.atan2(p[0] - S[0], Math.max(0.05, p[2] - S[2])); across += (a - across) * watch.w;
    }
    let A, palm; { const c = Math.cos(across), s = Math.sin(across), C = Math.cos(tip), S = Math.sin(tip); A = [s, -S * c, C * c]; palm = [c * X, S * s * X, -C * s * X]; }
    if (reach) {   // (the hand turned to go in through the handle's loop, a hand's length short of it at first; and straight again as it closes)
      const c = Math.max(-1, Math.min(1, dot(A, reach.t))), turn = Math.min(0.7, Math.acos(c) * 0.5) * (1 - reach.g) * (A[2] * reach.t[0] - A[0] * reach.t[2] >= 0 ? 1 : -1), C = Math.cos(turn), S = Math.sin(turn), ry = ([x, y, z]) => [C * x + S * z, y, -S * x + C * z];
      A = ry(A); palm = ry(palm); const back = (0.1 * (1 - reach.e) + (bar ? 0.03 * reach.e * (1 - reach.g) : 0)) * (reach.k ?? 1);   // (and a little short of it till it closes: its fingertips clear of the jug)
      for (let k = 0; k < 3; k++) p[k] -= A[k] * back;
      this.fingersR = { seen: performance.now(), s: K, g: reach.g, w };
    }
    if (open) { A = unit(A.map((v, i) => v + (open.A[i] - v) * open.k)); palm = unit(palm.map((v, i) => v + (open.M[i] - v) * open.k)); const d = dot(palm, A); palm = unit(palm.map((v, i) => v - A[i] * d)); }   // (round the side of a jug, not on its handle: js/ascript/carry.js turning)
    if (lean && !this.action) this.rig.lean(lean * w); if (over) { p[1] += 0.14 * (1 - w); p[2] -= 0.12 * (1 - w); }
    // (the hand gives a little on the handle, toward the way the forearm comes; the rest the elbow's swing, then the knees and the waist make up, so that the wrist never bends past what one can)
    const give = (P, s = K, A0 = A, M0 = palm) => { const wr = s === K ? wrist : flat; let H = A0, M = M0, o; for (let n = 0; n < 2; n++) { o = rig.armFor(s, wr(P, H, M), A0, M0); const k = Math.min(open ? 0.6 : 0.38 + (reach ? 0.15 * (1 - reach.g) : 0), o.off * 0.5) / Math.max(o.off, 1e-3); H = unit(A0.map((v, i) => v + (o.f[i] - v) * k)); const d = dot(M0, H); M = unit(M0.map((v, i) => v - H[i] * d)); } return { ...o, A: H, M, T: wr(P, H, M) }; };
    const both = !left || !watch ? 0 : open ? open.both : left.w;    // (how far the lean goes by both hands)
    if (watch?.aside && this.seat && !(this.riseU > 0) && !this.action) {   // (forward on the bench first, so that the back has less to do: in Dave's clip of 29 Dec her hips come 13 cm on as she leans to the jug)
      const W = rig.fk(), at = (n) => rig.at(W, rig.b[n]), gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), short = (s, T) => gap(T, at(`${s}UpperArm`)) - 0.95 * (gap(at(`${s}UpperArm`), at(`${s}Forearm`)) + gap(at(`${s}Forearm`), at(`${s}Hand`)));
      const need = Math.max(0, short(K, wrist(p, A, palm)), left ? left.w * short(O, flat(left.p, left.A, left.M)) : 0), on = 0.11 * Math.min(1, need / 0.16) * w * watch.w; if (on > 1e-3) { const legs = rig.legsNow(); rig.shift([0, 0, on]); rig.legsBack(legs); }
    }
    const cap = watch?.aside ? w * watch.w : 1;            // (over a table: the back goes down with the hand, not before it)
    if (left && watch) this.leanBoth = rig.bendBoth({ [K]: [wrist(p, A, palm), 1], [O]: [flat(left.p, left.A, left.M), left.w] }, watch.at, cap * both, (this.leanBoth ?? 0) * Math.min(1, both * 1.5)) * Math.exp(-dt * 0.1); else this.leanBoth = 0;   // (leaning steadily, not up and down with each fresh hold)
    if (watch) {
      rig.bendToHand(K, wrist(p, A, palm), watch.more * watch.w * w, left && open ? cap * (1 - open.k) : cap, !!watch.aside);
      if (watch.end && !this.seat && !this.action) rig.stoopFor(K, give(watch.end), 0.5, watch.w * w);   // (end: where the handle is going: down to it and up again in one movement each)
      rig.faceTo(watch.at, watch.w * w);
    }
    this.#plantFeet(!!watch, dt, this.holdW);
    if (left && watch) rig.bendBoth({ [K]: [wrist(p, A, palm), 1], [O]: [flat(left.p, left.A, left.M), left.w] }, watch.at, cap * both);
    if (watch?.aside && !(open?.k > 0)) rig.bendToHand(K, wrist(p, A, palm), 0, cap, true);   // (what the feet took back)
    const g = give(p), u = this.elbow?.s === K && performance.now() - this.elbow.seen < 300 ? 1 - Math.exp(-dt * 9) : 1; this.elbow = { seen: performance.now(), s: K, pole: unit(g.pole.map((v, i) => v * u + (this.elbow?.pole[i] ?? 0) * (1 - u))) };   // (the elbow swings, never jumps)
    rig.handsAt({ [K]: g.T }, w, { [K]: this.elbow.pole }); rig.orientHand(K, g.A, g.M, w); rig.turnForearm(K, g.roll * 0.5 * w); if (seat) { const g = reach ? reach.g : 1, H = rig.handAxes(K), Q = rig.at(rig.fk(), rig.b[`${K}Hand`]); rig.openHand(K, w); rig.grip(K, 0.05 * (1 - g) * w); const at = Q.map((v, k) => v + H.along[k] * sa + H.palm[k] * sp), up = [0, Math.cos(tip), Math.sin(tip)]; rig.wrapBar(K, at, up, bar, w * (g + 0.4 * (1 - g) * (reach ? Math.max(0, reach.e * 2.5 - 1.5) : 1))); rig.thumbRound(K, at, up, bar, w * g); if (open) rig.flatThumb(K, open.k * w); }
    else rig.thumbOver(K, w * (reach ? reach.g : 1));
    // (it stays there: Dave, 29 Dec: "The alewife occasionally pushes her left hand through her lap". It went down with the shoulder as they leaned to their mug)
    if (idle?.along) { const H = rig.at(rig.fk(), rig.b[`${O}Hand`]), d = idle.at.map((v, k) => v - H[k]); if (Math.hypot(...d) > 1e-4) { rig.shiftHand(O, d); rig.orientHand(O, idle.along, idle.palm); if (this.restK > 0) this.#lapHands(this.restK, O); } }
    if (left) this.#otherToo(O, left, w * left.w, give, flat, dt);
    rig.overEdge(O, dt, Math.min(1, w * 3)); if (this.seat) rig.overEdge(K, dt, Math.min(1, w * 3), !on); for (const s of ['L', 'R']) rig.clearElbow(s, dt);
  }

  /** Their body as rounded rods, in the world: [[from, to, how thick], ...], as last drawn; null: not drawn yet. */
  limbs() {
    const W = this.scratch?.world, r = this.rig, b = r?.b; if (!W || !this.pos || b.neck < 0) return null; const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const at = (n) => { const q = r.at(W, b[n]); return [this.pos[0] + c * q[0] + s * q[2], this.pos[1] + q[1], this.pos[2] - s * q[0] + c * q[2]]; }, mix = (p, q, u) => p.map((v, k) => v + (q[k] - v) * u);
    const P = at('pelvis'), N = at('neck'), H = at('head'), top = H.map((v, k) => v + (H[k] - N[k]) * 0.9), out = [[P, mix(P, N, 0.75), 0.13], [N, top, 0.095]], S = {};
    for (const h of ['L', 'R']) { const U = (S[h] = at(`${h}UpperArm`)), E = at(`${h}Forearm`), G = at(`${h}Hand`), T = at(`${h}Thigh`); out.push([U, T, 0.09], [U, E, 0.055], [E, mix(E, G, 1.35), 0.045], [T, at(`${h}Calf`), 0.09]); }
    out.push([S.L, S.R, 0.08]); return out;
  }
  /** How far any of these points (its own frame) is into something or someone (m; less than 0: clear). */
  into(points) { let most = -1; for (const f of this.rig.solids ?? []) for (const p of points) { const d = f(p); if (d > most) most = d; } return most; }
  /** What the body must keep out of as it leans: the table before the seat, and those an activity says are by (this.tables: { size, toL }); each (p) => how far a point of this frame is into it, m. */
  #solids() {
    const T = this.seat?.table, out = []; if (T) out.push((p) => Math.min(T[1] + 0.01 - p[1], p[2] - (T[2] - 0.1)));
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), [x, y, z] = this.pos;
    for (const t of this.tables ?? []) out.push((p) => { const q = t.toL([x + c * p[0] + s * p[2], y + p[1], z - s * p[0] + c * p[2]]); return Math.min(-q[1], t.size[0] / 2 - Math.abs(q[0]), t.size[1] / 2 - Math.abs(q[2])); });
    // (and whoever is by them: this.beside, a list of avatars, as they are now)
    for (const o of this.beside ?? []) {
      if (o === this || Math.hypot(o.pos[0] - x, o.pos[2] - z) > 1.3) continue; const B = o.limbs(); if (!B) continue;
      const loc = (q) => { const dx = q[0] - x, dz = q[2] - z; return [c * dx - s * dz, q[1] - y, s * dx + c * dz]; }, L = B.map(([a, b, r]) => { const A = loc(a), D = loc(b).map((v, k) => v - A[k]); return [A, D, r, D[0] * D[0] + D[1] * D[1] + D[2] * D[2] || 1e-9]; }), mid = loc(B[0][1]);
      out.push((p) => {
        if (Math.abs(p[0] - mid[0]) > 0.75 || Math.abs(p[2] - mid[2]) > 0.75) return -1; let most = -1;
        for (const [A, D, r, l] of L) { const ax = p[0] - A[0], ay = p[1] - A[1], az = p[2] - A[2], t = Math.max(0, Math.min(1, (ax * D[0] + ay * D[1] + az * D[2]) / l)), d = r - Math.hypot(ax - D[0] * t, ay - D[1] * t, az - D[2] * t); if (d > most) most = d; }
        return most;
      });
    }
    return out;
  }

  /** The other hand (s) at the other side of what the first one is at (a jug turned on the table), w of the way. */
  #otherToo(s, { p, A, M }, w, give, wrist, dt) {
    this.flatL = { seen: performance.now(), s, w }; if (w <= 0) return; const rig = this.rig, P = this.seat ? [p[0], p[1] + 0.14 * (1 - w), p[2] - 0.12 * (1 - w)] : p;   // (over the table's edge, not up through it)
    // (only where the arm gets to, leaning as far as the table lets the body: else the other hand turns it by itself)
    const W0 = rig.fk(), at0 = (n) => rig.at(W0, rig.b[n]), gap = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), need = gap(wrist(P, A, M), at0(`${s}UpperArm`)) - gap(at0(`${s}UpperArm`), at0(`${s}Forearm`)) - gap(at0(`${s}Forearm`), at0(`${s}Hand`));
    const can = Math.max(0, Math.min(1, -need / 0.015)), old = this.elbowL && performance.now() - this.elbowL.seen < 300 ? this.canL ?? 0 : 0; this.canL = old + Math.max(-dt * 3, Math.min(dt * 3, can - old)); w *= this.canL;
    const g = give(P, s, A, M), was = this.elbowL && performance.now() - this.elbowL.seen < 300 ? this.elbowL.pole : g.pole, u = 1 - Math.exp(-dt * 9), pole = was.map((v, i) => v + (g.pole[i] - v) * u); this.elbowL = { seen: performance.now(), pole };
    rig.handsAt({ [s]: g.T }, w, { [s]: pole }); rig.orientHand(s, g.A, g.M, w); rig.turnForearm(s, g.roll * 0.5 * w);
  }

  /** Placement: feet at pos, facing yaw (radians, 0 = +z). */
  get matrix() { return composeTRS(this.pos, [0, Math.sin(this.yaw / 2), 0, Math.cos(this.yaw / 2)], [1, 1, 1]); }
}
