// Random choices that are alike on every device: drawn from a number they all have (when a thing was set, as the server stamped it).

/** Random numbers (mulberry32) from a seed and a purpose: the same in every page. */
export function rngOf(seed, purpose = '') {
  let h = ((seed >>> 0) ^ 0x9e3779b9) >>> 0;
  for (const ch of String(purpose)) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  let a = h || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
