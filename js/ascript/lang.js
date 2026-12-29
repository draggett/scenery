// Activity scripts (notes/activity-scripts.md; Dave, 19 Dec: "Start stage 1 of the activity scripts"): reading a script into its
// tree, and checking the tree against the objects it uses. No AI anywhere: a fixed grammar, verbs matched against the
// patterns objects declare, and errors made from those declarations (section 15 of the note).
//
//   parse(text)               → { uses, procs, handlers, errors } the tree; errors: [{ line, msg }]
//   check(tree, decls)        → errors                           annotates the tree for run.js (verbs resolved, types)
//   compile(text, decls)      → { tree, errors }                 both
//
// decls: what the package's objects and roles offer (built by js/ascript/package.js from its objects module):
//   { roles: { visitor: 'figure' },
//     kinds: { candle: { count: 'one'|'many'|'area', plural, props: { lit: { type: 'yes/no', start, seen } }, points: [..],
//                        events: [..], verbs: { 'put back': { pattern, moves, instant } } } },
//     clips: { 'light candle': { markers: ['touch'], variants: ['front', 'over', 'back'] } } }
// Every kind also has the properties `shown` and `name`, and figures the verbs of FIGURE_VERBS.
// A kind may also have a rules box (notes/chess-activity-plan.md 4.2): rules: { asks: { 'turn': { type }, 'allows {piece:
// piece} to {square: square}': { type, why? } }, verbs: { 'move {piece: piece} to {square: square}': { … } } }: a question
// of one word is read as a property no script can set (board.turn); one with slots is said in words after the thing
// (need board allows piece to square), its slots typed as a verb's are; a rules verb changes the shared game, so it can't
// be in a handler that runs in every page. A need on a question with a why, and no else, says the rules' reason.

export const FIGURE_VERBS = {
  'walk to': { pattern: 'walk to {where: point}', moves: true },
  face: { pattern: 'face {where: point}', moves: true },
  'look at': { pattern: 'look at {where: point}', moves: true },        // (face it, the eyes tilted to it: a board on a table)
  'sit on': { pattern: 'sit on {thing: object}', moves: true },   // (a seat of the world's: a stool at a board; Dave, 21 Dec)
  'look down on': { pattern: 'look down on {thing: object}', instant: true },   // (my view from above it, and back again: a chess board)
  play: { pattern: 'play {clip: clip} [variant {variant: text}] [at {target: point}] [for {time: duration}]', moves: true },
  hold: { pattern: 'hold {thing: object}', instant: true },
  'let go': { pattern: 'let go', instant: true },
  'put back': { pattern: 'put back {thing: object}', instant: true },
  say: { pattern: 'say {text: text}', instant: true }
};
export const ANIMAL_VERBS = {
  play: { pattern: 'play {clip: clip} [at {target: point}] [for {time: duration}]' },
  face: { pattern: 'face {where: point}' }
};
const COMMON_PROPS = { shown: { type: 'yes/no', start: true, seen: 'page' }, name: { type: 'text', start: '', seen: 'page' } };
const UNITS = { s: 1000, sec: 1000, second: 1000, seconds: 1000, min: 60000, minute: 60000, minutes: 60000, h: 3600000, hour: 3600000, hours: 3600000 };
const KEYWORDS = new Set(['when', 'while', 'need', 'else', 'say', 'announce', 'set', 'for', 'until', 'let', 'if', 'each', 'in', 'where', 'repeat', 'times',
  'wait', 'together', 'on', 'stop', 'finally', 'and', 'or', 'not', 'is', 'yes', 'no', 'nothing', 'nearest', 'first', 'all', 'any', 'every',
  'count', 'of', 'to', 'as', 'by', 'becomes', 'holds', 'at', 'most', 'least', 'uses', 'busy', 'some', 'that', 'are', 'random']);

class ScriptError extends Error { constructor(msg, line) { super(msg); this.line = line; } }

// ---------------------------------------------------------------- lines and tokens

/** One line's tokens: { t: 'name'|'num'|'str'|'sym', v }. Any run of spaces or tabs inside a line is one space (3.1). */
function tokens(src, line) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '#') break;
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      if (j < 0) throw new ScriptError('this text has no closing "', line);
      out.push({ t: 'str', v: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (/[“”]/.test(c)) throw new ScriptError('use plain double quotes " around text, not curly ones', line);
    let m = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*/.exec(src.slice(i));
    if (m) { out.push({ t: 'name', v: m[0] }); i += m[0].length; continue; }
    m = /^\d+(?:\.\d+)?/.exec(src.slice(i));
    if (m) { out.push({ t: 'num', v: +m[0] }); i += m[0].length; continue; }
    m = /^(!=|<=|>=|≠|≤|≥|[=<>+\-*/()[\],.:{}])/.exec(src.slice(i));
    if (m) { out.push({ t: 'sym', v: { '≠': '!=', '≤': '<=', '≥': '>=' }[m[0]] || m[0] }); i += m[0].length; continue; }
    throw new ScriptError(`"${c}" has no meaning here`, line);
  }
  return out;
}

/** The script's lines as a tree by indentation: { line, indent, toks, kids }. Only leading whitespace matters (3.1). */
function lineTree(text, errors) {
  const raw = text.replace(/\r\n?/g, '\n').split('\n'), lines = [];
  for (let n = 0; n < raw.length; n++) {
    const s = raw[n], lead = /^[ \t]*/.exec(s)[0];
    if (!s.trim()) continue;
    if (lead.includes('\t') && !/^\s*#/.test(s)) { errors.push({ line: n + 1, msg: 'indent with spaces, not tabs: editors show tabs at different widths' }); continue; }
    let toks;
    try { toks = tokens(s, n + 1); } catch (e) { errors.push({ line: e.line, msg: e.message }); continue; }
    if (!toks.length) continue;
    // a line ending in "," or inside brackets goes on to the next
    const open = () => toks.reduce((d, t) => d + (t.t === 'sym' && '([{'.includes(t.v) ? 1 : t.t === 'sym' && ')]}'.includes(t.v) ? -1 : 0), 0);
    let first = n;
    while ((open() > 0 || (toks.length && toks[toks.length - 1].v === ',' && toks[toks.length - 1].t === 'sym')) && n + 1 < raw.length) {
      n++; try { toks = toks.concat(tokens(raw[n], n + 1)); } catch (e) { errors.push({ line: e.line, msg: e.message }); }
    }
    lines.push({ line: first + 1, indent: lead.length, toks, kids: [] });
  }
  const root = { indent: -1, kids: [], line: 0 }, stack = [root];
  for (const L of lines) {
    while (stack.length > 1 && L.indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    const sib = parent.kids[0];
    if (sib && L.indent !== sib.indent) {
      errors.push({ line: L.line, msg: `this line is indented ${L.indent} spaces, but the lines of its block ${sib.indent}: indent the lines of a block the same` });
    }
    parent.kids.push(L); stack.push(L);
  }
  return root;
}

// ---------------------------------------------------------------- expressions

class Toks {
  constructor(toks, line) { this.a = toks; this.i = 0; this.line = line; }
  peek(k = 0) { return this.a[this.i + k]; }
  is(v, k = 0) { const t = this.peek(k); return !!t && (t.t === 'name' || t.t === 'sym') && t.v === v; }
  take(v) { if (this.is(v)) { this.i++; return true; } return false; }
  need(v, what) { if (!this.take(v)) throw new ScriptError(`expected ${what || `"${v}"`}${this.peek() ? ` before "${show(this.peek())}"` : ' at the end of the line'}`, this.line); }
  name(what = 'a name') {
    const t = this.peek();
    if (!t || t.t !== 'name') throw new ScriptError(`expected ${what}${t ? `, not "${show(t)}"` : ' at the end of the line'}`, this.line);
    this.i++; return t.v;
  }
  done() { return this.i >= this.a.length; }
  rest() { return this.a.slice(this.i); }
}
const show = (t) => (t.t === 'str' ? `"${t.v}"` : String(t.v));
const BOOL_KINDS = new Set(['or', 'and', 'not', 'cmp', 'holds', 'busy', 'any', 'every']);

function parseExpr(T) { return parseOr(T); }
function parseOr(T) {
  const args = [parseAnd(T)];
  while (T.take('or')) args.push(parseAnd(T));
  if (args.length === 1) return args[0];
  if (args.some((a) => a.k === 'and' && !a.paren)) throw new ScriptError('"and" and "or" mixed without brackets: write (a and b) or c, or a and (b or c)', T.line);
  return { k: 'or', args };
}
function parseAnd(T) {
  const args = [parseNot(T)];
  while (T.take('and')) args.push(parseNot(T));
  return args.length === 1 ? args[0] : { k: 'and', args };
}
function parseNot(T) { return T.take('not') ? { k: 'not', arg: parseNot(T) } : parseCmp(T); }
function cmpOp(T) {
  if (T.is('is')) { T.i++; if (T.take('not')) return '!='; return '='; }
  if (T.is('at') && (T.is('most', 1) || T.is('least', 1))) { const w = T.a[T.i + 1].v; T.i += 2; return w === 'most' ? '<=' : '>='; }
  for (const op of ['=', '!=', '<', '>', '<=', '>=']) if (T.peek()?.t === 'sym' && T.peek().v === op) { T.i++; return op; }
  if (T.take('in')) return 'in';
  if (T.take('holds')) return 'holds';
  return null;
}
function parseCmp(T) {
  let l = parseAdd(T);
  // a question to a thing's rules box, in words after it: board allows visitor.chosen to square (typed in check)
  if ((l.k === 'dot' || (l.k === 'name' && !['a', 'an', 'the'].includes(l.v))) && T.peek()?.t === 'name' && !KEYWORDS.has(T.peek().v)) {
    const words = [];
    let depth = 0;
    while (!T.done()) {
      const t = T.peek();
      if (t.t === 'sym' && (t.v === '(' || t.v === '[')) depth++;
      if (t.t === 'sym' && (t.v === ')' || t.v === ']')) { if (!depth) break; depth--; }
      if (!depth && ((t.t === 'name' && ['and', 'or', 'else', 'is'].includes(t.v)) || (t.t === 'sym' && t.v === ','))) break;
      words.push(t); T.i++;
    }
    l = { k: 'ask', obj: l, words };
  }
  const at = T.i, op = cmpOp(T);
  if (!op) return l;
  if (op === '=' && T.is('busy') && T.a[at].v === 'is') { T.i++; return { k: 'busy', arg: l }; }
  const r = parseAdd(T);
  const save = T.i; if (cmpOp(T)) { T.i = save; throw new ScriptError('comparisons can\'t be chained: write 1 < x and x < 3', T.line); }
  return op === 'holds' ? { k: 'holds', who: l, thing: r } : { k: 'cmp', op, l, r };
}
function parseAdd(T) {
  let l = parseMul(T);
  for (;;) { const t = T.peek(); if (t?.t === 'sym' && (t.v === '+' || t.v === '-')) { T.i++; l = { k: 'arith', op: t.v, l, r: parseMul(T) }; } else return l; }
}
function parseMul(T) {
  let l = parseUnary(T);
  for (;;) { const t = T.peek(); if (t?.t === 'sym' && (t.v === '*' || t.v === '/')) { T.i++; l = { k: 'arith', op: t.v, l, r: parseUnary(T) }; } else return l; }
}
function parseUnary(T) { const t = T.peek(); if (t?.t === 'sym' && t.v === '-') { T.i++; return { k: 'neg', arg: parseUnary(T) }; } return parsePost(T); }
function parsePost(T) {
  let e = parsePrimary(T);
  while (T.peek()?.t === 'sym' && T.peek().v === '.') { T.i++; e = { k: 'dot', obj: e, name: T.name('a property or point after "."') }; }
  return e;
}
function parsePrimary(T) {
  const t = T.peek();
  if (!t) throw new ScriptError('a value is missing at the end of the line', T.line);
  if (t.t === 'num') {
    T.i++;
    const u = T.peek();
    if (u?.t === 'name' && UNITS[u.v]) { T.i++; return { k: 'dur', ms: t.v * UNITS[u.v] }; }
    return { k: 'num', v: t.v };
  }
  if (t.t === 'str') { T.i++; return { k: 'text', parts: interp(t.v, T.line) }; }
  if (t.t === 'sym' && t.v === '(') { T.i++; const e = parseExpr(T); T.need(')', 'a closing ")"'); return { ...e, paren: true }; }
  if (t.t === 'sym' && t.v === '[') {
    T.i++; const items = [];
    if (!T.take(']')) { do items.push(parseExpr(T)); while (T.take(',')); T.need(']', 'a closing "]"'); }
    return { k: 'list', items };
  }
  if (t.t !== 'name') throw new ScriptError(`"${show(t)}" can't start a value`, T.line);
  T.i++;
  // the quantifiers in words (Dave, 19 Dec: "Are there simpler, easier to understand ways to say all candles are lit as a
  // condition"): every candle is lit, some candle is not lit, no candle is lit, some of candle.passed-over is lit
  const quant = (t.v === 'some' || t.v === 'every' || t.v === 'no') && (T.is('of') || (T.peek()?.t === 'name' && !KEYWORDS.has(T.peek().v)));
  if (quant && !(t.v === 'every' && T.is('of'))) {
    const list = T.take('of') ? parsePost(T) : { k: 'all', kinds: T.name('a kind of thing'), where: null, word: true };
    const where = predicate(T, `${t.v} ${list.word ? list.kinds : `of ${src(list)}`} is …`);
    const q = { k: t.v === 'every' ? 'every' : 'any', list, where, word: t.v };
    return t.v === 'no' ? { k: 'not', arg: q, word: true } : q;
  }
  switch (t.v) {
    case 'yes': return { k: 'bool', v: true };
    case 'no': return { k: 'bool', v: false };
    case 'nothing': return { k: 'nothing' };
    case 'nearest': { const kind = T.name('a kind of thing after "nearest"'); T.need('to', '"to" (nearest horse to visitor)'); return { k: 'nearest', kind, to: parseAdd(T) }; }
    case 'first': { const kind = T.name('a kind of thing after "first"'); return { k: 'first', kind, where: T.is('where') || T.is('that') ? predicate(T, `first ${kind} that is …`) : null }; }
    case 'random': {                                     // (Dave, 19 Dec: "randomly select a candle that is not lit")
      if (T.take('of')) { const list = parsePost(T); return { k: 'random', list, where: T.is('where') || T.is('that') ? predicate(T, 'random of … that is …') : null }; }
      const kind = T.name('a kind of thing after "random" (random candle that is not lit), or "of" and a list');
      return { k: 'random', kind, where: T.is('where') || T.is('that') ? predicate(T, `random ${kind} that is …`) : null };
    }
    case 'all': { const kinds = T.name('a kind of thing after "all"'); return { k: 'all', kinds, where: T.is('where') || T.is('that') ? predicate(T, `all ${kinds} that are …`) : null }; }
    case 'any': case 'every': case 'count': {
      T.need('of', `"of" (${t.v} of …)`);
      const list = parsePost(T);
      // (any of all candles where lit is no: the "where" went with "all"; it means the same)
      if (list.k === 'all' && list.where && !T.is('where')) return { k: t.v, list: { ...list, where: null }, where: list.where };
      const where = t.v === 'count' ? (T.take('where') ? parseOr(T) : null) : (T.need('where', `"where" (${t.v} of … where …)`), parseOr(T));
      return { k: t.v, list, where };
    }
  }
  if (KEYWORDS.has(t.v)) throw new ScriptError(`"${t.v}" can't be used as a value here`, T.line);
  return { k: 'name', v: t.v };
}
/** What a quantifier or a choice asks of each thing: "where <condition>", or in words "is [not] lit" / "that is [not]
 * lit" / "that are [not] lit", lit being one of its yes/no properties (checked in check). */
function predicate(T, example) {
  if (T.take('where')) return parseOr(T);
  if (T.take('that')) { if (!T.take('is')) T.need('are', '"is" or "are" after "that"'); }
  else T.need('is', `"is" or "where" (${example})`);
  const op = T.take('not') ? '!=' : '=', name = T.name('a yes/no property (lit, fed…)');
  return { k: 'cmp', op, l: { k: 'name', v: name }, r: { k: 'bool', v: true }, adj: true };
}
/** "Fetch {horse.name}'s saddle" → parts: text and expressions. */
function interp(s, line) {
  const parts = []; let i = 0;
  while (i < s.length) {
    const j = s.indexOf('{', i);
    if (j < 0) { parts.push(s.slice(i)); break; }
    if (j > i) parts.push(s.slice(i, j));
    const k = s.indexOf('}', j);
    if (k < 0) throw new ScriptError('a "{" in this text has no closing "}"', line);
    const T = new Toks(tokens(s.slice(j + 1, k), line), line), e = parseExpr(T);
    if (!T.done()) throw new ScriptError(`"{${s.slice(j + 1, k)}}" isn't a single value`, line);
    parts.push(e); i = k + 1;
  }
  return parts;
}
/** A whole token list as one expression, or null. */
function exprOf(toks, line) {
  try { const T = new Toks(toks, line), e = parseExpr(T); return T.done() ? e : null; } catch { return null; }
}

// ---------------------------------------------------------------- statements

/** Parse a script into its tree. */
export function parse(text) {
  const errors = [], root = lineTree(text, errors), tree = { uses: {}, procs: [], handlers: [], errors };
  for (const L of root.kids) {
    try {
      const T = new Toks(L.toks, L.line);
      if (T.take('uses')) {
        if (!T.done()) throw new ScriptError('"uses" stands alone; the kinds go on the lines under it', L.line);
        for (const K of L.kids) {
          const U = new Toks(K.toks, K.line), name = U.name('a kind of thing');
          U.need(':', '":" (horse: many)');
          const count = U.name('one, many or area');
          if (!['one', 'many', 'area'].includes(count)) throw new ScriptError(`"${count}": say one, many or area`, K.line);
          tree.uses[name] = { count, line: K.line };
        }
      } else if (T.take('when')) tree.handlers.push(handler(T, L));
      else if (T.take('to')) tree.procs.push(procedure(T, L));
      else throw new ScriptError('a script is made of "when" lines (and "uses" and "to" lines), each with its steps indented under it', L.line);
    } catch (e) { if (e instanceof ScriptError) errors.push({ line: e.line, msg: e.message }); else throw e; }
  }
  return tree;
}

function handler(T, L) {
  const h = { line: L.line, event: event(T), guard: null };
  if (T.take('while')) h.guard = parseExpr(T);
  if (!T.done()) throw new ScriptError(`"${show(T.peek())}" isn't understood here`, L.line);
  if (!L.kids.length) throw new ScriptError('this "when" has no steps under it', L.line);
  return withBody(h, L, 'a handler');
}
/** The steps under a "when" or "to" line, and its finally. */
function withBody(h, L, what) {
  const kids = [...L.kids];
  const fin = kids.findIndex((k) => k.toks[0]?.v === 'finally');
  if (fin >= 0) {
    if (fin !== kids.length - 1) throw new ScriptError(`"finally" comes last in ${what}`, kids[fin].line);
    if (kids[fin].toks.length > 1) throw new ScriptError('"finally" stands alone; its steps go under it', kids[fin].line);
    h.finally = block(kids[fin].kids); kids.pop();
  }
  if (!kids.length) throw new ScriptError(`${what} needs steps before its "finally"`, L.line);
  h.body = block(kids);
  return h;
}

const STEP_WORDS = ['need', 'set', 'let', 'if', 'else', 'for', 'repeat', 'wait', 'together', 'say', 'announce', 'stop', 'finally', 'on', 'when', 'uses', 'to'];
/** A procedure (Dave, 19 Dec: "Add support for procedures"): "to light a candle", its steps under it. Its words are its
 * name; each "a <kind>" (or "a <kind> as <name>") in them is a thing it is given, named after its kind. It is called
 * by a step in those words with the things in place: "light candle", "light first candle where lit is no". */
function procedure(T, L) {
  const line = L.line, pat = [], params = [], words = [];
  if (T.done()) throw new ScriptError('"to" starts a procedure: to light a candle', line);
  while (!T.done()) {
    const t = T.peek();
    if (t.t !== 'name') throw new ScriptError(`a procedure's name is words, with "a <kind>" for each thing it is given; not "${show(t)}"`, line);
    if ((t.v === 'a' || t.v === 'an') && T.peek(1)?.t === 'name') {
      T.i++; const kind = T.name('a kind of thing'), as = T.take('as') ? T.name('a name after "as"') : null, name = as || kind;
      if (params.some((p) => p.name === name)) throw new ScriptError(`two things here would both be called "${name}": name one with "as" (a ${kind} as other)`, line);
      params.push({ name, kind }); pat.push({ slot: name, type: `obj:${kind}` }); words.push(`${t.v} ${kind}${as ? ` as ${as}` : ''}`);
      continue;
    }
    T.i++; pat.push({ w: t.v }); words.push(t.v);
  }
  if (!pat[0].w) throw new ScriptError('a procedure\'s name starts with a word of its own (to light a candle), not with what it is given', line);
  if (STEP_WORDS.includes(pat[0].w)) throw new ScriptError(`"${pat[0].w}" already starts a step: begin the procedure's name with another word`, line);
  if (!L.kids.length) throw new ScriptError('this "to" has no steps under it', line);
  return withBody({ line, title: words.join(' '), pat, params }, L, 'a procedure');
}

/** The event of a "when" line (5.1). */
function event(T) {
  const line = T.line;
  const article = () => T.take('a') || T.take('an');
  const thing = () => { article(); const kind = T.name('a kind of thing'); const as = T.take('as') ? T.name('a name after "as"') : null; return { kind, as }; };
  article();
  const first = T.name('who or what the event is about');
  if (T.is('.')) {                                                     // a horse.eating becomes yes
    T.i++; const prop = T.name('a property'); T.need('becomes', '"becomes" (horse.eating becomes yes)');
    return { k: 'becomes', kind: first, prop, value: parseAdd(T), line };
  }
  if (T.take('taps')) return { k: 'tap', who: first, ...thing(), line };
  if (T.is('comes') && T.is('near', 1)) { T.i += 2; return { k: 'near', who: first, ...thing(), line }; }
  if (T.take('leaves')) return { k: 'leave', who: first, ...thing(), line };
  if (T.take('enters')) return { k: 'enter', who: first, ...thing(), line };
  if (T.take('joins')) return { k: 'join', who: first, line };
  if (T.take('goes')) return { k: 'go', who: first, line };
  // a declared event: words up to "as", "by", "while" or the end
  const words = [];
  while (!T.done() && !T.is('while') && !T.is('by') && !T.is('as')) words.push(T.name('the words of an event'));
  if (!words.length) throw new ScriptError(`what happens to "${first}"? (taps, comes near, leaves, enters, becomes, or one of its events)`, line);
  const as = T.take('as') ? T.name() : null, by = T.take('by') ? T.name('who, after "by"') : null;
  return { k: 'event', kind: first, name: words.join(' '), as, by, line };
}

function block(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i], T = new Toks(L.toks, L.line), w = T.peek()?.v;
    if (w === 'else' && T.peek().t === 'name') throw new ScriptError('"else" without an "if" (or a "need") before it', L.line);
    if (w === 'finally') throw new ScriptError('"finally" goes at the end of a handler, at the level of its steps', L.line);
    if (w === 'on' && T.peek(1)?.t === 'str') throw new ScriptError('"on" goes under a "play" line, indented', L.line);
    if (w === 'if') {
      T.i++;
      const st = { k: 'if', line: L.line, arms: [{ cond: endExpr(T), body: kidsOf(L) }], else: null };
      while (lines[i + 1] && lines[i + 1].toks[0]?.v === 'else') {
        const E = new Toks(lines[i + 1].toks, lines[i + 1].line); E.i++;
        if (E.take('if')) st.arms.push({ cond: endExpr(E), body: kidsOf(lines[i + 1]) });
        else { if (!E.done()) throw new ScriptError('"else" stands alone, or "else if …"', lines[i + 1].line); st.else = kidsOf(lines[i + 1]); i++; break; }
        i++;
      }
      out.push(st); continue;
    }
    out.push(step(T, L));
  }
  return out;
}
const kidsOf = (L) => { if (!L.kids.length) throw new ScriptError('nothing is indented under this line', L.line); return block(L.kids); };
function endExpr(T) { const e = parseExpr(T); if (!T.done()) throw new ScriptError(`"${show(T.peek())}" isn't understood here`, T.line); return e; }
const noKids = (L) => { if (L.kids.length) throw new ScriptError('nothing should be indented under this line', L.kids[0].line); };

function step(T, L) {
  const line = L.line, w = T.peek();
  if (w.t === 'name') switch (w.v) {
    case 'need': {
      T.i++;
      const st = { k: 'need', line, cond: parseExpr(T), else: null };
      let E = T;
      if (T.done() && L.kids.length === 1 && L.kids[0].toks[0]?.v === 'else') { E = new Toks(L.kids[0].toks, L.kids[0].line); }
      else noKids(L);
      if (E.take('else')) { E.need('say', '"say" after "else"'); st.else = endExpr(E); }
      else if (!E.done()) throw new ScriptError(`"${show(E.peek())}" isn't understood here (need … else say "…")`, line);
      return st;
    }
    case 'set': {
      T.i++; noKids(L);
      const ref = parsePost(T);
      if (ref.k !== 'dot') throw new ScriptError('set a property: set horse.fed = yes', line);
      T.need('=', '"=" (set horse.fed = yes)');
      const st = { k: 'set', line, obj: ref.obj, prop: ref.name, value: parseExpr(T), for: null, until: null };
      if (T.take('for')) st.for = parseAdd(T);
      else if (T.take('until')) st.until = event(T);
      if (!T.done()) throw new ScriptError(`"${show(T.peek())}" isn't understood here`, line);
      return st;
    }
    case 'let': { T.i++; noKids(L); const name = T.name('a name after "let"'); T.need('=', '"=" (let pile = horse.manger)'); return { k: 'let', line, name, value: endExpr(T) }; }
    case 'for': {
      T.i++; T.need('each', '"each" (for each horse in all horses)');
      const name = T.name('a name after "for each"'); T.need('in', '"in"');
      const list = parseExpr(T), where = T.take('where') ? parseExpr(T) : null;
      if (!T.done()) throw new ScriptError(`"${show(T.peek())}" isn't understood here`, line);
      return { k: 'foreach', line, name, list, where, body: kidsOf(L) };
    }
    case 'repeat': { T.i++; const n = parseAdd(T); T.need('times', '"times" (repeat 3 times)'); if (!T.done()) throw new ScriptError('nothing goes after "times"', line); return { k: 'repeat', line, n, body: kidsOf(L) }; }
    case 'wait': {
      T.i++; noKids(L);
      if (T.take('until')) return { k: 'wait', line, until: event(T) };
      return { k: 'wait', line, dur: endExpr(T) };
    }
    case 'together': { T.i++; if (!T.done()) throw new ScriptError('"together" stands alone; the steps go under it', line); return { k: 'together', line, body: kidsOf(L) }; }
    case 'announce': { T.i++; noKids(L); return { k: 'announce', line, text: endExpr(T) }; }
    case 'say': { T.i++; noKids(L); return { k: 'say', line, text: endExpr(T) }; }
    case 'stop': { T.i++; noKids(L); if (!T.done()) throw new ScriptError('"stop" stands alone', line); return { k: 'stop', line }; }
  }
  // who: verb words
  const colon = L.toks.findIndex((t) => t.t === 'sym' && t.v === ':');
  if (colon > 0) {
    const who = exprOf(L.toks.slice(0, colon), line);
    if (!who || (who.k !== 'name' && who.k !== 'dot')) throw new ScriptError('before ":" goes who acts: visitor, horse, scoop…', line);
    const st = { k: 'verb', line, who, words: L.toks.slice(colon + 1), on: [] };
    if (!st.words.length) throw new ScriptError('what should it do? Put the verb after ":"', line);
    for (const K of L.kids) {
      const O = new Toks(K.toks, K.line);
      if (!O.take('on') || O.peek()?.t !== 'str' || O.a.length !== 2) throw new ScriptError('under a verb line only "on "marker"" lines can go', K.line);
      st.on.push({ marker: O.a[1].v, line: K.line, body: kidsOf(K) });
    }
    return st;
  }
  // a procedure of this script, called by its words (checked against the procedures in check)
  if (w.t === 'name' && !STEP_WORDS.includes(w.v)) { noKids(L); return { k: 'call', line, words: L.toks }; }
  throw new ScriptError(`a step starts with need, set, let, if, for each, repeat, wait, together, say, stop, "who: verb", or one of the script's procedures; not "${show(w)}"`, line);
}

// ---------------------------------------------------------------- verb patterns

/** "play {clip: clip} [at {target: point}]" → [{ w }, { slot, type }, { opt: [...] }] */
export function pattern(src) {
  const toks = src.match(/\{[^}]*\}|\[|\]|[^\s[\]{}]+/g) || [];
  let i = 0;
  const seq = (end) => {
    const out = [];
    while (i < toks.length && toks[i] !== end) {
      const t = toks[i++];
      if (t === '[') out.push({ opt: seq(']') }), i++;
      else if (t[0] === '{') { const [slot, type = 'any'] = t.slice(1, -1).split(':').map((s) => s.trim()); out.push({ slot, type }); }
      else out.push({ w: t });
    }
    return out;
  };
  return seq(null);
}
/** Every way a verb line's words match a pattern: [{ args }]. */
function matches(pat, words, line) {
  const out = [];
  const go = (p, pi, ti, args, then) => {
    if (pi === p.length) { then(ti, args); return; }
    const e = p[pi];
    if (e.w) { if (words[ti]?.t === 'name' && words[ti].v === e.w) go(p, pi + 1, ti + 1, args, then); return; }
    if (e.opt) { go(e.opt, 0, ti, args, (t2, a2) => go(p, pi + 1, t2, a2, then)); go(p, pi + 1, ti, args, then); return; }
    for (let j = ti + 1; j <= words.length; j++) {
      const x = exprOf(words.slice(ti, j), line);
      if (x) go(p, pi + 1, j, { ...args, [e.slot]: x }, then);
    }
  };
  go(pat, 0, 0, {}, (ti, args) => { if (ti === words.length) out.push({ args }); });
  return out;
}

// ---------------------------------------------------------------- checking

/** Check the tree against the objects (decls); returns errors, and annotates verb steps (st.verb, st.args) and handlers. */
export function check(tree, decls) {
  const errors = [], err = (line, msg) => errors.push({ line, msg });
  const roles = decls.roles || {}, kinds = decls.kinds || {}, clips = decls.clips || {};
  const uses = tree.uses;
  for (const [name, u] of Object.entries(uses)) if (!kinds[name]) err(u.line, `this package has no kind of thing called "${name}"${near(name, Object.keys(kinds))}`);
  const kindOf = (name) => kinds[name];
  const plural = (w) => Object.keys(kinds).find((k) => (kinds[k].plural || `${k}s`) === w || k === w);
  /** A rules box's questions of one word, as properties no script sets (board.turn). */
  const askProps = (K) => Object.fromEntries(Object.entries(K?.rules?.asks || {}).filter(([n]) => /^[\w-]+$/.test(n)).map(([n, q]) => [n, { ...q, fixed: true, ask: true, seen: 'everyone' }]));
  const propsOf = (t) => {
    if (t.startsWith('role:')) return { ...COMMON_PROPS, ...(decls.figure?.props || {}) };
    const K = kinds[t.slice(4)]; return K ? { ...COMMON_PROPS, ...(K.props || {}), ...askProps(K) } : {};
  };
  const typeName = (t) => ({ 'yes/no': 'yes/no', number: 'a number', text: 'text', duration: 'a duration', point: 'a point', clip: 'a clip', nothing: 'nothing' }[t]
    || (t.startsWith('obj:') ? `a ${t.slice(4)}` : t.startsWith('role:') ? `a ${t.slice(5)}` : t.startsWith('list:') ? `a list of ${typeName(t.slice(5))}` : t));
  const declType = (p) => p.type === 'yes/no' ? 'yes/no' : p.type?.startsWith('list of ') ? `list:${declType({ type: p.type.slice(8) })}` : p.type in kinds ? `obj:${p.type}` : p.type;
  const isObj = (t) => t.startsWith('obj:') || t.startsWith('role:');

  // ---- procedures: each checked once, before what calls it; a procedure may not call itself, however indirectly
  const procs = tree.procs || [], seenTitle = new Map();
  for (const p of procs) {
    const key = p.pat.map((e) => e.w ?? '…').join(' ');
    if (seenTitle.has(key)) err(p.line, `there is already a procedure "${seenTitle.get(key)}" (line ${procs.find((q) => q.title === seenTitle.get(key)).line})`);
    else seenTitle.set(key, p.title);
  }
  const checking = [];
  let curH = null, inGuard = false, rids = 0;            // (the handler or procedure being checked; in its "while"; random places)
  /** A property read that not every page sees alike: noted, for random choices in every page (10.2). */
  const local = (p, name, line) => { if (curH && !p.fixed && (p.seen === 'page' || p.seen === 'holder')) curH.localReads.push({ line, name, seen: p.seen }); };
  function checkProc(p) {
    if (p.checked) return;
    if (checking.includes(p)) { p.recursive = true; return; }
    checking.push(p);
    const scope = new Map(), line = p.line;
    for (const r of Object.keys(roles)) scope.set(r, `role:${r}`);
    for (const q of p.params) {
      if (!kinds[q.kind]) err(line, `this package has no kind of thing called "${q.kind}"${near(q.kind, Object.keys(kinds))}`);
      else if (!uses[q.kind]) err(line, `"${q.kind}" isn't listed under "uses"`);
      scope.set(q.name, `obj:${q.kind}`);
    }
    for (const [k, K] of Object.entries(kinds)) if (K.count === 'one' && uses[k] && !scope.has(k)) scope.set(k, `obj:${k}`);
    p.proc = true; p.inEvery = false; p.moves = false; p.mover = null; p.everyBad = null; p.usesRandom = false; p.localReads = [];
    const outer = curH; curH = p;
    steps(p.body, scope, p, false);
    if (p.finally) steps(p.finally, new Map(scope), p, false);
    curH = outer;
    // the roles it speaks of (visitor…): the handler that calls it must have them
    p.roles = [...new Set(names(p).filter((n) => roles[n] && !p.params.some((q) => q.name === n)))];
    checking.pop(); p.checked = true;
  }
  function names(x, out = []) {
    if (Array.isArray(x)) { for (const y of x) names(y, out); return out; }
    if (!x || typeof x !== 'object') return out;
    if (x.k === 'name' && typeof x.v === 'string') out.push(x.v);
    if (x.k === 'call' && x.proc) names(x.proc.roles?.map((v) => ({ k: 'name', v })) ?? [], out);
    for (const [k, v] of Object.entries(x)) if (k !== 'proc' && k !== 'words' && k !== 'pat' && typeof v === 'object') names(v, out);
    return out;
  }
  for (const p of procs) checkProc(p);

  for (const h of tree.handlers) {
    const scope = new Map(), ev = h.event, line = h.line;
    h.inEvery = ev.k === 'becomes';
    const bindRole = (w) => { if (!roles[w]) err(line, `"${w}" isn't a role of this activity${near(w, Object.keys(roles))}: the roles are ${Object.keys(roles).join(', ')}`); else scope.set(w, `role:${w}`); };
    const bindThing = (kind, as) => {
      if (!kinds[kind]) { err(line, `this package has no kind of thing called "${kind}"${near(kind, Object.keys(kinds))}`); return; }
      if (!uses[kind]) err(line, `"${kind}" isn't listed under "uses"`);
      scope.set(as || kind, `obj:${kind}`);
    };
    if (ev.who) bindRole(ev.who);
    if (ev.k === 'tap' || ev.k === 'near' || ev.k === 'leave' || ev.k === 'enter') bindThing(ev.kind, ev.as);
    if (ev.k === 'becomes' || ev.k === 'event') bindThing(ev.kind, ev.as);
    if (ev.k === 'event') {
      const evs = kinds[ev.kind]?.events || [];
      if (kinds[ev.kind] && !evs.includes(ev.name)) err(line, `a ${ev.kind} has no event "${ev.name}"${evs.length ? `: it has ${evs.join(', ')}` : ''}`);
      if (ev.by) bindRole(ev.by);
    }
    if (ev.k === 'becomes' && kinds[ev.kind]) {
      const p = propsOf(`obj:${ev.kind}`)[ev.prop];
      if (!p) err(line, `a ${ev.kind} has no property "${ev.prop}"${near(ev.prop, Object.keys(propsOf(`obj:${ev.kind}`)))}`);
      else { const vt = typeOf(ev.value, scope, line); if (vt && !same(vt, declType(p))) err(line, `"${ev.prop}" is ${typeName(declType(p))}, so it can't become ${typeName(vt)}`); }
    }
    // the names a world has once can be used anywhere
    for (const [k, K] of Object.entries(kinds)) if (K.count === 'one' && uses[k] && !scope.has(k)) scope.set(k, `obj:${k}`);
    curH = h; h.usesRandom = false; h.localReads = [];
    inGuard = true; if (h.guard) cond(h.guard, scope, line); inGuard = false;
    h.moves = false; h.mover = ev.who || null;
    steps(h.body, scope, h, false);
    if (h.finally) steps(h.finally, new Map(scope), h, false);
    curH = null;
    // random in every page: the same choice only if it rests on what every page sees alike (10.2)
    if (h.inEvery && h.usesRandom) for (const r of h.localReads)
      err(r.line, `"${r.name}" is seen ${r.seen === 'page' ? 'by each page on its own' : 'by its holder only'}, so a random choice in this handler, which runs in every page, could differ from page to page: choose by what everyone sees${r.via ? ` (in "to ${r.via}")` : ''}`);
  }
  return errors;

  // ---- types
  function same(a, b) { return a === b || a === 'nothing' && isObj(b) || b === 'nothing' && isObj(a) || a === 'any' || b === 'any' || (isObj(a) && isObj(b) && a.replace('role:', 'obj:') === b.replace('role:', 'obj:')); }
  function typeOf(e, scope, line, it = null) {
    switch (e.k) {
      case 'num': return 'number';
      case 'dur': return 'duration';
      case 'bool': return 'yes/no';
      case 'nothing': return 'nothing';
      case 'text': for (const p of e.parts) if (typeof p !== 'string') typeOf(p, scope, line, it); return 'text';
      case 'list': { const ts = e.items.map((x) => typeOf(x, scope, line, it)); return `list:${ts[0] || 'any'}`; }
      case 'name': {
        if (scope.has(e.v)) return scope.get(e.v);
        if (it) { const p = propsOf(it)[e.v]; if (p) { e.it = true; local(p, e.v, line); return declType(p); } }
        if (kinds[e.v]?.count === 'many') { err(line, `"${e.v}" here could be any of the ${kinds[e.v].plural || e.v + 's'}: bind it in the "when" line, or use "nearest ${e.v} to …"`); return null; }
        if (kinds[e.v] && !uses[e.v]) { err(line, `"${e.v}" isn't listed under "uses"`); return null; }
        err(line, `"${e.v}" isn't known here${near(e.v, [...scope.keys(), ...(it ? Object.keys(propsOf(it)) : [])])}`); return null;
      }
      case 'dot': {
        const ot = typeOf(e.obj, scope, line, it); if (!ot) return null;
        if (!isObj(ot)) { err(line, `"${e.name}": only things have properties and points, not ${typeName(ot)}`); return null; }
        const props = propsOf(ot), p = props[e.name];
        if (p) { e.prop = true; local(p, e.name, line); return declType(p); }
        const K = ot.startsWith('obj:') ? kinds[ot.slice(4)] : decls.figure;
        if ((K?.points || []).includes(e.name)) { e.point = true; return 'point'; }
        err(line, `a ${ot.slice(ot.indexOf(':') + 1)} has no property or point "${e.name}"${near(e.name, [...Object.keys(props), ...(K?.points || [])])}`); return null;
      }
      case 'ask': {
        const ot = typeOf(e.obj, scope, line, it); if (!ot) return null;
        const K = ot.startsWith('obj:') ? kinds[ot.slice(4)] : null, asks = Object.entries(K?.rules?.asks || {}).filter(([n]) => !/^[\w-]+$/.test(n));
        const said = `${src(e.obj)} ${e.words.map(show).join(' ')}`;
        if (!asks.length) { err(line, `"${said}" isn't understood: ${K ? `a ${ot.slice(4)} answers no questions` : `${typeName(ot)} answers no questions`}${K ? '' : ''}`); return null; }
        const found = [];
        for (const [name, q] of asks) for (const m of matches(pattern(name), e.words, line)) found.push({ name, q, args: m.args });
        if (!found.length) { err(line, `"${said}" isn't a question a ${ot.slice(4)} answers. It answers: ${asks.map(([n]) => n.replace(/\{(\w+):?[^}]*\}/g, '…')).join(', ')}`); return null; }
        if (found.length > 1) { err(line, `"${said}" could mean ${found.map((f) => f.name).join(' or ')}: the ${ot.slice(4)}'s questions overlap`); return null; }
        const f = found[0]; e.ask = f.name; e.args = f.args; e.why = !!f.q.why;
        slots(f.name, f.args, scope, line);
        return declType(f.q);
      }
      case 'neg': { const t = typeOf(e.arg, scope, line, it); if (t && t !== 'number' && t !== 'duration') err(line, `only numbers and durations can be negative, not ${typeName(t)}`); return t; }
      case 'arith': {
        const a = typeOf(e.l, scope, line, it), b = typeOf(e.r, scope, line, it); if (!a || !b) return null;
        if (e.op === '+' && a === 'text' && b === 'text') return 'text';
        if ((e.op === '+' || e.op === '-') && a === b && (a === 'number' || a === 'duration')) return a;
        if ((e.op === '*' || e.op === '/') && ((a === 'number' || a === 'duration') && b === 'number')) return a;
        err(line, `"${e.op}" can't combine ${typeName(a)} and ${typeName(b)}`); return null;
      }
      case 'nearest': case 'first': {
        if (!kinds[e.kind]) { err(line, `this package has no kind of thing called "${e.kind}"${near(e.kind, Object.keys(kinds))}`); return null; }
        if (e.to) { const t = typeOf(e.to, scope, line, it); if (t && !isObj(t) && t !== 'point') err(line, `nearest … to what? ${typeName(t)} has no place`); }
        if (e.where) cond(e.where, scope, line, `obj:${e.kind}`);
        return `obj:${e.kind}`;
      }
      case 'random': {
        // (in every page, the draws come from the shared change's stamp: 10.2; only a "while" has no run to draw from)
        e.rid = rids++;
        if (curH) { curH.usesRandom = true; if (inGuard && curH.inEvery) err(line, 'a "while" in a handler that runs in every page can\'t choose at random: choose in its steps'); }
        if (e.list) {
          const lt = typeOf(e.list, scope, line, it); if (!lt) return null;
          if (!lt.startsWith('list:')) { err(line, `"random of" needs a list, not ${typeName(lt)}`); return null; }
          if (e.where) cond(e.where, scope, line, lt.slice(5));
          return lt.slice(5);
        }
        if (!kinds[e.kind]) { err(line, `this package has no kind of thing called "${e.kind}"${near(e.kind, Object.keys(kinds))}`); return null; }
        if (e.where) cond(e.where, scope, line, `obj:${e.kind}`);
        return `obj:${e.kind}`;
      }
      case 'all': {
        const k = plural(e.kinds); if (!k) { err(line, `this package has no kind of thing called "${e.kinds}"${near(e.kinds, Object.keys(kinds))}`); return null; }
        e.kind = k; if (e.where) cond(e.where, scope, line, `obj:${k}`); return `list:obj:${k}`;
      }
      case 'any': case 'every': case 'count': {
        const lt = typeOf(e.list, scope, line, it); if (!lt) return null;
        if (!lt.startsWith('list:')) { err(line, `"${e.k} of" needs a list, not ${typeName(lt)}`); return null; }
        if (e.where) cond(e.where, scope, line, lt.slice(5));
        return e.k === 'count' ? 'number' : 'yes/no';
      }
      default: if (BOOL_KINDS.has(e.k)) { cond(e, scope, line, it); return 'yes/no'; }
    }
    err(line, 'this value isn\'t understood'); return null;
  }
  /** A condition: must be yes/no, with no truthiness and no English shortcuts (section 10). */
  function cond(e, scope, line, it = null) {
    switch (e.k) {
      case 'or': case 'and':
        e.args.forEach((a, i) => {
          const notBool = !BOOL_KINDS.has(a.k) && a.k !== 'bool' && !((a.k === 'name' || a.k === 'dot') && isYesNo(a, scope, line, it));
          const prev = e.args[i - 1];
          if (notBool && prev?.k === 'cmp' && prev.op === '=') { err(line, `"${src(prev)} ${e.k} ${src(a)}": write "${src(prev)} ${e.k} ${src(prev.l)} is ${src(a)}", or "${src(prev.l)} in [${src(prev.r)}, ${src(a)}]"`); return; }
          cond(a, scope, line, it);
        });
        return;
      case 'not': cond(e.arg, scope, line, it); return;
      case 'bool': return;
      case 'busy': { const t = typeOf(e.arg, scope, line, it); if (t && !t.startsWith('role:')) err(line, '"is busy" is said of a visitor'); return; }
      case 'holds': { const a = typeOf(e.who, scope, line, it), b = typeOf(e.thing, scope, line, it); if (a && !a.startsWith('role:')) err(line, '"holds" is said of a visitor: visitor holds scoop'); if (b && !isObj(b)) err(line, `a visitor holds things, not ${typeName(b)}`); return; }
      case 'any': case 'every': typeOf(e, scope, line, it); return;
      case 'cmp': {
        if (e.adj) {                                       // (every candle is lit: lit, a yes/no property of each)
          const p = it && propsOf(it)[e.l.v];
          if (!p) { err(line, `a ${it?.slice(4) ?? 'thing'} has no property "${e.l.v}"${it ? near(e.l.v, Object.keys(propsOf(it))) : ''}`); return; }
          if (p.type !== 'yes/no') { err(line, `"${e.l.v}" isn't yes/no, so it can't be said "is ${e.l.v}": write "where ${e.l.v} is …"`); return; }
          e.l.it = true; local(p, e.l.v, line); return;
        }
        // candle is lit, horse is not fed: a thing and one of its yes/no properties, said as words
        if ((e.op === '=' || e.op === '!=') && e.r.k === 'name' && !scope.has(e.r.v)) {
          const lt = quietType(e.l, scope, line, it), p = lt && isObj(lt) ? propsOf(lt)[e.r.v] : null;
          if (p?.type === 'yes/no') { e.l = { k: 'dot', obj: e.l, name: e.r.v }; e.r = { k: 'bool', v: true }; e.words = true; typeOf(e.l, scope, line, it); return; }
          if (p) { err(line, `"${e.r.v}" isn't yes/no, so write "${src(e.l)}.${e.r.v} is …"`); return; }
        }
        const a = typeOf(e.l, scope, line, it), b = typeOf(e.r, scope, line, it); if (!a || !b) return;
        if (e.op === 'in') { if (!b.startsWith('list:')) err(line, `"in" needs a list after it, not ${typeName(b)}`); else if (!same(a, b.slice(5))) err(line, `${typeName(a)} can't be in ${typeName(b)}`); return; }
        if (!same(a, b)) { err(line, `${typeName(a)} can't be compared with ${typeName(b)}`); return; }
        if (e.op !== '=' && e.op !== '!=' && a !== 'number' && a !== 'duration') err(line, `only numbers and durations are more or less; ${typeName(a)} can only be "is" or "is not"`);
        return;
      }
      case 'name': case 'dot': {
        const t = typeOf(e, scope, line, it); if (!t) return;
        err(line, t === 'yes/no' ? `"${src(e)}" is yes/no, so write "${src(e)} is yes" or "${src(e)} is no"` : `"${src(e)}" is ${typeName(t)}, not yes/no: compare it, as in "${src(e)} is …"`);
        return;
      }
    }
    const t = typeOf(e, scope, line, it); if (t && t !== 'yes/no') err(line, `this is ${typeName(t)}, but a yes/no is needed here`);
  }
  function quietType(e, scope, line, it) { const save = errors.length, t = typeOf(e, scope, line, it); errors.length = save; return t; }
  function isYesNo(e, scope, line, it) { const save = errors.length, t = typeOf(e, scope, line, it); errors.length = save; return t === 'yes/no'; }

  // ---- steps
  function steps(list, scope, h, inOn) {
    for (const st of list) {
      const line = st.line;
      if (inOn && !['set', 'say', 'verb', 'if', 'let'].includes(st.k)) err(line, `an "on" block happens in an instant: only set, say and instant verbs (hold, let go, put back) can go in it, not "${st.k}"`);
      switch (st.k) {
        case 'need': cond(st.cond, scope, line); if (st.else) expect(st.else, 'text', scope, line); if (st.else || st.cond.why) every(h, line, 'there is no one to say this to'); break;
        case 'set': {
          const ot = typeOf(st.obj, scope, line); if (!ot) break;
          if (!isObj(ot)) { err(line, `only things have properties, not ${typeName(ot)}`); break; }
          const p = propsOf(ot)[st.prop];
          if (!p) { err(line, `a ${ot.slice(ot.indexOf(':') + 1)} has no property "${st.prop}"${near(st.prop, Object.keys(propsOf(ot)))}`); break; }
          if (p.fixed) err(line, `"${st.prop}" is set when the ${ot.slice(ot.indexOf(':') + 1)} is made, not by a script`);
          expect(st.value, declType(p), scope, line, st.prop);
          if (st.for) expect(st.for, 'duration', scope, line);
          st.seen = p.seen || 'everyone';
          if (st.seen !== 'page') every(h, line, `it can't set "${st.prop}", which ${st.seen === 'holder' ? 'its holder' : 'everyone'} sees`);
          break;
        }
        case 'let': { const t = typeOf(st.value, scope, line); if (t) scope.set(st.name, t); break; }
        case 'if': for (const a of st.arms) { cond(a.cond, scope, line); steps(a.body, new Map(scope), h, inOn); } if (st.else) steps(st.else, new Map(scope), h, inOn); break;
        case 'foreach': {
          const lt = typeOf(st.list, scope, line); const inner = new Map(scope);
          if (lt && !lt.startsWith('list:')) err(line, `"for each" needs a list, not ${typeName(lt)}`);
          inner.set(st.name, lt?.startsWith('list:') ? lt.slice(5) : 'any');
          if (st.where) cond(st.where, inner, line);
          steps(st.body, inner, h, inOn); break;
        }
        case 'repeat': expect(st.n, 'number', scope, line); steps(st.body, new Map(scope), h, inOn); break;
        case 'wait': if (st.dur) expect(st.dur, 'duration', scope, line); else checkUntil(st.until, scope, line); break;
        case 'together': steps(st.body, new Map(scope), h, inOn); break;
        case 'announce':
          expect(st.text, 'text', scope, line);
          if (!h.inEvery) err(line, '"announce" tells every visitor, so it goes in a handler that runs in every page: set a property seen by everyone here, and write "when a <kind>.<property> becomes yes" with the announce under it');
          break;
        case 'say': expect(st.text, 'text', scope, line); every(h, line, 'there is no one to say this to'); break;
        case 'stop': break;
        case 'verb': verb(st, scope, h, inOn); break;
        case 'call': call(st, scope, h, inOn); break;
      }
      if (st.k === 'set' && st.until) checkUntil(st.until, scope, line);
    }
  }
  /** What a handler that runs in every page (a "becomes" handler) can't do: an error there, and noted on a procedure. */
  function every(h, line, why) {
    if (h.inEvery) err(line, `this handler runs in every page (it starts with "becomes"), so ${why}`);
    else if (h.proc) h.everyBad ??= { line, why };
  }
  /** A step calling one of the script's procedures: its words matched to the procedures' names, as verbs are. */
  function call(st, scope, h, inOn) {
    const line = st.line, found = [];
    for (const p of procs) for (const m of matches(p.pat, st.words, line)) found.push({ p, args: m.args });
    if (!found.length) {
      const first = st.words[0].v, own = procs.filter((p) => p.pat[0].w === first);
      if (own.length) {
        const art = st.words.some((t) => t.v === 'a' || t.v === 'an');
        err(line, `"${st.words.map(show).join(' ')}" doesn't fit "to ${own.map((p) => p.title).join('", or "to ')}"${art ? ': say which thing, as in "light candle" or "light first candle where lit is no", not "a …"' : ''}`);
      } else {
        const cands = [...STEP_WORDS, ...procs.map((p) => p.pat[0].w)];
        err(line, `"${first}" isn't a step or a procedure of this script${near(first, cands)}${procs.length ? `. Its procedures: ${procs.map((p) => `to ${p.title}`).join('; ')}` : ''}`);
      }
      return;
    }
    if (found.length > 1) { err(line, `this line could mean "to ${found.map((f) => f.p.title).join('" or "to ')}": the procedures' names overlap`); return; }
    const { p, args } = found[0];
    st.proc = p; st.args = args;
    if (checking.includes(p) || p.recursive) { err(line, `"${p.title}" would call itself (procedures can't, even through others)`); return; }
    checkProc(p);
    for (const q of p.params) expect(args[q.name], `obj:${q.kind}`, scope, line, `the ${q.name} it is given`);
    for (const r of p.roles || []) if (!scope.has(r)) err(line, `"to ${p.title}" needs a ${r}, and there is none here`);
    if (inOn) err(line, `an "on" block happens in an instant, and "${p.title}" is a procedure`);
    if (p.everyBad) every(h, line, `it can't call "to ${p.title}" (line ${p.everyBad.line}: ${p.everyBad.why})`);
    if (p.moves) { h.moves = true; h.mover ??= p.mover; }
    if (p.usesRandom) h.usesRandom = true;
    h.localReads.push(...p.localReads.map((r) => ({ ...r, line, via: r.via || p.title })));
  }
  function checkUntil(ev, scope, line) {
    if (ev.who && !scope.has(ev.who) && !roles[ev.who]) err(line, `"${ev.who}" isn't known here`);
    if (ev.kind && !kinds[ev.kind]) err(line, `this package has no kind of thing called "${ev.kind}"`);
  }
  /** A question's slots typed: text, a thing (object, or one kind of thing), or a value's type. */
  function slots(src, args, scope, line) {
    for (const e of pattern(src).flatMap(function flat(x) { return x.opt ? x.opt.flatMap(flat) : [x]; })) {
      if (!e.slot || !(e.slot in args)) continue;
      const a = args[e.slot];
      if (e.type === 'object') { const t = typeOf(a, scope, line); if (t && !isObj(t)) err(line, `a thing is needed here, not ${typeName(t)}`); }
      else if (e.type in kinds) expect(a, `obj:${e.type}`, scope, line);
      else if (e.type !== 'any') expect(a, e.type, scope, line);
    }
  }
  function expect(e, want, scope, line, what) {
    const t = typeOf(e, scope, line); if (!t) return;
    if (want === 'text' && e.k === 'text') return;
    if (!same(t, want)) err(line, `${what ? `"${what}" is ${typeName(want)}` : `${typeName(want)} is needed here`}, not ${typeName(t)}`);
  }
  function verb(st, scope, h, inOn) {
    const line = st.line, wt = typeOf(st.who, scope, line); if (!wt) return;
    let table, who;
    if (wt.startsWith('role:')) { table = { ...FIGURE_VERBS, ...(decls.figure?.verbs || {}) }; who = wt.slice(5); }
    else if (wt.startsWith('obj:')) {
      const K = kinds[wt.slice(4)], box = Object.fromEntries(Object.keys(K.rules?.verbs || {}).map((p) => [p.split(' {')[0].split(' [')[0], { pattern: p, rules: true, instant: true }]));
      table = { ...(K.animal ? ANIMAL_VERBS : {}), ...(K.verbs || {}), ...box }; who = wt.slice(4);
    }
    else { err(line, `only things and people can act, not ${typeName(wt)}`); return; }
    const found = [];
    for (const [name, v] of Object.entries(table)) for (const m of matches(pattern(v.pattern), st.words, line)) found.push({ name, v, args: m.args });
    if (!found.length) {
      const first = st.words[0]?.v, names = Object.keys(table);
      const same1 = names.filter((n) => n.split(' ')[0] === first);
      if (same1.length) err(line, `"${st.words.map(show).join(' ')}" doesn't fit: a ${who} can ${same1.map((n) => table[n].pattern.replace(/\{(\w+):?[^}]*\}/g, '…')).join(', or ')}`);
      else {
        const guess = names.map((n) => [n, dist(st.words.slice(0, n.split(' ').length).map(show).join(' '), n)]).filter(([n, d]) => d && d <= Math.max(1, n.length / 3)).sort((a, b) => a[1] - b[1])[0];
        err(line, `a ${who} has no verb "${first}"${guess ? ` (did you mean "${guess[0]}"?)` : ''}${names.length ? `. It can: ${names.join(', ')}` : ''}`);
      }
      return;
    }
    if (found.length > 1) { err(line, `this line could mean ${found.map((f) => f.name).join(' or ')}: the ${who}'s verbs overlap`); return; }
    const f = found[0]; st.verb = f.name; st.args = f.args; st.instant = !!f.v.instant;
    if (f.v.moves && wt.startsWith('role:')) { h.moves = true; h.mover ??= st.who.v; }
    if (inOn && !f.v.instant) err(line, `an "on" block happens in an instant, and "${f.name}" takes time`);
    if (wt.startsWith('role:')) every(h, line, 'it can\'t ask a visitor to act');
    if (f.v.rules) { st.rules = true; every(h, line, `"${f.name}" changes the shared game, which must happen once, not in each page`); }
    // the slots' types; a clip is named in quotes and must be the package's
    for (const e of pattern(f.v.pattern).flatMap(function flat(x) { return x.opt ? x.opt.flatMap(flat) : [x]; })) {
      if (!e.slot || !(e.slot in f.args)) continue;
      const a = f.args[e.slot];
      if (e.type === 'clip') {
        const name = a.k === 'text' && a.parts.length === 1 && typeof a.parts[0] === 'string' ? a.parts[0] : null;
        if (!name) { err(line, 'name the clip in quotes: play "light candle"'); continue; }
        if (!clips[name]) { err(line, `there is no clip "${name}" in this package${near(name, Object.keys(clips))}`); continue; }
        st.clip = name;
        if (f.args.variant) { const vn = f.args.variant.parts?.[0]; if (!(clips[name].variants || []).includes(vn)) err(line, `the clip "${name}" has no variant "${vn}"${(clips[name].variants || []).length ? `: it has ${clips[name].variants.join(', ')}` : ''}`); }
        for (const o of st.on) if (!(clips[name].markers || []).includes(o.marker)) err(o.line, `the clip "${name}" has no marker "${o.marker}"${(clips[name].markers || []).length ? `. It has ${clips[name].markers.map((m) => `"${m}"`).join(', ')}` : ''}`);
      } else if (e.type === 'text') expect(a, 'text', scope, line);
      else if (e.type === 'object') { const t = typeOf(a, scope, line); if (t && !isObj(t)) err(line, `a thing is needed here, not ${typeName(t)}`); }
      else if (e.type in kinds) expect(a, `obj:${e.type}`, scope, line);
      else if (e.type !== 'any') expect(a, e.type, scope, line);
    }
    if (st.on.length && f.name !== 'play') err(line, '"on" markers go under a "play" line');
    for (const o of st.on) steps(o.body, new Map(scope), h, true);
  }
}

/** A suggestion from the nearest spelling: ': did you mean "x"?' or ''. */
function near(w, names) {
  if (!w) return '';
  let best = null, bd = 3;
  for (const n of names) { const d = dist(w, n); if (d < bd && d < Math.max(2, n.length / 3)) { bd = d; best = n; } }
  return best && best !== w ? ` (did you mean "${best}"?)` : '';
}
function dist(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);   // (two letters swapped: one slip)
  }
  return d[a.length][b.length];
}
/** An expression back as text (word forms: section 10). */
export function src(e) {
  switch (e.k) {
    case 'num': return String(e.v);
    case 'dur': return e.ms % 3600000 === 0 ? `${e.ms / 3600000} hours` : e.ms % 60000 === 0 ? `${e.ms / 60000} minutes` : `${e.ms / 1000} seconds`;
    case 'bool': return e.v ? 'yes' : 'no';
    case 'nothing': return 'nothing';
    case 'text': return `"${e.parts.map((p) => (typeof p === 'string' ? p : `{${src(p)}}`)).join('')}"`;
    case 'name': return e.v;
    case 'dot': return `${src(e.obj)}.${e.name}`;
    case 'ask': return `${src(e.obj)} ${e.words.map(show).join(' ')}`;
    case 'list': return `[${e.items.map(src).join(', ')}]`;
    case 'neg': return `-${src(e.arg)}`;
    case 'arith': return `${src(e.l)} ${e.op} ${src(e.r)}`;
    case 'cmp':
      if (e.adj) return `is ${e.op === '!=' ? 'not ' : ''}${e.l.v}`;
      if (e.words) return `${src(e.l.obj)} is ${e.op === '!=' ? 'not ' : ''}${e.l.name}`;
      return `${src(e.l)} ${{ '=': 'is', '!=': 'is not', '<=': 'at most', '>=': 'at least' }[e.op] || e.op} ${src(e.r)}`;
    case 'holds': return `${src(e.who)} holds ${src(e.thing)}`;
    case 'busy': return `${src(e.arg)} is busy`;
    case 'not': return e.word ? `no ${src(e.arg).replace(/^some /, '')}` : `not ${src(e.arg)}`;
    case 'and': case 'or': { const s = e.args.map(src).join(` ${e.k} `); return e.paren ? `(${s})` : s; }
    case 'nearest': return `nearest ${e.kind} to ${src(e.to)}`;
    case 'random': return `random ${e.list ? `of ${src(e.list)}` : e.kind}${e.where ? (e.where.adj ? ` that ${src(e.where)}` : ` where ${src(e.where)}`) : ''}`;
    case 'first': return `first ${e.kind}${e.where ? (e.where.adj ? ` that ${src(e.where)}` : ` where ${src(e.where)}`) : ''}`;
    case 'all': return `all ${e.kinds}${e.where ? (e.where.adj ? ` that are ${src(e.where).slice(3)}` : ` where ${src(e.where)}`) : ''}`;
    default: {
      const w = e.where ? (e.where.adj ? ` ${src(e.where)}` : ` where ${src(e.where)}`) : '';
      if (e.word) return `${e.word === 'no' ? 'some' : e.word} ${e.list.word ? e.list.kinds : `of ${src(e.list)}`}${w}`;
      return `${e.k} of ${src(e.list)}${w}`;
    }
  }
}

/** Parse and check: { tree, errors } (errors sorted by line). */
export function compile(text, decls) {
  const tree = parse(text);
  const errors = [...tree.errors, ...(tree.errors.length ? [] : check(tree, decls))].sort((a, b) => a.line - b.line);
  return { tree, errors };
}
