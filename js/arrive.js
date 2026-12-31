// Where each of several people coming in at about the same time stands (Dave, 31 Dec: "when several people arrive in the lobby at roughly the
// same time, they are currently placed in exactly the same place. Please scatter their locations"). Places round the entrance, about a metre
// apart and in no rows (a sunflower's seeds); the server numbers people as they come, and the number picks the place, so those
// who come together differ from the first, before any of them has heard of another.
const SEEDS = 40, APART = 0.68, GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** The places round pos [x, y, z] where ok(x, z) says one can stand (walls, floors: what is the same on everyone's page), nearest first. */
export function places(pos, ok) {
  const out = [];
  for (let k = 0; k < SEEDS; k++) { const r = APART * Math.sqrt(k + 0.5), a = k * GOLDEN, x = pos[0] + Math.sin(a) * r, z = pos[2] + Math.cos(a) * r; if (ok(x, z)) out.push([x, pos[1], z]); }
  return out;
}
/** The place of the person numbered id, or if taken(x, z), another: from half way round the list, away from those who come just before and after. Null when there is none. */
export function placeFor(id, list, taken = () => false) {
  const n = list.length, first = ((id % n) + n) % n; if (!n) return null;
  if (!taken(list[first][0], list[first][2])) return list[first];
  for (let k = 0; k < n; k++) { const p = list[(first + (n >> 1) + k) % n]; if (!taken(p[0], p[2])) return p; }
  return null;
}
