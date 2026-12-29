// The monk's thinking off the page's own thread (engine.js think): one position in, one move out.
import { bestMove } from './engine.js';

self.onmessage = (e) => {
  const { moves, rules, level, ms } = e.data;
  let r = null;
  try { r = bestMove(moves, rules, { level, ms }); } catch (err) { r = { error: String(err) }; }
  self.postMessage(r);
};
