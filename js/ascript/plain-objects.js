// An activity's things described as plain data (objects.json) in place of a JavaScript module (Dave, 26 Dec 2026: "providing a detailed
// recipe for creating new activity packages"): the kinds and clips as js/ascript/package.js has them, and each thing with its place, its
// named points, what can be tapped and what it looks like, made of simple shapes or glTF models. Data can't do anything but be shown, so
// a package without JavaScript is one a reviewer can read through. How to write it: docs/activity-guide.md.
//
//   problems(data, manifest)     → [text]   what is wrong with it, for the checker (tools/check-activity.mjs) and before it is loaded
//   objectsOf(data, models)      → { kinds, clips, layout, props, draw, card, status }   as an objects.js exports
//   loadObjects(manifest, base)  → either, by the file the manifest names

import { Mesh, primitive, place, inFist, hex, PATTERN, HIDDEN, multiply } from '../activities/props.js';
import { composeTRS } from '../mat4.js';
import { MADE } from '../activity-sound.js';
import { doing, flowing, tipOf, underTap, handleAt, handleWay, heldMatrix, heldTurn, onWay, putDown, LIFT, SIP } from './carry.js';
import { wide } from './passing.js';

/** Seated with the hands on the thighs: the start of this clip (js/avatar.js restSeated). */
const LAP = 'made_chess-study-the-board';
const LOOKS = { plain: PATTERN.plain, wood: PATTERN.wood, stone: PATTERN.stone, fabric: PATTERN.fabric, fire: PATTERN.fire };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v), isVec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(isNum);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** What each shape needs, and what else it may have. */
const SHAPES = {
  box: { need: { from: isVec, to: isVec }, may: {} },
  cylinder: { need: { at: isVec, radius: (v) => v > 0, height: (v) => v > 0 }, may: { sides: (v) => Number.isInteger(v) && v >= 3 && v <= 48, open: (v) => v > 0 && v < 1 } },
  turned: { need: { at: isVec, profile: (v) => Array.isArray(v) && v.length > 1 && v.length <= 24 && v.every((q) => isVec(q, 2) && q[0] >= 0) && v.every((q, i) => !i || q[1] >= v[i - 1][1]) }, may: { sides: (v) => Number.isInteger(v) && v >= 3 && v <= 48, open: (v) => v > 0 && v < 1 } },
  flame: { need: { at: isVec, width: (v) => v > 0, height: (v) => v > 0 }, may: {} }
};
const COMMON = { shape: 1, model: 1, colour: 1, look: 1, shown: 1, swing: 1, slide: 1, level: 1 };
const condOf = (s) => { const m = /^(not )?(?:([\w-]+)\.)?([a-z][\w-]*)(?: is (\d+))?$/.exec(s ?? ''); return m && { not: !!m[1], thing: m[2] || null, prop: m[3], is: m[4] === undefined ? null : +m[4] }; };

export function problems(data, manifest) {
  const out = [], bad = (t) => out.push(t);
  if (!isObj(data)) return ['it is not a JSON object'];
  const extra = (o, allowed, where) => { for (const k of Object.keys(o)) if (!allowed.includes(k) && k !== 'about') bad(`${where}: "${k}" isn't known here (known: ${allowed.join(', ')})`); };
  extra(data, ['kinds', 'clips', 'things', 'tables', 'figures', 'status'], 'objects.json');
  if (!isObj(data.kinds) || !Object.keys(data.kinds).length) return [...out, '"kinds" must say what kinds of thing there are, e.g. { "lantern": { "count": "one" } }'];
  if (!Array.isArray(data.things) || !data.things.length) return [...out, '"things" must list the things, at least one'];
  for (const [k, K] of Object.entries(data.kinds)) {
    if (!isObj(K)) { bad(`kinds.${k} must be an object`); continue; }
    extra(K, ['count', 'plural', 'props', 'points', 'events'], `kinds.${k}`);
    if (!['one', 'many'].includes(K.count)) bad(`kinds.${k}: "count" must be "one" or "many"`);
    if (K.props?.away && (data.things || []).some((t) => t?.kind === k && t.held)) bad(`kinds.${k}.props.away: a thing with "held" has "away" by itself (it is not at its own place)`);
    if (K.props?.taken && (data.things || []).some((t) => t?.kind === k && t.held)) bad(`kinds.${k}.props.taken: a thing with "held" has "taken" by itself (someone has it in their hand)`);
    for (const [p, P] of Object.entries(K.props || {})) {
      if (!P?.type) bad(`kinds.${k}.props.${p} has no "type" (yes/no, number, text, or a kind)`);
      else if (!P.fixed && !['everyone', 'holder', 'page'].includes(P.seen)) bad(`kinds.${k}.props.${p}: "seen" must be everyone, holder or page: who sees it change`);
      if (P?.type === 'yes/no' && !P.fixed && typeof P.start !== 'boolean') bad(`kinds.${k}.props.${p}: "start" must be true or false`);
    }
  }
  const carriedKind = (kind) => data.things.some((t) => t?.kind === kind && t.held), ids = new Map();
  const hasProp = (kind, p) => p in (data.kinds[kind]?.props || {}), isNumber = (kind, p) => data.kinds[kind]?.props?.[p]?.type === 'number';
  for (const t of data.things) if (isObj(t)) { if (ids.has(t.id)) bad(`two things have the id "${t.id}"`); ids.set(t.id, t); }
  const cond = (s, t, where) => {
    if (Array.isArray(s) && s.length) { s.forEach((q) => cond(q, t, where)); return; }   // (all of them)
    const c = condOf(s), of = c?.thing ? ids.get(c.thing) : t;
    if (!c) bad(`${where}: "${s}" should be a yes/no property, as "lit", "not lit" or "lantern.lit", or a number that is just so many, as "jug.ale is 4"`);
    else if (!of) bad(`${where}: there is no thing "${c.thing ?? ''}" for "${s}"`);
    else if (['taken', 'mine', 'away'].includes(c.prop) && carriedKind(of.kind)) return;
    else if (!hasProp(of.kind, c.prop)) bad(`${where}: a ${of.kind} has no property "${c.prop}"`);
    else if (!['yes/no', 'number'].includes(data.kinds[of.kind].props[c.prop].type)) bad(`${where}: "${c.prop}" is neither a yes/no property nor a number (which is so when it is more than 0)`);
  };
  const lines = (list, t, where, more = []) => {
    if (!Array.isArray(list)) { bad(`${where} must be a list of { "when", "say" }`); return; }
    list.forEach((l, i) => { if (!isObj(l) || typeof l.say !== 'string') { bad(`${where}[${i}] has no "say"`); return; } extra(l, ['when', 'say', ...more], `${where}[${i}]`); if (l.when !== undefined) cond(l.when, t, `${where}[${i}]`); });
  };
  if (data.tables !== undefined && !Array.isArray(data.tables)) bad('"tables" must be a list');
  else (data.tables || []).forEach((T, i) => {
    const a = `tables[${i}]`; if (!isObj(T)) { bad(`${a} must be an object`); return; } extra(T, ['place', 'size', 'keep'], a);
    if (!isVec(manifest.scenery?.[T.place]?.at)) bad(`${a}: "place" must name an entry of the manifest's "scenery" with "at": [x, y, z], the middle of the table's top`);
    if (!isVec(T.size, 2) || !T.size.every((v) => v > 0)) bad(`${a}: "size" is [width, depth] in metres`);
    if (T.keep !== undefined && !(Array.isArray(T.keep) && T.keep.every((k) => isVec(k)))) bad(`${a}: "keep" lists what else stands on it, each [x, z, radius] from its middle`);
  });
  for (const [i, t] of data.things.entries()) {
    const w = `things[${i}]${t?.id ? ` (${t.id})` : ''}`;
    if (!isObj(t)) { bad(`${w} must be an object`); continue; }
    extra(t, ['id', 'kind', 'name', 'place', 'centre', 'points', 'fixed', 'tap', 'held', 'parts', 'sounds', 'hands', 'card'], w);
    if (!/^[a-z][\w-]*$/.test(t.id ?? '')) bad(`${w}: "id" must be lower case letters, digits and hyphens`);
    if (!data.kinds[t.kind]) { bad(`${w}: there is no kind "${t.kind}"`); continue; }
    const S = manifest.scenery?.[t.place];
    if (!S) bad(`${w}: "place" must name an entry of the manifest's "scenery" (${Object.keys(manifest.scenery || {}).join(', ') || 'it has none'})`);
    else if (!isVec(S.at, 2) && !isVec(S.at, 3)) bad(`${w}: scenery.${t.place} has no "at": [x, z] or [x, y, z]`);
    if (t.centre !== undefined && !isVec(t.centre)) bad(`${w}: "centre" must be [x, y, z]`);
    const pts = data.kinds[t.kind].points || [];
    for (const p of pts) if (!isVec(t.points?.[p])) bad(`${w}: a ${t.kind} has the point "${p}", so this one needs "points": { "${p}": [x, y, z] }`);
    for (const p of Object.keys(t.points || {})) if (!pts.includes(p)) bad(`${w}: the point "${p}" isn't listed in kinds.${t.kind}.points`);
    if (t.tap) { extra(t.tap, ['r', 'near', 'at', 'label', 'verb', 'fine'], `${w}.tap`); if (!(t.tap.r > 0)) bad(`${w}.tap: "r" must be how far round it a tap counts, in metres`); if (!t.tap.label) bad(`${w}.tap: "label" must say what it is`); }
    (t.parts || []).forEach((p, j) => {
      const at = `${w}.parts[${j}]`; if (!isObj(p)) { bad(`${at} must be an object`); return; }
      if (!!p.model === !!p.shape) { bad(`${at} needs either a "shape" or a "model"`); return; }
      if (p.shown !== undefined) cond(p.shown, t, at);
      if (p.level !== undefined) {
        const q = p.level, a = `${at}.level`; if (!isObj(q)) bad(`${a} must be an object`);
        else { extra(q, ['of', 'full', 'by', 'seconds'], a); if (!isNumber(t.kind, q.of)) bad(`${a}: "of" must name a number property of a ${t.kind}: how much is in it`); if (!(q.full > 0)) bad(`${a}: "full" is the number when it is full`); if (!isVec(q.by)) bad(`${a}: "by" is [x, y, z], how far the surface rises from empty to full`); if (q.seconds !== undefined && !(q.seconds > 0)) bad(`${a}: "seconds" is how long it takes from empty to full`); }
      }
      for (const m of ['swing', 'slide']) if (p[m] !== undefined) {
        const q = p[m], a = `${at}.${m}`; if (!isObj(q)) { bad(`${a} must be an object`); continue; }
        extra(q, m === 'swing' ? ['while', 'about', 'axis', 'degrees', 'seconds', 'grows'] : ['while', 'by', 'seconds', 'grows'], a);
        if (q.while === undefined) bad(`${a}: "while" must name the yes/no property it moves for`); else cond(q.while, t, a);
        if (!(q.seconds >= 0.2)) bad(`${a}: "seconds" there and back, at least 0.2`);
        if (q.grows !== undefined && !(q.grows > 0)) bad(`${a}: "grows" is how many seconds it takes to reach its full swing`);
        if (m === 'slide' && !isVec(q.by)) bad(`${a}: "by" must be [x, y, z], how far it goes`);
        if (m === 'swing') { if (!isVec(q.about)) bad(`${a}: "about" must be [x, y, z], the point it hangs from`); if (!['x', 'y', 'z'].includes(q.axis)) bad(`${a}: "axis" must be x, y or z`); if (!isNum(q.degrees)) bad(`${a}: "degrees" must be how far it swings each way`); }
      }
      if (p.model) { extra(p, ['model', 'at', 'yaw', 'scale', 'shown', 'swing', 'slide', 'level'], at); if (!/^[\w-]+\.glb$/.test(p.model)) bad(`${at}: a model is a .glb file in the package's own folder`); if (p.at !== undefined && !isVec(p.at)) bad(`${at}: "at" must be [x, y, z]`); if (p.scale !== undefined && !(p.scale > 0)) bad(`${at}: "scale" must be a number above 0`); return; }
      const Sh = SHAPES[p.shape]; if (!Sh) { bad(`${at}: there is no shape "${p.shape}" (${Object.keys(SHAPES).join(', ')})`); return; }
      for (const [k, ok] of Object.entries(Sh.need)) if (!ok(p[k])) bad(`${at}: a ${p.shape} needs "${k}"${ok === isVec ? ' as [x, y, z]' : k === 'profile' ? ', a list of [radius, height] from its foot up' : ', a number of metres above 0'}`);
      for (const k of Object.keys(p)) if (!COMMON[k] && !Sh.need[k] && !Sh.may[k]) bad(`${at}: a ${p.shape} has no "${k}"`); else if (Sh.may[k] && !Sh.may[k](p[k])) bad(`${at}: "${k}" is out of range`);
      if (p.look !== undefined && !(p.look in LOOKS)) bad(`${at}: there is no look "${p.look}" (${Object.keys(LOOKS).join(', ')})`);
      if (p.shape !== 'flame' && !/^#[0-9a-f]{6}$/i.test(p.colour ?? '')) bad(`${at}: "colour" must be as "#8b5a2b"`);
    });
    if (t.held !== undefined) {
      const h = t.held, a = `${w}.held`;
      if (!isObj(h)) bad(`${a} must be an object`);
      else {
        if (h.bar !== undefined && !(isNum(h.bar) && h.bar >= 0.004 && h.bar <= 0.02 && isVec(h.at))) bad(`${a}: "bar" is half the thickness of its handle, 0.004 to 0.02 m, and goes with "at", the middle of the bar`);
        extra(h, ['at', 'bar', 'grip', 'pours', 'sips', 'stands', 'asks'], a);
        if (h.asks !== undefined) { if (typeof h.asks !== 'string' || !h.asks) bad(`${a}: "asks" is the words on the button of someone at the table who would like it, as "Ask for the jug"`); if (!h.stands) bad(`${a}: "asks" needs "stands" too: it is passed along a table`); if (!data.things.some((o) => o?.held?.sips?.of)) bad(`${a}: "asks" is for those whose cup is nearly empty: a thing with "held": { "sips": { "of" } }`); }
        if (h.stands !== undefined) { if (typeof h.stands !== 'string' || !h.stands) bad(`${a}: "stands" is the words on the button that sets it down on a table, as "Set the jug down"`); if (!isVec(h.at)) bad(`${a}: to be set down, it needs "at"`); if (h.sips) bad(`${a}: a cup that is sipped from is put down by itself between sips; leave out "stands"`); if (!Array.isArray(data.tables) || !data.tables.length) bad(`${a}: "stands" needs "tables": where it can be set down`); }
        if (h.at === undefined && !(h.grip >= 0)) bad(`${a}: "at" is [x, y, z], the point of it the hand holds (its handle); or "grip", how far up a stick`);
        if (h.at !== undefined && !isVec(h.at)) bad(`${a}: "at" must be [x, y, z], the point of it the hand holds`);
        if (h.pours !== undefined) { if (!isObj(h.pours) || !isVec(h.pours.from) || !/^#[0-9a-f]{6}$/i.test(h.pours.colour ?? '')) bad(`${a}.pours needs "from": [x, y, z], its lip, on its front (+z), and a "colour"`); else extra(h.pours, ['from', 'colour'], `${a}.pours`); if (!isVec(h.at)) bad(`${a}: to pour, it needs "at"`); }
        if (h.sips !== undefined) { const q = h.sips; if (!isObj(q) || !isVec(q.from) || !(q.every >= 8)) bad(`${a}.sips needs "from": [x, y, z], the edge drunk from, on its near side (-z), and "every", about how many seconds from one sip to the next, at least 8`); else { extra(q, ['from', 'every', 'of'], `${a}.sips`); if (q.of !== undefined && !isNumber(t.kind, q.of)) bad(`${a}.sips: "of" must name a number property of a ${t.kind}: each sip takes 1 from it`); } if (!isVec(h.at)) bad(`${a}: to drink from it, it needs "at"`); }
      }
    }
    if (t.hands !== undefined) {
      const h = t.hands, a = `${w}.hands`;
      if (!isObj(h)) bad(`${a} must be an object`);
      else {
        extra(h, ['while', 'at', 'apart', 'by', 'seconds', 'grows', 'watch'], a);
        if (h.while === undefined) bad(`${a}: "while" must name the yes/no property it lasts for: whoever set it is who holds on`); else cond(h.while, t, a);
        if (!isVec(t.points?.[h.at])) bad(`${a}: "at" must name a point of the thing, where the hands take hold`);
        if (h.by !== undefined && (!isVec(h.by) || !(h.seconds >= 0.2))) bad(`${a}: "by" is [x, y, z], how far the hands go with it, and needs "seconds" there and back, as a part's "slide"`);
        if (h.watch !== undefined && !isVec(h.watch)) bad(`${a}: "watch" is [x, y, z], from where they see themselves do it`);
      }
    }
    if (t.sounds !== undefined && !Array.isArray(t.sounds)) bad(`${w}: "sounds" must be a list`);
    else (t.sounds || []).forEach((s, j) => {
      const at = `${w}.sounds[${j}]`; if (!isObj(s)) { bad(`${at} must be an object`); return; }
      extra(s, ['when', 'make', 'file', 'pitch', 'after', 'every', 'level', 'reach'], at);
      if (s.when === undefined) bad(`${at}: "when" must name the yes/no property it is heard for`); else cond(s.when, t, at);
      if (!!s.make === !!s.file) bad(`${at} needs either "make" (${MADE.join(', ')}) or "file"`);
      else if (s.make && !MADE.includes(s.make)) bad(`${at}: there is no sound "${s.make}" (${MADE.join(', ')}): others are .mp3 files, as "file"`);
      else if (s.file && !/^[\w-]+\.mp3$/.test(s.file)) bad(`${at}: a sound is an .mp3 file in the package's own folder`);
      if (s.every !== undefined && !(s.every >= 0.5)) bad(`${at}: "every" is seconds between one and the next, at least 0.5`);
      if (s.after !== undefined && !(s.after >= 0)) bad(`${at}: "after" is seconds before the first`);
      if (s.level !== undefined && !(s.level > 0 && s.level <= 1)) bad(`${at}: "level" is above 0 and at most 1`);
      if (s.reach !== undefined && !(s.reach > 0 && s.reach <= 2000)) bad(`${at}: "reach" is how far off it is heard, at most 2000 m`);
      if (s.pitch !== undefined && !(s.pitch >= 100 && s.pitch <= 2000)) bad(`${at}: "pitch" is 100 to 2000 Hz`);
    });
    if (t.card) lines(t.card, t, `${w}.card`, ['verb']);
  }
  for (const [k, K] of Object.entries(data.kinds)) { const n = data.things.filter((t) => t?.kind === k).length; if (K?.count === 'one' && n !== 1) bad(`there is said to be one ${k}, but "things" has ${n}`); }
  for (const [c, C] of Object.entries(data.clips || {})) {
    if (!Array.isArray(C?.variants) || !C.variants.length) { bad(`clips.${c} needs "variants": where one stands and which way one faces`); continue; }
    C.variants.forEach((v, i) => { if (v.view !== undefined && !(v.view === 'side' && !v.use) && !(v.view === 'own' && v.use)) bad(`clips.${c}.variants[${i}]: "view" is "side" (from beside the visitor), or "own" for a "pour" or a "fill" seen from their own eyes`); if (v.use !== undefined && !['pour', 'fill'].includes(v.use)) bad(`clips.${c}.variants[${i}]: "use" is "pour" or "fill", with what is in the hand`); if (v.use && !data.things.some((t) => t?.held?.pours)) bad(`clips.${c}.variants[${i}]: nothing here has "held" with "pours" to ${v.use}`); for (const k of ['stand', 'face']) if (!isVec(v[k], 2)) bad(`clips.${c}.variants[${i}]: "${k}" must be [x, z] from the point it is played at`); });
    for (const [m, at] of Object.entries(C.markers || {})) if (at !== 'reach' && !(at >= 0)) bad(`clips.${c}.markers.${m} must be "reach" (as the hand arrives) or a time in seconds`);
  }
  if (data.figures !== undefined) {
    const G = data.figures, seen = new Set();
    if (!isObj(G) || !Array.isArray(G.who) || !G.who.length) bad('"figures" needs "who": a list of made-up people');
    else {
      extra(G, ['within', 'who'], 'figures'); if (G.within !== undefined && !(G.within > 0)) bad('figures: "within" is how near a visitor must be, in metres, to count as come'); if (G.who.length > 8) bad(`figures: ${G.who.length} people: at most 8, each costs every visitor as much as another visitor does`);
      G.who.forEach((f, i) => {
        const a = `figures.who[${i}]`; if (!isObj(f)) { bad(`${a} must be an object`); return; } extra(f, ['id', 'body', 'place', 'seat', 'holds', 'with'], a);
        if (!/^[a-z][\w-]*$/.test(f.id ?? '') || seen.has(f.id)) bad(`${a}: "id" must be a name of its own, lower case letters, digits and hyphens`); seen.add(f.id);
        if (!manifest.scenery?.[f.place]?.at) bad(`${a}: "place" must name an entry of the manifest's "scenery" with "at"`);
        if (f.seat !== undefined && typeof f.seat !== 'boolean') bad(`${a}: "seat" is true to sit on the stool or chair at that place`);
        if (f.with !== undefined && !G.who.some((o) => o?.id === f.with)) bad(`${a}: "with" must name another of the figures, whom it looks at`);
        if (f.holds !== undefined) { const t = ids.get(f.holds); if (!t?.held?.at) bad(`${a}: "holds" must name a thing with "held": { "at" }`); else if (t.tap) bad(`${a}: ${f.holds} is this figure's own, so it can't also have a "tap"`); }
      });
    }
  }
  if (data.status) lines(data.status, null, 'status');
  return out;
}

const vec = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
/** A cup, jug or tub: a cylinder open at the top, its wall and floor `open` thick, so that what is in it shows. */
function vessel(m, p, c) {
  const [x, y, z] = p.at, n = p.sides || 16, R = p.radius, r = Math.max(R * 0.3, R - p.open), top = y + p.height, floor = Math.min(top, y + p.open), dark = c.map((v) => v * 0.6), q = (a, rad, h) => [x + rad * Math.cos(a), h, z + rad * Math.sin(a)];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n, b = (2 * Math.PI * (k + 1)) / n;
    m.quad(q(b, R, y), q(a, R, y), q(a, R, top), q(b, R, top), c); m.quad(q(a, r, floor), q(b, r, floor), q(b, r, top), q(a, r, top), dark); m.quad(q(b, R, top), q(a, R, top), q(a, r, top), q(b, r, top), c);
    m.tri([x, floor, z], q(b, r, floor), q(a, r, floor), dark); m.tri([x, y, z], q(a, R, y), q(b, R, y), c);
  }
  return m;
}
/** Turned as on a wheel or a lathe: its outline [radius, height] from the foot up, taken round, smooth; `open`: hollow, its wall so thick. */
function turned(m, p, c) {
  const [x, y, z] = p.at, n = p.sides || 24, P = p.profile, t = p.open, dark = c.map((v) => v * 0.6);
  const skin = (Q, s, col) => {                                                   // (s: 1 seen from outside, -1 from inside)
    const N = Q.map((q, i) => { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(Q.length - 1, i + 1)], r = b[1] - a[1], h = a[0] - b[0], l = Math.hypot(r, h) || 1; return [(s * r) / l, (s * h) / l]; }), base = m.p.length / 3;
    for (let k = 0; k <= n; k++) { const a = (2 * Math.PI * k) / n, C = Math.cos(a), S = Math.sin(a); Q.forEach(([r, h], i) => { m.p.push(x + r * C, y + h, z + r * S); m.n.push(N[i][0] * C, N[i][1], N[i][0] * S); m.uv.push((a * P[0][0]), h); m.c.push(...col.slice(0, 3), 1); }); }
    for (let k = 0; k < n; k++) for (let i = 0; i + 1 < Q.length; i++) { const a = base + k * Q.length + i, b = a + Q.length; if (s > 0) m.i.push(b, a, a + 1, b, a + 1, b + 1); else m.i.push(a, b, b + 1, a, b + 1, a + 1); }
  };
  const disc = (r, h, up, col) => { for (let k = 0; k < n; k++) { const a = (2 * Math.PI * k) / n, b = (2 * Math.PI * (k + 1)) / n, A = [x + r * Math.cos(a), y + h, z + r * Math.sin(a)], B = [x + r * Math.cos(b), y + h, z + r * Math.sin(b)]; if (up) m.tri([x, y + h, z], B, A, col); else m.tri([x, y + h, z], A, B, col); } };
  const top = P.at(-1), foot = P[0]; skin(P, 1, c); disc(foot[0], foot[1], false, c);
  if (!t) { disc(top[0], top[1], true, c); return m; }
  const floor = foot[1] + t, at = (h) => { for (let i = 1; i < P.length; i++) if (P[i][1] >= h) { const a = P[i - 1], b = P[i], u = b[1] > a[1] ? (h - a[1]) / (b[1] - a[1]) : 1; return a[0] + (b[0] - a[0]) * u; } return top[0]; };
  const I = [[at(floor), floor], ...P.filter((q) => q[1] > floor)].map(([r, h]) => [Math.max(0.002, r - t), h]); skin(I, -1, dark); disc(I[0][0], floor, true, dark);
  for (let k = 0; k < n; k++) { const a = (2 * Math.PI * k) / n, b = (2 * Math.PI * (k + 1)) / n, q = (g, r) => [x + r * Math.cos(g), y + top[1], z + r * Math.sin(g)]; m.quad(q(b, top[0]), q(a, top[0]), q(a, I.at(-1)[0]), q(b, I.at(-1)[0]), c); }
  return m;
}
function shapeMesh(p) {
  const c = hex(p.colour || '#ffffff'), m = new Mesh();
  if (p.shape === 'box') return m.box(p.from, p.to, c);
  const [x, y, z] = p.at;
  if (p.shape === 'turned') return turned(m, p, c);
  if (p.open) return vessel(m, p, c);
  return p.shape === 'flame' ? m.flame(x, y, z, p.width / 2, p.height) : m.cyl(x, z, p.radius, y, y + p.height, c, p.sides || 12);
}

/** A thing's parts put together in one mesh, as they stand (for the pose tool: a package's pose-props.js). */
export function solid(parts) {
  const o = new Mesh(); for (const p of parts) { const m = shapeMesh(p), n = o.p.length / 3; for (const k of ['p', 'n', 'uv', 'c']) for (const v of m[k]) o[k].push(v); for (const i of m.i) o.i.push(i + n); }
  return o;
}
export function objectsOf(data, models = {}, base = null) {
  const partId = (t, i, k) => `${t.id}-${i}${k ? `-${k}` : ''}`;
  const prims = (p) => (p.model ? models[p.model]?.primitives || [] : [null]);
  const own = (p) => (p.model ? place(p.at || [0, 0, 0], ((p.yaw || 0) * Math.PI) / 180, p.scale || 1) : null);
  // (a thing that can be carried has "taken": someone has it in their hand; js/ascript/carry.js)
  const kinds = Object.fromEntries(Object.entries(data.kinds).map(([k, K]) => [k, data.things.some((t) => t.kind === k && t.held) ? { ...K, props: { ...K.props, taken: { type: 'yes/no', start: false, seen: 'everyone' }, away: { type: 'yes/no', start: false, seen: 'everyone' } } } : K]));
  const who = data.figures?.who || [], ownedBy = new Map(who.filter((f) => f.holds).map((f) => [f.holds, f]));
  /** A condition as things stand: "lit", "not lit", "lantern.lit". */
  const holds = (view, L, s, t) => { if (s === undefined) return true; if (Array.isArray(s)) return s.every((q) => holds(view, L, q, t)); const c = condOf(s), of = c.thing ? L.byId.get(c.thing) : t; if (c.prop === 'mine' && of.d.held) return view.heldByMe(of) !== c.not; const v = view.prop(of, c.prop); return (c.is !== null ? (v || 0) === c.is : v === true || v > 0) !== c.not; };   // (a number: more than none, or just so many: "jug.ale is 4")
  const said = (view, L, list, t) => list?.find((l) => holds(view, L, l.when, t)) ?? null;

  /** A place of the manifest's scenery in the world: { base, turn }, or null if this world hasn't it. */
  function placeOf(ctx, name) {
      const S = ctx.manifest.scenery[name], at = S.at.length === 2 ? [S.at[0], 0, S.at[1]] : S.at;
      let base, turn = ((S.yaw ?? 0) * Math.PI) / 180;
      if (S.in) { const b = ctx.building(ctx.manifest.scenery[S.in]?.find?.building ?? S.in); if (!b) return null; base = b.at(at); turn += b.yaw; }
      else { if (!ctx.model) return null; base = [at[0], (ctx.model.nav?.support(at[0], at[2], at[1] + 1.5) ?? 0) + at[1], at[2]]; }
      return { base, turn, at };
  }
  function layout(ctx) {
    if (ctx.cacheL) return ctx.cacheL;
    const things = [];
    for (const d of data.things) {
      const P = placeOf(ctx, d.place); if (!P) return null; const { base, turn, at } = P;
      const M = place(base, turn), toW = (p) => vec(M, p), floor = base[1] - at[1];
      things.push({ id: d.id, kind: d.kind, name: d.name || `the ${d.kind}`, pos: toW(d.centre || [0, 0, 0]), frame: { toW, yaw: turn, floor }, points: d.points || {}, fixed: d.fixed || {}, base, turn, d,
        target: d.tap ? { pos: toW(d.tap.at || d.centre || [0, 0, 0]), r: d.tap.r, near: d.tap.near ?? 2, fine: !!d.tap.fine, label: d.tap.label, verb: d.tap.verb } : null });
    }
    const people = who.map((f) => ({ f, ...placeOf(ctx, f.place) }));
    const tables = (data.tables || []).map((T) => { const { base, turn } = placeOf(ctx, T.place), M = place(base, turn), toW = (p) => vec(M, p), c = Math.cos(turn), n = Math.sin(turn), toL = (p) => { const x = p[0] - base[0], z = p[2] - base[2]; return [c * x - n * z, p[1] - base[1], n * x + c * z]; }; return { base, size: T.size, toW, toL, keep: (T.keep || []).map(([x, z, r]) => ({ p: toW([x, 0, z]), r })) }; });
    ctx.owned = (t) => { const f = ownedBy.get(t.id); return f ? { id: f.id, here: !!ctx.people?.has(f.id) } : null; };
    return (ctx.cacheL = { people, things, tables, byId: new Map(things.map((t) => [t.id, t])) });
  }

  function props(ctx, L) {
    const out = []; ctx.shown = {};
    for (const t of L.things) (t.d.parts || []).forEach((p, i) => prims(p).forEach((g, k) => {
      const lights = ctx.lights(t.base), id = ctx.propId(partId(t, i, k));
      if (!g) { out.push(primitive(id, shapeMesh(p), { matrix: HIDDEN, pattern: p.shape === 'flame' ? PATTERN.fire : LOOKS[p.look || 'plain'], lights, twoSided: p.shape === 'flame' })); return; }
      const n = g.vertexCount, m = models[p.model].materials[g.material];
      const q = primitive(id, { p: g.position, n: g.normal, uv: g.uv || new Float32Array(n * 2), c: g.colour || new Float32Array(n * 4).fill(1), i: g.indices }, { matrix: HIDDEN, lights, twoSided: m.doubleSided });
      out.push({ ...q, materialData: { baseColor: m.baseColor, image: m.image, sampler: m.sampler, emissive: m.emissive, alphaCutoff: m.alphaCutoff, doubleSided: m.doubleSided } });
    }));
    // (what runs from a jug or a tap: a thin stream, drawn out to its length)
    for (const t of L.things) if (t.d.held?.pours) out.push(primitive(ctx.propId(`${t.id}-stream`), new Mesh().cyl(0, 0, 0.0065, 0, 1, hex(t.d.held.pours.colour), 8), { matrix: HIDDEN, pattern: PATTERN.plain, lights: ctx.lights(t.base) }));
    return out;
  }

  /** Since when a condition has been so, and until when, by the server's clock, so that every page swings and strikes alike. */
  function span(ctx, view, L, s, t) {
    const c = condOf(s), of = c.thing ? L.byId.get(c.thing) : t, e = view.entry(of, c.prop), key = `${t.id}|${s}`;
    if (!holds(view, L, s, t)) { ctx.began.delete(key); return null; }
    if (!ctx.began.has(key)) ctx.began.set(key, view.now());
    return e && !c.not ? { t: e.t, until: e.until ?? null, by: e.by } : { t: ctx.began.get(key), until: null };
  }
  /** A part's movement now, as a matrix, or null at rest: it dies away over the last second and a half. */
  function moved(ctx, view, L, p, t) {
    let out = null;
    for (const m of ['swing', 'slide']) {
      const q = p[m], w = q && span(ctx, view, L, q.while, t); if (!w) continue;
      const now = view.now(), a = (2 * Math.PI * Math.max(0, now - w.t)) / (q.seconds * 1000), k = (w.until === null ? 1 : Math.max(0, Math.min(1, (w.until - now) / 1500))) * (q.grows ? Math.max(0, Math.min(1, (now - w.t) / (q.grows * 1000))) : 1);
      let X;
      if (m === 'slide') X = composeTRS(q.by.map((v) => v * k * Math.sin(a)), [0, 0, 0, 1], [1, 1, 1]);
      else { const h = (Math.sin(a) * k * q.degrees * Math.PI) / 360, i = 'xyz'.indexOf(q.axis), r = [0, 0, 0, Math.cos(h)]; r[i] = Math.sin(h); X = multiply(composeTRS(q.about, r, [1, 1, 1]), composeTRS(q.about.map((v) => -v), [0, 0, 0, 1], [1, 1, 1])); }
      out = out ? multiply(out, X) : X;
    }
    return out;
  }
  /** The hands of whoever began it, on the thing while it lasts, going with it: on every page, by the server's clock, as its parts. Let go if they walk off. */
  function hands(ctx, L, view, t) {
    const h = t.d.hands, w = h && span(ctx, view, L, h.while, t); if (!w) { if (h) ctx.watched = null; return; }
    const av = w.by == null ? null : ctx.avatarOf?.(w.by), p = t.d.points[h.at], g = t.frame.toW(p); if (!av?.pos || Math.hypot(av.pos[0] - g[0], av.pos[2] - g[2]) > 1.1) return;
    av.hauling = { seen: performance.now(), hold: () => {
      const now = view.now(), left = w.until === null ? 9 : (w.until - now) / 1000, k = Math.min(1, left / 1.5) * (h.grows ? Math.min(1, (now - w.t) / (h.grows * 1000)) : 1), u = h.by ? Math.max(0, k) * Math.sin((2 * Math.PI * (now - w.t)) / (h.seconds * 1000)) : 0;
      return { at: t.frame.toW(p.map((v, i) => v + (h.by?.[i] ?? 0) * u)), apart: h.apart ?? 0.2, w: Math.max(0, Math.min(1, (now - w.t) / 500, left / 0.8)) };
    } };
    if (h.watch && ctx.watched !== w.t && av === ctx.avatarOf(ctx.myId?.())) { ctx.watched = w.t; if (view.now() - w.t < 1500) ctx.skills.shot?.({ from: t.frame.toW(h.watch), look: t.frame.toW([p[0], p[1] - 0.35, p[2] + 0.2]), cut: true, hold: Math.max(1, w.until === null ? 6 : (w.until - view.now()) / 1000) }); }
  }
  /** The sounds due: at the start, and each `every` seconds while it lasts (not what began before I could hear it). */
  function sounds(ctx, L, view, t) {
    (t.d.sounds || []).forEach((s, i) => {
      const key = `${t.id}#${i}`, w = span(ctx, view, L, s.when, t); if (!w) { ctx.struck.delete(key); return; }
      const past = view.now() - w.t - (s.after || 0) * 1000; if (past < 0) return;
      const n = s.every ? Math.floor(past / (s.every * 1000)) : 0; if (ctx.struck.get(key) === n) return;
      ctx.struck.set(key, n);
      if (past - n * (s.every || 0) * 1000 < 1500) ctx.sound?.({ ...(s.make ? { make: s.make } : { url: new URL(s.file, base).href }), pitch: s.pitch, pos: t.pos, level: s.level, reach: s.reach });
    });
  }

  /** How full a part's vessel shows, moving to what it is in its own time: { p (its rise as a matrix), k } or null: empty. */
  function risen(ctx, view, p, t, id) {
    const q = p.level, want = ownedBy.has(t.id) ? 0.75 : Math.max(0, Math.min(1, (view.prop(t, q.of) || 0) / q.full)),   // (a made-up drinker's cup is never empty)
      now = performance.now(), s = (ctx.levels ??= new Map()).get(id) ?? { v: want, t: now };
    const most = (now - s.t) / 1000 / (q.seconds ?? 2); s.v += Math.max(-most, Math.min(most, want - s.v)); s.t = now; ctx.levels.set(id, s);
    return s.v > 0.002 ? { k: s.v, still: s.v === want, m: composeTRS(q.by.map((v) => v * s.v), [0, 0, 0, 1], [1, 1, 1]) } : null;
  }
  /** The made-up people: all of them when nobody is about, one fewer for each visitor who comes near; they go when someone comes, never appear before one's eyes. */
  function people(ctx, L) {
    if (!L.people.length || !ctx.figure) return;
    const me = ctx.me(), c = (L.middle ??= [0, 1, 2].map((k) => L.people.reduce((s, p) => s + p.base[k], 0) / L.people.length)), far = (p) => Math.hypot(p[0] - c[0], p[2] - c[2]) + 2 * Math.max(0, Math.abs(p[1] - c[1]) - 1.5), near = data.figures.within ?? 12, d = me ? far(me) : Infinity;
    const up = (ctx.people ??= new Set()), was = ctx.meAt, new0 = me && (!was || Math.hypot(me[0] - was[0], me[2] - was[2]) > 3); ctx.meAt = me && [...me];   // (just come, or set down somewhere else: nobody was watching)
    const n = Math.max(0, L.people.length - (d < near ? 1 : 0) - (ctx.others?.() ?? []).filter((p) => far(p) < near).length);
    if (d > 45) { for (const f of up) ctx.figure(f, null); up.clear(); return; }
    if (d > 38 && !up.size) return;                        // (loaded as one comes nearer, let go further off)
    L.people.forEach(({ f, base, turn }, i) => {
      if (i >= n) { if (up.delete(f.id)) ctx.figure(f.id, null, { walkOut: d < near + 6 }); }
      else if (!up.has(f.id) && (d > near || new0)) { up.add(f.id); ctx.figure(f.id, { body: f.body, pos: base, yaw: turn, seatAt: f.seat ? base : null, mate: f.with || null, talks: true }); }
    });
  }
  /** Who has it in their hand: { av, d (what they are doing with it) }; null: nobody. */
  function carrier(ctx, view, t) {
    const own = ownedBy.get(t.id); if (own) { const av = ctx.people?.has(own.id) ? ctx.figureAvatar?.(own.id) : null; return { av, d: doing(true, 0, view.now(), t.d.held, t.id, true) }; }
    const e = view.entry(t, 'taken'); if (!e) return null;
    const by = e.v?.who ?? e.by, av = String(by).startsWith('fig:') ? ctx.figureAvatar?.(by.slice(4)) : ctx.avatarOf?.(by);   // (passed on by someone at the table)
    return { av: av ?? null, e, d: doing(e.v, e.t, view.now(), t.d.held, t.id, !t.d.held.sips?.of || view.prop(t, t.d.held.sips.of) > 0) };
  }
  /** The figures of all who are here, made-up and real, gathered anew every half second. */
  function about(ctx) {
    const now = performance.now(); if (ctx.sitters && now - ctx.sitters.t < 500) return ctx.sitters.of;
    const of = [...[...(ctx.people ?? [])].map((id) => ctx.figureAvatar?.(id)), ...[ctx.myId?.(), ...(ctx.about?.() ?? []).map((p) => p.id)].map((id) => id == null ? null : ctx.avatarOf?.(id))].filter((a) => a?.pos && a.rig); ctx.sitters = { t: now, of }; return of;
  }
  /** Down and up as js/ascript/carry.js putDown has it, but a sip due or begun while the hand is wanted (busy: at a chess piece) is left: the cup stays standing, or goes back there at once. */
  function sipLeft(R, d, now, busy) {
    const D = putDown(d), T = now / 1000 + (d.mode === 'sip' ? -d.t : d.next), near = d.mode === 'sip' || d.next < 2.3;
    if (busy && near && !(Math.abs(R.left - T) < 1)) { R.left = T; R.q = D.u; }
    if (R.left === undefined) return D;
    if (!near && now / 1000 > R.left + SIP + 2) { R.left = undefined; R.q = 0; return D; }   // (that one is over)
    R.q = Math.min(1, R.q + Math.min(0.1, (now - R.at) / 1000) * 2); return { u: Math.max(D.u, R.q), held: R.q < 1 };
  }
  /** What is carried, on every page: held so by whoever has it, and where it then is, as a matrix; null: out of sight. */
  function carried(ctx, L, view, t, C) {
    const h = t.d.held, { av, d, e } = C, K = d.hand ?? 'R';
    if (av && e?.v?.rise && view.now() - e.t < (e.v.secs - 0.3) * 1000) av.risen = performance.now();   // (on their feet to pass it)
    if (d.mode === 'still') return place(d.at, d.yaw - handleWay(h));
    if (av && h.at) { av.tables = L.tables; av.beside = about(ctx); }   // (its body keeps out of them)
    if (d.mode === 'down' || d.mode === 'up') {
      // (set down: the hand takes it there, and lets go; it stands there whoever is about)
      const S = place(d.at, d.yaw); if (d.done || !av?.pos) return S;
      const rest = { u: d.u, at: vec(S, h.at), yaw: d.yaw, bend: true }; if (!h.sips) av.passing = performance.now(); if (d.held) av.holding = { seen: performance.now(), hand: K, at: (rig, a) => handleAt(rig, a, { mode: d.mode, t: d.t, at: d.at, hand: K, turned: d.turned }, h, rest) }; else if (av.holding) av.holding.off = true;
      const H = d.held && !(d.mode === 'up' && d.t < LIFT) ? av.handFrame(K) : null; if (!H) return S;
      const own = heldTurn(d, h), to = (d.air ?? av.yaw + own) - own, turn = Math.atan2(Math.sin(d.yaw - own - to), Math.cos(d.yaw - own - to)); return heldMatrix(onWay(H.pos, rest.at, d.u), to + turn * d.u, 0, h.at, own);
    }
    if (d.mode === 'turn') {                              // (turned where it stands, with both hands)
      if (av?.pos) { h.round ??= wide(t); av.passing = performance.now(); av.holding = { seen: performance.now(), hand: K, at: (rig, a) => handleAt(rig, a, d, h) }; if (d.over > 0.3) av.handFrame(K); }
      return place(d.at, d.yaw - handleWay(h));
    }
    if (h.sips?.of && e && view.heldByMe(t) && d.mode === 'carry' && d.n >= 0 && ctx.sipped?.[t.id] !== `${e.t}|${d.n}`) {   // (a sip of mine over: that much less in it, for everyone)
      (ctx.sipped ??= {})[t.id] = `${e.t}|${d.n}`; const left = view.prop(t, h.sips.of); if (left > 0) { const u = view.entry(t, h.sips.of)?.until; Promise.resolve(ctx.host.setProp(t, h.sips.of, left - 1, u ? { ms: Math.max(1000, u - view.now()) } : {})).catch(() => {}); }   // (its time to be gone stays as it was)
      if (left === 1) setTimeout(() => { if (view.heldByMe(t) && !(view.prop(t, h.sips.of) > 0)) ctx.putBack?.(t); }, 1800);   // (drunk: it goes back to its place)
    }
    if (!av?.pos) return null;
    if (!h.at) { const H = av.handFrame(K); return H && inFist(H, h.grip || 0).m; }
    // (a cup: put down where it stands while they are by it, the hand off it till the next sip; carried along by those who walk off, or have no table by them)
    let rest = null, on = true, yaw = av.yaw, flat = 0;
    if (h.sips) {
      const R = (ctx.resting ??= new Map()).get(t.id) ?? { k: 1, yaw: av.yaw, at: performance.now(), av }, now = performance.now(), spot = now - (av.cupAt?.seen ?? -1e9) < 300 ? av.cupAt : null;
      // (a place for it where they sit now: beside a chess board, js/activities/chess; Dave, 30 Dec: "the avatar kept hold of her mug when I moved her to the chess table. She should put it down to the right of the board")
      if (spot) R.spot = spot.at; else if (R.spot && (R.k === 0 || Math.hypot(av.pos[0] - R.spot[0], av.pos[2] - R.spot[2]) > 2)) { R.spot = null; R.k = 0; }
      const base = R.spot ?? t.base, by = R.spot ? !!spot : Math.hypot(av.pos[0] - base[0], av.pos[2] - base[2]) < 0.85 && Math.abs(av.pos[1] - base[1]) < 1.2, D = sipLeft(R, d, now, R.spot && (av.action || av.finger?.t));
      av.cupNear = D.held || d.next < 3.5 ? now : av.cupNear;
      if (R.av !== av) Object.assign(R, { av, k: by ? 1 : 0 });
      R.k = Math.max(0, Math.min(1, R.k + (by ? 1 : -1) * Math.min(0.1, (now - R.at) / 1000) * (R.spot ? 1 : 2))); R.at = now; ctx.resting.set(t.id, R);
      const u = D.u * R.k * R.k * (3 - 2 * R.k); if (u === 0) R.yaw = av.yaw;   // (as they faced when they put it down)
      const turn = Math.atan2(Math.sin(R.yaw - av.yaw), Math.cos(R.yaw - av.yaw)); yaw = av.yaw + turn * u; on = D.held || R.k < 1; flat = R.q ?? 0;
      const low = heldTurn({}, h), S = heldMatrix([0, 0, 0], R.yaw, 0, h.at, low); rest = { u, at: [0, 1, 2].map((k) => base[k] - S[12 + k]), yaw: R.yaw + low, lean: !!av.seat };
      if (performance.now() - (av.passing ?? -1e9) < 300) return heldMatrix(rest.at, R.yaw, 0, h.at, low);   // (their hand is with the jug: the cup stands)
      if (av.seat && !R.spot) av.restSeated?.(LAP);                  // (the other hand in the lap, and this one while it has nothing in it: Dave, 26 Dec)
    }
    if (on) av.holding = { seen: performance.now(), hand: K, at: (rig, a) => handleAt(rig, a, d, h, rest) }; else if (av.holding) av.holding.off = true;
    const H = on ? av.handFrame(K) : null; if (on && !H) return null;
    return heldMatrix(!rest ? H.pos : H ? onWay(H.pos, rest.at, rest.u) : rest.at, yaw, tipOf(d) * (1 - flat), h.at, heldTurn(d, h));
  }
  function stream(ctx, t, C, M) {
    const h = t.d.held.pours, run = C && M && flowing(C.d), id = `${t.id}-stream`; if (!run) { if (ctx.shown[id]) ctx.draw(id, HIDDEN); ctx.shown[id] = false; return; }
    const top = C.d.mode === 'fill' ? C.d.at : vec(M, h.from), foot = C.d.mode === 'fill' ? underTap(C.d, t.d.held, C.d.floor ?? 0) + 0.02 : C.d.at[1] - 0.07;
    ctx.draw(id, composeTRS([top[0], foot, top[2]], [0, 0, 0, 1], [1, Math.max(0.01, top[1] - foot), 1])); ctx.shown[id] = true;
  }

  /** Each frame: each part where its thing is (at its place, or in the hand of whoever has it), or out of sight; told only when it changes. */
  function draw(ctx, L, view) {
    if (!ctx.shown) return;
    ctx.began ??= new Map(); ctx.struck ??= new Map();
    people(ctx, L);
    for (const t of L.things) {
      sounds(ctx, L, view, t); hands(ctx, L, view, t);
      if (!t.d.parts) continue;
      const C = t.d.held ? carrier(ctx, view, t) : null, H = C ? carried(ctx, L, view, t, C) : null, M = H ?? place(t.base, t.turn), all = view.prop(t, 'shown') !== false && !(C && !H);
      if (t.d.held?.pours) stream(ctx, t, C, H);
      t.d.parts.forEach((p, i) => {
        const id = partId(t, i), seen = holds(view, L, p.shown, t), up = p.level && seen ? risen(ctx, view, p, t, id) : null, on = all && seen && (!p.level || !!up); if (p.level && !seen) (ctx.levels ??= new Map()).set(id, { v: 0, t: performance.now() });   // (out of sight: when it is seen again it rises from nothing)
        let mv = on && (p.swing || p.slide) ? moved(ctx, view, L, p, t) : null;
        const key = on ? (H && C.d.done ? `place ${C.e.t} ${up?.k ?? ''}${up && !up.still ? performance.now() : ''}` : H ? 'hand' : mv || (up && !up.still) ? 'moving' : up ? `place ${up.k}` : 'place') : 'no'; if (up) mv = mv ? multiply(up.m, mv) : up.m;
        const Q = mv ? multiply(M, mv) : M;
        if (ctx.shown[id] === key && (key.startsWith('place') || key === 'no')) return;
        ctx.shown[id] = key;
        prims(p).forEach((g, k) => ctx.draw(partId(t, i, k), !on ? HIDDEN : g ? multiply(multiply(Q, own(p)), g.matrix) : Q));
      });
    }
  }

  return {
    kinds, clips: data.clips || {}, layout, props, draw,
    card(view, thing) { const l = said(view, view.layout, thing.d.card, thing); return !l ? null : 'verb' in l ? { text: l.say, verb: l.verb } : l.say; },
    status(view) { return said(view, view.layout, data.status, null)?.say || ''; }
  };
}

/** A package's objects: its .js module, or its .json read, checked and its models loaded. */
export async function loadObjects(manifest, base) {
  const url = new URL(manifest.objects, base).href;
  if (!manifest.objects.endsWith('.json')) return import(url);
  const r = await fetch(url); if (!r.ok) throw new Error(`${manifest.objects}: HTTP ${r.status}`);
  const data = await r.json(), wrong = problems(data, manifest);
  if (wrong.length) { for (const w of wrong) console.warn(`${manifest.id}/${manifest.objects}: ${w}`); throw new Error(`its ${manifest.objects} has ${wrong.length} problem${wrong.length > 1 ? 's' : ''}: ${wrong[0]}`); }
  const names = [...new Set(data.things.flatMap((t) => (t.parts || []).map((p) => p.model).filter(Boolean)))], models = {};
  if (names.length && globalThis.createImageBitmap) { const { loadGltf } = await import('../gltf.js'); await Promise.all(names.map(async (n) => { models[n] = await loadGltf(new URL(n, base).href); })); }
  return objectsOf(data, models, base);
}
