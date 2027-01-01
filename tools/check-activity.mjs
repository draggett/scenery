#!/usr/bin/env node
// Check an activity package, and play it with two pretend visitors, without a browser or a world:
//
//   node tools/check-activity.mjs js/activities/lantern [another ...]      (--quiet: only what is wrong)
//   node tools/check-activity.mjs --places castle                          what the world has, and where
//
// Looks at: the manifest (schemas/activity.schema.json), the things (objects.json), the script against them, the files (kinds, sizes,
// models whole in one file, licences), then plays tests.json, or taps everything once if there is none. In each test Ann and Bea are in
// two pages sharing one pretend server, which refuses a stale change as py/serve.py does; at the end a late visitor must find things as
// they do. Exit status 1 if anything is wrong. The guide for authors and their agents: docs/activity-guide.md.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, basename, extname, join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { CardTable } from '../js/card-dealer.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LIMITS = { files: 40, total: 12e6, model: 5e6, triangles: 20000, picture: 2e6, sound: 3e6 };
const KINDS = { '.json': 'data', '.act': 'script', '.js': 'code', '.mjs': 'code', '.md': 'text', '.html': 'page', '.glb': 'model', '.png': 'picture', '.jpg': 'picture', '.jpeg': 'picture', '.webp': 'picture', '.mp3': 'sound' };
const FREE = new Set(['CC0-1.0', 'PDDL-1.0', 'PD', 'ours']), CREDIT = new Set(['CC-BY-4.0', 'CC-BY-3.0', 'MIT', 'Apache-2.0']);   // (as py/check_manifest.py)

/** The part of JSON Schema that schemas/activity.schema.json uses. */
export function validate(v, S, root = S, at = '') {
  if (S.$ref) return validate(v, S.$ref.slice(2).split('/').reduce((o, k) => o[k], root), root, at);
  const out = [], where = at || 'it', type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  if (S.type && !(S.type === type || (S.type === 'integer' && Number.isInteger(v)))) return [`${where} must be ${/^[aeiou]/.test(S.type) ? 'an' : 'a'} ${S.type}`];
  if (S.enum && !S.enum.includes(v)) out.push(`${where} must be one of ${S.enum.join(', ')}`);
  if (type === 'string') { if (S.pattern && !new RegExp(S.pattern).test(v)) out.push(`${where}: "${v}" isn't in the right form (${S.pattern})`); if (v.length > (S.maxLength ?? Infinity)) out.push(`${where} is longer than ${S.maxLength} characters`); }
  if (type === 'number') { if (v < (S.minimum ?? -Infinity)) out.push(`${where} must be at least ${S.minimum}`); if (v > (S.maximum ?? Infinity)) out.push(`${where} must be at most ${S.maximum}`); }
  if (type === 'array') {
    if (v.length < (S.minItems ?? 0) || v.length > (S.maxItems ?? Infinity)) out.push(`${where} has the wrong number of entries (${v.length})`);
    v.forEach((x, i) => { const T = S.prefixItems?.[i] ?? S.items; if (T) out.push(...validate(x, T, root, `${at}[${i}]`)); });
  }
  if (type === 'object') {
    for (const k of S.required || []) if (!(k in v)) out.push(`${where} has no "${k}"`);
    if (Object.keys(v).length < (S.minProperties ?? 0)) out.push(`${where} is empty`);
    for (const [k, x] of Object.entries(v)) { const T = S.properties?.[k] ?? S.additionalProperties; if (T === false) out.push(`${where}: "${k}" isn't known here`); else if (T && typeof T === 'object') out.push(...validate(x, T, root, at ? `${at}.${k}` : k)); }
  }
  if (S.oneOf && S.oneOf.filter((T) => !validate(v, T, root, at).length).length !== 1) out.push(S.oneOf.every((T) => T.required) ? `${where} needs ${S.oneOf.map((T) => T.required.map((r) => `"${r}"`).join(' and ')).join(', or ')} (not both)` : `${where} isn't in any of the forms allowed`);
  return out;
}

/** A .glb's own account of itself: what is wrong, and its triangles. */
export function readGlb(buf) {
  if (buf.length < 20 || buf.toString('latin1', 0, 4) !== 'glTF' || buf.readUInt32LE(4) !== 2) return { wrong: ['it is not a glTF 2.0 .glb file'], triangles: 0 };
  let doc; try { doc = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12))); } catch { return { wrong: ['its description can\'t be read'], triangles: 0 }; }
  const wrong = [];
  if ([...(doc.buffers || []), ...(doc.images || [])].some((x) => x.uri)) wrong.push('it needs other files: export it with everything inside the one file');
  for (const x of doc.extensionsRequired || []) wrong.push(`it needs ${x}, which the player doesn't have${/draco|meshopt/i.test(x) ? ': export it without compression' : ''}`);
  if (doc.skins?.length || doc.animations?.length) wrong.push('it has a skeleton or an animation, which the player would leave out');
  const uses = (n) => (doc.nodes || []).filter((q) => q.mesh === n).length;
  let triangles = 0; (doc.meshes || []).forEach((m, i) => { for (const p of m.primitives) if ((p.mode ?? 4) === 4) triangles += (uses(i) * (doc.accessors[p.indices ?? p.attributes.POSITION]?.count || 0)) / 3; });
  return { wrong, triangles };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UNIT = { second: 1e3, minute: 6e4, hour: 36e5 };
const read = (f) => readFileSync(f, 'utf8');

/** Stand-ins for what the page has: files from disk, a canvas that draws nothing. */
function standIns() {
  globalThis.fetch = async (u) => { const s = String(u); if (!s.startsWith('file:')) return { ok: false, status: 404 }; try { const t = read(fileURLToPath(s)); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; } catch { return { ok: false, status: 404 }; } };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const nothing = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document ??= { createElement: () => ({ getContext: () => nothing, width: 0, height: 0 }) };
  globalThis.Image ??= class { set src(_) { setTimeout(() => this.onerror?.(), 0); } };
}

/** Two visitors' pages and the server between them, with the package loaded in each. */
class World {
  constructor(Host, dir, manifest, longest, patience, site) {
    Object.assign(this, { Host, dir, manifest, longest, patience, acts: {}, clock: 1e12, last: 0, pages: [], drawn: 0 });
    this.site = site;
  }
  now() { return this.clock; }
  receive(from, m) {                                     // (py/serve.py act)
    const a = (this.acts[m.act] ??= {}), old = a[m.key];
    if (m.if !== undefined && (old ? old.t : 0) !== m.if) { from.host.onRefused({ act: m.act, key: m.key, why: 'someone got there first', stale: true, entry: old ?? null, ref: m.ref }); return; }
    const t = (this.last = Math.max(this.now(), this.last + 1));
    if (m.val === null) delete a[m.key]; else a[m.key] = { val: m.val, t, by: from.id, name: from.name };
    for (const p of this.pages) p.host.onAct({ ...m, t, by: from.id, name: from.name });
  }
  cards(from, act, what, ref) {                          // (py/cards.py)
    const T = this.table ?? new CardTable(), why = T.do(from.id, from.name, structuredClone(what)); if (why) { from.host.onCards({ type: 'cards-refused', scene: 'check', act, why, ref }); return; }
    this.table = Object.keys(T.seats).length ? T : null; for (const p of this.pages) p.host.onCards({ type: 'cards', scene: 'check', act, table: this.table?.view(p.id) ?? null, ...(p === from ? { ref } : {}) });
  }
  async join(name) {
    const w = this, P = { id: name.toLowerCase(), name, said: [], heard: [], at: [0, 0, 0] };
    const nav = { support: () => 0, isFree: () => true, zones: [], circles: [] }, done = async () => true;
    P.host = new this.Host({
      presence: { id: P.id, name, connected: true, sendAct: (scene, act, key, val, lease, check) => { setTimeout(() => w.receive(P, { act, key, val, ...(check || {}) }), 1); return true; },
        sendCards: (scene, act, what, ref) => { setTimeout(() => w.cards(P, act, what, ref), 1); return true; } },
      renderer: { setDrawMatrix() { w.drawn++; } }, model: () => ({ nav, places: [], spawns: [] }), site: () => w.site, scene: () => null, sceneKey: () => 'check', animals: () => null,
      sound: (s) => P.heard.push(s), others: () => w.pages.filter((o) => o !== P).map((o) => o.at), about: () => w.pages.filter((o) => o !== P).map((o) => ({ id: o.id, name: o.name, pos: o.at, seated: !!o.sat })), seated: () => !!P.sat, me: () => P.at, now: () => w.now(), whereOf: (to) => (Array.isArray(to) ? to : [0, 0, 0]), ray: () => null, busy: () => true, panel: null, setStatus: (t) => P.said.push(t), hand: () => null,
      walkTo: (p, then) => { P.sat = false; P.at = [...p]; (typeof then === 'function' ? then : then?.act)?.(); }, walking: () => false, baseOf: () => pathToFileURL(`${w.dir}/`),
      skills: { face() {}, step: async (p) => { P.at = [...p]; return true; }, reach: done, shot: done, overview: done, sit: () => null, play: async () => w.longest + 0.1 }
    });
    P.host.page.lights = () => null;
    if (await P.host.load([this.manifest.id]) !== 1) throw new Error(P.said.at(-1) || 'it did not load');
    P.a = P.host.acts[0]; P.host.setShared(structuredClone(this.acts)); P.host.props(); this.pages.push(P); this.tick(P);
    return P;
  }
  tick(P) { P.a.stage.update?.(P.a.ctx, P.a.state, 0.02); }
  /** Until every page's runs have ended (a script's waits run in real time), or `ms`. */
  async settle(ms = this.patience) { for (const t0 = Date.now(); ;) { await sleep(8); this.pages.forEach((p) => this.tick(p)); if (this.pages.every((p) => !p.a.ctx.script?.runs.size)) { await sleep(8); this.pages.forEach((p) => this.tick(p)); if (this.pages.every((p) => !p.a.ctx.script?.runs.size)) return; } if (Date.now() - t0 > ms) throw new Error(`still going after ${ms / 1000} seconds`); } }
  targets(P) { return P.a.stage.targets(P.a.ctx, P.a.state); }
  thing(P, id) { const t = (P.a.ctx.script ? Object.keys(P.a.ctx.script.decls.kinds).flatMap((k) => P.a.ctx.host.objects(k)) : []).find((x) => x.id === id); if (!t) throw new Error(`there is no thing "${id}"`); return t; }
  prop(P, ref) { const [id, p] = ref.split('.'), t = this.thing(P, id); if (!(p in (P.a.ctx.script.decls.kinds[t.kind].props || {}))) throw new Error(`a ${t.kind} has no property "${p}"`); return P.a.ctx.host.prop(t, p); }
  tap(P, id) { const t = this.targets(P).find((x) => x.id === id); if (!t) throw new Error(`"${id}" can't be tapped (${this.targets(P).map((x) => x.id).slice(0, 12).join(', ') || 'nothing can'})`); P.a.stage.use(P.a.ctx, t); }
  /** Everything shared, as a page has it. */
  shared(P) { const K = P.a.ctx.script.decls.kinds, out = {}; for (const k of Object.keys(K)) for (const t of P.a.ctx.host.objects(k)) for (const [p, d] of Object.entries(K[k].props || {})) if (!d.fixed && (d.seen || 'everyone') === 'everyone') { const v = P.a.ctx.host.prop(t, p); out[`${t.id}.${p}`] = JSON.stringify(v?.id ? `@${v.id}` : v); } return out; }
  close() { this.pages.forEach((p) => p.host.clear()); }
}

const show = (v) => (v === true ? 'yes' : v === false ? 'no' : JSON.stringify(v?.id ?? v));
async function play(W, steps) {
  const who = {}; for (const n of ['Ann', 'Bea']) who[n] = await W.join(n);
  for (const [i, s] of steps.entries()) {
    const at = `step ${i + 1}`, P = s.who ? who[s.who] : null;
    if (s.who && !P) throw new Error(`${at}: the visitors are Ann and Bea, not "${s.who}"`);
    try {
      if ('taps' in s) { W.tap(P, s.taps); if (!s['at-once']) await W.settle(); }
      else if ('sits' in s) {   // (at a place of the manifest's scenery)
        const S = W.manifest.scenery?.[s.sits], b = S?.in && P.a.ctx.building(S.in); if (!S) throw new Error(`the manifest's scenery has no "${s.sits}"`);
        const at = S.at.length === 2 ? [S.at[0], 0, S.at[1]] : S.at; P.at = b ? b.at(at) : [...at]; P.sat = true; await W.settle();
      } else if ('presses' in s) { const near = s.on ? W.targets(P).find((x) => x.id === s.on) : null, c = P.a.stage.card(P.a.ctx, P.a.state, near), b = c?.buttons.find((x) => x.label === s.presses); if (!b) throw new Error(`no button "${s.presses}" (${c?.buttons.map((x) => x.label).join(', ') || 'no card'}); say whose card with "on"`); await b.run(); await W.settle(); }
      else if ('told' in s) { if (!P.said.some((t) => t.includes(s.told))) throw new Error(`${s.who} was not told "${s.told}", but: ${P.said.join(' | ') || 'nothing'}`); }
      else if ('leaves' in s) { P.at = [1e4, 0, 1e4]; P.host.leave(P.a, 'walked away'); await W.settle(); }
      else if ('status' in s) { const t = P.a.stage.status(P.a.ctx, P.a.state); if (!t.includes(s.status)) throw new Error(`${s.who}'s list of activities should say "${s.status}", but says "${t}"`); }
      else if ('sees' in s) { const c = P.a.stage.card(P.a.ctx, P.a.state, W.targets(P).find((x) => x.id === s.on) ?? null); if (!c?.text.includes(s.sees)) throw new Error(`${s.who}'s card ${s.on ? `at ${s.on}` : '(say whose with "on")'} should say "${s.sees}", but says "${c?.text ?? 'nothing'}"`); }
      else if ('hears' in s) { if (!P.heard.some((h) => h.make === s.hears || h.url?.endsWith(`/${s.hears}`))) throw new Error(`${s.who} heard no "${s.hears}"`); }
      else if ('later' in s) { const m = /^(\d+(?:\.\d+)?) (second|minute|hour)s?$/.exec(s.later); if (!m) throw new Error(`"later" must be as "6 minutes"`); W.clock += m[1] * UNIT[m[2]]; await W.settle(); }
      else if ('expect' in s) { await W.settle(); for (const Q of P ? [P] : Object.values(who)) { const v = W.prop(Q, s.expect); if ((v?.id ?? v) !== s.is) throw new Error(`${s.expect} should be ${show(s.is)}, but ${Q.name} has ${show(v)}`); } }
      else throw new Error(`not a step I know: ${JSON.stringify(s)}`);
    } catch (e) { throw new Error(`${at}: ${e.message}`); }
  }
  await W.settle();
  const late = W.shared(await W.join('Cal')), had = W.shared(who.Ann);
  for (const k of Object.keys(had)) if (late[k] !== had[k]) throw new Error(`a late visitor finds ${k} ${late[k]}, where Ann has ${had[k]}`);
}

/** The worlds here and their buildings: { castle: site, ... }. */
function worlds() {
  const out = {};
  for (const w of readdirSync(join(ROOT, 'scenes'))) { const f = join(ROOT, 'scenes', w, 'site.json'); if (existsSync(f)) out[w] = JSON.parse(read(f)); }
  return out;
}
/** What a world has and where, for placing things in it. */
export async function places(name) {
  const uses = join(ROOT, 'scenes', name, 'manifest.json');   // (and furniture from the packages the world uses)
  if (existsSync(uses)) for (const u of JSON.parse(read(uses)).uses || []) { const p = JSON.parse(read(join(ROOT, 'packages', u.package, 'package.json'))); if (p.furniture) await import(`../${p.entry}`); }
  const { FURNITURE } = await import('../js/buildings.js'), silent = new Proxy({}, { get: () => () => {} });
  /** A piece's name, with its size and seats as it is built: "aleTable (0.7 x 1.4 m, 0.74 high, seats at …)". */
  const sized = (f) => {
    let r = null; try { r = FURNITURE[f.type]?.(silent, f, {}, { R: () => 0.5, spec: {}, storey: {} }); } catch { /* (one that needs its building) */ }
    if (!r?.block) return f.type; const [w, d, h] = r.block.map((v) => +v.toFixed(2)), s = (r.seats || []).filter(Boolean);
    return `${f.type} (${+(2 * w).toFixed(2)} x ${+(2 * d).toFixed(2)} m${s.length ? ' with its seats' : ''}, ${h} high${s.length && s.length < 5 ? `; seats ${s.map((q) => `[${q.at.map((v) => +v.toFixed(2)).join(', ')}] ${q.h} up`).join(' ')} from its middle` : s.length ? `; ${s.length} seats` : ''})`;
  };
  const S = worlds()[name]; if (!S) return null;
  const out = [`${name}: outdoors, "at" is [x, z] in the world. In a building, add "in": "<id>", and "at" is [x, z] in metres from the building's corner, inside its size. Turned: which way its front faces, as "yaw" does: 0 is +z, 90 +x, 180 -z, -90 -x.`], at = (a) => `[${a.join(', ')}]`;
  for (const b of S.objects.filter((o) => o.type === 'building')) {
    const [W, D] = b.size, y = ((b.yaw || 0) * Math.PI) / 180, c = Math.cos(y), s = Math.sin(y), corner = [b.at[0] - (c * W) / 2 - (s * D) / 2, b.at[1] + (s * W) / 2 - (c * D) / 2].map((v) => +v.toFixed(2));
    out.push('', `building "${b.id}" (${b.label || b.id}): ${W} x ${D} m, its corner at ${at(corner)} in the world${b.yaw ? `, turned ${b.yaw}°` : ''}; walls ${b.walls?.thickness ?? 0.2} m thick`);
    (b.storeys || []).forEach((st, i) => {
      for (const r of st.rooms || []) out.push(`  ${i ? `floor ${i}, ` : ''}room "${r.id}": from ${at(r.rect.slice(0, 2))} to ${at(r.rect.slice(2))}`);
      const by = new Map(); for (const f of st.furniture || []) if (f.at) { const k = sized(f), y = (((f.yaw || 0) % 360) + 360) % 360; by.set(k, [...(by.get(k) || []), `${at(f.at)}${y ? ` turned ${y > 180 ? y - 360 : y}` : ''}`]); }
      for (const [t, l] of by) out.push(`    ${t}: ${l.slice(0, 8).join(' ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}`);
    });
  }
  out.push('', 'outdoors:'); for (const o of S.objects) if (o.type !== 'building' && o.at) out.push(`  ${o.id || o.type}: ${at(o.at)}`);
  for (const p of S.spawns || []) out.push(`  where visitors may start: ${at(p.at)}`);
  return out.join('\n');
}

/** All there is to say of one package: { wrong: [text], notes: [text], tests }. patience: how long a run may take, ms. */
export async function checkActivity(folder, { patience = 20000 } = {}) {
  const dir = resolve(folder), id = basename(dir), wrong = [], notes = [], bad = (t) => wrong.push(t);
  if (!existsSync(join(dir, 'manifest.json'))) return { id, wrong: ['no manifest.json in this folder'], notes, tests: 0 };
  standIns();
  const json = (f) => { try { return JSON.parse(read(join(dir, f))); } catch (e) { bad(`${f}: ${e.code === 'ENOENT' ? 'the file is missing' : e.message}`); return null; } };
  const m = json('manifest.json'); if (!m) return { id, wrong, notes, tests: 0 };
  for (const w of validate(m, JSON.parse(read(join(ROOT, 'schemas/activity.schema.json'))))) bad(`manifest.json: ${w}`);
  const { checkManifest, ActivityHost } = await import('../js/activities.js'), why = checkManifest(m, id);
  if (why && !wrong.length) bad(`manifest.json: ${why}`);

  // the files
  const files = readdirSync(dir, { recursive: true }).filter((f) => !basename(f).startsWith('.') && statSync(join(dir, f)).isFile()); let total = 0, code = false;
  if (files.length > LIMITS.files) bad(`${files.length} files: at most ${LIMITS.files}`);
  const credits = new Map((m.credits || []).map((c) => [c.file, c])), mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
  for (const f of files) {
    const size = statSync(join(dir, f)).size, kind = KINDS[extname(f).toLowerCase()]; total += size;
    if (!kind) { bad(`${f}: this kind of file isn't accepted (${Object.keys(KINDS).join(' ')})`); continue; }
    if (kind === 'code' || kind === 'page') code = true;
    if (LIMITS[kind] && size > LIMITS[kind]) bad(`${f}: ${mb(size)}, at most ${mb(LIMITS[kind])}`);
    if (kind === 'model') { const g = readGlb(readFileSync(join(dir, f))); for (const w of g.wrong) bad(`${f}: ${w}`); if (g.triangles > LIMITS.triangles) bad(`${f}: ${Math.round(g.triangles)} triangles, at most ${LIMITS.triangles}`); }
    if (['model', 'picture', 'sound'].includes(kind)) {
      const c = credits.get(f); if (!c) { bad(`${f}: say in the manifest's "credits" who made it and its licence ("ours" if you did)`); continue; }
      if (CREDIT.has(c.licence)) { if (!c.approved) bad(`${f}: ${c.licence} needs the world's agreement: "approved" says who gave it`); } else if (!FREE.has(c.licence)) bad(`${f}: the licence "${c.licence}" isn't accepted (${[...FREE, ...CREDIT].join(', ')})`);
    }
  }
  for (const f of credits.keys()) if (!files.includes(f)) bad(`manifest.json: "credits" names ${f}, which isn't here`);
  if (total > LIMITS.total) bad(`${mb(total)} in all, at most ${mb(LIMITS.total)}`);
  // where it is: in one world's buildings, inside their walls
  const S = m.scenery || {}, wants = [...new Set(Object.values(S).flatMap((s) => [s.in && (S[s.in]?.find?.building ?? s.in), s.find?.building]).filter(Boolean))], all = worlds();
  const world = Object.values(all).find((w) => wants.every((id) => w.objects.some((o) => o.type === 'building' && o.id === id)));
  if (!world) bad(`manifest.json: no world here has the building${wants.length > 1 ? 's' : ''} ${wants.join(' and ')} (${Object.entries(all).map(([n, w]) => `${n}: ${w.objects.filter((o) => o.type === 'building').map((o) => o.id).join(', ')}`).join('; ')})`);
  else for (const [k, s] of Object.entries(S)) {
    const b = s.in && world.objects.find((o) => o.id === (S[s.in]?.find?.building ?? s.in)); if (!b || !Array.isArray(s.at)) continue;
    const x = s.at[0], z = s.at.at(-1), [W, D] = b.size;
    if (x < 0 || z < 0 || x > W || z > D) bad(`manifest.json: scenery.${k} is at [${x}, ${z}], outside the ${b.id}: in a building, "at" counts from its corner, and it is ${W} by ${D} m`);
  }
  if (m.scripts) { notes.push('an older package, written in JavaScript: its script can\'t be checked'); return { id, wrong, notes, tests: 0 }; }
  if (code) notes.push('it has JavaScript, which can do anything the page can: it needs a closer review');
  if (wrong.length) return { id, wrong, notes, tests: 0 };

  // the things, and the script against them
  const P = await import('../js/ascript/plain-objects.js'), { compile } = await import('../js/ascript/lang.js'), { declsOf } = await import('../js/ascript/package.js'), base = pathToFileURL(`${dir}/`);
  let objects;
  if (m.objects.endsWith('.json')) {
    const d = json(m.objects); if (!d) return { id, wrong, notes, tests: 0 };
    for (const w of P.problems(d, m)) bad(`${m.objects}: ${w}`);
    for (const t of d.things || []) for (const s of t?.sounds || []) if (s?.file && !files.includes(s.file)) bad(`${m.objects}: ${t.id} sounds ${s.file}, which isn't here`);
    // (a point on the floor is one to stand at: not in a wall)
    if (!wrong.length) for (const t of d.things) {
      const s = S[t.place], b = s.in && world.objects.find((o) => o.id === (S[s.in]?.find?.building ?? s.in)); if (!b) continue;
      const y = ((s.yaw || 0) * Math.PI) / 180, th = b.walls?.thickness ?? 0.2;
      for (const [p, [px, py, pz]] of Object.entries(t.points || {})) { if (py !== 0) continue; const x = s.at[0] + Math.cos(y) * px + Math.sin(y) * pz, z = s.at.at(-1) - Math.sin(y) * px + Math.cos(y) * pz; if (x < th || z < th || x > b.size[0] - th || z > b.size[1] - th) bad(`${m.objects}: ${t.id}'s point "${p}" is at [${x.toFixed(2)}, ${z.toFixed(2)}] in the ${b.id}, in its wall or beyond it (walls ${th} m thick): is scenery.${t.place}'s "yaw" right? 0 faces +z, 90 faces +x`); }
    }
    for (const t of d.things || []) for (const p of t?.parts || []) if (p?.model && !files.includes(p.model)) bad(`${m.objects}: ${t.id} uses ${p.model}, which isn't here`);
    if (!wrong.length && d.figures) { const { LOOKS } = await import('../js/looks.js'), { BODIES } = await import('../js/avatar.js'), all = [...Object.keys(LOOKS), ...BODIES.map((b) => b[0])]; for (const f of d.figures.who) if (!all.includes(f.body)) bad(`${m.objects}: the figure ${f.id} is a "${f.body}", which there isn't (${Object.keys(LOOKS).join(', ')})`); }
    if (!wrong.length) objects = P.objectsOf(d);
  } else try { objects = await import(new URL(m.objects, base).href); } catch (e) { bad(`${m.objects}: ${e.message}`); }
  if (!existsSync(join(dir, m.script))) bad(`${m.script}: the file is missing`);
  if (wrong.length) return { id, wrong, notes, tests: 0 };
  for (const e of compile(read(join(dir, m.script)), declsOf(m, objects)).errors) bad(`${m.script}:${e.line}: ${e.msg}`);
  const { ACTION_NAMES } = await import('../js/avatar.js');
  for (const [c, C] of Object.entries(objects.clips || {})) for (const v of C.variants || []) for (const a of [v.action, v.play]) if (a && !ACTION_NAMES.includes(a)) bad(`${m.objects}: the clip "${c}" uses the movement "${a}", which the player doesn't have (${ACTION_NAMES.join(', ')}: what each does is in docs/activity-guide.md)`);
  if (wrong.length) return { id, wrong, notes, tests: 0 };

  // played
  const T = existsSync(join(dir, 'tests.json')) ? json('tests.json') : null, longest = Math.max(0, ...Object.values(objects.clips || {}).flatMap((C) => Object.values(C.markers || {}).filter(Number.isFinite)));
  const warn = console.warn, warned = []; console.warn = (...a) => warned.push(a.map((x) => x?.message ?? String(x)).join(' ')); const info = console.info; console.info = () => {};
  let tests = 0;
  try {
    if (T && !Array.isArray(T.tests)) bad('tests.json: "tests" must be a list');
    if (!T) { notes.push('no tests.json: everything that can be tapped was tapped once'); }
    const list = [...(T ? T.tests || [] : [{ name: 'everything tapped once', all: true }]), { name: 'two visitors tap at the same moment', both: true }];
    // (each in a world of its own, all at once: a script's waits take their real time)
    await Promise.all(list.map(async (t, i) => {
      const W = new World(ActivityHost, dir, m, longest, patience, world);
      try {
        if (t.both) {
          const hasAnnounce = files.some((f) => f.endsWith('.act') && /^\s*announce\b/m.test(read(join(dir, f))));   // (told to all: no sign of two successes)
          const A = await W.join('Ann'), B = await W.join('Bea'), ids = W.targets(A).map((x) => x.id);
          if (Array.isArray(m.where)) for (const x of W.targets(A)) if (Math.hypot(x.pos[0] - m.where[0], x.pos[2] - m.where[2]) > (m.reach ?? 15)) { bad(`manifest.json: "where" is [${m.where}], but ${x.id} is at [${x.pos.map((v) => +v.toFixed(1))}], beyond "reach"`); break; } else if (Math.hypot(x.pos[0] - m.where[0], x.pos[2] - m.where[2]) < 0.6) { bad(`manifest.json: "where" is at ${x.id} itself: put it a few steps away, where a visitor can stand and see it`); break; }
          for (const x of ids.slice(0, 6)) {
            const was = JSON.stringify(W.shared(A)); A.said.length = B.said.length = 0;
            W.tap(A, x); W.tap(B, x); await W.settle();
            const a = W.shared(A), b = W.shared(B), odd = Object.keys(a).find((k) => a[k] !== b[k]); if (odd) throw new Error(`${x}: Ann then has ${odd} ${a[odd]}, and Bea ${b[odd]}`);
            const same = A.said.at(-1); if (same && A.said.join('|') === B.said.join('|') && !hasAnnounce && JSON.stringify(a) !== was) notes.push(`when two tap ${x} at the same moment, both are told "${same}": is that right?`);
          }
          return;
        }
        if (t.all) { const A = await W.join('Ann'); for (const x of W.targets(A)) { W.tap(A, x.id); await W.settle(); } } else await play(W, t.steps || []); tests++; }
      catch (e) { bad(`test "${t.name || i + 1}": ${e.message}`); }
      finally { W.close(); }
    }));
  } finally { console.warn = warn; console.info = info; }
  for (const w of new Set(warned)) bad(`while playing: ${w}`);
  return { id, wrong, notes, tests };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), quiet = args.includes('--quiet'), dirs = args.filter((a) => !a.startsWith('--')); let failed = false;
  if (args.includes('--places')) { const t = await places(dirs[0] || 'castle'); console.log(t ?? `no world ${dirs[0]} here`); process.exit(t ? 0 : 1); }
  if (!dirs.length) { console.log('node tools/check-activity.mjs <package folder> ...'); process.exit(2); }
  for (const d of dirs) {
    const r = await checkActivity(d); failed ||= r.wrong.length > 0;
    if (r.wrong.length) { console.log(`${r.id}: ${r.wrong.length} thing${r.wrong.length > 1 ? 's' : ''} to put right`); for (const w of r.wrong) console.log(`  - ${w}`); }
    else if (!quiet) console.log(`${r.id}: ready (${r.tests} test${r.tests === 1 ? '' : 's'} passed)`);
    if (!quiet) for (const n of r.notes) console.log(`  note: ${n}`);
  }
  process.exit(failed ? 1 : 0);
}
