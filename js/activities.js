// Activities (notes/castle-activities.md; Dave, 14 Dec): things visitors can do in a world, alone or together,
// each a package in js/activities/<id>/: a manifest (manifest.json, checked against schemas/activity.schema.json)
// and its scripts, in two parts kept apart:
//   rules:  pure and deterministic, the same in every page: initial(), apply(state, entry), legal(state, move, who).
//           The state is what the shared entries make it; nothing about how it looks.
//   stage:  this page's showing of it: props (drawn and moved by id), targets (what can be tapped), use (a target
//           tapped), update (each frame, from the state and the shared clock), card and status (words), leave.
//
// The host here is the only way an activity reaches the world (the ctx it is given): it loads the packages a scene
// accepts, settles clicks on their targets, walks the visitor there, checks a move against the rules before it is
// sent, keeps the shared state (py/serve.py "act": a keyed map per activity, the latest value for a key winning),
// and cleans up: a visitor who walks away is let go (the activity's leave), claims are released, and a scene change
// clears everything. Activities are trusted code for now (API 1.0, our own); others' would run in a Worker
// (notes/activity-modules-review.md).
//
// A scene accepts activities in scene.json world.activities, and the page loads them all (Dave, 31 Dec: "so I don't need
// to set all the flags"); ?activities=candles,horses: some of them; ?activities=0: none.

import { CardTable } from './card-dealer.js';
import { composeTRS, multiply, transformPoint } from './mat4.js';

export const API = '1.2';
/** The skills the host offers (ctx.skills, and the manifest's roles' skills): 1.1 added face, reach and shot. */
export const SKILLS = new Set(['walkTo', 'carry', 'face', 'reach', 'shot', 'step', 'play']);   // (1.2: play)

/**
 * A world's list of activities (scene.json world.activities): an id, or { id, as, settings } where the world sets one up its own way (Dave, 31 Dec: chess in the park's cafe, by modern
 * rules only). settings: fields of the manifest to put in place of its own (title, describe, where, reach), and scenery, merged thing by thing. as: a name of its own, for a second
 * one in the same world (its state is kept apart). Map: name -> { id, settings }.
 */
export const listed = (list = []) => new Map(list.map((e) => (typeof e === 'string' ? [e, { id: e }] : [e.as || e.id, e])));
/** The manifest as a world has it. */
export function settled(m, name, { settings } = {}) {
  if (!settings && name === m.id) return m;
  const { title = m.title, describe = m.describe, where = m.where, reach = m.reach, scenery = {} } = settings || {}, S = { ...m.scenery };
  for (const [k, v] of Object.entries(scenery)) S[k] = { ...S[k], ...v };
  return { ...m, id: name, title, describe, where, reach, scenery: S };
}
/** The activities to load in this scene: those it accepts and the page asks for. */
/** `drafts`: on this machine only (the page says so), "draft:<id>" loads a package being made, which no world has accepted yet. */
export function wanted(scene, params, { drafts = false } = {}) {
  const accepted = [...listed(scene?.world?.activities).keys()], ask = params.get('activities') || '1';
  const mine = drafts ? ask.split(',').map((s) => /^\s*draft:([a-z0-9][a-z0-9-]*)\s*$/.exec(s)?.[1]).filter(Boolean) : [];
  if (mine.length) return [...new Set([...mine, ...accepted.filter((id) => ask.split(',').includes(id))])];
  if (!accepted.length || ask === '0') return [];
  if (ask === '1' || ask === 'all') return accepted;
  const want = ask.split(',').map((s) => s.trim());
  // (an activity rewritten as an activity script, on trial: "<id>-script" in place of <id>; docs/activity-scripts.md)
  return [...accepted.filter((id) => want.includes(id)), ...want.filter((w) => /^[\w-]+-script$/.test(w) && accepted.includes(w.slice(0, -7)))];
}

/** A light check of a manifest (the full one: schemas/activity.schema.json); a reason it can't load, or null. */
export function checkManifest(m, id) {
  if (!m || typeof m !== 'object') return 'not an object';
  if (m.id !== id) return `its id is "${m.id}", not "${id}"`;
  for (const k of ['title', 'api', 'version', 'roles']) if (!(k in m)) return `no ${k}`;
  if (!m.scripts && !m.script) return 'no scripts';
  const [ma, mi] = String(m.api).split('.').map(Number), [ha, hi] = API.split('.').map(Number);
  if (ma !== ha || mi > hi) return `written for API ${m.api}; this page has ${API}`;
  for (const [r, role] of Object.entries(m.roles)) for (const k of role.skills || []) if (!SKILLS.has(k) && !/^clip:/.test(k)) return `role ${r} needs the skill "${k}", not offered here`;
  if (m.script) { if (!/^[\w-]+\.act$/.test(m.script) || !/^[\w-]+\.(js|json)$/.test(m.objects || '')) return 'an activity script is a .act file, with its objects in a .json (or .js) file, in its own folder'; }
  else if (!/^[\w-]+\.js$/.test(m.scripts)) return 'scripts must be a .js file in its own folder';
  return null;
}

export class ActivityHost {
  /**
   * page: what the scene player lends the activities: { renderer, model(), site(), scene(), me() (my feet, or null),
   * walkTo(pos, then), ray(x, y) → { eye, d }, whereOf(to) → [x, y, z], now() (the server's clock, ms),
   * presence, sceneKey(), animals(), setStatus(text), busy() (the tour or the lobby: no card), panel (an element) }
   */
  constructor(page) {
    this.page = page; this.acts = []; this.all = []; this.claims = new Map(); this.card = null; this.cardKey = ''; this.small = new Map();   // small: the activities whose card I have made small -> what it said then
    this.refs = 0; this.pending = new Map();      // (my changes awaiting the server's answer: ref → { a, key, done })
  }

  /** Load the packages (manifest, then scripts); those that fail are reported and left out. */
  /** `ids`: those to take part in; `scenery`: others whose things are only there to be seen (Dave, 18 Dec: "The votive
   * candle stand is missing in the chapel. Please restore it": a world's furniture stays in it with its activities off),
   * shown as everyone's shared state leaves them, with nothing to tap, no card and no row in the panel. */
  async load(ids, scenery = []) {
    this.clear(); const world = listed(scenery); scenery = [...world.keys()];
    // an activity on trial as a script stands in for the one it rewrites, which isn't loaded even to be seen
    const trial = new Set(ids.filter((id) => id.endsWith('-script')).map((id) => id.slice(0, -7)));
    ids = ids.filter((id) => !trial.has(id));
    const all = [...ids, ...scenery.filter((id) => !ids.includes(id) && !trial.has(id))];
    const out = await Promise.all(all.map(async (name) => {
      const id = world.get(name)?.id ?? name;
      try {
        const base = this.page.baseOf?.(id) ?? new URL(`./activities/${id}/`, import.meta.url);   // (baseOf: the checker's, for a package kept elsewhere)
        const r = await fetch(new URL('manifest.json', base));
        if (!r.ok) throw new Error(`manifest: HTTP ${r.status}`);
        const own = await r.json(), why = checkManifest(own, id);
        if (why) throw new Error(why);
        const manifest = settled(own, name, world.get(name));
        const mod = manifest.script ? await (await import('./ascript/package.js')).makePackage(manifest, base) : (await import(new URL(manifest.scripts, base).href)).default;
        if (!mod?.rules || !mod?.stage) throw new Error('its scripts give no rules and stage');
        const a = this.#make(manifest, mod); a.still = !ids.includes(name); return a;
      } catch (e) { console.warn(`activity ${name}:`, e); if (ids.includes(name)) this.page.setStatus(`Activity ${name} not loaded: ${e.message}`); return null; }
    }));
    this.all = out.filter(Boolean); this.acts = this.all.filter((a) => !a.still);
    this.#panel();
    return this.acts.length;
  }

  #make(manifest, mod) {
    const page = this.page, host = this;
    const a = { id: manifest.id, manifest, rules: mod.rules, stage: mod.stage, entries: {}, state: mod.rules.initial(), engaged: false, centre: null };
    const prefix = `act:${a.id}:`;
    a.ctx = {
      id: a.id, manifest,
      get model() { return page.model(); }, get site() { return page.site(); },
      local: {},                                                    // this visitor's own (not shared), cleared on leaving
      now: () => page.now(),
      me: () => page.me(),
      state: () => a.state,
      /** Who I am to the others: { id, name } (the name the server made mine, so no two here share it). */
      who: () => ({ id: page.presence.id, name: page.presence.name || 'You' }),
      /** A building of the site by id: its frame (x along the width, z along the depth, from its corner) to the world. */
      building(bid) {
        const spec = page.site()?.objects?.find((o) => o.id === bid);
        if (!spec) return null;
        const yaw = ((spec.yaw ?? 0) * Math.PI) / 180, [W, D] = spec.size;
        const M = multiply(composeTRS([spec.at[0], 0, spec.at[1]], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], [1, 1, 1]), composeTRS([-W / 2, 0, -D / 2], [0, 0, 0, 1], [1, 1, 1]));
        const floor = (x, z) => page.model()?.nav?.support(x, z, 1.5) ?? 0.15;
        return {
          spec, yaw, M,
          /** [x, z] or [x, y, z] in the building's frame (y above its floor) → the world. */
          at(p) { const [x, y, z] = p.length === 2 ? [p[0], 0, p[1]] : p, w = transformPoint(M, [x, 0, z]); return [w[0], floor(w[0], w[2]) + y, w[2]]; }
        };
      },
      lights: (p) => page.model()?.lightsAt?.(p)?.lights ?? null,
      /** One of the world's surface pictures by name (site.json "surfaces"): { image, tile (m) }, or null. */
      surface: (name) => page.model()?.pictures?.[name] ?? null,
      draw: (name, m) => page.renderer.setDrawMatrix(prefix + name, m),
      propId: (name) => prefix + name,
      animals: () => page.animals(),
      walkTo: (pos, then) => page.walkTo(pos, then),
      /** Is my avatar walking a route now (a walkTo on its way)? */
      walking: () => page.walking?.() ?? false,
      /** Skills (API 1.1): face(point); reach(point, { hand, dur, peak }) → resolves at its height; shot({ from, look,
       * hold, move }) → a camera cutaway, resolves true when done (false: skipped or not possible); step(point, { face }) →
       * a step or two to a spot close by. An action made in the pose tool (js/avatar.js ACTIONS) brings the tip of what is held to
       * reach's point, and reach resolves there with the seconds left. */
      skills: page.skills || {},
      /** A figure of the activity's own (API 1.2), drawn in this page: figure(name, { body, pos, yaw, look, seat }) stands one there, or sits it on `seat`
       *  (moved or turned by calling again), figure(name, null) takes it away. Named within the activity. */
      figure: (name, spec, o) => page.figure?.(`${manifest.id}:${name}`, spec, o),
      /** Who sits on one of the activity's seats (a thing with `sit`), in this page: their avatar (js/avatar.js: startSeated,
       *  pinchWorld), mine, another visitor's or a figure of the activity's, once they are down; or null. */
      sitter: (thing) => page.sitter?.(thing) ?? null,
      /** A visitor's avatar in this page, by the id the server gives a change's maker (`by`): mine or another's, or null. */
      /** Where the other visitors stand, as this page has them. */
      others: () => page.others?.() ?? [],
      /** The other visitors, as this page has them: [{ id, name, pos, seated }]. */
      about: () => page.about?.() ?? [],
      myId: () => page.presence.id,
      seated: () => page.seated?.() ?? false,
      /** The avatar of a figure of the activity's own, once it is there and down on its seat. */
      figureAvatar: (name) => page.figureAvatar?.(`${manifest.id}:${name}`) ?? null,
      avatarOf: (id) => page.avatarOf?.(id) ?? null,
      /** My card for this activity made small for a while (ms), when something is to be seen where it is. */
      aside: (ms) => host.#aside(a.id, ms),
      /** While I see through my own eyes: { pos, dir (a unit vector: where my view points), av (my avatar) }; else null. */
      eyes: () => page.eyes?.() ?? null,
      /** Where my avatar's hand (R or L) holds things, as last drawn: { pos, fwd, up, side, yaw } (js/avatar.js
       * handFrame), or null (no avatar): for a prop held in the hand (a taper, a scoop). */
      hand: (side = 'R') => page.hand?.(side) ?? null,
      /** Would this move be allowed now? A reason it wouldn't, or null (send checks again). */
      check(key, val) {
        const who = { id: page.presence.id, name: page.presence.name || 'me', now: page.now() };
        const ok = a.rules.legal ? a.rules.legal(a.state, { key, val }, who) : true;
        return ok === true ? null : typeof ok === 'string' ? ok : 'not allowed now';
      },
      say: (text) => { page.setStatus(text); host.#tell(text); },
      /** A sound at a place in the world (js/activity-sound.js): { make | url, pos, level, reach }. */
      sound: (s) => page.sound?.(s),
      /** Take part (the host lets me go, by leave, once I walk beyond the manifest's reach). */
      engage() { a.engaged = true; },
      /** A move, checked by the rules, then shared: key set to val (null removes it). A reason it was refused, or null. */
      send(key, val, { lease = false } = {}) {
        const who = { id: page.presence.id, name: page.presence.name || 'me', now: page.now() };
        const ok = a.rules.legal ? a.rules.legal(a.state, { key, val }, who) : true;
        if (ok !== true) return typeof ok === 'string' ? ok : 'not allowed now';
        // shown at once; the server's echo (its time) replaces it
        host.#entry(a, key, val === null ? null : { val, t: who.now, by: who.id, name: who.name });
        if (page.presence.connected) page.presence.sendAct(page.sceneKey(), a.id, key, val, lease);
        return null;
      },
      /** A move judged on what this page has seen (seen: the stamp of the value it was judged on, 0 for none): shown at
       * once, and refused by the server if someone changed it since (docs/chess-activity-plan.md 4.1). A promise of
       * null (kept), or why not ("someone got there first": what is there now is put back). Without the server: kept. */
      sendIf(key, val, { seen = 0, lease = false } = {}) {
        const who = { id: page.presence.id, name: page.presence.name || 'me', now: page.now() };
        const ok = a.rules.legal ? a.rules.legal(a.state, { key, val }, who) : true;
        if (ok !== true) return Promise.resolve(typeof ok === 'string' ? ok : 'not allowed now');
        if (!page.presence.connected) { host.#entry(a, key, val === null ? null : { val, t: who.now, by: who.id, name: who.name }); return Promise.resolve(null); }
        const ref = ++host.refs, prev = a.entries[key];
        host.#entry(a, key, val === null ? null : { val, t: who.now, by: who.id, name: who.name, pending: ref, base: seen });
        return new Promise((resolve) => {
          const timer = setTimeout(() => { host.pending.delete(ref); resolve(null); }, 5000);   // (no answer: left as shown)
          host.pending.set(ref, { a, key, prev, done: (why) => { clearTimeout(timer); host.pending.delete(ref); resolve(why); } });
          page.presence.sendAct(page.sceneKey(), a.id, key, val, lease, { if: seen, ref });
        });
      },
      /** The dealer (py/cards.py): cards whose faces only their holder is told. view(): the table as I may see it, or null; do({ op, … }):
       * asked of it, resolves to null (done) or why not. My key for the places I hold is added here, so they are mine again after a lost connection. */
      cards: {
        view: () => host.tables.get(`${page.sceneKey()}|${a.id}`) ?? null,
        do: (what) => host.#askDealer(a, what)
      },
      /** Claim something shared between activities (a horse, a seat): true if it is mine now (free, or held by a
       * lower priority, which is told by its stage.preempted). */
      claim(what) {
        const c = host.claims.get(what), pr = manifest.precedence?.priority ?? 0;
        if (c && c.act !== a && c.priority >= pr) return false;
        if (c && c.act !== a) c.act.stage.preempted?.(c.act.ctx, what);
        host.claims.set(what, { act: a, priority: pr });
        return true;
      },
      release(what) { if (host.claims.get(what)?.act === a) host.claims.delete(what); },
      /** This browser's own saved progress for the activity (localStorage). */
      store: {
        get() { try { return JSON.parse(localStorage.getItem(`scenery.act.${page.sceneKey()}.${a.id}`) || 'null'); } catch { return null; } },
        set(v) { try { localStorage.setItem(`scenery.act.${page.sceneKey()}.${a.id}`, JSON.stringify(v)); } catch { /* full */ } }
      }
    };
    return a;
  }

  /** The props of every activity, for renderer.setScene's extra list (ids 'act:<activity>:<name>'). */
  props() {
    const out = [];
    for (const a of this.all) {
      try { for (const p of a.stage.props?.(a.ctx) || []) { if (!String(p.id).startsWith(`act:${a.id}:`)) throw new Error(`prop ${p.id} is not its own`); out.push(p); } }
      catch (e) { console.warn(`activity ${a.id}: props`, e); }
    }
    return out;
  }

  // ---- the dealer's tables, each as I may see it
  tables = new Map();
  /** (a new connection: the tables there are now are told next) */
  clearCards() { this.tables.clear(); this.askedBack = new Set(); }
  #cardKey(id) {
    const at = `scenery.cards.${this.page.sceneKey()}.${id}`; let k = null;
    try { k = sessionStorage.getItem(at); if (!k) { k = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem(at, k); } } catch { k = this.ownKey ??= `k${Math.random()}`; }
    return k;
  }
  onCards(m) {
    const p = m.ref != null && this.pending.get(m.ref), at = `${m.scene}|${m.act}`;
    if (m.type === 'cards') {
      if (m.table) this.tables.set(at, { ...m.table, me: this.page.presence.id ?? 'me' }); else this.tables.delete(at);
      // (a place kept for me since my connection was lost: asked for once)
      const a = this.all.find((x) => x.id === m.act), kept = m.table && Object.values(m.table.seats).some((q) => q.away);
      if (a && kept && m.scene === this.page.sceneKey() && !(this.askedBack ??= new Set()).has(at)) { this.askedBack.add(at); this.#askDealer(a, { op: 'back' }); }
    }
    p?.done?.(m.type === 'cards' ? null : m.why || 'refused');
  }
  #askDealer(a, what) {
    const page = this.page, m = what.op === 'sit' || what.op === 'back' ? { ...what, key: this.#cardKey(a.id) } : what, scene = page.sceneKey(), at = `${scene}|${a.id}`;
    if (!page.presence.connected) {   // (no meeting: a dealer of this page's own)
      const T = (this.ownTables ??= new Map()).get(at) ?? new CardTable(), why = T.do(page.presence.id ?? 'me', page.presence.name || 'You', m);
      if (!why) { this.ownTables.set(at, T); this.onCards({ type: 'cards', scene, act: a.id, table: Object.keys(T.seats).length ? T.view(page.presence.id ?? 'me') : null }); if (!Object.keys(T.seats).length) this.ownTables.delete(at); }
      return Promise.resolve(why);
    }
    const ref = ++this.refs;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(ref); resolve('No answer from the server'); }, 5000);
      this.pending.set(ref, { done: (why) => { clearTimeout(timer); this.pending.delete(ref); resolve(why); } });
      page.presence.sendCards(scene, a.id, m, ref);
    });
  }

  /** The shared state of this scene's activities (the welcome: world.acts { act: { key: entry } }). */
  setShared(acts = {}) {
    for (const a of this.all) { a.entries = { ...(acts[a.id] || {}) }; this.#derive(a); }
  }
  /** A change from the server ({ act, key, val, t, by, name }). */
  onAct(m) {
    const a = this.all.find((x) => x.id === m.act);
    if (a) this.#entry(a, m.key, m.val === null ? null : { val: m.val, t: m.t, by: m.by, name: m.name, ...(m.lease != null ? { lease: m.lease } : {}) });
    const p = m.ref != null && m.by === this.page.presence.id && this.pending.get(m.ref);
    if (p) p.done(null);
  }
  /** One of my changes refused by the server: true if it was one awaiting its answer here (what is there now put back,
   * and the run that made it told why), so the page needn't say so itself. */
  onRefused(m) {
    const p = m.ref != null && this.pending.get(m.ref);
    if (!p) return false;
    if (m.stale) this.#entry(p.a, p.key, m.entry ? { val: m.entry.val, t: m.entry.t, by: m.entry.by, name: m.entry.name, ...(m.entry.lease != null ? { lease: m.entry.lease } : {}) } : null);
    else this.#entry(p.a, p.key, p.prev ?? null);           // (refused for another reason: as it was)
    p.done(m.why || 'refused');
    return true;
  }
  #entry(a, key, e) {
    if (e === null) delete a.entries[key]; else a.entries[key] = e;
    this.#derive(a);
  }
  /** The rules' state: the entries applied in the order of their times (then keys), so the same in every page. */
  #derive(a) {
    let s = a.rules.initial();
    for (const [key, e] of Object.entries(a.entries).sort((x, y) => x[1].t - y[1].t || (x[0] < y[0] ? -1 : 1))) {
      try { s = a.rules.apply(s, { key, ...e }); } catch (err) { console.warn(`activity ${a.id}: apply ${key}`, err); }
    }
    a.state = s;
  }

  /** A click: the nearest target of any activity on the ray, nearer than `behind` (the floor or a door's distance);
   * an action (walk there if need be, then use it), or null. Of an activity's fine targets (small ones close together, as the
   * candles on a stand) the one closest to the ray, before its others, which are round them. */
  pick(x, y, behind = Infinity) {
    if (!this.acts.length) return null;
    const { eye, d } = this.page.ray(x, y);
    let best = null;
    for (const a of this.acts) {
      for (const t of this.#targets(a)) {
        const r = t.r ?? 0.3, o = [t.pos[0] - eye[0], t.pos[1] - eye[1], t.pos[2] - eye[2]];
        const along = o[0] * d[0] + o[1] * d[1] + o[2] * d[2];
        if (along <= 0) continue;
        const off2 = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - along * along;
        if (off2 > r * r) continue;
        const hit = along - Math.sqrt(r * r - off2);
        if (hit >= behind + 0.3) continue;
        const fine = !!t.fine, same = best?.a === a;
        if (!best || (same && fine !== best.fine ? fine : same && fine ? off2 < best.off2 : hit < best.t)) best = { t: hit, a, target: t, fine, off2 };
      }
    }
    // a surface of an activity's, as a table for what I carry (Dave, 29 Dec: "When carrying the jug a tap on the table signifies a request to put it down on the table at that location")
    for (const a of this.acts) {
      let S = null; try { S = a.stage.surface?.(a.ctx, { eye, d, hit: best?.a === a ? { target: best.target, off: Math.sqrt(best.off2) } : null }); } catch (e) { console.warn(`activity ${a.id}: surface`, e); }
      if (S && S.t < behind + 0.3 && (!best || best.a === a || S.t < best.t)) return Object.assign(() => { try { S.use(); } catch (e) { console.warn(`activity ${a.id}: surface`, e); } }, { inPlace: !!S.here, t: S.t });
    }
    if (!best) return null;
    // (used where I am, seated or not: a piece on the board from the stool; else the page gets me up first)
    const me = this.page.me(), go = () => this.go(best.a, best.target);
    go.inPlace = !!me && Math.hypot(me[0] - best.target.pos[0], me[2] - best.target.pos[2]) <= Math.min(best.target.reach ?? 1.6, 1.6) || !!best.target.here?.();   // (here: from my seat, however far: asked for)
    go.t = best.t;
    return go;
  }
  /** The activities' things that are seats of the world's (a stool at the chess board): [{ a, thing, live }]. */
  seats() {
    const out = [];
    for (const a of this.all) { let ts = []; try { ts = a.stage.seats?.(a.ctx) || []; } catch (e) { console.warn(`activity ${a.id}: seats`, e); } for (const thing of ts) out.push({ a, thing, live: !a.still }); }
    return out;
  }
  #targets(a) { try { return a.stage.targets?.(a.ctx, a.state) || []; } catch (e) { console.warn(`activity ${a.id}: targets`, e); return []; } }

  /** Use a target: at once within its reach, else walk to a free spot beside it first. */
  go(a, target) {
    const me = this.page.me();
    const use = () => { try { a.stage.use(a.ctx, target, a.state); } catch (e) { console.warn(`activity ${a.id}: use`, e); } };
    if (me && Math.hypot(me[0] - target.pos[0], me[2] - target.pos[2]) <= (target.reach ?? 1.6) && Math.abs(me[1] - (target.floor ?? me[1])) < 1.5) { use(); return; }
    const spot = target.spot || this.#spotBeside(target, me);
    if (!spot) { this.page.setStatus('No room to stand there'); return; }
    this.page.walkTo(spot, { act: use, label: target.label });
  }
  #spotBeside(t, me) {
    const nav = this.page.model()?.nav; if (!nav) return null;
    const fy = t.floor ?? nav.support(t.pos[0], t.pos[2], t.pos[1]);
    const toward = me ? Math.atan2(me[0] - t.pos[0], me[2] - t.pos[2]) : 0;
    for (const dist of [0.7, 0.9, 1.1, 1.3]) {
      for (let k = 0; k < 16; k++) {
        const ang = toward + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const x = t.pos[0] + Math.sin(ang) * dist, z = t.pos[2] + Math.cos(ang) * dist;
        if (nav.isFree(x, fy, z)) return [x, fy, z];
      }
    }
    return null;
  }

  /** Each frame: the activities' staging, letting go of a visitor who walked away, and the card. */
  update(dt) {
    const me = this.page.me();
    let near = null;
    for (const a of this.all) {
      try { a.stage.update?.(a.ctx, a.state, dt); } catch (e) { if (!a.warned) { a.warned = true; console.warn(`activity ${a.id}: update`, e); } }
      if (a.still) continue;                              // (only to be seen)
      a.centre ??= this.page.whereOf(a.manifest.where);
      if (!a.centre && a.manifest.where && !a.noWhere) { a.noWhere = true; console.warn(`activity ${a.id}: no "${a.manifest.where}" in this world`); }
      if (a.engaged && me && a.centre && Math.hypot(me[0] - a.centre[0], me[2] - a.centre[2]) > (a.manifest.reach ?? 15)) this.leave(a, 'walked away');
      if (!me) continue;
      for (const t of this.#targets(a)) {
        const dd = Math.hypot(me[0] - t.pos[0], me[2] - t.pos[2]);
        if (dd < (t.near ?? 2.0) && Math.abs(me[1] - (t.floor ?? me[1])) < 1.5 && (!near || dd < near.d)) near = { a, t, d: dd };
      }
    }
    this.#showCard(near, me);
    if ((this.panelT = (this.panelT || 0) - dt) <= 0) { this.panelT = 0.5; this.#panelStatus(); }
  }

  /** Let the visitor go from an activity: its leave (put down what was carried), its claims released. */
  leave(a, why) {
    try { a.stage.leave?.(a.ctx, why); } catch (e) { console.warn(`activity ${a.id}: leave`, e); }
    for (const [w, c] of [...this.claims]) if (c.act === a && !c.shared) this.claims.delete(w);
    a.ctx.local = {}; a.engaged = false;
  }

  /** What an activity says, on the screen for a few seconds: the page's own line for it is in the side panel, mostly shut (26 Dec). */
  #tell(text) {
    if (!text || this.page.inLobby?.() || !globalThis.document?.body) return;
    this.#style();
    if (!this.said) { this.said = document.createElement('div'); this.said.id = 'act-say'; this.said.setAttribute('role', 'status'); document.body.append(this.said); }
    this.said.textContent = text; this.said.classList.add('on');
    clearTimeout(this.saidT); this.saidT = setTimeout(() => this.said.classList.remove('on'), 3000 + text.length * 45);
  }

  #showCard(near, me) {
    const busy = this.page.busy();
    let spec = null;
    if (!busy && me) {
      for (const a of this.acts) {
        const c = a.stage.card?.(a.ctx, a.state, near?.a === a ? near.t : null);
        if (c) { spec = { ...c, a }; break; }
      }
      if (!spec && near) spec = { a: near.a, text: near.t.label, buttons: [{ label: near.t.verb || 'Do it', run: () => this.go(near.a, near.t) }] };
    }
    const key = spec ? `${spec.a.id}|${spec.text}|${(spec.buttons || []).map((b) => b.label).join(',')}|${(spec.hand?.cards || []).map((c) => `${c.id}${c.apart ? '+' : ''}${c.on ? '*' : ''}`).join()}` : '';
    if (key === this.cardKey) { this.cardRuns = spec?.buttons; return; }
    this.cardKey = key; this.cardRuns = spec?.buttons;
    const el = this.#cardEl();
    el.classList.toggle('on', !!spec); this.cardAct = spec?.a || null; this.cardText = spec?.text;
    if (!spec) return;
    this.#cardSize();
    el.querySelector('.t').textContent = spec.text;
    el.querySelector('.n').textContent = spec.a.manifest.title;
    this.#hand(el.querySelector('.h'), spec);
    const bs = el.querySelector('.b'); bs.innerHTML = '';
    (spec.buttons || []).forEach((b, i) => {
      const btn = document.createElement('button'); btn.textContent = b.label;
      btn.onclick = (e) => { e.stopPropagation(); try { this.cardRuns?.[i]?.run(); } catch (err) { console.warn('activity card', err); } this.cardKey = null; };   // (null: drawn again next frame, card or none)
      bs.append(btn);
    });
  }
  /** My own cards, large, over the words (a card game's: { picture, cards: [{ id, n, label, apart, on }], tap(id) }). */
  #hand(el, spec) {
    const h = spec.hand; el.innerHTML = ''; el.classList.toggle('on', !!h?.cards.length); this.card.classList.toggle('hand', !!h?.cards.length); if (!h) return;
    for (const c of h.cards) {
      const b = document.createElement('button'); b.setAttribute('aria-label', c.label); b.title = c.label; b.className = `${c.on ? 'on' : ''} ${c.apart ? 'apart' : ''}`;
      b.style.backgroundImage = `url("${h.picture}")`; b.style.setProperty('--x', c.n % 9); b.style.setProperty('--y', Math.floor(c.n / 9));
      b.onclick = (e) => { e.stopPropagation(); try { h.tap(c.id); } catch (err) { console.warn('activity card', err); } }; el.append(b);
    }
  }
  /** Small (its title alone) or whole; a dot if it has something new to say since it was made small. */
  #cardSize() {
    const el = this.card, id = this.cardAct?.id, small = this.small.has(id);
    el.classList.toggle('small', small); el.classList.toggle('new', small && this.small.get(id) !== this.cardText);
    el.setAttribute('aria-expanded', String(!small)); el.title = small ? 'Show the activity' : 'Click away from the buttons to make this small';
  }
  /** The card made small for ms, to see past it (ctx.aside), then whole again; not if I have made it small, or whole, myself meanwhile. */
  #aside(id, ms) {
    if (this.small.has(id) || !this.card) return;
    this.small.set(id, this.cardText); this.#cardSize(); const said = this.small.get(id);
    setTimeout(() => { if (this.small.get(id) === said && this.small.delete(id) && this.card) this.#cardSize(); }, ms);
  }
  /** A tap on the card away from its buttons (Dave, 21 Dec): small, so as to see past it; on the small one: whole again. Kept for that activity while in the scene. */
  #cardTap(e) {
    // (anywhere but on a button; Dave, 31 Dec: "should minimise it if you don't tap on a button". A finger that just missed one, in the gap between two, does nothing)
    if (!this.cardAct || e.target.closest?.('button') || [...this.card.querySelectorAll('button')].some((b) => { const r = b.getBoundingClientRect(); return r.width && e.clientX > r.left - 4 && e.clientX < r.right + 4 && e.clientY > r.top - 4 && e.clientY < r.bottom + 4; })) return;
    const id = this.cardAct.id; if (!this.small.delete(id)) this.small.set(id, this.cardText);
    this.#cardSize();
  }
  #cardEl() {
    if (this.card) return this.card;
    this.#style();
    const el = this.card = document.createElement('div');
    el.id = 'act-card'; el.setAttribute('role', 'status');
    el.innerHTML = '<span class="h"></span><span class="n"></span><span class="t"></span><span class="b"></span><span class="m" aria-hidden="true"></span>'; el.tabIndex = 0;
    for (const ev of ['pointerdown', 'pointerup', 'click']) el.addEventListener(ev, (e) => e.stopPropagation());
    el.addEventListener('click', (e) => this.#cardTap(e));
    el.addEventListener('keydown', (e) => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); this.#cardTap(e); } });
    document.body.append(el);
    return el;
  }
  #style() {
    if (!document.getElementById('act-card-style')) {
      const st = document.createElement('style'); st.id = 'act-card-style';
      st.textContent = `#act-card { position: fixed; left: 50%; bottom: 132px; transform: translateX(-50%); max-width: min(560px, 86vw); z-index: 30;
        display: none; align-items: center; gap: 12px; padding: 9px 12px; border-radius: 10px; background: rgba(15,20,30,0.9);
        border: 1px solid rgba(255,255,255,0.16); color: #f1f5f9; font: 14px -apple-system, sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
        #act-card.on { display: flex; }
        #act-say { position: fixed; left: 50%; top: calc(92px + env(safe-area-inset-top, 0px)); transform: translateX(-50%); max-width: min(480px, 84vw); z-index: 30; padding: 8px 14px; border-radius: 10px;
          background: rgba(15,20,30,0.86); color: #f1f5f9; font: 15px/1.35 -apple-system, sans-serif; text-align: center; pointer-events: none; opacity: 0; transition: opacity 0.3s; }
        #act-say.on { opacity: 1; }
        #act-card { cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
        #act-card .m::before { content: '\\25be'; color: #94a3b8; } #act-card.small .m::before { content: '\\25b4'; } #act-card.new .m::before { content: '\\25cf \\25b4'; color: #fcd34d; }
        #act-card.small .t, #act-card.small .b { display: none; } #act-card.small { padding: 10px 14px; }
        #act-card .n { color: #fcd34d; font-size: 12px; white-space: nowrap; }
        #act-card .b { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; max-width: 62%; }   /* (many buttons wrap onto a second row: the chess board's card) */
        #act-card button { background: #b45309; color: #fff; border: 0; border-radius: 6px; padding: 6px 11px; cursor: pointer; white-space: nowrap; font-size: 13px; }
        #act-card button:hover { background: #d97706; }
        /* (a hand of cards: py/cards_atlas.py's picture, nine across, each 227 by 341 of its 2048) */
        #act-card .h { display: none; } #act-card.hand:not(.small) { flex-wrap: wrap; max-width: min(640px, 92vw); } #act-card:not(.small) .h.on { display: flex; order: 0; flex: 1 0 100%; justify-content: center; padding-top: 12px; --w: 62px; --s: 40px; }
        #act-card .h button { flex: none; box-sizing: border-box; width: var(--w); height: calc(var(--w) * 1.502); margin-right: calc(var(--s) - var(--w)); padding: 0; border-radius: 5px; background-color: #fff; background-size: calc(var(--w) * 9.022) auto;
          background-position: calc(var(--x) * var(--w) * -1) calc(var(--y) * var(--w) * -1.502); box-shadow: -1px 0 3px rgba(0,0,0,0.45); touch-action: manipulation; }
        #act-card .h button:last-child { margin-right: 0; } #act-card .h button.apart { margin-left: 12px; } #act-card .h button.on { transform: translateY(-12px); outline: 3px solid #fcd34d; }
        /* phones: low down, clear of the chess board, the words above their buttons (Dave, 24 Dec: "on a phone, it gets in the way of the chess board, and needs to be positioned near the bottom of the window") */
        @media (max-width: 600px), (max-height: 500px) {
          #act-card { bottom: calc(72px + env(safe-area-inset-bottom, 0px)); box-sizing: border-box; padding: 7px 10px; gap: 6px 10px; font-size: 13px; line-height: 1.3; }
          #act-card button { padding: 8px 10px; }
          body:has(#act-card.on) :is(#selfview, #selfview-show) { top: 68px; bottom: auto; }   /* (the card has their place) */
        }
        @media (max-width: 600px) { #act-card:not(.small) .h.on { --w: 50px; --s: calc((100vw - 126px) / 10); } #act-card .h button.apart { margin-left: 6px; } }
        @media (max-height: 500px) and (min-width: 601px) { #act-card:not(.small) .h.on { --w: 40px; --s: 15px; } #act-card .h button.apart { margin-left: 5px; } }
        /* held sideways: down the right-hand side, beside the board */
        @media (max-height: 500px) and (min-width: 601px) {
          #act-card { left: auto; right: 8px; transform: none; }
          #act-card.on:not(.small) { width: min(240px, calc(50vw - 150px)); flex-wrap: wrap; max-height: calc(100dvh - 130px); overflow-y: auto; touch-action: pan-y; }
          #act-card .b button { padding: 6px 9px; }
          body:has(#act-card.on) :is(#selfview, #selfview-show) { right: auto; left: 8px; }
        }
        @media (max-width: 600px), (max-height: 500px) {
          #act-card .t { order: 1; flex: 1 0 100%; } #act-card .m { margin-left: auto; }
          #act-card .b { order: 2; flex: 1 0 100%; max-width: none; justify-content: flex-start; }
        }
        @media (max-width: 600px) {
          #act-card.on:not(.small) { width: calc(100vw - 16px); max-width: none; flex-wrap: wrap; }
        }
        .act-row { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #cbd5e1; margin-top: 5px; }
        .act-row .s { flex: 1; color: #94a3b8; font-size: 11px; }
        .act-row button { width: auto; }`;
      document.head.append(st);
    }
  }

  /** The panel's list: each activity, where, how it stands, and Go. */
  #panel() {
    const P = this.page.panel; if (!P) return;
    this.#style();
    P.innerHTML = '';
    P.style.display = this.acts.length ? '' : 'none';
    if (!this.acts.length) return;
    const h = document.createElement('label'); h.innerHTML = '<span>Activities</span>'; P.append(h);
    for (const a of this.acts) {
      const row = document.createElement('div'); row.className = 'act-row';
      row.innerHTML = '<span class="ti"></span><span class="s"></span><button>Go</button>';
      row.querySelector('.ti').textContent = a.manifest.title;
      row.title = a.manifest.describe || '';
      row.querySelector('button').onclick = () => { const p = this.page.whereOf(a.manifest.where); if (p) this.page.walkTo(p, null); else this.page.setStatus(`No way to ${a.manifest.where}`); };
      a.row = row; P.append(row);
    }
  }
  #panelStatus() {
    for (const a of this.acts) {
      if (!a.row) continue;
      let s = ''; try { s = a.stage.status?.(a.ctx, a.state) || ''; } catch { /* */ }
      const el = a.row.querySelector('.s'); if (el.textContent !== s) el.textContent = s;
    }
  }

  /** A scene left: every visitor let go, every claim released, the card and the list gone. */
  clear() {
    for (const a of this.acts) if (a.engaged) this.leave(a, 'scene left');
    for (const a of this.all) { try { a.stage.unload?.(a.ctx); } catch { /* */ } }
    this.acts = []; this.all = []; this.claims.clear();
    this.said?.classList.remove('on'); this.card?.classList.remove('on'); this.cardKey = ''; this.cardAct = null; this.small.clear();
    if (this.page.panel) { this.page.panel.innerHTML = ''; this.page.panel.style.display = 'none'; }
  }
}
