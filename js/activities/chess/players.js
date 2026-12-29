// The players between moves (Dave, 22 Dec: "When waiting to make a move, consider a stochastic choice of hands on lap, chin on
// left hand, and elbows on the table. Switch between them after a while. Occasionally looking the opponent in the eye before
// looking down again, especially when one player looks at the other."). Chance, but the same in every page: each choice is
// drawn from the board, the side, and the server's clock, so nothing is sent for it. The poses themselves are after two that Dave
// made (23 Dec): "head on hand" and "interlinked hands" (js/table-arms.js; the clips are in the library).

/** 0 to 1, from words (FNV-1a, stirred). */
export function chance(...of) {
  let h = 2166136261; for (const c of of.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const POSES = [['lap', 0.3], ['head', 0.34], ['clasp', 0.36]], SPAN = 600000;
/** How a side sits at `now` (ms): since: when the last move was made (or null). One pose for 14 to 32 s, then another. */
export function poseAt(side, since, now) {
  // (counted from the last move, or, that long ago, from the last round ten minutes, so that a page just joined finds the same)
  const t0 = since != null && now >= since && now - since < SPAN ? since : Math.floor(now / SPAN) * SPAN;
  let t = t0, was = 'lap';
  for (let n = 0; ; n++) {
    let pose = 'lap', long = 5000 + 5000 * chance('first', side, t0);      // (at first as the move left them)
    if (n) {
      const left = POSES.filter(([p]) => p !== was); let r = chance('pose', side, t0, n) * left.reduce((a, [, w]) => a + w, 0);
      pose = left.find(([, w]) => (r -= w) < 0)?.[0] ?? left.at(-1)[0]; long = 14000 + 18000 * chance('long', side, t0, n);
    }
    if (now < t + long) return pose;
    t += long; was = pose;
  }
}
const SLOT = 11000, other = (side) => (side === 'white' ? 'black' : 'white');
/** The glance a side gives the other of its own accord in time slot k: [from, to] (ms), or null. About once in 25 s. */
function glance(side, k) {
  if (chance('glance', side, k) > 0.44) return null;
  const a = k * SLOT + 800 + 5200 * chance('when', side, k); return [a, a + 1300 + 1300 * chance('held', side, k)];
}
/** Is this side looking the other in the eye at `now`? looked: { white, black }: when each player last looked up at the
 * other in their own view (ms), which the other mostly answers. */
export function eyesUp(side, now, looked = {}) {
  const k = Math.floor(now / SLOT), them = other(side), within = (r) => !!r && now >= r[0] && now < r[1];
  if (within(glance(side, k))) return true;
  // looked at: mostly they look back, half a second later, and look down a little after
  const back = (r, key) => r && chance('back', side, key) < 0.75 && within([r[0] + 450 + 350 * chance('late', side, key), r[1] + 500]);
  if (back(glance(them, k), k)) return true;
  if (looked[side] && within([looked[side], looked[side] + 2600])) return true;
  return !!looked[them] && within([looked[them] + 500, looked[them] + 3200]);   // (a visitor's own look is always met)
}
/** Where on the board they look (its frame, m): a square or so, another every few seconds. */
export function boardSpot(side, now) {
  const k = Math.floor((now + (side === 'white' ? 0 : 1700)) / 4300);
  return [(chance('x', side, k) - 0.5) * 0.22, 0.03, (chance('z', side, k) - 0.5) * 0.24];
}

/**
 * The way a king is tipped over, by the side that resigns: of the ways one finger can push from where they sit (away from them, or
 * across), the one with most room. king: [x, z] of its square's middle; others: [{ x, z, h }] the pieces standing; sign: +1 for
 * white's side of the board, −1 for black's. r, tall: the king's foot and height; all in m. Returns { d: [x, z], angle (radians: how
 * far over it comes to rest: lying, or against a neighbour), hand }.
 */
export function tipWay(king, others, sign, r, tall) {
  const see = (v) => [v[0] * sign, v[1] * sign], a = Math.SQRT1_2, mine = see(king)[0], near = mine >= 0 ? 'R' : 'L';
  const ways = [[0, -1, near, 0], [-a, -a, 'R', 0.05], [a, -a, 'L', 0.05], [-1, 0, 'R', 0.12], [1, 0, 'L', 0.12]];
  let best = null;
  for (const [x, z, hand, less] of ways) {
    const d = see([x, z]); let angle = Math.PI / 2 + 0.1;
    for (const o of others) {
      const dx = o.x - king[0], dz = o.z - king[1], u = dx * d[0] + dz * d[1], v = Math.abs(dx * d[1] - dz * d[0]);
      if (u <= 0.01 || v > 0.026) continue;
      const gap = Math.max(0.002, u - r - 0.012); if (gap > tall) continue;
      angle = Math.min(angle, Math.hypot(gap, o.h) <= tall ? Math.atan2(gap, o.h) : Math.asin(gap / tall));
    }
    // (not over the board's edge, if it can be helped)
    const off = Math.max(Math.abs(king[0] + d[0] * (r + tall)), Math.abs(king[1] + d[1] * (r + tall))) > 0.23 ? 0.3 : 0;
    const score = angle - less - off; if (!best || score > best.score) best = { d, angle, hand, score };
  }
  return best;
}
