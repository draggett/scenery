// The arch between worlds (Dave, 31 Dec: "an old stone arch that looks like it is a relic from a ruined building, with ivy growing on it"), from Dave's
// pictures: data/portal, made by tools/arch/build.py. Its own frame: x across, y up, z out of its front; the middle of the opening at the origin, on the ground.

import { primitive, place } from './activities/props.js';

/** The opening: half its width, where the curve starts, its point; half the thickness of the wall (tools/arch/build.py measures them). */
export const OPENING = { half: 0.75, spring: 1.775, top: 2.775, deep: 0.36 };
/** How far the stones reach to each side, and up. */
export const REACH = { left: -2.67, right: 2.68, top: 3.64 };
const RISE = OPENING.top - OPENING.spring, R = (RISE * RISE + OPENING.half ** 2) / (2 * OPENING.half), CX = OPENING.half - R;

/** Half the opening's width at height y (0 above its point); out: how far outside its edge. */
export function halfAt(y, out = 0) {
  if (y <= OPENING.spring) return OPENING.half + out;
  const s = (R + out) ** 2 - (y - OPENING.spring) ** 2; return s > 0 ? Math.max(0, CX + Math.sqrt(s)) : 0;
}
/** The opening's outline, from its left foot over the point to its right foot: [[x, y]]; out: that far outside it, so in the stone. */
export function outline(n = 10, out = 0) {
  const rise = Math.sqrt((R + out) ** 2 - CX * CX), right = [[OPENING.half + out, 0]]; for (let i = 0; i <= n; i++) { const y = OPENING.spring + (rise * i) / n; right.push([i === n ? 0 : halfAt(y, out), y]); }
  return [...right.slice(0, -1).map(([x, y]) => [-x, y]), ...right.reverse()];
}

/** arch.bin's two meshes, the stones and the ivy: corners as 16-bit places (32767 is 4 m), 16-bit uv, 8-bit normals and a shade, then the faces. */
export function unpack(buf) {
  const out = [], D = new DataView(buf); let o = 0;
  while (o < buf.byteLength) {
    const n = D.getUint32(o, true), k = D.getUint32(o + 4, true); o += 8;
    const p = new Int16Array(buf, o, n * 3), t = new Uint16Array(buf, (o += n * 6), n * 2), d = new Int8Array(buf, (o += n * 4), n * 3), s = new Uint8Array(buf, (o += n * 3), n); o += n; o += (4 - ((n * 14) % 4)) % 4;
    const wide = n > 65535, i = new (wide ? Uint32Array : Uint16Array)(buf, o, k); o += wide ? k * 4 : (k + (k % 2)) * 2;
    const c = new Float32Array(n * 4).fill(1); for (let v = 0; v < n; v++) c[v * 4] = c[v * 4 + 1] = c[v * 4 + 2] = s[v] / 255;
    out.push({ p: Float32Array.from(p, (v) => (v / 32767) * 4), n: Float32Array.from(d, (v) => v / 127), uv: Float32Array.from(t, (v) => v / 65535), c, i });
  }
  return out;
}

let had;                                                   // (kept: the next world has the same arch)
const file = async (f) => { const r = await fetch(new URL(`../data/portal/${f}`, import.meta.url)); if (!r.ok) throw new Error(`data/portal/${f}: ${r.status}`); return r; };
const load = () => had ||= file('arch.bin').then((r) => r.arrayBuffer()).then(unpack).catch((e) => { had = null; throw e; });
const picture = async (f) => createImageBitmap(await (await file(f)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

// (the pictures are of a dull day: in a world's sun they would be too pale)
const DULL = { stone: [0.86, 0.85, 0.83], ivy: [0.46, 0.56, 0.38] };
const tint = (m, k) => { const c = m.c.slice(); for (let i = 0; i < c.length; i++) if (i % 4 < 3) c[i] *= k[i % 4]; return { ...m, c }; };

/** What the arch is drawn with, at `at` ([x, y, z]) turned yaw (radians). */
export async function archProps(at, yaw) {
  const [[rock, green], stone, leaf] = await Promise.all([load(), picture('stone.jpg'), picture('ivy.webp')]), matrix = place(at, yaw), edge = { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' };
  const S = primitive('portal:stone', tint(rock, DULL.stone), { matrix, image: stone, twoSided: true }), G = primitive('portal:ivy', tint(green, DULL.ivy), { matrix, image: leaf, twoSided: true });
  S.materialData.sampler = G.materialData.sampler = edge; G.procId = 3; G.params = undefined; G.materialData.alphaCutoff = 0.5;
  return [S, G].map((p) => Object.assign(p, { part: 'scene' }));
}

/** What the walker is kept out of: the two sides, in the world ({ a, b, r, y0, y1 } for js/nav.js walls). */
export function archWalls(at, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw), w = (x) => [at[0] + c * x, at[2] - s * x], r = OPENING.deep;
  return [[REACH.left + r, -OPENING.half - r], [OPENING.half + r, REACH.right - r]].map(([a, b]) => ({ a: w(a), b: w(b), r, y0: at[1], y1: at[1] + REACH.top }));
}
