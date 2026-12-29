// node js/shader-prune.test.mjs
import { decide, dropBranches, dropFunctions, prune } from './shader-prune.js';
let ok = 0, bad = 0; const is = (what, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { bad++; console.log('FAILED', what, '\n  got ', a, '\n  want', b); } };
const flat = (s) => s.replace(/\s+/g, ' ').trim();
is('equal', decide('5u == 5u'), true); is('not equal', decide('5u == 7u'), false); is('unequal numbers', decide('5u != 3u'), true); is('10 is not 1', decide('10u == 1u'), false);
is('and, one false', decide('x > 0.0 && 5u == 7u'), false); is('and, one true drops out', decide('5u == 5u && x > 0.0'), 'x > 0.0');
is('or, one true', decide('5u == 5u || x > 0.0'), true); is('or in brackets', decide('(5u == 1u || 5u == 5u) && y > 0.0'), 'y > 0.0');
is('an or left inside an and keeps its brackets', decide('a > b && (c || d)'), 'a > b && (c || d)');
is('an or whose other half goes', decide('a && (b || 1u == 2u)'), 'a && (b)');
is('calls are left alone', decide('any(uv < vec2f(0.0)) || lp.z > 1.0'), 'any(uv < vec2f(0.0)) || lp.z > 1.0');
is('the arm that is taken', flat(dropBranches('a; if (5u == 1u) { b; } else if (5u == 5u) { c; } else { d; } e;')), 'a; { c; } e;');
is('none taken', flat(dropBranches('a; if (5u == 1u) { b; } e;')), 'a; e;');
is('only the else left', flat(dropBranches('if (5u == 1u) { b; } else { d; }')), '{ d; }');
is('undecided, then decided', flat(dropBranches('if (x) { b; } else if (5u == 5u) { c; } else { d; }')), 'if (x) { b; } else { c; }');
is('first arm gone', flat(dropBranches('if (5u == 1u) { b; } else if (x) { c; } else { d; }')), 'if (x) { c; } else { d; }');
is('nested', flat(dropBranches('if (x) { if (5u == 1u) { b; } k; }')), 'if (x) { k; }');
is('functions nothing reaches', flat(dropFunctions('const A = 1; fn u() { } fn g(x: f32) -> f32 { return x; } @fragment fn fs() -> @location(0) vec4f { return g(1.0); } @vertex fn vs() { }', ['fs'])), 'const A = 1; fn g(x: f32) -> f32 { return x; } @fragment fn fs() -> @location(0) vec4f { return g(1.0); }');
is('comments go first', flat(prune('fn fs() { // if (oops {\n a; }', ['fs'])), 'fn fs() { a; }');
console.log(`shader-prune: ${ok} of ${ok + bad} passed`); process.exit(bad ? 1 : 0);
