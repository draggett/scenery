// An activity written as an activity script (docs/activity-scripts.md; Dave, 19 Dec: "Start stage 1 of the activity
// scripts"), made into what js/activities.js expects of any activity: { rules, stage }. The package's manifest names its
// script ("script": "x.act") and its objects ("objects": "objects.js"); the objects module is ours for now (made in
// the workshop later) and says what the things are, where, and how they look (or "objects.json", the same as plain data: plain-objects.js):
//
//   kinds    { candle: { count, props: { lit: { type, start, seen } }, points: [...], label, verb } }  (lang.js decls)
//   clips    { 'light candle': { markers: { touch: 'reach' }, variants: [{ tag, action, madeAt, stand, face, slide, view, byName }] } }
//            a marker is 'reach' (when the hand arrives) or a time into the clip in seconds; a variant reaches with a recorded
//            movement (action) or plays one of the pose tool's clips as it was made (play); view: 'side' or (ctx, { spot,
//            ahead, target, owner }) → a camera shot; an animal's clip: { animal: name or (thing, target) → name }
//   layout(ctx) → { things: [{ id, kind, name, pos, frame, points: { wick: [x, y, z] }, fixed: { row: 'front' }, target }] }
//            frame: { toW([x, y, z]) → world, yaw, floor }: the points are in it
//   props(ctx, L) → the drawn props;  draw(ctx, L, view) each frame;  card(view, near) and status(view) → words
//
// Shared state: a property seen by everyone is one key "<thing>.<prop>" → { v, until } (the time of the entry is the
// server's), so a late joiner sees it, and its lifetime ends by the server's clock. Holder and page properties stay in
// this page. A `set` carries the versions of the shared properties its run tested: if one changed meanwhile, the set
// is refused, here and by the server (py/serve.py "if"), and the step waits for the server's answer, so of two visitors
// changing it at once one gets the else line. A kind's rules box (objects.js kinds.<kind>.rules: asks and verbs) answers
// questions from the thing's properties, and its verbs make their changes as sets do (docs/chess-activity-plan.md 4.2).

import { POUR, FILL, DOWN, UP, turnFor, takeBy, handOf, putOff, handleWay } from './carry.js';
import { place } from '../activities/props.js';
import { getUp, lap, acrossOf, isDown, wide, standing, askButton, askedOfMe, step, inReach, cupBefore, inHandOf, tooFar, askFor, inIt, tableAt, mine } from './passing.js';
import { compile } from './lang.js';
import { loadObjects } from './plain-objects.js';
import { Script, VerbFail, Cancelled } from './run.js';

export async function makePackage(manifest, base) {
  let objects = await loadObjects(manifest, base);
  if (objects.configure) objects = { ...objects, ...await objects.configure(manifest) };   // (as the world has set it up: js/activities.js settled)
  const text = await (await fetch(new URL(manifest.script, base))).text();
  await libraryEvents(objects.clips || {}, manifest.id);
  const decls = declsOf(manifest, objects), roles = decls.roles;
  const { tree, errors } = compile(text, decls);
  if (errors.length) {
    for (const e of errors) console.warn(`${manifest.id}/${manifest.script}:${e.line}: ${e.msg}`);
    throw new Error(`its script has ${errors.length} error${errors.length > 1 ? 's' : ''}: line ${errors[0].line}: ${errors[0].msg}`);
  }
  const tapped = new Set(tree.handlers.filter((h) => h.event.k === 'tap').map((h) => h.event.kind));
  const shared = (kind, p) => (objects.kinds[kind]?.props?.[p]?.seen || 'everyone') === 'everyone' && !objects.kinds[kind]?.props?.[p]?.fixed;

  const rules = {
    initial: () => ({ p: {} }),
    apply(s, e) {
      const m = /^([\w-]+)\.([\w-]+)$/.exec(e.key);
      if (!m) return s;
      const st = e.pending ? e.base : e.t;                  // (the server's stamp: a change shown before its answer keeps the one it was judged on)
      if (e.val === null) return { p: { ...s.p, [e.key]: { reset: true, t: e.t, st } } };   // (back to its start, as of t: set … until)
      if (typeof e.val !== 'object') return s;
      return { p: { ...s.p, [e.key]: { v: e.val.v, until: e.val.until ?? null, t: e.t, st, by: e.by } } };
    },
    legal: (s, { key, val }) => (/^[\w-]+\.[\w-]+$/.test(key) && (val === null || typeof val === 'object') ? true : 'not a property')
  };

  /** Each page's script, with the host it acts through (run.js). */
  function setup(ctx) {
    if (ctx.script) return ctx.script;
    const local = new Map(), held = new Map();
    const L = () => objects.layout(ctx);
    // (my figure; its name is mine as the others see it, so a package can keep who plays which side)
    const meFig = () => ({ id: 'me', kind: Object.keys(roles)[0] || 'visitor', me: true, name: ctx.who?.().name || 'You' });
    const byId = (id) => L()?.things.find((t) => t.id === id) ?? null;
    const decl = (thing, p) => (thing.me !== undefined || roles[thing.kind] ? decls.figure.props?.[p] : objects.kinds[thing.kind]?.props?.[p]);
    const thaw = (v) => (typeof v === 'string' && v.startsWith('@') ? byId(v.slice(1)) : Array.isArray(v) ? v.map(thaw) : v);
    const freeze = (v) => (v && typeof v === 'object' && 'id' in v ? `@${v.id}` : Array.isArray(v) ? v.map(freeze) : v);
    /** A shared property's entry, its lifetime over or not. */
    const entry = (thing, p) => { const e = ctx.state()?.p?.[`${thing.id}.${p}`]; return e && !e.reset && (e.until == null || ctx.now() < e.until) ? e : null; };
    /** When a shared property took the value it has now, by the server's clock: the entry's time, or its lifetime's end
     * (docs/activity-scripts.md 10.2). Every page has the same, so random choices made from it are the same. */
    const since = (thing, p) => { const e = ctx.state()?.p?.[`${thing.id}.${p}`]; return !e ? null : e.reset || e.until == null || ctx.now() < e.until ? e.t : e.until; };
    /** The server's stamp of a shared property's value (0: never set), as a change to it is judged on. */
    const stamp = (thing, p) => { const e = ctx.state()?.p?.[`${thing.id}.${p}`]; return e ? e.st ?? e.t : 0; };
    const start = (thing, p) => { const d = decl(thing, p); return d?.start ?? (p === 'shown' ? true : p === 'name' ? thing.name ?? '' : null); };
    // a kind's rules box (docs/chess-activity-plan.md 4.2): its questions read the thing's properties through this view,
    // so a run's reads are noted as any others, and a change it makes is judged on them
    const box = (thing) => objects.kinds[thing.kind]?.rules ?? null;
    const view = (thing, run) => ({ thing, get: (p) => host.prop(thing, p, run), prop: (t, p) => host.prop(t, p, run), things: (k) => host.objects(k) });
    const host = {
      objects: (k) => (L()?.things || []).filter((t) => t.kind === k),
      ask(thing, q, args, run) { const Q = box(thing)?.asks?.[q]; if (!Q) throw new VerbFail(`the ${thing.kind} can't be asked that`); return Q.of(view(thing, run), args); },
      why(thing, q, args, run) { const Q = box(thing)?.asks?.[q]; return Q?.why?.(view(thing, run), args) || null; },
      prop(thing, p, run) {
        const Q = /^[\w-]+$/.test(p) && box(thing)?.asks?.[p];
        if (Q) return Q.of(view(thing, run), {});
        const d = decl(thing, p);
        if (d?.dealt) return ctx.cards?.view() ?? null;                     // (the dealer's table, as I may see it: py/cards.py)
        if (d?.fixed || (thing.fixed && p in thing.fixed)) return thaw(thing.fixed?.[p] ?? null);
        if (roles[thing.kind] || !shared(thing.kind, p)) { const k = `${thing.id}.${p}`; return local.has(k) ? local.get(k) : start(thing, p); }
        const e = entry(thing, p);
        run?.reads.set(`${thing.id}.${p}`, stamp(thing, p));
        if (p === 'taken' && ctx.carried?.(thing)) return !!e && !isDown(e, ctx.now());   // (in someone's hand: js/ascript/carry.js)
        if (p === 'away' && ctx.carried?.(thing)) return !!entry(thing, 'taken');        // (not at its own place: in a hand, or set down somewhere)
        if (e && p === inIt(thing) && !entry(thing, 'taken')) return start(thing, p);   // (back at its own place, by whatever way: empty)
        return e ? thaw(e.v) : start(thing, p);
      },
      setProp(thing, p, v, { ms = 0, run = null, reset = false } = {}) {
        const key = `${thing.id}.${p}`;
        if ((p === 'taken' || p === 'away') && ctx.carried?.(thing)) throw new Error(`"${p}" goes by who holds it: use hold and put back`);
        if (roles[thing.kind] || !shared(thing.kind, p)) {
          const was = host.prop(thing, p);
          if (reset) local.delete(key); else local.set(key, v);
          const now = host.prop(thing, p);
          if (now !== was) queueMicrotask(() => script.fire({ k: 'becomes', thing, prop: p, value: now }));
          return null;
        }
        // (only if unchanged since the run tested it: here, and on the server, which refuses it if the value it was judged
        // on has changed since, so two quick visitors can't both have it; docs/chess-activity-plan.md 4.1)
        const seen = run?.reads.has(key) ? run.reads.get(key) : stamp(thing, p);
        if (run?.reads.has(key) && stamp(thing, p) !== seen) return 'changed';
        const val = reset ? null : { v: freeze(v), until: ms ? ctx.now() + ms : null };
        // (held: mine while I am here, cleared by the server when I leave, as a seat at a game; docs/chess-activity-plan.md 4.5)
        const lease = !!decl(thing, p)?.held;
        if (!ctx.sendIf) return ctx.send(key, val, { lease });
        return ctx.sendIf(key, val, { seen, lease }).then((why) => { if (!why && run) run.reads.set(key, stamp(thing, p)); return why; });
      },
      point(thing, name) {
        const local = thing.points?.[name];
        if (!local) throw new VerbFail(`the ${thing.kind} has no point ${name}`);
        const frame = frameNow(ctx, thing); return { point: name, owner: frame === thing.frame ? thing : { ...thing, frame, down: true }, local, pos: frame.toW(local) };
      },
      pos: (x) => (x.point ? x.pos : roles[x.kind] ? (x.me ? ctx.me() : null) : x.pos),
      holds: (f, t) => held.get(f.id) === t.id,
      heldBy: (t) => [...held].find(([, id]) => id === t.id)?.[0] ?? null,
      verb: (run, who, name, args, on) => {
        // a rules box's verb: the changes it asks for, made as sets are (judged on what the run read); else the host's verbs
        const R = Object.entries(box(who)?.verbs || {}).find(([pat]) => pat.split(' {')[0].split(' [')[0] === name);
        return R ? rulesVerb(R[1], who, args, run) : verb(ctx, objects, held, run, who, name, args, on);
      },
      say: (run, text) => ctx.say(text),
      /** To every visitor, each page saying it for itself; not to those who come later (what happened more than 10 s ago isn't news). */
      announce: (run, text) => { if (run.since == null || ctx.now() - run.since < 10000) ctx.say(text); },
      log: (e) => { console.warn(`${manifest.id}/${manifest.script}:${e.line}: ${e.msg}`); ctx.say(`The activity's script stopped at line ${e.line}: ${e.msg}`); },
      now: () => ctx.now()
    };
    async function rulesVerb(V, who, args, run) {
      const changes = V.run(view(who, run), args);
      if (typeof changes === 'string') throw new VerbFail(changes);
      // (asked of the dealer, one after another: { dealer: [{ op, … }] })
      if (changes?.dealer) { for (const m of changes.dealer) { const no = await ctx.cards.do(m); if (no) throw new VerbFail(no); } return; }
      for (const [p, v] of Object.entries(changes || {})) {
        const why = await host.setProp(who, p, v, { run });
        if (why) throw new VerbFail(V.refused || 'Someone else moved first');
      }
    }
    const script = new Script(tree, decls, host);
    ctx.heldMap = held; ctx.script = script; ctx.host = host; ctx.meFig = meFig; ctx.entryOf = entry; ctx.stampOf = stamp; ctx.carried = (t) => !!t?.d?.held; ctx.putBack = (t) => { if (held.get('me') === t.id) held.delete('me'); return inHand(ctx, t, null); }; ctx.sinceOf = since; ctx.last = new Map();
    return script;
  }

  /** What the objects module draws from: properties now, lifetimes, and who holds what. */
  const view = (ctx) => ({
    prop: (thing, p) => ctx.host.prop(thing, p),
    /** What the objects' layout made, for things described as data (plain-objects.js). */
    get layout() { return ctx.cacheL; },
    entry: (thing, p) => ctx.entryOf(thing, p),
    heldByMe: (thing) => ctx.host.heldBy(thing) === ctx.meFig().id,
    now: () => ctx.now(),
    things: (k) => ctx.host.objects(k),
    /** My figure (its name as the others see it), and a rules box's answer about a thing. */
    me: () => ctx.meFig(),
    ask: (thing, q, args = {}) => ctx.host.ask(thing, q, args),
    /** The clip my avatar is playing for the script: { clip, t0, target } or null. */
    playing: () => ctx.playing ?? null
  });

  const L_ = (ctx, id) => objects.layout(ctx)?.things.find((t) => t.id === id) ?? null;
  const stage = {
    props(ctx) { setup(ctx); const Lx = objects.layout(ctx); return Lx ? objects.props(ctx, Lx) : []; },
    targets(ctx) {
      const Lx = objects.layout(ctx); if (!Lx) return [];
      return Lx.things.filter((t) => tapped.has(t.kind) && t.target).map((t) => ({ id: t.id, thing: t, pos: downAt(ctx, t) ? frameNow(ctx, t).toW(t.d.tap?.at || t.d.centre || [0, 0, 0]) : t.target.pos || t.pos, r: t.target.r ?? 0.3, fine: !!t.target.fine,
        floor: t.frame?.floor, reach: Infinity, near: t.target.near ?? 0, here: () => tooFar(ctx, t), label: t.target.label || t.name || t.kind, verb: t.target.verb }));
    },
    surface(ctx, ray) { return tableTop(ctx, ray); },
    use(ctx, t) {
      const script = setup(ctx);
      ctx.engage(); if (askFor(ctx, t.thing)) return;       // (from my seat, out of reach: passed to me)
      script.fire({ k: 'tap', who: ctx.meFig(), thing: t.thing });
    },
    update(ctx, s, dt) {
      const script = setup(ctx), Lx = objects.layout(ctx); if (!Lx) return;
      drinks(ctx);
      // shared properties that changed (by anyone, or a lifetime over) are `becomes` events, here as in every page
      // (and a rules box's one-word questions, board.turn, whose answers follow from shared properties; compared as text,
      // for a list answer would be new each time)
      for (const t of Lx.things) for (const p of [...Object.keys(objects.kinds[t.kind]?.props || {}), ...Object.keys(objects.kinds[t.kind]?.rules?.asks || {}).filter((q) => /^[\w-]+$/.test(q))]) {
        const asked = !objects.kinds[t.kind]?.props?.[p];
        if (!asked && !shared(t.kind, p)) continue;
        const key = `${t.id}.${p}`, v = ctx.host.prop(t, p), first = !ctx.last.has(key);
        const was = !first ? ctx.last.get(key) : asked ? v : objects.kinds[t.kind].props[p].start ?? null;
        ctx.last.set(key, v);
        if (v === was || (Array.isArray(v) && JSON.stringify(v) === JSON.stringify(was))) continue;
        // (on joining too: catching up with what is so). Stamped with when it became so, by the server's clock: the same
        // in every page, so that random choices in the handlers are the same, and clips are where others see them
        const at = ctx.sinceOf(t, p);
        script.fire({ k: 'becomes', thing: t, prop: p, value: v, since: at, stamp: at == null ? null : `${manifest.id}|${key}|${at}` });
      }
      // the visitor walked off while a run moved them: it stops (its finally still runs)
      const me = ctx.me(), mv = script.moving.get(ctx.meFig().id);
      if (mv && me && mv.stillAt && Math.hypot(me[0] - mv.stillAt[0], me[2] - mv.stillAt[2]) > 0.6) script.release(ctx.meFig());
      step(ctx, (t) => stage.use(ctx, { thing: t }));
      objects.draw?.(ctx, Lx, view(ctx), dt);
    },
    card(ctx, s, near) {
      { const asked = askedOfMe(ctx); if (asked) return asked; }   // (someone at my table would like the jug)
      let ask = askButton(ctx, (t) => stage.use(ctx, { thing: t })); if (ask?.of && ask.of === near?.thing) ask = null;   // (its own card has the button)
      const far = !!near && tooFar(ctx, near.thing); if (far && ask && !ask.of) ask = null;   // (the one button asks for it)
      const down = setDown(ctx) ?? ask, alone = () => (down ? { text: ask ? ask.text : `You are carrying ${down.name}: tap the table where you want it`, buttons: [down] } : null), more = (c) => (c && down ? { ...c, buttons: [...c.buttons, down] } : c);   // (what I carry, set down on the table I am at)
      if (!near) return alone();
      setup(ctx);
      const c = objects.card?.(view(ctx), near.thing);
      if (c === null) return alone();
      const text = c && typeof c === 'object' ? c.text : c, verb = c && typeof c === 'object' && 'verb' in c ? c.verb && far ? near.thing.d.held.asks : c.verb : near.verb;   // (the objects may leave the button out)
      // (or several buttons, each one of the thing's events, by me: "when board resigned by visitor")
      if (c && typeof c === 'object' && Array.isArray(c.buttons)) return more({ text: text || near.label, buttons: c.buttons.map((b) => ({ label: b.label, run: () => { const sc = setup(ctx); ctx.engage(); sc.fire({ k: 'event', thing: near.thing, name: b.event, by: ctx.meFig() }); } })),
        // (my own cards, shown large on it: a tap on one is a tap on that thing)
        ...(c.hand ? { hand: { ...c.hand, tap: (id) => { const t = L_(ctx, id); if (t) stage.use(ctx, { thing: t }); } } } : {}) });
      return more({ text: text || near.label, buttons: verb ? [{ label: verb, run: () => stage.use(ctx, near) }] : [] });
    },
    /** The things that are seats of the world's (their `sit`: { at, yaw, h, front, table, label }), for the page to add. */
    seats(ctx) { const Lx = objects.layout(ctx); return Lx ? Lx.things.filter((t) => t.sit) : []; },
    status(ctx) { setup(ctx); return objects.status?.(view(ctx)) || ''; },
    leave(ctx) { ctx.script?.release(ctx.meFig(), 'walked away'); if (ctx.heldMap) { const t = thingOf(ctx, ctx.heldMap.get(ctx.meFig().id)); ctx.heldMap.delete(ctx.meFig().id); if (t) inHand(ctx, t, null).catch(() => {}); } },
    unload(ctx) { ctx.script?.stopAll('unloaded'); }
  };
  return { rules, stage, tree, decls };
}

/** What the checker is told of a package: its roles, the figure, its kinds and its clips' markers and variants. */
export function declsOf(manifest, objects) {
  const roles = Object.fromEntries(Object.keys(manifest.roles || {}).map((r) => [r, 'figure']));
  const clips = Object.fromEntries(Object.entries(objects.clips || {}).map(([k, c]) => [k, { markers: Object.keys(c.markers || {}), variants: (c.variants || []).map((v) => v.tag).filter(Boolean) }]));
  return { roles, figure: objects.figure || { props: {}, points: [] }, kinds: objects.kinds, clips };
}

/** For the pose tool: the events of library clips that the approved packages (js/activities/packages.json) react to,
 * [{ id, title, clip, library, markers }], read from their scripts (each "play" line and the "on" lines under it), so it
 * can warn before one is renamed or deleted (Dave, 19 Dec: "a warning before renaming an event that an approved package
 * uses"). A package that can't be read is left out. */
export async function eventUses() {
  const root = new URL('../activities/', import.meta.url), list = (await (await fetch(new URL('packages.json', root))).json()).packages || [];
  const out = await Promise.all(list.map(async (id) => {
    try {
      const base = new URL(`${id}/`, root), manifest = await (await fetch(new URL('manifest.json', base))).json();
      const objects = await loadObjects(manifest, base), text = await (await fetch(new URL(manifest.script, base))).text();
      const { tree } = compile(text, declsOf(manifest, objects)), by = new Map();
      (function walk(x) {
        if (!x || typeof x !== 'object') return;
        if (typeof x.clip === 'string' && Array.isArray(x.on)) { const m = by.get(x.clip) || new Set(); x.on.forEach((o) => m.add(o.marker)); by.set(x.clip, m); }
        for (const v of Object.values(x)) walk(v);
      })(tree.handlers.concat(tree.procs || []));
      return [...by].filter(([c]) => objects.clips?.[c]?.library).map(([c, m]) => ({ id, title: manifest.title, clip: c, library: objects.clips[c].library, markers: [...m] }));
    } catch (e) { console.info(`activity ${id}: its clips' events could not be read (${e.message})`); return []; }
  }));
  return out.flat();
}

/** A clip made in the pose tool names its library clip (library: 'pour-oats'): its events, placed there, are its markers,
 * in place of the times typed into objects.js, so the checker knows the names that were made (Dave, 19 Dec: "now work on
 * updating the pose editor"). Without the server (a page served as files) or with no events placed yet, the typed ones. */
async function libraryEvents(clips, id) {
  await Promise.all(Object.entries(clips).filter(([, c]) => c.library).map(async ([name, c]) => {
    try {
      const r = await fetch(`/clips/get?from=library&id=${encodeURIComponent(c.library)}`, { credentials: 'same-origin' });
      const ev = r.ok ? (await r.json())?.clip?.events : null;
      if (!Array.isArray(ev) || !ev.length) return;
      const reach = Object.fromEntries(Object.entries(c.markers || {}).filter(([, w]) => w === 'reach'));
      c.markers = { ...reach, ...Object.fromEntries(ev.filter((e) => typeof e?.name === 'string' && Number.isFinite(e.t)).map((e) => [e.name, e.t])) };
      c.fromLibrary = true;
      // its first contact (a hand or a tip arriving, where it was from where the figure starts): where to stand for it
      const touch = ev.find((e) => e.by && Array.isArray(e.at) && e.at.length === 3 && e.at.every(Number.isFinite));
      if (touch) c.contact = { name: touch.name, t: touch.t, at: touch.at, what: touch.what };
    } catch (e) { console.info(`${id}: the clip "${name}" keeps its own markers (${e.message})`); }
  }));
}

// ---------------------------------------------------------------- verbs (section 7: each with its contract)

/** Take a thing in my hand, or do something with it there, as everyone sees it (js/ascript/carry.js); refused if someone else has it. v: null, it goes back. */
async function inHand(ctx, thing, v) {
  if (!ctx.carried?.(thing)) return;
  const e = ctx.entryOf(thing, 'taken'), key = `${thing.id}.taken`;
  if (v === null) { if (e && e.by === ctx.myId?.()) ctx.send(key, null); return; }
  if (e?.v?.use === 'pass' && !isDown(e, ctx.now())) throw new VerbFail(`${thing.name || `the ${thing.kind}`} is being passed`);
  if (e && e.by !== ctx.myId?.() && !isDown(e, ctx.now())) throw new VerbFail(`Someone else has ${thing.name || `the ${thing.kind}`}`);
  if (v === true && isDown(e, ctx.now())) v = takenUp(ctx, thing, e.v.at, e.v.yaw);   // (taken up from where it was set down)
  else if (v === true && !e && lifts(thing)) v = takenUp(ctx, thing, r3(thing.base), +thing.turn.toFixed(3));   // (or from its own place: the hand goes to its handle, leaning as far as that takes, and up with it)
  else if (v?.use && e && e.by === ctx.myId?.()) v = { ...v, ...inHandOf(e) };   // (poured from or filled in the hand it is in)
  else if (v === true && handOf(e?.v) === 'L') return;   // (it is carried again by itself, in that hand)
  const why = await ctx.sendIf(key, { v, until: null }, { seen: ctx.stampOf(thing, 'taken'), lease: true });
  if (why) throw new VerbFail(`Someone else took ${thing.name || `the ${thing.kind}`} first`);
}
/** Taken up by its handle from where it stands, turned first with both hands if its handle is not easily come at from where I am. */
function takenUp(ctx, thing, at, yaw) {
  const av = ctx.avatarOf?.(ctx.myId?.()), way = handleWay(thing.d.held), up = thing.d.held.stands ? getUp(ctx, thing, av, { at, yaw }) : null, pos = up?.pos ?? av?.pos, { hand, turn } = !pos ? { turn: null } : thing.d.held.pours ? takeBy(at, yaw + way, pos, av.yaw) : { turn: turnFor(at, yaw + way, pos, av.yaw) }, rise = up?.secs ?? 0;
  return { use: 'up', ...(hand === 'L' ? { hand } : {}), at, yaw: turn ? +(turn.to - way).toFixed(3) : yaw, ...(turn ? { turn } : {}), ...(rise ? { rise } : {}), secs: +(rise + putOff(turn) + UP).toFixed(3) };
}
/** Seated with a full cup before me: I drink from it by myself, now and then, as the others do (Dave, 29 Dec: "My avatar when sitting at a table with a mug of his/her own should drink like the others"); not one I have put down myself, till I sit down again. */
function drinks(ctx) {
  const now = performance.now(); if (now - (ctx.drinkAt ?? 0) < 500) return; ctx.drinkAt = now;
  if (!ctx.seated?.() || !ctx.sendIf) { ctx.satAt = ctx.cupLeft = null; return; } ctx.satAt ??= now;
  const me = ctx.meFig().id; if (ctx.heldMap.has(me)) ctx.handFull = now;
  if (now - ctx.satAt < 3000 || now - (ctx.handFull ?? 0) < 3000 || ctx.reachingCup || ctx.asking || ctx.script.runs.size) return;
  const cup = cupBefore(ctx); if (!cup || cup.id === ctx.cupLeft) return;
  ctx.reachingCup = true; inHand(ctx, cup, true).then(() => ctx.heldMap.set(me, cup.id), () => {}).finally(() => { ctx.reachingCup = false; });
}
/** Is it a thing with a handle, taken up and set down with the hand on it. */
const lifts = (t) => !!(t?.d?.held?.at && (t.d.held.stands || t.d.held.sips)), r3 = (p) => p.map((n) => +n.toFixed(3));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Where a thing stands that someone set down: { at, yaw }, or null: it is in a hand, or in its own place. */
const downAt = (ctx, t) => { const e = ctx.carried?.(t) ? ctx.entryOf(t, 'taken') : null; return isDown(e, ctx.now()) ? e.v : null; };
/** A thing's frame where it is now. */
function frameNow(ctx, t) {
  const d = downAt(ctx, t); if (!d) return t.frame;
  const M = place(d.at, d.yaw); return { yaw: d.yaw, floor: t.frame.floor, toW: ([x, y, z]) => [0, 1, 2].map((k) => M[k] * x + M[4 + k] * y + M[8 + k] * z + M[12 + k]) };
}
/** A free place on a table within my reach for what I carry, seated half way across it, so that others reach it too (Dave, 29 Dec: "midway between my side of the table and the other side to make it easier for others to pick up"), and before my right side: { at, yaw }, or null (Dave, 27 Dec: "a button on the activity pane to set the jug down on the table"). */
export function roomOn(ctx, thing, want = null) {     // (want: as near to there as can be, on that table; on one's feet the hand is 12 cm nearer than the jug's middle)
  const L = ctx.cacheL, me = ctx.me?.(), av = ctx.avatarOf?.(ctx.myId?.()); if (!me || !L?.tables?.length) return null;
  const r = wide(thing), hand = Math.hypot(thing.d.held.at[0], thing.d.held.at[2]), seated = !!ctx.seated?.(), X = handOf(ctx.entryOf?.(thing, 'taken')?.v) === 'L' ? -1 : 1; let best = null, score = 9;   // (X: -1 for the left hand)
  // (what stands on the tables now: the things there, and what the world itself has put on them)
  const there = standing(ctx, thing);
  for (const T of L.tables) {
    if (want && tableAt(L, want) !== T) continue;
    if (Math.abs(T.base[1] - me[1] - 0.8) > 0.4 || Math.hypot(T.base[0] - me[0], T.base[2] - me[2]) > 1 + Math.max(...T.size) / 2) continue;
    const mid = lap(T, seated && av?.pos ? av.pos : me, av), arm = X < 0 ? Object.assign([...mid.l], { reach: mid.reach }) : mid, yaw0 = seated && av ? av.yaw : Math.atan2(T.base[0] - me[0], T.base[2] - me[2]);
    const w = want && T.toL(want), along = (k) => { const out = [], m = T.size[k ? 1 : 0] / 2 - r - 0.01; for (let v = -m; v <= m + 0.01; v += 0.04) out.push(v); if (w) out.push(Math.max(-m, Math.min(m, w[k ? 2 : 0]))); return out; }, zs = along(1);
    for (const x of along(0)) for (const z of zs) {
      const at = T.toW([x, 0, z]), dx = at[0] - me[0], dz = at[2] - me[2], yaw = seated ? yaw0 : Math.atan2(dx, dz), f = [Math.sin(yaw), Math.cos(yaw)], ahead = dx * f[0] + dz * f[1], left = dx * f[1] - dz * f[0], far = Math.hypot(dx, dz);
      if (ahead < 0.25 || (seated ? Math.hypot(at[0] - f[0] * hand - arm[0], at[2] - f[1] * hand - arm[2]) > arm.reach : far > (want ? ARM + 0.1 : 0.75))) continue;
      const s = w ? Math.hypot(x - w[0], z - w[2]) : seated ? 2.5 * Math.abs([x, z][acrossOf(T, me)]) + Math.abs(left + 0.12 * X) : Math.abs(far - 0.5); if (s >= score) continue;
      const h = [at[0] - f[0] * hand, at[2] - f[1] * hand];     // (its handle, toward me)
      // (nor with a cup under my sleeve, if there is as good a place clear of it)
      const S = av ? [me[0] - 0.2 * X * Math.cos(av.yaw), me[2] + 0.2 * X * Math.sin(av.yaw)] : null, q = seated && S && !w ? there.reduce((n, o) => { const x = h[0] - S[0], z = h[1] - S[1], l = Math.hypot(x, z) || 1, t = Math.max(0, Math.min(l, ((o.p[0] - S[0]) * x + (o.p[2] - S[1]) * z) / l)); return Math.max(n, o.r + 0.05 - Math.hypot(o.p[0] - S[0] - (x / l) * t, o.p[2] - S[1] - (z / l) * t)); }, 0) * 4 : 0; if (s + q >= score) continue;
      if ([...there, ...T.keep].some((o) => Math.hypot(o.p[0] - at[0], o.p[2] - at[2]) < r + o.r + 0.04 || Math.hypot(o.p[0] - h[0], o.p[2] - h[1]) < o.r + (seated ? 0.05 : 0.035))) continue;
      best = { at: at.map((v) => +v.toFixed(3)), yaw: +yaw.toFixed(3) }; score = s + q;
    }
  }
  return best;
}
/** Carried, and not being poured from or filled just now. */
const idle = (ctx, e) => !!e && (e.v === true || (!['down', 'pass'].includes(e.v?.use) && ctx.now() - e.t > (e.v?.secs ?? 0) * 1000));
/** The card's button for it, or null: nothing in my hand that stands, or no room by me. */
function setDown(ctx) {
  const t = ctx.heldMap && thingOf(ctx, ctx.heldMap.get('me')), e = t?.d?.held?.stands && ctx.entryOf(t, 'taken'); if (!e || !idle(ctx, e) || e.by !== ctx.myId?.()) return null;
  const now = performance.now(), key = `${t.id}|${ctx.me?.()?.map((v) => v.toFixed(1))}`; if (!ctx.room || ctx.room.key !== key || now - ctx.room.t > 500) ctx.room = { key, t: now, at: roomOn(ctx, t) };
  if (!ctx.room.at) return null;
  return { label: t.d.held.stands, name: t.name, run: async () => {
    ctx.engage(); let q = roomOn(ctx, t); if (!q || ctx.heldMap.get('me') !== t.id || !idle(ctx, ctx.entryOf(t, 'taken'))) return;
    if (!ctx.seated?.()) { ctx.skills.face?.(q.at); await sleep(450); q = roomOn(ctx, t) ?? q; }
    await putDown(ctx, t, q);
  } };
}
/** Out of my hand and onto a table. */
async function putDown(ctx, t, q) {
    if (ctx.heldMap.get('me') !== t.id || !idle(ctx, ctx.entryOf(t, 'taken'))) return; ctx.heldMap.delete('me');
    // (not mine alone any more, so not gone with me: ten minutes, and it is back in its own place)
    const why = await ctx.sendIf(`${t.id}.taken`, { v: { use: 'down', ...q, secs: DOWN, ...inHandOf(ctx.entryOf(t, 'taken')) }, until: ctx.now() + 600000 }, { seen: ctx.stampOf(t, 'taken') }); if (why) ctx.say(`${t.name} could not be set down`);
}
/** Where a ray meets a table while I carry something that stands: { t (m along it), here (from my seat), use } to set it down there, or null: no table, or it is one of the other things on it that is tapped (hit: { target, off (m from its middle) }). */
function tableTop(ctx, { eye, d, hit = null }) {
  if (d[1] > -1e-3) return null; const t = ctx.heldMap && thingOf(ctx, ctx.heldMap.get('me')), e = t?.d?.held?.stands && ctx.entryOf(t, 'taken'), carrying = !!e && idle(ctx, e) && e.by === ctx.myId?.();
  if (hit && !(carrying && (hit.target.thing === t || hit.off >= wide(hit.target.thing) + 0.05))) return null;
  let best = null; for (const T of ctx.cacheL?.tables || []) { const far = (T.base[1] - eye[1]) / d[1], at = eye.map((v, i) => v + d[i] * far); if (far > 0 && (!best || far < best.t) && tableAt(ctx.cacheL, at) === T) best = { t: far, at, T }; }
  if (!best) return null; const here = !!ctx.seated?.() && best.T === mine(ctx);
  if (carrying) return { t: best.t, here, use: () => putAt(ctx, t, best.at) };
  // (nothing to set down: the table I sit at is no way through to the seat across it)
  return here ? { t: best.t, here, use: () => ctx.say(ctx.asking ? `${ctx.asking.t.name || 'It'} is on its way to you` : 'Tap a floor, a door or a seat to get up and go there') } : null;
}
/** Set it down there: from my seat, as near to there as I reach; on my feet, going to it first if need be. */
async function putAt(ctx, t, at) {
  ctx.engage(); const near = (q, m) => q && Math.hypot(q.at[0] - at[0], q.at[2] - at[2]) < m, name = t.name || `the ${t.kind}`;
  if (ctx.seated?.()) { const q = roomOn(ctx, t, at); if (!q) { ctx.say(`There is no room there for ${name}`); return; } if (!near(q, 0.2)) ctx.say('That is as near to there as you reach'); return putDown(ctx, t, q); }
  const there = async () => {
    if (ctx.heldMap.get('me') !== t.id) return; ctx.skills.face?.(at); await sleep(450); const q = roomOn(ctx, t, at);
    if (!q) { ctx.say('You can\'t reach there from here: sit down at the table'); return; } if (!near(q, 0.2)) ctx.say('That is as near to there as you reach'); return putDown(ctx, t, q);
  };
  if (near(roomOn(ctx, t, at), 0.05)) return there();
  // (in front of someone sitting there: a place nearer the table's middle)
  const T = tableAt(ctx.cacheL, at), X = handOf(ctx.entryOf(t, 'taken')?.v) === 'L' ? -1 : 1; let S = null; for (let u = 0; u <= 1 && !S; u += 0.2) S = standAt(ctx, at.map((v, i) => v + (T.base[i] - v) * u), ctx.me(), null, ARM + 0.06, X); if (!S) { ctx.say('You can\'t get near enough to there: sit down at the table'); return; }
  ctx.walkTo(S.spot, { label: 'the table', act: async () => { await ctx.skills.step?.(S.spot, { face: at }); return there(); } });
}
const STRETCH = 1.02, ARM = 0.88;   // m from one's feet to what one can still pour into on a table, bent well over, and to what the hand can take (measured 28 Dec, on the tallest and the shortest of our figures)
/** Where to stand for something on a table: { spot, ahead }, or null: nowhere near enough. want: the place its script gives, taken if it is free floor; else the easiest free place
 *  round it, near it and near me, with nobody sitting between (28 Dec: a long table has benches along it, and its mugs could not be filled by anyone standing). */
export function standAt(ctx, at, me, want = null, most = STRETCH, X = 1) {
  const nav = ctx.model?.nav, people = [...(ctx.others?.() || []), ...[...(ctx.people || [])].map((f) => ctx.figureAvatar?.(f)?.pos).filter(Boolean)];
  const free = (q) => (!nav || nav.isFree(q[0], q[1], q[2])) && !people.some((o) => {
    const dx = at[0] - q[0], dz = at[2] - q[2], l = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(l, ((o[0] - q[0]) * dx + (o[2] - q[2]) * dz) / l)), miss = Math.hypot(o[0] - q[0] - (dx / l) * t, o[2] - q[2] - (dz / l) * t); return miss < (t > 0.05 ? 0.3 : 0.45);
  });
  // (nor, if it can be helped, with someone where the arm goes (X: 1 the right, -1 the left), or the jug it carries by the side: Dave, 29 Dec: "when moving people's bodies must not brush through solid objects")
  const tight = (q) => {
    const l = Math.hypot(at[0] - q[0], at[2] - q[2]) || 1, f = [(at[0] - q[0]) / l, (at[2] - q[2]) / l], R = [-f[1] * X, f[0] * X], s = [q[0] + R[0] * 0.2, q[2] + R[1] * 0.2], jug = [q[0] + R[0] * 0.25 + f[0] * 0.36, q[2] + R[1] * 0.25 + f[1] * 0.36], L2 = (at[0] - s[0]) ** 2 + (at[2] - s[1]) ** 2 || 1; let sum = 0;
    for (const o of people) { const t = Math.max(0, Math.min(1, ((o[0] - s[0]) * (at[0] - s[0]) + (o[2] - s[1]) * (at[2] - s[1])) / L2)); sum += Math.max(0, 0.32 - Math.hypot(o[0] - s[0] - (at[0] - s[0]) * t, o[2] - s[1] - (at[2] - s[1]) * t), 0.36 - Math.hypot(o[0] - jug[0], o[2] - jug[1])); }
    return sum;
  };
  if (want && free(want.spot) && !tight(want.spot)) return want;
  let best = null, least = Infinity;
  for (let far = 0.5; far <= most; far += 0.04) for (let deg = 0; deg < 360; deg += 10) {
    const a = (deg * Math.PI) / 180, q = [at[0] + Math.sin(a) * far, me[1], at[2] + Math.cos(a) * far], cost = 3 * (far - 0.5) + 0.2 * Math.hypot(q[0] - me[0], q[2] - me[2]);
    if (cost >= least || !free(q)) continue; const c = cost + 12 * tight(q); if (c < least) { best = { spot: q, ahead: at }; least = c; }
  }
  return best;
}

/** walk to: ends on arrival; fails if there's no way, or stops if the visitor takes over. */
function walkTo(ctx, run, pos, label) {
  run.stillAt = null;                                    // (walking: not "walked off" while it lasts; set again on arrival)
  const me = ctx.me();
  if (!me) return Promise.reject(new VerbFail('You need to be in the world to do that'));
  if (Math.hypot(me[0] - pos[0], me[2] - pos[2]) < 0.35) return Promise.resolve();
  return new Promise((res, rej) => {
    let arrived = false, idle = 0;
    ctx.walkTo(pos, { act: () => { arrived = true; res(); }, label });
    const poll = setInterval(() => {
      if (arrived) { clearInterval(poll); return; }
      const walking = ctx.walking?.() ?? true;
      idle = walking ? 0 : idle + 1;
      if (idle > 6) { clearInterval(poll); rej(new Cancelled('the walk stopped')); }   // (a key, or no way there: the page says which)
    }, 250);
    run.onCancel(() => clearInterval(poll));
  });
}

const thingOf = (ctx, id) => ctx.cacheL?.things.find((t) => t.id === id) ?? null;
async function verb(ctx, objects, held, run, who, name, args, on) {
  const figure = !!who.me || who.kind === Object.keys(ctx.manifest.roles || {})[0];
  if (figure && !who.me) throw new VerbFail('Only your own avatar can be asked to act');
  switch (name) {
    case 'hold': {
      const was = held.get(who.id); if (was && was !== args.thing.id) { held.delete(who.id); await inHand(ctx, thingOf(ctx, was), null); }
      await inHand(ctx, args.thing, true); held.set(who.id, args.thing.id); return;
    }
    case 'let go': { const t = thingOf(ctx, held.get(who.id)); held.delete(who.id); if (t) await inHand(ctx, t, null); return; }
    case 'put back': if (held.get(who.id) === args.thing.id) {
      held.delete(who.id); const t = args.thing, me = ctx.me(); if (t.d?.held?.sips) ctx.cupLeft = t.id; const e = ctx.entryOf(t, 'taken');
      // (set down there with the hand on it, and then it is in its place, as if never taken)
      if (e && t.d?.held?.stands && lifts(t) && me && Math.hypot(me[0] - t.base[0], me[2] - t.base[2]) < ARM + 0.25) await ctx.sendIf(`${t.id}.taken`, { v: { use: 'down', at: r3(t.base), yaw: +t.turn.toFixed(3), secs: DOWN, ...inHandOf(e) }, until: ctx.now() + DOWN * 1000 }, { seen: ctx.stampOf(t, 'taken') });
      else await inHand(ctx, t, null);
    } return;
    case 'say': ctx.say(args.text); return;
    case 'walk to': await walkTo(ctx, run, args.where.pos, args.where.owner?.name || args.where.owner?.kind); run.stillAt = ctx.me(); return;
    case 'face': ctx.skills.face?.(args.where.pos); await sleep(400); return;
    case 'look at': ctx.skills.face?.(args.where.pos, { look: true }); await sleep(400); return;
    case 'sit on': {
      // sit down on it, facing as it faces (walking to it first; standing up first from another seat): the page's seat for
      // the thing, a seat of the world's like any chair, which others see me take
      const why = ctx.skills.sit ? ctx.skills.sit(args.thing) : 'This page can\'t sit you down';
      if (why) throw new VerbFail(why);
      return;
    }
    case 'look down on': {
      // the view from above the thing, squared to it (its frame) with my side at the foot, set a little toward me so the
      // thing sits in the upper part of the view, clear of the card below; said again, back to my own eyes. My page only
      const t = args.thing, at = t.pos || t.frame?.toW?.([0, 0, 0]), me = ctx.me();
      if (!at) return;
      let dir = [0, 0, 1];
      if (t.frame?.toL && t.frame?.toW && me) { const z = t.frame.toL(me)[2] >= 0 ? 1 : -1, o = t.frame.toW([0, 0, 0]), q = t.frame.toW([0, 0, z]); dir = [q[0] - o[0], 0, q[2] - o[2]]; }
      else if (me) { const d = Math.hypot(me[0] - at[0], me[2] - at[2]) || 1; dir = [(me[0] - at[0]) / d, 0, (me[2] - at[2]) / d]; }
      const h = t.overhead ?? 0.87, look = [at[0] + dir[0] * 0.2, at[1], at[2] + dir[2] * 0.2];
      const from = [at[0] + dir[0] * 0.3, at[1] + h, at[2] + dir[2] * 0.3];
      await ctx.skills.overview?.({ from, look });
      return;
    }
    case 'play': return figure ? playFigure(ctx, objects, run, args, on) : playAnimal(ctx, objects, run, who, args);
  }
  throw new VerbFail(`"${name}" isn't offered here yet`);
}

/** play on a figure (section 11): where to stand from the variant's recording, the variant by distance, then the clip
 * itself (the hand brought to the target: js/avatar.js), its markers as it reaches them, seen from the side if asked. */
async function playFigure(ctx, objects, run, args, on) {
  const C = objects.clips[args.clip], target = args.target;
  if (!C) throw new VerbFail(`no clip "${args.clip}"`);
  if (!target) throw new VerbFail('play … at what? (stage 1 plays clips at a point)');
  const F = target.owner.frame, choices = C.variants.filter((v) => (args.variant ? v.tag === args.variant : !v.byName));
  const v = choices.reduce((best, x) => (fit(x, target.local) < fit(best, target.local) ? x : best), choices[0]);
  const down = !!target.owner.down, inPlace = (down || ctx.seated?.()) && ctx.me() && (inReach(ctx, target.pos, target.owner.d ? thingOf(ctx, target.owner.id) : null) || (down && Math.hypot(ctx.me()[0] - target.pos[0], ctx.me()[2] - target.pos[2]) < 0.75)) ? true   // (set down by them: taken up again from where they are; Dave, 27 Dec)
    : ctx.seated?.() && ctx.me() && Math.hypot(ctx.me()[0] - target.pos[0], ctx.me()[2] - target.pos[2]) < 1.05;   // (from the stool one sits on)
  const X = v.use && handOf(ctx.entryOf?.(thingOf(ctx, ctx.heldMap?.get(run.who?.id ?? 'me')) ?? target.owner, 'taken')?.v) === 'L' ? -1 : 1;   // (in the left hand: to the other side of a tap)
  let { spot, ahead } = standFor(F, target, X < 0 && v.use === 'fill' ? { ...v, stand: [-v.stand[0], v.stand[1]] } : v, v.play ? C.contact : null, args.clip);
  const own = target.owner, mine = !!own.d?.held && ctx.heldMap?.get(run.who?.id ?? 'me') === own.id, hand = !v.play && !v.action && !v.use && lifts(own) && (mine ? !!own.d.held.stands : true);   // (hand: taken up or put back by its handle)
  const table = !v.play && !v.action && !inPlace && (v.use === 'pour' || hand);
  if (!v.play && !v.action && !inPlace && !table) ({ spot, ahead } = beside(ctx, spot, ahead, target.pos));
  const me = ctx.me(); if (!me) throw new VerbFail('You need to be in the world to do that');
  if (table) {
    const S = standAt(ctx, target.pos, me, down ? null : { spot, ahead }, hand ? ARM : STRETCH, X); if (!S) throw new VerbFail(`You can't get near enough to ${own.name || `the ${own.kind}`} from here: sit down by it`);
    ({ spot, ahead } = S);
  }
  if (!inPlace && Math.hypot(me[0] - spot[0], me[2] - spot[2]) > 0.7) await run.await(walkTo(ctx, run, spot, target.owner.name || target.owner.kind));
  const off = () => { const m = ctx.me(); return m ? Math.hypot(m[0] - spot[0], m[2] - spot[2]) : 0; }, step = () => run.await(ctx.skills.step?.(spot, { face: ahead }) ?? Promise.resolve());
  if (!inPlace) {
    await step();
    // (no straight way there, round the corner of a table say: walked; Dave, 26 Dec: "the avatar may need to move to be in a position to fill a given mug")
    if (ctx.skills.step && off() > 0.1) { await run.await(walkTo(ctx, run, spot, target.owner.name || target.owner.kind)); await step(); }
  }
  // (at a tap, square to it, the shoulder in line)
  const square = v.use === 'fill' ? (() => { const x = ahead[0] - spot[0], z = ahead[2] - spot[2], l = Math.hypot(x, z) || 1, r = Math.hypot(target.pos[0] - spot[0], target.pos[2] - spot[2]) / l; return [spot[0] + x * r, target.pos[1], spot[2] + z * r]; })() : target.pos;
  if (!v.play && !v.action) ctx.skills.face?.(square, { look: true });   // (the visitor sees what their hand is at, though it is low: 26 Dec, the preview's pictures)
  run.stillAt = ctx.me();
  if (v.use) {
    // with what is in the hand: poured into the target, or filled at it, a tap: held under it
    const T = thingOf(ctx, ctx.heldMap.get(run.who?.id ?? 'me')), F = v.use === 'fill', secs = F ? FILL.secs : v.secs ?? POUR.secs; if (!T?.d?.held?.pours) throw new VerbFail(`You have nothing in your hand to ${v.use === 'fill' ? 'fill' : 'pour from'}`);
    if (ctx.skills.step && off() > 0.25 && !inPlace) throw new VerbFail(`You can't get near enough to ${v.use} here`);
    if (ctx.skills.step) await run.await(sleep(450));       // (turned, and the feet still, before the hand moves)
    const from = F ? FILL.from : POUR.from;    await inHand(ctx, T, { use: v.use, at: target.pos.map((n) => +n.toFixed(3)), secs, ...(F ? { floor: +target.owner.frame.floor.toFixed(3) } : {}) });
    // (poured, or held under a tap: seen from the side, there and back at once, for one's own arm is over it; Dave, 26 Dec: "Add the side view for pouring")
    const shot = v.view !== 'own' ? pourView(ctx, ctx.me(), target.pos, F) : null; if (shot) ctx.skills.shot?.({ ...shot, hold: secs - 0.1, cut: true });
    if (F && target.pos[1] - target.owner.frame.floor < 0.6) ctx.skills.play?.('stoopHold');   // (a low tap: down to it; a higher one, the back bends as far as the arm needs)
    try {
      await run.await(sleep(from * 1000)); for (const [m, when] of Object.entries(C.markers || {})) if (when === 'reach') on(m);
      await run.await(sleep((secs - from) * 1000));
    } catch (e) { inHand(ctx, T, ctx.heldMap.get('me') === T.id ? true : null).catch(() => {}); throw e; }   // (stopped: carried again, or gone back)
    return;
  }
  const u0 = [ahead[0] - spot[0], ahead[2] - spot[2]], ul = Math.hypot(...u0) || 1, u = [u0[0] / ul, u0[1] / ul];
  const shot = typeof v.view === 'function' ? v.view(ctx, { spot, ahead, target, owner: target.owner }) : v.view === 'side' ? sideView(ctx, spot, target.pos, u) : null;
  const timed = Object.entries(C.markers || {}).filter(([, when]) => typeof when === 'number');
  if (v.play) {
    // one of the pose tool's clips, played as it was made (from where it was made); its markers at their times
    if (!ctx.skills.play) throw new VerbFail('This page can\'t play clips');
    if (shot) ctx.skills.shot?.({ hold: 4.2, move: 1.0, ...shot });
    const playing = { clip: args.clip, t0: performance.now(), target };
    ctx.playing = playing;
    const timers = timed.map(([m, at]) => setTimeout(() => on(m), at * 1000));
    run.onCancel(() => timers.forEach(clearTimeout));
    try {
      const secs = await run.await(ctx.skills.play(v.play));
      if (!secs) throw new VerbFail(`The clip "${args.clip}" couldn't be played`);
      await run.await(sleep(Math.max(0, secs * 1000 - (performance.now() - playing.t0))));
    } finally { timers.forEach(clearTimeout); if (ctx.playing === playing) ctx.playing = null; }
    return;
  }
  if (down || hand) {
    if (!inPlace && ctx.skills.step) await run.await(sleep(300));
    const was = downAt(ctx, own), took = mine ? { secs: DOWN } : takenUp(ctx, own, was?.at ?? own.base, was?.yaw ?? own.turn); for (const [m, when] of Object.entries(C.markers || {})) if (when === 'reach') on(m);
    let left = took.secs * 1000; if (took.rise) for (const ms of [took.rise * 1000, 700]) { await run.await(sleep(ms)); left -= ms; ctx.skills.face?.(target.pos, { look: true }); }   // (up from the bench, one looks down at it from there)
    await run.await(sleep(left)); if (ctx.seated?.()) ctx.skills.face?.(null, { back: true }); return;
  }   // (the hand goes to it as it is held: carry.js)
  const reach = ctx.skills.reach?.(target.pos, { action: v.action, face: null, ...(v.dur ? { dur: v.dur } : {}), ...(v.peak ? { peak: v.peak } : {}) });
  if (!reach) throw new VerbFail('This page can\'t play clips');
  if (shot) ctx.skills.shot?.({ hold: 4.2, move: 1.0, ...shot });
  const timers = timed.map(([m, at]) => setTimeout(() => on(m), at * 1000));
  run.onCancel(() => timers.forEach(clearTimeout));
  const left = await run.await(reach);
  if (left === false) throw new VerbFail(`The clip "${args.clip}" couldn't be played`);
  for (const [m, when] of Object.entries(C.markers || {})) if (when === 'reach') on(m);
  if (typeof left === 'number' && left > 0) await run.await(sleep(left * 1000));
}

/** Where to stand, moved round the target if another visitor is there already (Dave, 26 Dec: "two monks in the same position"): at a side, or half way
 * to one, or across from them, or a step along, where the floor is free; as it was if there is no room. */
export function beside(ctx, spot, ahead, at) {
  const others = ctx.others?.() || [], taken = (p) => others.some((o) => Math.hypot(o[0] - p[0], o[2] - p[2]) < 0.45), nav = ctx.model?.nav;
  const free = (q) => !taken(q) && (!nav || nav.isFree(q[0], q[1], q[2]));
  if (!taken(spot)) return { spot, ahead };
  for (const deg of [90, -90, 60, -60, 120, -120, 180]) {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), turn = (p) => { const x = p[0] - at[0], z = p[2] - at[2]; return [at[0] + c * x + s * z, p[1], at[2] - s * x + c * z]; }, q = turn(spot);
    if (free(q)) return { spot: q, ahead: turn(ahead) };
  }
  // (stools at the sides, say: a step along, on the same side)
  const x = at[0] - spot[0], z = at[2] - spot[2], l = Math.hypot(x, z) || 1;
  for (const s of [0.47, -0.47, 0.6, -0.6]) { const q = [spot[0] - (z / l) * s, spot[1], spot[2] + (x / l) * s]; if (free(q)) return { spot: q, ahead: at }; }
  return { spot, ahead };
}

/** play on an animal (in every page: from a "becomes" handler): its clip from the objects (the eating neck bent to the
 * oats), the animal claimed from its everyday clip meanwhile; with "for", it goes back to its own clip after, unless
 * something else has been played on it since. */
async function playAnimal(ctx, objects, run, who, args) {
  const C = objects.clips[args.clip], A = ctx.animals?.();
  if (!C?.animal) throw new VerbFail(`the clip "${args.clip}" isn't one for animals`);
  if (!A || who.animal === undefined) throw new VerbFail(`the ${who.kind} can't play clips here`);
  const name = typeof C.animal === 'function' ? C.animal(who, args.target) : C.animal;
  if (who.claim && !ctx.claim(who.claim)) return;                       // (another activity holds it: it plays theirs)
  const token = {}; (ctx.animalPlay ??= new Map()).set(who.id, token);
  // (from a shared change: begun when it happened, by the server's clock, so a page that joins late shows it where the
  // others are, and ends it when they do)
  const ago = run.since != null ? Math.max(0, ctx.now() - run.since) : 0;
  A.play(who.animal, name, run.since != null ? { start: performance.now() - ago } : undefined).catch((e) => console.warn('activity script: clip', e));
  if (!args.time) return;
  if (args.time.ms - ago <= 0) { if (ctx.animalPlay.get(who.id) === token) { ctx.animalPlay.delete(who.id); A.play(who.animal, null).catch(() => {}); if (who.claim) ctx.release(who.claim); } return; }
  try { await run.await(sleep(args.time.ms - ago)); }
  finally {
    if (ctx.animalPlay.get(who.id) === token) {
      ctx.animalPlay.delete(who.id);
      A.play(who.animal, null).catch((e) => console.warn('activity script: clip', e));
      if (who.claim) ctx.release(who.claim);
    }
  }
}
/** Where the figure stands, and a point it faces, to play variant v at the target. A clip played as made that has a
 * contact (the library's: a hand or tip arriving, recorded from where the figure starts) stands so that what arrives
 * lands on the target, facing the way the variant says; else the stand typed into objects.js. Worked out in the world,
 * so a mirrored frame (a stall on the other side) turns the stand, not the clip, which plays as it was made. */
export function standFor(F, target, v, contact, name = '') {
  const spotL = [target.local[0] + v.stand[0], 0, target.local[2] + v.stand[1]];
  if (!contact) { const spot = F.toW(spotL); spot[1] = F.floor; return { spot, ahead: F.toW([spotL[0] + v.face[0], 1, spotL[2] + v.face[1]]) }; }
  const o = F.toW([0, 0, 0]), f0 = F.toW([v.face[0], 0, v.face[1]]), fl = Math.hypot(f0[0] - o[0], f0[2] - o[2]) || 1;
  const f = [(f0[0] - o[0]) / fl, (f0[2] - o[2]) / fl], left = [f[1], -f[0]], [x, y, z] = contact.at;   // (the figure's left, as the renderer has it)
  const spot = [target.pos[0] - x * left[0] - z * f[0], F.floor, target.pos[2] - x * left[1] - z * f[1]];
  const up = target.pos[1] - F.floor;
  if (Math.abs(up - y) > 0.1) console.info(`the clip "${name}": ${contact.what || 'its contact'} was ${y.toFixed(2)} m up where it was made; the point here is ${up.toFixed(2)} m up`);
  return { spot, ahead: [spot[0] + f[0], spot[1] + 1, spot[2] + f[1]] };
}
/** How far a variant's recording is from this target: in the thing's frame, leaving out the way the clip can slide (along a row). */
function fit(v, p) {
  if (!v.madeAt) return 0;
  const d = [p[0] - v.madeAt[0], p[1] - v.madeAt[1], p[2] - v.madeAt[2]];
  if (v.slide) { const s = v.slide, k = d[0] * s[0] + d[1] * s[1] + d[2] * s[2]; for (let i = 0; i < 3; i++) d[i] -= s[i] * k; }
  return Math.hypot(...d);
}
/** Where to see a pouring from: at a side, near and high enough to look down into the cup, where nobody stands in the way; null: one's own eyes. low: at a tap near the floor, from beside it, hardly higher than the jug, on the side of the hand that holds it. */
export function pourView(ctx, me, at, low = false) {
  const dx = at[0] - me[0], dz = at[2] - me[2], l = Math.hypot(dx, dz) || 1, u = [dx / l, dz / l], back = low ? 0.08 : 0.12, look = [at[0] - u[0] * back, at[1] + (low ? 0 : 0.06), at[2] - u[1] * back], nav = ctx.model?.nav, room = (p) => { const r = ctx.model?.roomAt?.([p[0], me[1], p[2]]); return r ? `${r.building}/${r.name}` : ''; };
  const people = [...(ctx.others?.() || []), ...[...(ctx.people || [])].map((f) => ctx.figureAvatar?.(f)?.pos).filter(Boolean)];
  for (const far of low ? [1.05, 0.85] : [1.25, 1.0]) for (const deg of low ? [-80, -88, -70, -100, 80, 90, 100] : [90, -90, 70, -70, 105, -105, 50, -50]) {
    const a = (deg * Math.PI) / 180, d = [u[0] * Math.cos(a) + u[1] * Math.sin(a), u[1] * Math.cos(a) - u[0] * Math.sin(a)], from = [look[0] + d[0] * far, low ? at[1] + 0.42 : Math.max(me[1] + 1.55, at[1] + 0.7), look[2] + d[1] * far];
    // (nobody within a shoulder's breadth of the line from there to the cup)
    if (people.some((p) => { const x = p[0] - look[0], z = p[2] - look[2], t = Math.max(0.15, Math.min(far, x * d[0] + z * d[1])); return Math.hypot(x - d[0] * t, z - d[1] * t) < 0.38; })) continue;
    if (room(from) === room(me) && (!nav || nav.isFree(from[0], me[1], from[2], 0.15))) return { from, look };
  }
  return null;
}
/** A camera to the visitor's left (or right, if a wall is there), a little behind, looking at the target. */
function sideView(ctx, me, at, u) {
  const nav = ctx.model?.nav; if (!nav) return null;
  const look = [(me[0] + at[0]) / 2, at[1] + 0.1, (me[2] + at[2]) / 2];
  for (const side of [-1, 1]) {
    const r = [-u[1] * side, u[0] * side];
    const from = [look[0] + r[0] * 1.5 - u[0] * 0.45, me[1] + 1.6, look[2] + r[1] * 1.5 - u[1] * 0.45];
    if (nav.isFree(from[0], me[1], from[2], 0.25)) return { from, look };
  }
  return null;
}
