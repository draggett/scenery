// A shader cut down to one kind of surface (js/mesh-gpu.js shaderOf): the branches that can't be taken once its number is known, and the
// functions nothing then calls, taken out of the text. Leaving that to the compiler was not enough: in Safari each of a scene's dozen
// pipelines took 1.8 s to compile whichever surface it was for, so the castle was still loading after 38 s (Dave, 24 Dec: "safari shows a
// black background rather than rendering the castle").

/** Where the bracket opened at i closes. */
function closing(s, i) {
  const open = s[i], shut = open === '(' ? ')' : '}'; let d = 0;
  for (let k = i; k < s.length; k++) { if (s[k] === open) d++; else if (s[k] === shut && --d === 0) return k; }
  throw new Error(`shader: no ${shut} for ${s.slice(i, i + 60)}`);
}
/** Split at an operator outside any brackets. */
function parts(s, op) {
  const out = []; let d = 0, from = 0;
  for (let k = 0; k < s.length; k++) {
    if (s[k] === '(' || s[k] === '[') d++; else if (s[k] === ')' || s[k] === ']') d--;
    else if (d === 0 && s.startsWith(op, k)) { out.push(s.slice(from, k)); k += op.length - 1; from = k + 1; }
  }
  return [...out, s.slice(from)].map((x) => x.trim());
}
/** A condition: true, false, or the text of what is left to decide. */
export function decide(c) {
  c = c.trim();
  const or = parts(c, '||');
  if (or.length > 1) { const r = or.map(decide); if (r.includes(true)) return true; const left = r.filter((x) => x !== false); return left.length ? left.join(' || ') : false; }
  const and = parts(c, '&&');
  if (and.length > 1) { const r = and.map(decide); if (r.includes(false)) return false; const left = r.filter((x) => x !== true); return left.length ? left.join(' && ') : true; }
  if (c[0] === '(' && closing(c, 0) === c.length - 1) { const r = decide(c.slice(1, -1)); return typeof r === 'string' ? `(${r})` : r; }
  if (c === 'true' || c === 'false') return c === 'true';
  const m = /^(\d+)u (==|!=) (\d+)u$/.exec(c);
  return m ? (m[1] === m[3]) === (m[2] === '==') : c;
}
/** The code without the branches that are never taken. */
export function dropBranches(s) {
  let out = '', i = 0;
  for (;;) {
    const m = /\bif \(/g; m.lastIndex = i; const f = m.exec(s);
    if (!f) return out + s.slice(i);
    out += s.slice(i, f.index); i = f.index;
    const arms = [];                                   // [condition or null (else), body]
    for (;;) {
      const p = s.indexOf('(', i), q = closing(s, p), b = s.indexOf('{', q);
      if (s.slice(q + 1, b).trim()) throw new Error(`shader: an if without braces: ${s.slice(i, i + 60)}`);
      const e = closing(s, b);
      arms.push([decide(s.slice(p + 1, q)), s.slice(b + 1, e)]); i = e + 1;
      const next = /^\s*else\s*(if \(|\{)/.exec(s.slice(i, i + 40));
      if (!next) break;
      if (next[1] === '{') { const o = i + next[0].length - 1, z = closing(s, o); arms.push([null, s.slice(o + 1, z)]); i = z + 1; break; }
      i += next[0].length - 'if ('.length;
    }
    let first = true;
    for (const [c, body] of arms) {
      if (c === false) continue;
      const last = c === true || c === null;
      out += `${first ? '' : ' else '}${last ? '' : `if (${c}) `}{${dropBranches(body)}}`; first = false;
      if (last) break;
    }
  }
}
/** The code with only the functions that these entry points reach. */
export function dropFunctions(s, entries) {
  const fns = new Map(), re = /((?:@\w+(?:\([^)]*\))?\s*)*)\bfn (\w+)\(/g; let m;
  while ((m = re.exec(s))) { const e = closing(s, s.indexOf('{', closing(s, m.index + m[0].length - 1))); fns.set(m[2], [m.index, e + 1]); re.lastIndex = e + 1; }
  const keep = new Set(), visit = (n) => {
    if (keep.has(n) || !fns.has(n)) return; keep.add(n);
    const [a, b] = fns.get(n); for (const [, c] of s.slice(a, b).matchAll(/\b(\w+)\(/g)) visit(c);
  };
  entries.forEach(visit);
  let out = '', at = 0;
  for (const [n, [a, b]] of [...fns].sort((x, y) => x[1][0] - y[1][0])) if (!keep.has(n)) { out += s.slice(at, a); at = b; }
  return out + s.slice(at);
}
export const prune = (code, entries) => dropFunctions(dropBranches(code.replace(/\/\/[^\n]*/g, '')), entries);
