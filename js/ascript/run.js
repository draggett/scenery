// Activity scripts: running a checked tree (notes/activity-scripts.md, sections 5–10). The interpreter knows nothing of
// worlds: everything it does to one goes through the host it is given (js/ascript/package.js lends the activity host's):
//
//   host.objects(kind)                → the world's objects of a kind, in its order ({ id, kind })
//   host.prop(obj, name, run)         → a property's value now (a run's reads of shared ones are noted, for set)
//   host.ask(obj, q, args, run), host.why(obj, q, args, run) → a rules box's answer, and its reason for a no
//   host.setProp(obj, name, v, o)     → null, or why it was refused, or a promise of either (the server's answer for a
//                                       shared one) (o: { ms, run }: a lifetime, the run setting it)
//   host.point(obj, name)             → a named point ({ point, owner, pos })
//   host.pos(x)                       → [x, y, z] of a thing or a point
//   host.holds(figure, thing)         → yes/no
//   host.verb(run, who, name, args, on) → a promise: resolves when the verb ends, rejects with VerbFail; on(marker) as
//                                       the clip reaches a marker
//   host.say(run, text), host.log({ line, msg }) (for the author), host.now() (ms)
//
// A run is one handler started by one event, with its own names (5). It waits at verbs and `wait`; a step budget stops a
// loop that never waits (8.1); `finally` always runs. A visitor has one avatar-moving run: a new one stops the old.

import { src } from './lang.js';

export class Fail extends Error { constructor(say) { super(say || 'a need was not met'); this.say = say; } }
export class VerbFail extends Error { constructor(msg) { super(msg); this.say = msg; } }
export class Cancelled extends Error { constructor(why, say = null) { super(why); this.say = say; } }
class Stop extends Error { constructor() { super('stop'); } }
class RunError extends Error { constructor(msg, line) { super(msg); this.line = line; } }

export const BUDGET = 10000;

export class Script {
  /** tree: compiled and checked (lang.js compile); decls: as checked against; host: above. */
  constructor(tree, decls, host) {
    this.tree = tree; this.decls = decls; this.host = host;
    this.queue = []; this.draining = false; this.runs = new Set(); this.moving = new Map(); this.untils = []; this.waits = []; this.seq = 0;
  }

  /** An event: { k: 'tap'|'near'|'leave'|'enter'|'join'|'go'|'becomes'|'event', who, thing, prop, value, name, by }. Queued and
   * handled in arrival order; within one event, the handlers in the order written (8.1). */
  fire(ev) {
    this.queue.push(ev);
    if (this.draining) return;
    this.draining = true;
    try { while (this.queue.length) this.#handle(this.queue.shift()); } finally { this.draining = false; }
  }

  /** Stop every run (the package unloaded, the scene left): their finally blocks still run. */
  stopAll(why = 'stopped') { for (const r of [...this.runs]) r.cancel(new Cancelled(why)); }
  /** Stop the run moving this visitor, if any (a key or a walk of their own). */
  release(who, why = 'the visitor moved') { this.moving.get(who.id)?.cancel(new Cancelled(why)); }
  busy(who) { return this.moving.has(who.id); }

  #handle(ev) {
    for (const u of [...this.untils]) if (this.#matches(u.ev, ev, u.env)) { this.untils.splice(this.untils.indexOf(u), 1); this.host.setProp(u.obj, u.prop, undefined, { reset: true }); }
    for (const w of [...this.waits]) if (this.#matches(w.ev, ev, w.env)) { this.waits.splice(this.waits.indexOf(w), 1); w.done(); }
    for (const h of this.tree.handlers) {
      const env = this.#bind(h.event, ev); if (!env) continue;
      if (h.guard) {
        let ok = false;
        try { ok = this.eval(h.guard, env, null) === true; } catch (e) { this.host.log({ line: h.line, msg: e.message }); }
        if (!ok) continue;
      }
      this.#start(h, env, ev);
    }
  }
  /** The names an event binds for a handler (5), or null if the handler isn't for it. */
  #bind(he, ev) {
    if (he.k !== ev.k) return null;
    const env = new Map();
    if (he.who) { if (!ev.who) return null; env.set(he.who, ev.who); }
    if (he.kind) { if (!ev.thing || ev.thing.kind !== he.kind) return null; env.set(he.as || he.kind, ev.thing); }
    if (he.k === 'event') { if (he.name !== ev.name) return null; if (he.by) { if (!ev.by) return null; env.set(he.by, ev.by); } }
    if (he.k === 'becomes') {
      if (he.prop !== ev.prop) return null;
      try { if (!same(this.eval(he.value, env, null), ev.value)) return null; } catch { return null; }
    }
    return env;
  }
  /** Does an `until` / `wait until` event (with its run's names) match this event? Names already bound must agree. */
  #matches(he, ev, env) {
    if (he.k !== ev.k) return false;
    if (he.who && ev.who && env.has(he.who) && !same(env.get(he.who), ev.who)) return false;
    if (he.kind && (!ev.thing || ev.thing.kind !== he.kind)) return false;
    if (he.kind && env.has(he.as || he.kind) && !same(env.get(he.as || he.kind), ev.thing)) return false;
    if (he.k === 'becomes' && he.prop !== ev.prop) return false;
    if (he.k === 'event' && he.name !== ev.name) return false;
    return true;
  }

  async #start(h, env, ev = {}) {
    const run = new Run(this, h, env, ++this.seq);
    // a run from a shared change, in every page: its random draws come from that change's stamp, the same everywhere (10.2)
    run.since = ev.since ?? null;
    run.seed = h.inEvery && ev.stamp != null ? `${ev.stamp}|${valueKey(ev.value)}` : null;
    const mover = h.moves && h.mover ? env.get(h.mover) : null;
    run.mover = mover;
    this.runs.add(run);
    if (mover) {
      const old = this.moving.get(mover.id);
      this.moving.set(mover.id, run);
      if (old) { old.cancel(new Cancelled('replaced')); await old.done; }
    }
    let say = null;
    try { await this.exec(h.body, env, run); }
    catch (e) {
      if (e instanceof Fail || e instanceof VerbFail) say = e.say;
      else if (e instanceof Cancelled) say = e.say;
      else if (e instanceof Stop) say = null;
      else { this.host.log({ line: e.line ?? h.line, msg: e.message }); if (!(e instanceof RunError)) console.warn('activity script', e); }
    }
    if (say && !h.inEvery) this.host.say(run, say);
    if (h.finally) {
      run.finishing();
      try { await this.exec(h.finally, env, run); } catch (e) { if (!(e instanceof Stop)) this.host.log({ line: e.line ?? h.line, msg: `in finally: ${e.message}` }); }
    }
    this.runs.delete(run);
    if (mover && this.moving.get(mover.id) === run) this.moving.delete(mover.id);
    run.end();
  }

  // ---------------------------------------------------------------- steps

  async exec(list, env, run, branch = null) {
    for (const st of list) {
      run.tick(st.line, branch);
      switch (st.k) {
        case 'need':
          // (its words worked out when they're said: a set refused later says them as things stand then)
          if (st.else) run.lastElse = () => this.eval(st.else, env, run);
          if (this.eval(st.cond, env, run) !== true) {
            // (a question to a rules box, with no else: the rules' own reason, "A pawn can't move backwards")
            if (!st.else && st.cond.k === 'ask' && st.cond.why) { const [o, args] = this.#askOf(st.cond, env, run); throw new Fail(this.host.why(o, st.cond.ask, args, run)); }
            throw new Fail(st.else ? run.lastElse() : null);
          }
          break;
        case 'set': { const wait = this.#set(st, env, run); if (wait) await wait; break; }   // (a shared one waits for the server's answer)
        case 'let': env.set(st.name, this.eval(st.value, env, run)); break;
        case 'if': {
          const arm = st.arms.find((a) => this.eval(a.cond, env, run) === true);
          if (arm) await this.exec(arm.body, new Map(env), run, branch); else if (st.else) await this.exec(st.else, new Map(env), run, branch);
          break;
        }
        case 'foreach': {
          const list2 = this.eval(st.list, env, run);
          for (const x of list2) {
            const inner = new Map(env); inner.set(st.name, x);
            if (st.where && this.eval(st.where, inner, run) !== true) continue;
            await this.exec(st.body, inner, run, branch);
          }
          break;
        }
        case 'repeat': { const n = Math.floor(this.eval(st.n, env, run)); for (let i = 0; i < n; i++) await this.exec(st.body, new Map(env), run, branch); break; }
        case 'wait':
          if (st.dur) await run.sleep(this.eval(st.dur, env, run).ms, branch);
          else await run.await(new Promise((done) => this.waits.push({ ev: st.until, env, done })), branch);
          break;
        case 'together': {
          const b = new Branch(branch);
          await run.await(Promise.all(st.body.map((s) => this.exec([s], new Map(env), run, b).catch((e) => { b.fail(e); throw e; }))), branch);
          break;
        }
        case 'announce': this.host.announce?.(run, this.eval(st.text, env, run)); break;
        case 'say': if (!run.h.inEvery) this.host.say(run, this.eval(st.text, env, run)); break;
        case 'stop': throw new Stop();
        case 'verb': await this.#verb(st, env, run, branch); break;
        case 'call': await this.#call(st, env, run, branch); break;
      }
    }
  }
  #set(st, env, run) {
    const obj = this.eval(st.obj, env, run);
    if (!obj) throw new RunError(`${src(st.obj)} is nothing, so it has no "${st.prop}"`, st.line);
    const v = this.eval(st.value, env, run), ms = st.for ? this.eval(st.for, env, run).ms : 0;
    const why = this.host.setProp(obj, st.prop, v, { ms, run, seen: st.seen });
    const done = (why) => {
      if (why) throw new Fail(run.lastElse ? run.lastElse() : 'Someone got there first');
      if (st.until) this.untils.push({ ev: st.until, env: new Map(env), obj, prop: st.prop });
    };
    // (a shared property: the server's answer, refused if someone changed it since this run judged it; stage 2)
    if (why && typeof why.then === 'function') return why.then(done);
    done(why);
  }
  /** A question to a thing's rules box: the thing, and its slots' values. */
  #askOf(e, env, run, it = null) {
    const o = this.eval(e.obj, env, run, it);
    if (o === null || o === undefined) throw new RunError(`${src(e.obj)} is nothing, so it can't be asked`);
    return [o, Object.fromEntries(Object.entries(e.args).map(([k, a]) => [k, this.eval(a, env, run, it)]))];
  }
  /** A procedure: its own names (the things it is given, and the run's roles), the same run; its finally always runs. */
  async #call(st, env, run, branch) {
    const p = st.proc, inner = new Map();
    for (const r of Object.keys(this.decls.roles || {})) if (env.has(r)) inner.set(r, env.get(r));
    for (const q of p.params) {
      const v = this.eval(st.args[q.name], env, run);
      if (!v) throw new RunError(`${src(st.args[q.name])} is nothing, so "${p.title}" has no ${q.name}`, st.line);
      inner.set(q.name, v);
    }
    if (!p.finally) { await this.exec(p.body, inner, run, branch); return; }
    let failed = null;
    try { await this.exec(p.body, inner, run, branch); } catch (e) { failed = e; }
    // (not stoppable while it runs, as a handler's finally; then the run goes on stopping, or failing, as it was)
    const was = run.holdStops();
    try { await this.exec(p.finally, new Map(inner), run, branch); }
    catch (e) { if (!(e instanceof Stop)) this.host.log({ line: e.line ?? p.line, msg: `in finally: ${e.message}` }); }
    finally { run.resumeStops(was); }
    if (failed) throw failed;
  }
  async #verb(st, env, run, branch) {
    const who = this.eval(st.who, env, run);
    if (!who) throw new RunError(`${src(st.who)} is nothing, so it can't act`, st.line);
    const args = {};
    for (const [k, e] of Object.entries(st.args)) args[k] = k === 'clip' ? st.clip : this.eval(e, env, run);
    const markers = new Map(st.on.map((o) => [o.marker, o.body]));
    const going = [];
    const on = (name) => {
      const body = markers.get(name); if (!body) return;
      going.push(this.exec(body, new Map(env), run, branch).catch((e) => run.cancel(e)));
    };
    if (st.instant) { await this.host.verb(run, who, st.verb, args, on, st); return; }
    await run.await(Promise.resolve(this.host.verb(run, who, st.verb, args, on, st)), branch);
    // (what its "on" blocks began is waited for too: a set refused by the server, someone else having got there first, stops the run here, before
    // the next line says it was done; found 26 Dec by a trial of the guide, two visitors both told "You light the lantern")
    if (going.length) await run.await(Promise.all(going), branch);
    run.steps = 0;                                         // (a verb waited: the budget starts again)
  }

  // ---------------------------------------------------------------- values

  /** An expression's value: yes/no → boolean, numbers, text, durations { ms }, things, points, lists, nothing → null. */
  eval(e, env, run, it = null) {
    run?.tick(null);
    const H = this.host;
    switch (e.k) {
      case 'num': return e.v;
      case 'dur': return { ms: e.ms };
      case 'bool': return e.v;
      case 'nothing': return null;
      case 'text': return e.parts.map((p) => (typeof p === 'string' ? p : words(this.eval(p, env, run, it), H, run))).join('');
      case 'list': return e.items.map((x) => this.eval(x, env, run, it));
      case 'name': {
        if (env.has(e.v)) return env.get(e.v);
        if (e.it && it) return H.prop(it, e.v, run);
        const K = this.decls.kinds?.[e.v];
        if (K?.count === 'one') return H.objects(e.v)[0] ?? null;
        throw new RunError(`"${e.v}" isn't known here`);
      }
      case 'dot': {
        const o = this.eval(e.obj, env, run, it);
        if (o === null || o === undefined) throw new RunError(`${src(e.obj)} is nothing, so it has no "${e.name}"`);
        return e.point ? H.point(o, e.name) : H.prop(o, e.name, run);
      }
      case 'ask': { const [o, args] = this.#askOf(e, env, run, it); return H.ask(o, e.ask, args, run); }
      case 'neg': { const v = this.eval(e.arg, env, run, it); return typeof v === 'number' ? -v : { ms: -v.ms }; }
      case 'arith': {
        const a = this.eval(e.l, env, run, it), b = this.eval(e.r, env, run, it);
        if (typeof a === 'string') return a + b;
        if (e.op === '/' && b === 0) throw new RunError(`${src(e.r)} is 0, and nothing can be divided by 0`);
        if (typeof a === 'number' && typeof b === 'number') return e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : a / b;
        if (e.op === '+' || e.op === '-') return { ms: e.op === '+' ? a.ms + b.ms : a.ms - b.ms };
        return { ms: e.op === '*' ? a.ms * b : a.ms / b };
      }
      case 'cmp': {
        const a = this.eval(e.l, env, run, it), b = this.eval(e.r, env, run, it);
        if (e.op === '=') return same(a, b);
        if (e.op === '!=') return !same(a, b);
        if (e.op === 'in') return b.some((x) => same(a, x));
        const x = typeof a === 'number' ? a : a.ms, y = typeof b === 'number' ? b : b.ms;
        return e.op === '<' ? x < y : e.op === '>' ? x > y : e.op === '<=' ? x <= y : x >= y;
      }
      case 'holds': { const w = this.eval(e.who, env, run, it), t = this.eval(e.thing, env, run, it); return !!(w && t && H.holds(w, t)); }
      case 'busy': { const w = this.eval(e.arg, env, run, it), r = w && this.moving.get(w.id); return !!r && r !== run; }
      case 'not': return !this.eval(e.arg, env, run, it);
      case 'and': for (const a of e.args) if (this.eval(a, env, run, it) !== true) return false; return true;
      case 'or': for (const a of e.args) if (this.eval(a, env, run, it) === true) return true; return false;
      case 'nearest': {
        const to = this.eval(e.to, env, run, it), p = to && H.pos(to);
        let best = null, bd = Infinity;
        for (const o of H.objects(e.kind)) {                  // (the world's order: ties go to the earlier)
          const q = H.pos(o), d = p && q ? Math.hypot(q[0] - p[0], q[2] - p[2]) : Infinity;
          if (d < bd) { bd = d; best = o; }
        }
        return best;
      }
      case 'first': return H.objects(e.kind).find((o) => !e.where || this.eval(e.where, env, run, o) === true) ?? null;
      case 'all': return H.objects(e.kind).filter((o) => !e.where || this.eval(e.where, env, run, o) === true);
      case 'random': {                                    // (one of those that fit, each as likely; nothing if none)
        const from = (e.list ? this.eval(e.list, env, run, it) : H.objects(e.kind)).filter((o) => !e.where || this.eval(e.where, env, run, o) === true);
        const u = run?.seed != null ? run.draw(e.rid) : (H.random?.() ?? Math.random());
        return from.length ? from[Math.min(from.length - 1, Math.floor(u * from.length))] : null;
      }
      case 'any': return this.eval(e.list, env, run, it).some((o) => this.eval(e.where, env, run, o) === true);
      case 'every': return this.eval(e.list, env, run, it).every((o) => this.eval(e.where, env, run, o) === true);
      case 'count': return this.eval(e.list, env, run, it).filter((o) => !e.where || this.eval(e.where, env, run, o) === true).length;
    }
    throw new RunError(`can't work out ${e.k}`);
  }
}

/** A value as text for a seed: things by id. */
const valueKey = (v) => (v && typeof v === 'object' ? (v.id ?? (v.ms !== undefined ? `${v.ms}ms` : JSON.stringify(v))) : String(v));
/** A number from 0 to 1 from text, the same in every page (FNV-1a, then mixed). */
export function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Two values the same: things by id, durations by length, points by owner and name. */
export function same(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if ('ms' in a && 'ms' in b) return a.ms === b.ms;
  if (a.point && b.point) return a.point === b.point && same(a.owner, b.owner);
  if ('id' in a && 'id' in b) return a.id === b.id && a.kind === b.kind;
  return false;
}
/** A value as words, for text: a thing by its name. */
function words(v, H, run) {
  if (v === true) return 'yes'; if (v === false) return 'no'; if (v === null || v === undefined) return 'nothing';
  if (typeof v === 'number') return String(Math.round(v * 100) / 100);
  if (typeof v === 'string') return v;
  if ('ms' in v) return v.ms % 60000 === 0 ? `${v.ms / 60000} minutes` : `${Math.round(v.ms / 1000)} seconds`;
  if (Array.isArray(v)) return v.map((x) => words(x, H, run)).join(', ');
  if (v.point) return v.point;
  return H.prop(v, 'name', run) || v.kind;
}

/** Steps under `together`: when one fails, the others stop at their next wait. */
class Branch {
  constructor(parent) { this.parent = parent; this.err = null; this.p = new Promise((_, rej) => { this.rej = rej; }); this.p.catch(() => {}); }
  fail(e) { if (!this.err) { this.err = e; this.rej(e); } }
  failed() { return this.err || this.parent?.failed() || null; }
  race() { return this.parent ? [this.p, ...this.parent.race()] : [this.p]; }
}

class Run {
  constructor(script, h, env, id) {
    this.script = script; this.h = h; this.env = env; this.id = id; this.steps = 0; this.lastElse = null; this.reads = new Map();
    this.cancelled = null; this.stops = []; this.draws = new Map(); this.seed = null; this.since = null;
    this.#arm();
    this.done = new Promise((r) => { this.end = r; });
  }
  /** The n-th draw at one place in the script (rid), from the run's seed: not shifted by branches taken elsewhere. */
  draw(rid) { const n = this.draws.get(rid) ?? 0; this.draws.set(rid, n + 1); return hash01(`${this.seed}|${rid}|${n}`); }
  #arm() { this.cancelP = new Promise((_, rej) => { this.rej = rej; }); this.cancelP.catch(() => {}); }
  /** Stop this run where it waits (its finally still runs). */
  cancel(e) {
    if (this.cancelled || this.inFinally) return;
    this.cancelled = e; this.rej(e);
    for (const f of this.stops.splice(0)) { try { f(e); } catch { /* */ } }
  }
  /** A verb's own way of stopping (the walk ended, the clip let go) when the run is stopped. */
  onCancel(f) { if (this.cancelled) f(this.cancelled); else this.stops.push(f); }
  /** A procedure's finally: not stoppable while it runs; afterwards as it was (a stop that came first stays). */
  holdStops() { const was = { inFinally: this.inFinally, cancelled: this.cancelled }; this.inFinally = true; this.cancelled = null; this.#arm(); return was; }
  resumeStops(was) { this.inFinally = was.inFinally; if (was.cancelled) { this.cancelled = was.cancelled; this.rej(was.cancelled); } }
  /** The finally block: a fresh budget, and no longer stoppable. */
  finishing() { this.inFinally = true; this.cancelled = null; this.steps = 0; this.#arm(); }
  tick(line, branch = null) {
    if (this.cancelled) throw this.cancelled;
    const bf = branch?.failed(); if (bf) throw bf;
    if (++this.steps > BUDGET) throw new RunError(`more than ${BUDGET} steps without waiting: a loop here goes on too long`, line ?? this.h.line);
  }
  await(p, branch = null) { return Promise.race([p, this.cancelP, ...(branch ? branch.race() : [])]); }
  sleep(ms, branch) {
    let t; const p = new Promise((r) => { t = setTimeout(r, Math.max(0, ms)); });
    return this.await(p, branch).finally(() => { clearTimeout(t); this.steps = 0; });
  }
}
